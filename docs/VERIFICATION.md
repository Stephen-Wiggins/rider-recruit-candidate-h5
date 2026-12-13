# 验证记录（VERIFICATION）

本文档记录「骑手招聘 Agent 化信息收集平台 · 任务 2/5：求职者端 H5」的可复现自动化验证命令、输入与期望输出，在干净机器上复跑可获得一致结果。

## 1. 一条命令全量验证

```bash
bash scripts/verify.sh
```

> 若在未安装 Playwright 内置 Chromium 的 macOS 本机运行，可传入本机 Chrome：`PLAYWRIGHT_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" bash scripts/verify.sh`。在 Linux / GitHub Actions 环境中执行 `npx playwright install --with-deps chromium` 后无需额外环境变量。

## 2. 分项验证命令、输入与期望输出

### 2.1 后端契约测试与代码规范检查

- **命令**：
  ```bash
  cd mock-api
  .venv/bin/ruff check app tests
  .venv/bin/pytest -v --cov=app --cov-report=term-missing
  ```
- **输入**：`mock-api/tests/test_contract.py`、`mock-api/tests/test_licenses.py`（全部采用合成测试数据：`王小骑`、`13800138000`、`晴岚区云杉街道`、`st_demo_01` 等）
- **期望输出**：
  - `ruff check` 输出 `All checks passed!`（0 违规）
  - `pytest` 全部用例 `PASSED`（覆盖 `/healthz`、`/openapi.json`、未勾选同意返回 `400 {code: "CONSENT_REQUIRED", message}`、7 项字段采集与 `progress 1/7 -> 7/7`、政策出处卡与免责声明、保险箱令牌化与员工鉴权审计、未成年人 `end_minor` 拦截、预约/改约/取消、个人信息查看/更正/导出/撤回销毁令牌、6 类 Outbox 事件 HMAC-SHA256 签名验真、SPDX `AND/OR` 许可合规单元测试）
  - 覆盖率 `≥85%`（实测 `86%`）

### 2.2 生产依赖许可合规审计（零 GPL / AGPL / LGPL / MPL）

- **命令**：
  ```bash
  mock-api/.venv/bin/python scripts/check_licenses.py \
    --python --python-prod-from mock-api/pyproject.toml --python-min 8 \
    --npm-lock web-h5/package-lock.json --npm-prod-only
  ```
- **期望输出**：
  - `Python license audit (prod-graph) checked 14 packages; violations=0`
  - `NPM license audit (prod) checked 5 packages; violations=0`
  - `OK: All checked dependencies satisfy MIT / Apache-2.0 / BSD / ISC / PSF / PostgreSQL policy.`
  - CI 中同时在构建后的 `mock-api` 生产容器内执行 `--python --python-min 5` 全量安装审计，确保零 `MPL-2.0` / `GPL` / `AGPL` / `UNKNOWN`。

### 2.3 前端生产构建与 4G 首屏体积验证

- **命令**：
  ```bash
  cd web-h5 && npm run build && ls -lh dist/assets
  ```
- **期望输出**：
  - `tsc --noEmit` 0 错误，`vite build` 成功
  - 产物极简轻量：`index.html` ~0.36 KB gzip、CSS ~2.47 KB gzip、JS ~56.08 KB gzip（总传输体积 <60 KB gzip，无外链字体，4G 网络下载耗时 <150 ms，满足首屏 ≤2 秒）

### 2.4 Playwright 全流程 E2E + 375/390/414 与 150% 字体 + 断网 10 秒恢复实测

- **命令**：
  ```bash
  cd web-h5 && E2E_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
  ```
- **验证链路与断言**：
  1. **AC2 告知同意门禁**：打开 `/?source_channel=poster_qr_01` → 未勾选时「同意并开始 AI 报名」按钮 `disabled` → 点击「不同意，改用人工电话咨询」跳转电话热线页（`href="tel:400-000-8899"`）→ 返回勾选同意后拦截 `POST /api/v1/agent/sessions` 验证 `source_channel="poster_qr_01"`、`consent_accepted=true`、`consent_version="v2026.1"`、`consent_at` ISO 时间戳。
  2. **AC3 AI 身份标识全屏可见**：在告知同意页、拒绝电话页、对话页、预约结果页、个人信息自助页 5 个页面均断言顶部 Sticky 条 `data-testid="ai-identity-banner"` 可见且包含「本服务由 AI 提供 · 可随时转人工」。
  3. **AC1 语音回退 + 政策问答 + 7 项采集 + 站点预约/改约/取消**：点击语音输入按钮在无语音环境优雅回退文字输入并提示 → 提问「薪资怎么算？」渲染带出处标签（`v2026.1`）与免责声明的政策卡 → 依次完成 7 项采集（进度 `1/7` 至 `7/7`）→ 渲染 3 个合成站点推荐卡（距离/在招人数/可约时段）→ 选时段预约跳转结果页（导航、改约、取消、到站须知、站长虚拟号 `tel:` 均验证通过）。
  4. **AC6 断网 10 秒恢复**：在进度 `3/7` 时调用 `context.setOffline(true)` 真实断网并保持 >10 秒，同时在输入框暂存未发送草稿 `晴岚区云杉街道`；恢复在线 `context.setOffline(false)` 后出现同步恢复提示，进度仍为 `3/7` 且草稿完好，随后无缝走完剩余 4 项。
  5. **AC4 个人信息自助四项权利及异常保护**：查看脱敏掩码（`王**`、`138****8000`）→ 更正意向区域为 `晴岚区滨河路街道` → 下载 JSON 副本文件（`rider-info-copy-*.json`）→ 打开联系人工弹窗 → 依次验证**离线撤回拦截、服务端 HTTP 500 拦截、请求超时拦截**（均保留本地会话并明确提示未确认服务端删除 + 提供重试/仅清本机入口）→ 重试撤回拿到 `deleted: true` 后跳回初始同意页，断言 `window.localStorage.length === 0`、`window.sessionStorage.length === 0`，且原 `session_token` 访问 `/api/v1/privacy/me` 返回 `401 SESSION_INVALID`。
  6. **AC5 响应式与 150% 字体放大零溢出（24/24 全矩阵）**：在 4 个核心页面 × `375×812` / `390×844` / `414×896` × 100% / 150% 根字体缩放共 24 组全组合下采集截图并自动断言 `document.documentElement.scrollWidth <= document.documentElement.clientWidth`，输出 [`docs/screenshots/layout-check-report.json`](screenshots/layout-check-report.json)（24/24 `overflowX: false`、`allPassed: true`，0 控制台未捕获异常）。

### 2.5 Docker Compose 一键启动端到端验证

- **命令**：
  ```bash
  docker compose up -d --build
  curl -sf http://127.0.0.1:8000/healthz
  curl -sf http://127.0.0.1:3000/api/v1/events/outbox
  cd web-h5 && E2E_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
  docker compose down -v
  ```
- **说明**：上述完整容器化启动 + Playwright E2E + 生产容器许可审计已在 `.github/workflows/ci.yml` 的 `docker-compose-and-playwright-e2e` 任务中由 GitHub Actions Ubuntu Runner 自动实跑验证。
