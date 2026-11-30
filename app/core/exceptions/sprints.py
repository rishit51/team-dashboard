from datetime import date

from app.core.base_exceptions import (
    ConflictError,
    InvalidOperationError,
    NotFoundError,
    ValidationError,
)


class SprintProjectMismatch(InvalidOperationError):
    def __init__(self, sprint_id: int, project_id: int):
        super().__init__("Sprint does not belong to this project")
        self.sprint_id = sprint_id
        self.project_id = project_id


class SprintDurationError(ValidationError):
    def __init__(self, start_date: date, end_date: date):
        super().__init__(
            f"Start date {start_date} cannot be greater than equal to "
            f"End date {end_date}"
        )
        self.start_date = start_date
        self.end_date = end_date


class SprintNotFound(NotFoundError):
    def __init__(self, sprint_id: int):
        super().__init__(f"Sprint with id {sprint_id} not found")


class SprintNameEmpty(ValidationError):
    def __init__(self):
        super().__init__("Sprint name cannot be empty")


class SprintDatesIncomplete(ValidationError):
    def __init__(self):
        super().__init__("Provide both start_date and end_date, or neither")


class SprintNameTaken(ConflictError):
    def __init__(self, sprint_name: str, project_id: int):
        super().__init__(
            f"Sprint named {sprint_name} already exisits in Project {project_id}"
        )
