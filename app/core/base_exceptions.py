# core/exceptions.py
class DomainError(Exception):
    """Base for all expected business-rule failures."""


class NotFoundError(DomainError):
    pass


class ConflictError(DomainError):
    pass


class PermissionDeniedError(DomainError):
    pass


class ValidationError(DomainError):
    pass


class InvalidOperationError(DomainError):
    """The requested operation conflicts with a domain relationship."""
