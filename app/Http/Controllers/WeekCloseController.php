<?php

/**
 * Week Close Controller
 *
 * The weekly bookend: three sentences on Monday about what the week is for, and
 * one look at the end of it. Phase W2 of
 * dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md; phase W1
 * shipped the two tables and the service under them and drew nothing.
 *
 * ⚠️ THERE IS NO CROSS-OWNER SURFACE HERE AT ALL, and there is not even an id in
 * a payload to mis-aim. Every method below acts for `Auth::id()`; a caller names
 * a WEEK and a POSITION, never a row, and both tables are `WHERE user_id = ?`
 * inside {@see TaskWeekCloseService}. The week is the reader's own — the
 * proposal is explicit that there is no manager visibility and no sharing.
 *
 * ⚠️ NO `,edit` ON ANY OF THE THREE WRITES, the argument `/tasks/plan/close` and
 * the five `/tasks/blocks` writes already make, restated per row: writing down
 * what your own week is for, ticking one of those sentences, and recording that
 * you looked back at the week are all personal planning. A viewer-role admin
 * plans and closes their week exactly as an editor does, and gating these would
 * leave the one person who cannot move anybody's deadlines as the one person
 * who cannot say what their own week was about. All three are listed with that
 * reason in `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and in
 * `ModuleWritesRequireEditTest`.
 *
 * ⚠️ AND NOTHING HERE TOUCHES A TASK. Closing a week writes one row; ticking an
 * intention writes one column. No deadline moves, no block is made, no task is
 * completed — which is what makes this whole controller free of the module's
 * edit gate in the first place, and what separates it from the DAY's drawer,
 * where "Done" is the module's own edit-gated complete endpoint reached from
 * the browser.
 *
 * ⚠️ HTTP ONLY, this product's controller rule. Every invariant — the Monday
 * assertion, the week's reach, the note cap, the five slots, the idempotent
 * close, the streak walk — lives in {@see TaskWeekCloseService}, and the
 * reckoning is {@see ReadsWeekCloseFacts}. What is here is the shape of a
 * request and the shape of an answer.
 *
 * ⚠️ AND EVERY WRITE HAS TWO REFUSALS, NOT ONE. `InvalidArgumentException` is
 * the service refusing something about the request, and its sentence is already
 * in the reader's language. `QueryException` is the INSTANCE refusing — the
 * three write paths deliberately keep no young-table guard, so on a box whose W1
 * migration has not landed they throw, which is right — and it reached the
 * reader as a framework 500 whose JSON body is `{"error": true, …}`. A browser
 * reading `error` out of that put the word "true" in a toast. Both now answer
 * the family's 422 with a sentence; see {@see unready()} for what it costs.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostClock;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ReadsWeekCloseFacts;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\PlannerWeek;
use App\Services\TaskWeekCloseService;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class WeekCloseController extends Controller
{
    use ResolvesTaskAccess;
    // ⚠️ BRINGS ReadsCalendarFeeds WITH IT — the week's meetings are the same
    // two feeds the planner's strip counts, read through the one copy of that
    // reader. See the concern's docblock for why it does NOT bring the plate.
    use ReadsWeekCloseFacts;

    /**
     * @param TaskWeekCloseService $weeks
     */
    public function __construct(private readonly TaskWeekCloseService $weeks)
    {
    }

    /**
     * The week's reckoning, as JSON.
     *
     * GET /tasks/plan/week/facts?monday=YYYY-MM-DD
     *
     * ⚠️ ASKED WHEN A DRAWER OPENS, NOT RENDERED WITH THE PAGE —
     * `/tasks/plan/close/facts`' reason, one level up. The planner is a screen
     * somebody keeps open for days at a time, and a week drawn on Monday
     * morning says nothing true on Friday evening. Both drawers ask this; see
     * {@see ReadsWeekCloseFacts::weekCloseFacts()} for why one answer serves
     * them rather than two endpoints.
     *
     * ⚠️ A GET AND A READ, SO NEITHER WRITE-GATE ALLOWLIST HAS A ROW FOR IT —
     * `/tasks/plan/head`'s note, verbatim: both lists are scoped to routes
     * answering POST/PUT/PATCH/DELETE, and `test_no_route_writes_on_a_get` is
     * the promise this keeps.
     *
     * ⚠️ AND `?monday=` IS NORMALISED RATHER THAN REFUSED, which is where this
     * parts company with the three writes below. {@see PlannerWeek::mondayOf()}
     * answers the Monday of whatever day it is handed and falls back to this
     * week for anything that is not a date at all — the same bargain
     * `CalendarWindow::from()` makes for the page's own `?day=`: a query string
     * is a bookmark somebody may have mistyped, and the useful answer to
     * "Wednesday" is the week Wednesday is in. A WRITE cannot make that
     * bargain, because a mis-keyed week there would be a record of the wrong
     * one; all three refuse in words instead.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function facts(Request $request): JsonResponse
    {
        $adminId = $this->adminId();
        // The reader's clock, for the reason DayCloseController::facts() gives.
        $now = Carbon::instance(app(HostClock::class)->nowFor($adminId));
        $today = $now->format('Y-m-d');

        return $this->ok($this->weekCloseFacts(
            $adminId,
            PlannerWeek::mondayOf((string) ($this->scalar($request, 'monday') ?? ''), $today),
            $today,
            $now
        ));
    }

    /**
     * Replace a week's whole list of intentions.
     *
     * POST /tasks/plan/week/intentions
     *
     * ⚠️ THE WHOLE LIST, BECAUSE THE DRAWER IS FIVE BOXES SAVED TOGETHER —
     * {@see TaskWeekCloseService::putIntentions()}'s contract, and the reason
     * there is no per-row write here: a per-row API would have to invent an
     * answer for a box somebody emptied, and the answer would be this one.
     * `titles` arrives in the order the reader wrote it and POSITION IS THE
     * INDEX; nothing in the payload names a row.
     *
     * ⚠️ THE MONDAY IS IN THE BODY AND IS NOT PARSED HERE. The service
     * round-trips it and refuses anything that is not a real Monday with one
     * sentence in the reader's own language — `2026-02-30` parses in PHP and
     * comes back as 2 March, and a week keyed on its Wednesday would be a
     * second row for a week that already has one.
     *
     * ⚠️ A `titles` THAT IS NOT A LIST IS REFUSED RATHER THAN READ AS EMPTY,
     * and that is the one shape check this controller makes. An empty list is
     * meaningful — it is how the reader takes their intentions back — so
     * quietly treating `titles=hello` or a missing field as `[]` would delete
     * somebody's week on a malformed request. The drawer always sends an array,
     * even when every box is blank.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function intentions(Request $request): JsonResponse
    {
        $titles = $request->input('titles');

        if (!is_array($titles)) {
            return $this->refused(new InvalidArgumentException(__('app.week_open_err_titles')));
        }

        try {
            $saved = $this->weeks->putIntentions(
                $this->adminId(),
                (string) ($this->scalar($request, 'monday') ?? ''),
                // ⚠️ HANDED OVER AS IT ARRIVED. The service drops anything that
                // is not a string exactly as it drops a blank, trims, cuts to
                // the column and keeps at most five — one place those rules
                // live, and it is not this one.
                array_values($titles)
            );
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        } catch (QueryException $e) {
            return $this->unready($e);
        }

        return $this->ok(['intentions' => $saved]);
    }

    /**
     * Tick or untick one intention — held, or let go.
     *
     * POST /tasks/plan/week/intentions/held
     *
     * ⚠️ THE CHECK IS THE DRAWER'S OWN STATE, NEVER TASK COMPLETION. The
     * proposal is explicit that an intention was never a task: nothing here
     * looks at what was finished, and nothing that finishes a task touches this
     * column.
     *
     * ⚠️ NO SUCH ROW IS A 404, AND THAT COVERS SOMEBODY ELSE'S WEEK AS WELL AS
     * AN EMPTY SLOT. The service's read is owner-scoped, so the two are one
     * answer — and a 403 would confirm that a row exists, which is the product's
     * standing rule for anything a reader may not see.
     *
     * ⚠️ IT GOES ON WORKING AFTER THE WEEK IS CLOSED. A row is a fact, not a
     * lock: a reader who closes on Friday and comes back on Saturday morning to
     * tick one more box has done nothing wrong.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function held(Request $request): JsonResponse
    {
        try {
            $row = $this->weeks->markHeld(
                $this->adminId(),
                (string) ($this->scalar($request, 'monday') ?? ''),
                (int) ($this->scalar($request, 'position') ?? 0),
                // ⚠️ THE FRAMEWORK'S OWN COERCION, so `false`, `"false"`, `0`
                // and `"0"` are one answer. A drawer sends JSON booleans; a
                // probe replaying a form sends strings.
                $request->boolean('held')
            );
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        } catch (QueryException $e) {
            return $this->unready($e);
        }

        if ($row === null) {
            throw new NotFoundHttpException();
        }

        return $this->ok(['intention' => $row]);
    }

    /**
     * Close a week, or come back to the note on one already closed.
     *
     * POST /tasks/plan/week/close
     *
     * ⚠️ IDEMPOTENT PER WEEK, WHICH IS THE SERVICE'S CONTRACT AND NOT A GUARD
     * HERE. A second press lands the note and leaves `closed_at` where the first
     * one put it; nothing in the drawer needs to know whether it is the first.
     *
     * ⚠️ AND THE ANSWER CARRIES THE STREAK, because it is the one number on the
     * screen that the press just changed. Asked about the week that was closed
     * rather than about the clock's own week — they are the same week whenever
     * the button is drawn, and the service's contract is that a run is a
     * question about the calendar.
     *
     * ⚠️ CLOSING A WEEK CLOSES NONE OF ITS DAYS. The drawer SHOWS which went
     * unclosed and {@see \App\Services\TaskDayCloseService} stays the only
     * thing that can say a day was closed.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function close(Request $request): JsonResponse
    {
        $adminId = $this->adminId();
        $monday = (string) ($this->scalar($request, 'monday') ?? '');

        try {
            $closed = $this->weeks->close($adminId, $monday, $this->note($request));
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        } catch (QueryException $e) {
            return $this->unready($e);
        }

        return $this->ok([
            'close' => $closed,
            // ⚠️ THE SAME SENTENCE THE FACTS ENDPOINT SENDS, off the same
            // method — so the line the drawer draws after the press and the
            // line it draws when reopened are one string rather than two
            // spellings of one Friday evening.
            'closed_said' => $this->closedLine($closed),
            // ⚠️ ANCHORED AT TODAY'S WEEK, NOT AT THE WEEK JUST CLOSED — the
            // facts endpoint's rule, found live the first time somebody closed
            // LAST week: anchored at 08-17 the answer was "One week closed in a
            // row" while the run, with 08-24 already closed, had just become
            // two. This sentence is the press's reward; it must count the run
            // the reader actually has.
            'streak' => $this->weeks->streakOf(
                $adminId,
                PlannerWeek::mondayOf(
                    app(HostClock::class)->nowFor($adminId)->format('Y-m-d'),
                    app(HostClock::class)->nowFor($adminId)->format('Y-m-d')
                )
            ),
        ]);
    }

    /**
     * The reader's own line, or null where they wrote nothing.
     *
     * ⚠️ IT IS NOT CAPPED HERE. {@see TaskWeekCloseService::close()} truncates at
     * {@see TaskWeekCloseService::NOTE_MAX} deliberately rather than refusing —
     * losing a week's close over a long sentence is the worst trade in the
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
     * ⚠️ AN ARRAY IS NOT A VALUE — `DayCloseController::scalar()`'s own shape,
     * and the product's standing way of reading a field off a request that anyone
     * may craft. `?monday[]=x` arrives as an array and every consumer below is
     * typed for a string.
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
     * ⚠️ `/tasks/blocks`' OWN SHAPE — `{success: false, error: <sentence>}` and a
     * 422, the same one `DayCloseController::refused()` answers with. A local
     * copy for that method's stated reason: widening
     * `ResolvesTaskAccess::ruleBroken()` would change what it means for every
     * other controller using it.
     *
     * @param InvalidArgumentException $e
     * @return JsonResponse
     */
    private function refused(InvalidArgumentException $e): JsonResponse
    {
        return $this->cannot($e->getMessage());
    }

    /**
     * Turn a write the database could not take into the same shape.
     *
     * ⚠️ THE SERVICE'S MESSAGE NEVER TRAVELS, which is the whole difference from
     * {@see refused()} one method up. An `InvalidArgumentException` from
     * {@see TaskWeekCloseService} is a sentence written for a reader; a
     * `QueryException`'s message is the SQL that failed, table names, bindings
     * and all. So the reader gets the product's own sentence and the failure gets
     * a log line.
     *
     * ⚠️ AND IT IS LOGGED RATHER THAN REPORTED, because catching is what makes
     * it invisible: `bootstrap/app.php`'s reporter only ever sees what reaches
     * the framework, and a deadlock or a dropped connection quietly turned into
     * a tidy 422 would be a write nobody could ever find. The sentence names the
     * likeliest cause by far — a deploy checks out code before it migrates, and
     * these three writes deliberately keep no young-table guard — and the half
     * of it that is true whatever went wrong is the half that matters to the
     * reader: nothing was saved.
     *
     * @param QueryException $e
     * @return JsonResponse
     */
    private function unready(QueryException $e): JsonResponse
    {
        Log::error('Tasks weekly bookend: a write could not reach the ledger.', [
            'exception' => $e->getMessage(),
        ]);

        return $this->cannot(__('app.week_close_err_ledger'));
    }

    /**
     * The one shape both refusals answer in.
     *
     * @param string $sentence Already in the reader's language.
     * @return JsonResponse
     */
    private function cannot(string $sentence): JsonResponse
    {
        return response()->json(['success' => false, 'error' => $sentence], 422);
    }
}
