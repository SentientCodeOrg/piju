<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A note that moved to another board, so the devices that saw it only through
 * the old one drop it.
 *
 * ⚠️ THE FEED PAGES NOTES BY THE READER'S BOARDS, so a note moved onto a board
 * they cannot see simply stops appearing, and no soft-delete tombstone ever
 * exists for it. {@see \App\Services\Api\TaskSyncFeed} turns this row into an
 * ordinary `tombstones.note` id for every reader who cannot see where it went —
 * `task_departures`' mechanism, for a move inside one workspace.
 *
 * ⚠️ NAMES NO PERSON, on purpose: a note id and an instant. It goes with its
 * workspace (cascade) or after the retention window (`TaskPurgeService::purge()`).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('note_departures', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            // No foreign key, as task_departures: the purge may take the note first.
            $t->bigInteger('note_id');
            $t->timestampTz('departed_at', 0)->useCurrent();

            $t->index(['tenant_id', 'departed_at']);
        });

        Rls::protect('note_departures');
    }

    public function down(): void
    {
        Schema::dropIfExists('note_departures');
    }
};
