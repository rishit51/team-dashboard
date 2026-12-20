import asyncio
from datetime import datetime
from unittest.mock import MagicMock

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.db.base import Base
from app.db.db_connection import get_async_session
from app.db.users import AccessToken, User
from app.main import app
from app.services import user_services


def _build_sqlite_session_override():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(engine, tables=[User.__table__, AccessToken.__table__])
    sync_session = Session(engine, expire_on_commit=False)

    class AsyncSessionAdapter:
        def __init__(self, inner: Session):
            self._inner = inner

        def add(self, obj):
            self._inner.add(obj)

        async def execute(self, statement):
            return self._inner.execute(statement)

        async def get(self, entity, ident):
            return self._inner.get(entity, ident)

        async def flush(self):
            self._inner.flush()

        async def commit(self):
            self._inner.commit()

        async def rollback(self):
            self._inner.rollback()

        async def refresh(self, obj):
            self._inner.refresh(obj)

        async def delete(self, obj):
            self._inner.delete(obj)

    adapter = AsyncSessionAdapter(sync_session)
    return engine, sync_session, adapter


def test_openapi_security_marks_only_authenticated_routes_with_bearer_auth():
    app.openapi_schema = None
    with TestClient(app) as client:
        schema = client.get("/openapi.json").json()

    assert "security" not in schema
    schemes = schema["components"]["securitySchemes"]
    assert list(schemes.keys()) == ["BearerAuth"]
    assert schemes["BearerAuth"]["type"] == "http"
    assert schemes["BearerAuth"]["scheme"] == "bearer"

    paths = schema["paths"]
    assert "security" not in paths["/"]["get"]
    assert "security" not in paths["/auth/login"]["post"]
    assert "security" not in paths["/auth/register"]["post"]

    assert paths["/auth/logout"]["post"]["security"] == [{"BearerAuth": []}]
    assert paths["/users/me"]["get"]["security"] == [{"BearerAuth": []}]
    assert paths["/users/me"]["patch"]["security"] == [{"BearerAuth": []}]
    assert paths["/users/me/password"]["post"]["security"] == [{"BearerAuth": []}]
    assert paths["/projects"]["get"]["security"] == [{"BearerAuth": []}]


def test_open_registration_profile_get_patch_and_password_change():
    engine, sync_session, adapter = _build_sqlite_session_override()
    previous = app.dependency_overrides.copy()

    async def override_session():
        yield adapter

    app.dependency_overrides[get_async_session] = override_session

    async def exercise():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            # Unauthenticated profile access is rejected.
            me_unauth = await client.get("/users/me")
            assert me_unauth.status_code == 401
            assert me_unauth.json()["code"] == "unauthorized"

            # Blank name or short password is rejected on registration.
            bad_name = await client.post(
                "/auth/register",
                json={
                    "email": "alice@example.com",
                    "password": "valid-password-1",
                    "name": "   ",
                },
            )
            assert bad_name.status_code == 422
            assert bad_name.json()["code"] == "validation_error"

            short_pw = await client.post(
                "/auth/register",
                json={
                    "email": "alice@example.com",
                    "password": "short",
                    "name": "Alice",
                },
            )
            assert short_pw.status_code == 400
            assert short_pw.json()["code"] == "REGISTER_INVALID_PASSWORD"

            # Open registration strips name and ignores privilege escalation fields.
            reg = await client.post(
                "/auth/register",
                json={
                    "email": "alice@example.com",
                    "password": "initial-password-1",
                    "name": "  Alice Example  ",
                    "is_superuser": True,
                    "is_verified": True,
                    "is_active": False,
                },
            )
            assert reg.status_code == 201, reg.text
            reg_body = reg.json()
            assert reg_body["email"] == "alice@example.com"
            assert reg_body["name"] == "Alice Example"
            assert reg_body["is_active"] is True
            assert reg_body["is_superuser"] is False
            assert reg_body["is_verified"] is False
            assert "hashed_password" not in reg_body

            # Duplicate email registration fails with standard error envelope.
            dup = await client.post(
                "/auth/register",
                json={
                    "email": "alice@example.com",
                    "password": "another-password-1",
                    "name": "Alice Two",
                },
            )
            assert dup.status_code == 400
            assert dup.json() == {
                "detail": "REGISTER_USER_ALREADY_EXISTS",
                "code": "REGISTER_USER_ALREADY_EXISTS",
            }

            # Register a second user for email collision testing.
            reg2 = await client.post(
                "/auth/register",
                json={
                    "email": "bob@example.com",
                    "password": "bob-password-1",
                    "name": "Bob",
                },
            )
            assert reg2.status_code == 201

            # Login as Alice.
            login_res = await client.post(
                "/auth/login",
                data={
                    "username": "alice@example.com",
                    "password": "initial-password-1",
                },
            )
            assert login_res.status_code == 200
            token = login_res.json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            # GET /users/me returns current profile.
            me = await client.get("/users/me", headers=headers)
            assert me.status_code == 200
            assert me.json()["email"] == "alice@example.com"
            assert me.json()["name"] == "Alice Example"

            # PATCH /users/me updates name and email, ignores superuser escalation.
            patched = await client.patch(
                "/users/me",
                headers=headers,
                json={"name": "  Alice Updated  ", "is_superuser": True},
            )
            assert patched.status_code == 200
            assert patched.json()["name"] == "Alice Updated"
            assert patched.json()["is_superuser"] is False

            # PATCH /users/me rejects blank or null fields and taken emails.
            assert (
                await client.patch("/users/me", headers=headers, json={"name": "  "})
            ).status_code == 422
            assert (
                await client.patch("/users/me", headers=headers, json={"name": None})
            ).status_code == 422
            dup_email = await client.patch(
                "/users/me", headers=headers, json={"email": "bob@example.com"}
            )
            assert dup_email.status_code == 400
            assert dup_email.json()["code"] == "UPDATE_USER_EMAIL_ALREADY_EXISTS"

            incomplete = await client.post(
                "/users/me/password",
                headers=headers,
                json={"current_password": "initial-password-1"},
            )
            assert incomplete.status_code == 422
            assert "initial-password-1" not in incomplete.text

            # Change password via dedicated verified endpoint.
            wrong_cur = await client.post(
                "/users/me/password",
                headers=headers,
                json={
                    "current_password": "wrong-password",
                    "new_password": "new-password-123",
                },
            )
            assert wrong_cur.status_code == 400
            assert wrong_cur.json()["code"] == "invalid_current_password_error"

            weak_new = await client.post(
                "/users/me/password",
                headers=headers,
                json={
                    "current_password": "initial-password-1",
                    "new_password": "123",
                },
            )
            assert weak_new.status_code == 400
            assert weak_new.json()["code"] == "UPDATE_USER_INVALID_PASSWORD"

            changed = await client.post(
                "/users/me/password",
                headers=headers,
                json={
                    "current_password": "initial-password-1",
                    "new_password": "updated-password-1",
                },
            )
            assert changed.status_code == 204
            assert changed.content == b""

            # Old password no longer works; new password works.
            old_login = await client.post(
                "/auth/login",
                data={
                    "username": "alice@example.com",
                    "password": "initial-password-1",
                },
            )
            assert old_login.status_code == 400
            assert old_login.json()["code"] == "LOGIN_BAD_CREDENTIALS"

            new_login = await client.post(
                "/auth/login",
                data={
                    "username": "alice@example.com",
                    "password": "updated-password-1",
                },
            )
            assert new_login.status_code == 200
            new_headers = {"Authorization": f"Bearer {new_login.json()['access_token']}"}

            # Profile edits cannot bypass current-password verification.
            patch_pw = await client.patch(
                "/users/me",
                headers=new_headers,
                json={"password": "patched-password-2"},
            )
            assert patch_pw.status_code == 400

            login_patched = await client.post(
                "/auth/login",
                data={
                    "username": "alice@example.com",
                    "password": "patched-password-2",
                },
            )
            assert login_patched.status_code == 400

            # Logout revokes the token.
            logout_res = await client.post("/auth/logout", headers=new_headers)
            assert logout_res.status_code in (200, 204)
            after_logout = await client.get("/users/me", headers=new_headers)
            assert after_logout.status_code == 401

            # Verify search_users returns active matches and escapes wildcards.
            matches = await user_services.search_users(adapter, "Alice")
            assert [u.email for u in matches] == ["alice@example.com"]
            assert await user_services.search_users(adapter, "   ") == []
            assert await user_services.search_users(adapter, "%") == []

    try:
        asyncio.run(exercise())
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)
        sync_session.close()
        engine.dispose()
