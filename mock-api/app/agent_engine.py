from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime
from typing import Any

from app.schemas import (
    AgentAction,
    Candidate,
    ChatMessageRecord,
    PolicyCard,
    SendMessageResponse,
)
from app.store import HOTLINE_PHONE, MockStore, compute_progress, utc_now_iso

POLICY_KB: list[tuple[list[str], PolicyCard]] = [
    (
        ["薪资", "工资", "多少钱", "单价", "补贴", "结算", "提现", "发薪"],
        PolicyCard(
            title="计酬与补贴政策",
            answer=(
                "基础配送费按单阶梯计价，并叠加高峰时段、恶劣天气及全勤激励。"
                "月结与周结模式按所选合作站点规则执行，无任何入职押金。"
            ),
            citation="《示范平台骑手计酬与补贴细则 v2026.1》第 2.3 条",
            effective_date="2026-01-01",
            disclaimer="免责声明：以上内容基于当前公开政策摘要生成，具体以到站签署协议与站点公示为准。",
        ),
    ),
    (
        ["装备", "电瓶车", "租车", "头盔", "餐箱"],
        PolicyCard(
            title="车辆与装备说明",
            answer=(
                "支持自带合规电动自行车；暂未购车的求职者可在站点合作渠道按月租赁，不强制捆绑购车。"
                "头盔与餐箱按站点安全规范配发或领用。"
            ),
            citation="《示范平台骑手安全装备管理规范 v2026.1》第 4.1 条",
            effective_date="2026-01-01",
            disclaimer="免责声明：以上内容基于当前公开政策摘要生成，具体费用与领用条件以站点公示为准。",
        ),
    ),
    (
        ["健康证", "体检"],
        PolicyCard(
            title="健康证办理要求",
            answer=(
                "食品类即时配送需持有效期内食品从业人员健康证明；暂无健康证也可先预约到站面试，"
                "站长会提供当地就近体检点与办理指引。"
            ),
            citation="《食品安全配送合规指引 v2026.1》第 3.1 条",
            effective_date="2026-01-01",
            disclaimer="免责声明：具体办理周期与费用以当地卫生健康机构通知为准。",
        ),
    ),
    (
        ["保险", "工伤", "意外", "安全"],
        PolicyCard(
            title="职业伤害与商业保险保障",
            answer=(
                "跑单上线前需完成安全培训，按城市政策覆盖职业伤害保障或每日意外险，保费透明公示。"
            ),
            citation="《骑手职业保障说明 v2026.1》第 5.2 条",
            effective_date="2026-01-01",
            disclaimer="免责声明：保障范围及理赔条件以保险条款与当地社保政策为准。",
        ),
    ),
]


def _match_policy(text: str) -> PolicyCard | None:
    lowered = text.strip().lower()
    if any(kw in lowered for kw in ["政策", "规定", "规则"]) and not any(
        kw in lowered for kw in ["没有", "有车", "自带", "全职", "兼职"]
    ):
        return POLICY_KB[0][1]
    for keywords, card in POLICY_KB:
        if any(kw in lowered for kw in keywords):
            # Avoid treating "自带电动车"/"没车" answer to has_ebike as a policy question unless asking "?"
            if "车" in keywords[1] if len(keywords) > 1 else False:
                pass
            if keywords[0] == "装备" and ("?" not in text and "？" not in text and "怎么" not in text and "需不需要" not in text and "需要" not in text and "能租" not in text and "政策" not in text):
                continue
            return card
    return None


def _next_missing_field(cand: Candidate) -> str | None:
    if not cand.name_token:
        return "name"
    if not cand.phone_token:
        return "phone"
    if not cand.birth_ym:
        return "birth_ym"
    if not cand.area_text:
        return "area_text"
    if not cand.job_type:
        return "job_type"
    if cand.has_ebike is None:
        return "has_ebike"
    if not cand.start_text:
        return "start_text"
    return None


def _prompt_for_field(field: str) -> tuple[str, list[str]]:
    prompts: dict[str, tuple[str, list[str]]] = {
        "name": (
            "请问怎么称呼你？（姓名会先脱敏加密后再保存，例如：王小骑）",
            ["我叫王小骑", "薪资怎么算？"],
        ),
        "phone": (
            "请留下你的 11 位联系手机号（仅用于面试预约通知，展示时自动掩码，例如：13800138000）。",
            ["13800138000", "健康证必须先办吗？"],
        ),
        "birth_ym": (
            "请问你的出生年月是？（格式 YYYY-MM，例如：1996-05；仅用于核验年满 18 周岁）",
            ["1996-05", "1992-11", "保险怎么买？"],
        ),
        "area_text": (
            "你希望在哪个区域跑单？请精确到街道级，方便匹配就近站点（例如：晴岚区云杉街道）。",
            ["晴岚区云杉街道", "晴岚区滨河路街道", "晴岚区科创园街道"],
        ),
        "job_type": (
            "你倾向于全职还是兼职跑单呢？",
            ["全职", "兼职", "先了解看看"],
        ),
        "has_ebike": (
            "你目前是否自带合规电动自行车？",
            ["自带电动车", "暂未购车，需要了解租车", "需要自带电动车吗？"],
        ),
        "start_text": (
            "最后一项：你最快什么时候可以到岗？",
            ["3天内可到岗", "一周内可到岗", "随时可到岗"],
        ),
    }
    return prompts[field]


def _extract_birth_ym(text: str) -> str | None:
    m = re.search(r"(19\d{2}|20\d{2})[-/.年](\d{1,2})", text)
    if not m:
        return None
    year = int(m.group(1))
    month = int(m.group(2))
    if not (1950 <= year <= 2026 and 1 <= month <= 12):
        return None
    return f"{year:04d}-{month:02d}"


def _is_minor(birth_ym: str) -> bool:
    year, month = map(int, birth_ym.split("-"))
    now = datetime.now(UTC)
    age = now.year - year - (1 if now.month < month else 0)
    return age < 18


def _extract_phone(text: str) -> str | None:
    m = re.search(r"1[3-9]\d{9}", re.sub(r"[\s-]", "", text))
    return m.group(0) if m else None


def _extract_name(text: str) -> str | None:
    cleaned = text.strip()
    m = re.search(r"(?:我叫|叫我|姓名[:：]?|我是)([\u4e00-\u9fa5A-Za-z·]{2,12})", cleaned)
    if m:
        return m.group(1)
    if re.fullmatch(r"[\u4e00-\u9fa5]{2,4}", cleaned) and cleaned not in {
        "全职",
        "兼职",
        "转人工",
        "有车",
        "没车",
        "查看站点",
        "推荐站点",
    }:
        return cleaned
    return None


def handle_user_message(
    store: MockStore, session: dict[str, Any], raw_text: str
) -> SendMessageResponse:
    text = raw_text.strip()
    cand = store.get_candidate(session["candidate_id"])
    assert cand is not None
    now = utc_now_iso()

    user_msg = ChatMessageRecord(
        id=f"msg_{uuid.uuid4().hex[:10]}",
        role="user",
        text=text,
        created_at=now,
    )
    session["messages"].append(user_msg)

    # 1. Explicit handoff request
    if any(kw in text for kw in ["转人工", "找客服", "人工服务", "联系人工"]):
        cand.status = "handoff"
        cand.updated_at = now
        store.emit_event(
            "handoff.requested",
            {"candidate_id": cand.id, "session_id": session["session_id"], "reason": text},
        )
        reply = (
            f"已为你发起转人工申请，招聘专员将尽快接入。"
            f"如需立即沟通，也可以拨打招聘咨询热线 {HOTLINE_PHONE}。"
        )
        progress = compute_progress(cand)
        actions: list[AgentAction] = ["handoff"]
        quick = ["继续由 AI 帮我报名", "查看推荐站点"]
        ai_msg = ChatMessageRecord(
            id=f"msg_{uuid.uuid4().hex[:10]}",
            role="assistant",
            text=reply,
            created_at=utc_now_iso(),
            quick_replies=quick,
            actions=actions,
        )
        session["messages"].append(ai_msg)
        return SendMessageResponse(
            reply=reply,
            quick_replies=quick,
            progress=progress,
            actions=actions,
            candidate=cand,
        )

    # 2. Policy QA check (can happen at any point!)
    policy_card = _match_policy(text)
    if policy_card is not None:
        missing = _next_missing_field(cand)
        progress = compute_progress(cand)
        if missing:
            follow_prompt, quick = _prompt_for_field(missing)
            reply = f"已为你查到相关政策说明（详见下方政策卡）。\n我们继续刚才的报名：{follow_prompt}"
            actions = []
            stations = None
        else:
            reply = "已为你查到相关政策说明（详见下方政策卡）。你的 7 项基础信息已全部收集完成，可以直接选择下方站点预约面试！"
            quick = ["查看附近站点", "薪资怎么算？", "转人工"]
            actions = ["show_stations"]
            stations = store.list_stations(cand.area_text)
        ai_msg = ChatMessageRecord(
            id=f"msg_{uuid.uuid4().hex[:10]}",
            role="assistant",
            text=reply,
            created_at=utc_now_iso(),
            quick_replies=quick,
            actions=actions,
            policy_card=policy_card,
            stations=stations,
        )
        session["messages"].append(ai_msg)
        return SendMessageResponse(
            reply=reply,
            quick_replies=quick,
            progress=progress,
            actions=actions,
            policy_card=policy_card,
            stations=stations,
            candidate=cand,
        )

    # 3. Extract any candidate fields from message
    updated_fields: list[str] = []
    missing_before = _next_missing_field(cand)

    phone = _extract_phone(text)
    if phone and not cand.phone_token:
        tok, masked = store.tokenize("phone", phone)
        cand.phone_token = tok
        cand.phone_masked = masked
        updated_fields.append(f"手机号({masked})")

    birth_ym = _extract_birth_ym(text)
    if birth_ym and not cand.birth_ym:
        cand.birth_ym = birth_ym
        updated_fields.append(f"出生年月({birth_ym})")
        if _is_minor(birth_ym):
            cand.status = "rejected"
            cand.updated_at = utc_now_iso()
            progress = compute_progress(cand)
            reply = (
                "感谢你的关注！根据劳动合规与交通安全要求，配送骑手岗位需年满 18 周岁。"
                "本次报名暂无法继续，如有疑问可点击「转人工」咨询。"
            )
            ai_msg = ChatMessageRecord(
                id=f"msg_{uuid.uuid4().hex[:10]}",
                role="assistant",
                text=reply,
                created_at=utc_now_iso(),
                quick_replies=["转人工"],
                actions=["end_minor"],
            )
            session["messages"].append(ai_msg)
            return SendMessageResponse(
                reply=reply,
                quick_replies=["转人工"],
                progress=progress,
                actions=["end_minor"],
                candidate=cand,
            )

    if not cand.name_token and missing_before == "name":
        name = _extract_name(text)
        if name:
            tok, masked = store.tokenize("name", name)
            cand.name_token = tok
            cand.name_masked = masked
            updated_fields.append(f"姓名({masked})")

    if (
        not cand.area_text
        and (missing_before == "area_text" or any(kw in text for kw in ["街道", "区", "路", "镇", "园"]))
        and not phone
        and not birth_ym
        and len(text) >= 2
    ):
        cand.area_text = text[:64]
        updated_fields.append(f"意向区域({cand.area_text})")

    if not cand.job_type:
        if "全职" in text:
            cand.job_type = "fulltime"
            updated_fields.append("工作类型(全职)")
        elif "兼职" in text:
            cand.job_type = "parttime"
            updated_fields.append("工作类型(兼职)")
        elif any(kw in text for kw in ["了解", "未定", "再看", "都可以"]):
            cand.job_type = "undecided"
            updated_fields.append("工作类型(待定)")

    if cand.has_ebike is None and (
        missing_before == "has_ebike" or any(kw in text for kw in ["电动车", "电瓶车", "有车", "没车", "租车", "购车"])
    ):
        if any(kw in text for kw in ["没有", "没车", "暂未", "无车", "租车", "未购"]):
            cand.has_ebike = False
            updated_fields.append("电动车(暂未自带/可租车)")
        elif any(kw in text for kw in ["有", "自带", "已购"]):
            cand.has_ebike = True
            updated_fields.append("电动车(自带)")

    if (
        not cand.start_text
        and (
            missing_before == "start_text"
            or any(kw in text for kw in ["到岗", "随时", "明天", "下周", "一周", "3天", "三天", "本周", "立刻", "马上"])
        )
        and (missing_before == "start_text" or not updated_fields)
    ):
        cand.start_text = text[:64]
        updated_fields.append(f"到岗时间({cand.start_text})")

    if "有健康证" in text or "持有健康证" in text:
        cand.health_cert = "holding"
    elif "正在办" in text:
        cand.health_cert = "processing"
    elif "没有健康证" in text or "暂无健康证" in text:
        cand.health_cert = "none"

    if updated_fields:
        cand.updated_at = utc_now_iso()
        store.emit_event(
            "candidate.updated",
            {"candidate_id": cand.id, "updated_fields": updated_fields},
        )

    progress = compute_progress(cand)
    missing_after = _next_missing_field(cand)

    if missing_after is None:
        was_complete = cand.status in {"complete", "booked"}
        if cand.status not in {"booked", "handoff"}:
            cand.status = "complete"
            cand.updated_at = utc_now_iso()
        if not was_complete:
            store.emit_event(
                "candidate.completed",
                {"candidate_id": cand.id, "area_text": cand.area_text, "job_type": cand.job_type},
            )
        stations = store.list_stations(cand.area_text)
        ack = f"已记录{'、'.join(updated_fields)}。" if updated_fields else ""
        reply = (
            f"{ack}太好了，7/7 项基础报名信息已全部收齐！"
            "已根据你的意向区域为你推荐以下在招站点，请直接选择方便的时间段预约到站面试："
        )
        quick = ["薪资怎么算？", "需要自带电动车吗？", "健康证怎么办理？"]
        actions = ["show_stations"]
        ai_msg = ChatMessageRecord(
            id=f"msg_{uuid.uuid4().hex[:10]}",
            role="assistant",
            text=reply,
            created_at=utc_now_iso(),
            quick_replies=quick,
            actions=actions,
            stations=stations,
        )
        session["messages"].append(ai_msg)
        return SendMessageResponse(
            reply=reply,
            quick_replies=quick,
            progress=progress,
            actions=actions,
            stations=stations,
            candidate=cand,
        )

    next_prompt, quick = _prompt_for_field(missing_after)
    if updated_fields:
        reply = f"已记录{'、'.join(updated_fields)}。{next_prompt}"
    else:
        reply = f"我没太识别出这项信息，麻烦再确认一下：{next_prompt}"

    ai_msg = ChatMessageRecord(
        id=f"msg_{uuid.uuid4().hex[:10]}",
        role="assistant",
        text=reply,
        created_at=utc_now_iso(),
        quick_replies=quick,
        actions=[],
    )
    session["messages"].append(ai_msg)
    return SendMessageResponse(
        reply=reply,
        quick_replies=quick,
        progress=progress,
        actions=[],
        candidate=cand,
    )
