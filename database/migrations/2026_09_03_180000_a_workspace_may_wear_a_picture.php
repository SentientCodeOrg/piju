<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A workspace's picture: the mark the rail's switcher draws beside its name.
 *
 * The rail says which workspace the product is showing, and until now it said
 * it with `fa-building` — the same glyph for every workspace a person is in, so
 * a reader in three companies picked between three identical rows by reading
 * three names. A logo is the one thing that tells them apart at a glance, which
 * is what a switcher is for.
 *
 * ⚠️ ONE COLUMN, NOT THREE. A board's face is a picture, an emoji or a class
 * ({@see \App\Services\SpaceGlyph}) because a board is made by anybody, often
 * in bulk, and picking a glyph is faster than finding a file. A workspace is
 * made once and is a company; the fallback is `fa-building` and it is fine.
 *
 * ⚠️ `image_path` IS A PATH ON THE `local` DISK, NEVER A URL — the rule
 * `spaces.icon_path` and `users.avatar_path` already follow. It is served by a
 * route that checks the reader belongs to the workspace, because a directory
 * under `public/` is a directory the web server executes the rules of and a
 * company's logo is not published to the open internet because it was
 * convenient. A URL in this column would also make it a place to point at
 * somebody else's server, on a request this application would then make for
 * them.
 *
 * ⚠️ NO POLICY HERE: `tenants` is already forced, protected on its own `id`,
 * and this is a column on it — so it inherits the table's policies untouched.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $t): void {
            $t->string('image_path', 255)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $t): void {
            $t->dropColumn('image_path');
        });
    }
};
