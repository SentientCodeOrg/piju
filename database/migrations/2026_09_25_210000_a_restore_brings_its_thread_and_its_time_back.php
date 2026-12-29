<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A restore brings its thread and its logged time back.
 *
 * ⚠️ THE BIN EXPOSED A GAP THE FEED ALWAYS HAD. `TaskTrashService::restore()`
 * only ever touched `tasks.updated_at` (and the same column on any subtree/
 * ancestor it brought along) — never `comments.updated_at` or
 * `time_entries.updated_at`. A device that had already pulled the task's
 * tombstone (`dropTaskWithin()`, which hard-forgets the task's own comments
 * and time entries locally) walks the offline feed by `updated_at`, scoped
 * through the task exactly as `2026_09_05_130000_a_thread_follows_its_task_
 * onto_another_board.php` describes for a board move: a restore that moves
 * only `tasks.updated_at` re-sends the task with nothing in its thread and no
 * logged time, because every comment and time entry still sits below the
 * device's cursor, unchanged.
 *
 * ⚠️ A TRIGGER ON `tasks`, FOR THE SAME REASON THE MOVE'S OWN TRIGGER GIVES —
 * `restore()` is one caller today; a service that had to remember to touch
 * both tables on every path that can un-delete a task is exactly the
 * convention the first trigger was built to avoid. `deleted_at` going from
 * SET to NULL is the fact a restore is, so it is the fact that fires this.
 *
 * ⚠️ ONLY THAT TRANSITION, NEVER EVERY UPDATE OF `deleted_at` — a delete
 * itself must not re-stamp a thread nobody read differently (and would
 * needlessly cost every soft delete a two-table write); only the SET → NULL
 * edge is the one the feed's incremental walk cannot otherwise see.
 *
 * ⚠️ `now()`, THE TRANSACTION'S CLOCK — the two existing threads/time
 * triggers' own reason: the stamp lands as the restore's own moment, and a
 * device whose cursor is this same second still receives the rows, because
 * the walk compares `(updated_at, id NOT IN delivered)`.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            create or replace function piju_task_restored_touches_thread_and_time() returns trigger as $$
            begin
                update comments set updated_at = now() where task_id = new.id;
                update time_entries set updated_at = now() where task_id = new.id;

                return new;
            end;
            $$ language plpgsql;
        SQL);

        DB::statement('drop trigger if exists tasks_restored_touch_thread_and_time on tasks');
        DB::statement(
            'create trigger tasks_restored_touch_thread_and_time
                after update of deleted_at on tasks
                for each row
                when (old.deleted_at is not null and new.deleted_at is null)
                execute function piju_task_restored_touches_thread_and_time()'
        );
    }

    public function down(): void
    {
        DB::statement('drop trigger if exists tasks_restored_touch_thread_and_time on tasks');
        DB::statement('drop function if exists piju_task_restored_touches_thread_and_time()');
    }
};
