<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One note — or one folder of them — readable by anybody holding its address,
 * and by nobody else.
 *
 * `published_spaces` did this for a board and the argument is the same one
 * screen along: the handover note a client should read, the house rules a
 * volunteer needs on their phone, the policy page a supplier keeps asking for.
 * Every one of them was an invitation before this, which means a seat, which
 * means the person can also write.
 *
 * ⚠️ EVERY RULE ON `published_spaces` HOLDS HERE, and this header does not
 * restate them: no `tenant_id` because the reader has no session and every
 * policy would answer "no rows" (Category D, accounted for in
 * `Rls::UNPROTECTED`); the token stored in clear because it is looked up BY
 * rather than compared against; the passphrase hashed because it is compared
 * and people reuse them; both purge maps, or `PurgeMapGuardTest` fails the
 * build. Read that migration's header for the reasoning; this one records only
 * what is different.
 *
 * ⚠️ WHAT IS DIFFERENT, FIRST: A NOTE **OR** A FOLDER, exactly one, checked by
 * the database. A folder publishes as a SET — the visitor gets a list and can
 * walk between its notes — which is one address for a body of writing that
 * grows, rather than an address per page re-sent every time somebody adds one.
 * A `note_id` and a `folder_id` both set would be a page that is two pages.
 *
 * ⚠️ AND SECOND: A FOLDER'S PUBLICATION FOLLOWS THE FOLDER, NOT ITS CONTENTS.
 * Moving a note into a published folder publishes it, and moving it out takes
 * it down, with nobody pressing anything. That is the useful behaviour and the
 * dangerous one at the same time, so the notes screen has to SAY a folder is
 * public where somebody dropping a note on it can see — the design doc records
 * that as the rule the screen is built to, and it is a rule about the screen
 * rather than about this table.
 *
 * ⚠️ NO `view` COLUMN, unlike a board's. A board has five screens and its
 * publisher picks one; a note is prose and there is one way to read it.
 *
 * ⚠️ `space_id` IS CARRIED even though `note_id` implies it. It is what puts
 * this table in `SPACE_CHILD_TABLES`, so a deleted board takes its public
 * addresses down without the sweep having to join through `notes` — and a
 * public link outliving the thing it publishes is the exact failure this
 * feature can have.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('published_notes', function (Blueprint $t) {
            $t->id();

            // The board, for the sweep. A soft reference like every Category D
            // row — the resolver re-reads the note on every fetch anyway, so an
            // archived or binned board stops answering without a delete here.
            $t->bigInteger('space_id');

            // Exactly one of these two. Checked below.
            $t->bigInteger('note_id')->nullable();
            $t->bigInteger('folder_id')->nullable();

            // ⚠️ WHO THE PAGE IS RENDERED AS, and therefore the whole of its
            // access story. Read on every hit; the visitor sees exactly what
            // this person can see. When they lose the board, the workspace or
            // the account, the link stops answering.
            $t->bigInteger('user_id');

            // `random_bytes(32)` in hex. The route's own pattern says 64.
            $t->char('token', 64);

            // What the public page calls itself. Null is the note's own title,
            // or the folder's own name.
            $t->string('title', 160)->nullable();

            // The second lock, for an address that will travel further than its
            // audience. Null is the common case.
            $t->string('passphrase_hash', 255)->nullable();

            // ⚠️ OFF BY DEFAULT, for the reason a board's `show_assignees` is:
            // "written by Ana, last edited Tuesday" is a fact about a
            // colleague, who did not ask to be shown to whoever holds the link.
            $t->boolean('show_authors')->default(false);

            // Whether the reader may follow a link out of the published prose
            // into ANOTHER published page of the same publication. Off means
            // the links render as plain text. It cannot reach anything
            // unpublished either way — the resolver decides that, not this
            // column — but a folder's readers usually want to walk it and a
            // single note's usually should not lead anywhere.
            $t->boolean('follow_links')->default(false);

            // A fact about the fetch, throttled in the service, and the only
            // thing a visitor's request is allowed to write.
            $t->timestampTz('last_viewed_at')->nullable();

            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();

            $t->unique(['token'], 'uq_published_note_token');
            $t->index(['user_id'], 'idx_published_note_user');
            $t->index(['space_id'], 'idx_published_note_space');
        });

        // ⚠️ ONE PUBLICATION PER THING, and it has to be two partial indexes
        // rather than one `unique(['note_id', 'folder_id'])`: in Postgres NULLs
        // are distinct, so the composite would happily allow a second row for
        // the same note, each carrying a NULL folder. Two live addresses for
        // one note with different settings is two answers to "is this public",
        // and the screen that asks has room for one.
        DB::statement('CREATE UNIQUE INDEX uq_published_note ON published_notes (note_id) WHERE note_id IS NOT NULL');
        DB::statement('CREATE UNIQUE INDEX uq_published_folder ON published_notes (folder_id) WHERE folder_id IS NOT NULL');

        DB::statement(
            'ALTER TABLE published_notes ADD CONSTRAINT ck_published_note_one_subject CHECK '
            . '((note_id IS NOT NULL)::int + (folder_id IS NOT NULL)::int = 1)'
        );

        if (!array_key_exists('published_notes', Rls::UNPROTECTED)) {
            throw new RuntimeException('published_notes is not accounted for in Rls::UNPROTECTED.');
        }

        // Without the grant, deleting an account fails on the erasure's PROOF
        // rather than on the delete — after the `users` row has gone. See
        // App\Services\AccountDeletion.
        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON published_notes TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('published_notes');
    }
};
