<?php

/**
 * Space Controller
 *
 * The space list and one space's board. HTTP only — everything it decides it
 * asks TaskAccessService, and everything it writes it hands to
 * TaskSpaceService.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\NarrowsToWorkspace;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Middleware\RemembersWorkspaceLens;
use App\Http\Requests\DuplicateSpaceRequest;
use App\Http\Requests\SaveSpaceTemplateRequest;
use App\Http\Requests\SpaceRequest;
use App\Http\Requests\VisibilityRequest;
use App\Models\Task;
use App\Models\Label;
use App\Models\Space;
use App\Models\Team;
use App\Services\Admin\AvatarService;
use App\Services\Board\BoardWireData;
use App\Support\Tenancy\Membership;
use App\Support\Tenancy\Workspaces;
use App\Support\Tenancy\TenantContext;
use App\Services\CalendarChip;
use App\Services\BoardPreference;
use App\Services\CalendarPreference;
use App\Services\CalendarSpans;
use App\Services\CalendarWindow;
use App\Services\CalendarYear;
use App\Services\DayAgenda;
use App\Services\DueBucket;
use App\Services\Mine\MineScreen;
use App\Services\MineWire;
use App\Services\MyTaskWindow;
use App\Services\ColumnPreference;
use App\Services\PersonInitials;
use App\Services\PromotedSubtasks;
use App\Services\RecentPeople;
use App\Services\RegionPreference;
use App\Services\Ordering\RankOrder;
use App\Services\SpaceFilters;
use App\Services\SpaceGlyph;
use App\Services\SpaceImage;
use App\Services\SpaceMast;
use App\Services\TaskAccessDenied;
use App\Services\TaskComposeDefaults;
use App\Services\TaskDependencyService;
use App\Services\TaskFieldService;
use App\Services\TaskGrouping;
use App\Services\TaskRecurrenceService;
use App\Services\TaskRuleViolation;
use App\Services\TaskSavedViewService;
use App\Services\TaskSort;
use App\Services\SpaceAudience;
use App\Services\SpacesScreen;
use App\Services\SpaceTabs;
use App\Services\SpaceTemplateService;
use App\Services\SuggestionsPreference;
use App\Support\LikeSearch;
use App\Services\TaskSpacePins;
use App\Services\TaskSpaceService;
use App\Services\TaskTree;
use App\Services\TimelineWindow;
use App\Services\ViewPreference;
use App\Services\ViewState;
use App\Services\MultiDayAgenda;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use App\Support\Locales;
use App\Support\SpacePath;

class SpaceController extends Controller
{
    use ResolvesTaskAccess;
    use NarrowsToWorkspace;
    use RendersAppScreen;

    // ⚠️ THE SORT ALLOWLIST MOVED TO `SpacesScreen` — `index()`/`spaceList()`
    // no longer build the list themselves; see that class's own constants
    // (`SpacesScreen::SORT_TEAM`/`SORT_NAME`/`SORT_RECENT`).

    /**
     * @param TaskSpaceService $spaces
     */
    public function __construct(
        private readonly TaskSpaceService $spaces,
        private readonly TaskComposeDefaults $composeDefaults,
        private readonly SpaceTemplateService $templates
    ) {
    }

    /**
     * Every space the signed-in admin may read.
     *
     * GET /spaces
     *
     * ⚠️ Not `/tasks` any more. The product opens on Home: a list of boards
     * answers "where does work live" to somebody who asked "what is mine".
     *
     * ⚠️ ANSWERS INERTIA NOW (work surfaces page 5). The shape page 4's
     * `FilesController::forSpace()` uses — this method resolves the lens and
     * the admin id (things a plain service class cannot do for itself, see
     * `NarrowsToWorkspace`) and hands both to {@see SpacesScreen::for()},
     * which builds every prop. Nothing else in this file calls `index()` or
     * the private `spaceList()` below, and no test outside this batch's own
     * two needed the Blade `View` this used to return — so the return type is
     * `InertiaResponse` and not the wider `View|InertiaResponse`.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function index(Request $request): InertiaResponse
    {
        // ⚠️ `?workspace=` NARROWS THE LIST, FOR A READER IN MORE THAN ONE — the same
        // filter Home, Focus and Plan my day wear. Every read below goes
        // through `Space::visibleTo()`, which asks
        // `TaskAccessService::visibleSpaceIds()` for the set of boards, so the
        // lens narrows the grid, the archived count and the manageable set in
        // one place. After the access rules, never instead of them, and
        // cleared in a `finally` — see NarrowsToWorkspace and Lens.
        //
        // ⚠️ NOT the workspace chip on each card, which says which
        // workspace a board is in and is drawn whatever the lens is.
        $lens = $this->workspaceLens($request);

        return $this->underLens(
            $lens['lens'],
            fn (): InertiaResponse => $this->spaceList($request)
        );
    }

    /** The same Spaces screen data for the signed-in desktop client. */
    public function directory(Request $request): JsonResponse
    {
        $lens = $this->workspaceLens($request);

        return $this->underLens(
            $lens['lens'],
            fn (): JsonResponse => response()->json(SpacesScreen::for($request, $this->adminId()) + ['defaultWorkspaceId' => TenantContext::active()])
        );
    }

    /** The web create dialog's options, scoped to this device's membership. */
    public function directoryCreateOptions(Request $request): JsonResponse
    {
        return response()->json(SpacesScreen::createOptions($request));
    }

    /**
     * The list itself, built under whatever lens {@see index()} set.
     *
     * ⚠️ EVERY FIELD `SpacesScreen::for()` DOES NOT ALREADY BUILD lives here:
     * this method is the boundary between "what the request asked" (handled
     * by {@see NarrowsToWorkspace}, already applied by the time this runs) and
     * "what the page says" (that class's job entirely). `createOptions` rides
     * as a sibling, `Inertia::optional()`-wrapped exactly as page 4's `access`
     * and `identityCatalogue` are — absent from the first render, present only
     * on the partial visit the "New space" dialog's own open fires.
     *
     * ⚠️ AND `SpacesScreen::for()` IS SKIPPED ON THAT SAME PARTIAL VISIT —
     * queue §H7. `Inertia::optional()` prunes the SERIALISATION of a key
     * `only:` did not ask for; it does not stop the PHP that built it from
     * running. Before this, every dialog open ran `for()`'s full query
     * (`Space::visibleTo()` with `teamGrants.team`, `Workspaces::names()`, the
     * archived count and `canManageSpace()` once per board) and then threw
     * all of it away — ~40 access checks on a 40-board account, for a request
     * whose answer never left this method. {@see self::wantsOnlyLazyProps()}
     * reads the same two partial-reload headers {@see ActivityController::cursor()}
     * reads for the same reason, one page over.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    private function spaceList(Request $request): InertiaResponse
    {
        $props = $this->wantsOnlyLazyProps($request)
            ? ['title' => __('app.spaces')]
            : SpacesScreen::for($request, $this->adminId());

        $props['createOptions'] = Inertia::optional(static fn (): array => SpacesScreen::createOptions($request));
        // ⚠️ THE SIXTEEN ICONS AND THE PALETTE, FETCHED ON FIRST OPEN — page
        // 4's own arrangement for the board mast, kept here because a card's
        // face tile opens the same editor. It is the same bundle for every
        // board on the page, so it is asked for once and then rides in props
        // for every card the reader opens afterwards.
        $props['identityCatalogue'] = Inertia::optional(static fn (): array => SpaceMast::identityCatalogue());
        // ⚠️ PER CARD, UNLIKE THE TWO ABOVE, AND THE CARD SAYS WHICH IN
        // `?access_space=`. A roster is one board's members, grants and
        // assignable people — forty of them on a forty-board page would be
        // forty reads for a panel at most one of which is ever open. See
        // `SpacesScreen::accessFor()` for why the id is resolved through
        // `Space::visibleTo()` and never `find()`.
        $props['access'] = Inertia::optional(fn (): ?array => SpacesScreen::accessFor($request, $this->adminId()));

        return $this->appScreen($request, 'App/Spaces', $props['title'], $props);
    }

    /**
     * Whether this request is a partial reload asking for one of this page's
     * `Inertia::optional()` bundles and nothing else — the "New space"
     * dialog's own open or workspace switch, a card's first identity open, or
     * a card's audience roster. Never a first render and never a plain reload.
     *
     * ⚠️ CONSERVATIVE ON PURPOSE. A partial reload for a different component,
     * one naming a lazy prop alongside anything else, or a request with no
     * `only:` at all (a plain `router.reload()`, which still wants the whole
     * page) all answer `false` here — the worst this gets wrong is building
     * `spaces`/`bands`/etc. one time too many, never one time too few.
     *
     * ⚠️ `Inertia::optional()` PRUNES THE SERIALISATION, NOT THE WORK — queue
     * §H7's finding, and the whole reason this method exists. Without it every
     * dialog open ran `for()`'s full query and threw all of it away.
     *
     * @param Request $request
     * @return bool
     */
    private function wantsOnlyLazyProps(Request $request): bool
    {
        if ($request->header('X-Inertia-Partial-Component') !== 'App/Spaces') {
            return false;
        }

        $only = $request->header('X-Inertia-Partial-Data');
        $only = is_string($only) && $only !== '' ? explode(',', $only) : [];

        return $only === ['createOptions']
            || $only === ['identityCatalogue']
            || $only === ['access'];
    }

    /**
     * The workspace the add-task box should offer first.
     *
     * @param Request $request
     * @param array<int, string> $names Every workspace this reader is in.
     * @param int $active The default workspace.
     * @return int|null
     */
    private function preferredWorkspace(Request $request, array $names, int $active): ?int
    {
        $lens = $request->hasSession()
            ? $request->session()->get(RemembersWorkspaceLens::SESSION_KEY)
            : null;
        $lens = is_numeric($lens) ? (int) $lens : null;

        if ($lens !== null && isset($names[$lens])) {
            return $lens;
        }

        return isset($names[$active]) ? $active : null;
    }

    public function visits(): JsonResponse
    {
        return $this->ok(['account_id' => $this->adminId(), 'visits' => (object) app(\App\Services\SpaceVisits::class)->for($this->adminId())]);
    }

    public function visit(Request $request, int $space): JsonResponse
    {
        $data = $request->validate(['at' => ['required', 'integer', 'min:0'], 'account_id' => ['required', 'integer']]);
        abort_unless((int) $data['account_id'] === $this->adminId(), 409);
        $found = $this->findSpaceOr404($space);
        app(\App\Services\SpaceVisits::class)->remember($this->adminId(), $found, (int) $data['at']);

        return $this->ok();
    }

    public function forgetVisits(Request $request): JsonResponse
    {
        $data = $request->validate((new \App\Services\Api\Commands\ForgetSpaceVisits)->rules()
            + ['account_id' => ['required', 'integer']]);
        abort_unless((int) $data['account_id'] === $this->adminId(), 409);
        app(\App\Services\SpaceVisits::class)->forget($this->adminId(), $data['visits']);

        return $this->ok();
    }

    /**
     * Pin a board to the reader's rail, or take it off.
     *
     * POST /tasks/spaces/{space}/pin
     *
     * ⚠️ NO `,edit`, and that is deliberate: a pin is one person's shortcut to
     * a board they can already read. A viewer with a board they open every day
     * wants it most, and the pin grants nothing — TaskSpacePins reads every
     * rail through the access service, so a space somebody loses leaves their
     * rail on the next page load.
     *
     * A POST because the CSRF check exempts a GET (`isReading()`), and a
     * state-changing GET is a one-click CSRF nothing looks at.
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function pin(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $pins = app(TaskSpacePins::class);
        $wanted = $request->boolean('pinned', true);

        try {
            if ($wanted) {
                $pins->pin((int) $found->id, $this->adminId());
            } else {
                $pins->unpin((int) $found->id, $this->adminId());
            }
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['pinned' => $wanted]);
    }

    /**
     * The order this admin dragged their rail into.
     *
     * POST /tasks/spaces/pins/reorder
     *
     * ⚠️ NO SPACE IN THE PATH, and no `{space}` to resolve: this is about the
     * reader's own list rather than about any one board, which is also why
     * there is nothing here to deny. The service filters the payload against
     * the rows they actually hold — see TaskSpacePins::reorder().
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function reorderPins(Request $request): JsonResponse
    {
        $ids = $request->input('space_ids');

        if (!is_array($ids)) {
            return $this->ok(['reordered' => 0]);
        }

        // ⚠️ BOUNDED BEFORE THE SERVICE SEES IT. A rail holds
        // TaskSpacePins::LIMIT rows, so anything past that is ids this admin
        // cannot own — and reorder() would spend an `in_array` scan per element
        // against their pins proving it, which is quadratic in a payload the
        // caller chooses the size of. This endpoint carries the module's VIEW
        // gate (see TaskRouteGuardTest::VIEW_LEVEL_WRITES), so every admin in
        // the instance can post to it.
        $ids = array_slice($ids, 0, TaskSpacePins::LIMIT);

        app(TaskSpacePins::class)->reorder($ids, $this->adminId());

        return $this->ok(['reordered' => count($ids)]);
    }

    /**
     * One space's board.
     *
     * GET /tasks/{space}
     *
     * ⚠️ AND IT IS INERTIA ALL THE WAY DOWN NOW — THE LAST TAB HAS CROSSED.
     * This method is the one door to every one of a board's screens, and it
     * widened as each of them did: `?view=trash` was the first, in Phase 2 of
     * dev-docs/2026-09-05-pijuapp-react-frontend.md, then Files, Notes and the
     * record. The four that draw the WORK — `board`, `list`, `calendar`,
     * `timeline` — cross here, so `Illuminate\View\View` leaves this union
     * exactly as that paragraph said it would ("when the last tab has crossed,
     * not before"). All four answer the ONE component `/mine` already answers,
     * `App/Mine`, through the same {@see \App\Services\MineWire} wire and the
     * board-shaped adapter in front of it.
     *
     * @param Request $request
     * @param int $space
     * @return RedirectResponse|InertiaResponse A redirect where the board
     *         no longer offers the screen that was asked for. {@see SpaceTabs}.
     */
    public function show(Request $request, int $space): RedirectResponse|InertiaResponse
    {
        $found = $this->findSpaceOr404($space);
        $adminId = $this->adminId();
        // ⚠️ THE VIEWER'S CLOCK, READ ONCE — AGENTS.md's rule, and on a SHARED
        // board it is the viewer's rather than the owner's on exactly the terms
        // the working window below states: which hours this browser folds and
        // where its "now" line sits is per-viewer RENDERING of one screen, the
        // way the density and the locale already are. Two colleagues see the
        // same meetings; the line across them is each one's own afternoon.
        // {@see \App\Services\DayAgenda::forDay()}.
        $readerNow = app(HostClock::class)->nowFor($adminId);
        // The viewer's own 12h/24h clock, on the same per-viewer terms as
        // `$readerNow` above (plan §4).
        $clock = app(RegionPreference::class)->clock($adminId);

        // ⚠️ ABOVE EVERY BRANCH BELOW, for the reason the tab check just under
        // it is: three of them hand straight off to another controller, and a
        // page rendered under the wrong spelling of its own address would build
        // every self-link on it from that spelling and keep it.
        if ($canonical = $this->canonicalSpaceRedirect($request, $found)) {
            return $canonical;
        }

        // ⚠️ READ ABOVE EVERY BRANCH BELOW, AND THAT PLACEMENT IS THE WHOLE
        // GATE. Three of this method's four early returns hand straight off to
        // another controller — Notes, Files and the record — so a check made
        // after them would leave a tab that the switcher no longer draws still
        // reachable by anybody who has the URL, which is exactly the failure
        // this feature is supposed to prevent and exactly the kind that nothing
        // observes. {@see SpaceTabs::allows()}.
        $tabs = app(SpaceTabs::class)->forSpace((int) $found->id);

        // ⚠️ A REDIRECT, NOT A 404. The link is valid, the board is real, and
        // whoever sent it saw something — a "not found" says the board is gone.
        // Nor a silent fall-through to the board, which reads as the link being
        // broken. The floor guarantees there is always somewhere to land.
        //
        // ⚠️ SpacePath::for(), NOT route('app.show'). The route takes the id
        // and the slug as ONE segment, so `route()` would want the segment
        // spelled out at every call site; every self-link on the page is built
        // the same way instead, from `$spaceUrl`, so a page reachable by more
        // than one path keeps the one the reader arrived by.
        if (!SpaceTabs::allows($tabs, $request->query('view'))) {
            return redirect(SpacePath::for((int) $found->id, $found->name));
        }

        // ⚠️ Trash is handled BEFORE the view preference and is deliberately
        // not one of ViewPreference::VIEWS. The others are how you like to look
        // at this board and are remembered; the bin is somewhere you go once
        // because something went wrong, and remembering it would land the next
        // visit in a list of deleted work.
        if ($request->query('view') === 'trash') {
            return app(TrashController::class)->forSpace($request, (int) $found->id);
        }

        // ⚠️ AND FILES, FOR THE SAME REASON THE BIN IS HERE. It is a tab on the
        // board's switcher because it is one of the board's own screens — the
        // link a reader copies has to be the board's URL — but it is NOT one of
        // ViewPreference::VIEWS: the others are how you like to look at this
        // WORK and are remembered, and landing on the file cabinet a week later
        // because you once went looking for a receipt would hide the board
        // behind an errand. `remember()` refuses anything outside VIEWS, so the
        // POST view-preference.js fires alongside the link is a no-op and the
        // reader's real preference is left standing.
        if ($request->query('view') === 'files') {
            return app(FilesController::class)->forSpace($request, (int) $found->id);
        }

        // ⚠️ AND NOTES, ON THE SAME TERMS AS FILES. It is a tab on the board's
        // switcher because it is one of the board's own screens — the link a
        // reader copies has to be the board's URL, with `?note=` naming what
        // they were reading — and it is NOT one of ViewPreference::VIEWS: the
        // four that are remembered are how you like to look at this WORK, and
        // opening the board a week later on the rota because you once read it
        // would hide the board behind an errand.
        if ($request->query('view') === 'notes') {
            return app(NoteController::class)->forSpace($request, (int) $found->id);
        }

        if ($found->personal_user_id !== null) {
            $qs = $request->getQueryString();
            return redirect('/mine' . ($qs ? '?' . $qs : ''), 302);
        }

        // ⚠️ AND THE RECORD, ON THE SAME TERMS AS THE THREE ABOVE. It is a tab
        // on the board's switcher because it answers about THIS board and the
        // link a reader copies has to be the board's URL — and it is NOT one of
        // ViewPreference::VIEWS, because the four that are remembered are how
        // you like to look at the WORK. Landing on a week of history a fortnight
        // later, because you once checked who moved a card, would hide the board
        // behind its own record.
        if ($request->query('view') === 'activity') {
            return app(ActivityController::class)->forSpace($request, (int) $found->id);
        }

        $sections = $this->spaces->sectionsFor((int) $found->id);

        // ⚠️ READ BEFORE THE FILTERS AND THE ORDER, not with the rest of the
        // view data at the foot of this method, because both of them now ask
        // what this board's own fields are. Field ids are global and fields
        // belong to one space, so this list is the only thing that can say
        // whether `?field=12` or `?sort=field.12` means anything HERE — without
        // it a stale link from another board would narrow this one to nothing.
        $fields = app(TaskFieldService::class)->definitionsFor((int) $found->id);
        $fieldTypes = $fields->pluck('type', 'id')
            ->mapWithKeys(fn ($type, $id): array => [(int) $id => (string) $type])
            ->all();

        // Not simply "board unless told otherwise": a reader who works in the
        // list re-chose it on every visit, and the choice they had just made
        // was forgotten the moment they opened a task. `?view=` still wins when
        // it is there — a shared link must show what the sender saw.
        //
        // ⚠️ READ UP HERE, ahead of the queries, because ONE of the four views
        // asks for rows the other three must not draw: only the list nests, so
        // only the list surfaces a sub-task the filters found under a parent
        // they dropped. {@see PromotedSubtasks}.
        // ⚠️ AND A NAMED DEFAULT COMES FIRST OF ALL, when there is one. A URL
        // that says NOTHING — no view, no filter, no order — is somebody
        // arriving at the board rather than at a screen of it, and that is the
        // one request a saved view marked as the default is for.
        //
        // ⚠️ NEITHER, NOT EITHER. `?view=list` is a reader asking for the list,
        // so the default must not send them elsewhere; `?assignee=me` is a
        // reader saying what they want, which has beaten storage since
        // ViewState shipped. Only a bare board URL is unclaimed.
        //
        // ⚠️ AND IT BEATS ViewState, WHICH IS THE POINT OF IT. Where the reader
        // last was is an accident of what they did most recently; a default is
        // a name they chose. If "where I was" won, a default would apply on the
        // first visit and never again, which reads as the feature being broken.
        // {@see TaskSavedViewService::defaultFor()}.
        //
        // ⚠️ FETCHED ONCE, and the picker at the foot of this method draws the
        // same collection. The rule for which of them is the default lives in
        // the service, so the screen somebody LANDS on and the row wearing the
        // star cannot come to disagree.
        $savedViews = app(TaskSavedViewService::class)->forSpace((int) $found->id, $adminId);

        // ⚠️ ONE ANSWER, TWO USES. It decides where a bare URL lands AND
        // whether the Board tab may stay a bare URL, and those two have to
        // agree — a second `defaultIn()` call at the foot of this method was a
        // second place for the rule to drift to.
        $savedDefault = TaskSavedViewService::defaultIn($savedViews);

        // ⚠️ THE PRECEDENCE LIVES IN THE SERVICE — this page and My Tasks were
        // each carrying their own copy of "only a URL naming nothing is
        // unclaimed", one clause apart. {@see TaskSavedViewService::landingIn()}.
        $landing = TaskSavedViewService::landingIn($savedViews, $request->query());

        // ⚠️ THE STORED ANSWER IS KEPT, not just the resolved one. The view
        // switcher writes the Board tab as a bare URL, and a bare URL resolves
        // through exactly this preference — so the tab has to know where one
        // would land. {@see ViewPreference::claimsBareUrl()}.
        //
        // ⚠️ NARROWED TO WHAT THIS BOARD OFFERS, AND THE ROW IS LEFT ALONE. A
        // reader whose seat was the Timeline, on a board whose owner has since
        // turned it off, lands on the board — and is back in the Timeline the
        // moment it comes back. Rewriting the row to "correct" it would destroy
        // the only record of where they were, silently, on a request they made
        // to look at something else. {@see SpaceTabs::narrow()}.
        $storedView = SpaceTabs::narrow(
            $tabs,
            app(ViewPreference::class)->stored($adminId, (int) $found->id)
        );

        // ⚠️ AND A SAVED VIEW IS NARROWED THE SAME WAY, but the ROW SURVIVES
        // for the same reason: a named arrangement is work somebody did, and a
        // tab being toggled is not a reason to delete it. It simply stops
        // claiming the bare URL while the tab is off. {@see TaskSavedViewService::landingIn()}.
        if ($landing !== null && !SpaceTabs::allows($tabs, (string) $landing->view)) {
            $landing = null;
        }

        $view = $landing !== null
            ? (string) $landing->view
            // ⚠️ THE REQUEST IS NARROWED TOO, EVEN THOUGH THE GATE ABOVE
            // REDIRECTS. That gate answers `?view=notes` on a board with Notes
            // off; this answers `?view=timeline` — a view ViewPreference::VIEWS
            // knows and SpaceTabs does not offer — which reaches here rather
            // than the redirect only if the gate is ever narrowed. Two cheap
            // halves, and only one of them can be wrong at a time.
            : SpaceTabs::narrow(
                $tabs,
                ViewPreference::requested($request->query('view')) ?? $storedView
            );

        // ⚠️ THE QUERY, OR WHAT THIS READER LAST HAD IN THIS VIEW — and from
        // here down nothing reads $request->query() for a filter, an order or a
        // grouping again. The view switcher no longer carries any of the three,
        // so the list keeps the list's answer and the board keeps the board's;
        // a request that names one of them still wins outright, which is what
        // keeps a pasted link showing what its sender saw. {@see ViewState}.
        //
        // ⚠️ MERGED UNDER THE REQUEST in both branches, for the reason
        // ViewState::resolve() gives: the calendar's window rides in the same
        // query string, and a reader stepping to next week names no filter.
        $query = $landing !== null
            ? $request->query() + ViewState::parameters((string) $landing->state)
            : app(ViewState::class)->resolve($adminId, (int) $found->id, $view, $request->query());

        // Filtered in the query, not in the view: the board's column counts are
        // built from this collection, so hiding rows later would leave every
        // count stating a number the reader cannot see.
        // ⚠️ COMPLETED TASKS START HIDDEN IN THE LIST ONLY (`done=show` brings them back).
        $filters = SpaceFilters::from($query, $fieldTypes, [], $view === 'list');

        // ⚠️ NOT PART OF SpaceFilters, and the separation is the point: a
        // filter decides WHICH tasks are on screen, a sort only where each one
        // sits. Folding them together would mean the "clear" affordance also
        // reset an order the reader had chosen and was not complaining about.
        $sortOptions = TaskSort::withFields(TaskSort::OPTIONS, array_keys($fieldTypes));
        $sort = TaskSort::from($query['sort'] ?? null, $sortOptions);

        // ⚠️ AND NOT PART OF EITHER, for the third time. A filter decides WHICH
        // tasks are on screen, a sort where each one sits, and this which
        // HEADING it sits under — and a list can be grouped by deadline while
        // ordered by priority, which no single control could express.
        //
        // ⚠️ THE SAME FIELD VOCABULARY the other two are handed, and for the
        // same reason: field ids are global and fields belong to one board, so
        // `?group=field.12` on a board without field 12 has to be the board's
        // own sections rather than one heading called "No answer".
        $groupOptions = TaskGrouping::withFields(TaskGrouping::OPTIONS, array_keys($fieldTypes));
        $grouping = TaskGrouping::from($query['group'] ?? null, $groupOptions);

        $tasks = $filters->apply(
            Task::visibleTo($adminId)
                // ⚠️ `inSpace()`, NOT `where('space_id', …)`. A task can be on
                // several boards at once and sits in a different section, at a
                // different place, on each — so which cards this board draws is
                // a question about membership, and the section and position
                // come back off the membership row as `link_section_id` and
                // `link_position`.
                ->inSpace((int) $found->id)
                ->topLevel()
                // Eager, or every card on a wide board costs a query for its
                // chips — and the calendar's chips can be asked to name who a
                // task belongs to, which is the same cost again per cell.
                //
                // ⚠️ `creator` TOO, since the picker can order by who raised a
                // task. Lazily, that is a query per row on precisely the boards
                // big enough for somebody to want the order.
                //
                // ⚠️ AND `followers`, WHICH IS THE COLLABORATORS COLUMN. Without
                // it {@see \App\Services\Mine\TaskWireRow::collaboratorIdsFor()}
                // reads an unloaded relation as "nobody" — it tests
                // `relationLoaded()` rather than touching it, so the column
                // came back EMPTY on every card instead of costing a query
                // per row, which is the quieter of the two failures and the
                // harder to notice. `MyTaskQuery::renderRelations()` loads it
                // for the same column on `/mine`.
                ->with(['labels', 'assignee', 'creator', 'followers'])
                // Two counts in one pass rather than loading the sub-tasks
                // themselves: a card shows "2/5", not the titles, and loading
                // them to count them would pull every sub-task on the board.
                ->withCount([
                    'subtasks',
                    'subtasks as completed_subtasks_count' => fn ($query) => $query->whereNotNull('completed_at'),
                    // ⚠️ HOW MANY BOARDS THE CARD IS ON, in the same pass. A
                    // card shared with another board can be completed,
                    // rescheduled or deleted from either, and the other changes
                    // under its reader — so it says so. Asked per card it would
                    // be a query per card on the widest boards.
                    //
                    // ⚠️ LISTED MEMBERSHIPS ONLY: an inherited row is a
                    // sub-task carried along, not a board this card draws on.
                    'links as board_count' => fn ($query) => $query->where('is_listed', true),
                ]),
            $adminId
        );

        // ⚠️ BY `link_rank`, WITH `link_position` UNDERNEATH IT. Phase 3 stage
        // 4 — this is the read that makes a wrong rank draw, and the fallback
        // is belt and braces for a deploy whose migration did not finish rather
        // than something a healthy instance reaches. See
        // {@see \App\Services\Ordering\RankOrder}.
        //
        // ⚠️ `tasks.id` LAST AND QUALIFIED. `inSpace()` joins
        // `task_space_links`, which has an `id` of its own; a bare `id` here is
        // an ambiguous column on MySQL and silently the WRONG id on any driver
        // that guesses.
        $tasks = RankOrder::of()
            ->by($tasks, 'space_links', 'link_rank', 'tasks.id')
            ->get();

        // ⚠️ EVERY sub-task in the space, at ANY depth, in ONE query — not the
        // direct children of what is on screen. Sub-tasks nest now, so fetching
        // one level would draw a tree with its branches missing, and a query
        // per level would scale with how deeply somebody happened to nest. The
        // view walks this map instead.
        //
        // ⚠️ FETCHED UNFILTERED AND DRAWN FILTERED, which are two different
        // questions and used to be one. The rows a disclosure OPENS ON follow
        // the filters like every other row — "hide completed" that leaves the
        // completed sub-tasks on screen is a control the reader can watch fail
        // — and that narrowing happens below, on the ids the filters keep.
        // What is fetched here stays whole because two things need the tree as
        // it really is: `data-subtree-height`, which decides whether a row may
        // be indented and is answered by the server precisely so the browser
        // cannot infer it from what it was shown, and the branch's own depth.
        //
        // ⚠️ THE COUNT ABOVE THE DISCLOSURE FOLLOWS, at no cost: list-row
        // states "1/3" from the children it was handed, not from the
        // `subtasks_count` the board's cards use — so a filtered branch counts
        // what it draws rather than claiming rows it is hiding.
        //
        // ⚠️ SORTED LIKE THE ROWS ABOVE THEM. A list ordered by deadline whose
        // disclosures still opened in board order would be two orders on one
        // screen, and the reader has no way to tell which one they are looking
        // at.
        // ⚠️ AND IT STAYS UNBOUNDED AT THE FLIP, ON PURPOSE — THE BOUNDED WALK
        // BUILT FOR THIS LINE CANNOT REPLACE IT. `BoardWireData::paged()`'s own
        // docblock names {@see \App\Services\Board\BoardTaskQuery::descendantsOf()}
        // as "the bounded walk that flip should call in its place", and the two
        // are NOT set-equal: that walk descends from the rows it is handed, and
        // the rows this method holds are the ones the FILTER KEPT. A promoted
        // row is by definition a sub-task whose parent the filter DROPPED
        // ({@see PromotedSubtasks::among()}), so a walk rooted in the kept rows
        // can never reach one — every promoted row on a filtered list would
        // disappear, silently, with the page still perfectly plausible.
        // Measured, not reasoned: swapping this fetch for
        // `descendantsOf($tasks, …)` turns
        // {@see \Tests\Tasks\BoardPageReactTest::test_a_promoted_subtask_reaches_the_list_when_the_filter_drops_its_parent()}
        // red with the promoted row missing from the wire, and leaves the other
        // twelve green. `$allSubtasksByParent` has the same problem one step
        // further on: `data-subtree-height` needs the tree AS IT REALLY IS, and
        // a walk from the kept rows cannot see a branch under a dropped parent.
        //
        // ⚠️ THE COST IS REAL AND IS NOT THIS COMMIT'S TO PAY. Against a WINDOW
        // this fetch scales with the board rather than with the page — which is
        // why `BoardWireData::paged()` prunes the two maps to the page's own
        // roots afterwards rather than fetching less. A bounded walk that keeps
        // the promoted rows has to root itself in the UNFILTERED top-level ids
        // as well, which is a second query and a second decision; it belongs
        // with whoever measures it.
        $subtasks = $tasks->isEmpty()
            ? collect()
            : RankOrder::of()->by(
                Task::visibleTo($adminId)
                    // ⚠️ AND `is_listed` COMES WITH IT. A sub-task carried onto
                    // this board with a parent it was not linked alongside is
                    // readable here and draws nowhere — including in this
                    // disclosure, whose count the card above it states.
                    ->inSpace((int) $found->id)
                    ->whereNotNull('parent_task_id')
                    // ⚠️ `labels` TOO, since the list draws them in a column of
                    // their own and a sub-task carries them like any task.
                    // Without it every branch on the board is a query per row.
                    //
                    // ⚠️ AND `followers`, for the same reason the top-level
                    // query above loads it: a branch row draws the same
                    // collaborators cell a card does, and an unloaded
                    // relation reads as "nobody" rather than erroring.
                    ->with(['assignee', 'labels', 'creator', 'followers'])
                    // ⚠️ THE ONE COUNT THESE ROWS DRAW, and it started
                    // mattering when one of them could become a row of its own:
                    // list-row prints the "on N boards" marker from it and
                    // falls back to 1, so without this a promoted row would
                    // quietly claim to be on one board when it is on three. One
                    // aggregate on a query that is running anyway.
                    ->withCount([
                        'links as board_count' => fn ($query) => $query->where('is_listed', true),
                    ]),
                // ⚠️ THE SAME THREE TERMS AS THE ROWS ABOVE THEM, and they have
                // to be the same three: a branch ordered by `rank` under a card
                // ordered by `position` is two orders on one screen.
                'space_links',
                'link_rank',
                'tasks.id'
            )->get();

        // ⚠️ WHICH SUB-TASKS THE FILTERS KEEP, as ids and in ONE query. The
        // rows themselves are already in memory above, and asking for them
        // again under the filter would pay for `labels`, `assignee` and
        // `creator` a second time to learn nothing the ids do not say.
        //
        // ⚠️ SKIPPED ENTIRELY when nothing narrows, which is most page loads:
        // an unfiltered board must not pay a query to be told it keeps
        // everything. {@see SpaceFilters::narrows()} — the search counts here
        // even though the panel does not count it.
        $listed = $filters->keep($subtasks, Task::visibleTo($adminId), $adminId);

        // ⚠️ AND THE ONES WITH NOWHERE TO HANG GET A ROW OF THEIR OWN. Pruning
        // a branch answers "hide completed"; it does not answer "assigned to
        // me", because a sub-task of mine under somebody else's task was never
        // on screen to be pruned — the list draws top-level rows and hands each
        // one its children, so a row whose PARENT the filter dropped went with
        // it. {@see PromotedSubtasks} for the rule and for why it is not
        // recursive.
        //
        // ⚠️ THE LIST ONLY. A sub-task is never a card of its own, so the
        // board, the calendar and the timeline draw exactly what they always
        // drew — and `$tasks` is deliberately NOT merged into here, because
        // that collection is what all four views and the masthead count read.
        // app.partials.list does the merge for itself.
        $promoted = $view === 'list'
            ? PromotedSubtasks::among($tasks, $listed, $filters->narrows())
            : collect();

        // ⚠️ THE LIST'S DEFAULT HIDE ALONE is no filter the reader set, and an inherited sub-task
        // (parent not listed here) must still draw nowhere. Keep only what a hidden COMPLETED
        // parent dropped — a completed sub-task in memory, or a completed top-level row here.
        if ($promoted->isNotEmpty() && !$filters->isActive() && $filters->search === null) {
            $hiddenParents = $subtasks->whereNotNull('completed_at')->pluck('id')->map(fn ($id): int => (int) $id)->all();
            $hiddenParents = array_flip(array_merge($hiddenParents, Task::visibleTo($adminId)
                ->inSpace((int) $found->id)
                ->topLevel()
                ->whereNotNull('completed_at')
                ->whereIn('tasks.id', $promoted->pluck('parent_task_id')->map(fn ($id): int => (int) $id)->unique()->all())
                ->pluck('tasks.id')
                ->map(fn ($id): int => (int) $id)
                ->all()));
            $promoted = $promoted->filter(fn ($task): bool => isset($hiddenParents[(int) $task->parent_task_id]))->values();
        }

        $promotedSections = PromotedSubtasks::sectionsOn((int) $found->id, $promoted, $subtasks);

        // ⚠️ CLONES, AND THE `clone` IS THE POINT. `$promoted` is a filtered
        // VIEW over `$subtasks` — the same objects — and `$subtasks` is what
        // `$subtasksByParent` and `$allSubtasksByParent` are built from. Writing
        // a board projection onto the originals would rewrite it for every
        // other holder of those rows, silently and with nothing to read it back
        // against. A clone is one shallow copy per promoted row, which is a
        // handful.
        //
        // ⚠️ FILED UNDER THE SECTION ITS CHAIN HANGS FROM. A sub-task's
        // membership row carries `section_id = null` by design — it takes no
        // place in a column — so left alone every promoted row would land in
        // "No section", which says nothing about the work.
        //
        // ⚠️ AND EXPLICITLY UNPLACED. `link_position` on a sub-task is its
        // index among its SIBLINGS, not a place on this board: left as it came,
        // a first child's 0 would beat a top-level task's 40 on
        // TaskSort::positionOf's tie-break and jump it to the top of every tie
        // group, and resort.js would reproduce that from `data-position`. Null
        // is what `Task::NO_PLACE` reads it as — last, which is the answer the
        // product already gives a row with no place on the board it is asked
        // about.
        //
        // ⚠️ AND `link_rank` GOES WITH IT, OR THE BLANKING ACHIEVES NOTHING.
        // Phase 3 stage 4 asks the rank BEFORE the position — see
        // {@see TaskSort::compare()} — so a promoted row left holding its
        // sibling rank would be compared by that rank against the top-level
        // cards and land wherever its place among its siblings happens to sort,
        // which is the exact bug the paragraph above records, one column along.
        // The two projections are one fact and have to be cleared together.
        $promoted = $promoted
            ->map(function (Task $row) use ($promotedSections): Task {
                $copy = clone $row;
                $copy->link_section_id = $promotedSections[(int) $row->id] ?? null;
                $copy->link_rank = null;

                return $copy;
            })
            ->values();

        // Which task each of them came out of, for the chip on the right of the
        // row. Keyed by the SUB-TASK's id, because that is what list-row has.
        //
        // ⚠️ AND SCOPED TO THIS READER. A parent they may not see is named by
        // no chip at all — see the service.
        $promotedParents = PromotedSubtasks::parentsOf($promoted, $adminId);

        // Which of these repeat, in one query. Without it a recurring task is
        // indistinguishable from any other until somebody opens it — and the
        // one thing a reader needs to know before rescheduling a task is
        // whether another one is coming anyway.
        //
        // ⚠️ THE PROMOTED ROWS ARE IN IT. They are rows in the list like any
        // other, and a marker drawn on some rows and not others reads as a fact
        // about the tasks rather than about which query found them.
        $repeatingIds = app(TaskRecurrenceService::class)->repeatingAmong(array_merge(
            $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            $promoted->pluck('id')->map(fn ($id): int => (int) $id)->all()
        ));

        // ⚠️ WHICH ROWS ARE STILL WAITING FOR SOMETHING, in one query for the
        // whole page — the list draws two hundred rows and every one of them
        // asks it, so asked per row that is two hundred round trips to render a
        // marker.
        //
        // ⚠️ THE SUB-TASKS ARE IN IT. A branch's rows are tasks and can be
        // blocked like any other; leaving them out would draw the marker on the
        // top level only, which reads as "sub-tasks are never blocked".
        //
        // ⚠️ OPEN blockers only, which is the service's own rule: a task whose
        // blockers are all finished is not blocked, and drawing it as such is
        // the fastest way to teach people to ignore the marker.
        $blockedIds = app(TaskDependencyService::class)->openBlockersFor(array_merge(
            $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            $subtasks->pluck('id')->map(fn ($id): int => (int) $id)->all()
        ));

        // ⚠️ THE ANSWERS ARE READ BEFORE THE ORDERING, not with the rest of the
        // view data, because the picker can now order a board BY one of its own
        // fields and the comparator has to be handed the answers to do it. It
        // is the same one query it always was — the list draws a column per
        // field and asking per row would be a query per row — simply asked
        // earlier.
        $fieldValues = app(TaskFieldService::class)->valuesFor(array_merge(
            $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            // The sub-task rows draw the same columns, and they are already
            // in memory — a second query for them would be one per branch.
            $subtasks->pluck('id')->map(fn ($id): int => (int) $id)->all()
        ));

        // ⚠️ ORDERED AFTER THE QUERY, NOT IN IT. `position` is what the team
        // dragged into place and it is the order everything else is a view of,
        // so it is what comes back from the database — see {@see TaskSort} for
        // why the re-ordering is a comparator over models already in memory
        // rather than an ORDER BY nobody's test suite runs on both engines.
        $tasks = $sort->sort($tasks, $fieldValues, $fieldTypes);

        // ⚠️ ONCE FOR THE SCREEN. Which of this board's fields colour a choice,
        // and what each choice's colour is — the cards, the calendar's chips
        // and the undated strip all draw from it, and choiceColors() decodes
        // JSON, so resolving it per tile is that decode once per tile per
        // field. {@see TaskFieldService::colourMap()}.
        $colourMap = TaskFieldService::colourMap($fields);

        $subtasksByParent = $listed->isEmpty()
            ? []
            : $sort->sortTree(TaskTree::byParent($listed), $fieldValues, $fieldTypes);

        // ⚠️ THE WHOLE TREE, UNFILTERED, and only `data-subtree-height` reads
        // it. Handing the view the drawn tree for this would under-report the
        // height of any branch a filter had trimmed, which lights the indent
        // button on a move the endpoint answers with a 422.
        $allSubtasksByParent = TaskTree::byParent($subtasks);

        // ⚠️ ONE INSTANCE, resolved once. CalendarPreference caches the rows it
        // reads for the life of the object, and `app()` hands out a new one per
        // call — asking twice would be asking the database twice.
        $calendars = app(CalendarPreference::class);

        // How this reader reads a calendar, or what this board's workspace
        // admins chose for everybody there who has not chosen. `?cal=` wins when it is there, so a
        // link somebody sends shows what the sender saw.
        // ⚠️ THE URL'S WIDTH FIRST, THEN THE ROW — see the same call in
        // MyTasksController: the `+ −` beside the stepper is a link carrying
        // `?span=`, so the press has to beat the preference it is about to
        // overwrite.
        // ⚠️ THE URL BEATS THE DEFAULT, THE DEFAULT BEATS THE ROW — the same
        // precedence `MyTasksController::mine()` now gives `?cal=`.
        // `$landing` is null the moment the request speaks.
        $preference = $calendars->resolve($adminId, $request->query('cal') ?? $landing?->mode, $request->query('span'), (int) $found->tenant_id);

        // Whether this reader may set what everybody in this board's
        // workspace starts with. Presentation only: the endpoint checks the
        // same thing and is what actually decides.
        $canSetDefault = Membership::isAdmin((int) $found->tenant_id, $adminId);

        // ⚠️ THE SAME QUESTION ABOUT THE OTHER TILE. A board card and a
        // calendar chip both draw a task as a box with a title, and both had
        // decided once, in a template, how much else that box says. The
        // answers are stored apart — see BoardPreference — so a reader can
        // want labels on a card and not on a chip.
        //
        // ⚠️ ONLY WHERE A CARD IS DRAWN, unlike the calendar's above it. The
        // window has to be resolved on every view because the switcher's
        // calendar link carries it; this decides what a CARD says, and the
        // list, the calendar and the timeline draw none — so asking would be
        // two queries per page whose answer nothing reads. board-menu is drawn
        // under the same condition, and app.partials.board falls back to the
        // same constants.
        //
        // ⚠️ ONE INSTANCE, resolved once, for the reason the calendar's is:
        // the class caches the rows it reads and `app()` hands out a new
        // object per call.
        $boards = $view === 'board' ? app(BoardPreference::class) : null;
        $cards = $boards?->resolve($adminId, (int) $found->tenant_id) ?? ['details' => BoardPreference::FALLBACK_DETAILS];

        // ⚠️ HOISTED so the agenda can be resolved from them. The window and
        // the day's layout are one decision, and a template that took the
        // second half of it is a template a controller test cannot reach.
        $calendarWindow = CalendarWindow::from(
            $preference['mode'],
            $request->query('month'),
            $request->query('week'),
            $request->query('day'),
            $request->query('year'),
            $preference['span'],
            // ⚠️ THE READER'S INSTANT — the same line MyTasksController carries,
            // for the same reason: the window's fallbacks and the agenda drawn
            // inside it have to be answering one clock.
            $readerNow,
            // This VIEWER's own week start — per-viewer on a shared board,
            // the same terms `$clock` above states.
            app(RegionPreference::class)->carbonFirstDay($adminId)
        );
        // ⚠️ AFTER THE WINDOW, because a bar is only a bar against the days on
        // screen: work running from July into September is drawn from the first
        // cell to the last, with no grip on either end, and August has to be
        // known before that can be said. {@see CalendarSpans}.
        // ⚠️ THE CALENDAR'S WORK, DONE FOR THE CALENDAR ONLY. Bucketing chips,
        // clipping bars to the window and packing a lane strip per row is the
        // grid's arithmetic, and three of this page's four views draw no grid —
        // it was being computed for the board, the list and the timeline and
        // thrown away.
        // ⚠️ HOISTED OUT OF THE PLAN, because the year counts the very
        // chips the grid would have drawn. One walk over tasks already in
        // memory, and one definition of what is ON this calendar — a year
        // built from $tasks directly would restate which tasks become a chip
        // and would drift the first time that rule moved.
        // ⚠️ STAMPED ON EVERY CHIP, never left null: MineWire drops a null
        // `can_edit` and the React calendar reads a missing one as "no", so a
        // chip with no opinion could not be dragged on its own board.
        $canEditBoard = $this->access()->canEdit((int) $found->id, $adminId);
        $chips = $view === 'calendar'
            ? $this->calendarChips(
                $tasks,
                $repeatingIds,
                $sortOptions,
                $colourMap,
                $fieldValues,
                $canEditBoard
            )
            : [];

        // ⚠️ NOT ON A YEAR. CalendarSpans packs LANES — arithmetic in rows of
        // seven, over one contiguous grid — and a year is twelve grids that
        // each pad themselves, so it would pack 365 days of lanes nothing
        // draws. {@see CalendarYear} does the year's own counting.
        $dayKeys = $view === 'calendar' && !$calendarWindow->isYear()
            ? array_map(static fn ($day): string => $day->format('Y-m-d'), $calendarWindow->days())
            : [];
        $plan = $view === 'calendar' && !$calendarWindow->isYear()
            ? CalendarSpans::plan($chips, $dayKeys)
            : ['byDate' => [], 'rows' => [], 'covering' => []];
        $byDate = $plan['byDate'];

        // The year: twelve small month grids and a count per day, or null on
        // every window that is not one. Resolved here rather than in the
        // template, and branched on there — exactly the way the agenda is.
        $calendarYear = $view === 'calendar' && $calendarWindow->isYear()
            ? CalendarYear::build(
                $calendarWindow->anchor->year,
                $chips,
                $readerNow->format('Y-m-d'),
                $calendarWindow->firstDay
            )
            : null;

        // ⚠️ SPELLED ONCE. Three of the view-vars below need the canonical
        // state of the same unmutated $query; computing it three times was
        // pure waste on the page's hot path.
        $canonicalState = ViewState::canonical($query);

        // ⚠️ ONE READ OF `task_compose_preferences`, AND THE COUNT IS PINNED.
        // That row now answers two questions this page asks on the day view —
        // how long a composed task is, and where this VIEWER'S own day folds —
        // and `AgendaComposeLengthViewTest` asserts the render makes exactly one
        // such query (nought on the list and the board). Two call sites would
        // have been two queries and a red test that was right to be red.
        //
        // ⚠️ AND THE TWO ANSWERS ARE GATED DIFFERENTLY, which is why they are
        // spent separately below rather than folded together here: the LENGTH
        // needs write rights on this board (it sizes a composer only a writer
        // sees), and the WINDOW needs none — a reader who can only look still
        // reads their own hours on their own screen.
        //
        // ⚠️ TWO MODES DRAW A CLOCK, so both answers are spent on two rather
        // than one — the working window folds a multi-day window exactly as it
        // folds a day, and the composer stands on either.
        $composeDefaults = $view === 'calendar'
            && ($calendarWindow->isDay() || $calendarWindow->isDays())
                ? $this->composeDefaults->forAdmin($adminId)
                : null;

        // ⚠️ THE PEOPLE, HOISTED OUT OF THE ARRAY BELOW, because two keys
        // need them now: the filter bar's assignee picker offers them, and the
        // LIST's assignee column is only drawn by default where there is more
        // than one of them to tell apart. One directory read, not two.
        $assignable = $this->assignableAdmins((int) $found->id);

        // ⚠️ THE READER'S OWN VISIBLE SPACES, NOT JUST THIS ONE — the Arrange
        // panel's `space` narrowing is stored once, shared by `/mine` and
        // every board's own calendar, so checking it against only THIS
        // board's own id would read back null (and silently clear it) the
        // moment a reader last narrowed it on a DIFFERENT board of theirs.
        $arrange = $calendars->resolveArrange($adminId, $this->access()->visibleSpaceIds($adminId));

        // ⚠️ SHARED WITH `overdue` BELOW, the same reasoning
        // MyTasksController's own gives: the Arrange panel's two blocks (E,
        // plan §4) build a chip identically, parentId included.
        $panelChip = fn (Task $task): array => CalendarChip::forPanel(
            CalendarChip::fromTask(
                $task,
                repeats: !empty($repeatingIds[$task->id]),
                canEdit: $canEditBoard,
                offered: $sortOptions,
                fields: TaskFieldService::colouredAnswers($colourMap, $fieldValues[(int) $task->id] ?? []),
                answers: $fieldValues[(int) $task->id] ?? []
            ),
            $task
        );

        // ⚠️ THE 59 KEYS ARE NOW AN ADAPTER'S INPUT RATHER THAN A TEMPLATE'S
        // — dev-docs/2026-09-14-pijuapp-board-design.md's flip. Not one of
        // them changed: {@see \App\Services\Board\BoardWireData::for()}
        // documents THIS array, by name and by count, as what it is handed
        // ("Exactly the array `SpaceController::show()` hands
        // `view('app.space', [...])` — 59 keys"), so the least dangerous
        // crossing is the one that leaves every key exactly where it was and
        // changes only what the method does with them at the end. A key edited
        // "while we are here" would be a change no contract test in the tree
        // could tell apart from the flip itself.
        $props = [
            // ⚠️ ONE BOARD, and named here rather than in the view for the
            // reason MyTasksController gives at its own two call sites: which
            // channels a screen opens is a decision, and a decision made in
            // Blade is one no test can reach.
            'liveSpaceIds' => [(int) $found->id],
            'space' => $found,
            // ⚠️ WHERE THIS BOARD LIVES. Every self-link on the page — the
            // view switcher, the filter form, the calendar's stepper — is built
            // from this rather than from the id, so a page reachable at more
            // than one path keeps the one the reader arrived by.
            'spaceUrl' => SpacePath::for((int) $found->id, $found->name),
            'sections' => $sections,
            'tasks' => $tasks,
            'role' => $this->access()->roleIn((int) $found->id, $adminId),
            'canEdit' => $this->access()->canEdit((int) $found->id, $adminId),
            'canManage' => $this->access()->canManageSpace((int) $found->id, $adminId),
            // ⚠️ WHERE A SECTION MAY BE COPIED TO, and it is a list of boards
            // the reader may WRITE, not of boards they can see: the modal's
            // picker offers only places the endpoint would accept, so a reader
            // never chooses a board and then meets a refusal.
            //
            // ⚠️ AND ONLY WHERE THE DIALOG IS ACTUALLY DRAWN — the LIST, with
            // the headings as sections, for somebody who may arrange this
            // board. That is the condition app.partials.list includes it
            // under, and it has to be the condition here too: a board opened in
            // Board, Calendar or Timeline view was loading every visible space
            // and asking canEdit() about each to build a picker no markup on
            // the page would read.
            'duplicateSpaces' => $view === 'list'
                && $grouping->isSection()
                && $this->access()->canEdit((int) $found->id, $adminId)
                ? $this->writableSpaces($adminId, (int) $found->tenant_id)
                : collect(),
            // Whether this board is in the reader's rail, for the toggle in
            // the header. Their own pin, and nobody else's.
            'isPinned' => app(TaskSpacePins::class)->has((int) $found->id, $adminId),
            // ⚠️ WHO CAN SEE THIS BOARD, in the two facts the masthead has room
            // for: the owner's face and a count. Rendered with the page rather
            // than fetched with the Access panel — a preview that appears only
            // after a press is not a preview — and it is the one part of that
            // panel the board pays for up front.
            //
            // Not conditional on anything: every reader of a shared board is
            // entitled to know how widely it is shared, and the personal board
            // draws no control at all, so the answer is unused there rather
            // than withheld.
            'audience' => app(SpaceAudience::class)->preview($found),
            'view' => $view,
            // ⚠️ WHAT THIS BOARD DOES **NOT** OFFER, which is what the switcher
            // takes — a list of what to leave out rather than a list of what to
            // draw. The partial's own note says why: a caller that hands over
            // the tabs it wants restates every icon and every translation key,
            // and then keeps the old glyph when somebody changes one.
            //
            // ⚠️ AND IT IS DERIVED FROM `$tabs` READ AT THE TOP, not asked
            // again — which is what the static half is for. One read, one
            // answer: the gate that redirected and the strip that is drawn
            // cannot come to disagree about what this board offers, and there
            // is one place that knows how to turn the one into the other.
            // {@see SpaceTabs::hiddenIn()}.
            'viewTabsWithout' => SpaceTabs::hiddenIn($tabs),
            // Rendered onto <body> by the base layout.
            //
            // ⚠️ NO 'tasks-wide' HERE ANY MORE, and the view no longer decides
            // the page's width. That class released the 1180px reading measure
            // for the board and the timeline alone, so switching to List or
            // Calendar narrowed the toolbar the switch itself lives in while
            // the app bar above it stayed full width. The measure is off for
            // every page's shell now — see `.tasks-shell--page` in tasks.css.
            'bodyClass' => 'tasks-page',
            // Computed for every view rather than only the calendar: they are
            // three array walks over a collection already in memory, and
            // branching the view data on the view is how a partial ends up
            // reading a variable the controller only sometimes set.
            'calendar' => $calendarWindow,
            // ⚠️ RESOLVED HERE, not in the template. See DayAgenda::forWindow():
            // null on every window that is not a day, which is what the shared
            // grid partial branches on.
            // ⚠️ THE BARS ARE IN IT. A day is not a grid, so it draws no
            // lanes — work that runs across this date belongs in the all-day
            // band, which is what a fortnight of it IS on the Tuesday in the
            // middle.
            // ⚠️ AND THE WINDOW IS THE VIEWER'S OWN, on a screen everybody
            // else can open too. That is not the leak `timeBlocks => false`
            // below refuses: a working window changes only which HOURS this
            // browser draws and which it folds away, never what is in them —
            // two colleagues opening the same board's Tuesday see the same
            // meetings, one of them from 07:00 and the other from 09:00. It is
            // per-viewer RENDERING of a shared screen, the same way the
            // appearance density and the reader's own locale already are.
            //
            // ⚠️ AND IT IS READ ONLY ON THE DAY VIEW, the condition
            // `newTaskMinutes` below states at length: the window is spent by
            // the agenda alone, and every other mode would be paying for a
            // query it draws nothing with.
            'agenda' => DayAgenda::forWindow(
                $calendarWindow,
                $byDate,
                $readerNow,
                $plan['covering'],
                $composeDefaults === null
                    ? null
                    : TaskComposeDefaults::window(
                        $composeDefaults['work_start'],
                        $composeDefaults['work_end']
                    ),
                $clock
            ),
            // ⚠️ THE MULTI-DAY CLOCK, on exactly the terms the day's states
            // above: null on every window that is not that mode, the bars
            // merged in because a column is a clock and not a cell, and the
            // same working window shared by every column — there is one ruler.
            // {@see \App\Services\MultiDayAgenda}.
            'daysAgenda' => MultiDayAgenda::forWindow(
                $calendarWindow,
                $byDate,
                $readerNow,
                $plan['covering'],
                $composeDefaults === null
                    ? null
                    : TaskComposeDefaults::window(
                        $composeDefaults['work_start'],
                        $composeDefaults['work_end']
                    ),
                $clock
            ),
            // ⚠️ THE AGENDA LIST'S ONE PROP, from this board's own tasks (no
            // feeds, no blocks — `timeBlocks` below is false). Schedule pages
            // only; NOT `schedule`, which is the date picker's chrome.
            ...($calendarWindow->isSchedule()
                ? ['scheduleByDate' => CalendarSpans::listed(
                    $byDate,
                    $plan['covering'],
                    $dayKeys
                )]
                : []),
            // ⚠️ AND THE YEAR, on the same terms. See where it is built.
            'year' => $calendarYear,
            // ⚠️ HOW LONG THIS READER'S NEW TASKS ARE, for the composer that
            // stands on the clock. Asked ONLY on the day view and ONLY of
            // somebody who may write to this board — the two conditions under
            // which the composer exists at all — so the other three calendar
            // modes, and every reader who can only look, pay nothing for it.
            //
            // ⚠️ AND IT IS RENDERED RATHER THAN FETCHED, unlike quick add's
            // copy of the same answer. That box has a read of its own to ride
            // ({@see quickAddBoards()}); this composer has none, and one that
            // asked on first press would draw a block at one height and resize
            // it under the reader when the answer landed.
            //
            // ⚠️ `$view === 'calendar'` AS WELL AS `isDay()`, for the reason the
            // `$plan` above states about itself: the WINDOW is resolved for
            // every view, so a reader whose last calendar mode was the day was
            // paying for this read on the board, the list, the timeline and the
            // bin — pages that draw no canvas to put it on.
            // The day-view condition now lives on `$composeDefaults` where the
            // read is made; what stays here is the half the window does not
            // share — write rights on this board.
            'newTaskMinutes' => $composeDefaults !== null
                && $this->access()->canEdit((int) $found->id, $adminId)
                    ? $composeDefaults['duration']
                    : null,
            // ⚠️ NEVER, ON A SPACE'S OWN CALENDAR. Time blocks are personal —
            // a space calendar is a shared screen and one reader's plan has no
            // business on it, the same GoogleEventChip precedent — so this
            // grid draws none, and the two controls that CREATE one (the
            // composer's block mode, and the menu's "Plan time…" row) must not
            // be offered where the result would be invisible. Stated rather
            // than left unset: the partial reads it on every render, which is
            // what keeps a screen that forgot it failing loudly instead of
            // quietly offering the wrong thing. {@see MyTasksController}.
            'timeBlocks' => false,
            'details' => $preference['details'],
            // A board is shared, so who a task belongs to is a real question
            // here — unlike on the cross-space calendar, where every row is the
            // reader's own. Declared beside the catalogue rather than here, so
            // a detail nobody offers cannot be added without noticing.
            // ⚠️ NOTHING, ON A YEAR. A year draws no chips, so every switch
            // in that panel would be a control the reader can watch do nothing
            // — and the calendar's menu draws the detail half only when this is
            // non-empty. What they HAVE chosen still rides home untouched:
            // `data-details-other` on the scope is `$details` minus this, so an
            // empty offer posts the whole set back. See detail-picker.js.
            'detailChoices' => $calendarWindow->isYear() ? [] : CalendarPreference::DETAILS_ON_A_BOARD,
            'canSetDefault' => $canSetDefault,
            // Only for somebody who can act on it: the sentence it feeds is
            // drawn under the same condition, so reading it for everybody else
            // is a query whose answer is thrown away.
            'everyone' => $canSetDefault ? $calendars->forEveryone((int) $found->tenant_id) : [],
            // ⚠️ NAMED APART FROM THE CALENDAR'S, and it has to be: the
            // controller hands both to every view, and a board and a calendar
            // asking `$details` would be one preference wearing two hats.
            'cardDetails' => $cards['details'],
            // A board is shared, so who a card belongs to is a real question
            // here — unlike on My tasks, where every card is the reader's own.
            'cardDetailChoices' => BoardPreference::DETAILS_ON_A_BOARD,
            'cardEveryone' => $canSetDefault && $boards !== null ? $boards->forEveryone((int) $found->tenant_id) : [],
            // ⚠️ THE COLUMNS THIS READER HAS PUT AWAY, on this board, under
            // the grouping the page is drawn with — a FILTER applied in the
            // view after every access rule, never a guard. See
            // App\Services\HiddenLanes, and the `lanes` word it insists on:
            // these are the board's vertical stacks, not the list's table
            // columns, which `ColumnPreference` stores.
            'hiddenLanes' => app(\App\Services\HiddenLanes::class)
                ->forGrouping($this->adminId(), (int) $found->id, $grouping->key),
            'byDate' => $byDate,
            // The bars, by day: one lane strip per cell, and the chips those
            // bars are, for the cells to count and the agenda to list.
            'spanRows' => $plan['rows'],
            'spanChips' => $plan['covering'],
            // The timeline's window, computed from the work rather than
            // navigated to: a Gantt answers "how does this lay out", and a
            // month at a time is the question the calendar already answers.
            //
            // ⚠️ AND THE SUB-TASKS ARE IN IT, which they were not until the
            // chart learned to draw them. The window is what decides whether a
            // bar exists at all — TimelineWindow::bar() returns null outside it
            // — so a dated sub-task beyond every top-level date was dropped
            // from the chart and listed under "no due date", which is the one
            // thing this chart promises never to say about work that HAS a
            // date. Measured: a child at +14 on a board whose roots end at +6
            // disappeared into the pile.
            // ⚠️ THE READER'S INSTANT, FOR THE TEMPLATE'S TODAY LINE. The
            // window above is built on it; `timeline.blade.php` was drawing the
            // marker from `now()`, so for a reader whose date differs from UTC
            // the line sat one column away from the column headed "today".
            'readerNow' => Carbon::instance($readerNow),
            'window' => TimelineWindow::from(
                [
                    ...$tasks->map(fn (Task $task): array => [
                        'start' => $task->start_date?->format('Y-m-d'),
                        'due' => $task->due_date?->format('Y-m-d'),
                    ])->all(),
                    ...collect($subtasksByParent)->flatten()->map(fn ($task): array => [
                        'start' => $task->start_date?->format('Y-m-d'),
                        'due' => $task->due_date?->format('Y-m-d'),
                    ])->all(),
                ],
                Carbon::instance($readerNow)
            ),
            // The Arrange panel's own stored state (E, plan §4) — always
            // present, unlike `overdue` below.
            'arrange' => $arrange,
            'undated' => $tasks
                ->filter(fn (Task $task): bool => $task->due_date === null)
                ->map($panelChip)
                ->values(),
            'subtasksByParent' => $subtasksByParent,
            'allSubtasksByParent' => $allSubtasksByParent,
            // ⚠️ EVERY LINK WITH AT LEAST ONE END ON THIS PAGE, RAW. Which of
            // them become arrows and which become a number on a bar is decided
            // by GanttLinks::plan() against the rows that actually got a bar —
            // and only the chart knows that, because a task with no dates has
            // no bar to point at. Handing the view a pre-split answer would
            // mean this method deciding the geometry.
            //
            // ⚠️ AND ONLY THE CHART SPENDS IT, SO ONLY THE CHART ASKS. It
            // was asked on every view on the reasoning that it is one indexed
            // read — which is true and is still a query per board, per list and
            // per calendar render whose answer four of the five branches throw
            // away. The blocked markers above are asked unconditionally because
            // every view draws them; this one is not.
            'dependencyLinks' => $view === 'timeline'
                ? app(TaskDependencyService::class)->linksAmong(array_merge(
                    $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all(),
                    $subtasks->pluck('id')->map(fn ($id): int => (int) $id)->all()
                ))
                : [],
            // ⚠️ BESIDE `$tasks`, NOT INSIDE IT — see where they are built.
            // Empty on every view but the list, and on every unfiltered list.
            'promoted' => $promoted,
            'promotedParents' => $promotedParents,
            // ⚠️ WHICH ROWS ARE PROMOTED, separately from which can NAME their
            // parent. A parent in a space this reader cannot open is
            // deliberately nameless, and a row that could not say so must still
            // be kept out of the drag and out of the section's slots.
            'promotedIds' => $promoted->pluck('id')
                ->mapWithKeys(fn ($id): array => [(int) $id => true])
                ->all(),
            'repeatingIds' => $repeatingIds,
            // Task id => the open blockers holding it up. Absent means nothing
            // is, so `isset()` is what a row asks.
            'blockedIds' => $blockedIds,
            'filters' => $filters,
            // An empty list that only the default hide emptied offers "Show completed", not "Add a task".
            'hiddenDone' => $view === 'list' && $tasks->isEmpty() && $filters->hideDone && $filters->hideDoneByDefault
                && !$filters->isActive() && $filters->search === null
                && Task::visibleTo($adminId)->inSpace((int) $found->id)->topLevel()->whereNotNull('completed_at')->exists(),
            // ⚠️ WHAT view-state.js POSTS BACK, or null when there is nothing
            // new to say. A request that named no filter, order or grouping was
            // ANSWERED from storage, so re-posting it would spend a round trip
            // writing the row it just read.
            //
            // ⚠️ A POST ALONGSIDE THE PAGE, NOT A WRITE DURING THIS GET. CSRF is
            // globally disabled here, so a state-changing GET is a one-click
            // CSRF by construction and AGENTS.md forbids one — "it is only a
            // remembered filter" is not an exception anybody should have to
            // re-derive later. The toolbar stays ordinary links and an ordinary
            // GET form; they work with JavaScript off, they are just not
            // remembered. The same trade view-preference.js already makes.
            'rememberState' => ViewState::isExplicit($request->query())
                ? $canonicalState
                : null,
            // ⚠️ THE NAMED ARRANGEMENTS OF THIS BOARD, and the one the reader is
            // looking at if any. {@see TaskSavedViewService}.
            'savedViews' => $savedViews,
            // ⚠️ MATCHED ON THE STATE, NOT REMEMBERED AS "THE ONE I CLICKED".
            // A saved view lights up whether it was opened by name or rebuilt
            // by hand out of the pickers, and stops being lit the moment a
            // filter is changed — which is the honest answer to "am I looking
            // at my overdue". It costs nothing because both halves of this
            // feature spell a state through ViewState::canonical().
            'savedViewCurrent' => TaskSavedViewService::currentIn(
                $savedViews,
                $view,
                $canonicalState
            ),
            // What "save this as a view" posts. The whole state, spelled the
            // way the table stores it.
            'savedViewState' => $canonicalState,
            // ⚠️ WHETHER THE BOARD TAB HAS TO NAME ITSELF. The switcher writes
            // the board as a BARE URL, so that an untouched board keeps the
            // link people copy — and a bare URL is exactly the one a starred
            // view answers, AND the one the remembered view preference answers.
            // A reader in the list therefore pressed "Board", went to a URL
            // that resolved straight back to the list, and had to press it
            // twice. Where either would claim it the tab says `?view=board` out
            // loud; where neither does, the clean URL survives. Not
            // `$landing !== null`: on `?view=list` the default did not apply,
            // and the tab beside it still must not be bare.
            'bareUrlClaimed' => ViewPreference::claimsBareUrl(
                $storedView,
                $view,
                // ⚠️ AND THE STARRED VIEW ONLY COUNTS WHILE THIS BOARD STILL
                // OFFERS THE SCREEN IT NAMES. Otherwise it stops answering the
                // bare URL — $landing is cleared above — while still being
                // counted here as something that does, and the Board tab writes
                // `?view=board` to outrank a claim nobody is making.
                $savedDefault !== null && SpaceTabs::allows($tabs, (string) $savedDefault->view)
            ),
            'sort' => $sort,
            // ⚠️ MERGED INTO EVERY SELF-LINK ON THE PAGE, beside the filters
            // and for the same reason: switching from Board to List must not
            // silently re-order what is on screen. Empty for the default, so an
            // untouched board keeps the clean URL it has always had.
            'sortQuery' => $sort->queryExtra(),
            // The filter bar's vocabulary: this space's labels and the org-wide
            // ones, which are the only labels a task here can carry.
            //
            // access-checked: the space was resolved through
            // Space::visibleTo() above, and this reads only its own labels.
            'labels' => Label::query()
                ->usableOn((int) $found->id)
                ->orderBy('name')
                ->get(),
            // Only people who can already read the space: an assignee filter
            // naming somebody who could never hold a task here is a control
            // that can only return nothing.
            'assignable' => $assignable,
            // The board's own fields, and every answer on screen — both read
            // above, because the filters and the order need them before the
            // rows are even fetched.
            'fields' => $fields,
            'fieldValues' => $fieldValues,
            // ⚠️ WHICH COLUMNS THIS READER'S LIST DRAWS, AND IN WHAT ORDER,
            // resolved here rather than in the partial: a Blade template that
            // queries is a Blade template nobody can test without a database.
            //
            // ⚠️ THE KEYS ARE TaskSort'S, because every heading carries a menu
            // that sorts and groups by its own column — see ColumnPreference.
            // The name column is not one of them: it is always first and can
            // never be hidden.
            //
            // ⚠️ AND WHO IS ON THE BOARD DECIDES ONE OF THEM. A space with one
            // person on it has an assignee column answering "you" down every
            // row, which is the same nothing `space` says on a board — so it
            // opens hidden there and opens drawn the moment there are two
            // people to tell apart. `$assignable` is everybody who can read
            // this space, the same list the filter bar's picker offers.
            //
            // ⚠️ A DEFAULT, NOT A RULE: the heading menu still hides it, and
            // that choice is stored for THIS board and respected. What the
            // fourth argument refuses is only an INHERITED `-assignee` — the
            // admin-wide row My tasks writes, where the column is hidden
            // because every row is the reader's own. See
            // ColumnPreference::resolve().
            // Built by ColumnPreference::forBoard(), which the phone's
            // `Api\ColumnsController` calls too.
            'columnOrder' => app(ColumnPreference::class)->forBoard(
                $adminId,
                (int) $found->id,
                count($assignable),
                $fields->map(fn ($field): int => (int) $field->id)->all()
            ),
            // ⚠️ THE ORDERS THIS BOARD OFFERS, not the constant: they include
            // one per field above, and the picker builds its "Add sort" list
            // from exactly what it is given.
            'sortOptions' => $sortOptions,
            // What the list's headings are, and what the third picker in the
            // toolbar offers. ⚠️ THE OPTIONS ARE THIS BOARD'S, for the same
            // reason the orders above are: one per custom field.
            'grouping' => $grouping,
            'groupOptions' => $groupOptions,
            'translations' => $this->translations(),
        ];

        // ⚠️ BUILT ONLY WHEN ASKED FOR, AND ONLY ON THE CALENDAR —
        // MyTasksController's own note, verbatim.
        if ($view === 'calendar' && in_array('overdue', $arrange['due'], true)) {
            $today = Carbon::instance($readerNow);

            $props['overdue'] = $tasks
                ->filter(function (Task $task) use ($today, $calendarWindow): bool {
                    $due = $task->due_date?->format('Y-m-d');

                    return $task->completed_at === null
                        && DueBucket::for($due, $today) === DueBucket::OVERDUE
                        // Not already drawn as a chip — MyTasksController's
                        // own note.
                        && ($calendarWindow->isYear() || !$calendarWindow->drawsDate($due));
                })
                ->map($panelChip)
                ->values();
        }

        // ⚠️ THE WINDOW IS BUILT BEFORE EITHER CALL AND HANDED TO BOTH, which
        // is the one way to get this wrong that nothing would report.
        // {@see \App\Services\Board\BoardWireData::for()} takes the page out
        // of {@see \App\Services\Board\BoardTaskQuery} and lets THIS object
        // record the fetch's `nextCursor()`/`hasMore()`
        // ({@see \App\Services\MyTaskWindow::answer()}, which refuses a second
        // write); `MineWire::forView()` then reads those answers back off it.
        // Two windows, or one passed to only one of them, is a response
        // claiming a page it never cut — that method's own docblock, verbatim.
        //
        // ⚠️ AND `timeline` GETS NONE OF IT. {@see MineWire::PAGED_VIEWS} is
        // `['list','board']`, and the gate is that constant rather than "does
        // this view have a React component": `b4917889` is `/mine` losing 33 of
        // 258 bars on a 600-task fixture to exactly that widening, because a
        // SQL `LIMIT` cut by sort POSITION spends slots on undated rows that
        // draw no bar at all. `calendar` is off the list for the same reason
        // and escaped there only by an accident of ordering.
        //
        // ⚠️ THE CONTROLLER DOES NOT FETCH THE PAGE ITSELF. `BoardWireData`
        // re-fetches the board's `tasks` through `BoardTaskQuery` when it is
        // handed a window — "THE ROWS ARE RE-FETCHED, NOT SLICED" — and narrows
        // the sub-task trees, the promoted rows and the lanes onto it. A second
        // fetch here would be the same rows twice and a second chance for the
        // two to disagree about which page this is.
        $window = in_array($view, MineWire::PAGED_VIEWS, true)
            ? new MyTaskWindow($sort, MineWire::PAGE_SIZE, $request->query('cursor'))
            : null;

        $payload = app(MineWire::class)->forView(
            $view,
            BoardWireData::for($props, $window, $adminId),
            $adminId,
            $window
        );

        // ⚠️ AFTER forView() RETURNS, AND `+=` RATHER THAN array_merge() — the
        // same call `MyTasksController.php:1323` makes, for the reasons stated
        // there in full: this is PAGE CHROME, unchanged by a fetch-more, so
        // none of it may enter {@see MineWire::COMMON_KEYS} and ride on every
        // page of a scroll, and the wire's own keys win on any collision.
        //
        // ⚠️ THE FOUR BOARD ARGUMENTS ARE WHAT MAKES THIS THE BOARD'S CHROME
        // AND NOT `/mine`'s, and each has one wrong answer that looks right:
        //
        //   * `$request->getPathInfo()` — THE PATH THE READER ARRIVED BY, never
        //     `space_path($found)` rebuilt from the id. A board answers at more
        //     than one spelling, every self-link on the page is built off this,
        //     and `appScreen()` puts the SAME value on `url` for
        //     `useChrome()` — so the two must be one string or the address bar
        //     and the chrome disagree. It is `$spaceUrl`'s own rule
        //     (`:942`), one surface along.
        //   * `viewTabsWithout` — this board's own hidden tabs, derived from
        //     the `$tabs` read at the top of this method and never asked a
        //     second time, so the gate that redirects and the strip that is
        //     drawn cannot come to disagree.
        //   * `$found` — the board MODEL, which swaps `/mine`'s masthead for
        //     {@see SpaceMast::for()}'s. It is the row this method already
        //     resolved and access-checked; passing an id would be a second
        //     `find()` and a second chance to resolve a different board.
        //   * `duplicateSpaces` — the writable-board list under its own three
        //     conditions (this array's own key, computed at `:961`).
        //     {@see \App\Services\Mine\MineScreen::duplicateDestinations()}
        //     restates those conditions rather than trusting the collection,
        //     so the empty `collect()` this method passes off the list view
        //     still answers `null` — "no dialog", not "a dialog with nowhere
        //     to copy to".
        //
        // `canManage` is the fifth, and it answers one control: the column
        // menu's "Manage custom fields" link, which `/mine` correctly does not
        // draw. {@see \App\Services\Mine\MineScreen::columnsChrome()}.
        $payload += app(MineScreen::class)->chrome(
            $payload,
            // ⚠️ THE BOARD'S OWN ID WHERE `/mine` NAMES THE READER'S PERSONAL
            // ONE, and the argument is only ever spent as
            // {@see \App\Services\SpaceTabStrip::for()}'s `$spaceId` — which
            // that method does not read at all once `$without` is given, as it
            // is on the next line. It is handed over because it is the
            // semantically right board to name, exactly as
            // {@see \App\Services\Mine\MineScreen::tabs()}'s own docblock
            // says of `/mine`'s.
            (int) $found->id,
            $request->getPathInfo(),
            $props['viewTabsWithout'],
            $found,
            $props['duplicateSpaces'],
            $props['canManage'],
            // The Calendar tab's last-used mode, off the calendar — the rows
            // `$calendars` already read, so no second query.
            $calendars->resolve($adminId, null, null, (int) $found->tenant_id)['mode']
        );

        // ⚠️ TOP-LEVEL AND `Inertia::optional()`, BOTH LOAD-BEARING — the pair
        // every screen hosting this masthead ships beside `mast`, built for
        // exactly this line. `only:` names top-level keys and cannot reach
        // inside an array prop, and `optional()` is what keeps both ABSENT from
        // the first render: `MastHost.tsx` keys each popover's body on its prop
        // ARRIVING, so an eager bundle would not merely cost two queries on
        // every board load, it would delete the loading state that file was
        // fixed to have. {@see SpaceMast::popoverProps()}.
        $payload += SpaceMast::popoverProps($found, $adminId);

        // ⚠️ THROUGH appScreen(), NEVER Inertia::render() — the difference is
        // five props a React work surface cannot run without (`title`, `url`,
        // `bodyClass`, `flash`, `appShell`), and rendering the payload alone
        // sent none of them: `url` arrived `undefined` and the screen died on
        // `href.split('#')` before drawing a row, inside a shell that still
        // drew. Nothing in the suite could catch it —
        // `MyTasksController.php:1325-1345` records the whole finding.
        //
        // ⚠️ `$props + [...]` INSIDE THE TRAIT KEEPS THE LEFT SIDE, so this
        // payload's own `bodyClass` — `'tasks-page'`, straight off the array
        // above, and deliberately without `tasks-wide` — wins over the trait's
        // identical default rather than the two fighting over it.
        //
        // ⚠️ AND THE TITLE IS THE BOARD'S BARE NAME, which is what
        // `space.blade.php:15`'s own `@section('title', $space->name)` has
        // always put in the tab. Not `name · view`: the view switcher is on
        // screen and says which of the four is drawn, and a title that changed
        // under a tab press would rewrite the reader's history entry for a
        // move inside one page.
        return $this->appScreen($request, 'App/Mine', (string) $found->name, $payload);
    }

    /**
     * This board's dated work as calendar chips, in one flat list.
     *
     * ⚠️ NOT BUCKETED HERE ANY MORE. A task with a start date is drawn as a BAR
     * across the days it runs, so which cell a chip belongs to is no longer one
     * date — {@see CalendarSpans::plan()} decides it against the window.
     *
     * Undated work is NOT bucketed onto today — the view lists it separately,
     * under its own heading. A calendar that invents a date is worse than one
     * that admits it has none, because the reader cannot tell which rows were
     * guesses.
     *
     * Bucketed as chips rather than as models: the cross-space calendar draws
     * rows from three modules that have no model in common, and one chip
     * partial serves both grids.
     *
     * @param \Illuminate\Support\Collection<int, Task> $tasks
     * @param array<int, bool> $repeatingIds Which of them repeat, resolved once
     *        for the whole board rather than per chip.
     * @param array<int, string>|null $offered Which orders this board offers,
     *        so a chip states only the facts the picker can ask for.
     *        {@see TaskSort::facts()}.
     * @return array<int, array<string, mixed>>
     */
    private function calendarChips(
        $tasks,
        array $repeatingIds = [],
        ?array $offered = null,
        array $colourMap = [],
        array $fieldValues = [],
        bool $canEdit = false
    ): array {
        $chips = [];

        foreach ($tasks as $task) {
            if ($task->due_date === null) {
                continue;
            }

            $chips[] = CalendarChip::fromTask(
                $task,
                repeats: !empty($repeatingIds[$task->id]),
                canEdit: $canEdit,
                offered: $offered,
                // ⚠️ THE MAP IS BUILT ONCE FOR THE SCREEN and handed in.
                // choiceColors() decodes the definition's JSON, and a calendar
                // draws a hundred of these — resolving it per chip would be
                // that decode once per chip per field.
                fields: TaskFieldService::colouredAnswers($colourMap, $fieldValues[(int) $task->id] ?? []),
                // ⚠️ THE RAW ANSWERS, which is what the browser re-sorts on —
                // a different question from `fields` above, which is the
                // coloured subset the chip draws. This board offers field
                // orders, and a chip that cannot answer the key it is being
                // sorted by is a chip that stops moving. {@see TaskSort::facts()}.
                answers: $fieldValues[(int) $task->id] ?? []
            );
        }

        return $chips;
    }

    /**
     * Admins who can be assigned a task in this space.
     *
     * GET /tasks/{space}/assignable
     *
     * ⚠️ Only people who can already read the space. Assignment does not grant
     * access, so a picker built from the full admin list would offer choices the
     * server refuses.
     *
     * ⚠️ `recent` IS ASKED FOR, NOT ALWAYS SENT. Three things read this answer
     * — the drawer's people popover, assignee-pick.js behind every row's
     * assignee disc, and the comment box's @ picker — and only the first has
     * any use for a shortlist. Computing it for the other two would be two
     * timeline queries per board menu for a field nobody reads, so the drawer
     * asks with `?recent=1` and the rest get exactly what they got before.
     *
     * ⚠️ AND THE DRAWER ONLY ASKS WHEN IT COULD DRAW IT. The popover renders
     * the shortlist behind `viewer_can_edit`, so a read-only reader's open
     * would otherwise pay for a list the panel then declines to show.
     *
     * ⚠️ `recent` IS A SUBSET OF `admins`, ALWAYS. It is the reader's own
     * shortlist — who they last put on a task, anywhere — narrowed here to the
     * people this board's picker may offer. Answered as ids rather than as a
     * second list of people because it IS the first list, in another order: a
     * second copy is how a picker comes to draw one colleague under two
     * spellings. {@see \App\Services\RecentPeople}.
     *
     * ⚠️ AND THE NARROWING IS THE ACCESS RULE, not a tidy-up. Recency is read
     * off the reader's whole history, which spans boards; sending an id
     * through unintersected would tell this board's picker that an admin it
     * may not offer exists.
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function assignable(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $admins = $this->assignableAdmins((int) $found->id);

        if ($request->filled('limit')) {
            $limit = max(1, (int) $request->input('limit'));
            $admins = array_slice($admins, 0, $limit);
        }

        if (!$request->boolean('recent')) {
            return $this->ok(['users' => $admins]);
        }

        return $this->ok([
            'users' => $admins,
            'recent' => $this->recentlyAdded($admins),
        ]);
    }

    /**
     * The reader's own shortlist, kept to people this space's picker may offer.
     *
     * @param array<int, array<string, mixed>> $admins What assignableAdmins() answered.
     * @return array<int, int>
     */
    private function recentlyAdded(array $admins): array
    {
        $offered = [];

        foreach ($admins as $admin) {
            $offered[(int) $admin['id']] = true;
        }

        if ($offered === []) {
            return [];
        }

        $recent = app(RecentPeople::class)->forActor($this->adminId());

        return array_values(array_filter($recent, static function (int $id) use ($offered): bool {
            return isset($offered[$id]);
        }));
    }

    /**
     * The labels a task in this space can carry.
     *
     * GET /tasks/{space}/labels
     *
     * ⚠️ EXACTLY WHAT THE WRITE ACCEPTS, which is the only reason this exists
     * as an endpoint rather than as a second query somewhere: the space's own
     * labels plus the org-wide ones, which is the allowlist
     * {@see TaskService::setLabels()} builds before it attaches anything. A
     * picker offering one label more than that is a control whose choice the
     * server silently drops.
     *
     * ⚠️ THE PAGE THIS IS FOR IS My tasks. Its own `$labels` is org-wide labels
     * PLUS every board the reader can see — right for a filter panel, wrong for
     * a menu on one row, because it would offer board A's label for a task on
     * board B. So a row from a board that is not the page's fetches its own
     * vocabulary the first time its menu is opened, the same shape the assignee
     * picker takes.
     *
     * ⚠️ A READ, scoped by findSpaceOr404() — a space the reader cannot see is
     * a 404 here as everywhere else, so this cannot be used to learn which
     * spaces exist or what anybody calls their labels.
     *
     * @param int $space
     * @return JsonResponse
     */
    public function labels(int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        return $this->ok(['labels' => $this->labelsFor($found)]);
    }

    /**
     * What quick add needs to know about ONE board, in one round trip.
     *
     * GET /tasks/{space}/quick-add
     *
     * ⚠️ THREE VOCABULARIES, ONE REQUEST, and the reason is what quick add does
     * with them: `@who`, `#label` and `>column` are all resolved AGAINST A
     * BOARD, so choosing a different one under `/board` invalidates all three
     * at once. Three endpoints would mean three round trips and three chances
     * for the menu to be filtering against the board before last.
     *
     * ⚠️ NOTHING NEW IS QUERIED HERE. The sections are
     * {@see TaskSpaceService::sectionsFor()}, the labels are exactly what
     * {@see labels()} answers, and the people are exactly what
     * {@see assignable()} answers — which is the point: a picker that offered
     * one name more than those would be a control whose choice the write
     * refuses.
     *
     * ⚠️ A READ, scoped by findSpaceOr404(). A board the reader cannot see is a
     * 404 here as everywhere else, so this cannot be used to learn which boards
     * exist or what anybody calls their columns.
     *
     * @param int $space
     * @return JsonResponse
     */
    public function quickAdd(int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        return $this->ok([
            'sections' => $this->spaces->sectionsFor((int) $found->id)
                ->map(fn ($section): array => [
                    'id' => (int) $section->id,
                    'name' => (string) $section->name,
                    // ⚠️ SAID OUT LOUD, because filing into one of these
                    // COMPLETES the task on arrival — TaskService::insert()
                    // calls markComplete() when the section says so. A composer
                    // that dropped a task into "Done" without warning would be
                    // closing work the moment it was written down.
                    'is_done' => (bool) $section->is_done_section,
                ])->values()->all(),
            'labels' => $this->labelsFor($found),
            'users' => $this->assignableAdmins((int) $found->id),
        ]);
    }

    /**
     * The boards quick add may file into, and the reader's own.
     *
     * GET /tasks/quick-add/boards
     *
     * ⚠️ NO `default_id`. Which board a draft starts on is decided by the PAGE
     * the box was opened over — this board when there is one, the personal
     * space otherwise — and the server does not know which that was. Answering
     * with a default here would be a second opinion the client has to ignore.
     *
     * ⚠️ THE PERSONAL SPACE IS LOOKED UP, NEVER MADE. `personalFor()` writes,
     * which is why `/tasks/mine` is the only GET in the product that may — and
     * opening a picker is not asking for a board to be
     * created. A reader who has never had one is answered with a null id, quick
     * add offers it by name anyway, and `POST /tasks/personal/items` makes it on
     * the way past, which is where that write already lives.
     *
     * ⚠️ AN EMPTY LIST IS THE HONEST ANSWER for a view-only admin: no board
     * they may write in, and no personal space, because making one needs module
     * edit. The box says so rather than offering a destination the create would
     * refuse.
     *
     * @return JsonResponse
     */
    public function quickAddBoards(Request $request): JsonResponse
    {
        $adminId = $this->adminId();
        $personal = $this->spaces->personalIfExists($adminId);

        // ⚠️ ONE "MY TASKS", ABOVE EVERY WORKSPACE. Personal boards used to be
        // per company workspace, and this list offered one under each heading.
        // They now live in the personal workspace every person already owns, so
        // the box offers a single row — no workspace name, drawn above the
        // company groups — and the create always lands there.
        $names = Workspaces::names();
        $personalTenantId = (int) (DB::table('tenants')->where('personal_for_user_id', $adminId)->value('id') ?? 0);
        $personals = [[
            // ⚠️ THE BOARD'S OWN WORKSPACE when there is a board: a legacy
            // personal board can sit in an ordinary workspace, and a create
            // queued under the personal one would be refused whole.
            'tenant_id' => $personal !== null && (int) ($personal->tenant_id ?? 0) !== 0
                ? (int) $personal->tenant_id
                : ($personalTenantId !== 0 ? $personalTenantId : null),
            'id' => $personal === null ? null : (int) $personal->id,
            'name' => $personal === null
                ? (string) __('app.personal_space')
                : (string) $personal->name,
            // ⚠️ NEVER A WORKSPACE HEADING. The panel buckets by `workspace`;
            // leaving it null puts this row in a nameless group the client
            // draws first, before ALI / RIPA / … .
            'workspace' => null,
            'default' => true,
        ]];

        return $this->ok([
            'boards' => $this->spaces->writableFor($adminId),
            'personals' => $personals,
            // ⚠️ WHICH WORKSPACE'S BOARDS GO ON TOP — the one the reader is
            // looking at, which is the lens they last chose
            // (RemembersWorkspaceLens) and otherwise the default
            // workspace. A picker that opened on the same order whatever
            // page it was opened over made somebody narrowed to one
            // workspace scroll past two others to reach the boards in
            // front of them.
            //
            // ⚠️ ORDERING ONLY, AND VALIDATED ANYWAY. Nothing on this route
            // narrows or widens a read, and the session value is checked
            // against the membership list before it is believed — the answer
            // is the same list of boards whatever it says.
            //
            // ⚠️ THE PERSONAL ROW IS NOT IN THIS ORDERING. It is always first,
            // outside every workspace group; `preferred` only rearranges the
            // company headings underneath.
            'preferred' => $this->preferredWorkspace($request, $names, TenantContext::active()),
            'personal' => [
                'id' => $personal === null ? null : (int) $personal->id,
                // ⚠️ THE SPACE'S OWN NAME when it exists, the translated
                // default when it does not — never a word invented here.
                // TaskSpaceService::personalFor() names it `app.personal_space`
                // and the reader may have renamed it since; a picker calling it
                // something else would put two names on one board.
                'name' => $personal === null
                    ? (string) __('app.personal_space')
                    : (string) $personal->name,
                // ⚠️ NO WORKSPACE HINT. There is one My tasks, not one per
                // company workspace — naming the active one here would put it
                // back under a heading the row is meant to sit above.
                'workspace' => null,
            ],
            // ⚠️ WHAT THIS READER'S BOX OPENS HOLDING, and it rides THIS read
            // rather than being rendered into every page in the product. The
            // partial used to resolve it in Blade, which meant one query per
            // page — Trash, Spaces, Settings and every board — for a box that
            // is usually never opened. This request is made exactly when it is,
            // and it is already the one the box waits for before it can file
            // anything anywhere.
            //
            // ⚠️ THE THREE ANSWERS, NOT THE `chosen` FLAG BESIDE THEM: that
            // one is for the settings tab, which is the only screen that has to
            // tell "never chosen" from "chose nothing".
            'defaults' => array_intersect_key(
                $this->composeDefaults->forAdmin($adminId),
                ['due' => true, 'priority' => true, 'duration' => true]
            ),
        ]);
    }

    /**
     * `GET /quick-add/suggestions?q=` — the reader's own finished tasks that
     * contain what they are typing, for quick add
     * (dev-docs/2026-10-12-simpler-surface-features.md D13–D14).
     *
     * ⚠️ OWN TASKS ONLY: assigned to the reader, or HOMED in one of their
     * personal spaces — the definition the device's `view/suggest.ts` also
     * uses, because the local store has no `completed_by`. Completed in the
     * last 90 days, of type `task` (no approvals), still visible to them
     * (`visibleTo` is what drops a workspace they have left), newest first,
     * `limit 50` before the dedupe by lower-cased title, then five.
     *
     * ⚠️ `[]` WHEN THE PREFERENCE IS OFF, and for under two characters. The
     * needle is escaped and accent-blind ({@see LikeSearch::folded()}); no
     * index is promised under RLS.
     *
     * @return JsonResponse
     */
    public function quickAddSuggestions(Request $request): JsonResponse
    {
        $adminId = $this->adminId();
        $term = trim(mb_substr((string) $request->query('q', ''), 0, 120));

        if (mb_strlen($term) < 2 || ! app(SuggestionsPreference::class)->isOn($adminId)) {
            return $this->ok(['suggestions' => []]);
        }

        $rows = Task::query()
            ->visibleTo($adminId)
            ->where('tasks.type', Task::TYPE_TASK)
            ->where('tasks.completed_at', '>=', now()->subDays(90))
            ->whereRaw(LikeSearch::folded('tasks.title'), [LikeSearch::contains($term)])
            ->where(function ($own) use ($adminId): void {
                $own->where('tasks.assigned_to', $adminId)
                    ->orWhereIn('tasks.space_id', Space::query()->where('personal_user_id', $adminId)->select('id'));
            })
            ->orderByDesc('tasks.completed_at')
            ->orderByDesc('tasks.id')
            ->limit(50)
            ->with('labels:id,name')
            ->get(['tasks.id', 'tasks.title', 'tasks.space_id', 'tasks.priority']);

        $seen = [];
        $found = [];

        foreach ($rows as $row) {
            $key = mb_strtolower(trim((string) $row->title));

            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;
            $found[] = [
                'title' => trim((string) $row->title),
                'space_id' => (int) $row->space_id,
                'priority' => $row->priority,
                'labels' => $row->labels->pluck('name')->sort()->values()->all(),
            ];

            if (count($found) === 5) {
                break;
            }
        }

        return $this->ok(['suggestions' => $found]);
    }

    /**
     * A board's own labels plus the org-wide ones.
     *
     * ⚠️ EXACTLY WHAT THE WRITE ACCEPTS — the allowlist
     * {@see \App\Services\TaskService::setLabels()} builds before it
     * attaches anything. Shared by {@see labels()} and {@see quickAdd()} so the
     * row menu and the quick-add menu cannot come to offer different words.
     *
     * @param Space $space Already resolved through the visibility scope.
     * @return array<int, array{id: int, name: string, color: string|null}>
     */
    private function labelsFor(Space $space): array
    {
        // access-checked: the space was resolved through Space::visibleTo()
        // by the caller, and this reads only its own labels and its own
        // workspace's shared ones (Label::scopeUsableOn()).
        return Label::query()
            ->usableOn((int) $space->id)
            ->orderBy('name')
            ->get(['id', 'name', 'color'])
            ->map(fn ($label): array => [
                'id' => (int) $label->id,
                'name' => (string) $label->name,
                // ⚠️ THE COLOUR IS RE-CHECKED BEFORE IT LEAVES. It reaches a
                // `style` attribute in the browser, and rows predating the
                // six-digit rule LabelRequest now enforces still exist — a
                // semicolon inside one opens a second declaration that escaping
                // does not stop. app.partials.label-chip checks the same
                // thing on the server side; this is the same guard for the half
                // that is built in JavaScript.
                'color' => preg_match('/^#[0-9a-fA-F]{6}$/', (string) $label->color) === 1
                    ? (string) $label->color
                    : null,
            ])
            ->all();
    }

    /**
     * The people a task in this space can be given to.
     *
     * Shared by the drawer's picker and the board's assignee filter, because
     * they are the same list for the same reason: assignment does not grant
     * access, so anybody outside it is a choice the server refuses and a filter
     * that returns nothing.
     *
     * @param int $spaceId Already resolved through the visibility scope.
     * @return array<int, array{id: int, name: string}>
     */
    private function assignableAdmins(int $spaceId): array
    {
        $ids = $this->access()->adminsWhoCanView($spaceId);

        if ($ids === []) {
            return [];
        }

        // ⚠️ THE PHOTO COLUMN GUARD LIVES IN HostDirectory NOW, and its reason
        // is unchanged: asking for a column that is not there is not a missing
        // face but a SQL error that takes the whole picker down, and a deploy
        // checks the code out and then migrates, so the new code runs against
        // the old schema for as long as that takes.
        //
        // ⚠️ SORTED ON THE NAME AS DRAWN rather than the raw `full_name` this
        // used to ORDER BY — an admin with no full name now sorts under the
        // handle the picker shows instead of ahead of everybody.
        $people = array_values(app(HostDirectory::class)->users($ids));

        usort($people, static fn (array $a, array $b): int => strcasecmp($a['name'], $b['name']));

        return array_map(static fn (array $person): array => [
                'id' => $person['id'],
                'name' => $person['name'],
                // ⚠️ The LOGIN HANDLE, because that is what a mention is
                // written with — TaskCommentService matches `@username` and
                // nothing else, so a picker offering full names would insert
                // text that notifies nobody. Only handles of admins who can
                // already see this space, to a reader who can see it too.
                'username' => $person['username'],
                // ⚠️ THE SERVER'S TWO LETTERS, and the same rule the drawer's
                // people row uses. The sub-task composer draws the person it is
                // about to assign as a disc, right above rows drawing their own
                // assignees the same way — initials worked out in the browser
                // instead would put the same person on screen twice under two
                // different abbreviations.
                'initials' => PersonInitials::of($person['name']),
                // ⚠️ A URL OR NULL, and the disc falls back to the letters
                // above when it is null — which is the ordinary state, because
                // nobody has a photo until they choose one. The route is behind
                // `auth` and the bytes live outside the document root: a staff
                // photograph is not something to publish because it was
                // convenient.
                //
                // ⚠️ BUILT BY urlFor(), never by route() here: the address is
                // keyed by the admin and the response is held for a week, so
                // the stored name's random half has to ride along in `?v=` or a
                // replaced photo never reaches anybody. One builder, four
                // callers. See App\Services\Admin\AvatarService.
                'avatar' => $person['avatar_url'],
        ], $people);
    }

    /**
     * Create a space — its face, its audience and the people on it, at once.
     *
     * POST /tasks/spaces
     *
     * ⚠️ ONE SCREEN, AND THAT IS THE WHOLE CHANGE HERE. This used to take a
     * name and nothing else: the reader typed one word, landed on an empty
     * private board, and then went looking for the four panels that set its
     * colour, its icon, its team and its people. Every one of those endpoints
     * still exists and is still the way to change any of it later — what the
     * dialog does is ask the questions before the board exists rather than
     * after, and this method is where the answers land.
     *
     * ⚠️ THE BOARD IS MADE FIRST AND THE GRANTS ARE APPLIED AFTER, and each
     * grant is allowed to fail on its own. They are separate rules with
     * separate refusals — a team from another workspace, somebody who cannot
     * view the module, a roster that moved while the dialog was open — and
     * throwing the board away because the fourth person on the list has since
     * been deactivated is the wrong answer to a create that has already
     * succeeded. The refused ones come back in `skipped` and the dialog says
     * so; the board is there either way.
     *
     * @param SpaceRequest $request
     * @return JsonResponse
     */
    public function store(SpaceRequest $request): JsonResponse
    {
        // ⚠️ WHERE THE NEW BOARD GOES. A create has no row for the
        // workspace to follow, so the caller may name one — SpaceRequest
        // checks it against the membership list, never the body — and left
        // unsaid it is the one the session is in, as every create was before.
        $chosen = (int) $request->input('tenant_id', 0);

        if ($chosen !== 0) {
            TenantContext::actIn($chosen);
        }

        $valid = $request->validated();

        try {
            $result = DB::transaction(function () use ($valid) {
                $space = $this->spaces->create($valid, $this->adminId());
                $skipped = $this->shareOnCreate($space, $valid);

                $templateId = (int) ($valid['template_id'] ?? 0);

                if ($templateId > 0) {
                    $this->templates->applyOnCreate($space, $templateId, $this->adminId());
                }

                return ['space' => $space, 'skipped' => $skipped];
            });
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'space_id' => (int) $result['space']->id,
            'skipped' => $result['skipped'],
        ]);
    }

    /**
     * Hand the new board to the teams and the people the dialog named.
     *
     * ⚠️ THE SAME TWO SERVICE CALLS THE ACCESS PANEL MAKES, deliberately.
     * `POST /{space}/teams` and `POST /{space}/members` are still the way to
     * change a roster; this is those endpoints' bodies reached from the create
     * instead, so there is one rule, one refusal and one activity trail rather
     * than a second, quieter way to grant access.
     *
     * ⚠️ A REFUSAL IS COUNTED, NEVER RETHROWN, for the reason store() gives.
     * What comes back is the ids that did not take, so the dialog can name
     * them; every id in it is one the caller sent, so nothing is disclosed by
     * echoing it.
     *
     * @param Space $space
     * @param array<string, mixed> $valid
     * @return array{teams: int[], members: int[]}
     */
    private function shareOnCreate(Space $space, array $valid): array
    {
        $skipped = ['teams' => [], 'members' => []];
        $actorId = $this->adminId();

        foreach ((array) ($valid['teams'] ?? []) as $grant) {
            try {
                $this->spaces->grantTeam($space, (int) $grant['id'], (string) $grant['role'], $actorId);
            } catch (TaskAccessDenied | TaskRuleViolation $e) {
                $skipped['teams'][] = (int) $grant['id'];
            }
        }

        foreach ((array) ($valid['members'] ?? []) as $member) {
            // ⚠️ THE OWNER IS ALREADY A MEMBER, written by create() itself, and
            // adding them again is either a duplicate row or a role change by
            // accident — neither of which is what "invite these people" meant.
            if ((int) $member['id'] === $actorId) {
                continue;
            }

            try {
                $this->spaces->addMember($space, (int) $member['id'], (string) $member['role'], $actorId);
            } catch (TaskAccessDenied | TaskRuleViolation $e) {
                $skipped['members'][] = (int) $member['id'];
            }
        }

        return $skipped;
    }

    /**
     * What the "new space" dialog may offer, for one workspace.
     *
     * GET /spaces/new?tenant_id=
     *
     * ⚠️ FETCHED, NOT RENDERED WITH THE PAGE, and the workspace is why. Both
     * lists are per workspace — teams belong to one, and the module's roster is
     * read through {@see TaskAccessService}, whose grant cache is keyed by the
     * ACTIVE workspace — so a page carrying them for every workspace the reader
     * belongs to is N directory reads on every load of the spaces list, for a
     * dialog most readers do not open. The dialog asks when it opens, and again
     * when the workspace picker moves.
     *
     * ⚠️ THE WORKSPACE IS CHECKED AGAINST THE MEMBERSHIP LIST, never taken from
     * the query — the rule ChoosesWorkspace states for the create itself. An id
     * outside `app.tenant_ids` falls back to the session's workspace rather
     * than reading another tenant's directory.
     *
     * ⚠️ LEFT UNCHANGED BY WORK SURFACES PAGE 5, DELIBERATELY. The Inertia page
     * carries its own, richer bundle — {@see SpacesScreen::createOptions()},
     * `workspaceId`/`teams`/`teamRoles`/`memberRoles`/`visibilities`/
     * `catalogue`/`labels`, wrapped in `Inertia::optional()` on `spaceList()` —
     * and this action keeps its own narrower shape (`tenant_id`/`teams`/
     * `people`) because {@see \Tests\Feature\SpaceCreatedInOneScreenTest}
     * already pins it and that test is not this batch's to rewrite. This is
     * also the endpoint a per-card "Add to team" popover would fetch from for
     * a board's own workspace — see `SpacesScreen`'s own docblock on why no
     * `teamOptions`/`grantableTeams` equivalent rides the page's props.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function createOptions(Request $request): JsonResponse
    {
        $asked = (int) $request->query('tenant_id', 0);
        $mine = TenantContext::current()['ids'];

        if ($asked !== 0 && in_array($asked, array_map('intval', $mine), true)) {
            TenantContext::actIn($asked);
        }

        $tenant = TenantContext::active();

        return $this->ok([
            'tenant_id' => $tenant,
            'teams' => Team::active()
                ->where('tenant_id', $tenant)
                ->orderBy('name')
                ->get()
                ->map(fn (Team $team): array => [
                    'id' => (int) $team->id,
                    'name' => (string) $team->name,
                ])
                ->values()
                ->all(),
            // ⚠️ THE MODULE'S VIEWERS, MINUS THE READER. Space membership is
            // read through the module gate, so anybody else is a row that
            // grants nothing — the same list SpaceSettingsController builds for
            // the Access panel's picker, and built the same way so the two
            // cannot drift about who is addable.
            'people' => $this->invitable(),
            'templates' => $this->templates->listForWorkspace($tenant, $this->adminId())->values()->all(),
        ]);
    }

    /**
     * Who the create dialog may put on the new board.
     *
     * ⚠️ THE CREATOR IS LEFT OUT because create() has already made them its
     * owner — offering them is offering a row that exists.
     *
     * ⚠️ AND EACH ONE CARRIES A FACE, for the reason
     * SpaceSettingsController::assignableAdmins() gives at length: the letters
     * are the server's, or the same colleague is two abbreviations on one
     * screen.
     *
     * @return array<int, array{id: int, name: string, initials: string, avatar: ?string}>
     */
    private function invitable(): array
    {
        $adminId = $this->adminId();
        $ids = array_values(array_diff($this->access()->appViewerIds(), [$adminId]));

        if ($ids === []) {
            return [];
        }

        $people = array_values(app(HostDirectory::class)->users($ids));

        usort($people, static fn (array $a, array $b): int => strcasecmp($a['name'], $b['name']));

        return array_map(static fn (array $person): array => [
            'id' => (int) $person['id'],
            'name' => (string) $person['name'],
            'initials' => PersonInitials::of($person['name']),
            'avatar' => $person['avatar_url'],
        ], $people);
    }

    /**
     * Rename a space or change its presentation.
     *
     * POST /tasks/spaces/{space}/update
     *
     * @param SpaceRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function update(SpaceRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->update($found, $request->validated(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            // ⚠️ THE FACE CAN BREAK A RULE NOW, and this catch is what turns
            // that into the panel's error line instead of a 500. An emoji that
            // is not one emoji is the only way `update()` reaches here — a
            // personal board is refused earlier, as access.
            return $this->ruleBroken($e);
        }

        // ⚠️ THE FACE THE BOARD NOW WEARS, NOT THE ONE THAT WAS SENT. Choosing
        // a glyph or an emoji drops the picture underneath it and deletes the
        // file — so a client that redrew from its own payload went on showing
        // an <img> whose src had just been unlinked, and never drew the face
        // the reader had chosen. The server is the only thing that knows which
        // of the three won; see SpaceGlyph.
        return $this->ok(SpaceGlyph::payload($found));
    }

    /**
     * Give a board a picture.
     *
     * POST /spaces/{space}/icon
     *
     * ⚠️ MULTIPART, AND THE ONLY ENDPOINT IN THIS CONTROLLER THAT IS. Which is
     * why it is not a field on `update()`: everything on that panel is staged
     * and written together as JSON, and a file has either been sent or it has
     * not.
     *
     * ⚠️ THE SIZE IS CHECKED HERE AND AGAIN IN THE SERVICE, deliberately. This
     * one produces a message; that one is the rule — it re-encodes the file and
     * refuses anything GD cannot decode, whatever the extension claims.
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function storeIcon(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        $request->validate([
            'icon' => ['required', 'file', 'max:' . (int) (SpaceImage::MAX_BYTES / 1024)],
        ]);

        try {
            $this->spaces->setImage($found, $request->file('icon'), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        } catch (\RuntimeException $e) {
            // The service throws with a translated message, which is the only
            // thing that can say WHY a picture was refused.
            return $this->ruleBroken(new TaskRuleViolation($e->getMessage()));
        }

        // What to draw, without a reload: the panel and every unit naming this
        // board repaint from it — and from the whole face rather than the one
        // field this endpoint changed, so the client never has to work out what
        // the picture now covers.
        return $this->ok(SpaceGlyph::payload($found));
    }

    /**
     * Take a board's picture off.
     *
     * POST /spaces/{space}/icon/remove
     *
     * ⚠️ IT ANSWERS WITH THE FACE UNDERNEATH. Removing the picture uncovers the
     * emoji, or the glyph beneath that — see SpaceGlyph — and the panel has to
     * draw what the board now wears rather than an empty tile.
     *
     * @param int $space
     * @return JsonResponse
     */
    public function removeIcon(int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->removeImage($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok(SpaceGlyph::payload($found));
    }

    /**
     * Serve a board's picture.
     *
     * GET /spaces/{space}/icon
     *
     * ⚠️ THE BOARD IS RESOLVED, WHICH IS THE PERMISSION. `findSpaceOr404()`
     * answers only with boards this reader may see, so the picture is readable
     * by exactly the people the board is — and a stranger gets the 404 the
     * board itself would give, which says nothing about whether it exists.
     *
     * @param int $space
     * @return BinaryFileResponse
     */
    public function showIcon(int $space): BinaryFileResponse
    {
        $found = $this->findSpaceOr404($space);

        $file = app(SpaceImage::class)->fileFor($found);

        if ($file === null || !is_file($file)) {
            abort(404);
        }

        // ⚠️ `setPrivate()`, AND A HEADER IN THE ARRAY WOULD NOT HAVE DONE IT.
        // `response()->file()` builds a BinaryFileResponse with `$public =
        // true`, whose constructor calls `setPublic()` AFTER the headers you
        // passed — so `'Cache-Control' => 'private, …'` is silently rewritten
        // to `public` and a shared proxy is invited to keep one workspace's
        // picture for the next reader. Measured, not reasoned: the assertion in
        // SpaceFaceTest read `max-age=604800, public` until this line existed.
        //
        // The `v=` in the URL moves when the file does, which is what makes the
        // week-long browser cache safe.
        return response()->file($file)
            ->setPrivate()
            ->setMaxAge(604800);
    }

    /**
     * Change who can read the space.
     *
     * POST /tasks/spaces/{space}/visibility
     *
     * @param VisibilityRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function visibility(VisibilityRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->changeVisibility($found, (string) $request->validated('visibility'), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * Archive a space.
     *
     * POST /tasks/spaces/{space}/archive
     *
     * @param int $space
     * @return JsonResponse
     */
    public function archive(int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->archive($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * Duplicate a space — vocabulary (and optionally membership), never tasks.
     *
     * POST /spaces/{space}/duplicate
     *
     * @param DuplicateSpaceRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function duplicate(DuplicateSpaceRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $valid = $request->validated();

        try {
            $result = $this->spaces->duplicate($found, $valid, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        $copy = $result['space'];

        return $this->ok([
            'space_id' => (int) $copy->id,
            'space' => [
                'id' => (int) $copy->id,
                'name' => (string) $copy->name,
                'href' => SpacePath::for((int) $copy->id, $copy->name),
            ],
            'skipped' => $result['skipped'],
        ]);
    }

    /**
     * Save a board as a workspace template.
     *
     * POST /spaces/{space}/template
     *
     * @param SaveSpaceTemplateRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function saveTemplate(SaveSpaceTemplateRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $valid = $request->validated();

        try {
            $template = $this->templates->save(
                $found,
                (string) $valid['name'],
                isset($valid['description']) ? (string) $valid['description'] : null,
                is_array($valid['parts'] ?? null) ? $valid['parts'] : [],
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'id' => (int) $template->id,
            'name' => (string) $template->name,
            'description' => $template->description,
            'parts' => is_array($template->parts) ? array_values($template->parts) : [],
        ]);
    }

    /**
     * Bring an archived space back.
     *
     * POST /tasks/spaces/{space}/restore
     *
     * @param int $space
     * @return JsonResponse
     */
    public function restore(int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->restore($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * Soft-delete a space.
     *
     * POST /tasks/spaces/{space}/delete
     *
     * @param int $space
     * @return JsonResponse
     */
    public function destroy(int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->delete($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            // A personal space refuses: the unique key counts a soft-deleted
            // row, so deleting one would leave its admin with no personal space
            // and no way to be given another.
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    // ⚠️ `groupByTeam()` REMOVED HERE (work surfaces page 5) — it was the old
    // Blade `spaceList()`'s own helper, building the `grouped` view variable,
    // and had no caller left once that method was rewritten onto
    // `SpacesScreen::for()`, whose own private `bands()` draws the same
    // buckets for the props contract instead. `SpacesScreen`'s docblock names
    // it as the model this restates. ⚠️ `SpaceSettingsController.php:344`'s
    // docblock still `@see`s `SpaceController::grantableTeams()` — that
    // method is gone too (see below) and the reference is now stale; left
    // alone because that file is not this batch's to edit.

    /**
     * The boards this admin may add to, for the "duplicate a section" picker.
     *
     * ⚠️ ASKED PER BOARD RATHER THAN JOINED. `canEdit()` is the access
     * service's own cached answer and it folds together direct membership, team
     * grants, the module-wide role and the module-visible superadmin elevation
     * — four rules a query here would have to restate and would restate
     * differently the first time one of them changed.
     *
     * ⚠️ ARCHIVED BOARDS ARE NOT OFFERED. An archive is a board somebody put
     * away; copying work into it is filing it where nobody is looking.
     *
     * ⚠️ AND ONLY THIS BOARD'S OWN WORKSPACE. Reads span every membership,
     * so an unscoped list offered somebody in three workspaces all three
     * workspaces' boards to copy a section into — content leaving the
     * workspace it was written in, by a picker, with no warning. It also
     * drew their personal board once per workspace, every one of them named
     * "My tasks".
     *
     * @param int $adminId
     * @param int $tenantId The workspace the section being copied is in.
     * @return \Illuminate\Support\Collection<int, Space>
     */
    private function writableSpaces(int $adminId, int $tenantId): \Illuminate\Support\Collection
    {
        return Space::visibleTo($adminId)
            ->where('tenant_id', $tenantId)
            ->whereNull('archived_at')
            ->orderBy('name')
            ->get()
            ->filter(fn (Space $space): bool => $this->access()->canEdit((int) $space->id, $adminId))
            ->values();
    }

    /**
     * Strings the page's JavaScript reads through `window.t()`.
     *
     * ⚠️ Without this array the helper silently returns the key, so every
     * view rendered by this product has to be given it.
     *
     * @return array<string, string>
     */
    private function translations(): array
    {
        return Locales::forBrowser();
    }
}
