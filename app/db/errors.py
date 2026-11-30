from sqlalchemy.exc import IntegrityError


def violates_constraint(error: IntegrityError, constraint: str) -> bool:
    """Read PostgreSQL constraint metadata from asyncpg or psycopg errors."""
    original = error.orig
    while original is not None:
        diagnostic = getattr(original, "diag", None)
        name = getattr(original, "constraint_name", None) or getattr(
            diagnostic, "constraint_name", None
        )
        if name is not None:
            return name == constraint
        original = getattr(original, "__cause__", None)
    return False
