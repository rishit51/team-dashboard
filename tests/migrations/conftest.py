import time

import docker
import pytest
from sqlalchemy import URL, create_engine, text
from sqlalchemy.exc import OperationalError


@pytest.fixture(scope="session", autouse=True)
def db_session():
    """Override the root fixture; migration tests manage disposable containers."""
    yield


@pytest.fixture(scope="function")
def disposable_postgres_url():
    """Spin up an isolated, ephemeral PostgreSQL 16 container per test."""
    try:
        docker_client = docker.from_env()
        docker_client.ping()
    except docker.errors.DockerException as exc:
        pytest.skip(f"Docker is required for PostgreSQL migration tests: {exc}")

    container = None
    engine = None
    try:
        container = docker_client.containers.run(
            "postgres:16.1-alpine3.19",
            detach=True,
            auto_remove=True,
            environment={
                "POSTGRES_USER": "migration_test",
                "POSTGRES_PASSWORD": "migration-tests-only",
                "POSTGRES_DB": "migration_test_db",
            },
            ports={"5432/tcp": ("127.0.0.1", None)},
            tmpfs={"/var/lib/postgresql/data": "rw"},
        )
        port = None
        for _ in range(40):
            container.reload()
            ports = container.attrs["NetworkSettings"]["Ports"].get("5432/tcp")
            if ports:
                port = int(ports[0]["HostPort"])
                break
            time.sleep(0.1)
        if port is None:
            raise RuntimeError("Disposable PostgreSQL port binding did not appear")

        url = URL.create(
            "postgresql+psycopg2",
            username="migration_test",
            password="migration-tests-only",
            host="127.0.0.1",
            port=port,
            database="migration_test_db",
        )
        engine = create_engine(url, connect_args={"connect_timeout": 1})
        deadline = time.monotonic() + 30
        while True:
            try:
                with engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
                break
            except OperationalError:
                if time.monotonic() >= deadline:
                    raise RuntimeError("Disposable PostgreSQL did not become ready")
                time.sleep(0.25)

        yield url
    finally:
        if engine is not None:
            engine.dispose()
        if container is not None:
            try:
                container.stop(timeout=5)
            except docker.errors.NotFound:
                pass
        docker_client.close()
