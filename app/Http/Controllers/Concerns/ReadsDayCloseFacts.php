<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Task;
use App\Services\DurationLabel;
use App\Services\PlannerBacklog;
use App\Services\PlannerWeek;
use App\Services\TaskAccessService;
use App\Services\TaskDayCloseService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * The evening's reckoning: what the day was for, and what became of it.
 *
 * Phase S2 of dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md.
 * {@see ReadsPlannerFacts} answers the MORNING's question — what is waiting and
 * what shape does this day have — and this is its sibling for the evening: the
 * same plate and the same day, compared.
 *
 * ⚠️ IT USES THAT TRAIT RATHER THAN RE-ASKING. The plate, the four piles, the
 * horizon, the reader's working window, the day's blocks and the day's meetings
 * are all already answered there, by methods two other surfaces render from —
 * so a second copy would be a drawer that could disagree with the page it is
 * drawn over about which tasks are on this reader's plate. The one query this
 * adds is the one nothing above owns: the tasks named by TODAY'S BLOCKS that
 * are not on the plate, which exist because a reader may set time aside for any
 * task they can see, not only for their own.
 *
 * ⚠️ NO CLIENT ARITHMETIC, which is the proposal's own rule. Every number below
 * — minutes planned today, what is left of an estimate, the day's two totals —
 * is computed here, and every row carries the URL and the id the drawer draws
 * with. The browser lays out sentences it is handed.
 *
 * ⚠️ AND A ROW NEVER CARRIES `data-task-id`. That is the blocks family's canon
 * and it is enforced at the other end (the partial writes `data-close-task`),
 * but it starts here: the key in the payload is `task_id`, which is a fact
 * about the row, and nothing in this file names an attribute.
 *
 * ⚠️ PERSONAL BY CONSTRUCTION, like both traits it sits beside. Nothing here
 * takes an admin id from a request — the caller hands over the session's own —
 * and the close ledger is `WHERE user_id = ?` inside
 * {@see TaskDayCloseService}. There is no cross-owner surface in the shutdown
 * ritual at all.
 *
 * ⚠️ EVERY YOUNG TABLE IT REACHES IS GUARDED BY SOMEBODY ELSE, and there is
 * deliberately no `try` in this file. `task_day_closes` is guarded inside
 * {@see TaskDayCloseService} (which imports `Throwable` for it — a bare
 * `catch (Throwable)` inside a namespace catches nothing, and has shipped in
 * this product before); `task_time_blocks` is guarded by
 * {@see ReadsPlannerFacts::whileTableIsYoung()} and by `TimeBlockReader`; both
 * calendar feeds are guarded by {@see ReadsCalendarFeeds}; and the two tables
 * the timer brought — `task_time_entries` and `task_time_runs` — are guarded
 * inside {@see TaskTimeService::loggedMinutesOn()} and
 * {@see TaskTimeService::openRun()}, which both answer "nothing" rather than
 * throwing. A deploy checks out code before it migrates, and inside that window
 * the reckoning is empty rather than a 500 over the planner — without one guard
 * of its own to fall out of step with those five.
 *
 * ⚠️ AND SINCE T1 OF THE TIMER DESIGN IT HOLDS THE PLAN UP TO THE LEDGER. The
 * facts above are all about what was PLANNED; `logged` and `logged_said` on each
 * row, the day's own logged total, and the still-running clock are what actually
 * happened. Every one of them is additive — the planned sentences are untouched
 * — because the reckoning gained a second column, not a different subject.
 *
 * @package App\Http\Controllers\Concerns
 */
trait ReadsDayCloseFacts
{
    use ReadsPlannerFacts;

    /**
     * One day, reckoned.
     *
     * The four things the drawer draws, in the order it draws them: what got
     * done, what was planned and did not, what was due and was never reached,
     * and the day's own two totals — plus whether the day is already closed and
     * how long the run of closed days is.
     *
     * ⚠️ "DONE TODAY" IS SPLIT BY WHETHER THE HOURS WERE SET ASIDE, not ranked
     * by it. Finishing something off-plan is still finishing it, and the
     * proposal is explicit that the split is descriptive — the drawer draws both
     * lists under one heading.
     *
     * ⚠️ "WHAT IS LEFT" IS MEASURED ACROSS EVERY DAY, never against today's
     * block alone. {@see TaskTimeBlockService::plannedMinutesFor()}'s own rule:
     * a fortnight of writing split over five mornings is planned in full while
     * four of those mornings are not on screen, and a remainder computed from
     * today would offer to book the same hours again tomorrow.
     *
     * ⚠️ AND A TASK WITH NO ESTIMATE HAS NO REMAINDER — `remaining` is null
     * rather than zero. There is nothing to subtract from, so the row says how
     * long was set aside today and stops; a zero there would read as "nothing
     * left", which is a claim about work nobody has measured.
     *
     * @param int $adminId The session's own admin, handed over by the caller.
     * @param string $day `Y-m-d`, the day being reckoned.
     * @param string $todayYmd `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * ⚠️ AND WHAT IT COST IS BESIDE WHAT IT WAS FOR, never instead of it. EVERY
     * row — done, unfinished and unreached alike — carries `logged` and
     * `logged_said` next to its planned `said`, and the totals carry the day's
     * own logged sum. The two sentences are separate keys precisely so neither
     * can be read for the other: minutes set aside are a decision, minutes
     * logged are a record, and a drawer that merged them would be inventing a
     * third number.
     *
     * @return array{day: string, closed: array{id: int, user_id: int,
     *         day: string, note: string|null, closed_at: string}|null,
     *         streak: int, can_complete: bool,
     *         totals: array{planned: int, meetings: int, logged: int,
     *         planned_said: string, meetings_said: string, logged_said: string},
     *         run: array<string, mixed>|null,
     *         done: array{on_plan: array<int, array<string, mixed>>,
     *         off_plan: array<int, array<string, mixed>>},
     *         unfinished: array<int, array<string, mixed>>,
     *         unreached: array<int, array<string, mixed>>} Every row carries
     *         `task_id`, `title`, `url` and `said` — the last already in the
     *         reader's language, because the browser draws sentences it is
     *         handed rather than composing them.
     */
    protected function dayCloseFacts(int $adminId, string $day, string $todayYmd, Carbon $now): array
    {
        $plateFacts = $this->plannerPlate($adminId, $day, $todayYmd, $now);
        $dayFacts = $this->plannerDay($adminId, $day);

        // What was set aside on this day, per task. The chips are the very rows
        // the clock beside the drawer draws — read once by plannerDay() — so the
        // drawer cannot state a morning the page does not show.
        $plannedToday = [];

        foreach ($dayFacts['blocks'] as $chip) {
            $taskId = isset($chip['block_task']) ? (int) $chip['block_task'] : 0;

            if ($taskId <= 0) {
                // A bare block ("Deep work") plans no task, and a block whose
                // task this reader has lost sight of carries no id at all —
                // TimeBlockChip's own visibility rule. Neither is a piece of
                // work this reckoning can ask a question about.
                continue;
            }

            $plannedToday[$taskId] = ($plannedToday[$taskId] ?? 0) + max(0, (int) ($chip['minutes'] ?? 0));
        }

        $tasks = $this->closeTasks($adminId, $plateFacts['plate'], array_keys($plannedToday));

        // ⚠️ ONE GROUPED READ FOR EVERY ROW THE DRAWER MIGHT MEASURE, through
        // the same guard and the same service method ReadsPlannerFacts uses for
        // the backlog's slivers. Asked per row it would be a query per row.
        $plannedEver = $this->whileTableIsYoung(
            fn (): array => app(TaskTimeBlockService::class)
                ->plannedMinutesFor($adminId, array_keys($tasks))
        );

        // ⚠️ ONE GROUPED READ FOR EVERY ACTUAL ON THE SCREEN, and it asks about
        // the DAY rather than about these tasks — see
        // {@see TaskTimeService::loggedMinutesOn()}. The rows pick their own
        // figure out of the map and the total is the whole of it, so the sum
        // under the list cannot disagree with the list, and time logged on
        // something the drawer draws no row for is still counted as an hour of
        // the day. Guarded in the service, like every young-table read this
        // trait reaches.
        $loggedToday = app(TaskTimeService::class)->loggedMinutesOn($adminId, $day);

        // ⚠️ THE SAME TWO NUMBERS THE PLANNER'S HEAD STATES, off the same two
        // reads: the blocks are TimeBlockReader's day, which is the row set the
        // week strip sums for this column, and the meetings go through
        // PlannerWeek's own counter rather than a second loop that would forget
        // to skip an all-day row.
        $planned = array_sum($plannedToday) + $this->bareBlockMinutes($dayFacts['blocks']);
        $meetings = (int) (PlannerWeek::meetingMinutes($dayFacts['meetings'])[$day] ?? 0);
        $logged = (int) array_sum($loggedToday);

        return [
            'day' => $day,
            'closed' => app(TaskDayCloseService::class)->closeOf($adminId, $day),
            'streak' => app(TaskDayCloseService::class)->streakOf($adminId, $todayYmd),
            // ⚠️ WHETHER THE DRAWER OFFERS "Done" AT ALL, asked once here rather
            // than per row in the browser. Everything else in the shutdown
            // ritual is personal and carries no edit gate — but Done is the
            // module's own `/tasks/items/{task}/complete`, which does, so a
            // viewer-role admin offered it would press a button whose every
            // answer is a 403. The same posture `blockLogTime` takes in
            // PlannerController: a control that always fails teaches people the
            // product is broken. Per-SPACE edit is still the server's to refuse
            // — this is the module grant, which is the half that can be known
            // without a row.
            'can_complete' => app(TaskAccessService::class)->canEditApp($adminId),
            'totals' => [
                'planned' => $planned,
                'meetings' => $meetings,
                // ⚠️ THE DAY'S THIRD NUMBER, AND THE ONLY ONE THAT IS NOT A
                // PLAN. "Planned" and "Meetings" are both claims on hours ahead;
                // this is the ledger's own answer about hours behind, which is
                // why it has a key of its own rather than being folded into
                // either. A day with no entries states 0h and says so — the
                // reckoning that quietly omitted the figure would read as though
                // the question had not been asked.
                'logged' => $logged,
                // ⚠️ THE HEAD'S OWN TWO SENTENCES, BUILT HERE. They are the very
                // `plan_capacity_*` keys the band above the clock uses, so the
                // drawer and the head cannot end up phrasing one fact two ways —
                // and building them on the server is what keeps the proposal's
                // "no client arithmetic" true of the words as well as the
                // numbers.
                'planned_said' => __('app.plan_capacity_planned', ['amount' => $this->said($planned)]),
                'meetings_said' => __('app.plan_capacity_meetings', ['amount' => $this->said($meetings)]),
                // ⚠️ A KEY OF THE DRAWER'S OWN, not a third `plan_capacity_*`.
                // Those two are the band above the clock, which states what a
                // day is FOR while it is still being planned; the evening is the
                // only place this product says what an hour cost, so borrowing
                // that family's name would promise a figure the head does not
                // draw.
                'logged_said' => __('app.day_close_total_logged', ['amount' => $this->said($logged)]),
            ],
            // ⚠️ THE CLOCK STILL RUNNING AT CLOSING TIME, and closing does NOT
            // stop it. The proposal is explicit: writing minutes nobody
            // confirmed is the one thing a ledger must never do, so this is a
            // line the drawer draws with stop and discard beside it and the
            // reader decides. Null on nearly every evening, and one read when it
            // is not.
            //
            // ⚠️ THE SAME SHAPE THE PLANNER HEAD PUBLISHES — title redaction and
            // all. See {@see TaskTimeService::openRunFacts()}.
            'run' => $this->openRunLine($adminId, $now),
            'done' => $this->doneRows($tasks, $plannedToday, $loggedToday, $day),
            'unfinished' => $this->unfinishedRows($tasks, $plannedToday, $plannedEver, $loggedToday, $day),
            'unreached' => $this->unreachedRows($adminId, $plateFacts['backlog'], $plannedToday, $plannedEver, $loggedToday, $day, $todayYmd),
        ];
    }

    /**
     * The still-running clock, with the sentence the drawer states it in.
     *
     * ⚠️ IT IS THE DAY SURFACES' PAYLOAD PLUS ONE SENTENCE, never a shape of its
     * own — the planner head and the Today card read the identical keys, so a
     * reader who has the drawer open and the head above it is being told one
     * thing once.
     *
     * ⚠️ AND THE SENTENCE STATES A FACT RATHER THAN ISSUING AN INSTRUCTION,
     * the rule `home_today_unclosed` already follows. "A clock is still running
     * on X" — not "stop it", not "you forgot". The verbs are beside it, and the
     * evening belongs to the reader.
     *
     * ⚠️ THE TITLE IN IT IS THE ONE THE SERVICE RESOLVED, redaction included, so
     * a run on a task this reader has lost sight of says the product's redaction
     * line rather than words they may no longer read.
     *
     * @param int $adminId
     * @param Carbon $now The clock, read once by the caller.
     * @return array<string, mixed>|null
     */
    private function openRunLine(int $adminId, Carbon $now): ?array
    {
        $run = app(TaskTimeService::class)->openRunFacts($adminId, $now);

        if ($run === null) {
            return null;
        }

        return $run + [
            'said' => __('app.day_close_run_open', ['title' => $run['title']]),
        ];
    }

    /**
     * What one row logged on this day, and the words for it.
     *
     * ⚠️ NOTHING LOGGED SAYS NOTHING, the rule `doneRows()` already keeps for a
     * task finished off plan: "0m logged" beside a morning somebody spent is the
     * drawer scolding them over a stopwatch they never pressed, and this feature
     * must not make the ledger feel compulsory. An empty sentence is what the
     * drawer draws no second line for.
     *
     * ⚠️ AND `logged` IS 0 RATHER THAN NULL in that case, deliberately — unlike
     * `remaining`, which is null because there is genuinely nothing to subtract
     * from. Nought minutes logged is a measured fact: the day's entries were
     * read and this task was not among them.
     *
     * @param int $taskId
     * @param array<int, int> $loggedToday Minutes logged on the day, by task id.
     * @return array{logged: int, logged_said: string}
     */
    private function loggedRow(int $taskId, array $loggedToday): array
    {
        $minutes = (int) ($loggedToday[$taskId] ?? 0);

        return [
            'logged' => $minutes,
            'logged_said' => $minutes > 0
                ? __('app.day_close_row_logged', ['logged' => $this->said($minutes)])
                : '',
        ];
    }

    /**
     * A length in the words a person would use, and "0h" where there is none.
     *
     * ⚠️ THE THIRD STATEMENT OF A ONE-LINE RULE, and deliberately so. The same
     * composition is `$said()` in tasks/plan.blade.php and `said()` in
     * planner.js, both for the same reason {@see DurationLabel::short()} states
     * as its contract: it answers '' for nothing, and a header figure that is
     * not a number reads as broken. The alternative here was a fourth copy in
     * plan-close.js — which is where it would have had to live if the drawer
     * composed its own totals, and which would have been a copy in the language
     * that cannot see the constant.
     *
     * @param int $minutes
     * @return string
     */
    private function said(int $minutes): string
    {
        $short = DurationLabel::short($minutes);

        return $short !== '' ? $short : ('0' . __('app.duration_unit_hour'));
    }

    /**
     * Every task this reckoning has a question about, keyed by id.
     *
     * The reader's plate, plus the tasks named by the day's own blocks — which
     * are not always the same set. A reader may set time aside for anything they
     * can see, so a block can name a task that is neither on their personal
     * board nor assigned to them, and a drawer built from the plate alone would
     * draw the block on the clock and no row for it in the evening.
     *
     * ⚠️ THE EXTRA READ IS SCOPED BY `Task::visibleTo()` AND USUALLY DOES NOT
     * HAPPEN. Ids already answered by the plate are removed first, so the common
     * day — every block planning the reader's own work — costs no query at all.
     *
     * @param int $adminId
     * @param Collection<int, Task> $plate
     *        {@see ReadsPlannerFacts::plannerPlate()}'s own rows, already
     *        scoped.
     * @param array<int, int> $blockTaskIds The tasks the day's blocks name.
     * @return array<int, Task> Keyed by task id.
     */
    private function closeTasks(int $adminId, Collection $plate, array $blockTaskIds): array
    {
        $tasks = [];

        foreach ($plate as $task) {
            $tasks[(int) $task->id] = $task;
        }

        $missing = array_values(array_diff(
            array_map('intval', $blockTaskIds),
            array_keys($tasks)
        ));

        if ($missing === []) {
            return $tasks;
        }

        // access-checked: `Task::visibleTo()` is the product's one read scope,
        // the same one MyTaskQuery applies to the plate above and
        // TimeBlockReader::taskTitles() applies to this very id list when it
        // names the chips.
        foreach (Task::visibleTo($adminId)->whereIn('id', $missing)->get() as $task) {
            $tasks[(int) $task->id] = $task;
        }

        return $tasks;
    }

    /**
     * What was finished on this day, split by whether time had been set aside.
     *
     * ⚠️ BOTH HALVES CARRY WHAT THEY COST, including the off-plan one. A task
     * finished with no hours set aside for it can still have been timed, and
     * that is exactly the row where the actual is the only thing there is to
     * say — the planned sentence is empty on purpose.
     *
     * @param array<int, Task> $tasks
     * @param array<int, int> $plannedToday Minutes set aside on this day, by
     *        task id.
     * @param array<int, int> $loggedToday Minutes logged on this day, by task
     *        id.
     * @param string $day `Y-m-d`.
     * @return array{on_plan: array<int, array<string, mixed>>,
     *         off_plan: array<int, array<string, mixed>>}
     */
    private function doneRows(array $tasks, array $plannedToday, array $loggedToday, string $day): array
    {
        $onPlan = [];
        $offPlan = [];

        foreach ($tasks as $id => $task) {
            if (!$this->finishedOn($task, $day)) {
                continue;
            }

            $row = $this->row($task) + $this->loggedRow((int) $id, $loggedToday);

            if (isset($plannedToday[$id])) {
                $minutes = (int) $plannedToday[$id];
                $row['minutes'] = $minutes;
                $row['said'] = __('app.day_close_row_today', ['planned' => $this->said($minutes)]);
                $onPlan[] = $row;

                continue;
            }

            // ⚠️ NO SENTENCE, DELIBERATELY. There is nothing measured about a
            // task that was finished without hours set aside for it — "0h
            // planned" would be the drawer scolding somebody for a thing they
            // finished, which is the opposite of what this list is for.
            $row['said'] = '';
            $offPlan[] = $row;
        }

        return ['on_plan' => $onPlan, 'off_plan' => $offPlan];
    }

    /**
     * The day's blocks whose work is still open, with what is left of it.
     *
     * ⚠️ FLOORED AT ZERO. A reader who set aside more hours than they estimated
     * has nothing left to book, and a negative remainder offered to tomorrow
     * would be an offer to un-plan.
     *
     * @param array<int, Task> $tasks
     * @param array<int, int> $plannedToday
     * @param array<array-key, int> $plannedEver Minutes across every day, by
     *        task id — absent where nothing is planned.
     * @param array<int, int> $loggedToday Minutes logged on this day, by task
     *        id.
     * @param string $day `Y-m-d`.
     * @return array<int, array<string, mixed>>
     */
    private function unfinishedRows(array $tasks, array $plannedToday, array $plannedEver, array $loggedToday, string $day): array
    {
        $rows = [];

        foreach ($plannedToday as $id => $minutes) {
            $task = $tasks[$id] ?? null;

            if ($task === null || $task->completed_at !== null) {
                continue;
            }

            $estimate = $task->duration_minutes !== null ? (int) $task->duration_minutes : 0;
            $remaining = $estimate > 0
                ? max(0, $estimate - (int) ($plannedEver[$id] ?? 0))
                : null;

            $rows[] = $this->row($task) + $this->loggedRow((int) $id, $loggedToday) + [
                'minutes' => (int) $minutes,
                'remaining' => $remaining,
                // ⚠️ WHETHER "Tomorrow" IS OFFERED AT ALL — `can_complete`'s
                // reasoning, per row: the endpoint refuses a settled task (the
                // page's own fullyPlanned rule — a found estimate, or ANY
                // planned time on a task with none), so drawing the verb there
                // would be a button whose every answer is the same 422. The
                // server decides; the drawer only obeys.
                'tomorrow_open' => $estimate > 0
                    ? ($plannedEver[$id] ?? 0) < $estimate
                    : ($plannedEver[$id] ?? 0) <= 0,
                'said' => $remaining === null
                    ? __('app.day_close_row_today', ['planned' => $this->said((int) $minutes)])
                    : __('app.day_close_row_left', [
                        'planned' => $this->said((int) $minutes),
                        'left' => $this->said($remaining),
                    ]),
            ];
        }

        return $rows;
    }

    /**
     * Work that was due on this day, had no time set aside for it, and is not
     * finished.
     *
     * ⚠️ IT IS THE `today` PILE AND NOT THE OVERDUE ONE. The reckoning is about
     * the day being closed; a task that has been late since Tuesday was not
     * missed today in particular, and putting a fortnight of debt in an evening
     * drawer is the guilt-compounding the proposal refuses by name.
     *
     * ⚠️ THE PILE IS ALREADY FREE OF FINISHED WORK — {@see PlannerBacklog::group()}
     * drops it — so nothing here asks again.
     *
     * ⚠️ AND THE PILE IS BUILT AGAINST THE DAY ON SCREEN. `plannerPlate()` was
     * handed the same `$day`, so `GROUP_TODAY` means "due on the day being
     * closed" whenever that day IS today, which is the only day the drawer opens
     * on.
     *
     * ⚠️ A TASK WITH TIME SET ASIDE ON A LATER DAY IS NOT "NEVER REACHED".
     * Found live on the first QA pass: press Tomorrow on an unreached row,
     * reopen the drawer, and the row was back — it still had no block TODAY —
     * verbs restored, each press minting another block. Being dispatched to a
     * later day is precisely the ritual settling the piece, so the list skips
     * ids `taskIdsFrom(tomorrow)` names. Days strictly after the one being
     * closed: a block YESTERDAY says the work was attended to before, not that
     * today's miss was handled.
     *
     * ⚠️ AND A ROW HERE CARRIES WHAT IT COST, like every other row in the
     * drawer — which is T1's parked question, answered. A task with minutes
     * logged against it today was REACHED, off plan, and the heading over this
     * list used to say the opposite in as many words ("Due today, never
     * reached" · "40m logged" is a section contradicting its own rows). The
     * claim was never one this query was entitled to make: nothing in it has
     * ever asked whether the work was TOUCHED, only whether hours were SET
     * ASIDE for it. So the SENTENCE moved and the arithmetic did not —
     * `app.day_close_unreached_title` now names the measured fact, and the row
     * states its actual through the same two keys the other two lists carry.
     *
     * ⚠️ AND THE ROW STAYS HERE RATHER THAN MOVING UP A SECTION. "Planned,
     * still open" is a claim too, and a falser one about work nobody set an hour
     * aside for; the two verb-bearing sections ask the identical three
     * questions, so a move would buy nothing and spend a heading that means what
     * it says. Dropping the row instead was worse than either: a task due today
     * that somebody spent forty minutes on and did not finish is precisely the
     * one the ritual must go on asking about.
     *
     * @param int $adminId
     * @param array<string, array<int, Task>> $backlog
     * @param array<int, int> $plannedToday
     * @param array<int, int> $plannedEver Minutes across every day, for the
     *        settled rule on rows whose time was found on an earlier day.
     * @param array<int, int> $loggedToday Minutes logged on this day, by task
     *        id.
     * @param string $day `Y-m-d`.
     * @param string $todayYmd `Y-m-d`.
     * @return array<int, array<string, mixed>>
     */
    private function unreachedRows(int $adminId, array $backlog, array $plannedToday, array $plannedEver, array $loggedToday, string $day, string $todayYmd): array
    {
        // On a day that is not today the "due today" pile is about today rather
        // than about the day being reckoned, so there is no honest list to draw.
        // The drawer only ever opens on today; this is the guard that makes the
        // facts endpoint honest if anything else ever asks it about a Tuesday.
        if ($day !== $todayYmd) {
            return [];
        }

        $dispatched = array_flip($this->whileTableIsYoung(
            fn (): array => app(TaskTimeBlockService::class)->taskIdsFrom(
                $adminId,
                Carbon::createFromFormat('!Y-m-d', $day)->addDay()->format('Y-m-d')
            )
        ));

        $rows = [];

        foreach ($backlog[PlannerBacklog::GROUP_TODAY] ?? [] as $task) {
            $id = (int) $task->id;

            if (isset($plannedToday[$id]) || isset($dispatched[$id])) {
                continue;
            }

            $estimate = $task->duration_minutes !== null ? (int) $task->duration_minutes : 0;
            $ever = (int) ($plannedEver[$id] ?? 0);

            $rows[] = $this->row($task) + $this->loggedRow($id, $loggedToday) + [
                'minutes' => $estimate > 0 ? $estimate : null,
                // Same rule as the unfinished list: a task settled by the
                // page's fullyPlanned predicate (here that means time found on
                // an EARLIER day — today's blocks put a row in the other list)
                // gets no Tomorrow the endpoint would only refuse.
                'tomorrow_open' => $estimate > 0 ? $ever < $estimate : $ever <= 0,
                'said' => $estimate > 0
                    ? __('app.day_close_row_estimate', ['estimate' => $this->said($estimate)])
                    : '',
            ];
        }

        return $rows;
    }

    /**
     * The three facts every row in the drawer carries.
     *
     * ⚠️ THE URL IS THE ROUTER'S, NAMED — the rule the backlog row states at
     * length: a prefix built by hand here is a link that breaks the day
     * `/tasks/items/...` moves.
     *
     * @param Task $task
     * @return array{task_id: int, tenant_id: int, title: string, url: string}
     */
    private function row(Task $task): array
    {
        return [
            'task_id' => (int) $task->id,
            'tenant_id' => (int) $task->tenant_id,
            'title' => (string) $task->title,
            'url' => route('app.items.open', ['task' => (int) $task->id]),
        ];
    }

    /**
     * Whether this task was finished on this calendar day.
     *
     * ⚠️ A STRING PREFIX, NEVER `whereDate()` OR A CAST — and it is done in PHP
     * here because the rows are already loaded. `completed_at` is a datetime, so
     * "on this day" is the ten characters in front of it; a driver-side
     * `DATE()` diverges between MySQL and the SQLite the suite runs on, which is
     * how a test goes red against a production that is green.
     *
     * @param Task $task
     * @param string $day `Y-m-d`.
     * @return bool
     */
    private function finishedOn(Task $task, string $day): bool
    {
        $done = $task->completed_at;

        return $done !== null && $done->format('Y-m-d') === $day;
    }

    /**
     * Minutes set aside on this day for something that is not a task.
     *
     * "Deep work" with no task behind it is still an hour of the day, and the
     * head above the drawer counts it — so the drawer's own "planned" total has
     * to as well, or the two numbers over one clock would disagree.
     *
     * @param array<int, array<string, mixed>> $chips The day's block chips.
     * @return int
     */
    private function bareBlockMinutes(array $chips): int
    {
        $minutes = 0;

        foreach ($chips as $chip) {
            if ((int) ($chip['block_task'] ?? 0) > 0) {
                continue;
            }

            $minutes += max(0, (int) ($chip['minutes'] ?? 0));
        }

        return $minutes;
    }

}
