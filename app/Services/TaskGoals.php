<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * What one admin is aiming to finish, per day and per week.
 *
 * ⚠️ THE MODEL IS {@see HomeCardPreference}, DELIBERATELY. Same shape of
 * question — "how has this one reader set their own screen up" — same storage
 * posture, and the same rule about failure: an arrangement, or a goal, is a
 * convenience. An instance whose table has not been migrated yet, or a write
 * that loses a race, falls back to the instance default rather than taking a
 * page down.
 *
 * ⚠️ NO ROW MEANS "NOBODY HAS CHOSEN", NOT "ZERO". The absence of a row falls
 * through to `config('tasks.goals')`, which is why the column carries no
 * default of its own — a default written into the schema would freeze today's
 * config into every row ever inserted, and raising the instance default later
 * would move nobody.
 *
 * ⚠️ AND A GOAL IS NEVER ZERO OR NEGATIVE. Zero would make every day a day the
 * goal was met, so every streak would run as far back as the product does and
 * every badge would be earned on the first load — the numbers would still be
 * true and would mean nothing. {@see clamp()} is the one place that is
 * enforced, and it is enforced on the way OUT as well as on the way in, because
 * the column is an `int` a console or a migration could put anything in.
 *
 * ⚠️ THE ROW ALSO CARRIES TWO ANSWERS THAT ARE NOT NUMBERS. `off` is the reader
 * asking not to be measured at all — no target, no streak, no badge, while
 * everything that is a plain record of what they did stays. `grace` is the
 * opposite answer to the same pressure: keep the streak, and let this many days
 * in any seven be blank. Both default to what the product did before they
 * existed.
 *
 * ⚠️ AND `off` DOES NOT ERASE THE NUMBERS. A reader who turns goals off keeps
 * whatever they had chosen, so turning them back on a month later restores
 * their own target rather than the instance's. Which is why the switch is a
 * column beside the numbers and not a null written over them.
 *
 * @package App\Services
 */
class TaskGoals
{
    /** The floor for either goal. See the class comment. */
    public const MIN = 1;

    /**
     * The most blank days a week a streak may be told to forgive.
     *
     * ⚠️ THREE, WHICH IS FOUR WORKING DAYS — a real part-time week, and the
     * case the setting exists for. Four would mean a run that survives being
     * met three days in seven, at which point "streak" is measuring almost
     * nothing and the reader is being congratulated by a number that cannot go
     * down. {@see TaskStreak::GRACE_WINDOW} defends its own loop at six; this
     * is the smaller, reader-facing ceiling, and it is the bound the settings
     * form offers and the request validates.
     */
    public const MAX_GRACE = 3;

    /**
     * One admin's goals, or the instance's if they have never chosen.
     *
     * @param int $adminId
     * @return array{daily: int, weekly: int, off: bool, grace: int, chosen: bool}
     */
    public function forAdmin(int $adminId): array
    {
        $row = $this->stored($adminId);

        if ($row === null) {
            $defaults = self::defaults();

            return [
                'daily' => $defaults['daily'],
                'weekly' => $defaults['weekly'],
                'off' => false,
                'grace' => 0,
                'chosen' => false,
            ];
        }

        return [
            'daily' => self::clamp((int) $row->daily_goal, self::maxDaily()),
            'weekly' => self::clamp((int) $row->weekly_goal, self::maxWeekly()),
            // ⚠️ `?? false` AND `?? 0` ARE LOAD-BEARING, not defensive habit.
            // On an instance that has the table and not the columns — a deploy
            // whose migrate aborted part-way is the documented way that happens
            // — {@see stored()} answers with the two columns everybody has, and
            // this row has no such property at all. The fallback is what the
            // product did before either existed.
            'off' => (bool) ($row->goals_off ?? false),
            'grace' => self::clampGrace($row->grace_days ?? 0),
            // ⚠️ WHETHER THIS READER HAS CHOSEN, drawn on the settings tab and
            // nowhere else. Two people can be measured against 5 a day for
            // opposite reasons — one picked it, one has never opened the tab —
            // and only the second wants to be told the number came from
            // somewhere else.
            'chosen' => true,
        ];
    }

    /**
     * Remember one admin's goals, and how they want to be measured against them.
     *
     * ⚠️ ALL FOUR ANSWERS, EVERY TIME. There is no "set the daily one" write:
     * the row is the whole set, and a partial update would have to invent the
     * rest from the config default, quietly moving a number the reader had
     * chosen. Which is also why none of the four carries a default here — a
     * caller that only knew about three would forget the fourth on every save.
     *
     * ⚠️ THE NUMBERS ARE STORED EVEN WHEN `$off` IS TRUE. Turning goals off is
     * asking not to be measured, not asking to be forgotten: the target has to
     * still be there when they turn it back on. `forget()` is the act that
     * clears it, and it has its own route for exactly that reason.
     *
     * @param int $adminId
     * @param int $daily
     * @param int $weekly
     * @param bool $off Whether to draw no target, streak or badge at all.
     * @param int $grace Blank days in any seven a daily streak may survive.
     * @return bool Whether the write landed. A caller that flashes "saved"
     *         without reading this is flashing over a write that never happened.
     */
    public function remember(int $adminId, int $daily, int $weekly, bool $off, int $grace): bool
    {
        try {
            DB::table('goal_preferences')->updateOrInsert(
                ['user_id' => $adminId],
                [
                    'daily_goal' => self::clamp($daily, self::maxDaily()),
                    'weekly_goal' => self::clamp($weekly, self::maxWeekly()),
                    'goals_off' => $off,
                    'grace_days' => self::clampGrace($grace),
                    'updated_at' => now(),
                ]
            );
        } catch (Throwable $e) {
            return false;
        }

        return true;
    }

    /**
     * Forget one admin's goals, putting them back on the instance default.
     *
     * @param int $adminId
     * @return bool
     */
    public function forget(int $adminId): bool
    {
        try {
            DB::table('goal_preferences')->where('user_id', $adminId)->delete();
        } catch (Throwable $e) {
            return false;
        }

        return true;
    }

    /**
     * The instance's own goals, for somebody who has never chosen.
     *
     * @return array{daily: int, weekly: int}
     */
    public static function defaults(): array
    {
        return [
            'daily' => self::clamp((int) config('tasks.goals.daily', 5), self::maxDaily()),
            'weekly' => self::clamp((int) config('tasks.goals.weekly', 25), self::maxWeekly()),
        ];
    }

    /**
     * The ceiling the settings form offers and its request validates.
     *
     * @return int
     */
    public static function maxDaily(): int
    {
        return max(self::MIN, (int) config('tasks.goals.max_daily', 100));
    }

    /**
     * @return int
     */
    public static function maxWeekly(): int
    {
        return max(self::MIN, (int) config('tasks.goals.max_weekly', 500));
    }

    /**
     * A number of tasks into a goal that can actually be missed.
     *
     * @param int $value
     * @param int $max
     * @return int
     */
    public static function clamp(int $value, int $max): int
    {
        return max(self::MIN, min($max, $value));
    }

    /**
     * An allowance of blank days the streak can actually honour.
     *
     * ⚠️ NUMERIC, NOT `is_int`, for the reason {@see TaskComposeDefaults::durationOrNull()}
     * gives: the column comes back as a string on some drivers and the form
     * posts one either way, so a strict integer test would drop every
     * allowance the moment it was read back.
     *
     * ⚠️ AND NOUGHT IS A REAL ANSWER HERE, unlike a goal. "No blank days" is
     * what the product did before this existed and is what most readers want, so
     * the floor is nought rather than {@see MIN}.
     *
     * @param mixed $value
     * @return int
     */
    public static function clampGrace($value): int
    {
        if (!is_numeric($value)) {
            return 0;
        }

        return max(0, min(self::MAX_GRACE, (int) $value));
    }

    /**
     * One stored row, or null where there is none to read.
     *
     * ⚠️ TWO READS, AND THE SECOND IS THE POINT — the shape
     * {@see TaskComposeDefaults::stored()} states at length. An instance whose
     * deploy ran the code but not the migration has the TABLE and not the two
     * new COLUMNS, and a single four-column select there throws and takes the
     * goals down with it: every reader's target would vanish and their settings
     * tab would say they had never chosen. The switch and the allowance are the
     * only answers the missing columns can cost them.
     *
     * ⚠️ ONLY ON A THROW, never on an empty answer. A reader with no row is not
     * an error and must not pay for a second query on every read.
     *
     * @param int $adminId
     * @return object|null
     */
    private function stored(int $adminId): ?object
    {
        try {
            return $this->rowFor($adminId, ['daily_goal', 'weekly_goal', 'goals_off', 'grace_days']);
        } catch (Throwable $e) {
            // Fall through to the columns every instance has.
        }

        try {
            return $this->rowFor($adminId, ['daily_goal', 'weekly_goal']);
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * One row, read with exactly the columns named.
     *
     * ⚠️ IT DOES NOT CATCH, deliberately: {@see stored()} tells a missing column
     * from an empty table by the throw, and a helper that swallowed it would
     * make the two indistinguishable again.
     *
     * @param int $adminId
     * @param array<int, string> $columns
     * @return object|null
     */
    private function rowFor(int $adminId, array $columns): ?object
    {
        $row = DB::table('goal_preferences')
            ->where('user_id', $adminId)
            ->first($columns);

        return is_object($row) ? $row : null;
    }
}
