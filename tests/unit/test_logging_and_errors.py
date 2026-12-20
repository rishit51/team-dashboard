import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import APIRouter, HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.config.logging import REDACTED, configure_logging, get_logger
from app.core.exceptions.projects import ProjectNotFound
from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.main import app


def _parse_json_logs(raw: str) -> list[dict]:
    entries = []
    for line in raw.splitlines():
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            entries.append(json.loads(line))
    return entries


def test_structlog_outputs_json_and_redacts_secrets(capsys):
    configure_logging()
    logger = get_logger("tests.redaction")

    logger.info(
        "secret_check",
        password="plain-password",
        access_token="opaque-token-123",
        authorization="Bearer my-secret-bearer-token",
        secret_obj=SecretStr("super-secret"),
        nested={
            "client_secret": "nested-secret",
            "db_url": "postgresql://postgres:db-secret@localhost:8050/inventory",
            "safe": "visible-value",
        },
        inline="connect with password=inline-secret and token=tok123",
    )

    records = _parse_json_logs(capsys.readouterr().out)
    assert len(records) == 1
    record = records[0]
    assert record["event"] == "secret_check"
    assert record["level"] == "info"
    assert "timestamp" in record
    assert record["password"] == REDACTED
    assert record["access_token"] == REDACTED
    assert record["authorization"] == REDACTED
    assert record["secret_obj"] == REDACTED
    assert record["nested"]["client_secret"] == REDACTED
    assert record["nested"]["db_url"] == f"postgresql://postgres:{REDACTED}@localhost:8050/inventory"
    assert record["nested"]["safe"] == "visible-value"
    assert "inline-secret" not in record["inline"]
    assert "tok123" not in record["inline"]
    assert "plain-password" not in json.dumps(record)
    assert "opaque-token-123" not in json.dumps(record)
    assert "my-secret-bearer-token" not in json.dumps(record)
    assert "super-secret" not in json.dumps(record)
    assert "db-secret" not in json.dumps(record)


def test_request_id_and_structured_json_request_logging(capsys):
    configure_logging()
    with TestClient(app) as client:
        capsys.readouterr()
        res_generated = client.get("/")
        assert res_generated.status_code == 200
        gen_id = res_generated.headers.get("x-request-id")
        assert gen_id

        logs = _parse_json_logs(capsys.readouterr().out)
        assert any(
            entry.get("event") == "request_completed"
            and entry.get("request_id") == gen_id
            and entry.get("method") == "GET"
            and entry.get("path") == "/"
            and entry.get("status_code") == 200
            and isinstance(entry.get("duration_ms"), float)
            for entry in logs
        )

        res_propagated = client.get("/", headers={"X-Request-ID": "req-custom-123"})
        assert res_propagated.headers.get("x-request-id") == "req-custom-123"
        logs2 = _parse_json_logs(capsys.readouterr().out)
        assert any(
            entry.get("event") == "request_completed"
            and entry.get("request_id") == "req-custom-123"
            for entry in logs2
        )


def test_unhandled_exception_logs_json_with_request_id_and_redacted_secrets(capsys):
    configure_logging()
    test_router = APIRouter()

    @test_router.get("/_test/crash")
    def crash():
        raise RuntimeError(
            "boom Bearer crash-token-999 postgresql://user:crash-db-pass@host/db"
        )

    app.include_router(test_router)
    try:
        with TestClient(app, raise_server_exceptions=False) as client:
            capsys.readouterr()
            response = client.get("/_test/crash", headers={"X-Request-ID": "req-500"})

        assert response.status_code == 500
        assert response.headers.get("x-request-id") == "req-500"
        assert response.json() == {
            "detail": "Internal server error",
            "code": "internal_server_error",
        }
        raw_out = capsys.readouterr().out
        assert "crash-token-999" not in raw_out
        assert "crash-db-pass" not in raw_out
        logs = _parse_json_logs(raw_out)
        err_logs = [e for e in logs if e.get("event") == "unhandled_exception"]
        assert len(err_logs) == 1
        assert err_logs[0]["request_id"] == "req-500"
        assert err_logs[0]["status_code"] == 500
        assert err_logs[0]["error_code"] == "internal_server_error"
        assert REDACTED in err_logs[0]["exception"]
    finally:
        app.routes[:] = [
            r for r in app.routes if getattr(r, "path", None) != "/_test/crash"
        ]
        app.openapi_schema = None


def test_standard_error_envelope_preserves_detail_and_adds_code(capsys):
    configure_logging()
    session = MagicMock(spec=AsyncSession)
    res = MagicMock()
    res.scalar_one_or_none.side_effect = [
        SimpleNamespace(role=UserRole.MANAGER),
        None,
    ]
    session.execute.return_value = res

    test_router = APIRouter()

    @test_router.get("/_test/http-code")
    def http_code():
        raise HTTPException(status_code=400, detail="LOGIN_BAD_CREDENTIALS")

    @test_router.get("/_test/domain-not-found")
    def domain_nf():
        raise ProjectNotFound(7)

    app.include_router(test_router)
    previous = app.dependency_overrides.copy()
    app.dependency_overrides[get_async_session] = lambda: session
    app.dependency_overrides[current_user] = lambda: SimpleNamespace(id=7)
    try:
        with TestClient(app) as client:
            r_domain = client.get("/_test/domain-not-found")
            assert r_domain.status_code == 404
            assert r_domain.json() == {
                "detail": "Project 7 not found",
                "code": "project_not_found",
            }

            r_http = client.get("/_test/http-code")
            assert r_http.status_code == 400
            assert r_http.json() == {
                "detail": "LOGIN_BAD_CREDENTIALS",
                "code": "LOGIN_BAD_CREDENTIALS",
            }

            r_val = client.post("/projects", json={})
            assert r_val.status_code == 422
            body = r_val.json()
            assert body["code"] == "validation_error"
            assert isinstance(body["detail"], list)
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)
        app.routes[:] = [
            r
            for r in app.routes
            if getattr(r, "path", None)
            not in {"/_test/http-code", "/_test/domain-not-found"}
        ]
        app.openapi_schema = None
