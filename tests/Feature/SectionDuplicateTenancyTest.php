<?php

namespace Tests\Feature;

use App\Models\Label;
use App\Models\Section;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A section is copied within its own workspace.
 *
 * ⚠️ RLS DOES NOT CATCH THIS. A reader in A and B can see and edit boards in
 * both, so `findSpaceOr404()` resolves either as a target — and the copy then
 * carried A's shared labels to B's tasks by id. The picker only ever offers
 * the section's own workspace ({@see \App\Http\Controllers\SpaceController::writableSpaces()}).
 */
class SectionDuplicateTenancyTest extends TestCase
{
    public function test_a_section_cannot_be_copied_into_a_board_of_another_workspace(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 192, 'name' => 'In Two Orgs', 'email' => 'secdup@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 192);
        $beta = $provisioner->workspace('Beta Org', ownerId: 192);

        $access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));

        TenantContext::apply([$alpha, $beta], $alpha);
        $access->flush();
        $boardA = $spaces->create(['name' => 'Alpha board'], 192);
        $section = Section::create(['space_id' => $boardA->id, 'name' => 'Plan', 'position' => 1]);
        $alphaShared = Label::create(['tenant_id' => $alpha, 'space_id' => null, 'name' => 'Alpha wide']);
        $task = app(TaskService::class)->createForSystem(
            (int) $boardA->id,
            ['title' => 'Carried', 'section_id' => $section->id],
            192,
            false
        );
        $task->labels()->sync([$alphaShared->id]);

        TenantContext::apply([$alpha, $beta], $beta);
        $access->flush();
        $boardB = $spaces->create(['name' => 'Beta board'], 192);
        $access->flush();

        $this->actingAs(User::find(192))
            ->withSession(['active_tenant_id' => $alpha])
            ->postJson('/sections/' . $section->id . '/duplicate', [
                'name' => 'Copy',
                'target_space_id' => $boardB->id,
                'details' => ['labels' => true],
            ])->assertNotFound();

        TenantContext::apply([$alpha, $beta], $alpha);
        $this->assertSame(0, Section::where('space_id', $boardB->id)->count());
        $this->assertSame(1, Task::where('title', 'Carried')->count());
    }
}
