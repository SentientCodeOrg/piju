<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Hours outlive the person who logged them, with the name taken off.
 *
 * ⚠️ AN ACCOUNT WITH LOGGED HOURS COULD NOT BE DELETED, and App Store guideline
 * 5.1.1(v) requires that it can. Owner decision, 2026-10-16: the hours STAY in
 * every workspace that survives the person and `user_id` is nulled — the same
 * answer `TaskPurgeService::USER_NAMED_COLUMNS` gives "who created this task".
 * The column could not hold that until now. A null reads as "Former member".
 *
 * No foreign key either way: the column never had one in this schema, and the
 * erasure nulls it under the tenant context inside `TenantSpan`.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('alter table time_entries alter column user_id drop not null');
    }

    public function down(): void
    {
        // Fails while an anonymised row exists, which is the honest answer.
        DB::statement('alter table time_entries alter column user_id set not null');
    }
};
