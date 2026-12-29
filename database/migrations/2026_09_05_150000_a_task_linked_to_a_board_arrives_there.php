<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A task linked to a board arrives on the phones that can see that board.
 *
 * ⚠️ THE FEED WALKS `tasks.updated_at`, AND LINKING NEVER TOUCHED IT. The
 * incremental walk sends a task when it is on a board the reader can see AND
 * its `updated_at` moved since the reader's cursor. `TaskSpaceLinkService::link()`
 * writes a `space_links` row and nothing on the task — so a task whose home
 * board is private to somebody else, linked onto a board this reader shares,
 * became visible to them without ever having changed. The phone received the
 * `links` row, naming a task id it did not hold, and neither the task nor its
 * conversation. This is the gap the comments trigger
 * (`2026_09_05_130000_a_thread_follows_its_task_onto_another_board`) left
 * written up rather than half-fixed; it is older than that bucket, and it is
 * the task bucket's.
 *
 * ⚠️ A TRIGGER ON `space_links`, NOT A LINE IN THE SERVICE, for the reason the
 * other two triggers give: membership is written by `link()`, by the trash
 * restoring a sub-task under its parent, and by whatever writes that table
 * next; a service that had to remember to touch the task is the convention the
 * triggers exist to replace. The insert is the fact the feed scopes on, so the
 * insert is what fires this.
 *
 * ⚠️ NOT THE HOME ROW, AND NOT THE DATABASE'S CLOCK — both measured. Every task
 * is born with a `space_links` row (`createHome()`, `is_home = true`) in the
 * transaction that inserted it, and a first version of this fired there too,
 * stamping the new task with Postgres's `now()`: four feed tests that place
 * tasks in the past with `Carbon::setTestNow()` then saw every "old" task come
 * back on the next sync, because the database clock is not PHP's. So the
 * trigger skips `is_home` rows, and it stamps with `new.linked_at` — written by
 * the application from the same clock every other stamp on a task uses — never
 * moving a row backwards, and only rows that would move at all, so the comments
 * trigger is not provoked into stamping `now()` on a row this did not change.
 *
 * ⚠️ INSERT ONLY. A rank update on `space_links` is every drag on a board, and
 * `TaskService::move()` already stamps the task for those; firing on UPDATE
 * would re-send a card twice per drag. Removing a link is not covered either:
 * a task that leaves the reader's last visible board simply falls out of the
 * feed's scope, and the phone keeps a card it can no longer see the truth of
 * until a `reset` — the feed sends tombstones for a lost SPACE and not for a
 * task lost through one link, which is a larger question than this migration.
 *
 * ⚠️ NOTHING ELSE READS `tasks.updated_at` AS A FACT ABOUT THE TASK'S WORDS.
 * The command handlers' `base` maps compare VALUES, not timestamps, so a stamp
 * here is never a conflict; `TaskService` already stamps the column by hand on
 * every act that changes the card, and being put on a board is one of those.
 * The thread is stamped too, so a task and its conversation arrive together.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            create or replace function piju_task_linked_touches_task() returns trigger as $$
            declare
                stamp timestamptz := coalesce(new.linked_at, now());
            begin
                update tasks
                   set updated_at = stamp
                 where id = new.task_id
                   and (updated_at is null or updated_at < stamp);

                update comments
                   set updated_at = stamp
                 where task_id = new.task_id
                   and updated_at < stamp;

                return new;
            end;
            $$ language plpgsql;
        SQL);

        DB::statement('drop trigger if exists space_links_touch_task on space_links');
        DB::statement(
            'create trigger space_links_touch_task
                after insert on space_links
                for each row
                when (new.is_home is not true)
                execute function piju_task_linked_touches_task()'
        );
    }

    public function down(): void
    {
        DB::statement('drop trigger if exists space_links_touch_task on space_links');
        DB::statement('drop function if exists piju_task_linked_touches_task()');
    }
};
