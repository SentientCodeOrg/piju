<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A workspace's note templates (D3 of dev-docs/2026-10-02-notes-bigger-items.md):
 * a name over a title and a body, copied as they are. Synced whole per workspace.
 *
 * @see \App\Services\NoteTemplateService
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('note_templates', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->string('name', 120);
            $t->string('title', 200);
            $t->text('body');
            // Nulled on erasure (TaskPurgeService::USER_NAMED_COLUMNS).
            $t->bigInteger('created_by')->nullable();
            $t->bigInteger('updated_by')->nullable();
            $t->timestampTz('created_at');
            $t->timestampTz('updated_at');

            $t->index(['tenant_id', 'name'], 'idx_note_templates_tenant');
        });

        Rls::protect('note_templates');
    }

    public function down(): void
    {
        Schema::dropIfExists('note_templates');
    }
};
