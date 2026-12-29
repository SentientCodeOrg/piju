<?php

namespace App\Services;

use Illuminate\Support\Carbon;
use Throwable;

/**
 * The month a calendar screen opens on, read from a `?month=YYYY-MM` query.
 *
 * A class of its own rather than a private controller method so the fallback
 * can be tested without booting an HTTP request: `?month=` is a URL somebody
 * can type and a bookmark that can go stale, and every wrong shape has to land
 * on a month rather than a 500.
 *
 * Pure — Carbon and nothing else. No container, no database.
 *
 * @package App\Services
 */
final class CalendarMonth
{
    /**
     * Parse a month, or fall back to the current one.
     *
     * ⚠️ NEVER throws. `2026-13` is well-shaped and not a month; `2026-2` is
     * neither; `['a']` is what a query string gives you when somebody writes
     * `?month[]=a`. All three are the current month, because a calendar that
     *500s on its own query string is worse than one that ignores it.
     *
     * @param mixed $raw The raw query value.
     * @param Carbon|null $here The reader's own instant, where a caller has
     *        one — {@see CalendarWindow::from()} passes it so that "the current
     *        month" is the reader's rather than the process's. Null keeps the
     *        old behaviour for the callers with nobody in scope.
     * @return Carbon Midnight on the first of the month.
     */
    public static function from($raw, ?Carbon $here = null): Carbon
    {
        if (is_string($raw) && preg_match('/^\d{4}-\d{2}$/', $raw) === 1) {
            try {
                // Not createFromFormat('Y-m', …): that leaves the day at
                // today's, so 2026-02 read on the 31st becomes March.
                $parsed = Carbon::createFromFormat('!Y-m-d', $raw . '-01');

                if ($parsed !== false && $parsed->format('Y-m') === $raw) {
                    return $parsed->startOfMonth();
                }
            } catch (Throwable $e) {
                // Well-shaped but not a real month. Fall through.
            }
        }

        return ($here ?? Carbon::now())->copy()->startOfMonth();
    }
}
