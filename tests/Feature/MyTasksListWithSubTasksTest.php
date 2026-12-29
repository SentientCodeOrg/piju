<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * My tasks as a list, with a sub-task on it.
 *
 * ⚠️ IT WAS A 500 ON EVERY OPEN. The list walks each task's descendants
 * through a call whose signature had changed under it — `RankOrder::by()`
 * with no rank column — so the page worked exactly until somebody on it had
 * a sub-task, which is the state every real account is in.
 */
class MyTasksListWithSubTasksTest extends TestCase
{
    public function test_the_list_renders_with_a_sub_task_on_it(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 101, 'name' => 'Lister', 'email' => 'lister@example.test', 'password' => 'x', 'full_name' => 'Lister'],
        ]);
        $org = (new TenantProvisioner())->workspace('List Org', ownerId: 101);
        $person = User::find(101);

        // First open makes the personal space.
        $this->actingAs($person)->withSession(['active_tenant_id' => $org])->get('/mine')->assertOk();

        TenantContext::apply([$org], $org);
        $space = (int) DB::table('spaces')->where('personal_user_id', 101)->value('id');
        $this->assertGreaterThan(0, $space, 'the personal space exists');

        $parent = (int) DB::table('tasks')->insertGetId([
            'space_id' => $space, 'title' => 'Parent on the list', 'created_by' => 101, 'assigned_to' => 101,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $child = (int) DB::table('tasks')->insertGetId([
            'space_id' => $space, 'title' => 'Child under it', 'parent_task_id' => $parent, 'created_by' => 101,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        foreach ([[$parent, 'a0001'], [$child, 'a0002']] as [$task, $rank]) {
            DB::table('space_links')->insert([
                'task_id' => $task, 'space_id' => $space, 'rank' => $rank,
                'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 101,
            ]);
        }

        $this->actingAs($person)->withSession(['active_tenant_id' => $org])
            ->get('/mine?view=list')
            ->assertOk()
            ->assertSee('Parent on the list')
            ->assertSee('Child under it');
    }
}
