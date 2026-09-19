from app.core.base_exceptions import NotFoundError


class UserNotFound(NotFoundError):
    def __init__(self, email: str):
        super().__init__(f"User with email: {email} not found")
        self.email = email
