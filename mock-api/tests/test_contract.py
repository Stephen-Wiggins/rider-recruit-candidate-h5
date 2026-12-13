from __future__ import annotations

import hashlib
import hmac
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.store import DEMO_WEBHOOK_SECRET, store


@pytest.fixture(autouse=True)
def reset_store() -> None:
    store.reset()


client = TestClient(app)


def test_healthz_and_openapi_contract() -> None:
    r = client.get("/healthz")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "contract_version": "v1"}

    oa = client.get("/openapi.json")
    assert oa.status_code == 200
    paths = oa.json()["paths"]
    for required in [
        "/api/v1/agent/sessions",
        "/api/v1/agent/sessions/{session_id}",
        "/api/v1/agent/sessions/{session_id}/messages",
        "/api/v1/stations",
        "/api/v1/bookings",
        "/api/v1/bookings/{booking_id}",
        "/api/v1/bookings/{booking_id}/cancel",
        "/api/v1/vault/tokenize",
        "/api/v1/vault/detokenize",
        "/api/v1/privacy/me",
        "/api/v1/privacy/export",
        "/api/v1/privacy/withdraw",
    ]:
        assert required in paths


def test_consent_required_and_error_body_format() -> None:
    r = client.post(
        "/api/v1/agent/sessions",
        json={"source_channel": "poster_qr_01", "consent_accepted": False},
    )
    assert r.status_code == 400
    body = r.json()
    assert body["code"] == "CONSENT_REQUIRED"
    assert "message" in body

    unauth = client.get("/api/v1/privacy/me")
    assert unauth.status_code == 401
    assert set(unauth.json().keys()) == {"code", "message"}


def test_full_7_field_flow_policy_booking_privacy_and_outbox_hmac() -> None:
    # 1. Start session with source_channel & consent metadata
    s = client.post(
        "/api/v1/agent/sessions",
        json={
            "source_channel": "poster_qr_demo",
            "consent_accepted": True,
            "consent_version": "v2026.1",
            "consent_at": "2026-12-13T10:00:00Z",
        },
    )
    assert s.status_code == 200
    sdata = s.json()
    sid = sdata["session_id"]
    token = sdata["session_token"]
    headers = {"X-Session-Token": token}
    assert sdata["candidate"]["source_channel"] == "poster_qr_demo"
    assert sdata["candidate"]["consent_version"] == "v2026.1"
    assert sdata["candidate"]["consent_at"] == "2026-12-13T10:00:00Z"

    # 2. Policy QA mid-chat returns citation + disclaimer
    p = client.post(
        f"/api/v1/agent/sessions/{sid}/messages",
        headers=headers,
        json={"text": "薪资怎么算？"},
    )
    assert p.status_code == 200
    pdata = p.json()
    assert pdata["policy_card"] is not None
    assert "v2026.1" in pdata["policy_card"]["citation"]
    assert "免责声明" in pdata["policy_card"]["disclaimer"]

    # 3. Complete all 7 fields
    turns = [
        "我叫王小骑",
        "13800138000",
        "1995-06",
        "晴岚区云杉街道",
        "全职",
        "自带电动车",
        "3天内可到岗",
    ]
    last_resp = None
    for idx, msg in enumerate(turns, start=1):
        resp = client.post(
            f"/api/v1/agent/sessions/{sid}/messages",
            headers=headers,
            json={"text": msg},
        )
        assert resp.status_code == 200
        last_resp = resp.json()
        assert last_resp["progress"]["done"] == idx

    assert last_resp is not None
    assert last_resp["progress"]["done"] == 7
    assert "show_stations" in last_resp["actions"]
    assert last_resp["candidate"]["name_masked"] == "王**"
    assert last_resp["candidate"]["phone_masked"] == "138****8000"
    assert last_resp["candidate"]["name_token"].startswith("tok_name_")
    assert last_resp["candidate"]["phone_token"].startswith("tok_phone_")

    # 4. Vault detokenize requires staff auth and writes audit
    name_tok = last_resp["candidate"]["name_token"]
    denied = client.post(
        "/api/v1/vault/detokenize",
        json={"token": name_tok, "reason": "interview_check"},
    )
    assert denied.status_code == 403
    assert denied.json()["code"] == "STAFF_AUTH_REQUIRED"

    allowed = client.post(
        "/api/v1/vault/detokenize",
        headers={"Authorization": "Bearer staff-recruiter-01"},
        json={"token": name_tok, "reason": "interview_check"},
    )
    assert allowed.status_code == 200
    assert allowed.json()["value"] == "王小骑"
    assert allowed.json()["audit_id"].startswith("aud_")

    # 5. Session state recovery endpoint
    rec = client.get(f"/api/v1/agent/sessions/{sid}", headers=headers)
    assert rec.status_code == 200
    assert rec.json()["progress"]["done"] == 7
    assert len(rec.json()["messages"]) >= 15

    # 6. Book, reschedule, cancel
    stations = last_resp["stations"]
    assert len(stations) == 3
    bk = client.post(
        "/api/v1/bookings",
        headers=headers,
        json={"station_id": stations[0]["id"], "slot_start": stations[0]["slots"][0]},
    )
    assert bk.status_code == 200
    booking_id = bk.json()["id"]
    assert bk.json()["status"] == "booked"

    resched = client.patch(
        f"/api/v1/bookings/{booking_id}",
        headers=headers,
        json={"slot_start": stations[0]["slots"][1]},
    )
    assert resched.status_code == 200
    assert resched.json()["slot_start"] == stations[0]["slots"][1]

    cancelled = client.post(f"/api/v1/bookings/{booking_id}/cancel", headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"

    # 7. Privacy self-service: view, update, export, withdraw
    me = client.get("/api/v1/privacy/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["candidate"]["phone_masked"] == "138****8000"

    upd = client.patch(
        "/api/v1/privacy/me",
        headers=headers,
        json={"area_text": "晴岚区滨河路街道", "health_cert": "holding"},
    )
    assert upd.status_code == 200
    assert upd.json()["candidate"]["area_text"] == "晴岚区滨河路街道"
    assert upd.json()["candidate"]["health_cert"] == "holding"

    exp = client.get("/api/v1/privacy/export", headers=headers)
    assert exp.status_code == 200
    assert exp.json()["candidate"]["area_text"] == "晴岚区滨河路街道"

    # Verify HMAC-SHA256 outbox signatures before withdraw
    outbox = client.get("/api/v1/events/outbox").json()
    ev_types = {e["event_type"] for e in outbox}
    assert {"candidate.created", "candidate.updated", "candidate.completed", "booking.created", "booking.cancelled"}.issubset(ev_types)
    for ev in outbox:
        canonical = json.dumps(ev["payload"], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        expected_sig = hmac.new(
            DEMO_WEBHOOK_SECRET.encode("utf-8"),
            canonical.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        assert ev["signature"] == expected_sig

    # Withdraw purges tokens and invalidates session
    wd = client.post("/api/v1/privacy/withdraw", headers=headers, json={"confirm": True})
    assert wd.status_code == 200
    assert wd.json()["deleted"] is True
    assert wd.json()["purged_tokens"] == 2

    after = client.get("/api/v1/privacy/me", headers=headers)
    assert after.status_code == 401
    assert after.json()["code"] == "SESSION_INVALID"


def test_minor_candidate_triggers_end_minor_action() -> None:
    s = client.post("/api/v1/agent/sessions", json={"consent_accepted": True}).json()
    sid, headers = s["session_id"], {"X-Session-Token": s["session_token"]}
    client.post(f"/api/v1/agent/sessions/{sid}/messages", headers=headers, json={"text": "我叫李小测"})
    client.post(f"/api/v1/agent/sessions/{sid}/messages", headers=headers, json={"text": "13900139000"})
    r = client.post(f"/api/v1/agent/sessions/{sid}/messages", headers=headers, json={"text": "2012-08"})
    assert r.status_code == 200
    data = r.json()
    assert "end_minor" in data["actions"]
    assert data["candidate"]["status"] == "rejected"


def test_handoff_endpoint_and_event() -> None:
    s = client.post("/api/v1/agent/sessions", json={"consent_accepted": True}).json()
    sid, headers = s["session_id"], {"X-Session-Token": s["session_token"]}
    r = client.post(
        f"/api/v1/agent/sessions/{sid}/handoff",
        headers=headers,
        json={"reason": "need_human_help"},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "handoff"
    outbox = client.get("/api/v1/events/outbox").json()
    assert any(ev["event_type"] == "handoff.requested" for ev in outbox)
