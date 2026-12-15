# 验收项对照（ClawHunt 1807）

| 验收项 | 实现/证据 |
|---|---|
| 0) 投标与交付带可运行成果（源码仓库 + 启动说明） | 本公开仓库；README 提供 Docker 与原生启动步骤；`backend` + `frontend` 可运行。 |
| 1) 一条命令启动 H5 + mock 服务，走完渠道入口 → 同意 → 7 项报名 → 政策问答 → 选站点 → 预约 → 结果页 | `docker compose up --build`（H5 <http://localhost:5173>）；GitHub Actions `docker-compose-smoke` 在干净 Ubuntu runner 上执行成功。E2E `flow.spec.js` 覆盖完整链路。 |
| 2) 不勾选同意不能开始；不同意有电话出口；同意版本/时间回传 | `ConsentScreen` 中按钮在勾选前 `disabled`；`tel:` 电话出口；`POST /consent` 返回并保存 `version`/`accepted_at`。E2E 断言初始按钮禁用。 |
| 3) AI 身份标识每屏可见 | `Header` 固定渲染“本服务由 AI 提供 · 可随时转人工”，覆盖 consent/chat/result/profile；E2E 断言。 |
| 4) 个人信息自助四项功能；撤回授权后清空本地缓存与会话 | `ProfileScreen`：查看、更正（PATCH）、下载 JSON、撤回并删除（DELETE + 重置 App 状态/localStorage）；另有联系人工。`flow.spec.js` 覆盖查看/更正/下载/撤回。 |
| 5) 375 / 390 / 414 无错位；系统字体 150% 不溢出（附截图） | `responsive.spec.js` 在三宽度断言 `scrollWidth <= innerWidth`，再放大根字号 150% 重复断言；截图见 `docs/screenshots/`。 |
| 6) 断网 10 秒后恢复，会话与进度不丢失 | `App.jsx` 监听 online/offline；离线发送的消息本地排队（`待网络恢复后发送`），恢复联网自动补发；localStorage 保留会话/消息/进度。E2E `offline message is queued and sent after reconnect` 覆盖。 |
| 7) 关键流程 E2E 测试，一条命令全绿；附验证记录 | `cd frontend && npm run test:e2e`（5 条：完整流程、个人自助、离线恢复、响应式/150% 字体、API 契约）；记录见 `docs/VERIFICATION.md`。 |
| 交付硬要求：OpenAPI 文档 + 契约测试 | FastAPI `/docs`、`/openapi.json`；仓库快照 `docs/openapi.json`；`tests/api-contract.spec.js`。 |

## 额外备注

- 政策回答卡带来源与免责声明；站点卡带距离、在招人数、可约时段。
- 出生年月低于 18 岁时返回 `end_minor`，前端停止报名并提示转人工。
- 隐私：演示环境仅使用合成数据；生产环境需把 mock 的明文缓存替换为任务 5 的保险箱/token 实现。
- 小程序（Taro）为原任务描述中的加分项，本版未包含。
