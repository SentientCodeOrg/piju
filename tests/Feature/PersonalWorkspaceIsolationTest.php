<?php

namespace Tests\Feature;

use App\Services\InvitationRefused;
use App\Models\User;
use App\Services\Invitations;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class PersonalWorkspaceIsolationTest extends TestCase
{
    private User $user;
    private int $personalTenantId;
    private int $companyTenantId;

    protected function setUp(): void
    {
        parent::setUp();

        $userId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'iso_tester_' . bin2hex(random_bytes(4)),
            'email' => 'iso.tester.' . bin2hex(random_bytes(4)) . '@example.test',
            'full_name' => 'Isolation Tester',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->user = User::findOrFail($userId);
        $provisioner = new TenantProvisioner();

        $this->personalTenantId = $provisioner->personalTenantFor($userId, 'Iso Personal');
        $this->companyTenantId = $provisioner->workspace('Iso Company', ownerId: $userId);

        TenantContext::apply([$this->personalTenantId, $this->companyTenantId], $this->personalTenantId);
    }

    public function test_workspace_people_add_refuses_personal_workspace(): void
    {
        $response = $this->actingAs($this->user)
            ->post("/workspace/{$this->personalTenantId}/people/add", [
                'person' => 'somebody@example.test',
                'role' => 'member',
            ]);

        $response->assertRedirect();
        $response->assertSessionHas('flash.message', __('app.workspace_personal_no_members'));
    }

    public function test_invitations_create_throws_on_personal_workspace(): void
    {
        $this->expectException(InvitationRefused::class);

        app(Invitations::class)->create(
            $this->personalTenantId,
            (int) $this->user->id,
            'member',
            'invitee@example.test'
        );
    }

    public function test_workspace_people_redirects_a_personal_workspace_to_general(): void
    {
        $this->actingAs($this->user)
            ->get("/workspace/people?workspace={$this->personalTenantId}")
            ->assertRedirect("/workspace?workspace={$this->personalTenantId}");
    }

    public function test_workspace_payments_redirects_a_free_personal_workspace_to_general(): void
    {
        $this->actingAs($this->user)
            ->get("/workspace/payments?workspace={$this->personalTenantId}")
            ->assertRedirect("/workspace?workspace={$this->personalTenantId}");
    }
}
