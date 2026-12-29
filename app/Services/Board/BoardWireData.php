<?php

namespace App\Services\Board;

use App\Models\Space;
use App\Models\Task;
use App\Services\MyTaskQuery;
use App\Services\MyTaskWindow;
use App\Services\SpaceFilters;
use App\Services\TaskFieldService;
use App\Services\TaskGrouping;
use App\Services\TaskSort;
use App\Services\TaskTree;
use Illuminate\Support\Collection;

/**
 * A board's Blade view data, shaped into the array
 * {@see \App\Services\MineWire::forView()} documents as its input.
 *
 * dev-docs/2026-09-14-pijuapp-board-design.md §1d: `MineWire` needs no
 * variant to serve `/spaces/{space}` — `forView()`'s own contract is "hand me
 * a Blade-shaped array" (`MineWire.php:886-889`) and a board controller that
 * assembles that array is using the class as documented. What a board hands
 * it today is **incomplete**, not different, and the shortfall is eight of the
 * 26 {@see \App\Services\MineWire::COMMON_KEYS} (`scope`, `editableSpaceIds`,
 * `spaces`, `workspaceColumn`, `workspaces`, `workspaceLens`,
 * `rememberSpaceId`, `mineLabels`) plus seven non-common ones
 * (`assignedGroup`, `byArea`, `colourMap`, `openRun`, `blockLogTime`,
 * `pickerSpaceId`, `mineLabelIds`) and one shape divergence (`promoted`) —
 * every one of them filled from the board's own facts here, so that nothing
 * in `MineWire` has to learn that a board exists.
 *
 * ⚠️ **A CALLER-SIDE ADAPTER, AND DELIBERATELY NOT A SUBCLASS OR A FLAG.**
 * `MineWire` is `final` (`:219`), as is every service around it, so
 * subclassing is not a shape this repo has; a `?bool $singleSpace` parameter
 * would put a second meaning inside `COMMON_KEYS`'s one list, which is the
 * drift {@see \Tests\Tasks\MineWirePropsContractTest} exists to prevent; and a
 * sibling `BoardWire` would copy 4,059 lines to change eight defaults. The
 * move this repo actually makes for exactly this problem is a widening on the
 * caller's side of the boundary — {@see \App\Services\SpaceMast::for()}'s
 * `?string $basePath`, {@see \App\Services\SpaceTabStrip::for()}'s
 * `?array $without` (whose docblock at `:44-58` is a written account of this
 * same decision being taken for `/mine`) — and a static builder is the shape
 * both of those take.
 *
 * ⚠️ **EVERY DEFAULT `MineWire` WOULD OTHERWISE APPLY IS SILENT.**
 * `commonProps()` fills a missing common key with `$data[$key] ?? null`
 * (`MineWire.php:1458`) and every other read is `?? []`/`?? null` too. So a
 * board caller that simply did not send one of these keys would get a
 * complete, non-fatal, WRONG response — no exception, no failing test. Four
 * of the fourteen are that failure in its most dangerous form, and each is
 * pinned by {@see \Tests\Tasks\BoardWirePropsContractTest}:
 *
 *   1. **`editableSpaceIds`** — {@see \App\Services\MineWire::rowFor()} decides
 *      a row's own write rights with
 *      `in_array($task->space_id, $ctx['editableSpaceIds'], true)`
 *      (`MineWire.php:3643`). Left to `[]`, EVERY ROW ON THE BOARD COMES BACK
 *      `canEdit: false` — the whole board silently read-only, drag grips and
 *      inline editors gone, the page still perfectly plausible. This is the
 *      single most dangerous default in the port.
 *   2. **`byArea`** — the board's own lanes under section grouping.
 *      {@see \App\Services\MineWire::boardLanes()} reads
 *      `MineArea::fromSections($data['byArea'] ?? [], …)` (`:2623`), so `[]`
 *      is an empty `byArea` and a React board that draws NO COLUMNS AT ALL.
 *      ⚠️ The design doc is wrong about this one — §1a states `byArea` is
 *      "not read at all" by `MineWire`; `:2623` is live code, not a comment.
 *   3. **`pickerSpaceId`** — WHICH BOARD THIS PAGE'S PICKERS BELONG TO, and
 *      the only one of these whose wrong value WRITES. `props.ts:1356,1557`
 *      type it `number | null`, so the unfilled `null` typechecks — and
 *      `ListHost.tsx:1838,1853` / `BoardHost.tsx:811,815,984` then spend it as
 *      `page.pickerSpaceId ?? 0`, WHICH IS THE SPACE A NEW SECTION AND A NEW
 *      TASK ARE CREATED IN. A board that left it out would post both against
 *      space `0`. See {@see self::for()}'s own note for the second, quieter
 *      half of the same key.
 *   4. **`colourMap`** — every choice-field chip's colour, on all three hosts
 *      (`ListHost.tsx:1163,1194`, `BoardHost.tsx:1042`,
 *      `TimelineHost.tsx:1007`). ⚠️ The design doc is wrong about this one
 *      too: §1a reasons that "the board already omits it today, so carrying
 *      the omission across is parity". It is only parity for the TIMELINE.
 *      `board.blade.php:128` recomputes the identical map locally
 *      (`$cardChoiceColors`) and `field-cell.blade.php:28-44` derives the same
 *      colours from the field definition itself, so the Blade board's cards
 *      and list cells ARE coloured today and a React board sent `[]` would
 *      lose them. It is computed here, once, exactly as both of those do.
 *
 * ⚠️ **`promoted` IS MERGED INTO `tasks`, AND THAT IS THE ONE SHAPE
 * DIVERGENCE.** `SpaceController.php:1196` ships `promoted` BESIDE `$tasks`
 * ("BESIDE `$tasks`, NOT INSIDE IT") and `list.blade.php:117-124` does the
 * merge at render time; `MyTasksController` merges first (`:734-756`) and
 * ships one `tasks`. `MineWire` never reads `$data['promoted']` at all, so a
 * board caller passing `$tasks` unmerged loses every promoted sub-task row in
 * silence. {@see self::withPromoted()} is that merge, in the Blade's own
 * order.
 *
 * ⚠️ **AND `promoted` IS DROPPED FROM THE RETURNED ARRAY**, rather than left
 * beside the merged `tasks`. `space.blade.php:100` states the masthead count
 * as `count($tasks) + count($promoted ?? [])`; against this array that
 * addition would count every promoted row twice. Removing the key makes the
 * double-count impossible instead of documented, and leaves the array the
 * exact shape `forView()`'s docblock describes — `/mine`'s, which has no
 * `promoted` either. `promotedParents`/`promotedIds` stay: those two ARE wire
 * keys (`MineWire::PROPS_BY_VIEW['list']`), and neither is a row.
 *
 * ⚠️ **NOTHING HERE READS A REQUEST, AND — UNWINDOWED — NOTHING HERE QUERIES.**
 * Every value on the default path is computed from the array it was handed.
 * That is what lets the contract test drive it over a real
 * `GET /spaces/{space}` response and lets a future `SpaceController::show()`
 * call it at one line with no second fetch.
 *
 * ⚠️ **AND THE WINDOWED PATH IS BESIDE IT, NEVER INSTEAD OF IT.** With no
 * `$window` this class behaves exactly as it always has — the whole set, and
 * `MineWire` then reports `cursor: null`, `hasMore: false`,
 * `total: <count>`, byte for byte what Blade does
 * ({@see \Tests\Tasks\BoardWirePropsContractTest::test_an_unwindowed_board_reports_the_whole_set_honestly()}).
 * Hand one in and {@see self::paged()} replaces the board's `tasks` with the
 * page {@see BoardTaskQuery} cut, and narrows the sub-task trees, the promoted
 * rows and the lanes onto it. `/spaces/{space}` passes nothing and is
 * unaffected.
 *
 * @package App\Services\Board
 */
final class BoardWireData
{
    /**
     * @param array<string, mixed> $data Exactly the array
     *        `SpaceController::show()` hands `view('app.space', [...])` — 59
     *        keys, of which 18 are already `MineWire::COMMON_KEYS`.
     * @param MyTaskWindow|null $window ⚠️ THE OPT-IN, AND THE ONLY ONE. Null —
     *        every caller in the tree today — leaves this method byte-for-byte
     *        what it has always been: the whole set the controller fetched.
     *        Hand one in and the board's `tasks` are re-fetched as ONE PAGE by
     *        {@see BoardTaskQuery}, which also answers the window's
     *        `nextCursor()`/`hasMore()` — pass the SAME object on to
     *        `MineWire::forView()` or the response will claim a page it never
     *        cut. {@see self::paged()}.
     * @param int|null $adminId Whose access the page is scoped through.
     *        Required with a `$window` and meaningless without one: the
     *        re-fetch runs `Task::visibleTo()` like every other read in this
     *        product, and `visibleTo(0)` is a board with no rows rather than an
     *        error.
     * @return array<string, mixed> The same array, widened: ready for
     *         `app(MineWire::class)->forView($data['view'], $data, $adminId,
     *         $window)` and for nothing else.
     * @throws \InvalidArgumentException When `space` is not a board — every
     *         value below is derived from it, and a `null` there would put a
     *         `rememberSpaceId: 0` on the wire, which `Mine.tsx:318` POSTs to
     *         `/preferences/view` and so miswrites the reader's stored
     *         preference rather than merely rendering wrong — or when a
     *         `$window` arrives without a reader.
     */
    public static function for(array $data, ?MyTaskWindow $window = null, ?int $adminId = null): array
    {
        $space = $data['space'] ?? null;

        if (!$space instanceof Space) {
            throw new \InvalidArgumentException(
                'BoardWireData::for() needs SpaceController::show()\'s own `space` model: '
                . 'every key it fills is derived from that board.'
            );
        }

        $spaceId = (int) $space->id;

        // ⚠️ BEFORE THE LANES AND BEFORE THE PROMOTED MERGE, because both are
        // built from `$data['tasks']` and both have to follow the page rather
        // than the board. A `byArea` taken over the whole set and shipped
        // beside one page's rows is a lane heading counting rows that are not
        // there — the "a section's own count lies" failure `MineArea` exists to
        // refuse.
        if ($window !== null) {
            $data = self::paged($data, $spaceId, $window, $adminId);
        }

        // ⚠️ THE LANES ARE TAKEN BEFORE THE PROMOTED MERGE, which is what
        // `space.blade.php:31` does too — it reads the controller's `$tasks`,
        // and `list.blade.php` does its own merge afterwards into a local the
        // board never sees. The two are the same collection in every
        // reachable case (`promoted` is empty on every view but `list`,
        // `SpaceController.php:685`), and taking it in this order means that
        // stays true if that ever changes.
        $byArea = self::byArea($data);

        // ⚠️ A LITERAL, NOT A CONTROL. A board has no scope pills at all
        // (`space.blade.php:403-445` against `my-tasks.blade.php:188`), and
        // `MineScreen.php:127` already falls back to this same constant.
        $data['scope'] = MyTaskQuery::SCOPE_ALL;

        // ⚠️ THE WHOLE POINT OF THIS CLASS — see the class docblock, item 1.
        // `canEdit` is the board-wide answer `SpaceController.php:946` already
        // computed through `TaskAccessService::canEdit()`; a board is one
        // board, so the per-board list is that answer with an id on it.
        $data['editableSpaceIds'] = ((bool) ($data['canEdit'] ?? false)) ? [$spaceId] : [];

        // ⚠️ WHO THE COLLABORATORS COLUMN LEAVES OUT, and a board leaves
        // out only the assignee. `/mine` sets nothing here and gets false
        // ({@see \App\Services\MineWire::rowContext()}): every row there is
        // already the reader's own work, so the column means "other people".
        // A board's column answers "who is on this card" — a reader who is
        // following it and is not its assignee belongs in that answer, and
        // the drawer ({@see \App\Http\Controllers\TaskController::peopleFor()})
        // has always listed them. It is also what the browser's add-menu
        // reads: on a board you may put yourself on a colleague's card.
        $data['collaboratorsIncludeReader'] = true;

        // ⚠️ SPACE **MODELS**, NOT ARRAYS, and the design doc's
        // `[['id' => …, 'name' => …, 'tenant_id' => …]]` at §1c would be a
        // fatal here: `MineWire::completeSpaces()` maps over this with
        // `$space->id` / `$space->name` / `$space->tenant_id` (`:1712-1722`),
        // property access, so an associative array raises
        // "Attempt to read property on array". One entry, the board itself;
        // `completeSpaces()` then adds any board a kept row also names, which
        // on a single board is the multi-homed card.
        $data['spaces'] = [$space];

        // One board in one workspace: there is no second workspace for a
        // column to distinguish, so no column, no name dictionary and no lens.
        // `list.blade.php:389` already defaults `$spaceColumn`'s sibling this
        // way, and `rowContext()` (`MineWire.php:3621-3622`) reads both as
        // `?? []`/`?? false` — present-and-false is the same behaviour and a
        // defined value for a `props.ts` field that has no `?`.
        //
        // ⚠️ `workspaceLens` IS THE ONE LINE HERE THAT CHANGES NOTHING, AND IT
        // IS STATED ANYWAY. `commonProps()`'s `$data[$key] ?? null` already
        // emits the key as `null`, which is also the board's correct answer —
        // measured: deleting this line leaves
        // {@see \Tests\Tasks\BoardWirePropsContractTest} green. It stays
        // because this class's whole claim is that a board ANSWERS these eight
        // rather than inheriting whatever `MineWire` would default them to,
        // and a reader checking that claim against the list should not have to
        // discover one silent exception to it.
        $data['workspaceColumn'] = false;
        $data['workspaces'] = [];
        $data['workspaceLens'] = null;

        // ⚠️ THE BOARD'S OWN ID, AND THIS ONE IS A WRITE. `Mine.tsx:318` POSTs
        // `rememberSpaceId` to `/preferences/view` on every load, and
        // `SpaceController.php:1222` already computes `rememberState` for THIS
        // board — so anything else here stores this board's filters, order and
        // grouping against a different board's row. `props.ts:1195` types it
        // `number`, not nullable, for the same reason.
        $data['rememberSpaceId'] = $spaceId;

        // ⚠️ THE BOARD'S OWN ID AGAIN, AND NOT THE QUESTION ABOVE IT.
        // `rememberSpaceId` is "whose preference row does this page write";
        // this is "which board do this page's pickers and its composers
        // belong to". A board is the one surface where the two ids coincide,
        // and `list.blade.php:626` already says so in the Blade —
        // `data-bulk-space="{{ (int) ($pickerSpaceId ?? ($space->id ?? 0)) }}"`,
        // the board falling back to itself for exactly this key.
        //
        // ⚠️ AND NOBODY SUPPLIES IT — the third silent default, class
        // docblock item 3. `MyTasksController.php:1285` sets it to the
        // reader's personal board; `SpaceController` never sets it at all,
        // because every Blade site that reads it (`card.blade.php:249`,
        // `list-row.blade.php:71`, `list-subtree.blade.php:75,548`) is
        // written as `!isset($pickerSpaceId)` and a board has always been the
        // "unset" side of that test. `MineWire` reads it at `:2046` (list)
        // and `:2728` (board) as `$data['pickerSpaceId'] ?? null`, and
        // `props.ts` types it `number | null`, so the omission typechecks and
        // reaches the browser as a plausible `null`. There it is spent twice:
        //
        //   * `ListHost.tsx:1838,1853` and `BoardHost.tsx:811,815,984` —
        //     `page.pickerSpaceId ?? 0`, the space a NEW SECTION and a NEW
        //     TASK are created in. `null` makes a board compose against space
        //     `0`: a write, to nowhere, from a page that looks right.
        //   * `ListHost.tsx:1410,1556,1651` and `BoardHost.tsx:1138` —
        //     `page.pickerSpaceId === null`, read as `!isset($pickerSpaceId)`
        //     is read in Blade: "this page arranges no board, so every row
        //     owns its own pickers". That is `/mine`'s shape of answer for a
        //     page that arranges nothing; a board arranges exactly one, and
        //     saying so is what this line is for.
        //
        // ⚠️ IT IS ALSO STRICTER THAN THE BLADE BOARD, FOR ONE ROW SHAPE.
        // With `$pickerSpaceId` unset, `card.blade.php:249`'s `$ownsFieldPalette`
        // and `list-row.blade.php:71`'s `$ownsPickers` are `true` for EVERY
        // row the board draws, including a card whose home is another board
        // and which is only linked into this one. Answered with this id they
        // are `false` for that card — which is the same answer
        // `editableSpaceIds` above already gives it (`[$spaceId]`, so
        // `rowFor()` hands it `canEdit: false`), so the two keys agree rather
        // than one page-wide key contradicting a per-row one.
        $data['pickerSpaceId'] = $spaceId;

        // The reader's personal-label overlay. A board has none — `labels`
        // (`SpaceController.php:1273`) keeps its whole meaning and this is the
        // additive second group (`props.ts:1228-1237`), which simply does not
        // appear. Empty, never absent: `ListHost.tsx:403,409` reads
        // `page.mineLabels ?? []` but `props.ts` declares it required.
        $data['mineLabels'] = [];

        // ⚠️ THE OTHER HALF OF THE SAME OVERLAY, AND — LIKE `workspaceLens`
        // ABOVE — STATED RATHER THAN LOAD-BEARING. `rowContext()` reads it at
        // `MineWire.php:3976` as `$data['mineLabelIds'] ?? []` and spends it
        // per row at `:4011`; it is not a wire key of its own
        // ({@see \App\Services\Mine\TaskWireRow}'s `mineLabelIds` is, and is
        // omitted when empty), so the `??` already produces this exact answer
        // — measured: deleting this line changes no byte of the response.
        // It is here because `mineLabels: []` sitting beside an ABSENT
        // `mineLabelIds` reads as the half of a pair somebody forgot, which
        // is precisely the shape of mistake this class exists to make
        // impossible. {@see \App\Services\Mine\MineVocabulary}`:361` states
        // the pairing: "the wire needs both".
        $data['mineLabelIds'] = [];

        // ⚠️ A DOCUMENTED EMPTY ARM. `/mine` has two (the reader's own board,
        // and work assigned to them elsewhere); a board has one — everything
        // on it is already in `tasks`, which is why `board.blade.php:642`,
        // `list.blade.php:1100` and `timeline.blade.php:331` all gate on
        // `!empty($assignedGroup)` and `SpaceController` never sets it.
        //
        // ⚠️ AND, LIKE `workspaceLens` ABOVE, THIS ONE IS STATED RATHER THAN
        // LOAD-BEARING — the design doc's §1a reasoning for it does not hold.
        // It says the key must not be omitted because
        // `MineCommonProps.assignedSummary` is required (`props.ts:1292`); the
        // summary is in fact composed from `$data['assignedGroup']['label']
        // ?? ''` and the kept `$assigned` array (`MineWire.php:1569-1585`), so
        // an ABSENT key already yields `{label: '', count: 0, total: 0}` and
        // `listProps()` already yields `['tasks' => []]`. Measured: deleting
        // this line changes no byte of the response.
        $data['assignedGroup'] = ['label' => '', 'tasks' => []];

        // ⚠️ THE SAME CALL `board.blade.php:128` MAKES FOR ITSELF — see the
        // class docblock, item 4. `SpaceController.php:792` builds this map
        // and spends it pre-resolving the calendar's chips (`:877`, `:1167`)
        // without ever passing it to the view, so each Blade partial that
        // needs it rebuilds it; the wire's one copy replaces all of them.
        $data['colourMap'] = TaskFieldService::colourMap($data['fields'] ?? []);

        // ⚠️ CALENDAR'S TWO `/mine`-ONLY KEYS, ANSWERED RATHER THAN LEFT OUT.
        // `MyTasksController.php:1103` sets both; `SpaceController` never does,
        // because `run-presence.blade.php` is included by
        // `my-tasks.blade.php:488` and not by `space.blade.php`. Leaving them
        // absent is NOT the harmless "simply will not be present" the design
        // doc calls it at §2a: `calendarProps()` walks `PROPS_BY_VIEW['calendar']`
        // and ships `slimCalendarStructure($data[$key] ?? null)` for each
        // (`MineWire.php:2901-2913`), which for an absent key is `null` — and
        // `props.ts:1586` types `blockLogTime` as a REQUIRED `boolean`, so the
        // board would put a present-but-wrongly-typed key on the wire. `false`
        // is what `calendar.blade.php:79` already reads for a board
        // (`$blockLogTime ?? false`), so this is parity, stated.
        $data['openRun'] = $data['openRun'] ?? null;
        $data['blockLogTime'] = (bool) ($data['blockLogTime'] ?? false);

        $data['byArea'] = $byArea;
        $data['tasks'] = self::withPromoted($data);

        // See the class docblock: merged, so the beside-copy must go, or the
        // masthead's `count($tasks) + count($promoted)` counts it twice.
        unset($data['promoted']);

        return $data;
    }

    /**
     * The board as ONE PAGE, and everything keyed off it narrowed to match.
     *
     * ⚠️ **THE ROWS ARE RE-FETCHED, NOT SLICED.** `$data['tasks']` is the whole
     * board in rank order, re-sorted in PHP (`SpaceController.php:785`); taking
     * the first N of that in memory would still have paid for every row, and
     * for its labels, its assignee and its creator. {@see BoardTaskQuery} asks
     * the database for the page in the reader's own order and answers the
     * window's cursor while it is there.
     *
     * ⚠️ **THE SUB-TASK TREES ARE PRUNED TO THE PAGE, AND THIS IS THE ONE
     * CORRECTNESS FIX THAT IS NOT ABOUT PAGING.** `SpaceController.php:632-660`
     * fetches EVERY sub-task on the board, at ANY depth, whatever is on screen
     * — which is right while every parent IS on screen and is not a page when
     * only 258 of them are. Left whole, a page would ship `subtasksByParent`
     * entries for parents that are not on it: rows a host would draw under
     * nothing, counted by nothing, and paid for on every page. They are cut
     * here to the sub-trees the page actually roots.
     *
     * ⚠️ **AND THE FETCH ITSELF IS STILL UNBOUNDED, WHICH THIS CLASS CANNOT
     * FIX.** The query lives in `SpaceController::show()`, which is the later
     * flip. {@see BoardTaskQuery::descendantsOf()} is the bounded walk that
     * flip should call in its place — the board's twin of
     * `MyTasksController::descendantsOf()` — and until then the cost is paid in
     * the controller and the wire is merely honest about it.
     *
     * ⚠️ **PROMOTED ROWS RIDE ON THE LAST PAGE, AND THAT IS A STATED
     * LIMITATION RATHER THAN A DESIGN.** A promoted row is a sub-task standing
     * where a top-level row stands; the controller BLANKS its `link_rank`
     * (`SpaceController.php:715-729`) precisely because its index among its
     * siblings is not a place on this board. So it is not in
     * {@see BoardTaskQuery}'s query at all, it has no rank a keyset cursor
     * could resume at, and there is no page it honestly belongs to. Merging the
     * set into EVERY page would repeat every promoted row on every page;
     * dropping it would lose rows the filter kept. The last page is the one
     * answer that draws each exactly once, and it agrees with the manual order,
     * where a rank-less row sorts last by construction
     * ({@see TaskSort::comparePlace()}). What it does NOT agree with is a
     * non-manual order: there the comparator seats these rows among the LAST
     * page's rows rather than at their place in the whole set. The honest cost
     * is that a promoted row can appear later in a paged list than it does in
     * the unpaged one — never twice, and never missing.
     *
     * @param array<string, mixed> $data
     * @param int $spaceId
     * @param MyTaskWindow $window Answered by the fetch below.
     * @param int|null $adminId
     * @return array<string, mixed>
     */
    private static function paged(array $data, int $spaceId, MyTaskWindow $window, ?int $adminId): array
    {
        if ($adminId === null || $adminId <= 0) {
            throw new \InvalidArgumentException(
                'BoardWireData::for() needs the reader\'s id to take a window: the page is re-fetched '
                . 'through Task::visibleTo(), and visibleTo(0) is an empty board rather than an error.'
            );
        }

        $filters = $data['filters'] ?? null;

        $page = app(BoardTaskQuery::class)->tasks(
            $adminId,
            $spaceId,
            $filters instanceof SpaceFilters ? $filters : null,
            $window
        );

        $data['tasks'] = $page;

        // ⚠️ THE LAST PAGE, AND ONLY IT — see this method's docblock for what
        // that costs and why every other answer is worse.
        $keepPromoted = !$window->hasMore();
        $promoted = $keepPromoted ? self::collect($data['promoted'] ?? null) : new Collection();

        if (!$keepPromoted) {
            $data['promoted'] = $promoted;
            $data['promotedIds'] = [];
            $data['promotedParents'] = [];
        }

        // ⚠️ AND A PROMOTED ROW IS A ROOT TOO ON THE PAGE THAT CARRIES IT. It
        // is drawn as a row of its own, so its own children hang under it —
        // and its parent is by definition not on the page, so a walk keyed on
        // the top-level ids alone would prune its branch away underneath it.
        $roots = array_merge(
            $page->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            $promoted->pluck('id')->map(fn ($id): int => (int) $id)->all()
        );

        $data['subtasksByParent'] = self::prunedTo($data['subtasksByParent'] ?? null, $roots);
        $data['allSubtasksByParent'] = self::prunedTo($data['allSubtasksByParent'] ?? null, $roots);

        return $data;
    }

    /**
     * A parent => children map cut to the sub-trees `$roots` actually roots.
     *
     * ⚠️ ITERATIVE, BOUNDED AND CYCLE-SAFE, like every walk in this product.
     * Depth is capped on write ({@see TaskTree::MAX_DEPTH}) but a ring can
     * still exist in data, and a recursive walk over one would hang the request
     * rather than fail it.
     *
     * ⚠️ AND IT KEEPS ENTRIES, NOT ROWS. A branch that a filter trimmed is
     * already trimmed in the map it was handed; this only decides which parents
     * the page is entitled to carry at all.
     *
     * @param mixed $tree `array<int, array<int, Task>>`, or anything else.
     * @param array<int, int> $roots
     * @return array<int, array<int, Task>>
     */
    private static function prunedTo($tree, array $roots): array
    {
        if (!is_array($tree) || $tree === []) {
            return [];
        }

        $kept = [];
        $seen = [];
        $frontier = $roots;
        $depth = 0;

        while ($frontier !== [] && $depth < TaskTree::MAX_DEPTH) {
            $next = [];

            foreach ($frontier as $parentId) {
                if (isset($seen[$parentId]) || !isset($tree[$parentId])) {
                    continue;
                }

                $seen[$parentId] = true;
                $kept[$parentId] = $tree[$parentId];

                foreach ($tree[$parentId] as $child) {
                    $next[] = (int) ($child instanceof Task ? $child->id : ($child->id ?? 0));
                }
            }

            $frontier = $next;
            $depth++;
        }

        return $kept;
    }

    /**
     * `list.blade.php:117-124`'s own merge, moved to the caller's side of
     * `forView()`.
     *
     * ⚠️ THE ORDER IS THE BLADE'S, AND THE `isManual()` BRANCH IS THE WHOLE OF
     * IT. A promoted row's `link_position` and `link_rank` were both blanked
     * by the controller (`SpaceController.php:720-729`) precisely because a
     * sub-task's index among its siblings is not a place on this board — so
     * under manual order these rows belong LAST, which appending already
     * produces, and re-sorting them would invent a place for a row the
     * controller just took one away from. Under every other order the
     * comparator runs, with the field answers it needs, or a board ordered by
     * one of its own fields collapses to the position tie-break.
     *
     * @param array<string, mixed> $data
     * @return Collection<int, \App\Models\Task>
     */
    private static function withPromoted(array $data): Collection
    {
        $tasks = self::collect($data['tasks'] ?? null);
        $promoted = self::collect($data['promoted'] ?? null);

        if ($promoted->isEmpty()) {
            return $tasks->values();
        }

        $merged = $tasks->merge($promoted);
        $sort = $data['sort'] ?? null;

        if ($sort instanceof TaskSort && !$sort->isManual()) {
            $merged = $sort->sort($merged, $data['fieldValues'] ?? [], self::fieldTypes($data));
        }

        return $merged->values();
    }

    /**
     * `space.blade.php:31`'s own `@php` block, ported — the board's columns as
     * section id => tasks, which {@see \App\Services\Mine\MineArea::fromSections()}
     * turns into `{ids, total}` and `BoardHost` draws.
     *
     * ⚠️ THE TWO CONDITIONS ARE THE BLADE'S, NOT A SIMPLIFICATION OF THEM. The
     * board is the only view that takes this map, and only while its columns
     * ARE the sections: under any other grouping
     * {@see \App\Services\MineWire::boardLanes()} derives its lanes from the
     * rows themselves and this map is a walk whose result nothing reads.
     *
     * @param array<string, mixed> $data
     * @return array<int, array<int, \App\Models\Task>>
     */
    private static function byArea(array $data): array
    {
        $grouping = $data['grouping'] ?? null;

        return ($data['view'] ?? null) === 'board'
            && $grouping instanceof TaskGrouping
            && $grouping->isSection()
                ? TaskGrouping::bySection(self::collect($data['tasks'] ?? null))
                : [];
    }

    /**
     * {@see \App\Services\MineWire::fieldTypesFrom()}'s twin — field id =>
     * type, which {@see TaskSort::sort()} needs to order by a custom field.
     *
     * @param array<string, mixed> $data
     * @return array<int, string>
     */
    private static function fieldTypes(array $data): array
    {
        $types = [];

        foreach (($data['fields'] ?? []) as $definition) {
            $types[(int) $definition->id] = (string) $definition->type;
        }

        return $types;
    }

    /**
     * @param mixed $rows A Collection, a plain array of models, or absent.
     * @return Collection<int, \App\Models\Task>
     */
    private static function collect($rows): Collection
    {
        if ($rows instanceof Collection) {
            return $rows;
        }

        return new Collection(is_array($rows) ? $rows : []);
    }
}
