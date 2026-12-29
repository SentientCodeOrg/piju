<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * When each account last got in.
 *
 * ⚠️ THE MODEL ALREADY CAST A COLUMN THAT WAS NEVER THERE. `User::$casts`
 * carried `'last_login' => 'datetime'`, ported whole from Sentient OS, over a
 * `users` table that has never had the column — a cast of nothing, which reads
 * as a feature that exists and answers `null` for everybody. The cast is
 * renamed to this column in the same change, so the two now agree.
 *
 * ⚠️ NULLABLE, AND `null` IS THE INTERESTING VALUE: an account that has never
 * signed in. Backfilling it with `created_at` would erase exactly the fact the
 * column is being added to show — a registration nobody ever came back to.
 *
 * ⚠️ `timestamptz`, like everything else here, and NOT ordered by. AGENTS.md's
 * `NOT NULL on any column an ORDER BY reads` does not bite: the accounts list
 * sorts by id, and Postgres would sort the nulls last where the module's ported
 * code expects them first.
 *
 * ⚠️ `users` IS UNPROTECTED — global identity, a person exists across tenants
 * by design — so this needs no policy and no `Rls::protect()`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t): void {
            $t->timestampTz('last_login_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t): void {
            $t->dropColumn('last_login_at');
        });
    }
};
