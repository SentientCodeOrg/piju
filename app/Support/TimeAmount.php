<?php
/**
 * Time Amount
 *
 * @package App\Support
 */

namespace App\Support;

/**
 * Minutes, read back the way a person says them.
 *
 * The server half of `resources/js/web/timeAmount.ts` (round 2 batch B; was
 * `resources/js/app/time-amount.js`, vanilla, before the port), and it has to
 * agree with it: a task drawer shows `1h 30m` and the stats page rolls the same
 * entry up, so two spellings of one number would look like two numbers.
 *
 * ⚠️ App\Support, WHERE IT WAS App\Services\Projects. It is a formatter and
 * was never the Projects module's -- Tasks called it across a module boundary
 * because that is where it happened to be written. Here there is no Projects
 * module and no boundary to cross.
 * The browser half is pinned by resources/js/web/__tests__/timeAmount.test.ts;
 * this one by TimeRollupTest.
 *
 * ⚠️ MINUTES IN, ALWAYS. Nothing in this application stores decimal hours —
 * three twenty-minute entries have to add up to an hour, and as `0.33` they do
 * not.
 */
final class TimeAmount
{
    private const MINUTES_PER_HOUR = 60;

    /**
     * Minutes, or null when the string is not an amount of time.
     *
     * ⚠️ THE TWIN OF `resources/js/web/timeAmount.ts`, and it has to
     * stay one: an estimate typed into the activity form and an entry typed
     * into the task drawer are the same unit and the same grammar, and two
     * parsers disagreeing would make `1,5h` mean ninety minutes on one screen
     * and nothing on the other. The browser half is pinned by
     * resources/js/web/__tests__/timeAmount.test.ts; this one by
     * StaffOnActivitiesTest's sibling, EstimateAndActualTest.
     *
     * ⚠️ NULL, NOT 0, FOR NONSENSE. Zero is a real answer a form would post,
     * and a typo silently becoming "no time" is worse than a refusal somebody
     * can see.
     *
     * @param mixed $raw Accepts `90`, `90m`, `1h30`, `1h 30m`, `1:30`, `1.5h`,
     *                   `1,5h` — the decimal comma is how two of the three
     *                   instances write it.
     * @return int|null
     */
    public static function parse($raw): ?int
    {
        if (is_array($raw)) {
            return null;
        }

        $text = str_replace(',', '.', strtolower(trim((string) $raw)));

        if ($text === '') {
            return null;
        }

        // 1:30 — hours and minutes, the clock spelling.
        if (preg_match('/^(\d+):([0-5]?\d)$/', $text, $found) === 1) {
            return self::whole(((int) $found[1]) * self::MINUTES_PER_HOUR + (int) $found[2]);
        }

        // 1h30, 1h 30m, 1h, 1 h 30
        if (preg_match('/^(\d+(?:\.\d+)?)\s*h\s*(\d+)?\s*m?$/', $text, $found) === 1) {
            $hours = (float) $found[1];
            $extra = isset($found[2]) && $found[2] !== '' ? (int) $found[2] : 0;

            // "1.5h30" is two ways of saying the same part, so it is refused
            // rather than guessed at.
            if ($extra > 0 && floor($hours) !== $hours) {
                return null;
            }

            return self::whole($hours * self::MINUTES_PER_HOUR + $extra);
        }

        // 90m, 90 — bare minutes, and the default reading of a bare number.
        if (preg_match('/^(\d+(?:\.\d+)?)\s*m?$/', $text, $found) === 1) {
            return self::whole((float) $found[1]);
        }

        return null;
    }

    /**
     * Round to a whole minute, refusing nothing and zero.
     *
     * @param float $minutes
     * @return int|null
     */
    private static function whole(float $minutes): ?int
    {
        if (!is_finite($minutes)) {
            return null;
        }

        $rounded = (int) round($minutes);

        return $rounded > 0 ? $rounded : null;
    }

    /**
     * @param int $minutes
     * @return string `45m`, `1h`, `1h 30m`.
     */
    public static function format(int $minutes): string
    {
        $total = max(0, $minutes);
        $hours = intdiv($total, self::MINUTES_PER_HOUR);
        $rest = $total % self::MINUTES_PER_HOUR;

        if ($hours === 0) {
            return $rest . 'm';
        }

        return $rest === 0 ? $hours . 'h' : $hours . 'h ' . $rest . 'm';
    }
}
