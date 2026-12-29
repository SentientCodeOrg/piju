<?php

/**
 * Trash Controller
 *
 * The deleted tasks a reader can still get back, and the act of getting one
 * back. Two ways in: `/tasks/trash` across every space this admin may read, and
 * a board's own `?view=trash` for the same list narrowed to it.
 *
 * ⚠️ LISTING NEEDS ONLY VIEW RIGHTS; RESTORING NEEDS EDIT. Seeing that a task
 * was deleted discloses nothing a reader of that space did not already have —
 * they could see the task before it went. Putting it back is a write, and is
 * gated exactly like the delete it undoes.
 *
 * ⚠️ AND SO IS DELETING IT FOR GOOD. `purge`, `bulk` and `empty` close the
 * retention window early: files unlinked, rows gone, no undo of any kind
 * afterwards. They are gated on EDIT — the same right as the delete they
 * finalise — and every one of them re-checks that right per task inside
 * {@see TaskTrashService}, because a selection spans boards the reader holds
 * different roles on.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\TrashBulkRequest;
use App\Services\SpaceFilters;
use App\Services\TaskAccessDenied;
use App\Services\TaskRuleViolation;
use App\Services\TaskTrashService;
use Inertia\Inertia;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class TrashController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * @param TaskTrashService $trash
     */
    public function __construct(private readonly TaskTrashService $trash)
    {
    }

    /**
     * Everything deleted that this admin may see.
     *
     * GET /tasks/trash — optionally `?q=`.
     *
     * ⚠️ THE FIRST SCREEN IN THIS PRODUCT DRAWN BY REACT. Phase 2 of
     * dev-docs/2026-09-05-pijuapp-react-frontend.md: the controller, the
     * middleware, the tenant context, the lens and the routes are unchanged —
     * `view()` became `Inertia::render()` and nothing else about the request
     * moved. That is the whole reason Inertia was chosen over a JSON SPA.
     *
     * ⚠️ NO `translations` PROP ANY MORE. The Blade page passed the entire
     * `app.js` group into the payload so that `window.t` could resolve it; the
     * React tree reads the same `TasksT` the layout already loaded, from
     * `resources/js/lang/{locale}.js`. One projection, not a second copy in
     * every page's `data-page` attribute.
     *
     * ⚠️ THE `/api/v1/trash` MOUNT ANSWERS THE SAME LIST AS JSON — the phone's
     * bin, `StatsController::show()`'s rule: one read, two transports. The
     * chrome keys stay the Inertia page's; a device draws its own.
     *
     * @param Request $request
     * @return InertiaResponse|JsonResponse
     */
    public function index(Request $request): InertiaResponse|JsonResponse
    {
        if ($request->routeIs('api.*')) {
            // ⚠️ `space_id` NARROWS THE JSON MOUNT TOO, RESOLVED THROUGH
            // `findSpaceOr404()` LIKE `empty()` DOES BELOW — never trusted
            // bare, or a board this reader cannot see would narrow (and so
            // name) somebody else's bin. Absent, this is the phone's own
            // unscoped read; present, it is the desktop board tab's own bin
            // (T's `forSpace` equivalent — there is no Inertia route to reuse
            // for JSON).
            $spaceId = $request->query('space_id');
            $space = $spaceId === null || $spaceId === '' ? null : $this->findSpaceOr404((int) $spaceId);
            $bin = $this->bin($request, $space === null ? null : (int) $space->id);

            return $this->ok(['items' => ($bin['items'])()] + $bin);
        }

        return $this->screen($request, null);
    }

    /**
     * The same list, narrowed to one board.
     *
     * GET /tasks/{space}?view=trash — routed here by SpaceController.
     *
     * @param Request $request
     * @param int $space
     * @return InertiaResponse
     */
    public function forSpace(Request $request, int $space): InertiaResponse
    {
        return $this->screen($request, $this->findSpaceOr404($space));
    }

    /**
     * The bin, for the whole account or for one board.
     *
     * ⚠️ ONE METHOD BECAUSE THE TWO ENTRY POINTS DIFFER BY ONE ARGUMENT. They
     * were two copies of the same payload, and the pair had already drifted
     * once: whichever one a reader was looking at is the one somebody edited.
     *
     * ⚠️ `items` IS PARTIAL-RELOADABLE AND THE REST IS NOT, deliberately. Every
     * act on this page ends in `router.reload({ only: ['items'] })`, so the
     * list is re-queried while the search term, the board and the retention
     * window — none of which an act can change — are not asked for again.
     *
     * ⚠️ AND THE MASTHEAD IS DRAWN FROM `items` TOO, SO IT CANNOT DRIFT. It was
     * Blade until Phase 3 and had to be corrected by hand after every act —
     * `trash.js` rewrote `[data-trash-total]`, and so did this screen — because
     * an Inertia visit does not re-render the root view. It portals into the
     * application's bar now and re-renders with the list.
     *
     * @param Request $request
     * @param object|null $space
     * @return InertiaResponse
     */
    private function screen(Request $request, ?object $space): InertiaResponse
    {
        $spaceId = $space === null ? null : (int) $space->id;

        return Inertia::render('Trash', $this->bin($request, $spaceId) + [
            'space' => $space === null ? null : [
                'id' => $spaceId,
                'name' => (string) $space->name,
                'path' => space_path($space),
            ],

            // ⚠️ CHROME, READ BY `resources/views/inertia.blade.php`. A Blade
            // page says these in its own `@extends`; an Inertia page has no
            // file there to say them in.
            //
            // ⚠️ AND `url` IS HERE SO THE CHROME CAN FOLLOW THE SCREEN. The
            // rail and the tab were drawn by Blade when the document loaded and
            // an Inertia visit never re-renders them; the screen corrects them
            // from this. See resources/js/web/chrome/useChrome.ts.
            'title' => __('app.trash'),
            'bodyClass' => 'tasks-page',
            'url' => $request->getPathInfo(),
        ]);
    }

    /**
     * What the bin holds for this reader, and the three facts drawn beside it
     * — the page's props and the phone's answer alike.
     *
     * @param Request $request
     * @param int|null $spaceId
     * @return array{items: \Closure, term: string|null, retentionDays: int, maxSearch: int}
     */
    private function bin(Request $request, ?int $spaceId): array
    {
        $term = $this->term($request);

        return [
            'items' => fn (): array => $this->trash->deletedFor($this->adminId(), $spaceId, $term, !$request->routeIs('api.*') || $this->withNotes($request), !$request->routeIs('api.*') || $this->withTasks($request)),
            'term' => $term,
            'retentionDays' => (int) config('tasks.purge_retention_days', 90),
            'maxSearch' => SpaceFilters::MAX_SEARCH,
        ];
    }

    /**
     * Whether this client asked for notes: `kinds=task,note` (or `kinds[]=note`).
     *
     * ⚠️ THE GATE ON EVERY VERB OF THE JSON MOUNT (the web screen draws notes
     * and always lists them; its writes still name `kinds`). Listing, bulk and empty touch notes only when
     * this is true, so a phone that never drew a note never purges one. {@see withTasks()} is the mirror.
     */
    private function withNotes(Request $request): bool
    {
        return in_array('note', $this->kinds($request), true);
    }

    /**
     * Whether this client asked for tasks: `kinds` absent (an old phone: tasks only) or naming `task`.
     * `kinds=note` is notes alone — on the JSON mount `kinds` means exactly the kinds listed.
     */
    private function withTasks(Request $request): bool
    {
        return $request->input('kinds') === null || in_array('task', $this->kinds($request), true);
    }

    /** @return array<int, string> */
    private function kinds(Request $request): array
    {
        $kinds = $request->input('kinds');
        $kinds = is_string($kinds) ? explode(',', $kinds) : (is_array($kinds) ? $kinds : []);

        return array_map('trim', array_filter($kinds, 'is_string'));
    }

    /**
     * The words to narrow the bin by, if any.
     *
     * ⚠️ THE SAME `q` AND THE SAME CEILING AS THE PRODUCT'S SEARCH. A reader
     * reaches this page from a search that found nothing — the empty result
     * links here carrying its own term — so the two have to accept the same
     * parameter and cut it at the same length, or a long term would find
     * something on one screen and nothing on the other.
     *
     * ⚠️ AND AN EMPTY STRING IS NOT A SEARCH. `?q=` is what a submitted empty
     * box sends; treated as a term it would be a LIKE '%%' over the bin, and
     * every "did you search?" branch on the page would answer yes.
     *
     * ⚠️ NOR IS AN ARRAY, and the `is_string` is what says so —
     * {@see SpaceFilters::readSearch()} opens with the same line. `?q[]=x`
     * hands a PHP array to this method; cast, it emits an "Array to string
     * conversion" warning into the log and searches the bin for the literal
     * word "Array", which then reads on screen as a search the reader made.
     *
     * ⚠️ mb_substr, NOT substr, for readSearch()'s reason: half a multi-byte
     * character is a byte sequence MySQL will not match and PHP will not print.
     *
     * @param Request $request
     * @return string|null
     */
    private function term(Request $request): ?string
    {
        $raw = $request->query('q');

        if (!is_string($raw)) {
            return null;
        }

        $raw = trim($raw);

        return $raw === '' ? null : mb_substr($raw, 0, SpaceFilters::MAX_SEARCH);
    }

    /**
     * Put a task back.
     *
     * POST /tasks/items/{task}/restore
     *
     * ⚠️ POST and not GET. The CSRF check covers a POST and exempts a GET
     * (`isReading()`), so a state-changing route reachable by GET would be a
     * one-click CSRF — the rule the whole product follows.
     *
     * ⚠️ THE WORKSPACE FOLLOWS THE ROW. TaskTrashService resolves each task and
     * calls TenantContext::actIn() before writing; sibling controllers do it
     * through ResolvesTaskAccess, while trash routes resolve through the service
     * because restoring needs withTrashed() and bulk spans workspaces.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function restore(int $task): JsonResponse
    {
        try {
            $restored = $this->trash->restore($task, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'task_id' => (int) $restored->id,
            'space_id' => (int) $restored->space_id,
            'title' => (string) $restored->title,
        ]);
    }

    /**
     * Delete one task in the bin for good.
     *
     * POST /tasks/items/{task}/purge
     *
     * ⚠️ IRREVERSIBLE. It runs the same hard delete `tasks:purge-deleted` runs,
     * so there is nothing left to restore afterwards — not the rows, not the
     * uploaded files. POST for the reason every write here is: with CSRF
     * globally disabled a GET would make this a one-click, no-undo delete from
     * any page on the internet.
     *
     * @param int $task
     * @return JsonResponse
     */
    public function purge(int $task): JsonResponse
    {
        try {
            $result = $this->trash->purgeOne($task, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        // ⚠️ IT ASKS WHETHER *THIS* TASK WENT, not whether anything did. The
        // live-child guard holds back a task and every ancestor of it, so a
        // delete can take a sibling branch and leave the one the reader clicked
        // exactly where it was — and a count of rows deleted is non-zero in
        // precisely that case. Answering 200 there had the screen remove a row
        // that was still in the bin and would reappear on the next load.
        if (!$result['purged']) {
            return $this->ruleBroken(TaskRuleViolation::taskNotPurgeable());
        }

        return $this->ok(['task_id' => $task, 'tasks' => $result['tasks']]);
    }

    /**
     * Put a note back. POST /tasks/notes/{note}/restore, /v1/notes/{note}/restore.
     *
     * @param int $note
     * @return JsonResponse
     */
    public function restoreNote(int $note): JsonResponse
    {
        try {
            $restored = $this->trash->restoreNote($note, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'note_id' => (int) $restored->id,
            'space_id' => (int) $restored->space_id,
            'title' => (string) $restored->title,
        ]);
    }

    /**
     * Delete one note in the bin for good. POST .../notes/{note}/purge.
     *
     * @param int $note
     * @return JsonResponse
     */
    public function purgeNote(int $note): JsonResponse
    {
        try {
            $result = $this->trash->purgeNoteOne($note, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        if (!$result['purged']) {
            return $this->ruleBroken(TaskRuleViolation::taskNotPurgeable());
        }

        return $this->ok(['note_id' => $note]);
    }

    /**
     * Restore or permanently delete a selection.
     *
     * POST /tasks/trash/bulk
     *
     * ⚠️ PARTIAL SUCCESS IS THE ANSWER, not an error. The bin spans every board
     * this reader can see and they hold different roles on them, so the tally
     * says how many went and the first refusal says why the rest did not.
     *
     * @param TrashBulkRequest $request
     * @return JsonResponse
     */
    public function bulk(TrashBulkRequest $request): JsonResponse
    {
        $ids = $this->withTasks($request) ? (array) $request->validated('task_ids', []) : [];
        $action = (string) $request->validated('action');

        try {
            $noteIds = $this->withNotes($request) ? (array) $request->validated('note_ids', []) : [];

            $result = $action === TaskTrashService::PURGE
                ? $this->trash->purgeMany($ids, $this->adminId(), null, $noteIds)
                : $this->trash->restoreMany($ids, $this->adminId(), $noteIds);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['action' => $action] + $result);
    }

    /**
     * Empty the bin.
     *
     * POST /tasks/trash/empty
     *
     * ⚠️ THIS ADMIN'S BIN, not the table. The service works from the same
     * access-scoped list the screen draws, so a board they have no role on is
     * untouched — "empty" is a claim about the page.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function empty(Request $request): JsonResponse
    {
        // ⚠️ THE SPACE IS RESOLVED THROUGH THE VISIBILITY SCOPE FIRST. It
        // arrives in the payload, so an unresolved id would let a board this
        // admin cannot see narrow — and therefore name — somebody else's bin.
        $spaceId = $request->input('space_id');
        $space = $spaceId === null || $spaceId === '' ? null : $this->findSpaceOr404((int) $spaceId);

        $result = $this->trash->emptyTrash($this->adminId(), $space === null ? null : (int) $space->id, $this->withNotes($request), $this->withTasks($request));

        return $this->ok($result);
    }
}
