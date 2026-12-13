# 骑手招聘 Agent 化信息收集平台 · 任务 2/5：求职者端 H5（含共用契约 v1 Mock 服务）

本仓库为「骑手招聘 Agent 化信息收集平台」**任务 2/5：求职者端 H5** 的完整可运行交付成果，严格遵循**共用接口契约 v1**，内置与任务 1（Agent 会话）、任务 3（站点与预约）、任务 5（脱敏保险箱与隐私权利）完全对齐的本地 FastAPI Mock 服务，可在干净机器上通过 `docker compose up` 一键启动并走通全部求职者端流程。

> 合规声明：全部示例站点、求职者数据、热线电话均为合成测试数据，不含任何真实个人信息，且不调用任何境外大模型。全部运行时依赖严格遵循 MIT / Apache-2.0 / BSD / ISC / PSF 许可（零 GPL / AGPL / LGPL / MPL）。

## 目录结构

```text
.
├── docker-compose.yml            # 一键启动 mock-api (:8000) + web-h5 (:3000)
├── mock-api/                     # Python 3.12 + FastAPI 共用接口契约 v1 Mock 服务
│   ├── app/
│   │   ├── main.py               # /api/v1/* REST 接口 + {code, message} 统一错误体 + OpenAPI
│   │   ├── schemas.py            # candidate / station / booking / policy_card / outbox 模型
│   │   ├── store.py              # 保险箱令牌化/掩码、预约管理、HMAC-SHA256 Outbox 事件
│   │   └── agent_engine.py       # 7 项信息收集、政策出处问答、未成年人拦截、转人工
│   └── tests/test_contract.py    # 契约自动化测试（pytest）
├── web-h5/                       # React 18 + Vite + TypeScript 轻量移动 H5
│   ├── src/
│   │   ├── components/
│   │   │   ├── AiBanner.tsx      # AC3：每一屏顶部常驻「本服务由 AI 提供 · 可随时转人工」
│   │   │   ├── ConsentView.tsx   # AC2：一屏告知同意页（勾选门禁、拒绝出口、版本与时间）
│   │   │   ├── RejectExitView.tsx# AC2：拒绝同意后的电话咨询出口
│   │   │   ├── ChatView.tsx      # AC1/AC6：气泡、快捷选项、x/7 进度、语音回退、政策/站点卡、断网重连
│   │   │   ├── BookingResultView.tsx # AC1：预约结果页（导航、改约、取消、到站须知、站长虚拟号）
│   │   │   └── PrivacyCenterView.tsx # AC4：查看、更正、下载 JSON 副本、撤回授权并清空本地缓存
│   │   ├── api/client.ts         # /api/v1 类型安全客户端
│   │   └── utils/storage.ts      # 本地会话持久化与撤回授权全量清理
│   └── e2e/full-flow.spec.ts     # Playwright 端到端测试（覆盖 AC1–AC7）
├── docs/
│   ├── openapi.json              # 导出的 OpenAPI 3.1 接口规范文档
│   ├── VERIFICATION.md           # 可复现验证记录（命令、输入、期望输出）
│   └── screenshots/              # 375/390/414 宽与 150% 字体缩放实测截图 + layout-check-report.json
└── scripts/
    ├── check_licenses.py         # Python + NPM 严格 SPDX AND/OR 许可合规审计
    ├── export_openapi.py         # OpenAPI 导出脚本
    └── verify.sh                 # 一条命令全绿验证脚本
```

## 一键启动（Docker Compose）

```bash
docker compose up -d --build
```

启动后访问：
- **求职者端 H5（带渠道参数）**：`http://127.0.0.1:3000/?source_channel=poster_qr_01`
- **Mock API 健康检查**：`http://127.0.0.1:8000/healthz`
- **Mock API OpenAPI 交互文档**：`http://127.0.0.1:8000/docs`

停止并清理：
```bash
docker compose down -v
```

## 本地源码开发启动（无需 Docker）

```bash
# 1. 启动 Mock API (Python 3.12)
cd mock-api
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -e ".[dev]"
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. 另开终端启动 H5 前端 (Node 22)
cd web-h5
npm install
npm run dev
```

## 一条命令运行全部自动化测试

```bash
bash scripts/verify.sh
```

执行内容：
1. `ruff check app tests` + `pytest -v --cov=app`（后端契约测试 + HMAC-SHA256 Outbox 校验 + 保险箱掩码/审计校验）
2. `scripts/export_openapi.py` + `scripts/check_licenses.py`（Python 生产依赖图 + NPM 生产依赖零 GPL/AGPL/LGPL/MPL 审计）
3. `npm run build`（TypeScript 严格类型校验 + 轻量 Vite 生产包，适配 4G 首屏 ≤2 秒）
4. `npm run test:e2e`（Playwright 真实 Chromium 完整跑通 AC1–AC7：未勾选拦截、电话拒绝出口、7 项报名、政策出处与免责声明卡、**真实断网 10 秒后恢复且进度/草稿不丢失**、站点预约/改约/取消、个人信息自助四项权利与撤回清空本地缓存、**375/390/414 三宽度与 150% 字体放大 0 溢出截图审计**）

## 验收标准（AC0–AC7）逐条对应

| 验收项 | 实现与验证位置 |
| --- | --- |
| **AC0 可运行成果** | 公开仓库 + `docker-compose.yml` 一键启动 + GitHub Actions 公开 CI（含真实 `docker compose up` E2E） |
| **AC1 完整主流程** | `/?source_channel=poster_qr_01` → 同意 → 7 项对话采集 → 政策问答卡 → 站点推荐卡 → 选时段预约 → 预约结果页（导航、改约、取消、到站须知、站长虚拟号 `tel:`） |
| **AC2 告知同意门禁** | `ConsentView.tsx` 未勾选按钮 `disabled`；拒绝跳转 `RejectExitView.tsx` 电话热线；提交 `consent_version`、`consent_at`、`source_channel` |
| **AC3 AI 身份全屏可见** | `AiBanner.tsx` 顶部 Sticky 常驻「本服务由 AI 提供 · 可随时转人工」，Playwright 在同意/拒绝/对话/预约结果/隐私中心 5 屏逐屏断言可见 |
| **AC4 个人信息自助** | `PrivacyCenterView.tsx` 实现查看（掩码 `王**`/`138****8000`）、更正、下载 JSON 副本、撤回授权并删除（服务端销毁令牌 + 前端清空 `localStorage`/`sessionStorage`）、联系人工 |
| **AC5 响应式与 150% 字体** | 全站 `rem` + `flex-wrap` + `overflow-wrap: anywhere`；实测 4 页面 × 3 宽度（375/390/414）× 2 字体缩放（100%/150%）共 24 组全矩阵截图均 `overflowX: false`（见 `docs/screenshots/layout-check-report.json`） |
| **AC6 断网 10 秒恢复** | `App.tsx` 本地快照 + `online`/`offline` 监听 + 重连拉取 `/api/v1/agent/sessions/{id}`；Playwright 实测 `context.setOffline(true)` 持续 >10 秒后恢复，进度 `3/7` 与输入草稿完好 |
| **AC7 一条命令 E2E 全绿** | `bash scripts/verify.sh` 与 `docs/VERIFICATION.md` 完整记录命令、输入与期望输出 |

## 共用接口契约 v1 对齐清单

- 路径前缀 `/api/v1`，JSON 通信，统一错误体 `{code, message}`
- 候选人模型 `candidate`：完整包含 `id`, `name_token`, `phone_token`, `birth_ym`, `area_text`, `job_type`, `has_ebike`, `start_text`, `experience_text`, `health_cert`, `source_channel`, `station_id`, `status`, `consent_version`, `consent_at`, `retention_until`, `created_at`, `updated_at`
- 会话接口：`POST /api/v1/agent/sessions`、`GET /api/v1/agent/sessions/{id}`、`POST /api/v1/agent/sessions/{id}/messages`（`actions` 支持 `show_stations | booking_confirmed | handoff | end_minor`）
- 站点与预约：`GET /api/v1/stations`、`POST /api/v1/bookings`、`PATCH /api/v1/bookings/{id}`、`POST /api/v1/bookings/{id}/cancel`
- 保险箱契约：`POST /api/v1/vault/tokenize`、`POST /api/v1/vault/detokenize`（需员工 Bearer 鉴权并写审计）
- Outbox 事件：HMAC-SHA256 签名输出 `candidate.created / candidate.updated / candidate.completed / booking.created / booking.cancelled / handoff.requested`
- 详见 [`docs/openapi.json`](docs/openapi.json) 与 [`docs/VERIFICATION.md`](docs/VERIFICATION.md)
