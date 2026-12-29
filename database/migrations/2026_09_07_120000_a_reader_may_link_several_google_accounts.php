<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A reader may attach more than one Google account.
 *
 * ⚠️ `uq_google_account_user` SAID "ONE INBOX PER READER", which was never the
 * actual constraint anybody wanted — it was the easiest thing to write when
 * `google_accounts` had one row per person and `GoogleCalendarConnection::attach()`
 * simply wiped whatever was there before writing the new one. A reader with a
 * work calendar and a personal one had to pick, and reconnecting the other
 * lost the first one's calendar choices in the same click.
 *
 * ⚠️ IDENTITY MOVES FROM "THE READER" TO "THE READER PLUS THE EMAIL", FOR A
 * NAMED ACCOUNT. The new unique index is `(user_id, account_email)`, partial
 * on a non-empty email, so reconnecting the SAME Google account still updates
 * that row in place — the whole reason `GoogleCalendarConnection::attach()`
 * can keep doing an update-or-create rather than always inserting. A service
 * account, or a grant with no primary calendar, resolves to `''`, and `''` is
 * excluded from THIS index by its `WHERE` clause because it needs a DIFFERENT
 * key: `(user_id, account_email)` is right for a reader who may hold several
 * NAMED accounts, but an email-less account is never more than one per
 * reader, so its own uniqueness only needs `user_id` — which is exactly what
 * `uq_google_account_user_no_email` below enforces.
 *
 * ⚠️ `''` IS NOT A STAND-IN FOR NULL, AND THAT DIFFERENCE IS WHY BOTH PARTIAL
 * INDEXES EXIST. Postgres treats two NULLs as distinct from one another — a
 * unique index lets any number of them through — but `''` always equals
 * `''`, the same as any other value; a plain, non-partial `(user_id,
 * account_email)` index would already have refused a reader's second
 * email-less row on its own. The partial `WHERE` clauses exist because `''`
 * needs its OWN key, `(user_id)` alone, not because it needs no key at all.
 * Together the two indexes are "one row per (reader, Google account)" for
 * every account this reader holds, named or not — which is what closes the
 * race `GoogleCalendarConnection::attach()` used to leave open: two
 * concurrent callbacks for the same reader's first-ever email-less grant
 * could both pass a SELECT before either wrote, and nothing underneath the
 * table stopped both from landing a row.
 *
 * ⚠️ LATENT NULL TRAP IF `account_email` EVER BECOMES NULLABLE. It is `NOT
 * NULL` today, and every sentence above depends on that. If it stopped being
 * `NOT NULL`, `NULL <> ''` evaluates to NULL, not true — so a null-email row
 * would satisfy NEITHER partial `WHERE` above and fall out of both unique
 * indexes entirely, and `GoogleCalendarConnection::attach()`'s
 * `where('account_email', '')` lookup would never match one either. Every
 * connect from an account with no primary calendar would then insert ANOTHER
 * row instead of finding the existing one, quietly refilling the cap with
 * copies of the same email-less account until it hit
 * `GoogleAccount::MAX_PER_USER`. Nothing enforces `NOT NULL` staying true
 * beyond this paragraph.
 *
 * ⚠️ `idx_google_account_user` REPLACES THE LOOKUP THE DROPPED UNIQUE USED TO
 * SERVE. `GoogleCalendarConnection::allForAdmin()`, the sync sweep and
 * `tasks:sync-google-calendars --admin=` all still filter on `user_id` alone,
 * and that lookup was never slow — Postgres backs a unique CONSTRAINT with an
 * index of its own — it was only about to become slower the moment the
 * constraint it rode on was gone.
 *
 * ⚠️ `uq_google_account_user` WAS A UNIQUE **CONSTRAINT**, NOT MERELY AN
 * INDEX — which is exactly why `$t->dropUnique('uq_google_account_user')`
 * below is the right call: `PostgresGrammar::compileDropUnique()` emits
 * `ALTER TABLE … DROP CONSTRAINT`, the one statement Postgres accepts for it.
 * A bare `DROP INDEX uq_google_account_user` would NOT have removed it —
 * Postgres refuses to drop the index backing a constraint directly and tells
 * you to drop the constraint instead.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('google_accounts', function ($t) {
            $t->dropUnique('uq_google_account_user');
        });

        DB::statement('CREATE INDEX idx_google_account_user ON google_accounts (user_id)');

        // ⚠️ RAW `DB::statement`, NOT `$t->unique()` — Blueprint has no partial
        // unique index, and the `WHERE` clause is the whole point: without it,
        // every reader's second email-less account would collide with their
        // first the moment they connected one.
        DB::statement(
            'CREATE UNIQUE INDEX uq_google_account_user_email ON google_accounts (user_id, account_email) '
            . "WHERE account_email <> ''"
        );

        // ⚠️ THE SECOND PARTIAL INDEX, AND THE OTHER HALF OF THE INVARIANT.
        // `uq_google_account_user_email` above deliberately excludes `''` —
        // an email-less account needs `user_id` alone as its key, not
        // `(user_id, account_email)` — and until this index existed nothing
        // enforced that at the database at all: `attach()`'s SELECT-then-save
        // had no constraint underneath it, so two concurrent callbacks for
        // the same reader's first Google grant with no primary calendar could
        // each pass the lookup before either wrote, landing two email-less
        // rows where the design allows exactly one. Together with the index
        // above, this is "one row per (reader, Google account)" for every
        // account this reader holds, named or not.
        DB::statement(
            "CREATE UNIQUE INDEX uq_google_account_user_no_email ON google_accounts (user_id) "
            . "WHERE account_email = ''"
        );
    }

    /**
     * ⚠️ A `unique(user_id)` CANNOT BE RECREATED OVER THE ROWS THIS FEATURE
     * ALLOWS. Rolling back after a reader has attached a second account would
     * otherwise fail with a duplicate-key error on the very statement meant to
     * restore the old constraint — so every account but each reader's oldest
     * (lowest id) is deleted first, together with its calendars and cached
     * events, which have no foreign key of their own to cascade through. This
     * is destructive and is meant to be: it is what "one account per reader"
     * being true again actually requires.
     */
    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS uq_google_account_user_no_email');
        DB::statement('DROP INDEX IF EXISTS uq_google_account_user_email');
        DB::statement('DROP INDEX IF EXISTS idx_google_account_user');

        DB::statement(
            'DELETE FROM google_events WHERE account_id IN ('
            . 'SELECT id FROM google_accounts WHERE id NOT IN ('
            . 'SELECT MIN(id) FROM google_accounts GROUP BY user_id))'
        );
        DB::statement(
            'DELETE FROM google_calendars WHERE account_id IN ('
            . 'SELECT id FROM google_accounts WHERE id NOT IN ('
            . 'SELECT MIN(id) FROM google_accounts GROUP BY user_id))'
        );
        DB::statement(
            'DELETE FROM google_accounts WHERE id NOT IN ('
            . 'SELECT MIN(id) FROM google_accounts GROUP BY user_id)'
        );

        Schema::table('google_accounts', function ($t) {
            $t->unique(['user_id'], 'uq_google_account_user');
        });
    }
};
