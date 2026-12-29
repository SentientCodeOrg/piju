<?php

/**
 * Planner Controller
 *
 * Where a reader decides when they will do the work, rather than when it is
 * due. Phase 5 of dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md,
 * "Surfaces → 3. /tasks/plan".
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostClock;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ReadsPlannerFacts;
use App\Http\Controllers\Concerns\NarrowsToWorkspace;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Task;
use App\Services\Ai\AiSettings;
use App\Services\CalendarChip;
use App\Services\CalendarWindow;
use App\Services\DayAgenda;
use App\Services\FocusTimerPreferences;
use App\Services\GoogleEventChip;
use App\Services\Mine\TaskWireRow;
use App\Services\PlannerBacklog;
use App\Services\PlannerWeek;
use App\Services\SubscribedEventChip;
use App\Services\TaskDayCloseService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeService;
use App\Services\HomeScreen;
use App\Services\TaskWeekCloseService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Inertia\Response as InertiaResponse;

class PlannerController extends Controller
{
    /**
     * How many all-day chips `/plan` draws before it offers the rest behind a
     * toggle.
     *
     * ⚠️ TWO IS WHAT FITS WITHOUT THE BAND BECOMING THE PAGE. The band is
     * sticky and sits above a clock that is this screen's whole subject, and a
     * reader subscribed to a holidays calendar can have six all-day rows on
     * one day. My Tasks has no cap at all and no constant to read.
     */
    private const BAND_CAP = 2;

    use ResolvesTaskAccess;
    use NarrowsToWorkspace;
    use RendersAppScreen;
    // ⚠️ BRINGS ReadsCalendarFeeds WITH IT — the planner's facts are assembled
    // out of the same three feeds that trait reads. Shared with
    // {@see TaskAiController::planDay()}, which describes this same day to a
    // model; see the concern's own docblock for why there is only one copy.
    use ReadsPlannerFacts;

    /**
     * The day, planned.
     *
     * GET /tasks/plan?day=YYYY-MM-DD
     *
     * ⚠️ A READ, AND SO NO `,edit` ON THE ROUTE. Everything this page WRITES
     * goes through `/tasks/blocks`, which carries no edit gate either and for
     * the reason stated there: a block is personal, every read and write of
     * the table is `WHERE user_id = ?`, and a viewer-role admin plans their
     * own reading exactly as an editor does. Gating the page would leave the
     * one person who cannot change anybody's deadlines as the one person who
     * cannot decide their own hours.
     *
     * ⚠️ AND A GET THAT DOES NOT WRITE, unlike `/tasks/mine`. That route and
     * `/tasks/mine/settings` take the product's documented exemption for a GET
     * that creates the personal board, and both say in as many words that a
     * third should not — so this looks the board up (`personalIdFor()`) and
     * accepts 0 for a reader who has none, exactly as `/tasks/focus` does.
     * A reader with no personal board still has work assigned to them, which
     * is the half of {@see MyTaskQuery} that does not need one.
     *
     * ⚠️ THE WINDOW IS ALWAYS THE DAY, and `?day=` is parsed by
     * {@see CalendarWindow::from()} rather than by hand — the round-trip rule,
     * so `?day=2026-02-30` lands on today rather than on 2 March and never on
     * a 500. There is no mode to choose here: a planner is a clock, and a
     * month grid would be the calendar the reader already has.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function show(Request $request): InertiaResponse
    {
        $adminId = $this->adminId();
        // ⚠️ `?workspace=` NARROWS THE PLATE — see NarrowsToWorkspace. Built under
        // the lens, cleared in a finally; the stepper and the week pills carry
        // the choice, and planner.js sends it with /plan/head and /plan/slot.
        $lens = $this->workspaceLens($request);

        return $this->underLens($lens['lens'], function () use ($request, $adminId, $lens): InertiaResponse {

        // ⚠️ THE READER'S CLOCK, NOT THE SERVER'S — AGENTS.md's rule, and the
        // whole page hangs off this one line: the plate, the head figures, the
        // close nudge, the open run and the agenda all take `$now` from here,
        // so answering it from the process clock put every one of them on the
        // instance's zone. `Carbon::instance()` because the callers below type
        // `Carbon $now` and two of them `->copy()`; HostClock deals in
        // CarbonImmutable, which is the same instant in the same zone.
        $now = Carbon::instance(app(HostClock::class)->nowFor($adminId));
        $today = $now->format('Y-m-d');

        // ⚠️ RESOLVED BEFORE THE WINDOW, AND HANDED TO IT. `CalendarWindow`
        // defaults `?day=` to "today", and its "today" was the PROCESS clock's
        // while everything below reads this one — so on a plain /plan with no
        // `?day=`, a reader whose date differs from UTC got `$shown` naming one
        // day and `$today` naming another. `$shown === $today` then answered
        // false: the close nudge never fired, the day was classified as past,
        // and the suggested-slot floor dropped to midnight instead of to the
        // current minute, offering hours already gone.
        $calendar = CalendarWindow::from(
            CalendarWindow::MODE_DAY,
            null,
            null,
            $request->query('day'),
            null,
            null,
            $now
        );

        $shown = $calendar->anchor->format('Y-m-d');

        // ------------------------------------------------------- the backlog

        // ⚠️ THE PLATE, THE PILES AND THE HORIZON ARE THE CONCERN'S — shared
        // with the auto-plan surface, which reasons about the same backlog.
        // {@see ReadsPlannerFacts::plannerPlate()} carries all three arguments.
        $plateFacts = $this->plannerPlate($adminId, $shown, $today, $now);
        $personalId = $plateFacts['personalSpaceId'];
        $plate = $plateFacts['plate'];
        $backlog = $plateFacts['backlog'];

        // ⚠️ THE PLAN THAT STILL STANDS, NOT EVERY BLOCK THERE EVER WAS. See
        // {@see \App\Services\TaskTimeBlockService::planFromDayFor()} for
        // the measurement: hours set aside on a day that has come and gone were
        // dimming a late task and sinking it to the foot of its pile, on a
        // screen whose clock was empty.
        $planFacts = $this->standingPlanFacts($adminId, $backlog, $shown);
        $planned = $this->standingPlanMinutes($planFacts);
        // ⚠️ READ ONCE AND SPENT TWICE — the rows draw it and the search
        // haystack is folded out of it. {@see planFind()}.
        $spaceLabels = $this->spaceLabels($backlog, $adminId);

        // ---------------------------------------------------- the day canvas

        $dayFacts = $this->plannerDay($adminId, $shown);
        $blockChips = $dayFacts['blocks'];
        $dayEvents = $dayFacts['meetings'];
        $compose = $dayFacts['compose'];
        $window = $dayFacts['window'];

        // ⚠️ `DayAgenda::forWindow()`, THE SAME ENTRY POINT My Tasks USES, so
        // the fold rule, the lane clustering and "is this day today" are one
        // answer rather than two. No `$covering` bars: work that lasts more
        // than a day is a deadline spanning days, and this page's canvas is
        // one clock — the all-day band it would land in says nothing a
        // planner acts on.
        $agenda = DayAgenda::forWindow(
            $calendar,
            [$shown => array_merge($this->dayChips($plate, $adminId, $shown), $dayEvents, $blockChips)],
            $now,
            [],
            $window
        );

        // ------------------------------------------------ the week and the top

        $head = $this->headFigures($adminId, $shown, $today, $now, $window, $blockChips, $dayEvents);
        $week = $head['week'];

        // ⚠️ SERIALISED FOR THE WIRE, SEPARATELY FROM THE MODEL BACKLOG ABOVE.
        // Every other reader in this method — spaceLabels(), planFind(),
        // standingPlanFacts(), dayChips(), weekBookend() — still walks
        // `$backlog`'s own Task models; this is the one place the same four
        // piles are turned into what actually crosses the wire, through
        // {@see TaskWireRow}, the row DTO `/mine` already ships — reused
        // rather than a second task-row DTO invented for this page. Same
        // arrays, same MyTaskQuery order, mapped in place: no re-sort here,
        // because the settling sort (a planned row sinks to the foot of its
        // pile) is view behaviour that also happens live off a drop, so the
        // React backlog computes it client-side off `plannedMinutes` and
        // `planEstimates` below, exactly as planner.js already does.
        $editableSpaceIds = $this->editableBacklogSpaces($backlog, $adminId);
        $readerToday = $now->copy()->startOfDay();

        $wireBacklog = [];
        // ⚠️ MyTaskQuery's OWN POSITION, before any client-side settle sort —
        // plan.blade.php's own `$planOrder`, stamped per pile before its
        // `usort()` ran. Index within the pile this row is IN, not a global
        // rank: a client re-derives "back up to where a reload would put it"
        // per pile, exactly as the sort itself is per pile.
        $planOrder = [];

        foreach (PlannerBacklog::GROUPS as $group) {
            $rows = $backlog[$group] ?? [];

            foreach ($rows as $index => $task) {
                $planOrder[(int) $task->id] = $index;
            }

            $wireBacklog[$group] = array_map(
                fn (Task $task): array => TaskWireRow::fromTask(
                    $task,
                    in_array((int) $task->space_id, $editableSpaceIds, true),
                    $adminId,
                    null,
                    $readerToday
                )->toArray(),
                $rows
            );
        }

        $bookend = $this->weekBookend($adminId, $shown, $today, $now, $window);

        return $this->appScreen($request, 'App/Plan', __('app.plan_title'), [
            // ⚠️ NO RAW `calendar`/`day` OBJECT ON THE WIRE. Blade read
            // `$calendar->anchor` and `$calendar->label()` for the stepper;
            // `shownDay` below already carries the plain `Y-m-d` a React
            // stepper can do its own prev/next arithmetic against, and
            // `dayLabel` is the one SENTENCE in that pair — CalendarWindow::
            // label() is locale-formatted — so it is resolved here rather
            // than reimplemented in the browser, per AGENTS.md's rule that a
            // sentence the screen cannot change before the server speaks
            // again is a prop, not a client computation.
            'dayLabel' => $calendar->label(),
            'shownDay' => $shown,
            'isToday' => $shown === $today,
            // ⚠️ THE HEAD'S QUIET DOT — phase S3 of
            // dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md.
            // Three facts, all three the server's, resolved once here so the
            // blade draws a class and decides nothing. See closeNudge().
            'closeNudge' => $this->closeNudge($adminId, $shown, $today, $now, $window),
            // ⚠️ THE CLOCK THIS READER HAS RUNNING, ON WHATEVER DAY THEY ARE
            // LOOKING AT — phase T1 of
            // dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md.
            // Null when there is none, which is nearly always, and one query
            // when there is. Not narrowed to today: one admin has at most one
            // run, and hiding it on Thursday's page would leave somebody
            // hunting for a timer they know they started — the argument the
            // drawer already makes for carrying it on every task.
            //
            // ⚠️ THE SAME SHAPE `/tasks/plan/head` PUBLISHES, off the same
            // method, so a page and the endpoint that refreshes its head can
            // never describe one clock two ways.
            'openRun' => app(TaskTimeService::class)->openRunFacts($adminId, $now),
            // ⚠️ AND WHETHER THE CLOCK'S CONTROLS MAY BE DRAWN AT ALL. This
            // asks canEditApp(), which in this product answers "an active
            // member of this workspace" — Directory::editorIds() returns
            // viewerIds() — so it is false for somebody signed in who belongs
            // to no workspace, and true for everybody else. It is NOT the
            // `'canEdit' => true` above, which is this page's composer.
            //
            // ⚠️ IT USED TO SAY THE THREE TIMER ROUTES CARRIED
            // `module:module_tasks,edit`. None of them carries any module
            // middleware; that alias is not registered. What refuses a press is
            // the service, per space.
            //
            // ⚠️ A PAGE FACT RATHER THAN THE RUN'S, because the presence line is
            // drawn on every day and the cluster on every one of today's blocks
            // — both of them on the overwhelming majority of loads where
            // `openRun` is null and there is no payload to read a flag off.
            // Same answer as the `can_stop` that rides the payload for the
            // evening's drawer, asked once here.
            // ⚠️ NO `runCanPress` HERE ANY MORE. It was
            // `canEditApp($adminId)` handed to the canvas as a page fact,
            // and here that is MEMBERSHIP -- true for everyone who can load
            // this screen, so it gated nothing and a space viewer was offered
            // a ▶, a stop and a discard the service refuses. The ▶ is now the
            // chip's own `block_task_do`, and the two verbs on the presence
            // line come off the run's payload. Both are per-task answers this
            // page already computes.
            'agenda' => $agenda,
            // ⚠️ THE ALL-DAY BAND'S THREE PLANNER-ONLY DECISIONS, MOVED HERE
            // FROM THE VIEW. `agenda.blade.php`'s `$planner` flag gated three
            // separate things (`:88-100`, `:118-125`, `:132-134`), and the
            // flag was dropped from this controller as "Blade-only" when the
            // page crossed. They are the server's decisions about data, so
            // they are answered once here rather than reimplemented in
            // TypeScript on a screen no PHP test can reach:
            //
            // 1. FILTERED TO CALENDAR EVENTS. A planner asks "when will I do
            //    it", and a task due today with no time already has a pile two
            //    columns left to sit in; a day-long MEETING is somebody else's
            //    claim on hours this reader is about to spend, and this band is
            //    the only place that claim is drawn. Filtered on the chip's own
            //    `type` — the two TYPE constants, never a list of task types to
            //    keep in step with `Task::TYPES`.
            // 2. ORDERED BEFORE IT IS CUT. Which chips survive the cap would
            //    otherwise be decided by the order the feeds happened to merge
            //    in, which is not a rule anybody stated and moves when a feed
            //    is added. `start_time` is inert while every chip here is
            //    all-day and is first so the order stays right if the band ever
            //    holds something timed; `title` is what actually orders it; the
            //    `id` breaks a tie between two meetings with the same name so
            //    the answer is total rather than merely stable.
            // 3. CAPPED AT TWO, the rest behind a toggle. The band is sticky
            //    and sits above a clock that is the page's whole subject; six
            //    all-day rows from a holidays calendar push the hours being
            //    planned off the screen.
            //
            // ⚠️ `agenda.allDay` ABOVE IS LEFT EXACTLY AS IT IS. It is
            // `DayAgenda::forWindow()`'s shared shape and My Tasks reads the
            // same key — it draws every row it has, in feed order, with no cap
            // and no toggle, and sorting or cutting there would be a change to
            // a screen with no problem to fix.
            //
            // ⚠️ AND BOTH LABELS TRAVEL WITH IT, because the toggle swaps
            // between them without asking the server again — the `js` group
            // cannot carry them (`plan_allday_more`/`_less` are top-level keys,
            // en:2857-2858, and the group starts at en:3984) and the count is a
            // fact this method already has.
            'band' => $this->allDayBand($agenda['allDay'] ?? []),
            // ⚠️ THE HOUR GRID'S OWN WORDS, AND THIS MAP IS A TWIN THAT MUST
            // NOT DRIFT. `MineScreen::calendarChrome()` builds the identical
            // ten for `/mine?view=calendar` (`MineScreen.php:2381-2392`), and
            // this page's clock is composed FROM that screen's components —
            // `MineAgendaGrid`/`Band`/`Block`/`Fold` take these as props, so
            // `/plan` has to hand them the same shape or reimplement the grid.
            //
            // ⚠️ AND `MineScreen`'s OWN COMMENT ALREADY EXPECTED THIS FILE. It
            // records that `plan_allday_less`, `plan_day_empty` and
            // `plan_day_empty_ai` are "deliberately absent: /plan's own work,
            // not this screen's" — which is exactly right, and all three are
            // answered here rather than there: the first two in `band`
            // (`moreLabel`/`lessLabel`) and the third in `dayEmptyText`.
            //
            // ⚠️ EVERY ONE OF THESE IS ROOT-GROUP ONLY — the same sweep
            // `MineScreen` records making. `PijuT` would render the key.
            'agendaWords' => [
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
            // ⚠️ TRUE, AND IT IS NOT "THIS READER MAY EDIT TASKS". On this
            // page the flag gates exactly one thing the partial still draws
            // for it — the empty-hour composer — and that composer's two
            // modes each refuse themselves honestly: a bare BLOCK needs no
            // writable board at all (it is the reader's own row in their own
            // table), and the TASK half asks `TasksCalendarCreate.targetUrl()`
            // and says "you cannot add tasks to any space yet" with the title
            // still in the box. The all-day `+` — the one affordance here that
            // could not refuse itself gracefully — is taken away by
            // `$planner` instead. Whether a TASK CHIP may be dragged is a
            // per-chip answer and is `false` on every one of them: see
            // dayChips().
            'canEdit' => true,
            // ⚠️ THE SAME FACT `/tasks/mine` DECLARES on its day view: this
            // screen draws the reader's own plan, so the composer may make a
            // block on it and the right-click menu may offer "Plan time…".
            'timeBlocks' => true,
            // ⚠️ AND THE OTHER HALF OF THE SAME BRIDGE, on the same terms as
            // `/tasks/mine` states them: whether ticking a block from its
            // right-click menu offers to log the minutes it planned is
            // `Settings › Focus`'s single tick — the box `data-focus-log`
            // already carries to focus-timer.js — asked on the server once
            // per render rather than fetched per act. This page draws blocks
            // by construction, so there is no view test to `&&` it with.
            //
            // ⚠️ BUT `canEditApp()` STILL IS ONE, and it is NOT the
            // `'canEdit' => true` two lines up: that flag gates this page's
            // composer and says nothing about the module grant. Turning the
            // log-time box on carries no `,edit` and
            // `/tasks/items/{task}/time` does, so without this a viewer-role
            // admin would be offered a write refused for certain. See
            // MyTasksController, where the same three conditions are stated
            // at length.
            'blockLogTime' => $this->access()->canEditApp($adminId)
                && app(FocusTimerPreferences::class)->forAdmin($adminId)['log_time'],
            // ⚠️ NO `planner` FLAG ON THE WIRE. It used to gate `data-planner`
            // on the shared `app.partials.agenda` canvas so planner.js knew
            // which behaviour to bind on a template several pages included —
            // `App/Plan` is its own component now, never `App/Mine`'s, so
            // which page this is is no longer a fact the screen needs telling.
            // ⚠️ WHETHER "Plan my day for me" IS DRAWN AT ALL — phase B2. The
            // same `AiSettings::forModule('tasks')->isUsable()` the drawer's
            // two "Break into steps" buttons ride, and `isUsable()` rather than
            // the enable flag alone for the reason the layout states beside
            // `window.TASKS_AI_STEPS`: an instance that switched the surface on
            // and never pasted a key would otherwise draw a button whose every
            // press is a 403.
            //
            // ⚠️ AND NO `canEdit` HALF, WHICH IS WHERE THIS PARTS COMPANY WITH
            // THE DRAWER'S PAIR. Those write sub-tasks on somebody's board and
            // are correctly hidden from a viewer-role admin; this proposes the
            // reader's OWN hours, `POST /tasks/plan/suggest` carries no `,edit`
            // and neither does `/tasks/blocks` — so gating it would leave the
            // one person who cannot move anybody's deadlines as the one person
            // who cannot be helped to decide their own. The same argument
            // {@see show()} makes about the page itself.
            //
            // ⚠️ READ HERE RATHER THAN OFF `window.TASKS_AI_STEPS`, which the
            // product's layout already publishes on every page. That global is
            // read at RENDER time by a panel the drawer builds in JavaScript;
            // this button is Blade's, and a control drawn first and hidden by a
            // script is one that flashes on a slow load and stays on a page
            // whose JavaScript never ran.
            'aiUsable' => $aiUsable = AiSettings::forModule('tasks')->isUsable(),
            // ⚠️ THE EMPTY-CLOCK SENTENCE, RESOLVED HERE — batch 13a-fix,
            // closing the gap 13a's own docblock flagged rather than fixed.
            // AGENTS.md's rule: a screen whose sentence cannot change before
            // the server speaks again gets it from the controller via
            // `__()`, never the `js` group. `plan_day_empty` is ALWAYS the
            // base sentence on an empty day; `plan_day_empty_ai` is a SECOND
            // sentence appended (never a replacement) when "Plan my day for
            // me" is usable — the same two-sentence shape
            // plan.blade.php's Blade era drew.
            //
            // ⚠️ NULL, NOT A STRING, WHEN THE DAY HAS ANYTHING ON IT — the
            // same "absent means nothing to say" contract
            // {@see \App\Services\Mine\TaskWireRow} and this method's own
            // `planEstimates`/`plannedMinutes` already keep, and the exact
            // shape the shared `emptyLabel` prop on the day-clock's band
            // component already expects (drawn only where the prop is set
            // AND the column has no chips). Read off `$agenda` rather than
            // re-derived: DayAgenda::from() is the one place that already
            // decided whether this day is empty.
            'dayEmptyText' => $agenda['allDay'] === [] && $agenda['timed'] === []
                ? __('app.plan_day_empty') . ($aiUsable ? ' ' . __('app.plan_day_empty_ai') : '')
                : null,
            'newTaskMinutes' => $compose['duration'],
            // ⚠️ THE FOUR PILES, EVERY KEY PRESENT — {@see PlannerBacklog::GROUPS}
            // — EACH ROW A {@see TaskWireRow}, not the Task models `$backlog`
            // still holds for every other reader in this method. See the note
            // where `$wireBacklog` is built, just above this return.
            'backlog' => $wireBacklog,
            // ⚠️ RESOLVED HERE, NOT IN THE VIEW. `contextLabel()` needs the
            // reader's id to know whether to NAME a board or to describe it as
            // the reader's own, and a template reaching for the session to
            // answer that is a policy decision somewhere no controller test can
            // reach — the rule this product's own code has complained about
            // before. {@see MyTasksController::mine()}, which hoists the same
            // question per chip for the same reason.
            'spaceLabels' => $spaceLabels,
            // ⚠️ WHAT THE BACKLOG'S SEARCH BOX MATCHES ON, COMPOSED HERE. It was
            // composed in the template, which is the decision `spaceLabels`
            // above is hoisted out of the view to avoid — which fields are
            // searchable, and how they are folded, is policy, and in markup it
            // is policy no controller test can reach and that nothing keeps in
            // step with the browser's own folding.
            'planFind' => $this->planFind($backlog, $spaceLabels),
            'plannedMinutes' => $planned,
            // ⚠️ NOT ON {@see TaskWireRow} — it carries no `durationMinutes`/
            // estimate field at all (it is `/mine`'s row DTO, and no `/mine`
            // view draws an estimate), so the backlog's own sliver and "of
            // 55m planned" sentence would have nothing to divide against.
            // Keyed like `plannedMinutes` beside it, one entry per backlog
            // row, 0 where nobody has estimated. If `TaskWireRow` gains this
            // field later this map can fold into the row and disappear; until
            // then it is the one place this page's estimate leaves the
            // server — $estimate at plan.blade.php:933.
            'planEstimates' => $this->planEstimates($backlog),
            // ⚠️ MyTaskQuery's OWN POSITION WITHIN ITS PILE, one map for all
            // four — plan.blade.php's own `$planOrder`, built at :997-1003
            // BEFORE that template's `usort()` sinks a settled row to the
            // foot. `planEstimates` + `plannedMinutes` are what the React
            // backlog re-derives the settle sort FROM; this is what it puts a
            // resorted row BACK TO once a resize (or an un-plan) un-crosses
            // the threshold — "where a reload would put it", per pile.
            'planOrder' => $planOrder,
            // ⚠️ THE SORT'S OWN ANSWER, PRE-COMPUTED — plan.blade.php's
            // `$isFullyPlanned($task)` (:101-106), asked once per row here
            // rather than re-derived from `planEstimates`/`plannedMinutes` in
            // three different places (the sort, the row's dimmed class, and
            // whatever a later batch adds). Omitted where false, the same
            // fail-closed-by-omission shape {@see TaskWireRow::toArray()}
            // already uses: a row absent here is an ordinary, unsettled one.
            'planSettled' => $this->planSettled($backlog, $planned),
            // ⚠️ THE SERVER'S URL, NEVER CLIENT-BUILT — `data-plan-focus`'s
            // own rule (plan.blade.php:978-984): "web/menu/row.ts builds no link
            // for anything on this page, and the named route is the router's
            // to change." `route('app.focus', …)`, the same call the blade
            // partial made, resolved here instead so a change to that route's
            // shape is one edit rather than one per caller.
            'planFocusHrefs' => $this->planFocusHrefs($backlog),
            // ⚠️ WHERE THE HOURS ARE, FOR THE ROWS WHOSE HOURS ARE NOT HERE.
            // `minutes` is what the sliver measures and `onDay` is what this
            // clock draws; a row where the two differ has time set aside on some
            // other day, and `next` names the first of them. Without it the page
            // says "1h 30m of 1h 30m planned" over an empty Tuesday and leaves
            // the reader to guess which day it meant.
            'planFacts' => $planFacts,
            // ⚠️ "TIME SET ASIDE ON Thu 3", FINISHED HERE, AND THE DATE IS
            // WHY. `plan.blade.php:1086-1094` draws this link off `$elsewhere`
            // — the first OTHER day a task already has minutes on — and the
            // sentence is `plan_planned_elsewhere`, a ROOT-group key (en:2867,
            // the `js` group starting at en:3984) taking a `:day` that is
            // `Carbon::translatedFormat('D j M')`. A browser can compose
            // neither half: not the key, and not a locale-aware weekday-and-
            // month fragment. So the server sends the href, the visible date
            // fragment and the whole sentence.
            //
            // ⚠️ THE VISIBLE TEXT AND THE SENTENCE ARE BOTH SENT, and they are
            // different strings on purpose — the blade's own note: the visible
            // text is a date fragment and would announce as one, so the link
            // carries the whole sentence for a screen reader beside it.
            //
            // ⚠️ AND THE LENS RIDES ON THE HREF. `route('app.plan', ['day' =>
            // …] + $lensQuery)` is the blade's own call: stepping to the other
            // day must keep the workspace the reader is looking through, or
            // the figures there describe a different plate.
            'planElsewhere' => $this->plannedElsewhere($planFacts, $lens['query']),
            // ⚠️ THE SERVER'S URL FOR EACH ROW'S NAME, never client-built —
            // the rule `planFocusHrefs` beside it already keeps.
            // `plan.blade.php:1061` draws the title as
            // `<a href="{{ route('app.items.open', …) }}">`, which is what
            // gives the row cmd-click, middle-click, copy-link and a status-bar
            // preview. A `Pressable` with an `onPress` has none of them.
            'planOpenHrefs' => $this->openHrefs($wireBacklog),
            // Where a task composed on this clock would go — 0 for a reader who
            // has never had a personal board, which calendar-create.js reads as
            // "nowhere" and says so. Looked up, never made: this is a GET.
            'personalSpaceId' => $personalId,
            'week' => $week,
            // ⚠️ THE WEEKLY BOOKEND'S FURNITURE — phase W2 of
            // dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md. Two
            // buttons, two dots and one quiet line above the plate, and every
            // one of those decisions is resolved once in weekBookend(): which
            // week is on screen, whether it is the reader's current one,
            // whether it has intentions yet, and whether its tail has been
            // reached. The blade draws classes and words off this array; the
            // browser is told none of it.
            'bookend' => $bookend,
            // ⚠️ THE READER'S OWN SENTENCE FOR THE WEEK, FINISHED HERE.
            // `plan.blade.php:760-775` draws a button carrying the week's first
            // intention — or that title and a count of the rest — and it was
            // lost at the flip: `bookend.line` and `bookend.more` stayed on the
            // wire and nothing drew them.
            //
            // ⚠️ THE SENTENCE IS COMPOSED HERE AND NOT IN THE BROWSER because
            // it cannot change before the server speaks again, and because
            // `week_line_more` is a ROOT-group key (en:2595, with the `js` group
            // starting at en:3984) taking `:title` and `:count` — there is no
            // `__()` in a React file to fill those in.
            //
            // ⚠️ NULL WHEN THERE IS NOTHING TO SAY, which is the blade's own
            // `@if ($bookend['line'] !== null)`, so absent means no button
            // rather than an empty one.
            //
            // ⚠️ `label` IS A HIDDEN PREFIX, NOT AN `aria-label` — the blade's
            // own note says why: an `aria-label` REPLACES the accessible name,
            // so the reader's sentence would never be announced and the button
            // would read as the heading and nothing more.
            'weekLine' => $this->weekLineFor($bookend),
            // ⚠️ A CLOSURE, AND THAT IS WHAT MAKES IT UNLENSED. This array is built
            // inside `underLens()`; Inertia resolves a closure after its `finally`
            // has cleared the lens, as Home's props are. Built eagerly, a priority
            // linked into another workspace would lose its tick under `?workspace=`.
            'priority' => fn (): ?array => $shown === $today ? HomeScreen::intentionsFor($request, $adminId) : null,
            // ⚠️ THE SENTENCES THAT RIDE BESIDE THE FIVE NUDGE DOTS, AND THEY
            // ARE THE SERVER'S TO FINISH. Every one of these was a
            // `<span class="uk-hidden-visually">{{ __('app.…') }}</span>` in
            // plan.blade.php (`:438`, `:508`, `:529` and the two beside them):
            // a dot is drawn for a reader who can see it, and this is the
            // sentence a screen reader is given instead. `closeNudge` and
            // `bookend`'s four flags above say WHETHER each dot is drawn; this
            // says what it says.
            //
            // ⚠️ PROPS, AND NOT THE `js` GROUP, BECAUSE `PijuT` CANNOT REACH
            // THEM — checked rather than assumed. All five keys are top-level
            // in `lang/{locale}/app.php` (`week_open_nudge` at en:2591 through
            // `plan_more_nudge` at en:2836), and the `js` group does not start
            // until en:3984. A React control reading them through `PijuT`
            // would get the key back as its own text. They also could not be
            // `js` keys even if they were moved: AGENTS.md's rule is that a
            // sentence which cannot change before the server speaks again is a
            // prop, and a nudge's words change only when its flag does.
            //
            // ⚠️ ALWAYS ALL FIVE, NEVER GATED ON THE FLAG. The sentence is
            // cheap and the flag is what decides whether anything is drawn;
            // sending the pair only when it is true would make the absent case
            // ambiguous with "this locale has no word for it", which is the
            // bug `TranslationsAgreeTest` exists to keep out of the other
            // direction.
            // ⚠️ THE HEAD'S STATIC BUTTON WORDS, FOR THE SAME REASON AS
            // `nudgeSaid` BELOW AND WITH THE OPPOSITE REASON TO `capacity`.
            // Every key here is TOP-LEVEL in `lang/{locale}/app.php`
            // (`ai_plan_button` at en:1500 through `plan_more_view` at
            // en:2842) and the `js` group starts at en:3984, so `PijuT` would
            // render the key as its own text. They also belong here on the
            // rule rather than by accident: a button's word cannot change
            // before the server speaks again, which is exactly the test
            // AGENTS.md sets for a prop — while the capacity line and each
            // week pill's total ARE composed in the browser, because a drop
            // changes them with no round trip, and their keys are in the `js`
            // group already (`plan_capacity_*` at en:5369-5378) precisely
            // because `planner.js`'s `paintCapacity()`/`paintWeek()` redraw
            // them there today.
            //
            // ⚠️ `today` IS THE ONE THAT WOULD HAVE GONE WRONG QUIETLY. It is
            // the only key in this list that exists BOTH at the root (en:1678,
            // which is what the blade drew) and inside the `js` group
            // (en:6084). A React control reaching for it through `PijuT` would
            // find a string and render it, so nothing would look broken — it
            // would simply be a different translator's answer to a different
            // question. Read through `__()` here, which is the blade's own.
            'labels' => [
                'previousDay' => __('app.previous_day'),
                'nextDay' => __('app.next_day'),
                'today' => __('app.today'),
                'jump' => __('app.plan_jump'),
                'jumpGo' => __('app.plan_jump_go'),
                'weekNav' => __('app.plan_week_nav'),
                'weekFull' => __('app.plan_week_full'),
                'more' => __('app.plan_more'),
                'moreWeek' => __('app.plan_more_week'),
                'moreView' => __('app.plan_more_view'),
                'dayClose' => __('app.day_close_button'),
                'weekOpen' => __('app.week_open_button'),
                'weekClose' => __('app.week_close_button'),
                'weekCloseLast' => __('app.week_close_last_button'),
                'aiPlan' => __('app.ai_plan_button'),
            ],
            // ⚠️ THE THREE MODALS' OWN CHROME, AND IT IS A THIRD TRANSLATION
            // CHANNEL AS WELL AS A SECOND. Every `app.*` key below is
            // root-group (en:2573-2681, and the `js` group starts at en:3984)
            // so `PijuT` cannot reach it — but `Cancel` and `Save` are not
            // `app.php` keys at all: they are Laravel's literal-string
            // translations, living in `lang/es.json` and `lang/it.json` with no
            // `en.json` because English is the literal. `plan-at.blade.php:95`
            // and `plan-week-open.blade.php:160` draw them with `__('Cancel')`
            // / `__('Save')`, and the browser has no door to that channel at
            // all. Folding them into these maps is what keeps the modals from
            // needing a fourth mechanism.
            //
            // ⚠️ AND THE THREE `:n` STRINGS ARE SENT ALREADY NUMBERED, one per
            // line, because there is no `__()` in a React file to fill a
            // placeholder in. `MAX_INTENTIONS` is READ, never typed — the same
            // discipline `plan-week-open.blade.php:99` keeps, where the count
            // is `@php($weekMax = TaskWeekCloseService::MAX_INTENTIONS)` and
            // the loop runs to it. A literal `5` here would be a second place
            // to remember on the day that constant moves.
            //
            // ⚠️ THE FACTS ENDPOINTS CARRY NONE OF THIS, checked rather than
            // assumed: `dayCloseFacts()` and `weekCloseFacts()` return the row
            // data and the totals and no headings, no note label, no confirm
            // word. The blade bakes these in as static markup and the fetch
            // only reveals or hides it, so the page props are where they go.
            // ⚠️ THE BACKLOG'S OWN WORDS. Root-group keys
            // listed by `ui/app/plan/PlanBacklog.tsx`'s
            // `PlanBacklogLabels` docblock key by key.
            //
            // ⚠️ `row_menu` IS NOT HERE, AND THAT IS NOT AN OVERSIGHT. It is a
            // `js`-group key (en:5674) and the backlog reads it through
            // `PijuT` like every other screen with a row menu — so is
            // `app.tasks` (en:6055). The split in this method is never about
            // which screen draws a word; it is only ever about which group the
            // key is in and whether the sentence can change before the server
            // speaks again.
            'backlogWords' => [
                'heading' => __('app.plan_backlog'),
                'all' => __('app.plan_group_all'),
                'filterLabel' => __('app.plan_filter_label'),
                'filterPlaceholder' => __('app.plan_filter_placeholder'),
                'filterClear' => __('app.plan_filter_clear'),
                'filterNone' => __('app.plan_filter_none'),
                'groupEmpty' => __('app.plan_group_empty'),
                'groups' => [
                    'overdue' => __('app.plan_group_overdue'),
                    'today' => __('app.plan_group_today'),
                    'week' => __('app.plan_group_week'),
                    'undated' => __('app.plan_group_undated'),
                ],
            ],
            // ⚠️ THE THREE LENGTH CAPS, READ FROM THE SERVICES THAT ENFORCE
            // THEM. `plan-close.blade.php` and `plan-week-open.blade.php` drew
            // `maxlength` off these same constants; the React modals had them
            // as literals (160, 500, 500), which is the drift
            // `TaskWeekCloseService::numbered()`'s own note argues against — three
            // more places to remember on the day a cap moves.
            //
            // ⚠️ AND THE CAP IS A COURTESY, NOT THE GUARD. The services
            // truncate whatever arrives regardless, so a browser that ignores
            // `maxLength` changes nothing about what is stored; this is only so
            // the reader is stopped at the same place the server would stop
            // them, rather than losing the tail of a sentence on submit.
            'caps' => [
                'dayNote' => TaskDayCloseService::NOTE_MAX,
                'weekTitle' => TaskWeekCloseService::TITLE_MAX,
                'weekNote' => TaskWeekCloseService::NOTE_MAX,
            ],
            'atWords' => [
                'go' => __('app.plan_at_go'),
                'cancel' => __('Cancel'),
            ],
            'closeWords' => [
                'title' => __('app.day_close_title'),
                'lead' => __('app.day_close_lead'),
                'doneTitle' => __('app.day_close_done_title'),
                'groupPlanned' => __('app.day_close_group_planned'),
                'groupOffPlan' => __('app.day_close_group_offplan'),
                'unfinishedTitle' => __('app.day_close_unfinished_title'),
                'unreachedTitle' => __('app.day_close_unreached_title'),
                'noteLabel' => __('app.day_close_note_label'),
                'notePlaceholder' => __('app.day_close_note_placeholder'),
                'confirm' => __('app.day_close_confirm'),
                'empty' => __('app.day_close_empty'),
            ],
            'weekOpenWords' => TaskWeekCloseService::openWords(),
            'weekCloseWords' => TaskWeekCloseService::closeWords(),
            'nudgeSaid' => [
                'day' => __('app.day_close_nudge'),
                'more' => __('app.plan_more_nudge'),
                'weekOpen' => __('app.week_open_nudge'),
                'weekClose' => __('app.week_close_nudge'),
                'weekLast' => __('app.week_close_last_nudge'),
            ],
            'capacity' => $head['capacity'],
            // Plan §11: the frame the clock's free-time labels are cut from —
            // the reader's work window, not the fold state.
            'window' => ['start' => $window['start'], 'end' => $window['end']],
            // ⚠️ NO `bodyClass`, NO `translations` — both dead on an Inertia
            // screen. `bodyClass` is `appScreen()`'s own default (`RendersAppScreen`,
            // identical value, so nothing here needs to repeat it) and
            // `translations` — `(array) __('app.js')` — is the `js` lang group
            // for a browser composing its own sentences; this screen's
            // sentences are the props above, built with `__()`/`Formatter`
            // here, per AGENTS.md and the same cut recorded at an earlier
            // page's crossing.
            'workspaces' => $lens['workspaces'],
            'workspaceLens' => $lens['lens'],
            'lensQuery' => $lens['query'],
        ]);
        });
    }

    /**
     * Whether the Close-the-day control should be wearing its dot.
     *
     * Phase S3, "Where it nudges → the plan head": *after the working window's
     * end and while today is unclosed*.
     *
     * ⚠️ THREE FACTS AND ALL THREE ARE THE SERVER'S, which is the whole shape of
     * this nudge. The blade draws one class off one boolean; plan-close.js is
     * not told, does not ask, and decides nothing. A browser deciding when to
     * nudge would need the reader's window, the ledger and the clock — two of
     * which it has no honest way to know — and the product's own rule about
     * controls drawn first and hidden by a script applies here twice over.
     *
     * ⚠️ THE END IS EXCLUSIVE, so `>=` and not `>`: a day ending at 18:00 is
     * over AT 18:00. Both figures are minutes from midnight, the unit
     * {@see PlannerWeek::freeMinutes()} and the capacity line already count in,
     * and the window is THE READER'S OWN — a part-timer whose day ends at two is
     * nudged at two, which is the entire point of that preference existing.
     *
     * ⚠️ AND `isUnclosed()` RATHER THAN `closeOf() === null`. Those two differ on
     * exactly one instance: the one whose S1 migration has not landed, where
     * `closeOf()` answers null for "no ledger" and this would put a dot on a
     * button whose every press is a 422. {@see TaskDayCloseService::isUnclosed()}
     * says false there, which is the honest answer — no ledger, no nudge.
     *
     * ⚠️ IT IS NEVER A TOAST AND NEVER OPENS THE DRAWER ITSELF, per the
     * proposal. The evening belongs to the reader; the product's job is to leave
     * a mark where they will see it, not to interrupt them with one.
     *
     * ⚠️ NOT REFRESHED BY `/tasks/plan/head`, deliberately. That endpoint exists
     * because planning a slot moves figures the browser cannot recompute; this
     * boolean moves at most twice a day — once when the window ends, once when
     * the day is closed — and both are moments the reader either caused or was
     * not looking at the screen for. Publishing it there would be inviting
     * planner.js to hold an opinion about it.
     *
     * @param int $adminId
     * @param string $shown `Y-m-d`, the day on screen.
     * @param string $today `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * @param array{start: int, end: int} $window This reader's working window,
     *        in minutes from midnight.
     * @return bool
     */
    private function closeNudge(
        int $adminId,
        string $shown,
        string $today,
        Carbon $now,
        array $window
    ): bool {
        // (a) The day on screen is today. On any other day there is no
        // Close-the-day button to put a dot on — plan.blade.php draws it under
        // this same condition — so this is the cheap refusal first.
        if ($shown !== $today) {
            return false;
        }

        // (b) The working window has ended.
        if ((($now->hour * 60) + $now->minute) < $window['end']) {
            return false;
        }

        // (c) And today is not closed yet. Asked last, so the one query this
        // costs is not spent on a morning or on somebody else's Tuesday.
        return app(TaskDayCloseService::class)->isUnclosed($adminId, $today);
    }

    /**
     * The weekly bookend's two buttons, their two dots, and the plate's line.
     *
     * Phase W2 of dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md.
     * Every decision the page makes about the week is made here, once, so the
     * blade draws classes and words and {@see \App\Http\Controllers\WeekCloseController}
     * is never asked a question about furniture.
     *
     * ⚠️ NOTHING AT ALL UNLESS THE WEEK ON SCREEN IS THE READER'S CURRENT WEEK,
     * and this is the decision worth arguing rather than the obvious one. The
     * planner's day stepper reaches any day there is, so `?day=` can put last
     * March on screen — and on last March both drawers would be wrong in
     * different ways. The OPENING one is an editor: `putIntentions()` refuses
     * only a non-Monday, so a drawer offered on a week that is over would let
     * somebody quietly rewrite what a finished week was for, which is the
     * "close the wrong day" hazard the day-close button avoids by being drawn
     * on today alone. The CLOSING one would invite somebody to settle a week
     * from memory. And the LINE says what "this week" is for, which is a
     * sentence with no meaning above a Tuesday in February. A past week's
     * intentions are history, and history is read on the Stats page — phase W3
     * — not edited from a planner. A FUTURE week is refused by the same clause
     * and for the smaller reason: planning next week's intentions from a
     * preview of it is a feature nobody has asked for, and V1 says the week
     * opens on Monday.
     *
     * ⚠️ EXCEPT THE WAY BACK TO LAST WEEK, WHICH IS OFFERED ALL THROUGH THIS
     * ONE. It is the same closing drawer aimed one Monday back, and without it
     * a week nobody closed by Sunday 23:59 was unclosable for ever — while
     * {@see \App\Http\Controllers\MyTasksController::lastWeekUnclosed()}
     * spent the next seven days telling the reader so, from a card whose whole
     * promise is that the planner is where the thing gets done. Three things
     * already agreed it should exist: {@see TaskStreak::runEndingAt()} counts a
     * run that ended LAST week as alive, so closing last week on a Tuesday keeps
     * the streak whole; the home line's memory is exactly one week long; and the
     * Monday-morning review is when this ritual is actually kept. It is NOT the
     * opening drawer — a finished week's intentions stay history, and this
     * control opens the reckoning alone.
     *
     * ⚠️ THE READS ARE IN COST ORDER AND THERE ARE AT MOST THREE. A week that is
     * not the current one costs none. The current week costs one for the
     * intentions — which the line, the opening dot and nothing else are built
     * from — one for last week's ledger, and at most one more for this week's,
     * which is asked as `isUnclosed()` when the week's tail has been reached and
     * as `closeOf()` when it has not. Those last two are different questions and
     * only ever one of them is live: see below.
     *
     * ⚠️ `isUnclosed()` FOR THE DOT AND `closeOf()` FOR THE BUTTON, which is not
     * the same test twice. They differ on exactly one instance — the one whose
     * W1 migration has not landed — and each is the honest answer to its own
     * question there: `isUnclosed()` says FALSE with no ledger, so no dot points
     * at a button whose press would fail, and `closeOf()` says null, so a week
     * that cannot have been closed does not draw a "look back at it" button
     * before its tail. {@see TaskWeekCloseService::isUnclosed()} states the
     * distinction at length; phase S3 made the same call one level down.
     *
     * ⚠️ AND THE OPENING HALF ASKS THE SAME QUESTION THE SAME WAY —
     * `intentionsKnown()` rather than `intentionsOf()`. An empty LIST meant two
     * things ("nothing written down" and "this instance has no ledger"), so
     * mid-deploy the opening dot appeared on every planner on the instance,
     * saying *"nothing written down for this week yet"* and pointing at a Save
     * that could only fail. NULL is the third answer, and it takes the editor
     * away with the mark: no ledger, no drawer, no nudge — which is what the
     * comment beside the read below has claimed since W2.
     *
     * ⚠️ THE CLOSING BUTTON APPEARS ON FRIDAY, AND STAYS ALL WEEKEND. The
     * proposal: *"offered from Friday onward (the working week's tail is the
     * reader's own; Saturday and Sunday still count as this week)"*. A week
     * already closed keeps its button whatever the weekday, so the reader can
     * reopen their own reckoning and correct the note on Sunday morning.
     *
     * ⚠️ AND THE DOT WAITS FOR FRIDAY'S WINDOW TO END, WHICH IS AN HONEST
     * APPROXIMATION AND NOT THE PROPOSAL'S WORDS. It asks for *"the last
     * working day's window"*, and this product does not know which days somebody
     * works: `task_compose_preferences` holds `work_start` and `work_end` —
     * WHEN a working day runs — and has no concept of WHICH days are working
     * days at all. Friday's window end is the simplification, and it is the
     * right one: it is the same day the button appears on, so the mark never
     * arrives before the control it marks, and both ways of being wrong are one
     * quiet dot in a corner. Somebody who works Saturdays is nudged a day early
     * about a week that really is nearly over; somebody who finishes on
     * Thursday is nudged a day late. Inventing a working-days preference to be
     * exact here would be a settings row the whole product would then have to
     * mean something by.
     *
     * @param int $adminId
     * @param string $shown `Y-m-d`, the day on screen.
     * @param string $today `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * ⚠️ ONE DOT MOVES; THERE ARE NEVER TWO ABOUT CLOSING. While last week is
     * still open its control carries the mark and this week's does not, whatever
     * the hour — the older debt is the one the eye should land on, and the
     * moment it is settled the dot appears on the current week's button under
     * its own Friday rule. Two accent dots side by side in one cluster, both
     * about closing a week, would be one reproach drawn twice.
     *
     * @param array{start: int, end: int} $window This reader's working window,
     *        in minutes from midnight — the same pair {@see closeNudge()} reads.
     * @return array{monday: string, isCurrent: bool, openOffered: bool,
     *         openNudge: bool, closeOffered: bool, closeNudge: bool,
     *         lastMonday: string|null, lastOffered: bool, lastNudge: bool,
     *         line: string|null, more: int}
     */
    private function weekBookend(
        int $adminId,
        string $shown,
        string $today,
        Carbon $now,
        array $window
    ): array {
        $monday = PlannerWeek::mondayOf($shown, $today);

        $facts = [
            'monday' => $monday,
            'isCurrent' => $monday === PlannerWeek::mondayOf($today, $today),
            'openOffered' => false,
            'openNudge' => false,
            'closeOffered' => false,
            'closeNudge' => false,
            'lastMonday' => null,
            'lastOffered' => false,
            'lastNudge' => false,
            'line' => null,
            'more' => 0,
        ];

        if (!$facts['isCurrent']) {
            return $facts;
        }

        $weeks = app(TaskWeekCloseService::class);

        // Guarded inside the service, so an instance mid-deploy draws the
        // planner untouched: no line, no dot, no drawer that could 500. NULL is
        // "there is no ledger to ask", which is not the same answer as "this
        // week has nothing written down" — see the docblock.
        $intentions = $weeks->intentionsKnown($adminId, $monday);

        if ($intentions !== null) {
            $facts['openOffered'] = true;
            $facts['openNudge'] = $intentions === [];
            // ⚠️ THE FIRST SENTENCE AND HOW MANY MORE THERE ARE, never the whole
            // list. The line is one line; the drawer is the full view, which is
            // the proposal's own split ("the plate stays the star").
            $facts['line'] = $intentions === [] ? null : (string) $intentions[0]['title'];
            $facts['more'] = max(0, count($intentions) - 1);
        }

        // ⚠️ LAST WEEK, ASKED ON EVERY DAY OF THIS ONE. `isUnclosed()` and not
        // `closeOf()`: a week already closed needs no second way back — its own
        // reckoning is reachable from the current week's button all weekend —
        // and a young ledger answers false here, so no control appears on an
        // instance mid-deploy. One indexed read, and the control disappears the
        // moment it is used.
        $lastMonday = PlannerWeek::mondayOf(
            Carbon::createFromFormat('!Y-m-d', $monday)->subWeek()->format('Y-m-d'),
            $today
        );

        if ($weeks->isUnclosed($adminId, $lastMonday)) {
            $facts['lastMonday'] = $lastMonday;
            $facts['lastOffered'] = true;
            $facts['lastNudge'] = true;
        }

        // ISO-8601: Friday is 5. The tail of the working week, and the day the
        // closing drawer starts being offered on.
        $weekday = (int) $now->format('N');

        if ($weekday < 5) {
            // Before Friday there is nothing to look back at yet — unless the
            // reader has already closed the week, in which case their own
            // reckoning stays reachable. One read, and only on Monday to
            // Thursday.
            $facts['closeOffered'] = $weeks->closeOf($adminId, $monday) !== null;

            return $facts;
        }

        $facts['closeOffered'] = true;

        // Friday's window end, per the docblock. On Saturday and Sunday it has
        // certainly passed; on Friday itself the reader's own end decides, the
        // exclusive `>=` {@see closeNudge()} argues for.
        $tailOver = $weekday > 5 || (($now->hour * 60) + $now->minute) >= $window['end'];

        // Asked last, so the query is not spent on a Friday morning — and not
        // asked at all while last week is still open, because that control is
        // wearing the one dot this pair gets.
        $facts['closeNudge'] = $tailOver
            && !$facts['lastOffered']
            && $weeks->isUnclosed($adminId, $monday);

        return $facts;
    }

    /**
     * The reader's own sentence for the week, off {@see weekBookend()}'s
     * `line`/`more` — `show()`'s own composition (plan.blade.php:760-775's
     * lost sentence, restored), pulled out here so {@see facts()} asks it the
     * same way rather than a second copy of the ternary.
     *
     * @param array{line: string|null, more: int} $bookend
     * @return array{label: string, said: string}|null
     */
    private function weekLineFor(array $bookend): ?array
    {
        if ($bookend['line'] === null) {
            return null;
        }

        return [
            'label' => __('app.week_line_label'),
            'said' => ($bookend['more'] ?? 0) > 0
                ? __('app.week_line_more', ['title' => $bookend['line'], 'count' => $bookend['more']])
                : $bookend['line'],
        ];
    }

    /**
     * The planner's head, on its own, as JSON.
     *
     * GET /tasks/plan/head?day=YYYY-MM-DD
     *
     * ⚠️ THIS EXISTS SO THE ARITHMETIC STAYS ON THE SERVER. Planning a slot or
     * dropping a backlog row onto the clock changes three of the head's
     * figures and left two of them — "Free before HH:MM" and the seven day
     * bars — saying what they said at page load. planner.js can add minutes to
     * a total; it cannot recompute the free figure, which is now→frame-end
     * minus every OTHER claim on the day with the overlaps merged
     * ({@see PlannerWeek::freeMinutes()}), nor the bars, which normalise
     * against the week's own busiest day and so ALL move when one of them
     * grows. Copying either into the browser is the thing the design doc
     * refuses; asking for them again is the alternative it names.
     *
     * ⚠️ AND IT IS {@see headFigures()}, THE SAME METHOD THE PAGE RENDERS FROM
     * — not a second implementation that agrees with it today. There is one
     * place the capacity line and the week strip are computed, and two callers
     * of it.
     *
     * ⚠️ A GET, AND A READ, SO NO WRITE-GATE ROW. `TaskRouteGuardTest`'s edit
     * gate and `ModuleWritesRequireEditTest` both look only at routes
     * answering POST/PUT/PATCH/DELETE — a read is not in either list's scope
     * and must not be added to one. What DOES cover it is
     * `test_every_route_is_authenticated_and_module_gated`, which this carries
     * from the group it is registered in, and `test_no_route_writes_on_a_get`,
     * which is exactly the promise this method keeps: it looks, and it does
     * not look the personal board up in a way that would mint one — the same
     * `personalIdFor()` posture {@see show()} states at length.
     *
     * ⚠️ NO `,edit` EITHER, for `/tasks/plan`'s own reason: a block is
     * personal, and a viewer-role admin reads their own capacity exactly as an
     * editor does.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function head(Request $request): JsonResponse
    {
        // The same `?workspace=` the page was built under; see show().
        return $this->underLens($this->workspaceLens($request)['lens'], function () use ($request): JsonResponse {
            $adminId = $this->adminId();

            // ⚠️ THE READER'S CLOCK, the reason show() gives. This endpoint
            // redraws the head of the page show() rendered, so a second answer
            // to "what time is it" here is a head that disagrees with the
            // canvas under it — and it is resolved BEFORE the window for the
            // reason show() gives, so `?day=`'s default is this clock's today.
            $now = Carbon::instance(app(HostClock::class)->nowFor($adminId));
            $today = $now->format('Y-m-d');

            // ⚠️ THE SAME PARSE THE PAGE MAKES, through CalendarWindow rather than
            // by hand — so `?day=` means one thing on both, and a bookmark that has
            // gone stale lands on today rather than on a 500.
            $calendar = CalendarWindow::from(
                CalendarWindow::MODE_DAY,
                null,
                null,
                $request->query('day'),
                null,
                null,
                $now
            );

            $shown = $calendar->anchor->format('Y-m-d');

            $dayFacts = $this->plannerDay($adminId, $shown);

            $figures = $this->headFigures(
                $adminId,
                $shown,
                $today,
                $now,
                $dayFacts['window'],
                $dayFacts['blocks'],
                $dayFacts['meetings']
            );

            return response()->json([
                'success' => true,
                // ⚠️ SAID BACK, so a slow answer that lands after the reader has
                // stepped to another day can be told from one about the day on
                // screen. planner.js drops a reply that names a different day.
                'day' => $shown,
                'capacity' => $figures['capacity'],
                'week' => $figures['week'],
                // ⚠️ REFRESHED HERE, UNLIKE `closeNudge`, AND THE DIFFERENCE IS WHO
                // MOVES IT. That boolean turns at most twice a day, at moments the
                // reader either caused or was not watching; a clock is started and
                // stopped from this very page, and the head is what planner.js
                // re-asks after every act on the day. A running presence that only
                // the next full page load could correct would be the one figure up
                // here that lies for as long as the tab stays open.
                //
                // ⚠️ SERVER TRUTH ON EVERY LOAD, ticked in the browser between
                // them — the drift rule every clock in this product already follows.
                'run' => app(TaskTimeService::class)->openRunFacts($adminId, $now),
            ]);
        });
    }

    /**
     * The three server-decided nudges the head wears, online — S2 of
     * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md.
     *
     * GET /api/v1/plan/facts?day=YYYY-MM-DD
     *
     * ⚠️ show()'s OWN THREE CALLS, NOT A SECOND READING OF THEM. `closeNudge()`
     * and `weekBookend()` are asked exactly as the page asks them, and
     * `weekLineFor()` is the sentence `show()` itself now composes through —
     * so the desktop reading this endpoint can never see a nudge the web page
     * would not draw.
     *
     * ⚠️ NO LENS. `closeNudge`/`weekBookend`/`weekLine` read nothing but this
     * reader's own ledgers (`TaskDayCloseService`/`TaskWeekCloseService`,
     * both `WHERE user_id = ?`) — personal planning, the same argument
     * `show()` and every other route on this page already make. The active
     * tenant the request carries (`SetApiTenantContext`) settles nothing
     * further here.
     *
     * ⚠️ A GET AND A READ, so neither write-gate allowlist names it, and no
     * `,edit` — `head()`'s own two reasons, verbatim.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function facts(Request $request): JsonResponse
    {
        $adminId = $this->adminId();
        $now = Carbon::instance(app(HostClock::class)->nowFor($adminId));
        $today = $now->format('Y-m-d');

        $calendar = CalendarWindow::from(
            CalendarWindow::MODE_DAY,
            null,
            null,
            $request->query('day'),
            null,
            null,
            $now
        );

        $shown = $calendar->anchor->format('Y-m-d');
        $window = $this->plannerDay($adminId, $shown)['window'];
        $bookend = $this->weekBookend($adminId, $shown, $today, $now, $window);

        return $this->ok([
            // ⚠️ SAID BACK, `head()`'s own rule: an answer that lands after the
            // reader has stepped to another day must be droppable.
            'day' => $shown,
            'closeNudge' => $this->closeNudge($adminId, $shown, $today, $now, $window),
            'bookend' => $bookend,
            'weekLine' => $this->weekLineFor($bookend),
        ]);
    }

    /**
     * Where a stretch of work would actually fit on a day.
     *
     * GET /tasks/plan/slot?day=YYYY-MM-DD&minutes=N
     *
     * ⚠️ THIS EXISTS BECAUSE "Plan the next slot" WAS NOT LOOKING FOR ONE. The
     * row menu's third item — this page's only keyboard way in, and the only
     * practical one by finger — asked agenda.js's `planFor()` for the next
     * five-minute mark at or after now and booked there. Overlapping blocks are
     * legal in this product, so nothing refused it: the answer to "plan this"
     * was routinely a block laid straight over the 10:00 meeting, and the one
     * reader who could not drag was the one reader who got the worst placement.
     * The interval arithmetic that would have avoided it already existed and
     * was already being spent twice — by the auto-plan prompt and by the
     * shutdown drawer's "tomorrow" — so this endpoint is a third caller of
     * {@see PlannerWeek::freeGaps()} and {@see PlannerWeek::firstFit()} rather
     * than a fourth opinion about which hour somebody was given.
     *
     * ⚠️ AND IT WRITES NOTHING. The block is still made by `/tasks/blocks`
     * through planner.js's own `create()`, which holds the idempotency token
     * minted per (task, minute), the one-attempt-on-the-wire guard, the chip,
     * the sliver, the settle crossing and the head refresh. Splitting the
     * question from the write is what keeps all of that in one place; a
     * "find a gap and book it" endpoint would have been a second writer.
     *
     * ⚠️ A GET AND A READ, so neither write-gate allowlist has a row for it —
     * `/tasks/plan/head`'s argument, verbatim. No `,edit` either: a block is
     * personal, and every other route this page reaches carries none.
     *
     * ⚠️ THE FLOOR IS `now` ON TODAY AND THE WINDOW'S START ON ANY OTHER DAY,
     * which is {@see \App\Http\Controllers\DayCloseController::tomorrow()}'s
     * rule and its reason: a day that has not begun has no part that has already
     * gone, and carrying the clock into it would cost the reader a whole
     * morning. A day BEHIND us gets the same treatment as one ahead — the
     * planner lets you look at last Tuesday, and a reader who asks to fill it
     * in is recording rather than promising.
     *
     * @param Request $request
     * @return JsonResponse `{success, day, start, minutes}`, or 422 with the
     *         product's own sentence where nothing fits.
     */
    public function slot(Request $request): JsonResponse
    {
        // The same `?workspace=` the page was built under; see show().
        return $this->underLens($this->workspaceLens($request)['lens'], function () use ($request): JsonResponse {
            $adminId = $this->adminId();

            // ⚠️ THE READER'S CLOCK, the reason show() gives — and here it
            // decides the FLOOR a suggested slot may start at, so the server's
            // zone would offer somebody an hour they are already inside.
            $now = Carbon::instance(app(HostClock::class)->nowFor($adminId));

            // The same parse the page and the head endpoint make — one meaning for
            // `?day=`, and a stale bookmark lands on today rather than on a 500.
            $calendar = CalendarWindow::from(
                CalendarWindow::MODE_DAY,
                null,
                null,
                $request->query('day'),
                null,
                null,
                $now
            );

            $shown = $calendar->anchor->format('Y-m-d');
            $shape = $this->plannerDay($adminId, $shown);

            // ⚠️ CLAMPED HERE AND NOT TRUSTED. `minutes` is what the browser
            // subtracted off a row's estimate; it reaches firstFit() as a want, not
            // as a promise, and that method floors it onto the step itself. The
            // upper bound is a day, which is the service's own ceiling.
            //
            // ⚠️ AND A NON-SCALAR IS REFUSED RATHER THAN CAST. `?minutes[]=90` makes
            // this an ARRAY, and `(int)` on a non-empty array is 1 in PHP — so the
            // reader would have asked for ninety minutes and been answered with a
            // five-minute block, with nothing anywhere saying no. This is a public
            // GET, and every other out-of-range value on this table is refused
            // rather than quietly corrected; the posture is the service's own.
            $asked = $request->query('minutes', (string) TaskTimeBlockService::STEP_MINUTES);

            if (!is_scalar($asked) || !is_numeric($asked)) {
                return response()->json([
                    'success' => false,
                    'error' => __('app.time_block_err_whole', ['field' => 'minutes']),
                ], 422);
            }

            $wanted = max(TaskTimeBlockService::STEP_MINUTES, min(1440, (int) $asked));

            $floor = $shown === $now->format('Y-m-d')
                ? max($shape['window']['start'], ($now->hour * 60) + $now->minute)
                : $shape['window']['start'];

            $fit = PlannerWeek::firstFit(
                PlannerWeek::freeGaps(
                    $floor,
                    $shape['window']['end'],
                    // ⚠️ ALL THREE, MERGED — a block planned over a meeting is one
                    // hour of the reader's day and two rows on the clock, and a
                    // booked timed task is taken too (owner, 2026-09-29).
                    $this->busySpans($adminId, $shown, $shape)
                ),
                $wanted,
                TaskTimeBlockService::STEP_MINUTES
            );

            if ($fit === null) {
                // ⚠️ 422 AND A SENTENCE, never a silent fallback to "book it
                // anyway". A day with no room left is a fact the reader has to be
                // told, and the words say what is still open to them — the clock is
                // right there and dragging over something is legal.
                return response()->json([
                    'success' => false,
                    'error' => __('app.plan_slot_none'),
                ], 422);
            }

            return response()->json([
                'success' => true,
                // ⚠️ SAID BACK, `/tasks/plan/head`'s rule: an answer that lands
                // after the reader has stepped to another day must be droppable.
                'day' => $shown,
                'start' => $fit[0],
                // ⚠️ AND THE LENGTH IS THE SERVER'S. firstFit() shortens the work to
                // what the largest hole actually holds rather than refusing — half
                // an hour of a two-hour job is a start — so the browser must draw
                // the block this answer describes and not the one it asked for.
                'minutes' => $fit[1],
            ]);
        });
    }

    /**
     * The capacity line and the week strip, computed once for both callers.
     *
     * ⚠️ EXTRACTED RATHER THAN DUPLICATED, which is the whole point of the
     * endpoint above existing at all. Two copies of this would agree until the
     * day somebody changed one — and the failure would be a header and a strip
     * quietly disagreeing about the same day, which is the one thing this
     * screen cannot afford to do.
     *
     * ⚠️ THE DAY'S OWN CHIPS ARE PASSED IN, not read here. The page has already
     * read them to draw the clock, and a second read would be a second query
     * for numbers it is holding — {@see capacity()} says the same thing about
     * the pill it copies its two totals off.
     *
     * @param int $adminId
     * @param string $shown `Y-m-d`, the day on screen.
     * @param string $today `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * @param array{start: int, end: int} $window This reader's working window.
     * @param array<int, array<string, mixed>> $blockChips The day's blocks.
     * @param array<int, array<string, mixed>> $dayEvents The day's meetings.
     * @return array{
     *     week: array{days: array<int, array<string, mixed>>, peak: int},
     *     capacity: array{planned: int, meetings: int, free: int|null,
     *         scope: string, from: string, until: string, over: bool}
     * }
     */
    private function headFigures(
        int $adminId,
        string $shown,
        string $today,
        Carbon $now,
        array $window,
        array $blockChips,
        array $dayEvents
    ): array {
        $monday = PlannerWeek::mondayOf($shown, $today);
        $weekDays = PlannerWeek::daysOf($monday);

        $weekRows = $this->whileTableIsYoung(
            fn (): array => app(TaskTimeBlockService::class)
                ->forRange($adminId, $weekDays[0], $weekDays[count($weekDays) - 1])
                ->flatten(1)
                ->all()
        );
        $weekBlocks = [];
        $planned = [];
        $daySpans = [];

        foreach ($weekRows as $block) {
            $day = $block->block_date->format('Y-m-d');
            $start = (int) DayAgenda::minutesOf(CalendarChip::clockTime($block->start_time));
            $weekBlocks[$day] = ($weekBlocks[$day] ?? 0) + (int) $block->duration_minutes;
            $daySpans[$day][] = [$start, $start + (int) $block->duration_minutes];

            if ($block->task_id !== null) {
                $planned[$day . '|' . $block->task_id] = true;
            }
        }

        // ⚠️ A BOOKED TIMED TASK IS PLANNED TIME (owner, 2026-09-29) — open,
        // with a duration, and with no block of its own that day.
        // {@see PlannerWeek::bookedTasks()}.
        $taskSpans = $this->bookedTaskSpans($adminId, $weekDays[0], $weekDays[count($weekDays) - 1], $planned);

        foreach ($taskSpans as $task) {
            $weekBlocks[$task['day']] = ($weekBlocks[$task['day']] ?? 0) + ($task['span'][1] - $task['span'][0]);
            $daySpans[$task['day']][] = $task['span'];
        }

        $weekMeetings = array_merge(
            $this->googleChips($adminId, $weekDays),
            $this->subscribedChips($adminId, $weekDays)
        );

        foreach ($weekMeetings as $chip) {
            if (is_string($chip['start'] ?? null)) {
                $daySpans[$chip['start']] = array_merge($daySpans[$chip['start']] ?? [], PlannerWeek::spansOf([$chip]));
            }
        }

        $week = PlannerWeek::strip(
            $weekDays,
            $weekBlocks,
            PlannerWeek::meetingMinutes($weekMeetings),
            $shown,
            $today,
            // ⚠️ THE READER'S OWN WORKING DAY IS WHAT THE BARS MEASURE, which
            // is the same window the capacity line beside them is phrased
            // against and the same one the clock below folds at. Three readings
            // of one preference; a strip measured against anything else would
            // be the one part of this head talking about somebody else's day.
            max(0, $window['end'] - $window['start']),
            array_map(PlannerWeek::claimedMinutes(...), $daySpans)
        );

        $capacity = $this->capacity(
            $shown,
            $today,
            $now,
            $week,
            $blockChips,
            $dayEvents,
            $window,
            array_column(array_filter($taskSpans, static fn (array $task): bool => $task['day'] === $shown), 'span')
        );

        // ⚠️ AND THE SHOWN DAY'S PILL BORROWS THE HEAD'S ANSWER, because the two
        // are drawn ten pixels apart and must not disagree about one day. Both
        // read merged spans now; the head alone knows a day behind us is never
        // over.
        foreach ($week['days'] as $index => $pill) {
            if ($pill['day'] === $shown) {
                $week['days'][$index]['over'] = $capacity['over'];
            }
        }

        return [
            'week' => $week,
            'capacity' => $capacity,
        ];
    }

    /**
     * The header's three numbers for the day on screen.
     *
     * ⚠️ TWO ALWAYS, THE THIRD ONLY ON TODAY. "Planned 4h30 · Meetings 2h" is
     * true of any day; a free figure is a claim about the hours that are LEFT,
     * and on Thursday seen from Tuesday there is no "left" to measure — the
     * whole drawn day is ahead of it, which is a number the reader can read
     * off the strip without being told.
     *
     * ⚠️ AND IT IS PHRASED AGAINST THE FRAME'S END rather than as "free
     * today". See {@see PlannerWeek} for why: an 08–20 frame overstates a
     * part-timer's day, and one overstated number costs the other two their
     * credibility.
     *
     * @param string $shown `Y-m-d`, the day on screen.
     * @param string $today `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * ⚠️ AND THE FRAME IS THE READER'S OWN SINCE WAVE 2, which is what makes
     * the sentence true for a part-timer. Against the product's fixed 08–20 a
     * four-hour day read "Free before 20:00 ~6h" — an overstatement of exactly
     * the kind {@see PlannerWeek} exists to refuse, and the reason its own two
     * constants are now the DEFAULT rather than the answer. The `until` label
     * comes off the same pair, so the number and the hour it names can never
     * be talking about different days.
     *
     * @param array{days: array<int, array<string, mixed>>, peak: int} $week
     * @param array<int, array<string, mixed>> $blockChips The day's blocks.
     * @param array<int, array<string, mixed>> $dayEvents The day's meetings.
     * @param array{start: int, end: int} $window This reader's working window,
     *        as {@see \App\Services\TaskComposeDefaults::window()}
     *        resolves it — minutes, never hours, because that is what
     *        {@see PlannerWeek::freeMinutes()} counts in.
     * @param array<int, array{0: int, 1: int}> $taskSpans The day's booked
     *        timed tasks — {@see PlannerWeek::bookedTasks()}.
     * @return array{planned: int, meetings: int, free: int|null,
     *         scope: string, from: string, until: string, over: bool} `scope` is
     *         `left` on today, `window` on a day still ahead and `past` on one
     *         behind us — the last of which is the only one with a null `free`.
     */
    private function capacity(
        string $shown,
        string $today,
        Carbon $now,
        array $week,
        array $blockChips,
        array $dayEvents,
        array $window,
        array $taskSpans = []
    ): array {
        $planned = 0;
        $meetings = 0;

        // ⚠️ READ OFF THE STRIP, not counted a second time. The pill for this
        // day already holds both totals under exactly the rules the bars are
        // drawn to — all-day meetings excluded, blocks summed — and a second
        // count here is a second chance for the header and the pill under it
        // to disagree about the same day.
        foreach ($week['days'] as $pill) {
            if ($pill['day'] === $shown) {
                $planned = (int) $pill['planned'];
                $meetings = (int) $pill['meetings'];
            }
        }

        $spans = array_merge(PlannerWeek::spansOf(array_merge($blockChips, $dayEvents)), $taskSpans);

        // ⚠️ THREE SHAPES AND NOT TWO, WHICH IS THE FIX FOR THE ONE DAY THIS
        // LINE USED TO SAY NOTHING ABOUT. A free figure was drawn on today
        // alone, on the argument that "left" has no meaning on Thursday seen
        // from Tuesday — which is true of the WORD and not of the QUESTION.
        // Planning tomorrow is the act this whole screen exists for, and it was
        // being done against `Planned 0h · Meetings 0h` and no third number at
        // all. So: today answers what is LEFT (floored at now), a day still
        // ahead answers what the whole window HOLDS, and a day behind us
        // answers nothing — there is no planning to do in it.
        $ahead = $shown > $today;
        $scope = $shown === $today ? 'left' : ($ahead ? 'window' : 'past');

        // ⚠️ THE FLOOR IS `now` ON TODAY AND MIDNIGHT ON A DAY AHEAD, which is
        // the one argument that differs between the two. {@see
        // PlannerWeek::freeMinutes()} takes `max($frameStart, $nowMinutes)`, so
        // a zero here resolves to the frame's own start and the answer is the
        // whole drawn window minus what is already claimed in it.
        $floor = $shown === $today ? (($now->hour * 60) + $now->minute) : 0;

        // ⚠️ MERGED, NEVER SUMMED — the over-commit test's whole honesty. An
        // hour blocked over a meeting is one hour of the reader's day and two
        // rows on the clock, so `planned + meetings` would call an ordinary day
        // over-committed the moment somebody planned work into a call they
        // meant to half-listen to. {@see PlannerWeek::claimedMinutes()} folds
        // the overlap, exactly as freeMinutes() does with the same spans.
        $claimed = PlannerWeek::claimedMinutes($spans);
        $holds = max(0, $window['end'] - $window['start']);

        return [
            'planned' => $planned,
            'meetings' => $meetings,
            'free' => $scope === 'past'
                ? null
                : PlannerWeek::freeMinutes(
                    $floor,
                    // ⚠️ A FLOOR ON `now`, so an early riser is not promised
                    // more hours than the frame draws. See PlannerWeek — and
                    // note both ends now come from the READER'S window rather
                    // than from that class's constants, which are what a reader
                    // who has chosen nothing still gets.
                    $window['start'],
                    $window['end'],
                    // ⚠️ BOTH, MERGED — a block planned over a meeting is one
                    // hour of the reader's day and two rows on the clock.
                    // {@see PlannerWeek::freeMinutes()} folds the overlap.
                    $spans
                ),
            // Which sentence the figure is, so the blade and planner.js pick
            // the same key rather than each re-deriving "is this today".
            'scope' => $scope,
            'from' => sprintf('%02d:00', intdiv($window['start'], 60) % 24),
            // ⚠️ `% 24` SO A DAY ENDING AT MIDNIGHT READS "00:00" AND NOT
            // "24:00", which is a time no clock in this product writes. 1440
            // is a legal end — it is the one the "Midnight" row on the settings
            // tab stores.
            'until' => sprintf('%02d:00', intdiv($window['end'], 60) % 24),
            // ⚠️ MORE CLAIMED THAN THE WINDOW HOLDS — and it is a fact rather
            // than a scolding. Nothing is refused, nothing turns red, no toast
            // fires; the head marks the figure and says why in words a screen
            // reader can reach. Never on a day behind us, where the reckoning
            // belongs to the day-close ledger and not to a warning about hours
            // already spent.
            'over' => $scope !== 'past' && $holds > 0 && $claimed > $holds,
        ];
    }

    /**
     * What the backlog's search box matches a row on, folded once.
     *
     * ⚠️ HERE AND NOT IN THE TEMPLATE, which is where it started and which is
     * the cut {@see show()} already makes for `spaceLabels`: "a template
     * reaching for the session to answer that is a policy decision somewhere no
     * controller test can reach." WHICH fields are searchable is the same kind
     * of decision, and it is one this method can be tested on.
     *
     * ⚠️ THE TITLE AND THE SPACE, because "everything waiting on the newsletter
     * board" is the question somebody with two hundred rows is actually asking,
     * and the board's name is already drawn on every row.
     *
     * ⚠️ AND IT IS FOLDED ON THE SERVER so the browser's comparison is one
     * `indexOf` per row rather than two DOM walks and two `toLowerCase()` calls
     * per keystroke — on the one screen whose left-hand column is nothing but
     * rows. `Str::lower()` is mb-aware, which `strtolower()` is not, and the
     * module runs in Italian on two of the three instances.
     *
     * @param array<string, array<int, Task>> $backlog
     * @param array<int, string> $spaceLabels {@see spaceLabels()}, passed in
     *        rather than read again — the caller already has it for the rows.
     * @return array<int, string> Keyed by task id.
     */
    private function planFind(array $backlog, array $spaceLabels): array
    {
        $found = [];

        foreach ($backlog as $group) {
            foreach ($group as $task) {
                $id = (int) $task->id;

                $found[$id] = Str::lower(trim(
                    (string) $task->title . ' ' . ($spaceLabels[$id] ?? '')
                ));
            }
        }

        return $found;
    }

    /**
     * The task chips this day's clock draws.
     *
     * ⚠️ `can_edit` IS TRUE so the chip draws resize grips (duration), the
     * same as My Tasks. A body-drag does NOT silently rewrite `due_time`:
     * `/plan`'s `planClockDrag` + choice menu owns that press (move the
     * deadline, or book a block). `agendaDrag` refuses the move family on
     * `[data-plan-clock]` task chips and keeps resize only.
     *
     * ⚠️ NOT MyTasksController::calendarChips(), THOUGH IT IS THE NEIGHBOUR.
     * That one carries this page's whole field vocabulary — the templated
     * field ids, the colour map, the order in force — because a chip there can
     * be re-sorted in the browser under an order the reader chose. Nothing on
     * this page sorts anything: there is one day, one clock, no picker. Lifting
     * it would mean dragging four unused arguments and the field machinery
     * behind them onto a screen that has no use for either.
     *
     * @param \Illuminate\Support\Collection<int, Task> $tasks The reader's plate.
     * @param int $adminId Who is reading — their own board is described rather
     *        than named. {@see \App\Models\Space::contextLabel()}.
     * @param string $ymd `Y-m-d`, the day on screen.
     * @return array<int, array<string, mixed>>
     */
    private function dayChips($tasks, int $adminId, string $ymd): array
    {
        $chips = [];
        $visible = $this->access()->visibleSpaceIds($adminId);

        foreach ($tasks as $task) {
            if ($task->due_date?->format('Y-m-d') !== $ymd) {
                continue;
            }

            $chips[] = CalendarChip::fromTask(
                $task,
                $task->shownSpace($visible)?->contextLabel($adminId, $visible),
                // Recurrence is a fact about the deadline, and this screen
                // does not draw deadlines' facts — see below.
                false,
                true,
                // ⚠️ NOTHING IS OFFERED, because nothing on this page orders
                // anything: an empty list is what tells the chip to state no
                // sort facts at all, rather than stating facts for an order
                // that does not exist here.
                [],
                [],
                []
            );
        }

        return $chips;
    }

    /**
     * The board each backlog row came off, as the words a row draws.
     *
     * ⚠️ THE READER'S OWN BOARD IS DESCRIBED RATHER THAN NAMED — that is what
     * `contextLabel()` is for, and why it takes the admin. The relation is
     * already eager-loaded by {@see MyTaskQuery::tasks()}, so this is no query
     * at all.
     *
     * @param array<string, array<int, Task>> $backlog
     * @param int $adminId
     * @return array<int, string> Keyed by task id; a task whose board says
     *         nothing is absent rather than empty.
     */
    private function spaceLabels(array $backlog, int $adminId): array
    {
        $labels = [];
        $visible = $this->access()->visibleSpaceIds($adminId);

        foreach ($backlog as $group) {
            foreach ($group as $task) {
                $said = $task->shownSpace($visible)?->contextLabel($adminId, $visible);

                if (is_string($said) && $said !== '') {
                    $labels[(int) $task->id] = $said;
                }
            }
        }

        return $labels;
    }

    /**
     * Which of the backlog's own boards this reader may write in — one
     * answer per space ({@see TaskAccessService} caches it), spent by
     * {@see TaskWireRow::fromTask()}'s `canEdit` on every backlog row.
     *
     * ⚠️ THE SAME QUESTION {@see \App\Http\Controllers\MyTasksController::editableSpaces()}
     * ASKS, of a narrower set: that page splits `$assigned`/`$personalIds`
     * because it draws both; this page has no such split to make, only the
     * distinct boards its own four piles already carry.
     *
     * @param array<string, array<int, Task>> $backlog
     * @param int $adminId
     * @return array<int, int>
     */
    private function editableBacklogSpaces(array $backlog, int $adminId): array
    {
        $spaceIds = [];

        foreach ($backlog as $group) {
            foreach ($group as $task) {
                $spaceIds[(int) $task->space_id] = true;
            }
        }

        return array_values(array_filter(
            array_keys($spaceIds),
            fn (int $spaceId): bool => $this->access()->canEdit($spaceId, $adminId)
        ));
    }

    /**
     * Every backlog row's estimate, `duration_minutes` off the Task — the one
     * fact {@see TaskWireRow} does not carry, because no `/mine` view draws
     * it. See the note where this is spent in {@see show()}'s return.
     *
     * @param array<string, array<int, Task>> $backlog
     * @return array<int, int> Keyed by task id; 0 where nobody has estimated.
     */
    private function planEstimates(array $backlog): array
    {
        $minutes = [];

        foreach ($backlog as $group) {
            foreach ($group as $task) {
                $minutes[(int) $task->id] = (int) ($task->duration_minutes ?? 0);
            }
        }

        return $minutes;
    }

    /**
     * Which backlog rows have their hours found — plan.blade.php's own
     * `$isFullyPlanned()` (see the class docblock's citation), asked once per
     * row here rather than re-derived wherever the settle sort is spent.
     *
     * ⚠️ THE SAME TWO-PART TEST, verbatim: WITH an estimate it is "as much set
     * aside as the work was thought to need"; with NONE there is no remainder
     * to measure, so the first minute set aside settles it.
     *
     * @param array<string, array<int, Task>> $backlog
     * @param array<int, int> $plannedMinutes {@see standingPlanMinutes()}'s
     *        answer — passed in rather than re-read, the caller already has it.
     * @return array<int, true> Keyed by task id; a settled row is present and
     *         true, an unsettled one is simply absent — the same
     *         omit-on-the-ordinary-value shape {@see TaskWireRow::toArray()}
     *         already uses.
     */
    private function planSettled(array $backlog, array $plannedMinutes): array
    {
        $settled = [];

        foreach ($backlog as $group) {
            foreach ($group as $task) {
                $id = (int) $task->id;
                $estimate = $task->duration_minutes !== null ? (int) $task->duration_minutes : 0;
                $planned = $plannedMinutes[$id] ?? 0;
                $isSettled = $estimate > 0 ? $planned >= $estimate : $planned > 0;

                if ($isSettled) {
                    $settled[$id] = true;
                }
            }
        }

        return $settled;
    }

    /**
     * Every backlog row's focus URL, `route('app.focus', …)` resolved here —
     * plan.blade.php's own `data-plan-focus`, THE SERVER'S address and never
     * one a client builds: "web/menu/row.ts builds no link for anything on this
     * page, and the named route is the router's to change."
     *
     * @param array<string, array<int, Task>> $backlog
     * @return array<int, string> Keyed by task id.
     */
    private function planFocusHrefs(array $backlog): array
    {
        $hrefs = [];

        foreach ($backlog as $group) {
            foreach ($group as $task) {
                $hrefs[(int) $task->id] = route('app.focus', ['task' => (int) $task->id]);
            }
        }

        return $hrefs;
    }

    /**
     * The all-day band as `/plan` draws it: calendar chips only, ordered, cut
     * at two, with the words for the toggle that offers the rest back.
     *
     * ⚠️ THE CAP IS UNCONDITIONAL HERE, and that is the whole difference from
     * the Blade this replaces. `agenda.blade.php` asked `$planner ? 2 : null`
     * because one partial served both this page and My Tasks; this method is
     * only ever called by the planner, so there is no flag left to get wrong.
     * My Tasks does not call it and reads `agenda.allDay` directly.
     *
     * ⚠️ `rest` IS THE REMAINDER AND NOT A COUNT, because the toggle reveals
     * the chips themselves rather than a number, and drawing them needs the
     * same chip shape the shown two have.
     *
     * @param array<int, array<string, mixed>> $allDay
     * @return array{shown: array<int, array<string, mixed>>, rest: array<int, array<string, mixed>>, moreLabel: string, lessLabel: string}
     */
    private function allDayBand(array $allDay): array
    {
        $chips = array_values(array_filter(
            $allDay,
            static fn (array $chip): bool => in_array(
                (string) ($chip['type'] ?? ''),
                [GoogleEventChip::TYPE, SubscribedEventChip::TYPE],
                true
            )
        ));

        usort($chips, static function (array $a, array $b): int {
            return [(string) ($a['start_time'] ?? ''), (string) ($a['title'] ?? ''), (int) ($a['id'] ?? 0)]
                <=> [(string) ($b['start_time'] ?? ''), (string) ($b['title'] ?? ''), (int) ($b['id'] ?? 0)];
        });

        $rest = array_slice($chips, self::BAND_CAP);

        return [
            'shown' => array_slice($chips, 0, self::BAND_CAP),
            'rest' => $rest,
            'moreLabel' => trans_choice('app.plan_allday_more', count($rest), ['count' => count($rest)]),
            'lessLabel' => __('app.plan_allday_less'),
        ];
    }

    /**
     * The first OTHER day each backlog task already has minutes on, as a link.
     *
     * ⚠️ THE CONDITION IS THE BLADE'S, unchanged (`plan.blade.php:951-956`):
     * a task qualifies when it has more minutes in total than it has on the day
     * on screen AND there is a next day carrying some. "1h 30m planned" over an
     * empty Tuesday without naming that day is the complaint this answers, and
     * `next` is the NEAREST such day — the one a reader would act on.
     *
     * @param array<int, array{minutes: int, onDay: int, next: ?string}> $facts
     * @param array<string, mixed> $lensQuery
     * @return array<int, array{href: string, dateText: string, said: string}>
     */
    private function plannedElsewhere(array $facts, array $lensQuery): array
    {
        $out = [];

        foreach ($facts as $taskId => $fact) {
            if (($fact['minutes'] ?? 0) <= ($fact['onDay'] ?? 0) || ($fact['next'] ?? null) === null) {
                continue;
            }

            $day = Carbon::parse($fact['next']);
            $text = $day->translatedFormat('D j M');

            $out[(int) $taskId] = [
                'href' => route('app.plan', ['day' => $day->format('Y-m-d')] + $lensQuery),
                'dateText' => $text,
                'said' => __('app.plan_planned_elsewhere', ['day' => $text]),
            ];
        }

        return $out;
    }

    /**
     * Where each backlog row's name leads.
     *
     * ⚠️ KEYED BY THE SAME ids THE BACKLOG ITSELF CARRIES, so a row can find
     * its own href without the browser assembling one out of a pattern and an
     * id — the rule `planFocusHrefs` states beside it.
     *
     * @param array<string, array<int, array<string, mixed>>> $backlog
     * @return array<int, string>
     */
    private function openHrefs(array $backlog): array
    {
        $out = [];

        foreach ($backlog as $rows) {
            foreach ($rows as $row) {
                $id = (int) ($row['id'] ?? 0);

                if ($id > 0) {
                    $out[$id] = route('app.items.open', ['task' => $id]);
                }
            }
        }

        return $out;
    }
}
