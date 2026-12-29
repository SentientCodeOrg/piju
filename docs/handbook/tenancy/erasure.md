# Erasure must span tenants, and the dangerous case looks healthy

The console-blindness guard catches an operation running with **no** context.
The one that matters runs with a **correct** one.

A purge built on `DELETE .. WHERE user_id IN (..)` — which is what it looks like
when the only scope was ever "the whole database" — is silently narrowed by RLS
to the **active** tenant. Rows really are deleted, so the count is non-zero and
every blindness check passes. The person is erased from the workspace whose
admin pressed the button and left intact in every other one.

Erasure is the one operation where partial-but-plausible beats failing: nobody
reports "my data is still in org B", because the only person who would look is
the one who asked to be forgotten.

> **MANDATORY**: erasure goes through `App\Support\Tenancy\TenantSpan::erase()`,
> which visits every tenant the user belongs to and then **proves** nothing of
> theirs survives, reading past every policy. Never run a purge as `BYPASSRLS` —
> that hides the whole erasure path from the isolation suite, and a purge is
> exactly what that suite should be watching.

> ⚠️ **AND THE MEMBERSHIPS ARE NOT THE LIST OF WORKSPACES A PERSON IS IN.**
> `WorkspaceRoster::remove()` takes away the seat, the space access and the
> unspent links, and leaves every task, section, label, note and alert exactly
> where it was — so a span over `tenant_users` walks straight past the workspace
> holding somebody's entire body of work. Measured in production 2026-09-04: an
> account removed from its one workspace and then deleted left 16 tasks, 3
> sections, 3 labels, a space, a preference and an alert behind, and answered the
> superadmin with a 500. `AccountDeletion::tenantsHolding()` reads the purge maps
> over `pgsql_reporting` and hands the span every workspace still naming them.

> ⚠️ **THE PROOF RUNS AFTER THE COMMIT, SO A FAILED ERASURE CANNOT BE RETRIED
> FROM THE PAGE** — the `users` row has already gone and the screen answers
> `system_user_unknown`. Finish it from a shell:
> ```bash
> php artisan piju:erase-account 5 --test
> ```

> ⚠️ **HOURS STAY, UNNAMED — NOTHING REFUSES A DELETION OVER THEM.** Until
> 2026-10-16 an account with `time_entries` could not be deleted; App Store
> guideline 5.1.1(v) needs every account deletable, so `time_entries.user_id`
> is in `USER_NAMED_COLUMNS` and nulled like any other signature. Every surface
> showing a time entry's person reads a null as `app.js.time_former_member`
> ("Former member"); the sync feed sends it as `user_id: 0` because the device
> table is `not null`. A query grouping or counting by `user_id` must not let
> NULL fold into somebody's total — `COUNT(DISTINCT)` skips it.

> ⚠️ **SIGN IN WITH APPLE IS REVOKED ON DELETION.** `apple_grants` keeps the
> refresh token (encrypted) with the client that issued it;
> `AccountDeletion::erase()` reads it first and posts to Apple's revoke
> endpoint after the rows commit. Best effort: a failure is logged without the
> token and never keeps the account.

> **A NEW TABLE THAT NAMES A PERSON GOES IN ONE OF THE TWO PURGE MAPS**, or
> cascades from `users`, or is listed in `TaskPurgeService::KEPT_COLUMNS` with
> why. `PurgeMapGuardTest` walks every bigint column in the schema and fails the
> build otherwise — twenty of them were in neither map by the time it was
> written, including the Google refresh tokens and every note.
