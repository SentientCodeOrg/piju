<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A thread follows its task onto another board.
 *
 * ⚠️ `comments.updated_at` SAYS WHEN A COMMENT CHANGED, AND A COMMENT DOES NOT
 * CHANGE WHEN ITS TASK MOVES. The offline feed walks that column, scoped
 * through the task: a comment is sent when its task is on a board the reader
 * can see AND the comment moved since the reader's cursor. Move a task from a
 * board the reader cannot see onto one they can, and the task arrives — its own
 * `updated_at` moved — while every comment on it sits below the cursor,
 * unchanged, and never arrives. The drawer draws a conversation that exists
 * with nothing in it, on every phone, until somebody edits each line.
 *
 * ⚠️ A TRIGGER ON `tasks`, FOR THE REASON THE COLUMN'S OWN TRIGGER GIVES. The
 * move is written by `TaskSpaceLinkService::setHome()` today and by whatever
 * writes `tasks.space_id` tomorrow; a service that had to remember to touch the
 * thread is the convention the first trigger was built to avoid. `space_id` is
 * the fact the feed scopes on, so it is the fact that fires this.
 *
 * ⚠️ AND `space_id` ONLY, NEVER `updated_at`. A trigger on every task edit would
 * re-send a busy card's whole thread each time somebody ticked it, which is the
 * unbounded cost the incremental walk exists to avoid. A LINK to a second board
 * (`space_links`) changes visibility too and is not covered here: linking does
 * not touch the task's own row either, so the task itself does not arrive on a
 * phone that first sees it through the link — a gap that predates this
 * migration, belongs to the task bucket, and is written up in the mobile
 * client's shipping document rather than half-fixed from here.
 *
 * ⚠️ `now()` IS THE TRANSACTION'S CLOCK, like the other trigger's, and the
 * comments trigger lets an explicit value through — so the stamp lands as
 * written. A phone whose mark is this same second still receives the rows,
 * because the walk compares `(updated_at, id NOT IN delivered)`.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            create or replace function piju_task_moved_touches_thread() returns trigger as $$
            begin
                update comments set updated_at = now() where task_id = new.id;

                return new;
            end;
            $$ language plpgsql;
        SQL);

        DB::statement('drop trigger if exists tasks_moved_touch_thread on tasks');
        DB::statement(
            'create trigger tasks_moved_touch_thread
                after update of space_id on tasks
                for each row
                when (old.space_id is distinct from new.space_id)
                execute function piju_task_moved_touches_thread()'
        );
    }

    public function down(): void
    {
        DB::statement('drop trigger if exists tasks_moved_touch_thread on tasks');
        DB::statement('drop function if exists piju_task_moved_touches_thread()');
    }
};
