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
from app.db.tasks import TaskPriority, TaskStatus
from app.main import app


def result(value=None, rows=()):
    response = MagicMock()
    response.scalar_one_or_none.return_value = value
    response.scalar_one.return_value = value
    response.all.return_value = rows
    response.scalars.return_value.all.return_value = rows
    return response


def fake_task(**overrides):
    fields = {
        "id": 3,
        "project_id": 1,
        "sprint_id": None,
        "title": "Task",
        "description": None,
        "status": TaskStatus.TODO,
        "priority": TaskPriority.MEDIUM,
        "assignee_id": None,
        "created_by": 7,
        "story_points": None,
        "due_date": None,
        "created_at": datetime(2026, 1, 1),
        "updated_at": datetime(2026, 1, 1),
        "completed_at": None,
    }
    return SimpleNamespace(**(fields | overrides))


def fake_sprint(**overrides):
    fields = {
        "id": 2,
        "project_id": 1,
        "name": "Sprint",
        "start_date": None,
        "end_date": None,
        "created_at": datetime(2026, 1, 1),
    }
    return SimpleNamespace(**(fields | overrides))


def fake_project(**overrides):
    fields = {
        "id": 1,
        "name": "Project",
        "description": "",
        "created_at": datetime(2026, 1, 1),
        "updated_at": datetime(2026, 1, 1),
    }
    return SimpleNamespace(**(fields | overrides))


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
    ("path", "detail", "code"),
    [
        ("/projects/1", "Project 1 not found", "project_not_found"),
        ("/projects/1/sprints/2", "Sprint with id 2 not found", "sprint_not_found"),
        ("/projects/1/tasks/3", "Task 3 not found", "task_not_found"),
        ("/projects/1/tasks/3/activity", "Task 3 not found", "task_not_found"),
    ],
)
def test_service_not_found_errors_become_404(api_client, path, detail, code):
    client, session = api_client
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.MANAGER)),
        result(),
    ]
    response = client.get(path)
    assert response.status_code == 404
    assert response.json() == {"detail": detail, "code": code}


def test_non_members_are_denied_before_task_lookup(api_client):
    client, session = api_client
    session.execute.return_value = result()
    response = client.get("/projects/1/tasks/3")
    assert response.status_code == 403
    assert response.json() == {
        "detail": "You do not have access to this project",
        "code": "project_access_denied",
    }
    assert session.execute.await_count == 1


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("get", "/projects/1", None),
        ("patch", "/projects/1", {"name": "Renamed"}),
        (
            "post",
            "/projects/1/members",
            {"email": "member@example.com", "role": "team_member"},
        ),
        ("get", "/projects/1/members", None),
        ("post", "/projects/1/sprints", {"name": "Sprint"}),
        ("get", "/projects/1/sprints", None),
        ("patch", "/projects/1/sprints/2", {"name": "Renamed"}),
        ("delete", "/projects/1/sprints/2", None),
        ("post", "/projects/1/tasks", {"title": "Task"}),
        ("get", "/projects/1/tasks", None),
        ("patch", "/projects/1/tasks/3", {"title": "Renamed"}),
        ("patch", "/projects/1/tasks/3/assignee", {"assignee_id": None}),
        ("patch", "/projects/1/tasks/3/sprint/", {"sprint_id": None}),
        ("delete", "/projects/1/tasks/3", None),
        ("get", "/projects/1/tasks/3/activity", None),
    ],
)
def test_non_members_are_denied_across_project_reads_and_mutations(
    api_client, method, path, payload
):
    client, session = api_client
    session.execute.return_value = result()
    response = client.request(method, path, json=payload)
    assert response.status_code == 403
    assert response.json() == {
        "detail": "You do not have access to this project",
        "code": "project_access_denied",
    }
    assert session.execute.await_count == 1
    session.add.assert_not_called()
    session.flush.assert_not_awaited()


@pytest.mark.parametrize(
    ("method", "path", "payload", "expected_status"),
    [
        ("patch", "/projects/1", {"name": "Renamed"}, 200),
        (
            "post",
            "/projects/1/members",
            {"email": "member@example.com", "role": "team_member"},
            201,
        ),
        ("post", "/projects/1/sprints", {"name": "Sprint"}, 201),
        ("patch", "/projects/1/sprints/2", {"name": "Renamed"}, 200),
        ("delete", "/projects/1/sprints/2", None, 204),
        ("post", "/projects/1/tasks", {"title": "Task"}, 201),
        ("patch", "/projects/1/tasks/3", {"title": "Renamed"}, 200),
        ("patch", "/projects/1/tasks/3/assignee", {"assignee_id": None}, 200),
        ("patch", "/projects/1/tasks/3/sprint/", {"sprint_id": None}, 200),
        ("delete", "/projects/1/tasks/3", None, 200),
    ],
)
def test_all_project_members_may_mutate(
    api_client, method, path, payload, expected_status
):
    client, session = api_client

    def execute_query(query, *args, **kwargs):
        sql = str(query)
        if "FROM project_membership" in sql:
            return result(SimpleNamespace(role=UserRole.TEAM_MEMBER))
        if 'FROM "user"' in sql:
            return result(SimpleNamespace(id=8, email="member@example.com"))
        if "FROM projects" in sql:
            return result(fake_project())
        if "FROM sprints" in sql:
            return result(fake_sprint())
        if "FROM task" in sql:
            if "task.title" in sql and "task.id =" not in sql:
                return result(rows=[])
            if "task.title" not in sql:
                return result(rows=[])
            return result(fake_task(assignee_id=8, sprint_id=2))
        return result(rows=[])

    def populate_created(obj):
        if getattr(obj, "id", None) is None:
            obj.id = 11
        if hasattr(obj, "created_at") and getattr(obj, "created_at", None) is None:
            obj.created_at = datetime(2026, 1, 1)
        if hasattr(obj, "updated_at") and getattr(obj, "updated_at", None) is None:
            obj.updated_at = datetime(2026, 1, 1)

    session.execute.side_effect = execute_query
    session.get.return_value = fake_project()
    session.add.side_effect = populate_created

    response = client.request(method, path, json=payload)
    assert response.status_code == expected_status, response.text


def test_invalid_assignee_preserves_400_response(api_client):
    client, session = api_client
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.MANAGER)),
        result(SimpleNamespace(id=3, assignee_id=None)),
        result(),
    ]
    response = client.patch("/projects/1/tasks/3/assignee", json={"assignee_id": 8})
    assert response.status_code == 400
    assert response.json() == {
        "detail": "Assignee is not a member of this project",
        "code": "assignee_not_project_member",
    }


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("post", "/projects/1/tasks", {"title": "Task", "sprint_id": 2}),
        ("patch", "/projects/1/tasks/3/sprint/", {"sprint_id": 2}),
    ],
)
def test_cross_project_sprint_returns_404_response(api_client, method, path, payload):
    client, session = api_client

    def execute_query(query, *args, **kwargs):
        sql = str(query)
        if "FROM project_membership" in sql:
            return result(SimpleNamespace(role=UserRole.TEAM_MEMBER))
        if "FROM projects" in sql:
            return result(SimpleNamespace(id=1))
        if "FROM sprints" in sql:
            return result()
        return result()

    session.execute.side_effect = execute_query
    session.get.side_effect = lambda model, key, **kwargs: (
        SimpleNamespace(id=1)
        if model.__name__ == "Project"
        else SimpleNamespace(id=2, project_id=9)
    )
    response = client.request(method, path, json=payload)
    assert response.status_code == 404
    assert response.json() == {
        "detail": "Sprint with id 2 not found",
        "code": "sprint_not_found",
    }
    session.add.assert_not_called()
    session.flush.assert_not_awaited()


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
        result(rows=[]),
    ]
    response = client.delete("/projects/1/sprints/2")
    assert response.status_code == 204
    assert response.content == b""
    session.delete.assert_awaited_once()


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/projects"),
        ("post", "/projects"),
        ("get", "/projects/1/members"),
        ("get", "/projects/1/sprints"),
        ("delete", "/projects/1/sprints/2"),
        ("get", "/projects/1/tasks"),
        ("delete", "/projects/1/tasks/3"),
        ("get", "/projects/1/tasks/3/activity"),
    ],
)
def test_authentication_is_still_required(method, path):
    with TestClient(app) as client:
        response = client.request(method, path)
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
        "detail": "Provide both start_date and end_date, or neither",
        "code": "sprint_dates_incomplete",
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


@pytest.mark.parametrize(
    ("path", "payload"),
    [
        ("/projects/1/tasks/3/assignee", {"assignee_id": 0}),
        ("/projects/1/tasks/3/assignee", {"assignee_id": -1}),
        ("/projects/1/tasks/3/assignee", {}),
        ("/projects/1/tasks/3/assignee", {"assignee_id": None, "extra": 1}),
        ("/projects/1/tasks/3/sprint/", {"sprint_id": 0}),
        ("/projects/1/tasks/3/sprint/", {"sprint_id": -1}),
        ("/projects/1/tasks/3/sprint/", {}),
        ("/projects/1/tasks/3/sprint/", {"sprint_id": None, "extra": 1}),
    ],
)
def test_invalid_assignment_and_sprint_payloads_rejected_without_writes(
    api_client, path, payload
):
    client, session = api_client
    session.execute.return_value = result(SimpleNamespace(role=UserRole.TEAM_MEMBER))
    response = client.patch(path, json=payload)
    assert response.status_code == 422
    session.add.assert_not_called()
    session.flush.assert_not_awaited()


@pytest.mark.parametrize(
    "path",
    [
        "/projects",
        "/projects/1/members",
        "/projects/1/sprints",
        "/projects/1/tasks",
        "/projects/1/tasks/3/activity",
    ],
)
def test_collection_endpoints_return_pagination_envelope(api_client, path):
    client, session = api_client

    def execute_query(query, *args, **kwargs):
        sql = str(query)
        if "count(" in sql.lower():
            return result(0)
        if "FROM project_membership" in sql and "project_membership.user_id =" in sql:
            return result(SimpleNamespace(role=UserRole.TEAM_MEMBER))
        if "FROM task" in sql and "task.id =" in sql and "task_activity_logs" not in sql:
            return result(fake_task())
        if "FROM projects" in sql and "project_membership" not in sql:
            return result(fake_project())
        return result(rows=[])

    session.execute.side_effect = execute_query
    session.get.return_value = fake_project()
    response = client.get(path, params={"limit": 10, "offset": 5})
    assert response.status_code == 200, response.text
    assert response.json() == {"items": [], "total": 0, "limit": 10, "offset": 5}


@pytest.mark.parametrize(
    "path",
    [
        "/projects",
        "/projects/1/members",
        "/projects/1/sprints",
        "/projects/1/tasks",
        "/projects/1/tasks/3/activity",
    ],
)
@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 101},
        {"offset": -1},
    ],
)
def test_collection_pagination_rejects_invalid_bounds(api_client, path, params):
    client, session = api_client
    session.execute.return_value = result(SimpleNamespace(role=UserRole.TEAM_MEMBER))
    response = client.get(path, params=params)
    assert response.status_code == 422
    session.add.assert_not_called()
    session.flush.assert_not_awaited()
