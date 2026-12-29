<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What AI assist has cost, one row per billed call.
 *
 * ⚠️ THE TABLE EVERY AI CALL WROTE TO, AND IT DID NOT EXIST. `AiUsage` came
 * across from Sentient OS reading and writing `ai_usage`; the table did not
 * come with it, so every completion ended in the blanket catch as 'unknown'
 * and nothing was ever billed to anybody. `TasksAiMeterTest` created the table
 * itself, which is how the suite stayed green over it.
 *
 * ⚠️ TENANT-SCOPED, so the spend is the workspace's. `tenant_id` takes the
 * column default — the workspace the connection is acting in, which
 * `TenantContext::actIn()` moves to the row being worked on — so a call made
 * on workspace B's task is billed to B whatever the session was in. The
 * cap on the AI tab reads this through the policies and so answers for the
 * workspace the reader is looking at; the superadmin page reads it over the
 * reporting role and answers for all of them.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ai_usage', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->bigInteger('user_id');
            $t->string('module', 20);
            $t->string('surface', 40);
            $t->string('model', 80);
            $t->integer('input_tokens');
            $t->integer('output_tokens');
            $t->decimal('cost_usd', 10, 5);
            $t->timestampTz('created_at')->useCurrent();

            // Both readers ask "this workspace, since the start of the
            // month" — the cap on every call, the page on every open.
            $t->index(['tenant_id', 'created_at'], 'idx_ai_usage_tenant_created');
        });

        Rls::protect('ai_usage');
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_usage');
    }
};
