import time

import httpx
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import URL, create_engine, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import docker
from app.config import settings as settings_module
from app.config.settings import PROJECT_ROOT, Settings
from app.db.db_connection import get_async_session
from app.main import app


@pytest.fixture(scope="session", autouse=True)
def db_session():
    """Override the legacy fixture; integration tests own an isolated database."""
    yield


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture(scope="session")
def integration_database_url():
    """Use a disposable PostgreSQL container, never the user's .env database."""
    try:
        docker_client = docker.from_env()
        docker_client.ping()
    except docker.errors.DockerException as exc:
        pytest.skip(f"Docker is required for PostgreSQL integration tests: {exc}")

    container = None
    engine = None
    try:
        container = docker_client.containers.run(
            "postgres:16.1-alpine3.19",
            detach=True,
            auto_remove=True,
            environment={
                "POSTGRES_USER": "integration",
                "POSTGRES_PASSWORD": "integration-tests-only",
                "POSTGRES_DB": "team_dashboard_test",
            },
            ports={"5432/tcp": ("127.0.0.1", None)},
            tmpfs={"/var/lib/postgresql/data": "rw"},
        )
        deadline = time.monotonic() + 15
        while True:
            container.reload()
            bindings = container.attrs["NetworkSettings"]["Ports"].get("5432/tcp")
            if bindings:
                port = int(bindings[0]["HostPort"])
                break
            if time.monotonic() >= deadline:
                raise RuntimeError("PostgreSQL container port was not published")
            time.sleep(0.1)
        url = URL.create(
            "postgresql+psycopg2",
            username="integration",
            password="integration-tests-only",
            host="127.0.0.1",
            port=port,
            database="team_dashboard_test",
        )
        engine = create_engine(url, connect_args={"connect_timeout": 1})
        deadline = time.monotonic() + 30
        while True:
            try:
                with engine.connect() as connection:
                    connection.execute(text("SELECT 1"))
                break
            except OperationalError:
                if time.monotonic() >= deadline:
                    raise RuntimeError("Integration PostgreSQL did not become ready")
                time.sleep(0.25)

        settings = Settings(
            _env_file=None, dev_database=url.render_as_string(hide_password=False)
        )
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(settings_module, "get_settings", lambda: settings)
            config = Config(str(PROJECT_ROOT / "alembic.ini"), ini_section="devdb")
            command.upgrade(config, "head")
        yield url.set(drivername="postgresql+asyncpg")
    finally:
        if engine is not None:
            engine.dispose()
        if container is not None:
            try:
                container.stop(timeout=5)
            except docker.errors.NotFound:
                pass
        docker_client.close()


@pytest.fixture
async def api_client(integration_database_url):
    engine = create_async_engine(integration_database_url)
    previous = app.dependency_overrides.copy()
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            sessions = async_sessionmaker(
                bind=connection,
                expire_on_commit=False,
                join_transaction_mode="create_savepoint",
            )

            async def get_test_session():
                async with sessions() as session:
                    try:
                        yield session
                        await session.commit()
                    except Exception:
                        await session.rollback()
                        raise

            app.dependency_overrides[get_async_session] = get_test_session
            try:
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://test"
                ) as client:
                    yield client, connection
            finally:
                app.dependency_overrides.clear()
                app.dependency_overrides.update(previous)
                await transaction.rollback()
    finally:
        await engine.dispose()
