<?php

namespace App\Services\Mine;

use App\Contracts\HostClock;
use App\Models\FieldDefinition;
use App\Models\SavedView;
use App\Models\Space;
use App\Services\BoardPreference;
use App\Services\CalendarPreference;
use App\Services\CalendarWindow;
use App\Services\MyTaskQuery;
use App\Services\ScheduleChrome;
use App\Services\SpaceFilters;
use App\Services\SpaceMast;
use App\Services\SpaceTabs;
use App\Services\SpaceTabStrip;
use App\Services\TaskDateWindow;
use App\Services\TaskGrouping;
use App\Services\TaskSavedViewService;
use App\Services\TaskSort;
use App\Services\ViewState;
use App\Services\WorkspaceLensNote;
use DateTimeInterface;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Collection;

/**
 * `/mine`'s own page chrome — the masthead, the view-switch tabs, the
 * sort/group notices, the list's column plan and — for the board alone,
 * since stage 3 — its own lane/rename/detail-panel sentences. The sibling of
 * {@see \App\Services\SpaceMast} and {@see \App\Services\SpacesScreen}, built
 * for dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 1's second PHP batch
 * and widened, never rewritten, by stage 3's own PHP batch.
 *
 * ⚠️ EVERY SENTENCE ALREADY THROUGH __(), EVERY GLYPH A FULL FONT AWESOME
 * CLASS STRING, EVERY HREF ALREADY BUILT. docs/handbook/frontend/react.md's
 * rule ("A READ-MOSTLY SCREEN GETS ITS SENTENCES FROM ITS CONTROLLER") is why:
 * nothing this class ships can change in the browser before the server speaks
 * again — a heading's label, which order a column presses into next, whether
 * the drag grips are gone because of a sort or a grouping.
 *
 * ⚠️ CALLED AFTER {@see \App\Services\MineWire::forView()} RETURNS, AND NEVER
 * FOLDED INTO IT. `MineWire` ships the DATA — rows, dictionaries, paging facts
 * — and this ships the CHROME: unchanged by a fetch-more, so none of the
 * nine keys below may ever be added to `MineWire::PROPS_BY_VIEW`,
 * `COMMON_KEYS` or `MERGED_KEYS`. Doing so would put a masthead in
 * {@see \App\Services\MineWire::fetchMoreOnly()}'s own `only:` list, and
 * re-sending it on every page of a scroll would be pure payload for something
 * that cannot have changed. See the call site,
 * {@see \App\Http\Controllers\MyTasksController::mine()}, which merges this
 * class's return onto `forView()`'s with `+=` — the wire's own keys win on any
 * collision, and there is never meant to be one.
 *
 * ⚠️ {@see self::chrome()}'S FIRST ARGUMENT IS THE WIRE'S OWN OUTPUT, NOT THE
 * CONTROLLER'S RAW `$props`. Everything `tabs()`/`notices()`/`columns()` need
 * — `sort`, `grouping`, `filters`, `scope`, `sortOptions`, `groupOptions`,
 * `columnOrder`, `fields`, `bareUrlClaimed` — already rides through untouched
 * on {@see \App\Services\MineWire::COMMON_KEYS} or `PROPS_BY_VIEW['list']`,
 * and `truncatedNote()` needs `hasMore`/`ownSummary`/`assignedSummary`, which
 * only exist AFTER {@see \App\Services\MineWire::commonProps()} builds them —
 * there is no earlier point in `mine()` where all of this sits in one place.
 * It is also the more honest dependency: everything read here is already part
 * of the response's own public shape, the same thing the browser itself reads
 * — not a private implementation detail of `MineWire`.
 *
 * ⚠️ AND IT IS STILL A LIVE PHP ARRAY THERE, NOT JSON. Inertia serialises the
 * response lazily, only once it is actually sent — `forView()`'s return still
 * carries `sort`/`grouping`/`filters` as the real
 * {@see \App\Services\TaskSort}, {@see \App\Services\TaskGrouping} and
 * {@see \App\Services\SpaceFilters} objects at the point this class runs,
 * exactly as `tests/Tasks/MineWirePropsContractTest.php::wireFor()`'s own
 * `$data['sort'] instanceof TaskSort` check finds them too. This class calls
 * their own methods directly — `$sort->pressed()`, `$filters->toQuery()` —
 * the same objects `my-tasks.blade.php` and `app.partials.list` call today,
 * never a second parse of a query string.
 *
 * @package App\Services\Mine
 */
final class MineScreen
{
    /** The matrix tab's Font Awesome icon, in {@see \App\Services\SpaceTabs::CATALOGUE}'s spelling. */
    private const MATRIX_GLYPH = 'fa-table-cells-large';

    /**
     * The thirteen chrome props, merged onto {@see \App\Services\MineWire::forView()}'s
     * own return by the caller.
     *
     * ⚠️ `duplicateSpaces` IS THE THIRTEENTH — `null` on `/mine` and on every
     * board view that draws no "Duplicate section" dialog, an ARRAY (possibly
     * empty) where it does. See {@see self::duplicateDestinations()} for why
     * those two answers may never be folded together.
     *
     * ⚠️ `boardChrome` IS THE NINTH, ADDED STAGE 3 — `null` on every view but
     * the board, exactly the shape {@see self::boardChrome()}'s own docblock
     * states. It rides beside the other eight rather than nested inside
     * `columns` (which the board answers `[]`, see below) because it is not
     * a REPLACEMENT for the list's column plan, it is a whole extra panel of
     * sentences a board draws and a list never does.
     *
     * ⚠️ `calendarChrome` IS THE TENTH, ADDED STAGE 4a — `null` on every view
     * but the calendar, the identical shape of exception `boardChrome` is:
     * see {@see self::calendarChrome()}'s own docblock.
     *
     * ⚠️ `timelineChrome` IS THE ELEVENTH, ADDED STAGE 5 — `null` everywhere
     * but the timeline: see {@see self::timelineChrome()}'s own docblock.
     *
     * ⚠️ `toolbarChrome` IS THE TWELFTH, ADDED STAGE 6, AND THE ONE EXCEPTION
     * TO THE "`null` ON EVERY OTHER VIEW" SHAPE THE THREE ABOVE SHARE — the
     * toolbar draws on all four views, so this is never `null`. See
     * {@see self::toolbarChrome()}'s own docblock.
     *
     * @param array<string, mixed> $payload `MineWire::forView()`'s return —
     *        see the class docblock for why this is the input rather than the
     *        controller's own `$props`.
     * @param int $personalId The reader's personal board, on the active
     *        workspace — `MyTasksController::mine()`'s own `$personalId`. See
     *        {@see self::tabs()}'s own docblock for why this argument goes
     *        unused there today and is still the right thing to pass.
     *        ⚠️ A BOARD NAMES ITSELF HERE — `SpaceController::show()` passes
     *        `$found->id`, because on that surface the board this chrome
     *        belongs to IS the semantically right one and there is no personal
     *        board in the question. It stays unused there for the same reason
     *        it is unused on `/mine`: both callers hand `$viewTabsWithout` an
     *        array, which is what makes {@see \App\Services\SpaceTabStrip::for()}
     *        skip the `hiddenFor($spaceId)` read entirely.
     * @param string|null $basePath WHICH SCREEN THESE HREFS BELONG TO —
     *        `'/mine'`, or a board's own `SpacePath::for()` address. ⚠️ ADDED
     *        FOR dev-docs/2026-09-14-pijuapp-board-design.md §3f, AND
     *        DEFAULTED SO NO EXISTING CALLER CHANGES: this class hard-coded
     *        `'/mine'` at ten sites (the sort href, the group href, the tab
     *        strip's own two, the quick chips, the filter panel's Clear, the
     *        saved-view links and the calendar's four stepper/mode links).
     *        ⚠️ TEN LITERALS, TWELVE PLACES TO THREAD — {@see self::sortHref()}
     *        and {@see self::groupHref()} are each BUILT TWICE, once here and
     *        again inside {@see self::toolbarChrome()} (`:967-968`), so
     *        threading only the literals leaves the whole toolbar's sort and
     *        group menus pointing at `/mine` from a board. Found by
     *        {@see \Tests\Tasks\BoardWirePropsContractTest::test_the_chrome_base_path_moves_every_self_link_onto_the_board()},
     *        which walks every `href` in the bundle rather than checking a
     *        list of known ones.
     *        Every one of them is a SELF-link — `space.blade.php:411-413`
     *        builds the identical controls off `$spaceUrl` where
     *        `my-tasks.blade.php:307-309` writes the literal. This is the same
     *        widening {@see \App\Services\SpaceMast::for()} and
     *        {@see \App\Services\SpaceTabStrip::for()} already took, for the
     *        same reason, rather than a `'surface'` key on
     *        {@see \App\Services\MineWire::COMMON_KEYS} — a base path answers
     *        the hrefs, the tab strip, the filters URL AND "which surface am
     *        I" at once, where a wire key answers only the last and would have
     *        to ride on every page of a scroll to do it.
     *        ⚠️ IT IS THE PAGE'S OWN ADDRESS, NOT THE BOARD'S CANONICAL ONE.
     *        A board reachable at more than one path must keep the one the
     *        reader arrived by — `SpaceController.php:938`'s own rule for
     *        `spaceUrl` — so a caller passes what it was asked for, never
     *        `space_path($space)` rebuilt from the id.
     * @param array<int, string>|null $viewTabsWithout WHICH SCREENS THIS
     *        SURFACE DOES NOT OFFER — `SpaceController.php:992`'s own
     *        `SpaceTabs::hiddenIn($tabs)`, the list `app.partials.view-switch`
     *        and `app.partials.saved-views` both read off the page under this
     *        exact name. ⚠️ ADDED BESIDE `$basePath` AND DEFAULTED THE SAME
     *        WAY, because it is the same widening: a board OWNS this answer
     *        and `/mine` does not have one to own. Null keeps both consumers
     *        byte-for-byte what they have always been — {@see self::tabs()}
     *        falls back to its literal `['activity']`, {@see
     *        self::savedViewsChrome()} to `saved-views.blade.php:138`'s own
     *        `$viewTabsWithout ?? []` — so every existing caller is
     *        unaffected.
     *        ⚠️ IT IS A LIST, NOT A FLAG, AND NEVER `null`-MEANS-ASK.
     *        {@see \App\Services\SpaceTabStrip::for()}'s own `$without`
     *        reads `null` as "go and query `hiddenFor($spaceId)`", which this
     *        class must never let happen: its `$spaceId` is the reader's
     *        PERSONAL board, and `/mine` answering that board's `space_tabs`
     *        row is the defect {@see \Tests\Tasks\MineScreenTest::test_a_boards_own_hidden_tabs_setting_is_ignored()}
     *        exists to refuse. Both call sites below therefore resolve the
     *        `??` themselves and hand `SpaceTabStrip` an array.
     * @param Space|null $space WHOSE MASTHEAD TO DRAW — the board this chrome
     *        belongs to, or `null` for `/mine`. ⚠️ THE THIRD WIDENING IN THIS
     *        SIGNATURE AND THE SAME ONE: added beside `$basePath` and
     *        `$viewTabsWithout`, nullable, defaulted, so every existing caller
     *        is byte-for-byte unaffected (`MyTasksController.php:1323` passes
     *        two arguments and gets `/mine`'s masthead, as it always has).
     *        ⚠️ A `Space` MODEL, NOT AN ID. {@see \App\Services\SpaceMast::for()}
     *        reads `name`, `description`, `visibility`, `color`,
     *        `tenant_id` and the face off the row, and
     *        `SpaceController::show()` has already resolved and access-checked
     *        exactly this model (it is {@see \App\Services\Board\BoardWireData}'s
     *        own required `space` key). Taking an id here would be a second
     *        `find()` for a row the caller is holding — and a second chance to
     *        resolve a DIFFERENT one.
     *        ⚠️ `$basePath` IS PASSED STRAIGHT THROUGH AND `for()` IGNORES IT,
     *        on purpose: that method's own docblock explains why its
     *        `spaceUrl` and `settingsHref` are the board's CANONICAL address
     *        and never the page's. It is handed over anyway
     *        so this class states no opinion about a parameter it does not own.
     *        ⚠️ AND THE TWO BUNDLES ARE TOLD APART BY `mast.kind`, never by
     *        shape — `'mine'` here, `'board'` from `for()`. See
     *        {@see self::mast()}'s own `kind`.
     * @param iterable<int, Space>|null $duplicateSpaces WHERE A SECTION MAY BE
     *        COPIED TO — `SpaceController.php:960`'s own `duplicateSpaces`,
     *        {@see \App\Http\Controllers\SpaceController::writableSpaces()}'s
     *        return. ⚠️ THE FOURTH WIDENING IN THIS SIGNATURE AND THE SAME
     *        ONE: added beside `$basePath`/`$viewTabsWithout`/`$space`,
     *        nullable, defaulted, so `MyTasksController.php`'s own call is
     *        byte-for-byte unaffected and `/mine` keeps answering `null`.
     *        See {@see self::duplicateDestinations()} for why `null` and `[]`
     *        are DIFFERENT answers here, which is the one thing about this
     *        key that is easy to get wrong.
     * @param bool|null $canManage WHETHER THIS READER MAY CHANGE THE BOARD
     *        ITSELF — `SpaceController.php:948`'s own `canManage`, and the
     *        FIFTH widening in this signature on exactly the terms of the four
     *        above it: added last, nullable, defaulted, so `/mine`'s call is
     *        byte-for-byte unaffected. It answers ONE control,
     *        {@see self::columnsChrome()}'s "Manage custom fields" — board
     *        chrome, correctly absent from `/mine`, which never computes this
     *        right at all.
     *        ⚠️ IT IS NOT `canEdit`, AND THE TWO ARE NOT INTERCHANGEABLE HERE.
     *        `canEdit` (already on the wire, {@see \App\Services\MineWire::COMMON_KEYS})
     *        is "may arrange the work"; this is "may change the board's own
     *        settings", which is where a FIELD is grown. `list.blade.php:781`
     *        gates the link on this one, so reaching for the wire's `canEdit`
     *        instead would offer a page of settings to every editor the
     *        endpoint would then refuse.
     * @return array{mast: array<string, mixed>, tabs: array<string, mixed>,
     *         notices: array<int, array<string, mixed>>, columns: array<int,
     *         array<string, mixed>>, columnsChrome: array{manageFields:
     *         ?array{href: string, label: string, glyph: string}},
     *         emptyText: string, truncatedNote: ?string,
     *         lensNote: ?array{text: string, clear: array{label: string, href: string}},
     *         schedule: array{allDayHour: int, today: string, labels: array<string, string>},
     *         boardChrome: ?array<string, mixed>, calendarChrome: ?array<string, mixed>,
     *         timelineChrome: ?array<string, mixed>, toolbarChrome: array<string, mixed>,
     *         duplicateSpaces: ?array<int, array{id: int, name: string}>}
     */
    public function chrome(
        array $payload,
        int $personalId,
        ?string $basePath = null,
        ?array $viewTabsWithout = null,
        ?Space $space = null,
        ?iterable $duplicateSpaces = null,
        ?bool $canManage = null,
        ?string $calendarMode = null
    ): array {
        // ⚠️ `?? '/mine'`, NOT A DEFAULTED STRING PARAMETER, matching
        // {@see \App\Services\SpaceMast::for()}'s own `?string $basePath = null`
        // — a caller that has the value but does not know whether it has one
        // passes it straight through rather than branching at the call site.
        $base = $basePath ?? '/mine';

        /** @var TaskSort $sort */
        $sort = $payload['sort'];
        /** @var TaskGrouping $grouping */
        $grouping = $payload['grouping'];
        /** @var SpaceFilters $filters */
        $filters = $payload['filters'];
        $scope = (string) ($payload['scope'] ?? MyTaskQuery::SCOPE_ALL);
        $fields = $payload['fields'] ?? [];
        // ⚠️ NULL OFF EVERY VIEW BUT THE CALENDAR — `MineWire::PROPS_BY_VIEW`
        // only ever ships a `calendar` key (the live {@see CalendarWindow},
        // still a real object here — see the class docblock, "STILL A LIVE
        // PHP ARRAY THERE, NOT JSON") under `PROPS_BY_VIEW['calendar']`, so
        // `$payload['calendar']` is simply absent for list/board/timeline.
        $calendar = ($payload['calendar'] ?? null) instanceof CalendarWindow
            ? $payload['calendar']
            : null;
        // ⚠️ THE VIEW ACTUALLY BEING RENDERED — stage 3's own addition.
        // Every method below that used to assume `'list'` (the sort href, the
        // tab strip's `current`, which tab presses get `inertia: true`, and
        // whether `columns` even means anything) now reads it from here
        // instead of a literal, because {@see \App\Http\Controllers\MyTasksController::rendersReact()}
        // widened to answer the board too and every one of those assumptions
        // was live the moment it did. Defaulted to `'list'` only so a caller
        // that somehow omits `view` (no real request ever has —
        // `MyTasksController::mine()` sets it unconditionally) degrades to
        // the behaviour this class has always had, rather than to a fatal
        // array-key error over a masthead.
        $view = (string) ($payload['view'] ?? 'list');

        // list.blade.php:143-159's $sortHref closure — built by
        // {@see self::sortHref()} now, stage 4a, which is also where
        // `$calendarKeeps` (dropped when this class was first built) is
        // restored. Extracted into its own method rather than kept inline
        // because a fixture cannot otherwise reach it to test: `columns()`
        // (the only caller) answers `[]` for both board AND, since this
        // stage, calendar, so the closure itself is the one place left where
        // calendar's own behaviour is provably right.
        $sortHref = $this->sortHref($filters, $scope, $grouping, $view, $calendar, $base);
        $groupHref = $this->groupHref($filters, $scope, $sort, $view, $base);

        return [
            // ⚠️ TWO BUNDLES UNDER ONE KEY, TOLD APART BY `kind` — see this
            // method's own `$space` parameter. `/mine` (no board) gets
            // {@see self::mast()}; a board gets {@see SpaceMast::for()}'s
            // whole masthead, which is the one `Files.tsx` and `Notes.tsx`
            // already draw through `MastHost.tsx`.
            'mast' => $space === null
                ? $this->mast()
                : SpaceMast::for($space, $this->readerId(), $basePath),
            'tabs' => $this->tabs(
                $personalId,
                (bool) ($payload['bareUrlClaimed'] ?? false),
                $scope,
                $view,
                $base,
                $viewTabsWithout,
                (int) ($space?->tenant_id ?? 0),
                $calendarMode
            ),
            'notices' => $this->notices($sort, $grouping, $fields),
            // ⚠️ `[]` FOR THE BOARD AND THE CALENDAR, RATHER THAN OMITTING
            // THE KEY — REVISED, stage 3 for the board, stage 4a for the
            // calendar. `columns()` builds the LIST TABLE's own headings:
            // `tasks-col-due`, `tasks-field-col`, sort hrefs over
            // `$columnOrder` — neither a board nor a calendar draws a `<th>`
            // row at all, so calling it here would be work spent on a plan
            // nothing reads (and, Blade PARITY aside, `$payload['columnOrder']`
            // does not even exist in
            // {@see \App\Services\MineWire::PROPS_BY_VIEW}['board'] or
            // ['calendar'], so it would silently build the plan from an
            // empty fallback every time). The KEY stays because `Mine.tsx`'s
            // own `Props` types it as required for every view alike — see
            // `resources/js/web/app/mine/props.ts`'s `MineColumn[]` — and a
            // present-but-empty array degrades far more gracefully in a
            // consumer that forgets to branch than a missing key would.
            'columns' => in_array($view, ['board', 'calendar'], true)
                ? []
                : $this->columns(
                    $sort,
                    $sortHref,
                    $payload['sortOptions'] ?? TaskSort::MINE_OPTIONS,
                    $payload['groupOptions'] ?? [],
                    $fields,
                    $payload['columnOrder'] ?? [],
                    $grouping,
                    $groupHref
                ),
            // ⚠️ THE FOURTEENTH KEY, AND THE ONE THING IN THE COLUMN
            // MENU THAT IS NOT A COLUMN — `list.blade.php:781-793`'s
            // "Manage custom fields" link. Beside `columns` rather than inside
            // it for the reason that Blade comment gives at that line ("a
            // column is not a field"), and because `columns` is a LIST of
            // headings: an entry there would be a fifth heading nothing sorts
            // by. See {@see self::columnsChrome()}.
            'columnsChrome' => $this->columnsChrome($space, $canManage),
            // list.blade.php:1151.
            'emptyText' => __('app.no_tasks'),
            'truncatedNote' => $this->truncatedNote($payload),
            'lensNote' => $this->lensNote(),
            // ⚠️ THE SAME BUNDLE HOME SHIPS, FROM THE SAME CLASS, AND THAT IS
            // THE POINT. `resources/js/web/app/schedule/SchedulePickerHost.tsx`
            // is ONE panel — the two-tab popover with the quick days, the
            // month grid, Time, Reminder and Repeat — shared by every screen
            // that shows a date. `/mine`'s React list opened a bare
            // `<input type="date">` instead, which is not a smaller version of
            // that panel: it is the browser's own control, in the browser's
            // own format, with no reminder, no repeat and no clock.
            //
            // ⚠️ CHROME AND NOT WIRE, exactly like the seven above it — a
            // page fact, unchanged by a fetch-more: twelve
            // date cells share one picker, so its 27 strings are PAGE facts
            // that cannot change between one page of a scroll and the next.
            // See this class's own docblock on why nothing here may enter
            // {@see \App\Services\MineWire::COMMON_KEYS}.
            'schedule' => ScheduleChrome::for($this->readerNow($payload)),
            // ⚠️ THE NINTH KEY, ADDED STAGE 3 — see this class's own docblock
            // and {@see self::boardChrome()}'s. `null` on every view but the
            // board: nothing else on `/mine` draws a column menu, a rename
            // input or a card-detail switch, and shipping this panel's ~20
            // strings to the list would be exactly the "pure payload for
            // something that cannot have changed" waste the class docblock
            // already warns against for the OTHER eight keys, just aimed at
            // the wrong view instead of the wrong page.
            'boardChrome' => $view === 'board' ? $this->boardChrome($payload, $space?->id) : null,
            // ⚠️ THE TENTH KEY, ADDED STAGE 4a — the identical shape of
            // exception `boardChrome` is, one paragraph up: `null` everywhere
            // but the calendar, see {@see self::calendarChrome()}'s own
            // docblock for what it carries and why none of it can be derived
            // client-side from the wire's own `calendar` key alone.
            'calendarChrome' => $view === 'calendar' ? $this->calendarChrome($payload, $base, $space) : null,
            // ⚠️ THE ELEVENTH KEY, ADDED STAGE 5 — the same `null`-off-view
            // shape as the two above: `/mine`'s timeline is the only view
            // that draws a zoom group, a detail/critical-path switch, a
            // summary bar's title suffix or the "No due date" heading, so
            // shipping any of the nine below to the other three views would
            // be the identical "pure payload for something that cannot have
            // changed" waste, aimed at a third view now. See
            // {@see self::timelineChrome()}'s own docblock for which nine,
            // and why not eleven.
            'timelineChrome' => $view === 'timeline' ? $this->timelineChrome($payload) : null,
            // ⚠️ THE TWELFTH KEY, ADDED STAGE 6 — NEVER `null`, unlike the
            // three above: the toolbar (saved views, filters, sort, group)
            // draws on every one of the four views, so there is no view to
            // gate this on. See {@see self::toolbarChrome()}'s own docblock.
            'toolbarChrome' => $this->toolbarChrome($payload, $base, $viewTabsWithout),
            // ⚠️ THE THIRTEENTH KEY — where "Duplicate section" may send a
            // copy. `null` everywhere the dialog is not drawn at all, which
            // is NOT the same answer as an empty list; see
            // {@see self::duplicateDestinations()}.
            'duplicateSpaces' => $this->duplicateDestinations($payload, $view, $grouping, $duplicateSpaces),
        ];
    }

    /**
     * The one control at the foot of the list's column-arrange menu that is
     * NOT a column — `list.blade.php:781-793`'s "Manage custom fields" link.
     *
     * ⚠️ IT IS BOARD CHROME, AND `/mine` IS CORRECTLY WITHOUT IT. Blade draws
     * that anchor under `!empty($canManage) && isset($space)`, and
     * {@see \App\Http\Controllers\MyTasksController} never computes
     * `canManage` at all — a page spanning every board the reader has cannot
     * name the ONE board whose settings such a link would open. Both halves are
     * required here for that reason, so `/mine` (which passes neither) keeps
     * answering `null` rather than pointing a reader at a board it picked.
     *
     * ⚠️ A COLUMN IS NOT A FIELD, which is the distinction that Blade comment
     * makes and the reason this is not an entry inside {@see self::columns()}:
     * everything that method builds shows a column the board already HAS, and a
     * board grows a new field in its SETTINGS. An entry in `columns` would be a
     * heading that sorts and groups by nothing.
     *
     * ⚠️ THE HREF IS THE BOARD'S CANONICAL ADDRESS, NOT THE PAGE'S OWN
     * `$basePath` — `space_path($space, '/settings#tasks-field-list')`, exactly
     * what the Blade writes, and the same rule {@see \App\Services\SpaceMast::for()}
     * follows for its `settingsHref`: `$basePath` answers "which spelling of
     * this page did the reader arrive by", and this link LEAVES the page for a
     * screen that has one address.
     *
     * ⚠️ WHAT IS DELIBERATELY DROPPED: `data-space-settings-open="fields"` and
     * `data-space-settings-space`, the two attributes that make this a
     * space-panel.js press rather than a navigation. They are Tier B DOM facts
     * for a vanilla module, not sentences — a React consumer that wants the
     * sliding panel opens it through `web/seams.ts` with the board id it
     * already has on `rememberSpaceId`, and one that does not simply follows
     * the href, which is the fallback Blade already gives a modified press.
     *
     * ⚠️ AND IT IS NOT GATED ON THE VIEW. The menu it hangs under is the LIST's
     * own `<th>` popover — {@see self::columns()} answers `[]` for the board and
     * the calendar — so a consumer draws this exactly where it draws that menu;
     * gating it a second time here would be this class restating a condition it
     * does not own, in a second place for the two to drift apart.
     *
     * @param Space|null $space {@see self::chrome()}'s own — `null` on `/mine`.
     * @param bool|null $canManage {@see self::chrome()}'s own — `null` on
     *        `/mine`, which never asks the question.
     * @return array{manageFields: ?array{href: string, label: string, glyph: string}}
     */
    private function columnsChrome(?Space $space, ?bool $canManage): array
    {
        // `!empty($canManage) && isset($space)` — list.blade.php:781, both
        // halves, in the order Blade asks them.
        if (!((bool) $canManage) || $space === null) {
            return ['manageFields' => null];
        }

        return [
            'manageFields' => [
                'href' => space_path($space, '/settings#tasks-field-list'),
                'label' => (string) __('app.manage_fields'),
                // ⚠️ THE BLADE'S OWN GLYPH, GREPPED OUT OF IT RATHER THAN
                // CHOSEN ON MEANING — `fas fa-sliders`, not the `fa-gear` a
                // "settings" link would suggest.
                'glyph' => 'fas fa-sliders',
            ],
        ];
    }

    /**
     * The "Duplicate section" picker's own destinations, or `null` where that
     * dialog is not on the page at all.
     *
     * ⚠️ `null` AND `[]` ARE DIFFERENT ANSWERS, AND THE DISTINCTION IS THE
     * WHOLE POINT — `list.blade.php:1186-1202` is a written account of the
     * defect that taught it. That guard used to read
     * `!$duplicateSpaces->isEmpty()`, which conflated "this page has no
     * duplicate dialog" with "this reader has nowhere to copy to": a reader
     * whose only other board is ARCHIVED gets an empty list from
     * {@see \App\Http\Controllers\SpaceController::writableSpaces()} (it
     * filters archived boards out) and therefore lost the dialog entirely —
     * including the one destination that would have worked for them, since
     * the picker also carries "New space…", which resolves no board at all.
     * Blade asks `isset($duplicateSpaces)` instead; on the wire that same
     * question is `!== null`, and an EMPTY ARRAY still draws the dialog.
     *
     * ⚠️ THE CONDITIONS ARE THE CONTROLLER'S OWN THREE, RESTATED HERE RATHER
     * THAN TRUSTED FROM THE CALLER. `SpaceController.php:960` computes the
     * list under `$view === 'list' && $grouping->isSection() && canEdit()`
     * and otherwise passes `collect()` — an EMPTY COLLECTION, which under the
     * paragraph above would read as "the dialog is drawn and there is nowhere
     * to go". A caller handing this method its raw view value on a board or a
     * calendar would therefore put a duplicate dialog on a page that has no
     * section headings to open it from. Asking the payload directly is the
     * one reading that cannot drift from what the page actually draws.
     *
     * ⚠️ AND IT IS A LIST OF BOARDS THE READER MAY **WRITE**, NEVER OF BOARDS
     * THEY CAN SEE — `writableSpaces()`'s own guarantee, which this method
     * only carries: the picker offers only destinations
     * {@see \App\Http\Controllers\SpaceSettingsController::duplicateSection()}
     * would accept, so a reader never chooses a board and then meets a
     * refusal. Nothing here widens that list; narrowing it to `{id, name}` is
     * all this does.
     *
     * @param array<string, mixed> $payload
     * @param string $view `chrome()`'s own extracted view.
     * @param TaskGrouping $grouping `chrome()`'s own extracted grouping.
     * @param iterable<int, Space>|null $duplicateSpaces
     * @return array<int, array{id: int, name: string}>|null
     */
    private function duplicateDestinations(
        array $payload,
        string $view,
        TaskGrouping $grouping,
        ?iterable $duplicateSpaces
    ): ?array {
        if ($duplicateSpaces === null) {
            return null;
        }

        if ($view !== 'list' || !$grouping->isSection() || !((bool) ($payload['canEdit'] ?? false))) {
            return null;
        }

        $rows = [];

        foreach ($duplicateSpaces as $space) {
            $rows[] = [
                'id' => (int) $space->id,
                'name' => (string) $space->name,
            ];
        }

        return $rows;
    }

    /**
     * `my-tasks.blade.php:143-159`'s `$sortHref` closure, ported — every
     * sortable column shares this same builder ({@see self::columns()}),
     * exactly as the toolbar's own sort picker and every column heading
     * share the Blade closure it is ported from.
     *
     * ⚠️ `$calendarKeeps` RESTORED, STAGE 4a. `my-tasks.blade.php:121-137`'s
     * own block builds it from the window's own mode and appends it to every
     * sort link, so pressing a sort control while reading next March does
     * not snap back to this month — {@see self::calendarKeeps()}. This
     * class dropped that half when it was first built, on the reasoning
     * "the board has no calendar window either, so that part of the ported
     * closure stays dropped for both" (`list`/`board` are still both
     * correctly empty: {@see self::calendarKeeps()} answers `[]` for
     * anything that is not a real {@see CalendarWindow}).
     *
     * ⚠️ NOT REACHABLE THROUGH `columns()` FOR THE CALENDAR, AND BUILT
     * CORRECTLY ANYWAY. {@see self::columns()} answers `[]` for the
     * calendar exactly as it does for the board, so nothing in `chrome()`'s
     * own return currently exercises this method's calendar branch — the
     * identical posture {@see self::boardEveryone()} is in ("unreachable on
     * `/mine`, built and tested anyway"). A future calendar sort menu reads
     * from here the day it exists; until then this is the one place calendar
     * parity for a sort press is provably right, which is why it is tested
     * directly rather than left to whichever caller shows up first.
     *
     * @param SpaceFilters $filters
     * @param string $scope
     * @param TaskGrouping $grouping
     * @param string $view `chrome()`'s own `$view` — never a literal, so a
     *        sort change lands back on the view it was pressed from.
     * @param CalendarWindow|null $calendar `chrome()`'s own extracted
     *        `calendar`, already `null` off the calendar view.
     * @return \Closure(string): string
     */
    private function sortHref(
        SpaceFilters $filters,
        string $scope,
        TaskGrouping $grouping,
        string $view,
        ?CalendarWindow $calendar,
        string $base = '/mine'
    ): \Closure {
        $calendarKeeps = self::calendarKeeps($calendar);

        return static function (string $param) use ($filters, $scope, $grouping, $view, $calendarKeeps, $base): string {
            return $base . $filters->toQuery([
                // ⚠️ THE TERNARY, NOT A BARE `$view` — stage 6 fix round.
                // `my-tasks.blade.php:95,145`'s own closure and
                // {@see self::groupHref()} both suppress `view` when it is
                // `'board'` (the bare, unnamed view); this method sent it
                // unconditionally, which is behaviourally inert today
                // (`view` is not in {@see \App\Services\ViewState::PARAMS})
                // but made a sort link and a group link from the SAME
                // toolbar differ visibly — `/mine?view=board&sort=…` beside
                // `/mine?sort=…`. Aligned so the one rule is spelled one way.
                'view' => $view === 'board' ? null : $view,
                'scope' => MyTaskQuery::queryScope($scope),
                // The arranged order carries nothing, so an untouched page
                // keeps the URL it has always had.
                'sort' => $param === '' ? null : $param,
                // The grouping rides through: clearing the order is "put the
                // rows back the way they were", not "and throw away the
                // headings I chose" — my-tasks.blade.php:150-153's own
                // comment on the closure this is ported from.
                'group' => $grouping->toParam() ?: null,
                // ⚠️ AND SO DOES THE CALENDAR'S WINDOW — my-tasks.blade.php:154-158's
                // own comment, kept: this link stays in the view it was
                // pressed from, so a press on a calendar has to come back to
                // the same window. Empty off the calendar.
            ] + $calendarKeeps);
        };
    }

    /**
     * `my-tasks.blade.php:121-135`'s `$calendarKeeps` block, ported
     * verbatim — one key per mode, and three of them are not `?month=`: the
     * day needs `?day=`, the multi-day window needs `?day=` AND `?span=`,
     * the week needs `?week=` (the grid's own START, not the bare anchor),
     * the year needs `?year=`. Getting one of these wrong sends a sort press
     * on next March's calendar silently back to this month.
     *
     * @param CalendarWindow|null $calendar Null off the calendar — see
     *        {@see self::sortHref()} — where there is no window to keep, and
     *        this answers the empty array exactly as it always has for list
     *        and board.
     * @return array<string, string>
     */
    private static function calendarKeeps(?CalendarWindow $calendar): array
    {
        if ($calendar === null) {
            return [];
        }

        return ['cal' => $calendar->mode] + match ($calendar->mode) {
            CalendarWindow::MODE_DAY => ['day' => $calendar->anchor->format('Y-m-d')],
            CalendarWindow::MODE_DAYS => [
                'day' => $calendar->anchor->format('Y-m-d'),
                'span' => (string) $calendar->span,
            ],
            CalendarWindow::MODE_WEEK => ['week' => $calendar->gridStart->format('Y-m-d')],
            CalendarWindow::MODE_YEAR => ['year' => $calendar->anchor->format('Y')],
            default => ['month' => $calendar->anchor->format('Y-m')],
        };
    }

    /**
     * The reader's own moment, for {@see ScheduleChrome}'s `today`.
     *
     * ⚠️ READ OFF THE WIRE, NOT ASKED AGAIN. `MyTasksController::mine()`
     * resolves `HostClock::nowFor($adminId)` once per request and
     * {@see \App\Services\MineWire::COMMON_KEYS} already carries it to the
     * browser as `readerNow` — the same instant every row's own `overdue` was
     * decided against ({@see \App\Services\Mine\TaskWireRow}). A second
     * `HostClock` call here would be a second answer to a question the page
     * has already answered, and a page whose panel says "Today" of one day
     * while its rows are coloured against another is the exact defect the
     * `today` key exists to close.
     *
     * ⚠️ AND THE FALLBACK IS STILL `HostClock`, NEVER `now()`. A caller that
     * hands this method a payload without `readerNow` (no request has ever
     * done so — `mine()` sets it unconditionally) gets the reader's clock
     * asked directly rather than the process clock guessed at, which is
     * AGENTS.md's rule either way.
     *
     * @param array<string, mixed> $payload
     */
    private function readerNow(array $payload): DateTimeInterface
    {
        $now = $payload['readerNow'] ?? null;

        return $now instanceof DateTimeInterface
            ? $now
            : app(HostClock::class)->nowFor((int) Auth::id());
    }

    /**
     * Whose masthead this is — for {@see SpaceMast::for()}'s `$adminId`, which
     * decides `canManage`, `personalMine` and whether the pin is lit.
     *
     * ⚠️ `Auth::id()`, THE SAME SOURCE {@see self::readerNow()} FALLS BACK TO,
     * AND NOT A THIRTEENTH ARGUMENT. This class's other reader-scoped facts
     * either ride in on the payload (`readerNow`) or are the reader's own
     * board (`$personalId`); a board's masthead is the first thing here that
     * needs the reader's ID itself. `chrome()` is called once per request,
     * from a controller that has already authenticated — the same request
     * whose `$personalId` was resolved from the same identity — so the guard
     * is the one answer that cannot disagree with the rest of the bundle.
     *
     * ⚠️ AND IT DEGRADES TO A READ-ONLY MASTHEAD, NOT AN ERROR. With no
     * authenticated reader this is `0`: `canManage` false, `settingsHref`
     * null, the pin unlit — a board drawn without controls, which is what a
     * caller with no reader should get anyway.
     */
    private function readerId(): int
    {
        return (int) Auth::id();
    }

    /**
     * `my-tasks.blade.php:20-62`'s `<x-app-bar>` — `/mine`'s OWN masthead,
     * not a board's. There is no space identity, no audience roster, no pin
     * and no back chevron:
     * `resources/views/app/partials/space-personal-pop.blade.php` (all 70
     * lines) and `resources/views/app/partials/quick-add-button.blade.php`
     * (all 63 lines), plus the settings gear, are the whole of it.
     *
     * ⚠️ AND IT IS NOW ONE OF TWO. {@see self::chrome()} returns
     * {@see SpaceMast::for()}'s bundle instead of this one when it is handed a
     * board — the board flip's own need, since a board's masthead has an
     * identity, a roster, a pin, a bin and a workspace chip that `/mine`
     * neither has nor could invent. That does not soften a word of the
     * argument below: it is the reason the two are SEPARATE bundles told apart
     * by `kind`, rather than one bundle with `/mine` passing nulls into half
     * of it.
     *
     * ⚠️ NOT {@see SpaceMast::for()}, AND THIS IS AN ARGUED DECISION, NOT AN
     * OVERSIGHT. `for()`'s `$basePath` parameter exists for exactly this
     * caller and, for a personal space, already returns `audience: null`,
     * `pin: null` and a real `personalNote` — but reusing it wholesale would
     * still need the two overrides the batch prompt names (`settingsHref`,
     * and dropping `back`) plus a THIRD it does not: `for()`'s `name` is
     * `$space->name`, which for a personal board is `__('app.personal_space')`
     * — "Personal" — and that key differs from `app.my_tasks` ON PURPOSE:
     * the board is "Personal" and this screen is "My tasks" (owner decision
     * O10, 2026-09-29; before it the two keys merely happened to agree).
     * This masthead's own title is unconditional — `__('app.my_tasks')`, the
     * batch prompt's first bullet — and building it from a DIFFERENT space's
     * DIFFERENT translation key would now put the wrong word on it, in every
     * locale.
     * `for()` also spends a `canManage` check, a colour regex and `writes`/
     * `spaceUrl` built off the board's CANONICAL address on values this
     * masthead has no field for at all.
     *
     * So: built fresh, reusing only the two pieces that ARE exact, focused
     * fits — {@see SpaceMast::quickAdd()} (mandated by the batch prompt,
     * widened from `private` to `public` for this one caller — see its own
     * docblock) for the identical gate a real board's quick add wears, and
     * this method's own `personalNote` bundle kept a plain literal rather
     * than also widening {@see SpaceMast}'s private `personalNote()`: one
     * more method reached into, in a file this batch does not own, for six
     * lines of fixed copy the batch prompt already states key for key below.
     *
     * ⚠️ TWO GLYPHS `SpaceMast::personalNote()` NEVER CARRIES, EVEN IF IT HAD
     * BEEN REUSED: `fas fa-user` and `fas fa-circle-info` are the trigger
     * CHIP's own icons (`space-personal-pop.blade.php:34,36`), not the
     * popover's, and `resources/js/ui/app/Mast.tsx`'s
     * `GLYPH.personal`/`GLYPH.personalMark` hard-code them client-side rather
     * than read them off the wire. Shipped here anyway: this class's own rule
     * is "every glyph a full Font Awesome class string", and `/mine`'s
     * masthead is not necessarily drawn by `Mast.tsx` at all — its shape does
     * not match `MastViewProps` (no `face`, no editable `name`, no `writes`)
     * — so nothing else can be trusted to already know these two.
     *
     * @return array<string, mixed>
     */
    private function mast(): array
    {
        return [
            // ⚠️ THE DISCRIMINATOR — {@see SpaceMast::for()}'s own `kind`, the
            // other half of the pair. One `mast` prop carries two different
            // bundles now (this one, and a real board's), and the screen reads
            // this word before it reads anything else rather than sniffing for
            // a key that happens to be in one shape and not the other.
            'kind' => 'mine',
            'title' => __('app.my_tasks'),
            'personalNote' => [
                'glyph' => 'fas fa-user',
                'markGlyph' => 'fas fa-circle-info',
                'word' => __('app.visibility_short_personal'),
                'title' => __('app.visibility_personal'),
                'body' => __('app.personal_pop_body'),
                'points' => [
                    ['glyph' => 'fas fa-table-columns', 'text' => __('app.personal_pop_task')],
                    ['glyph' => 'fas fa-user-group', 'text' => __('app.personal_pop_person')],
                ],
            ],
            // ⚠️ THE SAME GATE A REAL BOARD'S QUICK ADD WEARS, REUSED RATHER
            // THAN A SECOND canEditApp()/aiAssistOffered() CHECK — see this
            // method's own docblock. Already shaped as {glyph,label,tooltip}
            // per action, matching resources/js/ui/app/Mast.tsx's exported
            // `MastAction` exactly, so the React side reuses the type.
            'quickAdd' => SpaceMast::quickAdd(),
            // ⚠️ `/mine/settings`, NEVER THE NUMERIC BOARD PATH —
            // my-tasks.blade.php:36-44 explains why at length: the rail
            // cannot tell the reader's own board from anybody else's by the
            // numeric prefix alone (the id differs per admin), so the
            // numeric path would walk a reader out of My tasks while
            // rendering the very same settings screen.
            'settings' => [
                'href' => route('app.mine.settings'),
                'label' => __('app.settings'),
                'glyph' => 'fas fa-gear',
            ],
        ];
    }

    /**
     * The view switch — `my-tasks.blade.php:231-263`'s
     * `@include('app.partials.view-switch', ...)` — read off
     * {@see SpaceTabStrip::for()}, exactly as that class's own docblock names
     * `/mine` as a caller.
     *
     * ⚠️ TWO DIFFERENCES FROM EVERY OTHER CALLER, BOTH LOAD-BEARING.
     *
     * 1. `without: ['activity']`, and {@see \App\Services\SpaceTabs::hiddenFor()}
     *    bypassed entirely by passing it — {@see SpaceTabStrip::for()}'s own
     *    widened docblock carries the reasoning: this page spans every
     *    personal board the reader has, across every workspace, so no SINGLE
     *    board's `space_tabs` row could ever be the right one to ask, and
     *    intersecting several would make the strip flicker as boards are
     *    added and removed. My tasks drops Activity outright regardless —
     *    `my-tasks.blade.php:249-254`'s own comment, kept: "what happened"
     *    across every board is `/activity`, a rail item one press away, and
     *    a tab duplicating it here is two doors into one room. `$personalId`
     *    is still handed in (it is the semantically right board to name),
     *    even though `SpaceTabStrip::for()` never reaches for it once
     *    `without` is given.
     * 2. `list`'s AND, SINCE STAGE 3, `board`'s AND, SINCE STAGE 4a,
     *    `calendar`'s own `inertia` are `config('tasks.react_mine')`, patched
     *    in AFTER `SpaceTabStrip::for()` returns rather than folded into that
     *    method's own catalogue walk.
     *    {@see \App\Services\SpaceTabs::REACT_VIEWS} answers a PRODUCT-WIDE,
     *    permanent fact ("files and notes are always React"); `list`/`board`/`calendar`
     *    here are a ROLLOUT FLAG this stage alone owns, true only while
     *    `config('tasks.react_mine')` is on — folding a config lookup into a
     *    class Files, Notes, Activity and eventually timeline all call too
     *    would be this one page's rollout leaking into every one of them.
     *    ⚠️ ALL THREE, NOT JUST `list` — a stage-3 revision, and a real bug
     *    this page shipped for a while: patching only `list` left `board`
     *    answering `inertia: false` forever, so pressing "Board" on the
     *    already-React list tore the WHOLE shell down for a full document
     *    load instead of swapping the surface inside it — exactly the
     *    regression a rollout flag exists to avoid on the view it was
     *    supposed to cover. `calendar` joined the patch stage 4a for the
     *    identical reason, not a new one.
     *    ⚠️ NO LONGER NARROWED — stage 4b (batch H) removed the read this
     *    paragraph used to describe. Between server review finding 1 and this
     *    fix, this method resolved {@see \App\Services\CalendarPreference}
     *    for the calendar tab alone and turned its own `inertia` back to
     *    `false` whenever the reader's stored mode was `day`/`days`, because
     *    those two windows still answered plain Blade HTML and
     *    `@inertiajs/core@3.7.0`'s `handleNonInertiaResponse()` shows the
     *    `#inertia-error-dialog` modal on a non-Inertia 200 rather than
     *    falling back (browser-proven, twice) — the same failure the whole
     *    `rendersReact()` gate exists to prevent, reached from a tab this
     *    method builds rather than from the URL directly. `AgendaHost.tsx`
     *    now renders both windows in React and `rendersReact()` answers true
     *    for all six `CalendarWindow` modes, so the tab's own href can no
     *    longer land anywhere but React — the narrowing would now be a stale
     *    read for a failure mode that no longer exists.
     *    ⚠️ NEVER READ THROUGH `Chrome::isReact()` — `SpaceTabStrip`'s own
     *    class docblock and dev-docs/2026-09-06-pijuapp-work-surfaces.md
     *    §3.7 both forbid it: `isReact()` matches by URL PREFIX and drops
     *    the query string entirely, so it cannot tell `?view=board` from
     *    `?view=list` on the very same `/mine` path.
     *
     * ⚠️ THE HREFS ARE `my-tasks.blade.php:216-224`'s `$viewQuery` closure,
     * ported rather than reinvented: through
     * {@see TaskSavedViewService::switchTo()}, carrying the scope and
     * nothing else — no filters, no sort, no grouping. `list`/`board`/`calendar`
     * are the views a tab press can land on as of stage 4a, and — unlike the
     * Blade page's own closure — none of these three tab hrefs ever carries a
     * calendar window: a tab press is "switch views", not "and reopen the
     * window I had", so a reader leaving the calendar for the list and back
     * again lands on whatever their stored calendar preference says, exactly
     * as a bare `?view=calendar` always has.
     *
     * @param int $personalId
     * @param bool $bareUrlClaimed `ViewPreference::claimsBareUrl(...)`,
     *        already resolved by the controller and carried on the wire
     *        payload's own `bareUrlClaimed` key.
     * @param string $scope
     * @param array<int, string>|null $viewTabsWithout {@see self::chrome()}'s
     *        own — null is `/mine`'s literal `['activity']`, an array is a
     *        board's `SpaceTabs::hiddenIn($tabs)`.
     * @param string $view The view actually being rendered — `chrome()`'s
     *        own `$view`, read off `$payload['view']`. Decides ONLY which
     *        item's `current` is `true` ({@see SpaceTabStrip::for()}'s own
     *        fourth argument); the patch below still names `list`, `board`,
     *        `calendar` and `timeline` by their own literal keys, never by
     *        comparing against this, because all of those tabs' `inertia` flags
     *        answer the same question regardless of which one is on screen
     *        right now.
     * @return array{label: string, items: array<int, array<string, mixed>>}
     */
    private function tabs(
        int $personalId,
        bool $bareUrlClaimed,
        string $scope,
        string $view,
        string $base = '/mine',
        ?array $viewTabsWithout = null,
        int $tenantId = 0,
        ?string $calendarMode = null
    ): array {
        $href = static function (?string $wanted) use ($bareUrlClaimed, $scope, $base): string {
            $keeps = array_filter([
                'view' => TaskSavedViewService::switchTo($wanted, $bareUrlClaimed),
                'scope' => MyTaskQuery::queryScope($scope),
            ], static fn ($value): bool => $value !== null && $value !== '');

            return $base . ($keeps === [] ? '' : '?' . http_build_query($keeps));
        };

        // ⚠️ THE LITERAL IS NOW THE `/mine` FALLBACK, NOT THE ANSWER.
        // `['activity']` was hard-coded here because this page has no single
        // board whose `space_tabs` row could be asked (this method's own
        // docblock, and {@see \App\Services\SpaceTabStrip::for()}'s
        // `$without` note) — still true, and still exactly what `null`
        // produces. A BOARD does have one, and hands it down as
        // `SpaceController.php:992`'s `SpaceTabs::hiddenIn($tabs)`: the same
        // list `app.partials.view-switch` is given on `space.blade.php`, so
        // the React strip hides precisely the tabs the Blade strip hides.
        //
        // ⚠️ THE `??` IS RESOLVED HERE RATHER THAN PASSED THROUGH. Handing
        // `SpaceTabStrip::for()` a `null` would mean "ask
        // `hiddenFor($personalId)`" — the reader's own personal board — which
        // is the one thing `/mine` must never do.
        $strip = SpaceTabStrip::for($personalId, $base, [], $view, $href, $viewTabsWithout ?? ['activity', 'notes'], $tenantId, $calendarMode);

        // ⚠️ ONE ANSWER FOR BOTH SURFACES NOW, AND IT USED TO BE TWO. While
        // `config('tasks.react_mine')` existed this loop branched: a board's
        // four view tabs were React outright ({@see \App\Http\Controllers\SpaceController::show()},
        // since work surfaces page 12) while `/mine`'s list/board/calendar had
        // to TRACK the rollout flag, downwards included, or a `<Link>` landed
        // on a Blade response. `my-tasks.blade.php` is gone and every view
        // `/mine` can answer is Inertia, so the two surfaces agree and the
        // branch — with the `$onBoard` argument that fed it — went with the
        // flag.
        //
        // ⚠️ THE PATCH ITSELF STAYS, THOUGH IT AGREES WITH
        // {@see \App\Services\SpaceTabs::REACT_VIEWS} TODAY. That list names
        // all four, so {@see SpaceTabStrip::for()} already hands back `true`
        // and this loop changes nothing right now. It is stated anyway because
        // this class must not depend on a list it does not own to get its own
        // surface right: a view dropped from `REACT_VIEWS` for a BOARD's
        // reasons would otherwise silently make `/mine`'s tab full-load.
        //
        // ⚠️ AND THE FOUR ARE NAMED BY LITERAL KEY, WHICH IS THE BUG CLASS
        // THAT ALREADY BIT `board` ONCE. A view admitted to
        // {@see \App\Http\Controllers\MyTasksController::rendersReact()}
        // without being added HERE full-loads instead of visiting.
        foreach ($strip['items'] as &$item) {
            if (in_array($item['key'], ['list', 'board', 'calendar', 'timeline'], true)) {
                $item['inertia'] = true;
            }
        }

        unset($item);

        // ⚠️ THE MATRIX IS `/mine`'S ALONE and is not in SpaceTabs::CATALOGUE,
        // which a board's strip, its tab settings and a published space all
        // read. Appended here, right after the Timeline, for the reader's own page only.
        if ($base === '/mine') {
            $at = array_search('timeline', array_column($strip['items'], 'key'), true);

            array_splice($strip['items'], $at === false ? count($strip['items']) : $at + 1, 0, [[
                'key' => 'matrix',
                'glyph' => 'fas ' . self::MATRIX_GLYPH,
                'label' => __('app.js.view_matrix'),
                'href' => $href('matrix'),
                'current' => $view === 'matrix',
                'inertia' => true,
            ]]);
        }

        return $strip;
    }

    /**
     * The two sentences above the list —
     * `resources/views/app/partials/sort-notice.blade.php` (all 46 lines)
     * and `resources/views/app/partials/group-notice.blade.php` (all 46
     * lines). Each is drawn only under its own `@unless`, both can be true at
     * once, and both are composed EXACTLY as those partials do — including
     * {@see TaskSort::fieldNames()} / {@see TaskGrouping::fieldNames()},
     * because a field grouping named by its KEY rather than its NAME is
     * `group-notice.blade.php`'s own recorded defect: "Sorted by
     * tasks.sort_field.2" once printed on screen, because a missing
     * translation key comes back as the key itself.
     *
     * ⚠️ ORDERED sort FIRST, THEN group — `list.blade.php:596` includes the
     * sort notice, `:602` the group notice, in that order, and a list can be
     * sorted AND grouped at once, so both entries can be present together.
     *
     * @param TaskSort $sort
     * @param TaskGrouping $grouping
     * @param iterable<object> $fields Canonical `FieldDefinition` rows —
     *        `TaskSort::fieldNames()`/`TaskGrouping::fieldNames()`'s own
     *        expected shape.
     * @return array<int, array{glyph: string, text: string}>
     */
    private function notices(TaskSort $sort, TaskGrouping $grouping, iterable $fields): array
    {
        $notices = [];

        if (!$sort->isManual()) {
            $sortFieldNames = TaskSort::fieldNames($fields);

            $sortedBy = implode(', ', array_map(
                static fn (array $item): string => $sortFieldNames[$item['key']]
                    ?? __('app.sort_' . $item['key']),
                $sort->sorts
            ));

            $notices[] = [
                'glyph' => 'fas fa-arrow-down-short-wide',
                'text' => __('app.sorted_no_drag', ['order' => $sortedBy]),
            ];
        }

        if (!$grouping->isSection()) {
            $groupFieldNames = TaskGrouping::fieldNames($fields);
            $groupedBy = $groupFieldNames[$grouping->key] ?? __('app.group_' . $grouping->key);

            $notices[] = [
                'glyph' => 'fas ' . TaskGrouping::iconFor($grouping->key),
                'text' => __('app.grouped_no_drag', ['name' => $groupedBy]),
            ];
        }

        return $notices;
    }

    /**
     * The list's heading plan — `resources/views/app/partials/list.blade.php:345-455`'s
     * `$columnPlan` and its separate, locked `$nameColumn` (`:484-498`),
     * ported exactly: the four base keys (label, assignee, due, priority),
     * then `space` — `/mine` always passes `spaceColumn: true`,
     * `list.blade.php:361-366`'s own reason — then `workspace` for a reader
     * in more than one, then one per templated field, with the reader's
     * stored `$columnOrder` laid over the lot.
     *
     * ⚠️ RETURNED AS ONE ORDERED ARRAY, NAME COLUMN FIRST. Blade draws the
     * name column as a separate `<th>` before the loop
     * (`list.blade.php:618-646` then `:648`) because it also decides whether
     * `data-col`/the move-and-hide menu group are drawn at all — but nothing
     * downstream of stage 1 needs that split: there is no move/hide
     * affordance yet (stage 2's own `list-columns`), so the one fact that
     * still matters — LOCKED, never arrangeable — travels as this array's
     * own `locked` flag instead of a second top-level shape the container
     * would have to special-case just to put back together in order.
     *
     * ⚠️ EACH COLUMN ALSO CARRIES ITS OWN SORT HREFS AND CURRENT DIRECTION —
     * `list.blade.php:457-474`'s `$columnDirection` closure and
     * `app.partials.column-head`'s menu (`:107-131`), ported the same way.
     * ⚠️ A FIELD SAYS A DIRECTION BY ITS TYPE — `sort_dir_field_<TYPE>_<dir>`
     * — NEVER BY ITS ID: `sort_dir_field.12_asc` is a key no lang file will
     * ever have, and `list.blade.php`'s own comment on `$columnDirection`
     * records this exact defect once printing the literal key on screen.
     *
     * ⚠️ GROUP HREFS ARE DELIBERATELY NOT HERE, only the `groupable` flag.
     * `column-head.blade.php`'s menu also offers "Group by this column", but
     * that is a heading MENU action — stage 2/6 territory
     * (dev-docs/2026-09-09-pijuapp-my-tasks.md §6) — and this batch's own
     * brief names only "sort href and current direction" for what a column
     * carries. `groupable` still ships so a later stage knows which columns
     * qualify without re-deriving it from `groupOptions` a second time.
     *
     * @param TaskSort $sort
     * @param callable $sortHref `fn(string $param): string` — built once in
     *        {@see self::chrome()} and shared by every sortable column.
     * @param array<int, string> $sortOptions
     * @param array<int, string> $groupOptions
     * @param iterable<object> $fields Canonical `FieldDefinition` rows.
     * @param array<int, array{key: string, hidden: bool}> $columnOrder
     *        {@see \App\Services\ColumnPreference::resolve()}'s own return —
     *        already the reader's arrangement laid over what this page
     *        offers, so nothing here re-derives `ColumnPreference::apply()`.
     * @return array<int, array<string, mixed>>
     */
    private function columns(
        TaskSort $sort,
        callable $sortHref,
        array $sortOptions,
        array $groupOptions,
        iterable $fields,
        array $columnOrder,
        ?TaskGrouping $grouping = null,
        ?callable $groupHref = null
    ): array {
        $fieldsById = [];

        foreach ($fields as $field) {
            $fieldsById[(int) $field->id] = $field;
        }

        // list.blade.php:392-408 — the fixed columns' own words and widths.
        // ⚠️ NO 'title' ENTRY HERE, ON PURPOSE. It is never a member of
        // $columnOrder — list.blade.php's own $columnKeys excludes it, and so
        // does MyTasksController's ColumnPreference::resolve() call the
        // controller builds `columnOrder` from — because it is drawn
        // separately, always first, and locked. Built below instead, by hand.
        $labels = [
            TaskSort::LABEL => __('app.labels'),
            TaskSort::ASSIGNEE => __('app.assignee'),
            TaskSort::COLLABORATORS => __('app.collaborators'),
            TaskSort::DUE => __('app.due'),
            TaskSort::PRIORITY => __('app.priority'),
            TaskSort::SPACE => __('app.task_visibility'),
            TaskSort::WORKSPACE => __('app.workspace'),
        ];

        $classes = [
            TaskSort::LABEL => 'tasks-col-labels',
            TaskSort::ASSIGNEE => 'tasks-col-assignee',
            TaskSort::COLLABORATORS => 'tasks-col-collaborators',
            TaskSort::DUE => 'tasks-col-due',
            TaskSort::PRIORITY => 'tasks-col-priority',
            TaskSort::SPACE => 'tasks-col-space',
            TaskSort::WORKSPACE => 'tasks-col-workspace',
        ];

        // list.blade.php:470-474's $columnDirection closure, ported verbatim.
        $direction = static function (?FieldDefinition $field, string $key, string $way): string {
            return $field !== null
                ? __('app.sort_dir_field_' . $field->type . '_' . $way)
                : __('app.sort_dir_' . $key . '_' . $way);
        };

        // app.partials.column-head's own menu (:41-131), as data: one column
        // entry, sort href and current direction included.
        $entry = static function (
            string $key,
            string $label,
            string $class,
            string $cellClass,
            bool $hidden,
            bool $locked,
            ?FieldDefinition $field
        ) use ($sort, $sortOptions, $groupOptions, $sortHref, $direction, $grouping, $groupHref): array {
            $sortable = in_array($key, $sortOptions, true);
            $groupable = in_array($key, $groupOptions, true);
            $isSorted = $sortable && $sort->key === $key;

            $sortInfo = null;

            if ($sortable) {
                $sortInfo = [
                    'current' => $isSorted ? $sort->direction : null,
                    'asc' => [
                        'href' => $sortHref($sort->only($key, TaskSort::ASC)->toParam()),
                        'label' => $direction($field, $key, TaskSort::ASC),
                    ],
                    'desc' => [
                        'href' => $sortHref($sort->only($key, TaskSort::DESC)->toParam()),
                        'label' => $direction($field, $key, TaskSort::DESC),
                    ],
                    // The way back — column-head.blade.php:124-129 — only
                    // where there is one to take.
                    'clearHref' => $isSorted ? $sortHref($sort->without($key)->toParam()) : null,
                    'clearLabel' => __('app.sort_manual'),
                ];
            }

            $groupInfo = null;

            if ($groupable && $groupHref !== null) {
                $isGrouped = $grouping !== null && $grouping->key === $key;
                $groupInfo = [
                    'isGrouped' => $isGrouped,
                    'href' => $isGrouped ? $groupHref('') : $groupHref($key),
                    'label' => $isGrouped ? __('app.clear_grouping') : __('app.group_by_this'),
                    'icon' => $isGrouped ? 'fas fa-xmark' : ('fas ' . TaskGrouping::iconFor($key)),
                ];
            }

            return [
                'key' => $key,
                'label' => $label,
                'class' => $class,
                'cellClass' => $cellClass,
                'hidden' => $hidden,
                'locked' => $locked,
                'sortable' => $sortable,
                'groupable' => $groupable,
                'sort' => $sortInfo,
                'group' => $groupInfo,
                // ⚠️ THE COLUMN'S OWN PICTURE, STATED HERE FOR THE SAME REASON
                // BLADE STATES IT. `list.blade.php:686-696` writes this into
                // `data-col-icon` and says why: "the `+` menu needs it for a
                // column it is bringing back and the heading itself draws a
                // chevron, which says nothing about what the column holds.
                // list-columns.js reads it rather than keeping a second table
                // of icons in JavaScript." A React payload has no attribute to
                // read, so the batch that drew this menu had to keep exactly
                // that second table — disclosed in its own report as a mirror
                // wanting a server field. This is the server field.
                // ⚠️ THE `fas` PREFIX IS PART OF THE VALUE HERE, and it is not
                // in Blade's. `TaskSort::ICONS` holds bare `fa-*` names and
                // both drawing sites add the style themselves —
                // `list.blade.php:749` writes `class="fas {{ … }}"` and
                // `list-columns.js:377` does `'fas ' + …`. Every glyph on a
                // React work surface instead travels as a FULL Font Awesome
                // class string (see `Mine.tsx`'s own `icon()` note), so the
                // composition happens once, here, rather than at each of the
                // React sites that would otherwise each have to remember it.
                'icon' => 'fas '.($field !== null ? TaskSort::FIELD_ICON : TaskSort::iconFor($key)),
            ];
        };

        $plan = [];

        foreach ($columnOrder as $column) {
            $key = (string) ($column['key'] ?? '');
            $fieldId = TaskSort::fieldIdOf($key);
            $field = $fieldId !== null ? ($fieldsById[$fieldId] ?? null) : null;

            // list.blade.php:429-434 — a stored key this page no longer
            // offers is already dropped by ColumnPreference::apply()
            // upstream; this only guards a $columnOrder resolved against a
            // different list than the one built above.
            if ($field === null && !isset($labels[$key])) {
                continue;
            }

            $plan[] = $entry(
                $key,
                // A field is called what the team typed into their own
                // board — list.blade.php:439-440.
                $field !== null ? (string) $field->name : $labels[$key],
                $field !== null ? 'tasks-field-col' : $classes[$key],
                $field !== null ? 'tasks-field-cell' : $classes[$key],
                !empty($column['hidden']),
                false,
                $field
            );
        }

        // list.blade.php:484-498's $nameColumn. Built through the same
        // $entry() as every other column — 'title' is a real TaskSort key
        // and 'sortable' falls out of the same $sortOptions check — so this
        // is the one call site that states its label/class by hand rather
        // than reading $labels/$classes, which carry no 'title' entry.
        $name = $entry(TaskSort::TITLE, __('app.tasks'), 'tasks-col-name', 'tasks-col-name', false, true, null);

        return [$name, ...$plan];
    }

    /**
     * The toolbar's own chrome — the twelfth key, and the only one of the
     * twelve that is never `null`: `saved-views.blade.php`,
     * `sort-menu.blade.php`, `group-menu.blade.php` and `filters.blade.php`'s
     * quick chips all draw on every one of the four views, where
     * `boardChrome`/`calendarChrome`/`timelineChrome` each answer for one.
     * dev-docs/vanilla-maps/stage6-build-plan.md §4 names six wire gaps this
     * closes in one place:
     *
     *   1. `TaskSavedViewService::PRESETS` (the five stock rows) — {@see
     *      self::savedViewsChrome()}'s own `presets`.
     *   2. `SavedView::NAME_MAX` — `savedViews.nameMax`.
     *   3. The saved-view picker's nineteen sentences — resolved
     *      server-side, `:name` left in the two that need it, exactly as
     *      `saved-views.blade.php:167-178` ships them to `data-saved-*`
     *      attributes today rather than to `window.translations`.
     *   4. The sort and group pickers' own hrefs — `$sortHref` already
     *      exists ({@see self::sortHref()}, built for the list's column
     *      headings) and is REUSED rather than rebuilt; {@see
     *      self::groupHref()} is its twin, ported from
     *      `my-tasks.blade.php:166-176` (`$groupHref` had no PHP home before
     *      this).
     *   5. The four view-kind glyphs (`savedViews.kinds`, off
     *      `SpaceTabs::CATALOGUE` — the same map `saved-views.blade.php:120-125`'s
     *      own `$savedViewGlyphs` keeps a documented second copy of, per
     *      `SpaceTabs::CATALOGUE`'s own docblock) and a per-row `unavailable`/
     *      `href` pair ({@see self::savedViewsChrome()}'s own `rows[]`).
     *
     * A SEVENTH, NAMED BY THE BOARD DESIGN RATHER THAN BY STAGE 6:
     * `savedViews.endpoint`, which route family this picker's three writes
     * post to. `saved-views.blade.php:160` has always stated it on the page
     * (`data-saved-endpoint`); `useSavedViews.ts:71` hard-codes `/mine/views`,
     * which is correct on exactly one surface. See
     * {@see self::savedViewsChrome()}'s own note on the key.
     *
     * ⚠️ `rows[].unavailable` IS STILL ALWAYS `false` ON `/mine`, AND THAT IS
     * {@see self::tabs()}'S OWN RULE, NOT AN OMISSION HERE. It is tempting to
     * have this ask {@see \App\Services\SpaceTabs::hiddenFor()} for the
     * personal space — the general mechanism `saved-views.blade.php`'s own
     * `$viewTabsWithout` is elsewhere a name for — but {@see self::tabs()}'s
     * own docblock, three methods up, already settled exactly this question
     * for the identical page: "this page spans every personal board the
     * reader has, across every workspace, so no SINGLE board's `space_tabs`
     * row could ever be the right one to ask" — which is why `tabs()` falls
     * back to `without: ['activity']` rather than letting `SpaceTabStrip`
     * call `hiddenFor()` at all. The saved-views picker asks the identical
     * question about the identical page and must answer it the identical
     * way: `saved-views.blade.php`'s own comment ("My tasks … has no board
     * setting to obey") is correct, not stale.
     *
     * ⚠️ **THE "FUTURE PAGE THAT DOES HAVE ONE BOARD TO ASK" IS HERE** —
     * dev-docs/2026-09-14-pijuapp-board-design.md, `/spaces/{space}`. It
     * arrives through {@see self::chrome()}'s own `$viewTabsWithout`, the
     * board's `SpaceTabs::hiddenIn($tabs)`, and `unavailable` is
     * `saved-views.blade.php:140`'s own `$savedViewGone` over it: a row
     * naming a screen this board's owner turned off is inert, because
     * `SpaceController::show()` answers `?view=timeline` on a Timeline-less
     * board with a redirect to the bare board — so the press would silently
     * drop every filter the row was saved for. `href` is `null` exactly
     * then, which is what `props.ts:2044` already declares for it.
     *
     * ⚠️ AND THAT PAGE INHERITS ONE GAP, RECORDED HERE BECAUSE THIS IS WHERE
     * SOMEBODY READING THE FLAG WILL BE LOOKING — IT IS NOW REACHABLE
     * RATHER THAN HYPOTHETICAL. `saved-views.blade.php:256` puts `aria-disabled` on
     * the unavailable row; `MineSavedViews.tsx` draws that row as a `Text`,
     * and no Tier A primitive can emit the attribute — `packages/ui` has no
     * occurrence of it at all, `accessibilityState` belongs to `PressableProps`
     * alone, and even there this wrapper never reads its `disabled` member
     * (react-native-web's own `Pressable` writes `aria-disabled` from the
     * plain `disabled` prop instead). So the row is inert by construction —
     * no `href`, no `onPress`, not focusable — but a screen reader is not
     * TOLD it is unavailable. Nothing is lost on `/mine`, where the flag is
     * still always `false`; ON A BOARD WITH A TAB TURNED OFF IT IS NOW TRUE,
     * and the Blade row it replaces does carry the attribute. Either
     * `packages/ui`'s `TextProps` grows it or the row becomes a disabled
     * `Pressable` — a `packages/ui` decision, not a caller's, and not this
     * class's to take: the flag is shipped truthfully here so that fix has
     * something real to land against.
     *
     * ⚠️ EVERY HREF GOES THROUGH `ViewState::query()` OR
     * `SpaceFilters::toQuery()` (which is `ViewState::query()` under the
     * same name — {@see \App\Services\SpaceFilters::toQuery()}), NEVER
     * `http_build_query()` — the one rule every closure in this method
     * shares with {@see self::sortHref()}.
     *
     * @param array<string, mixed> $payload `MineWire::forView()`'s return —
     *        see {@see self::chrome()}'s own docblock. `savedViews`,
     *        `savedViewCurrent`, `savedViewState`, `sort`, `grouping`,
     *        `filters`, `sortOptions`, `groupOptions`, `fields` all ride on
     *        {@see \App\Services\MineWire::COMMON_KEYS} or per-view props
     *        already; nothing here is new on the wire MineWire itself sends.
     * @return array<string, mixed>
     */
    private function toolbarChrome(array $payload, string $base = '/mine', ?array $viewTabsWithout = null): array
    {
        /** @var TaskSort $sort */
        $sort = $payload['sort'];
        /** @var TaskGrouping $grouping */
        $grouping = $payload['grouping'];
        /** @var SpaceFilters $filters */
        $filters = $payload['filters'];
        $scope = (string) ($payload['scope'] ?? MyTaskQuery::SCOPE_ALL);
        $fields = $payload['fields'] ?? [];
        $view = (string) ($payload['view'] ?? 'list');
        $calendar = ($payload['calendar'] ?? null) instanceof CalendarWindow
            ? $payload['calendar']
            : null;

        $sortHref = $this->sortHref($filters, $scope, $grouping, $view, $calendar, $base);
        $groupHref = $this->groupHref($filters, $scope, $sort, $view, $base);

        // sort-menu.blade.php:74-97's own $sortFieldMeta/$sortName/$sortDirection,
        // ported verbatim — the picker's row names and direction words, a
        // board's own custom fields included.
        $sortFieldMeta = [];

        foreach ($fields as $field) {
            $sortFieldMeta[TaskSort::fieldKey((int) $field->id)] = [
                'name' => (string) $field->name,
                'type' => (string) $field->type,
            ];
        }

        $sortName = static function (string $key) use ($sortFieldMeta): string {
            return $sortFieldMeta[$key]['name'] ?? __('app.sort_' . $key);
        };

        $sortDirection = static function (string $key, string $direction) use ($sortFieldMeta): string {
            return isset($sortFieldMeta[$key])
                ? __('app.sort_dir_field_' . $sortFieldMeta[$key]['type'] . '_' . $direction)
                : __('app.sort_dir_' . $key . '_' . $direction);
        };

        $sortOptions = $payload['sortOptions'] ?? TaskSort::MINE_OPTIONS;
        $sortStacks = TaskSort::stacks($sortOptions);
        $sortCount = $sort->count();

        $sortRows = [];

        foreach ($sort->sorts as $at => $entry) {
            $key = $entry['key'];
            $direction = $entry['direction'];

            $row = [
                'key' => $key,
                'name' => $sortName($key),
                'icon' => 'fas ' . TaskSort::iconFor($key),
                'dirLabel' => $sortDirection($key, $direction),
                'dirHref' => $sortHref($sort->flipped($key)->toParam()),
                'dropHref' => $sortHref($sort->without($key)->toParam()),
            ];

            // sort-menu.blade.php:190-206 — absent at the ends of the
            // stack, exactly as the chevrons themselves are absent there.
            if ($at > 0) {
                $row['upHref'] = $sortHref($sort->moved($key, -1)->toParam());
            }

            if ($at < $sortCount - 1) {
                $row['downHref'] = $sortHref($sort->moved($key, 1)->toParam());
            }

            $sortRows[] = $row;
        }

        $sortAdd = [];

        foreach ($sort->unused($sortOptions) as $key) {
            $sortAdd[] = [
                'key' => $key,
                'name' => $sortName($key),
                'icon' => 'fas ' . TaskSort::iconFor($key),
                'href' => $sortHref($sort->with($key)->toParam()),
            ];
        }

        // group-menu.blade.php:56-63's own $groupFieldNames/$groupName.
        $groupFieldNames = TaskGrouping::fieldNames($fields);

        $groupName = static function (string $key) use ($groupFieldNames): string {
            return $groupFieldNames[$key] ?? __('app.group_' . $key);
        };

        $groupIsSection = $grouping->isSection();
        $groupRows = [];

        foreach (($payload['groupOptions'] ?? []) as $key) {
            $isCurrent = $grouping->key === $key;

            $row = [
                'key' => $key,
                'name' => $groupName($key),
                'icon' => 'fas ' . TaskGrouping::iconFor($key),
                'isCurrent' => $isCurrent,
            ];

            // group-menu.blade.php:118-119 draws the current row as a
            // <span>, never a link — there is nowhere for it to go.
            if (!$isCurrent) {
                $row['href'] = $groupHref($key === TaskGrouping::SECTION ? '' : $key);
            }

            $groupRows[] = $row;
        }

        // my-tasks.blade.php:59-98's own $keepsWithFilters — hoisted here
        // too, exactly as that page hoists it, because both the quick chips
        // and the filter panel's own Clear need it.
        $keepsWithFilters = array_filter([
            'view' => $view === 'board' ? null : $view,
            'scope' => MyTaskQuery::queryScope($scope),
            'sort' => $sort->toParam() ?: null,
            'group' => $grouping->toParam() ?: null,
        ] + self::calendarKeeps($calendar));

        // filters.blade.php:196-197's own $quickHref.
        $quickHref = static function (array $delta) use ($filters, $keepsWithFilters, $base): string {
            return $base . $filters->toQuery(array_merge($keepsWithFilters, $delta));
        };

        $doneWindow = TaskDateWindow::SET;

        // filters.blade.php:211-283's own $quickChips, ported verbatim —
        // key, icon and order included. ⚠️ THE ICON IS 'fas ' PREPENDED
        // UNCONDITIONALLY, exactly as filters.blade.php:376's own
        // `class="fas {{ $chip['icon'] }}"` does — for 'incomplete' this
        // doubles into "fas far fa-circle", which looks like a mistake and
        // is not one: it is the class this page's DOM has today.
        // TaskSavedViewService::PRESETS' OWN 'far fa-circle' for the same
        // concept renders clean only because saved-views.blade.php never
        // prepends 'fas ' (see self::savedViewsChrome()) — two partials, two
        // conventions, each ported faithfully rather than reconciled.
        $quickIcon = [
            'incomplete' => 'far fa-circle',
            'completed' => 'fas fa-circle-check',
            'mine' => 'fas fa-user',
            'overdue' => 'fas fa-triangle-exclamation',
            'due-week' => 'fas fa-calendar-week',
        ];

        $quickChips = [
            [
                'key' => 'incomplete',
                'icon' => 'fas ' . $quickIcon['incomplete'],
                'label' => __('app.quick_incomplete'),
                'isOn' => $filters->hideDone,
                'href' => $quickHref($filters->hideDone
                    ? ['done' => $filters->hideDoneByDefault ? 'show' : null]
                    : ['done' => $filters->hideDoneByDefault ? null : 'hide', 'completed' => null]),
            ],
            [
                'key' => 'completed',
                'icon' => 'fas ' . $quickIcon['completed'],
                'label' => __('app.quick_completed'),
                'isOn' => $filters->completed === $doneWindow,
                'href' => $quickHref($filters->completed === $doneWindow
                    ? ['completed' => null]
                    : ['completed' => $doneWindow, 'done' => null]),
            ],
            // A space keeps "Just my tasks"; `/mine` has no assignee filter.
            ...($base === '/mine' ? [] : [[
                'key' => 'mine',
                'icon' => 'fas ' . $quickIcon['mine'],
                'label' => __('app.quick_mine'),
                'isOn' => $filters->assignee === SpaceFilters::ME,
                'href' => $quickHref([
                    'assignee' => $filters->assignee === SpaceFilters::ME ? null : SpaceFilters::ME,
                ]),
            ]]),
            [
                'key' => 'overdue',
                'icon' => 'fas ' . $quickIcon['overdue'],
                'label' => __('app.window_overdue'),
                'isOn' => $filters->due === TaskDateWindow::OVERDUE,
                'href' => $quickHref([
                    'due' => $filters->due === TaskDateWindow::OVERDUE ? null : TaskDateWindow::OVERDUE,
                ]),
            ],
            [
                'key' => 'due-week',
                'icon' => 'fas ' . $quickIcon['due-week'],
                'label' => __('app.window_next_week'),
                'isOn' => $filters->due === TaskDateWindow::WEEK,
                'href' => $quickHref([
                    'due' => $filters->due === TaskDateWindow::WEEK ? null : TaskDateWindow::WEEK,
                ]),
            ],
        ];

        // my-tasks.blade.php:311-323's own $clearKeeps.
        $clearKeeps = $filters->search === null
            ? $keepsWithFilters
            : $keepsWithFilters + ['q' => $filters->search];

        if ($filters->workspace !== null) {
            $clearKeeps += ['workspace' => $filters->workspace];
        }

        $toolbar = [
            'sortRows' => $sortRows,
            'sortAdd' => $sortAdd,
            'groupOptions' => $groupRows,
            'quickChips' => $quickChips,
            'filtersClearHref' => $base . ViewState::query($clearKeeps),
            'savedViews' => $this->savedViewsChrome($payload, $view, $scope, $base, $viewTabsWithout),
            // ⚠️ THE LABELS OBJECT — stage 6 fix round, and why the fix batch
            // ran first. `FilterPicker.tsx`, `SortPicker.tsx` and
            // `GroupPicker.tsx` each named the identical gap independently
            // (their own top docblocks): roughly forty caption/option words
            // these panels need live at ROOT scope in `lang/{en,it,es}/
            // app.php`, never in the `js` group `php artisan lang:js`
            // projects into the browser — so a bare `t()` call would answer
            // its own key, unresolved, on screen. Every key below was
            // VERIFIED present at root scope in all three locales before
            // this batch ran; this adds zero new translated strings.
            //
            // ⚠️ RESOLVED HERE, NOT DUPLICATED INTO THE `js` GROUP — the
            // same choice {@see self::savedViewsChrome()} already made for
            // its own nineteen sentences, for the identical reason: these
            // are PAGE facts (the filter panel's captions, the sort/group
            // pickers' own words), unchanged by a fetch-more, so nothing
            // here needs the browser's own translation store at all.
            //
            // ⚠️ `set`/`none` (fvop VALUES, not keys) AND `fas fa-layer-
            // group` (a glyph, `GroupPicker.tsx`'s own `FALLBACK_ICON`) ARE
            // DELIBERATELY ABSENT — they sit in the same constant blocks as
            // the real keys below but name neither a lang key nor a caption.
            //
            // ⚠️ THIS BATCH ADDS THE OBJECT AND ITS TYPES ONLY. Rewiring
            // `FilterPicker.tsx`/`SortPicker.tsx`/`GroupPicker.tsx` to read
            // `toolbarChrome.labels` instead of their own bare-string
            // constants is the next round's, per file ownership — this key
            // is written complete and documented so that round has
            // something correct to consume the moment it starts.
            'labels' => [
                'addFilter' => __('app.add_filter'),
                'addSort' => __('app.add_sort'),
                'anyAssignee' => __('app.any_assignee'),
                'anyCreator' => __('app.any_creator'),
                'anyDue' => __('app.any_due'),
                'anyField' => __('app.any_field'),
                'anyLabel' => __('app.any_label'),
                'anyPriority' => __('app.any_priority'),
                'anySpace' => __('app.any_space'),
                'anyTime' => __('app.any_time'),
                'clearFilters' => __('app.clear_filters'),
                'clearGrouping' => __('app.clear_grouping'),
                'clearSorts' => __('app.clear_sorts'),
                'completedOn' => __('app.completed_on'),
                'completionStatus' => __('app.completion_status'),
                'createdBy' => __('app.created_by'),
                'createdByMe' => __('app.created_by_me'),
                'createdOn' => __('app.created_on'),
                'creatorUnknown' => __('app.creator_unknown'),
                'customField' => __('app.custom_field'),
                'fieldAnyAnswer' => __('app.field_any_answer'),
                'fieldCondition' => __('app.field_condition'),
                'fieldMatches' => __('app.field_matches'),
                'fieldNoAnswer' => __('app.field_no_answer'),
                'fieldValue' => __('app.field_value'),
                'fieldValuePlaceholder' => __('app.field_value_placeholder'),
                'filterDue' => __('app.filter_due'),
                'group' => __('app.group'),
                'modifiedOn' => __('app.modified_on'),
                'moveSortDown' => __('app.move_sort_down'),
                'moveSortUp' => __('app.move_sort_up'),
                'noMoreFilters' => __('app.no_more_filters'),
                'quickFilters' => __('app.quick_filters'),
                'removeFilter' => __('app.remove_filter'),
                'removeSort' => __('app.remove_sort'),
                'reorderSort' => __('app.reorder_sort'),
                'space' => __('app.space'),
                'unlabelled' => __('app.unlabelled'),
                'windowDated' => __('app.window_dated'),
                'windowFinished' => __('app.window_finished'),
                'windowLastMonth' => __('app.window_last_month'),
                'windowLastWeek' => __('app.window_last_week'),
                'windowNextMonth' => __('app.window_next_month'),
                'windowNextWeek' => __('app.window_next_week'),
                'windowOverdue' => __('app.window_overdue'),
                'windowToday' => __('app.window_today'),
                'windowUndated' => __('app.window_undated'),
                'windowUnfinished' => __('app.window_unfinished'),
                // `filters.blade.php:381-383` — said inside a LIT quick
                // chip, so its state is announced and not only coloured.
                // Not one of the pickers' own forty-seven: the toolbar
                // batch's own report named it as a forty-eighth word the
                // NEXT round (the quick chips) needs.
                'quickOn' => __('app.quick_on'),
            ],
            // ⚠️ A CHOICE STRING, NOT A STATIC LABEL — kept OUT of the
            // dictionary above on purpose: every entry in `labels` means the
            // same thing on every response, and this one does not — it is
            // resolved against `$sortCount`, THIS response's own count of
            // stacked orders. `SortPicker.tsx:106` currently reads it
            // through `tChoice('sorts_count', count)`, which calls the
            // browser translator for a ROOT-scope key and gets the bare key
            // back — `resources/js/web/t.ts`'s own documented miss
            // behaviour — because `sorts_count` is not in the `js` group
            // either. `trans_choice()` is the server function `tChoice()`
            // exists only to re-derive from a string that already crossed;
            // asking the SERVER, which already knows `$sortCount`, is the
            // fix, not a client-side re-implementation of Laravel's own
            // plural rule.
            'sortsCountLabel' => trans_choice('app.sorts_count', $sortCount),
            // ⚠️ THE SECOND CHOICE STRING, AND THE ONE THAT WAS RENDERING AS
            // ITS OWN KEY ON A LIVE TOOLBAR. `filters.blade.php:178-180`
            // builds `$filterLabel` this way and draws it at `:290` as the
            // trigger's VISIBLE label (and at `:284` as its tooltip), so
            // `FilterPicker.tsx`'s own `tChoice('filters_count', count)` put
            // the literal word `filters_count` on screen the moment anything
            // was filtered — `filters_count` is root-scope only, exactly like
            // `sorts_count` above. Found by the filter batch, which could not
            // close it: the fix is here and in `props.ts`, neither of them its
            // files.
            //
            // ⚠️ THE SUBTRACTION IS `filters.blade.php:174-175`'S, NARROWED TO
            // THIS PAGE. Blade drops the workspace from the count only when
            // `$filterWorkspaceField` is false — and `my-tasks.blade.php:316`
            // passes exactly that, so on `/mine` the condition is simply "is a
            // workspace set". Stated as Blade states it rather than in its
            // general form, because the general form's other arm has no
            // meaning here and `partials/filters.blade.php:116` defaults the
            // flag the OTHER way for every page that does not pass it.
            'filtersCountLabel' => trans_choice(
                'app.filters_count',
                $filters->activeCount() - ($filters->workspace !== null ? 1 : 0)
            ),
        ];

        // sort-menu.blade.php:123 — only where there is something to clear.
        if ($sortStacks && $sortCount > 0) {
            $toolbar['sortClearHref'] = $sortHref('');
        }

        // group-menu.blade.php:94 — only where the grouping is not already
        // the sections.
        if (!$groupIsSection) {
            $toolbar['groupClearHref'] = $groupHref('');
        }

        return $toolbar;
    }

    /**
     * `my-tasks.blade.php:166-176`'s `$groupHref` closure, ported —
     * {@see self::sortHref()}'s twin, and the reason it did not need one
     * until now is that nothing before {@see self::toolbarChrome()} ever
     * rendered the group picker outside Blade.
     *
     * @param SpaceFilters $filters
     * @param string $scope
     * @param TaskSort $sort
     * @param string $view `chrome()`'s own `$view` — never a literal, so a
     *        grouping change lands back on the view it was pressed from.
     * @return \Closure(string): string
     */
    private function groupHref(
        SpaceFilters $filters,
        string $scope,
        TaskSort $sort,
        string $view,
        string $base = '/mine'
    ): \Closure {
        return static function (string $param) use ($filters, $scope, $sort, $view, $base): string {
            return $base . $filters->toQuery([
                'view' => $view === 'board' ? null : $view,
                'scope' => MyTaskQuery::queryScope($scope),
                // The order rides through: clearing the grouping is "put
                // the sections back", not "and throw away the order I
                // chose" — my-tasks.blade.php:172-174's own comment.
                'sort' => $sort->toParam() ?: null,
                'group' => $param === '' ? null : $param,
                // ⚠️ AND NOT $calendarKeeps, UNLIKE self::sortHref() —
                // my-tasks.blade.php:174-176's own comment, kept: this
                // picker is drawn on the list and the board only, never on
                // a page that has a calendar window.
            ]);
        };
    }

    /**
     * `toolbarChrome.savedViews` — `saved-views.blade.php`'s whole chrome:
     * the five stock presets, the reader's own rows' hrefs and
     * availability, the server's own name cap, the four view-kind glyphs,
     * and the picker's nineteen sentences (`:name` left in the two that
     * still need it — see {@see self::toolbarChrome()}'s own docblock, item
     * 3, on why these are resolved server-side rather than left to the `js`
     * translation group).
     *
     * @param array<string, mixed> $payload `savedViews`/`savedViewCurrent`/
     *        `savedViewState` all ride on
     *        {@see \App\Services\MineWire::COMMON_KEYS} already.
     * @param string $view `chrome()`'s own `$view`.
     * @param string $scope `chrome()`'s own `$scope`.
     * @param array<int, string>|null $viewTabsWithout {@see self::chrome()}'s
     *        own. ⚠️ THE `??` HERE IS `[]`, NOT {@see self::tabs()}'s
     *        `['activity']`, AND THE TWO DEFAULTS ARE DELIBERATELY DIFFERENT
     *        — each is its own partial's, ported: `app.partials.view-switch`
     *        is handed a literal `['activity']` by `my-tasks.blade.php`,
     *        while `saved-views.blade.php:138` writes `$viewTabsWithout ?? []`
     *        and means "nothing is unavailable here". They agree in effect on
     *        `/mine` (a saved view's `view` is one of board/list/calendar/
     *        timeline, never `activity`, so `['activity']` would exclude
     *        nothing either) and reconciling them would replace two faithful
     *        ports with one invented rule.
     * @return array<string, mixed>
     */
    private function savedViewsChrome(
        array $payload,
        string $view,
        string $scope,
        string $base = '/mine',
        ?array $viewTabsWithout = null
    ): array {
        /** @var Collection<int, SavedView> $savedViews */
        $savedViews = $payload['savedViews'] ?? new Collection();
        /** @var SavedView|null $savedViewCurrent */
        $savedViewCurrent = $payload['savedViewCurrent'] ?? null;
        $savedViewState = (string) ($payload['savedViewState'] ?? '');

        // saved-views.blade.php:66-83's own $savedViewLink/$presetHref.
        //
        // ⚠️ `cal` RIDES ALONG WITH THE ROW'S OWN MODE, NEVER THE PRESETS'
        // (they carry none). A picked row's link already names `?view=`,
        // which makes `TaskSavedViewService::landingIn()` answer null — so
        // without `cal` here, opening an Agenda/Month view would draw
        // whatever calendar mode the reader's `cal` preference last held,
        // not the one the view was saved on.
        $savedViewLink = static function (string $toView, ?string $toScope, string $toState, ?string $toMode = null) use ($base): string {
            return $base . ViewState::query(
                [
                    'view' => $toView,
                    'scope' => MyTaskQuery::queryScope($toScope),
                    'cal' => $toMode,
                ] + ViewState::parameters($toState)
            );
        };

        // saved-views.blade.php:85-89's own $savedScopeNarrows.
        $savedScopeNarrows = MyTaskQuery::queryScope($scope) !== null;

        $presets = [];

        foreach (TaskSavedViewService::presetsFor($base === '/mine' ? 'mine' : 'board') as $preset) {
            $presets[] = [
                'key' => $preset['key'],
                // saved-views.blade.php:219 draws this bare, with no 'fas '
                // prepended — unlike the quick chips (see
                // self::toolbarChrome()'s own comment on the two
                // conventions).
                'icon' => $preset['icon'],
                'name' => __($preset['nameKey']),
                'state' => $preset['state'],
                'href' => $savedViewLink($view, $scope, (string) $preset['state']),
                // saved-views.blade.php:91-113's own $stockState/$presetCurrent,
                // collapsed to one boolean per preset since only one can ever
                // match a given $savedViewState.
                'isOn' => $savedViewCurrent === null
                    && !$savedScopeNarrows
                    && $preset['state'] === $savedViewState,
            ];
        }

        // saved-views.blade.php:127-140's own $savedViewsOff/$savedViewGone,
        // ported rather than hard-coded false. `[]` on `/mine` — that page's
        // own `?? []`, and per self::toolbarChrome()'s docblock the only
        // honest answer there, since it has no single board's tab settings to
        // ask — so every row stays available and every href stays a real
        // link, exactly as before. A BOARD hands its own
        // `SpaceTabs::hiddenIn($tabs)` down and a row naming a screen that
        // board turned off goes inert.
        $savedViewsOff = $viewTabsWithout ?? [];

        $rows = [];

        foreach ($savedViews as $saved) {
            // ⚠️ THE ROW KEEPS ITS `view` WHEN A TAB IS TURNED OFF — the
            // board's own rule (`saved-views.blade.php:129-133`): a saved view
            // is work somebody did, and a setting being toggled is not a
            // reason to delete it. It stops being openable, and comes back the
            // day the tab does.
            $unavailable = in_array((string) $saved->view, $savedViewsOff, true);

            $rows[] = [
                'id' => (int) $saved->id,
                'unavailable' => $unavailable,
                // ⚠️ `null`, NOT A DEAD LINK — `saved-views.blade.php:255-256`
                // draws an `<a>` with NO `href` for exactly this row, and
                // `props.ts:2044` declares `href` as `string | null` with the
                // rule spelled out ("`null` exactly when `unavailable`").
                // Shipping the link anyway would hand the host a pressable
                // control onto a `?view=` this board answers with a redirect
                // to the bare board, silently dropping every filter the row
                // was saved for.
                'href' => $unavailable
                    ? null
                    : $savedViewLink((string) $saved->view, $saved->scope, (string) $saved->state, $saved->mode),
            ];
        }

        // saved-views.blade.php:116-125's own $savedViewGlyphs — the same
        // four pairs SpaceTabs::CATALOGUE already carries (that constant's
        // own docblock: "app.partials.saved-views still keeps a copy of
        // four of these, and says it does"), read from there rather than
        // hand-copied a third time.
        $kind = static fn (string $key): array => [
            'icon' => SpaceTabs::CATALOGUE[$key][0],
            'label' => __(SpaceTabs::CATALOGUE[$key][1]),
        ];

        return [
            'presets' => $presets,
            'rows' => $rows,
            // ⚠️ WHICH ROUTE FAMILY THIS PICKER POSTS TO, AND IT IS THE
            // SURFACE'S ANSWER RATHER THAN THE CLIENT'S.
            // `saved-views.blade.php:160` already forks exactly here —
            // `data-saved-endpoint="{{ $savedViewScope !== null ? '/mine/views'
            // : '/spaces/' . (int) $space->id . '/views' }}"` — under its own
            // note, "THE ENDPOINT IS THE SURFACE … the page states which one
            // it posts to, and the script never infers it".
            // `useSavedViews.ts:71` currently hard-codes `/mine/views`, which
            // is the same one-line-template-change-away silent rerouting
            // `routes/app.php:2046-2050` says the two route families exist to
            // prevent: `storeMine()` resolves the space through
            // `personalId()`, so a board posting there would file the board's
            // arrangement onto the reader's personal board and the row would
            // never appear in the picker that saved it.
            //
            // ⚠️ A BASE PATH, NOT A THREE-URL BUNDLE. The other two acts are
            // `{endpoint}/{id}` and `{endpoint}/{id}/delete`
            // (`routes/app.php:2030,2037,2041` for the board,
            // `:2053,2056,2060` for `/mine`) — the shape `useSavedViews.ts`
            // already builds from its own constant, so one string replaces it.
            //
            // ⚠️ DERIVED FROM `$base`, NOT FROM A SECOND ARGUMENT, BECAUSE
            // BOTH FAMILIES HANG OFF THE PAGE'S OWN ADDRESS: `/mine` →
            // `/mine/views`, `/spaces/13-marketing-site` →
            // `/spaces/13-marketing-site/views`. The slug half is decoration
            // the route discards ({@see \App\Support\SpacePath::PATTERN},
            // and `SpaceController::show(Request $request, int $space)` is
            // handed the identical segment on every board page load), so this
            // reaches the same `SavedViewController` action the Blade's bare
            // `(int) $space->id` does — and it cannot drift from the address
            // the reader actually arrived by, which a rebuilt id could.
            'endpoint' => $base . '/views',
            'nameMax' => SavedView::NAME_MAX,
            'kinds' => [
                'board' => $kind('board'),
                'list' => $kind('list'),
                'calendar' => $kind('calendar'),
                'timeline' => $kind('timeline'),
            ] + ($base === '/mine' ? ['matrix' => ['icon' => self::MATRIX_GLYPH, 'label' => __('app.js.view_matrix')]] : []),
            // saved-views.blade.php:167-178,201,332-378 — every sentence
            // resolved server-side, `:name` left in the two that need it.
            'title' => __('app.saved_views'),
            'saveThis' => __('app.saved_view_save_this'),
            'nameHint' => __('app.saved_view_name_hint'),
            'how' => __('app.saved_view_how'),
            'stockHow' => __('app.saved_view_stock_how'),
            'rename' => __('app.saved_view_rename'),
            'update' => __('app.saved_view_update'),
            'delete' => __('app.saved_view_delete'),
            'setDefault' => __('app.saved_view_set_default'),
            'unsetDefault' => __('app.saved_view_unset_default'),
            'unavailable' => __('app.saved_view_unavailable'),
            'save' => __('Save'),
            'failed' => __('app.js.saved_view_failed'),
            'deleteTitle' => __('app.saved_view_delete_title'),
            'deleteBody' => __('app.saved_view_delete_body'),
            'deleteConfirm' => __('app.saved_view_delete'),
            'overwriteTitle' => __('app.saved_view_overwrite_title'),
            'overwriteBody' => __('app.saved_view_overwrite_body'),
            'overwriteConfirm' => __('app.saved_view_overwrite_confirm'),
        ];
    }

    /**
     * The board's own chrome — `board.blade.php`, `board-menu.blade.php`,
     * `board-hint.blade.php`, `detail-choices.blade.php` and
     * `wip-count.blade.php`'s sentences, glyph tooltips and gate answers,
     * none of which a fetch-more can ever change. {@see self::chrome()}
     * calls this ONLY for `?view=board` and merges its return under
     * `boardChrome`, `null` on every other view — the ninth chrome key,
     * beside the eight this class already built for the list. Every key
     * below is tabulated against the exact `__()` call it quotes in
     * dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 3's own contract;
     * none is chosen here on meaning — read the Blade partial named beside
     * it before changing a key's source.
     *
     * ⚠️ EVERY WORD ALREADY THROUGH __(), the same rule this class's own
     * docblock states for {@see self::mast()}/{@see self::tabs()} — a
     * column's grip tooltip, its rename `aria-label`, its "Hide" menu item
     * are all PAGE facts, unchanged by which cards are on screen, so nothing
     * here is rebuilt client-side from a `js`-group key. THE TWO EXCEPTIONS:
     * `wip_within`/`wip_over` take `:count` and `:limit`, and the count
     * changes as a card is dragged between columns with no round trip
     * (`wip-count.blade.php:37-39`), so React formats those two itself from
     * the `js` group at draw time. Deliberately absent below — do not add
     * them, and do not add a `lang/` key if one still seems to be missing;
     * report it instead (this class does not own `lang/`).
     *
     * @param array<string, mixed> $payload `MineWire::forView()`'s return —
     *        see {@see self::chrome()}'s own docblock for why this, not the
     *        controller's raw `$props`, is what every chrome method reads.
     *        `canEdit`, `sort` and `grouping` ride on
     *        {@see \App\Services\MineWire::COMMON_KEYS}; `cardDetailChoices`,
     *        `cardDetails`, `cardEveryone` and `canSetDefault` ride on
     *        {@see \App\Services\MineWire::PROPS_BY_VIEW}['board'] — all six
     *        already present by the time `chrome()` gates this call on
     *        `$view === 'board'`.
     * @return array{
     *   unsectioned: string, addSection: string, addTask: string, sectionAddTask: string,
     *   columnActions: string, dragHint: string, sectionName: string, doneSection: string,
     *   moveColumn: string, moveLeft: string, moveRight: string, hideLane: string,
     *   hideLaneLast: string, hiddenLanes: string,
     *   details: array{label: string, title: string, choices: array<int, array{key: string, label: string}>,
     *                  everyone: ?array{template: string, sentence: string, none: string, names: array<string, string>, button: string, spaceId: int|null}},
     *   hint: ?array{text: string, show: string, hide: string}
     * }
     */
    private function boardChrome(array $payload, ?int $spaceId = null): array
    {
        /** @var TaskSort $sort */
        $sort = $payload['sort'];
        /** @var TaskGrouping $grouping */
        $grouping = $payload['grouping'];
        $canEdit = (bool) ($payload['canEdit'] ?? false);
        $canSetDefault = (bool) ($payload['canSetDefault'] ?? false);

        return [
            'unsectioned' => __('app.unsectioned'),
            'addSection' => __('app.add_section'),
            // The column FOOT — board.blade.php:625. Not the same sentence
            // as sectionAddTask below, which is the head's own `+`; Blade
            // draws both on the same column.
            'addTask' => __('app.add_task'),
            'sectionAddTask' => __('app.js.section_add_task'),
            'columnActions' => __('app.js.column_actions'),
            // The grip's plain `title` — the grip is aria-hidden, so "Move
            // left/right" below is the keyboard path to the same act.
            'dragHint' => __('app.drag_hint'),
            'sectionName' => __('app.section_name'),
            'doneSection' => __('app.done_section'),
            'moveColumn' => __('app.move_column'),
            'moveLeft' => __('app.move_column_left'),
            'moveRight' => __('app.move_column_right'),
            'hideLane' => __('app.js.hide_lane'),
            // Blade never draws this — board-lanes.js sets it as the
            // DISABLED hide button's title once hiding one more column would
            // empty the board, a count that changes without a reload.
            'hideLaneLast' => __('app.js.hide_lane_last'),
            'hiddenLanes' => __('app.js.hidden_lanes'),
            'details' => [
                'label' => __('app.board_details'),
                'title' => __('app.card_details'),
                // One entry per this SCREEN's own offer (`cardDetailChoices`
                // — `BoardPreference::DETAILS_ACROSS_SPACES` on `/mine`, no
                // assignee) — never the whole catalogue, which is what
                // {@see self::boardEveryone()}'s own `names` is for instead.
                // detail-choices.blade.php:78-85's own loop, read key for
                // key: `__('app.detail_' . $choice)`.
                'choices' => array_map(
                    static fn (string $choice): array => ['key' => $choice, 'label' => __('app.detail_' . $choice)],
                    $payload['cardDetailChoices'] ?? []
                ),
                'everyone' => $canSetDefault ? $this->boardEveryone($payload, $spaceId) : null,
            ],
            // board-hint.blade.php:35-44's own four-part guard, minus the
            // `$view === 'board'` clause — {@see self::chrome()} already
            // gates the whole call on that, so restating it here would be a
            // condition that can never once be false.
            'hint' => ($canEdit && (!isset($payload['sort']) || $sort->isManual()) && $grouping->isSection())
                ? [
                    'text' => __('app.board_drag_hint'),
                    'show' => __('app.hint_show'),
                    'hide' => __('app.hint_hide'),
                ]
                : null,
        ];
    }

    /**
     * The workspace admin's "Save for everyone" sentence —
     * `detail-choices.blade.php:55-68`, ported into its own method because
     * it is the one piece of {@see self::boardChrome()} with real logic of
     * its own, not a straight `__()` call.
     *
     * ⚠️ UNREACHABLE ON `/mine`, BUILT AND TESTED ANYWAY.
     * `MyTasksController::mine()`'s own `$canSetDefault = false;` guarantees
     * it on this page always: "NOBODY, ON THIS SCREEN — this is the
     * reader's own board; what everybody who has never chosen gets is a
     * fact about a SPACE." `props.ts`'s own `MineBoardProps.canSetDefault`
     * is typed as the literal `false` for exactly this reason, and
     * {@see self::boardChrome()} never calls this method in production. It
     * still has to exist and still has to be RIGHT: a single board's own
     * screen reuses this identical panel with `canSetDefault` genuinely
     * true, and a sentence that only works on the screen nobody exercises it
     * on is exactly how a wrong "everyone" default leaks to a whole board.
     *
     * ⚠️ THE WHOLE CATALOGUE, NEVER `cardDetailChoices` —
     * detail-choices.blade.php's own docblock: "NOT $choices: the sentence
     * has to name a detail the OTHER screen offers and this one does not, or
     * it lies about what a colleague gets." `/mine` offers four of five
     * ({@see BoardPreference::DETAILS_ACROSS_SPACES}, no assignee); a
     * workspace admin overwriting the default from a real board's panel still
     * needs `assignee` nameable in this sentence, because the space that
     * default actually governs offers all five
     * ({@see BoardPreference::DETAILS_ON_A_BOARD}).
     *
     * ⚠️ PUBLIC for the desktop's `GET /api/v1/preferences/board-details`,
     * which hands it `['cardEveryone' => …]` alone.
     *
     * @param array<string, mixed> $payload
     * @param int|null $spaceId The board whose workspace the button writes
     *        for — posted back as `space_id`.
     * @return array{template: string, sentence: string, none: string, names: array<string, string>, button: string, spaceId: int|null}
     */
    public function boardEveryone(array $payload, ?int $spaceId = null): array
    {
        // detail-choices.blade.php:59-63, ported verbatim: every detail's
        // lowercased word, keyed by its raw catalogue key — the WHOLE
        // catalogue, never this screen's own narrower offer.
        $names = collect(BoardPreference::DETAILS)
            ->mapWithKeys(static fn (string $detail): array => [
                $detail => mb_strtolower(__('app.detail_' . $detail)),
            ])
            ->all();

        // :65-67 — what everybody who has never chosen currently gets, said
        // in words, so the button that is about to overwrite it can show
        // what it is about to overwrite.
        $said = collect($payload['cardEveryone']['details'] ?? [])
            ->map(static fn (string $detail): string => $names[$detail] ?? $detail)
            ->implode(', ');

        return [
            // The template still carries `:what` — the panel says this
            // sentence again the moment the button below is pressed, so it
            // needs the UNRENDERED template, not one frozen rendering of it.
            'template' => __('app.everyone_gets'),
            'sentence' => __('app.everyone_gets', [
                'what' => $said === '' ? __('app.detail_none') : $said,
            ]),
            'none' => __('app.detail_none'),
            'names' => $names,
            'button' => __('app.save_for_everyone'),
            'spaceId' => $spaceId,
        ];
    }

    /**
     * The calendar's own chrome — `calendar-menu.blade.php`'s window+details
     * picker, `calendar-nav.blade.php`'s stepper, and the "Plan" link
     * `my-tasks.blade.php:412-418` draws beside them in the same toolbar
     * cluster. {@see self::chrome()} calls this ONLY for `?view=calendar`
     * and merges its return under `calendarChrome`, `null` on every other
     * view — {@see self::boardChrome()}'s own precedent, one view later.
     *
     * ⚠️ FEEDS THE TOOLBAR'S `viewTool` SLOT — `Toolbar.tsx`'s own docblock
     * names the calendar's window as that slot's SECOND filler, after the
     * board's own picker (`MineBoardDetails`), portalled in the identical
     * way. This method supplies the DATA; which component reads it and how
     * it portals into `[data-mine-view-tool-slot]` is not this file's own —
     * see stage 4a's split.
     *
     * ⚠️ `agenda`/`agenda-zoom`'S WORDS ARE HERE NOW, TOO — stage 4b widened
     * {@see \App\Http\Controllers\MyTasksController::rendersReact()}'s own
     * calendar-mode gate to five of the six windows, so `day` and `days`
     * (`agenda.js`'s own 5,056-line engine in Blade; the hour grid this
     * method now feeds in React as well) reach this method exactly like
     * year, month and week always have. Their nine strings ride under the
     * `agenda` key below, PRESENT ONLY on those two modes — a month or a
     * year never draws an hour to fold, zoom or leave empty, and shipping
     * dead agenda copy on every other calendar response would be exactly the
     * "pure payload for something that cannot have changed" waste this
     * class's own docblock already warns against, aimed at a mode instead of
     * a view.
     *
     * ⚠️ `MineCalendarChrome` IN `props.ts` DECLARES `agenda` NOW, and `nav.
     * span` with it — both added by the lead, stage 4b fix round. The note
     * that stood here (that it did not, and that whoever first asked this
     * method for a real `cal=day`/`cal=days` response would have to add it)
     * is discharged. {@see \Tests\Tasks\MineChromeContractTest} still only
     * renders this method against `cal=month`, where `agenda` is absent and
     * `nav.span` is null, so neither is reached there — the day/days shape is
     * {@see \Tests\Tasks\MineScreenTest}'s.
     *
     * ⚠️ THE MODE SWITCHER BELOW STILL NAMES ALL SIX, as it always has: a
     * reader on the React month view can press "Day" or "Days" and land
     * on this same page's own agenda host now, not on Blade.
     *
     * ⚠️ EVERY HREF HERE, AND ONLY HERE, BECAUSE `CalendarWindow` DOES NOT
     * SURVIVE THE WIRE. `MineWire::calendarProps()` ships the window's six
     * public readonly properties and nothing else — every `is*()`/`previous()`/
     * `next()`/`current()`/`switchTo()`/`label()` helper is gone by the time
     * `json_encode()` runs — so a client cannot derive "the query for last
     * month" from `anchor` alone without reimplementing this class's own
     * Carbon arithmetic in TypeScript. `chrome()` still holds the LIVE
     * object (see the class docblock, "STILL A LIVE PHP ARRAY THERE, NOT
     * JSON"), so every href below is built here, once, the same way
     * `boardChrome()` builds every sentence rather than leaving a client to
     * derive one.
     *
     * ⚠️ `MineCalendarChrome` NOW DECLARES THIS SHAPE — FIX ROUND, server
     * review finding 3. This method's own `@return` below is still the
     * source of truth (it was written first), but it no longer describes a
     * shape nothing on the TypeScript side names: `resources/js/web/app/mine/props.ts`'s
     * `MineCalendarChrome` was added for this exact wire, and
     * `MineChromeContractTest.php` checks the fixture still reaches it.
     *
     * @param array<string, mixed> $payload `MineWire::forView()`'s return —
     *        `calendar` (a real {@see CalendarWindow}), `detailChoices`,
     *        `details`, `everyone`, `canSetDefault` and `canEdit` all ride on
     *        `MineWire::PROPS_BY_VIEW['calendar']` / `COMMON_KEYS`.
     * @return array{
     *   details: array{label: string, icon: string, windowTitle: string, title: string,
     *     modes: array<int, array{key: string, icon: string, label: string, href: string, current: bool}>,
     *     choices: array<int, array{key: string, label: string}>,
     *     everyone: ?array{template: string, sentence: string, none: string, names: array<string, string>, button: string, spaceId: int|null}},
     *   nav: array{label: string, previous: array{href: string, label: string},
     *     next: array{href: string, label: string}, today: ?array{href: string, label: string},
     *     hint: ?array{text: string, show: string, hide: string},
     *     span: ?array{label: string, more: string, fewer: string, value: int, min: int, max: int}},
     *   grid: array{openDay: string, addTaskOn: string, noDueDate: string,
     *     undatedDropHint: string, googleEvent: string,
     *     year?: array{keys: string, scale: string, nothing: string,
     *       steps: array<int, array{level: int, label: string}>}},
     *   agenda?: array{allDay: string, showEarlierHours: string, hideEarlierHours: string,
     *     showLaterHours: string, hideLaterHours: string, nothingDue: string,
     *     agendaZoom: string, agendaZoomIn: string, agendaZoomOut: string, runPresence: string},
     *   scheduleWords?: array{empty: string, quiet: string, allDay: string},
     *   plan?: array{href: string, label: string, glyph: string}
     * }
     */
    private function calendarChrome(array $payload, string $base = '/mine', ?Space $space = null): array
    {
        $calendar = $payload['calendar'] ?? null;

        // ⚠️ FIX ROUND — server review finding 12. `chrome()` (above) guards
        // this exact read with `instanceof CalendarWindow` before ever
        // calling this method — this method used to re-read the raw array
        // value behind a `@var` annotation asserting a type PHP never
        // checks, and the very next line called a method on it. Unreachable
        // through a real `/mine` request, but a fatal waiting for the first
        // caller with no HTTP request behind it — a hand-built fixture, or
        // one `json_decode()`'d, which is the shape half of this file's own
        // contract tests work in. Failing loudly, with a message that says
        // what was actually wrong, is the same argument this class's own
        // "a missing arm is a hard error, a wrong one is silent" rule
        // already makes for every OTHER arm.
        if (!$calendar instanceof CalendarWindow) {
            throw new \InvalidArgumentException(
                "MineScreen::calendarChrome() needs a real CalendarWindow at \$payload['calendar'], the same "
                . "one MineWire::PROPS_BY_VIEW['calendar'] seats on a real /mine request. Got "
                . (is_object($calendar) ? get_class($calendar) : gettype($calendar)) . ' instead.'
            );
        }

        $canSetDefault = (bool) ($payload['canSetDefault'] ?? false);
        $canEdit = (bool) ($payload['canEdit'] ?? false);

        // calendar-menu.blade.php:64-78's own $modes table, ported verbatim —
        // order, icons and words alike. Never reordered and never chosen on
        // meaning: CalendarWindow::MODES is the same order the tabs and
        // CalendarPreference itself already read it in.
        $glyphs = CalendarWindow::GLYPHS;

        $modeLabels = [
            CalendarWindow::MODE_YEAR => __('app.calendar_year'),
            CalendarWindow::MODE_MONTH => __('app.calendar_month'),
            CalendarWindow::MODE_WEEK => __('app.calendar_week'),
            CalendarWindow::MODE_DAYS => __('app.calendar_days'),
            CalendarWindow::MODE_DAY => __('app.calendar_day'),
            CalendarWindow::MODE_SCHEDULE => __('app.calendar_schedule'),
        ];

        $modes = [];

        foreach (CalendarWindow::MODES as $mode) {
            $modes[] = [
                'key' => $mode,
                'icon' => 'fas ' . $glyphs[$mode],
                'label' => $modeLabels[$mode],
                // ⚠️ EVERY ENTRY IS A LINK, INCLUDING THE ONE IN FORCE —
                // calendar-menu.blade.php's own comment, kept: switchTo()
                // answers the same mode with the reader's own place in it,
                // so the lit entry keeps somebody three weeks ahead three
                // weeks ahead.
                'href' => $base . '?view=calendar&' . $calendar->switchTo($mode),
                'current' => $calendar->mode === $mode,
            ];
        }

        // calendar-nav.blade.php:50-66's own $steps table, ported verbatim,
        // for every mode — rather than three of six, on the same "a table
        // cannot say the wrong unit" argument that file's own comment makes:
        // a missing row would be a hard error here, a wrong one there would
        // be silent. ⚠️ NO LONGER CARRIES A THIRD, "current", COLUMN —
        // calendar-scroll plan, decision D, §7 T: Today is drawn "Today" in
        // every mode now, never "This month"/"This week", so `app.today` is
        // the only label `nav.today` ever reads (below), and the mode-named
        // `this_year`/`this_month`/`this_week`/`these_days` words this table
        // used to carry for it are unused here — left in `lang/` untouched.
        $steps = [
            CalendarWindow::MODE_YEAR => [__('app.previous_year'), __('app.next_year')],
            CalendarWindow::MODE_MONTH => [__('app.previous_month'), __('app.next_month')],
            CalendarWindow::MODE_WEEK => [__('app.previous_week'), __('app.next_week')],
            CalendarWindow::MODE_DAYS => [__('app.previous_days'), __('app.next_days')],
            CalendarWindow::MODE_DAY => [__('app.previous_day'), __('app.next_day')],
            // A page of the list is a month, so it steps in months.
            CalendarWindow::MODE_SCHEDULE => [__('app.previous_month'), __('app.next_month')],
        ];

        [$previousLabel, $nextLabel] = $steps[$calendar->mode];

        return [
            'details' => [
                // ⚠️ THE FIXED "Details" WORD NOW, LIKE THE BOARD'S — toolbar-
                // popovers plan (dev-docs/2026-09-26-toolbar-popovers.md),
                // decision C, step 1. Before that plan this named the CURRENT
                // mode (`calendar-menu.blade.php:82-98`'s button used to
                // double as the only place that word appeared); the mode
                // picker is `MineCalendarModes` now, a segmented control of
                // its own in the toolbar, so this trigger only ever opens the
                // detail switches and reads the same fixed word Board's does.
                'label' => __('app.calendar_details'),
                'icon' => 'fas fa-rectangle-list',
                'windowTitle' => __('app.calendar_window'),
                'title' => __('app.calendar_details'),
                'modes' => $modes,
                // detail-choices.blade.php:78-85's own loop, read key for
                // key — {@see self::boardChrome()}'s identical `choices`.
                'choices' => array_map(
                    static fn (string $choice): array => ['key' => $choice, 'label' => __('app.detail_' . $choice)],
                    $payload['detailChoices'] ?? []
                ),
                'everyone' => $canSetDefault ? $this->calendarEveryone($payload, $space?->id) : null,
            ],
            'nav' => [
                'label' => $calendar->label(),
                'previous' => ['href' => $base . '?view=calendar&' . $calendar->previous(), 'label' => $previousLabel],
                'next' => ['href' => $base . '?view=calendar&' . $calendar->next(), 'label' => $nextLabel],
                // ⚠️ ALWAYS PRESENT NOW, EVEN WHEN THE READER IS ALREADY
                // THERE (calendar-scroll plan, decision D, §7 T) — Apple
                // Calendar's own "Today" pill never disappears; `here` below
                // says whether it draws inert instead. `label` is always
                // `app.today`, never the mode-named "this month" Blade drew.
                'today' => [
                    'href' => $base . '?view=calendar&' . $calendar->current(),
                    'label' => __('app.today'),
                ],
                'here' => $calendar->isCurrent(),
                // ⚠️ calendar.blade.php:125-149's own `?`, ported —
                // {@see self::boardChrome()}'s `hint` is this exact shape's
                // twin, MineBoardHint. "THE `?` GOES IN THE WINDOW BAR" is
                // that partial's own comment for why this rides on `nav`
                // rather than on `details`: it is calendar-nav.blade.php's
                // own corner, not the picker's.
                //
                // ⚠️ NULL ON A YEAR OR A SCHEDULE, WHICH HAVE NOTHING TO DRAG —
                // the year grid is 20px squares carrying no chips at all. THREE SENTENCES
                // OTHERWISE, because there are three gestures (a grid moves
                // work to another DAY; the agenda, another HOUR; the
                // multi-day clock, both) — ported for all three, even though
                // only the "else" arm (`calendar_drag_hint`) is ever read
                // for a response this method is called against (month/week
                // only — see this method's own docblock), on the same "a
                // missing arm is a hard error, a wrong one is silent"
                // argument {@see self::calendarKeeps()} already makes.
                'hint' => ($canEdit && !$calendar->isYear() && !$calendar->isSchedule()) ? [
                    'text' => $calendar->isDays()
                        ? __('app.days_drag_hint')
                        : ($calendar->isDay() ? __('app.agenda_drag_hint') : __('app.calendar_drag_hint')),
                    'show' => __('app.hint_show'),
                    'hide' => __('app.hint_hide'),
                ] : null,
                // ⚠️ THE `days` WINDOW'S OWN `− 3 +`, AND `null` ON THE OTHER
                // FOUR — calendar-nav.blade.php:114-150's own `@if
                // ($calendar->isDays())`. Every other window in this product
                // is a calendar unit and knows its own length; `days` is "the
                // next few", and this pair is the only way to say how many.
                //
                // ⚠️ THE THREE WORDS ARE RESOLVED HERE BECAUSE THEY ARE
                // ROOT-GROUP ONLY. `app.calendar_days_of`/`_more`/`_fewer` are
                // absent from the whole `js` block (checked), so `PijuT` would
                // render a reader the literal key. They ride here for the same
                // reason `grid`'s five and `agenda`'s nine above do, and
                // `label` arrives ALREADY SUBSTITUTED — one sentence per
                // response, never one per cell, so there is nothing for a
                // client to interpolate and nothing for it to get wrong.
                //
                // ⚠️ THE THREE NUMBERS, SO THE STEPPER CAN DISABLE AN END
                // RATHER THAN ANSWER A REFUSAL. CalendarWindow::span() CLAMPS
                // — `widened(-1)` at two columns answers with the URL already
                // on screen — so a client that did not know the bounds would
                // draw a live-looking link that reloads the same page. Blade
                // draws an inert `<span class="is-spent">` at each end for
                // exactly that reason; `min`/`max` are what let a client make
                // the same cut without a second copy of this class's rules.
                'span' => $calendar->isDays() ? [
                    'label' => __('app.calendar_days_of', ['count' => $calendar->span]),
                    'more' => __('app.calendar_days_more'),
                    'fewer' => __('app.calendar_days_fewer'),
                    'value' => $calendar->span,
                    'min' => CalendarWindow::MIN_SPAN,
                    'max' => CalendarWindow::MAX_SPAN,
                ] : null,
            ],
            // ⚠️ THE GRID'S OWN FIVE WORDS, ADDED BY THE LEAD AFTER BATCH A
            // REPORTED THEM. They are absent from `lang`'s `js` group, and
            // adding them there would be the wrong fix: AGENTS.md's rule is
            // that a screen whose sentences cannot change before the server
            // speaks again gets them from its controller, and every one of
            // these five is fixed for the life of a response. They ride here
            // for the same reason everything above does.
            //
            // ⚠️ TWO OF THEM KEEP THEIR `:date` PLACEHOLDER, ON PURPOSE. A
            // month draws 35 cells and a year 365; resolving these per day
            // would put 35 nearly-identical sentences on a wire this view is
            // measured against, to say a thing the client already knows the
            // date for. The client substitutes, which is the one thing
            // `PijuT` would have done for a `js` key anyway.
            'grid' => [
                'openDay' => __('app.open_day'),
                'addTaskOn' => __('app.add_task_on'),
                'noDueDate' => __('app.no_due_date'),
                'undatedDropHint' => __('app.undated_drop_hint'),
                'googleEvent' => __('app.google_event'),
                // ⚠️ THE YEAR'S SEVEN, ADDED WITH THE FIVE ABOVE AFTER BATCH
                // C2 REPORTED THEM STILL PASSING THROUGH `t()` — which on a
                // key the `js` group has not got renders the key's own name,
                // silently and past every test. `calendar-year.blade.php`'s
                // legend and its keyboard sentence are as fixed for the life
                // of a response as everything else on this bundle.
                //
                // ⚠️ SENT ON A YEAR WINDOW ONLY, like `agenda` on the two
                // clocks below: on every other mode it was 320 bytes of
                // sentence and legend nothing draws, and days@14 has no
                // room for them ({@see \Tests\Tasks\MyTasksScaleTest}).
                ...($calendar->isYear() ? ['year' => [
                    'keys' => __('app.year_keys'),
                    'scale' => __('app.year_scale'),
                    'nothing' => __('app.year_nothing'),
                    'steps' => [
                        ['level' => 0, 'label' => __('app.year_scale_none')],
                        ['level' => 1, 'label' => __('app.year_scale_light')],
                        ['level' => 2, 'label' => __('app.year_scale_some')],
                        ['level' => 3, 'label' => __('app.year_scale_heavy')],
                    ],
                ]] : []),
            ],
            // ⚠️ THE AGENDA BODY'S OWN NINE WORDS, STAGE 4b — every
            // `__('app.*')` call `agenda.blade.php`/`agenda-days.blade.php`/
            // `agenda-zoom.blade.php` make that no `js` lang key carries
            // either (verified: root group only, the same check `grid`'s own
            // five above were added under). The three PLANNER-only strings
            // the same sweep found — `plan_allday_less`, `plan_day_empty`,
            // `plan_day_empty_ai` — are deliberately absent: `/plan`'s own
            // work, not this screen's, and porting them here would be dead
            // code nothing on `/mine` ever shows.
            //
            // ⚠️ PRESENT ONLY ON THE TWO CLOCKS, unlike `grid` above — see
            // this method's own docblock for why the key is omitted rather
            // than merely null on every other mode.
            ...($calendar->isDay() || $calendar->isDays() ? [
                'agenda' => [
                    'allDay' => __('app.all_day'),
                    'showEarlierHours' => __('app.show_earlier_hours'),
                    'hideEarlierHours' => __('app.hide_earlier_hours'),
                    'showLaterHours' => __('app.show_later_hours'),
                    'hideLaterHours' => __('app.hide_later_hours'),
                    'nothingDue' => __('app.nothing_due'),
                    'agendaZoom' => __('app.agenda_zoom'),
                    'agendaZoomIn' => __('app.agenda_zoom_in'),
                    'agendaZoomOut' => __('app.agenda_zoom_out'),
                    'runPresence' => __('app.run_presence_label'),
                ],
            ] : []),
            // ⚠️ THE AGENDA LIST'S THREE WORDS, on a schedule page only — server-
            // fixed sentences ship as props, and CalendarHost's `t()` is PijuT,
            // which reaches the `js` group and not these root keys.
            ...($calendar->isSchedule() ? [
                'scheduleWords' => [
                    'empty' => __('app.calendar_schedule_empty'),
                    'quiet' => __('app.calendar_schedule_quiet'),
                    'allDay' => __('app.all_day'),
                ],
            ] : []),
            // my-tasks.blade.php:412-418's own link, matched exactly —
            // `?day=` rides along only on the day view
            // ({@see CalendarWindow::isDay()}), because that is the one
            // window where a "Plan my day" press should open on the SAME
            // day rather than today's. Week, days, month and year never
            // carry it, `isDay()` being false on all four.
            //
            // ⚠️ THIS USED TO BE UNCONDITIONAL, AND WAS WRONG THE WHOLE TIME
            // NOBODY COULD SEE IT — stage 4b. Before `rendersReact()` widened
            // to day/days, `isDay()` was always false for any response this
            // method was ever called against, so a bare `route('app.plan')`
            // and the Blade template's own day-aware href never disagreed
            // out loud. Fixed here to match Blade rather than left stale now
            // that this method actually runs for a day.
            //
            // ⚠️ ABSENT ON A BOARD, NOT NULL — PlannerPageTest's regression fix.
            // `/plan` is a personal, single-reader surface
            // ({@see \App\Http\Controllers\PlannerController}); `space.blade.php`
            // never drew this link and a shared board's calendar has nowhere to
            // send a colleague who presses it. Gated on `$space === null` —
            // `chrome()`'s own fact, the same one {@see \App\Services\SpaceMast::for()}
            // gates `audience`/`personalNote`/`pin` on (`SpaceMast.php:119-121`) —
            // rather than on `$base === '/mine'`, which is a path spelling a
            // caller could hand this method for either surface.
            //
            // Key ABSENT rather than `null`, unlike those three `SpaceMast`
            // fields: this method already has a same-shaped precedent for
            // "not on this surface" a few lines up — `agenda` (present only on
            // day/days, `agenda?:` in this method's own `@return`) — and
            // `PlannerPageTest::test_my_tasks_calendar_offers_the_way_in_and_a_space_calendar_does_not()`
            // pins exactly that: `assertArrayNotHasKey('plan', …)`, not "plan
            // is null". `props.ts`'s `MineCalendarChrome.plan` is `?:` to match.
            ...($space === null ? [
                'plan' => [
                    'href' => route('app.plan', $calendar->isDay() ? ['day' => $calendar->anchor->format('Y-m-d')] : []),
                    'label' => __('app.plan_title'),
                    'glyph' => 'fas fa-list-check',
                ],
            ] : []),
        ];
    }

    /**
     * The calendar's own "Save for everyone" sentence —
     * `detail-choices.blade.php:55-68`, reached through
     * `calendar-menu.blade.php:174-183` rather than `board-menu.blade.php` —
     * {@see self::boardEveryone()}'s twin, sourced from
     * {@see CalendarPreference::DETAILS} in place of
     * {@see BoardPreference::DETAILS}.
     *
     * ⚠️ UNREACHABLE ON `/mine`, BUILT AND TESTED ANYWAY — the identical
     * posture {@see self::boardEveryone()} documents at length.
     * `MyTasksController::mine()`'s own `$canSetDefault = false;` guarantees
     * it on this page always ("NOBODY, ON THIS SCREEN"), and a real space's
     * own calendar reuses this identical panel with `canSetDefault`
     * genuinely true.
     *
     * ⚠️ THE WHOLE CATALOGUE, NEVER `detailChoices` — same rule, same
     * reason: the sentence has to name a detail the OTHER screen offers and
     * this one does not, or it lies about what a colleague gets.
     * {@see CalendarPreference::DETAILS} carries `assignee`, which `/mine`'s
     * own `detailChoices` ({@see CalendarPreference::DETAILS_ACROSS_SPACES})
     * never does.
     *
     * @param array<string, mixed> $payload
     * @param int|null $spaceId See {@see self::boardEveryone()}.
     * @return array{template: string, sentence: string, none: string, names: array<string, string>, button: string, spaceId: int|null}
     */
    private function calendarEveryone(array $payload, ?int $spaceId = null): array
    {
        $names = collect(CalendarPreference::DETAILS)
            ->mapWithKeys(static fn (string $detail): array => [
                $detail => mb_strtolower(__('app.detail_' . $detail)),
            ])
            ->all();

        $said = collect($payload['everyone']['details'] ?? [])
            ->map(static fn (string $detail): string => $names[$detail] ?? $detail)
            ->implode(', ');

        return [
            'template' => __('app.everyone_gets'),
            'sentence' => __('app.everyone_gets', [
                'what' => $said === '' ? __('app.detail_none') : $said,
            ]),
            'none' => __('app.detail_none'),
            'names' => $names,
            'button' => __('app.save_for_everyone'),
            'spaceId' => $spaceId,
        ];
    }

    /**
     * The timeline's own chrome — `timeline-menu.blade.php`'s zoom group,
     * `gantt-menu.blade.php`'s detail switch and critical-path toggle, and
     * the two static sentences `timeline.blade.php` itself prints (a summary
     * bar's title suffix, the heading over the undated list). {@see
     * self::chrome()} calls this ONLY for `?view=timeline` and merges its
     * return under `timelineChrome`, `null` on every other view — {@see
     * self::boardChrome()}'s and {@see self::calendarChrome()}'s own
     * precedent, one view later.
     *
     * ⚠️ NINE KEYS, NOT THE ELEVEN dev-docs/vanilla-maps/stage5-explore-markup-server.md
     * §4/§6.5 count missing from the `js` group. Two of that table's eleven —
     * `gantt_subtasks_deeper` (`timeline.blade.php:512`) and
     * `gantt_links_undrawn` (`timeline.blade.php:586-587`) — are
     * `trans_choice()` calls taking a per-ROW `:count` (how many levels
     * deeper a branch goes; how many links a bar's own badge hides), so no
     * single string resolved once per response can stand in for either: two
     * bars on the same chart can want two different counts. Those two follow
     * `blocked_flag`/`on_boards`'s own precedent instead
     * (`resources/js/ui/app/mine/MineCard.tsx:287,293`) — real `js`-group
     * entries, resolved client-side with each row's own count — exactly the
     * exception {@see self::boardChrome()}'s own docblock already carves out
     * for `wip_within`/`wip_over`. This method carries only the nine that
     * are genuinely fixed for the life of a response.
     *
     * ⚠️ AND THE MAP'S OWN "WHAT TO DO" LIST MISCOUNTS THOSE NINE BY ONE.
     * It names eight (`space, gantt_detail, gantt_critical,
     * gantt_critical_short, timeline_zoom_in, timeline_zoom_out,
     * gantt_summary_of, no_due_date`) while calling itself "the 9 static,
     * page-level strings" — its own table three sections up lists a ninth,
     * `app.timeline_zoom` (bare, no suffix — `timeline-menu.blade.php:28`'s
     * `role="group"` `aria-label`, "Chart zoom"), as root-group-only and
     * equally missing from `js`, the same as its `_in`/`_out` siblings. That
     * ninth key is carried here as `timelineZoom`; nothing named
     * `ganttLinksUndrawn` is, for the reason above.
     *
     * @param array<string, mixed> $payload `MineWire::forView()`'s return —
     *        unread here: every one of the nine sentences below is fixed
     *        copy, not derived from a row on the page. Kept as a parameter
     *        only for the call shape {@see self::chrome()} already uses for
     *        {@see self::boardChrome()} and {@see self::calendarChrome()}.
     * @return array{
     *   space: string, ganttDetail: string, ganttCritical: string, ganttCriticalShort: string,
     *   timelineZoom: string, timelineZoomIn: string, timelineZoomOut: string,
     *   ganttSummaryOf: string, noDueDate: string
     * }
     */
    private function timelineChrome(array $payload): array
    {
        return [
            // $ganttColumnLabels' own fifth column — timeline.blade.php:87 —
            // the other four (Labels/Assignee/Due/Priority) are already in
            // the `js` group; only this one was missing.
            'space' => __('app.space'),
            // timeline-menu.blade.php:28's group aria-label, and its own two
            // buttons, :31/:37.
            'timelineZoom' => __('app.timeline_zoom'),
            'timelineZoomIn' => __('app.timeline_zoom_in'),
            'timelineZoomOut' => __('app.timeline_zoom_out'),
            // gantt-menu.blade.php's own two switches — :37/:40's label and
            // aria-label, :66's aria-label and :69's own short label.
            'ganttDetail' => __('app.gantt_detail'),
            'ganttCritical' => __('app.gantt_critical'),
            'ganttCriticalShort' => __('app.gantt_critical_short'),
            // timeline.blade.php:557 — appended to a summary bar's own title.
            'ganttSummaryOf' => __('app.gantt_summary_of'),
            // timeline.blade.php:633 — the heading over the undated list.
            // calendarChrome()'s own `grid.noDueDate`, two screens up, reads
            // the identical lang key the identical way, for a different view.
            'noDueDate' => __('app.no_due_date'),
        ];
    }

    /**
     * `__('app.mine_truncated', ['count' => …])`, finished on the server, or
     * null when this response is not short.
     *
     * ⚠️ READ `hasMore`, NOT THE NARROWER `truncated`.
     * {@see \App\Services\MineWire::commonProps()}'s own docblock draws the
     * line between them: `truncated` is `hasMore && cursor === null`, the
     * subset that is NOT resumable by re-asking with a cursor. Stage 1 ships
     * no fetch-more at all (dev-docs/2026-09-09-pijuapp-my-tasks.md §6 —
     * stage 2 is where paging lands), so a `hasMore` response WITH a cursor
     * is, for this stage's reader, exactly as unreachable as one without:
     * nothing on the page can use the cursor yet. Narrowing this to
     * `truncated` would silently under-report — a reader with 900 rows and a
     * `hasMore: true, cursor: 'xyz'` response would see 258 with no note at
     * all, which is precisely the failure this batch's own brief names: "a
     * reader with more rows than one page must be told, not silently cut."
     *
     * ⚠️ THE COUNT IS WHAT THIS RESPONSE ACTUALLY SHIPPED, never the page
     * size and never the true total — which is frequently unknown on a
     * windowed response; see `commonProps()`'s own `total`/`wholeSetInHand()`.
     * `ownSummary.count` + `assignedSummary.count` is exactly that: both
     * arms' own row counts, the same pair the app bar's task-count chip is
     * built from (`my-tasks.blade.php:28-30`).
     *
     * @param array<string, mixed> $payload
     * @return string|null
     */
    private function truncatedNote(array $payload): ?string
    {
        if (empty($payload['hasMore'])) {
            return null;
        }

        $count = (int) ($payload['ownSummary']['count'] ?? 0)
            + (int) ($payload['assignedSummary']['count'] ?? 0);

        return __('app.mine_truncated', ['count' => $count]);
    }

    /**
     * "Showing :name only." and the ✕ that undoes it — the finished twin of
     * `resources/views/app/partials/workspace-lens.blade.php`, shared
     * through {@see WorkspaceLensNote::for()} rather than ported a third
     * time here. dev-docs/2026-09-09-pijuapp-my-tasks.md's browser-QA
     * finding 10, read from the code: `workspace-lens.blade.php:38-47` adds
     * `\App\Services\ViewState::RESET` to the clear link's own query
     * whenever `!ViewState::isExplicit($queryLeft)`, and its own comment
     * says why — "This line took the mark off the page and left the list
     * narrowed under it." My tasks REMEMBERS its filters
     * ({@see \App\Services\ViewState}), so a ✕ that only strips `workspace`
     * and stops there lands on a bare `/mine`, which
     * `RemembersWorkspaceLens` reads as "restore what I had" and brings the
     * narrowed workspace straight back on the very next load — the toolbar's
     * own `resources/js/web/app/mine/Toolbar.tsx` currently rebuilds the
     * href from `window.location` and does exactly that, because
     * `ViewState::isExplicit()`'s rule (`ViewState::PARAMS`, checked against
     * the query with `workspace` already removed) cannot be verified in the
     * browser without a running server to ask.
     *
     * ⚠️ `WorkspaceLensNote::for()` ALREADY CARRIES THE `app.mine` BRANCH —
     * its own docblock names this page by route name explicitly ("added the
     * day a caller needed it"). {@see \App\Services\HomeScreen::lensNote()}
     * reads the identical class for the identical reason; this is that
     * established convention, not a new one, and it is why this method is
     * one line: the rule belongs in ONE place, not in Blade, in this class
     * AND in TypeScript.
     *
     * ⚠️ NAMED `lensNote`, NEVER `workspaceLens` — {@see \App\Services\MineWire::COMMON_KEYS}
     * already ships a key of that exact name (the bare narrowed workspace
     * id, or null), and {@see \App\Http\Controllers\MyTasksController::mine()}
     * merges this class's return onto the wire's with `+=` — the wire's key
     * wins on ANY collision (this class's own docblock), so reusing its name
     * here would have this field silently vanish rather than fail loudly.
     *
     * ⚠️ `request()`, NOT AN INJECTED `Request` — the Blade partial this
     * ports reads the CURRENT request implicitly too
     * (`request()->query()`/`->route()`/`->path()`), and this class is
     * otherwise a stateless set of pure functions of `chrome()`'s own two
     * arguments, resolved fresh through `app(MineScreen::class)` on every
     * call; adding a constructor for one field would be a bigger seam than
     * the fact it carries.
     *
     * @return array{text: string, clear: array{label: string, href: string}}|null
     *         Null exactly when `workspace-lens.blade.php` draws nothing —
     *         no workspace narrowed, or only one to narrow away from.
     */
    private function lensNote(): ?array
    {
        return WorkspaceLensNote::for(request());
    }
}
