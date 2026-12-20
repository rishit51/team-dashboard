import re
from datetime import datetime, timezone

from pydantic import ValidationError as SchemaValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.exceptions.comments import (
    CommentNotFound,
    CommentPermissionDenied,
    InvalidCommentData,
    InvalidReply,
)
from app.core.exceptions.tasks import TaskNotFound
from app.db.comments import Comment
from app.db.roles import ProjectMembership
from app.db.tasks import Task
from app.db.users import User
from app.schemas.comments import CommentCreate, CommentList, CommentRead, CommentUpdate
from app.services.membership_services import require_membership
from app.services.task_services import get_task


def _validate(schema, values):
    try:
        return schema.model_validate(values).model_dump()
    except SchemaValidationError as exc:
        raise InvalidCommentData("; ".join(error["msg"] for error in exc.errors())) from exc


def _utc_now_for(column) -> datetime:
    now = datetime.now(timezone.utc)
    if not getattr(getattr(column, "type", None), "timezone", False):
        return now.replace(tzinfo=None)
    return now


MENTION_PATTERN = re.compile(r"@\[([^\]\r\n]+)\]\(user:([1-9][0-9]*)\)")


async def _validate_mentions(session: AsyncSession, *, project_id: int, body: str) -> str:
    """Resolve stable mention IDs against this project and canonicalize their labels."""
    raw_ids = {match[2] for match in MENTION_PATTERN.finditer(body)}
    if any(len(user_id) > 10 for user_id in raw_ids):
        raise InvalidCommentData("Mentioned users must be members of this project")
    ids = {int(user_id) for user_id in raw_ids}
    if not ids:
        return body
    # User IDs are database integers. Avoid passing out-of-range input to the driver.
    if any(user_id > 2147483647 for user_id in ids):
        raise InvalidCommentData("Mentioned users must be members of this project")
    rows = await session.execute(
        select(User.id, User.name, User.email)
        .join(ProjectMembership, ProjectMembership.user_id == User.id)
        .where(ProjectMembership.project_id == project_id, User.id.in_(ids))
    )
    labels = {user_id: re.sub(r"[\]\r\n]", " ", name).strip() or email
              for user_id, name, email in rows.all()}
    if ids - labels.keys():
        raise InvalidCommentData("Mentioned users must be members of this project")
    return MENTION_PATTERN.sub(lambda match: f"@[{labels[int(match[2])]}](user:{match[2]})", body)


async def _lock_task(session: AsyncSession, *, project_id: int, task_id: int) -> Task:
    result = await session.execute(
        select(Task)
        .where(Task.id == task_id, Task.project_id == project_id, Task.deleted_at.is_(None))
        .with_for_update()
    )
    task = result.scalar_one_or_none()
    if task is None:
        raise TaskNotFound(task_id)
    return task


async def _get_comment(
    session: AsyncSession, *, task_id: int, comment_id: int, for_update: bool = False
) -> Comment:
    stmt = select(Comment).where(Comment.id == comment_id, Comment.task_id == task_id)
    if for_update:
        stmt = stmt.with_for_update()
    result = await session.execute(stmt)
    comment = result.scalar_one_or_none()
    if comment is None:
        raise CommentNotFound(comment_id)
    return comment


async def create_comment(
    session: AsyncSession, *, project_id: int, task_id: int, author_id: int,
    body: str, parent_id: int | None = None,
) -> Comment:
    """Create a comment or one-level reply for an active project member."""
    fields = _validate(CommentCreate, {"body": body, "parent_id": parent_id})
    await require_membership(session, project_id=project_id, user_id=author_id, write=True)
    await _lock_task(session, project_id=project_id, task_id=task_id)
    if fields["parent_id"] is not None:
        parent = await _get_comment(
            session, task_id=task_id, comment_id=fields["parent_id"], for_update=True
        )
        if parent.parent_id is not None:
            raise InvalidReply()
    fields["body"] = await _validate_mentions(session, project_id=project_id, body=fields["body"])
    # Deleted parents remain thread placeholders and can still receive replies.
    comment = Comment(task_id=task_id, author_id=author_id, **fields)
    session.add(comment)
    await session.flush()
    await session.refresh(comment)
    return comment


async def list_comments(
    session: AsyncSession, *, project_id: int, task_id: int,
    parent_id: int | None = None, limit: int = 50, offset: int = 0,
    actor_id: int | None = None,
) -> CommentList:
    """Page top-level threads, or replies to one root; include deletion placeholders."""
    if parent_id is not None and parent_id <= 0:
        raise InvalidCommentData("parent_id must be greater than 0")
    if limit < 1 or limit > 100:
        raise InvalidCommentData("limit must be between 1 and 100")
    if offset < 0:
        raise InvalidCommentData("offset must be greater than or equal to 0")
    if actor_id is not None:
        await require_membership(session, project_id=project_id, user_id=actor_id)
    await get_task(session, project_id=project_id, task_id=task_id)
    if parent_id is not None:
        parent = await _get_comment(session, task_id=task_id, comment_id=parent_id)
        if parent.parent_id is not None:
            raise InvalidReply()
    scope = (Comment.task_id == task_id, Comment.parent_id == parent_id)
    total = (await session.execute(select(func.count()).select_from(Comment).where(*scope))).scalar_one()
    reply = aliased(Comment)
    reply_count = (
        select(func.count(reply.id))
        .where(reply.parent_id == Comment.id, reply.task_id == Comment.task_id)
        .correlate(Comment).scalar_subquery()
    )
    rows = await session.execute(
        select(Comment, User.name, reply_count)
        .join(User, User.id == Comment.author_id)
        .where(*scope)
        .order_by(Comment.created_at.asc(), Comment.id.asc())
        .limit(limit).offset(offset)
    )
    return CommentList(
        items=[CommentRead(
            id=comment.id, task_id=comment.task_id, author_id=comment.author_id,
            parent_id=comment.parent_id,
            body="Comment deleted" if comment.deleted_at else comment.body,
            created_at=comment.created_at, updated_at=comment.updated_at,
            deleted_at=comment.deleted_at, author_name=name, reply_count=count,
        ) for comment, name, count in rows.all()],
        total=total, limit=limit, offset=offset,
    )


async def update_comment(
    session: AsyncSession, *, project_id: int, task_id: int,
    comment_id: int, actor_id: int, body: str,
) -> Comment:
    """Allow only the comment author (in an active project) to edit a comment."""
    fields = _validate(CommentUpdate, {"body": body})
    await require_membership(session, project_id=project_id, user_id=actor_id, write=True)
    await get_task(session, project_id=project_id, task_id=task_id)
    comment = await _get_comment(session, task_id=task_id, comment_id=comment_id, for_update=True)
    if comment.deleted_at is not None:
        raise CommentNotFound(comment_id)
    if comment.author_id != actor_id:
        raise CommentPermissionDenied()
    comment.body = await _validate_mentions(session, project_id=project_id, body=fields["body"])
    await session.flush()
    await session.refresh(comment)
    return comment


async def delete_comment(
    session: AsyncSession, *, project_id: int, task_id: int,
    comment_id: int, actor_id: int,
) -> None:
    """Soft-delete a comment; any active project member may delete any comment."""
    await require_membership(session, project_id=project_id, user_id=actor_id, write=True)
    await get_task(session, project_id=project_id, task_id=task_id)
    comment = await _get_comment(session, task_id=task_id, comment_id=comment_id, for_update=True)
    if comment.deleted_at is None:
        comment.deleted_at = _utc_now_for(Comment.deleted_at)
        comment.body = ""  # Retain the thread structure, not the deleted content.
        await session.flush()
