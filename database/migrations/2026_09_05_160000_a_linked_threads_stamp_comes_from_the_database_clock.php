<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * The thread that follows a task onto a board is stamped on the DATABASE's
 * clock, because that is the only clock `comments.updated_at` has ever been
 * written from.
 *
 * ⚠️ `2026_09_05_150000_a_task_linked_to_a_board_arrives_there` STAMPED BOTH
 * TABLES FROM ONE VARIABLE, AND THE TWO COLUMNS DO NOT SHARE A CLOCK.
 * `tasks.updated_at` is written by the application on every act that changes a
 * card, so the linking trigger stamps it with `new.linked_at` — PHP's clock —
 * and that migration's own docblock measures why it must: four feed tests place
 * tasks in the past with `Carbon::setTestNow()`, and Postgres's `now()` is not
 * Carbon's. `comments.updated_at` is the opposite: `2026_09_05_090000` gave it
 * `default now()` and the `comments_touched` trigger precisely so that no
 * writer has to remember it, so every row in that column comes from the
 * database. Reusing the task's stamp for the thread wrote one clock's value
 * into the other clock's column.
 *
 * ⚠️ AND THE TWO CLOCKS DISAGREE BY UP TO HALF A SECOND, IN THE DIRECTION THAT
 * LOSES ROWS — not through drift, but through rounding. Every timestamp column
 * here is `timestamptz(0)`, and the two writers reach whole seconds by
 * different rules: Postgres ROUNDS (`00:00:00.9::timestamptz(0)` is
 * `00:00:01`), while Laravel serialises Carbon as `Y-m-d H:i:s` and TRUNCATES
 * (`00:00:00.9` is `00:00:00`). So a comment the database stamped in the second
 * half of a second sits a whole second AHEAD of a `linked_at` the application
 * wrote later.
 *
 * The feed then loses the thread it exists to deliver. A reader syncs, and
 * their comment mark is that rounded-up instant, `T+1`. A task on a board they
 * cannot see is linked onto one they can, a moment later but still inside
 * second `T`: the trigger stamped the task `T`, which clears the task mark
 * (also `T`, on the same PHP clock) through the walk's `id NOT IN` branch, so
 * the card arrives — and stamped its comments `T` too, a second BELOW the
 * comment mark, so the thread is filtered out of that sync and every sync
 * after it. The drawer draws a conversation with nothing in it, which is the
 * exact failure `2026_09_05_130000` was written to prevent for a move and this
 * one leaves standing for a link. It reproduces on about half of all runs — the
 * half where the earlier comment's own instant happened to round up —
 * which is why `TaskSyncFeedTest::test_a_task_linked_onto_a_visible_board_after_the_cursor_arrives_with_its_thread`
 * read as a flake and bisected onto an unrelated commit.
 *
 * ⚠️ `greatest(stamp, now())`, NOT A BARE `now()`. The database's clock is what
 * makes the stamp comparable with the mark, and taking the greater of the two
 * additionally keeps the guarantee the original trigger states — a row is never
 * moved BACKWARDS — for a caller that hands `link()` a deliberately future
 * `linked_at`. Both are the same value on any ordinary link.
 *
 * ⚠️ THE TASK'S OWN STAMP IS UNTOUCHED, and stays `new.linked_at` for the
 * reason 150000 measured. The two halves of this trigger read two different
 * clocks now because the two columns do, and the sibling trigger
 * `piju_task_moved_touches_thread` already says so — it stamps `comments` with
 * `now()` and nothing else.
 *
 * ⚠️ THE FUNCTION IS REPLACED, THE TRIGGER IS NOT. `space_links_touch_task`
 * binds a name, and `create or replace function` under that name is picked up
 * by the existing trigger with no window in which the insert fires nothing.
 * `down()` restores 150000's body rather than dropping the function, because
 * dropping it would leave that migration's trigger pointing at nothing.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            create or replace function piju_task_linked_touches_task() returns trigger as $$
            declare
                stamp timestamptz := coalesce(new.linked_at, now());
                thread_stamp timestamptz := greatest(coalesce(new.linked_at, now()), now());
            begin
                update tasks
                   set updated_at = stamp
                 where id = new.task_id
                   and (updated_at is null or updated_at < stamp);

                update comments
                   set updated_at = thread_stamp
                 where task_id = new.task_id
                   and updated_at < thread_stamp;

                return new;
            end;
            $$ language plpgsql;
        SQL);
    }

    public function down(): void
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
    }
};
