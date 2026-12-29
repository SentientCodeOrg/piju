<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A task that left this workspace, so the devices still syncing it drop it.
 *
 * ⚠️ A TRANSFER CHANGES `tasks.tenant_id` IN PLACE, AND THE SOURCE WORKSPACE'S
 * FEED FILTERS BY TENANT — so the row simply stops appearing there, and a
 * soft-delete tombstone never exists for it. This row, written in the SOURCE
 * workspace in the transfer's own transaction, is what
 * {@see \App\Services\Api\TaskSyncFeed} turns into an ordinary
 * `tombstones.task` id.
 *
 * ⚠️ NAMES NO PERSON, on purpose: a task id and an instant. Nothing here for
 * erasure to find, so no purge-map entry. It goes with its workspace (cascade)
 * or after the retention window (`TaskPurgeService::purge()`), the same window
 * after which a cursor is too old to be answered incrementally anyway.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('task_departures', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            // No foreign key: the task now lives in another workspace.
            $t->bigInteger('task_id');
            $t->timestampTz('departed_at', 0)->useCurrent();

            $t->index(['tenant_id', 'departed_at']);
        });

        Rls::protect('task_departures');
    }

    public function down(): void
    {
        Schema::dropIfExists('task_departures');
    }
};
