<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * `comments.updated_at`, so the offline feed can walk a thread.
 *
 * ⚠️ THE TABLE COULD SAY WHEN IT WAS WRITTEN, EDITED AND DELETED, AND STILL
 * NOT SAY WHEN IT CHANGED. `created_at`, `edited_at`, `pinned_at` and
 * `deleted_at` are four facts about four different acts —
 * {@see \App\Models\Comment} sets `UPDATED_AT = null` deliberately, so that an
 * unedited comment stays visibly unedited — and
 * {@see \App\Services\Api\TaskSyncFeed} needs a single column it can order by
 * and mark: `updated_at > :ts OR (updated_at = :ts AND id NOT IN :ids)` is the
 * whole incremental walk, and there was nothing here to put in it.
 *
 * ⚠️ AND `greatest(created_at, edited_at, deleted_at)` WAS NOT IT, though it
 * needs no migration and reads as the clever answer. Two changes lower that
 * expression instead of raising it — unpinning and restoring — so neither
 * would ever be delivered; and the one that decided it is
 * {@see \App\Services\TaskMergeService}, which moves a comment to another task
 * with a raw `update .. set task_id`, touching no timestamp at all. Under the
 * expression that comment stays on the absorbed task on every phone, for ever.
 *
 * ⚠️ SO IT IS A TRIGGER, NOT A CONVENTION. Six services write this table and
 * two of them do it with the query builder; a column every writer must
 * remember is a column the seventh writer forgets, and the failure is silent —
 * the row is right on the server and stale on every client. The database is
 * where a fact about "this row changed" belongs, for the same reason isolation
 * lives there.
 *
 * ⚠️ AN EXPLICIT VALUE STILL WINS, WHICH IS NOT A LOOPHOLE. A test placing a
 * comment at a chosen instant, a backfill, and an import that preserves
 * history all need to say when a row changed; `IS NOT DISTINCT FROM` lets a
 * deliberate value through and stamps everything else. What it forbids is
 * forgetting, which is the actual failure mode.
 *
 * ⚠️ THE BACKFILL, THE `SET NOT NULL` AND THE INDEX ALL TAKE A TABLE LOCK, and
 * at this product's size that is seconds. They are written the plain way on
 * purpose: `CREATE INDEX CONCURRENTLY` cannot run inside the transaction a
 * migration is wrapped in, and the deploy hook runs `migrate --force` against
 * a workspace-sized `comments`, not a billion-row one. The day that stops being
 * true this becomes three deploys and a nullable column in between.
 *
 * ⚠️ NOT NULL, BECAUSE THE FEED ORDERS BY IT. Postgres sorts NULL last
 * ascending, so one null row would sit past the end of every page and its mark
 * would be the whole table's ceiling — see the schema rule in AGENTS.md.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('comments', function (Blueprint $t): void {
            $t->timestampTz('updated_at')->nullable();
        });

        // ⚠️ RLS IS TURNED OFF FOR THE BACKFILL, AND WITHOUT THAT IT SILENTLY
        // UPDATES NOTHING. `comments` is `ENABLE` + `FORCE`, a migration runs
        // with no request and therefore no `app.tenant_ids`, and an UPDATE is
        // filtered by the policy exactly as a SELECT is — so this statement
        // matched zero of the rows it exists to fill, reported no error, and
        // the `SET NOT NULL` below then failed on every comment that already
        // existed. It cannot be caught by the suite: `migrate:fresh` runs
        // before any row is written, so `comments` is empty and a backfill over
        // nothing succeeds. Measured on production 2026-09-05, six rows.
        //
        // The toggle is DDL and the whole migration is one transaction, so a
        // failure anywhere below rolls the table back to `ENABLE` + `FORCE`
        // rather than leaving it unprotected — which is the only reason this is
        // an acceptable thing to write.
        DB::statement('alter table comments disable row level security');

        // The history the table already recorded, as one instant. `pinned_at`
        // is in it here and not in the trigger's argument above: for a row that
        // exists TODAY it is a change that really did happen, and this is the
        // only chance to notice it.
        DB::statement(
            'update comments set updated_at = coalesce(
                greatest(
                    created_at,
                    coalesce(edited_at, created_at),
                    coalesce(pinned_at, created_at),
                    coalesce(deleted_at, created_at)
                ),
                now()
            )'
        );

        // Exactly what `Rls::protect()` leaves behind, restored.
        DB::statement('alter table comments enable row level security');
        DB::statement('alter table comments force row level security');

        DB::statement('alter table comments alter column updated_at set default now()');
        DB::statement('alter table comments alter column updated_at set not null');

        // ⚠️ ORDERED THE WAY THE FEED READS IT. `page()` walks
        // `(updated_at, id)` for one task set at a time; without this the walk
        // is a sequential scan of every comment in the workspace on every pull.
        DB::statement('create index idx_comments_updated on comments (tenant_id, updated_at, id)');

        DB::unprepared(<<<'SQL'
            create or replace function piju_comment_touched() returns trigger as $$
            begin
                if new.updated_at is not distinct from old.updated_at then
                    new.updated_at := now();
                end if;

                return new;
            end;
            $$ language plpgsql;
        SQL);

        DB::statement('drop trigger if exists comments_touched on comments');
        DB::statement(
            'create trigger comments_touched
                before update on comments
                for each row execute function piju_comment_touched()'
        );
    }

    public function down(): void
    {
        DB::statement('drop trigger if exists comments_touched on comments');
        DB::statement('drop function if exists piju_comment_touched()');
        DB::statement('drop index if exists idx_comments_updated');

        Schema::table('comments', function (Blueprint $t): void {
            $t->dropColumn('updated_at');
        });
    }
};
