<?php

namespace App\Services;

use App\Models\Habit;

/**
 * Whether a calendar day is expected for a habit.
 *
 * ⚠️ PURE. No clock, no database — handed frequency, a schedule map and a
 * `Y-m-d`, answers yes or no. ISO-8601 weekdays: 1 = Monday … 7 = Sunday.
 *
 * @package App\Services
 */
final class HabitSchedule
{
    /**
     * Normalise a schedule payload for the given frequency.
     *
     * @param array<string, mixed> $schedule
     * @return array<string, mixed>
     */
    public static function normalise(string $frequency, array $schedule): array
    {
        return match ($frequency) {
            Habit::FREQUENCY_WEEKLY => [
                'times_per_week' => self::weeklyQuota($schedule),
            ],
            Habit::FREQUENCY_INTERVAL => [
                'every' => max(1, (int) ($schedule['every'] ?? 1)),
            ],
            default => [
                'days' => self::weekdays($schedule),
            ],
        };
    }

    /**
     * Normalise a schedule payload into a sorted list of ISO weekdays.
     *
     * Empty or missing `days` means every day (daily). Invalid numbers drop out.
     *
     * @param array<string, mixed> $schedule
     * @return list<int>
     */
    public static function weekdays(array $schedule): array
    {
        $raw = $schedule['days'] ?? null;

        if (!is_array($raw) || $raw === []) {
            return [1, 2, 3, 4, 5, 6, 7];
        }

        $days = [];

        foreach ($raw as $day) {
            $n = (int) $day;
            if ($n >= 1 && $n <= 7) {
                $days[$n] = $n;
            }
        }

        if ($days === []) {
            return [1, 2, 3, 4, 5, 6, 7];
        }

        $list = array_values($days);
        sort($list);

        return $list;
    }

    /**
     * How many completions a weekly habit needs in an ISO week.
     *
     * @param array<string, mixed> $schedule
     */
    public static function weeklyQuota(array $schedule): int
    {
        $n = (int) ($schedule['times_per_week'] ?? 1);

        return max(1, min(7, $n));
    }

    /**
     * Monday (`Y-m-d`) of the ISO week containing `$day`.
     */
    public static function isoWeekKey(string $day): string
    {
        $dt = \DateTimeImmutable::createFromFormat('!Y-m-d', $day);

        if ($dt === false) {
            return $day;
        }

        $iso = (int) $dt->format('N');

        return $dt->modify('-' . ($iso - 1) . ' days')->format('Y-m-d');
    }

    /**
     * Default schedule — every day (daily frequency).
     *
     * @return array{days: list<int>}
     */
    public static function daily(): array
    {
        return ['days' => [1, 2, 3, 4, 5, 6, 7]];
    }

    /**
     * @param array<string, mixed> $schedule
     * @param string $day Y-m-d
     * @param string|null $startsOn Y-m-d inclusive; null = no lower bound (interval needs it)
     * @param string|null $endsOn Y-m-d inclusive; null = no upper bound
     */
    public static function expects(
        string $frequency,
        array $schedule,
        string $day,
        ?string $startsOn = null,
        ?string $endsOn = null,
    ): bool {
        if ($startsOn !== null && $day < $startsOn) {
            return false;
        }

        if ($endsOn !== null && $day > $endsOn) {
            return false;
        }

        $dt = \DateTimeImmutable::createFromFormat('!Y-m-d', $day);

        if ($dt === false) {
            return false;
        }

        return match ($frequency) {
            Habit::FREQUENCY_WEEKLY => true,
            Habit::FREQUENCY_INTERVAL => self::expectsInterval($schedule, $day, $startsOn),
            default => in_array((int) $dt->format('N'), self::weekdays($schedule), true),
        };
    }

    /**
     * Every expected day from $from through $to inclusive.
     *
     * @param array<string, mixed> $schedule
     * @return list<string> Y-m-d
     */
    public static function expectedBetween(
        string $frequency,
        array $schedule,
        string $from,
        string $to,
        ?string $startsOn = null,
        ?string $endsOn = null,
    ): array {
        if ($from > $to) {
            return [];
        }

        $out = [];
        $cursor = $from;

        while ($cursor <= $to) {
            if (self::expects($frequency, $schedule, $cursor, $startsOn, $endsOn)) {
                $out[] = $cursor;
            }

            $next = \DateTimeImmutable::createFromFormat('!Y-m-d', $cursor);
            if ($next === false) {
                break;
            }
            $cursor = $next->modify('+1 day')->format('Y-m-d');
        }

        return $out;
    }

    /**
     * @param array<string, mixed> $schedule
     */
    private static function expectsInterval(array $schedule, string $day, ?string $startsOn): bool
    {
        if ($startsOn === null) {
            return false;
        }

        $start = \DateTimeImmutable::createFromFormat('!Y-m-d', $startsOn);
        $current = \DateTimeImmutable::createFromFormat('!Y-m-d', $day);

        if ($start === false || $current === false || $current < $start) {
            return false;
        }

        $every = max(1, (int) ($schedule['every'] ?? 1));
        $diff = (int) $start->diff($current)->days;

        return $diff % $every === 0;
    }
}
