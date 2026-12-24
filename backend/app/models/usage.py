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


class SignInTry(Base):
    """Recent sign-in tries for one account from one client. Empty text means all of them.

    Both are hashes, so the table lists no email addresses, also not mistyped or invented ones.
    """

    __tablename__ = "sign_in_tries"
    __table_args__ = (UniqueConstraint("account", "client"),)

    account: Mapped[str] = mapped_column(String(64))
    client: Mapped[str] = mapped_column(String(64))
    count: Mapped[int]
    # After this the count starts again, and the row can be deleted.
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class KnownClient(Base):
    """A client that has signed in to an account, both as hashes. Strangers cannot lock it out."""

    __tablename__ = "known_clients"
    __table_args__ = (UniqueConstraint("account", "client"),)

    account: Mapped[str] = mapped_column(String(64))
    client: Mapped[str] = mapped_column(String(64))
    # Moves on with every sign-in. After this the client is a stranger again.
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
