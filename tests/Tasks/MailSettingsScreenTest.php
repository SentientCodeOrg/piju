<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\MailToken;
use App\Services\Mail\Inbound\InboundMailSource;
use App\Services\Mail\Inbound\InboundMessage;
use App\Services\Mail\TaskMailTokenService;
use App\Services\Mail\TasksImapStateStore;
use App\Services\Mail\TasksInboundMailService;
use App\Services\Mail\TasksMailboxSettings;
use App\Services\TaskAccessService;
use Illuminate\Support\Facades\DB;
use App\Support\SystemSettings;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The email-to-task settings tab — phase E2 of
 * dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md.
 *
 * {@see TasksInboundMailTest} covers what a message becomes. This covers the
 * only screen in the application that draws a whole token, and the promises it
 * makes about it:
 *
 *  - an instance with no mailbox gets ONE SENTENCE and no controls — no
 *    address, no copy button, no switch, and no token minted for an account
 *    whose mail nothing will ever collect;
 *  - a reader's address is theirs and is drawn for nobody else;
 *  - re-issuing rotates it, and the old address stops working END TO END —
 *    asserted through the inbound service rather than against the column,
 *    because "the row changed" is not the promise the button makes;
 *  - the switch stops matching in the same way, and does NOT discard the token;
 *  - neither of those two writes carries the module's edit gate, and the test
 *    that says so is a view-only admin doing both;
 *  - the instance mailbox is superadmin work: not drawn for anybody else, and
 *    refused at the route, with the password never rendered back;
 *  - an address whose own local part carries a `+` is refused, because the
 *    token is read from the FIRST `+` and such a mailbox could never match;
 *  - and the superadmin half says what the poller found, which is the promise
 *    `TasksImapStateStore::summary()` was written for and nothing kept.
 *
 * ⚠️ THE END-TO-END HALVES ARE THE POINT. A regenerate that wrote a new row
 * while the poller went on matching the old one would pass every assertion
 * about the token table and fail the reader completely.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/MailSettingsScreenTest.php
 */
final class MailSettingsScreenTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * On top of {@see BuildsTaskSchema::MIGRATIONS} — the same list
     * {@see TasksInboundMailTest} names, and for its reasons: every message
     * this screen's addresses lead to is written into the recipient's personal
     * space, which is keyed by the column the first of these adds.
     */
    private const MAIL_MIGRATIONS = [
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_29_083641_create_task_mail_tokens_table',
        '2026_08_29_083642_create_task_mail_messages_table',
        '2026_08_29_110500_pin_task_mail_message_id_to_a_binary_collation',
        '2026_08_29_110600_add_attempts_to_task_mail_messages',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private const PAGE = '/account/email';

    /**
     * ⚠️ THE INSTANCE MAILBOX MOVED OUT OF SETTINGS. It was one superadmin-gated
     * POST sitting under everybody's Email tab; it is a page of the superadmin
     * section now, gated by the route GROUP that section is in — see
     * routes/app.php, and AGENTS.md on why `/system/*` is gated as a group
     * rather than a page at a time.
     *
     * ⚠️ AND THE OTHER HALF WENT THE OTHER WAY. What was left on that tab is
     * the reader's OWN forwarding address, which is nobody else's business —
     * so it moved to `/account/email` with the rest of the personal tabs. Two
     * audiences on one tab, and each ended up in the section that owns it.
     */
    private const SYSTEM_MAILBOX = '/system/mailbox';
    private const MAILBOX = 'tasks@example.test';

    private TaskAccessService $access;
    private TaskMailTokenService $tokens;

    private User $reader;
    private User $colleague;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by array position — a
        // migration appended to the list would otherwise land after it and
        // build a column this fixture never renames.
        foreach (self::MAIL_MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }


        SystemSettings::clearCache();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $this->tokens = new TaskMailTokenService();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->colleague = $this->admin('colleague', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();
    }

    // ------------------------------------------------- the unconfigured state

    /**
     * ⚠️ THE STATE EVERY INSTANCE SHIPS IN, and the one this screen is most
     * often read in. One sentence, and none of the four controls that would
     * each be a lie: an address nothing collects, a button that copies it, a
     * re-issue of a secret that was never issued, and a switch over it.
     *
     * ⚠️ THE PAGE IS REACT NOW — dev-docs/2026-09-05-react-settings-dialog.md
     * batch 6. "Says so and offers nothing" becomes: `mailConfigured` is
     * `false`, the one sentence is the finished prop, and `mailAddress` is
     * empty — the controls themselves (no copy button, no regenerate, no
     * switch) are a client-side branch on `mailConfigured` now, covered by
     * `packages/ui/__tests__/settings/EmailView.test.tsx`.
     */
    public function test_an_instance_with_no_mailbox_says_so_and_offers_nothing(): void
    {
        $this->actingAs($this->reader)->get(self::PAGE)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Email')
                ->where('mailConfigured', false)
                ->where('mailAddress', '')
                ->where('labels.notConfigured', __('app.mail_not_configured'))
                ->etc());
    }

    /**
     * ⚠️ AND IT MINTS NOTHING. Issuing an address on an instance that has never
     * turned this on would put a live-looking secret on an account whose mail
     * nothing will ever collect — and would do it for every admin who ever
     * opened the tab out of curiosity.
     */
    public function test_an_instance_with_no_mailbox_mints_no_token(): void
    {
        $this->actingAs($this->reader)->get(self::PAGE)->assertStatus(200);

        $this->assertSame(0, MailToken::query()->count());
    }

    // ----------------------------------------------------------- the address

    public function test_the_reader_is_shown_their_whole_address(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->reader)->get(self::PAGE)->assertStatus(200);

        $token = $this->tokenOf($this->reader);
        $this->assertNotSame('', $token);

        $this->actingAs($this->reader)->get(self::PAGE)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Email')
                ->where('mailConfigured', true)
                ->where('mailAddress', 'tasks+' . $token . '@example.test')
                ->where('labels.secretNote', __('app.mail_secret_note'))
                ->etc());
    }

    /**
     * ⚠️ THE SECRET IS THE READER'S OWN, and this is the assertion that says so.
     * Everything else on this screen would look identical if the page drew a
     * token from the wrong row.
     */
    public function test_one_readers_token_never_appears_on_anothers_page(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->reader)->get(self::PAGE)->assertStatus(200);
        $mine = $this->tokenOf($this->reader);

        $response = $this->actingAs($this->colleague)->get(self::PAGE)->assertStatus(200);
        $theirs = $this->tokenOf($this->colleague);

        $this->assertNotSame('', $theirs);
        $this->assertNotSame($mine, $theirs);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('Account/Email')
            ->where('mailAddress', 'tasks+' . $theirs . '@example.test')
            ->etc());

        $response->assertDontSee($mine);
    }

    // ------------------------------------------------- the two transports

    /**
     * ⚠️ THE DIALOG'S OWN JSON BRANCH — `X-Tasks-Panel`, no `?panel=1` — reads
     * exactly the fields the Inertia page does,
     * `App\Http\Controllers\Concerns\AnswersSettingsPanel::settingsTab()`'s
     * first branch.
     */
    public function test_the_dialogs_json_branch_answers_the_same_facts(): void
    {
        $this->configureMailbox();
        $this->actingAs($this->reader)->get(self::PAGE);
        $token = $this->tokenOf($this->reader);

        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson(self::PAGE)
            ->assertStatus(200)
            ->json();

        $this->assertTrue($json['mailConfigured']);
        $this->assertSame('tasks+' . $token . '@example.test', $json['mailAddress']);
        $this->assertTrue($json['mailEnabled']);
        $this->assertSame(__('app.mail_address_heading'), $json['labels']['addressHeading']);
    }

    /**
     * ⚠️ THE TRAIT'S OWN PROMISE, CHECKED — `AnswersSettingsPanel`'s docblock
     * has always said "a tab cannot show one thing in the modal and another
     * on the page"; nothing checked that until now. `title`/`url`/
     * `bodyClass`/`flash` are excluded because they are the Inertia/page-
     * chrome fields the dialog's own fetch ignores, not tab data — and so is
     * everything else `HandleInertiaRequests::share()` puts on every Inertia
     * visit (`errors`, `reader`, `locale`, `chrome`, `settings`), which the
     * JSON branch never sees at all: intersecting on the JSON branch's own
     * keys is what proves "the same tab data on both", without this test
     * also having to know the whole list of globally-shared props.
     */
    public function test_the_page_and_the_dialog_carry_the_same_payload(): void
    {
        $this->configureMailbox();
        $this->actingAs($this->reader)->get(self::PAGE);

        $pageProps = null;

        $this->actingAs($this->reader)
            ->get(self::PAGE)
            ->assertInertia(function (AssertableInertia $page) use (&$pageProps) {
                $pageProps = $page->component('Account/Email')->toArray()['props'];
            });

        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson(self::PAGE)
            ->json();

        $this->assertNotSame([], $json, 'an empty payload would make every claim below vacuous');

        foreach (['title', 'url', 'bodyClass', 'flash'] as $key) {
            unset($pageProps[$key], $json[$key]);
        }

        $this->assertEquals($json, array_intersect_key($pageProps, $json));
    }

    /**
     * ⚠️ THE WHOLE-PAYLOAD SECRET CHECK. `show()` never touches `$user` or
     * any Eloquent model at all — only `TasksMailboxSettings`/
     * `TaskMailTokenService` — so `remember_token` has no way onto this
     * tab's props by construction; this is the belt beside that brace,
     * `dev-docs/2026-09-05-react-settings-dialog.md` §6's rule applied here
     * too. `assertJsonMissing` on a key is not the same assertion as proving
     * the raw body never carries the value.
     */
    public function test_neither_branch_ever_carries_the_readers_remember_token(): void
    {
        $this->configureMailbox();
        $this->reader->forceFill(['remember_token' => 'email-remember-token-should-not-leak'])->save();

        $this->actingAs($this->reader)
            ->get(self::PAGE)
            ->assertOk()
            ->assertDontSee('email-remember-token-should-not-leak');

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson(self::PAGE)
            ->assertOk()
            ->assertDontSee('email-remember-token-should-not-leak');
    }

    // -------------------------------------------------------- the re-issue

    /**
     * ⚠️ END TO END, THROUGH THE POLLER. "The column changed" is not what the
     * button promises — it promises that mail to the old address stops becoming
     * work, and that is a claim about the matcher.
     */
    public function test_re_issuing_rotates_the_address_and_the_old_one_stops_working(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->reader)->get(self::PAGE);
        $old = $this->tokenOf($this->reader);

        $this->actingAs($this->reader)->post(self::PAGE . '/regenerate')->assertRedirect(self::PAGE);

        $new = $this->tokenOf($this->reader);

        $this->assertNotSame($old, $new);
        $this->assertSame(1, MailToken::query()->where('user_id', (int) $this->reader->id)->count());

        // ⚠️ A DELTA, NOT A TOTAL. These asserted an empty `tasks` table, and
        // the table is not empty any more: SeedTasksDemoSpace gives a reader
        // who has never been here a private board of example tasks on their
        // first page view, and the visits above are page views. What the
        // matcher is being asked is whether THIS message became work.
        $before = Task::query()->count();

        $this->deliverTo($old);
        $this->assertSame($before, Task::query()->count(), 'A message to the old address became a task.');

        $this->deliverTo($new);
        $this->assertSame($before + 1, Task::query()->count(), 'A message to the new address became nothing.');
    }

    /**
     * ⚠️ RE-ISSUING DOES NOT UN-PAUSE. Rotating and accepting mail again are two
     * decisions, and folding them together would turn "give me a new address"
     * into "and start accepting mail" for somebody who had deliberately stopped.
     */
    public function test_re_issuing_leaves_a_paused_address_paused(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->reader)->get(self::PAGE);
        $this->actingAs($this->reader)->post(self::PAGE . '/enabled', []);
        $this->actingAs($this->reader)->post(self::PAGE . '/regenerate');

        // A delta, for the reason given in the rotation test above.
        $before = Task::query()->count();

        $this->deliverTo($this->tokenOf($this->reader));

        $this->assertSame($before, Task::query()->count());
    }

    // --------------------------------------------------------- the switch

    /**
     * ⚠️ AN UNTICKED CHECKBOX POSTS NOTHING, so the off press is an empty body.
     * A `required` rule anywhere on this path would make the one direction that
     * has to work first time the one that cannot be expressed.
     */
    public function test_switching_off_stops_the_address_matching_without_losing_it(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->reader)->get(self::PAGE);
        $token = $this->tokenOf($this->reader);

        $this->actingAs($this->reader)->post(self::PAGE . '/enabled', [])->assertRedirect(self::PAGE);

        // A delta, for the reason given in the rotation test above.
        $before = Task::query()->count();

        $this->deliverTo($token);
        $this->assertSame($before, Task::query()->count());

        // The row is still there, holding the same secret — that is what makes
        // the switch a pause rather than a revocation.
        $this->assertSame($token, $this->tokenOf($this->reader));

        $this->actingAs($this->reader)->post(self::PAGE . '/enabled', ['enabled' => 1])
            ->assertRedirect(self::PAGE);

        $this->deliverTo($token);
        $this->assertSame($before + 1, Task::query()->count());
    }

    /**
     * The screen says which of the two states it is in, in its own words rather
     * than by the absence of the other's.
     *
     * ⚠️ BOTH SENTENCES ARE ALWAYS IN THE PROPS NOW — `EmailView.tsx` picks
     * between `labels.enabledHint`/`labels.pausedHint` by the LIVE toggle
     * value, not by which one the server chose to send (its own docblock's
     * ⚠️). What the server still owns is `mailEnabled` itself and that both
     * whole sentences are the right translations.
     */
    public function test_a_paused_address_says_so_on_the_page(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->reader)->get(self::PAGE);
        $this->actingAs($this->reader)->post(self::PAGE . '/enabled', []);

        $this->actingAs($this->reader)->get(self::PAGE)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Email')
                ->where('mailEnabled', false)
                ->where('labels.pausedHint', __('app.mail_paused_hint'))
                ->where('labels.enabledHint', __('app.mail_enabled_hint'))
                ->etc());
    }

    // ----------------------------------------------------------- the gates

    /**
     * ⚠️ NO `,edit` ON EITHER PERSONAL WRITE, and this is the test that says so.
     * A view-only admin is assigned work like everybody else and forwards mail
     * about it like everybody else; gating these would leave them the one person
     * who cannot rotate their own secret after handing it out by mistake.
     */
    public function test_a_view_only_admin_owns_their_own_address(): void
    {
        $this->configureMailbox();

        $viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->access->flush();

        $this->actingAs($viewer)->get(self::PAGE)->assertStatus(200);
        $first = $this->tokenOf($viewer);
        $this->assertNotSame('', $first);

        $this->actingAs($viewer)->post(self::PAGE . '/regenerate')->assertRedirect(self::PAGE);
        $this->assertNotSame($first, $this->tokenOf($viewer));

        $this->actingAs($viewer)->post(self::PAGE . '/enabled', [])->assertRedirect(self::PAGE);
        $this->assertFalse(
            (bool) MailToken::query()->where('user_id', (int) $viewer->id)->value('enabled')
        );
    }

    /**
     * ⚠️ AND THERE IS NO ADMIN ID IN EITHER PAYLOAD. The reader is the session's
     * admin; a posted one must rotate nobody's secret but the sender's.
     */
    public function test_a_posted_admin_id_is_ignored(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->reader)->get(self::PAGE);
        $this->actingAs($this->colleague)->get(self::PAGE);

        $victim = $this->tokenOf($this->colleague);

        $this->actingAs($this->reader)
            ->post(self::PAGE . '/regenerate', ['user_id' => (int) $this->colleague->id]);

        $this->assertSame($victim, $this->tokenOf($this->colleague));
    }

    // ------------------------------------------------- the instance mailbox

    public function test_the_mailbox_section_is_not_drawn_for_an_ordinary_admin(): void
    {
        $this->configureMailbox();

        $response = $this->actingAs($this->reader)->get(self::PAGE)->assertStatus(200);

        // ⚠️ NOT A STRING CHECK ON HTML ANY MORE — the whole instance-mailbox
        // section (`mailbox`, `pollState`, `labels.pollHeading` and friends)
        // simply is not a key `MailSettingsController::show()` ever puts in
        // this tab's props; it belongs to `SystemMailboxController` alone.
        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('Account/Email')
            ->missing('mailbox')
            ->missing('pollState')
            ->etc());

        // And no part of the credential leaks through the section's absence.
        $response->assertDontSee('imap.example.test');
        $response->assertDontSee(self::SYSTEM_MAILBOX);
    }

    /**
     * ⚠️ PRESENTATION IS NEVER THE CONTROL. The section is not drawn for an
     * ordinary admin AND the route refuses them; this is the second half.
     */
    public function test_an_ordinary_admin_cannot_post_the_mailbox(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->reader)
            ->post(self::SYSTEM_MAILBOX, ['address' => 'stolen@example.test'])
            ->assertStatus(403);

        $this->assertSame(self::MAILBOX, (new TasksMailboxSettings())->address());
    }

    public function test_a_superadmin_sees_the_mailbox_but_never_the_password(): void
    {
        $this->configureMailbox();

        // ⚠️ THE PAGE IS REACT NOW — see
        // dev-docs/2026-09-05-pijuapp-react-frontend.md §7. "Drawn" is a prop
        // asserted against, not a string in rendered HTML; "never the
        // password" is `missing()` on the exact prop path a credential could
        // only ever have reached, backed up by a plain `assertDontSee()` over
        // the whole response for the credential itself and its stored
        // ciphertext, which stays true whatever shape the page takes.
        $stored = (string) SystemSettings::get(TasksMailboxSettings::KEY_IMAP_PASSWORD);
        $this->assertNotSame('', $stored, 'password should have been stored');

        $this->actingAs($this->superadmin())->get(self::SYSTEM_MAILBOX)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Mailbox')
                ->where('mailbox.imap_host', 'imap.example.test')
                ->where('mailbox.has_password', true)
                ->missing('mailbox.imap_password'))
            ->assertDontSee('hunter2')
            ->assertDontSee($stored);
    }

    public function test_a_superadmin_saves_the_six_scalars(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->superadmin())->post(self::SYSTEM_MAILBOX, [
            'address' => 'inbox@example.org',
            'imap_host' => 'mail.example.org',
            'imap_port' => 143,
            'imap_encryption' => 'starttls',
            'imap_username' => 'someone',
            'imap_password' => '',
            'imap_folder' => 'Forwarded',
        ])->assertRedirect(self::SYSTEM_MAILBOX);

        $mailbox = new TasksMailboxSettings();

        $this->assertSame('inbox@example.org', $mailbox->address());
        $this->assertSame('mail.example.org', $mailbox->imapHost());
        $this->assertSame(143, $mailbox->imapPort());
        $this->assertSame('starttls', $mailbox->imapEncryption());
        $this->assertSame('someone', $mailbox->storedImapUsername());
        $this->assertSame('Forwarded', $mailbox->imapFolder());

        // ⚠️ A BLANK PASSWORD KEEPS THE STORED ONE. The form never renders it
        // back, so submitting the form to correct a hostname would otherwise
        // wipe the credential every time.
        $this->assertSame('hunter2', $mailbox->imapPassword());
    }

    /**
     * ⚠️ EMPTYING THE ADDRESS IS HOW THE FEATURE IS TURNED OFF FOR EVERYBODY,
     * so it must be a save rather than a validation failure — and every reader's
     * tab falls back to the one quiet sentence with no token discarded.
     */
    public function test_emptying_the_address_turns_the_feature_off_instance_wide(): void
    {
        $this->configureMailbox();
        $this->actingAs($this->reader)->get(self::PAGE);
        $token = $this->tokenOf($this->reader);

        $this->actingAs($this->superadmin())->post(self::SYSTEM_MAILBOX, [
            'address' => '',
            'imap_host' => 'imap.example.test',
            'imap_port' => 993,
            'imap_encryption' => 'ssl',
            'imap_username' => '',
            'imap_password' => '',
            'imap_folder' => 'INBOX',
        ])->assertRedirect(self::SYSTEM_MAILBOX);

        $this->assertFalse((new TasksMailboxSettings())->isImapConfigured());

        $this->actingAs($this->reader)->get(self::PAGE)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Email')
                ->where('mailConfigured', false)
                ->where('labels.notConfigured', __('app.mail_not_configured'))
                ->etc());

        $this->assertSame($token, $this->tokenOf($this->reader));
    }

    public function test_an_address_that_is_not_an_address_is_refused(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->superadmin())
            ->from(self::PAGE)
            ->post(self::SYSTEM_MAILBOX, ['address' => 'not-an-address'])
            ->assertSessionHasErrors('address');

        $this->assertSame(self::MAILBOX, (new TasksMailboxSettings())->address());
    }

    /**
     * ⚠️ A MAILBOX WHOSE OWN NAME HAS A `+` IN IT COLLECTS NOTHING, for
     * everybody, for ever — `TasksInboundMailService::tokenIn()` splits an
     * incoming recipient at the FIRST `+`, so `team+tasks@…` is compared as
     * `team` against `team+tasks`. Every symptom of that looks exactly like
     * "nobody is forwarding anything", which is why it is refused at the form
     * rather than stored and diagnosed later.
     */
    public function test_a_mailbox_address_with_a_plus_in_it_is_refused(): void
    {
        $this->configureMailbox();

        $this->actingAs($this->superadmin())
            ->from(self::PAGE)
            ->post(self::SYSTEM_MAILBOX, ['address' => 'team+tasks@example.test'])
            ->assertSessionHasErrors('address');

        $this->assertSame(self::MAILBOX, (new TasksMailboxSettings())->address());
    }

    /**
     * ⚠️ `TasksImapStateStore::summary()` WAS WRITTEN FOR THIS SCREEN AND
     * NOTHING CALLED IT. The poll state was recorded and unreadable: a reader
     * whose forward vanished needed somebody to read `laravel.log` or the
     * `tasks_mail_*` settings rows by hand.
     */
    public function test_a_superadmin_is_told_what_the_poller_found(): void
    {
        $this->configureMailbox();

        SystemSettings::set(TasksImapStateStore::KEY_LAST_POLL_AT, '2026-08-29 09:41:00');
        SystemSettings::set(TasksImapStateStore::KEY_POLL_COUNT, '84');
        SystemSettings::set(TasksImapStateStore::KEY_LAST_UID, '4120');
        SystemSettings::clearCache();

        // ⚠️ THE PAGE IS REACT NOW — see
        // dev-docs/2026-09-05-pijuapp-react-frontend.md §7. `SystemMailboxController::
        // show()` builds these sentences server-side exactly as the Blade
        // partial's `__()` calls did; asserting the finished prop is what
        // "told what the poller found" now means. `pollState.last_error`
        // being `null` is the fact that made the Blade partial draw the "ok"
        // line rather than the warning one — `MailboxView.test.tsx` covers
        // that branch on the React side.
        $this->actingAs($this->superadmin())->get(self::SYSTEM_MAILBOX)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Mailbox')
                ->where('labels.pollLast', __('app.mail_poll_last', ['when' => '2026-08-29 09:41:00']))
                ->where('labels.pollCount', __('app.mail_poll_count', ['count' => 84, 'uid' => 4120]))
                ->where('labels.pollOk', __('app.mail_poll_ok'))
                ->where('pollState.last_error', null));
    }

    /**
     * ⚠️ AN ERROR HERE MEANS THE LAST POLL FAILED, not "something once went
     * wrong": `markPolled()` clears both keys on every clean poll, so a value
     * in them is this minute's news.
     *
     * ⚠️ "ESCAPED" MOVED, IT DID NOT DISAPPEAR — see
     * dev-docs/2026-09-05-pijuapp-react-frontend.md §7. `e()` escaping a
     * server-rendered string was Blade's mechanism; this page prints nothing
     * server-side any more; it is Inertia's JSON `<script>` and React's own
     * render escaping, on the client, that stand in for it now — a Blade-era
     * `assertDontSee('<x>')` against rendered HTML would be meaningless here.
     * What THIS test can still hold PHP to is that the raw, unescaped error
     * text travels down the wire intact (a server-side `e()` on this string
     * would be the wrong bug — double-escaping it before React ever sees it),
     * and that the "ok" line's label is not what got built when there is an
     * error to report instead. That React does not execute the tag is
     * asserted on the other side, in `MailboxView.test.tsx`.
     */
    public function test_a_failing_poll_reports_the_raw_error_for_react_to_escape(): void
    {
        $this->configureMailbox();

        SystemSettings::set(TasksImapStateStore::KEY_LAST_POLL_AT, '2026-08-29 09:41:00');
        SystemSettings::set(TasksImapStateStore::KEY_LAST_ERROR, 'AUTHENTICATE failed <script>x</script>');
        SystemSettings::set(TasksImapStateStore::KEY_LAST_ERROR_AT, '2026-08-29 09:41:00');
        SystemSettings::clearCache();

        $this->actingAs($this->superadmin())->get(self::SYSTEM_MAILBOX)
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Mailbox')
                ->where('pollState.last_error', 'AUTHENTICATE failed <script>x</script>')
                ->where('labels.pollError', __('app.mail_poll_error', [
                    'when' => '2026-08-29 09:41:00',
                    'error' => 'AUTHENTICATE failed <script>x</script>',
                ])));
    }

    /**
     * The poll state is the mailbox owner's business. An ordinary admin gets
     * their address and nothing about the server behind it.
     */
    public function test_an_ordinary_admin_is_told_nothing_about_the_poller(): void
    {
        $this->configureMailbox();

        SystemSettings::set(TasksImapStateStore::KEY_LAST_POLL_AT, '2026-08-29 09:41:00');
        SystemSettings::set(TasksImapStateStore::KEY_LAST_ERROR, 'AUTHENTICATE failed');
        SystemSettings::set(TasksImapStateStore::KEY_LAST_ERROR_AT, '2026-08-29 09:41:00');
        SystemSettings::clearCache();

        $response = $this->actingAs($this->reader)->get(self::PAGE)->assertStatus(200);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('Account/Email')
            ->missing('pollState')
            ->etc());

        $response->assertDontSee('AUTHENTICATE failed');
        $response->assertDontSee(e(__('app.mail_poll_heading')));
    }

    // --------------------------------------------------------------- helpers

    /**
     * The instance mailbox, complete enough for `isImapConfigured()`.
     *
     * @return void
     */
    private function configureMailbox(): void
    {
        SystemSettings::set(TasksMailboxSettings::KEY_ADDRESS, self::MAILBOX);
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_HOST, 'imap.example.test');
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_USERNAME, 'tasks');
        // Through save(), so it is stored the way the screen stores it —
        // encrypted — and the "never rendered back" assertion is about the real
        // value rather than a plaintext fixture.
        (new TasksMailboxSettings())->save(['imap_password' => 'hunter2']);

        SystemSettings::clearCache();
    }

    /**
     * @param User $admin
     * @return string Empty when they have never been issued one.
     */
    private function tokenOf(User $admin): string
    {
        return (string) MailToken::query()->where('user_id', (int) $admin->id)->value('token');
    }

    /**
     * An admin who holds everything by being a superadmin.
     *
     * @return User
     */
    private function superadmin(): User
    {
        $boss = $this->admin('boss', []);

        DB::table('users')->where('id', (int) $boss->id)->update(['is_superadmin' => 1]);
        $this->access->flush();

        return User::findOrFail((int) $boss->id);
    }

    /**
     * Put one message on the instance mailbox, addressed to one token, and run
     * the real inbound service over it.
     *
     * ⚠️ THE SERVICE, NOT A STUB. Every claim this file makes about an address
     * that has stopped working is a claim about
     * {@see TaskMailTokenService::matchToken()}, and the only honest way to make
     * it is to ask the thing that calls it.
     *
     * @param string $token
     * @return void
     */
    private function deliverTo(string $token): void
    {
        $message = new InboundMessage(
            headers: [],
            fromEmail: 'colleague@example.org',
            fromName: 'A Colleague',
            toAddresses: ['tasks+' . $token . '@example.test'],
            subject: 'Book the venue',
            messageId: 'msg-' . bin2hex(random_bytes(6)) . '@example.org',
            inReplyTo: null,
            references: [],
            bodyText: 'They need a deposit by Friday.',
            bodyHtml: null,
            attachments: [],
        );

        $source = new class ([$message]) implements InboundMailSource {
            /**
             * @param InboundMessage[] $messages
             */
            public function __construct(private array $messages)
            {
            }

            public function isConfigured(): bool
            {
                return true;
            }

            public function fetch(): iterable
            {
                return $this->messages;
            }

            public function ack(InboundMessage $message): void
            {
            }
        };

        app(TasksInboundMailService::class)->processPending($source, new TasksMailboxSettings());
    }
}
