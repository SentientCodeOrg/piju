<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('language_preference', 32)->nullable()->change();
        });
    }

    public function down(): void
    {
        // PostgreSQL refuses narrowing while longer preferences exist; never
        // truncate a person's choice to make rollback succeed.
        Schema::table('users', function (Blueprint $table) {
            $table->string('language_preference', 8)->nullable()->change();
        });
    }
};
