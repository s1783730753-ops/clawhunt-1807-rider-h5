# Verification record

- Date: 2026-12-15 (Asia/Shanghai)
- Repository: <https://github.com/s1783730753-ops/clawhunt-1807-rider-h5>
- Host: Windows 11, Node.js 26.15.0, npm 11.21.3, Chrome 158.0.8127.108
- Python: project `.venv`, FastAPI 0.168.1, Uvicorn 0.57.0

## Commands run

### Backend health

```text
GET http://127.0.0.1:8000/api/v1/health
{"ok":true,"service":"rider-recruitment-mock","time":"2026-12-15T08:19:57.155548+08:00"}
```

### Production build

```text
$ cd frontend
$ npm run build
...
✓ 30 modules transformed.
dist/index.html                   0.58 kB │ gzip:  0.39 kB
dist/assets/index-BhwkDUyy.css   11.87 kB │ gzip:  3.38 kB
dist/assets/index-BPq0935i.js   250.16 kB │ gzip: 78.02 kB
✓ built in 849ms
```

### E2E

```text
$ cd frontend
$ npm run test:e2e
Running 5 tests using 1 worker

  ok 1 [chromium] › tests\api-contract.spec.js:5:1 › mock API exposes the H5-facing contract v1 shapes (518ms)
  ok 2 [chromium] › tests\flow.spec.js:24:1 › consent gate, AI badge, full registration and booking flow (2.8s)
  ok 3 [chromium] › tests\flow.spec.js:59:1 › profile view, edit, export and withdraw/delete (1.3s)
  ok 4 [chromium] › tests\flow.spec.js:91:1 › offline message is queued and sent after reconnect (11.0s)
  ok 5 [chromium] › tests\responsive.spec.js:38:1 › 375 / 390 / 414 widths and 150% font do not overflow (screenshots) (7.7s)

  5 passed (26.7s)
```

Test browser: system Chrome via Playwright `channel: 'chrome'`. The responsive test writes screenshots under `docs/screenshots/` (consent / chat / result for 375, 390 and 414, plus `result-font150-*`).

### Docker Compose

Verified in GitHub Actions on a clean Ubuntu runner:

- Workflow: [`.github/workflows/docker-compose-smoke.yml`](../.github/workflows/docker-compose-smoke.yml)
- Run: <https://github.com/s1783730753-ops/clawhunt-1807-rider-h5/actions/runs/49429297455> — `compose` passed in 21s.
- Steps that passed: `docker compose up -d --build`; H5 page (title) served at `:5173`; `GET /api/v1/health` through the Nginx proxy; create a session and send two messages through the Nginx proxy, including a policy-card response.

Docker Compose is therefore verified on a clean runner; the current build host does not have Docker installed, so the local native process path was used for the test run above.

## What was checked

- Consent checkbox gate, refusal phone link, consent version/time recorded by the mock API.
- Seven-field conversational registration with progress, policy Q&A cards with source/disclaimer, station cards, booking and result page.
- Profile view / edit / export / withdraw-and-delete.
- Offline message queue and automatic resend after reconnect.
- 375 / 390 / 414 viewport widths and 150% root font size do not create horizontal overflow.
- AI identity badge remains on every screen.
- Mock API error bodies use the contract's top-level `{code, message}`; name/phone masks are `王**` / `138****8000`; bookings can be created and cancelled.

## Known limits

- This is a synthetic-data demo; no real Agent engine, production database, Redis, vault, or payment services are connected.
- The optional Taro mini-program build is not included.
- Certification of the optional Taro mini-program build and real production services (Agent engine, database, Redis, vault, payments) is out of scope for this frontend task.
