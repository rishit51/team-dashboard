import warnings
from datetime import datetime, timezone

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, configure_mappers

from app.config import settings as settings_module
from app.config.settings import PROJECT_ROOT, Settings
from app.db import Base, Comment, Project, Sprint, Task, User
from app.db.errors import violates_constraint
from app.db.tasks import TaskStatus

PREV_REVISION = "91ac40b5e201"
NEW_REVISION = "c4f8e1a2b3d4"


def _alembic_config(url, monkeypatch) -> Config:
    settings = Settings(
        _env_file=None,
        dev_database=url.render_as_string(hide_password=False),
        secret="migration-test-secret",
    )
    monkeypatch.setattr(settings_module, "get_settings", lambda: settings)
    return Config(str(PROJECT_ROOT / "alembic.ini"), ini_section="devdb")


def test_single_head_and_upgrade_downgrade_and_schema_parity(
    disposable_postgres_url, monkeypatch
):
    config = _alembic_config(disposable_postgres_url, monkeypatch)
    script = ScriptDirectory.from_config(config)
    assert script.get_heads() == [NEW_REVISION]
    assert script.get_revision(NEW_REVISION).down_revision == PREV_REVISION

    command.upgrade(config, "head")
    command.downgrade(config, PREV_REVISION)
    command.upgrade(config, "head")

    engine = create_engine(disposable_postgres_url)
    try:
        with engine.connect() as conn:
            mc = MigrationContext.configure(
                conn,
                opts={"compare_type": True, "compare_server_default": True},
            )
            diffs = compare_metadata(mc, Base.metadata)
            assert diffs == []

            inspector = inspect(conn)
            project_cols = {c["name"]: c for c in inspector.get_columns("projects")}
            assert "archived_at" in project_cols
            assert project_cols["archived_at"]["nullable"] is True
            assert project_cols["archived_at"]["type"].timezone is True

            for table, cols in (
                ("projects", ("created_at", "updated_at", "archived_at")),
                ("user", ("created_at", "updated_at", "deactivated_at")),
                ("sprints", ("created_at", "updated_at")),
                ("task", ("created_at", "updated_at", "completed_at", "deleted_at")),
                ("comments", ("created_at", "updated_at", "deleted_at")),
                ("task_activity_logs", ("created_at",)),
            ):
                table_cols = {c["name"]: c for c in inspector.get_columns(table)}
                for col in cols:
                    assert table_cols[col]["type"].timezone is True, (table, col)
    finally:
        engine.dispose()


def test_naive_utc_migration_and_done_backfill_under_non_utc_session(
    disposable_postgres_url, monkeypatch
):
    config = _alembic_config(disposable_postgres_url, monkeypatch)
    command.upgrade(config, PREV_REVISION)

    engine = create_engine(
        disposable_postgres_url,
        connect_args={"options": "-c timezone=Asia/Kolkata"},
    )
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO \"user\" (id, created_at, updated_at, deactivated_at, name, email, hashed_password, is_active, is_superuser, is_verified) "
                    "VALUES (1, '2026-06-15 10:30:00', '2026-06-15 11:00:00', '2026-06-15 12:00:00', 'U', 'u@example.com', 'h', true, false, false)"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO projects (id, name, description, created_at, updated_at) "
                    "VALUES (1, 'P', 'D', '2026-06-15 10:30:00', '2026-06-15 11:00:00')"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO sprints (id, name, project_id, created_at, updated_at) "
                    "VALUES (1, 'S1', 1, '2026-06-15 10:30:00', '2026-06-15 11:00:00')"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO task (id, project_id, sprint_id, title, status, priority, created_by, created_at, updated_at, completed_at, deleted_at) "
                    "VALUES "
                    "(1, 1, 1, 'Done missing ts', 'DONE', 'MEDIUM', 1, '2026-06-15 10:30:00', '2026-06-15 11:00:00', NULL, NULL), "
                    "(2, 1, NULL, 'Todo stale ts', 'TODO', 'MEDIUM', 1, '2026-06-15 10:30:00', '2026-06-15 11:00:00', '2026-06-15 12:00:00', '2026-06-15 13:00:00')"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO comments (id, task_id, author_id, body, parent_id, created_at, updated_at, deleted_at) "
                    "VALUES (1, 1, 1, 'Root', NULL, '2026-06-15 10:30:00', '2026-06-15 11:00:00', '2026-06-15 12:00:00')"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO task_activity_logs (id, task_id, actor_id, action, created_at) "
                    "VALUES (1, 1, 1, 'CREATED', '2026-06-15 10:30:00')"
                )
            )

        # Force non-UTC session timezone during migration upgrade via PGOPTIONS
        monkeypatch.setenv("PGOPTIONS", "-c timezone=Asia/Kolkata")
        command.upgrade(config, NEW_REVISION)

        expected_created = datetime(2026, 6, 15, 10, 30, 0, tzinfo=timezone.utc)
        expected_updated = datetime(2026, 6, 15, 11, 0, 0, tzinfo=timezone.utc)

        with engine.connect() as conn:
            for query in (
                'SELECT created_at, updated_at FROM "user" WHERE id = 1',
                "SELECT created_at, updated_at FROM projects WHERE id = 1",
                "SELECT created_at, updated_at FROM sprints WHERE id = 1",
                "SELECT created_at, updated_at FROM comments WHERE id = 1",
            ):
                created_at, updated_at = conn.execute(text(query)).one()
                assert created_at.astimezone(timezone.utc) == expected_created
                assert updated_at.astimezone(timezone.utc) == expected_updated

            log_ts = conn.execute(
                text("SELECT created_at FROM task_activity_logs WHERE id = 1")
            ).scalar_one()
            assert log_ts.astimezone(timezone.utc) == expected_created

            done_completed, todo_completed, todo_deleted = (
                conn.execute(
                    text("SELECT completed_at FROM task WHERE id = 1")
                ).scalar_one(),
                conn.execute(
                    text("SELECT completed_at FROM task WHERE id = 2")
                ).scalar_one(),
                conn.execute(
                    text("SELECT deleted_at FROM task WHERE id = 2")
                ).scalar_one(),
            )
            assert done_completed.astimezone(timezone.utc) == expected_updated
            assert todo_completed is None
            assert todo_deleted.astimezone(timezone.utc) == datetime(
                2026, 6, 15, 13, 0, 0, tzinfo=timezone.utc
            )

        # Downgrade preserves naive UTC clock values regardless of session timezone
        command.downgrade(config, PREV_REVISION)
        with engine.connect() as conn:
            raw_created = conn.execute(
                text("SELECT created_at FROM projects WHERE id = 1")
            ).scalar_one()
            assert raw_created == datetime(2026, 6, 15, 10, 30, 0)
    finally:
        engine.dispose()


def test_composite_fks_deletion_semantics_done_check_and_orm_mappers(
    disposable_postgres_url, monkeypatch
):
    config = _alembic_config(disposable_postgres_url, monkeypatch)
    command.upgrade(config, "head")

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        configure_mappers()

    engine = create_engine(disposable_postgres_url)
    try:
        with Session(engine) as session:
            user = User(
                email="owner@example.com",
                name="Owner",
                hashed_password="hash",
            )
            p1 = Project(name="P1", description="")
            p2 = Project(name="P2", description="")
            session.add_all([user, p1, p2])
            session.flush()
            assert p1.archived_at is None
            p2.archived_at = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)
            session.flush()

            s1 = Sprint(name="S1", project_id=p1.id)
            s2 = Sprint(name="S2", project_id=p2.id)
            session.add_all([s1, s2])
            session.flush()

            # Same-project sprint succeeds
            t1 = Task(
                project_id=p1.id,
                sprint_id=s1.id,
                created_by=user.id,
                title="Valid",
            )
            session.add(t1)
            session.flush()

            # Unsetting sprint via ORM relationship clears sprint_id only, preserving project_id
            t1.sprint = None
            session.flush()
            assert t1.project_id == p1.id
            assert t1.sprint_id is None

            # Re-assign same-project sprint via ORM
            t1.sprint = s1
            session.flush()
            assert t1.sprint_id == s1.id
            session.commit()

        with Session(engine) as session:
            user = session.query(User).one()
            p1 = session.query(Project).filter_by(name="P1").one()
            p2 = session.query(Project).filter_by(name="P2").one()
            s1 = session.query(Sprint).filter_by(name="S1").one()
            s2 = session.query(Sprint).filter_by(name="S2").one()

            assert p2.archived_at == datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)
            assert p1.created_at.tzinfo is not None

            # Cross-project sprint is rejected by composite FK
            bad_task = Task(
                project_id=p1.id,
                sprint_id=s2.id,
                created_by=user.id,
                title="Cross project",
            )
            session.add(bad_task)
            with pytest.raises(IntegrityError) as exc_info:
                session.flush()
            assert violates_constraint(exc_info.value, "fk_task_sprint_project")
            session.rollback()

        with Session(engine) as session:
            p2 = session.query(Project).filter_by(name="P2").one()
            t1 = session.query(Task).filter_by(title="Valid").one()
            t1.project_id = p2.id
            with pytest.raises(IntegrityError) as exc_info:
                session.flush()
            assert violates_constraint(exc_info.value, "fk_task_sprint_project")
            session.rollback()

        # Re-open cleanly to test DONE check, reply FK, and deletion semantics
        with Session(engine) as session:
            user = session.query(User).one()
            p1 = session.query(Project).filter_by(name="P1").one()
            p2 = session.query(Project).filter_by(name="P2").one()
            s1 = session.query(Sprint).filter_by(name="S1").one()
            s2 = session.query(Sprint).filter_by(name="S2").one()

            # DONE without completed_at rejected
            session.add(
                Task(
                    project_id=p1.id,
                    created_by=user.id,
                    title="Bad done",
                    status=TaskStatus.DONE,
                    completed_at=None,
                )
            )
            with pytest.raises(IntegrityError) as exc_info:
                session.flush()
            assert violates_constraint(exc_info.value, "ck_task_done_completed_at")
            session.rollback()

        with Session(engine) as session:
            user = session.query(User).one()
            p1 = session.query(Project).filter_by(name="P1").one()
            # Non-DONE with completed_at rejected
            session.add(
                Task(
                    project_id=p1.id,
                    created_by=user.id,
                    title="Bad todo",
                    status=TaskStatus.CANCELLED,
                    completed_at=datetime.now(timezone.utc),
                )
            )
            with pytest.raises(IntegrityError) as exc_info:
                session.flush()
            assert violates_constraint(exc_info.value, "ck_task_done_completed_at")
            session.rollback()

        with Session(engine) as session:
            user = session.query(User).one()
            p1 = session.query(Project).filter_by(name="P1").one()
            s1 = session.query(Sprint).filter_by(name="S1").one()

            t1 = Task(
                project_id=p1.id,
                sprint_id=s1.id,
                created_by=user.id,
                title="T1",
                status=TaskStatus.DONE,
                completed_at=datetime.now(timezone.utc),
            )
            t2 = Task(project_id=p1.id, created_by=user.id, title="T2")
            session.add_all([t1, t2])
            session.flush()

            root = Comment(task_id=t1.id, author_id=user.id, body="Root")
            session.add(root)
            session.flush()

            # Same-task reply works and ORM parent=None keeps task_id
            reply = Comment(
                task_id=t1.id, author_id=user.id, body="Reply", parent=root
            )
            session.add(reply)
            session.flush()
            assert reply.parent_id == root.id

            reply.parent = None
            session.flush()
            assert reply.parent_id is None
            assert reply.task_id == t1.id

            reply.parent = root
            session.flush()
            session.commit()

        with Session(engine) as session:
            user = session.query(User).one()
            t2 = session.query(Task).filter_by(title="T2").one()
            root = session.query(Comment).filter_by(body="Root").one()
            # Cross-task reply is rejected by composite FK
            session.add(
                Comment(
                    task_id=t2.id,
                    author_id=user.id,
                    body="Cross task reply",
                    parent_id=root.id,
                )
            )
            with pytest.raises(IntegrityError) as exc_info:
                session.flush()
            assert violates_constraint(exc_info.value, "fk_comments_parent_id")
            session.rollback()

        # Verify deletion semantics:
        # 1) Deleting Sprint sets task.sprint_id = NULL without deleting task
        # 2) Deleting parent Comment cascades and deletes child reply
        # 3) Deleting Project cascades cleanly across sprints & tasks
        with Session(engine) as session:
            t1_id = session.query(Task).filter_by(title="T1").one().id
            root_id = session.query(Comment).filter_by(body="Root").one().id
            s1_id = session.query(Sprint).filter_by(name="S1").one().id

            session.execute(text("DELETE FROM sprints WHERE id = :id"), {"id": s1_id})
            session.flush()
            t1_row = session.execute(
                text("SELECT project_id, sprint_id FROM task WHERE id = :id"),
                {"id": t1_id},
            ).one()
            assert t1_row[0] is not None
            assert t1_row[1] is None

            session.execute(
                text("DELETE FROM comments WHERE id = :id"), {"id": root_id}
            )
            session.flush()
            remaining_comments = session.execute(
                text("SELECT count(*) FROM comments WHERE task_id = :tid"),
                {"tid": t1_id},
            ).scalar_one()
            assert remaining_comments == 0

            p1_id = session.query(Project).filter_by(name="P1").one().id
            s_extra = Sprint(name="S-extra", project_id=p1_id)
            session.add(s_extra)
            session.flush()
            session.add(
                Task(
                    project_id=p1_id,
                    sprint_id=s_extra.id,
                    created_by=session.query(User).one().id,
                    title="Cascade task",
                )
            )
            session.commit()

        with Session(engine) as session:
            p1_id = session.query(Project).filter_by(name="P1").one().id
            session.execute(text("DELETE FROM projects WHERE id = :id"), {"id": p1_id})
            session.commit()
            assert (
                session.execute(
                    text("SELECT count(*) FROM task WHERE project_id = :id"),
                    {"id": p1_id},
                ).scalar_one()
                == 0
            )
            assert (
                session.execute(
                    text("SELECT count(*) FROM sprints WHERE project_id = :id"),
                    {"id": p1_id},
                ).scalar_one()
                == 0
            )
    finally:
        engine.dispose()
