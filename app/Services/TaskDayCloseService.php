<?php

namespace App\Services;

use App\Models\DayClose;
use App\Models\Task;
use App\Support\Formatter;
use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use Throwable;

/**
 * "Close the day" — the shutdown ritual's ledger, and its only reader and
 * writer.
 *
 * See dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md, phase S1.
 * One row per (admin, day) says the day was closed and when; the drawer that
 * settles what happened to each piece is phase S2 and lives elsewhere. Nothing
 * here decides anything about a task.
 *
 * ⚠️ A ROW IS A FACT, NEVER A LOCK. Closing changes no task, no block and no
 * due date, and every verb in the drawer works before and after it — which is
 * why there is no re-open and no `closed` boolean anywhere. The row's whole
 * meaning is "this day was closed at 19:42".
 *
 * ⚠️ PERSONAL, ALWAYS — {@see TaskTimeBlockService}'s access model, verbatim.
 * Every read and write below is `WHERE user_id = ?`, so this table adds
 * nothing to the product's cross-admin leak surface. There is no id to guess at
 * either: a caller names a day, never a row.
 *
 * ⚠️ CLOSING IS IDEMPOTENT PER DAY, AND `closed_at` IS WRITTEN ONCE. A second
 * close the same day updates the note and nothing else — the proposal is
 * explicit about it, and the streak is counted from days that have a row rather
 * than from how often somebody pressed the button.
 *
 * ⚠️ YOUNG-TABLE GUARDS ON READ PATHS ONLY, and `use Throwable` at the top of
 * this file is what makes them fire — a bare `catch (Throwable)` inside a
 * namespace catches `App\Services\Throwable`, which is nothing and has
 * shipped in this product before. A deploy checks out code before it migrates,
 * so a planner rendered in that window draws itself untouched: no close, no
 * streak, no 500. {@see close()} keeps no such guard and must not — a close
 * that pretended to have saved would cost the reader the evening it recorded.
 *
 * ⚠️ NO `whereDate()` / `DATE()`, the blocks-family rule. `day` is a plain
 * `Y-m-d` string in the database, so every comparison here is a string
 * comparison against the raw column — which is also why `Y-m-d` ordering being
 * lexicographic is load-bearing rather than incidental. A cast function over
 * the column diverges between MySQL and the SQLite the suite runs on, and the
 * divergence shows up as a red test against green production.
 *
 * @package App\Services
 */
class TaskDayCloseService
{
    /**
     * The longest note this table will keep, in characters.
     *
     * ⚠️ FIVE HUNDRED, AND IT TRUNCATES RATHER THAN REFUSES — a deliberate
     * departure from the family's "validation refuses, it never rewrites"
     * posture, which is right for a duration somebody typed wrong and wrong for
     * prose. This is one line of reflection at the end of a working day; losing
     * the close itself because the sentence ran long would be the worst trade
     * in the feature. The column is `text` and could hold a hundred times this,
     * so the cap is about what the drawer draws, not about what MySQL accepts.
     */
    public const NOTE_MAX = 500;

    /**
     * How many closed days {@see streakOf()} reads to count a run.
     *
     * ⚠️ A BOUND ON ONE QUERY, NOT A POLICY. The streak is walked in PHP over
     * one descending read rather than asked a day at a time, so this is what
     * stops a hot read growing with the age of the account. A run longer than
     * this reads as this — 400 consecutive closed days is over a year of never
     * missing one, and a badge that says 400 instead of 401 is not a failure
     * anybody can see.
     */
    public const STREAK_WINDOW = 400;

    /**
     * The longest top priority, in characters: the week's intention title,
     * because it is the same kind of sentence (the column is `varchar(160)`).
     */
    public const PRIORITY_MAX = TaskWeekCloseService::TITLE_MAX;

    // ------------------------------------------------------------- writes

    /**
     * Close a day, or edit the note on a day already closed.
     *
     * ⚠️ THE FIRST CLOSE WRITES `closed_at` AND NOTHING LATER MOVES IT. A
     * re-close the same day is the reader coming back to their own sentence,
     * not a second act to record.
     *
     * ⚠️ A NULL OR BLANK NOTE CLEARS THE OLD ONE, deliberately. The drawer's
     * textarea IS the note, so an emptied box means "no note" — treating blank
     * as "leave what was there" would give the reader a sentence they cannot
     * delete.
     *
     * ⚠️ NO YOUNG-TABLE GUARD, unlike every read below. A close that swallowed
     * its own failure would draw a streak on an evening it never recorded; on
     * an instance whose migration has not landed this throws, and the
     * controller's 422 is the honest answer.
     *
     * @param int $adminId The owner — always the actor; there is no way to
     *        close somebody else's day.
     * @param string $day `Y-m-d`. Refused in any other shape.
     * @param string|null $note The reader's own line; trimmed, capped at
     *        {@see NOTE_MAX} characters, and null when it is blank.
     * @return array{id: int, user_id: int, day: string, note: string|null, closed_at: string}
     *         The row's facts — see {@see facts()} for the shape every caller
     *         gets.
     * @throws InvalidArgumentException When `$day` is not a real `Y-m-d` date.
     * @throws QueryException When the write failed for a reason that is not
     *         "somebody else's press got here first" — including the table not
     *         being there yet. See the catch below for why that must travel.
     */
    public function close(int $adminId, string $day, ?string $note): array
    {
        $day = $this->assertDay($day);
        $note = $this->normaliseNote($note);

        $existing = $this->rowFor($adminId, $day);

        if ($existing !== null) {
            return $this->facts($this->rememberNote($existing, $note));
        }

        try {
            $row = new DayClose([
                'user_id' => $adminId,
                'day' => $day,
                'note' => $note,
                // ⚠️ THE ORG CLOCK, DELIBERATELY, and not the reader's. This
                // records WHEN a thing happened, and two people's closes have
                // to be comparable — stamping each in its own timezone would
                // make a list of them unorderable. HostClock is for the
                // questions that are relative to a reader; "what time is it
                // where the server is" is not one of them.
                'closed_at' => Carbon::now()->format('Y-m-d H:i:s'),
            ]);

            $row->save();

            return $this->facts($row);
        } catch (QueryException $e) {
            // ⚠️ THE UNIQUE DOING ITS JOB — IF IT REALLY IS. Two presses of one
            // button is the whole of what this catch is for, and the row that
            // is there is the row that was wanted, so the note lands on it and
            // its `closed_at` is left alone. Anything else — a column that has
            // not landed, a deadlock, a connection that dropped — is a genuine
            // failure and must travel, exactly as
            // {@see TaskTimeBlockRecurrenceService::placeOccurrence()} decided:
            // the re-read is what tells the two apart, and believing the
            // exception class alone would report a close that never happened.
            $again = $this->rowFor($adminId, $day);

            if ($again === null) {
                throw $e;
            }

            return $this->facts($this->rememberNote($again, $note));
        }
    }

    /**
     * Set, change or clear the reader's top priority for one day.
     *
     * ⚠️ A NULL OR BLANK TITLE DELETES THE ROW, link included: no row is ever
     * blank. Otherwise one upsert on `(user_id, day)`. The task is never
     * checked here; every caller does that for its own transport.
     *
     * @param int $adminId The owner, always the actor.
     * @param string $day `Y-m-d`.
     * @param string|null $title Trimmed and cut to {@see PRIORITY_MAX}.
     * @param int|null $taskId A soft pointer, no foreign key.
     * @return array{title: string, task_id: int|null}|null What is stored now.
     * @throws InvalidArgumentException When `$day` is not a real `Y-m-d` date.
     */
    public function putPriority(int $adminId, string $day, ?string $title, ?int $taskId): ?array
    {
        $day = $this->assertDay($day);
        $title = $title === null ? '' : rtrim(mb_substr(trim($title), 0, self::PRIORITY_MAX));

        // access-checked: `WHERE user_id = ?` — see the class docblock.
        if ($title === '') {
            DB::table('day_priorities')->where('user_id', $adminId)->where('day', $day)->delete();

            return null;
        }

        $now = Carbon::now()->format('Y-m-d H:i:s');

        DB::table('day_priorities')->upsert(
            [['user_id' => $adminId, 'day' => $day, 'title' => $title, 'task_id' => $taskId,
                'created_at' => $now, 'updated_at' => $now]],
            ['user_id', 'day'],
            ['title', 'task_id', 'updated_at']
        );

        return ['title' => $title, 'task_id' => $taskId];
    }

    // -------------------------------------------------------------- reads

    /**
     * What this admin's close for a day says, or null if the day is open.
     *
     * @param int $adminId
     * @param string $day `Y-m-d`.
     * @return array{id: int, user_id: int, day: string, note: string|null, closed_at: string}|null
     *         Null when the day is not closed — and also when the table is not
     *         there yet, which is the young-table posture the class docblock
     *         states: a planner rendered mid-deploy draws itself untouched.
     */
    public function closeOf(int $adminId, string $day): ?array
    {
        try {
            // access-checked: `WHERE user_id = ?` like every read of this
            // table — see the class docblock.
            $row = $this->rowFor($adminId, $this->assertDay($day));

            return $row === null ? null : $this->facts($row);
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * The reader's top priority for a day, or null.
     *
     * @return array{title: string, task_id: int|null}|null Null also when the
     *         table is not there yet (the young-table posture above).
     */
    public function priorityOf(int $adminId, string $day): ?array
    {
        try {
            // access-checked: `WHERE user_id = ?` — see the class docblock.
            $row = DB::table('day_priorities')->where('user_id', $adminId)
                ->where('day', $this->assertDay($day))->first(['title', 'task_id']);

            return $row === null ? null
                : ['title' => (string) $row->title, 'task_id' => $row->task_id === null ? null : (int) $row->task_id];
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * The device feed's window: every row from two days before `$today`.
     *
     * ⚠️ TWO DAYS, BECAUSE ZONES SPAN 26 HOURS: a device's own today can be two
     * days either side of the account's, and a narrower window would drop a far
     * west device's own row on every pull. The caller names the day; this class
     * has no clock. A task the reader cannot see goes as `task_id: null,
     * tenant_id: null`, and the sentence still goes.
     *
     * @return array<int, array{day: string, title: string, task_id: int|null, tenant_id: int|null}>
     */
    public function priorityWire(int $adminId, string $today): array
    {
        $from = $this->dayBefore($this->dayBefore($this->assertDay($today)));
        $tasks = Task::visibleTo($adminId)->select(['tasks.id', 'tasks.tenant_id']);

        // access-checked: `WHERE user_id = ?` — see the class docblock.
        return DB::table('day_priorities as dp')
            ->leftJoinSub($tasks, 't', 't.id', '=', 'dp.task_id')
            ->where('dp.user_id', $adminId)
            ->where('dp.day', '>=', $from)
            ->orderBy('dp.day')
            ->get(['dp.day', 'dp.title', 't.id as task_id', 't.tenant_id'])
            ->map(static fn (object $row): array => [
                'day' => substr((string) $row->day, 0, 10),
                'title' => (string) $row->title,
                'task_id' => $row->task_id === null ? null : (int) $row->task_id,
                'tenant_id' => $row->tenant_id === null ? null : (int) $row->tenant_id,
            ])->values()->all();
    }

    /**
     * Whether this day is one the reader could still close.
     *
     * ⚠️ NOT `closeOf() === null`, AND THE DIFFERENCE IS THE WHOLE REASON THIS
     * EXISTS. {@see closeOf()} answers null for two different worlds — "the day
     * is open" and "this instance has no ledger yet" — which is exactly right
     * for a drawer that draws nothing either way, and exactly wrong for the two
     * nudges of phase S3. A dot on the Close-the-day button, or a line on the
     * home card, drawn on an instance whose migration has not landed would be
     * pointing at a button whose every press is a 422. So a young table answers
     * FALSE here: no ledger, no nudge.
     *
     * ⚠️ AND A BAD DATE IS FALSE TOO, not an exception. Both callers are drawing
     * furniture on a page whose subject is something else; neither is a place to
     * fail over a day string, and both derive theirs from the clock anyway.
     *
     * @param int $adminId
     * @param string $day `Y-m-d`.
     * @return bool True only when the table is there, the date is real, and this
     *         admin has no row for it.
     */
    public function isUnclosed(int $adminId, string $day): bool
    {
        try {
            // access-checked: `WHERE user_id = ?` like every read of this
            // table — see the class docblock.
            return $this->rowFor($adminId, $this->assertDay($day)) === null;
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * Which days of a stretch this admin has closed.
     *
     * The WEEK's reckoning — phase W2 of
     * dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md, "which of
     * the week's days were closed" — and it exists so that question costs ONE
     * query rather than seven calls to {@see closeOf()}. The week's drawer
     * draws a tick per day and never needs a note or an hour, so this hands
     * back the days and nothing else.
     *
     * ⚠️ IT ANSWERS A SET, NOT A LIST OF ROWS. The caller asks "was Wednesday
     * closed", which is `isset()` on the answer; handing back rows would invite
     * a second shape of the same fact beside {@see facts()}.
     *
     * ⚠️ GUARDED, LIKE EVERY READ IN THIS CLASS, and it degrades to a TRUE
     * answer: with no ledger no day is closed, which is exactly what an
     * instance in a deploy's code-before-migrate window should draw. The write
     * paths keep no such guard, and must not.
     *
     * ⚠️ NO `whereDate()`, AND THE KEYS ARE `Y-m-d` STRINGS. `day` carries a
     * cast, so the model hands back Carbons; the caller compares against the
     * `Y-m-d` keys {@see \App\Services\PlannerWeek::daysOf()} answers
     * with.
     *
     * @param int $adminId
     * @param string $fromYmd `Y-m-d`, inclusive.
     * @param string $toYmd `Y-m-d`, inclusive.
     * @return array<string, bool> `Y-m-d` => true, for the closed days only. An
     *         open day is ABSENT rather than false — the caller draws the seven
     *         days it already knows about.
     */
    public function closedDaysBetween(int $adminId, string $fromYmd, string $toYmd): array
    {
        try {
            // access-checked: `WHERE user_id = ?` like every read of this
            // table — see the class docblock. Nothing but the day comes back:
            // no note, no hour.
            return DayClose::query()
                ->where('user_id', $adminId)
                ->whereBetween('day', [$fromYmd, $toYmd])
                ->pluck('day')
                ->mapWithKeys(static fn ($value): array => [
                    ($value instanceof DateTimeInterface ? $value->format('Y-m-d') : (string) $value) => true,
                ])
                ->all();
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * How many days in a row this admin has closed, ending today or yesterday.
     *
     * ⚠️ YESTERDAY COUNTS, AND THAT IS THE WHOLE REASON THIS TAKES `$today`
     * RATHER THAN ASKING THE CLOCK. The number is read in the drawer's head at
     * the moment somebody is deciding whether to close today; a run that read
     * zero until they pressed the button would be telling them their streak was
     * over in order to persuade them it was not. So a run ending yesterday is
     * still a run. A run that ended the day before yesterday is over.
     *
     * ⚠️ WEEKENDS GET NO FREE PASS, per the proposal: a Saturday counts only if
     * it was closed. The ritual IS the streak, and a rule that skipped days
     * would need to know each reader's working week — which nothing here does.
     *
     * ⚠️ ONE QUERY AND A WALK IN PHP, never a query per day. The read is the
     * last {@see STREAK_WINDOW} closed days on or before `$today`, descending,
     * and the consecutiveness is decided by string equality against a date
     * stepped back a day at a time.
     *
     * @param int $adminId
     * @param string $today `Y-m-d`. Passed in rather than read here, because a
     *        run is a question about the calendar and not about now —
     *        {@see PlannerWeek}'s rule, and what lets a year-long streak be
     *        tested without waiting a year. {@see close()} is the one method in
     *        this class that reads a clock, and only to stamp `closed_at`.
     * @return int Zero when there is no run ending today or yesterday — and
     *         zero when the table is not there yet, or `$today` is not a real
     *         date. A badge is never worth a 500.
     */
    public function streakOf(int $adminId, string $today): int
    {
        try {
            $today = $this->assertDay($today);

            // access-checked: `WHERE user_id = ?` like every read of this
            // table — see the class docblock.
            $days = DayClose::query()
                ->where('user_id', $adminId)
                // A plain string comparison against the raw column, never
                // `whereDate()` — the blocks-family rule. A day above today
                // cannot be part of a run ending at it.
                ->where('day', '<=', $today)
                ->orderByDesc('day')
                ->limit(self::STREAK_WINDOW)
                ->pluck('day')
                // `day` carries a cast, so `pluck()` hands back Carbon
                // instances; the walk below is string work and wants the days
                // it stored.
                ->map(static fn ($value): string => $value instanceof DateTimeInterface
                    ? $value->format('Y-m-d')
                    : (string) $value)
                ->all();

            if ($days === []) {
                return 0;
            }

            $expected = $days[0];

            // The run has to reach today or yesterday to still be a run.
            if ($expected !== $today && $expected !== $this->dayBefore($today)) {
                return 0;
            }

            $streak = 1;

            foreach (array_slice($days, 1) as $day) {
                $expected = $this->dayBefore($expected);

                if ($day !== $expected) {
                    break;
                }

                $streak++;
            }

            return $streak;
        } catch (Throwable $e) {
            return 0;
        }
    }

    /**
     * The run ending now and the longest run there has ever been.
     *
     * Phase S3's Stats figures, and the ONE read behind both of them.
     *
     * ⚠️ IT DOES NOT DUPLICATE {@see streakOf()}'S ARITHMETIC AND IT DOES NOT
     * REPLACE IT. The walk is {@see TaskStreak::measure()}, the product's single
     * streak implementation — the same class the daily and weekly runs are
     * measured with, handed a bucket map of `Y-m-d => 1`, a goal of one and a
     * step of one day. Its `current` obeys the identical rule `streakOf()`
     * states at length (an unclosed TODAY is skipped once, so a run ending
     * yesterday is still a run), and `TaskDayCloseServiceTest` pins the two
     * answers against each other so they cannot drift.
     *
     * ⚠️ WHY BOTH METHODS THEN: they are hot and cold paths with different
     * bounds. `streakOf()` is read on every planner head and every drawer open,
     * and takes {@see STREAK_WINDOW} rows for it. This one is read once per
     * Stats or Home render and reads the WHOLE history unbounded, because
     * "longest ever" is a question about all of it — {@see TaskStatsReport::dailyCounts()}
     * makes the same argument for the same reason, and one row per CLOSED day
     * puts a decade under four thousand rows.
     *
     * ⚠️ ONE QUERY FOR TWO NUMBERS. The Stats page wants the current run for its
     * tile and the longest for the badge family; asking twice would be two reads
     * of one table for two halves of one answer.
     *
     * @param int $adminId
     * @param string $today `Y-m-d`. Passed in for {@see streakOf()}'s reason: a
     *        run is a question about the calendar, not about now.
     * @return array{current: int, longest: int} Both nought when the table is
     *         not there yet, or `$today` is not a real date. A badge is never
     *         worth a 500 — and this one is read on the front page too.
     */
    public function runsOf(int $adminId, string $today): array
    {
        try {
            $today = $this->assertDay($today);

            // access-checked: `WHERE user_id = ?` like every read of this
            // table — see the class docblock.
            $closed = DayClose::query()
                ->where('user_id', $adminId)
                // ⚠️ NOTHING ABOVE TODAY, {@see streakOf()}'s own clause — and
                // here it is doing a second job. A day above today cannot be
                // part of the history either way, but `day` is what the caller
                // POSTed: the drawer only ever sends today, and the endpoint
                // deliberately does not narrow it further, so a hand-made
                // request can put a row in 2999. Without this,
                // {@see TaskStreak::longestRun()} would walk day by day from
                // the reader's first close to that one, on a page Home renders.
                // A plain string comparison, never `whereDate()`.
                ->where('day', '<=', $today)
                ->orderBy('day')
                ->pluck('day')
                // `day` carries a cast, so `pluck()` hands back Carbon
                // instances; TaskStreak buckets by `Y-m-d` string.
                ->mapWithKeys(static fn ($value): array => [
                    ($value instanceof DateTimeInterface ? $value->format('Y-m-d') : (string) $value) => 1,
                ])
                ->all();

            $run = TaskStreak::measure(
                $closed,
                // One close makes a day closed. There is no target here and
                // nothing to be short of — the bucket either has its row or it
                // does not.
                1,
                $today,
                TaskStreak::STEP_DAY
                // ⚠️ NO GRACE, EVER. The daily goal streak may forgive days a
                // reader who works four days a week has bought themselves; the
                // ritual is the streak, weekends included, which is the
                // proposal's own rule and {@see streakOf()}'s.
            );

            return ['current' => $run['current'], 'longest' => $run['longest']];
        } catch (Throwable $e) {
            return ['current' => 0, 'longest' => 0];
        }
    }

    // ------------------------------------------------------------ internals

    /**
     * This admin's row for one day, or null.
     *
     * ⚠️ `protected`, NOT `private`, AND ONLY SO THE RACE HAS A WAY IN —
     * {@see TaskTimeBlockRecurrenceService::projectedDates()}'s reason,
     * verbatim. {@see close()}'s `QueryException` branch is reachable through
     * the public surface only by two presses landing between this look and the
     * insert, which no test can arrange; a branch nothing can enter is a branch
     * nobody notices rotting. The test file overrides this to answer null once.
     *
     * @param int $adminId
     * @param string $day `Y-m-d`, already asserted.
     * @return DayClose|null
     */
    protected function rowFor(int $adminId, string $day): ?DayClose
    {
        // access-checked: `WHERE user_id = ?` — a day is only ever asked for
        // on behalf of the person who closed it.
        return DayClose::query()
            ->where('user_id', $adminId)
            ->where('day', $day)
            ->first();
    }

    /**
     * Put the note on a row that already exists, leaving `closed_at` alone.
     *
     * @param DayClose $row
     * @param string|null $note Already normalised.
     * @return DayClose
     */
    private function rememberNote(DayClose $row, ?string $note): DayClose
    {
        $row->setAttribute('note', $note);
        $row->save();

        return $row;
    }

    /**
     * The one shape every caller of this class gets back.
     *
     * ⚠️ STRINGS, NOT CARBONS. Phase S2's drawer will put these straight into a
     * JSON response, and a Carbon serialised by the framework's own default
     * would hand a consumer east of UTC the day before.
     *
     * ⚠️ `closed_at` IS THE READER'S CLOCK, NOT STORAGE — `inReaderZone()`,
     * KEEPING THE 'Y-m-d H:i:s' SHAPE EXACTLY. The row is written once, in
     * UTC (see {@see close()}'s own note on why the WRITE stays the org
     * clock); every caller of this class is a controller answering the one
     * admin this row belongs to (`WHERE user_id = ?`, see the class
     * docblock), so `auth()->id()` resolves to exactly the right reader
     * there. `plan-close.js`'s `clockOf()` and
     * {@see \App\Http\Controllers\Concerns\ReadsWeekCloseFacts::closedLine()}
     * both cut the clock face out of this string with a regex/parse rather
     * than re-resolving a zone, which is what makes the shape load-bearing.
     *
     * ⚠️ NO GUARD HERE ANY MORE — the guard {@see \SentientOS\Tests\Unit\Tasks\TaskDayCloseServiceTest}'s
     * bare `Illuminate\Container\Container` construction needs (no `auth`
     * binding, no `HostClock`) belongs to `auth()->id()` itself, one call, in
     * {@see \App\Support\Formatter::readerTimezone()} — not to every caller
     * of `inReaderZone()` wrapping it in its own `catch (Throwable)`. A
     * `Throwable` swallowed here would silently emit the un-converted STORAGE
     * value for a genuine future failure too, with no signal that a display
     * conversion — not the close itself — is what went wrong.
     * See AGENTS.md and dev-docs/2026-09-02-pijuapp-time-zones.md.
     *
     * @param DayClose $row
     * @return array{id: int, user_id: int, day: string, note: string|null, closed_at: string, closed_label: string}
     */
    private function facts(DayClose $row): array
    {
        return [
            'id' => (int) $row->id,
            'user_id' => (int) $row->user_id,
            'day' => $row->day->format('Y-m-d'),
            'note' => $row->note === null ? null : (string) $row->note,
            'closed_at' => inReaderZone($row->closed_at, 'Y-m-d H:i:s'),
            // ⚠️ ADDITIVE, NEXT TO `closed_at`, AND A BARE CLOCK FACE — NOT a
            // composed sentence. `day_close_closed_at` lives in the `js`
            // group deliberately (its neighbouring comment: "the day's twin
            // is the browser's"); the browser still owns `t('day_close_
            // closed_at', {time: ...})`. `plan-close.js`'s `clockOf()` cuts
            // its raw 'H:i' out of the wire shape above, always 24h; this is
            // this reader's own 12h/24h label for it to use instead
            // (week-start-and-time-format plan §4).
            'closed_label' => Formatter::clockOf($row->closed_at),
        ];
    }

    /**
     * The reader's line, trimmed and capped — or null when they wrote nothing.
     *
     * @param string|null $note
     * @return string|null
     */
    private function normaliseNote(?string $note): ?string
    {
        if ($note === null) {
            return null;
        }

        $note = trim($note);

        if ($note === '') {
            return null;
        }

        // ⚠️ `mb_substr`, AND THEN TRIMMED AGAIN. Cutting by bytes would split
        // a multi-byte character and store an invalid sequence, and cutting
        // mid-sentence tends to leave the space that was about to be a word.
        return rtrim(mb_substr($note, 0, self::NOTE_MAX));
    }

    /**
     * @param string $day
     * @return string The same `Y-m-d`, proven real.
     * @throws InvalidArgumentException
     */
    private function assertDay(string $day): string
    {
        // ⚠️ ROUND-TRIP, {@see TaskTimeBlockService::assertBlockDate()}'s rule.
        // `2026-02-30` parses in PHP and comes back as 2 March; formatting the
        // parsed value and comparing it against the input is what catches that.
        // `!` pins every field the format does not name to zero, so a stray
        // time cannot ride along.
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $day, new DateTimeZone('UTC'));

        if ($parsed === false || $parsed->format('Y-m-d') !== $day) {
            throw new InvalidArgumentException(__('app.day_close_err_day'));
        }

        return $day;
    }

    /**
     * The calendar day before this one.
     *
     * ⚠️ UTC, AND ONLY BECAUSE MIDNIGHT IS NOT GUARANTEED TO EXIST. These are
     * date-only values with no clock of their own, and a `-1 day` walk anchored
     * at local midnight can land on an hour a DST transition skipped. UTC has
     * no such hour, and nothing here ever looks at the time.
     *
     * @param string $ymd `Y-m-d`, already asserted.
     * @return string
     */
    private function dayBefore(string $ymd): string
    {
        $day = DateTimeImmutable::createFromFormat('!Y-m-d', $ymd, new DateTimeZone('UTC'));

        if ($day === false) {
            return $ymd;
        }

        return $day->modify('-1 day')->format('Y-m-d');
    }
}
