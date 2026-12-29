<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

/*
|--------------------------------------------------------------------------
| Schedule
|--------------------------------------------------------------------------
|
| ⚠️ TEN OF THE TWELVE COMMANDS BELOW SWEEP EVERY TENANT, AND THAT IS WHY THEY
| ARE ORDERED THE WAY THEY ARE. A command runs with no request, so no
| middleware, so no `app.tenant_ids` — and under FORCE row-level security that
| means every query returns nothing, no error is raised, and the run reports
| success. For a purge or a backfill the broken output is byte-for-byte the
| healthy one: "removed 0 rows" is what a steady state prints too.
|
| So a command reading tenant-scoped rows extends `App\Console\
| TenantAwareCommand`, declares `$readsFrom`, and sweeps through
| `eachTenant()`, which sets the context per tenant AND refuses to report
| success if a table it named has rows this connection cannot see.
|
| The ones that do NOT extend it are not oversights. Their driving table is in
| `Rls::UNPROTECTED` — a person's own calendars, accounts and mail ledger,
| which are orgless by design — so they already see every row and blindness is
| impossible for them. Naming a table in `$readsFrom` that has no policy would
| be a guard that can never fire, which reads as coverage and is not.
|
*/

// ---------------------------------------------------------------- mornings

// ⚠️ Idempotent per person per day through `digest_log`, whose unique key the
// send claims BEFORE mailing — withoutOverlapping() is a file lock in one
// container and cannot stop a manual run racing the scheduled one.
Schedule::command('tasks:send-digest')
    ->dailyAt('09:20')->withoutOverlapping()->name('tasks:digest');

// Before the digest, so an occurrence created this morning is in the mail that
// goes out twenty minutes later rather than waiting a day to be noticed.
//
// ⚠️ Only `on_schedule` rules. The other mode spawns at the moment of
// completion, and a scheduled run that also handled them would double every
// series. One occurrence per rule per run, so a scheduler that was down for a
// month resumes rather than creating a month of back-dated tasks.
Schedule::command('tasks:spawn-recurring')
    ->dailyAt('05:40')->withoutOverlapping()->name('tasks:spawn-recurring');

// Its sibling, five minutes later — block series rather than task series. Not a
// branch of the entry above, because the two answer different questions: a task
// has at most one live occurrence, so that command creates ONE per rule per run
// and repoints the rule at it, while a block series must show many rows at once
// (next week's five mornings, all on the planner) and this one fills a WINDOW
// and moves a watermark.
//
// ⚠️ Also no back-fill. A scheduler down for a week resumes from today rather
// than writing a week of mornings that are already over, and the watermark is
// what makes a deleted occurrence stay deleted with no tombstone table.
//
// ⚠️ NOT tenant-aware, and it does not need to be: both tables it touches —
// `time_block_recurrences` and `time_blocks` — are Category D and carry no
// policy, so this sweep already sees every workspace's rules.
Schedule::command('tasks:spawn-recurring-blocks')
    ->dailyAt('05:45')->withoutOverlapping()->name('tasks:spawn-recurring-blocks');

// ----------------------------------------------------------- through the day

// Every MINUTE, and it has to be. The smallest offset the schedule picker
// offers IS five minutes, so a five-minute tick can honour "5 minutes early" to
// within five minutes — which is a reminder arriving at the moment the task is
// due, saying it is early. A tick can never be coarser than the smallest
// interval a reader is allowed to ask for.
//
// Cheap enough to run sixty times an hour: the candidate query is one indexed
// range on `remind_at` over rows that are armed and unclaimed, which on an
// ordinary minute matches nothing at all. withoutOverlapping(5) rather than
// bare — a scan that somehow ran long must not stack ticks behind it, and the
// five-minute expiry is what stops a killed run holding the lock for ever. It
// is not the safety net either: the claim is a conditional UPDATE, so a manual
// run racing the scheduled one still cannot double-send.
//
// ⚠️ AND IT IS WHY assertNotBlind() ASKS exists() RATHER THAN count(). This is
// the cadence that made a count on the healthy path expensive: once per tenant
// per minute, for ever, to produce a number nothing reads.
Schedule::command('tasks:send-reminders')
    ->everyMinute()->withoutOverlapping(5)->name('tasks:reminders');

// Habit wall-clock nudges — same minute cadence as task reminders. Category C
// (`habits`, `habit_reminder_sends`), so not tenant-aware. Quiet hours do not
// apply: a habit reminder is the reader's own chosen moment, same exemption
// task reminders use via QuietHours::EXEMPT_EVENTS.
Schedule::command('habits:send-reminders')
    ->everyMinute()->withoutOverlapping(5)->name('habits:reminders');

// ⚠️ ON THE HOUR, AND THE SETTINGS SCREEN PROMISES EXACTLY THAT. A reader who
// asks for an event to arrive "together" is told when together happens, so this
// cadence is part of the feature rather than an implementation detail — moving
// it means changing `app.notify_batched_hint` in all three languages.
//
// ⚠️ AND IT IS THE ONLY THING THAT SENDS A HELD NOTIFICATION. Items batched
// inside somebody's quiet hours are skipped here and left in the pile, which is
// why the two mechanisms do not stack into a double delay.
Schedule::command('tasks:send-batched-notifications')
    ->hourly()->withoutOverlapping(30)->name('tasks:batched-notifications');

// The Google Calendar events My Tasks draws beside the deadlines.
//
// ⚠️ FIFTEEN MINUTES IS THE PRICE OF NOT FETCHING ON RENDER. A calendar screen
// that asked Google while drawing would hang the busiest page for everybody who
// has connected the moment Google is slow, so the grid reads a cache and this
// fills it. The settings page states when it last ran and offers a Refresh.
//
// ⚠️ NOT EVERY MINUTE. This is an outbound HTTP call per connected reader per
// shown calendar; at a minute's cadence a dozen readers would be several
// thousand requests a day against a quota the whole instance shares.
//
// ⚠️ NOT tenant-aware: `google_accounts`, `google_calendars` and
// `google_events` are Category C — a person's Google account means nothing
// different because they joined a second workspace.
Schedule::command('tasks:sync-google-calendars')
    ->everyFifteenMinutes()->withoutOverlapping(15)->name('tasks:google-calendars');

// The same job for calendars subscribed to by address rather than by account.
//
// ⚠️ OFFSET FROM THE GOOGLE SWEEP BY DESIGN. Both are outbound HTTP over the
// same connection pool, and running them on the same tick makes every quarter
// hour a burst rather than two small ones.
//
// ⚠️ AND THE POLL IS NEARLY FREE. Each fetch carries If-None-Match and
// If-Modified-Since, so a calendar nobody has touched answers 304 with no body
// and nothing is re-expanded.
//
// ⚠️ NOT tenant-aware, for the reason above: Category C.
Schedule::command('tasks:sync-calendar-subscriptions')
    ->cron('7,22,37,52 * * * *')->withoutOverlapping(15)->name('tasks:calendar-subscriptions');

// The shared demo account, wiped and reseeded at :00 and :30. Unless
// `piju.demo` is configured it only LOCKS the account — keep it scheduled, so a
// lost env locks the demo within 30 minutes.
//
// ⚠️ NOT tenant-aware, and deliberately: it reads the demo's workspaces over
// `pgsql_reporting` and deletes only through `WorkspaceDeletion::purge()`,
// which applies each context itself — see the command's docblock.
// dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D5
Schedule::command('piju:demo-reset')
    ->everyThirtyMinutes()->withoutOverlapping(25)->name('piju:demo-reset');

// --------------------------------------------------------- sunday, off-hours

// Weekly, not daily: this reclaims disk from deletions made three months ago,
// so there is nothing a daily run would catch sooner — and it is the one job
// here that destroys data, which is a smaller surface run once a week.
//
// ⚠️ 90 days is the ONLY undo a deleted task has. There is no restore route, so
// anything past the window is gone from the database and from disk together.
// Change the window through TASKS_PURGE_RETENTION_DAYS, not here.
//
// 03:10 Sunday: after the nightly jobs and well before the morning digests, so
// a long first run cannot delay anything anybody is waiting for.
Schedule::command('tasks:purge-deleted')
    ->weeklyOn(0, '03:10')->withoutOverlapping()->name('tasks:purge-deleted');

// The workspace's own end. Deleting one in the interface writes a date and
// nothing else — the workspace carries on working, a banner says when it
// goes, and any of its admins can clear it — and this is the only code in the
// product that issues the DELETE.
//
// ⚠️ DAILY, NOT WEEKLY, unlike the purge above it. The grace period is what
// somebody was told: "deleted on the 9th" has to mean the 9th, and a weekly
// sweep would make it mean any day up to the 15th.
//
// ⚠️ 03:30, AFTER BOTH TASK PURGES. One workspace going takes every board
// and task in it by cascade, so running this first would leave those two
// sweeping rows that are about to disappear anyway.
//
// ⚠️ NOT tenant-aware in the `TenantAwareCommand` sense: it reads `tenants`
// over `pgsql_reporting`, and its own check is stronger — every purge proves
// the row is gone afterwards and throws if it is not.
Schedule::command('piju:purge-workspaces')
    ->dailyAt('03:30')->withoutOverlapping()->name('piju:purge-workspaces');

// The other half of the mail ledger's life. `mail_messages` records a decision
// about every letter that reaches the tasks mailbox — including every
// stranger's — and until this ran, nothing ever removed one. It trims SKIP rows
// only: a row with a task_id is what stops a re-forward minting a second task,
// and it has to outlive the task itself.
//
// ⚠️ NOT tenant-aware: `mail_messages` is Category D and carries no policy.
Schedule::command('tasks:prune-mail-ledger')
    ->weeklyOn(0, '03:20')->withoutOverlapping()->name('tasks:prune-mail-ledger');

// The product's MEMORY, as opposed to its bin. `activity` is the one table here
// that only ever grows — every create, move, comment, completion, deadline
// change and access grant since the product shipped.
//
// ⚠️ IT PRUNES THE TASK DRAWER'S TIMELINE AS WELL AS THE ACTIVITY PAGE: they
// read the same rows. A task worked on for longer than the window shows its
// history back to the cutoff and nothing before it. The window is a year for
// that reason, and it moves through TASKS_EVENT_RETENTION_DAYS, not here.
//
// ⚠️ THE ROW THAT SAYS A THING BEGAN IS NEVER REMOVED, at any age — a timeline
// starting at "moved it to Doing" reads as data loss, not as retention.
Schedule::command('tasks:purge-events')
    ->weeklyOn(0, '03:40')->withoutOverlapping()->name('tasks:purge-events');

/*
|--------------------------------------------------------------------------
| tasks:poll-inbound — every minute
|--------------------------------------------------------------------------
|
| ⚠️ THIS WAS DELIBERATELY UNSCHEDULED UNTIL 2026-09-02, AND THE QUESTION THAT
| HELD IT IS NOW ANSWERED. The poller turns forwarded mail into a task in the
| recipient's PERSONAL SPACE; `spaces` is tenant-scoped and `mail_tokens` is
| not, because a token identifies a PERSON and a person can belong to two
| workspaces. Run with no context, row-level security showed the poller no
| space at all and every message became a `no_space` ledger row — for
| everybody, silently.
|
| The answer is the one the product already gives everywhere a create arrives
| with no board: the recipient's DEFAULT WORKSPACE, re-checked against
| `tenant_users` and falling back to their lowest membership.
| {@see \App\Services\Mail\TasksInboundMailService::createFor()} sets it per
| message and restores the previous context in a `finally` — the loop visits
| several people, and a context left behind would write the next person's mail
| into the previous person's workspace.
|
| ⚠️ A PER-TENANT MAIL ADDRESS IS STILL THE BETTER SHAPE, and this does not
| close it: with one address per workspace the token would CARRY the
| workspace and nobody would have to have a default. That is a feature; this
| is the rule that makes the feature work today.
|
| ⚠️ EVERY MINUTE IS THE PROMISE, not a cadence somebody picked: "forward a mail
| to your own secret address and it is in your backlog by the next minute". It
| costs nothing when no mailbox is configured — the command asks
| TasksMailboxSettings first and exits without connecting.
|
| ⚠️ AND IT RUNS AS ITS OWN SUBPROCESS. `Schedule::command()`, never
| `Schedule::call()`: this parses untrusted mail, and memory exhaustion in a
| parser is a PHP fatal rather than a Throwable — in-process it would kill
| `schedule:run` itself and strand every other job behind it.
|
*/
Schedule::command('tasks:poll-inbound')
    ->everyMinute()
    ->withoutOverlapping(5)
    ->name('tasks:poll-inbound');

Schedule::command('requests:prune-idempotency')
    ->dailyAt('01:25')
    ->withoutOverlapping()
    ->name('maintenance:idempotency-cleanup');

// The not-for-profit waiver's clock: waivers past their date become expired
// (the plan stays; the price returns to the catalogue's), proof files past
// their retention are deleted, and admins are reminded once when renewal is
// due. See App\Services\NonprofitWaivers.
//
// ⚠️ NOT tenant-aware in the `TenantAwareCommand` sense: both read `tenants`
// over `pgsql_reporting` and write through `pgsql_provisioning`; the one write
// to a tenant table runs inside `TenantContext::eachTenant()`.
Schedule::command('piju:waivers-expire')
    ->dailyAt('03:40')->withoutOverlapping()->name('piju:waivers-expire');
Schedule::command('piju:waivers-remind')
    ->dailyAt('08:10')->withoutOverlapping()->name('piju:waivers-remind');
