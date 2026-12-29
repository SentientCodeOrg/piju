<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\HiddenLanes;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Putting a board column away.
 *
 * ⚠️ "LANE", NOT "COLUMN". {@see \App\Services\ColumnPreference} is the LIST's
 * table columns; this is the BOARD's vertical stacks. They share a table
 * because they answer the same question about the same pair of things, and the
 * word is the only thing keeping the two apart in a grep.
 *
 * The cases that matter, and every one of them fails silently:
 *
 *  - a list stored under one grouping must not be read under another, or
 *    hiding "Ada" while grouped by assignee puts a SECTION away;
 *  - writing one grouping must not forget the others;
 *  - the empty string is the unsectioned bucket's REAL key, so any filter on
 *    truthiness makes "No section" the one column nobody can put away;
 *  - and a board id nobody can see must not be storable, or the table becomes a
 *    way to find out which boards exist.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=lanes php artisan test tests/Feature/HiddenLanesTest.php
 */
final class HiddenLanesTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private HiddenLanes $lanes;
    private User $owner;
    private int $spaceId = 0;
    private int $sectionId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->lanes = app(HiddenLanes::class);

        $this->owner = $this->admin('lane-owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();

        // ⚠️ A SECTION AND A TASK, because the cases that render a page need a
        // board with columns on it and a bare space has neither. The endpoint
        // cases below do not care, but a board with no columns draws no ⋯ and
        // would pass an assertion about the menu for entirely the wrong reason.
        $section = $this->spaces->createSection(
            Space::find($this->spaceId),
            'In progress',
            (int) $this->owner->id
        );
        $this->sectionId = (int) $section->id;

        (new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access)))
            ->create(
                $this->spaceId,
                [
                    'title' => 'Something',
                    'section_id' => (int) $section->id,
                    'assignee_id' => (int) $this->owner->id,
                ],
                (int) $this->owner->id
            );
        $this->access->flush();
    }

    /**
     * @param array<int, string> $lanes
     */
    private function hide(User $as, int $spaceId, string $grouping, array $lanes): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($as)->postJson('/preferences/board-lanes', [
            'space_id' => $spaceId,
            'grouping' => $grouping,
            'lanes' => $lanes,
        ]);
    }

    /**
     * ⚠️ THE FIRST WRITE FOR A BOARD, ON A READER WITH NO ROW — and it is
     * asserted as its own case because it is the one that broke. This table's
     * `columns` is `text NOT NULL` with no default, so an `updateOrInsert()`
     * whose values named only `hidden` inserted a row without it and answered
     * 500. Every LATER write took the update path and worked, so a test that
     * hid a column twice, or hid one on a board whose list had been arranged,
     * passed while the feature was unusable for the first person to try it.
     */
    public function test_the_very_first_write_for_a_board_stores_it(): void
    {
        $this->assertDatabaseMissing('column_preferences', [
            'user_id' => (int) $this->owner->id,
            'space_id' => $this->spaceId,
        ]);

        $this->hide($this->owner, $this->spaceId, 'section', ['7'])->assertOk();

        $this->assertSame(
            ['7'],
            $this->lanes->forGrouping((int) $this->owner->id, $this->spaceId, 'section')
        );
    }

    public function test_a_reader_puts_a_column_away_and_it_stays_away(): void
    {
        $this->hide($this->owner, $this->spaceId, 'section', ['7'])->assertOk();

        $this->assertSame(
            ['7'],
            $this->lanes->forGrouping((int) $this->owner->id, $this->spaceId, 'section')
        );
    }

    /**
     * ⚠️ THE WHOLE LIST FOR ONE GROUPING, every time — a "hide this one" write
     * cannot be replayed and two open tabs disagree the moment either uses it.
     */
    public function test_the_whole_list_replaces_the_last_one(): void
    {
        $this->hide($this->owner, $this->spaceId, 'section', ['7', '9'])->assertOk();
        $this->hide($this->owner, $this->spaceId, 'section', ['9'])->assertOk();

        $this->assertSame(
            ['9'],
            $this->lanes->forGrouping((int) $this->owner->id, $this->spaceId, 'section')
        );
    }

    /**
     * ⚠️ HIDING "ADA" MUST NOT PUT A SECTION AWAY. `?group=` redraws the columns
     * as buckets; the two lists are about different things that happen to be
     * drawn in the same place.
     */
    public function test_one_grouping_does_not_read_or_forget_another(): void
    {
        $this->hide($this->owner, $this->spaceId, 'section', ['7'])->assertOk();
        $this->hide($this->owner, $this->spaceId, 'assignee', ['12'])->assertOk();

        $this->assertSame(
            ['7'],
            $this->lanes->forGrouping((int) $this->owner->id, $this->spaceId, 'section')
        );
        $this->assertSame(
            ['12'],
            $this->lanes->forGrouping((int) $this->owner->id, $this->spaceId, 'assignee')
        );
    }

    /**
     * ⚠️ THE UNSECTIONED BUCKET'S KEY IS THE EMPTY STRING — the same answer a
     * drop posts as "put this in no section". `array_filter()` on truthiness
     * anywhere along this path makes "No section" the one column nobody can put
     * away, and nothing else would notice.
     */
    public function test_the_unsectioned_bucket_can_be_put_away(): void
    {
        $this->hide($this->owner, $this->spaceId, 'section', [''])->assertOk();

        $this->assertSame(
            [''],
            $this->lanes->forGrouping((int) $this->owner->id, $this->spaceId, 'section')
        );
    }

    public function test_an_empty_list_forgets_the_grouping(): void
    {
        $this->hide($this->owner, $this->spaceId, 'section', ['7'])->assertOk();
        $this->hide($this->owner, $this->spaceId, 'section', [])->assertOk();

        $this->assertSame(
            [],
            $this->lanes->forGrouping((int) $this->owner->id, $this->spaceId, 'section')
        );
    }

    /**
     * ⚠️ A BOARD NOBODY CAN SEE IS NOT STORABLE, or this table becomes a way to
     * find out which boards exist. The request still succeeds, because failing
     * it would say the same thing — the rule `columns()` already follows.
     */
    public function test_a_board_the_reader_cannot_see_is_dropped_quietly(): void
    {
        $stranger = $this->admin('lane-stranger');
        $this->access->flush();

        $this->hide($stranger, $this->spaceId, 'section', ['7'])->assertOk();

        $this->assertSame(
            [],
            $this->lanes->forGrouping((int) $stranger->id, $this->spaceId, 'section')
        );
    }

    /**
     * ⚠️ AND IT IS THIS READER'S OWN VIEW. Nobody else's board changes, which is
     * why the endpoint asks for no edit right at all.
     */
    public function test_it_changes_nobody_elses_board(): void
    {
        $other = $this->admin('lane-other');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $other->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->hide($this->owner, $this->spaceId, 'section', ['7'])->assertOk();

        $this->assertSame(
            [],
            $this->lanes->forGrouping((int) $other->id, $this->spaceId, 'section')
        );
    }

    /**
     * ⚠️ THE LIST'S OWN ARRANGEMENT SHARES THE ROW and must survive. Writing a
     * fresh row here would throw away what the reader arranged on the other
     * view — which is exactly what an `insert` instead of an `updateOrInsert`
     * would do, and nothing on the board would show it.
     */
    public function test_it_leaves_the_lists_own_column_arrangement_alone(): void
    {
        app(\App\Services\ColumnPreference::class)
            ->remember((int) $this->owner->id, $this->spaceId, ['due', 'assignee']);

        $this->hide($this->owner, $this->spaceId, 'section', ['7'])->assertOk();

        $kept = app(\App\Services\ColumnPreference::class)->resolve(
            (int) $this->owner->id,
            $this->spaceId,
            ['due', 'assignee', 'labels']
        );

        $this->assertNotSame([], $kept);
    }

    // ----------------------------------------------------------- the decoder

    public function test_rubbish_in_the_column_decodes_to_nothing(): void
    {
        $this->assertSame([], HiddenLanes::decode(''));
        $this->assertSame([], HiddenLanes::decode('not json'));
        $this->assertSame([], HiddenLanes::decode('"a string"'));
        $this->assertSame([], HiddenLanes::decode('{"section": "not a list"}'));
    }

    public function test_a_repeated_lane_is_stored_once(): void
    {
        $this->assertSame(
            ['section' => ['7']],
            HiddenLanes::decode('{"section": ["7", "7"]}')
        );
    }

    /**
     * ⚠️ THE CAP EVICTS THE OLDEST, NOT THE WRITE THAT WAS JUST MADE. The
     * grouping key can be `field.<id>`, so the set of them grows with a board's
     * custom fields and the ceiling is reachable. It used to be applied by
     * `encode()` alone, taking the FIRST MAX_GROUPINGS in insertion order — and
     * `remember()` appends, so the entry the reader had just asked for was
     * precisely the one dropped. The column went away on screen, the POST
     * answered 200, and it was back on the next load with nothing logged.
     */
    public function test_the_grouping_just_written_survives_the_cap(): void
    {
        for ($n = 0; $n < HiddenLanes::MAX_GROUPINGS; $n++) {
            $this->hide($this->owner, $this->spaceId, 'field.' . $n, ['1'])
                ->assertOk();
        }

        $this->hide($this->owner, $this->spaceId, 'section', ['3'])->assertOk();

        $all = $this->lanes->resolve((int) $this->owner->id, $this->spaceId);

        $this->assertCount(HiddenLanes::MAX_GROUPINGS, $all);
        $this->assertSame(['3'], $all['section'] ?? []);
        // The oldest is what made room for it.
        $this->assertArrayNotHasKey('field.0', $all);
    }

    /**
     * ⚠️ MY TASKS WRITES UNDER ITS PERSONAL BOARD'S ID, AND SO MUST READ.
     * `my-tasks.blade.php` publishes `window.TASKS_SPACE_ID = $space->id` — the
     * reader's own board — so board-lanes.js posts its hides there, while the
     * controller read space `0`, which nothing ever writes. The column went
     * away, the request answered 200, and it was back on the next load; the
     * hide then turned up on the personal board's OWN page, which nobody had
     * tidied. Both halves are asserted here because either one alone passes.
     */
    public function test_my_tasks_reads_the_board_it_writes(): void
    {
        $personalId = (int) app(TaskSpaceService::class)
            ->personalFor((int) $this->owner->id)->id;
        $this->access->flush();

        $this->hide($this->owner, $personalId, 'section', ['4'])->assertOk();

        $this->assertSame(
            ['4'],
            $this->lanes->forGrouping((int) $this->owner->id, $personalId, 'section')
        );
        $this->assertSame(
            [],
            $this->lanes->forGrouping((int) $this->owner->id, 0, 'section')
        );

        // ⚠️ THE WIRE DATA, NOT THE MARKUP. What went wrong was the id the page
        // READS with, and asserting a rendered column would make this test
        // depend on My tasks having a board with columns on it — a fixture
        // about something else entirely, and the reason the first version of
        // this case failed for a reason that had nothing to do with the bug.
        //
        // ⚠️ `inertiaProps`, NOT `assertViewHas` — `/mine` answers Inertia
        // unconditionally now (the Blade page is deleted), so there is no
        // shared View data left to read; `hiddenLanes` rides the same key on
        // the Inertia wire instead ({@see \App\Http\Controllers\MyTasksController::mine()}'s
        // own `$props['hiddenLanes']`, carried through unchanged by
        // {@see \App\Services\MineWire::forView()}).
        $this->actingAs($this->owner)->get(route('app.mine', ['view' => 'board']))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Mine', false)
                ->where('hiddenLanes', ['4']));
    }

    /**
     * ⚠️ A VIEWER MAY PUT A COLUMN AWAY, and the menu that carries it is drawn
     * on every column whatever they may edit. Hiding one changes this reader's
     * view and nobody else's board, so it asks for no right — which is why the
     * endpoint tests none. The BUTTON was gated on `$columnMoves || $canEdit`
     * anyway, and `$columnMoves` is false on every column of a grouped board,
     * so the whole ⋯ disappeared for exactly the two readers who want it most:
     * somebody with view-only access, and anybody at all grouping by assignee.
     */
    public function test_a_viewer_is_offered_the_column_menu(): void
    {
        $viewer = $this->admin('lane-viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $props = $this->actingAs($viewer)
            ->get(route('app.show', ['space' => $this->spaceId]))
            ->assertOk()
            ->inertiaProps();

        // No edit right at all — `mayMoveColumns` (BoardHost.tsx:970) ANDs
        // against exactly this, so Move can never be offered to this reader.
        $this->assertFalse($props['canEdit']);

        // And a real column exists for a Hide press to name — not a
        // placeholder.
        $this->assertContains((string) $this->sectionId, $props['laneOrder']);
        $section = collect($props['sections'])->firstWhere('id', $this->sectionId);
        $this->assertNotNull($section, 'the section must have a wire row of its own to hide.');

        $this->markTestSkipped(
            'the menu itself is client-rendered, unconditionally — no prop says "offer the menu"; '
            . 'MineColumnMenu always draws the ⋯ trigger and the Hide row, gating only the Move group '
            . 'on mayMoveColumns (canEdit && isSectionGrouping && !mineFiltersNarrow, BoardHost.tsx:970). '
            . 'That the ⋯ and Hide survive for exactly this fixture — a viewer, canEdit: false — while '
            . 'Move does not, is pinned in '
            . 'packages/ui/__tests__/app/mine/MineBoardColumn.test.tsx:271-280 ("the restrictive '
            . 'fixture — a viewer, the non-negotiable §6 gate test" / "STILL sees the ⋯ and the Hide '
            . 'item"). This test now only pins the server-side half: the reader has no edit right, and '
            . 'the column the menu would act on is real.'
        );
    }

    /**
     * ⚠️ AND ON A GROUPED BOARD, where no column is a section at all. Every
     * bucket there is derived — an assignee, a deadline window, a field choice
     * — so nothing can be MOVED, which is what used to take the menu away.
     */
    public function test_a_grouped_board_still_offers_the_hide(): void
    {
        $props = $this->actingAs($this->owner)
            ->get(route('app.show', ['space' => $this->spaceId]) . '?group=assignee')
            ->assertOk()
            ->inertiaProps();

        // Not section grouping — `isSectionGrouping` is false, so
        // `mayMoveColumns` (BoardHost.tsx) is false REGARDLESS of `canEdit`,
        // which is true here (the owner).
        $this->assertSame('assignee', $props['grouping']['key']);
        $this->assertTrue($props['canEdit']);

        // And there is a real derived lane for Hide to act on.
        $this->assertNotEmpty($props['laneOrder']);

        $this->markTestSkipped(
            'menu rendering is client-side and unconditional (see the sibling '
            . 'test_a_viewer_is_offered_the_column_menu\'s own finding). That Hide survives a derived '
            . 'grouping while Move does not is pinned in '
            . 'packages/ui/__tests__/app/mine/MineColumnMenu.test.tsx:93-97 ("STILL present when '
            . 'columnMoves is false — a viewer, or a board grouped by assignee/deadline/field, still '
            . 'sees Hide") and '
            . 'resources/js/web/app/mine/__tests__/BoardHost.test.tsx:666-671 (N8: mayMoveColumns is '
            . 'false under a derived grouping, even when editable and unfiltered).'
        );
    }
}
