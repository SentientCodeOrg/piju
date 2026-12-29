<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * `notes.journal_day`: the day a note is the daily note OF (D1 of
 * dev-docs/2026-10-29-daily-note.md). A calendar day, not an instant: `DATE`,
 * and the model casts it `date:Y-m-d` so it never serialises as a UTC instant.
 *
 * ⚠️ PARTIAL, ON `deleted_at IS NULL`: a binned day note must not block a new
 * one for that day, and the index is what converges two creators racing for the
 * same day (`TaskNoteService::create()` re-reads the winner on 23505).
 *
 * ⚠️ ONE PER PERSON PER DAY ACROSS BOARDS IN A WORKSPACE, not per board. This
 * migration keys it `(created_by, journal_day)`; `2026_10_29_110000_a_day_note_is_per_workspace`
 * adds `tenant_id`, because a unique index ignores RLS and counted notes the person
 * can no longer see. No RLS work: the table already has it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notes', function (Blueprint $t): void {
            $t->date('journal_day')->nullable();
        });

        DB::statement(
            'create unique index uq_notes_journal_day on notes (created_by, journal_day)
                where journal_day is not null and deleted_at is null'
        );
    }

    public function down(): void
    {
        DB::statement('drop index if exists uq_notes_journal_day');

        Schema::table('notes', function (Blueprint $t): void {
            $t->dropColumn('journal_day');
        });
    }
};
