<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * `time_entries.updated_at` made walkable, so the offline feed can send the
 * drawer's time list incrementally (D20 of dev-docs/2026-09-23-mobile-web-parity.md).
 *
 * ⚠️ `comments`' MIGRATION AGAIN (`2026_09_05_090000_a_comment_learns_to_say_when_it_changed.php`),
 * AND FOR ITS REASONS. Sent whole, 1,200 entries on 400 tasks were 157 kB on
 * EVERY pull against a 200 kB budget — so the table walks like `comments`:
 * `(updated_at, ids[])` and a tombstone bucket. That needs the column NOT NULL
 * (the feed orders by it) and a trigger, because two writers move entries with
 * a raw update that touches no timestamp — `TaskMergeService` (`task_id`) and
 * `TaskTransferService` (`tenant_id`) — and an entry moved that way would sit
 * on the absorbed task on every phone for ever.
 *
 * ⚠️ THE TRIGGER'S `now()` IS THE TRANSACTION'S START, so a merge or transfer
 * whose transaction outlives a concurrent pull can stamp moved rows behind a
 * mark that pull already took, and they are not re-sent. A known limitation,
 * shared with `comments_touched`.
 *
 * ⚠️ RLS OFF FOR THE BACKFILL, OR IT UPDATES NOTHING — the comments migration's
 * own trap: a migration has no `app.tenant_ids`, and FORCE filters an UPDATE
 * exactly as it filters a SELECT. One transaction, so a failure rolls the
 * table back to ENABLE + FORCE.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('alter table time_entries disable row level security');
        DB::statement(
            'update time_entries set updated_at = coalesce(greatest(created_at, deleted_at), created_at, now())
                where updated_at is null'
        );
        DB::statement('alter table time_entries enable row level security');
        DB::statement('alter table time_entries force row level security');

        DB::statement('alter table time_entries alter column updated_at set default now()');
        DB::statement('alter table time_entries alter column updated_at set not null');
        DB::statement('create index idx_time_entries_updated on time_entries (tenant_id, updated_at, id)');

        DB::unprepared(<<<'SQL'
            create or replace function piju_time_entry_touched() returns trigger as $$
            begin
                if new.updated_at is not distinct from old.updated_at then
                    new.updated_at := now();
                end if;

                return new;
            end;
            $$ language plpgsql;
        SQL);

        DB::statement(
            'create trigger time_entries_touched
                before update on time_entries
                for each row execute function piju_time_entry_touched()'
        );
    }

    public function down(): void
    {
        DB::statement('drop trigger if exists time_entries_touched on time_entries');
        DB::statement('drop function if exists piju_time_entry_touched()');
        DB::statement('drop index if exists idx_time_entries_updated');
        DB::statement('alter table time_entries alter column updated_at drop not null');
        DB::statement('alter table time_entries alter column updated_at drop default');
    }
};
