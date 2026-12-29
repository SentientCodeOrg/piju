<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A task cannot be put on a board in another workspace.
 *
 * ⚠️ MEASURED IN PRODUCTION: a 4L1 task added to the reader's personal board
 * in Ripa Network was a 23503 on `space_links_task_in_same_tenant` — the
 * database held the line, and the reader saw a 500 under a menu. The picker
 * must not offer it, and the service must say why.
 */
class LinkAcrossWorkspacesTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;
    private int $task;
    private int $alphaBoard;
    private int $betaBoard;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 141, 'name' => 'In Two Orgs', 'email' => 'two@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 141);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 141);
        $this->person = User::find(141);

        foreach ([$this->alpha => 'alphaBoard', $this->beta => 'betaBoard'] as $tenant => $prop) {
            TenantContext::apply([$tenant], $tenant);
            $this->$prop = (int) DB::table('spaces')->insertGetId([
                'name' => $prop, 'visibility' => 'private', 'owner_user_id' => 141, 'created_by' => 141,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_members')->insert([
                'space_id' => $this->$prop, 'user_id' => 141, 'role' => 'owner', 'created_by' => 141, 'created_at' => now(),
            ]);
        }

        TenantContext::apply([$this->alpha], $this->alpha);
        $this->task = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->alphaBoard, 'title' => 'Stays in Alpha', 'created_by' => 141,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $this->task, 'space_id' => $this->alphaBoard, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 141,
        ]);
    }

    public function test_a_board_in_another_workspace_is_refused_in_words(): void
    {
        $response = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson("/items/{$this->task}/spaces", ['space_id' => $this->betaBoard]);

        $response->assertStatus(422);
        $response->assertJsonFragment(['error' => __('app.link_other_workspace')]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertSame(0, DB::table('space_links')->where('task_id', $this->task)->where('space_id', $this->betaBoard)->count());
    }

    /** And the picker never offers it in the first place. */
    public function test_the_picker_offers_only_the_tasks_own_workspace(): void
    {
        $payload = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->beta])
            ->getJson("/items/{$this->task}/spaces/options")
            ->assertOk()
            ->json('spaces');

        $this->assertNotContains($this->betaBoard, array_column($payload, 'id'), 'a board in Beta is not offered for a task in Alpha');
    }
}
