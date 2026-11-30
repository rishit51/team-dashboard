import asyncio
from datetime import date, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.membership import ProjectAccessDenied, ProjectRoleRequired
from app.core.exceptions.projects import AlreadyMember, ProjectExists, ProjectNotFound
from app.core.exceptions.sprints import (
    SprintDatesIncomplete,
    SprintNameTaken,
    SprintNotFound,
    SprintProjectMismatch,
)
from app.core.exceptions.tasks import AssigneeNotProjectMember, TaskNotFound
from app.db.errors import violates_constraint
from app.db.roles import UserRole
from app.db.task_activity_log import ActivityAction
from app.services import (
    membership_services,
    project_services,
    sprint_services,
    task_activity_log_services,
    task_services,
)


def result(value=None, rows=()):
    response = MagicMock()
    response.scalar_one_or_none.return_value = value
    response.scalar_one.return_value = value
    response.all.return_value = rows
    response.scalars.return_value.all.return_value = rows
    return response


def session_with(value=None):
    session = MagicMock(spec=AsyncSession)
    session.execute = AsyncMock(return_value=result(value))
    session.get = AsyncMock(return_value=value)
    return session


def constraint_error(name, *, wrapped=False):
    original = Exception("database constraint failure")
    original.constraint_name = name
    if wrapped:
        adapter = Exception("asyncpg adapter")
        adapter.__cause__ = original
        original = adapter
    return IntegrityError("statement", {}, original)


@pytest.mark.parametrize(
    ("service", "kwargs", "error"),
    [
        (project_services.get_project, {"project_id": 1}, ProjectNotFound),
        (
            sprint_services.get_sprint,
            {"project_id": 1, "sprint_id": 2},
            SprintNotFound,
        ),
        (task_services.get_task, {"project_id": 1, "task_id": 3}, TaskNotFound),
    ],
)
def test_missing_entities_raise_domain_errors(service, kwargs, error):
    with pytest.raises(error):
        asyncio.run(service(session_with(), **kwargs))


def test_task_lookup_is_scoped_to_project_and_excludes_deleted_tasks():
    session = session_with(SimpleNamespace(id=3))
    asyncio.run(task_services.get_task(session, project_id=1, task_id=3))
    query = session.execute.call_args.args[0]
    assert "task.project_id =" in str(query)
    assert "task.deleted_at IS NULL" in str(query)
    assert 1 in query.compile().params.values()


@pytest.mark.parametrize(
    ("project", "sprint", "error"),
    [
        (None, None, ProjectNotFound),
        (SimpleNamespace(id=1), None, SprintNotFound),
        (SimpleNamespace(id=1), SimpleNamespace(project_id=9), SprintProjectMismatch),
    ],
)
def test_create_task_rejects_invalid_project_or_sprint(project, sprint, error):
    session = session_with()
    session.get.side_effect = [project, sprint]
    with pytest.raises(error):
        asyncio.run(
            task_services.create_task(
                session, project_id=1, created_by=7, title="Task", sprint_id=2
            )
        )
    session.add.assert_not_called()


def test_assignment_requires_project_membership():
    task = SimpleNamespace(id=3, assignee_id=None)
    session = session_with()
    session.execute.side_effect = [result(task), result()]
    with pytest.raises(AssigneeNotProjectMember):
        asyncio.run(
            task_services.assign_task(
                session, project_id=1, task_id=3, actor_id=7, assignee_id=8
            )
        )
    assert task.assignee_id is None
    session.add.assert_not_called()


@pytest.mark.parametrize(
    ("membership", "role", "error"),
    [
        (None, None, ProjectAccessDenied),
        (
            SimpleNamespace(role=UserRole.TEAM_MEMBER),
            UserRole.MANAGER,
            ProjectRoleRequired,
        ),
    ],
)
def test_membership_service_enforces_access(membership, role, error):
    with pytest.raises(error):
        asyncio.run(
            membership_services.require_membership(
                session_with(membership), project_id=1, user_id=7, required_role=role
            )
        )


@pytest.mark.parametrize("role", [None, UserRole.MANAGER])
def test_membership_service_returns_authorized_membership(role):
    membership = SimpleNamespace(role=UserRole.MANAGER)
    assert (
        asyncio.run(
            membership_services.require_membership(
                session_with(membership), project_id=1, user_id=7, required_role=role
            )
        )
        is membership
    )


@pytest.mark.parametrize("wrapped", [True, False])
def test_constraint_metadata_handles_driver_wrappers(wrapped):
    error = constraint_error("expected", wrapped=wrapped)
    assert violates_constraint(error, "expected")
    assert not violates_constraint(error, "another_constraint")


def test_constraint_metadata_handles_psycopg_diagnostics():
    original = Exception("constraint violation")
    original.diag = SimpleNamespace(constraint_name="expected")
    error = IntegrityError("statement", {}, original)
    assert violates_constraint(error, "expected")
    assert not violates_constraint(error, "another_constraint")


@pytest.mark.parametrize("operation", ["create", "update"])
@pytest.mark.parametrize("duplicate", [True, False])
def test_project_conflicts_only_translate_name_constraint(operation, duplicate):
    session = session_with(SimpleNamespace(id=1, name="Existing"))
    error = constraint_error("projects_name_key" if duplicate else "other_constraint")
    session.flush.side_effect = error
    call = (
        project_services.create_project(
            session, name="New", description="", creator_id=7
        )
        if operation == "create"
        else project_services.update_project(
            session, project_id=1, updates={"name": "New"}
        )
    )
    with pytest.raises(ProjectExists if duplicate else IntegrityError):
        asyncio.run(call)


@pytest.mark.parametrize("operation", ["create", "update"])
@pytest.mark.parametrize("duplicate", [True, False])
def test_sprint_conflicts_only_translate_name_constraint(operation, duplicate):
    session = session_with(
        SimpleNamespace(id=2, name="Existing", start_date=None, end_date=None)
    )
    session.flush.side_effect = constraint_error(
        "unique_sprint_name_per_project" if duplicate else "other_constraint"
    )
    call = (
        sprint_services.create_sprint(session, project_id=1, name="New")
        if operation == "create"
        else sprint_services.update_sprint(
            session, project_id=1, sprint_id=2, name="New"
        )
    )
    with pytest.raises(SprintNameTaken if duplicate else IntegrityError):
        asyncio.run(call)


@pytest.mark.parametrize("duplicate", [True, False])
def test_membership_conflicts_only_translate_membership_constraint(duplicate):
    session = session_with(SimpleNamespace(id=7, email="user@example.com"))
    session.get.return_value = SimpleNamespace(name="Project")
    session.flush.side_effect = constraint_error(
        "uq_user_project_membership" if duplicate else "other_constraint"
    )
    with pytest.raises(AlreadyMember if duplicate else IntegrityError):
        asyncio.run(
            membership_services.add_member(
                session,
                project_id=1,
                email="user@example.com",
                role=UserRole.TEAM_MEMBER,
            )
        )


def test_partial_sprint_update_preserves_omitted_dates():
    sprint = SimpleNamespace(
        name="Old", start_date=date(2026, 1, 1), end_date=date(2026, 1, 10)
    )
    session = session_with(sprint)
    asyncio.run(
        sprint_services.update_sprint(session, project_id=1, sprint_id=2, name="New")
    )
    assert sprint.name == "New"
    assert sprint.start_date == date(2026, 1, 1)
    assert sprint.end_date == date(2026, 1, 10)


def test_sprint_dates_must_be_cleared_together():
    sprint = SimpleNamespace(
        name="Sprint", start_date=date(2026, 1, 1), end_date=date(2026, 1, 10)
    )
    with pytest.raises(SprintDatesIncomplete):
        asyncio.run(
            sprint_services.update_sprint(
                session_with(sprint), project_id=1, sprint_id=2, start_date=None
            )
        )
    assert sprint.start_date == date(2026, 1, 1)
    asyncio.run(
        sprint_services.update_sprint(
            session_with(sprint),
            project_id=1,
            sprint_id=2,
            start_date=None,
            end_date=None,
        )
    )
    assert sprint.start_date is None and sprint.end_date is None


def test_membership_list_includes_user_identity():
    membership = SimpleNamespace(id=1, project_id=2, user_id=7, role=UserRole.MANAGER)
    session = session_with(SimpleNamespace(id=2))
    session.execute.return_value = result(
        rows=[(membership, "user@example.com", "User")]
    )
    members = asyncio.run(membership_services.list_members(session, project_id=2))
    assert members[0].email == "user@example.com"
    assert members[0].name == "User"
    assert members[0].role == UserRole.MANAGER


def test_activity_list_preserves_nullable_actor_and_changes():
    activity = SimpleNamespace(
        id=1,
        task_id=3,
        action=ActivityAction.MODIFIED,
        changes={"title": {"old": "Old", "new": "New"}},
        created_at=datetime(2026, 1, 1),
    )
    session = session_with()
    session.execute.side_effect = [
        result(SimpleNamespace(id=3)),
        result(rows=[(activity, None)]),
    ]
    activities = asyncio.run(
        task_activity_log_services.list_tasks_activity(session, project_id=1, task_id=3)
    )
    assert activities[0].actor_name is None
    assert activities[0].changes == activity.changes


def test_sprint_list_preserves_pagination_envelope():
    session = session_with()
    session.execute.side_effect = [result(42), result(rows=[])]
    page = asyncio.run(
        sprint_services.get_sprints(session, project_id=1, limit=10, offset=20)
    )
    assert page.model_dump() == {"items": [], "total": 42, "limit": 10, "offset": 20}
