<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A person has a personal space in EACH workspace, not one in total.
 *
 * ⚠️ THE BASELINE CARRIED THIS OVER FROM AN APPLICATION WHERE ONE DATABASE WAS
 * ONE WORKSPACE. There, `UNIQUE (personal_user_id)` said exactly the right
 * thing: one personal space per person. Here it says something else — one
 * personal space per person ACROSS EVERY WORKSPACE THEY BELONG TO — and the
 * whole point of the tenancy design is that they belong to several.
 *
 * ⚠️ AND IT FAILS IN THE SHAPE THAT IS HARDEST TO READ. The second
 * workspace's insert is refused with a duplicate key on a column the caller
 * never set deliberately; nothing says "you already have one somewhere else".
 * Found by importing a second Sentient OS instance for a person who was already
 * in the first: their personal space was rejected, and every task, link and
 * membership that pointed at it was then dropped for having an unresolvable
 * space — one wrong index, and a person's whole second workspace is empty.
 *
 * The same argument applies to the demo space, for the same reason.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('spaces', function ($t) {
            $t->dropUnique('uq_spaces_personal');
            $t->dropUnique('uq_spaces_demo');
        });

        // ⚠️ PARTIAL, so the NULLs do not collide. Postgres treats NULLs as
        // distinct in a unique index by default, so this is belt and braces —
        // but it also keeps the index off the overwhelming majority of rows,
        // which have neither column set.
        DB::statement(
            'CREATE UNIQUE INDEX uq_spaces_personal ON spaces (tenant_id, personal_user_id) '
            . 'WHERE personal_user_id IS NOT NULL'
        );
        DB::statement(
            'CREATE UNIQUE INDEX uq_spaces_demo ON spaces (tenant_id, demo_user_id) '
            . 'WHERE demo_user_id IS NOT NULL'
        );
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS uq_spaces_personal');
        DB::statement('DROP INDEX IF EXISTS uq_spaces_demo');

        Schema::table('spaces', function ($t) {
            $t->unique(['personal_user_id'], 'uq_spaces_personal');
            $t->unique(['demo_user_id'], 'uq_spaces_demo');
        });
    }
};
