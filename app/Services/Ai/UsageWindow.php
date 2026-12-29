<?php

namespace App\Services\Ai;

use Carbon\CarbonInterface;

/**
 * When a day's AI allowance starts, and when a month's spend starts counting.
 *
 * ⚠️ TWO CLOCKS, AND THEY ARE NOT THE SAME ONE. `ai_usage.created_at` is
 * written by the column default, so every row is stamped on the DATABASE's
 * clock — UTC on these servers. The people spending the allowance live on the
 * application's clock, Europe/Rome. Asking the database for "the start of
 * today" was self-consistent, and it meant a per-person daily quota reset at
 * 02:00 in the morning rather than at midnight.
 *
 * So the boundary is the reader's midnight, expressed as the instant the
 * database's clock knows it by. Both ends of the comparison are then the same
 * moment in time, whatever timezone either end is configured in.
 *
 * ⚠️ THE OFFSET IS ASKED OF THE DATABASE, never inferred by comparing its "now"
 * to ours. A test that freezes the application clock — which is the only way to
 * test a boundary at the hour it matters — would make that comparison read the
 * frozen difference as a timezone, and the arithmetic here would be nonsense
 * exactly where it needs to be right.
 *
 * Pure: Carbon and integers. No container, no PDO.
 *
 * @package App\Services\Ai
 */
final class UsageWindow
{
    /**
     * The start of the reader's day, on the database's clock.
     *
     * @param CarbonInterface $appNow Now, in the application's timezone.
     * @param int $databaseOffsetSeconds The database clock's offset from UTC.
     * @return string `Y-m-d H:i:s`, comparable with `created_at`.
     */
    public static function dayStart(CarbonInterface $appNow, int $databaseOffsetSeconds): string
    {
        return self::onDatabaseClock($appNow->copy()->startOfDay(), $databaseOffsetSeconds);
    }

    /**
     * The start of the reader's month, on the database's clock.
     *
     * The same rule as the day, and deliberately so: a spend cap that reset two
     * hours into the 1st while the allowance reset two hours into every morning
     * would be two different definitions of "now" in one table.
     *
     * @param CarbonInterface $appNow Now, in the application's timezone.
     * @param int $databaseOffsetSeconds The database clock's offset from UTC.
     * @return string `Y-m-d H:i:s`, comparable with `created_at`.
     */
    public static function monthStart(CarbonInterface $appNow, int $databaseOffsetSeconds): string
    {
        return self::onDatabaseClock($appNow->copy()->startOfMonth(), $databaseOffsetSeconds);
    }

    /**
     * One local moment, said the way the database says times.
     *
     * ⚠️ `utc()` FIRST, then the offset. The moment is an instant; converting
     * it to UTC is what strips the application's timezone from it, and adding
     * the database's own offset is what puts it back into the words a
     * `created_at` comparison is written in. Skipping either step compares a
     * Rome wall clock with a UTC one and is wrong by the offset.
     *
     * @param CarbonInterface $moment
     * @param int $databaseOffsetSeconds
     * @return string
     */
    private static function onDatabaseClock(CarbonInterface $moment, int $databaseOffsetSeconds): string
    {
        return $moment->copy()
            ->utc()
            ->addSeconds($databaseOffsetSeconds)
            ->format('Y-m-d H:i:s');
    }
}
