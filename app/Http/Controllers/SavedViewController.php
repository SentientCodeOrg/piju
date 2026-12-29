<?php

/**
 * Saved View Controller
 *
 * Named arrangements of one board — "my overdue", "the design team's week" —
 * and which of them a bare board URL opens. The other half of the same
 * complaint {@see \App\Services\ViewState} answers: that remembers where
 * you WERE, this keeps where you meant to be.
 *
 * ⚠️ TWO FAMILIES OF ROUTES, ONE PER PICKER, AND THE SURFACE IS THE ROUTE.
 * `/tasks/spaces/{space}/views` writes board views; `/tasks/mine/views` writes
 * My Tasks views. It was one family for a day, with the mine-ness inferred
 * from "did the payload carry a scope, and is the space the caller's personal
 * one" — but `/tasks/mine` and the personal board's own page post the same
 * space id for the same admin, so the ONLY thing separating the two pickers
 * was which Blade template happened to render a `data-saved-scope` attribute.
 * A one-line template change would have silently rerouted every save. The
 * route now states the surface, the server enforces it, and a scope posted to
 * the board family is simply never read.
 *
 * ⚠️ PERSONAL, LIKE EVERY OTHER PREFERENCE IN THIS PRODUCT. A saved view is one
 * reader's row and changes nothing anybody else can see; the table has the
 * columns for sharing and the service refuses to write one.
 * {@see \App\Models\SavedView::SHARED}.
 *
 * ⚠️ POST ONLY, INCLUDING THE DELETE, which is the product's own shape — see
 * `/tasks/spaces/{space}/delete` beside these routes. The CSRF check exempts a
 * GET, so a state-changing GET is a one-click CSRF by construction —
 * `TaskRouteGuardTest` fails the build over a route answering a GET and a write
 * verb both.
 *
 * ⚠️ NOT GATED ON MODULE EDIT RIGHTS, like the preferences beside it. How
 * somebody arranges a board they may already open is not module data, and it
 * stores nothing they could not already see. The SPACE is checked on every
 * action all the same — through the same `visibleTo()` scope the board page
 * uses — so an id nobody can see is a 404 rather than a row.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\TaskRuleViolation;
use App\Services\TaskSavedViewService;
use App\Services\TaskSpaceService;
use App\Services\ViewState;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SavedViewController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * @param TaskSavedViewService $views
     */
    public function __construct(private readonly TaskSavedViewService $views)
    {
    }

    /**
     * Save what is on screen under a name.
     *
     * POST /tasks/spaces/{space}/views
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function store(Request $request, int $space): JsonResponse
    {
        return $this->storeOn((int) $this->findSpaceOr404($space)->id, $request, null);
    }

    /**
     * Save what My Tasks is showing under a name.
     *
     * POST /tasks/mine/views
     *
     * ⚠️ THE SCOPE IS REQUIRED HERE AND NEVER READ ON THE BOARD ROUTE — the
     * surface is the route, not the payload. `?? ''` rather than a default:
     * a mine save that names no workload is refused by the service
     * ({@see TaskSavedViewService::scope()}), not stored as a board row the
     * poster would never find in this picker.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function storeMine(Request $request): JsonResponse
    {
        return $this->storeOn($this->personalId(), $request, self::text($request, 'scope'));
    }

    /**
     * Rename it, point it at what is on screen now, or make it the default.
     *
     * POST /tasks/spaces/{space}/views/{view}
     *
     * ⚠️ THREE ACTS ON ONE ROUTE, and each fires only when the request NAMES
     * it. They are three buttons on one row of one picker, so three endpoints
     * would be three round trips for "rename this and make it my default" —
     * and `has()` rather than a truthy check is what lets `is_default=false`
     * mean "stop being the default" instead of "do not mention it".
     *
     * @param Request $request
     * @param int $space
     * @param int $view
     * @return JsonResponse
     */
    public function update(Request $request, int $space, int $view): JsonResponse
    {
        return $this->updateOn((int) $this->findSpaceOr404($space)->id, $request, $view);
    }

    /**
     * The same three acts, on a My Tasks view.
     *
     * POST /tasks/mine/views/{view}
     *
     * ⚠️ NO SCOPE, DELIBERATELY: update refreshes a view's filters and screen,
     * never its workload — {@see TaskSavedViewService::replaceState()} for why
     * — and rename and the star touch neither. The ownership lookup already
     * scopes by the personal space, so a board view's id posted here is a 404.
     *
     * @param Request $request
     * @param int $view
     * @return JsonResponse
     */
    public function updateMine(Request $request, int $view): JsonResponse
    {
        return $this->updateOn($this->personalId(), $request, $view);
    }

    /**
     * Forget one name.
     *
     * POST /tasks/spaces/{space}/views/{view}/delete
     *
     * @param Request $request
     * @param int $space
     * @param int $view
     * @return JsonResponse
     */
    public function destroy(Request $request, int $space, int $view): JsonResponse
    {
        return $this->destroyOn((int) $this->findSpaceOr404($space)->id, $view);
    }

    /**
     * Forget one My Tasks name.
     *
     * POST /tasks/mine/views/{view}/delete
     *
     * @param Request $request
     * @param int $view
     * @return JsonResponse
     */
    public function destroyMine(Request $request, int $view): JsonResponse
    {
        return $this->destroyOn($this->personalId(), $view);
    }

    /**
     * One save, on whichever surface resolved the space.
     *
     * @param int $spaceId
     * @param Request $request
     * @param string|null $scope Null writes a board view; a string (possibly
     *        '', which the service refuses) writes a My Tasks view.
     * @return JsonResponse
     */
    private function storeOn(int $spaceId, Request $request, ?string $scope): JsonResponse
    {
        try {
            $this->views->create(
                $spaceId,
                $this->adminId(),
                self::text($request, 'name'),
                self::text($request, 'view'),
                self::state($request),
                $request->boolean('is_default'),
                $scope,
                self::mode($request)
            );
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (QueryException $e) {
            return $this->tableNotReady($e);
        }

        return $this->ok();
    }

    /**
     * The three per-row acts, on whichever surface resolved the space.
     *
     * @param int $spaceId
     * @param Request $request
     * @param int $view
     * @return JsonResponse
     */
    private function updateOn(int $spaceId, Request $request, int $view): JsonResponse
    {
        try {
            // ⚠️ ALL THREE OR NONE. They are one request, so a refusal in the
            // second must not leave the first standing: a stale page naming a
            // screen this product does not have used to be renamed, refused with
            // a 422 about the SCREEN, and the reader told nothing had happened.
            DB::transaction(function () use ($request, $spaceId, $view): void {
                if ($request->has('name')) {
                    $this->views->rename(
                        (int) $view,
                        $spaceId,
                        $this->adminId(),
                        self::text($request, 'name')
                    );
                }

                // ⚠️ THE STATE AND THE VIEW TRAVEL TOGETHER OR NOT AT ALL.
                // Updating one without the other would point a name at filters
                // chosen on a screen it does not open.
                // {@see TaskSavedViewService::replaceState()}.
                if ($request->has('state')) {
                    $this->views->replaceState(
                        (int) $view,
                        $spaceId,
                        $this->adminId(),
                        self::text($request, 'view'),
                        self::state($request),
                        self::mode($request)
                    );
                }

                if ($request->has('is_default')) {
                    $this->views->setDefault(
                        (int) $view,
                        $spaceId,
                        $this->adminId(),
                        $request->boolean('is_default')
                    );
                }
            });
        } catch (ModelNotFoundException $e) {
            return $this->noSuchView();
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (QueryException $e) {
            return $this->tableNotReady($e);
        }

        return $this->ok();
    }

    /**
     * One delete, on whichever surface resolved the space.
     *
     * @param int $spaceId
     * @param int $view
     * @return JsonResponse
     */
    private function destroyOn(int $spaceId, int $view): JsonResponse
    {
        try {
            $this->views->delete((int) $view, $spaceId, $this->adminId());
        } catch (ModelNotFoundException $e) {
            return $this->noSuchView();
        } catch (QueryException $e) {
            return $this->tableNotReady($e);
        }

        return $this->ok();
    }

    /**
     * The reader's own personal space, made on first use.
     *
     * ⚠️ A WRITE INSIDE A POST, which is where a write belongs — the same
     * `personalFor()` that `/tasks/mine` itself calls, so a reader whose first
     * act on the page is saving a view does not race the page that made it.
     *
     * @return int
     */
    private function personalId(): int
    {
        return (int) app(TaskSpaceService::class)->personalFor($this->adminId())->id;
    }

    /**
     * A view id that is not this reader's view of this board.
     *
     * ⚠️ 404 AND NOT 403, and the service is what makes that honest: its lookup
     * matches the id, the board AND the owner in one query, so a row belonging
     * to somebody else and a row that was never there are the same answer here.
     * A 403 would say "that one exists, and it is not yours".
     *
     * @return JsonResponse
     */
    private function noSuchView(): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => __('app.saved_view_missing'),
        ], 404);
    }

    /**
     * A write that hit a schema this instance does not have yet.
     *
     * ⚠️ THE READS DEGRADE SILENTLY, THE WRITES SAY SO. Between a deploy's
     * checkout and its migrate — or stuck after a failed migrate, which the
     * deploy hook's EXIT trap serves anyway — the picker's reads degrade to
     * "no rows" by design, but a press of Save was answering a bare 500. The
     * failure is still report()ed, because a failed migration must stay loud
     * in the log; the reader just gets the product's own sentence instead of a
     * white screen.
     *
     * @param QueryException $e
     * @return JsonResponse
     */
    private function tableNotReady(QueryException $e): JsonResponse
    {
        report($e);

        return response()->json([
            'success' => false,
            'error' => __('app.js.saved_view_failed'),
        ], 500);
    }

    /**
     * One posted field, as a string, whatever was actually sent.
     *
     * ⚠️ `is_string()` BEFORE THE CAST, the rule every reader in
     * PreferenceController follows. `name[]=x` makes `input()` answer with an
     * array and casting one raises "Array to string conversion" — a warning any
     * signed-in admin could put in the log at will. The service refuses an
     * empty name and an unknown view anyway, so the cast bought only the
     * warning.
     *
     * @param Request $request
     * @param string $field
     * @return string
     */
    private static function text(Request $request, string $field): string
    {
        $value = $request->input($field);

        return is_string($value) ? $value : '';
    }

    /**
     * The posted calendar window, or null where none was sent.
     *
     * ⚠️ NULL PRESERVED, NOT COERCED TO '' — unlike {@see self::text()}, which
     * a caller uses when an empty string is a fine answer. Here null means
     * "not sent" and reaches {@see TaskSavedViewService::replaceState()} as
     * exactly that: "keep the stored mode", never "clear it".
     *
     * @param Request $request
     * @return string|null
     */
    private static function mode(Request $request): ?string
    {
        $value = $request->input('mode');

        return is_string($value) ? $value : null;
    }

    /**
     * The posted arrangement, as parameters.
     *
     * ⚠️ A QUERY STRING ON THE WIRE, exactly as the remembered state is posted
     * — see PreferenceController::viewState(). It is what the toolbar already
     * has in its hand (the page's own URL), and it parses back through the same
     * readers. An unparseable state is the empty state, which is a board with
     * no filters on it and a perfectly reasonable thing to keep.
     *
     * @param Request $request
     * @return array<string, mixed> Filtered to ViewState::PARAMS on the way in.
     */
    private static function state(Request $request): array
    {
        $parsed = [];
        parse_str(self::text($request, 'state'), $parsed);

        return array_intersect_key($parsed, array_flip(ViewState::PARAMS));
    }
}
