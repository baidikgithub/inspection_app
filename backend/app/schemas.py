"""Request and response models for the API."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

InspectionStatus = Literal["pending", "passed", "failed", "needs_followup"]
OpType = Literal["create", "update", "delete"]
OpStatus = Literal["applied", "conflict", "rejected"]

Id = Annotated[str, StringConstraints(min_length=1, max_length=64)]
SiteName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Inspector = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
Notes = Annotated[str, StringConstraints(max_length=5000)]


class CreateFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    site_name: SiteName
    inspector: Inspector = ""
    status: InspectionStatus = "pending"
    notes: Notes = ""


class UpdateFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    site_name: SiteName | None = None
    inspector: Inspector | None = None
    status: InspectionStatus | None = None
    notes: Notes | None = None


class InspectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    site_name: str
    inspector: str
    status: str
    notes: str
    deleted: bool
    version: int
    seq: int
    updated_at: str
    updated_by: str
    updated_by_name: str = ""


class SyncOp(BaseModel):
    op_id: Id = Field(description="Client-generated UUID. Used as the idempotency key.")
    type: OpType
    entity_id: Id
    base_version: int | None = Field(
        default=None, description="Server version the client's change was based on. Required for update and delete."
    )
    payload: dict[str, Any] = Field(default_factory=dict)


class SyncRequest(BaseModel):
    client_id: Id = Field(description="Stable per-device ID. Recorded as updated_by.")
    user_name: Inspector = Field(default="", description="Inspector's display name on this device (no login). Recorded as updated_by_name.")
    last_pulled_seq: int = Field(default=0, ge=0)
    ops: list[SyncOp] = Field(default_factory=list, max_length=200)


class OpResult(BaseModel):
    op_id: str
    status: OpStatus
    message: str | None = None
    server_record: InspectionOut | None = None
    # True when the server had already processed this op_id and is replaying the stored result.
    replayed: bool = False


class SyncResponse(BaseModel):
    results: list[OpResult]
    changes: list[InspectionOut]
    server_seq: int


class ChaosSettings(BaseModel):
    fail_rate: float = Field(ge=0, le=1)
    lose_response_rate: float = Field(ge=0, le=1)
    delay_ms: int = Field(ge=0, le=30000)
