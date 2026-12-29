<?php

namespace Tests\Tasks;

use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\SpaceTemplate;
use App\Models\User;
use App\Services\SpaceStructureCopier;
use App\Services\SpaceTemplateService;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Workspace board templates — save, apply on create, manage.
 *
 * @see \App\Services\SpaceTemplateService
 * @see dev-docs/2026-09-21-space-duplicate-and-templates.md
 */
final class SpaceTemplateTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private SpaceTemplateService $templates;

    private User $owner;
    private Space $source;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->templates = app(SpaceTemplateService::class);

        $this->owner = $this->admin('tpl-owner');
        $this->access->flush();

        $this->source = $this->spaces->create(['name' => 'Marketing'], (int) $this->owner->id);
        $this->spaces->createSection($this->source, 'Prep', (int) $this->owner->id);
        $this->access->flush();
    }

    public function test_save_captures_chosen_parts(): void
    {
        $this->spaces->createLabel($this->source, 'Urgent', '#ef4444', (int) $this->owner->id);

        $template = $this->templates->save(
            $this->source,
            'Launch kit',
            'For every launch',
            ['sections'],
            (int) $this->owner->id
        );

        $this->assertSame('Launch kit', $template->name);
        $this->assertSame('For every launch', $template->description);
        $this->assertSame(['sections'], $template->parts);
        $this->assertSame((int) $this->source->id, (int) $template->source_space_id);
        $this->assertArrayHasKey('sections', $template->payload);
        $this->assertArrayNotHasKey('labels', $template->payload);

        $listed = $this->templates->listForWorkspace(self::TENANT, (int) $this->owner->id);
        $this->assertCount(1, $listed);
        $this->assertSame((int) $template->id, $listed[0]['id']);
        $this->assertTrue($listed[0]['can_manage']);
    }

    public function test_apply_on_create_seeds_new_board(): void
    {
        $template = $this->templates->save(
            $this->source,
            'Launch kit',
            null,
            SpaceStructureCopier::PARTS,
            (int) $this->owner->id
        );

        $fresh = $this->spaces->create(['name' => 'From template'], (int) $this->owner->id);
        $this->templates->applyOnCreate($fresh, (int) $template->id, (int) $this->owner->id);

        $this->assertSame(1, Section::where('space_id', $fresh->id)->where('name', 'Prep')->count());
    }

    public function test_cross_tenant_template_refuses(): void
    {
        $template = $this->templates->save(
            $this->source,
            'Launch kit',
            null,
            ['sections'],
            (int) $this->owner->id
        );

        $beta = $this->secondWorkspace('Beta', $this->owner);
        TenantContext::apply([self::TENANT, $beta], $beta);
        $other = $this->spaces->create(['name' => 'Other'], (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);
        $this->templates->applyOnCreate($other, (int) $template->id, (int) $this->owner->id);
    }

    public function test_creator_can_delete_own_template(): void
    {
        $template = $this->templates->save(
            $this->source,
            'Launch kit',
            null,
            ['sections'],
            (int) $this->owner->id
        );

        $this->templates->destroy($template, (int) $this->owner->id);

        $this->assertNull(SpaceTemplate::find($template->id));
    }

    public function test_admin_can_delete_anothers_template(): void
    {
        $admin = $this->tenantAdmin('tpl-admin');
        $this->access->flush();

        $template = $this->templates->save(
            $this->source,
            'Launch kit',
            null,
            ['sections'],
            (int) $this->owner->id
        );

        $this->templates->destroy($template, (int) $admin->id);

        $this->assertNull(SpaceTemplate::find($template->id));
    }

    public function test_non_admin_non_creator_cannot_delete(): void
    {
        $stranger = $this->admin('tpl-stranger');
        $this->access->flush();

        $template = $this->templates->save(
            $this->source,
            'Launch kit',
            null,
            ['sections'],
            (int) $this->owner->id
        );

        $this->expectException(TaskRuleViolation::class);
        $this->templates->destroy($template, (int) $stranger->id);
    }

    public function test_list_across_workspaces_orders_by_workspace_name(): void
    {
        $alpha = $this->templates->save(
            $this->source,
            'Zebra kit',
            null,
            ['sections'],
            (int) $this->owner->id
        );

        $betaId = $this->secondWorkspace('Beta Co', $this->owner);
        TenantContext::apply(
            TenantContext::membershipsFor((int) $this->owner->id),
            $betaId
        );
        $this->access->flush();

        $betaSpace = $this->spaces->create(['name' => 'Beta board'], (int) $this->owner->id);
        $betaTpl = $this->templates->save(
            $betaSpace,
            'Alpha kit',
            null,
            ['sections'],
            (int) $this->owner->id
        );

        TenantContext::apply(
            TenantContext::membershipsFor((int) $this->owner->id),
            self::TENANT
        );

        $names = [
            self::TENANT => 'Zulu Org',
            $betaId => 'Beta Co',
        ];

        $listed = $this->templates->listForWorkspace(null, (int) $this->owner->id, $names)->values()->all();

        $this->assertCount(2, $listed);
        $this->assertSame((int) $betaTpl->id, $listed[0]['id']);
        $this->assertSame('Beta Co', $listed[0]['workspace']);
        $this->assertSame($betaId, $listed[0]['workspace_id']);
        $this->assertSame((int) $alpha->id, $listed[1]['id']);
        $this->assertSame('Zulu Org', $listed[1]['workspace']);
    }

    public function test_list_for_one_workspace_omits_workspace_titles(): void
    {
        $this->templates->save(
            $this->source,
            'Launch kit',
            null,
            ['sections'],
            (int) $this->owner->id
        );

        $listed = $this->templates->listForWorkspace(self::TENANT, (int) $this->owner->id)->values()->all();

        $this->assertCount(1, $listed);
        $this->assertArrayNotHasKey('workspace', $listed[0]);
        $this->assertArrayNotHasKey('workspace_id', $listed[0]);
    }

    public function test_personal_space_refuses_save(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);
        $this->templates->save($personal, 'Nope', null, [], (int) $this->owner->id);
    }

    public function test_non_owner_refuses_save(): void
    {
        $editor = $this->admin('tpl-editor');
        $this->access->flush();
        $this->spaces->addMember(
            $this->source,
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );

        $this->expectException(TaskAccessDenied::class);
        $this->templates->save($this->source, 'Nope', null, [], (int) $editor->id);
    }
}
