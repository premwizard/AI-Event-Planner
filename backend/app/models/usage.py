import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class UsageCount(Base):
    """How often a workspace did something in the current hour. One row each, used again."""

    __tablename__ = "usage_counts"
    __table_args__ = (UniqueConstraint("workspace_id", "action"),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    action: Mapped[str] = mapped_column(String(30))
    hour: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    count: Mapped[int]
