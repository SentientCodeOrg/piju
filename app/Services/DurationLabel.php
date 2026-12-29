<?php

namespace App\Services;

/**
 * How long a task is, said the way a person would say it.
 *
 * "90" is a fact about a column. "1h 30m" is the same fact in the form the
 * reader's question came in — *how long is this* — and the agenda is where that
 * question is asked, because a block's height answers it only relative to the
 * hour rows beside it. A reader comparing a 45-minute block with an hour-long
 * one was measuring pixels.
 *
 * The rule, and it is the whole rule:
 *
 *  - **Nothing** for a length that is not there or is not positive. A caller
 *    with nothing to say says nothing rather than printing "0m" — the same
 *    contract {@see DueLabel::for()} keeps for a task with no date.
 *  - **Whole hours alone** — "2h" — because "2h 0m" is a fact stated twice.
 *  - **Minutes alone** below the hour, so a ten-minute call reads as "10m"
 *    rather than as "0h 10m".
 *  - **Both, in that order**, otherwise.
 *
 * ⚠️ THE UNITS ARE TRANSLATED AND THE ARITHMETIC IS NOT. Italian abbreviates a
 * minute as "min" and English as "m", which is a word rather than a boundary —
 * so {@see split()} is pure and takes no container, and {@see short()} is the
 * half that translates. The tests are divided along the same line, and
 * `durationLabel()` in resources/js/app/agenda.js is the browser's copy
 * of both: resizing a block re-labels it without a round trip, so the label the
 * handle writes must be the one the server would have written for the same
 * number. tests/js/tasks-agenda.test.mjs holds the two to the same cases.
 *
 * @package App\Services
 */
final class DurationLabel
{
    /**
     * A length as the hours and minutes it is made of, or null when there is
     * nothing to say.
     *
     * Pure: a number in, a shape out. No container, no translator — every
     * boundary here is an off-by-one and they are tested without booting
     * anything.
     *
     * ⚠️ ROUNDED, NOT TRUNCATED. Every length this product writes is a multiple
     * of five ({@see DayAgenda::MIN_MINUTES}), but a caller handing over a
     * float from a drag mid-frame would have 89.6 minutes read as "1h 29m"
     * while the block it labels is drawn at ninety.
     *
     * @param int|float|null $minutes
     * @return array{hours: int, minutes: int}|null
     */
    public static function split($minutes): ?array
    {
        if ($minutes === null || !is_numeric($minutes)) {
            return null;
        }

        $whole = (int) round((float) $minutes);

        if ($whole <= 0) {
            return null;
        }

        return [
            'hours' => intdiv($whole, 60),
            'minutes' => $whole % 60,
        ];
    }

    /**
     * A length, as short as it can be said and still be read as one.
     *
     * @param int|float|null $minutes
     * @return string Empty when there is no length — see the class docblock.
     */
    public static function short($minutes): string
    {
        $split = self::split($minutes);

        if ($split === null) {
            return '';
        }

        $hours = $split['hours'] . __('app.duration_unit_hour');
        $rest = $split['minutes'] . __('app.duration_unit_minute');

        if ($split['hours'] === 0) {
            return $rest;
        }

        return $split['minutes'] === 0 ? $hours : $hours . ' ' . $rest;
    }
}
