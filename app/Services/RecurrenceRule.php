<?php

namespace App\Services;

use Illuminate\Support\Carbon;

/**
 * When the next occurrence of a repeating task falls.
 *
 * Pure — a rule and a date in, a date out. No container, no database, no clock
 * of its own: the anchor is always passed in, so "what does fortnightly mean in
 * a leap year" can be answered in a unit test rather than by waiting for
 * February.
 *
 * ⚠️ MONTHLY USES NO-OVERFLOW ARITHMETIC. Carbon's plain `addMonth()` turns the
 * 31st of January into the 3rd of March, so a monthly task anchored on a long
 * month walks forward through the year and eventually lands on a different date
 * every time. `addMonthsNoOverflow()` clamps to the last day of the target
 * month, which is what a reader means by "the 31st, monthly".
 *
 * @package App\Services
 */
final class RecurrenceRule
{
    public const DAILY = 'daily';
    public const WEEKLY = 'weekly';
    public const MONTHLY = 'monthly';
    public const YEARLY = 'yearly';

    /** Frequencies a rule may state. */
    public const FREQUENCIES = [self::DAILY, self::WEEKLY, self::MONTHLY, self::YEARLY];

    /** The next one appears when this one is finished. */
    public const AFTER_COMPLETION = 'after_completion';

    /** The next one appears on its date, finished or not. */
    public const ON_SCHEDULE = 'on_schedule';

    /** Modes a rule may state. */
    public const MODES = [self::AFTER_COMPLETION, self::ON_SCHEDULE];

    /** A rule may not repeat more often than this, in either direction. */
    public const MAX_INTERVAL = 365;

    /**
     * The date after `$from` that this rule lands on.
     *
     * @param Carbon $from The anchor: the occurrence being repeated.
     * @param string $frequency One of self::FREQUENCIES.
     * @param int $interval Every N of them; anything under 1 is read as 1.
     * @param int[] $weekdays Weekly only: ISO days (1 = Monday). Empty means
     *        "the same weekday as the anchor", which is what `interval` weeks
     *        already says.
     * @return Carbon A new instance; `$from` is never mutated.
     */
    public static function next(Carbon $from, string $frequency, int $interval = 1, array $weekdays = []): Carbon
    {
        $every = max(1, min(self::MAX_INTERVAL, $interval));
        $anchor = $from->copy()->startOfDay();

        if ($frequency === self::WEEKLY && $weekdays !== []) {
            return self::nextWeekday($anchor, $weekdays, $every);
        }

        return match ($frequency) {
            self::DAILY => $anchor->addDays($every),
            self::WEEKLY => $anchor->addWeeks($every),
            // No-overflow: see the class docblock. January 31st monthly is
            // February 28th, not March 3rd.
            self::MONTHLY => $anchor->addMonthsNoOverflow($every),
            self::YEARLY => $anchor->addYearsNoOverflow($every),
            // An unknown frequency repeats daily rather than never: a rule that
            // silently stops is indistinguishable from one nobody set.
            default => $anchor->addDays($every),
        };
    }

    /**
     * The next chosen weekday, within this week or in a later one.
     *
     * "Every Monday and Thursday" is two dates a week from one rule, so the
     * step is to the next *listed* day — and only when the week is exhausted
     * does `$interval` advance whole weeks.
     *
     * @param Carbon $anchor Start of day.
     * @param int[] $weekdays ISO days, any order, duplicates and rubbish
     *        tolerated.
     * @param int $interval
     * @return Carbon
     */
    private static function nextWeekday(Carbon $anchor, array $weekdays, int $interval): Carbon
    {
        $days = array_values(array_unique(array_filter(
            array_map('intval', $weekdays),
            static fn (int $day): bool => $day >= 1 && $day <= 7
        )));

        if ($days === []) {
            return $anchor->copy()->addWeeks($interval);
        }

        sort($days);
        $current = (int) $anchor->isoWeekday();

        foreach ($days as $day) {
            if ($day > $current) {
                return $anchor->copy()->addDays($day - $current);
            }
        }

        // Past the last chosen day: jump to the first one, `interval` weeks on.
        return $anchor->copy()
            ->addWeeks($interval)
            ->addDays($days[0] - $current);
    }

    /**
     * Read a weekday list back out of the stored string.
     *
     * @param string|null $stored e.g. "1,4"
     * @return int[]
     */
    public static function parseWeekdays(?string $stored): array
    {
        if ($stored === null || trim($stored) === '') {
            return [];
        }

        return array_values(array_filter(
            array_map('intval', explode(',', $stored)),
            static fn (int $day): bool => $day >= 1 && $day <= 7
        ));
    }

    /**
     * How the rule reads, for a chip on the drawer.
     *
     * Returns a translation KEY and its parameters rather than a sentence, so
     * the caller can render it in the reader's language. Deliberately not
     * built here: this class has no container and `__()` needs one.
     *
     * @param string $frequency
     * @param int $interval
     * @return array{0: string, 1: array<string, mixed>}
     */
    public static function describe(string $frequency, int $interval): array
    {
        $every = max(1, $interval);
        $known = in_array($frequency, self::FREQUENCIES, true) ? $frequency : self::DAILY;

        return $every === 1
            ? ['app.repeat_every_' . $known, []]
            : ['app.repeat_every_n_' . $known, ['count' => $every]];
    }
}
