<?php

/**
 * Activity Controller
 *
 * What happened, across every task this reader may see.
 *
 * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md and
 * dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.2, whose props contract
 * `index()` and `forSpace()` now answer.
 *
 * ⚠️ A RECORD, NOT AN INBOX. The header bell, the daily digest and the batched
 * mail are this product's triage surface and they are addressed per recipient —
 * finer than the thing Asana calls an Inbox. This page answers the question
 * none of them can: what moved while I was away, what did we get through last
 * week, who changed this and when. So there is nothing to dismiss here, and
 * every reader sees the same record.
 *
 * ⚠️ READS ONLY, WHICH IS WHY THE ROUTES CARRY NO `,edit`. The one write is the
 * reader's own "I have looked" mark, which is a scroll position — the same
 * exception `/tasks/mine` and `/tasks/focus` already take.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\NarrowsToWorkspace;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Middleware\RemembersWorkspaceLens;
use App\Contracts\HostClock;
use App\Models\Activity;
use App\Models\Space;
use App\Services\ActivityScreen;
use App\Services\TaskActivityFeed;
use App\Services\TaskActivityReads;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use App\Support\SpacePath;

class ActivityController extends Controller
{
    use NarrowsToWorkspace;
    use RendersAppScreen;
    use ResolvesTaskAccess;

    /**
     * How far back the page looks unless the reader says otherwise.
     *
     * ⚠️ BOUNDED BECAUSE A RECORD IS READ FROM THE RECENT END, which is now the
     * whole of the reason. It was also a plan argument — "everything, ever" was
     * the one shape MySQL answered with a filesort — and that stopped being
     * true when phase 6's board-row disjunction made the optimiser drive from
     * `idx_task_events_when` in every case. Both measurements are in that
     * index's own migration; the window stays because thirty days is what
     * somebody can actually take in, not because the wide query is slow.
     */
    private const DEFAULT_DAYS = 30;

    /**
     * The windows the reader can pick, in days.
     */
    private const WINDOWS = [7, 30, 90, 365];

    /**
     * Rows `online()` will hand back in one page — S2 of
     * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md. The
     * device asks this only for the 90/365-day windows it keeps no local copy
     * of, and a year of a busy workspace is still bounded work per page: the
     * same budget discipline {@see \App\Services\Api\TaskSyncFeed::ACTIVITY_PAGE}
     * states for the feed's own walk, sized up because this is one read
     * rather than a page in a walk that converges.
     *
     * ⚠️ A PAGE, NOT A SILENT CAP. `online()` used to `limit()` at this figure
     * and stop, which meant a busy year past the cap answered "everything"
     * while quietly dropping the tail. It now fetches one row past this and,
     * when that row exists, answers `more: true` with a `next` cursor in the
     * same `"{created_at}|{id}"` shape {@see \App\Services\TaskActivityFeed}'s
     * own pager already writes and reads — the web page's own "Show more".
     */
    private const ONLINE_LIMIT = 1000;

    /**
     * The kinds of act the filter offers, and the types each covers.
     *
     * ⚠️ SIX GROUPS RATHER THAN THIRTY CHECKBOXES. The log has thirty types and
     * a reader has about six questions — "what got finished", "what was said",
     * "what moved in the diary". A checkbox per type would be the schema
     * printed on a screen, and it would need thirty translations to say things
     * like "space_link" out loud.
     *
     * ⚠️ THE KEYS ARE ALSO THE TRANSLATION SUFFIXES, and the values are checked
     * against `Activity::TYPES` by the feed before they reach a query.
     */
    private const KINDS = [
        'done' => [Activity::TYPE_COMPLETED, Activity::TYPE_REOPENED, Activity::TYPE_APPROVAL],
        'said' => [Activity::TYPE_COMMENTED, Activity::TYPE_COMMENT_PINNED, Activity::TYPE_DESCRIBED],
        'when' => [Activity::TYPE_DUE_DATE, Activity::TYPE_TIME_LOGGED],
        // ⚠️ `member_joined` IS IN "People" RATHER THAN IN NO BUCKET AT ALL.
        // A type named by none of these vanishes the moment a reader touches
        // the kind filter, with no option in the select that asks for it back
        // — and this is the one type the filter's own audience (an admin) is
        // most likely to be looking for.
        'who' => [
            Activity::TYPE_ASSIGNED,
            Activity::TYPE_UNASSIGNED,
            Activity::TYPE_FOLLOWER,
            Activity::TYPE_MEMBER_JOINED,
        ],
        'where' => [
            Activity::TYPE_MOVED,
            Activity::TYPE_SPACE_LINK,
            Activity::TYPE_HOME_CHANGED,
            Activity::TYPE_CONVERTED_TO_NOTE,
            Activity::TYPE_CONVERTED_FROM_NOTE,
            Activity::TYPE_CONVERTED_TO_SPACE,
        ],
        'new' => [Activity::TYPE_CREATED, Activity::TYPE_EMAIL_INBOUND, Activity::TYPE_DELETED],
    ];

    /**
     * @param TaskActivityFeed $feed
     * @param TaskActivityReads $reads
     * @param ActivityScreen $screen The presenter between the feed's arrays and the wire — {@see App\Services\TaskStatsReport::forScreen()}'s role for this page.
     */
    public function __construct(
        private readonly TaskActivityFeed $feed,
        private readonly TaskActivityReads $reads,
        private readonly ActivityScreen $screen
    ) {
    }

    /**
     * The page.
     *
     * GET /tasks/activity — optionally `?space=`, `?actor=`, `?kind=`,
     * `?days=`, `?cursor=`.
     *
     * ⚠️ ONE ROUTE ANSWERS BOTH THE FIRST PAGE AND EVERY ONE AFTER IT. There is
     * no `/activity/rows` any more: the browser asks for more of the record
     * with an Inertia PARTIAL RELOAD of this same route —
     * `router.reload({ only: ['bundles', 'cursor'], data: { cursor } })` — so
     * `?cursor=` can arrive here on a request that must not repeat what a full
     * visit does: it must not move the mark, and it must draw no divider.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function index(Request $request): InertiaResponse
    {
        $adminId = $this->adminId();
        $filters = $this->filters($request, $adminId);
        $cursor = $this->cursor($request);

        // ⚠️ RESOLVED ONCE, HERE — this controller is where the admin id
        // already lives, and `ActivityScreen::bundles()` takes the reader's
        // day as a required argument rather than asking `readerToday()` for
        // itself, the way `TaskController.php` resolves `$readerNow` before
        // handing it down. See AGENTS.md and
        // dev-docs/2026-09-02-pijuapp-time-zones.md.
        $readerToday = Carbon::instance(app(HostClock::class)->nowFor($adminId))->startOfDay();

        // ⚠️ READ BEFORE THE MARK MOVES. The divider is drawn at where this
        // reader had got to, so writing first would draw a page on which
        // nothing is ever new.
        $lastSeen = $this->reads->lastSeen($adminId);

        // ⚠️ `?workspace=` NARROWS THE RECORD, AND IT IS THE SAME FILTER THE
        // OTHER FOUR PAGES WEAR — see NarrowsToWorkspace, and `workspace.lens`
        // on this route, which is what makes the choice follow a reader here
        // from Home rather than starting again. A record that spans every
        // workspace is exactly the page where "which of these is ours" is
        // asked, and the board picker could only ever answer it one board at a
        // time.
        $lens = $this->workspaceLens($request);

        $page = $this->underLens(
            $lens['lens'],
            fn (): array => $this->feed->for($adminId, $filters, $cursor, TaskActivityFeed::PAGE)
        );

        // ⚠️ NOT ON A PREFETCH OR A PRERENDER. Chrome sends `Sec-Purpose` when
        // it is rendering a page on speculation — a hover the reader may never
        // follow — and marking a week of work as seen for a page nobody looked
        // at is one way this mark can be actively wrong.
        //
        // ⚠️ AND NOT UNDER A LENS, WHICH IS A SECOND WAY IT CAN BE WRONG.
        // The mark is ONE `last_seen_at` per person (TaskActivityReads::see()
        // takes an admin id and nothing else) and it means "you have seen the
        // record". A page narrowed to one workspace has drawn part of it, so
        // moving the mark there buries what the other workspaces did.
        //
        // ⚠️ AND NOT WHILE PAGING — the rule the deleted `rows()` endpoint used
        // to state on its own route now applies here too, since this one
        // method answers both the first page and every one after it: paging
        // further back is not looking again, and a mark moved by a scroll
        // would make the divider jump under the reader's own eyes.
        if ($cursor === null && !$this->speculative($request) && $lens['lens'] === null) {
            $this->reads->see($adminId);
        }

        $days = $this->days($request);
        $kind = $this->kind($request);
        $query = $this->linkQuery($request) + $lens['query'];

        // ⚠️ NO DIVIDER ON A CURSOR PAGE — the partial's own rule, restated:
        // "new since you last looked" is drawn once, and a second one further
        // down would claim the reader had looked twice.
        //
        // ⚠️ THE READER'S ZONE, IN THE SAME CHANGE AS `TaskActivityFeed`'s
        // `at`. `ActivityScreen::bundles()` compares this string against each
        // bundle's `at` with `<=` — see the divider logic there — so
        // converting only one side would silently move "new since you last
        // looked" by whatever the reader's offset from UTC is.
        $dividerSeen = $cursor === null ? inReaderZone($lastSeen, 'Y-m-d H:i') : null;
        $dividerSeen = $dividerSeen === '' ? null : $dividerSeen;
        $bundles = $this->screen->bundles($page['bundles'], $dividerSeen, $query, $readerToday);

        return $this->appScreen($request, 'App/Activity', __('app.activity'), [
            // ⚠️ `Inertia::merge()`, NOT A PLAIN ARRAY. `MergeProp` tells the
            // CLIENT to APPEND this page's bundles to what is already on
            // screen rather than replace them — the view holds every bundle
            // it has drawn and derives day headings and the divider from the
            // whole list, so a partial reload's answer must add to it, never
            // overwrite it.
            'bundles' => Inertia::merge($bundles),
            'cursor' => $page['cursor'],
            'chips' => [
                'window' => trans_choice('app.activity_window_days', $days, ['count' => $days]),
                // Display only — the reader's own clock (12h/24h, plan D9),
                // via `inReaderZone()`'s default rather than the fixed
                // 'Y-m-d H:i' `$dividerSeen` above needs for its comparison.
                'lastLooked' => $lastSeen === null
                    ? null
                    : __('app.activity_last_looked', ['at' => inReaderZone($lastSeen)]),
            ],
            'narrowed' => $this->screen->narrowed($filters, $bundles, $query),
            'empty' => $this->screen->emptyState($bundles, $kind, $days, $query, null, []),
            // ⚠️ CLOSURES, ALL THREE BELOW — so a partial reload asking for
            // `only: ['bundles', 'cursor']` never runs the board picker's
            // query. A bare array here is built by PHP whether or not the
            // caller asked for it; wrapped in a closure, Inertia resolves it
            // only when the response actually needs it — see
            // dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.6. The lens is
            // reapplied inside the closure too, since `underLens()` above has
            // already cleared it by the time this could run.
            'filters' => fn (): array => $this->underLens(
                $lens['lens'],
                fn (): array => $this->screen->filters(
                    route('app.activity'),
                    false,
                    $filters,
                    $days,
                    $kind,
                    self::WINDOWS,
                    array_keys(self::KINDS),
                    Space::visibleTo($adminId)->orderBy('name')->get(['id', 'name', 'tenant_id']),
                    $lens['lens']
                )
            ),
            // The module-wide record belongs to no board, so it draws no
            // board's view-switch.
            'tabs' => fn (): ?array => null,
            'lensNote' => fn (): ?array => $this->screen->lensNote($request),
            'space' => null,
            'labels' => self::labels(),
        ]);
    }

    /**
     * The same record, narrowed to one board, wearing that board's chrome.
     *
     * GET /tasks/{space}?view=activity — routed here by SpaceController.
     *
     * ⚠️ THE BOARD IS RESOLVED THROUGH THE VISIBILITY SCOPE FIRST, so a board
     * this reader may not see is a 404 rather than an empty record — the rule
     * the whole product follows: a 403 on a private board confirms it is there.
     *
     * ⚠️ AND THE MARK IS NOT TOUCHED HERE. "Since you last looked" is a fact
     * about the whole record, and one board's history is not the whole of it;
     * moving the mark from a board tab would tell the reader they had seen
     * everything on every OTHER board too.
     *
     * @param Request $request
     * @param int $space
     * @return InertiaResponse
     */
    public function forSpace(Request $request, int $space): InertiaResponse
    {
        $found = $this->findSpaceOr404($space);
        $adminId = $this->adminId();

        // See index()'s identical note: resolved once, here, and threaded
        // into ActivityScreen::bundles() rather than re-asked there.
        $readerToday = Carbon::instance(app(HostClock::class)->nowFor($adminId))->startOfDay();

        $filters = $this->filters($request, $adminId);
        $filters['space'] = (int) $found->id;
        $cursor = $this->cursor($request);

        $page = $this->feed->for($adminId, $filters, $cursor, TaskActivityFeed::PAGE);

        $days = $this->days($request);
        $kind = $this->kind($request);
        $query = array_merge($this->linkQuery($request), ['space' => (int) $found->id]);
        $spaceUrl = SpacePath::for((int) $found->id, $found->name);
        // ⚠️ CARRIED THROUGH UNTOUCHED, the way Files carries it: a reader
        // arrives from the board's own switcher with filters, order and
        // grouping in the URL, and stepping onto this tab and back must not
        // empty controls they set and never touched.
        //
        // ⚠️ `cursor` EXCLUDED WITH THE REST: it is this URL's own paging
        // state, not the board's, and riding it onto every other tab is how a
        // post-deploy `Inertia::location()` visit leaves a stale cursor on
        // the board's own switcher.
        $boardQuery = array_diff_key($request->query(), array_flip(['view', 'days', 'kind', 'actor', 'cursor']));

        // No divider on a board's own tab — see the note above.
        $bundles = $this->screen->bundles($page['bundles'], null, $query, $readerToday);

        return $this->appScreen(
            $request,
            'App/Activity',
            // ⚠️ TWO FRAMINGS, ONE COMPONENT. `/activity` is the product's
            // record and names itself; `/{space}?view=activity` is one
            // board's tab and has to say which board.
            $found->name . ' · ' . __('app.activity'),
            [
                'bundles' => Inertia::merge($bundles),
                'cursor' => $page['cursor'],
                'chips' => [
                    'window' => trans_choice('app.activity_window_days', $days, ['count' => $days]),
                    // No mark, no sentence: the mark is about the whole
                    // record, and this tab never reads or moves it.
                    'lastLooked' => null,
                ],
                'narrowed' => $this->screen->narrowed($filters, $bundles, $query),
                'empty' => $this->screen->emptyState($bundles, $kind, $days, $query, $spaceUrl, $boardQuery),
                // ⚠️ ON A BOARD'S TAB THE BOARD IS NOT A CHOICE, so `filters()`
                // is asked for none — see ActivityScreen::filters()'s
                // `$onBoardTab` argument.
                'filters' => fn (): array => $this->screen->filters(
                    $spaceUrl,
                    true,
                    $filters,
                    $days,
                    $kind,
                    self::WINDOWS,
                    array_keys(self::KINDS),
                    collect(),
                    null
                ),
                // ⚠️ WHAT THIS BOARD DOES **NOT** OFFER is read inside
                // `tabs()` itself, from SpaceTabs::hiddenFor() — this page is
                // reached only through SpaceController::show(), which has
                // already refused a tab the board has turned off, so this is
                // not a second gate, it is what keeps the STRIP honest.
                'tabs' => fn (): array => $this->screen->tabs((int) $found->id, $spaceUrl, $boardQuery, (int) $found->tenant_id),
                // ⚠️ NO LENS ON A BOARD'S OWN TAB. One board is one workspace,
                // so there is nothing to narrow.
                'lensNote' => fn (): ?array => null,
                'space' => [
                    'id' => (int) $found->id,
                    'name' => (string) $found->name,
                    'path' => $spaceUrl,
                ],
                'labels' => self::labels(),
            ]
        );
    }

    /**
     * How much is new since this reader last looked, for the rail's badge.
     *
     * GET /activity/unseen — a number and the cap it was measured against.
     *
     * ⚠️ A REQUEST OF ITS OWN RATHER THAN A FIGURE IN THE RAIL'S MARKUP. The
     * rail is on every page in the product, so a server-rendered count would put
     * an access-scoped query in front of every render — and it would be drawn
     * stale for anybody served a page out of the offline cache, which is the
     * one number on the screen a reader would believe.
     *
     * ⚠️ AND IT WRITES NOTHING, THE MARK INCLUDED. Asking what is new is not
     * looking at it; a rail that moved the mark would clear its own badge on
     * the first page load after anything happened.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function unseen(Request $request): JsonResponse
    {
        $adminId = $this->adminId();

        // ⚠️ THE PAGE'S OWN WINDOW IS THE FLOOR, and that is what keeps the
        // badge answerable by clicking it. Somebody who has never opened the
        // page has no mark at all, and somebody back from three months away has
        // one the default window does not reach — counted from either, the rail
        // would promise entries the page then declines to draw.
        //
        // ⚠️ THIS READER'S OWN DAY, NOT THE PROCESS CLOCK — the same window
        // {@see filters()} cuts for the page itself, so the badge and the page
        // it links to cannot disagree about where "last N days" starts. Passed
        // to {@see \App\Services\TaskActivityFeed::unseen()} as a full
        // `DateTimeInterface`, which converts it to UTC before binding — see
        // that method's own note.
        $floor = Carbon::instance(app(HostClock::class)->nowFor($adminId))->startOfDay()->subDays(self::DEFAULT_DAYS);
        $seen = $this->reads->lastSeen($adminId);
        $since = ($seen === null || $seen->lessThan($floor)) ? $floor : $seen;

        // ⚠️ AND THE WORKSPACE FILTER IS THE OTHER HALF OF ANSWERABLE. This
        // request has no query string of its own — the rail fires it from every
        // page in the product — so the lens comes from the SESSION, which is
        // the same value RemembersWorkspaceLens will redirect /activity onto
        // when the badge is pressed. Counted without it, a reader narrowed to
        // Beta was told "3" about work in Alpha and landed on a page showing
        // none of it. Re-checked against the membership list here, exactly as
        // the middleware and NarrowsToWorkspace both do: the session is not
        // authority, `app.tenant_ids` is.
        $count = $this->underLens(
            $this->rememberedLens($request),
            fn (): int => $this->feed->unseen($adminId, $since)
        );

        return response()
            ->json([
                'count' => $count,
                'cap' => TaskActivityFeed::UNSEEN_CAP,
            ])
            ->header('Cache-Control', 'no-store, private');
    }

    /**
     * The record beyond the device's own 30 days — S2 of
     * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md.
     *
     * GET /api/v1/activity?days=90|365&cursor=…
     *
     * ⚠️ THE SYNC FEED'S OWN TWO CALLS, NOT A SECOND READING OF THE RECORD.
     * `TaskActivityFeed::readableSince()` is `readable()` plus the floor the
     * feed already walks by, and `wireRows()` is the exact shape the feed
     * sends — `{id, task_id, space_id, actor_id, type, at, text}`, the
     * sentence token-moded (`{p:ID}`, D3) — so the device renders an online
     * row through `view/activity.ts` exactly as it renders a synced one.
     * `peopleSince()` is sent whole, the same "whichever the window names"
     * rule `activity_people` keeps on the feed, and it is sent whole on every
     * page: it answers "who does this WHOLE window name", not "who does this
     * page name", so a person tokenized on an earlier page never goes unnamed
     * on a later one.
     *
     * ⚠️ `?cursor=` AND `more`/`next`, THE WEB PAGE'S OWN SHAPE. `readableSince()`
     * is fetched one row past `ONLINE_LIMIT`; when that row exists the answer
     * carries `more: true` and `next` is the same `applyCursor()` this reader
     * would pass back to continue — `TaskActivityFeed::for()`'s pager, reused
     * rather than reinvented, because the two must never disagree about what a
     * cursor means.
     *
     * ⚠️ THIS NEVER MOVES THE MARK. Unlike index(), nothing here calls
     * `TaskActivityReads::see()` — reaching further back than the device's
     * own 30 days is not looking at the record again, the same rule the
     * feed's own cursor already carries. Paging further back with `?cursor=`
     * is the same non-look, twice over.
     *
     * An optional space narrows the readable history before paging, including
     * tasks no longer held on the device. Visibility is checked by the feed.
     * With no space, the read still spans the reader's workspaces.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function online(Request $request): JsonResponse
    {
        $adminId = $this->adminId();
        $since = Carbon::instance(app(HostClock::class)->nowFor($adminId))
            ->startOfDay()
            ->subDays($this->days($request));

        $cursor = $request->query('cursor');
        $cursor = is_string($cursor) ? $cursor : null;

        $spaceId = max(0, (int) $request->query('space', 0));
        $query = $this->feed->readableSince($adminId, $since, $spaceId);
        $this->feed->applyCursor($query, $cursor);

        // One row past the page, so its mere presence answers `more` without
        // a second COUNT query — `TaskActivityFeed::for()`'s own `+ 1` fetch.
        $rows = $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(self::ONLINE_LIMIT + 1)
            ->get();

        $more = $rows->count() > self::ONLINE_LIMIT;

        if ($more) {
            $rows = $rows->slice(0, self::ONLINE_LIMIT);
        }

        // ⚠️ THE LAST ROW OF THE PAGE, NOT THE ROW PAST IT. Continuing from the
        // dropped row would answer it again on the next page; `readableSince()`
        // excludes a null `created_at`, so this row is always stamped and
        // `applyCursor()`'s own format never sees the null it otherwise guards.
        $next = null;

        if ($more) {
            $last = $rows->last();
            $next = $last->created_at->format('Y-m-d H:i:s') . '|' . (int) $last->id;
        }

        return $this->ok([
            'activity' => $this->feed->wireRows($rows, true),
            'activity_people' => (object) $this->feed->peopleSince($adminId, $since),
            'more' => $more,
            'next' => $next,
        ]);
    }

    /**
     * The workspace the reader last narrowed to, if they are still in it.
     *
     * ⚠️ THE SESSION, AND ONLY BECAUSE THERE IS NO URL TO READ. Everywhere
     * else the URL is the truth and `?workspace=` is what says so — see
     * RemembersWorkspaceLens, which exists to keep it that way. The badge is
     * the one caller with no page of its own, so it asks what the next page
     * would be narrowed to rather than answering about a wider record than the
     * one clicking it opens.
     *
     * @param Request $request
     * @return int|null
     */
    private function rememberedLens(Request $request): ?int
    {
        if (!$request->hasSession()) {
            return null;
        }

        $remembered = $request->session()->get(RemembersWorkspaceLens::SESSION_KEY);

        if (!is_numeric($remembered)) {
            return null;
        }

        // ⚠️ THE MEMBERSHIP LIST, NOT `Workspaces::names()`, and the difference
        // is a query on an endpoint the rail polls from every page in the
        // product. `app.tenant_ids` was written by SetTenantContext from
        // `tenant_users` this request and is already in memory; names() would
        // hit `tenants` to answer a question about ids. Same check the
        // middleware makes, spelled the same way.
        return in_array((int) $remembered, TenantContext::current()['ids'], true)
            ? (int) $remembered
            : null;
    }

    /**
     * The filters, as the feed wants them.
     *
     * ⚠️ EVERY ONE OF THEM IS RE-CHECKED BY THE FEED. A space this reader may
     * not read answers nothing at all rather than answering with whatever they
     * reach another way, and a type nobody named is dropped before it reaches a
     * query. This method only reads the query string.
     *
     * ⚠️ `from` IS THIS READER'S OWN CALENDAR DAY, NOT THE SERVER'S — a Rome
     * reader asking for "last 7 days" at 00:30 local must not get a window
     * that starts a calendar day earlier than the headings this page draws
     * beside it, which already read off `HostClock` (see `index()`'s and
     * `forSpace()`'s own `$readerToday`). It stays a plain `Y-m-d` string
     * here — {@see \App\Services\TaskActivityFeed} is where that day becomes
     * an INSTANT, correctly, because `created_at` is `timestamptz` and only
     * the code binding the query knows to convert through the reader's own
     * zone rather than treat the day as if it were already UTC.
     *
     * @param Request $request
     * @param int $adminId Whose day `from` is measured against.
     * @return array<string, mixed>
     */
    private function filters(Request $request, int $adminId): array
    {
        $space = (int) $request->query('space', 0);
        $actor = (int) $request->query('actor', 0);

        return [
            'space' => $space > 0 ? $space : null,
            'actor' => $actor > 0 ? $actor : null,
            'types' => self::KINDS[$this->kind($request)] ?? [],
            'from' => Carbon::instance(app(HostClock::class)->nowFor($adminId))
                ->startOfDay()
                ->subDays($this->days($request))
                ->format('Y-m-d'),
            'to' => null,
        ];
    }

    /**
     * The cursor a partial reload is asking to continue from, or null for a
     * first page.
     *
     * ⚠️ HONOURED ONLY ON A PARTIAL RELOAD FOR THIS COMPONENT. The one way a
     * FULL load ever arrives carrying `?cursor=` is
     * `Inertia\Middleware::onVersionChange()` answering a post-deploy "Show
     * more" with `Inertia::location($request->fullUrl())` — a hard visit to
     * whatever URL the button's own reload was about to ask, cursor and all.
     * A page that obeyed that cursor on a full load would draw a truncated
     * record calling itself the whole window (or `empty`, which would be
     * false), and would neither move the mark nor draw the divider. So any
     * other request — that one included — starts at the top, exactly as a
     * bare visit does.
     *
     * @param Request $request
     * @return string|null
     */
    private function cursor(Request $request): ?string
    {
        $cursor = $request->query('cursor');

        if (!is_string($cursor)) {
            return null;
        }

        if (!$request->hasHeader('X-Inertia') || $request->header('X-Inertia-Partial-Component') !== 'App/Activity') {
            return null;
        }

        return $cursor;
    }

    /**
     * The query string a link out of a row should carry.
     *
     * ⚠️ BUILT HERE RATHER THAN FROM THE CURRENT URL, and that is not a
     * refinement: this same route now answers both the first page and every
     * one paged in after it, and `request()->fullUrlWithQuery()` would carry a
     * stale `cursor` onto every name and board link in an appended page —
     * every one of them a link out of the application's own page and back into
     * its own pager.
     *
     * ⚠️ AND IT CARRIES NO `cursor`. It describes how far the reader has
     * scrolled, which is not part of the question they are about to ask.
     *
     * @param Request $request
     * @return array<string, int|string>
     */
    private function linkQuery(Request $request): array
    {
        $query = [];
        $space = (int) $request->query('space', 0);
        $actor = (int) $request->query('actor', 0);

        if ($space > 0) {
            $query['space'] = $space;
        }

        if ($actor > 0) {
            $query['actor'] = $actor;
        }

        if ($this->kind($request) !== '') {
            $query['kind'] = $this->kind($request);
        }

        if ($this->days($request) !== self::DEFAULT_DAYS) {
            $query['days'] = $this->days($request);
        }

        // ⚠️ NO `workspace` HERE. Every link built from this must carry the
        // lens — "only Marta" and "show everyone" would otherwise widen the
        // record on a press that said nothing about workspaces — but the value
        // to carry is the one workspaceLens() checked against the membership
        // list, not the one the query string asked for. The two callers that
        // have a lens add `$lens['query']` to this; forSpace(), which narrows
        // to a board and not to a workspace, has none to add.
        return $query;
    }

    /**
     * The window the reader asked for, in days.
     *
     * @param Request $request
     * @return int
     */
    private function days(Request $request): int
    {
        $days = (int) $request->query('days', self::DEFAULT_DAYS);

        return in_array($days, self::WINDOWS, true) ? $days : self::DEFAULT_DAYS;
    }

    /**
     * The kind of act the reader asked for, or '' for all of them.
     *
     * @param Request $request
     * @return string
     */
    private function kind(Request $request): string
    {
        $kind = (string) $request->query('kind', '');

        return array_key_exists($kind, self::KINDS) ? $kind : '';
    }

    /**
     * Whether the browser is rendering this page on speculation.
     *
     * ⚠️ THE HEADER IS THE ONLY WAY TO TELL. A prerendered request looks like
     * any other to the application — same session, same route — and the reader
     * may never follow the hover that started it.
     *
     * @param Request $request
     * @return bool
     */
    private function speculative(Request $request): bool
    {
        $purpose = strtolower((string) $request->header('Sec-Purpose', ''));

        return str_contains($purpose, 'prefetch') || str_contains($purpose, 'prerender');
    }

    /**
     * Every sentence on the screen that is not built from a bundle, a count
     * or a date — the furniture, not the record.
     *
     * ⚠️ PUBLIC STATIC, LIKE `HabitsController::labels()` — `php
     * scripts/build-shared-ui.php` calls it per locale to generate
     * `packages/ui/generated/activity.ts` for the desktop's own screen (A of
     * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md).
     *
     * @return array<string, string>
     */
    public static function labels(): array
    {
        return [
            'more' => __('app.activity_more'),
            'loadFailed' => __('app.js.activity_load_failed'),
            'newAbove' => __('app.activity_new_above'),
        ];
    }
}
