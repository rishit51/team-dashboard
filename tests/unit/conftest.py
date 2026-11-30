import pytest


@pytest.fixture(scope="session", autouse=True)
def db_session():
    """Unit tests use explicit session doubles and never start Docker."""
    yield
