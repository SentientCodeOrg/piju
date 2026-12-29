<?php

/**
 * Day Close Controller
 *
 * The shutdown ritual: one act at the end of the working day that looks at what
 * was planned, settles what happened to each piece, and marks the day closed.
 * Phase S2 of dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md;
 * phase S1 shipped the ledger under it and drew nothing.
 *
 * ⚠️ THERE IS NO CROSS-OWNER SURFACE HERE AT ALL. Every method below acts for
 * `Auth::id()` and nothing in any payload names a person: the ledger is
 * `WHERE user_id = ?` inside {@see TaskDayCloseService}, the blocks are
 * `WHERE user_id = ?` inside {@see TaskTimeBlockService}, and the reckoning is
 * assembled from this reader's own plate. The only id a caller may send is a
 * TASK id, and a task they cannot see is a 404 — never a 403, which would
 * confirm it exists.
 *
 * ⚠️ NO `,edit` ON EITHER WRITE, the argument `/tasks/plan` and the five
 * `/tasks/blocks` writes already make: closing a day and setting time aside
 * tomorrow are personal planning, and a viewer-role admin ends their day exactly
 * as an editor does. Both are listed with that reason in
 * `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and in `ModuleWritesRequireEditTest`.
 *
 * ⚠️ AND THE THIRD VERB IS NOT HERE, DELIBERATELY. The drawer offers Done,
 * Tomorrow and Let go: Done is the product's own `/tasks/items/{task}/complete`
 * reached from the browser, so a completion made in the drawer is the same
 * completion made anywhere else — same events, same repeat-spawning, same
 * notifications — and "Let go" writes nothing anywhere, which is the whole
 * point of it existing. Two endpoints for three verbs is the correct count.
 *
 * ⚠️ HTTP ONLY, this product's controller rule. The ledger's invariants live in
 * {@see TaskDayCloseService}, a block's live in {@see TaskTimeBlockService}, the
 * interval arithmetic lives in {@see PlannerWeek}, and the reckoning is
 * {@see ReadsDayCloseFacts}. What is here is the shape of a request, the shape
 * of an answer, and the one decision neither service can make: how much of an
 * estimate is left to book.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostClock;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ReadsDayCloseFacts;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Task;
use App\Services\CalendarWindow;
use App\Services\HomeScreen;
use App\Services\PlannerWeek;
use App\Services\TaskDayCloseService;
use App\Services\TaskTimeBlockService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use InvalidArgumentException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class DayCloseController extends Controller
{
    use ResolvesTaskAccess;
    // ⚠️ BRINGS ReadsPlannerFacts (AND ReadsCalendarFeeds) WITH IT. The evening
    // is reckoned against the very plate and the very day the planner draws —
    // see the concern's docblock for why there is one copy of both.
    use ReadsDayCloseFacts;

    /**
     * @param TaskDayCloseService $closes
     * @param TaskTimeBlockService $blocks
     */
    public function __construct(
        private readonly TaskDayCloseService $closes,
        private readonly TaskTimeBlockService $blocks
    ) {
    }

    /**
     * The evening's reckoning, as JSON.
     *
     * GET /tasks/plan/close/facts?day=YYYY-MM-DD
     *
     * ⚠️ ASKED WHEN THE DRAWER OPENS, NOT RENDERED WITH THE PAGE. The planner is
     * a screen somebody keeps open all day — that is what makes it a planner —
     * and a reckoning drawn at nine in the morning would say nothing true at
     * six in the evening. Every other fact on this page is Blade's; this one is
     * fetched for the same reason the head is re-fetched after a drop.
     *
     * ⚠️ A GET AND A READ, SO NEITHER WRITE-GATE ALLOWLIST HAS A ROW FOR IT —
     * `/tasks/plan/head`'s note, verbatim: both lists are scoped to routes
     * answering POST/PUT/PATCH/DELETE, and `test_no_route_writes_on_a_get` is
     * the promise this keeps. It looks the personal board up rather than
     * minting one ({@see ReadsPlannerFacts::plannerPlate()}), so the product's
     * documented GET-that-creates exemption is not being claimed here either.
     *
     * ⚠️ AND `?day=` GOES THROUGH {@see CalendarWindow::from()}, the page's own
     * parse, so a stale bookmark lands on today rather than on 2 March or on a
     * 500 — and so the drawer and the clock behind it can never be talking
     * about different Tuesdays.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function facts(Request $request): JsonResponse
    {
        $adminId = $this->adminId();

        // ⚠️ THE READER'S CLOCK, AND BEFORE THE WINDOW. This endpoint answers
        // "is the day on screen today", and it was asking the process clock
        // both for the day the window defaults to and for the day to compare it
        // against — so for a reader whose date differs from UTC the drawer and
        // the clock behind it were talking about different Tuesdays, which is
        // the one thing the docblock above says they can never do.
        $now = Carbon::instance(app(HostClock::class)->nowFor($adminId));

        $calendar = CalendarWindow::from(
            CalendarWindow::MODE_DAY,
            null,
            null,
            $request->query('day'),
            null,
            null,
            $now
        );

        return $this->ok($this->dayCloseFacts(
            $adminId,
            $calendar->anchor->format('Y-m-d'),
            $now->format('Y-m-d'),
            $now
        ));
    }

    /**
     * Close a day, or come back to the note on one already closed.
     *
     * POST /tasks/plan/close
     *
     * ⚠️ THE DAY IS IN THE BODY AND IS NOT PARSED HERE.
     * {@see TaskDayCloseService::close()} round-trips it — `2026-02-30` parses
     * in PHP and comes back as 2 March — and refuses anything else with a
     * sentence in the reader's own language. Landing a bad day on TODAY the way
     * the page's `?day=` does would be wrong for a write: a query string is a
     * bookmark somebody may have mistyped, and this is a record of an evening.
     *
     * ⚠️ IDEMPOTENT PER DAY, WHICH IS THE SERVICE'S CONTRACT AND NOT A GUARD
     * HERE. A second press the same day lands the note and leaves `closed_at`
     * where the first one put it. Nothing in the drawer needs to know whether it
     * is the first press.
     *
     * ⚠️ AND THE ANSWER CARRIES THE STREAK, because it is the one number on the
     * screen that the press just changed. `streakOf()` is asked about TODAY
     * rather than about the day closed — a run is a fact about the calendar, and
     * a reader closing today wants to read today's run.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function close(Request $request): JsonResponse
    {
        $adminId = $this->adminId();

        try {
            $closed = $this->closes->close(
                $adminId,
                (string) $this->scalar($request, 'day'),
                $this->note($request)
            );
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        }

        return $this->ok([
            'close' => $closed,
            // The reader's own day, for the reason facts() gives: a streak is
            // counted in days, and whose days they are is the whole question.
            'streak' => $this->closes->streakOf(
                $adminId,
                app(HostClock::class)->nowFor($adminId)->format('Y-m-d')
            ),
        ]);
    }

    /**
     * Set, change, link or clear the reader's top priority for today.
     *
     * POST /plan/priority
     * (dev-docs/2026-10-19-home-week-and-day-focus.md, "DayCloseController@priority")
     *
     * ⚠️ THE DAY IS THE SERVER'S: the body names none. A page left open
     * overnight would otherwise post yesterday and re-read today.
     *
     * ⚠️ DECIDED ON WHICH KEYS ARE PRESENT, NEVER ON A VALUE. `TrimStrings` and
     * `ConvertEmptyStringsToNull` are global, so `''` and `'   '` arrive as
     * null: `{title: null}` clears (link included), `{title: s}` keeps the
     * stored link, `{title: s, task_id: null}` drops it, `{task_id: N}` (the row
     * menu) writes the task's title and links it. A body with neither key is a
     * 422 and changes nothing: a missing field never means "clear".
     *
     * ⚠️ A TASK THE READER CANNOT SEE IS A 404, never a 403. Viewing is enough
     * to link one: it is the reader's own day row, as a pin is.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function priority(Request $request): JsonResponse
    {
        $adminId = $this->adminId();
        $title = $request->input('title');
        $taskId = $request->input('task_id');

        if (($request->has('title') && $title !== null && !is_string($title))
            || (!$request->has('title') && $taskId === null)
            || ($taskId !== null && !is_scalar($taskId))) {
            return $this->refused(new InvalidArgumentException(__('app.home_priority_err_title')));
        }

        $day = app(HostClock::class)->nowFor($adminId)->format('Y-m-d');
        $link = null;

        if ($taskId !== null) {
            $task = Task::visibleTo($adminId)->find((int) $taskId);

            if ($task === null) {
                throw new NotFoundHttpException();
            }

            $link = (int) $task->id;
            $title = is_string($title) ? $title : (string) $task->title;
        } elseif ($title !== null && !$request->has('task_id')) {
            // ⚠️ KEPT ONLY WHILE THE READER CAN STILL SEE IT. The page sends `task: null` for a binned or lost task and
            // offers no Unlink, so a pointer kept here would come back on a different sentence; the devices unlink too.
            $stored = $this->closes->priorityOf($adminId, $day)['task_id'] ?? null;
            $link = $stored !== null && Task::visibleTo($adminId)->whereKey($stored)->exists() ? (int) $stored : null;
        }

        try {
            $this->closes->putPriority($adminId, $day, $title, $link);
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        }

        return $this->ok(['intentions' => HomeScreen::intentionsFor($request, $adminId)]);
    }

    /**
     * Set aside what is left of one task in tomorrow's first free gap.
     *
     * POST /tasks/plan/close/tomorrow
     *
     * ⚠️ THE DEADLINE NEVER MOVES. This writes a `task_time_blocks` row and
     * touches the task not at all — `plan_drag_hint`'s promise on the page
     * above, kept by the one verb in the drawer that could have broken it. A
     * reader saying "tomorrow" is saying when they will DO it, which is what
     * this whole screen means by the word.
     *
     * ⚠️ THE BLOCK GOES THROUGH {@see TaskTimeBlockService::create()}, the very
     * path a drag on the clock takes. So the five-minute step, the midnight
     * clamp, the task-visibility check, the XOR between a task and a title and
     * the `client_token` retry are one implementation rather than a second one
     * that agrees today — and a Tomorrow pressed twice on a flaky connection
     * sets aside one hour, not two.
     *
     * ⚠️ A TASK THIS READER CANNOT SEE IS A 404, NEVER A 403, and it is refused
     * HERE as well as inside the service. This method has to read the estimate
     * before it can decide how long a block to ask for, so the lookup happens
     * anyway; making it `findTaskOr404()` means the refusal is the product's own
     * and cannot drift from `assertTaskReachable()`'s, which would fire a moment
     * later with the same answer.
     *
     * ⚠️ AND NO GAP IS A 422 WITH THE TASK UNTOUCHED. Tomorrow being full is a
     * fact about the reader's week rather than a failure of anything, so the
     * sentence is drawn on the row inside the drawer — not in a red toast that
     * would have the product blaming itself for somebody's calendar. The row
     * stays; the reader can press Done or Let go instead.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function tomorrow(Request $request): JsonResponse
    {
        $adminId = $this->adminId();

        // ⚠️ THE RETRY IS ANSWERED BEFORE ANYTHING ELSE CAN SPEAK — before the
        // 404, before the calendar reads, before every refusal. The
        // planned-already check made the estimate look "found" the moment the
        // first press landed, so a network retry of that same press — which
        // create() would have answered with the same block — was refused
        // instead. A replay is not a second request; it is the first one
        // asking again, and it gets the first one's answer even if the task
        // has since been trashed out from under it (the booking HAPPENED; the
        // answer must say so). It also pays for none of the reads below.
        $replay = $this->blocks->replayOf($adminId, [
            'client_token' => $this->scalar($request, 'client_token'),
        ]);

        if ($replay !== null) {
            return $this->ok([
                'block' => $replay,
                'said' => TaskTimeBlockService::windowLabel($replay),
                'day' => $replay->block_date->format('Y-m-d'),
            ]);
        }

        // 404 rather than 403 — the product's canon for a row somebody may not
        // see. This is also the read the length below is decided from.
        $task = $this->findTaskOr404((int) $this->scalar($request, 'task_id'));

        // ⚠️ TOMORROW IS THE RECKONED DAY'S TOMORROW, NOT THE CLOCK'S. The
        // drawer sends the `day` its facts were drawn for; a planner left open
        // past midnight is reckoning yesterday, and a clock-derived +1 would
        // book two days out while every sentence in the window says otherwise.
        // A stale day is refused with the day sentence — the reader reopens
        // and gets today's reckoning — and an absent one (an old client, a
        // probe) falls back to the clock it always used.
        $reckoned = (string) ($this->scalar($request, 'day') ?? '');

        // ⚠️ THE READER'S OWN NOW, ASKED OF HostClock — never `Carbon::now()`,
        // the process clock, which is what "today" and "tomorrow" were being
        // decided against here. The same rule this controller already follows
        // two methods up (`app(HostClock::class)->nowFor($adminId)`, line 177).
        $readerNow = Carbon::instance(app(HostClock::class)->nowFor($adminId));

        if ($reckoned !== '' && $reckoned !== $readerNow->format('Y-m-d')) {
            return $this->refused(new InvalidArgumentException(__('app.day_close_err_day')));
        }

        $day = $readerNow->copy()->addDay()->format('Y-m-d');
        $shape = $this->plannerDay($adminId, $day);

        $wanted = $this->minutesLeftOn($adminId, $task, (int) $shape['compose']['duration']);

        // ⚠️ NOTHING LEFT IS A REFUSAL, NOT A FIVE-MINUTE BLOCK. The first cut
        // floored this at one step ("a reader asking for more time"), and the
        // first live QA pass showed where that goes: the drawer's facts list a
        // tomorrow-booked task as unreached again on reopen, so the same press
        // repeated mints step-long phantoms for ever. A task whose estimate is
        // already found in blocks has been settled; the honest answers now are
        // Done and Let go, and the sentence says so on the row.
        if ($wanted === null) {
            return $this->refused(new InvalidArgumentException(__('app.day_close_err_planned_already')));
        }

        // ⚠️ THE WHOLE OF TOMORROW IS AVAILABLE, with no clock floor on it —
        // TaskAiController::dayToPlan()'s rule for the same reason: a day that
        // has not begun has no part that has already gone, and carrying `now`
        // into it would cost the reader tomorrow's whole morning.
        $fit = PlannerWeek::firstFit(
            PlannerWeek::freeGaps(
                $shape['window']['start'],
                $shape['window']['end'],
                // ⚠️ BOTH, MERGED — a block planned over a meeting is one hour
                // of the reader's day and two rows on the clock.
                PlannerWeek::spansOf(array_merge($shape['blocks'], $shape['meetings']))
            ),
            $wanted,
            TaskTimeBlockService::STEP_MINUTES
        );

        if ($fit === null) {
            return $this->refused(new InvalidArgumentException(__('app.day_close_err_no_gap')));
        }

        try {
            $block = $this->blocks->create($adminId, [
                'task_id' => (int) $task->id,
                'block_date' => $day,
                'start_time' => sprintf('%02d:%02d', intdiv($fit[0], 60), $fit[0] % 60),
                'duration_minutes' => $fit[1],
                // ⚠️ ACCEPTED AND NEVER TRUSTED AS AN IDENTITY, `/tasks/blocks`'s
                // own posture: an opaque string the drawer mints for ONE press,
                // looked up scoped to this admin, authorising nothing.
                'client_token' => $this->scalar($request, 'client_token'),
            ]);
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        }

        return $this->ok([
            'block' => $block,
            // ⚠️ THE WORDS ARE THE SERVER'S — "09:00 · 1h",
            // {@see TaskTimeBlockService::windowLabel()}, which is the product's
            // one answer to "how long is this" said beside a clock. The drawer
            // puts them in a sentence; it does not add minutes up.
            'said' => TaskTimeBlockService::windowLabel($block),
            'day' => $block->block_date->format('Y-m-d'),
        ]);
    }

    /**
     * How long a block to ask tomorrow for.
     *
     * ⚠️ THE BROWSER'S OWN `remainingMinutes()`, ON THE SERVER — planner.js
     * decides exactly this when a backlog row is dragged onto the clock, and the
     * two must not answer differently about the same task. With an estimate it
     * is what is left of it after every day's blocks; with none there is no
     * remainder to measure and the reader's own default length is the honest
     * guess, which is the number the composer would have offered.
     *
     * ⚠️ "EVERY DAY'S BLOCKS", NOT TODAY'S — {@see TaskTimeBlockService::plannedMinutesFor()}'s
     * rule. Work split over five mornings is planned in full while four of them
     * are not on screen, and a remainder measured against today alone would
     * offer to book the same hours a second time.
     *
     * ⚠️ NULL WHEN NOTHING IS LEFT, never a one-step floor. The floor's first
     * argument ("asking for more time, not for none") did not survive live QA:
     * the drawer re-lists a tomorrow-booked task as unreached on reopen, so
     * "more time" was really the same press again, and each one minted a
     * five-minute phantom. A found estimate now refuses upstream with its own
     * sentence. A task with NO estimate keeps the composer's default — there
     * is no remainder to be exhausted.
     *
     * @param int $adminId
     * @param Task $task
     * @param int $composed This reader's default block length, off the same
     *        `task_compose_preferences` read the window came from.
     * @return int|null Minutes, or null when the estimate is already found.
     */
    private function minutesLeftOn(int $adminId, Task $task, int $composed): ?int
    {
        $estimate = $task->duration_minutes !== null ? (int) $task->duration_minutes : 0;

        $planned = (int) ($this->whileTableIsYoung(
            fn (): array => $this->blocks->plannedMinutesFor($adminId, [(int) $task->id])
        )[(int) $task->id] ?? 0);

        // ⚠️ AN ESTIMATE-LESS TASK WITH ANY TIME FOUND IS SETTLED TOO — the
        // page's own `fullyPlanned()` rule (planner.js and the blade both
        // spell it: estimate > 0 ? planned >= estimate : planned > 0), which
        // the review caught this method taking only half of. Without it the
        // unfinished list re-offered Tomorrow to a no-estimate task on every
        // reopen, and each press booked another FULL default block — the
        // phantom cycle again, at twelve times the size.
        if ($estimate <= 0) {
            return $planned > 0 ? null : max(TaskTimeBlockService::STEP_MINUTES, $composed);
        }

        $left = $estimate - $planned;

        return $left > 0 ? max(TaskTimeBlockService::STEP_MINUTES, $left) : null;
    }

    /**
     * The reader's own line, or null where they wrote nothing.
     *
     * ⚠️ IT IS NOT CAPPED HERE. {@see TaskDayCloseService::close()} truncates at
     * {@see TaskDayCloseService::NOTE_MAX} deliberately rather than refusing —
     * losing an evening's close over a long sentence is the worst trade in the
     * feature — and a second cap here would be a second place that rule lives.
     * The drawer's `maxlength` is the same number said to the keyboard.
     *
     * @param Request $request
     * @return string|null
     */
    private function note(Request $request): ?string
    {
        $note = $this->scalar($request, 'note');

        return $note === null ? null : (string) $note;
    }

    /**
     * One field, or null when it is not a scalar.
     *
     * ⚠️ AN ARRAY IS NOT A VALUE. `?note[]=x` arrives as an array, and every
     * consumer below is typed for a string — this is the product's standing
     * shape for reading a field off a request that anyone may craft.
     *
     * @param Request $request
     * @param string $key
     * @return string|null
     */
    private function scalar(Request $request, string $key): ?string
    {
        $value = $request->input($key);

        return is_scalar($value) ? (string) $value : null;
    }

    /**
     * Turn a refusal into a response.
     *
     * ⚠️ `/tasks/blocks`'s OWN SHAPE — `{success: false, error: <sentence>}` and
     * a 422. The drawer draws `error` on the row rather than in a toast, so the
     * message is a sentence a reader sees and never a log line; and a caller
     * must not be able to tell from the response that this surface refuses with
     * `InvalidArgumentException` where the product's older writers use
     * `TaskRuleViolation`. A local copy for {@see TimeBlockController::refused()}'s
     * stated reason: widening `ResolvesTaskAccess::ruleBroken()` would change
     * what it means for every other controller using it.
     *
     * @param InvalidArgumentException $e
     * @return JsonResponse
     */
    private function refused(InvalidArgumentException $e): JsonResponse
    {
        return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
    }
}
