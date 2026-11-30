from datetime import date, datetime
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.main import app


def result(value=None):
    response = MagicMock()
    response.scalar_one_or_none.return_value = value
    return response


@pytest.fixture
def api_client():
    session = MagicMock(spec=AsyncSession)
    previous = app.dependency_overrides.copy()
    app.dependency_overrides[get_async_session] = lambda: session
    app.dependency_overrides[current_user] = lambda: SimpleNamespace(id=7)
    try:
        with TestClient(app) as client:
            yield client, session
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


@pytest.mark.parametrize(
    ("path", "detail"),
    [
        ("/projects/1", "Project 1 not found"),
        ("/projects/1/sprints/2", "Sprint with id 2 not found"),
        ("/projects/1/tasks/3", "Task 3 not found"),
        ("/projects/1/tasks/3/activity", "Task 3 not found"),
    ],
)
def test_service_not_found_errors_become_404(api_client, path, detail):
    client, session = api_client
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.MANAGER)),
        result(),
    ]
    response = client.get(path)
    assert response.status_code == 404
    assert response.json() == {"detail": detail}


def test_non_members_are_denied_before_task_lookup(api_client):
    client, session = api_client
    session.execute.return_value = result()
    response = client.get("/projects/1/tasks/3")
    assert response.status_code == 403
    assert response.json() == {"detail": "You do not have access to this project"}
    assert session.execute.await_count == 1


def test_manager_only_operation_rejects_team_member(api_client):
    client, session = api_client
    session.execute.return_value = result(SimpleNamespace(role=UserRole.TEAM_MEMBER))
    response = client.delete("/projects/1/tasks/3")
    assert response.status_code == 403
    assert response.json() == {"detail": "You do not have the required role"}
    session.flush.assert_not_awaited()


def test_invalid_assignee_preserves_400_response(api_client):
    client, session = api_client
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.MANAGER)),
        result(SimpleNamespace(id=3, assignee_id=None)),
        result(),
    ]
    response = client.patch("/projects/1/tasks/3/assignee", json={"assignee_id": 8})
    assert response.status_code == 400
    assert response.json() == {"detail": "Assignee is not a member of this project"}


def test_cross_project_sprint_preserves_400_response(api_client):
    client, session = api_client
    session.execute.return_value = result(SimpleNamespace(role=UserRole.MANAGER))
    session.get.side_effect = [SimpleNamespace(id=1), SimpleNamespace(project_id=9)]
    response = client.post("/projects/1/tasks", json={"title": "Task", "sprint_id": 2})
    assert response.status_code == 400
    assert response.json() == {"detail": "Sprint does not belong to this project"}


@pytest.mark.parametrize(
    ("payload", "expected_dates"),
    [
        ({"name": "Renamed"}, ("2026-01-01", "2026-01-10")),
        ({"start_date": None, "end_date": None}, (None, None)),
    ],
)
def test_sprint_patch_distinguishes_omitted_dates_from_null(
    api_client, payload, expected_dates
):
    client, session = api_client
    sprint = SimpleNamespace(
        id=2,
        project_id=1,
        name="Sprint",
        start_date=date(2026, 1, 1),
        end_date=date(2026, 1, 10),
        created_at=datetime(2026, 1, 1),
    )
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.MANAGER)),
        result(sprint),
    ]
    response = client.patch("/projects/1/sprints/2", json=payload)
    assert response.status_code == 200
    assert (
        response.json()["start_date"],
        response.json()["end_date"],
    ) == expected_dates


def test_delete_sprint_returns_empty_204(api_client):
    client, session = api_client
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.MANAGER)),
        result(SimpleNamespace(id=2)),
    ]
    response = client.delete("/projects/1/sprints/2")
    assert response.status_code == 204
    assert response.content == b""
    session.delete.assert_awaited_once()


def test_authentication_is_still_required():
    with TestClient(app) as client:
        response = client.get("/projects/1/tasks")
    assert response.status_code == 401


@pytest.mark.parametrize(
    ("method", "path", "payload", "constraint"),
    [
        ("post", "/projects", {"name": "New", "description": ""}, "projects_name_key"),
        ("patch", "/projects/1", {"name": "New"}, "projects_name_key"),
        (
            "post",
            "/projects/1/sprints",
            {"name": "New"},
            "unique_sprint_name_per_project",
        ),
        (
            "patch",
            "/projects/1/sprints/2",
            {"name": "New"},
            "unique_sprint_name_per_project",
        ),
    ],
)
def test_duplicate_names_become_conflicts(
    api_client, method, path, payload, constraint
):
    client, session = api_client
    record = SimpleNamespace(
        role=UserRole.MANAGER, name="Old", start_date=None, end_date=None
    )
    session.execute.return_value = result(record)
    original = Exception("constraint violation")
    original.constraint_name = constraint
    session.flush.side_effect = IntegrityError("statement", {}, original)
    response = client.request(method, path, json=payload)
    assert response.status_code == 409
    assert "New" in response.json()["detail"]


def test_domain_validation_becomes_422(api_client):
    client, session = api_client
    session.execute.return_value = result(SimpleNamespace(role=UserRole.MANAGER))
    response = client.post(
        "/projects/1/sprints", json={"name": "Sprint", "start_date": "2026-01-01"}
    )
    assert response.status_code == 422
    assert response.json() == {
        "detail": "Provide both start_date and end_date, or neither"
    }
    session.flush.assert_not_awaited()


def test_add_member_returns_existing_membership_shape(api_client):
    client, session = api_client
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.MANAGER)),
        result(SimpleNamespace(id=8, email="member@example.com")),
    ]
    session.get.return_value = SimpleNamespace(name="Project")
    session.add.side_effect = lambda membership: setattr(membership, "id", 11)
    response = client.post(
        "/projects/1/members",
        json={"email": "member@example.com", "role": "team_member"},
    )
    assert response.status_code == 201
    assert response.json() == {
        "id": 11,
        "project_id": 1,
        "user_id": 8,
        "role": "team_member",
    }


@pytest.mark.parametrize(
    "payload",
    [
        {"title": None},
        {"title": ""},
        {"title": "   "},
        {"title": "x" * 256},
        {"status": None},
        {"status": "INVALID"},
        {"priority": None},
        {"story_points": -1},
        {"story_points": 32768},
        {"story_points": 1.5},
        {"story_points": True},
        {"assignee_id": 8},
        {"project_id": 2},
    ],
)
def test_invalid_task_patch_is_rejected_without_writes(api_client, payload):
    client, session = api_client
    session.execute.return_value = result(SimpleNamespace(role=UserRole.MANAGER))
    response = client.patch("/projects/1/tasks/3", json=payload)
    assert response.status_code == 422
    session.add.assert_not_called()
    session.flush.assert_not_awaited()
