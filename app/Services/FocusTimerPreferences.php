<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * How one admin's timer on the focus screen behaves.
 *
 * ⚠️ THE MODEL IS {@see TaskGoals}, DELIBERATELY, as {@see TaskComposeDefaults}
 * is: same shape of question — "how has this one reader set their own working
 * up" — same storage posture, and the same rule about failure. A preference is
 * a convenience. An instance whose table has not been migrated yet, or a read
 * that throws, answers with the defaults rather than taking the focus screen
 * down with it.
 *
 * ⚠️ THE LENGTH IS A SETTING BECAUSE A FIXED 25 IS ITSELF A WALL. The canonical
 * pomodoro is 25 minutes, and for the reader this screen exists for that number
 * is often exactly why the timer never gets started — "I do not have 25 minutes
 * in me" is the same refusal as "I cannot start this task". Ten minutes that
 * begins beats twenty-five that does not, so the floor here is deliberately
 * low enough to be uncomfortable to a purist.
 *
 * ⚠️ AND `log_time` IS OFF UNTIL SOMEBODY TURNS IT ON. `task_time_entries` is,
 * in {@see TaskTimeService}'s own words, "a claim about a named person's day",
 * and what it holds is what a funder is eventually shown. A timer that filed
 * 25-minute claims by default would change what that table MEANS on every
 * instance at once — from hours somebody stated to hours a countdown inferred.
 * The countdown is useful to somebody who wants no timesheet at all, and that
 * is precisely the reader this screen was built for.
 *
 * @package App\Services
 */
class FocusTimerPreferences
{
    /**
     * The shortest run the settings tab will accept.
     *
     * ⚠️ FIVE, NOT FIFTEEN. It matches `duration_minutes`' own floor in
     * TaskRequest, and it is low on purpose: a five-minute run is a real
     * strategy for work somebody has been circling for a week, and a floor set
     * where a productivity blog would set it would refuse the one length that
     * gets that reader started.
     */
    public const MIN_MINUTES = 5;

    /**
     * The longest. ⚠️ NINETY, NOT 1440 — this is a stretch of attention, not a
     * working day, and a "run" of eight hours is a reader who has mistaken this
     * for the open-ended timer the product does not have yet. `duration_minutes`
     * may be a whole day because a TASK may take one; a run may not.
     */
    public const MAX_MINUTES = 90;

    /** The shortest break offered. Zero is allowed: it means "no break". */
    public const MIN_BREAK = 0;

    /** The longest. */
    public const MAX_BREAK = 60;

    /**
     * One admin's timer settings, or the defaults where they have never chosen.
     *
     * @param int $adminId
     * @return array{focus: int, break: int, log_time: bool, chosen: bool}
     */
    public function forAdmin(int $adminId): array
    {
        return self::fromRow($this->stored($adminId));
    }

    /**
     * The settings in the sync feed's shape — `SyncPage.focus_preferences` —
     * or null when the stored row could not be read.
     *
     * ⚠️ NULL IS NOT "NEVER CHOSEN". {@see forAdmin()} answers a failed read
     * with the defaults, which suits a page drawn once; a phone would store
     * them over the reader's real choice, `log_time` included, until the next
     * pull. So this one tells the two apart, and the feed sends nothing
     * rather than a guess.
     *
     * @param int $adminId
     * @return array{focus_minutes: int, break_minutes: int, log_time: bool, chosen: bool,
     *         default_focus_minutes: int, default_break_minutes: int}|null
     */
    public function wire(int $adminId): ?array
    {
        try {
            $prefs = self::fromRow($this->row($adminId));
        } catch (Throwable $e) {
            return null;
        }

        $defaults = self::defaults();

        return [
            'focus_minutes' => $prefs['focus'],
            'break_minutes' => $prefs['break'],
            'log_time' => $prefs['log_time'],
            'chosen' => $prefs['chosen'],
            'default_focus_minutes' => $defaults['focus'],
            'default_break_minutes' => $defaults['break'],
        ];
    }

    /**
     * @param object|null $row
     * @return array{focus: int, break: int, log_time: bool, chosen: bool}
     */
    private static function fromRow(?object $row): array
    {
        if ($row === null) {
            return self::defaults() + ['chosen' => false];
        }

        return [
            'focus' => self::clampFocus((int) $row->focus_minutes),
            'break' => self::clampBreak((int) $row->break_minutes),
            'log_time' => (bool) $row->log_time,
            // ⚠️ WHETHER THIS READER HAS CHOSEN, drawn on the settings tab and
            // nowhere else — the same distinction TaskGoals draws, for the same
            // reason: two people can be on 25 minutes for opposite reasons, and
            // only the one who never opened the tab wants to be told where the
            // number came from.
            'chosen' => true,
        ];
    }

    /**
     * Remember one admin's timer settings.
     *
     * ⚠️ ALL THREE, EVERY TIME. The row is the set; a partial update would have
     * to invent the rest from the defaults, quietly moving something the reader
     * had chosen. The same rule {@see TaskGoals::remember()} states.
     *
     * @param int $adminId
     * @param int $focusMinutes
     * @param int $breakMinutes
     * @param bool $logTime
     * @return bool Whether the write landed. A caller that flashes "saved"
     *         without reading this is flashing over a write that never happened.
     */
    public function remember(int $adminId, int $focusMinutes, int $breakMinutes, bool $logTime): bool
    {
        try {
            DB::table('focus_preferences')->updateOrInsert(
                ['user_id' => $adminId],
                [
                    'focus_minutes' => self::clampFocus($focusMinutes),
                    'break_minutes' => self::clampBreak($breakMinutes),
                    'log_time' => $logTime,
                    'updated_at' => now(),
                ]
            );
        } catch (Throwable $e) {
            return false;
        }

        return true;
    }

    /**
     * Forget one admin's settings, putting them back on the defaults.
     *
     * @param int $adminId
     * @return bool
     */
    public function forget(int $adminId): bool
    {
        try {
            DB::table('focus_preferences')->where('user_id', $adminId)->delete();
        } catch (Throwable $e) {
            return false;
        }

        return true;
    }

    /**
     * What the timer does for somebody who has never opened the tab.
     *
     * ⚠️ `log_time` IS FALSE HERE AND MUST STAY FALSE. See the class comment:
     * this is the value that decides whether a countdown writes into the table
     * a funder is shown, and a default of true would make that decision for
     * every instance without anybody having taken it.
     *
     * @return array{focus: int, break: int, log_time: bool}
     */
    public static function defaults(): array
    {
        return [
            'focus' => self::clampFocus((int) config('tasks.focus.minutes', 25)),
            'break' => self::clampBreak((int) config('tasks.focus.break_minutes', 5)),
            'log_time' => false,
        ];
    }

    /**
     * A run length that is a stretch of attention rather than a working day.
     *
     * ⚠️ CLAMPED ON THE WAY OUT AS WELL AS IN, because the column is an `int`
     * a console or a migration could put anything in — the rule TaskGoals
     * states about its own clamp.
     *
     * @param int $minutes
     * @return int
     */
    public static function clampFocus(int $minutes): int
    {
        return max(self::MIN_MINUTES, min(self::MAX_MINUTES, $minutes));
    }

    /**
     * @param int $minutes
     * @return int
     */
    public static function clampBreak(int $minutes): int
    {
        return max(self::MIN_BREAK, min(self::MAX_BREAK, $minutes));
    }

    /**
     * One stored row, or null where there is none to read.
     *
     * @param int $adminId
     * @return object|null
     */
    private function stored(int $adminId): ?object
    {
        try {
            return $this->row($adminId);
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * One stored row, or null where there is none — and a throw where the read
     * failed, which {@see wire()} must not mistake for "none".
     *
     * @param int $adminId
     * @return object|null
     */
    private function row(int $adminId): ?object
    {
        $row = DB::table('focus_preferences')
            ->where('user_id', $adminId)
            ->first(['focus_minutes', 'break_minutes', 'log_time']);

        return is_object($row) ? $row : null;
    }
}
