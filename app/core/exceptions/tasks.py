from app.core.base_exceptions import NotFoundError


class TaskNotFound(NotFoundError):
    """
    Exception for task being not found
    """

    def __init__(self, task_id: int):
        super().__init__(f"Task {task_id} not found")
        self.task_id = task_id
