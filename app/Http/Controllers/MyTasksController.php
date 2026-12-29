<?php

/**
 * My Tasks Controller
 *
 * What is on the signed-in admin's plate, across this module, CRM and Projects.
 *
 * ⚠️ THE FRONT PAGE LEFT THIS FILE. `GET /` and its six preference writes are
 * {@see HomeController}'s now, and the words they draw are
 * {@see \App\Services\HomeScreen}'s — 1,274 lines of the 2,717 this class
 * held, and not one of them was ever reached from {@see MyTasksController::mine()}.
 * The two pages were one class because they were one page once; they answer
 * different questions now.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ReadsCalendarFeeds;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\NarrowsToWorkspace;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Task;
use App\Models\Label;
use App\Models\FieldDefinition;
use App\Models\Space;
use App\Services\CalendarChip;
use App\Services\BoardPreference;
use App\Services\CalendarPreference;
use App\Services\CalendarSpans;
use App\Services\CalendarWindow;
use App\Services\CalendarYear;
use App\Services\FocusTimerPreferences;
use App\Services\TaskComposeDefaults;
use App\Services\DayAgenda;
use App\Services\DueBucket;
use App\Services\MyTaskQuery;
use App\Services\RegionPreference;
use App\Support\Tenancy\Workspaces;
use App\Support\Tenancy\TenantContext;
use App\Services\Ordering\RankOrder;
use App\Services\PromotedSubtasks;
use App\Services\SpaceFilters;
use App\Services\TaskGrouping;
use App\Services\TaskDependencyService;
use App\Services\TaskFieldService;
use App\Services\TaskRecurrenceService;
use App\Services\TaskSavedViewService;
use App\Services\TaskSort;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeService;
use App\Services\TaskTree;
use App\Services\TimelineWindow;
use App\Services\ColumnPreference;
use App\Services\Mine\MineFlags;
use App\Services\Mine\MineScreen;
use App\Services\Mine\MineVocabulary;
use App\Services\MineWire;
use App\Services\MyTaskWindow;
use App\Services\ViewPreference;
use App\Services\ViewState;
use App\Services\MultiDayAgenda;
use Illuminate\Support\Carbon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\View\View;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

class MyTasksController extends Controller
{
    use ResolvesTaskAccess;
    use NarrowsToWorkspace;
    use RendersAppScreen;
    // ⚠️ googleChips(), subscribedChips() and timeBlockChips() WERE PRIVATES
    // HERE. `/tasks/plan` draws the same clock from the same three feeds, and
    // one copy is what keeps a block asked for by DAY and an event by RANGE.
    // {@see ReadsCalendarFeeds}.
    use ReadsCalendarFeeds;

    /**
     * The reader's own work, in one place.
     *
     * GET /tasks/mine
     *
     * ⚠️ NOT A SPACE ANY MORE. This used to render the personal board and
     * nothing else, which left the reader with a private list to copy things
     * into and a separate page telling them what was actually assigned to them.
     * It is one set now — see {@see MyTaskQuery} — drawn as their own sections
     * plus one column of work from other people's boards.
     *
     * ⚠️ THE ONE GET IN THIS PRODUCT THAT MAY WRITE, because the personal space
     * is made on first use and something has to resolve it before it exists.
     * Argued rather than overlooked: what a crafted link can make somebody do
     * is own an empty private space of their own, idempotently, disclosing
     * nothing and destroying nothing. Every other write here is a POST,
     * because the CSRF check exempts a GET outright (`isReading()`).
     *
     * ⚠️ AND IT HAS SIX TABS, NOT FOUR. Files and Notes are the reader's OWN
     * board's — see just below.
     *
     * ⚠️ AND `View|InertiaResponse` NOW, since work surfaces page 4: the
     * `?view=files` branch below delegates to
     * {@see \App\Http\Controllers\FilesController::forSpace()}, which answers
     * `Inertia::render()` rather than a Blade `View`. Every other branch is
     * unchanged. Widened here rather than left to fail at runtime — the same
     * union {@see \App\Http\Controllers\SpaceController::show()} already
     * carries for the same reason, one screen at a time as each is ported.
     *
     * @param Request $request
     * @return View|InertiaResponse
     */
    public function mine(Request $request): View|InertiaResponse|RedirectResponse
    {
        $adminId = $this->adminId();
        // ⚠️ THE READER'S CLOCK, READ ONCE FOR THE WHOLE PAGE — AGENTS.md's
        // rule, and the reason it is one variable rather than three
        // `Carbon::now()`s: the agenda's folds, the year grid's today and the
        // timeline's window are three drawings of the same instant, and a
        // reader east or west of the server got a different answer from each.
        // {@see \App\Services\DayAgenda::forDay()}.
        $readerNow = app(HostClock::class)->nowFor($adminId);
        // The reader's own 12h/24h clock — plan §4 — read once for the same
        // reason `$readerNow` is: the day agenda and the multi-day columns
        // must draw the identical hour gutter.
        $clock = app(RegionPreference::class)->clock($adminId);
        $personal = app(TaskSpaceService::class)->personalFor($adminId);
        $personalId = (int) $personal->id;
        // ⚠️ ONE LIST ACROSS EVERY WORKSPACE. `$personalId` is the board the
        // active workspace arranges — its sections are the columns, its
        // saved views and fields are the page's — and `$personalIds` is every
        // personal board the reader has, one per workspace, which is what
        // the list is made of. See MyTaskQuery.
        $personalIds = app(TaskSpaceService::class)->personalSpaceIds($adminId) ?: [$personalId];
        $workspaces = Workspaces::names();
        $workspaceColumn = Workspaces::several($workspaces);

        // ⚠️ FILES AND NOTES, HANDED STRAIGHT ON, AND ABOVE EVERYTHING ELSE —
        // the same shape SpaceController uses for the same two screens and the
        // bin. Neither is one of ViewPreference::VIEWS, so `requested()` reads
        // `?view=files` as "asked for nothing" and the page below would draw
        // whichever view this reader last sat in.
        //
        // ⚠️ AND THEY ARE THE READER'S OWN BOARDS'. This page spans every board
        // for the WORK on it, and arranges exactly one: their own, in the
        // active workspace. "What this board knows" and "what this board holds"
        // are questions about the reader's own filing, which is why they can be
        // asked here at all — the answer is "your notes" and "your files", not
        // an aggregate over boards whose notes each have their own shelves and
        // their own writers.
        //
        // ⚠️ "THEIR OWN" IS FOUR ROWS FOR SOMEBODY IN FOUR WORKSPACES, and the
        // two tabs answer that differently on purpose. Notes READS every one of
        // them (below); Files stays on the arranged board, because an
        // attachment hangs off a TASK and the task list on this page is already
        // the span — a file cabinet over four boards would list the same
        // documents the list above it does, twice.
        //
        // ⚠️ `/tasks/mine` GOES WITH THEM. Both screens build every link they
        // draw from that path, so the switcher on Files comes back to My tasks
        // rather than to `/tasks/{id}` — which is the personal board's own
        // page, and lists strictly less: no work assigned to this reader
        // anywhere else. Pressing Board would have quietly halved the page.
        // ⚠️ AND THE PILL ROW NARROWS THIS PAGE TO ONE WORKSPACE. `?workspace=`
        // is the same parameter the other five pages wear and the same one
        // SpaceFilters reads for the task list — the pills are what replaced
        // the Workspace select in the filter panel, which asked the same
        // question in a place the reader had to open a panel to find. See
        // NarrowsToWorkspace and app.partials.workspace-lens.
        $lens = $this->workspaceLens($request);

        // ⚠️ THE TWO BOARD-SHAPED TABS FOLLOW IT, because each is ONE board's:
        // under a pill naming a workspace, Notes and Files are that
        // workspace's personal board rather than the active workspace's. The
        // TASK LIST does not move its arranged board — sections, saved views
        // and column preferences all hang off it — and narrows through the
        // filter instead.
        $lensBoard = $lens['lens'] === null
            ? 0
            : app(TaskSpaceService::class)->personalSpaceIn($adminId, $lens['lens']);

        if ($request->query('view') === 'files') {
            return app(FilesController::class)->forSpace(
                $request,
                $lensBoard > 0 ? $lensBoard : $personalId,
                '/mine'
            );
        }

        // ⚠️ NO NOTES TAB HERE ANY MORE. `/notes` now spans every board this
        // reader can see — team boards included, not merely their own — so
        // an old link to `?view=notes` is answered with a real redirect
        // rather than this screen's own span of personal boards, dropping
        // only `view` and keeping everything else (`workspace`, `note`,
        // `nq`, …) — see dev-docs/2026-09-23-notes-page.md.
        if ($request->query('view') === 'notes') {
            $kept = $request->query();
            unset($kept['view']);

            return redirect('/notes' . ($kept === [] ? '' : '?' . http_build_query($kept)));
        }

        $scope = MyTaskQuery::scopeFrom($request->query('scope'));

        // ⚠️ THE PAGE'S OWN NAMED ARRANGEMENTS, keyed on the personal board —
        // the id every other My Tasks preference already uses — and split from
        // that board's own picker by `scope`, which every row here carries.
        // {@see TaskSavedViewService::forMine()}.
        $savedViews = app(TaskSavedViewService::class)->forMine($personalId, $adminId);

        // One answer, two uses — where a bare URL lands AND whether the Board
        // tab may stay one — for the reason SpaceController::show() gives.
        $savedDefault = TaskSavedViewService::defaultIn($savedViews);

        // ⚠️ A NAMED DEFAULT ANSWERS ONLY THE URL THAT NAMES NOTHING — and on
        // this page `?scope=` is the reader speaking too, so it is handed to
        // the shared rule as the page's extra clause.
        // {@see TaskSavedViewService::landingIn()}.
        $landing = TaskSavedViewService::landingIn(
            $savedViews,
            $request->query(),
            $request->query('scope') !== null
        );

        if ($landing !== null) {
            // scopeFrom() rather than a cast: a row written before the column,
            // or damaged by hand, degrades to the default workload instead of
            // an empty page.
            $scope = MyTaskQuery::scopeFrom($landing->scope);
        }

        // ⚠️ RESOLVED UP HERE, ahead of the order and the filters, because they
        // are now read PER VIEW: this page's four views each keep their own,
        // the same as a board's. It reads nothing but the admin, their personal
        // board and the request, so its place in the method is free.
        // ⚠️ THE STORED ANSWER IS KEPT ALONGSIDE THE RESOLVED ONE. The view
        // switcher writes the Board tab as a bare `/tasks/mine`, and a bare URL
        // resolves through exactly this preference — so the tab has to know
        // where one would land, or pressing Board from the list is inert.
        // {@see ViewPreference::claimsBareUrl()}.
        // ⚠️ MINE_VIEWS, NOT VIEWS: the matrix is this page's alone.
        $storedView = app(ViewPreference::class)->stored($adminId, $personalId, ViewPreference::MINE_VIEWS);
        $view = $landing !== null
            ? (string) $landing->view
            : (ViewPreference::requested($request->query('view'), ViewPreference::MINE_VIEWS) ?? $storedView);

        // ⚠️ A FIRST ANSWER, LIST/BOARD ONLY — dev-docs/2026-09-09-pijuapp-my-tasks.md
        // §6 stage 1: `/mine` behind Inertia. Calendar's own answer needs its
        // WINDOW MODE, which {@see CalendarWindow::from()} has not resolved
        // yet at this point in the method — called with no mode, calendar
        // always answers false here, which is exactly what $window (below)
        // needs: calendar is NEVER handed one, on any of its six windows
        // ({@see \App\Services\MineWire}'s own docblock, "NO CURSOR, EVER").
        // $rendersReact is asked again, below, once the window is known — THAT
        // answer is the one the Inertia/Blade fork at the foot of this method
        // reads. See rendersReact()'s own docblock for why every half of this
        // is load-bearing.
        $rendersReact = $this->rendersReact($view);

        // ⚠️ THE QUERY, OR WHAT THIS READER LAST HAD IN THIS VIEW — and from
        // here down nothing reads $request->query() for a filter, an order or a
        // grouping again. Keyed on the reader's own board, which is the id this
        // page already uses for every other preference it stores.
        //
        // ⚠️ THE SCOPE IS NOT PART OF IT and stays on the request. It is this
        // page's own parameter, it means nothing on a board, and putting it in
        // ViewState::PARAMS would make `?scope=` on a space URL read as "this
        // reader has said what they want" — which would answer with an
        // unfiltered board. (A saved view carries its scope in a COLUMN for
        // exactly this reason.)
        //
        // ⚠️ MERGED UNDER THE REQUEST when a default landed, as the board page
        // merges: the calendar's window rides in the same query string.
        $query = $landing !== null
            ? $request->query() + ViewState::parameters((string) $landing->state)
            : app(ViewState::class)->resolve($adminId, $personalId, $view, $request->query());

        // ⚠️ THE ONE KIND OF FIELD THIS PAGE CAN HONESTLY DRAW. A field belongs
        // to one board and two boards may both have a "Stage" and mean
        // different things by it — which is why this page drew no field columns
        // at all, and why the reader whose whole workload lands here had no way
        // to ask what is in progress.
        //
        // A TEMPLATE KEY is two boards SAYING they mean the same thing: both
        // pressed the same button. So the reader's OWN board's templated fields
        // are the canonical set, and every other board's answers are folded
        // onto their ids below. A reader who has not added Status to their own
        // board gets no column — which is exactly what makes it optional, and
        // it is the same act in both places: add the field to the board you are
        // looking at.
        $canonicalFields = app(TaskFieldService::class)
            ->definitionsFor($personalId)
            ->filter(fn (FieldDefinition $field): bool => $field->isTemplated())
            ->values();

        $canonicalIds = $canonicalFields->map(fn (FieldDefinition $field): int => (int) $field->id)->all();
        $canonicalTypes = [];

        foreach ($canonicalFields as $definition) {
            $canonicalTypes[(int) $definition->id] = (string) $definition->type;
        }

        // The same orders the space board offers, applied here for the same
        // reason — this page draws the same board and list partials, and a
        // control that worked on one board and not on another would read as the
        // page being broken rather than as a page with fewer options.
        //
        // ⚠️ PLUS THE BOARD ITSELF, and only here. A space page is one space by
        // construction, so an order by space there can only ever draw one
        // heading; this page is the one that spans them, which is what
        // MINE_OPTIONS says.
        //
        // ⚠️ AND THE TEMPLATED FIELDS, AND ONLY THOSE. A field somebody typed on
        // one board has no id that means the same thing across the rows here;
        // a field created from a template does, because both boards pressed the
        // same button. {@see $canonicalFields}.
        // ⚠️ HOISTED, because four things need the SAME list: the order this
        // request resolves to, the picker, and the two places a calendar chip
        // is told what the page offers. A chip handed the bare MINE_OPTIONS
        // while the picker offered `field.<id>` carried no `data-fields`, and
        // resort.js then could not re-place it under the order just chosen.
        $sortOptions = TaskSort::withFields(
            $workspaceColumn
                ? TaskSort::MINE_OPTIONS
                : array_values(array_diff(TaskSort::MINE_OPTIONS, [TaskSort::WORKSPACE])),
            $canonicalIds
        );
        $sort = TaskSort::from($query['sort'] ?? null, $sortOptions);

        // ⚠️ AND WHAT THE LIST'S HEADINGS ARE, which is a third question again:
        // the order decides where a task sits within a heading, this decides
        // which heading it sits under. Same split as above — "by board" is a
        // grouping with something to say here and nothing to say on a space
        // page, and a board's own custom fields are the other way round.
        $grouping = TaskGrouping::from(
            $query['group'] ?? null,
            TaskGrouping::withFields(TaskGrouping::MINE_OPTIONS, $canonicalIds)
        );

        // ⚠️ AND THE SAME FILTERS, for the same reason. This page draws the
        // space page's own board and list partials and had none of them: a
        // reader whose whole workload lands here could not ask which of it is
        // urgent, or type two words from a title. A filter decides WHICH tasks
        // are on screen and a sort only where each one sits, which is why they
        // are two objects and two controls.
        //
        // ⚠️ AND THE TEMPLATED FIELDS AS ITS VOCABULARY, with one extra thing
        // the order and the grouping do not need: the SIBLING ids. Those two
        // read the answers this controller folds onto the canonical id in PHP;
        // the filter runs in SQL against rows carrying each board's own id, so
        // `?field=` matching one id would have narrowed the page to the
        // reader's personal board and called it "Status is Blocked".
        // ⚠️ AND NO SPACES QUERY WHERE THERE IS NOTHING TO FOLD. templateSiblingIds()
        // returns immediately on an empty set, but the scope it is handed is an
        // ARGUMENT — so every reader who has not added a templated field, which
        // is everyone until they do, paid a full visibility query on each of
        // this page's four views for a result that was thrown away.
        $siblingIds = $canonicalFields->isEmpty()
            ? []
            : app(TaskFieldService::class)->templateSiblingIds(
                $canonicalFields,
                Space::visibleTo($adminId)->pluck('id')->map(fn ($id): int => (int) $id)->all()
            );

        // ⚠️ NO ASSIGNEE FILTER HERE — every row is the reader's own or on
        // their own board, and the scope switcher already answers "assigned
        // to me". Dropped, not just undrawn: a stale `?assignee=` would
        // otherwise narrow the page with no control left to clear it.
        // ⚠️ COMPLETED TASKS START HIDDEN IN THE LIST ONLY (`done=show` brings them back).
        $filters = SpaceFilters::from(array_diff_key($query, ['assignee' => true]), $canonicalTypes, $siblingIds, $view === 'list');
        // ⚠️ THE MATRIX TRIAGES OPEN WORK: done is hidden in the query ONLY. On
        // the wire it would count as a filter the reader never set, and "Clear
        // filters" could not clear it.
        $queried = $view === 'matrix'
            ? SpaceFilters::from(['done' => 'hide'] + array_diff_key($query, ['assignee' => true]), $canonicalTypes, $siblingIds)
            : $filters;

        // ⚠️ THE WINDOW IS OPT-IN, BUILT BEFORE THE QUERY IT BOUNDS — the
        // container contract in {@see MineWire}'s own class docblock and
        // dev-docs/2026-09-09-pijuapp-my-tasks.md §2.5's last bullet:
        // "the bound must be opt-in... bounding it unconditionally would cut
        // the live page to one page today." `/mine` is still Blade for
        // `board`/`calendar`/`timeline` and for every reader the flag has not
        // reached, so a request that will not render React gets exactly what
        // `MyTaskQuery::tasks()` has always returned for it — null window, no
        // `LIMIT`, the whole matching set. See
        // {@see MineWire::PAGE_SIZE}'s own docblock for the number.
        //
        // ⚠️ AND THE VIEW HAS TO BE ONE THAT PAGES — {@see MineWire::PAGED_VIEWS},
        // added with this line. `$rendersReact` alone is NOT that question: it
        // asks "is there a React component for this view", and since stage 5
        // built `TimelineHost.tsx` it answers TRUE for `timeline` — which then
        // took a real `LIMIT` in `MyTaskQuery::bounded()` and a real cursor,
        // on a view every docblock in {@see MineWire} says is handed neither.
        // `calendar` escaped only by an accident of order (asked above with no
        // mode, it answers false there); `timeline` had no such luck and lost
        // 33 of 258 bars on a 600-task fixture. See PAGED_VIEWS for the
        // measurement.
        $window = $rendersReact && in_array($view, MineWire::PAGED_VIEWS, true)
            ? new MyTaskWindow($sort, MineWire::PAGE_SIZE, $request->query('cursor'))
            : null;

        // ⚠️ SORTED BEFORE THE SPLIT, so the reader's own sections and the
        // column of work assigned to them are in one order rather than two.
        $found = app(MyTaskQuery::class)->tasks($adminId, $personalIds, $scope, $queried, $window);

        // ⚠️ THE WORKSPACE, STATED ON EVERY ROW, only for a reader in more
        // than one. The list draws it as a column, the sort picker orders by
        // it, and resort.js reads it back off the row — so it is an attribute
        // on the model, where TaskSort::facts() finds every other fact.
        //
        foreach ($found as $row) {
            $row->setAttribute('workspace_name', $workspaceColumn
                ? (string) ($workspaces[(int) $row->tenant_id] ?? '')
                : '');
        }

        // ⚠️ FOLDED ONTO THE CANONICAL IDS, and BEFORE the sort — TaskSort
        // reads the answers from its arguments and from nowhere else, so an
        // order by Status with an empty map collapses silently to the position
        // tie-break. Every board's own Status answer comes back under the
        // reader's own board's field id, which is what lets one column, one
        // order and one grouping cover rows from several boards.
        $fieldValues = $canonicalIds === []
            ? []
            : app(TaskFieldService::class)->valuesAcrossSpaces(
                $found->pluck('id')->map(fn ($id): int => (int) $id)->all(),
                $canonicalFields->mapWithKeys(
                    fn (FieldDefinition $field): array => [(string) $field->template_key => (int) $field->id]
                )->all()
            );

        $tasks = $sort->sort($found, $fieldValues, $canonicalTypes);

        // ⚠️ ONCE FOR THE SCREEN — see SpaceController, which hoists the same
        // map for the same reason: choiceColors() decodes JSON, and a calendar
        // draws a hundred chips.
        //
        // ⚠️ AND THE COLOURS ARE THE READER'S OWN BOARD'S. A board whose Status
        // offers a choice the reader's own does not draws that answer without
        // one — merging palettes across boards would make the colour of a word
        // depend on which other boards the reader happens to belong to.
        $colourMap = TaskFieldService::colourMap($canonicalFields);

        // ⚠️ SPLIT BY WHERE THE WORK LIVES, not by why it is here. The reader's
        // own board is theirs to arrange; everything else is somebody else's
        // board seen from here, and the views draw it as a group they cannot
        // drag into.
        //
        // ⚠️ SPLIT ON MEMBERSHIP, NOT ON `space_id`. A task can be PUT on the
        // reader's own board without living there — which is exactly what "add
        // this to my list" means — and reading the home column would file it
        // under somebody else's board, in the group this page draws as
        // un-draggable, while the reader is looking at their own list.
        //
        // One query for the whole page: asked per row it is a query per row.
        // access-checked: $tasks came back through Task::visibleTo(), and this
        // asks only which of them are on the READER'S OWN personal board — a
        // board they own by definition.
        $onOwnBoard = $tasks->isEmpty()
            ? []
            // access-checked: see above — the reader's own personal board.
            : DB::table('space_links')
                ->whereIn('space_id', $personalIds)
                ->where('is_listed', true)
                ->whereIn('task_id', $tasks->pluck('id')->all())
                ->pluck('task_id')
                ->flip()
                ->all();

        $own = $tasks->filter(fn (Task $task): bool => isset($onOwnBoard[(int) $task->id]))->values();
        $assigned = $tasks->reject(fn (Task $task): bool => isset($onOwnBoard[(int) $task->id]))->values();

        // Which of them repeat, in one query for the whole page — a card, a
        // row and a chip all say so, and asking per item would be a query per
        // item.
        $repeatingIds = $tasks->isEmpty()
            ? []
            : app(TaskRecurrenceService::class)->repeatingAmong($tasks->pluck('id')->all());

        // ⚠️ ONE ANSWER PER SPACE, resolved once and handed to everything that
        // draws an affordance: the cards, the rows AND the calendar's chips.
        // This page spans boards the reader may hold different roles on.
        $editableSpaceIds = $this->editableSpaces($assigned, $personalIds);

        // ⚠️ ONE INSTANCE, resolved once — SpaceController's own note.
        // CalendarPreference caches the rows it reads for the life of the
        // object, and `app()` hands out a new one per call; this page reads
        // it three times (`resolve()` here, `resolveArrange()`, `forEveryone()`
        // below), which would otherwise be the database asked three times.
        $calendars = app(CalendarPreference::class);

        $preference = $calendars->resolve(
            $adminId,
            // ⚠️ THE URL BEATS THE DEFAULT, THE DEFAULT BEATS THE ROW —
            // `$landing` is null the moment `?cal=` (or any other parameter
            // `landingIn()` reads) speaks, so a stale link naming its own
            // window is never overridden by a starred Agenda.
            // dev-docs/2026-09-24-mine-views-menu.md.
            $request->query('cal') ?? $landing?->mode,
            // ⚠️ THE URL'S WIDTH FIRST, THEN THE ROW. The `+ −` beside the
            // stepper is a link carrying `?span=`, so the press has to beat the
            // preference it is about to overwrite — otherwise widening the
            // window would draw the old width until the POST landed and the
            // reader reloaded.
            $request->query('span')
        );

        // ⚠️ THE SAME QUESTION ABOUT THE OTHER TILE — see BoardPreference. A
        // card and a chip both draw a task as a box with a title; what else
        // each box says is stored apart, so a reader can want labels on one and
        // not on the other.
        // ⚠️ ONLY WHERE A CARD IS DRAWN — see the space board's own controller.
        // Three of this page's four views draw none, and asking there would be
        // two queries whose answer nothing reads.
        $boards = $view === 'board' ? app(BoardPreference::class) : null;
        $cards = $boards?->resolve($adminId) ?? ['details' => BoardPreference::FALLBACK_DETAILS];

        // ⚠️ HOISTED so the agenda can be resolved from it below. The window and
        // the day's layout are one decision, and a template that took the second
        // half of it is a template a controller test cannot reach.
        $calendarWindow = CalendarWindow::from(
                $preference['mode'],
                $request->query('month'),
                $request->query('week'),
                $request->query('day'),
                $request->query('year'),
                $preference['span'],
                // ⚠️ THE READER'S INSTANT, SO THE WINDOW AND THE PAGE AGREE ON
                // WHAT DAY IT IS. Every fallback inside `from()` — the current
                // month, this week, today — was the PROCESS clock's, while the
                // agenda below is drawn against `$readerNow`; for a reader east
                // or west of UTC the grid opened on one day and the now-line
                // was asked about another.
                $readerNow,
                // This reader's own week start (plan §3/D6/D10).
                app(RegionPreference::class)->carbonFirstDay($adminId)
            );

        // ⚠️ THE SECOND AND DECIDING ANSWER — see the first call, above, and
        // rendersReact()'s own docblock. Only now does this method know which
        // of the six windows the calendar is drawing — and, since stage 4b
        // gave `day`/`days` their own React agenda host, every one of the
        // six now answers true here exactly as month/week/year already did;
        // there is no calendar window left that must keep landing on Blade.
        // $window, above, does not change: it was already correctly null for
        // calendar either way.
        $rendersReact = $this->rendersReact($view, $calendarWindow->mode);

        // ⚠️ NOBODY, ON THIS SCREEN — see the same line in calendar(). This is
        // the reader's own board; what everybody who has never chosen gets is
        // a fact about a SPACE, and belongs to the space's own menus.
        $canSetDefault = false;

        // ⚠️ AFTER THE WINDOW, because a bar is only a bar against the days on
        // screen: work that runs from July into September is drawn from the
        // first cell to the last, with no grip on either end, and August has to
        // be known before that can be said. {@see CalendarSpans}.
        // ⚠️ THE CALENDAR'S WORK, DONE FOR THE CALENDAR ONLY. Bucketing chips,
        // clipping bars to the window and packing a lane strip per row is the
        // grid's arithmetic, and three of this page's four views draw no grid —
        // it was being computed for the board, the list and the timeline and
        // thrown away.
        // ⚠️ EMPTY ON A YEAR, AND THAT IS WHAT STOPS THE EXTERNAL READS.
        // googleChips() and subscribedChips() are asked for
        // $dayKeys[0]..$dayKeys[last] — twelve months of somebody's meetings,
        // across two tables, to move a tint one band on a square too small to
        // name what is in it. Both answer [] to an empty window, so this one
        // condition is the whole of that decision. {@see CalendarYear}.
        $dayKeys = $view === 'calendar' && !$calendarWindow->isYear()
            ? self::dayKeys($calendarWindow)
            : [];

        // ⚠️ HOISTED OUT OF THE MERGE BELOW, because the year counts the very
        // chips the grid would have drawn — and counts THESE ones only. What
        // is merged in after them is other people's calendars, which the year
        // deliberately does not read.
        $taskChips = $view === 'calendar'
            ? $this->calendarChips(
                $tasks,
                $adminId,
                $repeatingIds,
                $editableSpaceIds,
                $colourMap,
                $fieldValues,
                $sortOptions
            )
            : [];

        // ⚠️ NOT ON A YEAR — see SpaceController for why lanes are the
        // month's and the week's arithmetic and not a year's.
        $plan = $view === 'calendar' && !$calendarWindow->isYear()
            ? CalendarSpans::plan(
                array_merge(
                    $taskChips,
                    // ⚠️ THE MEETINGS THAT ARE THE REASON THURSDAY HAS NO ROOM
                    // IN IT. Read from this product's own cache — never from
                    // Google, which would put a third-party HTTP call on the
                    // hot path of the busiest screen here. Empty for a reader
                    // who has connected nothing, which is most of them.
                    //
                    // ⚠️ INTO THE SAME PLAN AS THE TASKS, deliberately: a
                    // three-day conference has to be packed into the same lanes
                    // as a fortnight of work, or the two would overlap in a
                    // cell. {@see \App\Services\GoogleEventChip} for what
                    // makes an event inert once it is there.
                    $this->googleChips($adminId, $dayKeys),
                    // ⚠️ AND THE CALENDARS SUBSCRIBED TO BY ADDRESS. Same
                    // window, same shape, same plan — iCloud and Outlook events
                    // are packed into the lanes beside the Google ones and the
                    // tasks, or two of the three would overlap in a cell.
                    $this->subscribedChips($adminId, $dayKeys)
                ),
                $dayKeys
            )
            : ['byDate' => [], 'rows' => [], 'covering' => []];
        $byDate = $plan['byDate'];

        // The year: twelve small month grids and a count per day, or null on
        // every window that is not one. Resolved here rather than in the
        // template, and branched on there — exactly the way the agenda is.
        $calendarYear = $view === 'calendar' && $calendarWindow->isYear()
            ? CalendarYear::build(
                $calendarWindow->anchor->year,
                $taskChips,
                $readerNow->format('Y-m-d'),
                $calendarWindow->firstDay
            )
            : null;

        // ⚠️ TIME BLOCKS JOIN THE AGENDA ONLY, NEVER THE GRID — the design
        // doc's own decision ("Surfaces → 1. The agenda"): month and week
        // cells do not draw blocks, clutter and CalendarSpans' lane cost. This
        // page's $byDate above is what a month or a week cell reads, so a
        // block folded into IT would be a block on every screen that reads
        // $byDate rather than on the one that is a clock. A COPY, read only by
        // the agenda below, keeps that true without a second controller
        // branch to keep in step.
        //
        // ⚠️ AND THAT IS ALSO WHY A BLOCK NEVER ENTERS CalendarSpans::plan().
        // Google and subscribed chips are merged INTO the array that becomes
        // $byDate — see the array_merge() above — because they DO draw on
        // every mode; a block joining that merge would draw there too. Adding
        // it here instead, after the plan is already built, is the one point
        // that is day-only by construction.
        //
        // ⚠️ PERSONAL, BY CONSTRUCTION, NOT BY A CHECK. This whole branch
        // lives inside mine() — SpaceController's own calendar calls
        // DayAgenda::forWindow() with ITS OWN $byDate, never this one, so a
        // reader's plan for their own day has no path onto a space's screen.
        // The same GoogleEventChip precedent the design doc names: "My Tasks
        // only" is where the code lives, not a flag it carries.
        $agendaByDate = $byDate;

        // ⚠️ ONE READ OF `task_compose_preferences` FOR BOTH ANSWERS IT NOW
        // CARRIES. The row holds the composer's default length AND the
        // reader's working window (wave 2 of the time-blocks proposal — one
        // preference, two surfaces), and both are spent on the day view alone:
        // the composer stands on the clock, and the window decides where that
        // clock folds. `newTaskMinutes` used to make this read on its own line
        // in the view array; hoisting it costs nothing and saves the second
        // query the window would otherwise have added to every day render.
        //
        // ⚠️ AND THE CONDITION IS `$view === 'calendar'` AS WELL AS `isDay()`,
        // for the reason `$plan` states about itself: the WINDOW is resolved on
        // every view, so a reader whose last calendar mode was the day would
        // otherwise pay for this on the list, the board and the timeline.
        // ⚠️ TWO MODES DRAW A CLOCK, so both answers below are spent on two
        // rather than one. `$onAClock` is that fact said once: everything below
        // asks it rather than restating the pair, and the mode that is added
        // next needs one line here rather than four in four places.
        $onAClock = $view === 'calendar'
            && ($calendarWindow->isDay() || $calendarWindow->isDays());

        $compose = $onAClock
            ? app(TaskComposeDefaults::class)->forAdmin($adminId)
            : null;

        // Null on every mode but the two clocks, where DayAgenda and MultiDayAgenda
        // read it as "no opinion" and draw the product's own 08–20.
        $workWindow = $compose === null
            ? null
            : TaskComposeDefaults::window($compose['work_start'], $compose['work_end']);

        // ⚠️ THE AGENDA LIST LISTS BLOCKS TOO, though it is no clock: it merges
        // them like the two clocks do, and nothing else of `$onAClock` (the
        // composer, the work window) is spent on it.
        $listsBlocks = $view === 'calendar' && $calendarWindow->isSchedule();

        if ($onAClock || $listsBlocks) {
            // ⚠️ THE DAYS THIS CLOCK DRAWS, which is one on the agenda and
            // however many the reader asked for on the multi-day window — and
            // ONE round of queries either way. A call to timeBlockChips() per
            // column would be three reads apiece for one screenful; see
            // TimeBlockReader::chipsForRange().
            $clockDays = $calendarWindow->isDay()
                ? [$calendarWindow->anchor->format('Y-m-d')]
                : array_map(
                    static fn (Carbon $day): string => $day->format('Y-m-d'),
                    $calendarWindow->days()
                );

            foreach ($this->timeBlockChipsForDays($adminId, $clockDays) as $ymd => $blockChips) {
                $agendaByDate[$ymd] = array_merge($agendaByDate[$ymd] ?? [], $blockChips);
            }
        }

        // ⚠️ THE LIST AND THE TIMELINE NEST, and only they pay for it —
        // dev-docs/2026-09-09-pijuapp-my-tasks.md §6.5 decision 2, taken with
        // the user 2026-09-11. A row that can be folded open, or a bar drawn
        // under its parent's, is a row/bar shape; the board draws cards and
        // the calendar draws days, and neither has anywhere to put a
        // sub-task. Two extra queries on the two views that use them, none
        // on the other two.
        //
        // ⚠️ AND THE FLAT ROW LOSES WHAT THE TREE HAS TAKEN OVER — ON BOTH
        // OF THEM, below. A sub-task assigned to the reader arrives here as
        // work in its own right — which it is — but if its PARENT is on the
        // page too, drawing both would put the same `data-task-id` on screen
        // twice, and the drawer, the right-click menu and every count key
        // off exactly that. `MineWire::timelineProps()`'s own comment names
        // `allSubtasksByParent` and the promoted-parent values as the
        // list-only ones, and the reject-nested step is NOT among them: it
        // answers a different question — whether to draw a child twice, not
        // what to call one standing where a top-level row stands. Decision 2
        // asked for children under their parents, and a child drawn in both
        // places is not that.
        //
        // ⚠️ AND THE FILTERS REACH THEM, ON BOTH VIEWS NOW. A branch's rows
        // are tasks and the panel's controls are about tasks, so "hide
        // completed" that leaves the completed sub-tasks on screen — or
        // drawn as a bar — is a control the reader can watch fail. The walk
        // itself stays unfiltered — {@see SpaceFilters::keep()} for why the
        // tree is fetched whole and narrowed afterwards.
        $subtasksByParent = [];
        $allSubtasksByParent = [];
        $promotedParents = [];
        $promotedIds = [];
        $listOwn = $own;
        $listAssigned = $assigned;

        // ⚠️ $descendants IS THE LIST'S OWN WALK, REUSED — the timeline
        // shares this same filtered-and-sorted `$subtasksByParent`, never a
        // second tree, and the reject-nested step that keeps a child off the
        // chart twice comes with it. What stays behind the narrower,
        // `list`-only gate beneath is `$allSubtasksByParent` and the
        // promoted-parent values: MineWire::timelineProps() reads only
        // `$subtasksByParent` off `$data` for `?view=timeline`.
        if ($view === 'list' || $view === 'timeline') {
            $descendants = $this->descendantsOf($tasks, $adminId, $personalIds);

            // ⚠️ FOLDED FOR THE DESCENDANTS TOO, and merged onto the same
            // map the top-level rows already answered under — a sub-task
            // drawn under its parent is still a row this page draws, and
            // without its own fold it shows a blank field cell and an edit
            // that starts from "". {@see TaskFieldService::valuesAcrossSpaces()}.
            if ($canonicalIds !== []) {
                $fieldValues += app(TaskFieldService::class)->valuesAcrossSpaces(
                    $descendants->pluck('id')->map(fn ($id): int => (int) $id)->all(),
                    $canonicalFields->mapWithKeys(
                        fn (FieldDefinition $field): array => [(string) $field->template_key => (int) $field->id]
                    )->all()
                );
            }

            // ⚠️ THE FIELD VALUES GO IN TOO, or a field sort falls back to
            // due/place for every child the moment the branch is sorted —
            // TaskSort::sortTree() takes the same two arguments sort() does.
            $subtasksByParent = $sort->sortTree(TaskTree::byParent(
                $queried->keep($descendants, Task::visibleTo($adminId), $adminId)
            ), $fieldValues, $canonicalTypes);

            // ⚠️ AND THE REJECT COMES WITH IT, because the double draw above
            // is not hypothetical on the timeline the moment the walk is.
            // The own-board arm of MyTaskQuery already carries whereNull(
            // parent_task_id), so this bites through the ASSIGNED arm, which
            // does not: a sub-task somebody assigned the reader on a board
            // they are not on arrives as a row in its own right, and once
            // `$subtasksByParent` is populated its parent nests it too. One
            // `data-task-id`, two bars, and the drawer and the row menu key
            // off exactly that.
            //
            // ⚠️ NOT THE PROMOTED VALUES, WHICH STAY LIST-ONLY — they are
            // what MineWire::timelineProps()'s own comment names, and they
            // are a different question (what to CALL a sub-task standing
            // where a top-level row stands) from this one (whether to draw
            // it twice). Decision 2 asked for children under their parents;
            // a child drawn in both places is not that.
            $onPage = $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all();
            $nested = static fn (Task $task): bool => $task->parent_task_id !== null
                && in_array((int) $task->parent_task_id, $onPage, true);

            $listOwn = $own->reject($nested)->values();
            $listAssigned = $assigned->reject($nested)->values();
        }

        if ($view === 'list') {
            $allSubtasksByParent = TaskTree::byParent($descendants);

            // ⚠️ THIS PAGE HAS ALWAYS PROMOTED, it just never said so. A
            // sub-task assigned to the reader arrives here as work in its own
            // right; the reject above only folds it under its parent when the
            // parent is ALSO on the page, so one whose parent is not — because
            // it belongs to somebody else, or because a filter dropped it —
            // has been standing in the list as if it were a top-level task,
            // with nothing naming the thing it came out of.
            // {@see \App\Services\PromotedSubtasks::parentsOf()}.
            $standingAlone = $listOwn->concat($listAssigned)->filter(
                static fn (Task $task): bool => $task->parent_task_id !== null
            );

            // ⚠️ THE SAME STRUCTURAL SET THE BOARD SENDS. These rows are
            // sub-tasks standing where top-level rows stand, so they are not
            // slots in the section they are drawn in and must not be dragged
            // into one — the same reasoning the board's promoted rows follow,
            // and it applied here before there was a name for it.
            $promotedIds = $standingAlone->pluck('id')
                ->mapWithKeys(fn ($id): array => [(int) $id => true])
                ->all();

            $promotedParents = PromotedSubtasks::parentsOf(
                $standingAlone,
                // ⚠️ THIS PAGE IS WHERE THE SCOPE EARNS ITS KEEP. It lists work
                // from boards the reader belongs to AND work other people put
                // on their plate elsewhere, so a parent here is the likeliest
                // one to sit in a space they cannot open.
                $adminId
            );
        }

        // ⚠️ SPELLED ONCE — three view-vars below read it, and the page's own
        // hot path was paying for the same canonicalisation three times.
        $canonicalState = ViewState::canonical($query);

        // ⚠️ THE READER'S OWN LABELS, ALONGSIDE THE BOARD ONES AND NEVER
        // INSTEAD OF THEM — dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md
        // §8, kept unchanged by "One My tasks" §2. A label applied from here
        // is private to the reader and lands in `mine_label_task`, which no
        // other member of the board can see; the task's own board labels stay
        // visible and editable exactly as they are today. So the row carries
        // BOTH sets and the menu draws two groups.
        //
        // ⚠️ THE WHOLE PAGE'S TASK IDS, SUB-TASKS INCLUDED. A child row draws
        // the same label cell a top-level one does, and `$subtasksByParent`
        // rows never pass through `$tasks` — asking only the top level would
        // leave every nested row's personal chips off the wire.
        //
        // ⚠️ ONE QUERY FOR THE PAGE, like every other per-row fact resolved
        // here (`$repeatingIds`, `$onOwnBoard`): asked per row it is a query
        // per row.
        $vocabulary = app(MineVocabulary::class);
        $mineLabelTaskIds = $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all();

        foreach ([$subtasksByParent, $allSubtasksByParent] as $tree) {
            foreach ($tree as $children) {
                foreach ($children as $child) {
                    $mineLabelTaskIds[] = (int) $child->id;
                }
            }
        }

        $mineLabelIds = $vocabulary->personalLabelsFor($adminId, array_values(array_unique($mineLabelTaskIds)));

        $hasAssignedTasks = $assigned->isNotEmpty();

        // ⚠️ THE SAME BUILDER THE PHONE'S `Api\ColumnsController` CALLS, so
        // one reader's "Show on rows" switches and this list read one row.
        $columnOrder = app(ColumnPreference::class)->forMine(
            $adminId,
            $personalId,
            $hasAssignedTasks,
            $workspaceColumn,
            $canonicalIds
        );

        // ⚠️ THE READER'S OWN ROW, NEVER THE EVERYONE ROW — CalendarPreference's
        // own note: there is no instance-wide Arrange default. `$adminId`'s own
        // visible spaces are what a stored `space` is checked against below.
        $arrange = $calendars->resolveArrange(
            $adminId,
            $this->access()->visibleSpaceIds($adminId)
        );

        // ⚠️ SHARED WITH `overdue` BELOW, so the two blocks the Arrange panel
        // draws (E, plan §4) build a chip identically — parentId included,
        // for the panel's hierarchy flatten, and omitted on a top-level task
        // exactly as CalendarChip::fromTask omits every other absent fact.
        $panelChip = fn (Task $task): array => CalendarChip::forPanel(
            CalendarChip::fromTask(
                $task,
                $task->shownSpace($this->access()->visibleSpaceIds($adminId))
                    ?->contextLabel($adminId, $this->access()->visibleSpaceIds($adminId)),
                !empty($repeatingIds[$task->id]),
                in_array((int) $task->space_id, $editableSpaceIds, true),
                $sortOptions,
                TaskFieldService::colouredAnswers($colourMap, $fieldValues[(int) $task->id] ?? []),
                $fieldValues[(int) $task->id] ?? []
            ),
            $task
        );

        // ⚠️ A LOCAL, NOT AN INLINE ARRAY — dev-docs/2026-09-09-pijuapp-my-tasks.md
        // §6 stage 1, so the branch below can hand the SAME 64 keys to
        // either renderer. PURE REFACTOR: nothing in this array is reordered,
        // renamed, removed or added by this change, and every comment stays
        // attached to the key it documents — the Blade path reads $props
        // exactly as it read the inline array before.
        $props = [
            // ⚠️ WHAT view-state.js POSTS BACK, or null when this page was
            // itself answered from storage — see the space page's own, which
            // this mirrors exactly. Keyed on the reader's personal board.
            'rememberState' => ViewState::isExplicit($request->query())
                ? $canonicalState
                : null,
            'rememberSpaceId' => $personalId,
            // ⚠️ WHICH BOARDS THIS SCREEN WANTS TO HEAR ABOUT, resolved here
            // and not in the view. This used to be an `app(TaskAccessService)`
            // call inside the Blade's script block, which put a query and a
            // policy decision somewhere no test looks and no controller can
            // override. {@see resources/views/app/partials/live.blade.php}.
            //
            // EVERY visible space, not the ones currently drawn: a task
            // assigned to this reader a minute from now arrives from a board
            // that is not on the page yet.
            'liveSpaceIds' => $this->access()->visibleSpaceIds($this->adminId()),
            'space' => $personal,
            'scope' => $scope,
            'sort' => $sort,
            'filters' => $filters,
            // An empty list that only the default hide emptied offers "Show completed", not "Add a task".
            'hiddenDone' => $view === 'list' && $found->isEmpty() && $filters->hideDone && $filters->hideDoneByDefault
                && !$filters->isActive() && $filters->search === null && !$filters->pinned && !$filters->held
                && app(MyTaskQuery::class)->tasks(
                    $adminId, $personalIds, $scope,
                    SpaceFilters::from(['done' => 'show'] + array_diff_key($query, ['assignee' => true]), $canonicalTypes, $siblingIds, true),
                    new MyTaskWindow($sort, 1)
                )->isNotEmpty(),
            // Only the held list wears its flags (chip + "Back to my lists").
            'heldDays' => $filters->held ? MineFlags::heldDays($adminId, $readerNow->format('Y-m-d')) : [],
            // The filter panel's label vocabulary. ⚠️ NOT the labels on the
            // rows currently listed: a label filter would then remove itself
            // from the list the moment it was applied. Org-wide labels plus
            // those of every board this reader can see, which is exactly the
            // set a task on this page could carry.
            //
            // access-checked: Space::visibleTo() is the same scope every
            // other read here goes through.
            'labels' => Label::query()
                ->usableOn(Space::visibleTo($adminId)->pluck('id')->all())
                ->orderBy('name')
                ->get(),
            // ⚠️ ADDED BESIDE `labels`, NEVER REPLACING IT — see the block
            // above `$canonicalState` for the whole argument. These are the
            // `labels` rows on the reader's own personal board, the set
            // `MineVocabulary::syncLabels()` validates a write against.
            'mineLabels' => $vocabulary->labelsFor($adminId),
            // Which of them each row wears, sparse — a task with no personal
            // label carries no entry rather than an empty array, the same
            // omit-on-the-ordinary-value rule every row field follows.
            'mineLabelIds' => array_filter($mineLabelIds, static fn (array $ids): bool => $ids !== []),
            // The filter panel's board vocabulary, and the one control on this
            // page a space board has no use for.
            //
            // ⚠️ EVERY BOARD THIS READER CAN SEE, not the boards the rows on
            // screen happen to come from — for the same reason as the labels
            // above: a list built from what is listed removes its own answer
            // the moment somebody chooses one.
            //
            // access-checked: Space::visibleTo() again.
            // `tenant_id` so the partial can group by workspace; this page
            // spans every one the reader is in. See app.partials.filters.
            'spaces' => Space::visibleTo($adminId)
                ->orderBy('name')
                ->get(['id', 'name', 'tenant_id']),
            // ⚠️ WHAT THIS PAGE OFFERS, which is one more than a board does.
            // ⚠️ WHAT EACH FIELD ORDER IS CALLED is NOT passed beside this:
            // the pickers and the notices all derive it from `fields` through
            // TaskSort::fieldNames(), which is one derivation rather than two
            // that can disagree about what a renamed field is called.
            'sortOptions' => $sortOptions,
            // ⚠️ WHICH COLUMNS THIS READER'S LIST DRAWS, AND IN WHAT ORDER —
            // see SpaceController, which resolves the same thing for a board.
            //
            // ⚠️ AND THE ONE COLUMN A BOARD DOES NOT HAVE. This page spans the
            // reader's own private space and boards their colleagues share, so
            // "who else can see this" is a question with different answers down
            // the column; on a board it would repeat the board's name.
            //
            // ⚠️ AND THE TEMPLATED FIELDS AS COLUMNS. A field somebody typed on
            // one board still has no column here — see the toolbar, which
            // offers no orders for those either — but a templated one is the
            // same question on every board, and it is the column this page was
            // missing.
            'columnOrder' => $columnOrder,
            // The list's headings, and the third picker in the toolbar. One
            // more than a board offers, for the same reason and by the same
            // constant.
            'grouping' => $grouping,
            'groupOptions' => TaskGrouping::withFields(TaskGrouping::MINE_OPTIONS, $canonicalIds),
            // Merged into every self-link on the page: the view switcher and
            // the scope switcher both have to carry it, or changing either one
            // silently re-orders what is on screen.
            'sortQuery' => $sort->queryExtra(),
            'view' => $view,
            // ⚠️ THE PAGE'S NAMED ARRANGEMENTS, and the one on screen if any —
            // matched on the scope as well as the state, because the same
            // filters over two workloads are two screens.
            'savedViews' => $savedViews,
            'savedViewCurrent' => TaskSavedViewService::currentIn(
                $savedViews,
                $view,
                $canonicalState,
                $scope
            ),
            'savedViewState' => $canonicalState,
            // ⚠️ WHETHER THE BOARD TAB HAS TO NAME ITSELF. Same rule and same
            // reason as the board page's: a bare URL means "wherever this
            // reader last was", not "the board" — and a starred saved view now
            // claims it here exactly as it does there.
            'bareUrlClaimed' => ViewPreference::claimsBareUrl($storedView, $view, $savedDefault !== null),
            'tasks' => $listOwn,
            'assignedGroup' => ['label' => __('app.scope_assigned'), 'tasks' => $listAssigned],
            'sections' => app(TaskSpaceService::class)->sectionsFor((int) $personalId),
            'workspaceColumn' => $workspaceColumn,
            'workspaces' => $workspaces,
            // ⚠️ WHICH PILL IS LIT, and it is the same `?workspace=` the filter
            // reads: the row of pills IS the workspace filter now, moved out of
            // a panel the reader had to open and onto the top of the page —
            // the shape Home, Focus, Plan my day and the spaces list have worn
            // since the lens landed. {@see NarrowsToWorkspace}.
            'workspaceLens' => $lens['lens'],
            'byArea' => $this->bySection($own),
            // ⚠️ PER SPACE, because this page spans boards the reader may hold
            // different roles on. The cards and rows draw their affordances
            // against this rather than against one page-wide answer.
            'editableSpaceIds' => $editableSpaceIds,
            // Their own board, always: the personal space cannot exist without
            // module edit rights in the first place.
            'canEdit' => true,
            'calendar' => $calendarWindow,
            'details' => $preference['details'],
            // ⚠️ NOTHING, ON A YEAR. A year draws no chips, so every switch
            // in that panel would be a control the reader can watch do nothing
            // — and the calendar's menu draws the detail half only when this is
            // non-empty. What they HAVE chosen still rides home untouched:
            // `data-details-other` on the scope is `$details` minus this, so an
            // empty offer posts the whole set back. See detail-picker.js.
            'detailChoices' => $calendarWindow->isYear() ? [] : CalendarPreference::DETAILS_ACROSS_SPACES,
            'canSetDefault' => $canSetDefault,
            'everyone' => $canSetDefault ? $calendars->forEveryone() : [],
            // ⚠️ NAMED APART FROM THE CALENDAR'S: this page hands both to one
            // template, and a board and a calendar reading `$details` would be
            // one preference wearing two hats.
            'cardDetails' => $cards['details'],
            // ⚠️ NO ASSIGNEE, and declared beside the catalogue rather than
            // here: every card on this page is work the reader owns or work
            // put on their plate, so the answer would be their own name over
            // and over — the same cut the cross-space calendar makes.
            'cardDetailChoices' => BoardPreference::DETAILS_ACROSS_SPACES,
            'cardEveryone' => $canSetDefault && $boards !== null ? $boards->forEveryone() : [],
            // ⚠️ THE COLUMNS THIS READER HAS PUT AWAY, on this board, under
            // the grouping the page is drawn with — a FILTER applied in the
            // view after every access rule, never a guard. See
            // App\Services\HiddenLanes, and the `lanes` word it insists on:
            // these are the board's vertical stacks, not the list's table
            // columns, which `ColumnPreference` stores.
            //
            // ⚠️ `$personalId`, AND IT USED TO BE 0. This page publishes
            // `window.TASKS_SPACE_ID = $space->id` — the reader's personal
            // board — so board-lanes.js posts its hides under THAT id, and a
            // read of space 0 found a row nothing had ever written. The column
            // went away, the POST answered 200, and it was back on the next
            // load; the hide then surfaced on the personal board's own page
            // instead, which nobody had tidied. The id the page writes with is
            // the id it has to read with.
            'hiddenLanes' => app(\App\Services\HiddenLanes::class)
                ->forGrouping($this->adminId(), $personalId, $grouping->key),
            'byDate' => $byDate,
            // The bars, by day: one lane strip per cell, and the chips those
            // bars are, for the cells to count and the agenda to list.
            'spanRows' => $plan['rows'],
            'spanChips' => $plan['covering'],
            // ⚠️ RESOLVED HERE, not in the template. See DayAgenda::forWindow():
            // null on every window that is not a day, which is what the shared
            // grid partial branches on.
            //
            // ⚠️ AND THE BARS ARE IN IT. A day is not a grid, so it draws no
            // lanes — work that runs across this date belongs in the all-day
            // band, which is what a fortnight of it IS on the Tuesday in the
            // middle.
            //
            // ⚠️ `$agendaByDate`, NOT `$byDate` — see where it is built above.
            // The grid keys below ('byDate', 'spanRows', 'spanChips') stay on
            // the unmodified map; only the agenda reads the one with this
            // reader's own blocks folded in.
            //
            // ⚠️ AND THE FOURTH ARGUMENT IS THIS READER'S OWN WORKING WINDOW,
            // resolved once above. Null on every mode but the day, which
            // DayAgenda reads as "no opinion" and answers with the product's own
            // 08–20 — the same two constants that were the only answer before
            // wave 2.
            'agenda' => DayAgenda::forWindow($calendarWindow, $agendaByDate, $readerNow, $plan['covering'], $workWindow, $clock),
            // ⚠️ THE MULTI-DAY CLOCK, on exactly the terms above: null on every
            // window that is not that mode, which is what the shared grid
            // partial branches on; the bars merged in, because a column is a
            // clock and not a cell; `$agendaByDate` rather than `$byDate`, so
            // this reader's own blocks are in it; and the same working window,
            // shared by every column because there is one ruler.
            // {@see \App\Services\MultiDayAgenda}.
            'daysAgenda' => MultiDayAgenda::forWindow($calendarWindow, $agendaByDate, $readerNow, $plan['covering'], $workWindow, $clock),
            // ⚠️ THE AGENDA LIST'S ONE PROP, on schedule pages only — NOT
            // `schedule`, which is the date picker's chrome (MineScreen). The
            // merged map, so blocks are in it; non-empty days only.
            // {@see CalendarSpans::listed()}.
            ...($calendarWindow->isSchedule()
                ? ['scheduleByDate' => CalendarSpans::listed($agendaByDate, $plan['covering'], $dayKeys)]
                : []),
            // ⚠️ AND THE YEAR, on the same terms. See where it is built.
            'year' => $calendarYear,
            // ⚠️ HOW LONG THIS READER'S NEW TASKS ARE, for the composer that
            // stands on the clock — asked only on the day view, which is the
            // only mode that draws one. Every reader of this page may write:
            // it is their own board, which cannot exist without module edit
            // rights. See SpaceController for why it is rendered rather than
            // fetched the way quick add's copy of the same answer is.
            //
            // ⚠️ `$view === 'calendar'` AS WELL AS `isDay()`, for the reason
            // `$plan` above states about itself: the WINDOW is resolved for
            // every view, so a reader whose last calendar mode was the day was
            // paying for this read on the list, the board and the timeline too.
            // That condition now lives on `$compose` where it is read — one
            // read, two answers, and null off the day view either way.
            'newTaskMinutes' => $compose === null ? null : $compose['duration'],
            // ⚠️ WHETHER THIS SCREEN IS ONE THE READER'S OWN PLAN LIVES ON, and
            // it is the same condition the block chips above are merged under.
            // Two controls hang off it: the composer's [New task | Time block]
            // toggle, and the "Plan time…" row in a task chip's right-click
            // menu (`data-menu-offers`'s `plan` token). Both WRITE a block, and
            // a block is only ever DRAWN here — so offering either on a space's
            // own day calendar would be a control whose result is invisible on
            // the screen that offered it: the reload would show nothing at all
            // happening. SpaceController therefore answers false, always.
            //
            // ⚠️ AND IT IS BOTH CLOCKS — `$onAClock`, the same fact the block
            // chips above are merged under, so the two cannot drift.
            // The Agenda list draws them as rows, so the flag widens with it.
            'timeBlocks' => $onAClock || $listsBlocks,
            // ⚠️ THE CLOCK THIS READER HAS RUNNING — phase T2 of
            // dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md.
            // The day view of this page draws block chips, and T2 puts a ▶ on
            // every one of today's; the presence line above them is what carries
            // the run those controls are painted from, so without this the
            // buttons would be drawn and inert.
            //
            // ⚠️ THE SAME METHOD THE PLANNER AND THE Today CARD ASK — one shape,
            // and the elapsed figure computed on the server on every load. T1's
            // `openRunFacts()`, guarded inside the service against a young runs
            // table like every other read on these paths.
            //
            // ⚠️ ONLY WHERE THERE ARE BLOCKS TO PRESS PLAY ON, which is the flag
            // immediately above. This page is asked for a list, a board, a
            // timeline and six calendar windows; only two of those nine —
            // day and days, `$onAClock` — ever have an hour on screen for a
            // clock to belong to, and the query is bought for nothing on the
            // other six.
            //
            // ⚠️ NO CLOCK PASSED, unlike the two callers T1 wrote. Those two
            // already hold a `Carbon` they read once for a page full of
            // day-relative facts and hand down so nothing on the screen
            // disagrees with anything else; this method holds none, and
            // inventing one here to give away would be a second reading of the
            // clock for one figure. `runPayload()` takes `now()` when it is
            // given nothing, which is the same instant to the second.
            //
            // ⚠️ `$onAClock`, NOT `isDay()` ALONE — FIXED, stage 4b. This used
            // to re-derive a narrower condition than the flag immediately
            // above, so a reader with a running timer on the `days` strip
            // never saw the presence bar and could not stop or discard the
            // run from that screen: `run-presence.blade.php` renders
            // `hidden` whenever `$openRun` is null, and it was always null
            // there, silently, regardless of whether a run was actually
            // open. Matches `timeBlocks`/`newTaskMinutes`/`blockLogTime`
            // now, all four keyed off the one flag.
            'openRun' => $onAClock
                ? app(TaskTimeService::class)->openRunFacts($adminId)
                : null,
            // ⚠️ AND WHETHER THE CLOCK'S CONTROLS MAY BE DRAWN AT ALL. Four
            // buttons whose every answer is a refusal is the case this removes
            // — the same reasoning `blockLogTime` states at length below.
            //
            // ⚠️ NO FURTHER CALENDAR-MODE CHECK ON TOP OF `$onAClock` — now
            // matching `openRun` above, which used to narrow past it to the
            // day alone. This is an answer about the READER rather than a
            // query about the day, and the two partials that read it are
            // included on their own terms; narrowing it further would make a
            // variable that is false for two different reasons.
            //
            // ⚠️ AND ON EVERY PAGE IT IS NOW BELT AND BRACES, which it was
            // not always. This used to distinguish `/mine`, said to be
            // registered `module:module_tasks,edit`, from `/plan` on the
            // group's plainer gate — a distinction that never existed here,
            // since no route carries either. Both screens still state the same
            // conditions so the pair cannot drift.
            // ⚠️ THE FOCUS SCREEN'S OWN LOG-TIME BOX, ASKED HERE SO THE BLOCK
            // MENU CAN OFFER WHAT IT PROMISES. Ticking a block from the
            // right-click menu offers to log the minutes it planned — the
            // design doc's "Time entry ↔ block" — and whether that offer
            // appears at all is `Settings › Focus`'s single tick, the same
            // one `data-focus-log` carries to focus-timer.js. Read on the
            // SERVER, once per render: a per-action fetch would ask the same
            // unchanging question again on every tick.
            //
            // ⚠️ AND ONLY WHERE A BLOCK IS DRAWN, which is why it is `&&`-ed
            // with the line above rather than asked on its own: the offer
            // hangs off an act only this screen's block menu can perform, so
            // paying for the read on the list, the board and the timeline
            // would be a query for a control none of them draws.
            //
            // ⚠️ AND `canEditApp()` IS THE THIRD CONDITION, because two
            // gates disagree and a reader can be caught between them. Turning
            // the box on lives at `/tasks/account/focus`, which carries NO
            // `,edit` — it is personal, like goals and pins — while
            // `/tasks/items/{task}/time` carries one. A viewer-role admin can
            // therefore tick the preference, tick a block, type a figure and
            // meet a 403: a menu offering what it cannot do, which is
            // stateOf()'s own complaint about `window.TASKS_CAN_EDIT` said
            // again. The per-space commenter check TaskTimeService makes is
            // still the service's and still refuses in a toast; this only
            // removes the case that is refused for certain.
            //
            // ⚠️ AND IT IS BELT AND BRACES ON BOTH SCREENS, which is not what
            // this said. It claimed `/mine` was registered
            // `module:module_tasks,edit` while `/plan` sat on a plainer gate
            // and "really does draw for a viewer" — but no route here carries
            // either middleware, and there is no viewer to draw for:
            // canEditApp() is membership. The three conditions stay stated
            // in both places so the pair cannot drift.
            'blockLogTime' => $onAClock
                && $this->access()->canEditApp($adminId)
                && app(FocusTimerPreferences::class)->forAdmin($adminId)['log_time'],
            // The Arrange panel's own stored state (E, plan §4) — always
            // present, unlike `overdue` below.
            'arrange' => $arrange,
            'undated' => $tasks
                ->filter(fn (Task $task): bool => $task->due_date === null)
                // ⚠️ STATED, not left to the "everything" default, is
                // `$panelChip`'s own reasoning, carried from here: this page
                // really does offer all the sort options — it is the one that
                // spans boards — but a chip that states its facts because
                // nobody said otherwise is a chip that keeps stating them the
                // day MINE_OPTIONS loses one.
                ->map($panelChip)
                ->values(),
            // ⚠️ THE SUB-TASKS ARE IN THE WINDOW, which they were not until the
            // chart learned to draw them — see SpaceController for the
            // measurement. The window decides whether a bar exists at all, so a
            // dated sub-task beyond every top-level date was dropped from the
            // chart and listed under "no due date", which is the one thing this
            // chart promises never to say about work that HAS a date.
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
            // ⚠️ EMPTY EVERYWHERE BUT THE LIST — see where it is built. A
            // sub-task assigned to the reader is still work in its own right
            // and still gets a card of its own on the board; it is only in the
            // list, where its parent can hold it, that it moves underneath one.
            'subtasksByParent' => $subtasksByParent,
            // ⚠️ THE TREE AS IT REALLY IS, filters and all — the ONE thing that
            // must not be narrowed, because `data-subtree-height` decides
            // whether a row may be indented and the endpoint answers a wrong
            // guess with a 422. See where it is built.
            'allSubtasksByParent' => $allSubtasksByParent,
            // Which task each flat sub-task row came out of, for the chip on
            // its right. Empty on every view but the list.
            'promotedParents' => $promotedParents,
            'promotedIds' => $promotedIds,
            'repeatingIds' => $repeatingIds,
            // ⚠️ WHICH ROWS ARE STILL WAITING FOR SOMETHING, in one query for
            // the page — see SpaceController::show(). The sub-tasks are in it
            // because a branch's rows are tasks and can be blocked like any
            // other, and drawing the marker on the top level alone would read
            // as "sub-tasks are never blocked".
            'blockedIds' => app(TaskDependencyService::class)->openBlockersFor(array_merge(
                $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all(),
                collect($subtasksByParent)->flatten()
                    ->map(fn ($task): int => (int) $task->id)
                    ->all()
            )),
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
                    collect($subtasksByParent)->flatten()
                        ->map(fn ($task): int => (int) $task->id)
                        ->all()
                ))
                : [],
            // ⚠️ THE TEMPLATED FIELDS OF THE READER'S OWN BOARD, standing for
            // the same question on every board on this page. Empty until the
            // reader adds one, which is what keeps this page exactly as it was
            // for anybody who has not.
            'fields' => $canonicalFields,
            'fieldValues' => $fieldValues,
            // ⚠️ WHICH OF THOSE FIELDS COLOUR A CHOICE, and what each choice's
            // colour is. Built once for the screen above and already spent by
            // the calendar's chips; the Gantt's grid cells read the same map
            // rather than decoding each definition's JSON per cell.
            'colourMap' => $colourMap,
            // ⚠️ The list's two option-driven pickers — sections and people —
            // belong to ONE board. This page lists rows from several, so
            // list-row draws those two cells read-only for anything outside the
            // board that supplied them: a select offering another board's
            // sections is a control whose every choice the server would refuse.
            //
            // The reader's own board is private, so the only candidate is the
            // reader — which is still worth offering, because assigning
            // something to yourself is how a personal task becomes one of
            // "mine" everywhere else in the product.
            'assignable' => $this->personalAssignable($adminId),
            'pickerSpaceId' => $personalId,
            // ⚠️ NO 'tasks-wide', for the reason SpaceController states: the
            // width of the page is not the view's to choose.
            'bodyClass' => 'tasks-page',
            // ⚠️ NO `translations`: nothing reads it. `PijuT` is filled by the
            // `resources/js/lang/{locale}.js` entry the layout loads first
            // (`lang/store.js`), so the whole `js` group rode every /mine
            // answer as ~62 kB of dead weight — the settings screen dropped it
            // for the same reason (SpaceSettingsScreenTest).
        ];

        // ⚠️ BUILT ONLY WHEN ASKED FOR, AND ONLY ON THE CALENDAR — not null,
        // not [] on a list/board/timeline reader whose stored Arrange happens
        // to have Overdue ticked; the key itself is then absent entirely, the
        // same "not chosen" answer `undated` never gets to give.
        // `MineWire::calendarProps()` reads its absence off `$data` the same
        // way.
        if ($view === 'calendar' && in_array('overdue', $arrange['due'], true)) {
            $today = Carbon::instance($readerNow);

            $props['overdue'] = $tasks
                ->filter(function (Task $task) use ($today, $calendarWindow): bool {
                    $due = $task->due_date?->format('Y-m-d');

                    // Open tasks only — DueBucket's own rule, and a task that
                    // is done has nothing left to be late about.
                    return $task->completed_at === null
                        && DueBucket::for($due, $today) === DueBucket::OVERDUE
                        // ⚠️ NOT ALREADY DRAWN AS A CHIP (§7 O — "an overdue
                        // task already on screen is not listed again"). A
                        // year's grid holds no per-task chip at all
                        // (CalendarWindow::drawsDate()'s own note), so nothing
                        // there could ever duplicate; every other mode is
                        // checked against its own grid.
                        && ($calendarWindow->isYear() || !$calendarWindow->drawsDate($due));
                })
                ->map($panelChip)
                ->values();
        }

        // ⚠️ THIS BRANCH HAS NO BLADE SIDE LEFT, AND $rendersReact IS STILL
        // ASKED. It answered Inertia-or-Blade for as long as
        // `my-tasks.blade.php` existed; it is now true for every view that
        // reaches here, and false ONLY as a guard against a view admitted to
        // {@see ViewPreference::VIEWS} before a React component exists to draw
        // it — see `rendersReact()`'s own docblock, which is the whole of why
        // the allow-list survived the flag's deletion. Every key in $props
        // above is built exactly as it always was. {@see MineWire}'s own class
        // docblock is the container contract this call satisfies: `list` was
        // hoisted onto a real {@see MyTaskWindow} above, so `forView()`
        // REPORTS the page {@see MyTaskQuery::tasks()} already cut rather than
        // slicing or re-deriving anything itself.
        if ($rendersReact) {
            $payload = app(MineWire::class)->forView($view, $props, $adminId, $window);

            // ⚠️ AFTER forView() RETURNS, DELIBERATELY —
            // dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 1's second PHP
            // batch, widened in stage 3. {@see \App\Services\Mine\MineScreen}
            // ships PAGE CHROME (the masthead, the view-switch tabs, the
            // sort/group notices, the column plan, and — for the board alone
            // — its own column/lane/detail-panel sentences under
            // `boardChrome`) — every sentence through __(), every glyph a
            // full Font Awesome class, every href already built. None of it
            // may be added to {@see MineWire}'s own `PROPS_BY_VIEW`,
            // `COMMON_KEYS` or `MERGED_KEYS`: this chrome is unchanged by a
            // fetch-more, so it must never enter
            // {@see MineWire::fetchMoreOnly()}'s `only:` list — re-sending a
            // masthead on every page of a scroll would be pure payload for
            // something that cannot have changed. `+=` rather than
            // `array_merge()`: the wire's own keys win on any collision,
            // and {@see \Tests\Tasks\MineWirePropsContractTest} keeps
            // asserting `MineWire`'s own key set untouched either way.
            // The Calendar tab's last-used mode, off the calendar — the rows
            // `$calendars` already read, so no second query.
            $payload += app(MineScreen::class)->chrome($payload, $personalId, calendarMode: $calendars->resolve($adminId)['mode']);

            // ⚠️ THROUGH appScreen(), NOT Inertia::render() — AND THE
            // DIFFERENCE IS FOUR PROPS A REACT WORK SURFACE CANNOT RUN
            // WITHOUT. `resources/js/web/app/types.ts`'s `AppScreenProps` is
            // `title`, `url`, `flash`, `appShell` and `bodyClass`, and the
            // shell reads them: `useChrome(url, title, …)` publishes where the
            // page is, and `chrome/lights.ts:46` SPLITS that `url` to decide
            // what the rail lights. Rendering the payload alone sent none of
            // them, so `url` arrived `undefined` and the screen died on
            // `href.split('#')` before drawing a row — a blank page inside a
            // shell that still drew.
            //
            // ⚠️ NOTHING IN THE SUITE COULD HAVE CAUGHT IT, which is why this
            // is spelled out rather than just fixed: `tsc` typechecks what the
            // SCREEN declares and never what PHP sends, vitest renders its own
            // fixture, and `assertInertia` asserts only the keys it is handed.
            // docs/handbook/frontend/react.md says exactly this ("a prop a
            // component reads and a controller never sends is invisible… page
            // 9 shipped five"). Found by opening the page in a browser.
            //
            // ⚠️ `$props + [...]` INSIDE THE TRAIT KEEPS THE LEFT SIDE, so the
            // payload's own `bodyClass` ('tasks-page', straight off the Blade
            // array above) wins over the trait's identical default instead of
            // the two fighting over it.
            return $this->appScreen($request, 'App/Mine', __('app.my_tasks'), $payload);
        }

        // ⚠️ UNREACHABLE TODAY, AND NOT DEAD CODE. This was
        // `view('app.my-tasks', $props)` until the Blade page was deleted;
        // what is left is the honest answer to the only case that can still
        // arrive here — a view named in {@see ViewPreference::VIEWS} that
        // `rendersReact()` has not admitted, because no React component draws
        // it yet. Rendering `App/Mine` for it would be a page object no
        // browser can resolve (a 500 inside a shell that still drew); a 404
        // says the same thing and says it where a reader can read it. Adding
        // the fifth view means adding its component AND its name in
        // `rendersReact()`, in that order — which is the guard this line pays
        // for.
        abort(404);
    }

    /**
     * Whether `GET /mine` has a React component able to draw this view —
     * dev-docs/2026-09-09-pijuapp-my-tasks.md §6's gate, and the one place
     * this decision is made.
     *
     * ⚠️ IT ASKED TWO QUESTIONS AND NOW ASKS ONE. The first was
     * `config('tasks.react_mine')`, OFF by default, which kept every reader
     * on `my-tasks.blade.php` until the flip; that page is deleted, the flag
     * with it, and what survives is the half that was never about the
     * rollout. A `false` from here is no longer "answer Blade" — there is no
     * Blade — it is `mine()`'s `abort(404)`, and the reason to keep asking is
     * unchanged: a view named in {@see ViewPreference::VIEWS} with no
     * component built for it must not be answered with `App/Mine`.
     * `in_array($view, ['list', 'board'], true)` was widened once already,
     * stage 3 (§6's stage table: "seven vanilla modules... the board"),
     * because `resources/js/` now carries an `App/Mine` component that can
     * draw a board too, and again at stage 5 for `timeline`, once
     * `TimelineHost.tsx` existed to answer it. Answering a view with a
     * component that does not exist is a 500, not a degraded page, which is
     * exactly why this stays an explicit allow-list rather than
     * `in_array($view, ViewPreference::VIEWS, true)`: a stage landing before
     * the next is built must not silently widen this gate again.
     *
     * ⚠️ AND THE TWO ARE NOW THE SAME FOUR NAMES, WHICH IS NOT A REASON TO
     * COLLAPSE THEM. Every member of {@see ViewPreference::VIEWS} has a React
     * view as of stage 5, so the allow-list looks redundant and is not: a
     * FIFTH view added to `VIEWS` would light up here the instant it was
     * named, with no component built for it, and that is the 500 this list
     * has refused three times. `?view=notes`/`?view=files` never reach this
     * method at all — both branches return above `$rendersReact` in
     * `mine()`.
     *
     * ⚠️ `calendar` IS NOT A THIRD NAME ON THAT SAME LIST — it is ALL SIX OF
     * ITS WINDOWS. Stage 4a ported `year`/`month`/`week`
     * ({@see CalendarWindow::MODE_YEAR}/`MODE_MONTH`/`MODE_WEEK`); stage 4b
     * ports `day` and `days` — `agenda.js`'s own hour grid (5,056 lines, the
     * largest module in the codebase) in Blade, now matched by a React agenda
     * host. Answering `cal=day` with `App/Mine` before that host existed
     * would have been exactly the 500 the plain allow-list above already
     * guards `timeline` against; now that it exists, every calendar window
     * answers true here. This stays the one place BOTH questions are asked
     * together: which VIEW, and, only for calendar, which WINDOW — and the
     * six names below stay spelled out rather than collapsed into
     * `CalendarWindow::MODES` itself, so a SEVENTH mode, whenever one is added,
     * has to be listed here on purpose rather than lighting up the moment
     * `CalendarWindow` learns its name, with no component built for it yet.
     *
     * ⚠️ `$calendarMode` IS OPTIONAL BECAUSE THE CALLER ASKS TWICE, on
     * purpose. `CalendarWindow::from()` (`CalendarWindow.php:161`) is not
     * called until well after `$view` resolves — but `$window` (this page's
     * own {@see \App\Services\MyTaskWindow}, built immediately once `$view`
     * is known so it can bound the very next query) must already be `null`
     * for EVERY calendar mode, whatever this method is about to answer:
     * calendar is never handed one ({@see \App\Services\MineWire}'s own
     * docblock, "NO CURSOR, EVER — NEITHER VIEW IS EVER HANDED A
     * MyTaskWindow" — a month/week/year arm buckets the reader's WHOLE
     * own+assigned set into `byDate`/`spanRows`/`spanChips`, and a page-sized
     * `LIMIT` taken in the READER'S SORT ORDER before that bucketing runs
     * would silently drop whatever fell outside the first page of it).
     * Calling this method with no mode therefore already answers that
     * earlier question correctly — `false` for calendar until proven
     * otherwise — and `mine()` calls it a SECOND time, once
     * {@see CalendarWindow::from()} has run, to decide the real Inertia/Blade
     * fork with the mode it needed all along. See both call sites.
     *
     * @param string $view One of {@see ViewPreference::VIEWS} — this
     *        method's own caller resolves it before calling in.
     * @param string|null $calendarMode One of {@see CalendarWindow::MODES},
     *        once known. Omitting it is only ever correct for a caller that
     *        genuinely cannot answer yet (`$view !== 'calendar'` makes the
     *        argument irrelevant either way) — never a shortcut taken because
     *        resolving it looked like more work.
     * @return bool
     */
    private function rendersReact(string $view, ?string $calendarMode = null): bool
    {
        // ⚠️ `timeline` JOINS THE LIST AT STAGE 5, and the rule this
        // allow-list exists to enforce is the reason it could not join
        // earlier: `TimelineHost.tsx` has to EXIST before a name is written
        // here, because answering a view with a component that does not is a
        // 500 and not a degraded page. It does now.
        if (in_array($view, ['list', 'board', 'timeline', 'matrix'], true)) {
            return true;
        }

        if ($view === 'calendar') {
            // ⚠️ ALL SIX MODES, NOW — stage 4b gave `day`/`days` their own
            // React agenda host, and the Agenda list (`schedule`) is a body arm of
            // CalendarHost, so every `CalendarWindow` mode answers true here. Still never widen this to
            // `in_array($calendarMode, CalendarWindow::MODES, true)`: spell
            // the modes out explicitly so a SEVENTH one, whenever it is added,
            // has to be listed here on purpose rather than lighting up the
            // moment `CalendarWindow` learns its name, with no component
            // built for it yet.
            return in_array($calendarMode, [
                CalendarWindow::MODE_YEAR,
                CalendarWindow::MODE_MONTH,
                CalendarWindow::MODE_WEEK,
                CalendarWindow::MODE_DAY,
                CalendarWindow::MODE_DAYS,
                CalendarWindow::MODE_SCHEDULE,
            ], true);
        }

        return false;
    }

    /**
     * Every task under the ones on this page, at any depth.
     *
     * ⚠️ MyTaskQuery ANSWERS WITH ROOTS, NOT TREES. The reader's own board is
     * fetched `whereNull('parent_task_id')` — a sub-task of theirs shown as a
     * card beside its parent would be the same work counted twice — so until
     * this walk, a personal task's children existed and no screen in the product
     * could show them. The list can: it folds them away behind a caret.
     *
     * ⚠️ ONE QUERY PER LEVEL, bounded by TaskTree::MAX_DEPTH, and scoped
     * through visibleTo() like every other read here: a child is in its
     * parent's space, but the page's parents come from several.
     *
     * @param \Illuminate\Support\Collection<int, Task> $tasks The rows on the page.
     * @param int $adminId
     * @param int $personalSpaceId The board this page arranges.
     * @return \Illuminate\Support\Collection<int, Task>
     */
    private function descendantsOf(
        \Illuminate\Support\Collection $tasks,
        int $adminId,
        int|array $personalSpaceId
    ): \Illuminate\Support\Collection {
        $frontier = $tasks->pluck('id')->map(fn ($id): int => (int) $id)->all();
        $found = collect();
        $seen = [];
        $depth = 0;

        while ($frontier !== [] && $depth < TaskTree::MAX_DEPTH) {
            // access-checked: visibleTo() scopes it, exactly as the page's own
            // query is scoped.
            // ⚠️ ORDERED HERE, NOT THROUGH RankOrder::by(). This used to wrap
            // the query in `RankOrder::of()->by(..., 'space_links')` with no
            // rank column — a signature that changed under it, so every open
            // of the list was an ArgumentCountError (500) the moment a task on
            // it had a sub-task. The two ORDER BY clauses below are the whole
            // order, and they were always applied before by() was asked.
            $children = Task::visibleTo($adminId)
                    // ⚠️ THE SAME BOARD THE PAGE ARRANGES, for the same reason
                    // the page's own query names it: a branch under a card on
                    // the reader's own board is ordered by that board's
                    // arrangement, and a branch under somebody else's card has
                    // no place here at all and settles on its id.
                    ->withPlaceOn($personalSpaceId)
                    ->whereIn('parent_task_id', $frontier)
                    // ⚠️ `labels` TOO: the list draws them in a column and a
                    // sub-task carries them like any task, so without this each
                    // nested row costs a query of its own.
                    //
                    // ⚠️ SAME RELATIONS AS {@see MyTaskQuery::renderRelations()},
                    // including listed `spaces` so the Task visibility column
                    // on a nested row does not say "Only me" about a child that
                    // is also on a shared board. Measured before `spaces`: six
                    // sub-tasks, twelve queries.
                    ->with(MyTaskQuery::renderRelations())
                    ->withCount(['links as board_count'])
                    // ⚠️ NULLS LAST — see MyTaskQuery, which orders the rows
                    // these hang under by the same four terms, in the same
                    // order, for the same reasons: the `IS NULL` partition
                    // first, because a null POSITION means "not on this board"
                    // and has to sort last where a null RANK means "not
                    // backfilled yet" and sorts first; then the rank; then the
                    // position as its tie-break; then the id.
                    ->orderByRaw('link_rank ASC NULLS LAST')
                    ->orderBy('tasks.id')
                    ->get();

            $frontier = [];

            foreach ($children as $child) {
                $id = (int) $child->id;

                // ⚠️ The cycle guard every walk in this product carries. Depth is
                // capped on write, but a ring can still exist in data.
                if (isset($seen[$id])) {
                    continue;
                }

                $seen[$id] = true;
                $found->push($child);
                $frontier[] = $id;
            }

            $depth++;
        }

        return $found;
    }

    /**
     * The only person who can hold a task on the reader's own board: them.
     *
     * ⚠️ Not TaskAccessService::adminsWhoCanView(), which answers with
     * everybody who can read the board — on a personal board that is one
     * person, but asking it here would still cost a query per name to say so.
     *
     * @param int $adminId
     * @return array<int, array{id: int, name: string}>
     */
    private function personalAssignable(int $adminId): array
    {
        // ⚠️ THE PHOTO COLUMN GUARD LIVES IN HostDirectory NOW, and it still
        // matters for the reason this block used to state: asking for a column
        // that is not there is a SQL error rather than a missing face, and this
        // method is on the path of the whole My tasks page.
        $admin = app(HostDirectory::class)->user($adminId);

        if ($admin === null) {
            return [];
        }

        return [[
            'id' => $admin['id'],
            'name' => $admin['name'],
            // ⚠️ THE SAME TWO KEYS THE BOARD'S OWN LIST CARRIES — see
            // SpaceController::assignableAdmins(). The picker reads them off
            // whatever it is given, and a list short of either draws this one
            // person differently from every other on the page.
            'initials' => \App\Services\PersonInitials::of($admin['name']),
            // The contract already built this with urlFor(), never route(): the
            // address is keyed by the admin and held for a week, so the stored
            // name's random half has to ride along or a replaced photo never
            // reaches anybody.
            'avatar' => $admin['avatar_url'],
        ]];
    }

    /**
     * Tasks grouped by the section they sit in.
     *
     * @param \Illuminate\Support\Collection<int, Task> $tasks
     * @return array<int, array<int, Task>>
     */
    private function bySection($tasks): array
    {
        return TaskGrouping::bySection($tasks);
    }

    /**
     * Which of the spaces on this page the reader may write in.
     *
     * ⚠️ ONE ANSWER PER SPACE, not per task. TaskAccessService caches per
     * space, and My tasks is one person's work across a handful of them — a
     * question per row would be a question per row.
     *
     * ⚠️ EVERY PERSONAL BOARD, NOT THE ACTIVE WORKSPACE'S ONE. This page is one
     * list across every workspace the reader belongs to, so `$own` is drawn
     * from `$personalIds` — and a board left out of this list is a row whose
     * `data-can-edit` is 0, which took Duplicate, Convert, Priority, Plan
     * time…, Add to space and Delete off the menu of the reader's OWN work in
     * every workspace but the default one.
     *
     * ⚠️ AND THE PERSONAL BOARDS ARE ASKED LIKE ANY OTHER, rather than trusted
     * by construction. They answer yes — `personalFor()` writes an `owner` row
     * in `space_members` beside every board it makes, and nothing else in the
     * product writes a `personal_user_id` — so the trusted branch bought one
     * saved lookup (cached per space anyway) in exchange for a second rule in
     * a method whose whole job is one. `SearchController` answers the same
     * question over the same shape of page with exactly this loop.
     *
     * @param \Illuminate\Support\Collection<int, Task> $assigned
     * @param array<int, int> $personalIds Every personal board this reader has,
     *        one per workspace. {@see TaskSpaceService::personalSpaceIds()}.
     * @return array<int, int>
     */
    private function editableSpaces($assigned, array $personalIds): array
    {
        // ⚠️ DISTINCT, and the two sources really can overlap: a sub-task kept
        // off its board (`is_listed = false`) is not in `$own`, so a task on
        // the reader's OWN board reaches this list through `$assigned`.
        $spaceIds = collect($personalIds)
            ->merge($assigned->pluck('space_id'))
            ->map(fn ($spaceId): int => (int) $spaceId)
            ->unique();

        return $spaceIds
            ->filter(fn (int $spaceId): bool => $this->access()->canEdit($spaceId, $this->adminId()))
            ->values()
            ->all();
    }

    /**
     * Calendar chips for this page, in one flat list.
     *
     * ⚠️ NOT BUCKETED HERE ANY MORE. A task with a start date is drawn as a
     * BAR across the days it runs, so which day a chip belongs to is no longer
     * one date — {@see CalendarSpans::plan()} decides it against the window.
     *
     * ⚠️ EVERY CHIP NAMES ITS BOARD, the reader's own included. This used to
     * skip the personal space on the grounds that the page heading already said
     * whose it was — but a grid where some chips carry a board and some carry
     * none reads as "these came from somewhere, those came from nowhere", and
     * the reader has to learn the rule before they can trust either. The board
     * cards on this same page follow the same rule.
     *
     * @param \Illuminate\Support\Collection<int, Task> $tasks
     * @param int $adminId Who is reading — their own board is described rather
     *        than named. {@see Space::contextLabel()}.
     * @param array<int, bool> $repeatingIds Which of them repeat.
     * @param array<int, int> $editableSpaceIds Which boards this reader may
     *        write in. ⚠️ EVERY CHIP CARRIES ITS OWN ANSWER HERE, because this
     *        page declares no page-wide one — a chip that said nothing fell
     *        back to an undefined flag, which is "no", and nothing on this
     *        calendar could be dragged to another day.
     * @return array<string, array<int, array<string, mixed>>>
     */
    private function calendarChips(
        $tasks,
        int $adminId,
        array $repeatingIds = [],
        array $editableSpaceIds = [],
        array $colourMap = [],
        array $fieldValues = [],
        ?array $offered = null
    ): array {
        $chips = [];

        foreach ($tasks as $task) {
            if ($task->due_date === null) {
                continue;
            }

            $chips[] = CalendarChip::fromTask(
                $task,
                $task->shownSpace($this->access()->visibleSpaceIds($adminId))
                    ?->contextLabel($adminId, $this->access()->visibleSpaceIds($adminId)),
                !empty($repeatingIds[$task->id]),
                in_array((int) $task->space_id, $editableSpaceIds, true),
                $offered ?? TaskSort::MINE_OPTIONS,
                // ⚠️ THE ANSWERS ARE ALREADY FOLDED ONTO THE READER'S OWN
                // FIELD IDS — see valuesAcrossSpaces() — so a chip off somebody
                // else's board wears the Status the reader's own palette gives
                // it, and one they have no choice for wears none.
                TaskFieldService::colouredAnswers($colourMap, $fieldValues[(int) $task->id] ?? []),
                // The raw answers, which is what the browser re-sorts on. The
                // coloured subset above is what the chip DRAWS.
                $fieldValues[(int) $task->id] ?? []
            );
        }

        return $chips;
    }

    /**
     * The window's days as the keys a calendar is bucketed by.
     *
     * @param CalendarWindow $calendar
     * @return array<int, string>
     */
    private static function dayKeys(CalendarWindow $calendar): array
    {
        return array_map(
            static fn ($day): string => $day->format('Y-m-d'),
            $calendar->days()
        );
    }

}
