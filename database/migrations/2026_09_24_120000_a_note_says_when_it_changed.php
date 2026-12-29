<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * `notes.touched_at`, so the offline feed can walk a pin the way it already
 * walks an edit — `comments.updated_at`'s own migration
 * (`2026_09_05_090000_a_comment_learns_to_say_when_it_changed.php`), for the
 * same reason and NOT the same column.
 *
 * ⚠️ A NEW COLUMN, NOT `updated_at` REPURPOSED — the difference from every
 * `_touches_its_*` migration before this one. `comments.updated_at` and
 * `time_entries.updated_at` had no display meaning a trigger could clash
 * with; `notes.updated_at` is "last edited", read by the pane's meta line and
 * every row's own date (`inReaderZone`) — `TaskNoteService::pin()` leaves it
 * alone on purpose ("pinning is not an edit to what a note says"), and that
 * has to stay true. `TaskSyncFeed::page()`'s walk needs ONE column that
 * changes on every act — create, edit, pin, unpin, delete — and `updated_at`
 * is not that column here. `touched_at` is: bumped by the trigger on any
 * update the caller did not stamp itself, ordered by instead of `updated_at`
 * for this one table (`page()`'s new `$cursorColumn` argument), and read by
 * nothing else — no pane, no row, no test but the feed's own.
 *
 * ⚠️ NOT NULL, BECAUSE THE FEED ORDERS BY IT — Postgres sorts NULL last
 * ascending; the schema rule in AGENTS.md.
 *
 * ⚠️ RLS OFF FOR THE BACKFILL, OR IT UPDATES NOTHING — `comments`' own trap: a
 * migration has no `app.tenant_ids`, and FORCE filters an UPDATE exactly as
 * it filters a SELECT. One transaction, so a failure rolls the table back to
 * ENABLE + FORCE.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notes', function (Blueprint $t): void {
            $t->timestampTz('touched_at')->nullable();
        });

        DB::statement('alter table notes disable row level security');

        // The history the table already recorded, as one instant — every act
        // this row has been through so far, whichever left the latest mark.
        DB::statement(
            'update notes set touched_at = coalesce(
                greatest(
                    created_at,
                    coalesce(updated_at, created_at),
                    coalesce(pinned_at, created_at),
                    coalesce(deleted_at, created_at)
                ),
                now()
            )'
        );

        DB::statement('alter table notes enable row level security');
        DB::statement('alter table notes force row level security');

        DB::statement('alter table notes alter column touched_at set default now()');
        DB::statement('alter table notes alter column touched_at set not null');

        // ⚠️ ORDERED THE WAY THE FEED READS IT — `page()` walks
        // `(touched_at, id)` for one board set at a time now, not
        // `(updated_at, id)`; without this the walk is a sequential scan of
        // every note in the workspace on every pull.
        DB::statement('create index idx_notes_touched on notes (tenant_id, touched_at, id)');

        DB::unprepared(<<<'SQL'
            create or replace function piju_note_touched() returns trigger as $$
            begin
                if new.touched_at is not distinct from old.touched_at then
                    new.touched_at := now();
                end if;

                return new;
            end;
            $$ language plpgsql;
        SQL);

        DB::statement('drop trigger if exists notes_touched on notes');
        DB::statement(
            'create trigger notes_touched
                before update on notes
                for each row execute function piju_note_touched()'
        );
    }

    public function down(): void
    {
        DB::statement('drop trigger if exists notes_touched on notes');
        DB::statement('drop function if exists piju_note_touched()');
        DB::statement('drop index if exists idx_notes_touched');

        Schema::table('notes', function (Blueprint $t): void {
            $t->dropColumn('touched_at');
        });
    }
};
