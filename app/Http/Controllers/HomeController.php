<?php

/**
 * Home Controller
 *
 * The product's front page — what has happened, and what needs this reader.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostClock;
use App\Http\Controllers\Concerns\NarrowsToWorkspace;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\HomeCardsRequest;
use App\Http\Requests\HomeLinksRequest;
use App\Http\Requests\OverdueShiftRequest;
use App\Http\Requests\SpaceCardRequest;
use App\Models\Task;
use App\Services\HomeCardPreference;
use App\Services\HomeCardUsage;
use App\Services\HomeLinkPreference;
use App\Services\HomeQuickLinks;
use App\Services\HomeScreen;
use App\Services\HomeSpaceCards;
use App\Services\HomeStale;
use App\Services\OverdueShift;
use App\Services\OverviewDigest;
use App\Services\TaskAccessDenied;
use App\Services\TaskPreferences;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Guide;
use App\Support\Tenancy\TenantContext;
use App\Support\Tour;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Inertia\Response as InertiaResponse;

/**
 * ⚠️ SPLIT OUT OF {@see MyTasksController}, WHICH KEEPS `mine()` AND NOTHING
 * OF THIS. Home and My tasks were one class because they were one page once;
 * they answer different questions now — "what has happened, and what needs
 * this reader" against "the reader's own work, in one place" — and not one of
 * Home's fifteen private helpers was ever called from `mine()`.
 *
 * ⚠️ THE HTTP SHAPE AND NOTHING ELSE. Every sentence, date, number and href
 * this page draws is {@see HomeScreen}'s; this class resolves the reader,
 * applies the workspace lens, and answers.
 *
 * ⚠️ THE THREE TRAITS ARE SHARED WITH `mine()` AND STAY ON BOTH. They are
 * zero-cost `use` lines — no extraction, no second copy — and
 * {@see ReadsCalendarFeeds} is deliberately NOT among them here: the Today
 * card's three feeds are read inside the screen, where every other read of
 * this page is, and a trait `use`d by a class that never calls it is a claim
 * the file does not keep.
 */
class HomeController extends Controller
{
    use ResolvesTaskAccess;
    use NarrowsToWorkspace;
    use RendersAppScreen;

    /**
     * The product's front page.
     *
     * GET /
     *
     * ⚠️ NOT A TASK LIST. It was one — three lanes of work from three modules,
     * merged and bucketed by deadline — and it was a worse copy of the page
     * beside it: its rows were `assigned_to = me`, which is a strict subset of
     * what {@see MyTasksController::mine()} already draws, with four fewer
     * views, no filters, no grouping and no drag.
     *
     * So it answers a different question: what has happened, and what needs
     * this reader. Every card comes from {@see OverviewDigest}, which is where
     * the queries and their access rules live; {@see HomeScreen} is where they
     * become the words on the screen.
     *
     * ⚠️ NO REQUEST STATE AT ALL BEYOND THE LENS. There is nothing here to
     * filter, order or group — a front page that remembered a state would be a
     * fourth thing to explain — so `/` is one URL with one answer, and the
     * pages it links to are where the controls are.
     *
     * There is no guest state here; the route requires authentication.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function show(Request $request): InertiaResponse
    {
        $adminId = $this->adminId();

        // ⚠️ A WORKSPACE FILTER, FOR A READER IN MORE THAN ONE. `?workspace=`
        // narrows every read this page is built from — the digest, the boards,
        // the agenda — through the one set they all share; see
        // NarrowsToWorkspace and Lens.
        //
        // ⚠️ AND THE SCREEN'S PROPS ARE LAZY, so each re-applies this same
        // lens when Inertia resolves it — after this `finally` has cleared it.
        // {@see HomeScreen::for()} carries the whole of that reasoning; the
        // shape here is unchanged on purpose.
        $lens = $this->workspaceLens($request);
        $props = $this->underLens(
            $lens['lens'],
            fn (): array => HomeScreen::for($request, $adminId, $lens['lens'])
        );

        return $this->appScreen($request, 'App/Home', __('app.home'), $props);
    }

    /** The same Today timeline the web renders, under the same workspace lens. */
    public function today(Request $request): JsonResponse
    {
        return response()->json(HomeScreen::todayFor($request, $this->adminId(), $this->workspaceLens($request)['lens']));
    }

    /** The server-shaped pieces the desktop's local Home projection cannot derive. */
    public function desktopExtras(Request $request): JsonResponse
    {
        $lens = $this->workspaceLens($request)['lens'];
        $parts = HomeScreen::for($request, $this->adminId(), $lens);
        // No web session here: the guide opens on the public site, not at /guide.
        $started = $parts['gettingStarted']();
        if ($started !== null) {
            $started['guide']['href'] = Guide::publicUrl('index', app()->getLocale());
        }

        $masthead = $parts['masthead']();

        return response()->json([
            'links' => $parts['links'](),
            'customise' => $parts['customise'](),
            // ⚠️ BUILT EVEN WHILE THE CARD IS PUT AWAY: a hidden streak is one the desktop could never restore.
            'badges' => HomeScreen::badgesFor($request, $this->adminId(), $lens),
            'summary' => $masthead['summary'],
            // ⚠️ THE DAY SHEET'S SUBLINE FALLBACK (Today put away): the meetings left and nothing else, never `summary`, whose due and late halves are the headline's words.
            'agenda' => $masthead['agenda'],
            'gettingStarted' => $started,
        ]);
    }

    /**
     * The reader's oldest overdue work, worst first, for the "Still relevant?" review.
     *
     * GET /home/stale
     *
     * ⚠️ THE READER'S OWN OVERDUE SET and nothing wider: {@see HomeStale} reads
     * it through the same digest the page's counts come from, under the
     * request's tenant context.
     */
    public function stale(Request $request): JsonResponse
    {
        // ⚠️ UNDER THE PAGE'S LENS, so the review's items match the Needs-you count
        // (`review.count` is computed lensed in HomeScreen::needsYou()).
        $items = $this->underLens(
            $this->workspaceLens($request)['lens'],
            fn (): array => app(HomeStale::class)->items($this->adminId())
        );

        return response()->json(['items' => $items]);
    }

    /**
     * Put the getting-started checklist away for good.
     *
     * POST /preferences/home/checklist
     */
    public function dismissChecklist(): JsonResponse
    {
        app(TaskPreferences::class)->put($this->adminId(), HomeScreen::CHECKLIST_KEY, 'dismissed');

        return $this->ok();
    }

    /**
     * Mark one surface's walkthrough as shown; `first` says whether it was still owed.
     *
     * POST /preferences/tour {surface: web|desktop} — and POST /api/v1/tour
     */
    public function tour(Request $request): JsonResponse
    {
        $surface = $request->validate(['surface' => ['required', Rule::in(Tour::SURFACES)]])['surface'];

        return $this->ok(['first' => Tour::claim($request->user(), $surface)]);
    }

    /**
     * Turn the phone swipe gestures on or off for this reader.
     *
     * POST /preferences/home/swipes {on: bool}
     */
    public function swipes(Request $request): JsonResponse
    {
        $on = $request->validate(['on' => ['required', 'boolean']])['on'];

        app(TaskPreferences::class)->put($this->adminId(), HomeScreen::SWIPES_KEY, $on ? '1' : '0');

        return $this->ok();
    }

    /**
     * Count one card gesture. A number per day, card and action — no person.
     *
     * POST /home/usage {card, action: fold|unfold|open}
     */
    public function usage(Request $request): JsonResponse
    {
        $data = $request->validate([
            'card' => ['required', 'string', 'max:40'],
            'action' => ['required', 'in:fold,unfold,open'],
        ]);

        if (!in_array(HomeCardUsage::normalise($data['card']), HomeCardUsage::cards(), true)) {
            return response()->json(['success' => false], 422);
        }

        HomeCardUsage::record($data['card'], $data['action']);

        return $this->ok();
    }

    /**
     * Remember how this reader has arranged the front page's cards.
     *
     * POST /preferences/home
     *
     * ⚠️ A POST, AND NOT A GET WITH PARAMETERS. The CSRF check exempts a GET
     * (`isReading()`), so a state-changing route reachable by GET is a
     * one-click CSRF — the rule `TaskRouteGuardTest` enforces and the reason
     * nothing here is registered with `Route::any()`.
     *
     * ⚠️ NOTHING TO AUTHORISE BEYOND BEING THE READER. An arrangement names no
     * task, no board and no other admin; it is a fact about this admin's own
     * screen, keyed on their id, and the id comes from the session rather than
     * from the payload.
     *
     * ⚠️ AND IT ANSWERS `ok` WHETHER OR NOT THE WRITE LANDED. The service
     * swallows a failed write on purpose — an arrangement nobody could save is
     * a preference nobody notices, and the page must not break over one — so
     * there is no truth here to report that would not be a lie about how much
     * this endpoint knows.
     *
     * @param HomeCardsRequest $request
     * @return JsonResponse
     */
    public function arrange(HomeCardsRequest $request): JsonResponse
    {
        // ⚠️ THE BODY LIVES IN {@see HomeScreen::arrange()} NOW, shared with
        // `home.arrange` ({@see \App\Services\Api\Commands\ArrangeHome}) so the
        // web and a paired client run the identical write. The return value
        // says nothing here on purpose: `remember()` swallows a write that
        // could not be saved, so there is no truth to report that would not be
        // a lie about how much this endpoint knows — the docblock above states
        // the rule this call keeps.
        HomeScreen::arrange($this->adminId(), $request->stacks());

        return $this->ok();
    }

    /**
     * Put this reader's front page back to the layout everybody starts with.
     *
     * POST /preferences/home/reset
     *
     * ⚠️ THE ONE GESTURE NO SEQUENCE OF DRAGS CAN EXPRESS. Every other write on
     * this page is the reader moving one thing; this is them saying they would
     * rather not have moved any of it — and they cannot get there by hand,
     * because a card they took away leaves a mark that outlives its own
     * restoration and a space card they chose has a row of its own. Both are
     * cleared here and nowhere else.
     *
     * ⚠️ BOTH TABLES, OR NEITHER IS A RESET. Clearing the arrangement alone
     * leaves the default layout holding the boards this reader carded a year
     * ago; clearing the space cards alone leaves their own arrangement holding
     * default boards. What the button promises is the page somebody who has
     * never touched it reads, which is the two together.
     *
     * ⚠️ AND IT DELETES RATHER THAN WRITING THE DEFAULT OUT. A row saying
     * exactly what {@see HomeCardPreference::DEFAULT_LAYOUT} says stops
     * agreeing with it the next time this page gains a card — the reader would
     * have been pinned to the layout of the day they pressed the button.
     *
     * ⚠️ IT DOES NOT TOUCH THE QUICK-LINK BAR. The panel arranges that too, but
     * a link is a door rather than a widget, and one button that silently threw
     * away both would be a button nobody presses twice. The bar has its own
     * `Customise` entries for every link it can carry.
     *
     * ⚠️ NOTHING TO AUTHORISE BEYOND BEING THE READER, and nothing here can
     * refuse: both services swallow their own failures, so this answers `ok`
     * whether or not the delete landed — a preference nobody could clear is a
     * preference nobody notices, and the page must not break over one.
     *
     * @return JsonResponse
     */
    public function resetHome(): JsonResponse
    {
        // Shared with `home.reset` — see {@see HomeScreen::reset()}.
        HomeScreen::reset($this->adminId());

        return $this->ok();
    }

    /**
     * Store how this reader has arranged the quick-link bar.
     *
     * POST /preferences/home/links
     *
     * ⚠️ ONE ENDPOINT FOR ALL THREE GESTURES — dragging, taking a link off and
     * putting one on. The browser rebuilds the whole bar from what is drawn
     * (the pills, plus the hidden markers standing where removed links were)
     * and posts the lot, so there is nothing a "remove this one" write could
     * say that this does not. {@see HomeLinksRequest}.
     *
     * ⚠️ THE CATALOGUE IS REBUILT HERE rather than trusted from the payload,
     * which is what makes the write safe: it is the allow-list, it is per
     * reader, and a posted `saved:7` naming somebody else's view — or one that
     * never existed — is simply not in it and is dropped.
     *
     * ⚠️ NOTHING IS REPORTED BACK ON A REFUSAL, deliberately. The service
     * swallows a failed write because a bar nobody could save is a bar nobody
     * notices, and the page still shows what the reader arranged. Undoing their
     * drag over a network blip would be the worse failure.
     *
     * @param HomeLinksRequest $request
     * @return JsonResponse
     */
    public function arrangeLinks(HomeLinksRequest $request): JsonResponse
    {
        $adminId = $this->adminId();

        app(HomeLinkPreference::class)->remember(
            $adminId,
            $request->links(),
            app(HomeQuickLinks::class)->forAdmin(
                app(TaskSpaceService::class)->personalIdFor($adminId),
                $adminId
            )
        );

        return $this->ok();
    }

    /**
     * Put this reader's quick-link bar back to the links everybody starts with.
     *
     * POST /preferences/home/links/reset
     *
     * ⚠️ A SECOND BUTTON, NOT A SECOND HALF OF THE FIRST. The panel arranges
     * two things and they are not the same thing: a card is a box of work and a
     * link is a door. One press that threw both away would be a press nobody
     * makes twice, and there would be no way at all to put the bar back without
     * losing an arrangement of the cards that had nothing wrong with it.
     *
     * ⚠️ THE COLUMN IS NULLED, NOT THE ROW DELETED, because that row holds the
     * cards too. {@see HomeLinkPreference::forget()} says the rest.
     *
     * ⚠️ NOTHING TO AUTHORISE BEYOND BEING THE READER, and it cannot refuse:
     * the service swallows its own failure, so this answers `ok` whether or not
     * the write landed.
     *
     * @return JsonResponse
     */
    public function resetHomeLinks(): JsonResponse
    {
        app(HomeLinkPreference::class)->forget($this->adminId());

        return $this->ok();
    }

    /**
     * Put one board on the front page as a card of its own.
     *
     * POST /preferences/home/space
     *
     * ⚠️ A PREFERENCE, NOT A GRANT, which is why this is gated as a READ of the
     * module and not as `,edit`. It stores one admin's choice about their own
     * dashboard, naming a board they can already open; {@see HomeSpaceCards}
     * re-checks that with `canView()` and refuses anything else, so the id in
     * the request cannot reach the page as a board they may not see.
     *
     * ⚠️ AND THE SLOT IS THE SERVER'S CHOICE. The request names a BOARD — there
     * is no picker on the card any more — and the lowest free slot is where it
     * lands, which is the place the card the reader removed left behind.
     *
     * ⚠️ POST, NEVER GET. The CSRF check covers a POST and exempts a GET, so a
     * state-changing route reachable by GET is a one-click CSRF.
     *
     * ⚠️ AND IT ANSWERS `success`, WHERE IT USED TO ANSWER `ok`. It was the one
     * write on this page that hand-wrote its array and bypassed
     * {@see ResolvesTaskAccess::ok()}, and its five siblings all say `success`.
     * That is not cosmetic: `resources/js/web/write.ts` returns OK only on
     * `response.ok && payload.success === true`, so a React container posting
     * here would have read a SUCCESSFUL add as a refusal with a null message
     * and shown the reader an error over a write that worked.
     *
     * @param SpaceCardRequest $request
     * @return JsonResponse
     */
    public function addSpaceCard(SpaceCardRequest $request): JsonResponse
    {
        $adminId = $this->adminId();
        $slot = app(HomeSpaceCards::class)->add(
            $adminId,
            $request->spaceId(),
            HomeScreen::removedSpaceCardNames($adminId) !== []
        );

        // ⚠️ A REFUSAL IS NOT A 500. The board may have been archived, or the
        // reader removed from it, between the panel being drawn and an entry in
        // it being pressed; saying so beats redrawing a page that has not
        // changed.
        if ($slot === null) {
            return response()->json(['success' => false, 'error' => __('app.space_card_refused')], 422);
        }

        // The card comes back where it was rather than at the top of a stack:
        // the mark left by removing it is its place, and this is what lifts it.
        //
        // ⚠️ AND THE WHOLE ALLOW-LIST GOES WITH IT. encode() drops any name it
        // is not told about, so handing over only the lifted one deleted this
        // reader's OTHER space cards from the stored string — each then arrived
        // as a card apply() had never seen and jumped to the front of a stack.
        // The list is computed AFTER the write, so it holds the new row.
        $cards = app(HomeSpaceCards::class);
        $removed = HomeScreen::removedSpaceCardNames($adminId);
        $extra = HomeScreen::spaceCardNames($cards->forAdmin($adminId, $removed !== []), $removed, false);

        app(HomeCardPreference::class)->unhide($adminId, HomeSpaceCards::nameFor($slot), $extra);

        return $this->ok(['slot' => $slot]);
    }

    /**
     * Slide this reader's whole overdue backlog forward, keeping its gaps.
     *
     * POST /items/overdue/shift
     *
     * ⚠️ THE GAPS ARE THE POINT, and {@see OverdueShift} carries the reasoning:
     * "put it all on today" would take a backlog that still holds information
     * and leave eleven tasks due the same afternoon with nothing to rank them
     * by. The oldest lands on the day the reader picked; everything else lands
     * as many days later as it originally was.
     *
     * ⚠️ THE SET IS UNCAPPED, unlike the card that shows it. A control that
     * says "reschedule everything late" and moves the six on screen would be
     * lying in the most expensive way available to it.
     *
     * ⚠️ AND EVERY WRITE GOES THROUGH TaskService::update(), one task at a
     * time, rather than one UPDATE over the set. That method is where a task's
     * time is cleared when its date goes, where a recurrence is reconsidered
     * and where the change is recorded — a bulk query would move the dates and
     * none of that. It also re-checks the reader may edit EACH task: this page
     * spans every board they belong to, and they hold different roles on them.
     *
     * ⚠️ A REFUSAL ON ONE TASK IS NOT A FAILURE OF THE REQUEST. The reader may
     * have lost edit rights on one board since the page was drawn; skipping
     * that task and moving the rest is what they asked for, and the count that
     * comes back is what actually happened rather than what was attempted.
     *
     * @param OverdueShiftRequest $request
     * @return JsonResponse
     */
    public function shiftOverdue(OverdueShiftRequest $request): JsonResponse
    {
        $adminId = $this->adminId();

        // ⚠️ THE READER'S TODAY, AND THIS ONE IS A WRITE. `Carbon::today()` is
        // the server's date, so "move overdue to today" stamped `due_date` with
        // it: a reader in Los Angeles pressing the button at 20:00 local wrote
        // TOMORROW and saw none of the tasks in their today list, and a reader
        // in Auckland at 09:00 wrote YESTERDAY and left every task overdue —
        // the button reporting a non-zero count while visibly doing nothing.
        // A wrong value on a screen is corrected by a reload; this one persists.
        $plan = OverdueShift::plan(
            app(OverviewDigest::class)->overdueDates($adminId),
            Carbon::instance(app(HostClock::class)->nowFor($adminId))
                ->startOfDay()
                ->addDays($request->start())
                ->format('Y-m-d')
        );

        // ⚠️ ONE SCOPED QUERY, NOT `Task::find()` PER ID. Two reasons, and the
        // first is the one tests/Tasks/TaskQueryScopeTest exists to enforce: a
        // bare find() reads the tasks table with no `visibleTo`, so the only
        // thing standing between a crafted id and a write would be the service
        // below — true today, and exactly the kind of thing that stops being
        // true. The second is that thirty ids were thirty queries.
        $tasks = Task::visibleTo($adminId)
            ->whereIn('id', array_keys($plan))
            ->get();

        $moved = 0;

        foreach ($tasks as $task) {
            // One list across every workspace: each task is moved in its
            // own, the way a bulk apply does it.
            TenantContext::actIn((int) $task->tenant_id);

            try {
                app(TaskService::class)->update(
                    $task,
                    ['due_date' => $plan[(int) $task->id]],
                    $adminId
                );
                $moved++;
            } catch (TaskAccessDenied $e) {
                // A board this reader may no longer write to. Their other work
                // still moves; see the docblock.
                continue;
            }
        }

        return $this->ok(['moved' => $moved]);
    }
}
