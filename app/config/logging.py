import re
import time
import uuid
from collections.abc import Mapping
from typing import Any

import structlog
from pydantic import SecretStr
from starlette.types import ASGIApp, Message, Receive, Scope, Send

REDACTED = "[REDACTED]"
REQUEST_ID_HEADER = b"x-request-id"

_SENSITIVE_KEY_SEGMENTS = frozenset(
    {
        "password",
        "passwd",
        "secret",
        "token",
        "authorization",
        "cookie",
        "cookies",
        "credential",
        "credentials",
        "apikey",
    }
)
_SENSITIVE_EXACT_KEYS = frozenset(
    {
        "api_key",
        "x_api_key",
        "set_cookie",
        "dev_database",
        "test_database",
        "database_url",
        "dsn",
    }
)
_BEARER_OR_BASIC_RE = re.compile(
    r"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*"
)
_URL_CREDENTIALS_RE = re.compile(r"(://[^:/@\s]+:)([^@\s]+)(@)")
_INLINE_KV_SECRET_RE = re.compile(
    r"(?i)\b(password|passwd|secret|token|api_key|apikey|authorization)\b(\s*[=:]\s*)(['\"]?)([^'\"\s,;]+)\3"
)


def _is_sensitive_key(key: str) -> bool:
    normalized = key.strip().lower().replace("-", "_")
    if normalized in _SENSITIVE_EXACT_KEYS:
        return True
    segments = [segment for segment in normalized.split("_") if segment]
    return any(segment in _SENSITIVE_KEY_SEGMENTS for segment in segments)


def scrub_text(text: str) -> str:
    """Redact credentials, tokens, and URL passwords embedded in free-form text."""
    scrubbed = _BEARER_OR_BASIC_RE.sub(rf"\1 {REDACTED}", text)
    scrubbed = _URL_CREDENTIALS_RE.sub(rf"\1{REDACTED}\3", scrubbed)
    scrubbed = _INLINE_KV_SECRET_RE.sub(rf"\1\2\3{REDACTED}\3", scrubbed)
    return scrubbed


def _redact_value(value: Any) -> Any:
    if isinstance(value, SecretStr):
        return REDACTED
    if isinstance(value, str):
        return scrub_text(value)
    if isinstance(value, Mapping):
        return {
            key: REDACTED if isinstance(key, str) and _is_sensitive_key(key) else _redact_value(val)
            for key, val in value.items()
        }
    if isinstance(value, list):
        return [_redact_value(item) for item in value]
    if isinstance(value, tuple):
        return tuple(_redact_value(item) for item in value)
    return value


def redact_secrets(
    _: Any, __: str, event_dict: dict[str, Any]
) -> dict[str, Any]:
    """Structlog processor that redacts secrets across keys, nested payloads, and text."""
    return {
        key: REDACTED if _is_sensitive_key(key) else _redact_value(value)
        for key, value in event_dict.items()
    }


def configure_logging() -> None:
    """Configure structlog for structured JSON logging with contextvars and redaction."""
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            redact_secrets,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(20),  # INFO
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(),
        cache_logger_on_first_use=False,
    )


def get_logger(name: str | None = None) -> structlog.stdlib.BoundLogger | Any:
    return structlog.get_logger(name) if name else structlog.get_logger()


def _extract_request_id(scope: Scope) -> str:
    for header_name, header_value in scope.get("headers", ()):
        if header_name.lower() == REQUEST_ID_HEADER:
            candidate = header_value.decode("latin-1").strip()
            if (
                candidate
                and len(candidate) <= 128
                and all(32 <= ord(ch) <= 126 for ch in candidate)
            ):
                return candidate
            break
    return uuid.uuid4().hex


class RequestLoggingMiddleware:
    """ASGI middleware that binds request IDs and logs every HTTP request as JSON."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.logger = get_logger("app.http")

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = _extract_request_id(scope)
        scope.setdefault("state", {})["request_id"] = request_id
        token = structlog.contextvars.bind_contextvars(request_id=request_id)

        start = time.perf_counter()
        status_code = 500

        async def send_wrapper(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
                headers = [
                    (k, v)
                    for k, v in message.get("headers", [])
                    if k.lower() != REQUEST_ID_HEADER
                ]
                headers.append((REQUEST_ID_HEADER, request_id.encode("latin-1")))
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            duration_ms = round((time.perf_counter() - start) * 1000, 2)
            self.logger.info(
                "request_completed",
                method=scope.get("method"),
                path=scope.get("path"),
                status_code=status_code,
                duration_ms=duration_ms,
                request_id=request_id,
            )
            structlog.contextvars.reset_contextvars(**token)
