from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict

from app.db.task_activity_log import ActivityAction


class TaskActivityLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    actor_name: str | None
    action: ActivityAction
    changes: dict[str, Any] | None
    created_at: datetime
