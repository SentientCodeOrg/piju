<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pane_handoffs', function (Blueprint $table) {
            $table->string('code', 64)->primary();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('device_token_id')->constrained('personal_access_tokens')->cascadeOnDelete();
            $table->string('destination', 512)->default('/');
            $table->timestampTz('expires_at');
            $table->timestampTz('created_at')->nullable();

            $table->index('expires_at');
        });

        if (!array_key_exists('pane_handoffs', Rls::UNPROTECTED)) {
            throw new RuntimeException('pane_handoffs must be recorded in Rls::UNPROTECTED');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('pane_handoffs');
    }
};
