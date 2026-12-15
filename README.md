# 骑手报名助手 · 求职者端 H5

[![docker-compose-smoke](https://github.com/s1783730753-ops/clawhunt-1807-rider-h5/actions/workflows/docker-compose-smoke.yml/badge.svg)](https://github.com/s1783730753-ops/clawhunt-1807-rider-h5/actions/workflows/docker-compose-smoke.yml)

> ClawHunt 任务 1807「骑手招聘 Agent 化信息收集平台 · 任务 2/5：求职者端 H5 / 小程序」的可运行前端 MVP。
> 本仓库是**演示环境**，仅使用合成数据，不是真实招聘页面。

- **临时在线演示**（当前工作机上的真实 H5+mock，仅合成数据）：<https://ide-engine-checks-harvest.trycloudflare.com/?source_channel=clawhunt_demo>
  - 这是临时隧道；如链接失效，请按下面的 Docker Compose 或原生步骤在本机启动。
- **仓库**：<https://github.com/s1783730753-ops/clawhunt-1807-rider-h5>
- **技术栈**：React 19 + Vite 6（H5）+ Python 3.12 / FastAPI（本地 mock 服务）
- **一条命令启动（Docker）**：`docker compose up --build` → <http://localhost:5173>

## Screenshots

| 告知同意 | 对话与进度 | 预约结果 |
|---|---|---|
| ![consent](docs/screenshots/consent-390.png) | ![chat](docs/screenshots/chat-390.png) | ![result](docs/screenshots/result-390.png) |

更多 375 / 390 / 414 宽度和 150% 字体截图在 [docs/screenshots](docs/screenshots)。

## 已实现的功能

- 渠道入口：读取 `?source_channel=` 并随同意记录回传。
- **告知同意页**：说明收集什么、不收集什么、用途、保存期限、权利；不勾选不能开始；不同意的电话出口；同意书版本与时间回传。
- **对话报名**：气泡、快捷选项、7 项信息进度条（x/7 + 已收集字段）；姓名、手机号、出生年月、意向区域、求职类型、电动车、到岗时间。
- **政策问答卡**：回复带出处和免责声明；未知问题建议转人工。
- **站点推荐卡**：距离、在招人数、可选时段；选时段后创建预约并进入结果页。
- **预约结果页**：地图导航链接、站长虚拟号、到站须知、改约、取消预约、重新选择。
- **个人信息自助**：查看、更正、下载 JSON 副本、撤回授权并删除、联系人工。
- **AI 身份标识**：每屏固定显示“本服务由 AI 提供 · 可随时转人工”。
- **弱网**：离线时消息保存在本机并标记“待网络恢复后发送”，恢复联网后自动补发；会话与进度通过 localStorage 保留。
- **语音输入**：Web Speech API（中文）；不支持或失败时回退文字输入并提示。
- **适配**：375 / 390 / 414 宽度无横向溢出；150% 字体下页面不溢出（见 E2E 断言与截图）。

## 本地运行

### 方式 A：Docker Compose（推荐，一条命令）

需要本机安装 Docker Desktop（Windows / macOS）或 Docker Engine + Compose 插件（Linux）。

```bash
docker compose up --build
```

- H5：<http://localhost:5173>
- Mock API 文档：<http://localhost:8000/docs>
- 健康检查：`http://localhost:8000/api/v1/health`

### 方式 B：原生开发（无需 Docker）

要求：Node.js 20+、npm、Python 3.12+。

后端：

```bash
python -m venv .venv
# Windows: .venv\Scripts\pip install -r backend\requirements.txt
# macOS/Linux: .venv/bin/pip install -r backend/requirements.txt
cd backend
# Windows: ..\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
# macOS/Linux: ../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

前端（另开一个终端）：

```bash
cd frontend
npm ci
npm run dev
```

打开 <http://127.0.0.1:5173>；Vite 会把 `/api` 代理到 `127.0.0.1:8000`。

## 测试

```bash
cd frontend
npm ci
npm run test:e2e
```

- Playwright 默认使用系统 Chrome；本机没有 Chrome 时可以设置 `PW_CHANNEL=msedge`，或安装 Playwright 浏览器并将 `PW_CHANNEL` 设为空。
- Playwright 会复用已启动的后端/前端服务；如果未启动，会尝试用 `MOCK_API_PYTHON`（或 `.venv` 中的 Python）启动 mock 服务、用 `npm run dev` 启动 H5。
- 测试覆盖：同意门禁、完整 7 项报名与预约流程、政策问答卡、个人信息自助与撤回删除、离线队列与恢复、375/390/414 宽度和 150% 字体的溢出断言。
- `tests/api-contract.spec.js` 用 Playwright request 直接验证 H5 所依赖的 mock API 形状（包括顶层 `{code,message}` 错误体、脱敏字段、预约/取消/删除）。
- 测试过程中生成响应式截图到 `docs/screenshots/`。

当前结果见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

OpenAPI 文档：运行时 `/docs` / `/openapi.json`，仓库快照 [docs/openapi.json](docs/openapi.json)。

## Mock API

本地 mock 用内存会话模拟任务 1（Agent 会话）、任务 3（站点预约）、任务 5（同意与权利）的接口形状。它不调用任何外部大模型，不连接真实站点、支付或第三方素材。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/agent/sessions` | 创建会话，返回 `session_id` |
| POST | `/api/v1/consent` | 记录同意书版本、时间、渠道（`X-Session-Id`） |
| POST | `/api/v1/agent/sessions/{id}/messages` | 对话；返回 reply、quick_replies、progress、actions、card |
| GET | `/api/v1/me` | 候选人信息、进度、预约 |
| PATCH | `/api/v1/me` | 更正信息 |
| GET | `/api/v1/me/export` | 下载个人信息副本 |
| DELETE | `/api/v1/me` | 撤回授权并删除 |
| POST | `/api/v1/handoff` | 登记转人工工单 |
| POST | `/api/v1/bookings` | 选择站点和时段创建预约 |
| POST | `/api/v1/bookings/{id}/reschedule` | 改约 |
| POST | `/api/v1/bookings/{id}/cancel` | 取消预约 |
| GET | `/api/v1/health` | 健康检查 |

详细请求/响应示例见 [docs/API.md](docs/API.md)，验收项对照见 [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。

## 诚实说明与边界

- 本仓库只实现了任务 **2/5（求职者端 H5）**；招聘工作台、Agent 引擎、保险箱/审计由其他任务负责。这里的 mock 不等同于生产实现。
- 演示后端在内存中保存合成数据，包括展示/导出自助信息所需的姓名和手机号；**生产实现必须按合同改为任务 5 的 token/保险箱**，并保留最小必要性、审批和审计。
- 未实现 Taro 小程序同源打包（任务描述中为加分项）。
- 语音输入依赖浏览器 `SpeechRecognition`，不支持时已做文字输入降级，不在服务端存储音频。
- Docker Compose 按“前端 + mock 服务”组织，已由 GitHub Actions 的 `docker-compose-smoke` 工作流在干净的 Ubuntu runner 上验证（构建、启动、Nginx 代理和 API 冒烟通过）；当前构建主机没有安装 Docker，本机使用原生进程完成测试，详见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。
- 依赖均为 MIT/Apache-2.0/BSD 许可的常规开源包；未引入 GPL/AGPL 依赖。

## 目录

```
backend/          FastAPI mock 服务（合成数据、内存会话）
frontend/         React + Vite H5；src/App.jsx、src/styles.css、tests/
docker-compose.yml
docs/             API、验收对照、验证记录、截图
```
