<?php

namespace App\Services;

/**
 * How many expected habit days in a row have been kept.
 *
 * ⚠️ PURE, like {@see TaskStreak}. The current day cannot break a streak —
 * an unmet today is skipped, not counted as a miss.
 *
 * ⚠️ BRIDGED DAYS (habit skips) do not count as kept and do not break the
 * run — a travel day in the middle of a streak leaves the fire lit.
 *
 * @package App\Services
 */
final class HabitStreak
{
    /**
     * @param list<string> $expectedDays Y-m-d ascending or any order
     * @param array<string, true> $keptDays day => true
     * @param string $today Y-m-d
     * @param array<string, true> $bridgedDays day => true (skipped; neither kept nor miss)
     * @return array{current: int, longest: int, current_kept: bool}
     */
    public static function measure(
        array $expectedDays,
        array $keptDays,
        string $today,
        array $bridgedDays = [],
    ): array {
        $expected = array_values(array_unique($expectedDays));
        sort($expected);

        if ($expected === []) {
            return ['current' => 0, 'longest' => 0, 'current_kept' => false];
        }

        $currentKept = isset($keptDays[$today]) && in_array($today, $expected, true);

        $longest = 0;
        $run = 0;

        foreach ($expected as $day) {
            if (isset($keptDays[$day])) {
                $run++;
                $longest = max($longest, $run);
            } elseif (isset($bridgedDays[$day])) {
                continue;
            } else {
                $run = 0;
            }
        }

        // Walk back from today (or yesterday if today unmet / not expected).
        $idx = array_search($today, $expected, true);
        if ($idx === false) {
            // Today not expected — start from the latest expected day <= today.
            $idx = null;
            for ($i = count($expected) - 1; $i >= 0; $i--) {
                if ($expected[$i] <= $today) {
                    $idx = $i;
                    break;
                }
            }
            if ($idx === null) {
                return ['current' => 0, 'longest' => $longest, 'current_kept' => false];
            }
        } elseif (!isset($keptDays[$today]) && !isset($bridgedDays[$today])) {
            $idx--;
        } elseif (isset($bridgedDays[$today]) && !isset($keptDays[$today])) {
            $idx--;
        }

        $current = 0;
        for ($i = (int) $idx; $i >= 0; $i--) {
            $day = $expected[$i];
            if (isset($bridgedDays[$day])) {
                continue;
            }
            if (!isset($keptDays[$day])) {
                break;
            }
            $current++;
        }

        return [
            'current' => $current,
            'longest' => max($longest, $current),
            'current_kept' => $currentKept,
        ];
    }
}
