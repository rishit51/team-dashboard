import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import APIRouter, Depends
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import db_connection
from app.db.db_connection import get_async_session
from app.main import app


def test_commit_completes_before_successful_response_is_sent(monkeypatch):
    events: list[str] = []

    mock_session = MagicMock(spec=AsyncSession)

    async def fake_commit():
        events.append("commit")

    async def fake_rollback():
        events.append("rollback")

    mock_session.commit = AsyncMock(side_effect=fake_commit)
    mock_session.rollback = AsyncMock(side_effect=fake_rollback)

    class SessionContext:
        async def __aenter__(self):
            return mock_session

        async def __aexit__(self, exc_type, exc, tb):
            return False

    monkeypatch.setattr(
        db_connection, "get_async_sessionmaker", lambda: (lambda: SessionContext())
    )

    test_router = APIRouter()

    @test_router.post("/_test/commit-order", status_code=201)
    async def create_item(session: AsyncSession = Depends(get_async_session)):
        assert session is mock_session
        events.append("endpoint")
        return {"ok": True}

    app.include_router(test_router)
    try:
        async def run_asgi():
            body_chunks: list[bytes] = []
            scope = {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "POST",
                "scheme": "http",
                "path": "/_test/commit-order",
                "raw_path": b"/_test/commit-order",
                "query_string": b"",
                "headers": [],
                "client": ("127.0.0.1", 12345),
                "server": ("testserver", 80),
            }

            async def receive():
                return {"type": "http.request", "body": b"", "more_body": False}

            async def send(message):
                if message["type"] == "http.response.start":
                    events.append(f"response.start:{message['status']}")
                elif message["type"] == "http.response.body":
                    body_chunks.append(message.get("body", b""))

            await app(scope, receive, send)
            return json.loads(b"".join(body_chunks))

        payload = asyncio.run(run_asgi())
        assert payload == {"ok": True}
        assert events == ["endpoint", "commit", "response.start:201"]
        mock_session.commit.assert_awaited_once()
        mock_session.rollback.assert_not_awaited()
    finally:
        app.routes[:] = [
            r for r in app.routes if getattr(r, "path", None) != "/_test/commit-order"
        ]
        app.openapi_schema = None


def test_commit_failure_rolls_back_and_returns_500_instead_of_200(monkeypatch):
    mock_session = MagicMock(spec=AsyncSession)
    mock_session.commit = AsyncMock(side_effect=RuntimeError("deferred constraint failure"))
    mock_session.rollback = AsyncMock()

    class SessionContext:
        async def __aenter__(self):
            return mock_session

        async def __aexit__(self, exc_type, exc, tb):
            return False

    monkeypatch.setattr(
        db_connection, "get_async_sessionmaker", lambda: (lambda: SessionContext())
    )

    test_router = APIRouter()

    @test_router.post("/_test/commit-fail", status_code=201)
    async def fail_on_commit(session: AsyncSession = Depends(get_async_session)):
        assert session is mock_session
        return {"ok": True}

    app.include_router(test_router)
    try:
        with TestClient(app, raise_server_exceptions=False) as client:
            response = client.post("/_test/commit-fail")
        assert response.status_code == 500
        assert response.json() == {
            "detail": "Internal server error",
            "code": "internal_server_error",
        }
        mock_session.commit.assert_awaited_once()
        mock_session.rollback.assert_awaited()
    finally:
        app.routes[:] = [
            r for r in app.routes if getattr(r, "path", None) != "/_test/commit-fail"
        ]
        app.openapi_schema = None


def test_endpoint_exception_rolls_back_without_committing(monkeypatch):
    mock_session = MagicMock(spec=AsyncSession)
    mock_session.commit = AsyncMock()
    mock_session.rollback = AsyncMock()

    class SessionContext:
        async def __aenter__(self):
            return mock_session

        async def __aexit__(self, exc_type, exc, tb):
            return False

    monkeypatch.setattr(
        db_connection, "get_async_sessionmaker", lambda: (lambda: SessionContext())
    )

    test_router = APIRouter()

    @test_router.get("/_test/endpoint-fail")
    async def fail_endpoint(session: AsyncSession = Depends(get_async_session)):
        from app.core.exceptions.projects import ProjectNotFound

        raise ProjectNotFound(99)

    app.include_router(test_router)
    try:
        with TestClient(app) as client:
            response = client.get("/_test/endpoint-fail")
        assert response.status_code == 404
        assert response.json() == {
            "detail": "Project 99 not found",
            "code": "project_not_found",
        }
        mock_session.commit.assert_not_awaited()
        mock_session.rollback.assert_awaited()
    finally:
        app.routes[:] = [
            r for r in app.routes if getattr(r, "path", None) != "/_test/endpoint-fail"
        ]
        app.openapi_schema = None


def test_direct_get_async_session_fallback_without_request(monkeypatch):
    mock_session = MagicMock(spec=AsyncSession)
    mock_session.commit = AsyncMock()
    mock_session.rollback = AsyncMock()

    class SessionContext:
        async def __aenter__(self):
            return mock_session

        async def __aexit__(self, exc_type, exc, tb):
            return False

    monkeypatch.setattr(
        db_connection, "get_async_sessionmaker", lambda: (lambda: SessionContext())
    )

    async def exercise():
        gen = get_async_session()
        session = await anext(gen)
        assert session is mock_session
        with pytest.raises(StopAsyncIteration):
            await anext(gen)

    asyncio.run(exercise())
    mock_session.commit.assert_awaited_once()
    mock_session.rollback.assert_not_awaited()
