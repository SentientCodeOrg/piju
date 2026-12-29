<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * The Google cache is fastened to the account it was fetched with.
 *
 * `google_calendars.account_id` and `google_events.account_id` were plain
 * `bigint` columns with nothing underneath them. Two separate faults came out
 * of that, and one constraint each closes them.
 *
 * ⚠️ FAULT ONE: AN ORPHAN SURVIVES AN ERASURE, AND THE ERASURE REPORTS
 * SUCCESS. {@see \App\Services\Google\GoogleCalendarSync::syncCalendar()} and
 * `refreshCalendars()` write child rows AFTER a slow round trip to Google and
 * never re-read whether the account is still there — so a disconnect or a
 * deletion landing inside that window leaves rows keyed to an id nothing
 * points at. Both deletes that would reclaim them —
 * {@see \App\Services\Google\GoogleCalendarConnection::detach()} and
 * {@see \App\Services\TaskPurgeService}'s `OWNED_CHAINS` — find children
 * THROUGH the parent's ids, so a child committed after its parent has gone is
 * unreachable to both, for ever. And it is invisible as well as unreachable:
 * {@see \App\Services\AccountDeletion::prove()} walks person-named columns,
 * these tables name no person at all, so the proof passes over them and the
 * screen says the account is gone. What is left behind is not a stray integer
 * — it is meeting titles, agendas, `organizer`, `location`, `conference_url`
 * and the `attendees` jsonb: third parties' names and email addresses, held
 * after the only person who could reach them stopped existing.
 *
 * ⚠️ FAULT TWO: THE CROSS-READER INVARIANT WAS ENFORCED BY NOTHING BUT
 * APPLICATION CODE. {@see \App\Models\GoogleEvent::scopeInWindowFor()} and
 * {@see \App\Services\Google\GoogleEventDetail::for()} pair an owner-scoped
 * `account_id` subquery with an UNSCOPED `whereIn('calendar_id', <every
 * is_shown calendar in the instance>)`. That is safe only while an event's
 * `calendar_id` always belongs to its own `account_id`, which was true by
 * habit and by nothing else. One insert pairing reader A's `account_id` with
 * reader B's `calendar_id` hands A the name and colour of B's calendar —
 * `GoogleEventDetail` resolves it with an unscoped `GoogleCalendar::find()` —
 * and lets B's un-ticking decide whether A's row is drawn. The realistic ways
 * in are a backfill script, an account-merge, or a "move this event to my
 * other account" feature: all three are one careless pairing away.
 *
 * ⚠️ WHICH IS WHY THE SECOND KEY IS COMPOSITE AND A PLAIN `calendar_id`
 * FOREIGN KEY WOULD NOT DO. A single-column key proves the calendar EXISTS; it
 * says nothing about whose it is, so it would accept exactly the pairing that
 * is the whole fault. `(account_id, calendar_id)` referencing
 * `google_calendars (account_id, id)` is what makes the pairing unforgeable:
 * an event can only ever name a calendar of its own account, and the two
 * subqueries above become safe by construction rather than by convention.
 *
 * ⚠️ THE UNIQUE CONSTRAINT ON `(account_id, id)` CLAIMS NOTHING NEW. `id` is
 * already the primary key, so `(account_id, id)` is unique the moment `id` is;
 * it exists solely because Postgres will only reference columns covered by a
 * unique or primary-key constraint, and it is the SECOND column that carries
 * the meaning here. Do not read it as a uniqueness rule anybody wanted.
 *
 * ⚠️ BOTH REFERENCING COLUMNS ARE `NOT NULL`, AND THE COMPOSITE KEY IS ONLY
 * TOTAL WHILE THEY ARE. A composite foreign key is `MATCH SIMPLE` by default:
 * if EITHER column were NULL the row would satisfy the constraint without
 * being checked at all, and the pairing rule above would quietly stop applying
 * to every event with a null `account_id`. Nothing enforces `NOT NULL` staying
 * true beyond this paragraph and the baseline migration.
 *
 * ⚠️ NO NEW INDEX, AND THAT IS MEASURED AGAINST THE SCHEMA RATHER THAN
 * ASSUMED. A cascading delete has to find the children: the cascade from
 * `google_accounts` looks up `google_calendars` by `account_id`, which
 * `uq_google_calendar (account_id, google_calendar_id)` leads with, and the
 * cascade from `google_calendars` looks up `google_events` by
 * `(account_id, calendar_id)`, which `uq_google_event (calendar_id,
 * google_event_id)` leads with. Both are index scans already; a third index
 * would be paid for on every sync insert and used by nothing.
 *
 * ⚠️ AND THE SYNC NOW RAISES WHERE IT USED TO ORPHAN. An insert racing a
 * disconnect gets a foreign-key violation instead of writing an unreachable
 * row, which is the point — it is caught per calendar by `syncAccount()`'s
 * `Throwable` arm and recorded in `last_error`, and a violation from
 * `refreshCalendars()` reaches `syncAll()`'s, which records it and moves to
 * the next account. One reader's lost race is still not the run's failure.
 *
 * ⚠️ `google_event_hides` IS DELIBERATELY LEFT ALONE. It is keyed by GOOGLE'S
 * event id rather than by `google_events.id` precisely so a hide outlives the
 * rows every sync rebuilds — see 2026_09_03_140000. A foreign key there would
 * undo the reason the table is shaped that way.
 *
 * ⚠️ `TaskPurgeService::OWNED_CHAINS` AND ITS ORPHAN SWEEP ARE NOW
 * BELT-AND-BRACES, AND BOTH STAY. Neither is load-bearing any more: deleting a
 * `google_accounts` row takes its calendars and their events with it at the
 * database, and after this migration's cleanup there is no orphan left for the
 * sweep to find and no way to make another. They are kept for three reasons.
 * A deploy checks the code out and THEN migrates, so the sweep has to keep
 * working against a schema that does not have these constraints yet. The
 * explicit child deletes are what put `google_calendars` and `google_events`
 * in the counts `purgeUser()` returns and `piju:erase-account` prints — a
 * cascade deletes the rows silently, and an erasure that reported nothing
 * about them would be less legible, not more correct. And the sweep is one of
 * the few places the intent is written down at all: these two tables name no
 * person, so no guard walking the schema can see them and no person-column
 * sweep can either.
 *
 * ⚠️ CATEGORY C THROUGHOUT — no `tenant_id`, no row-level security, recorded
 * as such in `Rls::UNPROTECTED`. Nothing below interacts with a policy, and
 * these tables need no new grant: the reporting role already holds SELECT on
 * all three from the baseline.
 */
return new class extends Migration
{
    public function up(): void
    {
        // ⚠️ THE CLEANUP COMES FIRST OR THE MIGRATION DIES ON PRODUCTION DATA.
        // An `ALTER TABLE ... ADD CONSTRAINT` validates every existing row, and
        // the rows this whole migration exists because of are exactly the ones
        // that would fail it.
        //
        // ⚠️ AND THE ORDER OF THE TWO DELETES IS LOAD-BEARING: CALENDARS
        // FIRST. Sweeping events first and calendars second would let an event
        // whose calendar is ITSELF an orphan pass the pair test — its calendar
        // was still there when it was checked — and survive into the constraint
        // that then refuses it. With the calendars gone first, one pair test
        // over `google_events` catches all three shapes at once: an event whose
        // account no longer exists (its calendar went in the statement above,
        // so its pair no longer resolves), an event whose calendar no longer
        // exists, and an event pairing a live account with another account's
        // live calendar — the forgery of fault two, if any was ever written.
        DB::statement(
            'DELETE FROM google_calendars c WHERE NOT EXISTS ('
            . 'SELECT 1 FROM google_accounts a WHERE a.id = c.account_id)'
        );

        DB::statement(
            'DELETE FROM google_events e WHERE NOT EXISTS ('
            . 'SELECT 1 FROM google_calendars c WHERE c.id = e.calendar_id AND c.account_id = e.account_id)'
        );

        // The foreign key's target — see the docblock: it is a reference point,
        // not a uniqueness rule.
        DB::statement(
            'ALTER TABLE google_calendars '
            . 'ADD CONSTRAINT uq_google_calendar_account_row UNIQUE (account_id, id)'
        );

        DB::statement(
            'ALTER TABLE google_calendars '
            . 'ADD CONSTRAINT fk_google_calendar_account '
            . 'FOREIGN KEY (account_id) REFERENCES google_accounts (id) ON DELETE CASCADE'
        );

        DB::statement(
            'ALTER TABLE google_events '
            . 'ADD CONSTRAINT fk_google_event_calendar '
            . 'FOREIGN KEY (account_id, calendar_id) '
            . 'REFERENCES google_calendars (account_id, id) ON DELETE CASCADE'
        );
    }

    /**
     * ⚠️ THE ROWS THIS DELETED ARE NOT COMING BACK, and a rollback should not
     * pretend otherwise. Dropping the constraints restores the schema exactly;
     * it restores none of the orphaned meetings, which is the correct outcome —
     * they were unreachable by every reader and every service in the product,
     * and reinstating them would be reinstating the leak.
     *
     * ⚠️ AND THE UNIQUE CONSTRAINT GOES LAST. Postgres refuses to drop a
     * constraint another one depends on, so the foreign key that references it
     * has to be gone first.
     */
    public function down(): void
    {
        DB::statement('ALTER TABLE google_events DROP CONSTRAINT IF EXISTS fk_google_event_calendar');
        DB::statement('ALTER TABLE google_calendars DROP CONSTRAINT IF EXISTS fk_google_calendar_account');
        DB::statement('ALTER TABLE google_calendars DROP CONSTRAINT IF EXISTS uq_google_calendar_account_row');
    }
};
