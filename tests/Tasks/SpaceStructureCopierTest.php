<?php

namespace Tests\Tasks;

use App\Models\FieldDefinition;
use App\Models\Label;
use App\Models\SavedView;
use App\Models\Section;
use App\Models\Space;
use App\Models\User;
use App\Services\SpaceStructureCopier;
use App\Services\SpaceTabs;
use App\Services\TaskAccessService;
use App\Services\TaskFieldService;
use App\Services\TaskFieldTemplates;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskSavedViewService;
use App\Services\TaskSort;
use App\Services\TaskSpaceService;
use App\Services\ViewState;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Capturing and applying board vocabulary with no tasks.
 *
 * @see \App\Services\SpaceStructureCopier
 * @see dev-docs/2026-09-21-space-duplicate-and-templates.md
 */
final class SpaceStructureCopierTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskFieldService $fields;
    private TaskSavedViewService $views;
    private SpaceTabs $tabs;
    private SpaceStructureCopier $copier;

    private User $owner;
    private Space $source;
    private Space $target;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->fields = app(TaskFieldService::class);
        $this->views = app(TaskSavedViewService::class);
        $this->tabs = app(SpaceTabs::class);
        $this->copier = app(SpaceStructureCopier::class);

        $this->owner = $this->admin('structure-owner');
        $this->access->flush();

        $this->source = $this->spaces->create(['name' => 'Source'], (int) $this->owner->id);
        $this->target = $this->spaces->create(['name' => 'Target'], (int) $this->owner->id);
        $this->access->flush();
    }

    public function test_capture_with_no_parts_argument_includes_every_part(): void
    {
        $snap = $this->copier->capture($this->source);

        $this->assertSame(SpaceStructureCopier::PARTS, $snap['parts']);
        $this->assertArrayHasKey('sections', $snap);
        $this->assertArrayHasKey('labels', $snap);
        $this->assertArrayHasKey('fields', $snap);
        $this->assertArrayHasKey('saved_views', $snap);
        $this->assertArrayHasKey('tabs', $snap);
    }

    public function test_part_selection_omits_other_keys_from_the_snapshot(): void
    {
        $this->spaces->createSection($this->source, 'Prep', (int) $this->owner->id);
        $this->spaces->createLabel($this->source, 'Urgent', '#ef4444', (int) $this->owner->id);

        $snap = $this->copier->capture($this->source, ['sections']);

        $this->assertSame(['sections'], $snap['parts']);
        $this->assertCount(1, $snap['sections']);
        $this->assertArrayNotHasKey('labels', $snap);
        $this->assertArrayNotHasKey('fields', $snap);
    }

    public function test_apply_copies_sections_labels_fields_views_and_tabs(): void
    {
        $section = $this->spaces->createSection($this->source, 'Prep', (int) $this->owner->id, true);
        $this->spaces->setSectionDescription($section, 'Get ready', (int) $this->owner->id);
        $this->spaces->setSectionLimit($section, 5, (int) $this->owner->id);

        $label = $this->spaces->createLabel($this->source, 'Urgent', '#ef4444', (int) $this->owner->id);

        $field = $this->fields->create($this->source, [
            'name' => 'Stage',
            'type' => FieldDefinition::TYPE_SELECT,
            'template_key' => TaskFieldTemplates::STATUS,
            'options' => [
                ['label' => 'Open', 'color' => '#94a3b8'],
                ['label' => 'Done', 'color' => '#22c55e'],
            ],
        ], (int) $this->owner->id);

        $this->views->create((int) $this->source->id, (int) $this->owner->id, 'My overdue', 'list', [
            'assignee' => 'me',
            'label' => (string) $label->id,
            'field' => (string) $field->id,
            'sort' => TaskSort::fieldKey((int) $field->id) . ':desc',
        ], true);

        $this->tabs->set((int) $this->source->id, ['timeline', 'notes'], (int) $this->owner->id);

        $snap = $this->copier->capture($this->source);
        $this->copier->apply($this->target, $snap, (int) $this->owner->id);

        $copiedSection = Section::where('space_id', $this->target->id)->first();
        $this->assertNotNull($copiedSection);
        $this->assertSame('Prep', $copiedSection->name);
        $this->assertSame('Get ready', $copiedSection->description);
        $this->assertSame(5, (int) $copiedSection->wip_limit);
        $this->assertTrue((bool) $copiedSection->is_done_section);

        $copiedLabel = Label::where('space_id', $this->target->id)->where('name', 'Urgent')->first();
        $this->assertNotNull($copiedLabel);
        $this->assertSame('#ef4444', $copiedLabel->color);

        $copiedField = FieldDefinition::where('space_id', $this->target->id)->where('name', 'Stage')->first();
        $this->assertNotNull($copiedField);
        $this->assertSame(TaskFieldTemplates::STATUS, $copiedField->template_key);
        $this->assertSame(FieldDefinition::TYPE_SELECT, $copiedField->type);
        $this->assertNotSame((int) $field->id, (int) $copiedField->id);

        $copiedView = SavedView::where('space_id', $this->target->id)->first();
        $this->assertNotNull($copiedView);
        $this->assertSame('My overdue', $copiedView->name);
        $this->assertTrue($copiedView->is_default);
        $this->assertSame((int) $this->owner->id, (int) $copiedView->user_id);
        $this->assertSame(SavedView::PRIVATE, $copiedView->visibility);

        parse_str((string) $copiedView->state, $state);
        $this->assertSame((string) $copiedLabel->id, $state['label'] ?? null);
        $this->assertSame((string) $copiedField->id, $state['field'] ?? null);
        $this->assertSame(TaskSort::fieldKey((int) $copiedField->id) . ':desc', $state['sort'] ?? null);

        $this->assertSame(['timeline', 'notes'], $this->tabs->forSpace((int) $this->target->id));
    }

    public function test_org_wide_labels_are_not_captured(): void
    {
        $this->spaces->createLabel(null, 'Company', '#888888', (int) $this->owner->id);
        $this->spaces->createLabel($this->source, 'Board', '#111111', (int) $this->owner->id);

        $snap = $this->copier->capture($this->source, ['labels']);

        $this->assertCount(1, $snap['labels']);
        $this->assertSame('Board', $snap['labels'][0]['name']);
    }

    public function test_unconfigured_tabs_apply_leaves_defaults(): void
    {
        $snap = $this->copier->capture($this->source, ['tabs']);

        $this->assertFalse($snap['tabs']['configured']);
        $this->assertSame(SpaceTabs::DEFAULTS, $snap['tabs']['tabs']);

        $this->copier->apply($this->target, $snap, (int) $this->owner->id);

        $this->assertFalse(
            DB::table('space_tabs')->where('space_id', $this->target->id)->exists()
        );
        $this->assertSame(SpaceTabs::DEFAULTS, $this->tabs->forSpace((int) $this->target->id));
    }

    public function test_configured_empty_tabs_apply_writes_the_tombstone(): void
    {
        $this->tabs->set((int) $this->source->id, [], (int) $this->owner->id);

        $snap = $this->copier->capture($this->source, ['tabs']);
        $this->assertTrue($snap['tabs']['configured']);
        $this->assertSame([], $snap['tabs']['tabs']);

        $this->copier->apply($this->target, $snap, (int) $this->owner->id);

        $this->assertSame([], $this->tabs->forSpace((int) $this->target->id));
        $this->assertTrue(
            DB::table('space_tabs')->where('space_id', $this->target->id)->exists()
        );
    }

    public function test_a_view_filtered_by_an_org_wide_label_keeps_that_label_id(): void
    {
        $org = $this->spaces->createLabel(null, 'Company', '#888888', (int) $this->owner->id);
        $this->views->create((int) $this->source->id, (int) $this->owner->id, 'Company work', 'board', [
            'label' => (string) $org->id,
        ]);

        $snap = $this->copier->capture($this->source, ['saved_views']);
        $this->copier->apply($this->target, $snap, (int) $this->owner->id);

        $copied = SavedView::where('space_id', $this->target->id)->first();
        $this->assertNotNull($copied);
        parse_str((string) $copied->state, $state);
        $this->assertSame((string) $org->id, $state['label'] ?? null);
    }

    public function test_a_view_whose_label_cannot_be_remapped_is_dropped(): void
    {
        $label = $this->spaces->createLabel($this->source, 'Urgent', '#ef4444', (int) $this->owner->id);
        $this->views->create((int) $this->source->id, (int) $this->owner->id, 'By label', 'board', [
            'label' => (string) $label->id,
        ]);

        // Capture views alone — no label map on apply → drop.
        $snap = $this->copier->capture($this->source, ['saved_views']);
        $this->copier->apply($this->target, $snap, (int) $this->owner->id);

        $this->assertSame(0, SavedView::where('space_id', $this->target->id)->count());
    }

    public function test_apply_refuses_a_board_that_already_has_structure(): void
    {
        $this->spaces->createSection($this->source, 'Prep', (int) $this->owner->id);
        $this->spaces->createSection($this->target, 'Already', (int) $this->owner->id);

        $snap = $this->copier->capture($this->source, ['sections']);

        $this->expectException(TaskRuleViolation::class);
        $this->copier->apply($this->target, $snap, (int) $this->owner->id);
    }

    public function test_apply_only_writes_the_parts_named_in_the_snapshot(): void
    {
        $this->spaces->createSection($this->source, 'Prep', (int) $this->owner->id);
        $this->spaces->createLabel($this->source, 'Urgent', '#ef4444', (int) $this->owner->id);
        $this->tabs->set((int) $this->source->id, ['notes'], (int) $this->owner->id);

        $snap = $this->copier->capture($this->source, ['sections', 'labels']);
        $this->copier->apply($this->target, $snap, (int) $this->owner->id);

        $this->assertSame(1, Section::where('space_id', $this->target->id)->count());
        $this->assertSame(1, Label::where('space_id', $this->target->id)->count());
        $this->assertFalse(
            DB::table('space_tabs')->where('space_id', $this->target->id)->exists(),
            'tabs were not in the snapshot parts'
        );
    }

    public function test_view_state_without_structure_ids_survives_without_maps(): void
    {
        $this->views->create((int) $this->source->id, (int) $this->owner->id, 'Mine', 'list', [
            'assignee' => 'me',
            'due' => 'overdue',
        ]);

        $snap = $this->copier->capture($this->source, ['saved_views']);
        $this->copier->apply($this->target, $snap, (int) $this->owner->id);

        $copied = SavedView::where('space_id', $this->target->id)->first();
        $this->assertNotNull($copied);
        $this->assertSame(
            ViewState::canonical(['assignee' => 'me', 'due' => 'overdue']),
            $copied->state
        );
    }
}
