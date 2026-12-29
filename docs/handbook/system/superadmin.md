# `/system/*` — the superadmin section

Usage, AI spend, the Mailbox, the Log, the Audit, Jobs and the two app tabs:
the product's own screens. Gated as a GROUP — the route group carries `superadmin`, and
`TasksNavigation::superadminOnly()` names the rail item and every tab, so a
customer sees no item, no tab, no settings-search hit. A page added under
`/system` is gated by being there; a page added to Settings is not.

**Superadmins are set from a shell and nowhere else** — `users.is_superadmin`
has no screen and no request that writes it (registration guards it):

```bash
php artisan piju:superadmin grant you@example.com
php artisan piju:superadmin list
```

`DevSeeder` makes `dev@piju.test` one. The last superadmin cannot be revoked.

**AI spend is recorded in `ai_usage`, tenant-scoped**, so the cap on the AI tab
is the workspace's. The superadmin page at `/system/ai-usage` reads it
across every workspace over `pgsql_reporting` — the one screen that does —
through `App\Services\Ai\AiSpendByWorkspace`.

## Paging

> **EVERY LIST IN `/system` IS PAGED, AND THE PICKER IS THE ONE THAT IS NOT.**
> Four of them — accounts, orphaned spaces, orphaned workspaces, AI spend —
> cited `WorkspacePicker::LIMIT`'s "a cap, not a page: paging would be a second
> way to walk every customer's address one screen at a time". That holds for a
> typeahead, which is narrowed by typing and cannot have a Next button, and it
> held for nothing else: a superadmin who can search this data already reaches
> every row, so the cap withheld nothing and merely made the fifty-first
> account, space, workspace and failed job unreachable through the product.
> `App\Services\System\Pager` carries the arithmetic, `Pager::props()` hands a
> screen the URLs and the "showing" sentence, and `resources/js/ui/system/Pager.tsx`
> draws it — the section is React since 2026-09-05, see
> [frontend/react](../frontend/react.md).
>
> ⚠️ **A PAGED LIST NEEDS A TOTAL ORDER, AND TWO OF THESE DID NOT HAVE ONE.** An
> `ORDER BY` that does not uniquely determine the sequence is harmless on one
> capped screen and, paged, is how a row appears on two pages while another
> appears on none — the database is free to break the tie differently per query.
> Orphaned spaces ordered by `workspace, name` and failed jobs by `failed_at`
> alone; both now carry the id as the last term, as `OrphanedWorkspaces` already
> did over `tenants.name`.
>
> ⚠️ **AND THE AUDIT LOG STILL WALKS BY ID, DELIBERATELY.** It is a record
> rather than a view of current state: an entry written between two page loads
> must neither be skipped nor repeated, and its order is by a unique monotonic
> column, so a keyset is both possible and required. The offset pager is right
> for lists ordered by names and totals, where a keyset would need the whole
> sort tuple in the URL.

**Desktop app / Mobile app** (`/system/apps/{desktop,mobile}`) list signed-in
device tokens by the `X-Piju-Client: <app>/<version>[ <ota-id>]` header the
apps' shared transport sends; `RecordAppClient` stamps it on
`personal_access_tokens.client_*`. A new API client header must also go in
`config/cors.php`'s `allowed_headers`, or the desktop's preflight fails.

See also [the audit log](audit.md) and [scheduled jobs](scheduler.md).
