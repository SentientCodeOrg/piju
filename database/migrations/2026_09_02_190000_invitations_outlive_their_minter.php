<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * An invitation may outlive the person who minted it, with the name taken off.
 *
 * ⚠️ `created_by` WAS `NOT NULL` AND NOTHING EVER DELETED IT. It is a bare
 * `bigint` with no foreign key — the product's habit, and the reason
 * `TenantSpan` exists — so it named nobody the moment that account was erased,
 * and neither {@see \App\Services\TaskPurgeService::USER_OWNED_TABLES} nor its
 * `USER_NAMED_COLUMNS` list mentioned this table at all. A link minted by an
 * account that no longer exists stayed live for its fourteen days and still
 * admitted whoever held it, with the role it carried.
 *
 * The erasure now puts the live ones out and nulls the signature on the spent
 * ones — the same third answer this schema already gives to "who created this
 * board" — which is a value this column could not hold until here.
 *
 * ⚠️ `accepted_by` WAS ALREADY NULLABLE and needs no change; it is nulled by
 * the same sweep, for the same reason.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE invitations ALTER COLUMN created_by DROP NOT NULL');
    }

    /**
     * ⚠️ THIS REFUSES ON A DATABASE WHERE AN ERASURE HAS RUN, and that refusal
     * is the honest answer rather than a fault. Restoring `NOT NULL` needs a
     * minter for every row, and the rows without one are exactly the ones whose
     * minter was deleted — a rollback cannot invent them, and the two things it
     * could do instead are worse: writing a placeholder id makes a row point at
     * whoever holds it next, and deleting the rows silently destroys the record
     * of how those people joined. Neither is a rollback.
     *
     * ⚠️ AND A `DELETE` HERE WOULD NOT WORK ANYWAY. `invitations` is
     * tenant-protected and a migration runs with no tenant context, so the
     * statement would report `DELETE 0` over rows that are still there — see
     * AGENTS.md, "`DELETE` is filtered by RLS" — and the `SET NOT NULL` would
     * then fail on the rows it thought it had removed.
     */
    public function down(): void
    {
        DB::statement('ALTER TABLE invitations ALTER COLUMN created_by SET NOT NULL');
    }
};
