<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Every reference one piece of prose makes to another, resolved and written
 * down — so a note can answer "what points at me".
 *
 * A note already links tasks and other notes: the `/` picker writes them as
 * ordinary Markdown, `[Rota](/notes/12/open)`, and `TaskMarkdown` renders them
 * straight back. That is a link somebody can follow FORWARD and nothing can
 * follow back. Asking the other direction of the prose itself would mean a
 * `LIKE '%/notes/12/open%'` across every body on the board on every page load,
 * which is a sequential scan over the one column that has no business being
 * scanned.
 *
 * ⚠️ AN INDEX, NOT A RECORD. Nothing here is authored: every row is derived
 * from a body, rebuilt from scratch by {@see \App\Services\NoteLinkIndex}
 * whenever that body is saved, and a row that disagrees with the prose is a
 * bug in the rebuild rather than a fact to preserve. It may be dropped and
 * rebuilt at any time; `down()` really does throw the whole thing away.
 *
 * ⚠️ IT HOLDS TENANT DATA — the titles of a workspace's notes, and which of
 * them mention which — so it takes `tenant_id` and `Rls::protect()` like any
 * other table on a board. There is no argument for Category D here: every
 * reader of this table is a request that already has a workspace on the
 * connection.
 *
 * ⚠️ THE SOURCE IS A NOTE **OR** A TASK, and the target is a note **OR** a
 * task **OR** a title nothing answers to yet. Four nullable columns and two
 * check constraints rather than a `from_type` string: a string is a value the
 * database cannot check, and the failure it permits — a row claiming to come
 * from a task while carrying a note's id — is exactly the one that would make
 * a backlinks panel name the wrong page.
 *
 * ⚠️ `to_title` IS THE UNRESOLVED HALF OF `[[Wiki-style]]`. Somebody writing
 * `[[Cash-up]]` before that note exists is describing what they mean to write
 * next, and the panel that lists it is the only thing that will ever remind
 * them. It is kept for a RESOLVED wiki link too, so renaming a note can
 * re-resolve the links that named it rather than silently breaking them.
 *
 * ⚠️ NO PERSON COLUMN, DELIBERATELY. Who typed the link is on the note and on
 * the task already; a `created_by` here would be a third copy that erasure has
 * to null and `PurgeMapGuardTest` has to be told about, to answer a question
 * nothing asks. The table is swept with the board instead — it is in
 * `TaskPurgeService::SPACE_CHILD_TABLES` under `space_id`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('note_links', function (Blueprint $t) {
            $t->id();

            $t->bigInteger('tenant_id');

            // ⚠️ THE BOARD THE SOURCE IS ON, copied rather than joined for.
            // It is how the purge sweeps this table when a board goes, and it
            // is what scopes `[[Title]]` resolution: a wiki link means a note
            // on THIS board, which is the rule the `/` picker already follows.
            $t->bigInteger('space_id');

            // The prose the reference was written in. Exactly one is set.
            $t->bigInteger('from_note_id')->nullable();
            $t->bigInteger('from_task_id')->nullable();

            // What it points at. Exactly one is set — `to_title` when a wiki
            // link names a note that does not exist yet.
            $t->bigInteger('to_note_id')->nullable();
            $t->bigInteger('to_task_id')->nullable();
            $t->string('to_title', 160)->nullable();

            // ⚠️ THE TITLE AS TYPED, kept beside a RESOLVED `to_note_id` too.
            // `to_title` above is the unresolved case; this is what the writer
            // actually wrote, which is what a rename has to match against.
            // Null for a link the `/` picker wrote, which names an id and no
            // title at all.
            $t->string('wiki_title', 160)->nullable();

            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();

            // The backlinks question, and the only one asked on a page load:
            // "which rows point at this note". `tenant_id` leads because RLS
            // adds it to every plan anyway.
            $t->index(['tenant_id', 'to_note_id'], 'idx_note_link_to_note');
            $t->index(['tenant_id', 'to_task_id'], 'idx_note_link_to_task');

            // The rebuild: delete this source's rows, write the new ones.
            $t->index(['tenant_id', 'from_note_id'], 'idx_note_link_from_note');
            $t->index(['tenant_id', 'from_task_id'], 'idx_note_link_from_task');

            // The board sweep, and the unresolved-title lookup a rename runs.
            $t->index(['tenant_id', 'space_id'], 'idx_note_link_space');
            $t->index(['space_id', 'to_title'], 'idx_note_link_unresolved');
        });

        // ⚠️ THE TWO SHAPES THE DATABASE CAN CHECK AND A `from_type` STRING
        // COULD NOT. Written as raw DDL because Blueprint has no check
        // constraint: a row with two sources, or none, is a row the backlinks
        // panel would draw wrongly, and the rebuild is the only writer — so
        // the constraint fires on a bug in the rebuild, which is exactly when
        // somebody needs to hear about it.
        DB::statement(
            'ALTER TABLE note_links ADD CONSTRAINT ck_note_link_one_source CHECK '
            . '((from_note_id IS NOT NULL)::int + (from_task_id IS NOT NULL)::int = 1)'
        );
        DB::statement(
            'ALTER TABLE note_links ADD CONSTRAINT ck_note_link_one_target CHECK '
            . '((to_note_id IS NOT NULL)::int + (to_task_id IS NOT NULL)::int '
            . '+ (to_title IS NOT NULL)::int = 1)'
        );

        Rls::protect('note_links');

        // The erasure's proof reads over `pgsql_reporting`. This table names
        // nobody, but the proof walks the schema rather than a list, and a
        // table it cannot read is a table it reports as unreadable.
        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON note_links TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('note_links');
    }
};
