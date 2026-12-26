# Krikbuzz Live

A full-stack, mobile-first cricket match centre with a continuously running demo simulator, native WebSocket feed, predictions, leaderboard, fan chat and AI match Q&A.

> This repository is a competition-ready development baseline. Before claiming full compliance, run the verification checklist below and close the known limitations.

## Stack
- Node.js + Express
- PostgreSQL
- Native WebSocket (`ws`) at `/ws`
- JWT + bcrypt password hashing
- Gemini API (optional; deterministic fallback for commentary and data-grounded Q&A)
- Responsive HTML/CSS/JavaScript client

## Prerequisites
- Node.js 18+
- Docker Desktop (recommended) or PostgreSQL 14+
- npm

## Local setup

```bash
cp .env.example .env
# Edit JWT_SECRET and admin credentials before use
docker compose up -d db
npm install
npm run db:init
npm run dev
```

Open http://localhost:4000. Health check: http://localhost:4000/api/health

The simulator starts automatically and adds a delivery every 2.5 seconds by default.

## Environment variables

| Variable | Purpose |
|---|---|
| PORT | HTTP port (default 4000) |
| DATABASE_URL | PostgreSQL connection string |
| JWT_SECRET | Long random signing secret |
| ADMIN_EMAIL / ADMIN_PASSWORD | Initial admin account |
| GEMINI_API_KEY | Optional Gemini API key |
| GEMINI_MODEL | Gemini model name |
| SIMULATOR_INTERVAL_MS | Demo simulator interval (minimum 1000ms) |

Never commit `.env`.

## API contract

- `GET /api/health`
- `POST /api/auth/signup` `{email,password,name}`
- `POST /api/auth/login` `{email,password}`
- `GET /api/matches`
- `GET /api/matches/:id`
- `GET /api/matches/:id/balls?since=0`
- `POST /api/matches/:id/predictions` authenticated; `{innings,over,bucket}`
- `GET /api/matches/:id/leaderboard`
- `GET /api/matches/:id/chat`
- `POST /api/matches/:id/chat` authenticated; `{text}`
- `POST /api/matches/:id/ask` `{question}`
- `POST /api/matches/:id/simulate` admin only

Prediction buckets: `0-5`, `6-10`, `11+`. Exact bucket earns 10 points; adjacent bucket earns 3.

## WebSocket

Connect to:

```
ws://localhost:4000/ws?matchId=demo&since=0
```

The server sends stored deliveries after `since` in ascending sequence order before joining the live fan-out. Each delivery has `type: "ball"` and an increasing `seq`.

Example:

```json
{"type":"ball","seq":1,"innings":1,"over":0,"ball":1,"batter":"Aarav Sharma","bowler":"Arjun Singh","runs":4,"extras":0,"isLegal":true,"isWicket":false}
```

Client reconnect strategy: persist the last processed `seq`, reconnect with `since=<lastSeq>`, process replayed balls, then continue receiving live events.

## AI behaviour

- Commentary is generated after the ball is committed and broadcast; AI latency does not block the ball feed.
- If Gemini is not configured or fails, deterministic commentary is used.
- Ask the Match answers common statistical questions from PostgreSQL-derived facts. Unsupported questions receive a refusal.
- Moderation uses Gemini when configured and a basic keyword fallback otherwise. The fallback is not a substitute for production moderation.

## Important engineering notes / remaining hardening

1. For multi-instance deployment, use Redis pub/sub and a Socket.IO/WS-compatible distributed fan-out adapter. This baseline is single-instance.
2. Before public deployment, add WebSocket authentication, origin validation, connection limits and heartbeat/ping handling.
3. Add robust replay/live handoff synchronization under concurrent simulator writes. The baseline sends a database replay before adding the socket to live fan-out; a high-concurrency production version should use a per-match event queue or replay watermark protocol.
4. Add innings/over transition management and realistic player strike rotation. The included simulator is a demo event generator, not a rules-complete cricket engine.
5. Prediction lock uses the first stored ball of the selected over. Confirm the next-over UX and innings transition rules before judging.
6. The browser demo stores the JWT in localStorage for simplicity. For production, prefer secure, HttpOnly, SameSite cookies and CSRF protection.
7. Run a real 50-client load test from the deployed environment. Do not claim the 1-second SLO without measured results.
8. Add contract, concurrency, moderation and end-to-end tests before final submission.

## Admin

On first DB initialization, an admin is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` if configured. Signup always creates FAN users. Use the admin login to call the admin-only simulate endpoint.

## Test

```bash
npm test
```

The initial test suite is intentionally small; expand it to cover the competition acceptance criteria.

## GitHub submission

```bash
git init
git add .
git commit -m "feat: build Krikbuzz Live cricket match centre"
git branch -M main
git remote add origin YOUR_GITHUB_REPOSITORY_URL
git push -u origin main
```

Do not commit `.env`, credentials, or real API keys.
