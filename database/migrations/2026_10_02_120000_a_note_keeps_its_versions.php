<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A note's earlier bodies, one per editing turn (D2 of
 * dev-docs/2026-10-02-notes-bigger-items.md). Online-only, never synced.
 *
 * @see \App\Services\NoteVersions
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('note_versions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('note_id')->constrained('notes')->cascadeOnDelete();
            $t->string('title', 200);
            $t->text('body');
            $t->bigInteger('written_by')->nullable();
            $t->timestampTz('written_at');
            $t->timestampTz('created_at');

            $t->index(['tenant_id', 'note_id', 'written_at'], 'idx_note_versions_note');
            // The retention sweep's own read (PurgeTaskEvents).
            $t->index(['created_at'], 'idx_note_versions_created');
        });

        Rls::protect('note_versions');
    }

    public function down(): void
    {
        Schema::dropIfExists('note_versions');
    }
};
