import alembic.config
from alembic import command


def migrate_to_db(script_location, alembic_ini, session=None, revision="head"):
    config = alembic.config.Config(alembic_ini)
    if session:
        config.config_ini_section = "testdb"

    command.upgrade(config, revision)
