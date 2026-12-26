# Krikbuzz Live — Architecture

## 1. Overview

Krikbuzz Live is a real-time cricket match centre built with Node.js,
Express, PostgreSQL, WebSockets and a responsive browser frontend.

The application includes:
- Live cricket scoreboard and ball-by-ball feed
- Continuously running demo match simulator
- JWT-based authentication and role-based admin access
- Over-run predictions and leaderboard
- Fan chat with rate limiting and moderation
- AI commentary and Ask the Match
- WebSocket replay and live event delivery

## 2. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express |
| Database | PostgreSQL |
| Realtime | Native WebSocket using ws |
| Authentication | JWT, bcryptjs |
| AI | Google Gemini API with fallback logic |
| Testing | Node.js test runner |
| Development | Docker Compose, npm |

## 3. Application Architecture

Browser
  |
  | HTTP REST API
  | WebSocket connection
  v
Express Server
  |
  +-- Authentication and authorization
  +-- Match and scoreboard APIs
  +-- Prediction and leaderboard APIs
  +-- Chat and moderation APIs
  +-- Ask the Match API
  +-- WebSocket connection manager
  |
  +-------------------+
  |                   |
  v                   v
PostgreSQL         AI Service
  |                   |
  |                   +-- Gemini commentary
  |                   +-- Deterministic fallback
  |                   +-- Match-grounded Q&A
  |
  v
Match Simulator
  |
  +-- Generates deliveries
  +-- Persists ball events
  +-- Updates match state
  +-- Triggers commentary and scoring
  +-- Broadcasts live events

## 4. Live Match Event Flow

1. The simulator generates a delivery.
2. The delivery is stored in PostgreSQL with a monotonically increasing
   sequence number for the match.
3. Match state and scoreboard data are updated.
4. The server broadcasts the ball event to connected WebSocket clients.
5. AI commentary is generated asynchronously, with deterministic
   fallback behaviour when Gemini is unavailable.
6. Completed overs trigger prediction scoring.

The browser tracks the latest processed sequence number and uses it
when reconnecting.

## 5. WebSocket Replay and Reconnection

The WebSocket connection accepts a match ID and a `since` sequence number.

The server:
1. Registers the client and buffers incoming live events.
2. Reads a database replay watermark.
3. Loads missed events after the requested sequence up to that watermark.
4. Sends replayed events in ascending sequence order.
5. Flushes buffered events newer than the watermark.
6. Continues normal live delivery.

This prevents live events generated during replay from being lost
or delivered ahead of the replay sequence.

The local load test checks 50 simultaneous clients receiving live
events, including duplicate and ordering checks.

## 6. Prediction Scoring

Predictions use three run buckets:

- 0-5
- 6-10
- 11+

Scoring:
- Exact bucket: 10 points
- Adjacent bucket: 3 points
- Incorrect non-adjacent bucket: 0 points

Predictions are associated with the match cycle, innings and over.
The server validates eligibility and prevents duplicate predictions.

## 7. Authentication and Roles

- Passwords are hashed using bcryptjs.
- JWT tokens authenticate protected API requests.
- New signups receive the FAN role.
- Administrative simulation actions require admin authorization.

## 8. AI and Moderation

AI functionality includes:
- Ball commentary
- Match-related question answering
- Chat moderation

Match answers use stored match statistics and facts. Unsupported
questions should receive a refusal rather than fabricated statistics.

Gemini failures can trigger deterministic commentary or local
keyword-based moderation fallback. The fallback moderation is basic
and is not production-grade.

## 9. Database

PostgreSQL stores:
- Users
- Matches
- Ball-by-ball events
- Predictions
- AI commentary
- Chat messages

Ball sequence numbers support replay and reconnect functionality.
Match cycles distinguish repeated demo innings.

## 10. Testing and Current Limitations

Automated unit tests cover:
- Run bucket mapping
- Prediction scoring
- Legal-ball scoreboard calculations

The WebSocket load test covers 50 localhost clients receiving
five live balls, checking delivery completeness, duplicates and order.

The localhost load test is not a production-scale benchmark.

Current limitations:
- The simulator is a demo generator, not a complete cricket rules engine.
- Strike rotation and some advanced cricket rules are simplified.
- Realtime fan-out is single-instance; distributed Redis pub/sub
  has not been implemented.
- Browser authentication currently uses localStorage.
- Moderation fallback is basic.
- Production deployment, monitoring and internet-scale load testing
  require separate verification.
