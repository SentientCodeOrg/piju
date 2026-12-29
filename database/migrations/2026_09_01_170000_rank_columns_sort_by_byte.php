<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Every `rank` column sorts by BYTE, not by locale.
 *
 * ⚠️ THREE THINGS COMPARE A RANK AND ALL THREE MUST AGREE: PostgreSQL's
 * `ORDER BY`, PHP's `strcmp()`, and JavaScript's `<`. The last two are byte
 * order. PostgreSQL's DEFAULT is not — it is locale-aware, and it ignores
 * punctuation on the first pass. Measured on this database:
 *
 *     default   a-1, a_1, a1, A1, a11, a9
 *     C         A1, a-1, a1, a11, a9, a_1
 *     strcmp()  A1, a-1, a1, a11, a9, a_1
 *
 * So the server and the browser disagree about the order of a board, silently,
 * for any rank containing punctuation or a capital — and the ranking scheme
 * generates exactly those. A list in a plausible order does not look like a
 * bug, which is why this had to be settled before an instance stores a rank
 * rather than after somebody notices their board is subtly wrong.
 *
 * ⚠️ AND IT IS FREE ONLY NOW. Changing a column's collation rewrites every
 * index on it. Today there are no rows.
 *
 * The same argument covers `client_token` and any other string an application
 * compares outside the database. It does NOT cover human-readable text — a
 * space's name should sort the way a reader expects, which is exactly what the
 * default collation is for.
 */
return new class extends Migration
{
    /** Every table the ordering work put a `rank` on. */
    private const TABLES = [
        'space_links',
        'sections',
        'notes',
        'note_folders',
        'field_definitions',
        'space_pins',
    ];

    public function up(): void
    {
        foreach (self::TABLES as $table) {
            DB::statement(
                "ALTER TABLE {$table} ALTER COLUMN rank TYPE varchar(255) COLLATE \"C\""
            );
        }
    }

    public function down(): void
    {
        foreach (self::TABLES as $table) {
            DB::statement(
                "ALTER TABLE {$table} ALTER COLUMN rank TYPE varchar(255) COLLATE \"default\""
            );
        }
    }
};
