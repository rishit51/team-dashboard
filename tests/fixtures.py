import os

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from tests.utils.db_utils import migrate_to_db
from tests.utils.docker_utils import start_database_container


@pytest.fixture(scope="session", autouse=True)
def db_session():
    container = start_database_container()
    engine = create_engine(os.environ.get("TEST_DATABASE") or "")

    with engine.begin() as conn:
        migrate_to_db("migrations", "alembic.ini", conn)

    SessionLocal = sessionmaker(autocommit=False, autoflush=True, bind=engine)
    yield SessionLocal
    # container.stop()
    # container.remove()

    engine.dispose()
