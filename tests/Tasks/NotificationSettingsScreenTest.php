<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\LiveUpdatePreference;
use App\Services\TaskAccessService;
use App\Services\TaskNotificationBatch;
use App\Services\TaskNotificationPreferences;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Arr;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The notification screen: one admin's own switches, and nobody else's.
 *
 * Three properties worth pinning, because each of them is a way this screen
 * could be quietly wrong rather than visibly broken:
 *
 *  1. **A view-only admin gets it.** Being told about work assigned to you is
 *     not an edit right, and the route deliberately carries no `,edit`. If it
 *     ever gains one, the people who most need this screen lose it.
 *  2. **Unticking actually saves.** An unchecked box posts nothing, so the
 *     controller reads absent as off — which only works while the form carries
 *     the whole matrix. A partial save would look identical on the screen and
 *     silently keep sending.
 *  3. **The save is keyed to the session.** There is no admin id in the payload
 *     at all; this asserts one admin's save leaves another's untouched.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/NotificationSettingsScreenTest.php
 */
final class NotificationSettingsScreenTest extends TestCase
{
    private TaskNotificationPreferences $preferences;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        app(TaskAccessService::class)->flush();
        $this->preferences = app(TaskNotificationPreferences::class);
    }

    /**
     * ⚠️ REWRITTEN FOR REACT (batch 4): there is no `name="notify[…][…]"`
     * markup to grep any more — the matrix is built client-side
     * (`resources/js/web/settings/tabs/Notifications.tsx`) from the
     * `events`/`channels`/`matrix` props, so this asserts the props name
     * every event and every channel instead, and that the matrix answers
     * every combination.
     */
    public function test_the_screen_draws_a_switch_for_every_event_and_channel(): void
    {
        $props = $this->actingAs($this->admin('reader', ['module_tasks_view']))
            ->get('/account/notifications')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('Account/Notifications'))
            ->inertiaProps();

        $eventKeys = array_column($props['events'], 'key');
        $channelKeys = array_column($props['channels'], 'key');

        $this->assertSame(TaskNotificationPreferences::EVENTS, $eventKeys);
        $this->assertSame(TaskNotificationPreferences::CHANNELS, $channelKeys);

        foreach (TaskNotificationPreferences::EVENTS as $event) {
            foreach (TaskNotificationPreferences::CHANNELS as $channel) {
                $this->assertArrayHasKey(
                    $channel,
                    $props['matrix'][$event],
                    "{$event}/{$channel} has no switch"
                );
            }
        }
    }

    /**
     * ⚠️ THE TAB BAR IS THE ONLY WAY BACK TO TEAMS from here — the rail item
     * points at Teams, not at a landing page — so a settings screen rendered
     * without it is a dead end.
     *
     * ⚠️ REPOINTED AT THE PROPS. `app-subnav` and the two literal hrefs were
     * Blade's tab strip; `resources/views/inertia.blade.php`'s `#app` draws
     * none of it any more (that view's own docblock says why), and a plain
     * substring probe would be vacuous besides — `json_encode` writes
     * `chrome.bar.subnav` with every `/` escaped (`\/account\/notifications`),
     * so a literal path could never match the response body even if the
     * markup still existed. `App\Services\Chrome::props()`'s `bar.subnav` is
     * what `Subnav.tsx` draws one row per, in order, and
     * `resources/js/web/chrome/__tests__/Subnav.test.tsx` is what proves it
     * actually renders one `data-nav-key` per entry.
     */
    public function test_the_settings_tab_bar_is_drawn_with_both_tabs(): void
    {
        $this->actingAs($this->admin('tabs', ['module_tasks_view']))
            ->get('/account/notifications')
            ->assertOk()
            ->assertInertia(function (Assert $page): void {
                $subnav = $page->toArray()['props']['chrome']['bar']['subnav'];

                // The account bar is untouched by the Collaboration move: it
                // is still every key TasksNavigation::groups()['account']
                // lists, in that order — not the two-item slice this test
                // used to grep the page for.
                $this->assertSame(
                    array_keys(\App\Services\TasksNavigation::groups()['account']),
                    array_column($subnav, 'key')
                );
                // ⚠️ RELATIVE, NOT `url()`'D. `Chrome::subnav()` builds every
                // href with `buildLocalUrl()`, the same bare-path helper the
                // rail and the section rows use — `chrome.user.urls.*` is the
                // one part of this prop tree that carries a host, and this
                // is not it.
                $this->assertContains('/account/notifications', array_column($subnav, 'href'));
                $this->assertContains('/account/profile', array_column($subnav, 'href'));
            });
    }

    /**
     * ⚠️ VIEW-ONLY, DELIBERATELY. See the note at the top of the class.
     */
    public function test_a_view_only_admin_may_open_and_save_it(): void
    {
        $reader = $this->admin('viewer', ['module_tasks_view']);

        $this->actingAs($reader)
            ->post('/account/notifications', [
                'notify' => ['assigned' => ['email' => '1']],
            ])
            ->assertRedirect('/account/notifications');

        $this->assertTrue($this->preferences->wants((int) $reader->id, 'assigned', 'email'));
    }

    /**
     * ⚠️ THE DEFAULT IS OPT-OUT. An admin who never opens this screen is told
     * about their work on the bell AND by email — deliberately, so nobody can
     * quietly ignore a task. The notice in every task email is what makes that
     * fair: it says where this screen is.
     */
    public function test_an_admin_who_never_opened_the_screen_gets_the_bell_and_email(): void
    {
        $reader = $this->admin('untouched', ['module_tasks_view']);

        $this->assertTrue($this->preferences->wants((int) $reader->id, 'assigned', 'internal'));
        $this->assertTrue($this->preferences->wants((int) $reader->id, 'assigned', 'email'));
        $this->assertTrue($this->preferences->digestEnabled((int) $reader->id));
    }

    /**
     * Email defaults on for every event, not only for assignment — a row that
     * shipped with mail off would be a silent hole in the default.
     */
    public function test_email_defaults_on_for_every_event(): void
    {
        $reader = $this->admin('everyevent', ['module_tasks_view']);

        foreach (TaskNotificationPreferences::EVENTS as $event) {
            $this->assertTrue(
                $this->preferences->wants((int) $reader->id, $event, 'email'),
                "{$event} does not default to email"
            );
        }
    }

    /**
     * ⚠️ THE WHOLE MATRIX IS THE PAYLOAD. An unticked box posts nothing, so a
     * save that names only what is ON is the only way a switch can ever go off.
     */
    public function test_a_switch_can_be_turned_off(): void
    {
        $reader = $this->admin('quiet', ['module_tasks_view']);

        $this->actingAs($reader)
            ->post('/account/notifications', ['notify' => ['commented' => ['internal' => '1']]]);

        $this->assertTrue($this->preferences->wants((int) $reader->id, 'commented', 'internal'));
        // Absent from the payload, and therefore off — this is the assertion
        // that fails if the controller ever starts merging instead of replacing.
        $this->assertFalse($this->preferences->wants((int) $reader->id, 'assigned', 'internal'));
    }

    public function test_the_digest_can_be_switched_off_from_the_screen(): void
    {
        $reader = $this->admin('nodigest', ['module_tasks_view']);

        $this->actingAs($reader)->post('/account/notifications', []);

        $this->assertFalse($this->preferences->digestEnabled((int) $reader->id));
        // The key the digest itself reads, written in the shape it expects.
        // The key the digest itself reads, in the shape it expects: json.
        $this->assertSame(json_encode('off'), DB::table('preferences')
            ->where('user_id', $reader->id)
            ->where('key', TaskNotificationPreferences::DIGEST_KEY)
            ->value('value'));
    }

    /**
     * ⚠️ NO ADMIN ID TRAVELS IN THE REQUEST, so there is nothing to tamper
     * with — but the property is worth a test rather than a comment.
     */
    public function test_one_admins_save_leaves_another_alone(): void
    {
        $first = $this->admin('first', ['module_tasks_view']);
        $second = $this->admin('second', ['module_tasks_view']);

        // ⚠️ Probing an OPT-OUT, not an opt-in: email is on for both of them to
        // begin with, so the only save that proves isolation is one that turns
        // it off. An opt-in probe would pass on the default alone.
        $this->actingAs($first)->post('/account/notifications', [
            'notify' => ['mentioned' => ['internal' => '1']],
        ]);

        $this->assertFalse($this->preferences->wants((int) $first->id, 'mentioned', 'email'));
        $this->assertTrue($this->preferences->wants((int) $second->id, 'mentioned', 'email'));
    }

    // ------------------------------------------------- updates on screen

    /**
     * ⚠️ ABSENT IS LIVE, which is what the product has always done and what the
     * great majority of readers want. Stated as its own test because the
     * failure is silent in the worst direction: a default of "held" would mean
     * every board on the instance quietly stopped moving.
     */
    public function test_an_admin_who_never_opened_the_screen_keeps_live_updates(): void
    {
        $reader = $this->admin('stilllive', ['module_tasks_view']);

        $this->assertFalse(app(LiveUpdatePreference::class)->heldFor((int) $reader->id));
    }

    public function test_the_switch_holds_updates_and_unticking_releases_them(): void
    {
        $reader = $this->admin('holder', ['module_tasks_view']);

        $this->actingAs($reader)->post('/account/notifications', ['live_hold' => '1']);
        $this->assertTrue(app(LiveUpdatePreference::class)->heldFor((int) $reader->id));

        // ⚠️ AND ABSENT RELEASES, because an unticked box posts nothing at all
        // — the same rule the matrix above it follows, and the only reading
        // that lets the switch be turned back off.
        $this->actingAs($reader)->post('/account/notifications', []);
        $this->assertFalse(app(LiveUpdatePreference::class)->heldFor((int) $reader->id));
    }

    /**
     * ⚠️ AN UNREADABLE VALUE IS LIVE, NOT HELD. A stored string nobody can
     * parse would otherwise be a reader whose board stopped updating with
     * nothing on any screen to explain it, so the ambiguous answer has to be
     * the harmless one.
     */
    public function test_a_value_nobody_can_read_leaves_updates_live(): void
    {
        $reader = $this->admin('garbled', ['module_tasks_view']);

        foreach (['', 'true', '1', 'yes', 'HELD'] as $stored) {
            DB::table('preferences')->updateOrInsert(
                ['user_id' => (int) $reader->id, 'key' => LiveUpdatePreference::SETTING_KEY],
                ['value' => json_encode($stored)]
            );

            $this->assertFalse(
                (new LiveUpdatePreference())->heldFor((int) $reader->id),
                sprintf('%s was read as "hold".', var_export($stored, true))
            );
        }
    }

    /**
     * ⚠️ THE COMPOSER IS WHAT CARRIED IT TO THE PAGE, not the four controllers
     * that draw a board — so this rendered the partial rather than asserting
     * on a controller, and a fifth screen that included the partial could not
     * forget it.
     *
     * ⚠️ RE-POINTED AT THE SHARED `live` INERTIA PROP — `app.partials.live`
     * and its `TasksServiceProvider::composeTaskLiveHold()` composer are both
     * gone with the rest of the vanilla Blade stack. Their SUCCESSOR is
     * named in the very docblock the composer left behind:
     * {@see \App\Http\Middleware\HandleInertiaRequests::share()}'s own `live`
     * closure carries the comment "`TasksServiceProvider::composeTaskLiveHold()`
     * … is the same call it makes — not a session key, not a re-derivation" —
     * `'hold' => app(LiveUpdatePreference::class)->heldFor($adminId)`, shared
     * onto every Inertia DOCUMENT request (never a partial `X-Inertia` visit,
     * by that closure's own early return) the identical way the deleted
     * partial reached every Blade page. `/account/notifications` is one
     * document among the "fifth screen" this test was always about — any of
     * them would prove the same shared prop.
     */
    public function test_the_live_prop_carries_the_readers_answer(): void
    {
        $reader = $this->admin('watcher', ['module_tasks_view']);

        $props = $this->actingAs($reader)->get('/account/notifications')->assertOk()->inertiaProps();
        $this->assertFalse($props['live']['hold']);

        app(LiveUpdatePreference::class)->remember((int) $reader->id, true);

        $held = $this->actingAs($reader)->get('/account/notifications')->assertOk()->inertiaProps();
        $this->assertTrue($held['live']['hold']);
    }

    // -------------------------------------------------- the React transport

    /**
     * ⚠️ THE JSON BRANCH AND THE PAGE CARRY THE SAME PAYLOAD — see
     * `AppearanceSettingsScreenTest`'s own version of this test for why the
     * comparison is `Arr::only($pageProps, array_keys($json))` rather than
     * the page's whole prop bag: `chrome`/`reader`/`locale`/`errors`/
     * `settings` are shared onto every Inertia visit and never reach
     * `response()->json($props)` at all.
     */
    public function test_the_dialogs_json_and_the_pages_props_are_the_same_payload(): void
    {
        $reader = $this->admin('parity', ['module_tasks_view']);

        $pageProps = $this->actingAs($reader)
            ->get('/account/notifications')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('Account/Notifications'))
            ->inertiaProps();

        $json = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/notifications')
            ->assertOk()
            ->json();

        $this->assertNotSame([], $json, 'an empty payload would make every claim below vacuous');

        $this->assertSame($json, Arr::only($pageProps, array_keys($json)));
    }

    public function test_the_dialog_answers_json_with_every_field_the_view_needs(): void
    {
        $reader = $this->admin('dialoguser', ['module_tasks_view']);

        $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/notifications')
            ->assertOk()
            ->assertJsonStructure([
                'events',
                'channels',
                'matrix',
                'batched',
                'batchExempt',
                'digestEnabled',
                'quietHours',
                'liveHold',
                'labels',
                'title',
                'url',
                'bodyClass',
                'flash',
            ]);
    }

    public function test_a_write_from_the_dialog_answers_ok_message_and_status(): void
    {
        $reader = $this->admin('dialogsave', ['module_tasks_view']);

        $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/notifications', ['notify' => ['assigned' => ['email' => '1']]])
            ->assertOk()
            ->assertJsonStructure(['ok', 'message', 'status']);
    }

    /**
     * ⚠️ THE QUIET-HOURS REFUSAL IS A PARTIAL-FAILURE MESSAGE, NEVER A 422 —
     * `NotificationSettingsController::saveQuietHours()`: the rest of the
     * matrix is stored either way, so this is `settingsSaved()`'s ordinary
     * `{ok, message, status}` shape with `ok: false`, not `errors.<field>`.
     */
    public function test_the_quiet_hours_refusal_answers_a_partial_failure_message(): void
    {
        $reader = $this->admin('quietrefused', ['module_tasks_view']);

        $json = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/notifications', [
                'notify' => ['assigned' => ['email' => '1']],
                'quiet_on' => '1',
                'quiet_from' => '09:00',
                'quiet_to' => '09:00',
            ])
            ->assertOk()
            ->json();

        $this->assertFalse($json['ok']);
        $this->assertSame('danger', $json['status']);
        $this->assertArrayNotHasKey('errors', $json);

        // The rest of the matrix was stored either way.
        $this->assertTrue($this->preferences->wants((int) $reader->id, 'assigned', 'email'));
    }

    /**
     * ⚠️ THE BATCHED COLUMN IS SKIPPED FOR EXEMPT EVENTS —
     * `TaskNotificationBatch::EXEMPT_EVENTS`, carried as its own prop so the
     * client never has to know the rule, only the list.
     */
    public function test_the_batch_exempt_list_matches_the_service(): void
    {
        $reader = $this->admin('exempt', ['module_tasks_view']);

        $props = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/notifications')
            ->assertOk()
            ->json();

        $this->assertSame(TaskNotificationBatch::EXEMPT_EVENTS, $props['batchExempt']);
    }

    /**
     * ⚠️ THE WHOLE-PAYLOAD SECRET CHECK — dev-docs/2026-09-05-react-settings-
     * dialog.md §6. This tab carries no one-shot secret of its own, but
     * `$user->remember_token` is checked regardless, on every tab.
     */
    public function test_no_branch_ever_carries_remember_token(): void
    {
        $reader = $this->admin('nosecret', ['module_tasks_view']);
        DB::table('users')->where('id', $reader->id)->update(['remember_token' => 'super-secret-token-value']);

        $pageBody = (string) $this->actingAs($reader)->get('/account/notifications')->assertOk()->getContent();
        $this->assertStringNotContainsString('super-secret-token-value', $pageBody);

        $jsonBody = (string) $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/notifications')
            ->assertOk()
            ->getContent();
        $this->assertStringNotContainsString('super-secret-token-value', $jsonBody);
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
    private function admin(string $name, array $permissions): User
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
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
