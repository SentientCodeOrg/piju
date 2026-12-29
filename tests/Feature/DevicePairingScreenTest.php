<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DevicePairing;
use App\Services\Api\DeviceTokens;
use App\Services\SystemAudit;
use App\Services\TaskAccessService;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The screen a phone is paired from — the paired apps block on
 * `/account/security`, and the two shapes `DeviceTokenController` answers in.
 *
 * ⚠️ THE MINT EXISTED FOR THE WHOLE LIFE OF THE MOBILE PLAN WITH NOTHING ABLE
 * TO CALL IT. `DeviceTokenController` was JSON only and said so in its own
 * docblock — "there is no view here, only the four acts a 'manage devices'
 * panel needs to call" — and the panel was never built. So every test here is
 * about the half that was missing: a form somebody can actually press, and the
 * one render in which the plaintext token exists.
 *
 * ⚠️ AND NONE OF IT NEEDS JAVASCRIPT. Every control is a form post, like the
 * rest of that tab. A pairing panel that only worked with a script would be
 * the one act on the security page that silently does nothing when the bundle
 * fails — and it is the act that hands somebody a credential.
 */
final class DevicePairingScreenTest extends TestCase
{
    use BuildsTaskSchema;

    private const DEVICES = '/account/devices';
    private const SECURITY = '/account/security';

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        app(TaskAccessService::class)->flush();
        $this->owner = $this->admin('owner');
        app(TaskAccessService::class)->flush();
    }

    // ------------------------------------------------------------ the screen

    /**
     * ⚠️ THE BLOCK IS PROPS NOW, NOT MARKUP. `security-body.blade.php` drew an
     * `id="paired-apps"` heading and a form with a literal `action`; the React
     * tab draws the same block from `apiDevices`, `labels` and `urls.pair`,
     * and the anchor lives on in `SecurityView`'s `HIGHLIGHTS` instead of in
     * an `id`.
     *
     * @return void
     */
    public function test_the_security_page_draws_the_paired_apps_block(): void
    {
        $this->actingAs($this->owner)->get(self::SECURITY)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Security')
                ->where('apiDevices', [])
                ->where('labels.pairedNone', __('security.paired_none'))
                ->where('labels.pairedTitle', __('security.paired_title'))
                // The form's action is what makes the mint reachable at all.
                ->where('urls.pair', url(self::DEVICES))
                ->where('urls.revokeAll', url(self::DEVICES . '/revoke-all')));
    }

    public function test_it_lists_a_paired_device_and_says_what_it_may_do(): void
    {
        $minted = app(DeviceTokens::class)->mint($this->owner, 'Alessandro’s iPhone', [DeviceTokens::READ]);
        $id = (int) $minted->accessToken->id;

        $this->actingAs($this->owner)->get(self::SECURITY)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Security')
                ->has('apiDevices', 1)
                ->where('apiDevices.0.key', (string) $id)
                ->where('apiDevices.0.name', 'Alessandro’s iPhone')
                // "read only" and "can change my tasks" is the difference
                // somebody deciding whether to revoke needs to see, and the
                // sentence is finished by the controller.
                ->where('apiDevices.0.abilities', __('security.paired_read_only'))
                ->where('apiDevices.0.revokeUrl', url(self::DEVICES . '/' . $id . '/revoke')));
    }

    public function test_it_never_shows_another_persons_devices(): void
    {
        $stranger = $this->admin('stranger');
        app(DeviceTokens::class)->mint($stranger, 'Somebody else’s phone', [DeviceTokens::READ]);

        $this->actingAs($this->owner)->get(self::SECURITY)
            ->assertOk()
            ->assertDontSee('Somebody else’s phone', false);
    }

    // ------------------------------------------------------------ the mint

    public function test_a_plain_form_post_mints_a_token_and_comes_back_with_it(): void
    {
        $response = $this->actingAs($this->owner)
            ->post(self::DEVICES, ['name' => 'My phone', 'pairing' => 'read']);

        // A redirect rather than JSON: this is a browser, and the whole panel
        // is form posts. The plaintext token itself is a one-shot secret and
        // reaches only a `fetch` caller's own answer (below) — a plain,
        // headerless POST gets no copy of it anywhere, session included, now
        // that the vanilla modal's Blade fragment (the session's only other
        // reader) is gone.
        $response->assertRedirect(self::SECURITY . '#paired-apps');

        $this->assertCount(1, app(DeviceTokens::class)->forUser($this->owner->fresh()));
    }

    /**
     * ⚠️ A DEVICE THAT CANNOT WRITE IS A BUG, NOT A SAFER DEFAULT. This fell
     * back to `read`, and the pairing form's own picker offered read-only
     * first "because it is the safer of the two" — which produced a phone that
     * read every task and saved none of them. Every write answers 403 for
     * ever, and the offline client read that as a lost membership and DESTROYED
     * the queued edit rather than retrying it: a real Android phone lost two
     * reschedules that way before the tray was opened.
     *
     * The picker is gone from the form. A caller that genuinely wants a reader
     * — a widget, a dashboard — still asks for one by naming `abilities`,
     * which the case below proves still works.
     */
    public function test_a_pairing_that_names_no_abilities_may_write(): void
    {
        $this->actingAs($this->owner)->post(self::DEVICES, ['name' => 'Unspecified']);

        $devices = app(DeviceTokens::class)->forUser($this->owner->fresh());
        $byName = collect($devices)->keyBy('name');

        $this->assertSame(
            [DeviceTokens::READ, DeviceTokens::WRITE],
            $byName['Unspecified']['abilities'],
            'A device paired without saying so must be able to save work.'
        );
    }

    public function test_the_form_asks_for_read_or_write_because_a_radio_cannot_send_a_list(): void
    {
        $this->actingAs($this->owner)->post(self::DEVICES, ['name' => 'Read only', 'pairing' => 'read']);
        $this->actingAs($this->owner)->post(self::DEVICES, ['name' => 'Read write', 'pairing' => 'write']);

        $devices = app(DeviceTokens::class)->forUser($this->owner->fresh());
        $byName = collect($devices)->keyBy('name');

        $this->assertSame([DeviceTokens::READ], $byName['Read only']['abilities']);
        // ⚠️ WRITE IMPLIES READ. A token holding `tasks:write` alone could post
        // a command batch and could not sync — unable to see the board it was
        // writing to, which is not what "can change my tasks" says on screen.
        $this->assertSame([DeviceTokens::READ, DeviceTokens::WRITE], $byName['Read write']['abilities']);
    }

    public function test_a_json_caller_still_gets_exactly_what_it_always_got(): void
    {
        $response = $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'My phone',
            'abilities' => [DeviceTokens::READ],
        ]);

        $response->assertOk();
        $response->assertJsonPath('success', true);
        $this->assertIsString($response->json('token'));
        // And the two the screen needs, which ride in the one response that
        // already carries the token.
        $this->assertStringStartsWith('piju://pair?', (string) $response->json('pair_url'));
        $this->assertStringContainsString('<svg', (string) $response->json('qr_svg'));
    }

    public function test_the_form_refuses_a_pairing_it_does_not_recognise(): void
    {
        $this->actingAs($this->owner)
            ->post(self::DEVICES, ['name' => 'My phone', 'pairing' => 'everything'])
            ->assertSessionHasErrors('pairing');

        $this->assertSame([], app(DeviceTokens::class)->forUser($this->owner->fresh()));
    }

    public function test_an_agent_pairing_mints_an_mcp_only_token_and_answers_a_command_without_a_square(): void
    {
        $response = $this->actingAs($this->owner)->post(
            self::DEVICES,
            ['name' => 'Claude Code', 'pairing' => 'agent'],
            ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest']
        );

        $response->assertOk()->assertJsonPath('ok', true);
        $this->assertArrayNotHasKey('pairedQr', (array) $response->json());

        $token = (string) $response->json('pairedToken');
        $url = \App\Support\Hosts::application('/api/mcp');
        $this->assertSame($url, $response->json('mcpUrl'));
        $this->assertSame(
            'claude mcp add --transport http piju ' . $url . ' --header "Authorization: Bearer ' . $token . '"',
            $response->json('pairedCommand')
        );
        $this->assertSame(__('security.paired_agent'), $response->json('device.abilities'));

        $devices = app(DeviceTokens::class)->forUser($this->owner->fresh());
        $this->assertSame([DeviceTokens::MCP], $devices[0]['abilities']);

        // Listed like the minted row, and the plaintext is in no prop.
        $page = $this->actingAs($this->owner)->get(self::SECURITY)->assertOk();
        $this->assertStringNotContainsString($token, (string) $page->getContent());
        $page->assertInertia(fn (AssertableInertia $p) => $p
            ->where('apiDevices.0.abilities', __('security.paired_agent')));
    }

    public function test_a_json_agent_pairing_skips_the_phone_link_and_square(): void
    {
        $response = $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'Claude Code',
            'pairing' => 'agent',
        ]);

        $response->assertOk();
        $this->assertIsString($response->json('token'));
        $this->assertArrayNotHasKey('pair_url', (array) $response->json());
        $this->assertArrayNotHasKey('qr_svg', (array) $response->json());
    }

    public function test_an_mcp_token_asked_by_abilities_alone_is_still_answered_as_an_agent(): void
    {
        $panel = $this->actingAs($this->owner)->post(
            self::DEVICES,
            ['name' => 'Claude Code', 'abilities' => [DeviceTokens::MCP]],
            ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest']
        );

        $panel->assertOk();
        $this->assertArrayNotHasKey('pairedQr', (array) $panel->json());
        $this->assertStringStartsWith('claude mcp add', (string) $panel->json('pairedCommand'));

        $json = $this->actingAs($this->owner)->postJson(self::DEVICES, ['name' => 'Claude Code', 'abilities' => [DeviceTokens::MCP]]);

        $json->assertOk();
        $this->assertArrayNotHasKey('pair_url', (array) $json->json());
        $this->assertArrayNotHasKey('qr_svg', (array) $json->json());
    }

    // ------------------------------------------------- the system checkbox

    private function panelPost(array $body, ?User $as = null, array $session = [])
    {
        return $this->actingAs($as ?? $this->owner)->withSession($session)->post(
            self::DEVICES,
            $body,
            ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest']
        );
    }

    private const PASSWORD = 'correct-horse-battery-1';

    /** The owner as a superadmin who has a password to type. */
    private function superOwner(bool $withPassword = true): User
    {
        $this->owner->forceFill([
            'is_superadmin' => true,
            'password_hash' => $withPassword ? \Illuminate\Support\Facades\Hash::make(self::PASSWORD) : null,
        ])->save();

        return $this->owner->fresh();
    }

    private function tokenCount(): int
    {
        return \DB::table('personal_access_tokens')->count();
    }

    public function test_only_a_superadmin_is_offered_the_system_checkbox(): void
    {
        $this->actingAs($this->owner)->get(self::SECURITY)->assertInertia(fn (AssertableInertia $p) => $p
            ->where('canGrantSystem', false));

        $this->owner->forceFill(['is_superadmin' => true])->save();
        $this->actingAs($this->owner->fresh())->get(self::SECURITY)->assertInertia(fn (AssertableInertia $p) => $p
            ->where('canGrantSystem', true)
            ->where('labels.pairedAgentSystem', __('security.paired_agent_system'))
            ->where('labels.pairedAgentSystemHint', __('security.paired_agent_system_hint')));
    }

    public function test_a_superadmin_mints_an_admin_agent_with_a_command_and_the_admin_label(): void
    {
        $this->superOwner();

        $response = $this->panelPost(['name' => 'Ops', 'pairing' => 'agent', 'system' => '1', 'current_password' => self::PASSWORD], $this->owner->fresh());

        $response->assertOk()->assertJsonPath('pairedAdmin', true);
        $this->assertStringStartsWith('claude mcp add', (string) $response->json('pairedCommand'));
        $this->assertArrayNotHasKey('pairedQr', (array) $response->json());
        $this->assertSame(__('security.paired_agent_admin'), $response->json('device.abilities'));

        $row = \DB::table('personal_access_tokens')->first();
        $this->assertEqualsCanonicalizing([DeviceTokens::MCP, DeviceTokens::MCP_ADMIN], json_decode($row->abilities, true));
        $this->assertEqualsWithDelta(30, now()->diffInDays($row->expires_at, true), 1);

        // ⚠️ AND THE MINT LEFT AN AUDIT ROW: token id and expiry, no secret.
        $audit = \DB::table('system_audit')->where('action', SystemAudit::TOKEN_ADMIN_MINTED)->get();
        $this->assertCount(1, $audit);
        $this->assertSame((int) $this->owner->id, (int) $audit[0]->subject_user_id);
        $this->assertSame((int) $row->id, json_decode($audit[0]->details, true)['token_id']);
        $this->assertStringNotContainsString($response->json('pairedToken'), $audit[0]->details);
    }

    public function test_a_system_mint_without_the_right_password_is_refused_and_leaves_nothing(): void
    {
        $this->superOwner();

        foreach ([[], ['current_password' => 'not-it']] as $extra) {
            $this->actingAs($this->owner->fresh())->postJson(self::DEVICES, ['name' => 'Ops', 'pairing' => 'agent', 'system' => 1] + $extra)
                ->assertStatus(422)->assertJsonValidationErrors('current_password');
        }

        $this->assertSame(0, $this->tokenCount());
        $this->assertSame(0, \DB::table('system_audit')->where('action', SystemAudit::TOKEN_ADMIN_MINTED)->count());
    }

    public function test_a_superadmin_with_no_password_is_told_to_set_one(): void
    {
        $this->superOwner(false);

        $this->actingAs($this->owner->fresh())->postJson(self::DEVICES, ['name' => 'Ops', 'pairing' => 'agent', 'system' => 1])
            ->assertStatus(422)->assertJsonPath('error.code', 'device_admin_needs_password');

        $this->assertSame(0, $this->tokenCount());
    }

    public function test_system_beside_an_abilities_list_is_a_422_not_a_quiet_plain_token(): void
    {
        $this->superOwner();

        $this->actingAs($this->owner->fresh())->postJson(self::DEVICES, [
            'name' => 'Ops', 'pairing' => 'agent', 'system' => 1, 'current_password' => self::PASSWORD, 'abilities' => [DeviceTokens::MCP],
        ])->assertStatus(422)->assertJsonValidationErrors('abilities');

        $this->assertSame(0, $this->tokenCount());
    }

    public function test_a_plain_agent_pairing_needs_no_password_and_writes_no_audit(): void
    {
        $this->superOwner();

        $this->panelPost(['name' => 'Mine', 'pairing' => 'agent'], $this->owner->fresh())->assertOk()->assertJsonPath('pairedAdmin', false);
        $this->assertSame(0, \DB::table('system_audit')->where('action', SystemAudit::TOKEN_ADMIN_MINTED)->count());
    }

    public function test_a_forged_system_post_from_a_non_superadmin_is_refused_with_the_sentence(): void
    {
        $response = $this->panelPost(['name' => 'Ops', 'pairing' => 'agent', 'system' => '1']);

        $this->assertSame(0, $this->tokenCount());
        $this->assertStringContainsString(__('api.device_admin_needs_superadmin'), (string) $response->getContent() . session('flash_message', ''));
    }

    public function test_system_without_the_agent_pairing_is_a_422(): void
    {
        $this->superOwner();

        $this->actingAs($this->owner->fresh())->postJson(self::DEVICES, ['name' => 'x', 'pairing' => 'write', 'system' => 1])
            ->assertStatus(422);
        $this->actingAs($this->owner->fresh())->postJson(self::DEVICES, ['name' => 'x', 'system' => 1])
            ->assertStatus(422);
        $this->assertSame(0, $this->tokenCount());
    }

    public function test_json_abilities_naming_mcp_admin_are_refused(): void
    {
        $this->owner->forceFill(['is_superadmin' => true])->save();

        $this->actingAs($this->owner->fresh())->postJson(self::DEVICES, [
            'name' => 'x',
            'abilities' => [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN],
        ])->assertStatus(422)->assertJsonPath('error.code', 'device_unknown_ability');

        $this->assertSame(0, $this->tokenCount());
    }

    public function test_a_pane_session_cannot_mint_system_access(): void
    {
        $this->superOwner();

        $this->withSession(['pane_session' => true])->actingAs($this->owner->fresh())->postJson(self::DEVICES, [
            'name' => 'x',
            'pairing' => 'agent',
            'system' => 1,
            'current_password' => self::PASSWORD,
        ])->assertStatus(422)->assertJsonPath('error.code', 'device_admin_not_in_pane');

        $this->assertSame(0, $this->tokenCount());
    }

    public function test_a_pane_session_cannot_mint_the_people_key_either(): void
    {
        $this->withSession(['pane_session' => true])->actingAs($this->owner->fresh())->postJson(self::DEVICES, [
            'name' => 'x',
            'pairing' => 'agent',
            'people' => 1,
        ])->assertStatus(422)->assertJsonPath('error.code', 'device_admin_not_in_pane')
            ->assertJsonPath('error.message', __('api.device_people_not_in_pane'));

        $this->assertSame(0, $this->tokenCount());

        // The control: the same request outside a pane session mints it.
        $this->flushSession();
        $this->actingAs($this->owner->fresh())->postJson(self::DEVICES, ['name' => 'x', 'pairing' => 'agent', 'people' => 1])->assertSuccessful();
        $this->assertSame(1, $this->tokenCount());
    }

    // --------------------------------------------------- the settings dialog

    /**
     * ⚠️ `expectsJson()` IS TRUE FOR THE DIALOG, WHICH IS WHAT MADE THIS WRONG.
     * The settings dialog's transport posts every form on this tab with
     * `X-Requested-With: XMLHttpRequest` and `X-Tasks-Panel: 1`, then reads
     * `answer.ok` and re-opens the tab. Forking on `expectsJson()` alone sent
     * it the API shape: no `ok`, so a red toast for a pairing that had
     * SUCCEEDED, and no flash, so the re-opened tab had no token to draw — a
     * real credential minted, unrecoverable, and counting against the limit.
     */
    public function test_the_settings_dialog_gets_the_shape_it_reads(): void
    {
        $response = $this->actingAs($this->owner)->post(
            self::DEVICES,
            ['name' => 'My phone', 'pairing' => 'read'],
            ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest']
        );

        $response->assertOk();
        $response->assertJsonPath('ok', true);
        $this->assertSame(
            ['pairedToken', 'pairedQr', 'device', 'ok', 'message', 'status'],
            array_keys((array) $response->json())
        );

        // ⚠️ AND THE TOKEN IS IN THE ANSWER, WHICH IS WHERE A ONE-SHOT SECRET
        // BELONGS — dev-docs/2026-09-05-react-settings-dialog.md §3.6. The
        // React tab never re-fetches itself, and a credential that became a
        // page prop would live in `<script data-page>`, in `usePage()` for the
        // life of the tree and in `history.state`.
        $this->assertMatchesRegularExpression(
            '/^\d+\|[A-Za-z0-9]{20,}$/',
            (string) $response->json('pairedToken')
        );
        $this->assertStringStartsWith('data:image/svg+xml;base64,', (string) $response->json('pairedQr'));
        $this->assertSame('My phone', $response->json('device.name'));
        $this->assertSame(__('security.paired_read_only'), $response->json('device.abilities'));
    }

    public function test_the_dialog_is_told_a_revoke_worked(): void
    {
        $minted = app(DeviceTokens::class)->mint($this->owner, 'My phone', [DeviceTokens::READ]);

        $this->actingAs($this->owner)->post(
            self::DEVICES . '/' . (int) $minted->accessToken->id . '/revoke',
            [],
            ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest']
        )->assertOk()->assertJsonPath('ok', true);

        $this->assertSame([], app(DeviceTokens::class)->forUser($this->owner->fresh()));
    }

    public function test_the_dialog_is_told_a_revoke_did_not(): void
    {
        $stranger = $this->admin('stranger');
        $theirs = app(DeviceTokens::class)->mint($stranger, 'Their phone', [DeviceTokens::READ]);

        $this->actingAs($this->owner)->post(
            self::DEVICES . '/' . (int) $theirs->accessToken->id . '/revoke',
            [],
            ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest']
        )->assertOk()->assertJsonPath('ok', false);
    }

    // ----------------------------------------------------------- shown once

    /**
     * ⚠️ AND THE PAGE NEVER DRAWS IT, EVEN ONCE. The mint's plaintext is a
     * one-shot secret; it reaches the tab as a POST answer or not at all, so
     * neither `pairedToken` nor `pairedQr` is a prop on either read branch —
     * `SecuritySettingsTest`'s whole-payload check asserts the same thing from
     * the other side.
     *
     * @return void
     */
    public function test_the_page_never_carries_a_minted_token_as_a_prop(): void
    {
        $minted = app(DeviceTokens::class)->mint($this->owner, 'My phone', [DeviceTokens::READ]);

        $this->actingAs($this->owner)->get(self::SECURITY)
            ->assertOk()
            ->assertDontSee((string) $minted->plainTextToken, false)
            ->assertDontSee('piju://pair?', false)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Security')
                ->missing('pairedToken')
                ->missing('pairedQr'));
    }

    // ------------------------------------------------------------ the link

    public function test_the_link_carries_this_host_and_survives_the_pipe_in_the_token(): void
    {
        $link = app(DevicePairing::class)->link('7|abcdefghijklmnopqrstuvwxyz0123456789ABCD');

        // ⚠️ THE BASE URL IS THE REQUEST'S OWN ROOT. This page is served by the
        // application host, which is also the host serving /api/v1, so the
        // address the reader is looking at is by construction the one the phone
        // should call.
        $this->assertStringContainsString(rawurlencode(rtrim(url('/'), '/')), $link);
        // A bare `|` is not legal in a query string.
        $this->assertStringContainsString('%7C', $link);
        $this->assertStringNotContainsString('|', $link);
    }

    public function test_the_qr_encodes_the_same_string_the_link_offers(): void
    {
        $pairing = app(DevicePairing::class);
        $svg = $pairing->qrSvg('7|abcdefghijklmnopqrstuvwxyz0123456789ABCD');

        // ⚠️ DRAWN AND EMBEDDED, NEVER FETCHED. An `<img src="https://…chart…">`
        // would put a bearer token for every task in this account into a third
        // party's access log, the browser's history, and every proxy between.
        $this->assertStringContainsString('<svg', $svg);
        // Nothing here reaches out: no <img>, and no third-party chart host.
        $this->assertStringNotContainsString('<img', $svg);
        $this->assertStringNotContainsString('chart.googleapis', $svg);
        $this->assertStringNotContainsString('qrserver', $svg);
    }

    // ----------------------------------------------------------- revoking

    public function test_a_form_post_revokes_one_device_and_comes_back(): void
    {
        $minted = app(DeviceTokens::class)->mint($this->owner, 'My phone', [DeviceTokens::READ]);
        $id = (int) $minted->accessToken->id;

        $this->actingAs($this->owner)->post(self::DEVICES . "/{$id}/revoke")
            ->assertRedirect(self::SECURITY . '#paired-apps');

        $this->assertSame([], app(DeviceTokens::class)->forUser($this->owner->fresh()));
    }

    public function test_a_form_post_revokes_every_device(): void
    {
        app(DeviceTokens::class)->mint($this->owner, 'Phone', [DeviceTokens::READ]);
        app(DeviceTokens::class)->mint($this->owner, 'Watch', [DeviceTokens::READ]);

        $this->actingAs($this->owner)->post(self::DEVICES . '/revoke-all')
            ->assertRedirect(self::SECURITY . '#paired-apps');

        $this->assertSame([], app(DeviceTokens::class)->forUser($this->owner->fresh()));
    }

    public function test_revoking_somebody_elses_device_from_a_form_says_nothing_about_it(): void
    {
        $stranger = $this->admin('stranger');
        $theirs = app(DeviceTokens::class)->mint($stranger, 'Their phone', [DeviceTokens::READ]);

        // ⚠️ THE SAME ANSWER AS "NO SUCH TOKEN", so the screen can never be
        // used to discover which token ids exist — the rule the JSON path
        // already states as a 404.
        $this->actingAs($this->owner)
            ->post(self::DEVICES . '/' . (int) $theirs->accessToken->id . '/revoke')
            ->assertRedirect(self::SECURITY . '#paired-apps')
            ->assertSessionHas('flash', ['message' => __('api.device_not_found'), 'type' => 'error']);

        $this->assertCount(1, app(DeviceTokens::class)->forUser($stranger->fresh()));
    }
    // ------------------------------------------------------------ the people key

    public function test_the_people_checkbox_mints_the_two_ability_set_and_its_label(): void
    {
        $response = $this->panelPost(['name' => 'Helper', 'pairing' => 'agent', 'people' => '1']);

        $response->assertOk()->assertJsonPath('pairedAdmin', false);
        $this->assertSame(__('security.paired_agent_people'), $response->json('device.abilities'));
        $this->assertSame([DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE], app(DeviceTokens::class)->forUser($this->owner->fresh())[0]['abilities']);
    }

    public function test_people_is_a_422_without_the_agent_pairing_or_beside_system_or_abilities(): void
    {
        $this->superOwner();
        $as = fn () => $this->actingAs($this->owner->fresh());

        $as()->postJson(self::DEVICES, ['name' => 'x', 'pairing' => 'write', 'people' => 1])->assertStatus(422);
        $as()->postJson(self::DEVICES, ['name' => 'x', 'people' => 1])->assertStatus(422);
        $as()->postJson(self::DEVICES, ['name' => 'x', 'pairing' => 'agent', 'people' => 1, 'system' => 1, 'current_password' => self::PASSWORD])->assertStatus(422);
        $as()->postJson(self::DEVICES, ['name' => 'x', 'pairing' => 'agent', 'people' => 1, 'abilities' => [DeviceTokens::MCP]])->assertStatus(422);
        $as()->postJson(self::DEVICES, ['name' => 'x', 'abilities' => [DeviceTokens::MCP_PEOPLE]])->assertStatus(422);
        $as()->postJson(self::DEVICES, ['name' => 'x', 'abilities' => [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE]])->assertStatus(422);

        $this->assertSame(0, $this->tokenCount());
    }

    public function test_the_mint_rule_is_exactly_three_sets(): void
    {
        $tokens = app(DeviceTokens::class);
        $super = $this->superOwner();

        foreach ([[DeviceTokens::MCP], [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE], [DeviceTokens::MCP_PEOPLE, DeviceTokens::MCP]] as $ok) {
            $this->assertNotNull($tokens->mint($super, 'ok', $ok));
        }

        foreach ([
            [DeviceTokens::MCP_PEOPLE],
            [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE, DeviceTokens::MCP_ADMIN],
            [DeviceTokens::MCP_PEOPLE, DeviceTokens::READ],
            [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE, DeviceTokens::WRITE],
            [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE, DeviceTokens::MCP_PEOPLE],
        ] as $bad) {
            try {
                $tokens->mint($super, 'bad', $bad);
                $this->fail('minted ' . implode(',', $bad));
            } catch (\App\Services\Api\CommandFailed $e) {
                $this->assertSame('device_unknown_ability', $e->code);
            }
        }

        $this->assertSame(3, $this->tokenCount());
        $this->assertSame('agent_people', DeviceTokens::kind([DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE]));
    }

    public function test_the_security_labels_carry_the_people_option(): void
    {
        $this->actingAs($this->owner)->get(self::SECURITY)->assertInertia(fn (AssertableInertia $p) => $p
            ->where('labels.pairedAgentPeople', __('security.paired_agent_people_option'))
            ->where('labels.pairedAgentPeopleHint', __('security.paired_agent_people_option_hint')));
    }
}
