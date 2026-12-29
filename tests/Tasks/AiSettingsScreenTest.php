<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Ai\AiSettings;
use App\Services\TenantProvisioner;
use App\Support\Settings;
use App\Support\Tenancy\Membership;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The AI assist page of the Collaboration section: whether "Break into steps"
 * exists for everybody in a workspace, and what the model is told about it.
 *
 * Nothing here belongs to one reader, so the properties worth pinning are the
 * ones Reminders pins beside it — and one more, which is the reason this file
 * exists:
 *
 *  1. **A member may not look and may not save.** Both halves of the page sit
 *     in the section's `tenant.admin` group; the write asks again about the
 *     workspace in the QUERY, which is the case the middleware cannot see.
 *  2. **What is saved is what the module then reads.** The screen writes
 *     `settings` rows; AiSettings::forModule() is what every AI call reads. A
 *     test that only checked the row would pass while the two disagreed.
 *  3. **The save lands in the workspace the page is about.** The read followed
 *     the section's `?workspace=` switch and the write did not — the form
 *     posted to a bare path and the controller asked about the SESSION's
 *     workspace — so an admin of two, pointing the switch at the second, was
 *     shown the second one's answers and saved them into the first. That is
 *     the one failure here that looks exactly like success: "saved", a
 *     redirect back, and the switch flipped on the wrong company.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=ai php vendor/bin/phpunit tests/Tasks/AiSettingsScreenTest.php
 */
final class AiSettingsScreenTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        Settings::clearCache();
    }

    protected function tearDown(): void
    {
        Settings::clearCache();

        parent::tearDown();
    }

    /**
     * ⚠️ THE PAGE IS ONE OF THE COLLABORATION SECTION'S. The section's own
     * sub-nav and picker are `Chrome::section()`'s to draw now — resolved from
     * {@see \App\Services\WorkspaceSectionContext} and shared on every Inertia
     * visit, pinned by `SectionLayoutTest` and `ChromePropsTest`, not this
     * screen's own controller. What this file pins is this screen's own
     * payload: the component, and `workspaceQuery` with no query, because the
     * page is about the session's own workspace — and the bar it left still
     * lands here.
     */
    public function test_the_page_sits_in_the_workspace_section(): void
    {
        $admin = $this->admin('tabs', true);

        $this->actingAs($admin)
            ->get('/workspace/ai')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Ai')
                ->where('workspaceQuery', '')
                ->etc());

        $this->actingAs($admin)
            ->get('/settings/ai')
            ->assertRedirect('/workspace/ai');
    }

    public function test_a_member_does_not_get_the_screen_at_all(): void
    {
        $this->actingAs($this->admin('viewer'))
            ->get('/workspace/ai')
            ->assertForbidden();
    }

    public function test_an_admin_gets_an_editable_switch_and_a_save_button(): void
    {
        $this->actingAs($this->admin('writer', true))
            ->get('/workspace/ai')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Ai')
                ->where('canEdit', true)
                ->etc());
    }

    /**
     * ⚠️ `phpunit.xml` PINS `ANTHROPIC_API_KEY` EMPTY FOR THE WHOLE SUITE
     * (see its own comment there), so `aiHasApiKey` is false and `noKeyNotice`
     * is the finished sentence on every test in this file unless a test sets
     * the config itself. Pinned once, here, so a batch that stops sending
     * `noKeyNotice` — or starts sending the raw key — is caught.
     */
    public function test_no_key_notice_is_the_finished_sentence_when_no_key_is_set(): void
    {
        $this->actingAs($this->admin('nokey', true))
            ->get('/workspace/ai')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Ai')
                ->where('aiHasApiKey', false)
                ->where('noKeyNotice', __('app.ai_no_key', ['app' => config('app.name')]))
                ->etc());
    }

    /**
     * ⚠️ THE `?panel=1` FRAGMENT SPLIT IS GONE — the same rule
     * `AnswersSettingsPanel::settingsTab()` states: an unknown or absent flag
     * is the page.
     */
    public function test_an_unknown_panel_flag_still_answers_the_inertia_page(): void
    {
        $this->actingAs($this->admin('panelflag', true))
            ->get('/workspace/ai?panel=1')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Ai')
                ->etc());
    }

    /**
     * ⚠️ AND THE GATE IS THE ROUTE, not the missing button.
     */
    public function test_a_member_cannot_save(): void
    {
        $this->actingAs($this->admin('nosave'))
            ->post('/workspace/ai', ['ai_enabled' => '1', 'ai_instructions' => 'Smuggled'])
            ->assertForbidden();

        Settings::clearCache();
        $this->assertFalse(AiSettings::forModule('tasks')->enabled);
        $this->assertSame(0, DB::table('settings')->count());
    }

    /**
     * What the screen writes is what every AI call in the module reads back —
     * and the answer to the save is the page it came from, not the bar it
     * left: it used to redirect to /settings/ai and take a second hop.
     */
    public function test_a_save_reaches_the_resolver_the_module_reads(): void
    {
        $this->actingAs($this->admin('saver', true))
            ->post('/workspace/ai', ['ai_enabled' => '1', 'ai_instructions' => '  Finance approves anything over 500.  '])
            ->assertRedirect('/workspace/ai');

        Settings::clearCache();

        $config = AiSettings::forModule('tasks');
        $this->assertTrue($config->enabled);
        $this->assertSame('Finance approves anything over 500.', $config->instructions);
    }

    /**
     * ⚠️ THE ONE THAT MATTERS. An admin of two workspaces points the section's
     * switch at the second: the page draws the second's answers under the
     * second's name, its form carries `?workspace=` back, and the save lands
     * THERE — not in the session's workspace, which is where it went while the
     * write asked about `TenantContext::active()` and posted to a bare path.
     * Both workspaces are read back through the resolver, each under its own
     * context, because the row alone would not say which one the module will
     * answer for.
     */
    public function test_an_admin_of_two_saves_into_the_workspace_the_page_is_about(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 411, 'name' => 'In Two', 'email' => 'intwo@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 411);
        $beta = $provisioner->workspace('Beta Org', ownerId: 411);
        $inTwo = User::findOrFail(411);

        // The page, pointed at the second workspace, posts back to it.
        $this->actingAs($inTwo)
            ->withSession(['active_tenant_id' => $alpha])
            ->get('/workspace/ai?workspace=' . $beta)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Ai')
                ->where('workspaceId', $beta)
                ->where('workspaceQuery', '?workspace=' . $beta)
                ->where('canEdit', true)
                ->etc());

        $this->actingAs($inTwo)
            ->withSession(['active_tenant_id' => $alpha])
            ->post('/workspace/ai?workspace=' . $beta, ['ai_enabled' => '1', 'ai_instructions' => 'Beta approves.'])
            ->assertRedirect('/workspace/ai?workspace=' . $beta);

        TenantContext::apply([$alpha, $beta], $alpha);
        Settings::clearCache();

        // The row is the second workspace's and only the second's.
        $this->assertSame(
            [$beta],
            DB::table('settings')->where('setting_key', 'ai_tasks_enabled')->pluck('tenant_id')->map(static fn ($id): int => (int) $id)->all()
        );

        // And the module, acting in each, answers accordingly.
        TenantContext::actIn($beta);
        $config = AiSettings::forModule('tasks');
        $this->assertTrue($config->enabled);
        $this->assertSame('Beta approves.', $config->instructions);

        Settings::clearCache();
        TenantContext::actIn($alpha);
        $config = AiSettings::forModule('tasks');
        $this->assertFalse($config->enabled);
        $this->assertSame('', $config->instructions);
    }

    /**
     * ⚠️ THE SECOND GATE, WHICH ONLY THE CONTROLLER CAN SEE. Somebody who runs
     * workspace A arrives through `tenant.admin` on that basis and aims the
     * form at workspace B, where they are merely a member. The page draws them
     * no Save for B, and the write is refused rather than redirected — and,
     * refused, writes nothing anywhere.
     */
    public function test_an_admin_of_one_may_not_aim_the_form_at_a_workspace_they_only_belong_to(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 412, 'name' => 'Runs Alpha', 'email' => 'runsalpha@example.test', 'password' => 'x'],
            ['id' => 413, 'name' => 'Runs Beta', 'email' => 'runsbeta@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 412);
        $beta = $provisioner->workspace('Beta Org', ownerId: 413);
        $provisioner->addMember($beta, 412, 'member');
        $runsAlpha = User::findOrFail(412);

        $this->actingAs($runsAlpha)
            ->withSession(['active_tenant_id' => $alpha])
            ->get('/workspace/ai?workspace=' . $beta)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Ai')
                ->where('canEdit', false)
                ->etc());

        $this->actingAs($runsAlpha)
            ->withSession(['active_tenant_id' => $alpha])
            ->post('/workspace/ai?workspace=' . $beta, ['ai_enabled' => '1', 'ai_instructions' => 'Not theirs to say.'])
            ->assertForbidden();

        TenantContext::apply([$alpha, $beta], $alpha);
        Settings::clearCache();

        $this->assertSame(
            0,
            DB::table('settings')
                ->whereIn('tenant_id', [$alpha, $beta])
                ->whereIn('setting_key', ['ai_tasks_enabled', 'ai_tasks_instructions'])
                ->count()
        );
    }

    /**
     * ⚠️ THE PORT'S OWN CONTRACT: THE PANEL GETS JSON, THE PAGE STILL GETS ITS
     * 302. `update()` used to `redirect()` unconditionally, which is exactly
     * right for the Blade form (it sends neither header nor `?panel=1`) and
     * exactly wrong for a `fetch` caller under `X-Tasks-Panel`, which cannot
     * read a redirect as an answer. Both readers are asserted here so a
     * regression in either direction — JSON leaking to the page, or the panel
     * losing its JSON — fails this file.
     */
    public function test_a_panel_save_answers_json_and_a_bare_post_still_redirects(): void
    {
        $admin = $this->admin('panelsaver', true);

        $this->actingAs($admin)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/workspace/ai', ['ai_enabled' => '1', 'ai_instructions' => 'Panel-driven.'])
            ->assertOk()
            ->assertJson([
                'ok' => true,
                'message' => __('app.ai_settings_saved'),
                'status' => 'success',
            ]);

        Settings::clearCache();
        $this->assertTrue(AiSettings::forModule('tasks')->enabled);
        $this->assertSame('Panel-driven.', AiSettings::forModule('tasks')->instructions);

        // The Blade form sends neither the header nor `?panel=1`, and gets
        // exactly what it always got: a redirect back to the page.
        // ⚠️ `withHeaders()` SETS A DEFAULT FOR EVERY REQUEST THIS TEST MAKES
        // AFTER IT, not only the next one — `flushHeaders()` is what makes
        // this second POST genuinely bare.
        $this->flushHeaders();
        $this->actingAs($admin)
            ->post('/workspace/ai', ['ai_enabled' => '0', 'ai_instructions' => 'Page-driven.'])
            ->assertRedirect('/workspace/ai');
    }

    /**
     * ⚠️ THE SECOND ARGUMENT IS THE WORKSPACE ROLE, the convention
     * ReminderSettingsScreenTest states beside its own copy of this helper:
     * settings and billing are the tenant ADMIN's, and everything about the
     * work itself is decided per board.
     */
    private function admin(string $name, bool $workspaceAdmin = false): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => $workspaceAdmin ? Membership::ROLE_ADMIN : 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
