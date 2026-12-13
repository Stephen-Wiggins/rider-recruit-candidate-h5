#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> 1/4 Backend ruff + contract tests (pytest)"
cd "$ROOT_DIR/mock-api"
PYTHON_BIN="${PYTHON_BIN:-.venv/bin/python}"
RUFF_BIN="${RUFF_BIN:-.venv/bin/ruff}"
PYTEST_BIN="${PYTEST_BIN:-.venv/bin/pytest}"
"$RUFF_BIN" check app tests
"$PYTEST_BIN" -v --cov=app --cov-report=term-missing

echo "==> 2/4 Export OpenAPI & audit production licenses"
cd "$ROOT_DIR"
"$ROOT_DIR/mock-api/$PYTHON_BIN" scripts/export_openapi.py
"$ROOT_DIR/mock-api/$PYTHON_BIN" scripts/check_licenses.py \
  --python --python-prod-from mock-api/pyproject.toml --python-min 8 \
  --npm-lock web-h5/package-lock.json --npm-prod-only

echo "==> 3/4 Build H5 production bundle"
cd "$ROOT_DIR/web-h5"
npm run build

echo "==> 4/4 Run Playwright E2E suite (AC1-AC7 + 375/390/414 + 150% font + 10s offline recovery)"
if [ -n "${E2E_BASE_URL:-}" ]; then
  npm run test:e2e
else
  cd "$ROOT_DIR/mock-api"
  "$PYTHON_BIN" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 >/tmp/mock-api-verify.log 2>&1 &
  API_PID=$!
  cd "$ROOT_DIR/web-h5"
  npm run dev -- --host 127.0.0.1 --port 3000 >/tmp/web-h5-verify.log 2>&1 &
  WEB_PID=$!
  trap 'kill $API_PID $WEB_PID 2>/dev/null || true' EXIT

  for i in $(seq 1 30); do
    if curl -sf http://127.0.0.1:8000/healthz >/dev/null && curl -sf http://127.0.0.1:3000/ >/dev/null; then
      break
    fi
    sleep 1
  done

  E2E_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
fi

echo "==> ALL VERIFICATION CHECKS PASSED!"
