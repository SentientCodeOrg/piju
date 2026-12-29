<?php

/**
 * Time Block Recurrence Controller
 *
 * Where a reader turns one planned morning into a habit — "Deep work, weekdays
 * 9–11". See dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md.
 *
 * ⚠️ ITS OWN CONTROLLER, NOT THREE MORE METHODS ON {@see TimeBlockController}.
 * The product's convention is one controller per SUBJECT, and a rule is a second
 * subject sitting beside a block rather than another verb on it: it has its own
 * table, its own owner-scoped lookup (`ownRuleOrFail()` against
 * `ownBlockOrFail()`), its own `{rule}` id space, and its own service. Folding
 * it in would give one class two `findOrFail` gates over two tables, where the
 * cost of confusing them is one admin editing another's plan. The one act that
 * spans both — `POST /tasks/blocks/{block}/repeat` — lives HERE, because what it
 * creates is a rule; the block is only its template.
 *
 * ⚠️ PERSONAL, LIKE THE FIVE BLOCK ENDPOINTS — SO NO `,edit` ON ANY OF THE
 * THREE. {@see \App\Services\TaskTimeBlockRecurrenceService} scopes every
 * read and write to `WHERE user_id = ?`; there is no cross-admin path for
 * either table, so a series is the caller's own regardless of role. A
 * viewer-role admin who may plan a morning may repeat it.
 * `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and `ModuleWritesRequireEditTest`
 * both carry the reason.
 *
 * ⚠️ NEITHER `{block}` NOR `{rule}` IS ROUTE-MODEL-BOUND, TimeBlockController's
 * rule for its reason. Implicit binding would 404 a missing id before the
 * service ran — but for a WRONG OWNER it would not, because it knows nothing
 * about `user_id`. Both ids travel through as plain ints so the service's
 * one-query owner match stays the single gate.
 *
 * ⚠️ HTTP ONLY. Every rule a series obeys — the owner match, 404 never 403, the
 * frequency vocabulary, weekly-only weekdays, an end date that is actually in
 * the future, the watermark, the detach — lives in the service.
 *
 * ⚠️ THE OCCURRENCE-VS-SERIES DELETE FORK IS TWO ENDPOINTS, NOT A `scope`
 * PARAM, and this is the design doc's one open wiring choice, decided here.
 * "Just this block" is `POST /tasks/blocks/{block}/delete`, which already exists,
 * already removes exactly one row, and is already allowlisted with a sentence
 * saying so — the watermark is what keeps it deleted. "The whole series" is
 * {@see destroy()} below. A `scope=one|series` field on the block delete was the
 * alternative and is worse three ways: it makes one endpoint's blast radius
 * depend on a string, so a client that misspells `series` silently gets the
 * other act; it puts recurrence knowledge inside the blocks controller, which is
 * the split this file exists to avoid; and it would have one route needing two
 * different owner-scoped lookups. A2 has the rule id in hand either way — the ↻
 * badge it draws is read from the same `recurrence_id` — so the menu can call
 * whichever of the two the reader picked.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\TaskTimeBlockRecurrenceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

class TimeBlockRecurrenceController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * @param TaskTimeBlockRecurrenceService $series
     */
    public function __construct(private readonly TaskTimeBlockRecurrenceService $series)
    {
    }

    /**
     * Cut a series from an existing block, which becomes its template.
     *
     * POST /tasks/blocks/{block}/repeat
     *
     * ⚠️ EXACTLY THE FOUR KEYS THE SERVICE READS, AND NOTHING COERCED AHEAD OF
     * IT — TimeBlockController::store()'s posture. `assertFrequency()`,
     * `assertInterval()`, `assertWeekdays()` and `assertEndsOn()` are themselves
     * the refusal for a wrong shape, so casting here would only hide the mistake
     * a caller made.
     *
     * ⚠️ NO TEMPLATE FIELDS ACCEPTED. The block IS the template — its task or
     * title, its start time and its length are copied off the row, not read off
     * this request. A caller cannot repeat one morning as a different morning.
     *
     * @param Request $request
     * @param int $block
     * @return JsonResponse
     */
    public function store(Request $request, int $block): JsonResponse
    {
        try {
            $rule = $this->series->createFromBlock(
                $this->adminId(),
                $block,
                $request->only(['frequency', 'interval', 'weekdays', 'ends_on'])
            );
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        }

        return $this->ok(['recurrence' => $rule]);
    }

    /**
     * Change a rule, and redraw the future under it.
     *
     * POST /tasks/block-recurrences/{rule}/update
     *
     * ⚠️ THE SAME BODY AS {@see store()}, deliberately: a reader editing a
     * repeat is answering the same four questions they answered when they made
     * it, and a partial-update shape would make "clear the end date" ambiguous
     * with "leave it alone".
     *
     * @param Request $request
     * @param int $rule
     * @return JsonResponse
     */
    public function update(Request $request, int $rule): JsonResponse
    {
        try {
            $updated = $this->series->update(
                $this->adminId(),
                $rule,
                $request->only(['frequency', 'interval', 'weekdays', 'ends_on'])
            );
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        }

        return $this->ok(['recurrence' => $updated]);
    }

    /**
     * Stop a series: the rule, and every occurrence of it still to come.
     *
     * POST /tasks/block-recurrences/{rule}/delete
     *
     * ⚠️ NO InvalidArgumentException TO CATCH. The service's `deleteSeries()`
     * takes an id and has nothing to refuse about one — its only declared
     * failure is ModelNotFoundException, left to the framework like every
     * by-id method in TimeBlockController.
     *
     * @param int $rule
     * @return JsonResponse
     */
    public function destroy(int $rule): JsonResponse
    {
        $this->series->deleteSeries($this->adminId(), $rule);

        return $this->ok();
    }

    /**
     * Turn a refusal from the validation layer into a response.
     *
     * ⚠️ THE SHAPE {@see TimeBlockController::refused()} USES, for its reason:
     * a caller must not be able to tell from the response alone that this wave
     * refuses with InvalidArgumentException where the product's older writers
     * refuse with TaskRuleViolation. A local copy rather than widening
     * `ResolvesTaskAccess::ruleBroken()`, which every other controller using
     * that trait still relies on meaning, specifically, "a broken product
     * invariant".
     *
     * @param InvalidArgumentException $e
     * @return JsonResponse
     */
    private function refused(InvalidArgumentException $e): JsonResponse
    {
        return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
    }
}
