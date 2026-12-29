<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One board, readable by anybody holding its address, and by nobody else.
 *
 * A roadmap somebody wants a client to watch, a release board a company wants
 * its users to see, a rota a volunteer reads without an account: every one of
 * them was an invitation before this, which means a seat, which means the
 * person can also write. The product had exactly one way to show somebody
 * something and it was to let them in.
 *
 * ⚠️ NO `tenant_id`, AND THE ROW WOULD BE UNREADABLE WITH ONE. This table is
 * read by a request that has NO SESSION — a stranger with a link — so
 * `SetTenantContext` has applied an empty membership list and every policy on
 * a protected table answers "no rows". A `tenant_id` here would make the
 * lookup that finds the publisher return nothing, for everybody, always: the
 * feature would be enabled, forced, green, and a 404 on every link. It is
 * `calendar_feeds`' Category D exactly — the person's own row, pointing INTO a
 * workspace — and it is accounted for in `Rls::UNPROTECTED` for the same
 * reason. The workspace is reached through `user_id`, the way
 * {@see \App\Services\TaskCalendarFeedService::resolve()} reaches it: the
 * memberships come out of `tenant_users` for the PUBLISHER, never out of the
 * URL, which carries nothing but a token.
 *
 * ⚠️ THE TOKEN IS STORED IN CLEAR, LIKE A FEED'S, and for the same reason: it
 * is looked up BY, not compared against. A hash column would mean hashing the
 * path segment of every request to find the row, which is what the unique
 * index already does, and it would make "show me the link again" impossible —
 * the publisher would have to re-issue an address they had already sent out.
 * Revocation is deleting the row; re-issuing is a new token in place.
 *
 * ⚠️ THE PASSPHRASE IS NOT. It is compared, never looked up, and a person
 * choosing one will choose one they use elsewhere — so it is a
 * `Hash::make()` digest and this migration is the only place that says so.
 *
 * ⚠️ ONE PUBLICATION PER BOARD, enforced by a unique index rather than by the
 * service. Two live addresses for one board with different settings is two
 * answers to "is this board public and what does it show", and the screen that
 * asks has room for one. Changing the screen or the passphrase edits the row;
 * the address survives, which is the whole point of an address somebody has
 * already sent to somebody else.
 *
 * ⚠️ AND IT IS IN BOTH PURGE MAPS. `TaskPurgeService::USER_OWNED_TABLES` under
 * `user_id`, because a publication is a thing a person did and an erased
 * account must not leave a live public page behind; `SPACE_CHILD_TABLES` under
 * `space_id`, because a deleted board must not either. `PurgeMapGuardTest`
 * walks every bigint column in the schema and would fail the build otherwise —
 * which is the guard working, not a nuisance: a public link outliving the
 * thing it publishes is the exact failure this feature can have.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('published_spaces', function (Blueprint $t) {
            $t->id();

            // The board. A soft reference, like every Category D row: the
            // purge map above is what sweeps it, and
            // SpacePublication::resolve() re-reads the space on every fetch
            // anyway — an archived or binned board stops answering without
            // anything having to delete this row first.
            $t->bigInteger('space_id');

            // ⚠️ WHO THE PAGE IS RENDERED AS, and therefore the whole of its
            // access story. Not "who pressed publish" as a matter of record —
            // this column is read on every hit, and the visitor sees exactly
            // what this person can see, no more. When they lose the board, or
            // the workspace, or the account, the link stops answering.
            $t->bigInteger('user_id');

            // `random_bytes(32)` in hex. The route's own pattern says 64.
            $t->char('token', 64);

            // One of App\Services\ViewPreference::VIEWS, fixed when the board
            // is published. A visitor gets one screen and no switcher: which
            // screens exist is a fact about the product, and offering a
            // stranger the timeline of a board published as a list is offering
            // them a view its publisher never looked at.
            $t->string('view', 20);

            // What the public page calls itself. Null is the board's own name,
            // which is what almost everybody wants and nobody should have to
            // type; a value is for the board whose internal name says
            // something a customer should not read.
            $t->string('title', 160)->nullable();

            // ⚠️ NULLABLE, AND NULL IS THE COMMON CASE. The token is already a
            // credential; a passphrase is the second lock for a board whose
            // address will travel further than its audience — pasted into a
            // ticket, forwarded, indexed by something that ignores
            // X-Robots-Tag.
            $t->string('passphrase_hash', 255)->nullable();

            // ⚠️ OFF BY DEFAULT, WHICH IS THE ONE DEFAULT ON THIS TABLE THAT IS
            // AN ARGUMENT RATHER THAN A CONVENIENCE. Every other card fact —
            // the title, the dates, the labels, the priority — is a fact about
            // the WORK, and publishing the work is what the publisher asked
            // for. A name and a face are facts about a colleague, who did not
            // ask, and who a publisher shows the board to is a decision they
            // should have to make rather than one they inherit.
            $t->boolean('show_assignees')->default(false);

            // Whether finished work is drawn. Off by default for the reason a
            // feed's is: a published board is what is ahead, and a year of
            // completed cards is the loudest thing on the page.
            $t->boolean('show_completed')->default(false);

            // ⚠️ A FACT ABOUT THE FETCH, and the only thing a visitor's request
            // is allowed to write. Throttled in the service. It is what makes
            // "nobody has opened this in four months" answerable on the
            // settings pane, which is what gets a stale public board taken
            // down.
            $t->timestampTz('last_viewed_at')->nullable();

            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();

            $t->unique(['token'], 'uq_published_space_token');
            $t->unique(['space_id'], 'uq_published_space');
            $t->index(['user_id'], 'idx_published_space_user');
        });

        if (!array_key_exists('published_spaces', Rls::UNPROTECTED)) {
            throw new RuntimeException('published_spaces is not accounted for in Rls::UNPROTECTED.');
        }

        // ⚠️ THE ERASURE'S PROOF READS OVER `pgsql_reporting`, and this table is
        // in the purge maps — so without the grant, deleting an account fails
        // on the proof rather than on the delete, after the `users` row has
        // gone. See App\Services\AccountDeletion.
        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON published_spaces TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('published_spaces');
    }
};
