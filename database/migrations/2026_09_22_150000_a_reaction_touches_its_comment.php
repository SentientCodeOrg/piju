<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A reaction touches its comment, the way a task move touches its thread.
 *
 * ⚠️ `comment_reactions` HAS NO `updated_at`, so the offline feed cannot walk
 * it on its own ({@see \App\Services\Api\TaskSyncFeed} sends `reactions`
 * nested under `commentRow()`, not as a whole-set bucket). Reacting or
 * withdrawing must therefore read as the COMMENT changing, the same way a
 * pin or a raw `task_id` move already does — see
 * `2026_09_05_090000_a_comment_learns_to_say_when_it_changed.php`, whose
 * `comments_touched` trigger stamps `now()` on any UPDATE that does not
 * already carry an explicit value.
 *
 * ⚠️ STATEMENT-LEVEL, OVER THE TRANSITION TABLE, NOT `FOR EACH ROW`. An
 * erasure deleting somebody's 400 reactions would otherwise run 400 single-row
 * UPDATEs, several on the same comment; one UPDATE per statement touches each
 * DISTINCT comment once. Two triggers because a transition table names one
 * event's rows (`NEW TABLE` exists for INSERT only, `OLD TABLE` for DELETE
 * only), sharing one function that branches on `TG_OP`. The UPDATE runs under
 * the caller's own context and FORCE RLS, exactly as the per-row one did — a
 * comment the context cannot see is simply not touched, and a workspace purge
 * whose cascade already removed the comments updates zero rows.
 *
 * ⚠️ THIS ALSO COVERS ERASURE'S DELETES ({@see \App\Services\TaskPurgeService}),
 * for free: a purge that removes somebody's reactions moves the comment's
 * `updated_at`, so the comment re-sends with their reaction gone on the next
 * pull, the same as any other edit.
 *
 * ⚠️ `UPDATE` OF `tenant_id` IS LEFT OUT ON PURPOSE. `comment_reactions` never
 * has its `tenant_id` changed in place — a transfer moves the comment's own
 * row, whose trigger (`comments_touched`) already fires on that update — so
 * there is nothing here for an `UPDATE` case to cover.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
            create or replace function piju_reaction_touches_comment() returns trigger as $$
            begin
                if tg_op = 'INSERT' then
                    update comments set updated_at = now()
                        where id in (select comment_id from reacted);
                else
                    update comments set updated_at = now()
                        where id in (select comment_id from withdrawn);
                end if;

                return null;
            end;
            $$ language plpgsql;
        SQL);

        DB::statement('drop trigger if exists comment_reactions_touch_comment on comment_reactions');
        DB::statement('drop trigger if exists comment_reactions_touch_comment_on_delete on comment_reactions');
        DB::statement(
            'create trigger comment_reactions_touch_comment
                after insert on comment_reactions
                referencing new table as reacted
                for each statement execute function piju_reaction_touches_comment()'
        );
        DB::statement(
            'create trigger comment_reactions_touch_comment_on_delete
                after delete on comment_reactions
                referencing old table as withdrawn
                for each statement execute function piju_reaction_touches_comment()'
        );
    }

    public function down(): void
    {
        DB::statement('drop trigger if exists comment_reactions_touch_comment on comment_reactions');
        DB::statement('drop trigger if exists comment_reactions_touch_comment_on_delete on comment_reactions');
        DB::statement('drop function if exists piju_reaction_touches_comment()');
    }
};
