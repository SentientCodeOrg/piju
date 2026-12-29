<?php

namespace App\Services;

/**
 * What to call somebody, out of the three columns that might say.
 *
 * ⚠️ THREE COPIES OF ONE RULE IS HOW TWO OF THEM COME TO DISAGREE. This chain
 * was written out in {@see \App\Support\Directory::users()}, in
 * {@see InvitationMail::nameOf()} and in {@see SecurityMail}, and only the
 * first of the three documented the part that is easy to get wrong — see
 * `of()` below. A mail addressed to a blank space is what the other two were
 * one edit away from.
 *
 * ⚠️ IT SITS BESIDE {@see PersonInitials}, which takes the answer this gives.
 * One class produces the name, the other reduces it to letters; neither knows
 * about the columns the other reads.
 *
 * @package App\Services
 */
final class PersonName
{
    /**
     * The display name, from a row that has some or none of the three columns.
     *
     * ⚠️ `full_name` FIRST, WHICH IS THE PRODUCT'S OWN COLUMN. `users.name` is
     * the FRAMEWORK's and is left empty by every account this product makes
     * itself, so a name built from that one first opens with a space.
     *
     * ⚠️ AND `?:` WITH `trim()`, NEVER `??`. An empty `full_name` is not an
     * absent one: the column exists, holds `''`, and `??` would stop there and
     * answer the empty string. It has to fall THROUGH to the handle, because a
     * blank here is a sentence that says nothing happened.
     *
     * ⚠️ `username` IS THE LAST RESORT rather than a real name, and that is the
     * right end of the chain: an identifier is a poorer greeting than a name
     * and a better one than nothing at all.
     *
     * @param object|array<string, mixed>|null $row Anything with `full_name`,
     *        `name` and `username` on it — a `User`, a `DB::table()` row, or an
     *        array. Missing keys and null are the same as empty.
     * @return string The name, or '' when the row says nothing at all.
     */
    public static function of(object|array|null $row): string
    {
        if ($row === null) {
            return '';
        }

        $read = static function (string $column) use ($row): string {
            $value = is_array($row) ? ($row[$column] ?? null) : ($row->{$column} ?? null);

            return is_scalar($value) ? trim((string) $value) : '';
        };

        return $read('full_name') ?: $read('name') ?: $read('username');
    }
}
