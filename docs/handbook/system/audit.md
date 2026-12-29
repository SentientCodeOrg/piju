# The audit log

> **MANDATORY**: a superadmin verb that changes something records itself in
> `App\Services\SystemAudit`. The section had nine of them — suspend, erase,
> bin a space, wind up a workspace, call one off, grant a waiver, refuse one,
> empty the log, change the mailbox — every one of them irreversible or near it,
> and none leaving a trace a second superadmin could read. The sharpest was the
> log: the one screen in the product with no undo recorded its own use in the
> file it had just emptied.
>
> The rule the product already applied one floor down: `tenant_users.suspended_by`
> is a dangling id on purpose, because "losing the record of the act would be
> worse". Read it at `/system/audit`.

> ⚠️ **`system_audit` HAS NO `tenant_id`, AND ADDING ONE WOULD EMPTY THE PAGE
> WITHOUT FAILING ANYTHING.** Half of what it records is aimed at a workspace,
> so the column reads as the obvious thing to add — `SchemaGuardTest` would then
> demand `Rls::protect()`, and the policies would hide the whole log from its
> only reader, because a superadmin is a member of none of the workspaces their
> acts are about. Enabled, forced, green, and blank. The workspace is
> `subject_id` under `subject_type = 'workspace'` — a reference, not a scope.

> ⚠️ **AND THE ENTRY OUTLIVES BOTH PARTIES, WHICH IS WHY THE ID COLUMNS DANGLE.**
> The commonest act here erases an account, and the row saying so is written
> AFTER that account has gone: a foreign key, a cascade or a place in either
> purge map would delete the record of the deletion. `subject_user_id` is a
> second column purely so `PurgeMapGuardTest` can SEE it — that guard matches on
> a column's NAME — and `TaskPurgeService::KEPT_COLUMNS` carries the reason.
> A person's id parked in the general-purpose `subject_id` would survive the
> erasure silently, with nothing written down anywhere.

> ⚠️ **NEVER RECORD A CREDENTIAL OR ANYTHING THAT MIGHT CARRY ONE.** Nothing
> purges this table, so a secret reaching it is what the log page next door
> exists to remove, with no way to remove it. `mailbox.save` records field NAMES
> and never their values, because one of those fields is the mailbox password; a
> failed erasure records the exception's CLASS and never its message, which
> carries bound query parameters.

> **The values an act was ABOUT are the record and belong here** — the note a
> reviewer wrote on a waiver, the date a wind-up was set for, the id of the job
> that was put back. An audit that said only "a waiver was decided" would send
> the next reader to the row it was about, which by then says whatever it says
> now. The line is provenance, not sensitivity: a value the superadmin chose,
> naming what they did, is the entry; a value the SYSTEM was holding — a
> secret, an exception message, a request body — is not.
