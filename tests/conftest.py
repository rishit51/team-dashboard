import os

os.environ.setdefault("SECRET", "test-only-auth-secret-not-for-production")
os.environ.setdefault("POSTGRES_PASSWORD", "test-only-postgres-password")

from .fixtures import db_session  # noqa: E402, F401
