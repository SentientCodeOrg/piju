<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * One day note per person per WORKSPACE, not per person.
 *
 * `2026_10_29_100000_a_note_may_be_a_day` keyed the index `(created_by, journal_day)`.
 * A unique index ignores row-level security, so a person who left a workspace kept a
 * live day note there that no query of theirs can see, and that note still counted:
 * `journalOn()` answered null, the insert hit 23505, the re-read was blind too, and
 * every create for that day failed for ever. With `tenant_id` in the key the hidden
 * note only ever blocks a create in the workspace the person can no longer write in.
 *
 * ⚠️ `down()` RESTORES THE OLD SHAPE and fails if two workspaces hold a day note for
 * the same person and day; bin one of them first.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('drop index if exists uq_notes_journal_day');
        DB::statement(
            'create unique index uq_notes_journal_day on notes (tenant_id, created_by, journal_day)
                where journal_day is not null and deleted_at is null'
        );
    }

    public function down(): void
    {
        DB::statement('drop index if exists uq_notes_journal_day');
        DB::statement(
            'create unique index uq_notes_journal_day on notes (created_by, journal_day)
                where journal_day is not null and deleted_at is null'
        );
    }
};
