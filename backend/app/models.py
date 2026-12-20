"""Database models.

Change tracking uses a server-assigned, monotonically increasing sequence
number (``seq``) rather than timestamps. Clients pull "everything with
seq > my cursor", which is immune to clock skew between devices and the server.
"""

from datetime import datetime, timezone

from sqlalchemy import Boolean, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Base(DeclarativeBase):
    pass


class Inspection(Base):
    __tablename__ = "inspections"

    # Client-generated UUID, so records created offline never need ID remapping.
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    site_name: Mapped[str] = mapped_column(String(200))
    inspector: Mapped[str] = mapped_column(String(100), default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")
    notes: Mapped[str] = mapped_column(Text, default="")
    # Soft delete, so that other devices learn about the deletion when they pull.
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)

    # Optimistic concurrency: every accepted write increments this.
    version: Mapped[int] = mapped_column(Integer, default=1)
    # Global change cursor for incremental pulls.
    seq: Mapped[int] = mapped_column(Integer, index=True)
    updated_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    # Who made the last change: the device's client_id plus the inspector's display name.
    # There is no login; the name is self-declared on the device and used for attribution only.
    updated_by: Mapped[str] = mapped_column(String(64), default="")
    updated_by_name: Mapped[str] = mapped_column(String(100), default="", server_default="")


class ProcessedOp(Base):
    """Idempotency ledger: one row per operation ID the server has handled.

    If the client retries an operation (for example because the response was
    lost), the stored result is replayed instead of applying the change again.
    """

    __tablename__ = "processed_ops"

    op_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    client_id: Mapped[str] = mapped_column(String(64))
    entity_id: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(20))
    result_json: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class SyncCounter(Base):
    """Single-row table that hands out the next value of ``seq``."""

    __tablename__ = "sync_counter"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    value: Mapped[int] = mapped_column(Integer, default=0)
