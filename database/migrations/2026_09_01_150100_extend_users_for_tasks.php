<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The columns the product reads about a person, which stock Laravel's `users`
 * does not have. `name` stays as the framework's; `full_name` is the product's
 * display name and falls back to it.
 */
return new class extends Migration
{
    public function up(): void
    {
        // Laravel's `name` is not this product's display name — `full_name` is,
        // and `Directory` falls back `full_name ?: name ?: username`. Stock
        // makes `name` NOT NULL, which would force every caller to supply a
        // value it never uses.
        Schema::table('users', function (Blueprint $t) {
            $t->string('name')->nullable()->change();
            // A user who arrives over SSO has no password here, and never will.
            $t->string('password')->nullable()->change();
            $t->string('username', 64)->nullable()->unique();
            $t->string('full_name', 191)->nullable();
            $t->string('avatar_path', 500)->nullable();
            $t->string('timezone', 64)->nullable();
            $t->boolean('is_active')->default(true);
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn(['username', 'full_name', 'avatar_path', 'timezone', 'is_active']);
        });
    }
};
