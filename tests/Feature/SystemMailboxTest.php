<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Mail\TasksMailboxSettings;
use App\Services\TenantProvisioner;
use App\Support\SystemSettings;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The product's mailbox: a system page, stored where every process can read it.
 *
 * ⚠️ THE THING WORTH PINNING IS WHERE IT IS STORED. In tenant-scoped
 * `settings` the mailbox was one per workspace, saved under whichever one
 * the superadmin's session was in — and the console poller, with no tenant
 * context, read nothing and said "not configured" for ever. So the last test
 * reads it back with the context cleared, the way cron does.
 */
class SystemMailboxTest extends TestCase
{
    private User $superadmin;
    private User $ordinary;
    private int $org;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 91, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true],
            ['id' => 92, 'name' => 'Admin', 'email' => 'admin@example.test', 'password' => 'x', 'is_superadmin' => false],
        ]);

        $this->org = (new TenantProvisioner())->workspace('An Org', ownerId: 92);
        $this->superadmin = User::find(91);
        $this->ordinary = User::find(92);
        SystemSettings::clearCache();
    }

    public function test_a_superadmin_can_open_it_and_save_a_mailbox(): void
    {
        $this->actingAs($this->superadmin)->get('/system/mailbox')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Mailbox')
                ->has('mailbox')
                ->missing('mailbox.imap_password'));

        $this->actingAs($this->superadmin)
            ->post('/system/mailbox', [
                'address' => 'tasks@example.org',
                'imap_host' => 'imap.example.org',
                'imap_port' => 993,
                'imap_encryption' => 'ssl',
                'imap_password' => 'hunter22',
            ])
            ->assertRedirect('/system/mailbox');

        $mailbox = new TasksMailboxSettings();

        $this->assertSame('tasks@example.org', $mailbox->address());
        $this->assertTrue($mailbox->isImapConfigured());

        // ⚠️ THE ONE THIS TEST EXISTS TO PROVE: a password just saved never
        // travels back to the page, in any shape — not as the raw credential
        // in a prop, and not as text anywhere in the response at all.
        $this->actingAs($this->superadmin)->get('/system/mailbox')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Mailbox')
                ->missing('mailbox.imap_password')
                ->where('mailbox.has_password', true))
            ->assertDontSee('hunter22');
    }

    /**
     * ⚠️ THE TRANSPORT IS PICKED, NOT INFERRED. Deciding it from "is there an
     * API key" would mean a deployment that set one for OUTBOUND mail silently
     * changed where its inbound came from — and every symptom of reading the
     * wrong mailbox is indistinguishable from nobody forwarding anything.
     */
    public function test_the_transport_can_be_switched_to_resend_and_back(): void
    {
        $this->actingAs($this->superadmin)->get('/system/mailbox')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Mailbox')
                ->has('sources', 2)
                ->where('sources.0.value', 'imap')
                ->where('sources.1.value', 'resend'));

        $this->actingAs($this->superadmin)
            ->post('/system/mailbox', ['address' => 'tasks@piju.app', 'source' => 'resend'])
            ->assertRedirect('/system/mailbox');

        SystemSettings::clearCache();
        $this->assertSame('resend', (new TasksMailboxSettings())->source());

        $this->actingAs($this->superadmin)
            ->post('/system/mailbox', ['address' => 'tasks@piju.app', 'source' => 'imap'])
            ->assertRedirect('/system/mailbox');

        SystemSettings::clearCache();
        $this->assertSame('imap', (new TasksMailboxSettings())->source());
    }

    /** An instance that never chose is on IMAP, which is what it always used. */
    public function test_the_default_transport_is_imap(): void
    {
        $this->assertSame('imap', (new TasksMailboxSettings())->source());
    }

    public function test_a_transport_nobody_wrote_a_source_for_is_refused(): void
    {
        $this->actingAs($this->superadmin)
            ->post('/system/mailbox', ['address' => 'tasks@piju.app', 'source' => 'pigeon'])
            ->assertSessionHasErrors('source');

        SystemSettings::clearCache();
        $this->assertSame('imap', (new TasksMailboxSettings())->source());
    }

    /**
     * ⚠️ THE KEY IS AN ENVIRONMENT VALUE, so the screen can be in a state no
     * amount of typing into it can fix. It has to say so: the alternative is a
     * mailbox that looks configured and reads nothing, which is the failure
     * this whole screen's comments say is the worst to diagnose.
     */
    public function test_resend_without_a_key_says_so_on_the_screen(): void
    {
        config()->set('services.resend.key', '');

        $this->actingAs($this->superadmin)
            ->post('/system/mailbox', ['address' => 'tasks@piju.app', 'source' => 'resend']);

        SystemSettings::clearCache();

        $this->actingAs($this->superadmin)->get('/system/mailbox')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Mailbox')
                ->where('mailbox.source', 'resend')
                ->where('mailbox.resend_ready', false));

        $this->assertFalse((new TasksMailboxSettings())->isResendConfigured());
        $this->assertFalse((new TasksMailboxSettings())->isPollable());
    }

    /** With the key in the environment, the same settings are pollable. */
    public function test_resend_with_a_key_is_pollable_without_any_imap_settings(): void
    {
        config()->set('services.resend.key', 're_a_test_key');

        $this->actingAs($this->superadmin)
            ->post('/system/mailbox', ['address' => 'tasks@piju.app', 'source' => 'resend']);

        SystemSettings::clearCache();
        $mailbox = new TasksMailboxSettings();

        $this->assertTrue($mailbox->isResendConfigured());
        $this->assertTrue($mailbox->isPollable());
        // ⚠️ AND IMAP IS STILL UNCONFIGURED, which is the point: no host, no
        // username, no password stored anywhere for this to work.
        $this->assertFalse($mailbox->isImapConfigured());
    }

    /**
     * ⚠️ THE SCREENS ASK WHETHER MAIL WILL BE COLLECTED, NOT WHETHER IMAP IS
     * FILLED IN. Both asked the IMAP question and both gave a confident wrong
     * answer the moment the transport moved: the person's own tab said "this
     * product has no tasks mailbox yet" and withheld their address — the only
     * thing that page is for — while the poller was collecting mail perfectly.
     */
    public function test_the_screens_see_a_resend_mailbox_as_configured(): void
    {
        config()->set('services.resend.key', 're_a_test_key');

        $this->actingAs($this->superadmin)
            ->post('/system/mailbox', ['address' => 'tasks@piju.app', 'source' => 'resend']);

        SystemSettings::clearCache();

        // The system screen's "what the poller will do" line.
        $this->actingAs($this->superadmin)->get('/system/mailbox')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Mailbox')
                ->where('mailbox.configured', true));

        // And the ordinary person's own tab, which hands out the address — a
        // React screen now, so the answer is a prop, not a sentence in HTML
        // (`labels.notConfigured` always rides along; `mailConfigured` is what
        // decides whether the view says it).
        $this->actingAs($this->ordinary)->get('/account/email')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Email')
                ->where('mailConfigured', true)
                ->where('mailAddress', fn ($address) => is_string($address) && str_ends_with($address, '@piju.app')));
    }

    /** ⚠️ READ BACK WITH NO WORKSPACE AT ALL, which is how the poller reads it. */
    public function test_the_mailbox_is_the_products_not_an_workspaces(): void
    {
        $this->actingAs($this->superadmin)->post('/system/mailbox', [
            'address' => 'tasks@example.org', 'imap_host' => 'imap.example.org', 'imap_password' => 'hunter22',
        ]);

        TenantContext::clear();
        SystemSettings::clearCache();

        $this->assertTrue((new TasksMailboxSettings())->isImapConfigured(), 'a console command with no tenant context still finds the mailbox');
        $this->assertSame(0, DB::connection('pgsql_reporting')->table('settings')->where('setting_key', 'like', 'tasks_mail_%')->count(), 'and nothing was written to the tenant-scoped table');
    }

    public function test_an_workspace_admin_is_refused_both_ways(): void
    {
        $this->actingAs($this->ordinary)->withSession(['active_tenant_id' => $this->org])
            ->get('/system/mailbox')->assertStatus(403);
        $this->actingAs($this->ordinary)->withSession(['active_tenant_id' => $this->org])
            ->post('/system/mailbox', ['address' => 'x@example.org'])->assertStatus(403);
    }

    /**
     * ⚠️ FOUND IN THE BROWSER: submitting an invalid address on the React
     * `/system/mailbox` screen showed Inertia's "All Inertia requests must
     * receive a valid Inertia response" modal instead of the field error.
     * `MailboxSettingsRequest` declares `$respondsWithJson = false`, but
     * Inertia's post is still an XHR — Inertia always sends
     * `X-Requested-With: XMLHttpRequest` — so `FormRequest::wantsJsonFailure()`
     * saw `ajax()` true and answered the app's JSON envelope anyway, which
     * Inertia's client refuses to treat as a page response. The fix reads the
     * `X-Inertia` header first: with it set, the failure is always a redirect
     * back with the session error bag, whatever the request class declares.
     *
     * The second post in this test proves that fix is scoped to Inertia: the
     * same body from one of this application's own `fetch()` callers — no
     * `X-Inertia`, still `X-Requested-With` — must keep getting the JSON
     * envelope `success`/`error`/`errors` shape those callers parse.
     */
    public function test_an_inertia_post_gets_a_redirect_and_a_fetch_post_still_gets_json(): void
    {
        $this->actingAs($this->superadmin)
            ->post(
                '/system/mailbox',
                ['address' => 'not-an-address'],
                ['X-Inertia' => 'true', 'X-Requested-With' => 'XMLHttpRequest']
            )
            ->assertRedirect()
            ->assertSessionHasErrors('address');

        $this->actingAs($this->superadmin)
            ->post(
                '/system/mailbox',
                ['address' => 'not-an-address'],
                ['X-Requested-With' => 'XMLHttpRequest']
            )
            ->assertStatus(422)
            ->assertJsonPath('success', false);
    }

    /**
     * ⚠️ EVERY FIELD ERROR TRAVELS BACK TRANSLATED, not only the first one
     * `MailboxView.tsx` used to wire. Two rules fail at once here — the
     * port's `between:1,65535` and the host's `max:190` — to prove the error
     * bag carries more than one message and that neither is a framework
     * default assembled from the field's snake_case name.
     */
    public function test_two_field_errors_come_back_translated_together(): void
    {
        $response = $this->actingAs($this->superadmin)
            ->post(
                '/system/mailbox',
                [
                    'imap_port' => 99999,
                    'imap_host' => str_repeat('a', 191),
                ],
                ['X-Inertia' => 'true', 'X-Requested-With' => 'XMLHttpRequest']
            )
            ->assertRedirect()
            ->assertSessionHasErrors(['imap_port', 'imap_host']);

        $response->assertSessionHasErrors([
            'imap_port' => __('app.mail_port_invalid'),
            'imap_host' => __('app.mail_field_too_long'),
        ]);
    }

    /**
     * The email-to-task tab no longer carries the form, for anybody.
     *
     * ⚠️ REPOINTED AT THE DECODED PROPS, AND AT BOTH ROLES. Three needles
     * used to be asserted absent from `getContent()`: `tasks-mail-host` and
     * `tasks-mail-instance-address` exist in no file under `resources/views`
     * or `app/` at all — they were never anything but a guess at a class
     * name — and `name="imap_password"` names an HTML attribute that the
     * response's only `"` characters can never spell, because
     * `HandleInertiaRequests`' `json_encode()` behind `<script data-page=
     * "…">` runs with `JSON_HEX_QUOT`. All three had stopped being able to
     * fail before this round even started.
     *
     * ⚠️ AND THE ORIGINAL ONLY EVER CHECKED THE SUPERADMIN. The real risk
     * this test guards is a regression that puts the INSTANCE mailbox
     * form — host, port, encryption, the IMAP password — back on
     * `/account/email` for an ordinary reader, who was never meant to see a
     * secret that authenticates the whole product's inbox. Checking only
     * `$this->superadmin` would have missed exactly that regression, so
     * this now asks for both.
     *
     * ⚠️ THE PROOF IS THE WHITELIST ITSELF. `MailSettingsController::show()`
     * (`:120-172`) builds its props as one explicit array with no IMAP field
     * in it at all — `mailConfigured`, `mailAddress`, `mailEnabled`,
     * `labels`, none named `imap` anything, and no `mailbox`/`system` key
     * carrying `TasksMailboxSettings`' instance fields the way
     * `SystemMailboxController::show()`'s own `mailbox` prop does. A
     * regression that put the instance form back would have to add a key
     * here, so asserting no such key exists — for both roles — is the whole
     * rule, proven against the actual JSON the page ships rather than a
     * substring of its raw HTML.
     */
    public function test_the_email_tab_no_longer_draws_the_mailbox_form(): void
    {
        foreach (['ordinary' => $this->ordinary, 'superadmin' => $this->superadmin] as $who => $user) {
            $response = $this->actingAs($user)->get('/account/email')->assertOk();

            $response->assertInertia(fn (AssertableInertia $page) => $page->component('Account/Email'));

            $props = $response->inertiaProps();

            $this->assertArrayNotHasKey('mailbox', $props, "the {$who}'s /account/email carries the system mailbox prop");

            $imapKeys = array_values(array_filter(
                array_keys($props),
                static fn (string $key): bool => stripos($key, 'imap') !== false
            ));
            $this->assertSame(
                [],
                $imapKeys,
                "the {$who}'s /account/email props carry an IMAP-shaped key: " . implode(', ', $imapKeys)
            );
        }
        // (The navigation chrome may still link to /system/mailbox for a
        // superadmin — that is the rail, not this tab.)
    }
}
