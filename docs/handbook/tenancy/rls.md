# Isolation is the database's job, not the query's

Tenant isolation is **PostgreSQL row-level security**, not a `where` clause.
The module being ported has 224 raw `DB::table()` calls that no Eloquent global
scope would ever cover, which is why the database enforces it instead.

> **MANDATORY**: a new table holding tenant data gets a `tenant_id` and a call
> to `App\Support\Tenancy\Rls::protect()`. Never hand-write policies.
> `SchemaGuardTest` fails the build if a table has a `tenant_id` and no policy,
> or is unprotected without a recorded reason in `Rls::UNPROTECTED`.

## `ENABLE` alone is worth nothing

The table owner bypasses every policy and the application connects as the owner.
`ENABLE ROW LEVEL SECURITY` without `FORCE` reads as correct, raises no warning,
and isolates **nothing**. `Rls::protect()` always emits both.

A **superuser** bypasses RLS unconditionally, `FORCE` included — which is why
`piju_app` is `NOSUPERUSER NOBYPASSRLS`, and why `SchemaGuardTest` asserts it.

## `app.tenant_ids` is the entire blast radius

Postgres believes that variable absolutely: set it to a tenant you do not belong
to and that tenant's rows come back. It is written in exactly one place,
`TenantContext::apply()`, from memberships read out of `tenant_users` — **never
from a header, query parameter or body**. The active tenant may come from the
request; the membership list may not.

## Session scope, not `SET LOCAL`

`SET LOCAL` is a **no-op outside a transaction**:

```
WARNING:  SET LOCAL can only be used in transaction blocks
```

A web request is not in a transaction. So the transaction-local form passes
every test that runs inside one and shows an **empty application** in
production. `TenantContext` uses `set_config(..., false)`, and
`SetTenantContext` middleware runs on **every** request including guests, so a
session-scoped value on a reused connection is always overwritten rather than
inherited.

## `DELETE` is filtered by RLS

`DELETE FROM tenants` with no context deletes nothing and reports `DELETE 0`
while the rows sit there. Any purge, erasure or cleanup built on `DELETE`
**succeeds and does nothing** unless the context is right. `TRUNCATE` is not
filtered.

## Three roles, three connections

| role | connection | may |
|---|---|---|
| `piju_app` | `pgsql` | serve requests. Owns the tables. No superuser, no BYPASSRLS |
| `piju_reporting` | `pgsql_reporting` | read across tenants — billing, usage, console. **No writes** |
| `piju_provisioning` | `pgsql_provisioning` | signup only: `tenants`, `tenant_users`, `users` |

> **Signup cannot use the request connection.** The INSERT policy on `tenants`
> wants an active tenant that does not exist yet — and even with a permissive
> policy, `INSERT .. RETURNING` (what Eloquent emits for `create()` and
> `insertGetId()`) **also applies the SELECT policy to the new row**. The write
> succeeds and the read-back fails, reported as `new row violates row-level
> security policy`, which names the new row and sends you to the wrong policy.
> Use `App\Services\TenantProvisioner`.

## Console commands read nothing unless told otherwise

There is no request, so no middleware, so no context. Under `FORCE` every query
returns zero rows, **nothing errors, and the run looks clean**.

For some commands the broken output is byte-for-byte the healthy one — a
backfill prints "wrote 0 ranks" both when everything already has a rank and when
RLS hid the whole database.

> **MANDATORY**: a command reading tenant data extends
> `App\Console\TenantAwareCommand` and lists its tables in `$readsFrom`.
> `assertNotBlind()` compares against a count RLS cannot filter and refuses to
> report success when zero are visible and some exist. A genuinely empty tenant
> needs `--allow-empty`, explicitly.

See also [the tenancy design](../../2026-09-01-pijuapp-tenancy-design.md) and
[the RLS spike findings](../../2026-09-01-pijuapp-rls-spike-findings.md).
