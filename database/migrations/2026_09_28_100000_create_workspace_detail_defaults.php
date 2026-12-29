<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What a board's cards and a calendar's chips say for everybody in ONE
 * workspace who has not chosen — set by that workspace's admins. Sits between
 * a reader's own row and the product-wide `user_id = 0` row of
 * `board_preferences` / `calendar_preferences`; see
 * {@see \App\Services\DetailPreference}.
 *
 * ⚠️ NAMES NO PERSON, so it needs no purge-map entry — the row is the
 * workspace's, and it cascades with the workspace.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('workspace_detail_defaults', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            // 'board' | 'calendar' — DetailPreference::KIND.
            $t->string('kind', 10);
            // The calendar's own columns, as its `calendar_preferences` row
            // carries them; a board's row leaves both null.
            $t->string('mode', 10)->nullable();
            $t->smallInteger('span')->nullable();
            $t->text('details')->default('');
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['tenant_id', 'kind']);
        });

        Rls::protect('workspace_detail_defaults');
    }

    public function down(): void
    {
        Schema::dropIfExists('workspace_detail_defaults');
    }
};
