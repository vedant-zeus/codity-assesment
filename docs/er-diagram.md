# Entity Relationship Diagram

```mermaid
erDiagram
    users {
        text id PK
        text email UK
        text password_hash
        text name
        enum role
        text refresh_token_hash
        timestamp created_at
        timestamp updated_at
    }

    organizations {
        text id PK
        text name
        text owner_id FK
        timestamp created_at
    }

    org_members {
        text org_id FK
        text user_id FK
        enum role
    }

    projects {
        text id PK
        text org_id FK
        text name
        text api_key UK
        timestamp created_at
    }

    retry_policies {
        text id PK
        text queue_id FK
        enum strategy
        int base_delay_ms
        int max_delay_ms
        int max_attempts
    }

    queues {
        text id PK
        text project_id FK
        text name
        int priority
        int max_concurrency
        bool is_paused
        text default_retry_policy_id FK
        timestamp created_at
    }

    workers {
        text id PK
        text hostname
        int pid
        enum status
        text[] queues_subscribed
        timestamp started_at
        timestamp last_heartbeat_at
    }

    worker_heartbeats {
        text id PK
        text worker_id FK
        timestamp timestamp
        float cpu_load
        int active_jobs
        float memory_mb
    }

    jobs {
        text id PK
        text queue_id FK
        text type
        jsonb payload
        enum status
        int priority
        timestamptz run_at
        text cron_expression
        uuid batch_id
        text parent_job_id FK
        int attempt_count
        int max_attempts
        text idempotency_key
        text claimed_by FK
        timestamptz claimed_at
        timestamp created_at
        timestamp updated_at
    }

    job_executions {
        text id PK
        text job_id FK
        text worker_id FK
        int attempt_number
        enum status
        timestamp started_at
        timestamp finished_at
        int duration_ms
        text error_message
        text error_stack
    }

    job_logs {
        text id PK
        text job_execution_id FK
        timestamp timestamp
        enum level
        text message
    }

    scheduled_jobs {
        text id PK
        jsonb job_template
        text cron_expression
        text queue_id FK
        timestamp next_run_at
        bool is_active
        timestamp last_run_at
        timestamp created_at
    }

    dead_letter_queue {
        text id PK
        text job_id FK
        text final_error
        int attempt_count
        timestamp moved_at
        jsonb original_payload
    }

    users ||--o{ organizations : "owns"
    users ||--o{ org_members : "belongs to"
    organizations ||--o{ org_members : "has"
    organizations ||--o{ projects : "has"
    projects ||--o{ queues : "has"
    queues ||--o{ retry_policies : "has"
    queues ||--o{ jobs : "has"
    queues ||--o{ scheduled_jobs : "has"
    workers ||--o{ worker_heartbeats : "emits"
    workers ||--o{ jobs : "claims"
    workers ||--o{ job_executions : "runs"
    jobs ||--o{ job_executions : "has"
    jobs ||--o| jobs : "parent_of"
    jobs ||--o| dead_letter_queue : "moves to"
    job_executions ||--o{ job_logs : "produces"
```

## Indexes (Critical for Performance)

| Index Name | Table | Columns | Type | Purpose |
|---|---|---|---|---|
| `jobs_claim_idx` | `jobs` | `(queue_id, status, run_at)` | Composite B-tree | **Hot path** — used by every claim query poll cycle |
| `jobs_idempotency_key_idx` | `jobs` | `(idempotency_key) WHERE NOT NULL` | Partial unique | Enforces idempotency, prevents duplicates |
| `jobs_batch_id_idx` | `jobs` | `(batch_id)` | B-tree | Batch job lookups |
| `jobs_parent_job_id_idx` | `jobs` | `(parent_job_id)` | B-tree | Workflow dependency traversal |
| `wh_worker_ts_idx` | `worker_heartbeats` | `(worker_id, timestamp DESC)` | B-tree | Liveness checks — latest heartbeat per worker |
| `je_job_attempt_idx` | `job_executions` | `(job_id, attempt_number)` | B-tree | Execution history per job |
| `jl_exec_ts_idx` | `job_logs` | `(job_execution_id, timestamp)` | B-tree | Log streaming per execution |
| `sj_next_run_idx` | `scheduled_jobs` | `(next_run_at, is_active)` | B-tree | Cron scheduler — find due jobs |
| `dlq_moved_at_idx` | `dead_letter_queue` | `(moved_at DESC)` | B-tree | DLQ listing newest-first |

## Cascade Delete Behavior

```
Project deleted
  └─► queues (CASCADE)
       └─► jobs (CASCADE)
            └─► job_executions (CASCADE)
                 └─► job_logs (CASCADE)
            └─► dead_letter_queue (CASCADE)
       └─► scheduled_jobs (CASCADE)
       └─► retry_policies (SET NULL)

Organization deleted
  └─► projects (CASCADE) → (see above)
  └─► org_members (CASCADE)

User deleted
  └─► org_members (CASCADE)
  └─► organizations owned solely by this user → NOT auto-deleted
      ⚠️  Must be explicitly deleted or ownership transferred first
      Reason: Prevents accidental org deletion when a user account is removed
```
