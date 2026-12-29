<?php

namespace Tests\Feature;

use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\SectionDuplicator;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * What a section is FOR, written under its name.
 *
 * ⚠️ EVERY CASE HERE IS ONE THAT WOULD NOT ERROR. A description saved through
 * the rename endpoint would work and quietly revert somebody's rename; a
 * rename that filled the description column with nothing would work and quietly
 * empty it; an empty box stored as `''` rather than `null` would work and leave
 * a column that no longer offers "Add description" and has nothing to show. The
 * endpoint refuses almost nothing — what it has to get right is which state it
 * is in afterwards.
 *
 * The rule the route exists for, restated: `sections/{section}/update` shares
 * SectionRequest with CREATE, so `name` is required there. Folding a
 * description into it makes every description save post a name — a rename race
 * between two readers, one typing in the heading and one writing underneath it.
 * {@see \App\Http\Controllers\SpaceSettingsController::setSectionLimit()} made
 * the argument first; this is the second time, which is what makes it the rule.
 *
 * See dev-docs/2026-09-04-pijuapp-section-descriptions.md.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=desc php artisan test tests/Feature/SectionDescriptionTest.php
 */
final class SectionDescriptionTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('desc-owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------- helpers

    private function section(string $name = 'In progress'): Section
    {
        return $this->spaces->createSection(Space::find($this->spaceId), $name, (int) $this->owner->id);
    }

    /**
     * @param array<string, mixed> $payload
     */
    private function describe(User $as, int $sectionId, array $payload): TestResponse
    {
        return $this->actingAs($as)
            ->postJson('/sections/' . $sectionId . '/description', $payload);
    }

    // --------------------------------------------------------------- cases

    public function test_an_editor_writes_what_the_column_is_for(): void
    {
        $section = $this->section();

        $response = $this->describe($this->owner, (int) $section->id, [
            'description' => 'Only what somebody is actually touching this week.',
        ]);

        $response->assertOk();
        $this->assertTrue($response->json('success'));
        $this->assertSame(
            'Only what somebody is actually touching this week.',
            $response->json('description')
        );

        $this->assertSame(
            'Only what somebody is actually touching this week.',
            (string) Section::find($section->id)->description
        );
    }

    /**
     * ⚠️ ANSWERED BACK, NOT ASSUMED. The service trims, so what was stored is
     * not what was sent — and three views draw what came back. A surface
     * painting the sent text would disagree with the next reload.
     */
    public function test_the_stored_description_is_what_comes_back_and_it_is_trimmed(): void
    {
        $section = $this->section();

        $response = $this->describe($this->owner, (int) $section->id, [
            'description' => "   The work in review.\n ",
        ]);

        $response->assertOk();
        $this->assertSame('The work in review.', $response->json('description'));
        $this->assertSame('The work in review.', (string) Section::find($section->id)->description);
    }

    /**
     * ⚠️ ONE EMPTINESS, NOT TWO. "Add description" is drawn for a section with
     * nothing to say; a stored `''` is a section that would offer the prompt in
     * some readings and a blank paragraph in others.
     */
    public function test_an_emptied_box_is_stored_as_no_description_at_all(): void
    {
        $section = $this->section();
        $this->describe($this->owner, (int) $section->id, ['description' => 'Something.'])->assertOk();

        $response = $this->describe($this->owner, (int) $section->id, ['description' => '   ']);

        $response->assertOk();
        $this->assertSame('', $response->json('description'));
        $this->assertNull(Section::find($section->id)->description);
    }

    /**
     * The same, for a caller that sends no key at all — which is what a client
     * clearing the field does once ConvertEmptyStringsToNull has been through
     * the payload.
     */
    public function test_a_missing_key_clears_it_too(): void
    {
        $section = $this->section();
        $this->describe($this->owner, (int) $section->id, ['description' => 'Something.'])->assertOk();

        $this->describe($this->owner, (int) $section->id, [])->assertOk();

        $this->assertNull(Section::find($section->id)->description);
    }

    public function test_a_description_past_the_ceiling_is_refused(): void
    {
        $section = $this->section();

        $response = $this->describe($this->owner, (int) $section->id, [
            'description' => str_repeat('a', TaskSpaceService::MAX_SECTION_DESCRIPTION + 1),
        ]);

        $response->assertStatus(422);
        $this->assertNull(Section::find($section->id)->description);
    }

    /**
     * ⚠️ THE WHOLE REASON THE ROUTE IS ITS OWN. `updateSection()` fills from an
     * allowlist that does not name `description`, so a rename arriving without
     * one cannot clear one — the bug space-identity.js had to write a paragraph
     * about avoiding.
     */
    public function test_renaming_the_section_does_not_clear_its_description(): void
    {
        $section = $this->section('To do');
        $this->describe($this->owner, (int) $section->id, ['description' => 'The backlog.'])->assertOk();

        $this->actingAs($this->owner)
            ->postJson('/sections/' . $section->id . '/update', ['name' => 'Backlog'])
            ->assertOk();

        $fresh = Section::find($section->id);
        $this->assertSame('Backlog', (string) $fresh->name);
        $this->assertSame('The backlog.', (string) $fresh->description);
    }

    /**
     * And the other direction: writing a description leaves the name alone,
     * which is what a shared endpoint could not have promised.
     */
    public function test_writing_a_description_does_not_touch_the_name(): void
    {
        $section = $this->section('In progress');

        $this->describe($this->owner, (int) $section->id, ['description' => 'Being worked on.'])->assertOk();

        $this->assertSame('In progress', (string) Section::find($section->id)->name);
    }

    /**
     * ⚠️ THE EDITOR'S RIGHT, NOT THE OWNER'S — and a viewer holds neither.
     * Sections are the editor's throughout this product.
     */
    public function test_a_viewer_may_not_write_one(): void
    {
        $section = $this->section();
        $viewer = $this->admin('desc-viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->describe($viewer, (int) $section->id, ['description' => 'Mine now.']);

        $this->assertContains($response->status(), [403, 422]);
        $this->assertNull(Section::find($section->id)->description);
    }

    /**
     * ⚠️ A 404, NOT A 403. Answering "you may not write there" about a board
     * they cannot see would confirm it exists — `findSectionOr404()`'s own
     * rule, and the one every section endpoint resolves through.
     */
    public function test_a_section_on_an_invisible_board_is_a_404(): void
    {
        $section = $this->section();
        $stranger = $this->admin('desc-stranger');
        $this->access->flush();

        $this->describe($stranger, (int) $section->id, ['description' => 'Mine now.'])
            ->assertStatus(404);

        $this->assertNull(Section::find($section->id)->description);
    }

    // ------------------------------------------------------------- colour

    public function test_an_editor_gives_a_section_a_colour_from_the_palette(): void
    {
        $section = $this->section();

        $response = $this->actingAs($this->owner)
            ->postJson('/sections/' . $section->id . '/colour', ['color' => '#14b8a6']);

        $response->assertOk();
        $this->assertSame('#14b8a6', $response->json('color'));
        $this->assertSame('#14b8a6', (string) Section::find($section->id)->color);
    }

    /**
     * ⚠️ THE PALETTE IS THE RULE, NOT "ANY HEX". This value reaches a `style`
     * attribute in four views, where a semicolon opens a second declaration
     * that escaping does not stop — so the request refuses anything the product
     * does not offer rather than storing it and trusting four templates.
     */
    public function test_a_colour_outside_the_palette_is_refused(): void
    {
        $section = $this->section();

        $this->actingAs($this->owner)
            ->postJson('/sections/' . $section->id . '/colour', ['color' => '#123456'])
            ->assertStatus(422);

        $this->assertNull(Section::find($section->id)->color);
    }

    /**
     * And the half no request can reach. A console, an import or a stale form
     * that gets a value past validation still cannot put an unknown string in
     * front of a stylesheet: the service stores no colour rather than that one.
     */
    public function test_the_service_refuses_an_unknown_colour_on_its_own(): void
    {
        $section = $this->section();

        $this->spaces->setSectionColour($section, 'red; background: url(x)', (int) $this->owner->id);

        $this->assertNull(Section::find($section->id)->color);
    }

    /**
     * ⚠️ NO COLOUR IS THE STATE EVERY SECTION STARTS IN and one somebody may
     * go back to — the same argument the description makes about an emptied
     * box.
     */
    public function test_a_colour_can_be_taken_off_again(): void
    {
        $section = $this->section();
        $this->spaces->setSectionColour($section, '#ef4444', (int) $this->owner->id);

        $response = $this->actingAs($this->owner)
            ->postJson('/sections/' . $section->id . '/colour', ['color' => null]);

        $response->assertOk();
        $this->assertSame('', $response->json('color'));
        $this->assertNull(Section::find($section->id)->color);
    }

    /**
     * ⚠️ THE THIRD ENDPOINT, AND THE THIRD TIME THE SAME RULE MATTERS. A
     * recolour must not carry a name, or two readers — one renaming, one
     * recolouring from a page loaded a minute ago — silently revert each other.
     */
    public function test_a_recolour_leaves_the_name_and_the_description_alone(): void
    {
        $section = $this->section('To do');
        $this->describe($this->owner, (int) $section->id, ['description' => 'The backlog.'])->assertOk();

        $this->actingAs($this->owner)
            ->postJson('/sections/' . $section->id . '/colour', ['color' => '#84cc16'])
            ->assertOk();

        $fresh = Section::find($section->id);
        $this->assertSame('To do', (string) $fresh->name);
        $this->assertSame('The backlog.', (string) $fresh->description);
    }

    public function test_a_viewer_may_not_recolour_a_section(): void
    {
        $section = $this->section();
        $viewer = $this->admin('colour-viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->actingAs($viewer)
            ->postJson('/sections/' . $section->id . '/colour', ['color' => '#ef4444']);

        $this->assertContains($response->status(), [403, 422]);
        $this->assertNull(Section::find($section->id)->color);
    }

    /**
     * ⚠️ A DESCRIPTION IS A LABEL AND THE DONE FLAG IS A RULE, which is why one
     * travels with a copy and the other does not. A copied column stands for
     * the same thing its source stands for; "dropping here finishes it" is a
     * statement about work nobody has done yet.
     */
    public function test_a_duplicate_carries_the_description_and_still_leaves_the_done_flag_behind(): void
    {
        $section = $this->spaces->createSection(
            Space::find($this->spaceId),
            'Done',
            (int) $this->owner->id,
            true
        );
        $this->describe($this->owner, (int) $section->id, ['description' => 'Shipped and forgotten.'])->assertOk();
        $this->spaces->setSectionColour(Section::find($section->id), '#f59e0b', (int) $this->owner->id);
        $this->access->flush();

        $copy = app(SectionDuplicator::class)->duplicate(
            Section::find($section->id),
            Space::find($this->spaceId),
            'Done (copy)',
            false,
            [],
            null,
            (int) $this->owner->id
        );

        $this->assertSame('Shipped and forgotten.', (string) $copy->description);
        // The colour travels for the same reason the description does.
        $this->assertSame('#f59e0b', (string) $copy->color);
        $this->assertFalse((bool) $copy->is_done_section);
    }
}
