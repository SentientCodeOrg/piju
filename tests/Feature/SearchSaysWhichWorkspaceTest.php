<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A search spans workspaces, so it has to say which one each answer is in.
 *
 * ⚠️ THE PAGE'S WHOLE JOB IS "WHERE IS THAT TASK", and until now it answered
 * with a board's name alone. Two workspaces may each have a "Marketing", and
 * a personal space exists once per workspace under one name — so the page
 * grouped on the NAME and merged them: one heading, one board's name, another
 * workspace's cards beneath it.
 */
class SearchSaysWhichWorkspaceTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;
    private int $alphaBoard;
    private int $betaBoard;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 161, 'name' => 'In Two Orgs', 'email' => 'search@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 161);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 161);
        $this->person = User::find(161);

        // ⚠️ THE SAME NAME IN BOTH, which is the case the page could not draw.
        foreach ([$this->alpha => 'alphaBoard', $this->beta => 'betaBoard'] as $tenant => $prop) {
            TenantContext::apply([$tenant], $tenant);

            $this->$prop = (int) DB::table('spaces')->insertGetId([
                'name' => 'Marketing', 'visibility' => 'private', 'owner_user_id' => 161, 'created_by' => 161,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_members')->insert([
                'space_id' => $this->$prop, 'user_id' => 161, 'role' => 'owner',
                'created_by' => 161, 'created_at' => now(),
            ]);

            $taskId = (int) DB::table('tasks')->insertGetId([
                'space_id' => $this->$prop, 'title' => 'Quarterly plan in ' . $prop, 'created_by' => 161,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_links')->insert([
                'task_id' => $taskId, 'space_id' => $this->$prop, 'rank' => 'a0001',
                'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 161,
            ]);
        }
    }

    public function test_two_boards_of_one_name_are_two_groups_each_naming_its_workspace(): void
    {
        $props = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/search?q=Quarterly')
            ->assertOk()
            ->inertiaProps();

        $this->assertCount(2, $props['taskGroups']);

        $byWorkspace = collect($props['taskGroups'])->keyBy('workspace');
        $tasksById = collect($props['tasks'])->keyBy('id');

        $this->assertSame('Marketing', $byWorkspace['Alpha Org']['name']);
        $this->assertSame('Marketing', $byWorkspace['Beta Org']['name']);
        $this->assertSame(
            'Quarterly plan in alphaBoard',
            $tasksById[$byWorkspace['Alpha Org']['taskIds'][0]]['title']
        );
        $this->assertSame(
            'Quarterly plan in betaBoard',
            $tasksById[$byWorkspace['Beta Org']['taskIds'][0]]['title']
        );
    }

    public function test_the_workspace_filter_narrows_to_one(): void
    {
        $props = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/search?q=Quarterly&workspace=' . $this->alpha)
            ->assertOk()
            ->inertiaProps();

        $titles = collect($props['tasks'])->pluck('title')->all();

        $this->assertContains('Quarterly plan in alphaBoard', $titles);
        $this->assertNotContains('Quarterly plan in betaBoard', $titles);
    }

    /** The quick-search picker labels each board, or its three rows are a guess. */
    public function test_the_facets_endpoint_says_which_workspace_each_board_is_in(): void
    {
        $spaces = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->getJson('/search/facets')
            ->assertOk()
            ->json('spaces');

        $workspaces = array_column($spaces, 'workspace', 'id');

        $this->assertSame('Alpha Org', $workspaces[$this->alphaBoard]);
        $this->assertSame('Beta Org', $workspaces[$this->betaBoard]);
    }
}
