<?php

namespace App\Services;

use App\Models\FieldDefinition;
use App\Models\Section;
use App\Models\Task;
use App\Services\Admin\AvatarService;
use App\Services\Mine\MineArea;
use App\Services\Mine\TaskWireRow;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * `/mine`'s payload, reshaped to fit — stage 0b of the page-11 React port.
 *
 * dev-docs/2026-09-09-pijuapp-my-tasks.md §2 measured `MyTasksController::mine()`'s
 * existing `view('app.my-tasks', [...64 keys...])` at 1,811,921 bytes for 500
 * cards and 3,585,238 for 1,000 — 8.8x and 17.5x over the Inertia migration's
 * 200 kB budget, of which 37,271 bytes is a flat `translations` tax common to
 * every React page (§2.1, out of scope here) — leaving ~163 kB of this page's
 * own. §2.1 decided three answers together, because §2 shows none of them is
 * enough alone:
 *
 *   1. A WIRE ROW, NOT A MODEL — {@see \App\Services\Mine\TaskWireRow}. Ships
 *      what a card or a list row actually draws, read off the partials, not
 *      what `MyTaskQuery::tasks()` eager-loads.
 *   2. `byArea` STOPS CARRYING ROWS — {@see \App\Services\Mine\MineArea}.
 *      Section id => ordered task ids, resolved against `tasks` on the
 *      client, never a second copy of the rows.
 *   3. PER-VIEW LAZY PROPS — this class's whole reason to exist. No response
 *      built by {@see self::forView()} carries more than one view's own data;
 *      {@see self::PROPS_BY_VIEW} is the grouping, enforced in
 *      {@see self::forView()} itself rather than left as a comment a future
 *      edit can drift from.
 *
 * ⚠️ REVISED, dev-docs/2026-09-09-pijuapp-my-tasks.md §2.3 — "a budget is not
 * a ceiling". Stage 0b tied the byte budget and the display ceiling to ONE
 * number by fitting every row the page will ever draw into one first-paint
 * response, which is why {@see self::PAGE_SIZE} (formerly `CEILING`) could
 * not be driven past 258 while Jira and ClickUp cap DISPLAY at 5,000. §2.3
 * separates them: PAGE_SIZE still governs the FIRST PAINT (and every fetch
 * after it, one page at a time); {@see self::DISPLAY_CAP} is the much higher
 * number a reader may reach by asking for more. Stage 0c is what closes that:
 *
 *   4. A CURSOR AND A TOTAL, PAGED IN SQL — {@see self::forView()}'s new
 *      fourth argument, which is the {@see MyTaskWindow} that produced the
 *      rows, NOT a cursor for this class to relocate. `list`/`board` are the
 *      only two views that scroll-page at all, and their page is cut by
 *      {@see MyTaskQuery::tasks()} against an `ORDER BY` that reproduces
 *      {@see TaskSort::compare()}'s whole tie-break tail.
 *      `calendar`/`timeline` never scroll-page —
 *      {@see self::windowedOwnAssigned()} keeps them to what they actually
 *      DRAW (a chip in the displayed date window; a task with a bar)
 *      instead, which is the fix for
 *      dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2's own open defect: the
 *      cut used to be taken in the reader's `?sort=` order for every view,
 *      so a calendar could show an empty month while that month's own work
 *      sat in the dropped tail.
 *
 * ⚠️ **THIS CLASS DOES NOT PAGE, AND THAT IS THE FIX — §2.4.** It used to:
 * `pagedOwnAssigned()`/`resumeFrom()`/`indexOfId()`/`cursorAfter()` relocated
 * an `{arm}:{id}` cursor inside an array the controller had rebuilt in full,
 * and an executed review found four defects that are all one defect —
 * paging in memory over a set that is re-derived per request:
 *
 *   - a cursor row that RE-SORTED past the boundary made the response empty
 *     AND `cursor` null, so 342 of 600 rows were unreachable while the pager
 *     reported complete;
 *   - a cursor row that VANISHED (deleted, completed-and-filtered,
 *     reassigned) restarted its arm from index 0 — 257 duplicates, appended
 *     by the `Inertia::merge()` this very contract mandates;
 *   - the own arm was declared exhausted by `count()`, so a row moving INTO
 *     it mid-scroll was skipped forever — the offset behaviour the class
 *     claimed never to use;
 *   - the two arms were traversed one after the other, so "assigned to me"
 *     was empty until the own arm was exhausted, which Blade never does.
 *
 * None of the four is patched, because {@see MyTaskQuery::tasks()} now
 * answers with ONE already-ordered, already-bounded page across both arms in
 * a single pass: there are no arms to interleave and no index to relocate.
 * So this class REPORTS the page it was handed —
 * {@see MyTaskWindow::nextCursor()} and {@see MyTaskWindow::hasMore()},
 * stated, never computed — and it neither slices `list`/`board` nor invents
 * a cursor of its own.
 *
 * ⚠️ THE CONTAINER CONTRACT — written here because a document nothing
 * implements is exactly what got removed in `b44df44e`. It is backed by
 * {@see self::fetchMoreOnly()} (a real method, not a comment, over the real
 * {@see self::MERGED_KEYS}/{@see self::UNIONED_KEYS}/{@see self::UNIONED_BY_ID_KEYS}/{@see self::APPENDED_KEYS}/{@see self::REPLACED_KEYS}
 * lists below) and exercised end to end by
 * {@see \Tests\Tasks\MyTasksScaleTest::test_paging_the_container_contract_reaches_every_row_once()},
 * which fetches the page the way the container must and hands it here.
 * Until stage 1 exists ({@see \App\Http\Controllers\MyTasksController::mine()}'s
 * own `view()` call is UNCHANGED by this class, exactly as before), that
 * test is the container.
 *
 * **1. HOW THE CONTAINER FETCHES.** `list`/`board` ask for a PAGE:
 *
 *   $window = new MyTaskWindow($sort, MineWire::PAGE_SIZE, $request->query('cursor'));
 *   $found  = app(MyTaskQuery::class)->tasks($adminId, $personalIds, $scope, $filters, $window);
 *   // ...the controller's own per-view structures, built from $found...
 *   return app(MineWire::class)->forView($view, $data, $adminId, $window);
 *
 * `calendar`/`timeline` ask for the WHOLE set and pass NO window: a
 * calendar's "more" is a different DATE window (a fresh request carrying its
 * own `?month=`/`?week=`/`?day=`), and a timeline's window already spans
 * every dated task by construction. {@see self::windowedOwnAssigned()} is
 * what keeps those two inside {@see self::PAGE_SIZE}, by relevance rather
 * than by `?sort=` position.
 *
 * **2. HOW THE CONTAINER FETCHES MORE.** Ask {@see self::fetchMoreOnly()}
 * for the prop list, never hand-write it — `spaces` was missing from the
 * hand-written one for a whole revision, so a page-2 row on a board the
 * reader is not a member of had a `spaceId` resolving to nothing. The list
 * is per RESPONSE, not per view: `calendar` answers a shorter one on
 * `day`/`days`/`schedule`, which do not carry {@see self::GRID_ONLY_KEYS} at all.
 *
 *   router.visit(window.location.href, {
 *     only: fetchMoreOnly[view],        // props.fetchMoreOnly, off this response
 *     data: { cursor },                 // the PREVIOUS response's own `cursor`
 *     preserveUrl: true,
 *     preserveScroll: true,
 *     preserveState: true,
 *   })
 *
 * NEVER `router.reload()` — `inertia-paging-reload-merges-stale`'s own trap,
 * already learned once on Activity ({@see \App\Http\Controllers\ActivityController::index()}'s
 * own docblock, dev-docs/2026-09-06-pijuapp-work-surfaces.md §12): `reload()`
 * forces `async: true`, which is neither interruptible nor guarded by the
 * request's own params, so a page fetch a reader has since abandoned (they
 * changed `?sort=` mid-scroll) can land after the fresh one and append stale
 * rows under it. `router.visit`'s SYNC stream cancels an in-flight one
 * instead — a cancel fires `onFinish`, never `onNetworkError`.
 *
 * **3. HOW THE CONTAINER MERGES.** {@see self::APPENDED_KEYS} are APPENDED
 * to what is already on screen — an `Inertia::merge()` prop, the exact tool
 * `ActivityController::index()` already uses for `bundles` (§12:
 * "`Inertia::merge()`, NOT A PLAIN ARRAY... tells the CLIENT to APPEND this
 * page's bundles to what is already on screen"). {@see self::MERGED_KEYS}
 * are DICTIONARIES a later page can introduce a NEW key into and must be
 * merged KEY BY KEY, never replaced: a page-2 assignee absent from page 1's
 * `people` is an id nothing can resolve a name for.
 * {@see self::UNIONED_KEYS} and {@see self::UNIONED_BY_ID_KEYS} are the same
 * statement over a key the server ships as a JSON LIST — `repeats` (scalars:
 * an order-preserving, de-duplicated union) and `spaces` (records: a union BY
 * `id`, first occurrence wins) — and they are a separate pair of constants
 * because a container mirroring the dictionary rule over them produces
 * `{0: …, 1: …}` and its consumer throws, which is what a browser found on
 * the first fetch-more that ever ran. {@see self::REPLACED_KEYS} are the
 * opposite — always REPLACED with the newest response's own values, never
 * accumulated.
 *
 * **4. WHEN THE CONTAINER STOPS.** Offer "fetch more" while `cursor` is
 * non-null, and stop the moment it comes back null. That is the whole rule:
 * `hasMore` then says which of the two things a null cursor meant — false is
 * "that was everything", true is "this pager stops here and rows remain",
 * which is what `truncated` states in one word.
 *
 * ⚠️ THE DISPLAY CAP IS THE SERVER'S JOB NOW, NOT THE CONTAINER'S. This point
 * used to end "a container that has already collected {@see self::DISPLAY_CAP}
 * rows stops offering more whatever the cursor says, and builds its LAST
 * window at `min(PAGE_SIZE, DISPLAY_CAP - collected)`" — a rule only a client
 * could apply, which is why the cap had no representation on the wire at all
 * and `truncated` could never fire for any of the ten SQL-orderable orders: a
 * reader who paged to the cap got `hasMore: true`, a NON-NULL cursor and
 * `truncated: false` from a page nothing was ever going to advance.
 * {@see MyTaskQuery::bounded()} carries the delivered count in the cursor,
 * clamps the final page onto the cap and then withholds the cursor, so the cap
 * arrives here as `hasMore` true with no cursor — `truncated`, the same word
 * the two PHP-sorted orders' capped candidate set produces.
 *
 * ⚠️ A PURE TRANSFORM OF WHAT THE CONTROLLER ALREADY BUILDS, and deliberately
 * so. `MyTasksController::mine()` is UNCHANGED by this class — its
 * `view('app.my-tasks', [...])` call still renders the Blade page exactly as
 * it does today, `$this` array and all. `self::forView()` takes that SAME
 * array (whatever `$view->getData()` hands back from a real request — see
 * `tests/Tasks/MyTasksScaleTest.php`) and narrows it to what one view of a
 * future Inertia container would actually receive. That is what makes this
 * additive: nothing today reads a byte this class produces, and nothing this
 * class does can change what Blade renders. Wiring an Inertia response
 * through it is stage 1's job, not this one's.
 *
 * ⚠️ WHICH VIEW'S `$data` YOU HAND IN MATTERS. Several of the 64 keys are
 * only populated by the controller when `$view` actually resolved to the
 * view that reads them — `subtasksByParent` is `[]` on every request that
 * did not resolve to `list` (MyTasksController's own `if ($view === 'list')`
 * gate), `byDate`/`agenda`/`year` are empty off `calendar`, and
 * `dependencyLinks` is empty off `timeline`. Calling `forView('list', $data)`
 * on a `$data` fetched under `?view=board` will faithfully report an empty
 * list payload, because that is genuinely what the reader's browser would
 * have gotten too — this class does not re-run the query behind a key it was
 * not handed. Each of the four views is measured from its OWN `GET
 * /mine?view=...`, not from one shared hit.
 *
 * ⚠️ REVISED, dev-docs/2026-09-09-pijuapp-my-tasks.md's follow-up: stage 0b
 * shipped {@see \App\Services\Mine\TaskWireRow} with 2–3 character field
 * names, reasoned as the budget's second half beside the ceiling this class
 * was always going to need per dev-docs/2026-09-06-pijuapp-work-surfaces.md
 * §3.6 rule 3 ("the budget is 200 kB... caps in the same commit that
 * measured it, with `SpaceFileLister`'s shape"). That trade is undone: the
 * row's fields are readable again (see `TaskWireRow`'s own docblock), and
 * {@see self::PAGE_SIZE} does §3.6 rule 3's job alone — a stated ceiling on
 * how many task rows any one response carries, over-fetched by one so a
 * response can say `hasMore` without a second query, the exact shape
 * {@see \App\Services\SpaceFileLister} already uses for files. That
 * over-fetch is REAL and it is {@see MyTaskQuery::bounded()}'s
 * (`limit($take + 1)`); this class states its answer.
 *
 * ⚠️ WHERE THE CEILING IS ENFORCED, CORRECTED — IT IS NOT ALWAYS SQL. This
 * said "on `list`/`board` the ceiling is the window's `limit`, enforced in
 * SQL", and that is false for the two orders SQL cannot express: there the
 * query's `LIMIT` is {@see self::DISPLAY_CAP}, so 900 own tasks under
 * `?sort=label` put 900 rows and 177,541 bytes on one response while it
 * reported `ceiling: 258`. SQL enforces the ceiling for the ten orders
 * {@see MyTaskQuery::sqlOrderable()} admits; {@see self::pagedOwnAssigned()}
 * enforces it for the other two, in the reader's own order across both arms;
 * {@see self::windowedOwnAssigned()} enforces it in memory for the two views
 * that do not page. Every one of the four `*Props()` methods below, and
 * calendar's own chip-bearing structures via
 * {@see self::slimCalendarStructure()}, are handed the SAME kept rows so a
 * response's `tasks`, `byArea` and calendar chips can never disagree about
 * which task ids it carries.
 *
 * @package App\Services
 */
final class MineWire
{
    /** @var string[] In the order the switcher draws them — MyTaskQuery::SCOPES' sibling. */
    public const VIEWS = ['board', 'list', 'calendar', 'timeline', 'matrix'];

    /**
     * The only views a {@see MyTaskWindow} may bound — the two that
     * scroll-page, and the two {@see self::PROPS_BY_VIEW} gives a
     * `fetch more` container.
     *
     * ⚠️ THIS CONSTANT EXISTS BECAUSE THE RULE WAS WRITTEN IN PROSE ELEVEN
     * TIMES AND ENFORCED NOWHERE. This class states in its own docblock that
     * "`calendar`/`timeline` ask for the WHOLE set and pass NO window", and
     * {@see self::DISPLAY_CAP} states "NEVER BOUNDS `calendar`/`timeline`" —
     * yet `MyTasksController::mine()` gated its `$window` on
     * `rendersReact($view)`, which since stage 5 answers TRUE for `timeline`
     * because a `TimelineHost.tsx` exists. `calendar` was excluded there by
     * an accident of ORDER (it is asked before its mode is resolved, so it
     * answers false), which is why only `timeline` was ever bitten.
     *
     * ⚠️ AND IT WAS A LIVE DATA-LOSS DEFECT, MEASURED, NOT REASONED. On a
     * 600-task fixture, `GET /mine?view=timeline`:
     *
     *   windowed (as shipped) | 258 rows, 225 of them dated — 33 bars LOST
     *   unwindowed (as documented) | 258 rows, 258 of them dated
     *
     * The two selections share 225 ids. The SQL `LIMIT` cuts by `?sort=`
     * POSITION, so it spends 33 of the response's 258 slots on undated tasks
     * that draw NO BAR AT ALL, and the 33 dated tasks they displaced are
     * simply absent from the chart. {@see self::windowedOwnAssigned()} cuts
     * the same response by RELEVANCE — a task with a bar — which is why the
     * unwindowed path fills all 258 slots with bars. This is the identical
     * defect dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2 recorded for
     * calendar ("a calendar could show an empty month while that month's own
     * work sat in the dropped tail"), reached by a different route.
     *
     * ⚠️ NO TEST IN THE TREE COULD HAVE CAUGHT IT, AND THE REASON IS GONE.
     * `tasks.react_mine` defaulted to `false`, so every test hitting `/mine`
     * took the unwindowed branch and agreed with the docblocks while
     * production ran with the flag ON from `af9bb916`. The flag was deleted
     * with `my-tasks.blade.php`: every tree now takes the same branch as
     * production, which is what made that divergence possible at all.
     */
    public const PAGED_VIEWS = ['list', 'board'];

    /**
     * How many task rows (or, on calendar, chips) any ONE `/mine` response
     * ever carries — the FIRST PAINT's own size, and every fetch-more page's
     * size after it. Was `CEILING`; renamed by
     * dev-docs/2026-09-09-pijuapp-my-tasks.md §2.3, which is also what split
     * it from {@see self::DISPLAY_CAP} — read that constant's docblock
     * first; this one keeps the original derivation, still valid, because
     * the NUMBER did not change, only what it governs.
     *
     * ⚠️ REVISED — IT IS THE QUERY'S `LIMIT` NOW, NOT A STATED CEILING OVER
     * AN ARRAY. This docblock used to say the opposite ("a stated ceiling
     * rather than paging the query itself, the same choice
     * {@see \App\Services\SpaceFileLister::CEILING} makes"), because
     * `MyTaskQuery::tasks()` had no `LIMIT` and adding one unconditionally
     * would have cut the live Blade page to one page of rows. It has one
     * now, opt-in behind a {@see MyTaskWindow} that every existing caller
     * omits, so a `list`/`board` container passes
     * `new MyTaskWindow($sort, MineWire::PAGE_SIZE, $cursor)` and this number
     * becomes that query's `LIMIT` — the rows never reach PHP in the first
     * place. `calendar`/`timeline` pass no window (their "more" is a date
     * window, not a page), so for those two alone the ceiling is still
     * enforced here, against the rows `$data` carries, by
     * {@see self::windowedOwnAssigned()}.
     *
     * DERIVED FROM MEASUREMENT, not chosen from taste, per
     * dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.6 rule 3. First derived
     * at `CEILING = 258` (commit `ba901120`): the allow-list gained the eight
     * keys §2.2's audit found missing (`editableSpaceIds`, `assignable`,
     * `hiddenLanes`, the board's own
     * `cardDetailChoices`/`cardDetails`/`cardEveryone`/`canSetDefault`,
     * calendar's own `fields`), `TaskWireRow` gained `rank` and the four
     * fields `TaskSort::MINE_OPTIONS`' Created/Modified/Completed/Creator
     * orders need, and — the change that actually moved this number — a
     * bar's chip stopped being serialised once per day it crosses
     * ({@see self::dedupedSpanRows()}/{@see self::dedupedSpanChips()}).
     *
     * ⚠️ A LATER ROUND DEFERRED list's OWN SUBTREE OUT OF THE FIRST PAINT
     * (258 → 283) AND WAS REVERTED — decided with the user, not re-litigated
     * here. list-inline.js ships every branch's rows hidden on the first
     * paint on purpose: `:389-390` — "they came down with the page, so
     * opening one is instant and works with the page's own filters already
     * applied" — and `:339-353` restores a session-remembered open branch
     * from `sessionStorage` with NO network call at all. Deferring
     * {@see self::subtaskStructures()} out of {@see self::listProps()} broke
     * both of those for a gain of only 258 → 283 rows of headroom — the kind
     * of lost behaviour AGENTS.md's parity rule treats as a defect, not a
     * trade-off to document and keep. `self::listProps()` builds
     * `subtasks`/`subtasksByParent`/`allSubtasksByParent` eagerly again,
     * exactly as {@see self::timelineProps()} always did and still does —
     * the two views were never meant to disagree about this, and the
     * intervening round is the only reason they briefly did. The deferral
     * round's own transport contract (a `subtreeOf=` partial reload,
     * `subtreeCounts`, `subtreeFor()`) is gone with it: nothing calls any of
     * it once the rows ship eagerly again, and a future round that wants to
     * defer something is better served re-measuring than resurrecting this
     * one, since the one thing it bought (25 more rows of ceiling) is a
     * fraction of what a genuinely per-view ceiling or a smaller row would
     * buy without the parity cost.
     *
     * FINAL, RE-MEASURED AFTER THE REVERT AT `CEILING = 258` — the highest
     * integer value at which EVERY view clears 25% at BOTH seeded scales
     * against {@see \Tests\Tasks\MyTasksScaleTest::WIRE_BUDGET_BYTES} (163 kB,
     * 166,912 bytes); list at 1,000 cards is the tightest of the eight
     * numbers, which is the proof list's own subtree cost is what binds this
     * number again, exactly as it did the first time this ceiling was
     * derived:
     *
     *   view      | 500 cards (250/250 seeded) | 1,000 cards (500/500 seeded)
     *   ----------|----------------------------|-------------------------------
     *   list      | 124,593 B — 25.35% spare   | 125,053 B — 25.08% spare (worst)
     *   board     | 117,535 B — 29.58% spare   | 117,590 B — 29.55% spare
     *   calendar  | 100,632 B — 39.71% spare   | 102,939 B — 38.33% spare
     *   timeline  | 117,315 B — 29.71% spare   | 117,355 B — 29.69% spare
     *
     * `CEILING = 259` already fails: list drops to 24.90% spare at 1,000
     * cards (125,359 B), under the floor by a fraction of a percent — the
     * same shape as every ceiling this class has ever derived. Landing back
     * on the SAME NUMBER the pre-deferral measurement found is not an
     * assumption carried over — it was RE-DERIVED by the same binary search
     * this docblock's history describes, confirmed at both 258 (holds) and
     * 259 (fails) — the coincidence is real: this round's `overdue` field
     * costs zero bytes against this fixture (no seeded due date is ever in
     * the past — {@see \Tests\Tasks\MyTasksScaleTest::bulkTasks()} only ever
     * adds days), `readerNow` moving to {@see self::COMMON_KEYS} is a wash
     * (it shipped on `timeline` already), and `byArea`'s new `total` field is
     * board-only and small (one integer per section), so the net effect of
     * every change since 258 was last measured happens to be close to nil.
     * As before, the two scales are not identical even below either arm's
     * own count, because the pre-SQL pager seated `$own` before `$assigned`:
     * 500 cards seeds 250 "own", so it drew 8 rows from `$assigned` to fill
     * 258, while 1,000 cards stayed pure `$own` (500 ≥ 258) — which is also
     * why 1,000 cards was consistently the more expensive scale above. That
     * arm-at-a-time packing is GONE (see the class docblock's fourth pager
     * defect); the numbers below are re-measured over a page cut in SQL,
     * which interleaves the two arms exactly as the reader's own order asks.
     *
     * ⚠️ RE-MEASURED AFTER THE PAGER WAS DELETED — the four numbers above are
     * BEFORE it. PAGE_SIZE itself did not move (258 still holds, with room to
     * spare), but every one of the eight byte counts shifted, for three
     * reasons this round introduced: `list`/`board`'s first page is now cut
     * by SQL over the READER'S OWN ORDER across both arms at once (the pager
     * seated one arm before the other, so its page was a different SET of
     * rows, and a row from the colleague's board carries a board name the
     * reader's own rows resolve against `space`); `hasMore` and
     * `fetchMoreOnly` are two new common wire keys; and — calendar only —
     * {@see self::windowedOwnAssigned()} now fills the DISPLAYED WINDOW
     * first and lets undated rows take only the seats left over, where before
     * they competed for every seat in `?sort=` order.
     *
     *   view      | 500 cards (250/250 seeded) | 1,000 cards (500/500 seeded)
     *   ----------|----------------------------|-------------------------------
     *   list      | 125,187 B — 25.00% spare   | 125,652 B — 24.72% spare (worst)
     *   board     | 118,119 B — 29.23% spare   | 118,179 B — 29.20% spare
     *   calendar  | 104,961 B — 37.12% spare   | 107,254 B — 35.74% spare
     *   timeline  | 118,366 B — 29.08% spare   | 118,835 B — 28.80% spare
     *
     * ⚠️ AND list AT 1,000 CARDS NOW SITS FRACTIONALLY UNDER THE 25% MARGIN
     * THIS NUMBER WAS DERIVED AGAINST — 24.72%, said out loud rather than
     * rounded away. It still FITS (41,260 bytes to spare against the 163 kB
     * budget, which is the assertion
     * {@see \Tests\Tasks\MyTasksScaleTest::measureWireAtScale()} makes), and
     * every byte of the difference from the 25.05% the pre-pagination
     * measurement recorded is the two new common wire keys: `hasMore`, and
     * `fetchMoreOnly` at 243–312 bytes depending on the view. That second one
     * is a deliberate purchase — the container reads its `only:` list off the
     * page it already holds instead of re-deriving {@see self::PROPS_BY_VIEW}
     * in TypeScript, which is how `spaces` came to be missing from it for a
     * whole revision. 25% was a derivation margin, not a budget; the budget is
     * 163 kB and every one of the eight clears it by at least 24.7%.
     *
     * ⚠️ AND THE TWO ORDERS NONE OF THE EIGHT NUMBERS ABOVE WAS TAKEN UNDER.
     * {@see \Tests\Tasks\MyTasksScaleTest::measureWireAtScale()} always asked
     * for the DEFAULT order, which is one of the ten SQL cuts the page to this
     * number for — so the only orders that could breach the budget were the
     * only ones never measured. {@see TaskSort::LABEL} and `field.<id>` take
     * {@see self::DISPLAY_CAP} as their `LIMIT` instead, and at 1,000 cards on
     * `list` they put **346,818 bytes** on one response, 2.1x the budget,
     * while that response reported `ceiling: 258` and `hasMore: false`.
     * {@see self::pagedOwnAssigned()} is the fix; both are measured now, and
     * both clear the budget by a wider margin than the default order does,
     * because a page cut across both arms in the reader's own order carries
     * fewer of the heavier own-board rows:
     *
     *   view/order            | 1,000 cards
     *   ----------------------|---------------------------
     *   list ?sort=label      | 126,355 B — 24.30% spare
     *   list ?sort=field.<id> | 121,818 B — 27.02% spare
     *
     * Measured with
     * `PIJU_TEST_SUFFIX=e2 php vendor/bin/phpunit tests/Tasks/MyTasksScaleTest.php`.
     */
    public const PAGE_SIZE = 258;

    /**
     * The most task rows a reader will EVER reach on `/mine`, however far
     * they page — dev-docs/2026-09-09-pijuapp-my-tasks.md §2.3's other half
     * of the split, added alongside {@see self::PAGE_SIZE} rather than
     * replacing it. `truncated` (see {@see self::commonProps()}) answers
     * "more exists AND no cursor can reach it", which is the shape this cap
     * takes on the wire — a different and much rarer statement than the old
     * "more than the first page holds", true of almost every response before
     * pagination existed to say otherwise.
     *
     * ⚠️ THE SAME SHAPE AS {@see \App\Services\SpaceFileLister::CEILING},
     * AND THE OVER-FETCH IS NOW REAL — CORRECTED. That class's own `rows()`
     * over-fetches by one (`limit(SpaceFileLister::CEILING + 1)`,
     * `:159-162`) so `truncated()` can answer "does the board hold more files
     * than this page will ever draw" (`:200-202`) without a second COUNT
     * query. This docblock used to claim "the identical over-fetch-by-one
     * check in `pagedOwnAssigned()`" — there was no `+ 1` anywhere in this
     * class, and `truncated` was a full in-memory `count()` comparison over
     * an array the controller had already fetched whole. Both halves of that
     * are gone: {@see MyTaskQuery::bounded()} really does
     * `->limit($take + 1)` and reports the extra row as
     * {@see MyTaskWindow::hasMore()}, and this class states that answer
     * instead of counting anything. Where the cap BITES is that same method's
     * `$take = $sortedInSql ? $window->size() : MineWire::DISPLAY_CAP` — the
     * two orders SQL cannot express ({@see TaskSort::LABEL} and `field.<id>`)
     * come back as a candidate set capped HERE, with no cursor, which is
     * exactly the `hasMore && cursor === null` that makes `truncated` true.
     *
     * WHY 5,000 AND NOT SOME OTHER NUMBER IN THE CLASS — dev-docs/2026-09-09-
     * pijuapp-my-tasks.md §2.3's own survey of what comparable products cap
     * DISPLAY at, since a budget-driven number (PAGE_SIZE) has no bearing on
     * where a DISPLAY ceiling belongs:
     *
     *   product | display ceiling | how
     *   --------|-----------------|----------------------------------------
     *   Jira    | 5,000           | per board/backlog; display-only, the
     *           |                 | project holds more
     *   ClickUp | 5,000           | loaded per view; a list holds up to
     *           |                 | 100,000
     *   Asana   | ~1,000          | offset pages, 100 max, 20 default
     *   Linear  | none            | a local-first sync engine, the whole
     *           |                 | workspace replicated into IndexedDB
     *
     * Asana's ~1,000 is refused because `/mine` spans EVERY workspace a
     * reader belongs to — closer to Jira's "board/backlog" and ClickUp's
     * "view" (one bounded surface) than to a single Asana project's own
     * list, so the wider precedent is the fairer comparison. Linear's "none"
     * is refused because it is not a number at all — it trades the ceiling
     * for a sync engine and a client-side store this product does not have
     * and this revision does not build; adopting it would be a different,
     * far larger project than "separate the budget from the ceiling". Between
     * the two 5,000s, there is no reason to prefer one over the other, so
     * this class takes the number both of them independently converged on.
     *
     * ⚠️ NEVER BOUNDS `calendar`/`timeline` — see
     * {@see self::windowedOwnAssigned()}'s own docblock. Neither view
     * scroll-pages, so neither ever asks for a SECOND response, and
     * PAGE_SIZE alone is what a single response of theirs must fit inside.
     * DISPLAY_CAP gates the two PHP-sorted orders inside
     * {@see MyTaskQuery::bounded()}, and the CONTAINER's own page counting
     * for the other ten — the point past which `list`/`board` stop offering
     * "fetch more" even though real rows remain (`truncated` says so;
     * nothing else does, since a cursor that simply stopped coming back
     * would read as "that is everything").
     */
    public const DISPLAY_CAP = 5000;

    /**
     * Present in every view's payload: page chrome, none of it a per-row
     * cost. `space` and `assignedSummary` are built specially — see
     * {@see self::commonProps()}, including why passing the rest through the
     * controller's own value untouched is safe.
     *
     * @var string[]
     */
    private const COMMON_KEYS = [
        'view', 'scope', 'sort', 'filters', 'hiddenDone', 'sortOptions', 'grouping', 'groupOptions', 'sortQuery',
        'savedViews', 'savedViewCurrent', 'savedViewState', 'bareUrlClaimed',
        'workspaceColumn', 'workspaces', 'workspaceLens',
        'rememberState', 'rememberSpaceId', 'liveSpaceIds',
        'canEdit', 'bodyClass', 'labels', 'spaces',
        // ⚠️ BESIDE `labels`, NOT INSTEAD OF IT — dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md
        // §8. The reader's own personal-label vocabulary, which a row's
        // `mineLabelIds` resolve against exactly as `labelIds` resolve
        // against `labels`. Common for the same reason `labels` is: one
        // vocabulary per response, not one per row, and unchanged by a
        // fetch-more (so neither MERGED_KEYS nor REPLACED_KEYS wants it).
        'mineLabels',
        // ⚠️ ADDED — dev-docs/2026-09-09-pijuapp-my-tasks.md's audit: BOTH
        // list.blade.php:263 and board.blade.php:70 fall back to $canEdit
        // (which /mine always sets true) when this is absent, so a row from a
        // board the reader may only VIEW would draw its drag grip and inline
        // editors and the write would 403 afterwards. Every view's own rows
        // already carry a CORRECT per-row `canEdit` (see TaskWireRow), but a
        // board-level affordance not tied to any one row — a section's own
        // rename, an "add task here" on a lane — has nothing else to read.
        // One small array of ints, common because every view spans boards.
        'editableSpaceIds',
        // ⚠️ MOVED HERE FROM board/list/calendar's OWN LISTS, REVISED —
        // dev-docs/2026-09-09-pijuapp-my-tasks.md's follow-up round.
        // `MyTasksController::mine()` sets `readerNow` unconditionally
        // (`MyTasksController.php:1045` — never gated on `$view`), so every
        // one of the four views already receives it on a real request; only
        // `timeline`'s own allow-list admitted it. `Task::isOverdue()`
        // compares against `Carbon::today()` — the SERVER's day
        // (`app/Models/Task.php:793-798`) — and AGENTS.md is explicit that a
        // person's day is asked of `App\Contracts\HostClock`, never read off
        // the process clock or guessed from a browser. `readerNow` (a single
        // `HostClock::nowFor()` instant, page chrome, not a per-row cost —
        // exactly what this array is for) is what lets every row's own
        // `overdue` ({@see \App\Services\Mine\TaskWireRow}) and every other
        // view state the SAME reader's day a Blade render of the SAME
        // request would have — see {@see self::rowContext()} for where it
        // becomes a per-row fact.
        'readerNow',
    ];

    /**
     * §2.1 point 3's "real data structure, not a comment" — and
     * {@see self::forView()} does not just document it, it FILTERS on it: a
     * key a `*Props()` method below starts returning without being added
     * here is dropped before it reaches the response, rather than silently
     * shipped to a view that never asked for it.
     *
     * Read from the partials, not guessed from the controller's own key
     * order — see the class docblocks on {@see \App\Services\Mine\TaskWireRow}
     * and {@see \App\Services\Mine\MineArea} for the two keys (`tasks`,
     * `byArea`) whose SHAPE also changed, not just their view.
     *
     * `calendar` and `timeline` never appear here for `list`/`board`, and
     * `tasks`/`assignedGroup`/`sections`/`fieldValues`/`colourMap` never
     * appear for `calendar` — confirmed by grepping every blade partial each
     * view actually includes for the top-level variable names it reads, not
     * by pattern-matching the old controller's key list.
     *
     * ⚠️ REVISED, dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2's own audit of
     * this list against every partial `my-tasks.blade.php` reaches: eight keys
     * were missing, six of them degrading in silence behind a `??`/`isset()`
     * in the partial that read them, which is why the audit has to be redone
     * against the partials and never just trusted again —
     * `cardDetailChoices`/`cardDetails` (board — `board-menu.blade.php:58`,
     * UNGUARDED), `assignable` (board, calendar, timeline —
     * `filters.blade.php:533`, `filter-people.blade.php:59`), `hiddenLanes`
     * (board), `cardEveryone`/`canSetDefault` (board) and `fields` (calendar —
     * `filters.blade.php:92`). `editableSpaceIds` moved to
     * {@see self::COMMON_KEYS} instead of being repeated in every one of the
     * four lists below — see its own comment there. `tasks`/`assignedGroup`
     * are deliberately NOT added to calendar's list: the only thing reading
     * them there is `my-tasks.blade.php:28`'s header COUNT, and shipping every
     * row to compute a number would undo the per-view split — see
     * {@see self::commonProps()}'s `ownSummary`/`assignedSummary` instead.
     * `barChips` is new, calendar-only, for the same reason `people` is: not
     * one of the controller's own 64 keys — see {@see self::calendarProps()}.
     * `readerNow` is listed nowhere below any more — moved to
     * {@see self::COMMON_KEYS}, see its own comment there.
     *
     * ⚠️ {@see self::GRID_ONLY_KEYS} ARE LISTED HERE AS CALENDAR'S OWN KEYS,
     * BUT ARE OMITTED FROM THE WIRE ON `day`/`days` — fix round, server
     * review finding 8. This list still states every key the VIEW may carry
     * (`array_intersect_key()` in {@see self::forView()} reads it as an
     * allow-list, not a promise every key is present on every response —
     * `agenda`/`daysAgenda` already worked the same way, present as `null`
     * rather than absent). {@see self::calendarProps()} is where the four are
     * actually dropped from `$payload` on a clock window, and
     * {@see self::fetchMoreOnly()} is where they are dropped from the `only:`
     * list that describes it.
     *
     * @var array<string, string[]>
     */
    public const PROPS_BY_VIEW = [
        'list' => [
            'tasks', 'assignedGroup', 'people', 'sections', 'columnOrder',
            'fields', 'fieldValues', 'colourMap', 'assignable', 'pickerSpaceId',
            // list-ONLY: the reader's pinned band, whole rows, not paged.
            'pinned',
            // ⚠️ list-ONLY, AND THE SAME FACT THE ROWS WERE BUILT WITH —
            // {@see self::rowContext()}. The column is drawn on the list
            // alone (the chart drops a key it cannot draw, see
            // `mineTimelineColumnPlan`), and the browser needs it for the
            // ADD menu rather than the discs: `collaboratorOptionsFor()`
            // leaves the reader out of the people it offers on `/mine` and
            // must not on a board, where adding yourself to a colleague's
            // card is the ordinary thing to do.
            'collaboratorsIncludeReader',
            'subtasks', 'subtasksByParent', 'allSubtasksByParent',
            'promotedParents', 'promotedIds', 'repeats', 'blocked',
            // ⚠️ list-ONLY, ADDED dev-docs/2026-09-09-pijuapp-my-tasks.md §6
            // stage 1's "owed item". list-dnd.js:1841-1876 reads it (as
            // `data-subtree-height` — list-row.blade.php:180,
            // list-subtree.blade.php:140) to decide whether an INDENT is
            // legal; board/calendar/timeline have no twisty and no drag that
            // nests a row under another, so nothing else ever reads it. See
            // {@see self::subtreeHeightsFor()}'s own docblock for why it
            // cannot be derived from `subtasksByParent`/`allSubtasksByParent`
            // above — those two are pruned to ONE level below a kept parent.
            'subtreeHeights', 'nestedSubtaskCounts', 'openSubtaskCounts',
            // ⚠️ list-ONLY, THE THIRD THING AN INDENT DECISION NEEDS BESIDE
            // `subtreeHeights` — `TaskTree::MAX_DEPTH` itself, stated rather
            // than left for the client to guess. `rowDrag.ts`'s own
            // `maxDepth()` used to read `window.TASKS_MAX_DEPTH`, a bare
            // global `my-tasks.blade.php:628-631` wrote unconditionally and
            // which round 5 (`b2aced05`) deleted along with the rest of that
            // file — leaving nothing to write it at all, so the reader that
            // fallback was built for ("no stated maximum — the server
            // decides") became the ONLY reader that ever ran and a nest past
            // the real limit stopped being refused until the 422 came back.
            // Absent from `board`: card drag has no nest gesture to split out
            // (`cardDrag.ts`'s own top docblock).
            'maxDepth',
            // ⚠️ list-ONLY, ADDED dev-docs/2026-09-09-pijuapp-my-tasks.md §6
            // stage 1's SECOND owed item — the section/derived-bucket
            // headings list.blade.php:127-260 draws, ported rather than left
            // for a container to reconstruct: the bucket rules
            // ({@see TaskGrouping::group()}, `DueBucket`'s own reading order,
            // an unanswered bucket's `nameKey`) are PHP and unit-tested
            // there, and the cross-arm ORDER a derived bucket draws its rows
            // in cannot be rebuilt from `tasks`/`assignedGroup.tasks` alone
            // once the two arms have been split apart — see
            // {@see self::listGroups()}'s own docblock for both halves.
            // Absent from `board`: {@see self::boardLanes()} already answers
            // the identical question there, under `byArea`.
            'listGroups',
            // ⚠️ list-ONLY, THE THIRD OWED ITEM — dev-docs/2026-09-09-pijuapp-my-tasks.md's
            // browser-QA finding 8. `list-row.blade.php:423-429`'s static
            // section chip is the only place a My tasks row states its own
            // section at all, and it needs a NAME for every `sectionId` a
            // kept row carries — not just the reader's own board's, which is
            // all `sections` (above) was ever asked to hold. See
            // {@see self::completeSectionNames()}'s own docblock.
            'sectionNames',
        ],
        // ⚠️ THE MATRIX DRAWS THE LIST'S ROWS IN FOUR BOXES: the list's row facts,
        // none of its tree, groups or column plan. Never paged (not in
        // PAGED_VIEWS), so the whole open plate is in hand and `total` is real.
        'matrix' => [
            'tasks', 'assignedGroup', 'people', 'sections', 'fields', 'fieldValues',
            'colourMap', 'assignable', 'pickerSpaceId', 'repeats', 'blocked',
            'collaboratorsIncludeReader',
        ],
        'board' => [
            'tasks', 'assignedGroup', 'people', 'sections', 'byArea', 'laneOrder',
            'fields', 'fieldValues', 'colourMap', 'assignable', 'pickerSpaceId',
            'repeats', 'blocked', 'hiddenLanes',
            'cardDetailChoices', 'cardDetails', 'cardEveryone', 'canSetDefault',
        ],
        'calendar' => [
            'calendar', 'byDate', 'spanRows', 'spanChips', 'barChips',
            'agenda', 'daysAgenda',
            // ⚠️ ONLY ON AN AGENDA-LIST (`cal=schedule`) PAGE, like `overdue`
            // below: absent from the other five modes, zero bytes.
            'scheduleByDate',
            'year', 'undated', 'detailChoices', 'details', 'canSetDefault', 'everyone',
            'newTaskMinutes', 'timeBlocks', 'openRun', 'blockLogTime',
            'fields', 'assignable',
            // The Arrange panel's own stored state — always present.
            'arrange',
            // ⚠️ ONLY WHEN THE READER'S ARRANGE ASKS FOR IT — see
            // self::calendarProps()'s own note. Absent from a response is a
            // real answer ("not chosen"), not a gap.
            'overdue',
            // Not one of the controller's own 64 keys — the dictionary the
            // chips' new `assignedTo` ids resolve against; see calendarProps().
            'people',
            // ⚠️ THE PAGE-STORE PLAN'S OWN `only:` LIST — dev-docs/2026-09-26-
            // calendar-scroll-and-arrange.md §3 A, the `fetchMoreOnly`
            // precedent for a single window fetch rather than the whole
            // container. See {@see self::calendarPageOnly()}.
            'calendarPageOnly',
        ],
        'timeline' => [
            'tasks', 'assignedGroup', 'people', 'sections', 'columnOrder',
            'fields', 'fieldValues', 'colourMap', 'assignable', 'window',
            'dependencyLinks', 'subtasks', 'subtasksByParent',
            // ⚠️ timeline-ONLY, AND IT EXISTS FOR THE SAME REASON
            // `subtreeHeights` DOES: {@see self::subtaskStructures()} prunes
            // to ONE level below a kept parent, so a client counting what it
            // was shipped sees nothing under a child row. `timeline.blade.php:498`
            // counts `$subtasksByParent[$childId]` off the CONTROLLER's own
            // unpruned tree to draw the "N deeper" badge, and a browser pass
            // on 2026-09-11 found that badge simply absent from the React
            // chart — Blade drew `1`, React drew nothing, because the number
            // was never on the wire. See {@see self::subtasksDeeperFor()}.
            'subtasksDeeper',
        ],
    ];

    /**
     * Dictionaries a LATER page can introduce a NEW key into, which the
     * container must merge KEY BY KEY rather than replace — see the class
     * docblock's container contract, point 3. Every one of them is keyed by
     * an id (a person, a board, a task, a parent task), so a page-2 key
     * replacing page 1's map would leave rows already on screen pointing at
     * nothing.
     *
     * ⚠️ DICTIONARIES ONLY — THE TWO LIST-SHAPED KEYS WERE SPLIT OUT OF HERE
     * INTO {@see self::UNIONED_KEYS} AND {@see self::UNIONED_BY_ID_KEYS}, AND
     * THE SPLIT IS A CRASH FIX, NOT A TIDY-UP. `spaces` and `repeats` sat on
     * this list while the server ships each of them as a JSON LIST —
     * {@see self::completeSpaces()} ends `$out[] = $entry;` and
     * {@see self::repeatingIdsOf()} returns `array_values(...)`. A container
     * that mirrors this constant folds every entry as
     * `{...before, ...after}`, which turns `[a, b]` into `{0: a, 1: b}`, and
     * both consumers then throw on the first fetch-more — confirmed in a
     * browser, not reasoned: `/mine?view=list` answered
     * `TypeError: t.spaces.map is not a function` and `/mine?view=board`
     * answered `TypeError: n.repeats.includes is not a function`. A key whose
     * wire shape is a populated list can never be folded by this rule; the
     * guard that says so for every key on every view is
     * {@see \Tests\Tasks\MyTasksScaleTest::test_every_merged_key_ships_the_shape_its_rule_folds()}.
     *
     * ⚠️ `dependencyLinks` IS DELIBERATELY ABSENT: it is timeline's alone, and
     * timeline is never handed a window, so it never takes part in a
     * fetch-more at all. It still reaches the `only:` set through
     * {@see self::PROPS_BY_VIEW} for a VIEW SWITCH, which is a different
     * partial reload with different rules — that one replaces.
     *
     * ⚠️ `subtreeHeights` BELONGS HERE FOR THE SAME REASON `blocked` DOES,
     * ADDED dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 1. It is keyed
     * by task id, list-only, and built from the SAME union `blocked` is
     * ({@see self::listProps()}'s own `$subtreeIds`): a page-2 fetch-more
     * ships MORE kept parents and widens `subtasks`, so it can only ever ADD
     * heights, never replace the set of ids it answers for. A container that
     * REPLACED this map with page 2's own alone would zero out every
     * page-1 row's height — and list-dnd.js reads an absent height as "no
     * guard needed", so an indent button the server would refuse with a 422
     * would light up green on a row that simply scrolled off an earlier page.
     *
     * ⚠️ `sectionNames` IS THE SAME SHAPE AS `subtreeHeights` — a DICTIONARY,
     * `sectionId => name`, list-only; see {@see self::completeSectionNames()}'s
     * own docblock. (This note used to read "the same shape as `spaces`
     * above", which is exactly the sentence that made a list look like a map
     * for a whole revision: `spaces` is a LIST of catalogue entries and always
     * was.) A page-2 fetch-more can widen `tasks`/`assignedGroup` with a row
     * naming a section no page-1 row did (a different colleague's board, drawn
     * under the same `sectionId` numbering another board already used), so
     * this dictionary can only ever gain entries across a scroll, never lose
     * or replace one.
     *
     * ⚠️ `nestedSubtaskCounts` WAS IN NO LIST AT ALL, AND THAT IS A MERGE BUG
     * WEARING A `??`. It is list-only, keyed by the CHILD id, and
     * {@see self::nestedSubtaskCountsFor()} builds it from THIS page's kept
     * parents alone — so `{...before, ...after}`'s absence (a plain replace)
     * drops every page-1 branch's entry the moment page 2 lands.
     * `ListHost.tsx` reads `page.nestedSubtaskCounts?.[String(row.id)] ??
     * subCountOf(grandchildIds)` and the wire ships ONE level of children, so
     * the fallback counts nothing and the "N deeper" badge simply disappears
     * from a branch the reader had already opened — silently, behind the `??`.
     * Merged, it can only ever gain entries, exactly like `subtreeHeights`.
     *
     * ⚠️ `openSubtaskCounts` IS THE SAME SHAPE AND THE SAME REASON, FOR THE
     * TICK — dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md.
     * {@see self::openSubtaskCountsFor()} builds it from THIS page's kept
     * children alone, so a plain replace on page 2 would blank the glyph on
     * every page-1 child. Merged, it only ever gains entries, same as
     * `nestedSubtaskCounts` beside it.
     *
     * ⚠️ `subtasksDeeper` IS THE SAME MAP FOR THE TIMELINE, AND IS CLASSIFIED
     * HERE FOR SHAPE RATHER THAN FOR A LIVE MERGE. {@see self::subtasksDeeperFor()}
     * is `nestedSubtaskCountsFor()` with one integer instead of a pair, built
     * the same way from the same pruned tree; timeline is not in
     * {@see self::PAGED_VIEWS} so no fetch-more ever folds it, and naming it
     * here costs nothing (it is in no {@see self::COMMON_KEYS}, so
     * {@see self::fetchMoreOnly()} is unchanged by it) while leaving the two
     * identical maps classified identically rather than one of them by
     * accident.
     *
     * @var string[]
     */
    public const MERGED_KEYS = [
        'people', 'fieldValues', 'sectionNames',
        'subtasks', 'subtasksByParent', 'allSubtasksByParent',
        'promotedParents', 'promotedIds', 'blocked',
        'subtreeHeights', 'nestedSubtaskCounts', 'openSubtaskCounts', 'subtasksDeeper',
    ];

    /**
     * Keys a later page can introduce a NEW ELEMENT into, shipped as a JSON
     * LIST OF SCALARS — unioned, order-preserving and de-duplicated, never
     * merged key by key and never replaced.
     *
     * `repeats` is the only one today. {@see self::repeatingIdsOf()} answers
     * `array_values(array_map('intval', array_keys(...)))` — a plain list of
     * task ids, narrowed to the ids THIS page carries — so a page-2 fetch-more
     * can only ever name ids page 1 never held, and a replace would take the
     * repeat glyph off every row already on screen. It was named in
     * {@see self::MERGED_KEYS} until a browser proved the fold impossible:
     * `BoardHost.tsx` and `ListHost.tsx` both read `page.repeats.includes(row.id)`,
     * and `{...[3], ...[7]}` is `{0: 7}`, which has no `includes`.
     *
     * @var string[]
     */
    public const UNIONED_KEYS = ['repeats'];

    /**
     * Keys a later page can introduce a NEW ELEMENT into, shipped as a JSON
     * LIST OF RECORDS each carrying its own `id` — unioned BY `id`, first
     * occurrence wins, order preserved.
     *
     * `spaces` is the only one today, and it is the key the whole fetch-more
     * `only:` contract was rebuilt around: it lives in
     * {@see self::COMMON_KEYS} and in no {@see self::PROPS_BY_VIEW} list, so
     * the hand-written `only:` set in the old contract never asked for it at
     * all and a page-2 row whose HOME board is one the reader is not a member
     * of — the {@see \App\Models\Task::visibleTo()} case
     * {@see self::completeSpaces()} exists for — carried a `spaceId` resolving
     * to nothing. {@see self::fetchMoreOnly()} derives the set from these
     * lists instead, and
     * {@see \Tests\Tasks\MyTasksScaleTest::test_the_fetch_more_only_set_covers_every_key_the_contract_merges()}
     * asserts it against a REAL response's own keys rather than against any
     * constant, so a key added later is caught the same way.
     *
     * ⚠️ IT IS A LIST, NOT A MAP, AND THE DIFFERENCE IS A CRASH.
     * {@see self::completeSpaces()} builds its catalogue with `$out[] = $entry`
     * — `[{id, name, tenant_id, personal?}, ...]` — and `ListHost.tsx`
     * (`page.spaces.map(...)`) / `TimelineHost.tsx` (`page.spaces.find(...)`)
     * read it as one. Folded as a dictionary it becomes `{0: …, 1: …}` and
     * `.map` is not a function, which is what `/mine?view=list` answered in a
     * browser on the first fetch-more that ever ran.
     *
     * ⚠️ FIRST OCCURRENCE WINS, matching {@see self::completeSpaces()}'s own
     * `$known` guard: the catalogue never states a board twice, and a reader
     * already looking at a board's name must not watch it change under them
     * because a later page re-stated it.
     *
     * @var string[]
     */
    public const UNIONED_BY_ID_KEYS = ['spaces'];

    /**
     * Ordered structures the container APPENDS to what it already holds — an
     * `Inertia::merge()` prop each, the exact tool
     * `ActivityController::index()` already uses for `bundles`.
     *
     * `tasks` is the flat list; `assignedGroup` appends its own `tasks` and
     * replaces its `label`; `byArea` is merged LANE BY LANE (a page-2 lane
     * the reader has not seen yet is a new key), appending each lane's `ids`
     * and replacing its `total`.
     *
     * ⚠️ AND THAT REPLACE IS ONLY HONEST BECAUSE A PAGED LANE'S `total` IS
     * NULL — corrected, and it is why {@see \App\Services\Mine\MineArea} now
     * takes a `$whole` flag. While `total` meant "this page's share of the
     * lane", the documented merge turned page 1's `{ids: 10, total: 10}` and
     * page 2's `{ids: 5, total: 5}` into `{ids: 15, total: 5}` — a heading
     * printing 5 over 15 rows on screen, the exact "a section's own count
     * lies" failure `total` was added to refuse. Every page of a sequence
     * carries `total: null` now, so replacing it accumulates nothing and
     * claims nothing; a lane states a number only on a response that held the
     * whole matching set, where there are no later pages to merge.
     *
     * ⚠️ `listGroups` IS `byArea`'s SAME MERGE, OVER A LIST INSTEAD OF A MAP
     * — {@see self::listGroups()}'s own docblock states why the key is a
     * list at all. A container cannot `array_merge()` two pages of it
     * blindly the way it can `tasks`: the SAME heading legitimately reappears
     * on every page ("Overdue" is drawn on page 1 and page 2 both), where a
     * `tasks` row never repeats once paged past. So the merge here is BY
     * `id`, exactly `byArea`'s by-map-key merge restated over an array: a
     * page-2 entry whose `id` matches one already on screen gets its `ids`
     * appended and its `total` replaced (null on every page but the one that
     * held the whole matching set — the identical reason given above, and
     * the identical test, {@see self::wholeSetInHand()}); an `id` not seen
     * before is a NEW entry, INSERTED AT ITS CANONICAL POSITION — see the
     * next paragraph. Section grouping never produces that last case — every
     * entry there comes from `$data['sections']`, itself a plain
     * (non-appended, non-merged) prop replaced whole on every page — but a
     * derived grouping can: a page-2 row can fall into a bucket no page-1 row
     * ever reached.
     *
     * ⚠️ AND "APPENDED AT THE END" IS WHAT THIS SAID, AND IT WAS WRONG —
     * CORRECTED, see {@see self::canonicalOrderFor()} for the whole account.
     * {@see TaskGrouping::inOrder()} emits only the NON-EMPTY buckets of a
     * fixed reading order, so `?group=priority&sort=label` over 600 rows drew
     * page 1's headings as `[High, Medium, Low, No priority]` and then page
     * 2's first urgent task UNDER "No priority". Every derived entry now
     * carries `order` (and, for the appended nameless/unanswered sentinel,
     * `orderLast: true`), and the rule is: an entry already on screen NEVER
     * moves, an entry a later page introduces is inserted at the first
     * position whose `order` sorts after it, and an entry with no `order` at
     * all — which is every SECTION entry, whose order is the reader's own
     * arrangement — is appended, exactly as before.
     *
     * ⚠️ `laneOrder` IS TWO DIFFERENT BUILDS NOW, ONE PER GROUPING ARM,
     * MERGED THE SAME WAY `listGroups` IS BUT WITH NOTHING TO SUB-MERGE —
     * added dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 3, the fix for
     * a real defect, and REVISED within the same stage once
     * `array_keys($lanes)` alone turned out not to be the whole answer
     * ({@see self::laneOrder()}'s own docblock and `boardProps()`'s own
     * comment on the key carry the full account; this paragraph states only
     * what a container needs for the MERGE, which is the same regardless of
     * which arm built the page). Under a DERIVED grouping `laneOrder` really
     * is `byArea`'s own order — `array_keys($lanes)`, cast to string. Under
     * SECTION grouping it is not, and never reads `byArea` at all: it is
     * `''` followed by every row of `data['sections']`, in that prop's own
     * order, WHETHER OR NOT `byArea` built a lane for it — a section holding
     * no card has no key in `byArea` and still belongs on `laneOrder`,
     * because `board.blade.php` draws every section column unconditionally.
     *
     * `byArea` is a MAP and `Object.keys()` of one is not safe to trust in a
     * browser either way: JavaScript enumerates integer-like own keys first,
     * in ascending numeric order, ahead of every other string key in
     * insertion order — whatever order the object was actually built in.
     * Whichever arm built it, `laneOrder` ships as its own plain list of
     * STRINGS — every element, both arms, always — precisely so a container
     * never has to enumerate `byArea` itself, or know which arm produced the
     * list it is holding, or reconcile one arm's typing against the other's.
     *
     * The merge is APPEND, not MERGE_KEYS' per-key dictionary walk, because a
     * lane KEY carries no `ids`/`total` of its own to fold — it is a bare
     * string, the same shape `tasks` already carries here — but it is not a
     * blind `array_merge()` like `tasks` either: the SAME lane key
     * legitimately reappears on page 2 (a derived bucket, like a heading,
     * keeps collecting rows across a scroll), so the rule is UNION,
     * ORDER-PRESERVING, DE-DUPLICATED — keep page 1's order in full, then
     * append only the keys page 2 introduces that page 1 never had, in the
     * order page 2 introduces them. That de-dup is itself an equality check
     * between what page 1 already holds and what page 2 introduces, which is
     * the other reason the STRING cast is not optional, on either arm:
     * `boardProps()`'s own comment on this key measures what a type
     * disagreement against a lane key actually costs on the wire
     * (`laneOrder[i] === hideKey` against `hiddenLanes`, failing silently for
     * every numeric-looking lane).
     *
     * ⚠️ AND WHERE A NEW KEY GOES IS `byArea`'s OWN LANE TO SAY, NOT THIS
     * LIST'S — the same correction the paragraph above makes for
     * `listGroups`, and the reason this key needs no `order` of its own. A
     * lane key is a bare string with nowhere to hang one, so a container
     * placing a key page 1 never had reads the MERGED `byArea`'s own
     * `lane.order`/`lane.orderLast` ({@see self::canonicalOrderFor()}) for
     * it — which is why `byArea` is folded before `laneOrder` and not after.
     * Under SECTION grouping no lane carries an `order` and the union is the
     * plain append it always was, which is correct there twice over: the
     * order is the reader's own, and this arm is read off `sections`, a prop
     * replaced whole on every page, so page 2 never introduces a key at all.
     *
     * That is what lets a page-2 row fall into a bucket no page-1 row ever
     * reached — a DERIVED grouping can, because its arm is
     * `array_keys($lanes)` and a later page can bucket a row no earlier page
     * saw, exactly the case `listGroups` above names. SECTION grouping
     * cannot: its arm is read off `sections`, which — the same fact the
     * paragraph above relies on — is REPLACED WHOLE on every page, never
     * paginated, so page 2's section arm is never anything but page 1's own,
     * and the union costs nothing there.
     *
     * @var string[]
     */
    public const APPENDED_KEYS = ['tasks', 'assignedGroup', 'byArea', 'listGroups', 'laneOrder'];

    /**
     * The page's own facts, always REPLACED with the newest response's values
     * and never accumulated.
     *
     * @var string[]
     */
    public const REPLACED_KEYS = [
        'cursor', 'hasMore', 'truncated', 'total', 'ownSummary', 'assignedSummary',
        // ⚠️ `ceiling` IS ONE OF THESE NOW, AND IT WAS NOT. It used to be
        // {@see self::PAGE_SIZE} on every response — a constant a container
        // could safely keep from page 1 — and it is the WINDOW's own size,
        // which the LAST page of a sequence does not share: that one is
        // clamped onto {@see self::DISPLAY_CAP} by
        // {@see MyTaskQuery::bounded()}. A container holding page 1's number
        // would describe the final page as bigger than it is. `displayCap`
        // travels beside it because the two are read together.
        'ceiling', 'displayCap',
    ];

    /**
     * The four calendar structures a window that draws no grid (`day`/`days`/`schedule`) does not
     * carry — {@see self::calendarProps()} drops them from `$payload` and
     * {@see self::fetchMoreOnly()} drops them from the `only:` list, off this
     * one list so the two can never disagree.
     *
     * They cost 64 kB on `days&span=14` (`byDate` 32,655 + `barChips` 17,492
     * + `spanRows` 10,740 + `spanChips` 3,143) for four objects nothing on
     * an agenda ever opens: `CalendarHost.tsx` is their only reader, and
     * `Mine.tsx` renders it for `year|month|week` only (the Agenda list reads
     * `scheduleByDate` instead).
     *
     * ⚠️ THEY ARE STILL LISTED IN {@see self::PROPS_BY_VIEW}['calendar'] —
     * that list is the view's ALLOW-LIST (`array_intersect_key()` in
     * {@see self::forView()}), not a promise every key is on every response.
     * This is the subtraction.
     *
     * @var string[]
     */
    public const GRID_ONLY_KEYS = ['byDate', 'spanRows', 'spanChips', 'barChips'];

    /**
     * Is this response's calendar window one the AGENDA draws — `day` or
     * `days` — rather than a grid?
     *
     * ⚠️ ONE PREDICATE, TWO CALLERS. {@see self::calendarProps()} decides
     * what to drop from the payload with it and {@see self::fetchMoreOnly()}
     * decides what to drop from the `only:` list with it; written twice they
     * would be free to drift, and the symptom of the drift is a container
     * asking for a key the response is never going to send.
     *
     * Anything that is not a {@see CalendarWindow} answers `false`: the three
     * non-calendar views carry no window at all, and "no window stated" must
     * mean "assume the full list", never "assume the agenda".
     *
     * @param mixed $calendarWindow Typically `$data['calendar'] ?? null`.
     */
    public static function isClockWindow(mixed $calendarWindow): bool
    {
        return $calendarWindow instanceof CalendarWindow
            && ($calendarWindow->isDay() || $calendarWindow->isDays());
    }

    /**
     * Does this window draw without the grid's four structures — a clock, or
     * the Agenda list? One predicate for the three places that drop them.
     *
     * @param mixed $calendarWindow Typically `$data['calendar'] ?? null`.
     */
    private static function omitsGrid(mixed $calendarWindow): bool
    {
        return self::isClockWindow($calendarWindow)
            || ($calendarWindow instanceof CalendarWindow && $calendarWindow->isSchedule());
    }

    /**
     * `scheduleByDate` belongs to a schedule window alone. With no window
     * stated the list stays whole (see {@see self::fetchMoreOnly()}).
     *
     * @param string[] $props
     * @return string[]
     */
    private static function withoutForeignSchedule(array $props, mixed $calendarWindow): array
    {
        return $calendarWindow instanceof CalendarWindow && !$calendarWindow->isSchedule()
            ? array_values(array_diff($props, ['scheduleByDate']))
            : $props;
    }

    /**
     * The `only:` list a fetch-more asks for — the class docblock's container
     * contract, point 2, as a method rather than as a sentence a container
     * would have to retype.
     *
     * Every key here is one this response can carry: the view's own props,
     * plus any key from the three merge lists ({@see self::MERGED_KEYS},
     * {@see self::UNIONED_KEYS}, {@see self::UNIONED_BY_ID_KEYS}) that rides
     * in {@see self::COMMON_KEYS} instead (`spaces`, today), plus
     * {@see self::REPLACED_KEYS}. It is shipped ON the response as
     * `fetchMoreOnly` so the container reads it off the page it already holds
     * rather than re-deriving {@see self::PROPS_BY_VIEW} in TypeScript, where
     * the two would drift.
     *
     * ⚠️ AND THAT SENTENCE IS ONLY TRUE IF THE WINDOW IS PASSED — fix review
     * R5. {@see self::calendarProps()} omits {@see self::GRID_ONLY_KEYS}
     * entirely on `day`/`days`, so the list this method used to answer for
     * `calendar` named four keys those two responses never carry, and
     * `useMineCalendarShell.ts:67-74` hands it straight to
     * `router.visit({only})`. Costless today (Inertia ships what exists) and
     * false in writing, which is how a contract stops being read. Hand this
     * the response's own `$data['calendar']` and the answer is the list that
     * response actually carries; with no window it stays the view's FULL
     * list — every key the view MAY carry — which is the right answer for
     * the three views that have no window at all and the conservative one
     * for a caller that has not got it to hand.
     *
     * @param string $view One of self::VIEWS.
     * @param mixed $calendarWindow The response's own `$data['calendar']`,
     *        where there is one. Anything that is not a
     *        {@see CalendarWindow} — including `null` — means "no window
     *        stated"; see {@see self::isClockWindow()}.
     * @return string[]
     */
    public static function fetchMoreOnly(string $view, mixed $calendarWindow = null): array
    {
        $props = self::PROPS_BY_VIEW[$view] ?? [];

        // The four {@see self::calendarProps()} drops on a clock window. Same
        // constant, same predicate, so the two cannot answer differently.
        if (self::omitsGrid($calendarWindow)) {
            $props = array_values(array_diff($props, self::GRID_ONLY_KEYS));
        }

        $props = self::withoutForeignSchedule($props, $calendarWindow);

        // ⚠️ INTERSECTED WITH WHAT THIS VIEW ACTUALLY SHIPS, not unioned with
        // every dictionary that exists: `fieldValues` is absent from
        // calendar's own allow-list, and asking for a prop the response never
        // sends is an `only:` entry that quietly means nothing.
        //
        // ⚠️ ALL THREE MERGE LISTS, NOT JUST {@see self::MERGED_KEYS} — that
        // constant used to hold the list-shaped keys too, so reading it alone
        // was enough. {@see self::UNIONED_BY_ID_KEYS}' `spaces` is the one
        // that rides in COMMON_KEYS, and dropping it from this set is the
        // exact defect
        // {@see \Tests\Tasks\MyTasksScaleTest::test_the_fetch_more_only_set_covers_every_key_the_contract_merges()}
        // exists to catch: a page-2 row on a board the reader is not a member
        // of would carry a `spaceId` resolving to nothing. Splitting the
        // constant must never narrow the RE-SENT set — only the MERGE RULE.
        $common = array_values(array_intersect(
            [...self::MERGED_KEYS, ...self::UNIONED_KEYS, ...self::UNIONED_BY_ID_KEYS],
            self::COMMON_KEYS
        ));

        $only = [...$props, ...$common, ...self::REPLACED_KEYS];

        // ⚠️ CALENDAR ONLY, PLAN B1 — dev-docs/2026-09-26-calendar-scroll-and-
        // arrange.md §3 A/B1. `redraw()`'s partial visit is still today's ONE
        // request against the visible page's own URL, but the page store
        // reads chrome off the STORE's visible page, never `page.props` (which
        // holds whatever page first painted) — so that one request must carry
        // `calendarChrome`/`truncatedNote` too, or the nav row, the mode
        // picker's hrefs and the truncated note go stale the moment the reader
        // scrolls past the page that first drew them. Neither key may ever
        // enter {@see self::COMMON_KEYS}/{@see self::PROPS_BY_VIEW} themselves
        // — {@see \App\Services\Mine\MineScreen}'s own docblock is explicit
        // that its chrome is unchanged by a fetch-more on every OTHER view,
        // and `board`/`timeline`'s own chrome keys are deliberately left off
        // this list.
        if ($view === 'calendar') {
            $only[] = 'calendarChrome';
            $only[] = 'truncatedNote';
        }

        return array_values(array_unique($only));
    }

    /**
     * The single-window page store's own `only:` list — dev-docs/2026-09-26-
     * calendar-scroll-and-arrange.md §3 A: `useCalendarPages({ step })` fetches
     * one neighbouring window at a time (`calendarChrome.nav.next|previous.href`),
     * never the whole container {@see self::fetchMoreOnly()} answers for, so it
     * needs its own, narrower `only:` list rather than that one's.
     *
     * ⚠️ NARROWER THAN {@see self::fetchMoreOnly()}'S CALENDAR ANSWER, ON
     * PURPOSE — `undated`, `details`, `fields`, `assignable` and `arrange`
     * never change per window (the whole set of undated tasks, the reader's
     * detail preference, the board's field definitions and the Arrange
     * panel's own stored state are the SAME whichever month is on screen), so
     * a page fetch that asked for them would re-send bytes nothing about a
     * window fetch could ever change. Otherwise the view's whole grid-key
     * list: `calendar` (the window itself), the four
     * {@see self::GRID_ONLY_KEYS} (dropped on a clock window, the same
     * predicate {@see self::fetchMoreOnly()} uses), `agenda`/`daysAgenda`/
     * `year`, and the remaining calendar-only keys `detailChoices`/
     * `canSetDefault`/`everyone`/`newTaskMinutes`/`timeBlocks`/`openRun`/
     * `blockLogTime` (kept in, unlike the five excluded above, because
     * nothing here has measured any of them as window-invariant), plus
     * `calendarChrome`/`truncatedNote` (B1) and the one dictionary a chip's
     * own `assignedTo` resolves against, `people`.
     *
     * ⚠️ `overdue` STAYS IN, THE ONE CHANGE FROM THE ORIGINAL PLAN — since
     * plan step 4, {@see self::calendarProps()}'s own overdue list excludes
     * whatever task the CURRENT window already draws as a chip (§7 O: "an
     * overdue task already on screen is not listed again"), so the overdue
     * list is no longer window-independent — a page for October must carry
     * its own, distinct from September's. Still absent from the wire itself
     * (this method only ever NAMES it) on a response whose reader never
     * ticked Overdue — the identical "not chosen" answer
     * {@see self::calendarProps()}'s own `array_key_exists` guard gives.
     *
     * ⚠️ `spaces` IN, `labels` NOT — on the calendar `spaces` is built per
     * window from the tasks that window seats (`completeSpaces()`: a task
     * whose home board is not in the reader's own visible list), so a page
     * carries its own and the client unions it by id. `labels` is
     * COMMON_KEYS' full, org-wide vocabulary
     * (`MyTasksController`'s own `Label::usableOn(Space::visibleTo(...))`),
     * already complete on the FIRST response. A page fetch is not itself part of the
     * container contract {@see self::fetchMoreOnly()} answers for, so it does
     * not inherit that method's REPLACED_KEYS/MERGED_KEYS union — a page is
     * seated and shipped whole, never merged onto a running total the way
     * `list`/`board`'s fetch-more is.
     *
     * @param mixed $calendarWindow Typically `$data['calendar'] ?? null` —
     *        see {@see self::isClockWindow()}.
     * @return string[]
     */
    public static function calendarPageOnly(mixed $calendarWindow = null): array
    {
        // The five keys the plan names as never varying by window.
        $excluded = ['undated', 'details', 'fields', 'assignable', 'arrange'];

        $only = array_values(array_diff(self::PROPS_BY_VIEW['calendar'], $excluded, ['calendarPageOnly']));

        if (self::omitsGrid($calendarWindow)) {
            $only = array_values(array_diff($only, self::GRID_ONLY_KEYS));
        }

        $only = self::withoutForeignSchedule($only, $calendarWindow);

        $only[] = 'calendarChrome';
        $only[] = 'truncatedNote';
        $only[] = 'spaces';

        return array_values(array_unique($only));
    }

    /**
     * The per-view payload a future Inertia container's `only: [...]` partial
     * reload would ask for when a reader switches to `$view`.
     *
     * @param string $view One of self::VIEWS.
     * @param array<string, mixed> $data Exactly `$view->getData()` off a REAL
     *        `GET /mine?view=$view` response — see the class docblock for why
     *        the view and the data must agree. ⚠️ ON `list`/`board` IT IS
     *        ALREADY ONE PAGE: the container fetched it with the `$window`
     *        below, so `tasks`/`assignedGroup.tasks` hold what SQL cut and
     *        this method neither slices nor re-orders them — EXCEPT for the
     *        two orders SQL cannot express, where what the container was
     *        handed is a capped candidate set rather than a page and
     *        {@see self::pagedOwnAssigned()} cuts it here.
     * @param int $adminId The reader — needed only to tell "this reader's own
     *        personal board" apart from any other, the same fact
     *        {@see \App\Models\Space::contextLabel()} exists for.
     * @param MyTaskWindow|null $window The window that PRODUCED `$data` —
     *        {@see MyTaskWindow::nextCursor()} and
     *        {@see MyTaskWindow::hasMore()} are reported verbatim and nothing
     *        here recomputes either. Null means the whole set was fetched,
     *        which is what `calendar`/`timeline` do (their "more" is a date
     *        window, not a page) and what a `list`/`board` caller measuring
     *        the unbounded Blade payload does.
     * @return array<string, mixed>
     */
    public function forView(string $view, array $data, int $adminId, ?MyTaskWindow $window = null): array
    {
        // ⚠️ COMPUTED ONCE, HANDED TO EVERY BRANCH — `tasks`, `byArea` and
        // calendar's own chips must never disagree about which task ids a
        // response carries.
        //
        // ⚠️ AND ON `list`/`board` IT IS SIMPLY WHAT THE CONTROLLER BUILT.
        // There is no arm-first packing, no cursor to relocate and no slice:
        // MyTaskQuery::tasks() already returned ONE ordered page across both
        // arms, and MyTasksController split it into the two by membership on
        // the reader's own board, exactly as Blade draws it. See the class
        // docblock for the four defects that lived in the code this replaces.
        [$own, $assigned, $relevant] = in_array($view, ['list', 'board', 'matrix'], true)
            ? $this->pagedOwnAssigned($data, $window)
            : $this->windowedOwnAssigned($data, $view);

        // ⚠️ THE PINNED BAND IS THE LIST'S ALONE, and it is not the plate: a pin
        // can sit on a colleague's card, so these rows are read by id, not
        // out of $own/$assigned. {@see MyTaskQuery::pinned()}. It obeys the
        // list's search and filters, and is not drawn on `pinned=only` (the
        // list IS the pins) or `held=only` (a held task is never pinned).
        $filters = $data['filters'] ?? null;
        $pinned = $view === 'list' && !($filters?->pinned || $filters?->held) ? $this->pinnedTasks($data, $adminId) : [];

        $common = $this->commonProps($data, $view, $own, $assigned, $window, $relevant, $pinned, $adminId);

        $specific = match ($view) {
            'list', 'matrix' => $this->listProps($data, $adminId, $own, $assigned, self::wholeSetInHand($window), $pinned),
            'board' => $this->boardProps($data, $adminId, $own, $assigned, self::wholeSetInHand($window)),
            'calendar' => $this->calendarProps($data, $adminId, $own, $assigned),
            'timeline' => $this->timelineProps($data, $adminId, $own, $assigned),
            default => [],
        };

        $allowed = self::PROPS_BY_VIEW[$view] ?? [];
        $specific = array_intersect_key($specific, array_flip($allowed));

        return array_merge($common, $specific);
    }

    /**
     * Whether this response was built from the WHOLE matching set, which is
     * the one test every `total` on this wire is decided by.
     *
     * ⚠️ **`total` MEANS ONE THING, EVERYWHERE, AND IT USED NOT TO.** The
     * page-level `total`, each arm's summary `total` and every
     * {@see MineArea} lane's `total` all answer the same question — "how many
     * rows exist here", not "how many did this response carry", which is what
     * `count`/`ids` are for. A count that silently means the second while
     * being named the first is the "a section's own count lies" failure
     * `MineArea` was written to refuse, and the merge rule made it concrete:
     * `byArea` is an appended key, so page 1's lane `{ids: 10, total: 10}`
     * merged with page 2's `{ids: 5, total: 5}` gave `{ids: 15, total: 5}` —
     * a heading printing 5 over 15 visible rows. It is null on a page now, and
     * an integer only where the number is real.
     *
     * TRUE in two cases, both of them "nothing was left behind in the
     * database":
     *
     *   - no window at all — `calendar`/`timeline`, whose "more" is a date
     *     window rather than a page, and any caller measuring the unbounded
     *     Blade payload;
     *   - a FIRST page (the window carried no cursor) that the database had
     *     nothing past. That covers the ordinary reader, whose whole workload
     *     is one page, AND the two PHP-sorted orders, whose candidate set came
     *     back under {@see self::DISPLAY_CAP} — this class may have cut that
     *     set to one page afterwards, but the counts it was cut FROM are the
     *     real ones and are worth stating.
     *
     * ⚠️ THE CURSOR IS HALF THE TEST AND NOT DECORATION. `hasMore` false on
     * page 3 of 3 means only that page 3 was the last one; the lane's size
     * across all three is a number this response never saw. Only a first page
     * with nothing past it holds the whole set.
     *
     * FALSE otherwise, where the true size is a `COUNT` nobody ran and
     * `hasMore`/`cursor` are what "N of many" is composed from instead.
     *
     * @param MyTaskWindow|null $window
     * @return bool
     */
    private static function wholeSetInHand(?MyTaskWindow $window): bool
    {
        return $window === null || (!$window->hasMore() && $window->cursor === null);
    }

    /**
     * list/board's own kept set — the page SQL already cut, or, for the two
     * orders SQL cannot cut, the page this method cuts.
     *
     * ⚠️ **THIS IS THE HALF `capped()`'s DELETION LOST, AND IT WAS A
     * REGRESSION WITH A NUMBER.** Before pagination this class bounded
     * `list`/`board` in memory at the ceiling FOR EVERY ORDER. That method
     * went when {@see MyTaskQuery::bounded()} started cutting the page in SQL
     * — correct for the ten orders {@see MyTaskQuery::sqlOrderable()} admits,
     * and wrong for the other two, where the query's `LIMIT` is
     * {@see self::DISPLAY_CAP} and not the window's size (`MyTaskQuery`'s own
     * `$take = $sortedInSql ? $window->size() : MineWire::DISPLAY_CAP`).
     * Measured: 900 own tasks, `?sort=label`, a 258-row window — **900 rows
     * and 177,541 bytes on one response**, over the 163 kB budget with a
     * minimal `$data` carrying no `translations`, `labels`, `fields` or
     * `subtasks`, and ~1.4 MB of `tasks` alone at the cap. The response denied
     * it too: `ceiling: 258`, `hasMore: false`, `cursor: null`. A response
     * never exceeds its window's size now, whatever the order, and
     * {@see self::commonProps()} states which of the two things happened.
     *
     * ⚠️ **AND THE CUT IS TAKEN IN THE READER'S ORDER ACROSS BOTH ARMS, not
     * one arm before the other.** Seating every own row before any assigned
     * one is §2.4's fourth pager defect — "assigned to me was empty until the
     * own arm was exhausted, which Blade never does" — and with 900 own tasks
     * it would be exactly that again. The controller sorted the merged set
     * BEFORE splitting it (`MyTasksController:389` then `:427-428`), so each
     * arm is a subsequence of one order and re-sorting their concatenation
     * with the SAME {@see TaskSort} reproduces it: the first `size()` of that
     * is the page, split back by which arm each row came from. Same shape as
     * {@see self::boardLanes()}, which re-sorts after its own merge for the
     * same reason and reads the same two field maps.
     *
     * ⚠️ **AND NOTHING IS CUT WHEN SQL ALREADY CUT IT.** With
     * {@see MyTaskWindow::sortedInSql()} true, `$data` IS the page — cutting
     * again could only drop rows the reader asked for — and with no window at
     * all the caller is measuring the unbounded Blade payload, which is what
     * the two `markTestIncomplete()` cases in
     * {@see \Tests\Tasks\MyTasksScaleTest} report.
     *
     * @param array<string, mixed> $data
     * @param MyTaskWindow|null $window
     * @return array{0: array<int, Task>, 1: array<int, Task>, 2: int|null}
     *         kept own, kept assigned, and — only when this method did the
     *         cutting — how many rows it was handed, which is the candidate
     *         count `hasMore` answers against.
     */
    private function pagedOwnAssigned(array $data, ?MyTaskWindow $window): array
    {
        $own = $this->asList($data['tasks'] ?? []);
        $assigned = $this->asList($data['assignedGroup']['tasks'] ?? []);

        if ($window === null || $window->sortedInSql()) {
            return [$own, $assigned, null];
        }

        $candidates = count($own) + count($assigned);
        $limit = $window->size();

        if ($candidates <= $limit) {
            return [$own, $assigned, $candidates];
        }

        // ⚠️ NO `TaskSort` MEANS OWN-ARM-FIRST, AND ONLY THEN. `$data` off a
        // real request always carries one (`MyTasksController:309` builds it
        // before anything else reads `?sort=`), so this is the shape a
        // hand-built `$data` in a test takes — where seating the own arm first
        // is the page's long-standing weighting and not a silent reordering of
        // an order somebody asked for.
        $sort = $data['sort'] ?? null;
        $merged = array_merge($own, $assigned);

        if ($sort instanceof TaskSort) {
            $merged = $sort->sort(
                new Collection($merged),
                $data['fieldValues'] ?? [],
                $this->fieldTypesFrom($data)
            )->values()->all();
        }

        $keep = [];

        foreach (array_slice($merged, 0, $limit) as $task) {
            $keep[(int) $task->id] = true;
        }

        $kept = static fn (array $tasks): array => array_values(array_filter(
            $tasks,
            static fn (Task $task): bool => isset($keep[(int) $task->id])
        ));

        return [$kept($own), $kept($assigned), $candidates];
    }

    /**
     * `field.<id>` order and grouping both need a definition's TYPE, or "10"
     * files before "9" — board.blade.php:102-105's own map, read the same way
     * in the two places this class needs it.
     *
     * @param array<string, mixed> $data
     * @return array<int, string>
     */
    private function fieldTypesFrom(array $data): array
    {
        $types = [];

        foreach (($data['fields'] ?? []) as $definition) {
            $types[(int) $definition->id] = (string) $definition->type;
        }

        return $types;
    }

    /**
     * calendar/timeline's own kept set — chosen by what the view actually
     * DRAWS IN THE WINDOW IT IS DRAWING, never by the reader's `?sort=`
     * order. Fixes dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2's own open
     * defect: "the cut is taken in the LIST's sort order for every view, so
     * with `?sort=title` the calendar keeps the alphabetically first N and a
     * whole month can look empty while its work sits in the dropped tail;
     * with `?sort=due` the dropped tail is always the future, so paging
     * forward empties it."
     *
     * ⚠️ REVISED — §2.4: THE FIRST FIX DID NOT HOLD, AND `undated` IS WHY.
     * The calendar branch used to FILTER to
     * `calendarChipTaskIds()`'s set (now {@see self::calendarRelevance()},
     * which returns the two tiers separately), which counted every UNDATED
     * task as relevant to every window (it is — the `undated` bucket draws on
     * every window) and then let the survivors compete for the same
     * {@see self::PAGE_SIZE} seats in the reader's `?sort=` order. Executed:
     * 300 undated tasks titled `Aaa…`, 20 tasks due in the displayed month
     * titled `Zzz…`, `?view=calendar&cal=month&month=…&sort=title` — and the
     * September grid shipped ZERO chips, all 258 seats taken by the undated
     * pile. The timeline branch never had it, because it already tiered by
     * relevance instead of filtering. Both branches tier now:
     *
     *   **RELEVANCE BEATS ARM; ARM BREAKS THE TIE.** Every row that draws in
     *   the window this response is showing is seated first — own arm before
     *   assigned, the page's long-standing weighting — and only then do the
     *   rows that draw SOMEWHERE ELSE on the same response (calendar's
     *   `undated` bucket; timeline's own "no due date" block) take whatever
     *   seats are left. Nothing that has a place to be drawn is excluded
     *   outright: emptying a bucket the page promises to draw is the
     *   regression the first fix's `array_filter` would have introduced for
     *   `undated` had it not (wrongly) called it relevant to everything.
     *
     * ⚠️ AND A DATED ROW OUTSIDE THE WINDOW IS DROPPED, not merely
     * de-prioritised — on calendar alone. It has no chip anywhere on this
     * response: `CalendarSpans::plan()` clips its bars to the grid, and
     * `undated` is by definition the rows with no due date at all. Seating
     * one would spend a seat on something with nothing to draw.
     *
     * ⚠️ NO CURSOR, EVER — NEITHER VIEW IS EVER HANDED A {@see MyTaskWindow}.
     * A calendar's "more" is a DIFFERENT date window (a fresh request
     * carrying its own `?month=`/`?week=`/`?day=`, resolved by
     * `CalendarWindow::from()` — not a continuation of this one), and a
     * timeline's window already spans every DATED task by construction
     * ({@see \App\Services\TimelineWindow::from()} is fed the FULL,
     * unbounded `$tasks` — MyTasksController.php:1046-1058 — so there is no
     * "more" beyond its own edges for a cursor to reach). Both therefore stay
     * single-response: {@see self::PAGE_SIZE} is the WHOLE of their ceiling.
     * {@see self::DISPLAY_CAP} never applies to either: there is no second
     * page of a window to reach it on.
     *
     * @param array<string, mixed> $data
     * @param string $view 'calendar' or 'timeline'.
     * @return array{0: array<int, Task>, 1: array<int, Task>, 2: int} kept
     *         own, kept assigned, and the number of rows that HAD something
     *         to draw on this response — the candidate count `truncated`
     *         answers against.
     */
    private function windowedOwnAssigned(array $data, string $view): array
    {
        $ownAll = $this->asList($data['tasks'] ?? []);
        $assignedAll = $this->asList($data['assignedGroup']['tasks'] ?? []);

        if ($view === 'calendar') {
            [$inWindow, $undated] = $this->calendarRelevance($data);

            $draws = static fn (Task $task): bool => isset($inWindow[(int) $task->id])
                || isset($undated[(int) $task->id]);
            $inTheWindow = static fn (Task $task): bool => isset($inWindow[(int) $task->id]);
        } else {
            // ⚠️ NOTHING IS EXCLUDED — timeline draws BOTH a dated task (a
            // bar, somewhere in the window `TimelineWindow::from()` already
            // spans) AND an undated one (timeline.blade.php's own "no due
            // date" bucket, `$undated` — see that partial's
            // `data-undated-block`).
            $draws = static fn (Task $task): bool => true;
            $inTheWindow = static fn (Task $task): bool => $task->due_date !== null
                || $task->start_date !== null;
        }

        return $this->seatByRelevance($ownAll, $assignedAll, $draws, $inTheWindow, self::PAGE_SIZE);
    }

    /**
     * $limit seats, filled in four passes: the rows that draw IN THE WINDOW
     * from the own arm, then from the assigned arm, then the rows that draw
     * elsewhere on the same response from each arm in turn. Rows `$draws`
     * rejects get no seat at all.
     *
     * ⚠️ FOUR PASSES RATHER THAN TWO, AND THAT IS THE POINT. Seating one
     * whole arm before the other is what let "assigned to me" come back empty
     * until the own arm was exhausted (§2.4's fourth pager defect, on the
     * views that still cut in memory); seating by RELEVANCE first means a
     * colleague's card due this month outranks the reader's own undated pile,
     * which is what a reader looking at that month asked for. Within a tier
     * the own arm still goes first — the page's own weighting, unchanged.
     *
     * @param array<int, Task> $ownAll
     * @param array<int, Task> $assignedAll
     * @param callable(Task): bool $draws Whether the row has anything to draw
     *        on this response at all.
     * @param callable(Task): bool $inWindow Whether what it draws is in the
     *        window this response is showing.
     * @param int $limit
     * @return array{0: array<int, Task>, 1: array<int, Task>, 2: int}
     */
    private function seatByRelevance(
        array $ownAll,
        array $assignedAll,
        callable $draws,
        callable $inWindow,
        int $limit
    ): array {
        $tiers = ['own' => [[], []], 'assigned' => [[], []]];
        $candidates = 0;

        foreach (['own' => $ownAll, 'assigned' => $assignedAll] as $arm => $tasks) {
            foreach ($tasks as $task) {
                if (!$draws($task)) {
                    continue;
                }

                // The seat number is the row's place in the READER'S OWN
                // order, carried through the tiering so the last step can put
                // it back. See the note below the seating loop.
                $tiers[$arm][$inWindow($task) ? 0 : 1][] = [$candidates++, $task];
            }
        }

        $seated = ['own' => [], 'assigned' => []];
        $left = $limit;

        // ⚠️ THE ORDER OF THESE FOUR IS THE RULE — see this method's docblock.
        foreach ([['own', 0], ['assigned', 0], ['own', 1], ['assigned', 1]] as [$arm, $tier]) {
            if ($left <= 0) {
                break;
            }

            $take = array_slice($tiers[$arm][$tier], 0, $left);
            $seated[$arm] = array_merge($seated[$arm], $take);
            $left -= count($take);
        }

        // ⚠️ RELEVANCE DECIDES WHO SITS; THE READER'S `?sort=` DECIDES WHERE.
        // Without this the tiers leak out as the ROW ORDER, and a caller that
        // draws its rows in the order it is handed them draws them in the
        // wrong one. Found in a browser on 2026-09-11, on the timeline: an
        // undated summary parent — a task with no dates of its own whose
        // children have them, so `$inWindow` puts it in tier 1 while the
        // chart still draws it a bracket — appeared last on a React chart and
        // fifth on the Blade one beside it, with every other row agreeing.
        // Blade never had this because it draws `$assigned` itself, in the
        // order the controller sorted it.
        foreach ($seated as $arm => $rows) {
            usort($rows, static fn (array $a, array $b): int => $a[0] <=> $b[0]);

            $seated[$arm] = array_map(static fn (array $row): Task => $row[1], $rows);
        }

        return [$seated['own'], $seated['assigned'], $candidates];
    }

    /**
     * The calendar's two relevance tiers, told apart — every task id with a
     * chip actually IN the window this response is drawing, and separately
     * every task id in the `undated` bucket, which draws on EVERY window and
     * therefore must never out-seat the window's own chips.
     *
     * ⚠️ THE SPLIT IS THE FIX — §2.4. This method used to return ONE set with
     * `undated` folded into it, and {@see self::windowedOwnAssigned()}
     * filtered to that set and let the survivors compete for
     * {@see self::PAGE_SIZE} seats in the reader's `?sort=` order. Executed:
     * 300 undated `Aaa…` tasks against 20 `Zzz…` tasks due in the displayed
     * month, `?sort=title`, and the month's grid shipped ZERO chips. Two
     * tiers, and the window is filled first.
     *
     * ⚠️ REVISED FROM A FIRST DRAFT THAT ASSUMED `byDate` WAS ALREADY CLIPPED
     * — IT IS NOT. {@see \App\Services\CalendarSpans::plan()} buckets EVERY
     * chip it is handed under its own due date (`CalendarSpans.php:60-72`,
     * `$byDate[$due][] = $chip`) with no reference to `$days` anywhere in
     * that loop — only the BAR half of `plan()` (`rows`/`covering`, hence
     * `spanRows`/`spanChips` below) clips to the window, because a bar's
     * geometry has to stop at the grid's own edge to draw at all. `byDate`
     * carries a chip for every dated task on the WHOLE page, every month
     * included, and what keeps a reader from SEEING October in September's
     * grid is `my-tasks.blade.php` iterating its own cells and reading
     * `byDate[cellDate]` — which never asks about a key outside them, but
     * this method, reading `byDate` as a bare structure, would find every
     * one of them if it did not clip itself. Caught by
     * {@see \Tests\Tasks\MyTasksScaleTest::test_the_calendars_slice_is_its_date_window_not_the_lists_first_n()}
     * failing with EXACTLY the pre-fix arithmetic (42 of 50 target-month
     * tasks missing — the OLD list-order bug's own number) the first time
     * this method was written without the clip below.
     *
     * `spanRows`/`spanChips`/`agenda`/`daysAgenda` need no such clip: the
     * first two are genuinely built from `plan()`'s own window-clipped
     * `$clipped` bars; `agenda`/`daysAgenda` are
     * `DayAgenda`/`MultiDayAgenda::forWindow()`'s own output, already
     * window-scoped by construction and non-empty only on `isDay()`/
     * `isDays()` anyway.
     *
     * ⚠️ NOT `year` — see {@see self::calendarProps()}'s own note on why:
     * it carries counts, never a task id, so there is nothing here to
     * collect from it.
     *
     * @param array<string, mixed> $data
     * @return array{0: array<int, true>, 1: array<int, true>} ids drawing IN
     *         the window, then ids drawing only in the `undated` bucket.
     */
    private function calendarRelevance(array $data): array
    {
        $inWindow = [];
        $window = $data['calendar'] ?? null;

        if ($window instanceof CalendarWindow) {
            $start = $window->gridStart->format('Y-m-d');
            $end = $window->gridEnd->format('Y-m-d');

            foreach (($data['byDate'] ?? []) as $date => $chips) {
                if (is_string($date) && ($date < $start || $date > $end)) {
                    continue;
                }

                $this->collectChipIds($chips, $inWindow);
            }
        } else {
            // Defensive only — `commonProps()`'s own COMMON_KEYS always
            // reads `calendar` off `$data`, so a real `?view=calendar`
            // request never reaches here without one.
            $this->collectChipIds($data['byDate'] ?? null, $inWindow);
        }

        foreach (['spanRows', 'spanChips', 'agenda', 'daysAgenda'] as $key) {
            $this->collectChipIds($data[$key] ?? null, $inWindow);
        }

        $undated = [];
        $this->collectChipIds($data['undated'] ?? null, $undated);
        // ⚠️ SEATED WITH `undated`, UNDER THE SAME CAP (§7 O). `overdue` draws
        // on every window exactly as `undated` does — its own block in the
        // Arrange panel, not the grid — so a task seated for one must not be
        // able to out-compete the other for the same PAGE_SIZE seats.
        $this->collectChipIds($data['overdue'] ?? null, $undated);

        return [$inWindow, $undated];
    }

    /**
     * `byDate`, trimmed to the window's own `[gridStart, gridEnd]` — the SAME
     * date-string bounds {@see self::calendarRelevance()} reads the window by,
     * so nothing a grid actually draws (a padding day included) is ever
     * dropped here. `CalendarSpans::plan()` buckets every dated task under
     * its own due date across the WHOLE page (that method's own docblock),
     * so an untrimmed `byDate` ships one chip per dated task regardless of
     * which month it falls in; harmless while nothing outside the window
     * could ever be SEATED, but `overdue` (E, plan §4) now seats exactly
     * those tasks, so a stale out-of-window key would ship them a second
     * time here for no grid to ever read.
     *
     * @param mixed $byDate
     * @param mixed $window
     * @return mixed The same shape $byDate arrived in, keys outside the grid
     *         removed; anything not an array, or a window that is not a
     *         {@see CalendarWindow}, passed back untouched.
     */
    private function clipByDateToGrid(mixed $byDate, mixed $window): mixed
    {
        if (!is_array($byDate) || !($window instanceof CalendarWindow)) {
            return $byDate;
        }

        $start = $window->gridStart->format('Y-m-d');
        $end = $window->gridEnd->format('Y-m-d');

        return array_filter(
            $byDate,
            static fn (mixed $chips, mixed $date): bool => !is_string($date) || ($date >= $start && $date <= $end),
            ARRAY_FILTER_USE_BOTH
        );
    }

    /**
     * Walks $value exactly as {@see self::slimCalendarStructure()} does —
     * Collections normalised, nested arrays descended — but COLLECTS a task
     * id rather than dropping or slimming a chip, and additionally
     * recognises a `spanRows` lane wrapper (`{chip, cells, ...}` or
     * `{chip, continues: true}`), which carries its chip one level down
     * rather than being one itself — {@see self::dedupedSpanRows()}'s own
     * docblock names the two shapes.
     *
     * @param mixed $value
     * @param array<int, true> $ids By reference — filled in as ids are found.
     */
    private function collectChipIds($value, array &$ids): void
    {
        if ($value instanceof Collection) {
            $value = $value->values()->all();
        }

        if (!is_array($value)) {
            return;
        }

        if ($this->looksLikeCalendarChip($value)) {
            if ($value['id'] !== null) {
                $ids[(int) $value['id']] = true;
            }

            return;
        }

        foreach ($value as $item) {
            if ($item instanceof Collection) {
                $item = $item->values()->all();
            }

            if (!is_array($item)) {
                continue;
            }

            if ($this->looksLikeCalendarChip($item)) {
                if ($item['id'] !== null) {
                    $ids[(int) $item['id']] = true;
                }

                continue;
            }

            $chip = $item['chip'] ?? null;

            if (is_array($chip) && $this->looksLikeCalendarChip($chip)) {
                if ($chip['id'] !== null) {
                    $ids[(int) $chip['id']] = true;
                }

                continue;
            }

            $this->collectChipIds($item, $ids);
        }
    }

    /**
     * @param mixed $tasks A Task collection, a plain array of Task, or absent.
     * @return array<int, Task>
     */
    private function asList($tasks): array
    {
        if ($tasks instanceof Collection) {
            return $tasks->values()->all();
        }

        return is_array($tasks) ? array_values($tasks) : [];
    }

    /**
     * @param array<int, Task> $tasks
     * @return array<int, true>
     */
    private function idSet(array $tasks): array
    {
        $out = [];

        foreach ($tasks as $task) {
            $out[(int) $task->id] = true;
        }

        return $out;
    }

    /**
     * @param array<string, mixed> $data
     * @param string $view One of self::VIEWS.
     * @param array<int, Task> $own This response's own rows — the PAGE the
     *        container fetched on `list`/`board` (or, on the two orders SQL
     *        cannot cut, the page {@see self::pagedOwnAssigned()} cut), a
     *        window-relevant seating on `calendar`/`timeline`. Needed here for
     *        {@see self::completeSpaces()} and the two summaries below, so
     *        every view's chrome — including calendar's, which carries no
     *        `tasks`/`assignedGroup` rows of its own — can still state the
     *        SAME header count and board catalogue list/board/timeline
     *        compute from their own rows.
     * @param array<int, Task> $assigned This response's own rows, as above.
     * @param MyTaskWindow|null $window The window that produced `$data`, or
     *        null when the whole set was fetched. ⚠️ NOTHING HERE RECOMPUTES
     *        WHAT IT ANSWERS — see the class docblock's fourth pager defect.
     * @param int|null $relevant How many rows this class was HANDED before it
     *        cut anything — {@see self::windowedOwnAssigned()}'s count of what
     *        had something to draw on calendar/timeline,
     *        {@see self::pagedOwnAssigned()}'s candidate count on the two
     *        orders SQL cannot cut. ⚠️ NULL EXACTLY WHEN THIS CLASS DID NO
     *        CUTTING — a `list`/`board` page SQL already bounded, or an
     *        unbounded measurement — which is what lets `hasMore` below tell
     *        "the database held more" and "this class dropped some" apart
     *        instead of reporting only the first.
     * @return array<string, mixed>
     */
    private function commonProps(
        array $data,
        string $view,
        array $own,
        array $assigned,
        ?MyTaskWindow $window,
        ?int $relevant,
        array $pinned = [],
        int $adminId = 0
    ): array {
        $payload = [];

        foreach (self::COMMON_KEYS as $key) {
            $payload[$key] = $data[$key] ?? null;
        }

        // ⚠️ THE PAGE'S OWN FACTS, ON EVERY VIEW — see self::PAGE_SIZE's and
        // self::DISPLAY_CAP's own docblocks, and
        // dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.6 rule 3 ("send
        // `truncated` and a ceiling") / dev-docs/2026-09-09-pijuapp-my-tasks.md
        // §2.3 ("the payload gains a cursor and a total"). Not translated to
        // a sentence here: nothing downstream of stage 0c exists yet to draw
        // one (the class docblock's "nothing is ported until this closes"),
        // and a sentence would need a new `lang/` key this revision may not
        // add. `FilesView.tsx`'s own `truncated`/`truncatedNote` split is the
        // vocabulary a future screen should match — `truncated` here is that
        // same boolean; the note is the screen's to compose from `ceiling` /
        // `displayCap` when it exists.
        //
        // ⚠️ STATED FROM THE WINDOW WHERE THE WINDOW IS WHAT CUT — §2.4's
        // whole finding. `cursor` is MyTaskQuery's own keyset cursor over the
        // ORDER BY it actually ran, reported verbatim and never re-derived.
        $payload['cursor'] = $window?->nextCursor();

        // ⚠️ AND FROM THIS CLASS WHERE THIS CLASS IS WHAT CUT, which is the
        // half that used to be missing rather than a softening of the rule
        // above. Rows are dropped HERE on calendar/timeline (they are never
        // handed a window at all) and on the two orders SQL cannot cut
        // ({@see self::pagedOwnAssigned()}) — and the window's own answer for
        // those is `hasMore: false`, because the DATABASE genuinely held
        // nothing past the candidate set it returned. A response that dropped
        // 642 of 900 rows and said `hasMore: false` is the failure this line
        // exists to refuse: `$relevant` is what this class was handed, and it
        // is null exactly when this class dropped nothing.
        $kept = count($own) + count($assigned);
        $droppedHere = $relevant !== null && $relevant > $kept;
        $whole = self::wholeSetInHand($window);

        $payload['hasMore'] = ($window?->hasMore() ?? false) || $droppedHere;

        // ⚠️ "MORE EXISTS AND NO CURSOR CAN REACH IT" — ONE SENTENCE, ONE
        // FORMULA, on every view. It is what the display cap looks like on the
        // wire, and it now actually fires:
        //
        //   - the two PHP-sorted orders (TaskSort::LABEL, `field.<id>`) come
        //     back as a candidate set with no cursor over an order the query
        //     never ran, cut to the window's size above;
        //   - a SQL-ordered sequence that reaches DISPLAY_CAP has its final
        //     page clamped ONTO the cap by MyTaskQuery::bounded(), which then
        //     withholds the cursor while `hasMore` stays true. Before that,
        //     `truncated` could not fire for any of the ten SQL-orderable keys
        //     at all — the cursor was non-null exactly when `hasMore` was, at
        //     every page forever, so the cap had no representation here and a
        //     reader who paged to it got `truncated: false` from a page the
        //     container was quietly never going to advance;
        //   - calendar/timeline are never handed a window, so cursor is null
        //     and this reduces to `$droppedHere` — more rows had something to
        //     draw than one un-paged response can hold, the older meaning,
        //     unchanged.
        $payload['truncated'] = $payload['hasMore'] && $payload['cursor'] === null;

        // ⚠️ THE WINDOW'S OWN SIZE, NOT THE CONSTANT. They are the same number
        // for every container that asks for a PAGE_SIZE page, and they are not
        // the same number for the LAST page of a sequence, which
        // MyTaskQuery::bounded() clamps onto DISPLAY_CAP — reporting 258 there
        // would be a response describing a page it is not.
        $payload['ceiling'] = $window?->size() ?? self::PAGE_SIZE;
        $payload['displayCap'] = self::DISPLAY_CAP;
        // ⚠️ NULL IS AN ANSWER, AND IT IS THE HONEST ONE ON A KEYSET PAGE. A
        // cursor-paged fetch knows what it holds and whether there is more;
        // it does not know how many rows exist, and a COUNT over the whole
        // matching set is the second full scan §2.4 measured this round out
        // of existence (127 queries / 1.6 s to deliver 258 of 1,000). So
        // `total` is an integer exactly when the WHOLE matching set was in
        // hand when this response was built — see self::wholeSetInHand(),
        // which is the same test every other `total` on this wire is decided
        // by, the arms' below and each of byArea's lanes'.
        $payload['total'] = $whole ? ($relevant ?? $kept) : null;
        // The container contract's own `only:` list, shipped rather than
        // retyped in TypeScript — see self::fetchMoreOnly(). ⚠️ THE WINDOW
        // GOES WITH IT (fix review R5): on `cal=day`/`cal=days` the list
        // would otherwise name the four self::GRID_ONLY_KEYS this very
        // response omits.
        $payload['fetchMoreOnly'] = self::fetchMoreOnly($view, $data['calendar'] ?? null);

        // ⚠️ SLIMMED, NOT PASSED THROUGH. Every other common key is already
        // cheap regardless of row count (§2's own measurement: "everything
        // else, all 60 keys, < 2,700 bytes") — a single Space model's full
        // Eloquent JSON (timestamps, tenant_id, visibility, every column) is
        // one object, not one per row, so it costs nothing AT SCALE either
        // way. It is slimmed anyway because a wire format naming its own
        // fields is worth doing once, here, rather than leaving a future
        // container to depend on Eloquent's column list.
        $space = $data['space'] ?? null;
        $payload['space'] = $space === null
            ? null
            : ['id' => (int) $space->id, 'name' => (string) $space->name];

        // ⚠️ COMPLETED, NOT PASSED THROUGH — dev-docs/2026-09-09-pijuapp-my-tasks.md
        // §2.2/§3's board-name defect. See self::completeSpaces()'s own
        // docblock for why the controller's `Space::visibleTo($adminId)`
        // catalogue alone cannot resolve every kept row's `spaceId`.
        $payload['spaces'] = $this->completeSpaces(
            $data['spaces'] ?? [],
            app(TaskAccessService::class)->visibleSpaceIds($adminId),
            $own,
            $assigned,
            $pinned
        );

        // ⚠️ BOTH ARMS, SHOWN AND EXISTS — fixes review finding 8
        // (dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2):
        // `assignedSummary.count` used to be taken from the UNCAPPED
        // `$data['assignedGroup']['tasks']`, so a truncated response could
        // report 750 over a page that ships 450. `count` is the rows this
        // response actually carries in that arm; `total` is what EXISTS in
        // it, and — like the page-level `total` above — it is null on a
        // windowed page, where the arm's true size is a COUNT nobody ran.
        $ownAll = $this->asList($data['tasks'] ?? []);
        $assignedAll = $this->asList($data['assignedGroup']['tasks'] ?? []);

        $payload['ownSummary'] = [
            'count' => count($own),
            'total' => $whole ? count($ownAll) : null,
        ];
        // ⚠️ STILL THE APP-BAR'S OTHER HALF, AND STILL WHAT list/board/timeline's
        // OWN "Assigned to me" HEADING READS — the per-view `assignedGroup` in
        // self::PROPS_BY_VIEW carries `tasks` alone (see self::listProps()
        // etc.), never `label`, on purpose: one label, common to every view,
        // rather than four copies that could drift.
        $payload['assignedSummary'] = [
            'label' => (string) ($data['assignedGroup']['label'] ?? ''),
            'count' => count($assigned),
            'total' => $whole ? count($assignedAll) : null,
        ];

        return $payload;
    }

    /**
     * `$data['spaces']` — completed, not replaced.
     * dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2/§3's board-name defect,
     * read from the code: {@see Task::visibleTo()} (`app/Models/Task.php:466-478`)
     * admits a task whose HOME board is NOT in `Space::visibleTo($adminId)` —
     * the "add this to my list" flow, where a task keeps a `space_links` row
     * into a board the reader can see while its OWN `space_id` names one they
     * were never granted. {@see \App\Services\Mine\TaskWireRow} ships only
     * `spaceId`; a client resolves it against this catalogue (or the common
     * `space` key, the reader's own board) — which the controller's own
     * `Space::visibleTo($adminId)` alone cannot always answer for that row.
     * Completed here from the SAME Task models {@see self::rowFor()} already
     * reads `space` off (`MyTaskQuery::tasks()` eager-loads it for every row
     * this class ever sees — see TaskWireRow's own docblock) — never a second
     * query, and never a row past {@see self::PAGE_SIZE}: a board only a
     * dropped row would have named costs nothing to omit.
     *
     * ⚠️ THE RAW NAME, NEVER `Space::contextLabel()`. The OTHER half of the
     * same defect: resolving purely by name says "My tasks" for the reader's
     * own board, where `board.blade.php`'s `contextLabel()` says "Personal
     * task" — but `list-row.blade.php`'s OWN rule for that same board is a
     * THIRD answer (no badge at all; {@see Space::isPersonal()}), so there is
     * no single correct STRING to bake in here without guessing which screen
     * reads it — and guessing wrong for list would be this revision's own
     * new defect. Both existing rules reduce to one comparison a client
     * already has everything for: `spaceId === ` the common `space` key's
     * `id` — the exact fact {@see self::commonProps()}'s own `space` exists
     * to state. The translated string a board view wants is already on the
     * wire too, at `translations.js.personal_task`
     * (`lang/{locale}/app.php` — the SAME key `Space::contextLabel()` itself
     * calls `__()` with). Shipping the raw name here, for every board a kept
     * row could possibly name, is therefore both the correct AND the
     * complete answer: resolvable for list's presentation, board's, or a
     * third screen's, without this class picking one of them on a future
     * reader's behalf.
     *
     * ⚠️ `personal` — ADDED, dev-docs/2026-09-09-pijuapp-my-tasks.md's
     * browser-QA finding 2, read the same way: A FACT, NEVER A LABEL, so it
     * sits beside the raw `name` rather than replacing the caller's own
     * choice of word for it. `ListHost.tsx` (ported) decides "is this row on
     * the reader's own private board" the way `list-row.blade.php:751` does —
     * `$task->space?->isPersonal()`, {@see Space::isPersonal()} — and a
     * reader in more than one workspace has ONE PERSONAL BOARD PER WORKSPACE
     * (`personalIds` in `MyTasksController::mine()`), so a client that only
     * knows "this row's `spaceId` equals the ACTIVE workspace's own personal
     * board" draws every row from any OTHER workspace's personal board as a
     * shared one — the wrong glyph, the wrong word. A boolean per catalogue
     * entry is the smallest thing that answers it for every board a kept row
     * could possibly name, the exact same reach `name`/`tenant_id` already
     * have on this method — never a second, parallel list of personal ids a
     * client would have to cross-reference against `spaceId` by hand.
     *
     * ⚠️ AND IT IS READ OFF THE TASK ROWS, NEVER A SECOND QUERY — the same
     * restraint the method's own class docblock states for `name`/`tenant_id`
     * above. `$data['spaces']` is `Space::visibleTo($adminId)->get(['id',
     * 'name', 'tenant_id'])` (`MyTasksController.php:786-788`) — three
     * columns, no `personal_user_id` — so a catalogue entry built from THAT
     * collection alone cannot answer `isPersonal()` at all. But every KEPT
     * row's own `$task->space` is the FULL, unrestricted model
     * ({@see MyTaskQuery::RENDER_RELATIONS}, eager-loaded either up front
     * (no window) or by `bounded()`'s own `$page->load(...)` afterwards —
     * never per-row), so a first pass over `$own`/`$assigned` answers
     * `isPersonal()` for every space a kept row could possibly name, with
     * zero additional queries — the identical trade the fallback loop below
     * already makes for a MISSING catalogue entry's `name`, extended to an
     * entry already IN `$data['spaces']` too. A space no kept row references
     * simply carries no `personal` key — nothing downstream ever asks about
     * it, the same "a board only a dropped row would have named costs
     * nothing to omit" rule the class docblock states for the rest of this
     * method.
     *
     * ⚠️ OMITTED ON FALSE, MATCHING EVERY OTHER BOOLEAN THIS WIRE SHIPS
     * ({@see \App\Services\Mine\TaskWireRow::toArray()}'s own rule) — most
     * boards on this catalogue are ordinary shared ones, so the common case
     * costs nothing.
     *
     * @param mixed $spaces `$data['spaces']` — a Collection of slim Space
     *        models (`id`, `name`, `tenant_id`), `MyTasksController::mine()`'s
     *        own `Space::visibleTo($adminId)->get(['id', 'name', 'tenant_id'])`.
     * @param array<int, int> $visibleSpaceIds The reader's own boards. ⚠️ A
     *        board outside them is NEVER completed into the catalogue: a row
     *        reached through a board it was linked onto may be homed on a
     *        private one, and its name is not this reader's to know
     *        ({@see Task::shownSpace()}). Its `spaceId` then resolves to
     *        nothing, which draws no board name.
     * @param iterable<Task> ...$taskLists This response's own/assigned Task
     *        models — the page on `list`/`board`, {@see self::windowedOwnAssigned()}'s
     *        seating on `calendar`/`timeline`.
     * @return array<int, array{id: int, name: string, tenant_id: int|null, personal?: true}>
     */
    private function completeSpaces($spaces, array $visibleSpaceIds, iterable ...$taskLists): array
    {
        $known = [];

        // ⚠️ ONE PASS, BEFORE EITHER LOOP BELOW BUILDS AN ENTRY — see this
        // method's own docblock on `personal`. Every task list is a plain
        // array (never a generator: `$own`/`$assigned` are built once by
        // {@see self::pagedOwnAssigned()}/{@see self::windowedOwnAssigned()}
        // and handed to this method by value), so walking them twice below —
        // here and again in the fallback loop — costs no re-fetch.
        $personalIds = [];

        foreach ($taskLists as $tasks) {
            foreach ($tasks as $task) {
                // ⚠️ HOME AND EVERY LISTED LINK. `visibilitySpaceId` on a row
                // can name a shared board the task is on without living there
                // as home — that board must be in this catalogue (and must
                // NOT be stamped `personal`) or the Task visibility column
                // cannot resolve its name.
                foreach ($this->spacesNamedBy($task, $visibleSpaceIds) as $space) {
                    if ($space->isPersonal()) {
                        $personalIds[(int) $space->id] = true;
                    }
                }
            }
        }

        $out = array_map(static function ($space) use (&$known, $personalIds): array {
            $id = (int) $space->id;
            $known[$id] = true;

            $entry = [
                'id' => $id,
                'name' => (string) $space->name,
                'tenant_id' => $space->tenant_id === null ? null : (int) $space->tenant_id,
            ];

            if (!empty($personalIds[$id])) {
                $entry['personal'] = true;
            }

            return $entry;
        }, $this->asList($spaces));

        foreach ($taskLists as $tasks) {
            foreach ($tasks as $task) {
                foreach ($this->spacesNamedBy($task, $visibleSpaceIds) as $space) {
                    $spaceId = (int) $space->id;

                    if (isset($known[$spaceId])) {
                        continue;
                    }

                    $entry = [
                        'id' => $spaceId,
                        'name' => (string) $space->name,
                        'tenant_id' => $space->tenant_id === null
                            ? ($task->tenant_id === null ? null : (int) $task->tenant_id)
                            : (int) $space->tenant_id,
                    ];

                    if ($space->isPersonal()) {
                        $entry['personal'] = true;
                    }

                    $out[] = $entry;
                    $known[$spaceId] = true;
                }
            }
        }

        return $out;
    }

    /**
     * Boards a kept row may name on the wire — home, plus listed links when
     * {@see MyTaskQuery::renderRelations()} loaded them — and only those the
     * reader can see.
     *
     * @param array<int, int> $visibleSpaceIds
     * @return list<\App\Models\Space>
     */
    private function spacesNamedBy(Task $task, array $visibleSpaceIds): array
    {
        $out = [];
        $seen = [];

        if ($task->relationLoaded('spaces')) {
            foreach ($task->spaces as $space) {
                $id = (int) $space->id;

                if (isset($seen[$id]) || !in_array($id, $visibleSpaceIds, true)) {
                    continue;
                }

                $seen[$id] = true;
                $out[] = $space;
            }
        }

        $home = in_array((int) $task->space_id, $visibleSpaceIds, true) ? $task->space : null;

        if ($home !== null) {
            $id = (int) $home->id;

            if (!isset($seen[$id])) {
                $out[] = $home;
            }
        }

        return $out;
    }

    /**
     * @param array<string, mixed> $data
     * @param array<int, Task> $own The page's own-arm rows, exactly as
     *        `MyTaskQuery::tasks()` cut them.
     * @param array<int, Task> $assigned The page's assigned-arm rows.
     * @param bool $whole Whether the response was built from the WHOLE
     *        matching set — {@see self::wholeSetInHand()}. Passed straight
     *        through to {@see self::listGroups()}, the same test
     *        {@see self::boardProps()} already takes it for.
     * @return array<string, mixed>
     */
    private function listProps(array $data, int $adminId, array $own, array $assigned, bool $whole, array $pinned = []): array
    {
        $ctx = $this->rowContext($data);
        $kept = $this->idSet(array_merge($own, $assigned));

        // ⚠️ REVERTED TO EAGER, dev-docs/2026-09-09-pijuapp-my-tasks.md's
        // follow-up round — decided with the user; see self::PAGE_SIZE's own
        // docblock for why. self::subtaskStructures() runs here again,
        // exactly as self::timelineProps() always did and still does: every
        // KEPT parent's direct children, as full wire rows, id-referenced
        // against the SAME $subtasks dictionary self::PROPS_BY_VIEW['list']
        // ships under `subtasks`/`subtasksByParent`/`allSubtasksByParent`.
        // list-inline.js's twisty draws a COLLAPSED branch — "rows are
        // rendered hidden and revealed... rather than fetched" — so this is
        // the SAME cost today's Blade page already pays on every load,
        // whether or not a single branch is ever opened; a deferred version
        // of this call (CEILING=500 round) traded that away for a fetch on
        // first expand and broke both list-inline.js's instant-open promise
        // and its sessionStorage-restored branches, which is why it is gone.
        //
        // ⚠️ THIS `subtasksByParent` IS WHAT THE TWISTY BADGE MUST READ —
        // NEVER `TaskWireRow::subtasksCount`/`completedSubtasksCount` on the
        // PARENT row itself. Those two fields (see TaskWireRow::fromTask())
        // come from `MyTaskQuery::tasks()`'s raw `withCount('subtasks')`
        // (`MyTaskQuery.php:125`) — a database count that IGNORES the
        // reader's active filters, correct for card.blade.php's checklist
        // badge (a board draws no nested rows for a filter to narrow) and
        // WRONG for the list's own twisty count, which Blade computes from
        // `$subtasksByParent[$task->id]` — already run through
        // `SpaceFilters::keep()` at `MyTasksController.php:659`. This
        // dictionary is that SAME filtered collection, so a client deriving
        // the badge from `count(subtasksByParent[id])` /
        // `subtasksByParent[id].filter(child => subtasks[child].done).length`
        // agrees with Blade; deriving it from the row's own `subtasksCount`
        // would silently reintroduce the bug list-subtree.blade.php's own
        // comment already fixed once.
        [$subtasks, $subtasksByParent, $allSubtasksByParent] = $this->subtaskStructures($data, $ctx, $adminId, $kept);

        // ⚠️ NAMED ONCE — `blocked` below and {@see self::subtreeHeightsFor()}
        // both need "every id this response can draw a ROW for": the kept
        // top-level ids PLUS every descendant id self::subtaskStructures()
        // just shipped into $subtasks. Writing that union out twice would be
        // two unions of the same two sets, free to drift apart.
        $subtreeIds = $kept + array_fill_keys(array_keys($subtasks), true);

        return [
            'tasks' => $this->rowsFor($own, $ctx, $adminId),
            'assignedGroup' => ['tasks' => $this->rowsFor($assigned, $ctx, $adminId)],
            // ⚠️ REVIVED — {@see self::flatten()} was dead code (defined,
            // never called) while the deferral round had this reading
            // `$this->peopleFor($own, $assigned)` alone: nothing on the first
            // paint read a descendant's assignee or creator when the
            // descendants themselves were not on it either. Now that they
            // are again, a reader opening a branch needs the SAME assignee
            // disc / creator resolution its rows already carry as ids —
            // `$data['subtasksByParent']` (the CONTROLLER's own, already
            // `SpaceFilters::keep()`-filtered tree — MyTasksController.php:659)
            // flattened to plain Task models, the one shape self::flatten()
            // and self::peopleFor() both already expected.
            'people' => $this->peopleFor($own, $assigned, $this->flatten($data['subtasksByParent'] ?? []), $pinned),
            // The reader's pins, newest first, as full rows — the band draws
            // them and the list skips their ids. Narrowed by the list's own
            // search and filters, so a filtered list can still come up empty.
            'pinned' => $this->rowsFor($pinned, $ctx, $adminId),
            'sections' => $this->slimSections($data['sections'] ?? []),
            'columnOrder' => $data['columnOrder'] ?? [],
            // ⚠️ NEITHER OF THESE IS KEYED BY TASK ID, SO NEITHER NEEDS
            // NARROWING — `fields` is the reader's own board's field
            // DEFINITIONS (bounded by how many fields that one board has,
            // not by how many tasks are on this page) and `colourMap` is
            // keyed by FIELD id, {@see \App\Services\TaskFieldService::colourMap()}.
            // A ceiling on task rows has nothing to orphan here.
            'fields' => $data['fields'] ?? [],
            // ⚠️ NARROWED TO $subtreeIds, NOT $kept — the rows this response
            // draws, which is $kept's top-level ids AND every descendant
            // `$subtasks` just shipped. `$kept` alone answered no field cell
            // for a sub-task ever again: the controller folds a child's
            // answers in too now ({@see \App\Http\Controllers\MyTasksController}
            // ~723), and narrowing here back to the top-level ids threw them
            // straight out before they reached the wire.
            'fieldValues' => array_intersect_key($data['fieldValues'] ?? [], $subtreeIds),
            'colourMap' => $data['colourMap'] ?? [],
            // ⚠️ NOT LIST-ONLY, REVISED FROM AN EARLIER DRAFT OF THIS COMMENT.
            // list-row.blade.php's own assignee picker IS the reason this key
            // exists, but filters.blade.php's assignee/creator dropdowns
            // (`filter-people.blade.php:59`'s `@foreach ($assignable as ...)`)
            // read the SAME key on every view — filters.blade.php is included
            // once, unconditionally, before the `$view` branch
            // (`my-tasks.blade.php:306`). See self::PROPS_BY_VIEW's own note.
            'assignable' => $data['assignable'] ?? [],
            'pickerSpaceId' => $data['pickerSpaceId'] ?? null,
            // ⚠️ OFF $ctx, NEVER OFF $data A SECOND TIME. The discs this
            // response carries were built from `$ctx['collaboratorsIncludeReader']`
            // ({@see self::rowContext()}), and the browser reads this key to
            // decide who the ADD menu offers — two reads of the same fact
            // that could disagree is exactly a column showing one set and
            // offering another. See self::PROPS_BY_VIEW's own note.
            'collaboratorsIncludeReader' => $ctx['collaboratorsIncludeReader'],
            'subtasks' => $subtasks,
            'subtasksByParent' => $subtasksByParent,
            'allSubtasksByParent' => $allSubtasksByParent,
            'nestedSubtaskCounts' => $this->nestedSubtaskCountsFor($data, $subtasksByParent),
            'openSubtaskCounts' => $this->openSubtaskCountsFor($data, $subtasksByParent),
            // ⚠️ NARROWED TO $kept, LIKE `repeats`/`blocked` BELOW — both maps
            // are keyed by the STANDING-ALONE TASK'S OWN id
            // ({@see \App\Services\PromotedSubtasks::parentsOf()}), which is a
            // member of the same $listOwn/$listAssigned the controller may
            // have built over a wider set than this page — so left untouched
            // either could name a task this response does not carry.
            // Otherwise already light — {id, title}
            // pairs, not models.
            'promotedParents' => array_intersect_key($data['promotedParents'] ?? [], $kept),
            'promotedIds' => array_intersect_key($data['promotedIds'] ?? [], $kept),
            // ⚠️ NARROWED TO $kept — the rows this response carries. Both
            // maps are keyed by task id across the WHOLE unreduced page, so
            // left untouched they would name ids beyond what `tasks` and
            // `assignedGroup` just shipped.
            'repeats' => $this->repeatingIdsOf(array_intersect_key($data['repeatingIds'] ?? [], $kept)),
            // ⚠️ WIDENED TO $kept + THE SHIPPED SUBTREE, REVERTED — §2.2's own
            // finding was that a sub-task's blocked marker must travel WITH
            // its row (`list-subtree.blade.php:269` reads
            // `$blockedIds[$child->id]`), and now that `$subtasks` carries
            // real rows again the union this needs is back to what it was at
            // `ba901120`: every kept top-level id PLUS every descendant id
            // `self::subtaskStructures()` just shipped, so a chip has
            // something to sit on. Named $subtreeIds above, and shared with
            // `subtreeHeights` below rather than written out twice.
            'blocked' => $this->blockedCountsOf(array_intersect_key($data['blockedIds'] ?? [], $subtreeIds)),
            // ⚠️ list-ONLY, THE OWED ITEM — dev-docs/2026-09-09-pijuapp-my-tasks.md
            // §6 stage 1. See {@see self::subtreeHeightsFor()}'s own docblock
            // for the whole reasoning; in one line: list-dnd.js used to WALK
            // the rows on screen to answer "how deep does this branch go",
            // which was sound while the list drew every level and reports 0
            // for a branch four deep now that a sub-task's own sub-tasks are
            // not in the document — so the indent button stays live on a
            // move the server refuses with a 422. The server states the
            // number instead, computed over the SAME raw tree
            // list.blade.php:288-324 reads, not the pruned one above.
            'subtreeHeights' => $this->subtreeHeightsFor($data, $subtreeIds),
            // ⚠️ THE CONSTANT ITSELF, NOT DERIVED FROM `subtreeHeights` —
            // a page reader needs "how much further may THIS row go" before
            // it has dragged anything, which is a question about the limit,
            // not about any one row's own height. Never varies request to
            // request; shipped anyway rather than hard-coded client-side, so
            // `TaskTree::MAX_DEPTH` has exactly one definition. See
            // `self::PROPS_BY_VIEW['list']`'s own comment on this key for the
            // client-side defect this closes.
            'maxDepth' => TaskTree::MAX_DEPTH,
            // ⚠️ list-ONLY, THE SECOND OWED ITEM — see self::listGroups()'s
            // own docblock. Built from $own/$assigned, not from $kept/$ctx
            // above: a heading needs the Task models themselves (to group
            // and re-sort), not the wire rows self::rowsFor() already turned
            // them into.
            'listGroups' => $this->listGroups($data, $own, $assigned, $whole, $adminId),
            // ⚠️ list-ONLY, THE THIRD OWED ITEM — see
            // self::completeSectionNames()'s own docblock. Same reason as
            // `listGroups` immediately above: needs the Task models
            // themselves ($own/$assigned), not the wire rows.
            'sectionNames' => $this->completeSectionNames($data['sections'] ?? [], $own, $assigned),
        ];
    }

    /**
     * `sectionId -> name`, covering every section a KEPT row's own
     * `sectionId` names — not just `$data['sections']`, which is
     * `TaskSpaceService::sectionsFor((int) $personalId)`
     * (`MyTasksController.php:848`), the ACTIVE WORKSPACE'S OWN PERSONAL
     * BOARD's sections alone. dev-docs/2026-09-09-pijuapp-my-tasks.md's
     * browser-QA finding 8, read from the code:
     * `list-row.blade.php:423-429` draws a static `.tasks-section-pick`
     * chip — glyph, tooltip and `aria-label` all the row's own section name —
     * on every row the reader does not arrange, which on `/mine` is most
     * rows, own and assigned alike; its own comment calls the name "the only
     * place [it] is written at all — a FACT." `TaskWireRow::sectionId`
     * carries the id for every row ({@see \App\Services\Mine\TaskWireRow}'s
     * own `link_section_id`), but a colleague's board's own sections — or,
     * for a reader in more than one workspace, another workspace's personal
     * board's own sections — were never in `$data['sections']` to begin
     * with, so the chip resolved to nothing for any row that was not on the
     * one board `sections` already names.
     *
     * ⚠️ `link_section_id` IS ALREADY NULL FOR A ROW WHOSE TENANT IS NOT THE
     * ACTIVE ONE — MyTasksController.php:390-397's own loop, and its comment:
     * "a place on another workspace's personal board is no place on this
     * one." So this dictionary is only ever ASKED to resolve a section on
     * the ACTIVE workspace — a colleague's board there, most often, since
     * that is what survives the null-out — never a genuinely cross-workspace
     * one; a null `sectionId` needs no entry here at all, the same "it draws
     * unsectioned instead, which is true" the controller's own comment
     * already settles for the derived-grouping headings.
     *
     * ⚠️ THE ONE PLACE THIS CLASS QUERIES, AND DELIBERATELY SO — read
     * {@see self::completeSpaces()}'s own docblock before assuming that one
     * is a precedent against it. That method completes a board's NAME from
     * `$task->space`, the FULL model {@see \App\Services\MyTaskQuery}
     * eager-loads for every row this class ever sees
     * ({@see \App\Services\MyTaskQuery::RENDER_RELATIONS}) — a free lookup,
     * never a second query. No such relation exists for a section:
     * `Task::link_section_id` is a raw column projected off `space_links` by
     * a join (`app/Models/Task.php:538`), and nothing upstream of this class
     * ever loads the `Section` it names. The alternative was `$task->section`
     * lazy-loaded once per row, which is exactly the N+1 this page's own
     * class docblock records having been measured NOT to be making. So: ONE
     * batched `whereIn()`, fired only when a kept row names a section
     * `$data['sections']` did not already resolve — the ordinary reader (one
     * workspace, own board's own sections, nothing assigned from elsewhere)
     * never reaches it at all.
     *
     * ⚠️ THE QUERY IS NARROWED TO WHAT KEPT ROWS ACTUALLY NAME, never every
     * section on every OTHER board the reader can see — the same restraint
     * {@see self::completeSpaces()} takes for its own fallback loop, for the
     * same reason: a section only a dropped row would have named costs
     * nothing to fetch, and it keeps the one query this method can fire
     * bounded by {@see self::PAGE_SIZE} rather than by how many boards the
     * reader belongs to. The SEED is not narrowed the same way — every
     * section in `$data['sections']` is kept regardless of whether a row on
     * THIS response names it, exactly as {@see self::completeSpaces()}'s own
     * catalogue keeps every entry of `$data['spaces']` whole. That set is
     * already small and already paid for elsewhere on the wire (`sections`
     * itself), so the container gets one rule with no exception to
     * remember: read `sectionNames[row.sectionId]`, never `sections` first
     * and this dictionary second.
     *
     * ⚠️ list-ONLY — see {@see self::PROPS_BY_VIEW}'s own `'list'` entry.
     * Only `list-row.blade.php`'s static chip reads a bare section NAME off
     * a row the reader does not arrange; `board`'s own lanes
     * ({@see self::boardLanes()}) are the reader's own board by
     * construction, and a card drawn there never names a section it is not
     * already grouped under.
     *
     * ⚠️ IN {@see self::MERGED_KEYS}, NOT REPLACED — see that constant's own
     * note on this key: a page-2 fetch-more can widen `tasks`/`assignedGroup`
     * with a row naming a section no page-1 row did.
     *
     * @param iterable<\App\Models\Section> $sections `$data['sections']` —
     *        the active workspace's own personal board's sections, already
     *        on the wire; seeds the dictionary before anything is queried.
     * @param iterable<Task> ...$taskLists This response's own/assigned Task
     *        models — {@see self::listProps()}'s own `$own`/`$assigned`.
     * @return array<int, string>
     */
    private function completeSectionNames(iterable $sections, iterable ...$taskLists): array
    {
        $names = [];

        foreach ($sections as $section) {
            $names[(int) $section->id] = (string) $section->name;
        }

        $missing = [];

        foreach ($taskLists as $tasks) {
            foreach ($tasks as $task) {
                $sectionId = $task->link_section_id;

                if ($sectionId === null) {
                    continue;
                }

                $sectionId = (int) $sectionId;

                if (!isset($names[$sectionId])) {
                    $missing[$sectionId] = true;
                }
            }
        }

        if ($missing !== []) {
            foreach (Section::query()->whereIn('id', array_keys($missing))->get(['id', 'name']) as $section) {
                $names[(int) $section->id] = (string) $section->name;
            }
        }

        return $names;
    }

    /**
     * The list's own headings — {@see self::boardLanes()}'s sibling, and for
     * every grouping but SECTION its near-twin. `list.blade.php:127-260`,
     * ported rather than left for a container to reconstruct, for the same
     * two reasons {@see self::boardLanes()} exists: the bucket rules
     * ({@see TaskGrouping::group()} — `DueBucket`'s own reading order, the
     * unanswered bucket's `nameKey`) are PHP and unit-tested there, and the
     * cross-arm ORDER a derived bucket draws its rows in cannot be rebuilt
     * from `tasks`/`assignedGroup.tasks` alone once {@see self::listProps()}
     * has already split them into two separate arrays.
     *
     * ⚠️ AN ORDERED LIST, NOT A MAP — UNLIKE `byArea`. The order IS the
     * reading order (a section's own `task_sections` order, or
     * `TaskGrouping`'s own reading order for anything derived) and a JSON
     * object promises none. {@see MineArea::fromSections()}/
     * {@see MineArea::fromBuckets()} still do the `ids`/`total` work — both
     * are called below — this method reshapes their MAP into this key's
     * LIST, adding what a heading draws that neither one carries: the
     * FINISHED `name` (`__()`-ed HERE, never a `nameKey` shipped for a
     * client to look up — every string this needs already exists in
     * `TaskGrouping`'s own `lang/` keys, so there is nothing to add), plus
     * `isReal`/`isDone` and, per branch, the section's or the bucket's own
     * extra fields.
     *
     * ⚠️ TWO WAYS THIS DIFFERS FROM {@see self::boardLanes()}, READ FROM THE
     * BLADE RATHER THAN GUESSED — `list.blade.php:129-179` against
     * `board.blade.php:148`:
     *
     *   1. UNSECTIONED FIRST, THEN EVERY SECTION — EMPTY ONES INCLUDED, read
     *      off `$data['sections']` itself (the board's own arrangement, in
     *      its own order) rather than off which sections happen to hold a
     *      task on THIS page. `list.blade.php`'s own comment is why: "a
     *      section you cannot see is a section you cannot drag a task into,
     *      so emptying one was a one-way trip" — the opposite of
     *      {@see TaskGrouping::group()}'s "an empty bucket is not drawn",
     *      which is why the two branches below build their entries two
     *      different ways rather than share one loop.
     *   2. THE ASSIGNED ARM IS NOT MERGED UNDER SECTION GROUPING. "Assigned
     *      to me" is drawn as its own group BELOW the sections
     *      (`list.blade.php:1086-1141`), because it lives on boards the
     *      reader cannot arrange — a section id says nothing about a row
     *      that is not on this board at all. So the section branch groups
     *      `$own` alone, exactly as {@see self::boardLanes()}'s own section
     *      branch does for `byArea` — except THAT branch reads the
     *      controller's precomputed `$data['byArea']`
     *      (`TaskGrouping::bySection($own)`, over the controller's OWN,
     *      pre-reject `$own`), and this one deliberately does not:
     *      {@see MineArea}'s class docblock names the `:668` case —
     *      `MyTasksController` folds a nested child under its parent when
     *      the parent is ALSO on the page, ONLY when `$view === 'list'`, so
     *      the `$own` that became THIS response's `tasks` (this method's own
     *      `$own` parameter) can be a strict SUBSET of the controller's wider
     *      one. Grouping `$data['byArea']` here would ship a section id for
     *      a nested child `tasks` never carries. So this method calls
     *      {@see TaskGrouping::bySection()} again, HERE, on its OWN `$own`
     *      parameter — the same defence {@see MineArea::fromSections()}'s
     *      `$keptIds` argument gives a MAP, restated for why this LIST must
     *      never take the shortcut of reading `$data['byArea']` instead.
     *
     * ⚠️ `$now` IS THIS METHOD'S OWN, threaded through — {@see TaskGrouping::group()}'s
     * signature is `group(iterable $tasks, Carbon $now, array $fieldValues =
     * [], array $fieldTypes = [])`, `$now` REQUIRED and SECOND, not fourth
     * and optional. `list.blade.php:237` and `board.blade.php:238` both pass
     * `$readerNow ?? readerToday()` there now, so `MyTasksController::mine()`'s
     * own {@see \App\Contracts\HostClock} read (AGENTS.md forbids reading a
     * person's day off the process clock) and this JSON response agree about
     * which day it is. `readerNow` is common to every view on this wire (see
     * {@see self::COMMON_KEYS}'s own note); the one shape this method can
     * still be handed something other than a Carbon is `$data` built by
     * hand, and it resolves that through `$adminId` rather than
     * {@see readerToday()} — see this method's own note on `$now` below.
     *
     * ⚠️ APPENDED, NOT REPLACED — {@see self::APPENDED_KEYS}'s own note on
     * this key restates the container-side merge rule; this is the
     * server-side half of the same fact. `total` is null on every response
     * that is not {@see self::wholeSetInHand()} — a paged fetch never ran a
     * `GROUP BY` over the whole matching set, and stating one anyway is the
     * "a section's own count lies" failure {@see MineArea}'s class docblock
     * exists to name.
     *
     * @param array<string, mixed> $data
     * @param array<int, Task> $own This response's own rows — this method's
     *        caller's own `$own`, i.e. what became this response's `tasks`.
     * @param array<int, Task> $assigned This response's assigned rows —
     *        the caller's own `$assigned`, i.e. what became
     *        `assignedGroup.tasks`. Read only outside section grouping — see
     *        point 2 above.
     * @param bool $whole {@see self::wholeSetInHand()} — whether a `total`
     *        can be stated at all.
     * @param int $adminId This response's reader — threaded to
     *        {@see self::listGroupsDerived()}, which needs it for `$now`
     *        when `$data['readerNow']` is absent.
     * @return array<int, array<string, mixed>>
     */
    private function listGroups(array $data, array $own, array $assigned, bool $whole, int $adminId): array
    {
        $grouping = $data['grouping'] ?? null;

        if (!$grouping instanceof TaskGrouping || $grouping->isSection()) {
            return $this->listGroupsBySection($data, $own, $whole);
        }

        return $this->listGroupsDerived($data, $grouping, $own, $assigned, $whole, $adminId);
    }

    /**
     * {@see self::listGroups()}'s section branch — unsectioned first
     * (matching the board's left-most column), then every section in
     * `$data['sections']`'s own order, empties included.
     *
     * @param array<string, mixed> $data
     * @param array<int, Task> $own
     * @param bool $whole
     * @return array<int, array<string, mixed>>
     */
    private function listGroupsBySection(array $data, array $own, bool $whole): array
    {
        $lanes = MineArea::fromSections(TaskGrouping::bySection($own), $this->idSet($own), $whole);
        // ⚠️ A SECTION (OR THE UNSECTIONED BUCKET) WITH NO OWN-ARM ROW ON
        // THIS RESPONSE HAS NO KEY IN $lanes AT ALL — {@see TaskGrouping::bySection()}
        // is built by iterating $own, so a section nothing in $own belongs to
        // never gets an entry. `0` here, never null: when $whole is true this
        // response has SEEN every own-arm row and none of them landed in that
        // section, which is a real, known count — the same distinction
        // {@see self::wholeSetInHand()}'s own docblock draws everywhere else
        // on this wire.
        $empty = ['ids' => [], 'total' => $whole ? 0 : null];

        $out = [[
            'id' => '',
            'name' => __('app.unsectioned'),
            'isReal' => false,
            'isDone' => false,
            'ids' => ($lanes[''] ?? $empty)['ids'],
            'total' => ($lanes[''] ?? $empty)['total'],
        ]];

        foreach (($data['sections'] ?? []) as $section) {
            $lane = $lanes[(string) (int) $section->id] ?? $empty;

            $entry = [
                'id' => (string) (int) $section->id,
                'name' => (string) $section->name,
                'isReal' => true,
                'isDone' => (bool) $section->is_done_section,
            ];

            if (($section->description ?? '') !== '') {
                $entry['description'] = (string) $section->description;
            }

            // ⚠️ HEX-VALIDATED — `list.blade.php:171-173`'s OWN CHECK, NOT
            // {@see self::slimSections()}'s laxer "non-empty string" one.
            // Both read the same column; this is the grouping HEADING's
            // colour swatch, and list.blade.php validates the format before
            // trusting it as one rather than shipping a value the CSS would
            // silently drop.
            if (preg_match('/^#[0-9a-fA-F]{6}$/', (string) $section->color) === 1) {
                $entry['color'] = (string) $section->color;
            }

            if ($section->wip_limit !== null) {
                $entry['wipLimit'] = (int) $section->wip_limit;
            }

            $entry['ids'] = $lane['ids'];
            $entry['total'] = $lane['total'];

            $out[] = $entry;
        }

        return $out;
    }

    /**
     * {@see self::listGroups()}'s derived branch — identical to
     * {@see self::boardLanes()}'s own: both arms merged, re-sorted with the
     * page's own {@see TaskSort} (and the field answers/types, without which
     * an order over one of the board's own fields silently collapses to the
     * position tie-break inside every bucket — `list.blade.php:198-206`'s own
     * comment calls passing neither a "latent trap"), then
     * {@see TaskGrouping::group()}.
     *
     * @param array<string, mixed> $data
     * @param TaskGrouping $grouping
     * @param array<int, Task> $own
     * @param array<int, Task> $assigned
     * @param bool $whole
     * @param int $adminId This response's reader — see this method's own
     *        note on `$now` below.
     * @return array<int, array<string, mixed>>
     */
    private function listGroupsDerived(
        array $data,
        TaskGrouping $grouping,
        array $own,
        array $assigned,
        bool $whole,
        int $adminId
    ): array {
        $fieldValues = $data['fieldValues'] ?? [];
        $fieldTypes = $this->fieldTypesFrom($data);
        $readerNow = $data['readerNow'] ?? null;
        // ⚠️ TaskGrouping::group()'s $now IS REQUIRED NOW. $data built by
        // MyTasksController::mine() always sets 'readerNow'; the one shape
        // this can still be handed something other than a Carbon is $data
        // built by hand. readerToday() is FOR LEAVES ONLY — its own docblock
        // names THIS method as the cautionary tale — so with the reader
        // already in scope one frame up ({@see self::forView()}'s
        // `$adminId`), it is threaded here instead.
        $now = $readerNow instanceof \Illuminate\Support\Carbon
            ? $readerNow
            : \Illuminate\Support\Carbon::instance(app(\App\Contracts\HostClock::class)->nowFor($adminId));

        $source = new Collection($own);

        if ($assigned !== []) {
            $source = new Collection(array_merge($own, $assigned));
            $sort = $data['sort'] ?? null;

            if ($sort instanceof TaskSort) {
                $source = $sort->sort($source, $fieldValues, $fieldTypes);
            }
        }

        $lanes = MineArea::fromBuckets($grouping->group($source, $now, $fieldValues, $fieldTypes), $whole);
        $groupColors = $this->groupColorsFor($grouping, $data['fields'] ?? []);

        $out = [];

        foreach ($lanes as $lane) {
            $entry = [
                // ⚠️ NAMESPACED, and it is not decoration —
                // list-sections.js:224-236 remembers which headings a reader
                // folded by this id, in one bucket per space, so a derived
                // bucket sharing a real section's numeric id (or the
                // unsectioned bucket's empty string) would fold a heading the
                // reader never touched. `nameKey ?? key` rather than `key`
                // alone for the same reason list.blade.php gives: the
                // nameless bucket's `key` is the literal word
                // {@see TaskGrouping::NONE}, which a board is free to offer
                // as a real field CHOICE — one raw `key` would collide the
                // two.
                'id' => 'g:' . ($lane['nameKey'] ?? $lane['key']),
                'name' => $lane['name'] ?? __($lane['nameKey']),
                'isReal' => false,
                'isDone' => false,
                'key' => $lane['key'],
            ];

            // ⚠️ RESOLVED HERE, NOT IN TaskGrouping OR MineArea — the same
            // choice list.blade.php:209-220 makes and explains: TaskGrouping
            // is translator- and colour-free by design (unit-tested with no
            // container), so a colour swatch is a presentation fact this
            // method holds the definition for, not a fifth argument to a
            // pure sorter. Never on the unanswered bucket — its `key` is the
            // literal word `none`, and a board is free to colour a REAL
            // choice spelled that way, which would paint "No answer" in that
            // choice's colour.
            if ($lane['nameKey'] === null) {
                $color = $groupColors[$lane['key']] ?? null;

                if ($color !== null) {
                    $entry['color'] = $color;
                }
            }

            // ⚠️ WHERE THIS HEADING BELONGS, STATED — see
            // {@see self::canonicalOrderFor()}. A derived bucket a LATER page
            // introduces has to be drawn in its canonical place, and the
            // container has nothing else to place it by: `TaskGrouping::inOrder()`
            // emits only the NON-EMPTY buckets, so page 1's list simply does
            // not contain the slot page 2's `urgent` belongs in.
            $entry += $this->canonicalOrderFor($grouping, $fieldTypes, (string) $lane['key'], $lane['nameKey'] ?? null);

            $entry['ids'] = $lane['ids'];
            $entry['total'] = $lane['total'];

            $out[] = $entry;
        }

        return $out;
    }

    /**
     * The heading colour a derived bucket draws — `list.blade.php:209-220`,
     * read again above: only a `?group=field.<id>` grouping over a
     * SELECT/CHECKBOX field has one, keyed by the field's own choice value.
     *
     * @param TaskGrouping $grouping
     * @param iterable<\App\Models\FieldDefinition> $fields
     * @return array<string, string>
     */
    private function groupColorsFor(TaskGrouping $grouping, iterable $fields): array
    {
        $fieldId = TaskGrouping::fieldIdOf($grouping->key);

        if ($fieldId === null) {
            return [];
        }

        foreach ($fields as $definition) {
            if ((int) $definition->id === $fieldId) {
                return $definition->choiceColors();
            }
        }

        return [];
    }

    /**
     * Cascade ancestor IDs for queued deletion, stopping at independently listed branches.
     * Batched per level, bounded like TaskTree; no task content crosses this map.
     * @param Task[] $tasks
     * @return array<int, int[]>
     */
    private function boardAncestors(array $tasks): array
    {
        $parents = [];
        foreach ($tasks as $task) {
            $parents[(int) $task->id] = $task->parent_task_id === null ? null : (int) $task->parent_task_id;
        }
        $frontier = array_values(array_filter($parents));
        for ($depth = 0; $depth < TaskTree::MAX_DEPTH && $frontier !== []; $depth++) {
            $missing = array_values(array_diff($frontier, array_keys($parents)));
            if ($missing === []) {
                break;
            }
            $frontier = [];
            foreach (Task::query()->whereIn('id', $missing)->get(['id', 'parent_task_id']) as $parent) {
                $parents[(int) $parent->id] = $parent->parent_task_id === null ? null : (int) $parent->parent_task_id;
                if ($parent->parent_task_id !== null) {
                    $frontier[] = (int) $parent->parent_task_id;
                }
            }
        }
        $boards = [];
        foreach (DB::table('space_links')->whereIn('task_id', array_keys($parents))
            ->where('is_listed', true)->get(['task_id', 'space_id']) as $link) {
            $boards[(int) $link->task_id][] = (int) $link->space_id;
        }
        $result = [];
        foreach ($tasks as $task) {
            $seen = [(int) $task->id => true];
            $chain = [];
            $childId = (int) $task->id;
            $at = $parents[$childId] ?? null;
            while ($at !== null && !isset($seen[$at]) && count($chain) < TaskTree::MAX_DEPTH) {
                // TaskService keeps a child listed on a board its parent is
                // not on, together with that child's entire branch.
                if (!array_key_exists($at, $parents)
                    || array_diff($boards[$childId] ?? [], $boards[$at] ?? []) !== []) {
                    break;
                }
                $chain[] = $at;
                $seen[$at] = true;
                $childId = $at;
                $at = $parents[$at] ?? null;
            }
            $result[(int) $task->id] = $chain;
        }
        return $result;
    }

    /**
     * @param array<string, mixed> $data
     * @param array<int, Task> $own The page's own-arm rows, exactly as
     *        `MyTaskQuery::tasks()` cut them — or, on the two orders it cannot
     *        cut, as {@see self::pagedOwnAssigned()} cut them.
     * @param array<int, Task> $assigned The page's assigned-arm rows.
     * @param bool $whole {@see self::wholeSetInHand()} — what decides whether
     *        each `byArea` lane can state a `total` at all.
     * @return array<string, mixed>
     */
    private function boardProps(array $data, int $adminId, array $own, array $assigned, bool $whole): array
    {
        $ctx = $this->rowContext($data);
        $ancestors = $this->boardAncestors(array_merge($own, $assigned));
        $withAncestors = static function (array $rows) use ($ancestors): array {
            foreach ($rows as &$row) {
                if (($ancestors[$row['id']] ?? []) !== []) {
                    $row['deletionAncestorIds'] = $ancestors[$row['id']];
                }
            }
            unset($row);
            return $rows;
        };
        $kept = $this->idSet(array_merge($own, $assigned));

        // ⚠️ COMPUTED ONCE, READ TWICE — dev-docs/2026-09-09-pijuapp-my-tasks.md
        // §6 stage 3's own fix. `self::boardLanes()` re-sorts a merged
        // own+assigned collection and, on a field/label/person/etc. grouping,
        // calls {@see \App\Services\TaskGrouping::group()} — neither is free,
        // and both would silently run TWICE (and could in principle answer
        // TWICE, if a future edit made either non-deterministic) were `byArea`
        // and `laneOrder` each built from their own call below instead of
        // from this one shared local.
        $lanes = $this->boardLanes($data, $own, $assigned, $whole, $adminId);

        return [
            // ⚠️ `true` — N11/L20, stage 3's fix round. `board.blade.php`'s
            // context label (`Space::contextLabel()`, "Personal task" for the
            // reader's own board, the board's own name otherwise) is
            // UNCONDITIONAL on `/mine`'s board, own section and assigned
            // column alike — see {@see self::rowsFor()}'s own `$withContext`
            // docblock for why this is the ONLY caller that opts in.
            'tasks' => $withAncestors($this->rowsFor($own, $ctx, $adminId, true)),
            'assignedGroup' => ['tasks' => $withAncestors($this->rowsFor($assigned, $ctx, $adminId, true))],
            'people' => $this->peopleFor($own, $assigned),
            'sections' => $this->slimSections($data['sections'] ?? []),
            // ⚠️ EVERY GROUPING, NOT JUST SECTION — REVISED, §2.4's last
            // finding. `board.blade.php:148` reads `$byArea` only when
            // `$grouping->isSection()`; under label, assignee, priority,
            // deadline, workspace or field grouping its `:202` branch derives
            // the lanes ITSELF, from `$tasks` merged with
            // `$assignedGroup['tasks']` and re-sorted. A React board doing
            // the same would be deriving lanes from ONE PAGE with no
            // statement of what a lane holds beyond it — the exact "a
            // section's own count lies" failure MineArea's `total` was
            // written to refuse, reappearing on the six groupings `byArea`
            // never covered. So this key answers for whichever grouping is
            // active, in one shape, and self::boardLanes() is where the
            // choice is made.
            'byArea' => $lanes,
            // ⚠️ ADDED — dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 3, a
            // real defect found while widening the board to React: `byArea`
            // is a PHP array, and `array_keys()` on one always answers in
            // INSERTION order, whatever mix of int-like and string keys it
            // holds — {@see self::APPENDED_KEYS}'s own docblock has the long
            // version, and {@see \App\Services\Mine\MineArea::fromSections()}/
            // {@see \App\Services\Mine\MineArea::fromBuckets()} are what
            // decide that insertion order (`sections`' own order for a
            // section board; {@see \App\Services\TaskGrouping::group()}'s
            // bucket order for every other grouping — see that class's own
            // `byField()`, which sorts a CHECKBOX field's two buckets '1'
            // before '0' on purpose: "Checked first: 'is it done' is what a
            // checkbox column is read for").
            //
            // ⚠️ BUT `Object.keys()`/`for…in` OVER THE JSON-DECODED OBJECT
            // DOES NOT AGREE, once a lane's key happens to be a canonical
            // integer STRING (a real board's own `hideKey` is one for every
            // real section — `MineArea::fromSections()`'s own docblock: `''`
            // for unsectioned, the section id otherwise — and a derived
            // bucket's own key can be too: a label, a board or a workspace
            // literally named in digits keys its own bucket by that folded
            // name with no `nameKey` substitute, {@see \App\Services\TaskGrouping}'s
            // own `byName()`). The ECMAScript spec enumerates a plain
            // object's OWN keys in THREE groups, always, regardless of
            // insertion order: every canonical non-negative-integer-looking
            // string key first, ascending NUMERICALLY; then every other
            // string key, in insertion order; then symbols. A browser reading
            // `byArea` with `Object.keys()`/`for…in` therefore answers PHP's
            // own deliberate order back, reshuffled, the moment any lane key
            // looks like a bare number — silently, because nothing in PHP
            // can see a JavaScript engine's own enumeration rule from here.
            // `laneOrder` is `array_keys($lanes)` off the SAME call above,
            // shipped as its own plain ORDERED LIST rather than a set of
            // object keys, so a container reads THIS for the drawing order
            // and never enumerates `byArea` itself. Merged across a
            // fetch-more exactly as {@see self::APPENDED_KEYS}'s own
            // docblock states for this key: union, order-preserving,
            // de-duplicated — never `Object.keys(byArea)`, on any page.
            //
            // ⚠️ AND IT IS THE WHOLE ORDER, NOT `array_keys($lanes)` —
            // CORRECTED 2026-09-10, having shipped as the latter for an hour.
            // Two defects, both measured on the running page rather than
            // reasoned about, both invisible to every test that existed:
            //
            //   1. `array_keys()` ANSWERS INTEGERS. PHP casts a numeric-string
            //      array key to `int` on insertion, so a section-grouped board
            //      shipped `"laneOrder": [25]` while `byArea`'s own keys
            //      serialised as `{"25": …}` — JSON object keys are always
            //      strings. The unsectioned bucket's key stays `""`, so one
            //      real board produced the MIXED array `["", 25, 26]`, and
            //      every `laneOrder[i] === hideKey` comparison against
            //      `hiddenLanes` (a list of strings) then failed for exactly
            //      the section lanes and succeeded for the unsectioned one.
            //      `strval` for the reason {@see \App\Services\TaskGrouping}'s
            //      `byName()` already gives on its own side of the same trap:
            //      "a label or a board called '2026' is an INTEGER key by the
            //      time array_keys() answers."
            //
            //   2. IT NAMED ONLY THE LANES THAT HAVE CARDS.
            //      {@see MineArea::fromSections()} emits a lane per section
            //      the grouping produced, so a board with three sections and
            //      cards in one of them answered `[25]` — while
            //      `board.blade.php:150-166` draws the unsectioned column
            //      unconditionally and then iterates EVERY `$sections` row,
            //      taking `$bySection[id] ?? []`. Two of the four columns
            //      Blade draws were not in the list at all, and the first one
            //      never could be. That made this key mean two different
            //      things — the complete order under a derived grouping, an
            //      arbitrary subset under section — so a board had to know
            //      which grouping it was on before it could know whether the
            //      key was safe to read, which is precisely the property
            //      {@see MineArea}'s own docblock says the one shape exists
            //      to give ("a board can draw without knowing which it got").
            //
            // So: under SECTION grouping this is `''` followed by every
            // section in `sections` order, whether or not it holds a card;
            // under any other, the lanes the grouping produced, in the order
            // {@see \App\Services\TaskGrouping::inOrder()} put them. One rule
            // for the container, and an absent `byArea` entry simply means an
            // empty lane — a real and common state, and the one Blade draws
            // with `?? []`.
            //
            // ⚠️ AND ON A PAGE THAT IS THE COMPLETE ORDER OF THIS RESPONSE'S
            // LANES, NOT OF THE BOARD'S — a third defect of the same family,
            // found on `?group=priority&sort=label`. `inOrder()` emits only
            // the NON-EMPTY buckets, so page 1 names no `urgent` column when
            // no urgent task fell in the first 258 rows, and a container that
            // appended page 2's new key drew "Urgent" to the RIGHT of "No
            // priority". A lane key is a bare string with nowhere to carry an
            // order, so the lane says it instead: every DERIVED lane in
            // `byArea` above carries `order` (and `orderLast`) per
            // {@see self::canonicalOrderFor()}, and a container seats a key
            // this list introduces by reading the merged lane's own. Under
            // section grouping no lane states one, which is correct — that
            // order is the reader's own arrangement.
            'laneOrder' => $this->laneOrder($data, $lanes),
            // ⚠️ NEITHER `fields` NOR `colourMap` IS KEYED BY TASK ID — see
            // the same note on self::listProps(). `fieldValues` IS, and is
            // narrowed to $kept for the same reason.
            'fields' => $data['fields'] ?? [],
            'fieldValues' => array_intersect_key($data['fieldValues'] ?? [], $kept),
            'colourMap' => $data['colourMap'] ?? [],
            // card.blade.php's own `$ownsFieldPalette` check reads this.
            'pickerSpaceId' => $data['pickerSpaceId'] ?? null,
            'repeats' => $this->repeatingIdsOf(array_intersect_key($data['repeatingIds'] ?? [], $kept)),
            'blocked' => $this->blockedCountsOf(array_intersect_key($data['blockedIds'] ?? [], $kept)),
            // ⚠️ ADDED — filters.blade.php:533/filter-people.blade.php:59's
            // assignee/creator dropdowns; see the note on self::listProps().
            'assignable' => $data['assignable'] ?? [],
            // ⚠️ ADDED — board.blade.php:301's own put-away-columns list. Not
            // keyed by task id (section keys, {@see \App\Services\HiddenLanes}),
            // so nothing here for the ceiling to orphan.
            'hiddenLanes' => $data['hiddenLanes'] ?? [],
            // ⚠️ ADDED — board-menu.blade.php's own card-detail toggles.
            // `:58`'s `array_diff($cardDetailChoices, $cardDetails)` is
            // UNGUARDED (no `??`), so a React board reading these two through
            // Blade's own fallback would 500 rather than degrade; the other
            // two (`:92`) are guarded but fall back to
            // `BoardPreference::DETAILS_ON_A_BOARD`/`FALLBACK_DETAILS` —
            // re-offering the Assignee toggle `/mine` deliberately excludes
            // with `DETAILS_ACROSS_SPACES` (§2.2's own finding). None of the
            // four is keyed by task id.
            'cardDetailChoices' => $data['cardDetailChoices'] ?? [],
            'cardDetails' => $data['cardDetails'] ?? [],
            'cardEveryone' => $data['cardEveryone'] ?? [],
            'canSetDefault' => (bool) ($data['canSetDefault'] ?? false),
        ];
    }

    /**
     * The board's columns, for whichever `?group=` is active — §2.4's last
     * finding, and the one piece of `board.blade.php` this class had left to
     * the client.
     *
     * ⚠️ TWO SOURCES, ONE SHAPE, AND BLADE DECIDES WHICH. `:148` reads the
     * controller's own `byArea` when the grouping is SECTION; `:202` derives
     * its lanes from `$tasks` merged with `$assignedGroup['tasks']` and
     * RE-SORTED after the merge (`:219` — "concatenating puts every card of
     * the reader's own board before every card of everybody else's, inside
     * every column"), then groups that with the same
     * {@see TaskGrouping::group()} this method calls. Reproduced here rather
     * than left to a React board because the grouping rules —
     * `DueBucket`'s reading order, the unanswered bucket's `nameKey`, a
     * field answer's own `fieldTypes` comparison — live in PHP and are
     * unit-tested there.
     *
     * ⚠️ AND BECAUSE A LANE WITHOUT A `total` LIES. That was the whole point
     * of {@see MineArea}: a heading that prints `count(ids)` after a cut
     * reports only what it can see as though it were the answer. Section
     * lanes have stated a `total` since `ba901120`; the six derived
     * groupings had none at all, so a React board grouped by assignee would
     * print each lane's count off the page. Both shapes carry the pair now —
     * see {@see MineArea::fromBuckets()} for what a derived lane adds beyond
     * it (its own key and heading, which no `sections` row can resolve).
     *
     * ⚠️ AND A LANE'S `total` IS NULL ON A PAGE, which is the answer §2.4's
     * follow-up review forced and {@see self::wholeSetInHand()} states once
     * for the whole wire: `byArea` is an APPENDED key, so a lane's `total`
     * merged across two pages was simply the LAST page's share printed over
     * every row on screen. There is no `GROUP BY` over the whole matching set
     * on a paged request and this class will not invent one, so the honest
     * answer is that the size is unknown — `ids` is what the reader has,
     * `hasMore`/`cursor` say whether there is more.
     *
     * ⚠️ AND A DERIVED LANE'S `name` IS RESOLVED BEFORE IT LEAVES THIS METHOD
     * — N2, stage 3's fix round, ⛔ the headline defect. {@see MineArea::fromBuckets()}
     * ships `nameKey` RAW, on purpose ({@see self::resolveLaneNames()}'s own
     * docblock has the full account of why and what it costs not to). This
     * method is where {@see self::listGroupsDerived()} already does the
     * identical resolution for list's own headings, so the derived branch
     * below is finished the same way before it returns rather than shipping a
     * lang key a board is left to translate a second time.
     *
     * @param array<string, mixed> $data
     * @param array<int, Task> $own
     * @param array<int, Task> $assigned
     * @param bool $whole Whether the response was built from the whole
     *        matching set — {@see self::wholeSetInHand()}.
     * @param int $adminId This response's reader — see this method's own
     *        note on `$now` below.
     * @return array<string, array<string, mixed>>
     */
    private function boardLanes(array $data, array $own, array $assigned, bool $whole, int $adminId): array
    {
        $grouping = $data['grouping'] ?? null;

        if (!$grouping instanceof TaskGrouping || $grouping->isSection()) {
            // ⚠️ FROM THE SAME $own AS `tasks`, ON PURPOSE — see the long
            // comment on MineArea for why that is what keeps every id here
            // resolvable against the `tasks` the same call built.
            return MineArea::fromSections($data['byArea'] ?? [], $this->idSet($own), $whole);
        }

        $fieldValues = $data['fieldValues'] ?? [];
        $fieldTypes = $this->fieldTypesFrom($data);
        // ⚠️ THE READER'S OWN DAY, NOT THE PROCESS CLOCK — the same argument
        // {@see self::listGroupsDerived()} passes, so `?view=board&group=due`
        // and `?view=list&group=due` cannot disagree about which day
        // "Today" is for a reader east or west of the server. See
        // {@see self::COMMON_KEYS}'s own note on `readerNow` and AGENTS.md's
        // rule that a person's day is asked of {@see \App\Contracts\HostClock}.
        // ⚠️ NOT readerToday() — FOR THE SAME REASON self::listGroupsDerived()
        // IS NOT. TaskGrouping::group()'s $now is required now, so the one
        // shape this can still be handed something other than a Carbon (a
        // $data built by hand) resolves through $adminId, one frame up in
        // {@see self::boardProps()}, rather than through readerToday() —
        // which is FOR LEAVES ONLY and names this method's sibling as the
        // cautionary tale in its own docblock.
        $readerNow = $data['readerNow'] ?? null;
        $now = $readerNow instanceof \Illuminate\Support\Carbon
            ? $readerNow
            : \Illuminate\Support\Carbon::instance(app(\App\Contracts\HostClock::class)->nowFor($adminId));

        $source = new Collection($own);

        if ($assigned !== []) {
            $source = new Collection(array_merge($own, $assigned));
            $sort = $data['sort'] ?? null;

            // ⚠️ RE-SORTED AFTER THE MERGE — board.blade.php:213-221. Without
            // it every card of the reader's own board sits above every card
            // of everybody else's INSIDE every lane, which is not the order
            // the reader asked for.
            if ($sort instanceof TaskSort) {
                $source = $sort->sort($source, $fieldValues, $fieldTypes);
            }
        }

        return $this->stampLaneOrder(
            $this->resolveLaneNames(
                MineArea::fromBuckets($grouping->group($source, $now, $fieldValues, $fieldTypes), $whole)
            ),
            $grouping,
            $fieldTypes
        );
    }

    /**
     * A derived lane's `name`, finished — N2, stage 3's fix round ⛔, the
     * headline defect. Confirmed live before this method existed, `GET
     * /mine?view=board&group=due` as `dev@piju.test`: every lane in `byArea`
     * carried `"name": null, "nameKey": "app.window_overdue"` (and its three
     * siblings), and the board drew `APP.WINDOW_OVERDUE` — the raw key,
     * upper-cased by whatever font the column heading uses, never a sentence.
     *
     * ⚠️ TWO INDEPENDENT BREAKAGES, BOTH MEASURED, NEITHER A TYPO.
     * `BoardHost.tsx:222` called `translate(lane.nameKey)` — `web/t.ts` →
     * `PijuT` → `lang/store.js`, whose map is `(array) __('app.js')`, BARE
     * keys, one flat group. `TaskGrouping` ships `nameKey` as a FULL Laravel
     * key: `app.window_overdue`, `app.field_no_answer`, `app.unassigned`,
     * `app.group_no_space`, `app.unlabelled`. The `app.` prefix alone breaks
     * every one of them against the `js` group's bare spelling — and stripping
     * it would still leave 14 of `TaskGrouping`'s 17 possible bucket keys
     * unreachable, because they live ONLY in the root `lang/{locale}/app.php`
     * group, which `lang/store.js` never ships to the browser at all.
     *
     * ⚠️ `MineArea` STAYS TRANSLATOR-FREE — ITS OWN CONTRACT, UNCHANGED, AND
     * ON PURPOSE. {@see MineArea}'s class docblock is explicit that it and
     * {@see TaskGrouping} are both unit-tested with no container; calling
     * `__()` inside either would force a container onto a test that has never
     * needed one. This class is where every OTHER presentation fact a derived
     * lane needs is already resolved instead — its colour, three paragraphs
     * below in {@see self::boardProps()}'s own comment, decided by the exact
     * same `nameKey === null` test this method leaves alone. Resolving the
     * name here, beside the colour, is the same split
     * {@see self::listGroupsDerived()} already made for list's own headings
     * — `'name' => $lane['name'] ?? __($lane['nameKey'])` — applied to
     * `byArea` instead of `listGroups`.
     *
     * ⚠️ `name` REPLACES THE NULL; `nameKey` STAYS ON THE LANE — A DECISION,
     * NOT THE ONLY WAY TO CLOSE THIS. `self::listGroupsDerived()`'s own
     * entries DROP `nameKey` once resolved, because that method builds
     * `listGroups`' OWN shape (`id`, `name`, `isReal`, `isDone`, `key`), which
     * never carried a `nameKey` field to begin with. `byArea`'s lane shape is
     * {@see MineArea::fromBuckets()}'s, and `nameKey` there answers a SECOND
     * question beside translation: `BoardHost.tsx`'s own column-colour lookup
     * is gated on `lane.nameKey === null` — a derived lane is colourable only
     * when it names a real, data-driven CHOICE, never the synthetic
     * "unanswered" bucket (see {@see MineArea::fromBuckets()}'s own docblock
     * on why exactly one of `name`/`nameKey` is ever set, and why that is the
     * discriminator). Dropping `nameKey` the moment `name` is resolved would
     * silently zero every derived column's colour along with fixing its
     * heading — a second regression, in a file (`BoardHost.tsx`) this batch
     * does not own and cannot fix in the same change. Shipping the sentence
     * BESIDE the raw key instead costs nothing today: `BoardHost.tsx:222`
     * already reads `lane?.name ?? (nameKey ? translate(nameKey) : '')`, so
     * once `name` is never null its `translate()` fallback simply stops
     * firing — no client change required to land this fix. Reported to the
     * lead for `props.ts`'s own `MineLane` docblock, which still says "exactly
     * one of `name`/`nameKey` is set" — true of what {@see MineArea::fromBuckets()}
     * returns, no longer true of what a board response ships once this method
     * has run.
     *
     * ⚠️ SECTION LANES NEVER REACH THIS METHOD, AND DO NOT NEED TO.
     * {@see MineArea::fromSections()}'s own lanes carry no `name`/`nameKey` at
     * all — a section's heading resolves against the separate `sections`
     * prop, which is already a real name, never a translation. Only
     * {@see self::boardLanes()}'s DERIVED branch calls this.
     *
     * @param array<string, array<string, mixed>> $lanes {@see MineArea::fromBuckets()}'s
     *        own return — every entry carries `nameKey`, and that class's own
     *        contract guarantees exactly one of `name`/`nameKey` is non-null
     *        per lane, which is what makes the unguarded `??` below safe.
     * @return array<string, array<string, mixed>> The same map, `name` never
     *         null; `nameKey` untouched.
     */
    private function resolveLaneNames(array $lanes): array
    {
        foreach ($lanes as $key => $lane) {
            $lanes[$key]['name'] = $lane['name'] ?? __($lane['nameKey']);
        }

        return $lanes;
    }

    /**
     * Every derived lane's canonical position, stamped on the lane itself —
     * {@see self::canonicalOrderFor()} applied across {@see self::boardLanes()}'s
     * derived map, exactly as {@see self::listGroupsDerived()} stamps list's
     * own headings one at a time.
     *
     * ⚠️ SECTION LANES NEVER REACH THIS METHOD, AND MUST NOT. A section
     * board's column order is the READER'S OWN arrangement
     * ({@see self::laneOrder()}'s section arm reads `sections`, not the
     * lanes), and re-sorting it by anything at all would be this wire
     * overruling a person's own drag. Only a DERIVED grouping has a canonical
     * order, so only a derived lane carries one.
     *
     * @param array<string, array<string, mixed>> $lanes {@see self::resolveLaneNames()}'s own return.
     * @param array<int, string> $fieldTypes {@see self::fieldTypesFrom()}.
     * @return array<string, array<string, mixed>> The same map, each lane plus `order` (and `orderLast`).
     */
    private function stampLaneOrder(array $lanes, TaskGrouping $grouping, array $fieldTypes): array
    {
        foreach ($lanes as $hideKey => $lane) {
            $lanes[$hideKey] += $this->canonicalOrderFor(
                $grouping,
                $fieldTypes,
                (string) ($lane['key'] ?? ''),
                $lane['nameKey'] ?? null
            );
        }

        return $lanes;
    }

    /**
     * WHERE A DERIVED BUCKET BELONGS, said on the bucket rather than implied
     * by the position it happens to occupy in one page's list.
     *
     * ⚠️ THE DEFECT THIS EXISTS FOR, MEASURED IN A BROWSER, NOT REASONED:
     * `/mine?view=list&group=priority&sort=label` over 600 rows. Page 1's
     * alphabetical slice holds no `urgent` task, so
     * {@see TaskGrouping::inOrder()} — which emits only the NON-EMPTY buckets
     * — answers `[High, Medium, Low, No priority]`. Page 2 introduces an
     * urgent one, the container has never seen that `id`, and the contract
     * told it to append an unseen entry AT THE END ({@see self::APPENDED_KEYS}):
     * "Urgent" is drawn under "No priority". The board's columns do the same
     * thing with `laneOrder`. The contract was wrong, not just the client —
     * a merged list can only be ordered canonically if the client is TOLD the
     * canonical order.
     *
     * ⚠️ AND IT IS STATED PER BUCKET, NOT AS A COMPLETE ORDERED KEY LIST,
     * BECAUSE A COMPLETE LIST CANNOT BE WRITTEN FOR FIVE OF THE NINE DERIVED
     * GROUPINGS. `priority`/`due`/`created`/`modified`/`completed` draw from a
     * fixed vocabulary this class could ship whole and empty
     * ({@see TaskGrouping::PRIORITY_ORDER}, {@see DueBucket::ORDER},
     * {@see TaskGrouping::PAST_ORDER} — five or six keys, cheap). `assignee`,
     * `creator`, `label`, `space` and `field.<id>` do not: their buckets are
     * named BY THE DATA and ordered A→Z (or numerically, or checked-first)
     * among whichever names the response happened to contain, so the complete
     * list is only knowable from the whole matching set — the second full scan
     * dev-docs/2026-09-09-pijuapp-my-tasks.md §2.4 measured out of existence.
     * A per-bucket sort value is knowable from the bucket alone, on every one
     * of the nine, which is the only statement that covers them all.
     *
     * The container's rule is therefore: an entry it already holds NEVER
     * moves; an entry a later page introduces is INSERTED at the first
     * position whose `order` sorts after it (`orderLast` after everything),
     * and appended at the end where no `order` is stated at all — which is
     * section grouping, whose order is the reader's own.
     *
     * ⚠️ NUMBERS AND STRINGS, AND THE TYPE IS THE RULE. `order` is an INT for
     * a stated vocabulary (its index in that vocabulary), a FLOAT for a number
     * field, a negative INT for a checkbox field (checked first, matching
     * {@see TaskGrouping}'s own `byField()` comparator) and a case-folded
     * STRING everywhere else — which is precisely what `byName()`/`byField()`
     * already sort by (`mb_strtolower`), so this restates their comparator's
     * INPUT rather than inventing a second ordering that could drift from it.
     * A client compares two numbers numerically and two strings by code unit;
     * the one place that can disagree with PHP's byte-wise `strcmp` is a name
     * outside the Basic Multilingual Plane, which can misplace a newly
     * introduced bucket by one position and can never re-order a held one.
     *
     * ⚠️ `orderLast` IS NOT "THE LAST INDEX" — it is the appended sentinel.
     * {@see TaskGrouping::byName()} and `byField()` both append the nameless /
     * unanswered bucket AFTER the sort ("appended, which is what puts it last
     * without a comparator having to remember it"), so its own key would sort
     * wherever the word `none` falls alphabetically. The stated vocabularies
     * need no such flag: {@see TaskGrouping::NONE} is a real member of each of
     * their ORDER constants, at the position it belongs.
     *
     * @param TaskGrouping $grouping The response's own grouping — never a
     *        section one; see {@see self::stampLaneOrder()}.
     * @param array<int, string> $fieldTypes {@see self::fieldTypesFrom()} — what
     *        decides whether "10" is filed before "9".
     * @param string $key The bucket's own `key`, as {@see TaskGrouping::group()} set it.
     * @param string|null $nameKey The bucket's own `nameKey` — non-null and
     *        keyed {@see TaskGrouping::NONE} is the appended sentinel, and a
     *        checkbox's `app.field_yes`/`app.field_no` are not.
     * @return array{order: int|float|string, orderLast?: true}
     */
    private function canonicalOrderFor(
        TaskGrouping $grouping,
        array $fieldTypes,
        string $key,
        ?string $nameKey
    ): array {
        $stated = match (true) {
            $grouping->key === TaskGrouping::PRIORITY => TaskGrouping::PRIORITY_ORDER,
            $grouping->key === TaskGrouping::DUE => DueBucket::ORDER,
            in_array($grouping->key, [TaskGrouping::CREATED, TaskGrouping::MODIFIED, TaskGrouping::COMPLETED], true)
                => TaskGrouping::PAST_ORDER,
            default => null,
        };

        if ($stated !== null) {
            // A key the vocabulary does not name cannot arise from
            // TaskGrouping::inOrder(), which walks the vocabulary itself —
            // but a bucket appearing after an unlisted one would otherwise be
            // placed at 0, ahead of everything, so the fallback is LAST.
            $at = array_search($key, $stated, true);

            return ['order' => $at === false ? count($stated) : (int) $at];
        }

        $fieldId = TaskGrouping::fieldIdOf($grouping->key);
        $type = $fieldId === null ? null : ($fieldTypes[$fieldId] ?? FieldDefinition::TYPE_TEXT);

        $entry = [
            'order' => match ($type) {
                FieldDefinition::TYPE_NUMBER => (float) $key,
                FieldDefinition::TYPE_CHECKBOX => -((int) $key),
                default => mb_strtolower($key),
            },
        ];

        if ($key === TaskGrouping::NONE && $nameKey !== null) {
            $entry['orderLast'] = true;
        }

        return $entry;
    }

    /**
     * The order the board's columns are drawn in, as STRINGS, complete.
     *
     * ⚠️ EVERY ELEMENT IS A STRING, AND THAT IS THE WHOLE POINT OF THE
     * `(string)` CASTS. `array_keys()` on a PHP array whose keys are numeric
     * strings answers INTEGERS — PHP casts a numeric-string key to `int` on
     * insertion — while the same array's JSON object keys serialise as
     * strings, always. Shipping the raw `array_keys()` therefore produced the
     * mixed array `["", 25, 26]` for a real board, against a `hiddenLanes`
     * that is a list of strings, so `===` answered false for exactly the
     * section lanes. {@see \App\Services\TaskGrouping}'s `byName()` guards the
     * same trap on its own side and says why: "a label or a board called
     * '2026' is an INTEGER key by the time array_keys() answers."
     *
     * ⚠️ AND UNDER SECTION GROUPING IT IS NOT `array_keys($lanes)` AT ALL.
     * {@see MineArea::fromSections()} emits a lane only for a section the
     * grouping actually produced, but `board.blade.php:150-166` draws the
     * unsectioned column unconditionally and then iterates EVERY `$sections`
     * row, taking `$bySection[id] ?? []` — so a board with three sections and
     * cards in one of them draws four columns while `$lanes` names one. The
     * key would then mean "the complete order" under a derived grouping and
     * "some of it" under section, which is the one thing {@see MineArea} says
     * the single shape exists to prevent.
     *
     * So the section arm is built from `sections` — the same rows the board's
     * own `sections` prop carries, in the same order — with `''` in front for
     * the bucket that has no row to carry an order and never can
     * (`board.blade.php:158-163`). An id here with no `byArea` entry is an
     * EMPTY lane, which is a real and ordinary state and exactly what Blade's
     * `?? []` draws.
     *
     * @param array<string, mixed> $data
     * @param array<string, array<string, mixed>> $lanes {@see self::boardLanes()}'s own return, so
     *        this method never re-groups anything.
     * @return array<int, string>
     */
    private function laneOrder(array $data, array $lanes): array
    {
        $grouping = $data['grouping'] ?? null;

        if ($grouping instanceof TaskGrouping && !$grouping->isSection()) {
            return array_map(static fn ($key): string => (string) $key, array_keys($lanes));
        }

        $order = [''];

        foreach ($data['sections'] ?? [] as $section) {
            $order[] = (string) (int) $section->id;
        }

        return $order;
    }

    /**
     * @param array<string, mixed> $data
     * @param int $adminId The reader — {@see self::listProps()} and
     *        {@see self::boardProps()} already took it, and this branch needs
     *        it for the same reason they do: a date answer here is said on
     *        the READER's day, and the one shape `$data['readerNow']` can be
     *        absent (a `$data` built by hand) must resolve through
     *        {@see \App\Contracts\HostClock}, never `readerToday()` — FOR
     *        LEAVES ONLY, and its own docblock names this class.
     * @param array<int, Task> $own {@see self::windowedOwnAssigned()} — already inside
     *        {@see self::PAGE_SIZE}.
     * @param array<int, Task> $assigned {@see self::windowedOwnAssigned()}.
     * @return array<string, mixed>
     */
    private function calendarProps(array $data, int $adminId, array $own, array $assigned): array
    {
        // ⚠️ NOT A PLAIN PASS-THROUGH — MEASURED, NOT ASSUMED, TO NEED
        // SLIMMING. Every one of these six keys is built by the controller
        // from CalendarChip::fromTask(), and a first attempt at this method
        // passed them through untouched on the assumption that a
        // hand-written array (not a Task model) had nothing left to cut.
        // Measured: at 500 cards with every seeded task inside the visible
        // window, `byDate` alone was 332,293 bytes — because
        // CalendarChip::fromTask() bakes THREE things into every chip that
        // {@see \App\Services\Mine\TaskWireRow} was built to leave out of a
        // row for the exact same reason:
        //   - `facts` is the WHOLE of TaskSort::facts() — title repeated
        //     under `title-key`, plus creator/label-key/three
        //     timestamps/space-name/workspace-key — a resort.js-only
        //     optimisation for re-placing a chip after a local edit with no
        //     round trip. Nothing about DRAWING a chip reads it.
        //   - `url` is hard-coded `null` on every chip CalendarChip has ever
        //     built (see its own source) — zero information, every time.
        //   - `labels`/`assignee`/`start`/`time`/`minutes`/`context`/`fields`/
        //     `repeats`/`can_edit` are each carried even on their most
        //     common, unremarkable value, the same waste TaskWireRow's own
        //     omit-the-default convention exists to cut.
        // {@see self::slimCalendarStructure()} removes exactly those, walking
        // every one of the six keys rather than one hand-coded shape each,
        // because byDate nests chips under a date, spanChips is a flat list,
        // year nests them under a month AND a day, and all three change if
        // CalendarSpans/CalendarYear/DayAgenda ever do.
        //
        // ⚠️ `labels`, `assignee` AND `context` ALL GET THE SAME "ids, not
        // objects" TREATMENT AS THE ROW — but CalendarChip::fromTask() never
        // puts a label's id, an assignee's id or a space's id on the chip,
        // only names and a resolved context STRING (see its own source), so
        // there is nothing on the chip itself to turn into an id.
        // self::taskFactsById() rebuilds that lookup from the SAME kept
        // `$own`/`$assigned` Task models this request already loaded with
        // `labels` and `assignee` eager — reading them again here costs
        // nothing, they are already in memory — keyed by the chip's own `id`
        // (the task id, unconditionally on every chip CalendarChip builds).
        // `context` becomes `spaceId` exactly as the row's own field does,
        // resolved the same way on the client: against the common
        // `space`/`spaces` keys, never restated here.
        //
        // ⚠️ AND $own/$assigned ARE THE CEILING'S OWN KEPT LISTS, NOT
        // $data['tasks'] — a chip whose task id has no entry in $facts is,
        // by construction, one past self::PAGE_SIZE, which is exactly what
        // lets self::slimCalendarStructure() below tell "past the ceiling"
        // apart from "a Google/subscribed event chip, which carries no task
        // id at all" (see that method's own comment).
        $facts = $this->taskFactsById($adminId, $own, $assigned);
        // ⚠️ THE READER'S OWN DAY, ONCE FOR EVERY CELL BELOW — the same shape
        // {@see self::listGroupsDerived()} and {@see self::boardGroups()} use,
        // and here for the same reason. A date field's answer is said through
        // {@see \App\Services\DueLabel} ("Today", "Tomorrow", a weekday), and
        // `TaskFieldService::display()` used to ask `readerToday()` for itself,
        // once per cell — a second resolution of one person's day on a page
        // that already holds `readerNow`, which is precisely what that
        // helper's docblock names this class as the cautionary tale for.
        $readerNow = $data['readerNow'] ?? null;
        $readerDay = $readerNow instanceof \Illuminate\Support\Carbon
            ? $readerNow
            : \Illuminate\Support\Carbon::instance(app(\App\Contracts\HostClock::class)->nowFor($adminId));
        // Each custom field can be selected independently, including answers
        // without a colour. IDs use the same canonical definitions as /mine.
        foreach ($facts as $taskId => &$taskFacts) {
            $taskFacts['detailFields'] = [];
            foreach (($data['fields'] ?? []) as $field) {
                $answer = $data['fieldValues'][$taskId][(int) $field->id] ?? null;
                if ($answer === null || $answer === '') {
                    continue;
                }
                $taskFacts['detailFields'][] = [
                    'id' => (int) $field->id,
                    'name' => $field->name,
                    'value' => TaskFieldService::display($field->type, (string) $answer, $readerDay),
                    'color' => $data['colourMap'][(int) $field->id]['colors'][$answer] ?? null,
                ];
            }
        }
        unset($taskFacts);

        // ⚠️ FIX ROUND, server review finding 8 — `byDate`/`spanRows`/
        // `spanChips`/`barChips` ARE OMITTED ENTIRELY ON `day`/`days`, NOT
        // MERELY SLIMMED. `MyTasksScaleTest` measured `days&span=14` at
        // 206,155 bytes against the 200 kB Inertia budget, and these four
        // structures alone were 64,030 of it (`byDate` 32,655 + `barChips`
        // 17,492 + `spanRows` 10,740 + `spanChips` 3,143) — paid on every
        // agenda response for four objects nothing on that page ever opens:
        // `AgendaHost.tsx` reads none of the four; only `CalendarHost.tsx`
        // does (`:429`, `:924`, `:930-945`), and `Mine.tsx` renders it for
        // `year|month|week` only. `resources/js/web/app/mine/props.ts`'s own
        // `MineCalendarProps` types all four `?:` for exactly this reason —
        // see its docblock on `byDate`. `calendarRelevance()` above (called
        // from `windowedOwnAssigned()`, BEFORE this method runs) reads the
        // CONTROLLER's raw `$data['spanRows']`/`$data['spanChips']`, never
        // this method's own trimmed `$payload`, so omitting these four wire
        // keys cannot starve a seat any row needs.
        $omitsGrid = self::omitsGrid($data['calendar'] ?? null);

        // ⚠️ COMPUTED EXPLICITLY, BEFORE THE GENERIC LOOP BELOW —
        // dev-docs/2026-09-09-pijuapp-my-tasks.md §2's second finding:
        // `CalendarSpans::lanes()` (`spanRows`) and `::covering()`
        // (`spanChips`) both give every segment, spacer and covered day the
        // WHOLE chip, so a bar crossing five days serialises it about five
        // times, in EACH structure. self::dedupedSpanRows()/
        // self::dedupedSpanChips() replace an embedded chip with an
        // `id` reference into `$barChips`, filled in by REFERENCE across
        // BOTH calls — every bar both structures ever carry comes from the
        // SAME `$clipped` list in `CalendarSpans::plan()`, so one dictionary
        // shared between them, rather than one per structure, is what makes a
        // bar cost one chip rather than two. Computed OUTSIDE the loop, in
        // this fixed order, rather than relying on `spanRows` sorting before
        // `spanChips` in self::PROPS_BY_VIEW['calendar'] — see
        // self::dedupedSpanRows()'s own docblock for why only ITS chips are
        // ever full-fidelity (never time/minutes-nulled), which is what makes
        // seeding the dictionary from it, always, the correct choice.
        //
        // ⚠️ SKIPPED ENTIRELY ON A CLOCK WINDOW — neither structure is going
        // to survive into `$payload` below, and a day/days response has no
        // bars of its own to dedupe against (`agenda`/`daysAgenda` carry
        // their own chips full-fidelity, never a `spanRows`/`spanChips`
        // reference).
        $barChips = [];
        $spanRows = $omitsGrid ? [] : $this->dedupedSpanRows($data['spanRows'] ?? [], $facts, $barChips);
        $spanChips = $omitsGrid ? [] : $this->dedupedSpanChips($data['spanChips'] ?? [], $facts, $barChips);

        $payload = [];

        foreach (self::PROPS_BY_VIEW['calendar'] as $key) {
            // ⚠️ THE SAME CONSTANT self::fetchMoreOnly() SUBTRACTS — see
            // self::GRID_ONLY_KEYS. A fifth key joins both by joining it.
            if ($omitsGrid && in_array($key, self::GRID_ONLY_KEYS, true)) {
                continue;
            }

            // ⚠️ ZERO BYTES, NOT NULL. The controller sets `$data['overdue']`
            // only when the reader's Arrange asks for it — see
            // MyTasksController/SpaceController's own note — so the KEY
            // itself must be absent from a response that never built it,
            // the same "not chosen" answer `undated` never gets to give.
            if ($key === 'overdue' && !array_key_exists('overdue', $data)) {
                continue;
            }

            // Same for the Agenda list's map: only a schedule page builds it.
            if ($key === 'scheduleByDate' && !array_key_exists('scheduleByDate', $data)) {
                continue;
            }

            $payload[$key] = match ($key) {
                'spanRows' => $spanRows,
                'spanChips' => $spanChips,
                'barChips' => $barChips,
                // ⚠️ CLIPPED TO THE GRID FIRST — CalendarSpans::plan() (called
                // BEFORE this method, from windowedOwnAssigned()) buckets EVERY
                // dated task under its own due date, whole page, every month
                // included (self::calendarRelevance()'s own note above has the
                // full account) — now that an overdue task can be SEATED at
                // all, an out-of-window `byDate` key would ship a chip for
                // every one of them a second time, never drawn by any grid
                // (`my-tasks.blade.php`/`CalendarHost.tsx` only ever read
                // `byDate[cellDate]` for a date their own grid draws). Clipped
                // with the SAME date-string bounds self::calendarRelevance()
                // reads the window by, so a padding day the grid itself draws
                // (inside `gridStart`..`gridEnd`) is never touched.
                'byDate' => $this->slimCalendarStructure(
                    $this->clipByDateToGrid($data['byDate'] ?? null, $data['calendar'] ?? null),
                    $facts
                ),
                default => $this->slimCalendarStructure($data[$key] ?? null, $facts),
            };
        }

        // ⚠️ agenda/daysAgenda's OWN COUNTS ARE STALE THE MOMENT A CHIP IS
        // DROPPED ABOVE — an adversarial review of stage 0b's own measurement
        // found this: DayAgenda::from() computes `count`/`earlyCount`/
        // `lateCount` (and MultiDayAgenda computes a per-day `count`) from
        // EVERY chip it is handed, before self::slimCalendarStructure() could
        // drop any of them past the ceiling — so a day whose only early-band
        // task just got dropped could still ship `earlyCount: 1`, and a chip
        // list of one could ship `count: 2`. Recomputed here, once, against
        // what actually survived — {@see DayAgenda::recount()} and
        // {@see MultiDayAgenda::recountDays()} are NEW, ADDITIVE methods on
        // those two classes rather than changes to `from()`/`forDays()`
        // themselves, which the Blade page still calls unmodified.
        //
        // The multi-day fold strips consume the window totals too, so
        // recount them from the surviving chips along with each day's count.
        if (is_array($payload['agenda'] ?? null)) {
            $payload['agenda'] = DayAgenda::recount($payload['agenda']);
        }
        if (is_array($payload['daysAgenda'] ?? null)) {
            $payload['daysAgenda'] = MultiDayAgenda::recountDays($payload['daysAgenda']);
        }

        // A day whose only chips were unseated above is no day at all in a
        // list — the same staleness recount() mends for the agenda.
        if (is_array($payload['scheduleByDate'] ?? null)) {
            $payload['scheduleByDate'] = array_filter($payload['scheduleByDate'], static fn ($chips): bool => $chips !== []);
        }

        // ⚠️ `year` IS DELIBERATELY LEFT COMPUTED OVER THE FULL, UNCAPPED
        // TASK SET — a decision, not an oversight. Unlike every other
        // structure in this method's loop, {@see \App\Services\CalendarYear::build()}
        // carries no per-task chips at all: a month's `cells` hold only
        // `{day, key, label, count, level, today}` — integers, never a task
        // id — so there is nothing here for self::slimCalendarStructure() to
        // find and nothing a client could dereference against a `tasks` row
        // that is not there. The "do not create orphaned references" rule
        // this revision otherwise follows throughout has nothing to bite on.
        // Recomputing the counts from only the kept $own/$assigned tasks
        // would need CalendarYear::build() re-run here from scratch (it is
        // fed by the CONTROLLER's own $taskChips, not by Task models this
        // class holds) and would make the year's whole POINT — a bird's-eye
        // density signal for a workload too large to page through — UNDER-
        // report exactly the reader whose year is busy enough to need it:
        // the one case a capped list already cannot show comfortably. So the
        // heat map keeps counting every seeded due date, truncated or not;
        // `truncated`/`ceiling` in self::commonProps() are what say the ROWS
        // beneath it are capped, and a future screen can word that caveat
        // beside the year without this class lying about the count itself.
        $payload['people'] = $this->peopleFor($own, $assigned);

        // ⚠️ SHIPPED AS A PROP, THE {@see self::fetchMoreOnly()} PRECEDENT —
        // dev-docs/2026-09-26-calendar-scroll-and-arrange.md §3 A: the page
        // store's `step()` reads this off the response it already holds
        // rather than re-deriving {@see self::calendarPageOnly()} in
        // TypeScript, exactly why `fetchMoreOnly` rides the wire instead of
        // being retyped client-side.
        $payload['calendarPageOnly'] = self::calendarPageOnly($data['calendar'] ?? null);

        return $payload;
    }

    /**
     * Per-task facts a calendar chip names by value today (a label's name
     * and colour, an assignee's name, a resolved space "context" string) but
     * has no id for at all — rebuilt from the Task models this request
     * already eager-loaded `labels`/`assignee`/`space` on, once, rather than
     * inside the per-chip walk.
     *
     * ⚠️ ONLY EVER HANDED $own/$assigned FROM {@see self::windowedOwnAssigned()} — see the
     * call site. A chip whose task id is absent here is, by construction,
     * past {@see self::PAGE_SIZE}, which is what
     * {@see self::slimCalendarStructure()} drops it on.
     *
     * @param iterable<Task> ...$taskLists
     * @return array<int, array{labelIds: array<int,int>, assignedTo: int|null, spaceId: int}>
     */
    private function taskFactsById(int $adminId, iterable ...$taskLists): array
    {
        $out = [];

        foreach ($taskLists as $tasks) {
            self::loadShownSpaces($tasks, $adminId);

            foreach ($tasks as $task) {
                $out[(int) $task->id] = [
                    'labelIds' => $task->labels->map(fn ($label): int => (int) $label->id)->all(),
                    'assignedTo' => $task->assigned_to === null ? null : (int) $task->assigned_to,
                    // ⚠️ THE ROW'S OWN `spaceId`, so one task never carries two
                    // board ids — and never a private home's.
                    'spaceId' => TaskWireRow::shownSpaceIdFor($task, $adminId),
                ];
            }
        }

        return $out;
    }

    /**
     * Recursively slims every CalendarChip::fromTask()-shaped array found at
     * any depth inside $value — see the long comment on
     * {@see self::calendarProps()} for why this must walk rather than know
     * each of the six calendar keys' own nesting. Also DROPS a task chip
     * whose id is not in $facts, which is how the ceiling reaches calendar:
     * unlike list/board/timeline, none of calendar's rows are
     * {@see \App\Services\Mine\TaskWireRow}, so the only way to bring it
     * under budget is fewer chips, not shorter ones.
     *
     * ⚠️ `$item['id'] !== null` GUARDS THE DROP — {@see \App\Services\GoogleEventChip}
     * and {@see \App\Services\SubscribedEventChip} BOTH set `can_edit` and
     * `facts` on every chip they build (so {@see self::looksLikeCalendarChip()}
     * is true for them too) but their `id` is always `null` — "that is the
     * whole of read-only", their own docblocks say. Without this guard every
     * calendar-feed event would look like a task past the ceiling and vanish;
     * with it they fall straight through to {@see self::slimCalendarChip()}'s
     * existing `$facts === null` branch exactly as before this revision.
     *
     * ⚠️ A Collection IS AN ARRAY THAT HAS NOT BEEN ASKED YET. `undated`
     * (MyTasksController:1014) is built through `TaskSort::sort()`'s
     * Collection chain (`->filter()->map()->values()`) — the only one of the
     * remaining {@see MineWire::PROPS_BY_VIEW}['calendar'] keys that is not
     * already a plain PHP array by the time it reaches here; `byDate`
     * (CalendarSpans), `agenda`/`daysAgenda` (DayAgenda, MultiDayAgenda) and
     * `year` (CalendarYear) are all pure array-in-array-out classes (see
     * their own docblocks). Left unhandled, `is_array($value)` was false for
     * a Collection, so `undated` skipped both the slimmer AND the ceiling:
     * every undated chip shipped its raw `facts`/`url`/`color`, the assignee
     * object and the label name/colour objects, and one past
     * {@see MineWire::PAGE_SIZE} was never dropped. Normalised ONCE, at both
     * places this method meets a value — the top of a call and inside the
     * loop over a nested one — rather than a second `instanceof Collection`
     * arm at every call site that walks a value too.
     *
     * ⚠️ `spanRows`/`spanChips` NO LONGER FLOW THROUGH HERE — REVISED, see
     * {@see self::calendarProps()}'s own note. `CalendarSpans::lanes()`'s two
     * wrapper shapes (`{chip, cells, starts, ends}` and
     * `{chip, continues: true}`) used to be walked and slimmed generically by
     * this method, which is also where a duplicated bar chip used to be
     * duplicated on the WIRE too — every occurrence slimmed independently, in
     * place. {@see self::dedupedSpanRows()} and {@see self::dedupedSpanChips()}
     * now own both structures end to end (including the null-in-place rule
     * for a dropped lane slot this method used to apply), so nothing here
     * needs to recognise a wrapped chip any more — every remaining key this
     * method ever sees (`byDate`, `undated`, `agenda`/`daysAgenda`'s
     * `allDay`/`timed`) carries a chip flat, never wrapped.
     *
     * @param mixed $value
     * @param array<int, array{labelIds: array<int,int>, assignedTo: int|null, spaceId: int}> $facts
     *        Task id => facts, {@see self::taskFactsById()} — built ONLY from
     *        the kept own/assigned lists, so its keys ARE the kept task ids.
     * @return mixed
     */
    private function slimCalendarStructure($value, array $facts)
    {
        if ($value instanceof \Illuminate\Support\Collection) {
            $value = $value->values()->all();
        }

        if (!is_array($value)) {
            return $value;
        }

        if ($this->looksLikeCalendarChip($value)) {
            // ⚠️ NULL-GUARDED — REVISED, dev-docs/2026-09-09-pijuapp-my-tasks.md
            // §2.2's own finding: `$facts[$value['id']]` with no check that
            // `$value['id']` is not itself null logged one PHP 8.5 deprecation
            // per Google/subscribed calendar-feed chip (their `id` is always
            // null — see GoogleEventChip/SubscribedEventChip's own docblocks).
            // Same guard {@see self::dedupedSpanRows()}/{@see self::dedupedSpanChips()}
            // already use for the identical lookup.
            return $this->slimCalendarChip(
                $value,
                $value['id'] === null ? null : ($facts[(int) $value['id']] ?? null)
            );
        }

        // ⚠️ RE-INDEXED BELOW IF THIS WAS A LIST — dropping an entry from a
        // sequential array (`undated`, `agenda`'s `allDay`/`timed`) leaves a
        // gap; json_encode() would then ship it as a `{"0":…,"2":…}` OBJECT
        // instead of a JS array, which is not the shape any of these
        // structures had before a chip inside them could be dropped at all.
        // An associative one (`byDate` itself, keyed by date string) has no
        // such trap — removing a key from it is exactly what PHP's arrays
        // already do for any other omitted key on this wire.
        $wasList = array_is_list($value);

        foreach ($value as $key => $item) {
            if ($item instanceof \Illuminate\Support\Collection) {
                $item = $item->values()->all();
            }

            if (!is_array($item)) {
                continue;
            }

            if ($this->looksLikeCalendarChip($item)
                && $item['id'] !== null
                && !array_key_exists((int) $item['id'], $facts)
            ) {
                unset($value[$key]);
                continue;
            }

            $value[$key] = $this->slimCalendarStructure($item, $facts);
        }

        return $wasList ? array_values($value) : $value;
    }

    /**
     * `can_edit` and `facts` together are CalendarChip::fromTask()'s own
     * fingerprint — both are written on EVERY chip it has ever built,
     * unconditionally, and neither key is used anywhere else in the six
     * calendar structures (day cells, month grids and lane-packing rows all
     * key by date strings and integers, never by these two words together).
     *
     * @param array<string, mixed> $value
     */
    private function looksLikeCalendarChip(array $value): bool
    {
        return array_key_exists('can_edit', $value) && array_key_exists('facts', $value);
    }

    /**
     * @param array<string, mixed> $chip
     * @param array{labelIds: array<int,int>, assignedTo: int|null, spaceId: int}|null $facts
     *        This chip's task's facts, or null for one of two reasons: a
     *        Google/subscribed event chip, whose `id` is always null and so
     *        was never looked up at all (the caller,
     *        {@see self::slimCalendarStructure()}, only drops a chip whose id
     *        is a NON-null miss — an event's null id skips that check
     *        entirely and reaches here for exactly this fallback); or a task
     *        chip whose task really is missing from `$facts` despite an id —
     *        should not happen, since self::slimCalendarStructure() would
     *        have dropped it first, but a defensive miss falls back to
     *        keeping the chip's original {name, color}/{name,
     *        initials}/context-string values rather than silently dropping
     *        what it says about labels, assignee or space.
     * @return array<string, mixed>
     */
    private function slimCalendarChip(array $chip, ?array $facts): array
    {
        // The resort.js-only sort key bundle — see the comment on
        // self::calendarProps() — and a hard-coded null, in that order.
        unset($chip['facts'], $chip['url']);

        // ⚠️ 'color' IS A PURE FUNCTION OF 'priority' — ONLY FOR A TASK CHIP.
        // REVISED, dev-docs/2026-09-09-pijuapp-my-tasks.md §2.2's own finding:
        // this used to unset() unconditionally on the claim that
        // CalendarChip::fromTask() sets it from PRIORITY_COLOUR and nothing
        // else (`self::PRIORITY_COLOUR[$task->priority] ?? 'var(--accent)'`)
        // — true of THAT class alone. {@see \App\Services\GoogleEventChip}
        // (`:90`), {@see \App\Services\SubscribedEventChip} and
        // {@see \App\Services\TimeBlockChip} (`:137`) all carry their OWN
        // colour (a calendar's, or a neutral tone) and all three set
        // `priority => ''` — a task's priority is never an empty string
        // (CalendarChip::fromTask() casts it: `(string) $task->priority`) —
        // so an empty priority is exactly the three classes' own tell that
        // `color` is NOT derivable here and unsetting it unconditionally lost
        // it for every Google/subscribed/time-block chip: five Google
        // calendars used to draw in one accent colour, with no way to tell
        // them apart, because the colour was nowhere else on the wire.
        if (($chip['priority'] ?? '') !== '') {
            unset($chip['color']);
        }

        foreach (['start', 'time', 'minutes'] as $key) {
            if (($chip[$key] ?? null) === null) {
                unset($chip[$key]);
            }
        }

        if ($facts !== null) {
            // Ids into dictionaries already on the wire — `labels` (common,
            // shared with the filter panel), `people` (this payload's own,
            // see self::calendarProps()) and `space`/`spaces` (common) —
            // instead of a name-and-colour pair, a name-and-initials pair
            // and a resolved context string, each repeated on every chip
            // that carries one.
            unset($chip['labels'], $chip['assignee'], $chip['context']);

            if ($facts['labelIds'] !== []) {
                $chip['labelIds'] = $facts['labelIds'];
            }
            if ($facts['assignedTo'] !== null) {
                $chip['assignedTo'] = $facts['assignedTo'];
            }
            $chip['spaceId'] = $facts['spaceId'];
        } else {
            foreach (['labels', 'assignee', 'context'] as $key) {
                if (($chip[$key] ?? null) === null || $chip[$key] === []) {
                    unset($chip[$key]);
                }
            }
        }

        if (isset($facts['detailFields'])) {
            $chip['fields'] = $facts['detailFields'];
        }

        if (($chip['fields'] ?? []) === []) {
            unset($chip['fields']);
        }
        if (($chip['repeats'] ?? false) === false) {
            unset($chip['repeats']);
        }
        // ⚠️ OMITTED ON FALSE, NOT ON TRUE — TaskWireRow's own `canEdit` rule,
        // for the same reason: a write-affordance flag fails closed on a
        // missing key, never open.
        if (($chip['can_edit'] ?? false) === false) {
            unset($chip['can_edit']);
        }
        // Matches TaskWireRow's own two defaults exactly, so a client already
        // treating an absent `k`/`p` as "task"/"medium" on a row needs no
        // second rule for a chip.
        if (($chip['type'] ?? 'task') === 'task') {
            unset($chip['type']);
        }
        if (($chip['done'] ?? false) === false) {
            unset($chip['done']);
        }
        if (($chip['priority'] ?? 'medium') === 'medium') {
            unset($chip['priority']);
        }
        if (($chip['rank'] ?? null) === null) {
            unset($chip['rank']);
        }

        return $chip;
    }

    /**
     * `spanRows` — {@see \App\Services\CalendarSpans::lanes()}'s own lane
     * strip — with every wrapper's `chip` replaced by an `id` into
     * `$barChips`, so a bar crossing several days serialises its chip once
     * rather than once per lane wrapper. See {@see self::calendarProps()}'s
     * own note on why `$barChips` is filled in BY REFERENCE, shared with
     * {@see self::dedupedSpanChips()}.
     *
     * ⚠️ THE GEOMETRY IS UNTOUCHED. `cells`, `starts`, `ends`, `continues`
     * and the lane POSITION itself all arrive exactly as
     * {@see self::slimCalendarStructure()} used to leave them — including a
     * dropped (past-the-ceiling) lane becoming `null` IN PLACE, never a
     * removed index: {@see \App\Services\CalendarSpans::lanes()}'s own
     * docblock is explicit that two bars crossing the same week keep the
     * same vertical position in every cell they pass through, and
     * `array_values()` re-indexing this per-day list would break every OTHER
     * lane after the dropped one. Only the (repeated) `chip` sub-key becomes
     * a (shared) `id`.
     *
     * ⚠️ THIS IS WHERE `$barChips` GETS ITS FULL-FIDELITY CHIP — ALWAYS SEED
     * FROM HERE, NEVER FROM {@see self::dedupedSpanChips()}. `segment()`'s
     * and the `continues` wrapper's `chip` are both the SAME `$bar['chip']`
     * {@see \App\Services\CalendarSpans::plan()} built from — never a copy
     * with `time`/`minutes` overwritten, which is what
     * {@see \App\Services\CalendarSpans::covering()} does for every day a bar
     * crosses that is not its due day. Seeding the dictionary from a
     * NON-due-day `spanChips` occurrence instead would bake a wrongly-nulled
     * clock into the one chip every other reference resolves against — this
     * method is called BEFORE {@see self::dedupedSpanChips()}
     * ({@see self::calendarProps()}'s own call order, not
     * {@see self::PROPS_BY_VIEW}'s array order) specifically so that never
     * happens: every bar is seeded here first, full-fidelity, and
     * `dedupedSpanChips()` only ever fills a gap that should not exist.
     *
     * @param array<string, array<int, array<string, mixed>|null>> $rows
     *        `$data['spanRows']` — `CalendarSpans::lanes()`'s own return.
     * @param array<int, array{labelIds: array<int,int>, assignedTo: int|null, spaceId: int}> $facts
     *        {@see self::taskFactsById()}.
     * @param array<int, array<string, mixed>> $barChips By reference — filled
     *        in, keyed by task id, the first time each bar is seen.
     * @return array<string, array<int, array<string, mixed>|null>>
     */
    private function dedupedSpanRows(array $rows, array $facts, array &$barChips): array
    {
        foreach ($rows as $date => $lanes) {
            if ($lanes instanceof \Illuminate\Support\Collection) {
                $lanes = $lanes->values()->all();
            }

            if (!is_array($lanes)) {
                continue;
            }

            foreach ($lanes as $laneIndex => $wrapper) {
                // A `null` lane (nothing crosses this day in it) carries no
                // chip and needs no change — left exactly as it is.
                if (!is_array($wrapper)) {
                    continue;
                }

                $chip = $wrapper['chip'] ?? null;

                if (!is_array($chip) || !$this->looksLikeCalendarChip($chip)) {
                    continue;
                }

                $id = $chip['id'] ?? null;

                if ($id !== null && !array_key_exists((int) $id, $facts)) {
                    // ⚠️ null, NOT unset — see this method's own docblock:
                    // this wrapper occupies a lane position that must survive
                    // even when its chip does not.
                    $lanes[$laneIndex] = null;

                    continue;
                }

                if ($id === null) {
                    // A Google/subscribed bar — no stable id to dedupe by
                    // (their own `id` is always null; see
                    // GoogleEventChip/SubscribedEventChip's docblocks), and
                    // rare enough — this page's own scale fixture leaves them
                    // unseeded — to stay embedded, slimmed in place exactly as
                    // self::slimCalendarStructure() used to leave it.
                    $wrapper['chip'] = $this->slimCalendarChip($chip, null);
                    $lanes[$laneIndex] = $wrapper;

                    continue;
                }

                $taskId = (int) $id;

                if (!isset($barChips[$taskId])) {
                    $barChips[$taskId] = $this->slimCalendarChip($chip, $facts[$taskId] ?? null);
                }

                unset($wrapper['chip']);
                $wrapper['id'] = $taskId;
                $lanes[$laneIndex] = $wrapper;
            }

            $rows[$date] = $lanes;
        }

        return $rows;
    }

    /**
     * `spanChips` — {@see \App\Services\CalendarSpans::covering()}'s own
     * per-day bar list — with every real-task entry replaced by a lone
     * `{id: taskId}` reference into the SAME `$barChips` dictionary
     * {@see self::dedupedSpanRows()} fills.
     *
     * ⚠️ THE PER-DAY `time`/`minutes` NULLING SURVIVES AS A DERIVED FACT, NOT
     * A SHIPPED ONE. `covering()` hands every day but a bar's due day a copy
     * with `time`/`minutes` forced to null — a bar reads as "all day" on the
     * days it merely crosses and keeps its clock only where it is actually
     * due. A single reference cannot carry two different `time`s for one
     * chip, so it carries none: every bar `covering()` is ever handed has a
     * `due` ({@see \App\Services\CalendarSpans::isBar()} requires one), so a
     * client comparing the day this reference is filed under to the
     * dictionary entry's own `due` (`$barChips[taskId]['due']`) recovers
     * exactly the fact `covering()` used to bake in on every occurrence — due
     * day: read the dictionary's own `time`/`minutes`; any other day: all
     * day, whatever the dictionary says.
     *
     * ⚠️ DROPPED ENTRIES ARE REMOVED, NOT NULLED — unlike `spanRows`, a
     * `spanChips` day is a plain LIST with no lane position to protect (see
     * {@see self::slimCalendarStructure()}'s own note on re-indexing), so a
     * past-the-ceiling chip is simply left out and the list re-indexed, the
     * same as `byDate`/`undated` always were.
     *
     * @param array<string, array<int, array<string, mixed>>> $covering
     *        `$data['spanChips']` — `CalendarSpans::covering()`'s own return.
     * @param array<int, array{labelIds: array<int,int>, assignedTo: int|null, spaceId: int}> $facts
     * @param array<int, array<string, mixed>> $barChips By reference — see
     *        self::dedupedSpanRows()'s own docblock for why THAT method,
     *        never this one, is what should seed a task id's first entry.
     * @return array<string, array<int, array<string, mixed>>>
     */
    private function dedupedSpanChips(array $covering, array $facts, array &$barChips): array
    {
        foreach ($covering as $date => $chips) {
            if ($chips instanceof \Illuminate\Support\Collection) {
                $chips = $chips->values()->all();
            }

            if (!is_array($chips)) {
                continue;
            }

            $kept = [];

            foreach ($chips as $chip) {
                if ($chip instanceof \Illuminate\Support\Collection) {
                    $chip = $chip->values()->all();
                }

                if (!is_array($chip) || !$this->looksLikeCalendarChip($chip)) {
                    continue;
                }

                $id = $chip['id'] ?? null;

                if ($id !== null && !array_key_exists((int) $id, $facts)) {
                    // Past the ceiling — dropped and re-indexed, exactly as
                    // self::slimCalendarStructure() already does for
                    // byDate/undated/agenda's own lists.
                    continue;
                }

                if ($id === null) {
                    $kept[] = $this->slimCalendarChip($chip, null);

                    continue;
                }

                $taskId = (int) $id;

                // ⚠️ NEVER SEEDS FROM A NON-DUE-DAY ENTRY — see this method's
                // own docblock. self::dedupedSpanRows() already ran (see
                // self::calendarProps()'s call order) and seeded every real
                // bar; this only fills a gap that should not exist.
                if (!isset($barChips[$taskId])) {
                    $barChips[$taskId] = $this->slimCalendarChip($chip, $facts[$taskId] ?? null);
                }

                $kept[] = ['id' => $taskId];
            }

            $covering[$date] = $kept;
        }

        return $covering;
    }

    /**
     * @param array<string, mixed> $data
     * @param array<int, Task> $own {@see self::windowedOwnAssigned()} — already inside
     *        {@see self::PAGE_SIZE}.
     * @param array<int, Task> $assigned {@see self::windowedOwnAssigned()}.
     * @return array<string, mixed>
     */
    private function timelineProps(array $data, int $adminId, array $own, array $assigned): array
    {
        $ctx = $this->rowContext($data);
        $kept = $this->idSet(array_merge($own, $assigned));

        // ⚠️ subtasksByParent ONLY — no allSubtasksByParent, no promoted*.
        // Both concepts are list-only: the controller computes them behind
        // `if ($view === 'list')` alone, so on a real `?view=timeline` hit
        // they arrive here already empty. timeline.blade.php still reads
        // `$subtasksByParent` (to nest a child's bar under its parent's row)
        // so the KEY stays; there is simply nothing in it today.
        //
        // ⚠️ STILL EAGER, DELIBERATELY — dev-docs/2026-09-09-pijuapp-my-tasks.md's
        // CEILING=500 round deferred list's own equivalent call (see
        // self::listProps()) but NOT this one. Read end to end,
        // timeline.blade.php draws a kept parent's direct children as
        // permanent Gantt rows: no `hidden`, no twisty, no `aria-expanded` —
        // a child's bar is simply part of the chart the instant its parent's
        // is. Deferring it the way list's branch is deferred would not be an
        // opt-in click cost; it would be bars missing from the first paint,
        // which is the exact regression this round exists to avoid. Nothing
        // measured here changes timeline's own byte cost.
        [$subtasks, $subtasksByParent, ] = $this->subtaskStructures($data, $ctx, $adminId, $kept);

        // ⚠️ THE SAME UNION self::listProps() NAMES $subtreeIds — $kept's
        // top-level ids plus every descendant id just shipped into
        // `$subtasks`. A child's bar is a permanent row on this view, and
        // `fieldValues` below has to answer for it too.
        $subtreeIds = $kept + array_fill_keys(array_keys($subtasks), true);

        return [
            'tasks' => $this->rowsFor($own, $ctx, $adminId),
            'assignedGroup' => ['tasks' => $this->rowsFor($assigned, $ctx, $adminId)],
            // ⚠️ THE THIRD ARGUMENT IS WHAT STAGE 5 MADE NECESSARY, and it is
            // the same fix {@see self::listProps()} already carries. The
            // timeline draws a kept parent's direct children as permanent
            // rows, so a child's assignee disc resolves through this
            // dictionary exactly as a top-level row's does — and a child
            // assigned to somebody nobody on the page's own two arms is
            // assigned to was simply MISSING from it. Drawn as an empty cell,
            // found in a browser beside the Blade chart, which showed the
            // disc. Before decision 2 the timeline drew no child rows at all,
            // which is why this could not have bitten earlier.
            'people' => $this->peopleFor($own, $assigned, $this->flatten($data['subtasksByParent'] ?? [])),
            'sections' => $this->slimSections($data['sections'] ?? []),
            'columnOrder' => $data['columnOrder'] ?? [],
            // ⚠️ NEITHER `fields` NOR `colourMap` IS KEYED BY TASK ID — see
            // the same note on self::listProps(). `fieldValues` IS, and is
            // narrowed to $subtreeIds for the same reason — a bar drawn for a
            // child needs its own answers, not only its parent's.
            'fields' => $data['fields'] ?? [],
            'fieldValues' => array_intersect_key($data['fieldValues'] ?? [], $subtreeIds),
            'colourMap' => $data['colourMap'] ?? [],
            // ⚠️ ADDED — filters.blade.php:533/filter-people.blade.php:59's
            // assignee/creator dropdowns; see the note on self::listProps().
            'assignable' => $data['assignable'] ?? [],
            // ⚠️ `readerNow` ITSELF MOVED TO self::COMMON_KEYS, REVISED — every
            // view ships it now, not only this one; see that constant's own
            // comment. `window` stays here: it is timeline-only geometry
            // built FROM `readerNow` (`TimelineWindow::from()`,
            // `MyTasksController.php:1046`), not the instant itself.
            'window' => $data['window'] ?? null,
            // ⚠️ DROPPED ONLY WHEN NEITHER END SURVIVED — see
            // self::linksAmongKept()'s own docblock for why "either end" is
            // enough to keep a link, the same contract
            // {@see \App\Services\TaskDependencyService::linksAmong()}
            // already has for a link crossing to a board this page never
            // fetched at all.
            'dependencyLinks' => $this->linksAmongKept($data['dependencyLinks'] ?? [], $kept, $subtasks),
            'subtasks' => $subtasks,
            'subtasksByParent' => $subtasksByParent,
            'subtasksDeeper' => $this->subtasksDeeperFor($data, $subtasksByParent),
        ];
    }

    private function nestedSubtaskCountsFor(array $data, array $keptByParent): array
    {
        // list-subtree.blade.php counts the filtered grandchildren, while
        // the wire deliberately ships only the first level of child rows.
        $tree = $data['subtasksByParent'] ?? [];
        $out = [];
        foreach ($keptByParent as $childIds) {
            foreach ($childIds as $childId) {
                $children = $this->asList($tree[$childId] ?? []);
                if ($children !== []) {
                    $out[(int) $childId] = [
                        'done' => count(array_filter($children, static fn ($child): bool => $child->completed_at !== null)),
                        'total' => count($children),
                    ];
                }
            }
        }

        return $out;
    }

    /**
     * `openSubtaskCounts` — each kept CHILD row's own UNFILTERED open-child
     * count, for the tick's glyph:
     * dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md's table
     * entry for `MineListRow` child (`:2467`). {@see self::subtaskStructures()}
     * drops any `allSubtasksByParent` entry whose PARENT id is not a kept
     * TOP-LEVEL id, so a child's own children never reach the wire under that
     * key and a client counting what it received answers 0 for every child
     * row — the same gap {@see self::subtasksDeeperFor()} closes for the
     * timeline's "N deeper" badge. This reads the CONTROLLER's pre-slim,
     * unfiltered tree (`$data['allSubtasksByParent']`,
     * `MyTasksController.php:782`) directly — no new query, the descendants
     * are already fetched, SoftDeletes already drops the trashed ones, and
     * the walk never runs through `SpaceFilters`, exactly the "unfiltered"
     * the plan's decision asks a tick for. One level down from the child
     * only — a great-grandchild of the top-level task never counts, the same
     * one-level rule {@see self::nestedSubtaskCountsFor()} applies one door up.
     *
     * ⚠️ ZERO OMITTED, LIKE `nestedSubtaskCountsFor()` BESIDE IT — a tick with
     * no open children draws nothing, so a `0` entry would do nothing either.
     *
     * @param array<string, mixed> $data The controller's own payload.
     * @param array<int, array<int, int>> $keptByParent {@see self::subtaskStructures()}'s
     *        pruned map — kept top-level parent id => the child ids this response draws.
     * @return array<int, int> Child task id => its own open (not done, not trashed) child count.
     */
    private function openSubtaskCountsFor(array $data, array $keptByParent): array
    {
        $tree = $data['allSubtasksByParent'] ?? [];
        $out = [];

        foreach ($keptByParent as $childIds) {
            foreach ($childIds as $childId) {
                $grandchildren = $this->asList($tree[$childId] ?? []);
                $open = count(array_filter($grandchildren, static fn ($task): bool => $task->completed_at === null));

                if ($open > 0) {
                    $out[(int) $childId] = $open;
                }
            }
        }

        return $out;
    }

    /**
     * `$deeper` — how many children of its OWN each drawn CHILD row has.
     *
     * `timeline.blade.php:498` is the whole specification:
     * `$deeper = $isChild ? count($subtasksByParent[$task->id] ?? []) : 0`,
     * and the badge beside the name at `:512` prints it. Blade can write that
     * because it reads the CONTROLLER's `$subtasksByParent` —
     * `TaskTree::byParent($descendants)`, every depth. The wire cannot:
     * {@see self::subtaskStructures()} drops any entry whose parent id is not
     * a kept TOP-LEVEL id, so a child's own children never ship, and a client
     * counting what it received answers 0 for every row. It did, in a
     * browser, on 2026-09-11.
     *
     * ⚠️ THE COUNT, NOT THE ROWS. Nothing draws a grandchild — the chart is
     * two levels by construction, exactly as the list is — so shipping the
     * rows would be bytes for something no reader can reach, and shipping
     * them under `subtasksByParent` would additionally break that key's own
     * one-level contract, which the list shares. This is the same answer
     * {@see self::subtreeHeightsFor()} gives the list's indent rule: state the
     * number, keep the rows pruned.
     *
     * ⚠️ ONLY THE CHILDREN THIS RESPONSE ACTUALLY DRAWS get an entry, and a
     * zero is omitted rather than written — a badge is absent, not `0`, and
     * the map is one small integer per folded branch rather than per row.
     *
     * @param array<string, mixed> $data The controller's own payload.
     * @param array<int, array<int, int>> $keptByParent {@see self::subtaskStructures()}'s
     *        pruned map — parent id => the child ids this response draws.
     * @return array<int, int> Child task id => how many children it has of its own.
     */
    private function subtasksDeeperFor(array $data, array $keptByParent): array
    {
        $tree = $data['subtasksByParent'] ?? [];
        $out = [];

        foreach ($keptByParent as $childIds) {
            foreach ($childIds as $childId) {
                $deeper = count($this->asList($tree[$childId] ?? []));

                if ($deeper > 0) {
                    $out[(int) $childId] = $deeper;
                }
            }
        }

        return $out;
    }

    /**
     * Drop a dependency link only when NEITHER end survived the ceiling —
     * either end alone is enough to keep it, the same "one end may run off
     * the page" contract {@see \App\Services\TaskDependencyService::linksAmong()}
     * already has for a link crossing to a board this page never fetched at
     * all (GanttLinks draws a number on the bar rather than an arrow for
     * exactly that case, per that service's own docblock). A response's own
     * ceiling truncation is not a different kind of "off the page" a client
     * already built to expect that needs telling apart from the cross-board
     * one — but a link where BOTH ends are missing points at nothing this
     * response drew anywhere, on a bar or off it, and is pure bytes for a
     * line nothing can anchor.
     *
     * @param array<int, array{blocker: int, blocked: int}> $links
     * @param array<int, true> $keptTaskIds Top-level ids self::windowedOwnAssigned() kept.
     * @param array<int, array<string, mixed>> $subtasks self::subtaskStructures()'s
     *        own dictionary — descendants of a kept parent.
     * @return array<int, array{blocker: int, blocked: int}>
     */
    private function linksAmongKept(array $links, array $keptTaskIds, array $subtasks): array
    {
        $visible = static fn (int $id): bool => isset($keptTaskIds[$id]) || isset($subtasks[$id]);

        return array_values(array_filter(
            $links,
            static fn (array $link): bool => $visible((int) ($link['blocker'] ?? 0))
                || $visible((int) ($link['blocked'] ?? 0))
        ));
    }

    /**
     * The per-row facts every {@see TaskWireRow} needs that are NOT on the
     * task itself — hoisted once per view-build rather than re-read per row.
     *
     * ⚠️ `readerToday`, ADDED — dev-docs/2026-09-09-pijuapp-my-tasks.md's
     * follow-up round. `$data['readerNow']` is `MyTasksController::mine()`'s
     * own `HostClock::nowFor($adminId)` (`MyTasksController.php:116,1045`),
     * unconditional on every view — never `Carbon::today()`, the server's
     * day, per AGENTS.md. Truncated to START OF DAY here, once, the same way
     * `Carbon::today()` itself is midnight: {@see Task::isOverdue()}'s own
     * comment is explicit that comparing a `due_date` (midnight) against an
     * INSTANT rather than a day boundary calls today's own work overdue from
     * 00:00:01 — the identical trap, one clock later.
     *
     * @param array<string, mixed> $data
     * @return array{editableSpaceIds: array<int,int>, workspaces: array<int,string>, workspaceColumn: bool, readerToday: ?\Illuminate\Support\Carbon, mineLabelIds: array<int, array<int,int>>}
     */
    /**
     * The reader's live pins as models, loaded like the plate's rows.
     *
     * @return array<int, Task>
     */
    private function pinnedTasks(array $data, int $adminId): array
    {
        $personal = app(TaskSpaceService::class)->personalSpaceIds($adminId);
        $pinned = app(MyTaskQuery::class)->pinned($adminId, $personal, $data['filters'] ?? null)->all();

        foreach ($pinned as $row) {
            $row->setAttribute('workspace_name', ($data['workspaceColumn'] ?? false)
                ? (string) (($data['workspaces'] ?? [])[(int) $row->tenant_id] ?? '')
                : '');
        }

        return $pinned;
    }

    private function rowContext(array $data): array
    {
        $readerNow = $data['readerNow'] ?? null;

        return [
            'editableSpaceIds' => $data['editableSpaceIds'] ?? [],
            'workspaces' => $data['workspaces'] ?? [],
            'workspaceColumn' => (bool) ($data['workspaceColumn'] ?? false),
            'readerToday' => $readerNow instanceof \Illuminate\Support\Carbon
                ? $readerNow->copy()->startOfDay()
                : null,
            // ⚠️ A MAP FOR THE WHOLE PAGE, RESOLVED ONCE BY THE CONTROLLER —
            // {@see \App\Services\Mine\MineVocabulary::personalLabelsFor()},
            // one query for every row rather than one per row. Sparse: a
            // task with no personal label has no entry, and `rowFor()` reads
            // the absence as `[]`.
            'mineLabelIds' => $data['mineLabelIds'] ?? [],
            // ⚠️ WHOSE COLLABORATORS COLUMN THIS IS. `/mine` sets nothing
            // and gets false: every row there is already the reader's own
            // work, so `TaskSort::COLLABORATORS` means "other people" and the
            // reader's own disc would be on every row of the assigned arm.
            // {@see \App\Services\Board\BoardWireData::for()} sets it true,
            // because a board's column answers "who is on this card" and
            // leaving the reader out of that answers it wrongly — the drawer
            // has always listed them. See
            // {@see \App\Services\Mine\TaskWireRow::collaboratorIdsFor()}.
            'collaboratorsIncludeReader' => (bool) ($data['collaboratorsIncludeReader'] ?? false),
            'heldDays' => $data['heldDays'] ?? [],
        ];
    }

    /**
     * @param array{editableSpaceIds: array<int,int>, workspaces: array<int,string>, workspaceColumn: bool, readerToday: ?\Illuminate\Support\Carbon} $ctx
     * @param bool $withContext Resolve {@see Space::contextLabel()} for this
     *        row — N11/L20, stage 3's fix round. See {@see self::rowsFor()}'s
     *        own docblock for why this is not simply always true.
     */
    private function rowFor(Task $task, array $ctx, int $adminId, bool $withContext = false): array
    {
        $canEdit = in_array((int) $task->space_id, $ctx['editableSpaceIds'], true);
        $workspaceName = $ctx['workspaceColumn']
            ? (string) ($ctx['workspaces'][(int) $task->tenant_id] ?? '')
            : null;

        // ⚠️ `$task->space` IS EAGER-LOADED, NEVER A QUERY PER ROW — the same
        // relation `$mayEditCard`'s own `$task->space_id` sibling and
        // {@see self::completeSpaces()} already read off these SAME kept Task
        // models ({@see MyTaskQuery::RENDER_RELATIONS}). `?->` fails closed to
        // null (omitted on the wire, see TaskWireRow::toArray()) on the one
        // row whose space is itself gone rather than guessing a label for it.
        // ⚠️ THE BOARD THIS READER CAN SEE, NEVER A PRIVATE HOME — see
        // {@see Task::shownSpace()}.
        $visible = app(TaskAccessService::class)->visibleSpaceIds($adminId);
        $context = $withContext ? $task->shownSpace($visible)?->contextLabel($adminId, $visible) : null;

        // ⚠️ `$withContext` CARRIES BOTH BOARD-ONLY FIELDS, and deliberately
        // one flag rather than two: `context` and `dueDateDisplay` are wanted by
        // exactly the same caller for exactly the same reason — `card.blade.php`
        // draws both and `list-row.blade.php` draws neither — so a second
        // parameter would be two names for one question. Split them the day a
        // view wants one without the other.
        // ⚠️ PASSED IN, NEVER READ OFF THE TASK. A personal label lives in
        // `mine_label_task`, which has no relation on `Task` and no
        // `tenant_id` to scope it — the same "the caller resolves it, the row
        // states it" shape `$workspaceName` and `$context` already take.
        $mineLabelIds = $ctx['mineLabelIds'][(int) $task->id] ?? [];

        $row = TaskWireRow::fromTask(
            $task,
            $canEdit,
            $adminId,
            $workspaceName,
            $ctx['readerToday'],
            $context,
            $withContext,
            $mineLabelIds,
            $ctx['collaboratorsIncludeReader']
        )->toArray();

        // The held list alone: when a snoozed task comes back (`Y-m-d`), or
        // `null` for someday. Absent on every other row.
        if (array_key_exists((int) $task->id, $ctx['heldDays'])) {
            $row['held'] = ['until' => $ctx['heldDays'][(int) $task->id]];
        }

        return $row;
    }

    /**
     * @param iterable<Task> $tasks
     * @param array{editableSpaceIds: array<int,int>, workspaces: array<int,string>, workspaceColumn: bool, readerToday: ?\Illuminate\Support\Carbon} $ctx
     * @param bool $withContext ⚠️ BOARD ONLY — N11/L20, stage 3's fix round,
     *        and a deliberate omission on `list`/`timeline`, not an
     *        oversight. `board.blade.php:88-95` calls `Space::contextLabel()`
     *        UNCONDITIONALLY for every card `/mine`'s board draws (own
     *        section AND the assigned column alike — see that partial's own
     *        comment: *"a board where some cards are labelled and some are
     *        not reads as 'these came from somewhere, those came from
     *        nowhere'"*), which is why {@see self::boardProps()} is the only
     *        caller that passes `true`. `list-row.blade.php` draws a
     *        DIFFERENT, THIRD answer for the identical board — no badge at
     *        all, {@see Space::isPersonal()} — so shipping this string on
     *        every list row would be dead weight `list-row.blade.php`'s own
     *        port has no use for, spent on the view with the LEAST byte
     *        headroom of the four ({@see self::PAGE_SIZE}'s own docblock: list
     *        clears the 163 kB budget by 24.72% at 1,000 cards, the tightest
     *        margin measured). `timeline.blade.php` has no equivalent chip at
     *        all. Left `false` (the default) rather than threaded as `true`
     *        through every call site, so `listProps()`/`timelineProps()`'s
     *        existing `rowsFor($own, $ctx, $adminId)` calls needed no change
     *        to keep this row's context OFF their own responses.
     * @return array<int, array<string, mixed>>
     */
    private function rowsFor(iterable $tasks, array $ctx, int $adminId, bool $withContext = false): array
    {
        self::loadShownSpaces($tasks, $adminId);

        $rows = [];

        foreach ($tasks as $task) {
            $rows[] = $this->rowFor($task, $ctx, $adminId, $withContext);
        }

        return $rows;
    }

    /**
     * What {@see TaskWireRow} and {@see self::rowFor()} read to name a row's
     * board, loaded once per list instead of once per row.
     *
     * ⚠️ A BOARD PAGE LOADS NEITHER `space` NOR `spaces`
     * ({@see \App\Services\Board\BoardTaskQuery::renderRelations()}), so
     * the home's context label and {@see Task::visibilitySpace()} each
     * lazy-loaded `space` per card, and a card reached through a board it was
     * linked onto asked {@see Task::shownSpace()}'s query per card on top.
     * `/mine` already has both: `loadMissing` is free there.
     *
     * ⚠️ `spaces` ONLY FOR A ROW WHOSE HOME THE READER CANNOT SEE, AND ONLY
     * THEIR OWN LISTED BOARDS: that is all `shownSpace()` may answer with, and
     * it is what keeps `visibilitySpace()` from walking onto a private board.
     *
     * @param iterable<Task> $tasks
     */
    private static function loadShownSpaces(iterable $tasks, int $adminId): void
    {
        $tasks = new \Illuminate\Database\Eloquent\Collection(is_array($tasks) ? $tasks : iterator_to_array($tasks, false));

        if ($tasks->isEmpty()) {
            return;
        }

        $tasks->loadMissing('space');

        $visible = app(TaskAccessService::class)->visibleSpaceIds($adminId);
        $linkOnly = $tasks->filter(static fn (Task $task): bool => !$task->relationLoaded('spaces')
            && !in_array((int) $task->space_id, $visible, true));

        if ($linkOnly->isNotEmpty() && $visible !== []) {
            $linkOnly->load(['spaces' => static function ($query) use ($visible): void {
                $query->whereIn('spaces.id', $visible)
                    ->wherePivot('is_listed', true)
                    ->orderByDesc('space_links.is_home')
                    ->orderBy('space_links.id');
            }]);
        }
    }

    /**
     * The assignee AND creator dictionary a row's `assignedTo`/`createdBy` id
     * resolves against — §2.1 point 1's "an assignee disc" applied the same
     * de-duplication its own wording applies to labels: a workspace has far
     * fewer PEOPLE than tasks assigned to (or created by) them, so this is
     * built once per view's payload from whichever rows are actually in it,
     * keyed by id, rather than repeating a name and an avatar URL on every
     * row that shares it.
     *
     * ⚠️ CREATOR JOINED IN, REVISED — dev-docs/2026-09-09-pijuapp-my-tasks.md
     * §2.2/§3's own finding: `TaskSort::MINE_OPTIONS` offers a Creator order
     * and {@see \App\Services\Mine\TaskWireRow} now carries `createdBy` for
     * exactly that, so the dictionary it resolves against has to carry every
     * task's creator too, not only its assignee — the same person, on this
     * page, is very often both. `MyTaskQuery::tasks()` eager-loads `creator`
     * beside `assignee` (see TaskWireRow's own docblock), so reading it here
     * costs no second query.
     *
     * @param iterable<Task> ...$taskLists
     * @return array<int, array{name: string, initials: string, avatarUrl?: string}>
     */
    private function peopleFor(iterable ...$taskLists): array
    {
        $people = [];

        foreach ($taskLists as $tasks) {
            foreach ($tasks as $task) {
                $admins = array_filter([$task->assignee ?? null, $task->creator ?? null]);
                if ($task->relationLoaded('followers') && $task->followers !== null) {
                    foreach ($task->followers as $follower) {
                        $admins[] = $follower;
                    }
                }

                foreach ($admins as $admin) {
                    if ($admin === null || isset($people[(int) $admin->id])) {
                        continue;
                    }

                    // The same "full name, else login handle, else nobody"
                    // rule TaskSort::assigneeKey()/personKey() and every
                    // hand-written card/row assignee cell already follow.
                    $name = trim((string) ($admin->full_name ?? ''))
                        ?: trim((string) ($admin->username ?? ''));

                    $entry = ['name' => $name, 'initials' => PersonInitials::of($name)];
                    $avatarUrl = AvatarService::urlFor((int) $admin->id, $admin->avatar_path ?? null);

                    if ($avatarUrl !== null) {
                        $entry['avatarUrl'] = $avatarUrl;
                    }

                    $people[(int) $admin->id] = $entry;
                }
            }
        }

        return $people;
    }

    /**
     * @param iterable<\App\Models\Section> $sections
     * @return array<int, array<string, mixed>>
     */
    private function slimSections(iterable $sections): array
    {
        $out = [];

        foreach ($sections as $section) {
            $row = ['id' => (int) $section->id, 'name' => (string) $section->name];

            if (($section->description ?? '') !== '') {
                $row['description'] = (string) $section->description;
            }
            if (($section->color ?? '') !== '') {
                $row['color'] = (string) $section->color;
            }
            if ($section->wip_limit !== null) {
                $row['wipLimit'] = (int) $section->wip_limit;
            }
            if ($section->is_done_section) {
                $row['isDone'] = true;
            }

            $out[] = $row;
        }

        return $out;
    }

    /**
     * `subtasksByParent`/`allSubtasksByParent`, id-referenced against a new
     * `subtasks` dictionary — the same treatment as the top-level `tasks`,
     * because a sub-task drawn nested under its parent in the list (and,
     * potentially, under its parent's bar on the timeline) is still a full
     * row: title, due date, labels, all of it. Shipping either map as full
     * Task models would reintroduce exactly the ~2.4 kB-a-row cost §2
     * measured at the top level, one level down.
     *
     * ⚠️ CALLED FROM BOTH `list` AND `timeline`, EAGERLY, THE SAME WAY — a
     * CEILING=500 round briefly had {@see self::listProps()} skip this
     * method entirely (a KEPT parent carried two counts instead of its
     * children's rows, fetched separately on demand) and was reverted,
     * dev-docs/2026-09-09-pijuapp-my-tasks.md's follow-up round; see
     * {@see self::PAGE_SIZE}'s own docblock for why. Both callers now run this
     * over every kept parent on the first paint, for the same reason
     * {@see self::timelineProps()}'s own comment always gave for itself:
     * timeline's bars have no fold to defer behind, and list-inline.js's
     * twisty does not need one either — its rows "came down with the page".
     *
     * ⚠️ A SUBTREE OF A DROPPED PARENT IS DROPPED TOO — THE CEILING'S OWN
     * MEANING FOR A DESCENDANT. Both maps are built by the controller from
     * EVERY task on the page, with no ceiling of its own — an adversarial
     * review of stage 0b's own measurement found this method building a full
     * {@see TaskWireRow} for every descendant of every parent regardless of
     * whether that parent is on this response at all. The decision this
     * revision makes: a parent absent from $keptParentIds is, by
     * construction, one this response does not carry, so it has
     * no row in `tasks`/`assignedGroup.tasks` for a client to nest anything
     * under — shipping its subtree anyway would be a `subtasksByParent` entry
     * naming a parent id the response never mentions elsewhere, which is the
     * "orphaned reference" the ceiling exists to prevent. A subtask of a KEPT
     * parent stays kept whole, with no second, numeric cap on the subtree
     * itself: {@see \App\Services\TaskTree::MAX_DEPTH} already bounds how
     * deep a chain can run, and a page titled "my tasks" bounding how many
     * children ONE row may have is a product decision this revision does not
     * make on its own — the risk is structural (proportional to the already
     * -capped set of surviving parents) rather than a second unbounded read.
     *
     * ⚠️ NOT THE SAME NARROWING `allSubtasksByParent`'s OWN CONTROLLER COMMENT
     * WARNS AGAINST. `MyTasksController::mine()` is explicit that
     * `allSubtasksByParent` must not be narrowed by {@see \App\Services\SpaceFilters}
     * — a DIFFERENT axis (which descendants the reader's own filters would
     * hide) from this one (which PARENTS this wire response is still
     * carrying a row for at all). The Blade payload this class reads from is
     * unchanged either way.
     *
     * @param array<string, mixed> $data
     * @param array{editableSpaceIds: array<int,int>, workspaces: array<int,string>, workspaceColumn: bool, readerToday: ?\Illuminate\Support\Carbon} $ctx
     * @param array<int, true> $keptParentIds Top-level ids this response kept
     *        — {@see self::idSet()} of the SAME $own/$assigned merge every
     *        caller already builds as `$kept`.
     * @return array{0: array<int, array<string,mixed>>, 1: array<int, array<int,int>>, 2: array<int, array<int,int>>}
     */
    private function subtaskStructures(array $data, array $ctx, int $adminId, array $keptParentIds): array
    {
        $dictionary = [];

        $idsByParent = function (array $byParent) use (&$dictionary, $ctx, $adminId, $keptParentIds): array {
            $out = [];

            foreach ($byParent as $parentId => $tasks) {
                if (!isset($keptParentIds[(int) $parentId])) {
                    continue;
                }

                $ids = [];

                foreach ($tasks as $task) {
                    $id = (int) $task->id;
                    $ids[] = $id;

                    if (!isset($dictionary[$id])) {
                        $dictionary[$id] = $this->rowFor($task, $ctx, $adminId);
                    }
                }

                $out[(int) $parentId] = $ids;
            }

            return $out;
        };

        $subtasksByParent = $idsByParent($data['subtasksByParent'] ?? []);
        $allSubtasksByParent = $idsByParent($data['allSubtasksByParent'] ?? []);

        return [$dictionary, $subtasksByParent, $allSubtasksByParent];
    }

    /**
     * `subtreeHeights` — how many levels deep the branch under each row on
     * this response goes: 0 for a leaf, N for a row whose deepest descendant
     * chain runs N levels down. list-dnd.js:1841-1876 reads it (as
     * `data-subtree-height` — list-row.blade.php:180,
     * list-subtree.blade.php:140) to decide whether an INDENT is legal:
     * dragging a row to nest it one level deeper than where it sits.
     *
     * ⚠️ PORTED FROM list.blade.php:288-324's OWN `$subtreeHeight` CLOSURE,
     * SEMANTICS AND ALL — same base case, same recursion, same cycle guard.
     * That closure exists because list-dnd.js used to WALK the rows on
     * screen to answer the same question (`heightOnScreen()`, still there as
     * its fallback for a row rendered without the attribute), which was
     * sound only while the list drew the WHOLE tree; the list draws two
     * levels now (a kept parent plus its direct children —
     * {@see self::subtaskStructures()} below, and list.blade.php's own
     * comment), so that walk reports 0 for a branch four deep and the indent
     * button stays live on a move the server refuses with a 422. Blade's fix
     * was to STATE the number from the server's own tree instead of leaving
     * the browser to infer it from what happens to be on screen; this method
     * is the same fix for the wire, and it is needed for a reason Blade
     * never had: {@see self::subtaskStructures()} above drops any
     * `allSubtasksByParent` entry whose PARENT id is not one of THIS
     * response's kept TOP-LEVEL ids (`if (!isset($keptParentIds[(int)
     * $parentId])) continue;`), so a grandchild's own children never reach
     * `$subtasks`/`allSubtasksByParent` on the wire at ANY depth past one. A
     * client deriving depth from what IS shipped would see a parent's direct
     * child and nothing below it — height 1 for a branch that is really 3,
     * exactly the wrong number for a row the reader can still open two more
     * twisties into once each is fetched.
     *
     * ⚠️ OVER THE RAW, UNFILTERED TREE — `$data['allSubtasksByParent']`, the
     * controller's own `TaskTree::byParent($descendants)`
     * (`MyTasksController.php:659`), never the pruned, id-referenced
     * `$allSubtasksByParent` {@see self::subtaskStructures()} above returns.
     * list.blade.php:303-309's own comment is why: `$subtasksByParent` holds
     * only the rows the reader's FILTERS kept, and a branch narrowed by
     * "hide completed" is genuinely shorter there — a height read off THAT
     * would light the indent button on a row whose REAL branch is already
     * `TaskTree::MAX_DEPTH` deep, and the endpoint would answer that with a
     * 422. list.blade.php falls back to `$subtasksByParent` only for a
     * caller that sends one tree; this method's one caller
     * ({@see self::listProps()}) always sends both, so that fallback is dead
     * here and is not reproduced.
     *
     * ⚠️ NOT ON {@see \App\Services\Mine\TaskWireRow} — that row is shared by
     * every view and only list's own indent-drag ever reads a height.
     *
     * @param array<string, mixed> $data
     * @param array<int, true> $ids Every id this response can draw a ROW
     *        for — {@see self::listProps()}'s own `$subtreeIds`: the kept
     *        top-level ids plus every descendant id
     *        {@see self::subtaskStructures()} shipped into `$subtasks`. A
     *        height for an id this response mentions nowhere else would be a
     *        number with nothing on screen to attach it to.
     * @return array<int, int> Task id => height. ZERO-HEIGHT ROWS ARE
     *         OMITTED — most rows have no children, and a map of zeros is
     *         pure payload for a client that already reads absence as "no
     *         indent guard needed".
     */
    private function subtreeHeightsFor(array $data, array $ids): array
    {
        $tree = $data['allSubtasksByParent'] ?? [];

        // ⚠️ THE SAME RECURSION AS list.blade.php:303-309, $seen AND ALL.
        // $seen is an ordinary BY-VALUE parameter, so every recursive call
        // carries its OWN copy of the ancestor chain rather than one shared
        // across the whole walk — a cycle guard against a hand-edited ring,
        // the same defence `descendantsOf()` already applies on the way IN
        // (`MyTasksController.php:1210-1214`). It is deliberately NOT a
        // memoisation cache: two different ids in $ids can legitimately
        // share no descendant in an ordinary tree, but nothing here proves
        // that against corrupted data, and reusing one id's $seen for
        // another's walk could hide a real ring instead of just walking it
        // twice.
        $height = function (int $taskId, array $seen = []) use (&$height, $tree): int {
            if (isset($seen[$taskId])) {
                return 0;
            }

            $seen[$taskId] = true;
            $tallest = 0;

            foreach ($tree[$taskId] ?? [] as $child) {
                $tallest = max($tallest, 1 + $height((int) $child->id, $seen));
            }

            return $tallest;
        };

        $heights = [];

        foreach (array_keys($ids) as $taskId) {
            $value = $height((int) $taskId);

            if ($value > 0) {
                $heights[(int) $taskId] = $value;
            }
        }

        return $heights;
    }

    /**
     * Every Task model in a parent-keyed map, in one flat list — used by
     * {@see self::listProps()} to widen {@see self::peopleFor()} over
     * `$data['subtasksByParent']`'s own Task models (the CONTROLLER's raw
     * shape, not {@see self::subtaskStructures()}'s id-referenced one, which
     * no longer carries Task objects to flatten).
     *
     * @param array<int, array<int, Task>> $byParent
     * @return array<int, Task>
     */
    private function flatten(array $byParent): array
    {
        $out = [];

        foreach ($byParent as $tasks) {
            foreach ($tasks as $task) {
                $out[] = $task;
            }
        }

        return $out;
    }

    /**
     * Which task ids repeat, as a plain list — `repeatingIds` today is
     * `array<id, bool>`; the value is always true where the key exists at
     * all, so the wire drops the value and ships only the sparse set of ids,
     * exactly as blocked and repeating are both drawn (a chip is either
     * there or `hidden`, never one of several states).
     *
     * @param array<int, mixed> $repeatingIds
     * @return array<int, int>
     */
    private function repeatingIdsOf(array $repeatingIds): array
    {
        return array_values(array_map('intval', array_keys(array_filter($repeatingIds))));
    }

    /**
     * Open-blocker COUNTS only, sparse — card.blade.php and list-row.blade.php
     * both draw `count($blockedIds[$task->id])` and never the blocking ids
     * themselves, so shipping the ids (`TaskDependencyService::openBlockersFor()`'s
     * real shape) would be data no partial reads.
     *
     * @param array<int, mixed> $blockedIds
     * @return array<int, int>
     */
    private function blockedCountsOf(array $blockedIds): array
    {
        $out = [];

        foreach ($blockedIds as $taskId => $blockers) {
            $count = is_countable($blockers) ? count($blockers) : 0;

            if ($count > 0) {
                $out[(int) $taskId] = $count;
            }
        }

        return $out;
    }
}
