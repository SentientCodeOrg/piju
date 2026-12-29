<?php

namespace Tests\Feature;

use App\Http\Middleware\SetApiTenantContext;
use App\Models\Label;
use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A workspace-wide label belongs to ONE workspace.
 *
 * ⚠️ RLS DOES NOT CATCH THIS. `app.tenant_ids` holds every membership, so a
 * reader in A and B sees B's `space_id IS NULL` labels while working on a
 * board of A — and `label_task` has nothing refusing the pairing. The
 * boundary is {@see Label::scopeUsableOn()}; these drive it through the
 * queued API create, the web create, and the board's label picker.
 */
class LabelTenancyTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;
    private Space $boardA;
    private Label $betaUrgent;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 191, 'name' => 'In Two Orgs', 'email' => 'labels@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 191);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 191);
        $this->person = User::find(191);

        $access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $access->flush();
        $this->boardA = $spaces->create(['name' => 'Alpha board'], 191);
        $access->flush();

        TenantContext::apply([$this->alpha, $this->beta], $this->beta);
        $this->betaUrgent = Label::create(['tenant_id' => $this->beta, 'space_id' => null, 'name' => 'Urgent']);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
    }

    /**
     * @return array<int, int>
     */
    private function labelTenantsOn(string $title): array
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);

        return Task::where('title', $title)->sole()->labels()
            ->pluck('labels.tenant_id')->map(fn ($id): int => (int) $id)->all();
    }

    private function assertAlphaMadeItsOwnUrgent(string $title): void
    {
        $this->assertSame([$this->alpha, $this->alpha], $this->labelTenantsOn($title));
        $this->assertSame(
            1,
            Label::where('tenant_id', $this->alpha)->whereRaw('lower(name) = ?', ['urgent'])->count(),
            '`new_labels` must mint the word in A, not resolve to B\'s'
        );
    }

    public function test_a_queued_create_cannot_link_or_resolve_another_workspaces_shared_label(): void
    {
        $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'c1', 'type' => 'task.create', 'args' => [
                'space_id' => $this->boardA->id,
                'title' => 'Queued in Alpha',
                'label_ids' => [$this->betaUrgent->id],
                'new_labels' => ['urgent', 'other'],
            ]],
        ]], [
            'Authorization' => 'Bearer ' . $this->person->createToken('probe')->plainTextToken,
            SetApiTenantContext::HEADER => (string) $this->alpha,
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->assertAlphaMadeItsOwnUrgent('Queued in Alpha');
    }

    public function test_a_web_create_cannot_link_or_resolve_another_workspaces_shared_label(): void
    {
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson(space_path($this->boardA, '/items'), [
                'title' => 'Web in Alpha',
                'label_ids' => [$this->betaUrgent->id],
                'new_labels' => ['urgent', 'other'],
            ])->assertOk();

        $this->assertAlphaMadeItsOwnUrgent('Web in Alpha');
    }

    public function test_a_boards_label_picker_does_not_offer_another_workspaces_shared_label(): void
    {
        $alphaShared = Label::create(['tenant_id' => $this->alpha, 'space_id' => null, 'name' => 'Alpha wide']);

        $names = collect($this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->getJson(space_path($this->boardA, '/labels'))
            ->assertOk()->json('labels'))->pluck('name')->all();

        $this->assertContains($alphaShared->name, $names);
        $this->assertNotContains('Urgent', $names);
    }
}
