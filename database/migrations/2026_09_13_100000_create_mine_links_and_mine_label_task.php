<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Person-scoped task placement and labels on My tasks.
 *
 * ⚠️ CATEGORY D TABLES — THE PERSON'S OWN, BUT POINTING INTO A WORKSPACE.
 * No `tenant_id`, no `Rls::protect()`, no foreign key to `users` or `tasks`.
 *
 * See dev-docs/2026-09-13-pijuapp-one-my-tasks.md §2 and
 * dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §4c, §4d, §4e, §4f.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mine_links', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('task_id');
            $t->bigInteger('mine_section_id')->nullable();
            $t->string('rank', 255)->collation('C')->default('');
            $t->timestampsTz();

            $t->unique(['user_id', 'task_id'], 'uq_mine_links_user_task');
            $t->index(['user_id', 'mine_section_id', 'rank'], 'idx_mine_links_order');
            $t->index(['task_id'], 'idx_mine_links_task');
        });

        Schema::create('mine_label_task', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->bigInteger('task_id');
            $t->bigInteger('mine_label_id');
            $t->timestampTz('created_at')->nullable();

            $t->unique(['user_id', 'task_id', 'mine_label_id'], 'uq_mine_label_task');
            $t->index(['task_id'], 'idx_mine_label_task_task');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mine_label_task');
        Schema::dropIfExists('mine_links');
    }
};
