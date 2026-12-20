from app.core.base_exceptions import (
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)


class ProjectAccessDenied(PermissionDeniedError):
    def __init__(self, project_id: int):
        super().__init__("You do not have access to this project")
        self.project_id = project_id


class ProjectRoleRequired(PermissionDeniedError):
    def __init__(self, project_id: int):
        super().__init__("You do not have the required role")
        self.project_id = project_id


class MemberNotFound(NotFoundError):
    def __init__(self, project_id: int, user_id: int):
        super().__init__(f"User {user_id} is not a member of project {project_id}")
        self.project_id = project_id
        self.user_id = user_id


class InvalidMembershipData(ValidationError):
    """Membership input violates supported field constraints."""
