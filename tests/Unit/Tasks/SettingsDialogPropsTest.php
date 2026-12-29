<?php

namespace Tests\Unit\Tasks;

use App\Models\User;
use App\Services\SettingsDialog;
use App\Services\TasksNavigation;
use App\Services\TasksSettingsIndex;
use App\Services\TenantProvisioner;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `App\Services\SettingsDialog::props()` — the single builder that feeds the
 * Inertia `settings` share and the Blade island's JSON blob alike, held to
 * the same filtering the vanilla modal's `settings-modal.blade.php` (deleted
 * by the flip) used to apply and `TasksNavigationTest` / `SettingsIndexTest`
 * already pin for the tables it reads.
 *
 * ⚠️ A FULL `Tests\TestCase`, NOT A PLAIN `PHPUnit\Framework\TestCase` like
 * its sibling `SettingsIndexTest` — this one calls `__()` and the real
 * `canEditApp()`/`isSuperadminUser()`/`isTenantAdmin()` gates, all of which
 * need a booted container, a session and, for the last one, a request that
 * has actually run `TenantContext::apply()`.
 */
final class SettingsDialogPropsTest extends TestCase
{
    private int $tenant;

    private User $admin;

    private User $member;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 40981, 'name' => 'runs-it', 'email' => 'admin@settings-dialog.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Runs It'],
            ['id' => 40982, 'name' => 'plain-member', 'email' => 'member@settings-dialog.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Plain Member'],
        ]);

        // The owner of a workspace is its admin — TenantProvisioner::create().
        $this->tenant = (new TenantProvisioner())->workspace('Settings Co', ownerId: 40981);

        // ⚠️ THE PROVISIONING CONNECTION, NOT THE REQUEST ONE — `tenant_users`
        // is RLS-protected and no context is active yet outside a request;
        // `TenantProvisioner::create()` writes its own admin row the same way.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->tenant,
            'user_id' => 40982,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->admin = User::findOrFail(40981);
        $this->member = User::findOrFail(40982);
    }

    /**
     * A real GET, so `TenantContext::apply()` and every other piece of
     * middleware have actually run before `SettingsDialog::props()` reads
     * `request()` — the same trick `ChromePropsTest`'s lens test uses to call
     * `Chrome::props()` directly against a request the framework itself built.
     *
     * @return array<string, mixed>
     */
    private function propsFor(User $user): array
    {
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($user)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/trash')
            ->assertOk();

        return app(SettingsDialog::class)->props(request());
    }

    public function test_the_sections_are_in_rail_order(): void
    {
        $props = $this->propsFor($this->member);

        $this->assertSame(['account', 'preferences', 'connections'], array_column($props['sections'], 'key'));
    }

    public function test_the_nine_tabs_are_in_rail_order(): void
    {
        $props = $this->propsFor($this->member);

        $this->assertSame(
            array_keys(TasksNavigation::groups()['account']),
            array_column($props['tabs'], 'key')
        );
        $this->assertCount(10, $props['tabs']);
    }

    /**
     * ⚠️ NO ACCOUNT TAB IS GATED TODAY. `TasksNavigationTest::
     * testTheSystemSectionIsOfferedToSuperadminsAlone` already pins that every
     * one of the nine account tabs is offered "whether or not the admin
     * question is answered" — so there is no live case, today, of an account
     * tab this reader may not open. The closest real analogue to
     * `SettingsPanelTest`'s old "the dialog does not offer settings-usage"
     * case is that the SYSTEM group's tabs — which genuinely are
     * superadmin-gated — must never leak into this dialog at all, for anybody:
     * `SettingsDialog` is scoped to `groups()['account']` alone, and widening
     * that by accident is the regression this guards.
     */
    public function test_a_tab_the_reader_may_not_open_is_never_offered(): void
    {
        $props = $this->propsFor($this->member);
        $keys = array_column($props['tabs'], 'key');

        foreach (TasksNavigation::superadminOnly() as $systemKey) {
            $this->assertNotContains($systemKey, $keys, $systemKey);
        }
    }

    public function test_page_entries_are_offered_to_a_tenant_admin_and_to_nobody_else(): void
    {
        $memberPages = array_values(array_filter(
            $this->propsFor($this->member)['index'],
            static fn (array $entry): bool => $entry['kind'] === 'page'
        ));
        $this->assertSame([], $memberPages, 'a plain member is offered no page entry');

        $adminPages = array_values(array_filter(
            $this->propsFor($this->admin)['index'],
            static fn (array $entry): bool => $entry['kind'] === 'page'
        ));
        $this->assertNotEmpty($adminPages);
        $this->assertCount(count(TasksSettingsIndex::pages()), $adminPages);

        foreach ($adminPages as $entry) {
            $this->assertArrayHasKey('href', $entry);
            $this->assertArrayNotHasKey('tab', $entry);
        }
    }

    public function test_every_index_entry_carries_its_kind(): void
    {
        $props = $this->propsFor($this->admin);

        $this->assertNotEmpty($props['index']);

        foreach ($props['index'] as $entry) {
            $this->assertContains($entry['kind'], ['tab', 'page']);

            if ($entry['kind'] === 'tab') {
                $this->assertArrayHasKey('tab', $entry);
            }
        }
    }

    public function test_every_label_is_translated_and_not_a_raw_key(): void
    {
        $props = $this->propsFor($this->admin);
        $looksLikeARawKey = static fn (string $value): bool => (bool) preg_match('/^[a-z_]+(\.[a-z0-9_]+)+$/', $value);

        foreach ($props['tabs'] as $tab) {
            $this->assertNotSame('', $tab['label']);
            $this->assertFalse($looksLikeARawKey($tab['label']), $tab['label']);
            $this->assertNotSame('', $tab['dateline']);
            $this->assertFalse($looksLikeARawKey($tab['dateline']), $tab['dateline']);
        }

        foreach ($props['sections'] as $section) {
            $this->assertNotSame('', $section['label']);
            $this->assertFalse($looksLikeARawKey($section['label']), $section['label']);
        }

        foreach ($props['index'] as $entry) {
            $this->assertNotSame('', $entry['label']);
            $this->assertFalse($looksLikeARawKey($entry['label']), $entry['label']);
            $this->assertNotSame('', $entry['where']);
        }

        foreach ($props['labels'] as $key => $label) {
            $this->assertNotSame('', $label, $key);
            $this->assertFalse($looksLikeARawKey($label), "{$key}: {$label}");
        }
    }

}
