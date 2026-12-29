# Development

```bash
docker compose up -d          # Postgres on 5433 (and the test cluster on 5434)
php artisan migrate
php artisan test
npm run dev                   # or `npm run build` -- see ../frontend/assets.md
```

## Opening it in a browser

```bash
php artisan db:seed --class="Database\Seeders\DevSeeder"
npm run build
php artisan serve --port=8100
```

Then sign in at **`/login`** as `dev@piju.test` / `password`.

**AI assist needs `ANTHROPIC_API_KEY` in the environment** — one key for the
whole product, read through `config('services.anthropic.key')`. It is not a
setting: `settings` is tenant-scoped, so a stored key was one per workspace.
Without it every AI tab says so and nothing calls out. **Google Calendar is
the same shape**: `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, one client for
the product, read by `GoogleCalendarSettings`; each person then connects their
own account. Neither pair is ever a `settings` row.

## Seeding

`DevSeeder` writes one admin (`dev@piju.test` / `password`), one tenant, one
space, three sections and six tasks. It is re-runnable — it stops if the admin
is already there.

> **A seeder must write THROUGH the tenant context, not around it.** Only the
> tenant and its membership go through `pgsql_provisioning` (a tenant cannot be
> created by a connection already scoped to one); everything else is written on
> the ordinary connection with `TenantContext::apply()` set, so `tenant_id`
> comes from the column default and the rows land under the policies pages
> actually run under. Seeding entirely through the provisioning connection
> produces data no page can read, and the first symptom is an empty space rather
> than an error.

> **`password_hash`, not `password`.** Both columns exist; only the first is
> read (`User::getAuthPassword()`). Seeding Laravel's own column makes an
> account that looks complete and cannot sign in.
