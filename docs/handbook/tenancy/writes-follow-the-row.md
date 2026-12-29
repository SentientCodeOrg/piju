# Writes follow the row

Read spans every tenant a person belongs to; **writes land in the active one**,
and the active one **follows the row being worked on** —
`App\Support\Tenancy\TenantContext::actIn()`, called from the two seams every
controller resolves through. That is what makes a second workspace writable
at all, and it is deliberately not a wider policy: nothing here passes
`tenant_id` on a write, so moving the active tenant is what moves the column
DEFAULT with it and keeps a parent and every child row it writes in ONE
workspace.

**Every write follows its row.** A handler that resolves a row by its own id —
a comment, a note, a folder, a timer run — moves the workspace itself
(`TenantContext::actIn()`), exactly as the two task and space seams do;
`WritingAnywhereWithoutSwitchingTest` is the list of the ones that did not.

> **A CREATE has no row to follow.** `POST /teams` and `POST /spaces` take an
> optional `tenant_id`, validated by `App\Http\Requests\Concerns\ChoosesWorkspace`
> against `app.tenant_ids` — the membership list, never the body — and the
> controller calls `actIn()` on it before the service writes. Left out, the row
> lands in the session's workspace, as every create did before there was a
> choice. The dialog offers the list only to somebody in more than one.
>
> **`TeamController` is the one controller that resolves its row through
> route-model binding**, so it moves the workspace itself (`actOn()`), and
> the roster check behind it asks the directory of the ACTIVE workspace —
> which is why `TaskAccessService`'s grant cache is keyed by tenant.

> ⚠️ **THE UPDATE SCALAR IS NOT WHAT STOPS A ROW CHANGING WORKSPACE**, though
> the handbook and `Rls`'s docblock both said it was. `WITH CHECK` sees only the
> NEW row, so it refuses an ordinary edit to a row that STAYS elsewhere and
> permits the move it was credited with — measured, `UPDATE 1`. The no-move rule
> is `NEW.tenant_id = OLD.tenant_id`, which needs both rows, so it is a trigger:
> `Rls::pinTenant()`.

## The pin has exactly one exception, and it is three conditions wide

Adopting a task out of your personal workspace into a company one updates
`tenant_id` in place, so that the task keeps its id and the nineteen tables
naming it need no rewriting. That is the only move the pin allows, and
`piju_tenant_is_pinned()` grants it only when all three hold:

1. `app.transfer` is `'1'`, set **transaction-locally** and in one place,
   `TaskTransferService::transfer()`. Outside that transaction the pin is
   absolute, which is what it is for every other write in the system.
2. `app.user_id` names a person. `TenantContext::apply()` writes it from the
   authenticated user and nowhere else; a context applied without one — the
   scheduler, a console sweep, a publication rendering as its publisher —
   leaves it `0` and gets nothing.
3. The workspace being **left** is that person's own, `tenants.personal_for_user_id
   = app.user_id`. Not "a personal workspace they belong to": that would rest the
   boundary on nobody ever being added to somebody else's personal workspace,
   which is an application promise, and the trigger is the backstop for when an
   application promise is broken.

> ⚠️ **`app.user_id` IS NOT A THIRD WAY TO SCOPE A READ.** No policy asks it and
> none may — isolation is the membership list, and a per-user clause inside a
> tenant policy would be a second answer to a question that has one. It exists
> because the trigger has to know whose personal workspace this is and cannot
> ask PHP.
>
> ⚠️ **ONE FUNCTION, ABOUT SIXTY TRIGGERS.** A condition dropped from
> `piju_tenant_is_pinned()` is dropped for `spaces`, `notes`, `teams`, `labels`
> and the rest at once, not just for the tables a transfer touches. The first
> version of this exception asked only that the old tenant be *some* personal
> workspace in `app.tenant_ids`, and so opened every protected table for the
> whole session. `TenantPinExceptionTest` writes past the service to prove each
> condition still bites.
