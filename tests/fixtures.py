import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.config.settings import get_settings
from tests.utils.db_utils import migrate_to_db
from tests.utils.docker_utils import start_database_container


@pytest.fixture(scope="session", autouse=True)
def db_session():
    database_url = get_settings().test_database_url
    start_database_container()
    engine = create_engine(database_url)

    with engine.begin() as conn:
        migrate_to_db("migrations", "alembic.ini", conn)

    SessionLocal = sessionmaker(autocommit=False, autoflush=True, bind=engine)
    yield SessionLocal
    engine.dispose()
