<?php

/**
 * A board showed every column it had, and some boards have twelve.
 *
 * ⚠️ A SECOND COLUMN ON `column_preferences`, NOT A TABLE OF ITS OWN, and the
 * word "column" is why it needs saying out loud. That table already means "how
 * THIS reader has arranged THIS board" — its `columns` is the LIST's table
 * columns, and this is the BOARD's lanes. Two different things called columns,
 * in one row, because the row's question is the same one: `(user_id, space_id)`
 * is already unique, already tenant-scoped, already in the purge map and
 * already erased with an account. A table of its own would have had to earn all
 * four again to hold one string.
 *
 * ⚠️ IT IS KEYED BY GROUPING, not a flat list. `?group=` redraws a board's
 * columns as buckets — per assignee, per deadline window, per field choice —
 * and "put Ada away" must not put a SECTION away when the reader groups by
 * section again. The value is a JSON object, `{"section": ["3"], "assignee":
 * ["12"]}`.
 *
 * ⚠️ AND IT IS THIS READER'S OWN VIEW, not the board's. Nobody else's board
 * changes, which is why it lives beside the reader's other view preferences
 * rather than beside the section's own settings — a column hidden for everyone
 * would be an editor's act needing an edit right.
 *
 * See dev-docs/2026-09-04-pijuapp-section-descriptions.md §12.
 */

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('column_preferences') || Schema::hasColumn('column_preferences', 'hidden')) {
            return;
        }

        Schema::table('column_preferences', function (Blueprint $table): void {
            // ⚠️ NOT NULL WITH AN EMPTY DEFAULT. Rows predate this and are
            // written by a service that only ever set `columns`; a null here
            // would make "has hidden nothing" and "was written before hiding
            // existed" two states that read the same and decode differently.
            $table->text('hidden')->default('');
        });
    }

    public function down(): void
    {
        if (!Schema::hasTable('column_preferences') || !Schema::hasColumn('column_preferences', 'hidden')) {
            return;
        }

        Schema::table('column_preferences', function (Blueprint $table): void {
            $table->dropColumn('hidden');
        });
    }
};
