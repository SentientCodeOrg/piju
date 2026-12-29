<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What an invitation puts somebody ON, as well as what it lets them IN to.
 *
 * ⚠️ JOINING A WORKSPACE GRANTS NOTHING TO WORK WITH. A `tenant_users` row is
 * settings and billing and deliberately no board access at all — AGENTS.md's
 * division — so an admin who invited a colleague had to wait for them to
 * accept, notice that they had, and only then put them on a team and on the
 * boards they were hired to read. Three acts, two of them days apart, and the
 * middle one has no notification: the commonest ending is a person who joined
 * a company and sees an empty product.
 *
 * The admin already knows the answer at the moment they mint the link. This is
 * where it is kept until there is somebody to apply it to.
 *
 * ⚠️ `jsonb`, AND NOT TWO JOIN TABLES. Two tables would carry `tenant_id`,
 * policies, an RLS entry each and a foreign key each — and would hold rows
 * pointing at teams and boards for a person who does not exist yet and may
 * never accept. The plan is not a grant; it is an intention that
 * {@see \App\Services\WorkspacePreassignment::apply()} re-checks from scratch
 * against the teams and boards that are actually there at acceptance, which is
 * work a foreign key cannot do for us anyway: a fortnight is long enough for a
 * board to be archived, a team to be deleted, or the minter to lose the
 * ownership that let them offer it.
 *
 * Shape: `{"teams": [1, 2], "spaces": [{"id": 3, "role": "editor"}]}`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('invitations', function (Blueprint $t): void {
            $t->jsonb('preassign')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('invitations', function (Blueprint $t): void {
            $t->dropColumn('preassign');
        });
    }
};
