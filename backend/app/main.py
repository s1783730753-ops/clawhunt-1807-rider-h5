"""Mock services for the rider-recruitment H5 (ClawHunt task 1807).

The real project integrates Agent sessions (task 1), station booking (task 3)
and consent/vault services (task 5). This module implements an in-memory,
synthetic-data stand-in with the same shapes so the H5 can be developed and
tested locally. It never calls an external LLM and never stores real people's
data.
"""
from __future__ import annotations

import hashlib
import re
import secrets
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional
from uuid import uuid4

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

APP_TZ = timezone(timedelta(hours=8))
CONSENT_VERSION = "2026.12"
RETENTION_DAYS = 180

FIELDS = [
    "name",
    "phone",
    "birth_ym",
    "area_text",
    "job_type",
    "has_ebike",
    "start_text",
]
FIELD_PROMPTS = {
    "name": "请问您的姓名是？",
    "phone": "请留下您的手机号，用于预约和站点联系。",
    "birth_ym": "请告诉我您的出生年月，例如 1998-06。",
    "area_text": "您希望在哪个区域跑单？例如：徐汇区漕河泾。",
    "job_type": "您想做全职还是兼职？",
    "has_ebike": "您现在有电动车吗？",
    "start_text": "大概什么时候可以到岗？",
}
QUICK_REPLIES = {
    "job_type": ["全职", "兼职", "还没决定"],
    "has_ebike": ["有", "没有", "还没确定"],
    "start_text": ["随时", "一周内", "一个月内"],
}
GREETINGS = {"开始", "你好", "您好", "在吗", "hi", "hello"}

POLICY_KB = [
    {
        "keywords": ["工资", "收入", "薪资", "多少钱", "日结", "结算"],
        "answer": "骑手收入按单结算、多劳多得；站点会在报名时说明计费规则。",
        "source": "《骑手招募政策 v1》第 2 条 · 收入与结算",
    },
    {
        "keywords": ["保险", "社保", "意外"],
        "answer": "站点按平台规则为上岗骑手投保意外险；具体保障范围以保单为准。",
        "source": "《骑手招募政策 v1》第 4 条 · 意外保障",
    },
    {
        "keywords": ["住宿", "宿舍", "住"],
        "answer": "部分站点提供宿舍或住宿协助，数量和费用以站点实际名额为准。",
        "source": "《骑手招募政策 v1》第 5 条 · 住宿协助",
    },
    {
        "keywords": ["健康证"],
        "answer": "食品配送岗位按当地要求可能需要健康证；尚未办理可以先报名，再按站点指引补办。",
        "source": "《骑手招募政策 v1》第 6 条 · 健康证",
    },
    {
        "keywords": ["电动车", "租车", "买车"],
        "answer": "可以自带符合标准的电动车；部分站点也可协助租车或购车，以站点为准。",
        "source": "《骑手招募政策 v1》第 7 条 · 车辆",
    },
    {
        "keywords": ["年龄", "多大", "未成年", "18", "周岁"],
        "answer": "报名需年满 18 周岁，且不超过平台规定的年龄上限。",
        "source": "《骑手招募政策 v1》第 1 条 · 报名条件",
    },
    {
        "keywords": ["费用", "收费", "押金", "培训费", "交钱"],
        "answer": "报名全程不收取报名费、押金或培训费；遇到个人以平台名义收费请通过人工渠道举报。",
        "source": "《骑手招募政策 v1》第 8 条 · 费用说明",
    },
]

STATIONS = [
    {
        "id": "st_xuhui",
        "name": "徐汇中心站",
        "address": "上海市徐汇区宜山路 700 号",
        "lat": 31.1688,
        "lng": 121.4312,
        "distance_km": 1.2,
        "open_quota": 8,
        "virtual_phone": "021-5555-0101",
    },
    {
        "id": "st_caohejing",
        "name": "漕河泾站",
        "address": "上海市闵行区合川路 2679 号",
        "lat": 31.1752,
        "lng": 121.3917,
        "distance_km": 2.8,
        "open_quota": 5,
        "virtual_phone": "021-5555-0102",
    },
    {
        "id": "st_hongqiao",
        "name": "虹桥枢纽站",
        "address": "上海市长宁区申虹路 33 号",
        "lat": 31.1969,
        "lng": 121.3264,
        "distance_km": 4.6,
        "open_quota": 12,
        "virtual_phone": "021-5555-0103",
    },
]

app = FastAPI(title="Rider Recruitment Mock API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

SESSIONS: dict[str, dict[str, Any]] = {}


def _error_payload(exc: HTTPException) -> dict[str, str]:
    detail = exc.detail
    if isinstance(detail, dict):
        return {
            "code": str(detail.get("code", "HTTP_ERROR")),
            "message": str(detail.get("message", "")),
        }
    return {"code": "HTTP_ERROR", "message": str(detail)}


@app.exception_handler(HTTPException)
async def http_exception_handler(_: Request, exc: HTTPException) -> JSONResponse:
    # The shared contract uses a top-level {code, message} error body.
    return JSONResponse(status_code=exc.status_code, content=_error_payload(exc))


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"code": "VALIDATION_ERROR", "message": "请求参数校验失败"},
    )


class SessionCreate(BaseModel):
    source_channel: Optional[str] = None


class ConsentBody(BaseModel):
    consent_version: str
    consent_at: str
    source_channel: Optional[str] = None


class MessageBody(BaseModel):
    text: str


class ProfilePatch(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    birth_ym: Optional[str] = None
    area_text: Optional[str] = None
    job_type: Optional[str] = None
    has_ebike: Optional[bool] = None
    start_text: Optional[str] = None


class BookingCreate(BaseModel):
    station_id: str
    slot_start: str


class BookingChange(BaseModel):
    slot_start: str


def now_iso() -> str:
    return datetime.now(APP_TZ).isoformat()


def new_session(source_channel: Optional[str]) -> dict[str, Any]:
    sid = str(uuid4())
    session = {
        "session_id": sid,
        "created_at": now_iso(),
        "source_channel": (source_channel or "direct").strip()[:64] or "direct",
        "consent": None,
        "fields": {},
        "tokens": {},
        "status": "new",
        "handoff": None,
        "booking": None,
        "ended_minor": False,
        "messages": [],
    }
    SESSIONS[sid] = session
    return session


def get_session(session_id: str) -> dict[str, Any]:
    session = SESSIONS.get(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail={"code": "SESSION_NOT_FOUND", "message": "会话不存在或已过期"})
    return session


def clean(value: str) -> str:
    return " ".join(value.strip().split())


def mask_name(name: str) -> str:
    if not name:
        return ""
    # Shared contract example: 王** (never reveal more than the first character).
    return name[0] + "**"


def mask_phone(phone: str) -> str:
    if len(phone) < 7:
        return phone
    return phone[:3] + "****" + phone[-4:]


def token(value: str, kind: str) -> str:
    digest = hashlib.sha256((kind + ":" + value).encode("utf-8")).hexdigest()
    return f"{kind}_{digest[:16]}"


def progress(session: dict[str, Any]) -> dict[str, Any]:
    collected = [field for field in FIELDS if field in session["fields"]]
    return {"done": len(collected), "total": len(FIELDS), "fields": collected}


def station_card() -> dict[str, Any]:
    today = datetime.now(APP_TZ).date()
    stations = []
    for raw in STATIONS:
        slots = []
        for day_offset, hour in [(1, 9), (1, 14), (2, 10), (2, 15)]:
            start = datetime.combine(today + timedelta(days=day_offset), datetime.min.time(), APP_TZ).replace(hour=hour)
            slots.append(
                {
                    "start": start.isoformat(),
                    "label": start.strftime("%m月%d日 %H:%M"),
                }
            )
        stations.append({**raw, "slots": slots})
    return {
        "type": "stations",
        "title": "为你推荐的附近站点",
        "note": "选择站点和时间后即可预约到站面试；到站前可随时改约或取消。",
        "stations": stations,
    }


def policy_card(question: str) -> Optional[dict[str, Any]]:
    for entry in POLICY_KB:
        if any(keyword in question for keyword in entry["keywords"]):
            return {
                "type": "policy",
                "title": "政策回答",
                "question": question,
                "answer": entry["answer"],
                "source": entry["source"],
                "disclaimer": "以上为移动端快速答复，具体以站点现场及官方政策为准。",
            }
    return None


def reply_payload(
    reply: str,
    *,
    quick_replies: Optional[list[str]] = None,
    actions: Optional[list[str]] = None,
    card: Optional[dict[str, Any]] = None,
    session: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    return {
        "reply": reply,
        "quick_replies": quick_replies or [],
        "actions": actions or [],
        "card": card,
        "progress": progress(session) if session is not None else {"done": 0, "total": len(FIELDS), "fields": []},
    }


def next_field(session: dict[str, Any]) -> Optional[str]:
    for field in FIELDS:
        if field not in session["fields"]:
            return field
    return None


def parse_birth_ym(value: str) -> Optional[date]:
    match = re.fullmatch(r"(\d{4})-(0[1-9]|1[0-2])", value)
    if not match:
        return None
    try:
        return date(int(match.group(1)), int(match.group(2)), 1)
    except ValueError:
        return None


def age_on(birth: date, current: date) -> int:
    return current.year - birth.year - ((current.month, current.day) < (birth.month, birth.day))


def validate_and_store(session: dict[str, Any], field: str, text: str) -> tuple[Optional[str], Optional[str]]:
    """Return (error_message, normalized_value).

    normalized_value is the value written into session['fields'][field]. The
    optional raw display value for name/phone is kept only in this mock.
    """
    value = clean(text)
    if value == "":
        return "这项信息不能为空，请重新输入。", None
    if field == "name":
        if len(value) < 2 or len(value) > 30:
            return "请填写 2–30 个字的姓名。", None
        session["fields"]["name"] = value
        session["tokens"]["name"] = token(value, "name")
        return None, value
    if field == "phone":
        if not re.fullmatch(r"1[3-9]\d{9}", value):
            return "手机号格式不正确，请输入 11 位手机号。", None
        session["fields"]["phone"] = value
        session["tokens"]["phone"] = token(value, "phone")
        return None, value
    if field == "birth_ym":
        parsed = parse_birth_ym(value)
        if parsed is None:
            return "请按 YYYY-MM 格式填写出生年月，例如 1998-06。", None
        if parsed > date.today():
            return "出生年月不能晚于今天，请重新填写。", None
        session["fields"]["birth_ym"] = value
        return None, value
    if field == "area_text":
        if len(value) < 2:
            return "请填写至少 2 个字的意向区域。", None
        session["fields"]["area_text"] = value
        return None, value
    if field == "job_type":
        if "全职" in value:
            session["fields"]["job_type"] = "fulltime"; return None, "fulltime"
        if "兼职" in value:
            session["fields"]["job_type"] = "parttime"; return None, "parttime"
        if any(word in value for word in ["还没", "待定", "不确定", "都行"]):
            session["fields"]["job_type"] = "undecided"; return None, "undecided"
        return "请选择“全职”“兼职”或“还没决定”。", None
    if field == "has_ebike":
        if any(word in value for word in ["还没", "不确定", "待定"]):
            session["fields"]["has_ebike"] = None; return None, None
        if any(word in value for word in ["没有", "无", "没"]):
            session["fields"]["has_ebike"] = False; return None, False
        if "有" in value:
            session["fields"]["has_ebike"] = True; return None, True
        return "请选择“有”“没有”或“还没确定”。", None
    if field == "start_text":
        session["fields"]["start_text"] = value
        return None, value
    return "当前字段无法识别。", None


def candidate_view(session: dict[str, Any]) -> dict[str, Any]:
    fields = session["fields"]
    consent = session.get("consent") or {}
    return {
        "name": fields.get("name", ""),
        "phone": fields.get("phone", ""),
        "name_masked": mask_name(fields.get("name", "")),
        "phone_masked": mask_phone(fields.get("phone", "")),
        "birth_ym": fields.get("birth_ym"),
        "area_text": fields.get("area_text"),
        "job_type": fields.get("job_type"),
        "has_ebike": fields.get("has_ebike"),
        "start_text": fields.get("start_text"),
        "status": session["status"],
        "source_channel": session["source_channel"],
        "consent_version": consent.get("version"),
        "consent_at": consent.get("at"),
        "retention_until": consent.get("retention_until"),
    }


def booking_view(session: dict[str, Any]) -> Optional[dict[str, Any]]:
    return session.get("booking")


@app.get("/api/v1/health")
def health() -> dict[str, Any]:
    return {"ok": True, "service": "rider-recruitment-mock", "time": now_iso()}


@app.post("/api/v1/agent/sessions")
def create_session(body: SessionCreate) -> dict[str, Any]:
    session = new_session(body.source_channel)
    return {"session_id": session["session_id"]}


@app.post("/api/v1/consent")
def consent(body: ConsentBody, x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    if body.consent_version != CONSENT_VERSION:
        # A production implementation would route by version; the mock only
        # accepts the version it advertises.
        raise HTTPException(status_code=409, detail={"code": "STALE_CONSENT_VERSION", "message": "同意书版本已更新，请刷新页面"})
    try:
        accepted_at = datetime.fromisoformat(body.consent_at)
    except ValueError:
        accepted_at = datetime.now(APP_TZ)
    if accepted_at.tzinfo is None:
        accepted_at = accepted_at.replace(tzinfo=APP_TZ)
    session["consent"] = {
        "version": body.consent_version,
        "at": accepted_at.astimezone(APP_TZ).isoformat(),
        "retention_until": (accepted_at.astimezone(APP_TZ) + timedelta(days=RETENTION_DAYS)).isoformat(),
    }
    if body.source_channel:
        session["source_channel"] = clean(body.source_channel)[:64] or session["source_channel"]
    session["status"] = "collecting" if session["status"] == "new" else session["status"]
    return {"ok": True, "consent": session["consent"]}


@app.post("/api/v1/agent/sessions/{session_id}/messages")
def send_message(session_id: str, body: MessageBody) -> dict[str, Any]:
    session = get_session(session_id)
    text = clean(body.text)
    if text == "":
        raise HTTPException(status_code=422, detail={"code": "EMPTY_MESSAGE", "message": "消息不能为空"})

    if session["ended_minor"]:
        return reply_payload(
            "你目前未满 18 周岁，暂不符合报名条件。如需咨询，可以点击右上角“转人工”。",
            session=session,
        )

    # 1) Policy questions should be answered without advancing collection.
    card = policy_card(text)
    if card is not None:
        return reply_payload("我查到了对应的政策条款，请查看下面的卡片。", card=card, session=session)

    # 2) Greeting at the very beginning.
    current = next_field(session)
    if current is None:
        # Already complete; allow rebooking from the result screen.
        if any(word in text for word in ["重新", "改约", "预约", "站点"]):
            return reply_payload("这是当前可预约的站点，请重新选择：", card=station_card(), actions=["show_stations"], session=session)
        return reply_payload("你的报名信息已经登记完成，请在下面的站点卡片中选择时间；如需修改信息，请点击“我的信息”。", card=station_card(), actions=["show_stations"], session=session)
    if current == "name" and text.lower() in GREETINGS:
        return reply_payload(
            "你好，我是骑手报名助手。我会帮你登记 7 项报名信息并预约到站面试，过程中随时可以转人工。\n\n" + FIELD_PROMPTS["name"],
            quick_replies=QUICK_REPLIES.get("name", []),
            session=session,
        )

    # 3) Validate and save the current field.
    error, _ = validate_and_store(session, current, text)
    if error:
        return reply_payload(error, quick_replies=QUICK_REPLIES.get(current, []), session=session)

    if current == "birth_ym":
        parsed = parse_birth_ym(session["fields"]["birth_ym"])
        if parsed is not None and age_on(parsed, date.today()) < 18:
            session["ended_minor"] = True
            session["status"] = "rejected"
            return reply_payload(
                "根据平台规则，报名需年满 18 周岁。你目前未满 18 周岁，暂时不能继续报名，请联系人工或拨打站点电话咨询。",
                actions=["end_minor"],
                session=session,
            )

    if current == "name":
        session["status"] = "collecting"
    if session["status"] == "new":
        session["status"] = "collecting"

    nxt = next_field(session)
    if nxt is None:
        session["status"] = "complete"
        return reply_payload(
            "好的，7 项报名信息已经登记完成。接下来请选择一个站点和面试时间：",
            card=station_card(),
            actions=["show_stations"],
            session=session,
        )
    ack = {
        "name": "已收到。",
        "phone": "已收到，你的手机号已做脱敏保存。",
        "birth_ym": "已记录出生年月。",
        "area_text": "已记录意向区域。",
        "job_type": "已记录求职类型。",
        "has_ebike": "已记录电动车情况。",
        "start_text": "已记录到岗时间。",
    }[current]
    return reply_payload(
        f"{ack}{FIELD_PROMPTS[nxt]}",
        quick_replies=QUICK_REPLIES.get(nxt, []),
        session=session,
    )


@app.get("/api/v1/me")
def get_me(x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    return {
        "candidate": candidate_view(session),
        "progress": progress(session),
        "booking": booking_view(session),
        "handoff": session.get("handoff"),
    }


@app.patch("/api/v1/me")
def patch_me(body: ProfilePatch, x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    updates = body.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if value is not None:
            session["fields"][field] = value
            if field == "name":
                session["tokens"]["name"] = token(value, "name")
            if field == "phone":
                session["tokens"]["phone"] = token(value, "phone")
    if all(field in session["fields"] for field in FIELDS) and session["status"] not in ("booked", "handoff"):
        session["status"] = "complete"
    return {"candidate": candidate_view(session), "progress": progress(session), "booking": booking_view(session)}


@app.get("/api/v1/me/export")
def export_me(x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    return {
        "exported_at": now_iso(),
        "candidate": candidate_view(session),
        "consent": session.get("consent"),
        "booking": booking_view(session),
        "note": "这是仅含合成数据的演示系统导出的个人信息副本。",
    }


@app.delete("/api/v1/me")
def delete_me(x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    session["fields"] = {}
    session["tokens"] = {}
    session["consent"] = None
    session["booking"] = None
    session["handoff"] = None
    session["status"] = "new"
    session["ended_minor"] = False
    session["messages"] = []
    return {"ok": True, "message": "授权已撤回，个人信息已删除。"}


@app.post("/api/v1/handoff")
def handoff(x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    ticket = "H" + secrets.token_hex(4).upper()
    info = {
        "ticket_id": ticket,
        "phone": "400-800-1234",
        "hours": "每天 09:00–18:00",
        "message": "已为你登记转人工请求，请拨打客服电话并告知工单号。",
    }
    session["handoff"] = info
    if session["status"] not in ("booked", "rejected"):
        session["status"] = "handoff"
    return info


@app.post("/api/v1/bookings")
def create_booking(body: BookingCreate, x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    if next_field(session) is not None:
        raise HTTPException(status_code=409, detail={"code": "PROFILE_INCOMPLETE", "message": "请先完成 7 项报名信息"})
    station = next((s for s in STATIONS if s["id"] == body.station_id), None)
    if station is None:
        raise HTTPException(status_code=404, detail={"code": "STATION_NOT_FOUND", "message": "站点不存在"})
    card = station_card()
    card_station = next((s for s in card["stations"] if s["id"] == body.station_id), None)
    if card_station is None or not any(slot["start"] == body.slot_start for slot in card_station["slots"]):
        raise HTTPException(status_code=422, detail={"code": "SLOT_UNAVAILABLE", "message": "该时段已不可预约"})
    slot_label = next(slot["label"] for slot in card_station["slots"] if slot["start"] == body.slot_start)
    booking = {
        "booking_id": "bk_" + uuid4().hex[:12],
        "status": "booked",
        "station": {k: v for k, v in station.items() if k != "slots"},
        "slot_start": body.slot_start,
        "slot_label": slot_label,
        "created_at": now_iso(),
    }
    session["booking"] = booking
    session["status"] = "booked"
    return booking


@app.post("/api/v1/bookings/{booking_id}/reschedule")
def reschedule_booking(
    booking_id: str,
    body: BookingChange,
    x_session_id: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    booking = session.get("booking")
    if booking is None or booking.get("booking_id") != booking_id:
        raise HTTPException(status_code=404, detail={"code": "BOOKING_NOT_FOUND", "message": "预约不存在"})
    card = station_card()
    station = next((s for s in card["stations"] if s["id"] == booking["station"]["id"]), None)
    slot = next((s for s in station["slots"] if s["start"] == body.slot_start), None) if station else None
    if slot is None:
        raise HTTPException(status_code=422, detail={"code": "SLOT_UNAVAILABLE", "message": "该时段已不可预约"})
    booking["slot_start"] = slot["start"]
    booking["slot_label"] = slot["label"]
    booking["status"] = "booked"
    session["status"] = "booked"
    return booking


@app.post("/api/v1/bookings/{booking_id}/cancel")
def cancel_booking(booking_id: str, x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    booking = session.get("booking")
    if booking is None or booking.get("booking_id") != booking_id:
        raise HTTPException(status_code=404, detail={"code": "BOOKING_NOT_FOUND", "message": "预约不存在"})
    booking["status"] = "cancelled"
    session["status"] = "complete"
    return booking


@app.get("/api/v1/bookings/{booking_id}")
def get_booking(booking_id: str, x_session_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not x_session_id:
        raise HTTPException(status_code=400, detail={"code": "SESSION_REQUIRED", "message": "需要 X-Session-Id"})
    session = get_session(x_session_id)
    booking = session.get("booking")
    if booking is None or booking.get("booking_id") != booking_id:
        raise HTTPException(status_code=404, detail={"code": "BOOKING_NOT_FOUND", "message": "预约不存在"})
    return booking
