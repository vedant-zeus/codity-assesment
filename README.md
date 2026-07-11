# JobFlow — Distributed Job Scheduling Platform

A production-inspired distributed job scheduler with atomic job claiming, retry/DLQ logic, real-time dashboard, and a concurrency proof test suite.

---

## Quick Start

### Prerequisites
- Docker & Docker Compose
- Node.js 20+ (for local dev without Docker)

### 1. Clone and configure

```bash
git clone <repo>
cd jobflow
cp .env.example .env
# Edit .env with your secrets
```

### 2. Start everything

```bash
docker-compose up
```

This starts:
| Service | Port | Description |
|---|---|---|
| PostgreSQL | 5432 | Database |
| API | 4000 | REST API + WebSocket |
| Worker | — | Background job processor |
| Frontend | 5173 | React dashboard |

### 3. Seed the database

```bash
docker-compose exec api npm run db:seed
```

### 4. Open the dashboard

Visit [http://localhost:5173](http://localhost:5173)

**Demo credentials:**
- Admin: `admin@jobflow.dev` / `admin123!`
- Member: `member@jobflow.dev` / `member123!`

---

## Local Development (without Docker)

```bash
# Install deps
npm install

# Set up env
cp .env.example .env
# Edit DATABASE_URL to point to a local Postgres instance

# Run migrations
npm run db:migrate

# Seed
npm run db:seed

# Start all services concurrently
npm run dev
```

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | — | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | — | Access token signing secret (min 32 chars) |
| `JWT_REFRESH_SECRET` | — | Refresh token signing secret (min 32 chars) |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Access token TTL |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | Refresh token TTL |
| `PORT` | `4000` | API server port |
| `CORS_ORIGIN` | `http://localhost:5173` | Allowed CORS origin |
| `WORKER_POLL_INTERVAL_MS` | `500` | How often workers poll for jobs |
| `WORKER_HEARTBEAT_INTERVAL_MS` | `10000` | Heartbeat frequency |
| `WORKER_REAPER_INTERVAL_MS` | `30000` | How often reaper runs |
| `WORKER_STALE_THRESHOLD_MS` | `60000` | Heartbeat age before worker marked stale |
| `WORKER_SHUTDOWN_GRACE_MS` | `15000` | Grace period on SIGTERM |
| `WORKER_BATCH_SIZE` | `5` | Max jobs claimed per poll cycle |

---

## Running Tests

```bash
# Start test database
docker-compose -f docker-compose.test.yml up -d

# Run all tests
npm run test

# Run just the concurrency proof test
cd packages/api && npx vitest run tests/concurrency/claim.test.ts

# Run integration tests
cd packages/api && npx vitest run tests/integration
```

---

## Project Structure

```
jobflow/
├── docker-compose.yml          # All services
├── docker-compose.test.yml     # Isolated test DB
├── packages/
│   ├── api/                    # Express API + WebSocket
│   │   ├── prisma/
│   │   │   ├── schema.prisma   # Authoritative DB schema
│   │   │   ├── seed.ts         # Demo data
│   │   │   └── migrations/     # SQL migrations
│   │   ├── src/
│   │   │   ├── index.ts        # App bootstrap
│   │   │   ├── lib/            # Prisma, logger, config
│   │   │   ├── middleware/     # Auth, error handler
│   │   │   ├── routes/         # auth, projects, queues, jobs, workers
│   │   │   ├── services/       # Business logic
│   │   │   └── ws/             # Socket.IO dashboard
│   │   └── tests/
│   │       ├── concurrency/    # §8 concurrency proof
│   │       └── integration/    # API tests
│   ├── worker/                 # Background job processor
│   │   └── src/
│   │       ├── index.ts        # Bootstrap, SIGTERM handler
│   │       ├── poller.ts       # FOR UPDATE SKIP LOCKED loop
│   │       ├── executor.ts     # Job execution, retry, DLQ
│   │       ├── heartbeat.ts    # DB heartbeat sender
│   │       ├── reaper.ts       # Orphan job recovery
│   │       ├── semaphore.ts    # max_concurrency enforcement
│   │       └── handlers/       # Job type → handler registry
│   └── frontend/               # React dashboard
│       └── src/
│           ├── pages/          # Overview, Queues, Jobs, Workers, DLQ
│           ├── components/     # Layout, StatusBadge
│           ├── hooks/          # useSocket, usePolling
│           ├── store/          # Zustand
│           └── lib/            # Axios client
└── docs/
    ├── architecture.md         # Design decisions
    └── er-diagram.md           # Entity relationship diagram
```

---

## API Documentation

Swagger UI available at [http://localhost:4000/api/docs](http://localhost:4000/api/docs) when the API is running.

---

## Architecture

See [docs/architecture.md](docs/architecture.md) for:
- Service diagram
- Data flow
- Why PostgreSQL `FOR UPDATE SKIP LOCKED` over Redis/SQS
- Retry strategy trade-offs
- Cascade delete decisions
- Heartbeat consistency vs latency

---

## Key Design Decisions

### Atomic Job Claiming

The core of this system is the claim query in `packages/worker/src/poller.ts`:

```sql
UPDATE jobs
SET status = 'claimed', claimed_by = $workerId, claimed_at = now()
WHERE id IN (
  SELECT id FROM jobs
  WHERE queue_id = $queueId
    AND status IN ('queued', 'scheduled')
    AND run_at <= now()
  ORDER BY priority DESC, run_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT $batchSize
)
RETURNING *;
```

`FOR UPDATE SKIP LOCKED` causes each worker transaction to skip rows already locked by another worker. This provides atomic, no-double-execution claiming without any external coordination service.

### Retry Strategies

Three delay formulas selectable per queue:
- **Fixed**: `delay = base_delay_ms`
- **Linear**: `delay = base_delay_ms × attempt_number`
- **Exponential**: `delay = rand(0, min(cap, base × 2^attempt))` (full jitter — avoids thundering herd)

### Worker Liveness

Workers send a heartbeat every 10s. The Reaper runs every 30s and marks any worker whose `last_heartbeat_at` is >60s ago as `offline`, then requeues all their `claimed`/`running` jobs.

### Idempotency

Jobs can set an `idempotency_key`. Before execution, the worker checks for a prior `completed` execution with that key. If found, the job is marked completed without re-running. The DB enforces uniqueness via a partial index.
