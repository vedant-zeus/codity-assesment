# Architecture — JobFlow

## Service Diagram

```mermaid
graph TB
    subgraph Client
        FE[React Dashboard<br/>:5173]
    end

    subgraph API Service [:4000]
        Express[Express + Socket.IO]
        Routes[Routes: auth / projects / queues / jobs / workers]
        Services[Services: auth / job / queue / worker]
        Scheduler[Cron Scheduler<br/>cron-parser]
    end

    subgraph Worker Service
        Poller[Poller<br/>FOR UPDATE SKIP LOCKED]
        Executor[Executor<br/>retry / DLQ logic]
        Heartbeat[Heartbeat Sender]
        Reaper[Reaper<br/>orphan recovery]
        Semaphore[Semaphore<br/>max_concurrency]
    end

    subgraph PostgreSQL [:5432]
        DB[(jobflow DB)]
    end

    FE -- REST + WebSocket --> Express
    Express --> Routes --> Services
    Services --> DB
    Scheduler --> DB

    Poller -- SELECT FOR UPDATE SKIP LOCKED --> DB
    Executor --> DB
    Heartbeat --> DB
    Reaper --> DB
    Poller --> Semaphore --> Executor

    Services -- Socket.IO emit --> FE
```

## Data Flow

1. **Job creation**: Client → POST /queues/:id/jobs → job.service → INSERT INTO jobs (status=queued)
2. **Job claiming**: Worker Poller → `FOR UPDATE SKIP LOCKED` → UPDATE jobs SET status=claimed → returns row
3. **Execution**: Executor runs handler, creates job_executions row, appends job_logs
4. **Success**: UPDATE jobs SET status=completed; UPDATE job_executions SET status=success
5. **Failure < max_attempts**: UPDATE jobs SET status=queued, run_at=now()+delay; UPDATE job_executions SET status=failure
6. **Failure >= max_attempts**: UPDATE jobs SET status=dead_letter; INSERT dead_letter_queue
7. **Heartbeat**: Worker → INSERT worker_heartbeats + UPDATE workers.last_heartbeat_at every 10s
8. **Reaper**: Every 30s → finds workers where last_heartbeat_at < now()-60s → marks offline → requeues orphaned jobs
9. **Live updates**: After each job status change → socket.io emit job:updated to project room

## Where Locking Happens

```
Poller (Worker process)
  │
  └─► BEGIN TRANSACTION
       │
       └─► SELECT id FROM jobs
            WHERE status IN ('queued','scheduled')
              AND run_at <= now()
            FOR UPDATE SKIP LOCKED  ◄─── Row-level lock, skip already-locked rows
            LIMIT $batchSize
       │
       └─► UPDATE jobs SET status='claimed' WHERE id IN (above)
       │
       COMMIT ◄─── Lock released, but row now has status='claimed'
                   Other workers' queries skip this row on next poll
```

No external coordination (Redis, Zookeeper) required. PostgreSQL guarantees atomicity.

## Design Decisions & Trade-offs

### PostgreSQL FOR UPDATE SKIP LOCKED vs. Redis/SQS

| | Postgres SKIP LOCKED | Redis List/BRPOP | SQS |
|---|---|---|---|
| Atomicity | Native row-level | Lua scripts | Message visibility timeout |
| Ordering | Priority + run_at | FIFO only | No strict ordering |
| Query flexibility | Full SQL | Limited | Very limited |
| Retry with delay | `UPDATE run_at` | TTL hack | Visibility timeout |
| Transactional | Yes | No | No |
| Ops complexity | Same DB | Extra service | Managed, but AWS lock-in |

**Decision**: Postgres SKIP LOCKED wins for this use case because the job data is already in Postgres, retry delays are just `UPDATE run_at = now() + delay`, and transactions give us atomic "claim + mark running" in a single round trip.

### Retry Strategy Trade-offs

| Strategy | Formula | Use Case | Risk |
|---|---|---|---|
| Fixed | `base` | Rate-limited APIs with fixed windows | Thundering herd |
| Linear | `base × attempt` | Gradual backoff | Predictable, may still pile up |
| Exponential + Jitter | `rand(0, min(cap, base × 2^attempt))` | Default | Spreads load well; small jobs may wait too long |

**Default**: Exponential with full jitter. Jitter is critical — without it, N retried jobs all retry at the same time, causing a thundering herd.

### Cascade Delete Behavior

```sql
-- Projects cascade to queues → jobs → executions/logs
DELETE project → deletes: queues, jobs, job_executions, job_logs, scheduled_jobs

-- Users do NOT cascade to organizations they merely belong to
-- Only orgs they solely own would need manual cleanup
-- This is intentional: org deletion is a separate, explicit action
```

**Trade-off**: Not auto-cascading user deletes to org ownership prevents accidental mass deletion if a user account is removed. The owner must explicitly delete or transfer the org first.

### Heartbeat Consistency vs Latency

- Heartbeat interval: **10s** — low enough to detect crashes within 60s
- Stale threshold: **60s** — 6 missed heartbeats before declaring a worker dead
- Reaper interval: **30s** — catches stale workers within 90s worst case

**Trade-off**: Shorter intervals improve crash detection but add DB write load. At 10 workers × 1 heartbeat/10s = 1 insert/second into `worker_heartbeats` — negligible. Could be reduced if operating at 1000+ workers.

### Why Not a Third-Party Queue Library (Bull, BullMQ, etc.)?

The explicit requirement is to build the claiming logic ourselves to demonstrate concurrency understanding. Using Bull would hide the `FOR UPDATE SKIP LOCKED` mechanism and make the concurrency proof test meaningless.

### Semaphore vs. Worker Pool

The worker uses an in-process promise-based semaphore (`packages/worker/src/semaphore.ts`) per queue to enforce `max_concurrency`. This means a single worker process can handle multiple concurrent jobs from the same queue up to the concurrency limit, without spawning threads or processes. The semaphore releases immediately when a job completes, so new slots open up instantly.
