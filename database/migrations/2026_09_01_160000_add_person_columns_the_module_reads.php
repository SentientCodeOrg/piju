<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The last three columns the product reads about a person.
 *
 * Sentient OS's `admins` had them; stock Laravel's `users` does not, and the
 * moved code reads all three — 545 test failures between them.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            /**
             * ⚠️ PLATFORM STAFF, NOT A TENANT ROLE, AND IT CONFERS NO SPACE
             * ACCESS. In Sentient OS a superadmin took `owner` on every
             * module-visible space. Here that would make free admin accounts
             * worth farming — a tenant admin is only billed once they join a
             * team — so `Directory::isSuperuser()` returns false regardless of
             * this flag. It marks somebody who can support the product, and
             * the tenant role in `tenant_users.role` is the separate thing that
             * gates settings and billing.
             */
            $t->boolean('is_superadmin')->default(false);

            // Which language to write to this person in. Read by the mail job,
            // which defaults to 'en' when it is null.
            $t->string('language_preference', 8)->nullable();

            /**
             * ⚠️ NOT LARAVEL'S `password`, AND BOTH EXIST ON PURPOSE.
             * `password` is the framework's, used by the guard. This is the
             * column the moved `AdminAuthService` reads, and it is nullable
             * because a person who arrives over SSO has neither.
             *
             * One of the two should go once auth is rebuilt on Laravel's guard
             * rather than on the carried-over service. Until then, deleting
             * either silently breaks a sign-in path.
             */
            $t->string('password_hash')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn(['is_superadmin', 'language_preference', 'password_hash']);
        });
    }
};
