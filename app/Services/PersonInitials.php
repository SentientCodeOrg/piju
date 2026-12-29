<?php

namespace App\Services;

/**
 * Two letters that stand for a staff name, on the discs this product draws.
 *
 * The people row at the top of the drawer, the assignee on a sub-task row and
 * the picker that sets it all draw the same person, often within ten lines of
 * each other — so the letters have to be decided once. A name split in two
 * places is somebody who is "MR" at the top of a panel and "MG" further down
 * it, and the reader has no way to tell it is the same person.
 *
 * ⚠️ NOT THE SAME RULE AS {@see CalendarChip::initials()}, and deliberately not
 * unified with it. That one takes the first letter of the first TWO words,
 * which is right for a chip in a calendar cell: it is read beside a date and a
 * title, in a grid where the same person appears many times, and a middle name
 * is as good a disambiguator as any there. This one takes the first and the
 * LAST word, because a staff list is full of people who share a first name and
 * the surname is the half that tells them apart — "Maria Grazia Rossi" is MR
 * here and MD there, and both are correct for what they are for.
 *
 * @package App\Services
 */
final class PersonInitials
{
    /**
     * The first and last words' initials, upper-cased.
     *
     * @param string $name
     * @return string '' for a name with no words in it — the caller decides
     *         what an unknown person looks like, because a disc wants a
     *         placeholder glyph and a tooltip wants nothing at all.
     */
    public static function of(string $name): string
    {
        $words = array_values(array_filter(
            preg_split('/\s+/u', trim($name)) ?: [],
            static fn ($word): bool => $word !== ''
        ));

        if (!$words) {
            return '';
        }

        return mb_strtoupper(
            mb_substr($words[0], 0, 1)
            . (count($words) > 1 ? mb_substr($words[count($words) - 1], 0, 1) : '')
        );
    }
}
