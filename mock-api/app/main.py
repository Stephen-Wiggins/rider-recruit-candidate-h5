from __future__ import annotations

import uuid
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.agent_engine import handle_user_message
from app.schemas import (
    Booking,
    CreateBookingRequest,
    CreateSessionRequest,
    CreateSessionResponse,
    HandoffRequest,
    HandoffResponse,
    OutboxEvent,
    PrivacyMeResponse,
    PrivacyUpdateRequest,
    PrivacyWithdrawRequest,
    PrivacyWithdrawResponse,
    RescheduleBookingRequest,
    SendMessageRequest,
    SendMessageResponse,
    SessionStateResponse,
    Station,
    VaultDetokenizeRequest,
    VaultDetokenizeResponse,
    VaultTokenizeRequest,
    VaultTokenizeResponse,
)
from app.store import HOTLINE_PHONE, compute_progress, store, utc_now_iso

app = FastAPI(
    title="Rider Recruit Candidate H5 - Contract v1 Mock API",
    version="1.0.0",
    description=(
        "Mock implementation of Shared Interface Contract v1 (Tasks 1/3/5) for local "
        "development, E2E verification, and contract testing of Task 2/5 Candidate H5."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ContractError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message


@app.exception_handler(ContractError)
async def handle_contract_error(_: Request, exc: ContractError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": exc.code, "message": exc.message},
    )


@app.exception_handler(HTTPException)
async def handle_http_exception(_: Request, exc: HTTPException) -> JSONResponse:
    if isinstance(exc.detail, dict) and "code" in exc.detail and "message" in exc.detail:
        payload = exc.detail
    else:
        payload = {"code": f"HTTP_{exc.status_code}", "message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content=payload)


@app.exception_handler(RequestValidationError)
async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"code": "VALIDATION_ERROR", "message": str(exc.errors())},
    )


def _extract_session_token(
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> str:
    if x_session_token:
        return x_session_token.strip()
    if authorization and authorization.lower().startswith("bearer "):
        return authorization.split(" ", 1)[1].strip()
    raise ContractError(401, "SESSION_TOKEN_REQUIRED", "Missing candidate session token.")


def require_session(token: str = Depends(_extract_session_token)) -> dict[str, Any]:
    sess = store.get_session_by_token(token)
    if not sess:
        raise ContractError(401, "SESSION_INVALID", "Session is invalid, expired, or withdrawn.")
    return sess


@app.get("/healthz", tags=["system"])
def healthz() -> dict[str, str]:
    return {"status": "ok", "contract_version": "v1"}


@app.post("/api/v1/agent/sessions", response_model=CreateSessionResponse, tags=["agent"])
def create_agent_session(req: CreateSessionRequest) -> CreateSessionResponse:
    if not req.consent_accepted:
        raise ContractError(
            400,
            "CONSENT_REQUIRED",
            "必须先阅读并勾选同意个人信息收集告知后才能开始会话。",
        )
    sid, stoken, cand, welcome = store.create_session(
        source_channel=req.source_channel,
        consent_version=req.consent_version,
        consent_at=req.consent_at,
    )
    return CreateSessionResponse(
        session_id=sid,
        session_token=stoken,
        candidate=cand,
        progress=compute_progress(cand),
        welcome_message=welcome,
    )


@app.get("/api/v1/agent/sessions/{session_id}", response_model=SessionStateResponse, tags=["agent"])
def get_agent_session(
    session_id: str, session: dict[str, Any] = Depends(require_session)
) -> SessionStateResponse:
    if session["session_id"] != session_id:
        raise ContractError(403, "SESSION_FORBIDDEN", "Token does not match requested session.")
    cand = store.get_candidate(session["candidate_id"])
    if not cand:
        raise ContractError(404, "CANDIDATE_NOT_FOUND", "Candidate record not found.")
    return SessionStateResponse(
        session_id=session_id,
        candidate=cand,
        progress=compute_progress(cand),
        messages=session["messages"],
        booking=store.get_latest_booking(session),
    )


@app.post(
    "/api/v1/agent/sessions/{session_id}/messages",
    response_model=SendMessageResponse,
    tags=["agent"],
)
def send_agent_message(
    session_id: str,
    req: SendMessageRequest,
    session: dict[str, Any] = Depends(require_session),
) -> SendMessageResponse:
    if session["session_id"] != session_id:
        raise ContractError(403, "SESSION_FORBIDDEN", "Token does not match requested session.")
    return handle_user_message(store, session, req.text)


@app.post(
    "/api/v1/agent/sessions/{session_id}/handoff",
    response_model=HandoffResponse,
    tags=["agent"],
)
def request_handoff(
    session_id: str,
    req: HandoffRequest,
    session: dict[str, Any] = Depends(require_session),
) -> HandoffResponse:
    if session["session_id"] != session_id:
        raise ContractError(403, "SESSION_FORBIDDEN", "Token does not match requested session.")
    cand = store.get_candidate(session["candidate_id"])
    if not cand:
        raise ContractError(404, "CANDIDATE_NOT_FOUND", "Candidate record not found.")
    cand.status = "handoff"
    cand.updated_at = utc_now_iso()
    ticket_id = f"ho_{uuid.uuid4().hex[:8]}"
    store.emit_event(
        "handoff.requested",
        {
            "ticket_id": ticket_id,
            "candidate_id": cand.id,
            "session_id": session_id,
            "reason": req.reason,
        },
    )
    return HandoffResponse(
        status="handoff",
        ticket_id=ticket_id,
        hotline=HOTLINE_PHONE,
        estimated_wait_minutes=3,
        message="已为你接入人工招聘专员排队，也可直接拨打招聘热线。",
    )


@app.get("/api/v1/stations", response_model=list[Station], tags=["booking"])
def list_stations(
    area_text: str | None = None,
    session: dict[str, Any] = Depends(require_session),
) -> list[Station]:
    cand = store.get_candidate(session["candidate_id"])
    area = area_text or (cand.area_text if cand else None)
    return store.list_stations(area)


@app.post("/api/v1/bookings", response_model=Booking, tags=["booking"])
def create_booking(
    req: CreateBookingRequest, session: dict[str, Any] = Depends(require_session)
) -> Booking:
    try:
        booking = store.create_booking(session, req.station_id, req.slot_start)
    except KeyError:
        raise ContractError(404, "STATION_NOT_FOUND", "Selected station does not exist.")
    except ValueError:
        raise ContractError(409, "SLOT_UNAVAILABLE", "Selected interview slot is not available.")
    return booking


@app.patch("/api/v1/bookings/{booking_id}", response_model=Booking, tags=["booking"])
def reschedule_booking(
    booking_id: str,
    req: RescheduleBookingRequest,
    session: dict[str, Any] = Depends(require_session),
) -> Booking:
    try:
        return store.reschedule_booking(session, booking_id, req.slot_start, req.station_id)
    except KeyError as exc:
        code = exc.args[0] if exc.args else "NOT_FOUND"
        raise ContractError(404, code, "Booking or station not found.")
    except ValueError as exc:
        code = exc.args[0] if exc.args else "INVALID_STATE"
        raise ContractError(409, code, "Unable to reschedule booking.")


@app.post("/api/v1/bookings/{booking_id}/cancel", response_model=Booking, tags=["booking"])
def cancel_booking(
    booking_id: str, session: dict[str, Any] = Depends(require_session)
) -> Booking:
    try:
        return store.cancel_booking(session, booking_id)
    except KeyError:
        raise ContractError(404, "BOOKING_NOT_FOUND", "Booking not found.")


@app.post("/api/v1/vault/tokenize", response_model=VaultTokenizeResponse, tags=["vault"])
def vault_tokenize(req: VaultTokenizeRequest) -> VaultTokenizeResponse:
    token, masked = store.tokenize(req.type, req.value)
    return VaultTokenizeResponse(token=token, masked=masked)


@app.post("/api/v1/vault/detokenize", response_model=VaultDetokenizeResponse, tags=["vault"])
def vault_detokenize(
    req: VaultDetokenizeRequest,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> VaultDetokenizeResponse:
    if not authorization or not authorization.startswith("Bearer staff-"):
        raise ContractError(403, "STAFF_AUTH_REQUIRED", "Staff Bearer JWT required to detokenize.")
    res = store.detokenize(req.token, req.reason, actor=authorization.split(" ", 1)[1])
    if not res:
        raise ContractError(404, "TOKEN_NOT_FOUND", "Vault token not found or purged.")
    value, audit_id = res
    return VaultDetokenizeResponse(token=req.token, value=value, audit_id=audit_id)


@app.get("/api/v1/privacy/me", response_model=PrivacyMeResponse, tags=["privacy"])
def privacy_me(session: dict[str, Any] = Depends(require_session)) -> PrivacyMeResponse:
    cand = store.get_candidate(session["candidate_id"])
    if not cand:
        raise ContractError(404, "CANDIDATE_NOT_FOUND", "Candidate record not found.")
    return PrivacyMeResponse(
        candidate=cand,
        progress=compute_progress(cand),
        booking=store.get_latest_booking(session),
        hotline=HOTLINE_PHONE,
    )


@app.patch("/api/v1/privacy/me", response_model=PrivacyMeResponse, tags=["privacy"])
def privacy_update(
    req: PrivacyUpdateRequest, session: dict[str, Any] = Depends(require_session)
) -> PrivacyMeResponse:
    cand = store.get_candidate(session["candidate_id"])
    if not cand:
        raise ContractError(404, "CANDIDATE_NOT_FOUND", "Candidate record not found.")
    changed: list[str] = []
    if req.name is not None and req.name.strip():
        tok, masked = store.tokenize("name", req.name)
        cand.name_token = tok
        cand.name_masked = masked
        changed.append("name_token")
    if req.phone is not None and req.phone.strip():
        tok, masked = store.tokenize("phone", req.phone)
        cand.phone_token = tok
        cand.phone_masked = masked
        changed.append("phone_token")
    if req.birth_ym is not None:
        cand.birth_ym = req.birth_ym.strip() or None
        changed.append("birth_ym")
    if req.area_text is not None:
        cand.area_text = req.area_text.strip() or None
        changed.append("area_text")
    if req.job_type is not None:
        cand.job_type = req.job_type
        changed.append("job_type")
    if req.has_ebike is not None:
        cand.has_ebike = req.has_ebike
        changed.append("has_ebike")
    if req.start_text is not None:
        cand.start_text = req.start_text.strip() or None
        changed.append("start_text")
    if req.experience_text is not None:
        cand.experience_text = req.experience_text.strip() or None
        changed.append("experience_text")
    if req.health_cert is not None:
        cand.health_cert = req.health_cert
        changed.append("health_cert")
    if changed:
        cand.updated_at = utc_now_iso()
        store.emit_event(
            "candidate.updated",
            {"candidate_id": cand.id, "updated_fields": changed, "source": "privacy_center"},
        )
    return PrivacyMeResponse(
        candidate=cand,
        progress=compute_progress(cand),
        booking=store.get_latest_booking(session),
        hotline=HOTLINE_PHONE,
    )


@app.get("/api/v1/privacy/export", tags=["privacy"])
def privacy_export(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
    cand = store.get_candidate(session["candidate_id"])
    if not cand:
        raise ContractError(404, "CANDIDATE_NOT_FOUND", "Candidate record not found.")
    booking = store.get_latest_booking(session)
    return {
        "exported_at": utc_now_iso(),
        "contract_version": "v1",
        "candidate": cand.model_dump(),
        "progress": compute_progress(cand).model_dump(),
        "booking": booking.model_dump() if booking else None,
        "message_count": len(session["messages"]),
    }


@app.post("/api/v1/privacy/withdraw", response_model=PrivacyWithdrawResponse, tags=["privacy"])
def privacy_withdraw(
    req: PrivacyWithdrawRequest, session: dict[str, Any] = Depends(require_session)
) -> PrivacyWithdrawResponse:
    if not req.confirm:
        raise ContractError(400, "CONFIRM_REQUIRED", "请确认后再撤回授权并删除信息。")
    cid, purged, withdrawn_at = store.withdraw_and_delete(session)
    return PrivacyWithdrawResponse(
        deleted=True,
        candidate_id=cid,
        purged_tokens=purged,
        withdrawn_at=withdrawn_at,
    )


@app.get("/api/v1/events/outbox", response_model=list[OutboxEvent], tags=["events"])
def list_outbox_events() -> list[OutboxEvent]:
    return list(store.outbox)
