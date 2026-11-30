from app.core.base_exceptions import (
    InvalidOperationError,
    NotFoundError,
    ValidationError,
)


class InvalidTaskData(ValidationError):
    """Task input violates the supported fields or persistence constraints."""


class TaskNotFound(NotFoundError):
    """
    Exception for task being not found
    """

    def __init__(self, task_id: int):
        super().__init__(f"Task {task_id} not found")
        self.task_id = task_id


class AssigneeNotProjectMember(InvalidOperationError):
    def __init__(self, user_id: int, project_id: int):
        super().__init__("Assignee is not a member of this project")
        self.user_id = user_id
        self.project_id = project_id
