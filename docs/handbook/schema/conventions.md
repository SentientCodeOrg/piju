# Schema conventions

- `bigint` identity primary keys. Never signed `int` — that habit broke Sentient
  OS's production deploys three times.
- `timestamptz`, never a naive timestamp. The product spans time zones by
  definition.
- `jsonb`, not `json`.
- **`NOT NULL` on any column an `ORDER BY` reads.** Postgres sorts NULL **last**
  ascending; MySQL and SQLite sort it first. Ordering code ported from Sentient
  OS assumes first.
- Idempotency tokens (`client_token`) are **globally unique — never
  `(tenant_id, client_token)`**. Tenant scoping breaks replay after a
  workspace switch, because the active tenant is exactly what changed while
  the write sat in the offline queue. Unique constraints ignore RLS, so the
  global index still catches the replay.
- Leave `users` and `notifications` to the framework.
- **No Jetstream** — its `teams` concept collides with ours.
- A tenant table gets `tenant_id` and `Rls::protect()` — see
  [row-level security](../tenancy/rls.md).
- A table naming a person goes in a purge map — see [erasure](../tenancy/erasure.md).

The 54-entry old → new table map the rename was driven from is
[here](../../2026-09-01-pijuapp-table-name-map.md).
