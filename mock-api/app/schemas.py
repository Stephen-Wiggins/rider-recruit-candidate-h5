from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

JobType = Literal["fulltime", "parttime", "undecided"]
HealthCertStatus = Literal["none", "holding", "processing", "unknown"]
CandidateStatus = Literal[
    "new",
    "collecting",
    "complete",
    "booked",
    "interviewed",
    "hired",
    "rejected",
    "handoff",
]
BookingStatus = Literal["booked", "cancelled", "done", "no_show"]
AgentAction = Literal["show_stations", "booking_confirmed", "handoff", "end_minor"]


class ErrorBody(BaseModel):
    code: str
    message: str


class ConsentInfo(BaseModel):
    consent_version: str = Field(..., min_length=1, max_length=64)
    consent_at: str = Field(..., min_length=10, max_length=64)
    source_channel: str = Field(default="direct", max_length=64)


class Candidate(BaseModel):
    id: str
    name_token: str | None = None
    phone_token: str | None = None
    name_masked: str | None = None
    phone_masked: str | None = None
    birth_ym: str | None = None
    area_text: str | None = None
    job_type: JobType | None = None
    has_ebike: bool | None = None
    start_text: str | None = None
    experience_text: str | None = None
    health_cert: HealthCertStatus = "unknown"
    source_channel: str = "direct"
    station_id: str | None = None
    status: CandidateStatus = "new"
    consent_version: str
    consent_at: str
    retention_until: str
    created_at: str
    updated_at: str


class Station(BaseModel):
    id: str
    name: str
    lat: float
    lng: float
    open_quota: int
    distance_km: float
    address: str
    virtual_phone: str
    arrival_notes: list[str]
    slots: list[str]


class Booking(BaseModel):
    id: str
    candidate_id: str
    station_id: str
    station_name: str
    slot_start: str
    status: BookingStatus
    address: str
    lat: float
    lng: float
    virtual_phone: str
    arrival_notes: list[str]
    created_at: str
    updated_at: str


class ProgressInfo(BaseModel):
    done: int
    total: int = 7
    fields: list[str]


class PolicyCard(BaseModel):
    title: str
    answer: str
    citation: str
    effective_date: str
    disclaimer: str


class ChatMessageRecord(BaseModel):
    id: str
    role: Literal["user", "assistant", "system"]
    text: str
    created_at: str
    quick_replies: list[str] = Field(default_factory=list)
    actions: list[AgentAction] = Field(default_factory=list)
    policy_card: PolicyCard | None = None
    stations: list[Station] | None = None
    booking: Booking | None = None


class CreateSessionRequest(BaseModel):
    source_channel: str = Field(default="direct", max_length=64)
    consent_accepted: bool = True
    consent_version: str = Field(default="v2026.1", min_length=1, max_length=64)
    consent_at: str | None = None


class CreateSessionResponse(BaseModel):
    session_id: str
    session_token: str
    candidate: Candidate
    progress: ProgressInfo
    welcome_message: ChatMessageRecord


class SessionStateResponse(BaseModel):
    session_id: str
    candidate: Candidate
    progress: ProgressInfo
    messages: list[ChatMessageRecord]
    booking: Booking | None = None


class SendMessageRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)


class SendMessageResponse(BaseModel):
    reply: str
    quick_replies: list[str]
    progress: ProgressInfo
    actions: list[AgentAction]
    policy_card: PolicyCard | None = None
    stations: list[Station] | None = None
    booking: Booking | None = None
    candidate: Candidate


class HandoffRequest(BaseModel):
    reason: str = Field(default="candidate_requested", max_length=200)


class HandoffResponse(BaseModel):
    status: Literal["handoff"]
    ticket_id: str
    hotline: str
    estimated_wait_minutes: int
    message: str


class CreateBookingRequest(BaseModel):
    station_id: str = Field(..., min_length=1, max_length=64)
    slot_start: str = Field(..., min_length=10, max_length=64)


class RescheduleBookingRequest(BaseModel):
    station_id: str | None = Field(default=None, max_length=64)
    slot_start: str = Field(..., min_length=10, max_length=64)


class VaultTokenizeRequest(BaseModel):
    type: Literal["name", "phone"]
    value: str = Field(..., min_length=1, max_length=128)


class VaultTokenizeResponse(BaseModel):
    token: str
    masked: str


class VaultDetokenizeRequest(BaseModel):
    token: str = Field(..., min_length=1, max_length=128)
    reason: str = Field(..., min_length=2, max_length=200)


class VaultDetokenizeResponse(BaseModel):
    token: str
    value: str
    audit_id: str


class PrivacyMeResponse(BaseModel):
    candidate: Candidate
    progress: ProgressInfo
    booking: Booking | None = None
    hotline: str


class PrivacyUpdateRequest(BaseModel):
    name: str | None = Field(default=None, max_length=64)
    phone: str | None = Field(default=None, max_length=32)
    birth_ym: str | None = Field(default=None, max_length=16)
    area_text: str | None = Field(default=None, max_length=128)
    job_type: JobType | None = None
    has_ebike: bool | None = None
    start_text: str | None = Field(default=None, max_length=64)
    experience_text: str | None = Field(default=None, max_length=200)
    health_cert: HealthCertStatus | None = None


class PrivacyWithdrawRequest(BaseModel):
    confirm: bool = True
    reason: str = Field(default="candidate_withdraw", max_length=200)


class PrivacyWithdrawResponse(BaseModel):
    deleted: bool
    candidate_id: str
    purged_tokens: int
    withdrawn_at: str


class OutboxEvent(BaseModel):
    event_id: str
    event_type: Literal[
        "candidate.created",
        "candidate.updated",
        "candidate.completed",
        "booking.created",
        "booking.cancelled",
        "handoff.requested",
    ]
    occurred_at: str
    payload: dict
    signature: str
