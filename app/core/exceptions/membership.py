from app.core.base_exceptions import PermissionDeniedError


class ProjectAccessDenied(PermissionDeniedError):
    def __init__(self, project_id: int):
        super().__init__("You do not have access to this project")
        self.project_id = project_id


class ProjectRoleRequired(PermissionDeniedError):
    def __init__(self, project_id: int):
        super().__init__("You do not have the required role")
        self.project_id = project_id
