import re
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config.logging import get_logger
from app.core.base_exceptions import (
    ConflictError,
    DomainError,
    InvalidOperationError,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)

logger = get_logger("app.errors")

_BASE_DOMAIN_CODES: dict[type[DomainError], str] = {
    InvalidOperationError: "invalid_operation",
    NotFoundError: "not_found",
    ConflictError: "conflict",
    PermissionDeniedError: "permission_denied",
    ValidationError: "validation_error",
}

_HTTP_STATUS_CODES: dict[int, str] = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    422: "validation_error",
}

_CAMEL_RE = re.compile(r"(?<!^)(?=[A-Z])")


def _domain_error_code(exc: DomainError) -> str:
    explicit_code = getattr(exc, "code", None)
    if isinstance(explicit_code, str) and explicit_code:
        return explicit_code
    exact = _BASE_DOMAIN_CODES.get(type(exc))
    if exact is not None:
        return exact
    return _CAMEL_RE.sub("_", type(exc).__name__).lower()


def _http_error_code(exc: StarletteHTTPException) -> str:
    detail: Any = exc.detail
    if isinstance(detail, dict) and isinstance(detail.get("code"), str):
        return detail["code"]
    if (
        isinstance(detail, str)
        and "_" in detail
        and detail == detail.upper()
        and detail.replace("_", "").isalnum()
    ):
        return detail
    return _HTTP_STATUS_CODES.get(exc.status_code, f"http_{exc.status_code}")


def _request_id(request: Request) -> str | None:
    return getattr(request.state, "request_id", None)


def _error_response(
    *,
    status_code: int,
    detail: Any,
    code: str,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"detail": detail, "code": code},
        headers=headers,
    )


def register_error_handlers(app: FastAPI) -> None:
    def _log_handled(
        request: Request, exc: Exception, status_code: int, code: str
    ) -> None:
        logger.warning(
            "request_error",
            request_id=_request_id(request),
            method=request.method,
            path=request.url.path,
            status_code=status_code,
            error_code=code,
            error_type=type(exc).__name__,
        )

    @app.exception_handler(InvalidOperationError)
    async def invalid_operation(request: Request, exc: InvalidOperationError):
        code = _domain_error_code(exc)
        _log_handled(request, exc, status.HTTP_400_BAD_REQUEST, code)
        return _error_response(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc), code=code
        )

    @app.exception_handler(NotFoundError)
    async def not_found(request: Request, exc: NotFoundError):
        code = _domain_error_code(exc)
        _log_handled(request, exc, status.HTTP_404_NOT_FOUND, code)
        return _error_response(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc), code=code
        )

    @app.exception_handler(ConflictError)
    async def conflict(request: Request, exc: ConflictError):
        code = _domain_error_code(exc)
        _log_handled(request, exc, status.HTTP_409_CONFLICT, code)
        return _error_response(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc), code=code
        )

    @app.exception_handler(PermissionDeniedError)
    async def forbidden(request: Request, exc: PermissionDeniedError):
        code = _domain_error_code(exc)
        _log_handled(request, exc, status.HTTP_403_FORBIDDEN, code)
        return _error_response(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(exc), code=code
        )

    @app.exception_handler(ValidationError)
    async def validation(request: Request, exc: ValidationError):
        code = _domain_error_code(exc)
        _log_handled(request, exc, status.HTTP_422_UNPROCESSABLE_CONTENT, code)
        return _error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
            code=code,
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception(request: Request, exc: StarletteHTTPException):
        code = _http_error_code(exc)
        _log_handled(request, exc, exc.status_code, code)
        return _error_response(
            status_code=exc.status_code,
            detail=exc.detail,
            code=code,
            headers=dict(exc.headers) if exc.headers else None,
        )

    @app.exception_handler(RequestValidationError)
    async def request_validation(request: Request, exc: RequestValidationError):
        code = "validation_error"
        _log_handled(request, exc, status.HTTP_422_UNPROCESSABLE_CONTENT, code)
        errors = exc.errors()
        # Missing fields can cause validation errors to include the entire body.
        if request.url.path.startswith(("/users/", "/auth/")):
            errors = [
                {key: value for key, value in error.items() if key != "input"}
                for error in errors
            ]
        return _error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=jsonable_encoder(errors),
            code=code,
        )

    @app.exception_handler(Exception)
    async def unhandled_exception(request: Request, exc: Exception):
        req_id = _request_id(request)
        logger.exception(
            "unhandled_exception",
            request_id=req_id,
            method=request.method,
            path=request.url.path,
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            error_code="internal_server_error",
            error_type=type(exc).__name__,
        )
        headers = {"X-Request-ID": req_id} if req_id else None
        return _error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Internal server error",
            code="internal_server_error",
            headers=headers,
        )
