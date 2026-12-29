<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A board's face: a glyph, an emoji, or a picture somebody uploaded.
 *
 * `spaces.icon` holds a Font Awesome class and nothing else, so the answer to
 * "can my board have our logo on it" was no, and the answer to "can it have 🌱"
 * was no twice over — an emoji is not a class name and would have failed
 * `SpaceRequest`'s shape check on the way in and rendered as literal text
 * inside an `<i>` on the way out.
 *
 * ⚠️ THREE COLUMNS RATHER THAN ONE TAGGED STRING. `icon` could have carried
 * `emoji:🌱` and `image:spaces/3-ab….jpg`, and every reader of it — five Blade
 * files, four JSON payloads, the offline cache — would have had to learn the
 * prefix or draw the prefix. Separate columns mean an old reader that knows
 * only `icon` keeps working and simply does not show the new thing, which is
 * what makes this deployable while the browsers of the world still hold the
 * previous service worker. {@see \App\Services\SpaceGlyph} is where the
 * precedence lives, in ONE place: picture, then emoji, then class.
 *
 * ⚠️ `icon_emoji` IS 32 CHARACTERS FOR ONE PICTURE, and that is not slack. A
 * single emoji as a person types it can be a ZWJ sequence — 👩🏽‍🚀 is four code
 * points, a flag is two, and 👨🏻‍❤️‍💋‍👨🏻 is ten. Postgres measures a varchar in
 * characters, so 32 is what one grapheme can weigh with room to spare; the
 * validator counts GRAPHEMES for the rule itself and uses this width only as
 * a backstop. {@see \App\Services\SpaceEmoji}.
 *
 * ⚠️ `icon_path` IS A PATH ON THE `local` DISK, NEVER A URL. It is served by a
 * route that checks the reader may see the board, exactly as avatars and task
 * attachments are — a directory under `public/` is a directory the web server
 * executes the rules of, and a workspace's boards are not published to the open
 * internet because it was convenient. Storing a URL instead would also make the
 * column a place to point at somebody else's server, which is a request this
 * application would then be making on their behalf.
 *
 * ⚠️ NO POLICY AND NO `Rls::protect()` HERE: `spaces` is already protected and
 * these are columns on it, so they inherit the table's policies and its
 * `pinTenant()` trigger untouched.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('spaces', function (Blueprint $t): void {
            $t->string('icon_emoji', 32)->nullable();
            $t->string('icon_path', 255)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('spaces', function (Blueprint $t): void {
            $t->dropColumn(['icon_emoji', 'icon_path']);
        });
    }
};
