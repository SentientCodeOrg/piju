<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Task;
use App\Models\Space;
use App\Services\AssigneeHasNoAccess;
use App\Services\SpaceGlyph;
use App\Services\FollowerHasNoAccess;
use App\Services\AssigneeWouldLoseAccess;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskRuleViolation;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * The half of access control that middleware cannot do.
 *
 * `auth` gates the route, and `tenant.admin` gates the workspace's own
 * settings. Neither can see the ROW, so the space role is checked here — and
 * the translation from a refusal into an HTTP status is the part worth being
 * careful about.
 *
 * ⚠️ IT NAMED `module:module_tasks` and `permission:module_tasks_edit` UNTIL
 * SOMEBODY LOOKED. Neither alias is registered, so a route asking for one would
 * throw when matched rather than gate anything — and the module view/edit split
 * they came from did not survive the extraction from Sentient OS.
 *
 * ⚠️ NO ROLE AT ALL IS 404, NOT 403. A 403 says "this exists and you may not
 * have it", which for a private space discloses the one fact it is meant to
 * keep: that it is there. 403 is only for somebody who can already see the
 * space and asked for something above their role.
 *
 * @package App\Http\Controllers\Concerns
 */
trait ResolvesTaskAccess
{
    /**
     * The signed-in admin.
     *
     * @return int
     */
    protected function adminId(): int
    {
        return (int) Auth::id();
    }

    /**
     * @return TaskAccessService
     */
    protected function access(): TaskAccessService
    {
        return app(TaskAccessService::class);
    }

    /**
     * A space the signed-in admin may read, or a 404.
     *
     * Resolved through the scope rather than by loading and then checking, so
     * an invisible space and a missing one are indistinguishable from outside.
     *
     * @param int $spaceId
     * @return Space
     * @throws NotFoundHttpException
     */
    protected function findSpaceOr404(int $spaceId): Space
    {
        $space = Space::visibleTo($this->adminId())->find($spaceId);

        if ($space === null) {
            throw new NotFoundHttpException();
        }

        // ⚠️ THE WORKSPACE FOLLOWS THE ROW FROM HERE ON. These two methods
        // are where every controller learns which space or task a request is
        // about, which makes them the only place that can answer it — the
        // session cannot. See TenantContext::actIn() for why the alternative,
        // widening the write policies, files a task's history under the wrong
        // workspace instead of refusing it.
        TenantContext::actIn((int) $space->tenant_id);

        return $space;
    }

    /**
     * Send a reader standing at a board's OLD NAME to its current one.
     *
     * A board is at `/spaces/13-marketing-site`, and the name in that segment
     * is decoration — {@see SpacePath::id()} reads the digits and drops the
     * rest, so `/spaces/13`, `/spaces/13-marketing-site` and every slug the
     * board carried before it was renamed all resolve to it and all keep
     * working forever. A link sent last year is not a broken link; it is a link
     * that arrives at the right board wearing the wrong name, and this corrects
     * the name.
     *
     * ⚠️ THE BARE NUMBER IS SERVED, NOT REDIRECTED, and that is the difference
     * between a second address and a redirect tax. `/spaces/13` is what
     * `$spaceRoot` builds — every form action and fetch on a board page — and
     * what the legacy `/13` rules land on; bouncing it would put an extra round
     * trip in front of a great deal of ordinary traffic to correct an address
     * nobody is reading. Every link a reader NAVIGATES by is built with
     * `space_path()` and already carries the name, so the address bar shows it
     * without anything having to be corrected.
     *
     * ⚠️ AFTER `findSpaceOr404()`, NEVER BEFORE IT. The redirect spells the
     * board's name into a `Location` header, so it may only be built once the
     * access check has said this reader may know the name. That is also why the
     * legacy `/{space}` rules in `routes/app.php` redirect to the bare number
     * and leave the naming to this.
     *
     * ⚠️ AND THE QUERY STRING COMES WITH IT. The reader is standing on a
     * filtered, sorted, grouped view; dropping `?view=calendar&q=…` on the way
     * past would turn a link somebody sent into the wrong screen, silently.
     *
     * @param Request $request
     * @param Space $space
     * @param int $segment Which path segment holds the id — 2 for
     *        `/spaces/{space}` and everything under it.
     * @return RedirectResponse|null Null where the address needs no correcting,
     *         which is the overwhelmingly common case.
     */
    protected function canonicalSpaceRedirect(
        Request $request,
        Space $space,
        int $segment = 2
    ): ?RedirectResponse {
        $given = (string) $request->segment($segment);
        $wanted = SpacePath::segment((int) $space->id, $space->name);
        $id = (string) (int) $space->id;

        // The number on its own is an address of the board's, not a stale
        // spelling of one — see the note above.
        if ($given === $wanted || $given === $id) {
            return null;
        }

        // ⚠️ AND A PATH THAT DOES NOT NAME THE BOARD AT ALL IS NOT A STALE
        // SPELLING OF ONE. `SpaceSettingsController::show()` serves both
        // `/spaces/13/settings` and `/mine/settings` — the personal board is
        // reached by a name rather than by its id — so without this the second
        // one saw `settings` where it expected `13`, called it stale, and
        // redirected the My tasks settings screen to a board path nobody asked
        // for. Found by MyTasksWorkspaceLensTest, which is the only place that
        // asks for that screen.
        if (!str_starts_with($given, $id . '-')) {
            return null;
        }

        $path = $request->path();
        $parts = explode('/', $path);
        $parts[$segment - 1] = $wanted;

        $query = $request->getQueryString();

        return redirect('/' . implode('/', $parts) . ($query === null ? '' : '?' . $query), 301);
    }

    /**
     * A task the signed-in admin may read, or a 404.
     *
     * @param int $taskId
     * @return Task
     * @throws NotFoundHttpException
     */
    protected function findTaskOr404(int $taskId): Task
    {
        $task = Task::visibleTo($this->adminId())->find($taskId);

        if ($task === null) {
            throw new NotFoundHttpException();
        }

        // The workspace follows the row; see findSpaceOr404() above.
        TenantContext::actIn((int) $task->tenant_id);

        return $task;
    }

    /**
     * Turn a refusal from the service layer into a response.
     *
     * @param TaskAccessDenied $e
     * @return JsonResponse
     * @throws NotFoundHttpException When the admin cannot see the space at all.
     */
    protected function denied(TaskAccessDenied $e): JsonResponse
    {
        if (!$e->hadAnyRole) {
            // Never 403 here: it would confirm the space exists.
            throw new NotFoundHttpException();
        }

        return response()->json(['success' => false, 'error' => $e->getMessage()], 403);
    }

    /**
     * Turn a broken invariant into a response.
     *
     * @param TaskRuleViolation $e
     * @return JsonResponse
     */
    protected function ruleBroken(TaskRuleViolation $e): JsonResponse
    {
        return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
    }

    /**
     * Refuse an assignment, and tell the caller who to add.
     *
     * The assignee id travels back so the UI can offer "add them to this
     * space" — the deliberate extra click that stands in for Asana's silent
     * auto-add.
     *
     * @param AssigneeHasNoAccess $e
     * @return JsonResponse
     */
    protected function assigneeRefused(AssigneeHasNoAccess $e): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => $e->getMessage(),
            'assignee_id' => $e->assigneeId,
            'space_id' => $e->spaceId,
            'can_be_added' => true,
        ], 422);
    }

    /**
     * Somebody cannot be put on a task they cannot read.
     *
     * ⚠️ THE SAME SHAPE AS assigneeRefused(), under its own name. The reader is
     * told which act was refused and about whom, and the id travels back so the
     * UI can offer "add them to a board this task is on" — the deliberate extra
     * click that stands in for Asana's silent auto-add.
     *
     * @param FollowerHasNoAccess $e
     * @return JsonResponse
     */
    protected function followerRefused(FollowerHasNoAccess $e): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => $e->getMessage(),
            'user_id' => $e->adminId,
            'space_id' => $e->spaceId,
            'can_be_added' => true,
        ], 422);
    }

    /**
     * A write that is waiting to be told to go on.
     *
     * ⚠️ **409, AND IT IS A REFUSAL TO WRITE RATHER THAN AN ERROR.** The act is
     * legal, the reader has not been told what it costs yet, and the retry
     * carries `confirm: true`. A 422 would be wrong — the payload is fine —
     * and a 403 would be wrong twice, because the actor is allowed. Two other
     * answers in this product now share the code and the reading of it: a
     * checklist box whose list moved under the page, and {@see conflicted()}.
     *
     * ⚠️ NOTHING HAS BEEN WRITTEN when this is answered. A warning that had
     * already done half the act would be a report rather than a question.
     *
     * @param AssigneeWouldLoseAccess $e
     * @return JsonResponse
     */
    protected function confirmNeeded(AssigneeWouldLoseAccess $e): JsonResponse
    {
        return response()->json([
            'success' => false,
            'needs_confirm' => true,
            'error' => $e->getMessage(),
            // Everybody at risk, not the first one found — see the exception.
            'assignees_at_risk' => $e->assignees,
            'space_id' => $e->spaceId,
        ], 409);
    }

    /**
     * A write whose fields did not all survive the state they landed in.
     *
     * Phase 4 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`.
     * The caller said what its edit was BASED on; some of those fields had
     * moved since, so those were refused and every other field in the same
     * request was written.
     *
     * ⚠️ **409, AND THE OFFLINE QUEUE IS WHAT DECIDES IT.**
     * `resources/js/offline-outbox.js`'s `classify()` sorts an answer into
     * three: 2xx is done and the entry is dropped in silence, 4xx (bar 401,
     * 408, 419, 425 and 429) is a decision the server has MADE — the entry is
     * dropped and REPORTED as refused — and 5xx is retryable. Read against
     * that, only one code is defensible:
     *
     *   - **2xx would hide it.** The queue would drop the entry quietly and the
     *     reader would never learn that the title they typed on a train was
     *     thrown away. A partial refusal answered as a success is the exact
     *     failure the conflict tray exists to prevent.
     *   - **5xx would loop.** Replaying the identical body with the identical
     *     stale base produces the identical conflict, for ever — and the queue
     *     drains in order and stops at the head, so one conflicted edit would
     *     block every write behind it until MAX_TRIES buried it twelve
     *     backoffs later.
     *   - **422 would lie about the payload**, which validated cleanly, and
     *     **403 would lie about the actor**, who was allowed. Neither is what
     *     happened.
     *
     * 409 is the one that says the request was fine and the STATE has moved,
     * and this product already answers it for exactly that: a checklist box
     * whose list changed under the page ({@see \App\Http\Controllers\TaskController::checkDescriptionBox()}),
     * and an assignment awaiting confirmation ({@see confirmNeeded()}).
     *
     * ⚠️ `success` IS false THOUGH MOST OF THE EDIT WAS WRITTEN, and that is
     * the safe way round. In this application `success` means "it did what was
     * asked", and it did not do all of it; a caller that checks nothing else
     * therefore fails closed and redraws, rather than believing a refused title
     * was saved. `applied` is what stops the answer being read as "nothing
     * happened" — the outbox reports a dropped entry as one refused write, so
     * the body is the only place the tray can learn that four of five fields
     * are safely on the server.
     *
     * ⚠️ AND BOTH VALUES TRAVEL, PER FIELD. `yours` is what was sent and
     * `theirs` is what the row holds, normalised the same way, so a person can
     * choose — and so the client can adopt `theirs` as its next `base` without
     * a second round trip to learn the value it was just told.
     *
     * @param array<int, array{field: string, yours: string|null, theirs: string|null}> $conflicts
     * @param array<int, string> $applied Field names that WERE written.
     * @param array<string, mixed> $payload The endpoint's own answer, unchanged.
     * @return JsonResponse
     */
    protected function conflicted(array $conflicts, array $applied = [], array $payload = []): JsonResponse
    {
        return response()->json([
            'success' => false,
            // A flag as well as the status, because a caller reading a parsed
            // body has no view of the code that carried it.
            'conflict' => true,
            'error' => __('app.edit_conflict'),
            'applied' => array_values($applied),
            'conflicts' => array_values($conflicts),
        ] + $payload, 409);
    }

    /**
     * The shape every write in this application answers with.
     *
     * @param array<string, mixed> $payload
     * @return JsonResponse
     */
    protected function ok(array $payload = []): JsonResponse
    {
        return response()->json(['success' => true] + $payload);
    }

    /**
     * The boards of one workspace the signed-in admin may EDIT, unarchived, as
     * a picker draws them — shared by the task's and the note's "move/add to a
     * space" menus, so the two cannot come to disagree about a board's face.
     *
     * ⚠️ EDIT, not merely see: offering a board they can only read is offering
     * a refusal.
     *
     * @param int $tenantId The workspace — a caller states why it is only one.
     * @param array<int, int> $exclude Boards already holding the row.
     * @return array<int, array<string, mixed>>
     */
    protected function editableSpaceOptions(int $tenantId, array $exclude): array
    {
        $adminId = $this->adminId();

        // access-checked: Space::visibleTo() is the product's own scope, and
        // the editable filter below narrows it further.
        $spaces = Space::visibleTo($adminId)
            ->where('tenant_id', $tenantId)
            ->whereNull('archived_at')
            // ⚠️ EAGER, BECAUSE THE PICKER GROUPS BY TEAM NOW. Asking each
            // space for its grants inside the loop below is the N+1 this list
            // would notice first — `SpacesScreen` loads the same pair the same
            // way (`:194`) for the same reason.
            ->with(['teamGrants.team'])
            ->orderBy('name')
            ->get(['id', 'name', 'color', 'icon', 'personal_user_id', 'tenant_id']);

        $options = [];

        foreach ($spaces as $space) {
            if (in_array((int) $space->id, $exclude, true)) {
                continue;
            }

            if (!$this->access()->canEdit((int) $space->id, $adminId)) {
                continue;
            }

            $options[] = [
                'id' => (int) $space->id,
                // The personal board answers to a translated name everywhere
                // else in this product, so it does here too — inventing a second
                // word for one destination is how two screens disagree.
                'name' => $space->personal_user_id === null
                    ? (string) $space->name
                    : __('app.personal_space'),
                'color' => $space->color,
                // ⚠️ THE WHOLE FACE, from the one place that decides it. A
                // board can wear an emoji or a picture as well as a glyph, so a
                // payload carrying only the class describes a board that looks
                // like itself on every server-rendered screen and like a grey
                // rectangle here. Spread rather than listed: a client that
                // knows only `icon` still finds it, and still falls back to it.
                // {@see \App\Services\SpaceGlyph}.
                ...SpaceGlyph::payload($space),
                // ⚠️ EVERY TEAM THAT GRANTS THIS SPACE, NOT ONE "PRIMARY" — the
                // picker groups by team, and `SpacesScreen::groupByTeam()`
                // (`:683-725`) is the rule it follows: a space appears under
                // EACH of its teams, and one with no grant at all falls into a
                // "Not tied to a team" bucket the client draws last. Choosing a
                // single team here would be this screen inventing a second
                // answer to a question `/spaces` already answers.
                //
                // ⚠️ NO WORKSPACE SUFFIX, UNLIKE `/spaces`. That page spans
                // every workspace the reader is in and disambiguates two
                // "Engineering"s by naming theirs; this list is one workspace
                // by construction, so the suffix would be the same word on
                // every heading.
                'teams' => $space->teamGrants
                    ->filter(static fn ($grant): bool => $grant->team !== null)
                    ->unique(static fn ($grant): int => (int) $grant->team_id)
                    ->map(static fn ($grant): array => [
                        'id' => (int) $grant->team_id,
                        'name' => (string) $grant->team->name,
                    ])
                    ->values()
                    ->all(),
            ];
        }

        return $options;
    }
}
