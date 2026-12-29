<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Workspace-scoped snapshots of a board's vocabulary — sections, labels,
 * fields, saved views and tabs — with no tasks and no membership.
 *
 * Editable source boards do not change a row here; updating a template's
 * payload in v1 is delete-and-save-again.
 *
 * @see \App\Services\SpaceTemplateService
 * @see dev-docs/2026-09-21-space-duplicate-and-templates.md
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('space_templates', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->string('name', 160);
            $t->text('description')->nullable();
            $t->jsonb('payload');
            $t->jsonb('parts');
            // Soft provenance only — a deleted source leaves the template intact.
            $t->bigInteger('source_space_id')->nullable();
            $t->bigInteger('created_by');
            $t->bigInteger('updated_by')->nullable();
            $t->timestampTz('created_at');
            $t->timestampTz('updated_at');

            $t->index(['tenant_id'], 'idx_space_templates_tenant');
            $t->index(['created_by'], 'idx_space_templates_created_by');
        });

        Rls::protect('space_templates');
    }

    public function down(): void
    {
        Schema::dropIfExists('space_templates');
    }
};
