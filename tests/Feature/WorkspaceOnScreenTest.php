<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TaskSpacePins;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Two boards can share a name; the rail and the board header say which
 * workspace's, for a reader in more than one.
 */
class WorkspaceOnScreenTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;
    private array $boards = [];

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 191, 'name' => 'In Two Orgs', 'email' => 'two@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 191);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 191);
        $this->person = User::find(191);

        // The same name in both workspaces, which is the whole point.
        foreach ([$this->alpha, $this->beta] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            $space = (int) DB::table('spaces')->insertGetId([
                'name' => 'Marketing', 'visibility' => 'private', 'owner_user_id' => 191, 'created_by' => 191,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_members')->insert([
                'space_id' => $space, 'user_id' => 191, 'role' => 'owner', 'created_by' => 191, 'created_at' => now(),
            ]);
            $this->boards[$tenant] = $space;
        }
    }

    private function as_(int $active)
    {
        return $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->person)->withSession(['active_tenant_id' => $active]);
    }

    /**
     * ⚠️ REPOINTED AT `chrome.rail.pins`, THE BLADE `<small class=
     * "app-sidebar-pin-org">` HAVING GONE WITH THE REST OF THE RAIL. The rail
     * is `resources/js/web/chrome/Rail.tsx` now, and it draws exactly this
     * fact — `pin.workspace !== '' && <small className="app-sidebar-pin-org">`
     * (Rail.tsx:754) — off the same field `Chrome::pins()` already builds;
     * this proves the SERVER half of that contract, which is the half a
     * Feature test can still reach.
     */
    public function test_pinned_boards_carry_their_workspace_in_the_rail(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        app(TaskSpacePins::class)->pin($this->boards[$this->alpha], 191);
        TenantContext::apply([$this->alpha, $this->beta], $this->beta);
        app(TaskSpacePins::class)->pin($this->boards[$this->beta], 191);

        $pins = $this->as_($this->alpha)->get('/')->assertOk()->inertiaProps('chrome.rail.pins');

        $this->assertSame(['Alpha Org', 'Beta Org'], array_column($pins, 'workspace'));
    }

    /**
     * ⚠️ THE MASTHEAD PROP, NOT `tasks-chip--workspace`. The board answers
     * Inertia now, so the only place that class is still written is
     * `Mast.tsx` — client-side, after hydration, invisible to an HTTP
     * response. `assertSee('Beta Org')` is worse than useless here: the props
     * JSON carries every workspace name the reader belongs to, so it passes
     * whether or not a chip was ever built. `mast.workspace` is the chip.
     */
    public function test_the_board_header_names_its_workspace(): void
    {
        $chip = $this->as_($this->alpha)
            ->get('/spaces/' . $this->boards[$this->beta])
            ->assertOk()
            ->inertiaProps()['mast']['workspace'] ?? null;

        $this->assertIsArray(
            $chip,
            'a reader in two workspaces gets the chip — two boards can share a name and the header is '
            . 'where somebody checks which one they opened.'
        );
        $this->assertSame(
            'Beta Org',
            $chip['name'],
            'the chip names the BOARD\'s workspace, never the one the reader is lensed on.'
        );
        $this->assertSame(__('app.workspace'), $chip['label']);
    }

    public function test_neither_is_drawn_for_a_person_in_one_workspace(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 192, 'name' => 'In One', 'email' => 'one@example.test', 'password' => 'x'],
        ]);
        $only = (new TenantProvisioner())->workspace('Only Org', ownerId: 192);
        TenantContext::apply([$only], $only);
        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Marketing', 'visibility' => 'private', 'owner_user_id' => 192, 'created_by' => 192,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $space, 'user_id' => 192, 'role' => 'owner', 'created_by' => 192, 'created_at' => now(),
        ]);
        app(TaskSpacePins::class)->pin($space, 192);

        $response = $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find(192))->withSession(['active_tenant_id' => $only])
            ->get('/spaces/' . $space)->assertOk();

        // ⚠️ REPOINTED THOUGH IT WAS GREEN. `assertDontSee('app-sidebar-pin-org')`
        // passed against the React rail for the wrong reason: the class is
        // only ever written by `Rail.tsx`, client-side now, so no Inertia
        // response has carried it since the Blade rail was deleted and the
        // assertion had stopped being able to fail either way. `workspace` is
        // the field the row is built from (`Chrome::pins()`), and it answers
        // `''` for a reader in one workspace — never absent, the same
        // never-absent rule `mast.workspace` follows just below.
        $pins = $response->inertiaProps('chrome.rail.pins');
        $this->assertNotEmpty($pins);
        $this->assertSame('', $pins[0]['workspace']);

        // ⚠️ THE CHIP IS A PROP, AND THIS ASSERTION WAS CONVERTED THOUGH IT
        // WAS GREEN. `assertDontSee('tasks-chip--workspace')` passed against
        // the flipped board for the wrong reason: that class is only written
        // by `Mast.tsx`, client-side, so no Inertia response has ever carried
        // it and the assertion had stopped being able to fail. `workspace` is
        // a key that is sometimes NULL and never absent — SpaceMast's own
        // rule, so that a consumer reading an absent key is not the same
        // silent nothing as a wrong one — and null is what one workspace buys.
        $mast = $response->inertiaProps()['mast'];

        $this->assertArrayHasKey('workspace', $mast, 'the chip is a key that is sometimes null, never absent.');
        $this->assertNull(
            $mast['workspace'],
            'a reader in ONE workspace gets no chip — it would state the only possible answer on every board.'
        );
    }
}
