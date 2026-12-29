<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The handle a finger drags a calendar by, and where it is and is not drawn.
 *
 * ⚠️ CONVERTED FOR THE INERTIA FLIP, AND MOSTLY SKIPPED RATHER THAN REWRITTEN.
 * `SpaceController::show()` answers `App/Mine` for every work view now, so
 * `getContent()` is the app shell and JSON props, never the Blade markup this
 * file was written to inspect. That is not merely an assertion-syntax problem
 * here: EVERY rule below is about which DOM ELEMENT a finger's press lands on
 * — a grip, a handle, a drop zone, a ⋯ button — and none of that has a prop
 * behind it. `CalendarChip`/`spanRows`/`agenda` carry task DATA (an id, a
 * title, dates, `can_edit`); they carry no opinion on whether a grip element
 * exists, because that is a rendering decision the CLIENT now makes,
 * conditionally on a coarse pointer (`app.css`'s own `(hover: none), (pointer:
 * coarse)`), which no PHP response can see or assert on.
 *
 * The rule survives — every one of the five bullets in this class's own
 * original docblock is still true — it has simply moved wholesale into
 * `resources/js/web/app/mine/` and `resources/js/ui/app/mine/`, with a vitest
 * suite that pins it directly against the real DOM those files render. Each
 * method below is skipped with the specific file (and, where one exists, the
 * specific `describe`/`it`) that now covers its rule — measured by reading
 * the source, not guessed. See this batch's report for the summary.
 *
 * The one exception is `test_a_reader_who_may_not_write_is_offered_no_handle`:
 * every one of those client-side gates reads a single fact this board hands
 * down as page-wide (`CalendarChip::fromTask()` is called with no `$canEdit`
 * of its own — "a space's calendar has one [answer], so the chip carries no
 * opinion") — the top-level `canEdit` prop. That much IS still a controller's
 * job and is converted for real, below.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=w2b php vendor/bin/phpunit tests/Tasks/CalendarTouchHandleViewTest.php
 */
final class CalendarTouchHandleViewTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * ⚠️ WITH THE CLOSING QUOTE, the form BoardSortTest and DragTargetTest both
     * settled on. `tasks-grip-gap` is the empty gutter that deliberately does
     * not wear the handle's class, and a bare `tasks-grip` matches it.
     */
    private const HANDLE = 'class="tasks-grip"';

    private TaskAccessService $access;
    private TaskService $tasks;

    private User $owner;
    private User $reader;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->reader = $this->admin('reader', ['module_tasks_view']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        // ⚠️ A MEMBER, OR THE PAGE IS A 404 AND THE RULE BELOW IS VACUOUS. The
        // question is what a reader who may SEE this space but not write to it
        // is offered, which is a different thing from being kept out of it.
        $spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->reader->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        // ⚠️ A FIXED WEEK, never "today plus six" — the reason
        // CalendarSpanViewTest gives: a bar anchored on the clock wraps to the
        // next row on some days of the week and not on others.
        $this->tasks->create($this->spaceId, [
            'title' => 'Send invitations',
            'due_date' => '2026-08-19',
        ], (int) $this->owner->id);

        // Work that LASTS, so the bar's exclusion has something to be true of.
        $this->tasks->create($this->spaceId, [
            'title' => 'Rebuild the donor welcome sequence',
            'start_date' => '2026-08-18',
            'due_date' => '2026-08-20',
        ], (int) $this->owner->id);

        // Undated: the pile below the grid, which is where a date comes from.
        $this->tasks->create($this->spaceId, [
            'title' => 'Find a caterer',
        ], (int) $this->owner->id);

        // On the clock, so the agenda has a block as well as a band.
        $this->tasks->create($this->spaceId, [
            'title' => 'Call the printer',
            'due_date' => '2026-08-19',
            'due_time' => '10:30',
            'duration_minutes' => 45,
        ], (int) $this->owner->id);
    }

    /**
     * ⚠️ DEAD PREMISE — THE BUG CLASS ITSELF DID NOT SURVIVE THE FLIP. This
     * pinned a Blade compile-order defect (`@endif` immediately before an
     * `@include`, which Blade will not compile and so left the include on the
     * page as literal text). There is no Blade on this route any more —
     * `SpaceController::show()` answers Inertia — so there is no directive to
     * mis-order and no risk left to guard against. Not merely unconvertible:
     * the thing it protected against no longer exists as a category of bug.
     */
    public function test_a_chip_draws_its_body_and_not_its_source(): void
    {
        $this->markTestSkipped(
            'This pinned a Blade compile-order defect (a directive left on the page as text). '
            . 'The route no longer renders Blade at all, so the bug class itself cannot recur.'
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT, COVERED IN THE CLIENT. Whether a
     * chip carries a separate grip element is a rendering choice with no data
     * behind it. MEASURED: `resources/js/web/app/mine/chipDrag.ts:100` states
     * it directly — "The whole chip is its own handle... a 30px grip existed
     * once, removed" — and wires `handleSelector: MINE_CAL_CHIP_SELECTOR`
     * (`:330`), the chip's own selector. `chipDrag.test.tsx`'s
     * `it('arms the §0 chip selector as both item and handle, and both zone
     * kinds', …)` (`:214`) pins exactly this. The undated pile draws from the
     * same chip component, so it needs no separate coverage here either.
     */
    public function test_no_calendar_chip_carries_a_handle(): void
    {
        $this->markTestSkipped(
            'Whether a chip carries a separate grip is a client rendering choice with no prop '
            . 'behind it. Covered by resources/js/web/app/mine/chipDrag.ts (the chip IS the '
            . "handleSelector) and its test, describe/it('arms the §0 chip selector as both item "
            . "and handle, and both zone kinds')."
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT, COVERED IN THE CLIENT. Whether the
     * undated pile is drawn as a drop zone is a structural rendering fact with
     * no server-side flag — the wire ships `undated: []`/`undated: [chips]`,
     * never "and here is whether it is droppable". MEASURED:
     * `MineCalendarGrid.tsx`'s own docblock states the pile "is a zone too and
     * obeys it" (the same direct-child rule as a day cell), and
     * `AgendaHost.tsx` draws its own copy for day/days
     * (`testID="mine-agenda-undated-zone"`). Both are exercised directly:
     * `MineCalendarGrid.test.tsx` (month/week) and `AgendaHost.test.tsx`'s
     * `it('renders the nav, the band, the grid and the undated pile for a
     * single day', …)` (day/days).
     */
    public function test_the_undated_pile_is_a_drop_zone_on_every_mode(): void
    {
        $this->markTestSkipped(
            'Whether the undated pile is a drop zone is client-rendered structure with no prop '
            . 'behind it. Covered by resources/js/ui/app/mine/MineCalendarGrid.tsx (month/week) and '
            . 'resources/js/web/app/mine/AgendaHost.tsx (day/days), and their vitest suites.'
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT, COVERED IN THE CLIENT, DIRECTLY.
     * MEASURED: `MineCalendarGrid.test.tsx:150` —
     * `it('draws data-mine-cal-undated-block and data-mine-cal-undated even
     * with nothing undated (Blade's own block always renders)', …)` — is
     * word-for-word this test's rule, for month/week.
     * `AgendaHost.test.tsx:346` asserts the same block exists for a day with
     * nothing undated. The `is-empty`/`data-empty` marker itself is pinned by
     * `MineCalendarGrid.test.tsx`'s `#4` block
     * (`'#4 — the empty block keeps carrying data-empty …'`).
     */
    public function test_the_pile_is_drawn_even_with_nothing_in_it(): void
    {
        $this->markTestSkipped(
            "Word-for-word covered by MineCalendarGrid.test.tsx:150, it('draws "
            . "data-mine-cal-undated-block and data-mine-cal-undated even with nothing undated "
            . "(Blade's own block always renders)'), and AgendaHost.test.tsx's day-view equivalent."
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT, COVERED IN THE CLIENT, DIRECTLY.
     * MEASURED: `MineAgendaBand.tsx` passes `offerRowMenu` unconditionally to
     * every band chip (`:243`), and `MineAgendaBand.test.tsx:247` —
     * `it('every band chip offers a row menu — agenda.blade.php:197's own
     * rowMenu=true', …)` — pins exactly the band half. The pile's chips share
     * the same underlying chip component (see the undated-pile tests above),
     * so a row menu offered there is the same guarantee, not a second one.
     */
    public function test_the_day_gives_its_band_and_its_pile_the_row_menu(): void
    {
        $this->markTestSkipped(
            "Covered by packages/ui/components/app/mine/MineAgendaBand.tsx (offerRowMenu, unconditional) "
            . "and MineAgendaBand.test.tsx:247, it('every band chip offers a row menu — "
            . "agenda.blade.php:197's own rowMenu=true')."
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT, COVERED IN THE CLIENT. A bar's two
     * grips are `MineCalendarChip.tsx:960-961`'s `segment.starts`/
     * `segment.ends`-gated `View`s (`dataSet={{ mineCalSpanGrip: 'start' }}`),
     * carrying no `tasks-grip` class of any kind — there was never a third
     * handle to wire, and the two that exist are span-specific, not the
     * chip's own. `MineCalendarChip.test.tsx` exercises `grip-start`/
     * `grip-end` directly off `segment.starts`/`.ends`.
     */
    public function test_a_bar_carries_its_own_grips_and_not_the_handle(): void
    {
        $this->markTestSkipped(
            'Covered by resources/js/ui/app/mine/MineCalendarChip.tsx (segment.starts/.ends gate '
            . 'the two span grips, dataSet mineCalSpanGrip) and MineCalendarChip.test.tsx.'
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT, COVERED IN THE CLIENT, DIRECTLY.
     * MEASURED: `MineAgendaBlock.tsx:181` — `showGrips = chip.blockId !== null
     * || (chip.taskId !== null && chip.canEdit)` — draws exactly the top and
     * bottom grips (`gripTop`/`gripBottom`, `:225-228`) and nothing that moves
     * the block. `MineAgendaBlock.test.tsx:228` —
     * `it('a task block with canEdit draws both grips, top then bottom', …)`
     * — pins the two edges; there is no "and nothing else" assertion to write
     * because there is no move-grip prop or element anywhere in the file to
     * assert absent — the component simply never had one.
     */
    public function test_the_agenda_gives_the_block_its_two_edges_and_nothing_else(): void
    {
        $this->markTestSkipped(
            'Covered by packages/ui/components/app/mine/MineAgendaBlock.tsx (showGrips gates top/bottom '
            . "only) and MineAgendaBlock.test.tsx:228, it('a task block with canEdit draws both "
            . "grips, top then bottom')."
        );
    }

    /**
     * ⚠️ DEAD PREMISE — SAME COMPONENT, SAME COVERAGE, FOR THE MULTI-DAY
     * CLOCK. MEASURED: `AgendaHost.tsx` renders `MineAgendaBlock` for BOTH
     * `calendar.mode === 'day'` and `'days'` — there is one component, not
     * two — and `AgendaHost.test.tsx` exercises the `'days'` mode extensively
     * (e.g. its `calendar: { mode: 'days', … }` fixtures throughout). A head
     * drawn there is the identical `MineAgendaBlock`, already covered above.
     */
    public function test_the_multi_day_clock_draws_both_edges_too(): void
    {
        $this->markTestSkipped(
            "Same component as the day view (resources/js/web/app/mine/AgendaHost.tsx renders "
            . "MineAgendaBlock for calendar.mode 'day' and 'days' alike) — covered by "
            . 'MineAgendaBlock.test.tsx, exercised in the "days" mode by AgendaHost.test.tsx.'
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT, COVERED IN THE CLIENT. A block's
     * inner chip and the block's own grips are two different elements in
     * `MineAgendaBlock.tsx`; the chip drawn inside carries no grip of its own
     * for the same reason `test_no_calendar_chip_carries_a_handle()` gives
     * generally — `MineCalendarChip.tsx` never draws a chip-level handle at
     * all, block or no block.
     */
    public function test_a_block_on_the_clock_holds_no_chip_handle(): void
    {
        $this->markTestSkipped(
            'Same guarantee as test_no_calendar_chip_carries_a_handle(): '
            . 'resources/js/ui/app/mine/MineCalendarChip.tsx never draws a chip-level handle, '
            . 'inside a block or out of one. See chipDrag.ts / chipDrag.test.tsx.'
        );
    }

    /**
     * ⚠️ DEAD PREMISE — NO PROP BEHIND IT. There is no third grip to drop:
     * `MineCalendarChip.tsx`'s span segment draws exactly `grip-start`/
     * `grip-end` (see `test_a_bar_carries_its_own_grips_and_not_the_handle()`)
     * and no move affordance of any kind — a touch screen opens the drawer
     * instead, which is `MineCalendarChip.test.tsx`'s / the chip's own press
     * handling, not a grip at all.
     */
    public function test_a_bar_offers_a_finger_no_handle_at_all(): void
    {
        $this->markTestSkipped(
            'No third grip exists to assert absent: resources/js/ui/app/mine/MineCalendarChip.tsx '
            . "draws only the two span grips (see test_a_bar_carries_its_own_grips_and_not_the_"
            . 'handle()) and no move affordance. Covered by MineCalendarChip.test.tsx.'
        );
    }

    /**
     * ⚠️ CONVERTED, FOR REAL. Every client-side grip gate this class names —
     * `MineAgendaBlock.tsx:181`'s `chip.canEdit`, `MineCalendarChip.tsx`'s own
     * equivalent — reads a single fact on a board's own calendar: the
     * page-wide `canEdit`. `CalendarChip::fromTask()` is called with no
     * `$canEdit` of its own here (its own docblock: "a space's calendar has
     * one, so the chip carries no opinion... calendar-dnd.js reads
     * window.TASKS_CAN_EDIT" — now the top-level prop), so THIS is the one
     * fact worth pinning from a controller test: a viewer must be refused it,
     * on every mode a grid or a clock is drawn on.
     *
     * The client's OWN wiring — that a false `canEdit` actually suppresses
     * each grip — is `MineAgendaBlock.test.tsx:246`
     * (`it('… canEdit: false → no grips', …)`) and `MineCalendarChip.test.tsx`
     * 's equivalent; not re-proven here.
     */
    public function test_a_reader_who_may_not_write_is_offered_no_handle(): void
    {
        foreach (['week', 'month', 'day'] as $mode) {
            $props = $this->props($mode, $this->reader);

            $this->assertFalse($props['canEdit'], "the {$mode} view must refuse a viewer the board-wide edit right every grip gates on.");
        }
    }

    /**
     * The flipped board route's Inertia props for one calendar mode.
     *
     * @param string $mode 'week' | 'month' | 'day'
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function props(string $mode, ?User $as = null): array
    {
        $window = match ($mode) {
            'week' => ['week' => '2026-08-17'],
            'month' => ['month' => '2026-08'],
            default => ['day' => '2026-08-19'],
        };

        $url = '/spaces/' . $this->spaceId . '?' . http_build_query(
            ['view' => 'calendar', 'cal' => $mode] + $window
        );

        return $this->actingAs($as ?? $this->owner)->get($url)->assertOk()->inertiaProps();
    }
}
