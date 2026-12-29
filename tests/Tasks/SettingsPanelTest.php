<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The settings tabs answering twice from one payload: as the Inertia page
 * they have always been, and as the JSON the React settings dialog's own
 * fetch reads — {@see \App\Http\Controllers\Concerns\AnswersSettingsPanel::settingsTab()}.
 *
 * ⚠️ AND THE WRITE IS THE HALF THAT BITES. `fetch` follows a 302 silently, so
 * a controller that answered the dialog with a redirect would hand it a
 * whole settings page as the result of a save — and that GET consumes the
 * flash on the way past, leaving nothing to say whether the write landed. The
 * two write cases pin the JSON answer and the message inside it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SettingsPanelTest.php
 */
final class SettingsPanelTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_25_190000_create_task_goal_preferences_table',
        '2026_08_27_180000_add_goals_off_and_grace_to_task_goal_preferences',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private User $reader;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        app(TaskAccessService::class)->flush();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);

        app(TaskAccessService::class)->flush();
    }

    // -------------------------------------------------------------- the read

    public function test_a_tab_asked_for_as_a_page_brings_its_whole_screen(): void
    {
        $html = (string) $this->actingAs($this->reader)
            ->get('/account/goals')
            ->assertStatus(200)
            ->getContent();

        $this->assertStringContainsString('<!DOCTYPE', $html);
        $this->assertStringContainsString(__('app.goal_daily_label'), $html);
    }

    public function test_the_same_tab_asked_for_by_the_dialog_brings_only_its_json(): void
    {
        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/goals')
            ->assertStatus(200)
            ->json();

        // ⚠️ THE SAME CONTENT, WITHOUT THE DOCUMENT AROUND IT. The dialog's
        // own fetch reads an explicit array of the tab's own props, never a
        // whole HTML page.
        $this->assertSame(__('app.goal_daily_label'), $json['labels']['dailyLabel']);
    }

    public function test_an_unknown_panel_value_is_the_page_rather_than_an_error(): void
    {
        // The parameter is a hint from our own script about how the answer will
        // be used. A reader who types one by hand, or a link cached from a
        // future version, gets the whole screen rather than a 404.
        $html = (string) $this->actingAs($this->reader)
            ->get('/account/goals?panel=banana')
            ->assertStatus(200)
            ->getContent();

        $this->assertStringContainsString('<!DOCTYPE', $html);
    }

    // ------------------------------------------------------------- the write

    public function test_a_save_from_the_page_still_redirects(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/goals', ['daily_goal' => 7, 'weekly_goal' => 30, 'grace_days' => 0])
            ->assertRedirect('/account/goals');

        $this->assertSame(
            7,
            (int) DB::table('goal_preferences')->where('user_id', (int) $this->reader->id)->value('daily_goal')
        );
    }

    public function test_a_save_from_the_panel_answers_json_and_carries_the_message(): void
    {
        $answer = $this->actingAs($this->reader)
            ->post(
                '/account/goals',
                ['daily_goal' => 9, 'weekly_goal' => 40, 'grace_days' => 0],
                ['X-Tasks-Panel' => '1']
            )
            ->assertStatus(200)
            ->json();

        $this->assertTrue($answer['ok']);
        $this->assertSame(__('app.goal_saved'), $answer['message']);
        $this->assertSame('success', $answer['status']);

        $this->assertSame(
            9,
            (int) DB::table('goal_preferences')->where('user_id', (int) $this->reader->id)->value('daily_goal')
        );
    }

    public function test_the_panel_answer_leaves_no_flash_behind(): void
    {
        // ⚠️ THE MODAL HAS NO FOLLOWING GET TO DRAW THE FLASH, so a message
        // left in the session surfaces minutes later above an unrelated screen.
        // settingsSaved() reads it — which clears it — on that branch alone.
        $this->actingAs($this->reader)
            ->post(
                '/account/goals',
                ['daily_goal' => 6, 'weekly_goal' => 30, 'grace_days' => 0],
                ['X-Tasks-Panel' => '1']
            )
            ->assertStatus(200);

        $this->assertNull(session('flash'));
    }

    // ------------------------------------------------------------- the modal

    /**
     * ⚠️ RE-POINTED AT THE `settings` PROP, NOT MARKUP OR A SCRAPED SCRIPT
     * TAG — `/mine` answers Inertia unconditionally now and carries no
     * `piju-settings` island at all (`Shell.tsx` draws the same dialog
     * inside the tree already running — see `SectionLayoutTest`'s own
     * fix). Both old checks were markup/text a React `Rail.tsx` never
     * emits into a server response any more, which made `assertStringNot
     * ContainsString` pass for free the moment the island was deleted — the
     * "an assertion that would pass against an empty screen is not a
     * repair" trap. `tabs`/`index` are the two places a permitted-or-not
     * tab could show up on the wire — {@see \App\Services\SettingsDialog::tabs()}
     * (the rail's own rows, `key`s bare, un-prefixed) and
     * {@see \App\Services\SettingsDialog::index()} (the search hits, `kind:
     * 'tab', tab: <key>`) — and both are asserted absent directly.
     */
    public function test_the_dialog_does_not_offer_a_tab_this_reader_may_not_open(): void
    {
        // The Usage tab is superadmin-only and its route carries the
        // `superadmin` middleware, so offering it here would be offering a
        // fetch that is refused — and a search hit that answers with a 403 is
        // worse than no hit, because it says the setting is there.
        $settings = $this->actingAs($this->reader)
            ->get('/mine')
            ->assertStatus(200)
            ->inertiaProps('settings');

        $this->assertNotContains(
            'usage',
            array_column($settings['tabs'], 'key'),
            'the rail must not carry a usage row for a reader who is not a superadmin.'
        );

        foreach ($settings['index'] as $entry) {
            $this->assertFalse(
                ($entry['kind'] ?? null) === 'tab' && ($entry['tab'] ?? null) === 'usage',
                'the search index must carry no hit for the usage tab.'
            );
        }
    }

    /**
     * ⚠️ THE PAGE HITS ARE GATED BOTH WAYS. A workspace page's entry in the
     * index (`/workspace/reminders`, `/workspace/teams`, …) is a link out of
     * the dialog to a route behind `tenant.admin`: a member offered one gets
     * a 403 dressed as a search result, and an admin offered none types
     * "reminders" and is told nothing matches. Nothing pinned either
     * direction — deleting the gate, or inverting it, left the suite green.
     *
     * ⚠️ AGAINST THE `settings` INERTIA PROP NOW, NOT A SCRAPED
     * `piju-settings` BLOB — `/mine` answers Inertia unconditionally and
     * carries no Blade-drawn island at all (see `SectionLayoutTest`'s own
     * fix for the same page). The raw-JSON regex this test used to run
     * existed only to work around scraping a `json_encode()`d `<script>`
     * tag out of rendered HTML — a decoded PHP array has no escaping left
     * to account for, so the same gate is asserted directly against
     * {@see \App\Services\SettingsDialog::index()}'s own `kind`/`href`
     * fields instead.
     */
    public function test_the_workspace_page_hits_are_offered_to_an_admin_and_to_nobody_else(): void
    {
        $member = $this->actingAs($this->reader)->get('/mine')->assertStatus(200)->inertiaProps('settings.index');

        foreach ($member as $entry) {
            $this->assertNotSame('page', $entry['kind'] ?? null, 'a member must be offered no "page" kind hit at all.');
        }

        $admin = $this->actingAs($this->admin('runs-it', [], true))
            ->get('/mine')
            ->assertStatus(200)
            ->inertiaProps('settings.index');

        foreach (['reminders', 'teams', 'ai', 'people'] as $page) {
            // ⚠️ THE FRAGMENT IS OPTIONAL HERE, AND IT IS NOT DECORATION.
            // Work surfaces page 14 restored the `#anchor` a page entry
            // carries (`SettingsDialog::index()`), so these hrefs now read
            // `/workspace/reminders#reminders-all-day`. What this test is
            // about is the GATE — that an admin is offered the entry and a
            // member is not — so it matches the path and lets the fragment
            // be there or not, rather than re-pinning a detail
            // `SettingsIndexTest` already owns.
            $hit = null;

            foreach ($admin as $entry) {
                if (
                    ($entry['kind'] ?? null) === 'page'
                    && preg_match('~/workspace/' . $page . '(#[^/]*)?$~', (string) ($entry['href'] ?? ''))
                ) {
                    $hit = $entry;
                    break;
                }
            }

            $this->assertNotNull($hit, "an admin is not offered the {$page} page");
        }
    }

    /**
     * @return void
     */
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
    private function admin(string $name, array $permissions, bool $workspaceAdmin = false): User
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
            'role' => $workspaceAdmin ? 'admin' : 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
