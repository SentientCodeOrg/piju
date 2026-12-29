<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('settings', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $t->string('setting_key', 255);
            $t->text('setting_value');
            $t->timestampTz('updated_at')->nullable();
            $t->unique(['tenant_id', 'setting_key'], 'uq_settings_key');
        });

        Rls::protect('settings');
    }

    public function down(): void
    {
        Schema::dropIfExists('settings');
    }
};
