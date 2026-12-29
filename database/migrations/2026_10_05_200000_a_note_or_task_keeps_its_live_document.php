<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The Yjs state of a live note body or task description (plan
 * dev-docs/2026-10-05-collaborative-editing-build-plan.md §5.1): a CACHE of the
 * room beside the Markdown column, written only by `App\Services\Collab\CollabDocs`.
 *
 * `markdown_sha` is sha1 of the column as of the last store or seed; the state
 * is current only while it equals sha1 of the column. `schema` is the client
 * schema the state was built with (`PROSE_SCHEMA`); a row of another schema is
 * deleted on load. No column names a person.
 *
 * ⚠️ THE UNIQUES CARRY `tenant_id`. A task adopted into another workspace keeps
 * its id, and `TaskTransferService` does not move this cache: the old row stays
 * under the old workspace, invisible, and a tenant-free unique would refuse the
 * new workspace's seed forever (unique indexes ignore RLS).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('collab_docs', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('note_id')->nullable()->constrained('notes')->cascadeOnDelete();
            $t->foreignId('task_id')->nullable()->constrained('tasks')->cascadeOnDelete();
            $t->binary('state');
            $t->char('markdown_sha', 40);
            $t->smallInteger('schema');
            $t->timestampTz('updated_at');
        });

        DB::statement('ALTER TABLE collab_docs ADD CONSTRAINT collab_docs_one_target CHECK ((note_id IS NULL) <> (task_id IS NULL))');
        DB::statement('CREATE UNIQUE INDEX uq_collab_docs_note ON collab_docs (tenant_id, note_id) WHERE note_id IS NOT NULL');
        DB::statement('CREATE UNIQUE INDEX uq_collab_docs_task ON collab_docs (tenant_id, task_id) WHERE task_id IS NOT NULL');

        Rls::protect('collab_docs');
        Rls::pinTenant('collab_docs');
    }

    public function down(): void
    {
        Schema::dropIfExists('collab_docs');
    }
};
