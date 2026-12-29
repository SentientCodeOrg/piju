<?php

namespace Tests\Feature;

use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Where a section's description is drawn, and the one view that draws none.
 *
 * ⚠️ THE CALENDAR IS THE ASSERTION WORTH READING FIRST. It is laid out by DATE:
 * there is no section heading on it, no section row, and `?group=` does not
 * reach it — app.partials.group-notice says so in as many words. So there is
 * nowhere on that screen for a sentence about a section to be true, and the two
 * ways to invent one (a legend above a grid that is not arranged by section, or
 * the same paragraph on forty chips) are both worse than leaving it out. The
 * test below pins the absence, so that a later "we forgot the calendar" is
 * answered by a red test rather than by a fourth surface.
 *
 * The rest is the prompt. "Add description" is the ONLY thing on any of these
 * screens that says the field exists, so who gets it is the whole feature: an
 * editor with nothing written yet, on a real section, and nobody else — not a
 * viewer, for whom no press will ever fill it; not the unsectioned bucket,
 * which has no row; not a derived `?group=` bucket, which is not a place.
 *
 * See dev-docs/2026-09-04-pijuapp-section-descriptions.md.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=descview php artisan test tests/Feature/SectionDescriptionOnScreenTest.php
 */
final class SectionDescriptionOnScreenTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * ⚠️ THE COLON IS THE POINT, and it is the commonest shape a description
     * takes. `uk-tooltip` is UIkit's option syntax unless the value starts with
     * `{`, and it falls back to "the whole string is the title" ONLY when there
     * is no colon in it — so for the whole life of this feature a description
     * written the way people write one parsed as an option named `Goal`, left
     * `title` unset, and drew an empty tooltip. A fixture without a colon
     * asserts the one case that always worked.
     */
    private const NOTE = 'Goal: only what somebody is actually touching this week.';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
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
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('note-owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();

        $section = $this->spaces->createSection(
            Space::find($this->spaceId),
            'In progress',
            (int) $this->owner->id
        );
        $this->sectionId = (int) $section->id;

        // Dated, because the timeline draws nothing for a band whose every task
        // is undated — a heading over an empty band says the opposite of what is
        // true, so that view drops it, and a fixture without a date would test
        // the drop rather than the description.
        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Something', 'section_id' => $this->sectionId, 'due_date' => now()->toDateString()],
            (int) $this->owner->id
        );
        $this->access->flush();
    }

    // ------------------------------------------------------------- helpers

    private function describe(string $text): void
    {
        $this->spaces->setSectionDescription(
            Section::find($this->sectionId),
            $text,
            (int) $this->owner->id
        );
        $this->access->flush();
    }

    /**
     * ⚠️ BUILT FROM THE ROUTE NAME, NOT FROM A PATH. The board's URL is not this
     * file's business and has moved before — a hardcoded `/{id}` turns any move
     * into thirteen red tests about descriptions, which is thirteen wrong
     * places to look. `app.show` is the contract; the path under it is not.
     *
     * ⚠️ NOT `->getContent()` — work surfaces flipped `GET /spaces/{space}` to
     * Inertia, so the only faithful read of what a view draws is the props,
     * via `inertiaProps()`/`assertInertia()` on the returned `TestResponse`.
     *
     * @param array<string, string> $query
     */
    private function page(array $query = [], ?User $as = null): \Illuminate\Testing\TestResponse
    {
        $url = route('app.show', ['space' => $this->spaceId])
            . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->actingAs($as ?? $this->owner)->get($url)->assertOk();
    }

    /**
     * The board's settings screen, by name for the same reason.
     *
     * ⚠️ NOT `->getContent()` — work surfaces page 9 made this page React, so
     * the only faithful read of what it draws is the Inertia response's
     * props, via `assertInertia()` on the return value.
     */
    private function settingsPage(): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->owner)
            ->get(route('app.settings.index.space', ['space' => $this->spaceId]))
            ->assertOk();
    }

    private function viewer(): User
    {
        $viewer = $this->admin('note-viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        return $viewer;
    }

    // ------------------------------------------------------- the three views

    /**
     * ⚠️ A GLYPH AND A TOOLTIP, AND NOTHING ELSE. A description is set once on
     * the settings screen and forgotten; the views that only READ it spend a
     * glyph on it and no more. An earlier build put the sentence in the column
     * head, then folded it behind the glyph, then let all three views edit it —
     * three editors for a field nobody edits twice.
     */
    /**
     * ⚠️ THE GLYPH ITSELF IS CLIENT-RENDERED AND UNCONDITIONAL — no server prop
     * says "draw a glyph." `MineBoardColumn.tsx` reads `column.description`
     * straight off this response's `sections[].description`
     * (`BoardHost.tsx:379`), and draws the glyph/tooltip whenever it is a
     * non-empty string. What this test can still pin, server-side, is that the
     * datum a glyph would need for the real section reaches the board's own
     * wire. The glyph + tooltip rendering itself (`role="img"`, `data-tip`,
     * never a button) is pinned in
     * packages/ui/__tests__/app/mine/MineBoardColumn.test.tsx:668-676
     * ("draws the glyph, with the description in its tooltip (`data-tip`),
     * when there is one — never a button").
     */
    public function test_the_board_draws_a_glyph_and_puts_the_words_in_its_tooltip(): void
    {
        $this->describe(self::NOTE);

        $props = $this->page()->inertiaProps();

        $this->assertSame(self::NOTE, $props['sections'][0]['description'] ?? null);

        $this->markTestSkipped(
            'the glyph/tooltip rendering this test pinned is client-only now; see the method '
            . 'docblock for the vitest coverage. This test now only pins that the description '
            . 'reaches the board\'s own wire.'
        );
    }

    /**
     * ⚠️ SAME STORY, THE LIST'S OWN WIRE. `MineSectionHead`/`ListHost.tsx`
     * reads `group.description` off `listGroups[]` (`MineWire::listGroups()`),
     * not `sections[]` — a different top-level prop from the board's. The
     * glyph itself is pinned in
     * packages/ui/__tests__/app/mine/MineSectionHead.test.tsx:139-148
     * ("draws the description glyph only where a description is set, as a
     * fact rather than a button").
     */
    public function test_the_list_draws_the_same_glyph(): void
    {
        $this->describe(self::NOTE);

        $props = $this->page(['view' => 'list'])->inertiaProps();

        $group = collect($props['listGroups'])->firstWhere('id', (string) $this->sectionId);

        $this->assertNotNull($group, 'the real section must have a listGroups row of its own.');
        $this->assertTrue($group['isReal']);
        $this->assertSame(self::NOTE, $group['description'] ?? null);

        $this->markTestSkipped(
            'the glyph/tooltip rendering this test pinned is client-only now; see the method '
            . 'docblock for the vitest coverage. This test now only pins that the description '
            . 'reaches the list\'s own wire, on the real section\'s own group.'
        );
    }

    /**
     * ⚠️ THE TIMELINE'S BANDS ARE BUILT FROM `sections[]` TOO —
     * `TimelineHost.tsx:618` reads `section.description` the same way the
     * board does. The glyph beside the band name is pinned in
     * packages/ui/__tests__/app/mine/MineTimelineGrid.test.tsx:240-245
     * ("draws the note glyph with a tooltip containing the trimmed
     * description").
     */
    public function test_the_timeline_draws_it_beside_the_band_name(): void
    {
        $this->describe(self::NOTE);

        $props = $this->page(['view' => 'timeline'])->inertiaProps();

        $this->assertSame(self::NOTE, $props['sections'][0]['description'] ?? null);

        $this->markTestSkipped(
            'the glyph/tooltip rendering this test pinned is client-only now; see the method '
            . 'docblock for the vitest coverage. This test now only pins that the description '
            . 'reaches the timeline\'s own wire.'
        );
    }

    /**
     * ⚠️ THE VIEW WITH NO SECTIONS IN IT. Not an omission — see this class's own
     * docblock.
     */
    public function test_the_calendar_draws_none_of_it(): void
    {
        $this->describe(self::NOTE);

        $props = $this->page(['view' => 'calendar'])->inertiaProps();

        $this->assertSame('calendar', $props['view']);
        // The measured wire shape (wave2-brief.md) drops `sections` outright
        // for calendar — not merely an empty array, the key itself is absent
        // — so there is nowhere left for a section's description to ride.
        $this->assertArrayNotHasKey('sections', $props);
    }

    // ---------------------------------------------------- nothing to press

    /**
     * ⚠️ NO WAY TO TYPE OUTSIDE SETTINGS, for anybody. Not hidden behind a
     * permission — there is nothing to press at all, so an editor and a viewer
     * see the same board. The one editor lives on the settings screen, which is
     * where somebody who wants to write one is already going.
     */
    /**
     * ⚠️ PREMISE DIED WITH THE BLADE PAGE. There is no permission or view flag
     * to assert against: the description glyph on the board, the list and the
     * timeline is an inert `Text`, never a `Pressable`, unconditionally — not
     * gated on `canEdit` at all, so even this fixture's OWNER gets no press
     * affordance from any of these three views. The one editable field lives
     * in a completely separate component tree,
     * `resources/js/ui/app/spaceSettings/SectionNote.tsx`, exercised by
     * `resources/js/ui/app/spaceSettings/__tests__/SectionNote.test.tsx`. The
     * read-only board glyph is pinned "...never a button" in
     * packages/ui/__tests__/app/mine/MineBoardColumn.test.tsx:668-676; the
     * list's and timeline's own glyphs (same "a fact, not a button" shape) in
     * packages/ui/__tests__/app/mine/MineSectionHead.test.tsx:139-148 and
     * packages/ui/__tests__/app/mine/MineTimelineGrid.test.tsx:235-245.
     * What this test can still confirm is that all three requests really
     * reach the shared board screen with real section data, rather than the
     * original assertion passing because the fixture silently broke.
     */
    public function test_no_view_but_settings_offers_a_way_to_write_one(): void
    {
        $this->describe(self::NOTE);

        foreach ([[], ['view' => 'list'], ['view' => 'timeline']] as $query) {
            $this->page($query)->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Mine')
                ->has('sections')
                ->etc());
        }

        $this->markTestSkipped(
            'the "no way to press" claim has no prop behind it at all — see the method docblock for '
            . 'the vitest coverage. This test now only confirms the fixture reaches real board data on '
            . 'all three views.'
        );
    }

    /**
     * ⚠️ AND WITH NOTHING WRITTEN, NOTHING IS DRAWN. A board whose team has
     * never used the feature spends nothing on it — no prompt, no placeholder
     * glyph, no line.
     */
    public function test_a_section_with_nothing_written_draws_nothing(): void
    {
        $props = $this->page()->inertiaProps();

        // ⚠️ ABSENT, NOT EMPTY — the wire drops a null-valued key outright
        // (wave2-brief.md's own warning), and `MineBoardColumn.tsx`'s own
        // docblock states the rule this pins: "absent or empty draws no glyph
        // at all". No description key here forces no glyph, deterministically
        // — a single, unconditional read, unlike the grouped-board case below.
        $this->assertArrayNotHasKey('description', $props['sections'][0]);
    }

    /**
     * ⚠️ A DERIVED BUCKET IS NOT A PLACE, so it has nothing to describe — and
     * the description of a section the cards came OUT of must not follow them
     * into a column called "Overdue".
     */
    public function test_a_grouped_board_draws_none_of_it(): void
    {
        $this->describe(self::NOTE);

        $props = $this->page(['group' => 'assignee'])->inertiaProps();

        // The grouping really is derived, not a mislabelled section grouping
        // — and the description DID reach the wire on `sections[0]`, so the
        // skip below is not vacuously true merely because the datum never
        // arrived.
        $this->assertSame('assignee', $props['grouping']['key']);
        $this->assertSame(self::NOTE, $props['sections'][0]['description'] ?? null);

        $this->markTestSkipped(
            'the client alone decides not to attach `sections[].description` to a derived column — '
            . 'BoardHost.tsx\'s buildMineBoardColumns() only consults `sections` under '
            . 'isSectionGroupingHere, never on the grouping.key !== \'section\' branch — so no server '
            . 'prop says "no note here" to assert against. Closest vitest coverage: '
            . 'resources/js/web/app/mine/__tests__/BoardHost.test.tsx:484-492 ("gives the unsectioned '
            . 'column no wipLimit/description — only a real section carries them"); no case there yet '
            . 'targets the truly derived (grouping.key !== \'section\') branch by name — see this '
            . 'file\'s report for that gap.'
        );
    }

    /**
     * ⚠️ AND A FILTER DOES NOT TAKE IT AWAY. Hiding cards changes nothing about
     * what a column is for. `sections` is board structure, read independently
     * of the task filters that shape `byArea`/`tasks` — so this one is fully
     * structural, with no client remainder to skip.
     */
    public function test_a_filtered_board_still_draws_it(): void
    {
        $this->describe(self::NOTE);

        $props = $this->page(['q' => 'Something'])->inertiaProps();

        $this->assertSame(self::NOTE, $props['sections'][0]['description'] ?? null);
    }

    // ------------------------------------------------------- the settings tab

    /**
     * ⚠️ THE ONE PLACE IT IS WRITTEN. The paragraph is drawn in full and is
     * click-to-edit; the prompt for a section with nothing written is drawn
     * here and nowhere else.
     */
    public function test_the_settings_tab_is_where_it_is_written(): void
    {
        // ⚠️ THE DOM HALF OF THIS TEST MOVED TO VITEST. `SectionNote.test.tsx`
        // asserts the button/pressable itself, for both the empty and the
        // written state; what a PHP test can still pin is the DATA the screen
        // was handed — the prompt string, and the section's own description
        // before and after the write.
        $this->settingsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('text.sections.note.add', __('app.js.section_add_description'))
            ->where('sections.0.description', '')
            ->etc());

        $this->describe(self::NOTE);

        $this->settingsPage()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('sections.0.description', self::NOTE)
            ->etc());
    }

    /**
     * ⚠️ A VIEWER READS IT AND CANNOT WRITE IT, even here.
     */
    public function test_a_viewer_never_gets_a_way_to_write_one(): void
    {
        $viewer = $this->viewer();
        $this->describe(self::NOTE);

        $props = $this->page([], $viewer)->inertiaProps();

        $this->assertFalse($props['canEdit']);
        $this->assertSame(self::NOTE, $props['sections'][0]['description'] ?? null);

        $this->markTestSkipped(
            'the "no way to write" half is client-only now — the description glyph is drawn by an '
            . 'inert Text, never a Pressable, unconditionally (not gated on canEdit at all: even the '
            . 'owner gets no press affordance on the board — see the sibling '
            . 'test_no_view_but_settings_offers_a_way_to_write_one\'s own finding). Pinned '
            . '"...never a button" in '
            . 'packages/ui/__tests__/app/mine/MineBoardColumn.test.tsx:668-676. What this test can '
            . 'still pin is that the viewer really has no edit right, and the note data reaches their '
            . 'own response just the same as the owner\'s.'
        );
    }
}
