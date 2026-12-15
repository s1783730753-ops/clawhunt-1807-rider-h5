# Mock API reference

Base URL: `http://localhost:8000/api/v1`（Vite dev server / Nginx 均把 `/api` 代理到这里）

所有需要会话的请求使用请求头 `X-Session-Id: <session_id>`。请求和响应均为 JSON。错误体：

```json
{ "code": "SESSION_NOT_FOUND", "message": "会话不存在或已过期" }
```

FastAPI 运行时同时提供 Swagger UI（`/docs`）与完整 OpenAPI（`/openapi.json`）；仓库内快照见 [openapi.json](openapi.json)。

## Create a session

`POST /agent/sessions`

```json
{ "source_channel": "poster_a" }
```

```json
{ "session_id": "2c6a1d2c-..." }
```

## Record consent

`POST /consent`（需要 `X-Session-Id`）

```json
{
  "consent_version": "2026.12",
  "consent_at": "2026-12-15T00:00:00.000Z",
  "source_channel": "poster_a"
}
```

```json
{
  "ok": true,
  "consent": {
    "version": "2026.12",
    "at": "2026-12-15T08:00:00+08:00",
    "retention_until": "2027-06-13T08:00:00+08:00"
  }
}
```

当前仅接受 `2026.12`；其他版本返回 `409 STALE_CONSENT_VERSION`。

## Send a chat message

`POST /agent/sessions/{session_id}/messages`

```json
{ "text": "张三" }
```

```json
{
  "reply": "已收到。请留下您的手机号，用于预约和站点联系。",
  "quick_replies": [],
  "actions": [],
  "card": null,
  "progress": { "done": 1, "total": 7, "fields": ["name"] }
}
```

`actions` 可能包含 `show_stations`（信息已完整，附站点卡）或 `end_minor`（未满 18 周岁，结束报名）。`card` 可能为政策回答卡或站点推荐卡：

```json
{
  "type": "policy",
  "title": "政策回答",
  "question": "工资怎么算",
  "answer": "骑手收入按单结算、多劳多得；站点会在报名时说明计费规则。",
  "source": "《骑手招募政策 v1》第 2 条 · 收入与结算",
  "disclaimer": "以上为移动端快速答复，具体以站点现场及官方政策为准。"
}
```

```json
{
  "type": "stations",
  "title": "为你推荐的附近站点",
  "note": "选择站点和时间后即可预约到站面试；到站前可随时改约或取消。",
  "stations": [
    {
      "id": "st_xuhui",
      "name": "徐汇中心站",
      "address": "上海市徐汇区宜山路 700 号",
      "lat": 31.1688,
      "lng": 121.4312,
      "distance_km": 1.2,
      "open_quota": 8,
      "virtual_phone": "021-5555-0101",
      "slots": [{ "start": "2026-12-16T09:00:00+08:00", "label": "12月16日 09:00" }]
    }
  ]
}
```

对话状态机：依次收集 `name → phone → birth_ym → area_text → job_type → has_ebike → start_text`；政策问题不推进进度；输入格式不符合时会要求重填。

## Profile / rights

- `GET /me`：返回 `candidate`、`progress`、`booking`、`handoff`。`candidate` 含 `name_masked` / `phone_masked` 以及供自助更正使用的字段。
- `PATCH /me`：允许部分字段更新（`name`、`phone`、`birth_ym`、`area_text`、`job_type`、`has_ebike`、`start_text`）。
- `GET /me/export`：返回个人信息副本（JSON，合成数据演示）。
- `DELETE /me`：清空该会话的候选人信息、同意记录、预约和转人工记录。
- `POST /handoff`：创建人工工单，返回 `ticket_id`、客服电话和说明。

## Bookings

`POST /bookings`

```json
{ "station_id": "st_xuhui", "slot_start": "2026-12-16T09:00:00+08:00" }
```

```json
{
  "booking_id": "bk_...",
  "status": "booked",
  "station": { "id": "st_xuhui", "name": "徐汇中心站", "address": "...", "distance_km": 1.2, "open_quota": 8, "virtual_phone": "021-5555-0101" },
  "slot_start": "2026-12-16T09:00:00+08:00",
  "slot_label": "12月16日 09:00",
  "created_at": "..."
}
```

- `POST /bookings/{id}/reschedule`：`{ "slot_start": "..." }`
- `POST /bookings/{id}/cancel`：状态改为 `cancelled`
- `GET /bookings/{id}`：读取当前预约
