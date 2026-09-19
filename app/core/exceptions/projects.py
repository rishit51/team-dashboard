from app.core.base_exceptions import ConflictError, NotFoundError


class ProjectNotFound(NotFoundError):
    """
    Exception for not relevant project being found
    """

    def __init__(self, project_id: int):
        super().__init__(f"Project {project_id} not found")
        self.project_id = project_id


class AlreadyMember(ConflictError):
    def __init__(self, project_name: str, user_email: str):
        super().__init__(
            f"User {user_email} is already a member of project {project_name}"
        )
        self.project_name = project_name
        self.user_email = user_email


class ProjectExists(ConflictError):
    def __init__(self, project_name: str):
        super().__init__(f"Project {project_name} is already existing")
        self.project_name = project_name
