<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * `notes.postit_colour` — the note's OWN colour, `null` meaning "whatever the
 * reader's own appearance default is" ({@see \App\Services\AppearancePreference
 * ::defaultPostitColour()}). Validated against `AppearancePreference::
 * postitColours()`, never enforced here — a `varchar` and not an enum, the
 * same reason `accent` is a plain string in `task_preferences` rather than a
 * database type: the list lives in `config/theme.php` and grows there.
 *
 * ⚠️ NO RLS CALL. `notes` already carries `Rls::protect()` from its own create
 * migration; a new nullable column on an existing tenant table needs none of
 * its own.
 *
 * ⚠️ NO TRIGGER EITHER. `2026_09_24_120000_a_note_says_when_it_changed.php`'s
 * `piju_note_touched()` already bumps `touched_at` on ANY update whose value
 * differs — a colour-only save is an ordinary `UPDATE notes SET
 * postit_colour = ...` and needs nothing new to reach the sync feed's cursor.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notes', function (Blueprint $t): void {
            $t->string('postit_colour', 20)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('notes', function (Blueprint $t): void {
            $t->dropColumn('postit_colour');
        });
    }
};
