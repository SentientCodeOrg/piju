<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * The beta is vouched for by the person who invited it.
 *
 * ⚠️ WITHOUT THIS MIGRATION THE FEATURE THAT SHIPPED TODAY LOCKS OUT EVERY
 * ACCOUNT THAT ALREADY EXISTS. `users.email_verified_at` has been on the table
 * since the first migration and nothing ever wrote it, so every row in the
 * database is unconfirmed; the grace period is measured from `users.created_at`
 * (`EmailConfirmations::deadlineFor()`, and its own note says why it is not
 * measured from the last mail), and every one of those rows is older than seven
 * days. The wall would therefore be waiting for all of them on the next request
 * — web and API alike — for an address none of them was ever asked about.
 *
 * ⚠️ SO THE CUT IS "EXISTED BEFORE THE GATE DID", AND IT IS ONE STATEMENT RUN
 * ONCE. PiJu is a closed beta: every account in it was let in deliberately by
 * the person running it, which is a stronger proof of the address than a link
 * in a mailbox — and asking that handful of people to re-prove an address they
 * have been using for months, on a Tuesday, to keep working, would be a
 * confirmation flow doing damage rather than the thing it exists to prevent.
 * From the next signup onward, the gate applies to everybody, and the decision
 * behind that (2026-09-06, the user) is recorded in the plan's §9.
 *
 * ⚠️ THE `where` NOW SAYS "EXISTED BEFORE THE GATE DID" IN SQL, NOT ONLY IN
 * THIS COMMENT — an adversarial review caught the gap between the two.
 * `email_verified_at is null` alone means "everybody unconfirmed", which
 * coincides with "everybody who predates the gate" only on the day this first
 * runs; every genuine unconfirmed signup created after that — the exact
 * accounts the whole feature exists to catch — matches the SAME `where`
 * forever after. Combined with the empty `down()` below, `migrate:rollback`
 * followed by `migrate` (or a single `migrate:refresh`) would silently
 * confirm every one of them, with no error and no log line: the migrations
 * table forgets this ran, the `where` finds them again, and the feature is
 * defeated on a re-migrate. `created_at < '2026-09-06T18:00:00Z'` — this
 * migration's own name, read as a timestamp — is the literal cut the plan and
 * the docblock above already describe in English, so the statement enforces
 * the boundary it claims rather than a wider one that happens to agree with
 * it once.
 *
 * ⚠️ IT DOES NOT RUN ON A FRESH DATABASE, and that is not a special case: on a
 * fresh database there are no rows, so the `where` matches nothing. A test run,
 * CI and a new deployment all migrate through this as a no-op, and the tests
 * that create an unconfirmed account create it AFTER this has already run.
 *
 * ⚠️ `now()` IS THE DATABASE'S CLOCK, WHICH IS WHAT THE COLUMN IS WRITTEN WITH
 * EVERYWHERE ELSE — and the stamp is not read as a moment anybody acted, only
 * as "not null". See `EmailConfirmations::markProven()` for the runtime twin of
 * this statement. The bound on the other side of the `where`, by contrast, IS
 * a literal instant — deploy day — which is why it is spelled out rather than
 * computed from any clock: it must mean the same moment on every run, and a
 * `now()`-relative bound would not.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement(
            "update users set email_verified_at = now() " .
            "where email_verified_at is null and created_at < '2026-09-06T18:00:00Z'"
        );
    }

    /**
     * ⚠️ STILL EMPTY, AND STILL IRREVERSIBLE — BUT NOW SAFE TO RE-RUN, WHICH IS
     * THE PART THAT USED TO BE DANGEROUS. Rolling back would have to un-prove
     * the addresses this proved, and it cannot tell them apart from the ones a
     * person has confirmed with a real link since, because both are the same
     * column holding the same kind of stamp — un-proving all of them would
     * wall everybody, un-proving none of them is what this does, and that
     * reasoning has not changed.
     *
     * What changed is `up()`'s own `where`: before the `created_at` bound, an
     * empty `down()` meant `migrate:rollback` + `migrate` (or `migrate:refresh`)
     * re-ran a statement that matched every unconfirmed account that existed
     * BY THEN, not only the ones that existed on deploy day — silently
     * confirming genuine signups the feature exists to catch. Now the `where`
     * itself is bounded to `created_at < '2026-09-06T18:00:00Z'`, so a re-run
     * matches at most the same rows it matched the first time (fewer, if any
     * of them have since confirmed for real) and never a row created after
     * that instant. The statement is idempotent on its own; `down()` staying
     * empty no longer has to be, which is what makes leaving it empty safe
     * rather than merely unavoidable.
     */
    public function down(): void
    {
    }
};
