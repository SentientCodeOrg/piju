# A space published to the web

A space goes out read-only at **`/p/{64-hex}`**, as **one screen** fixed when it
was published. `App\Services\SpacePublication` mints, edits, re-issues and
revokes; `App\Services\PublishedBoard` assembles what the page draws; the
templates are `resources/views/public/board/`. See
[publishing a space](../../2026-09-04-pijuapp-publishing-a-board.md).

> ⚠️ **`published_spaces` CANNOT CARRY A `tenant_id`, AND ADDING ONE WOULD 404
> EVERY LINK IN THE PRODUCT WITHOUT FAILING ANYTHING.** The request has no
> session, so `SetTenantContext` has applied an EMPTY membership list and every
> protected table answers zero rows — and this row is what says *whose*
> memberships to apply. Protected, the lookup that finds the publisher finds
> nothing, for everybody, always. It is `calendar_feeds`' Category D exactly and
> is accounted for in `Rls::UNPROTECTED` on those terms.

> **THE TOKEN AUTHENTICATES AS THE PUBLISHER.** `TenantContext::apply(
> membershipsFor($row->user_id))`, out of `tenant_users` and **never out of the
> URL** — then `canViewApp()`, `canView()`, the space's own `archived_at` /
> `deleted_at`, `SpaceTabs::allows()`, and every task through
> `Task::visibleTo()` as that person. A visitor sees exactly what the publisher
> sees on that space and not one row more. **One answer for every refusal —
> null, rendered as one 404** — because a distinct status tells whoever holds a
> dead address why it died.

> **PUBLISHING IS THE OWNER'S** (`canManageSpace`), never an editor's, and never
> a personal space. It is the only control in this product that hands a space to
> somebody who is **not in it**: every other grant names a person and can be
> listed and withdrawn, while a publication is an address, and whoever holds it
> is a reader nobody wrote down.

> **READ-ONLY IS ENFORCED BY WHAT IS NOT THERE**, never by a flag on a button.
> No write endpoint exists under `/p`, the templates load no application
> JavaScript, and every space endpoint the signed-in page would use is behind
> `auth`. A control added to `resources/views/public/board/` that posts anywhere
> is the feature broken, not extended.

> ⚠️ **IT IS THE ONE UNAUTHENTICATED ENDPOINT THAT RENDERS ROWS**, so the page
> is capped at `PublishedBoard::MAX_CARDS` **in SQL**, both routes are
> throttled, and every answer carries `X-Robots-Tag: noindex` and
> `Cache-Control: no-store`. The address is a bearer credential.

> ⚠️ **AND NOTHING ON THAT PAGE MAY TRUST A COLUMN IT PRINTS INTO A `style`.**
> `e()` escapes quotes and not `;`, so an unguarded colour is not a value in a
> declaration — it is more declarations. Use `PublishedBoard::hex()`, which is
> the check `app.partials.label-chip` already applies to the same column.

> **Card facts only, and `show_assignees` is OFF by default.** Everything else a
> published space draws is a fact about the WORK; a colleague's name on the open
> web is a fact about somebody who was not asked.
