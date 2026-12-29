<?php

namespace App\Services;

use App\Models\Task;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * What one admin's new tasks start out as.
 *
 * ⚠️ THE MODEL IS {@see TaskGoals}, DELIBERATELY. Same shape of question — "how
 * has this one reader set their own composing up" — same storage posture, and
 * the same rule about failure: a default is a convenience. An instance whose
 * table has not been migrated yet, or a read that throws, answers "nobody has
 * chosen" rather than taking the quick-add box down with it.
 *
 * ⚠️ A DEFAULT IS TYPED INTO THE SENTENCE, NEVER APPLIED ON THE WIRE. The box
 * seeds itself with the words — "today !2" — so what will happen is on screen
 * before Enter is pressed and one keystroke undoes it. Applying it server-side
 * would make every create carry a date nobody could see, including the ones
 * that came from the board's own composer, the importer and the recurrence
 * spawner. {@see \App\Http\Controllers\ComposeSettingsController}
 *
 * ⚠️ NULL IS A REAL ANSWER FOR ANY OF THE THREE. "Everything I add is due
 * today, and I rank things afterwards" is one row with a day, no priority and
 * no length.
 *
 * @package App\Services
 */
class TaskComposeDefaults
{
    /**
     * The four ranks a default may name, urgent first.
     *
     * ⚠️ THE SAME LIST {@see PriorityBucket::ORDER} CARRIES, minus its last
     * entry: that one is `none`, the ABSENCE of a priority, which here is
     * `null` rather than a value. Built from the Task constants rather than
     * from that array precisely because of the difference — slicing it would
     * make this list depend on `none` staying last.
     */
    public const PRIORITIES = [
        Task::PRIORITY_URGENT,
        Task::PRIORITY_HIGH,
        Task::PRIORITY_MEDIUM,
        Task::PRIORITY_LOW,
    ];

    /** A new task starts today. */
    public const DUE_TODAY = 'today';

    /** A new task starts tomorrow. */
    public const DUE_TOMORROW = 'tomorrow';

    /**
     * The two days a default may name.
     *
     * ⚠️ TWO, AND NOT A DATE PICKER. A stored date would be yesterday's answer
     * by the morning, and every other relative word the grammar knows — "next
     * monday", "in 3 days" — is a deadline for one particular task rather than
     * a habit. These are the two TickTick offers, for the same reason.
     */
    public const DUE_CHOICES = [self::DUE_TODAY, self::DUE_TOMORROW];

    /**
     * How long a new task is, when it is given a time.
     *
     * ⚠️ THE FIRST FOUR LENGTHS THE QUICK-ADD BOX ALREADY OFFERS — the head of
     * `LENGTHS` in `ui/app/quickAdd/quickAddCalc.ts` (moved there from
     * `web/quickAdd/box.ts` in round 4b-ii, 2026-09-18) — so a default is a
     * length the length row can also show as chosen, and all four sit inside
     * the `min:5`/`max:1440` that TaskRequest validates `duration_minutes`
     * against.
     *
     * ⚠️ AND A LENGTH IS NOT A CLOCK. This is spent only where a time was given
     * and no length was said; it never dates or times a task on its own, so a
     * task filed under a day stays filed under a day.
     */
    public const DURATIONS = [15, 30, 45, 60];

    /**
     * Minutes in a day. A working window may end at exactly this and no later.
     *
     * ⚠️ THE END IS EXCLUSIVE. "My day ends at 18" is stored as 1080 and draws
     * the 17:00 row last — the same half-open convention
     * {@see DayAgenda::LATE_MINUTES} already uses (20:00 is the first FOLDED
     * minute and 19:00 is the last drawn row). A day running to midnight is
     * therefore 1440, which is not an hour anybody can name on a clock and is
     * exactly why the column holds minutes rather than an hour.
     */
    public const DAY_MINUTES = 1440;

    /**
     * One admin's defaults, or nothing where they have never chosen.
     *
     * ⚠️ `work_start` AND `work_end` ARE THE STORED ANSWER, NOT THE RESOLVED
     * ONE. Null here means "nobody has chosen", which is what the settings tab
     * needs to know; {@see window()} is what turns that pair into the two numbers
     * a screen can draw. Absent is not nought — a stored 0 is a real day
     * beginning at midnight.
     *
     * @param int $adminId
     * @return array{priority: ?string, due: ?string, duration: ?int, work_start: ?int, work_end: ?int, chosen: bool}
     */
    public function forAdmin(int $adminId): array
    {
        $row = $this->stored($adminId);

        if ($row === null) {
            return [
                'priority' => null,
                'due' => null,
                'duration' => null,
                'work_start' => null,
                'work_end' => null,
                'chosen' => false,
            ];
        }

        return [
            // ⚠️ CLAMPED ON THE WAY OUT AS WELL AS ON THE WAY IN. The column is
            // a plain string a console or an old row could put anything in, and
            // a priority the drawer cannot draw would be a chip nobody can
            // explain — the same rule TaskGoals::clamp() states.
            'priority' => self::priorityOrNull($row->default_priority),
            'due' => self::dueOrNull($row->default_due),
            // ⚠️ CLAMPED ON THE WAY OUT TOO, for the reason above it: an old
            // row or a console could hold 37, and a length nothing offers is a
            // block whose height nobody can explain or reproduce.
            //
            // ⚠️ AND `?? null` IS LOAD-BEARING, not defensive habit: on an
            // instance that has the table and not the column {@see stored()}
            // answers with the two columns everybody has, and this row has no
            // such property at all.
            'duration' => self::durationOrNull($row->default_duration_minutes ?? null),
            // ⚠️ THE PAIR IS VALIDATED AS A PAIR, on the way out as well as in.
            // Either alone says nothing — a start with no end is not a window —
            // and a stored end at or before its start is a window nothing can
            // draw, so both come back null and the reader gets the product's own
            // day rather than a grid with no rows in it. `?? null` is
            // load-bearing for the same reason it is on the line above: an
            // instance with the table and not the columns has no such property
            // at all. {@see stored()}.
            'work_start' => self::windowStartOrNull(
                $row->work_starts_minute ?? null,
                $row->work_ends_minute ?? null
            ),
            'work_end' => self::windowEndOrNull(
                $row->work_starts_minute ?? null,
                $row->work_ends_minute ?? null
            ),
            // Whether this reader has chosen, drawn on the settings tab and
            // nowhere else: "nothing" because they picked nothing and "nothing"
            // because they have never opened the tab are the same box on
            // screen and different facts to the person reading it.
            'chosen' => true,
        ];
    }

    /**
     * The window one admin's day is drawn against — theirs, or the product's.
     *
     * ⚠️ ONE PREFERENCE, TWO SURFACES, which is decision 3 of
     * dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md said in code:
     * the agenda's folds and the planner's frame both come from here, so a
     * reader who says "my day is 09–17" gets a clock that folds at nine and a
     * capacity line that says "free before 17:00". Two settings would be two
     * chances for the header to be talking about a different stretch of day
     * from the clock beneath it.
     *
     * ⚠️ PURE AND STATIC, TAKING THE TWO STORED NUMBERS RATHER THAN A READER,
     * and that is not a tidiness point. There WAS a `windowFor(int $adminId)`
     * beside this, and every caller stopped using it within a day: the three
     * controllers that need a window ALREADY read {@see forAdmin()} for the
     * composer's default length, and a second method that read the row again
     * would have been a second query per render — which
     * `AgendaComposeLengthViewTest` pins against. So the row is read once and
     * its `work_start`/`work_end` are handed here. A method whose only callers
     * were its own tests is a method that lies about how the code is wired, so
     * it is gone.
     *
     * ⚠️ ABSENT IS NOT NOUGHT. No row, no columns, or a pair that does not make
     * a window falls through to {@see DayAgenda}'s own constants — the retrofit
     * the design doc predicted, and the reason those constants were never
     * written into the schema as defaults.
     *
     * ⚠️ THE HOURS ARE DERIVED, NOT STORED. The agenda's grid is ruled in whole
     * hours, so a start is floored to its row and an end is raised to the last
     * row it touches: 08:30–17:30 draws 08:00 through 17:00. The MINUTES stay
     * exact for the planner's capacity line, which counts in minutes and can
     * honestly say "free before 17:30". The settings UI offers whole hours, so
     * in practice the two agree — but they are two questions and the answer to
     * one is not the answer to the other.
     *
     * ⚠️ AND IT NEVER THROWS, {@see forAdmin()}'s posture: what feeds it is read
     * on every render of My Tasks, the product's front door.
     *
     * @param int|null $start Minutes from midnight, or null for the default.
     *        `forAdmin()['work_start']`.
     * @param int|null $end Minutes from midnight, exclusive, or null.
     *        `forAdmin()['work_end']`.
     * @return array{start: int, end: int, firstHour: int, lastHour: int, chosen: bool}
     */
    public static function window(?int $start, ?int $end): array
    {
        $chosen = $start !== null && $end !== null && self::isWindow($start, $end);

        if (!$chosen) {
            $start = DayAgenda::DEFAULT_FIRST_HOUR * 60;
            $end = DayAgenda::LATE_MINUTES;
        }

        return [
            'start' => (int) $start,
            'end' => (int) $end,
            // Floored: a day beginning at 08:30 still draws the 08:00 row,
            // because half a row is not a thing this grid has.
            'firstHour' => intdiv((int) $start, 60),
            // Raised to the last row the window TOUCHES, and `- 1` because the
            // end is exclusive: 20:00 is the first folded minute, so 19:00 is
            // the last drawn row. Floored at the first hour so a one-minute
            // window is still one row rather than none.
            'lastHour' => max(intdiv((int) $start, 60), intdiv(((int) $end) - 1, 60)),
            'chosen' => $chosen,
        ];
    }

    /**
     * A stored window start worth keeping, or null.
     *
     * @param mixed $start
     * @param mixed $end
     * @return int|null
     */
    public static function windowStartOrNull($start, $end): ?int
    {
        return self::windowPairOrNull($start, $end)[0] ?? null;
    }

    /**
     * A stored window end worth keeping, or null.
     *
     * @param mixed $start
     * @param mixed $end
     * @return int|null
     */
    public static function windowEndOrNull($start, $end): ?int
    {
        return self::windowPairOrNull($start, $end)[1] ?? null;
    }

    /**
     * The pair, when it is one.
     *
     * ⚠️ NUMERIC RATHER THAN `is_int`, {@see durationOrNull()}'s own rule: the
     * column comes back as a string on some drivers and the form posts one
     * either way, so a strict integer test would drop every window the moment
     * it was read back.
     *
     * @param mixed $start
     * @param mixed $end
     * @return array{0: int, 1: int}|array{}
     */
    private static function windowPairOrNull($start, $end): array
    {
        if (!is_numeric($start) || !is_numeric($end)) {
            return [];
        }

        $from = (int) $start;
        $until = (int) $end;

        return self::isWindow($from, $until) ? [$from, $until] : [];
    }

    /**
     * Whether two minute figures describe a day anybody could be drawn.
     *
     * @param int $start
     * @param int $end
     * @return bool
     */
    private static function isWindow(int $start, int $end): bool
    {
        return $start >= 0
            && $end > $start
            && $end <= self::DAY_MINUTES;
    }

    /**
     * Remember one admin's defaults.
     *
     * ⚠️ ALL THREE ANSWERS, EVERY TIME, for the reason {@see TaskGoals::remember()}
     * gives: the row is the whole set, and a partial update would have to
     * invent whatever it was not given. Which is why none of the three carries
     * a default here — a caller that only knew about two of them would quietly
     * forget the third on every save.
     *
     * @param int $adminId
     * @param string|null $priority A `tasks.priority` value, or null for none.
     * @param string|null $due One of self::DUE_CHOICES, or null for none.
     * @param int|null $duration One of self::DURATIONS, or null for none.
     * @param int|null $workStart Minutes from midnight the reader's day begins,
     *        or null for the product's own. ⚠️ NO DEFAULT ON THIS PARAMETER OR
     *        THE ONE BELOW, deliberately — see the note above about a caller
     *        that only knew about some of the answers quietly forgetting the
     *        rest.
     * @param int|null $workEnd Minutes it ends, exclusive, or null.
     * @return bool Whether the write landed. A caller that flashes "saved"
     *         without reading this is flashing over a write that never happened.
     */
    public function remember(
        int $adminId,
        ?string $priority,
        ?string $due,
        ?int $duration,
        ?int $workStart,
        ?int $workEnd
    ): bool {
        // ⚠️ THE PAIR IS NORMALISED BEFORE THE WRITE, so a half-window never
        // reaches the table: either both columns hold a real window or both
        // hold null. A stored start with no end is a state nothing can draw and
        // every reader afterwards would have to guess at.
        $window = self::windowPairOrNull($workStart, $workEnd);

        $always = [
            'default_priority' => self::priorityOrNull($priority),
            'default_due' => self::dueOrNull($due),
            'default_duration_minutes' => self::durationOrNull($duration),
            'updated_at' => now(),
        ];

        // ⚠️ TWO WRITES AND THE SECOND IS THE POINT, the ladder {@see stored()}
        // climbs on the way in. An instance whose deploy ran the code and not
        // the migration has the table and not these two columns, and a single
        // five-column write there fails — so the reader would be told their
        // priority and their day-default could not be saved, over a pair of
        // columns they may not even have touched. The window is the only answer
        // the missing columns can cost them.
        if ($this->write($adminId, $always + [
            'work_starts_minute' => $window[0] ?? null,
            'work_ends_minute' => $window[1] ?? null,
        ])) {
            return true;
        }

        return $this->write($adminId, $always);
    }

    /**
     * One `updateOrInsert`, saying whether it landed.
     *
     * @param int $adminId
     * @param array<string, mixed> $values
     * @return bool
     */
    private function write(int $adminId, array $values): bool
    {
        try {
            DB::table('compose_preferences')->updateOrInsert(['user_id' => $adminId], $values);
        } catch (Throwable $e) {
            return false;
        }

        return true;
    }

    /**
     * Forget one admin's defaults, putting their box back to empty.
     *
     * @param int $adminId
     * @return bool
     */
    public function forget(int $adminId): bool
    {
        try {
            DB::table('compose_preferences')->where('user_id', $adminId)->delete();
        } catch (Throwable $e) {
            return false;
        }

        return true;
    }

    /**
     * A stored priority the product can actually draw, or null.
     *
     * @param mixed $value
     * @return string|null
     */
    public static function priorityOrNull($value): ?string
    {
        return is_string($value) && in_array($value, self::PRIORITIES, true) ? $value : null;
    }

    /**
     * One of the two days, or null.
     *
     * @param mixed $value
     * @return string|null
     */
    public static function dueOrNull($value): ?string
    {
        return is_string($value) && in_array($value, self::DUE_CHOICES, true) ? $value : null;
    }

    /**
     * One of the four lengths, or null.
     *
     * ⚠️ NUMERIC, NOT `is_int`. The column comes back as a string on some
     * drivers and the form posts one either way, so a strict integer test here
     * would drop every default the moment it was read back.
     *
     * @param mixed $value
     * @return int|null
     */
    public static function durationOrNull($value): ?int
    {
        if (!is_numeric($value)) {
            return null;
        }

        $minutes = (int) $value;

        return in_array($minutes, self::DURATIONS, true) ? $minutes : null;
    }

    /**
     * One stored row, or null where there is none to read.
     *
     * ⚠️ A LADDER, AND EVERY RUNG BUT THE LAST IS THE POINT. An instance whose
     * deploy ran the code but not the migration — `artisan migrate` aborting
     * part-way is the documented way that happens — has the TABLE and not the
     * newest COLUMNS, and a single select naming all of them throws and takes
     * the day and the rank down with it: every reader's quick-add box would
     * open empty and their settings tab would say they had never chosen. Each
     * rung costs the reader only the answers that rung's columns carry.
     *
     * ⚠️ ONLY ON A THROW, never on an empty answer. A reader with no row is not
     * an error and must not pay for a second query on every read.
     *
     * @param int $adminId
     * @return object|null
     */
    private function stored(int $adminId): ?object
    {
        // Newest first: the working window (wave 2), then the length, then the
        // two columns every instance has had since the table was created.
        $ladder = [
            ['default_priority', 'default_due', 'default_duration_minutes', 'work_starts_minute', 'work_ends_minute'],
            ['default_priority', 'default_due', 'default_duration_minutes'],
            ['default_priority', 'default_due'],
        ];

        foreach ($ladder as $columns) {
            try {
                return $this->rowFor($adminId, $columns);
            } catch (Throwable $e) {
                // Fall through to the columns an older instance has.
            }
        }

        return null;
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
        $row = DB::table('compose_preferences')
            ->where('user_id', $adminId)
            ->first($columns);

        return is_object($row) ? $row : null;
    }
}
