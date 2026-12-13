from __future__ import annotations

import hashlib
import hmac
import json
import os
import threading
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.schemas import (
    Booking,
    Candidate,
    ChatMessageRecord,
    OutboxEvent,
    ProgressInfo,
    Station,
)

DEMO_WEBHOOK_SECRET = os.getenv("WEBHOOK_HMAC_SECRET", "demo-contract-v1-hmac-secret")
HOTLINE_PHONE = "400-000-8899"

REQUIRED_FIELDS = [
    "name_token",
    "phone_token",
    "birth_ym",
    "area_text",
    "job_type",
    "has_ebike",
    "start_text",
]


def utc_now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def mask_pii(pii_type: str, value: str) -> str:
    cleaned = value.strip()
    if pii_type == "phone":
        digits = "".join(ch for ch in cleaned if ch.isdigit())
        if len(digits) >= 7:
            return f"{digits[:3]}****{digits[-4:]}"
        return "***"
    if len(cleaned) <= 1:
        return "*"
    return f"{cleaned[0]}{'*' * max(2, len(cleaned) - 1)}"


def compute_progress(candidate: Candidate) -> ProgressInfo:
    collected: list[str] = []
    if candidate.name_token:
        collected.append("姓名")
    if candidate.phone_token:
        collected.append("手机号")
    if candidate.birth_ym:
        collected.append("出生年月")
    if candidate.area_text:
        collected.append("意向区域")
    if candidate.job_type:
        collected.append("工作类型")
    if candidate.has_ebike is not None:
        collected.append("电动车")
    if candidate.start_text:
        collected.append("到岗时间")
    return ProgressInfo(done=len(collected), total=7, fields=collected)


def build_demo_stations() -> list[Station]:
    base_day = datetime.now(UTC).date() + timedelta(days=1)
    d1 = base_day.isoformat()
    d2 = (base_day + timedelta(days=1)).isoformat()
    return [
        Station(
            id="st_demo_01",
            name="云杉街道示范站",
            lat=31.2304,
            lng=121.4737,
            open_quota=12,
            distance_km=1.4,
            address="测试市晴岚区云杉街道示范路 88 号 1 层",
            virtual_phone="400-000-0101",
            arrival_notes=[
                "携带本人有效身份证原件用于现场核验",
                "如已有健康证或电瓶车，可一并说明加快入职",
                "到站后在前台告知预约编号或拨打站长虚拟号",
            ],
            slots=[
                f"{d1}T10:00:00+08:00",
                f"{d1}T14:30:00+08:00",
                f"{d2}T10:00:00+08:00",
            ],
        ),
        Station(
            id="st_demo_02",
            name="滨河路中心站",
            lat=31.2198,
            lng=121.4892,
            open_quota=8,
            distance_km=2.8,
            address="测试市晴岚区滨河路 216 号 B 座",
            virtual_phone="400-000-0102",
            arrival_notes=[
                "携带本人有效身份证原件",
                "站点门口提供免费试骑与装备咨询",
                "如需改期请提前 2 小时在页面操作或致电站长虚拟号",
            ],
            slots=[
                f"{d1}T11:00:00+08:00",
                f"{d1}T16:00:00+08:00",
                f"{d2}T14:00:00+08:00",
            ],
        ),
        Station(
            id="st_demo_03",
            name="科创园北门站",
            lat=31.2441,
            lng=121.4566,
            open_quota=15,
            distance_km=4.1,
            address="测试市晴岚区科创大道 502 号北门",
            virtual_phone="400-000-0103",
            arrival_notes=[
                "携带本人有效身份证原件",
                "全职新人到站可现场了解租车与培训排期",
                "到站后联系接待专员核验预约信息",
            ],
            slots=[
                f"{d1}T09:30:00+08:00",
                f"{d1}T15:00:00+08:00",
                f"{d2}T11:00:00+08:00",
            ],
        ),
    ]


class MockStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.reset()

    def reset(self) -> None:
        with self._lock:
            self.candidates: dict[str, Candidate] = {}
            self.sessions: dict[str, dict[str, Any]] = {}
            self.token_to_session: dict[str, str] = {}
            self.bookings: dict[str, Booking] = {}
            self.vault: dict[str, dict[str, str]] = {}
            self.vault_audit: list[dict[str, str]] = []
            self.outbox: list[OutboxEvent] = []
            self.stations: dict[str, Station] = {s.id: s for s in build_demo_stations()}

    def emit_event(self, event_type: str, payload: dict[str, Any]) -> OutboxEvent:
        canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        sig = hmac.new(
            DEMO_WEBHOOK_SECRET.encode("utf-8"),
            canonical.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        ev = OutboxEvent(
            event_id=f"evt_{uuid.uuid4().hex[:12]}",
            event_type=event_type,  # type: ignore[arg-type]
            occurred_at=utc_now_iso(),
            payload=payload,
            signature=sig,
        )
        with self._lock:
            self.outbox.append(ev)
        return ev

    def tokenize(self, pii_type: str, value: str) -> tuple[str, str]:
        token = f"tok_{pii_type}_{uuid.uuid4().hex[:12]}"
        masked = mask_pii(pii_type, value)
        with self._lock:
            self.vault[token] = {"type": pii_type, "value": value.strip(), "masked": masked}
        return token, masked

    def detokenize(self, token: str, reason: str, actor: str) -> tuple[str, str] | None:
        with self._lock:
            rec = self.vault.get(token)
            if not rec:
                return None
            audit_id = f"aud_{uuid.uuid4().hex[:10]}"
            self.vault_audit.append(
                {
                    "audit_id": audit_id,
                    "token": token,
                    "reason": reason,
                    "actor": actor,
                    "at": utc_now_iso(),
                }
            )
            return rec["value"], audit_id

    def create_session(
        self,
        source_channel: str,
        consent_version: str,
        consent_at: str | None = None,
    ) -> tuple[str, str, Candidate, ChatMessageRecord]:
        now = utc_now_iso()
        c_at = consent_at or now
        retention_dt = datetime.now(UTC) + timedelta(days=180)
        retention_until = retention_dt.replace(microsecond=0).isoformat().replace("+00:00", "Z")
        cid = str(uuid.uuid4())
        sid = f"sess_{uuid.uuid4().hex[:12]}"
        stoken = f"st_{uuid.uuid4().hex}"
        cand = Candidate(
            id=cid,
            source_channel=source_channel or "direct",
            status="collecting",
            consent_version=consent_version,
            consent_at=c_at,
            retention_until=retention_until,
            created_at=now,
            updated_at=now,
        )
        welcome = ChatMessageRecord(
            id=f"msg_{uuid.uuid4().hex[:10]}",
            role="assistant",
            text=(
                "你好！我是骑手招聘 AI 助手，3 分钟就能帮你完成 7 项基础报名并预约就近站点面试。"
                "你也可以随时问我薪资、装备、健康证等政策，或点击顶部「转人工」。\n"
                "先请问怎么称呼你？（可输入姓名，例如：王小骑）"
            ),
            created_at=now,
            quick_replies=["我叫王小骑", "薪资怎么算？", "需要自带电动车吗？"],
            actions=[],
        )
        with self._lock:
            self.candidates[cid] = cand
            self.sessions[sid] = {
                "session_id": sid,
                "session_token": stoken,
                "candidate_id": cid,
                "messages": [welcome],
                "booking_id": None,
                "active": True,
            }
            self.token_to_session[stoken] = sid
        self.emit_event(
            "candidate.created",
            {
                "candidate_id": cid,
                "source_channel": cand.source_channel,
                "consent_version": cand.consent_version,
                "consent_at": cand.consent_at,
            },
        )
        return sid, stoken, cand, welcome

    def get_session_by_token(self, token: str) -> dict[str, Any] | None:
        with self._lock:
            sid = self.token_to_session.get(token)
            if not sid:
                return None
            sess = self.sessions.get(sid)
            if not sess or not sess.get("active"):
                return None
            return sess

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        with self._lock:
            sess = self.sessions.get(session_id)
            if not sess or not sess.get("active"):
                return None
            return sess

    def get_candidate(self, candidate_id: str) -> Candidate | None:
        with self._lock:
            return self.candidates.get(candidate_id)

    def get_latest_booking(self, session: dict[str, Any]) -> Booking | None:
        with self._lock:
            bid = session.get("booking_id")
            if not bid:
                return None
            return self.bookings.get(bid)

    def list_stations(self, area_text: str | None = None) -> list[Station]:
        with self._lock:
            stations = list(self.stations.values())
        if area_text and "滨河" in area_text:
            stations.sort(key=lambda s: 0 if "滨河" in s.name else s.distance_km)
        elif area_text and "科创" in area_text:
            stations.sort(key=lambda s: 0 if "科创" in s.name else s.distance_km)
        else:
            stations.sort(key=lambda s: s.distance_km)
        return stations

    def create_booking(self, session: dict[str, Any], station_id: str, slot_start: str) -> Booking:
        with self._lock:
            station = self.stations.get(station_id)
            if not station:
                raise KeyError("STATION_NOT_FOUND")
            if slot_start not in station.slots:
                raise ValueError("SLOT_UNAVAILABLE")
            cand = self.candidates[session["candidate_id"]]
            now = utc_now_iso()
            booking = Booking(
                id=f"bk_{uuid.uuid4().hex[:10]}",
                candidate_id=cand.id,
                station_id=station.id,
                station_name=station.name,
                slot_start=slot_start,
                status="booked",
                address=station.address,
                lat=station.lat,
                lng=station.lng,
                virtual_phone=station.virtual_phone,
                arrival_notes=list(station.arrival_notes),
                created_at=now,
                updated_at=now,
            )
            self.bookings[booking.id] = booking
            session["booking_id"] = booking.id
            cand.station_id = station.id
            cand.status = "booked"
            cand.updated_at = now
            self.emit_event(
                "booking.created",
                {
                    "booking_id": booking.id,
                    "candidate_id": cand.id,
                    "station_id": station.id,
                    "slot_start": slot_start,
                    "status": booking.status,
                },
            )
            return booking

    def reschedule_booking(
        self, session: dict[str, Any], booking_id: str, slot_start: str, station_id: str | None
    ) -> Booking:
        with self._lock:
            booking = self.bookings.get(booking_id)
            if not booking or booking.candidate_id != session["candidate_id"]:
                raise KeyError("BOOKING_NOT_FOUND")
            if booking.status == "cancelled":
                raise ValueError("BOOKING_ALREADY_CANCELLED")
            target_station_id = station_id or booking.station_id
            station = self.stations.get(target_station_id)
            if not station:
                raise KeyError("STATION_NOT_FOUND")
            if slot_start not in station.slots:
                raise ValueError("SLOT_UNAVAILABLE")
            now = utc_now_iso()
            booking.station_id = station.id
            booking.station_name = station.name
            booking.slot_start = slot_start
            booking.address = station.address
            booking.lat = station.lat
            booking.lng = station.lng
            booking.virtual_phone = station.virtual_phone
            booking.arrival_notes = list(station.arrival_notes)
            booking.updated_at = now
            cand = self.candidates[session["candidate_id"]]
            cand.station_id = station.id
            cand.updated_at = now
            self.emit_event(
                "booking.created",
                {
                    "booking_id": booking.id,
                    "candidate_id": cand.id,
                    "station_id": station.id,
                    "slot_start": slot_start,
                    "status": booking.status,
                    "rescheduled": True,
                },
            )
            return booking

    def cancel_booking(self, session: dict[str, Any], booking_id: str) -> Booking:
        with self._lock:
            booking = self.bookings.get(booking_id)
            if not booking or booking.candidate_id != session["candidate_id"]:
                raise KeyError("BOOKING_NOT_FOUND")
            now = utc_now_iso()
            booking.status = "cancelled"
            booking.updated_at = now
            cand = self.candidates[session["candidate_id"]]
            if cand.status == "booked":
                cand.status = "complete"
            cand.updated_at = now
            self.emit_event(
                "booking.cancelled",
                {
                    "booking_id": booking.id,
                    "candidate_id": cand.id,
                    "station_id": booking.station_id,
                    "slot_start": booking.slot_start,
                    "status": "cancelled",
                },
            )
            return booking

    def withdraw_and_delete(self, session: dict[str, Any]) -> tuple[str, int, str]:
        with self._lock:
            cid = session["candidate_id"]
            cand = self.candidates.pop(cid, None)
            purged = 0
            if cand:
                for tok in (cand.name_token, cand.phone_token):
                    if tok and tok in self.vault:
                        del self.vault[tok]
                        purged += 1
            bid = session.get("booking_id")
            if bid and bid in self.bookings:
                self.bookings[bid].status = "cancelled"
            session["active"] = False
            session["messages"] = []
            stoken = session.get("session_token")
            if stoken:
                self.token_to_session.pop(stoken, None)
            now = utc_now_iso()
            return cid, purged, now


store = MockStore()
