<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['board_preferences', 'calendar_preferences'] as $table) {
            Schema::table($table, function (Blueprint $table): void {
                $table->text('details')->default('')->change();
            });
        }
    }

    public function down(): void
    {
        foreach (['board_preferences', 'calendar_preferences'] as $table) {
            Schema::table($table, function (Blueprint $table): void {
                $table->string('details', 191)->default('')->change();
            });
        }
    }
};
