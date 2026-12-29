<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A change to a task's repeat rule moves the task's `updated_at`.
 *
 * ⚠️ THE SYNC FEED SENDS THE RULE ON THE TASK ROW (`recurrence`, D1 of
 * dev-docs/2026-09-23-mobile-web-parity.md), AND THAT ROW IS RE-SENT ONLY WHEN
 * `tasks.updated_at` MOVES. Five writers change `recurrences` — `set()`,
 * `clear()`, `repoint()` (the scheduler and a completion moving the rule onto
 * the next occurrence), `onReopened()` and `deleteRule()` — so the stamp lives
 * here, once, rather than in each of them: a rule moved off a task without it
 * left the old task repeating on every device, and editing that stale rule made
 * a second series.
 *
 * ⚠️ BOTH ENDS OF A MOVE ARE TOUCHED — the task the rule left and the one it
 * reached. An UPDATE that changes none of the fields the feed sends (the
 * scheduler's daily `next_run_on`/`occurrences` bookkeeping) touches nothing,
 * or every repeating task would re-sync, and re-sort as "recently updated",
 * every day.
 *
 * ⚠️ RUNS UNDER THE CALLER'S CONTEXT AND FORCE RLS, like `comments_touched`:
 * a task the context cannot see is simply not touched. `now()` is the
 * transaction's start, the limitation `comments` and `time_entries` share.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            create or replace function piju_recurrence_touches_task() returns trigger as $$
            begin
                if tg_op = 'UPDATE' and (old.task_id, old.frequency, old.interval, old.weekdays, old.mode, old.ends_on, old.max_occurrences)
                        is not distinct from (new.task_id, new.frequency, new.interval, new.weekdays, new.mode, new.ends_on, new.max_occurrences) then
                    return null;
                end if;

                if tg_op in ('UPDATE', 'DELETE') then
                    update tasks set updated_at = now() where id = old.task_id;
                end if;

                if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.task_id is distinct from old.task_id) then
                    update tasks set updated_at = now() where id = new.task_id;
                end if;

                return null;
            end;
            $$ language plpgsql;
        SQL);

        DB::statement('drop trigger if exists recurrences_touch_task on recurrences');
        DB::statement(
            'create trigger recurrences_touch_task
                after insert or update or delete on recurrences
                for each row execute function piju_recurrence_touches_task()'
        );
    }

    public function down(): void
    {
        DB::statement('drop trigger if exists recurrences_touch_task on recurrences');
        DB::statement('drop function if exists piju_recurrence_touches_task()');
    }
};
