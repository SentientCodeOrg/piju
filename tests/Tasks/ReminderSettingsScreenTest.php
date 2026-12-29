<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\ScheduleChrome;
use App\Services\TaskAccessService;
use App\Services\TaskSettings;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The Reminders page of the Collaboration section: workspace-wide numbers,
 * and the two ways of getting that wrong.
 *
 * Unlike the Notifications tab of the settings dialog, nothing here belongs to
 * one reader —
 * so the properties worth pinning are the mirror image of that screen's:
 *
 *  1. **A viewer may look and may not save.** The read carries no `,edit`
 *     because seeing how the product is set up is not an edit; the write does,
 *     because one careless save moves every reminder on the instance.
 *  2. **A blank is refused, not read as zero.** An emptied catch-up box that
 *     saved as `0` would silently stop delivering every reminder the scan was
 *     late for — the one failure this whole screen could cause.
 *  3. **What is saved is what the scan then reads.** The screen writes
 *     `settings` rows; TaskSettings is what the arming and the scan read. A
 *     test that only checked the row would pass while the two disagreed.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/ReminderSettingsScreenTest.php
 */
final class ReminderSettingsScreenTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        app(TaskAccessService::class)->flush();
    }

    protected function tearDown(): void
    {
        \App\Support\Settings::clearCache();

        parent::tearDown();
    }

    public function test_the_screen_draws_a_field_for_every_setting(): void
    {
        $this->actingAs($this->admin('editor', true))
            ->get('/workspace/reminders')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Reminders')
                ->has('allDayHour')
                ->has('catchUpMinutes')
                ->has('dueSoonDays')
                ->etc());
    }

    /**
     * ⚠️ THE PAGE IS ONE OF THE COLLABORATION SECTION'S. The section's own
     * sub-nav and picker are `Chrome::section()`'s to draw now — resolved from
     * {@see \App\Services\WorkspaceSectionContext} and shared on every Inertia
     * visit, pinned by `SectionLayoutTest` and `ChromePropsTest`, not this
     * screen's own controller. It was the last tab on a Settings bar that had
     * nothing else, and it went where Teams and AI assist had already gone,
     * because it decides something for everybody in the workspace exactly as
     * they do. The Settings rail item went with it. What this file pins is
     * this screen's own payload: the component, and `workspaceQuery` with no
     * query, because the page is about the session's own workspace.
     */
    public function test_the_page_sits_in_the_workspace_section(): void
    {
        $admin = $this->admin('tabs', true);

        $this->actingAs($admin)
            ->get('/workspace/reminders')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Reminders')
                ->where('workspaceQuery', '')
                ->etc());

        // The old address lands here, the way /settings/teams does.
        $this->actingAs($admin)
            ->get('/settings/reminders')
            ->assertRedirect('/workspace/reminders');
    }

    /**
     * ⚠️ A MEMBER DOES NOT GET THE SCREEN AT ALL, and this test used to say the
     * opposite. It was written where the read was open to anybody who could see
     * the module and only the controls were withheld — three fields carrying
     * `@disabled(!$canEdit)`, which is still what the Blade draws. The whole
     * `/settings` group is the workspace's now and is gated as a group
     * (`tenant.admin` on the route, `TenantAdminGateTest` on the section), so
     * nobody who is refused the save ever reaches the form to be shown it
     * disabled. What was being protected — a member never sees a control that
     * would be refused — is protected more simply.
     */
    public function test_a_member_does_not_get_the_screen_at_all(): void
    {
        $this->actingAs($this->admin('viewer'))
            ->get('/workspace/reminders')
            ->assertForbidden();
    }

    /**
     * ⚠️ AND AN EDITOR'S FIELDS ARE NOT DISABLED — the negative half, without
     * which the regex above could be satisfied by a screen that is read-only
     * for everybody.
     */
    public function test_an_workspace_admin_gets_editable_fields_and_a_save_button(): void
    {
        $this->actingAs($this->admin('writer', true))
            ->get('/workspace/reminders')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Reminders')
                ->where('canEdit', true)
                ->etc());
    }

    /**
     * ⚠️ AND THE GATE IS THE ROUTE, not the missing button.
     */
    public function test_a_member_cannot_save(): void
    {
        // ⚠️ A 403, WHERE THIS EXPECTED A REDIRECT. The redirect was
        // ModulePermissionMiddleware's — it answered a browser navigation by
        // sending it to `/admin/` — and there is no such middleware here: the
        // controller refuses a write it may not make. What is being pinned is
        // unchanged: the write did not happen.
        $this->actingAs($this->admin('nosave'))
            ->post('/workspace/reminders', [
                'all_day_hour' => '6',
                'catch_up_minutes' => '30',
                'due_soon_days' => '3',
            ])
            ->assertStatus(403);

        \App\Support\Settings::clearCache();
        $this->assertSame(9, TaskSettings::allDayHour());
        $this->assertSame(0, DB::table('settings')->count());
    }

    /**
     * What the screen writes is what the arming and the scan read back.
     */
    public function test_a_save_reaches_the_resolver_the_scan_uses(): void
    {
        $this->actingAs($this->admin('saver', true))
            ->post('/workspace/reminders', [
                'all_day_hour' => '8',
                'catch_up_minutes' => '45',
                'due_soon_days' => '14',
            ])
            ->assertRedirect('/workspace/reminders');

        \App\Support\Settings::clearCache();

        $this->assertSame([
            'all_day_hour' => 8,
            'catch_up_minutes' => 45,
            'due_soon_days' => 14,
        ], TaskSettings::all());
    }

    /**
     * ⚠️ THE ONE THAT MATTERS, and the one this file did not have. An admin of
     * two workspaces points the section's switch at the second: the page
     * carries `?workspace=` on its form, and the save lands THERE — in the
     * second workspace's `settings` rows and nowhere else, read back through
     * the resolver acting in each. The AI assist page shipped with exactly
     * this write asking about the session's workspace, and its test of this
     * shape is what caught it; without one here, dropping the `actIn()` or the
     * `assertAdminOf()` from update() left the suite green.
     */
    public function test_an_admin_of_two_saves_into_the_workspace_the_page_is_about(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 511, 'name' => 'In Two', 'email' => 'intwo-reminders@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 511);
        $beta = $provisioner->workspace('Beta Org', ownerId: 511);
        $inTwo = User::findOrFail(511);

        // The page, pointed at the second workspace, posts back to it.
        $this->actingAs($inTwo)
            ->withSession(['active_tenant_id' => $alpha])
            ->get('/workspace/reminders?workspace=' . $beta)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Reminders')
                ->where('workspaceId', $beta)
                ->where('workspaceQuery', '?workspace=' . $beta)
                ->where('canEdit', true)
                ->etc());

        $this->actingAs($inTwo)
            ->withSession(['active_tenant_id' => $alpha])
            ->post('/workspace/reminders?workspace=' . $beta, [
                'all_day_hour' => '6',
                'catch_up_minutes' => '30',
                'due_soon_days' => '3',
            ])
            ->assertRedirect('/workspace/reminders?workspace=' . $beta);

        TenantContext::apply([$alpha, $beta], $alpha);
        \App\Support\Settings::clearCache();

        // The rows are the second workspace's and only the second's.
        $this->assertSame(
            [$beta],
            DB::table('settings')
                ->where('setting_key', TaskSettings::KEY_CATCH_UP_MINUTES)
                ->pluck('tenant_id')
                ->map(static fn ($id): int => (int) $id)
                ->unique()->values()->all()
        );

        // And the resolver, acting in each, answers accordingly.
        TenantContext::actIn($beta);
        $this->assertSame(['all_day_hour' => 6, 'catch_up_minutes' => 30, 'due_soon_days' => 3], TaskSettings::all());

        \App\Support\Settings::clearCache();
        TenantContext::actIn($alpha);
        $this->assertSame(['all_day_hour' => 9, 'catch_up_minutes' => 120, 'due_soon_days' => 7], TaskSettings::all());
    }

    /**
     * ⚠️ THE SECOND GATE, WHICH ONLY THE CONTROLLER CAN SEE. Somebody who runs
     * workspace A arrives through `tenant.admin` on that basis and aims the
     * form at workspace B, where they are merely a member: no Save is drawn
     * for B, the write is refused rather than redirected, and — refused —
     * lands nowhere.
     */
    public function test_an_admin_of_one_may_not_aim_the_form_at_a_workspace_they_only_belong_to(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 512, 'name' => 'Runs Alpha', 'email' => 'runsalpha-reminders@example.test', 'password' => 'x'],
            ['id' => 513, 'name' => 'Runs Beta', 'email' => 'runsbeta-reminders@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 512);
        $beta = $provisioner->workspace('Beta Org', ownerId: 513);
        $provisioner->addMember($beta, 512, 'member');
        $runsAlpha = User::findOrFail(512);

        $this->actingAs($runsAlpha)
            ->withSession(['active_tenant_id' => $alpha])
            ->get('/workspace/reminders?workspace=' . $beta)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Reminders')
                ->where('canEdit', false)
                ->etc());

        $this->actingAs($runsAlpha)
            ->withSession(['active_tenant_id' => $alpha])
            ->post('/workspace/reminders?workspace=' . $beta, [
                'all_day_hour' => '6',
                'catch_up_minutes' => '30',
                'due_soon_days' => '3',
            ])
            ->assertForbidden();

        TenantContext::apply([$alpha, $beta], $alpha);
        \App\Support\Settings::clearCache();
        // By key: provisioning writes a workspace's own rows, which are not ours.
        $this->assertSame(
            0,
            DB::table('settings')
                ->whereIn('tenant_id', [$alpha, $beta])
                ->whereIn('setting_key', [TaskSettings::KEY_ALL_DAY_HOUR, TaskSettings::KEY_CATCH_UP_MINUTES, TaskSettings::KEY_DUE_SOON_DAYS])
                ->count()
        );
    }

    /**
     * ⚠️ THE ONE THAT MATTERS. An emptied box is `null` by the time it reaches
     * the rules — ConvertEmptyStringsToNull — and `required` refuses it. If it
     * ever became a cast instead, this saves `0` and the instance quietly stops
     * delivering every reminder the scan was late for.
     */
    public function test_an_emptied_catch_up_box_is_refused_rather_than_read_as_zero(): void
    {
        $this->actingAs($this->admin('blanker', true))
            ->post('/workspace/reminders', [
                'all_day_hour' => '9',
                'catch_up_minutes' => '',
                'due_soon_days' => '7',
            ])
            ->assertSessionHasErrors('catch_up_minutes');

        \App\Support\Settings::clearCache();
        $this->assertSame(120, TaskSettings::catchUpMinutes());
        $this->assertSame(0, DB::table('settings')
            ->where('setting_key', TaskSettings::KEY_CATCH_UP_MINUTES)->count());
    }

    /**
     * ⚠️ BUT A TYPED ZERO IS OBEYED. It is a real instruction — deliver nothing
     * that is already late — and the screen says what it costs beside the box.
     */
    public function test_a_typed_zero_catch_up_is_saved(): void
    {
        $this->actingAs($this->admin('zeroer', true))
            ->post('/workspace/reminders', [
                'all_day_hour' => '9',
                'catch_up_minutes' => '0',
                'due_soon_days' => '7',
            ])
            ->assertRedirect('/workspace/reminders');

        \App\Support\Settings::clearCache();
        $this->assertSame(0, TaskSettings::catchUpMinutes());
    }

    /**
     * Out-of-range values bounce with the field named, rather than being
     * clamped into something the administrator did not ask for.
     */
    public function test_out_of_range_values_are_refused(): void
    {
        $editor = $this->admin('ranger', true);

        $this->actingAs($editor)
            ->post('/workspace/reminders', [
                'all_day_hour' => '24',
                'catch_up_minutes' => '30',
                'due_soon_days' => '7',
            ])
            ->assertSessionHasErrors('all_day_hour');

        $this->actingAs($editor)
            ->post('/workspace/reminders', [
                'all_day_hour' => '9',
                'catch_up_minutes' => '30',
                // ⚠️ Zero days, which TaskSettings reads as "nobody said" — so
                // it could not be an instruction even if the rule let it through.
                'due_soon_days' => '0',
            ])
            ->assertSessionHasErrors('due_soon_days');

        \App\Support\Settings::clearCache();
        $this->assertSame(9, TaskSettings::allDayHour());
        $this->assertSame(7, TaskSettings::dueSoonDays());
    }

    /**
     * ⚠️ THE CEILINGS THEMSELVES ARE ACCEPTED, and one past them is not. The
     * range test above probes 24 and 0 — the bounds nobody typos — so an
     * off-by-one in `between:0,10080` would have shipped with a green suite and
     * with the screen's own `max` attribute mirroring the same wrong number.
     */
    public function test_the_advertised_maxima_are_accepted_and_one_more_is_not(): void
    {
        $editor = $this->admin('bounder', true);

        $this->actingAs($editor)
            ->post('/workspace/reminders', [
                'all_day_hour' => '23',
                'catch_up_minutes' => (string) TaskSettings::MAX_CATCH_UP_MINUTES,
                'due_soon_days' => (string) TaskSettings::MAX_DUE_SOON_DAYS,
            ])
            ->assertRedirect('/workspace/reminders')
            ->assertSessionHasNoErrors();

        \App\Support\Settings::clearCache();
        $this->assertSame([
            'all_day_hour' => 23,
            'catch_up_minutes' => TaskSettings::MAX_CATCH_UP_MINUTES,
            'due_soon_days' => TaskSettings::MAX_DUE_SOON_DAYS,
        ], TaskSettings::all());

        $this->actingAs($editor)
            ->post('/workspace/reminders', [
                'all_day_hour' => '23',
                'catch_up_minutes' => (string) (TaskSettings::MAX_CATCH_UP_MINUTES + 1),
                'due_soon_days' => (string) TaskSettings::MAX_DUE_SOON_DAYS,
            ])
            ->assertSessionHasErrors('catch_up_minutes');

        $this->actingAs($editor)
            ->post('/workspace/reminders', [
                'all_day_hour' => '23',
                'catch_up_minutes' => '30',
                'due_soon_days' => (string) (TaskSettings::MAX_DUE_SOON_DAYS + 1),
            ])
            ->assertSessionHasErrors('due_soon_days');
    }

    /**
     * ⚠️ THE HOUR REACHES THE BROWSER, and nothing else in the suite would
     * notice if it stopped. The React schedule picker greys a reminder whose
     * moment has gone by, measuring an all-day task from this number; the JS
     * tests exercise the function but cannot see whether any page ever sets
     * the value. Break the wire and the greying silently reverts to 9 while
     * every other test stays green.
     *
     * ⚠️ RE-POINTED AT `ScheduleChrome::for()`, NOT THE DELETED
     * `schedule-picker.blade.php` — that partial's own `window.TASKS_REMINDER_ALL_DAY_HOUR
     * = {{ … }};` line is gone with it, but {@see \App\Services\ScheduleChrome}'s
     * own class docblock says it is the direct successor: `'allDayHour' =>
     * (int) TaskSettings::allDayHour()`, "the same call `schedule-picker.blade.php`
     * prints into `window.TASKS_REMINDER_ALL_DAY_HOUR`" (its own words).
     * `packages/ui/components/app/schedule/ReminderList.tsx`'s own docblock confirms
     * the React reader: never the browser global, always `schedule.allDayHour`
     * off this same bundle — "one source, two readers, no drift" is the exact
     * property this test still pins, over the new wire instead of the old one.
     */
    public function test_the_schedule_chrome_tells_the_browser_the_configured_hour(): void
    {
        $this->assertSame(9, ScheduleChrome::for(now())['allDayHour']);

        TaskSettings::save(6, 120, 7);

        $this->assertSame(
            6,
            ScheduleChrome::for(now())['allDayHour'],
            'ScheduleChrome::for() answers a stale hour rather than the instance\'s own.'
        );
    }

    /**
     * The bare `/tasks/settings` path still lands on Teams — which is in the
     * Collaboration section now, and is still where that link has always gone.
     */
    public function test_the_bare_settings_path_still_lands_on_teams(): void
    {
        $this->actingAs($this->admin('typer'))
            ->get('/settings')
            ->assertRedirect('/workspace/teams');
    }

    /**
     * ⚠️ 24 FINISHED LABELS, BUILT SERVER-SIDE — §1.7's own contract, so a
     * batch that moves `sprintf('%02d:00', …)` into TSX instead breaks this
     * rather than shipping silently. The default hour carries
     * `app.reminder_settings_default` appended, exactly as
     * `reminders-body.blade.php` built it: `sprintf('%02d:00', $hour)` then a
     * non-breaking space, an em dash, a space, and the translated word.
     */
    public function test_the_hour_options_are_built_server_side_with_the_default_marked(): void
    {
        $this->actingAs($this->admin('hourly', true))
            ->get('/workspace/reminders')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Reminders')
                ->has('hours', 24)
                ->where('hours.0.value', '0')
                ->where('hours.0.label', '00:00')
                ->where('hours.9.value', '9')
                ->where(
                    'hours.9.label',
                    "09:00\u{00A0}— " . __('app.reminder_settings_default')
                )
                ->where('hours.23.value', '23')
                ->where('hours.23.label', '23:00')
                ->etc());
    }

    /**
     * ⚠️ THE BUG §1.1 ALSO FLAGS ON THE GENERAL SCREEN: `reminders-body.blade.php:73`
     * called `__('Save')`, a bare Laravel key with no `app.` namespace, which
     * renders as English in every locale. Fixed here to `app.save` — which
     * already exists, so no `// TODO(lang)` — rather than ported verbatim.
     */
    public function test_the_save_label_is_the_namespaced_key_not_the_bare_one(): void
    {
        $this->actingAs($this->admin('labeler', true))
            ->get('/workspace/reminders')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Reminders')
                ->where('text.save', __('app.save'))
                ->etc());
    }

    /**
     * ⚠️ THE `?panel=1` FRAGMENT SPLIT IS GONE — the same rule
     * `AnswersSettingsPanel::settingsTab()` states: an unknown or absent flag
     * is the page. This screen never used the fragment split (it always called
     * `view('app.settings.reminders', …)` directly), but pinning it here says
     * so for the ported screen too.
     */
    public function test_an_unknown_panel_flag_still_answers_the_inertia_page(): void
    {
        $this->actingAs($this->admin('panelflag', true))
            ->get('/workspace/reminders?panel=1')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/Reminders')
                ->etc());
    }

    /**
     * ⚠️ THE PORT'S OWN CONTRACT: THE PANEL GETS JSON, THE PAGE STILL GETS ITS
     * 302. `update()` used to `redirect()` unconditionally — right for the
     * Blade form, which sends neither the header nor `?panel=1`, and wrong for
     * a `fetch` caller under `X-Tasks-Panel`, which cannot read a redirect as
     * an answer. Both readers are asserted here.
     */
    public function test_a_panel_save_answers_json_and_a_bare_post_still_redirects(): void
    {
        $admin = $this->admin('panelsaver', true);

        $this->actingAs($admin)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/workspace/reminders', [
                'all_day_hour' => '10',
                'catch_up_minutes' => '15',
                'due_soon_days' => '5',
            ])
            ->assertOk()
            ->assertJson([
                'ok' => true,
                'message' => __('app.reminder_settings_saved'),
                'status' => 'success',
            ]);

        \App\Support\Settings::clearCache();
        $this->assertSame(
            ['all_day_hour' => 10, 'catch_up_minutes' => 15, 'due_soon_days' => 5],
            TaskSettings::all()
        );

        // The Blade form sends neither the header nor `?panel=1`, and gets
        // exactly what it always got: a redirect back to the page.
        // ⚠️ `withHeaders()` SETS A DEFAULT FOR EVERY REQUEST THIS TEST MAKES
        // AFTER IT, not only the next one — `flushHeaders()` is what makes
        // this second POST genuinely bare.
        $this->flushHeaders();
        $this->actingAs($admin)
            ->post('/workspace/reminders', [
                'all_day_hour' => '11',
                'catch_up_minutes' => '16',
                'due_soon_days' => '6',
            ])
            ->assertRedirect('/workspace/reminders');
    }

    /**
     * ⚠️ THE DEFECT THIS COMMIT FIXES, PINNED DIRECTLY. Before adopting
     * `settingsSaved()`, `update()` redirected unconditionally — even when
     * `TaskSettings::save()` itself refused (a half-migrated instance, a
     * permission problem: the branch `test_the_return_is_read`-style comment
     * in the controller describes). A fetch caller under the panel header got
     * a whole HTML page back for what the flash already knew was a failure,
     * `response.json()` threw, and a save that failed was — at best — reported
     * exactly like one that succeeded, with no way to tell them apart.
     *
     * `setting_value` is dropped for the width of this one request so
     * `Settings::set()`'s own `catch (Throwable)` fires for real, the same way
     * a half-migrated instance would trip it — {@see \Tests\Concerns\BuildsTaskSchema::dropColumnForTest()}'s
     * pattern, inlined here because this file does not pull in that trait.
     * `TestCase::scheduleSchemaRebuild()` is what makes that safe: the next
     * test's `setUp()` runs `migrate:fresh` before touching the database
     * again, so nothing here leaks into a test after it.
     */
    public function test_a_service_refusal_under_the_panel_answers_ok_false_with_the_failure_message(): void
    {
        $admin = $this->admin('refused', true);

        Schema::table('settings', static function (Blueprint $table): void {
            $table->dropColumn('setting_value');
        });
        TestCase::scheduleSchemaRebuild();

        $this->actingAs($admin)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/workspace/reminders', [
                'all_day_hour' => '10',
                'catch_up_minutes' => '15',
                'due_soon_days' => '5',
            ])
            ->assertOk()
            ->assertJson([
                'ok' => false,
                'message' => __('app.reminder_settings_save_failed'),
                'status' => 'danger',
            ]);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    /**
     * ⚠️ THE SECOND ARGUMENT IS THE WORKSPACE ROLE NOW, not module
     * permissions. This file's convention was `['module_tasks_view']` for
     * somebody who may look and `['…view', '…edit']` for somebody who may save
     * — a distinction Sentient OS drew with two grants and this product draws
     * with `tenant_users.role`: settings and billing are the tenant ADMIN's,
     * and everything about the work itself is decided per board.
     */
    private function admin(string $name, bool $workspaceAdmin = false): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => $workspaceAdmin ? \App\Support\Tenancy\Membership::ROLE_ADMIN : 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
