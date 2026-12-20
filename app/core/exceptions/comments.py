from app.core.base_exceptions import (
    InvalidOperationError, NotFoundError, PermissionDeniedError, ValidationError,
)


class CommentNotFound(NotFoundError):
    def __init__(self, comment_id: int):
        super().__init__(f"Comment {comment_id} not found")


class InvalidCommentData(ValidationError):
    pass


class InvalidReply(InvalidOperationError):
    def __init__(self):
        super().__init__("Replies must belong to a top-level comment")


class CommentPermissionDenied(PermissionDeniedError):
    def __init__(self):
        super().__init__("You do not have permission to modify this comment")
