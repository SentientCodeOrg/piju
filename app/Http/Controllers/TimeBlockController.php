<?php

/**
 * Time Block Controller
 *
 * Where a reader plans time against their own day — a personal claim on a
 * stretch of one day, sitting beside the deadline chip rather than inside
 * it. See dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md.
 *
 * ⚠️ PERSONAL, LIKE PINS, GOALS AND THE GOOGLE ACCOUNT — SO NO `,edit` ON ANY
 * OF THE FIVE ACTS BELOW. {@see \App\Services\TaskTimeBlockService}
 * scopes every read and write to `WHERE user_id = ?`; there is no
 * cross-admin path for this table at all, so a block is the caller's own
 * regardless of role — a viewer-role admin plans their own reading exactly
 * as an editor does. `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and
 * `ModuleWritesRequireEditTest` both carry the reason.
 *
 * ⚠️ HTTP ONLY. Every rule a block obeys — the owner match, 404 never 403,
 * the 5-minute snap, the midnight clamp, task-visibility on create — lives
 * in {@see \App\Services\TaskTimeBlockService}, the one writer. This
 * class shapes a request into the service's plain arguments and a thrown
 * refusal into a response, nothing else.
 *
 * ⚠️ `{block}` IS A PLAIN INT, NEVER ROUTE-MODEL-BOUND. Binding it to
 * `TimeBlock $block` would 404 a missing id before the service ever ran
 * — but for a WRONG OWNER it would not, because implicit binding knows
 * nothing about `user_id`. `TaskTimeBlockService::ownBlockOrFail()` matches
 * the id AND the owner in one query, which is the single gate every by-id
 * method below relies on; the id travels through untouched so that stays
 * true.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Concerns\ReadsScalarRequestInput;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\TaskTimeBlockService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

class TimeBlockController extends Controller
{
    use ResolvesTaskAccess;
    use ReadsScalarRequestInput;

    /**
     * @param TaskTimeBlockService $blocks
     */
    public function __construct(private readonly TaskTimeBlockService $blocks)
    {
    }

    /**
     * Plan a new block on the caller's own day.
     *
     * POST /tasks/blocks
     *
     * ⚠️ EXACTLY THE SIX KEYS THE SERVICE READS, and nothing coerced ahead
     * of it: `assertExactlyOneOfTaskOrTitle()`, `requireString()` and
     * `requireInt()` are themselves the refusal for a wrong shape, so
     * casting here would only hide the mistake a caller made.
     *
     * ⚠️ `client_token` IS ACCEPTED AND NEVER TRUSTED AS AN IDENTITY, the
     * same posture `TaskRequest` takes towards the tasks column. It is an
     * opaque string the client mints for ONE create attempt, and all it does
     * is let {@see TaskTimeBlockService::create()} tell a RETRY of that
     * attempt from a second block somebody meant to plan. It authorises
     * nothing: the lookup behind it is scoped to the session's own admin, and
     * the only way to know a token is to have minted it.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function store(Request $request): JsonResponse
    {
        try {
            $block = $this->blocks->create($this->adminId(), $request->only([
                'task_id', 'title', 'block_date', 'start_time', 'duration_minutes', 'client_token',
            ]));
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        }

        return $this->ok(['block' => $block]);
    }

    /**
     * Move a block to a different day and time, its length unchanged.
     *
     * POST /tasks/blocks/{block}/move
     *
     * @param Request $request
     * @param int $block
     * @return JsonResponse
     */
    public function move(Request $request, int $block): JsonResponse
    {
        try {
            $moved = $this->blocks->move(
                $this->adminId(),
                $block,
                $this->scalarInput($request, 'block_date'),
                $this->scalarInput($request, 'start_time')
            );
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        }

        return $this->ok(['block' => $moved]);
    }

    /**
     * Change a block's length, its day unchanged.
     *
     * POST /tasks/blocks/{block}/resize
     *
     * ⚠️ `start_time` IS OPTIONAL AND IS THE HEAD'S HALF. The agenda has two
     * resize edges: the foot sends a length alone and the start stays put, and
     * the head sends both because pulling it holds the far END still and moves
     * the beginning. One body rather than a `/move` and a `/resize` in
     * sequence — see {@see \App\Services\TaskTimeBlockService::resize()}
     * for why two writes for one drag is the wrong shape.
     *
     * @param Request $request
     * @param int $block
     * @return JsonResponse
     */
    public function resize(Request $request, int $block): JsonResponse
    {
        // ⚠️ NOT intValue(), which coerces — `30.9` would truncate to 30 and
        // save, where store()'s requireInt() refuses the same field for the
        // same caller. The service's resize() is typed int, so the whole-ness
        // check has to live on this side of the call; the shape and the
        // message mirror TaskTimeBlockService::requireInt() exactly — the
        // same `__()` key, so the two copies cannot drift into two sentences
        // for one rule.
        $raw = $request->input('duration_minutes');

        if (!is_int($raw) && !(is_string($raw) && preg_match('/^-?\d+$/', $raw) === 1)) {
            return $this->refused(new InvalidArgumentException(
                __('app.time_block_err_whole', ['field' => 'duration_minutes'])
            ));
        }

        // ⚠️ ABSENT AND NULL BOTH MEAN "LEAVE THE START WHERE IT IS", which is
        // what a foot resize means and what every caller written before the
        // head existed sends. `scalarInput()` would flatten a missing key to
        // `''` and the service would refuse that as a malformed clock face, so
        // the presence test has to come first — and it is asked of the VALUE
        // rather than of `has()`, because a JSON body carrying an explicit
        // `"start_time": null` is the same instruction as one carrying none.
        $start = $request->input('start_time') === null
            ? null
            : $this->scalarInput($request, 'start_time');

        try {
            $resized = $this->blocks->resize($this->adminId(), $block, (int) $raw, $start);
        } catch (InvalidArgumentException $e) {
            return $this->refused($e);
        }

        return $this->ok(['block' => $resized]);
    }

    /**
     * Mark a block done, or undo that.
     *
     * POST /tasks/blocks/{block}/complete
     *
     * ⚠️ NO InvalidArgumentException TO CATCH.
     * {@see TaskTimeBlockService::complete()} takes a plain bool and has
     * nothing to refuse about one — its only declared failure is
     * ModelNotFoundException, left to the framework like every other by-id
     * method here.
     *
     * ⚠️ `boolean()`, NOT a required field. Absent means false — the box
     * un-ticked — which is exactly what a plain checkbox POST needs, unlike
     * `include_subtasks` elsewhere in this product, where `?? true` would
     * have silently flipped a caller who forgot the key.
     *
     * ⚠️ AND THE ANSWER SAYS WHETHER ANYTHING ACTUALLY CHANGED, additively —
     * `changed` is true exactly on the null→set transition, and false for an
     * untick, for a tick of something already ticked, and for any replay of
     * either. The block menu's "log the minutes this planned" offer hangs off
     * it: `completed_at` being SET says the block is done, which is also true
     * of a block that has been done since Tuesday, so gating on that alone
     * let an untick-and-retick file the same planned hour twice.
     *
     * ⚠️ COMPUTED HERE, FROM THE MODEL, rather than by widening the service's
     * return. `TaskTimeBlockService::complete()` keeps an existing timestamp
     * instead of writing a fresh `now()` — see its docblock, where the
     * coupling is stated from the other end — so `completed_at` is dirty on
     * the transition and on nothing else, and Eloquent's own `wasChanged()`
     * is the answer. `$done &&` is what separates the two directions: an
     * untick changes the same attribute and must not offer anything.
     *
     * ⚠️ AND SINCE PHASE 10 IT ALSO SAYS WHETHER THE HOUR IS ALREADY FILED.
     * `changed` closes the "ticked since Tuesday" hole and nothing else: an
     * untick and a re-tick really are a fresh null→set transition, so the offer
     * came back and the same planned hour could be logged twice by somebody who
     * changed their mind twice. `already_logged` is the other half —
     * {@see TaskTimeBlockService::hasLoggedTime()} asks whether any live time
     * entry names this block — and the two together give the shape the design
     * doc argued for: tick → offer, untick → re-tick → no offer once the
     * minutes are on the books, and STILL an offer where the first one was
     * declined, because a declined offer leaves no entry and a reader is
     * allowed to change their mind the other way.
     *
     * ⚠️ A READ INSIDE A WRITE'S ANSWER, AND IT IS GUARDED LIKE A READ. Every
     * other read of this wave's tables degrades rather than throwing — the
     * planner's sliver, the feed, the Stats panel — because a deploy checks out
     * code before it migrates, and `block_id` came with `task_time_blocks` in
     * one wave. The WRITE above keeps no such guard and must not: it should
     * fail loudly rather than pretend it saved. So the tick lands either way,
     * and inside that window the fact is simply absent — which the browser
     * already reads as "nothing to suppress on", exactly as it reads an older
     * server's missing `changed`. Absent is the safe half of both bargains.
     *
     * ⚠️ AND IT IS ONLY ASKED ON A TICK THAT TRANSITIONED. Off the transition
     * the offer is refused by `changed` alone, so a second query per untick
     * would buy nothing — and `$wanted &&` keeps the two facts answering the
     * same act rather than drifting apart.
     *
     * @param Request $request
     * @param int $block
     * @return JsonResponse
     */
    public function complete(Request $request, int $block): JsonResponse
    {
        $wanted = $request->boolean('done');
        $done = $this->blocks->complete($this->adminId(), $block, $wanted);
        $changed = $wanted && $done->wasChanged('completed_at');

        return $this->ok([
            'block' => $done,
            'changed' => $changed,
            'already_logged' => $changed && $this->alreadyLogged((int) $done->id),
            // ⚠️ WHETHER THE OFFER THAT FOLLOWS COULD LAND, decided here
            // because here is where the task is known. Filing the planned
            // minutes writes a time entry AGAINST THE TASK and needs edit on
            // it; ticking the BLOCK is the reader's own row and does not. The
            // browser used to gate the offer on a page-wide `data-menu-log-time`
            // alone, which is the reader's Settings › Focus box AND
            // canEditApp() -- and canEditApp() is membership here, so it
            // said yes to a space viewer whose log would then be refused.
            //
            // ⚠️ ONLY ON A TICK THAT TRANSITIONED, `$changed &&`, on the same
            // terms as `already_logged` beside it: off the transition there is
            // no offer for this to gate, and the read would be bought for
            // nothing. Absent reads as false in the browser, which is the safe
            // half of the same additive bargain the two facts above take.
            'can_log' => $changed && $this->mayLogAgainst($done),
        ]);
    }

    /**
     * Whether this reader may file minutes against the block's task.
     *
     * ⚠️ THE TASK'S ANSWER, AND A BARE BLOCK HAS NONE. A block with no task is
     * a claim on an hour and there is nothing to log against, so the offer is
     * refused before any right is asked about.
     *
     * @param \App\Models\TimeBlock $done
     * @return bool
     */
    private function mayLogAgainst($done): bool
    {
        if ($done->task_id === null) {
            return false;
        }

        $task = \App\Models\Task::visibleTo($this->adminId())
            ->where('id', (int) $done->task_id)
            ->first();

        // ⚠️ COMMENTER, NOT EDITOR. TaskTimeService::log() asks for view then
        // comment and nothing more, so gating the offer on editability would
        // withhold it from somebody whose log would have been accepted.
        return $task !== null && $this->access()->canCommentTask($task, $this->adminId());
    }

    /**
     * Whether minutes are already filed against this block, answering `false`
     * on an instance where the column is not there yet.
     *
     * ⚠️ THE POSTURE {@see \App\Http\Controllers\PlannerController} TAKES
     * for the same wave's tables, and `false` is the honest degradation rather
     * than a quiet lie: with no `block_id` column nothing can have been filed
     * against a block, so "not logged" is exactly right, and the suppression
     * appears on its own the moment the migration lands.
     *
     * ⚠️ `use Throwable` — a bare `catch (Throwable)` inside a namespace catches
     * `App\Http\Controllers\Throwable`, which is nothing, and the guard
     * never fires. Spelt root-relative here for the same reason.
     *
     * @param int $blockId
     * @return bool
     */
    private function alreadyLogged(int $blockId): bool
    {
        try {
            return $this->blocks->hasLoggedTime($this->adminId(), $blockId);
        } catch (\Throwable $e) {
            return false;
        }
    }

    /**
     * Remove a block.
     *
     * POST /tasks/blocks/{block}/delete
     *
     * @param int $block
     * @return JsonResponse
     */
    public function destroy(int $block): JsonResponse
    {
        $this->blocks->delete($this->adminId(), $block);

        return $this->ok();
    }

    /**
     * Turn a refusal from the validation layer into a response.
     *
     * ⚠️ THE SAME SHAPE AS {@see ResolvesTaskAccess::ruleBroken()}, on
     * purpose — a caller must not be able to tell, from the response alone,
     * that this product's newest writer refuses with InvalidArgumentException
     * where every older one refuses with TaskRuleViolation (see
     * TaskTimeBlockService's class docblock for why). A local copy rather
     * than widening ruleBroken()'s own signature, which every other
     * controller using that trait still relies on meaning, specifically, "a
     * broken product invariant".
     *
     * @param InvalidArgumentException $e
     * @return JsonResponse
     */
    private function refused(InvalidArgumentException $e): JsonResponse
    {
        return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
    }
}
