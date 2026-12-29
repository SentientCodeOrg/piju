<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Tenancy\TenantContext;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\DefaultWorkspace;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A task added to a NON-DEFAULT workspace's My tasks is listed and found.
 *
 * ⚠️ REPORTED AS "IT DISAPPEARS". The add-task box offers every workspace's
 * My tasks and the row was created in the one that was picked — openable by
 * its own link, drawn in the list — but typing two words from its title
 * answered nothing, which from where the reader stands is the same as gone.
 *
 * The workspace was a coincidence: `LIKE` is case-sensitive on PostgreSQL
 * and the product's shared filter spelled it out rather than asking
 * {@see \App\Support\LikeSearch::operator()}. It is pinned here anyway,
 * because "added over there, findable from here" is the promise this product
 * makes about one list across every workspace, and nothing else asserted
 * the two ends of it in one test.
 */
class SearchSpansWorkspacesTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 181, 'name' => 'In Two Orgs', 'email' => 'spans@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 181);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 181);
        $this->person = User::find(181);
    }

    public function test_a_task_filed_in_another_workspace_is_listed_and_searchable(): void
    {
        DefaultWorkspace::set(181, $this->alpha);

        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson('/personal/items', ['title' => 'Filed in Beta', 'tenant_id' => $this->beta])
            ->assertOk();

        // A fresh session, back in the default workspace — which is where
        // the reader was when they went looking for it.
        $this->flushSession();

        $this->actingAs($this->person)->get('/mine')
            ->assertOk()->assertSee('Filed in Beta', false);

        // ⚠️ LOWERCASE, which is what somebody types. See the class docblock.
        $this->actingAs($this->person)->get('/mine?q=filed')
            ->assertOk()->assertSee('Filed in Beta', false);

        // ⚠️ THE PAGE IS INERTIA NOW (work surfaces page 6) — `assertSee`
        // read the response body, which no longer carries a task's title as
        // markup. `inertiaProps('tasks')` reads the same fact off the prop.
        $this->assertContains(
            'Filed in Beta',
            collect($this->actingAs($this->person)->get('/search?q=filed')
                ->assertOk()->inertiaProps('tasks'))->pluck('title')->all()
        );

        $this->actingAs($this->person)->get('/search/results?q=filed')
            ->assertOk()->assertSee('Filed in Beta', false);
    }
    public function test_space_names_are_global_search_results_but_private_and_archived_spaces_are_not(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            'id' => 182, 'name' => 'Other', 'email' => 'other-search@example.test', 'password' => 'x',
        ]);
        (new TenantProvisioner())->addMember($this->alpha, 182);
        $visible = [];
        foreach ([$this->alpha, $this->beta] as $tenantId) {
            TenantContext::apply([$tenantId], $tenantId);
            $id = DB::table('spaces')->insertGetId([
                'name' => 'Navigation board', 'visibility' => 'private', 'owner_user_id' => 181,
                'created_by' => 181, 'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_members')->insert(['space_id' => $id, 'user_id' => 181, 'role' => 'owner', 'created_by' => 181, 'created_at' => now()]);
            $visible[] = (int) $id;
        }
        TenantContext::apply([$this->alpha], $this->alpha);
        foreach (['Navigation secret' => null, 'Navigation archived' => now()] as $name => $archived) {
            DB::table('spaces')->insert([
                'name' => $name, 'visibility' => 'private', 'owner_user_id' => $archived ? 181 : 182,
                'created_by' => 182, 'created_at' => now(), 'updated_at' => now(), 'archived_at' => $archived,
            ]);
        }
        $response = $this->actingAs($this->person)->getJson('/search/results?q=navigation')->assertOk();
        $spaces = collect($response->json('results'))->where('kind', 'space');
        $this->assertEqualsCanonicalizing($visible, $spaces->pluck('id')->all());
        $this->assertEqualsCanonicalizing(['Alpha Org', 'Beta Org'], $spaces->pluck('workspace')->all());
        $this->assertCount(2, $this->actingAs($this->person)->get('/search?q=navigation')->assertOk()->inertiaProps('spaces'));
        $this->assertSame([], $this->actingAs($this->person)->getJson('/search/results?q=na&space='.$visible[0])->assertOk()->json('results'));
    }

}
