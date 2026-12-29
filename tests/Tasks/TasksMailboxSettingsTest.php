<?php

namespace SentientOS\Tests\Tasks;

use App\Services\Mail\TasksImapStateStore;
use App\Services\Mail\TasksMailboxSettings;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use App\Support\SystemSettings;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The instance's one email-to-task mailbox, and the poll bookkeeping beside it.
 *
 * Phase E1 of dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md. Both
 * classes live in `settings` rather than in tables of their own —
 * {@see TasksMailboxSettings}' header argues why at length — so this file is
 * mostly about the two things that decision has to buy and cannot be allowed to
 * cost:
 *
 *  - NOT CONFIGURED IS THE SHIPPING STATE, and it has to be cheap and silent.
 *    `tasks:poll-inbound` runs every minute on three instances, two of which may
 *    never turn this on;
 *  - the credential is encrypted at rest, read tolerantly, and a blank submit
 *    keeps what is stored — the rule a settings form that never renders a
 *    password back depends on.
 *
 * ⚠️ NO IMAP SERVER IS INVOLVED, and none should be. What
 * {@see \App\Services\Mail\Inbound\ImapInboundSource} does with a socket is its
 * own suite's business; what is proven here is the shape it is handed.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TasksMailboxSettingsTest.php
 */
final class TasksMailboxSettingsTest extends TestCase
{
    use BuildsTaskSchema;

    private TasksMailboxSettings $mailbox;

    protected function setUp(): void
    {
        parent::setUp();


        // For the `settings` table, which is where both classes live.
        $this->buildSchema();
        SystemSettings::clearCache();

        $this->mailbox = new TasksMailboxSettings();
    }

    /**
     * The whole block, as E2's settings screen would save it.
     *
     * @return void
     */
    private function configure(): void
    {
        $this->mailbox->save([
            'address' => 'Tasks@Example.Test',
            'imap_host' => 'imap.example.test',
            'imap_username' => 'tasks@example.test',
            'imap_password' => 'an app password',
        ]);
    }

    // --------------------------------------------------------- not configured

    public function test_an_instance_that_never_turns_it_on_is_not_configured(): void
    {
        $this->assertFalse($this->mailbox->isImapConfigured());
        $this->assertSame('', $this->mailbox->address());
        $this->assertSame('', $this->mailbox->localPart());
        $this->assertSame('', $this->mailbox->domain());
    }

    /**
     * ⚠️ THE ADDRESS COUNTS AS CREDENTIALS, unlike in ticketing. Without it there
     * is no local part to match a plus-token against, so a poll would connect,
     * fetch, and route every message to nobody.
     */
    public function test_credentials_without_an_address_are_not_enough(): void
    {
        $this->mailbox->save([
            'imap_host' => 'imap.example.test',
            'imap_username' => 'tasks@example.test',
            'imap_password' => 'an app password',
        ]);

        $this->assertFalse($this->mailbox->isImapConfigured());
    }

    public function test_an_address_without_credentials_is_not_enough(): void
    {
        $this->mailbox->save(['address' => 'tasks@example.test']);

        $this->assertFalse($this->mailbox->isImapConfigured());
    }

    /**
     * ⚠️ THE PER-MINUTE COST OF SHIPPING THIS OFF. The command must say so and
     * stop, without connecting to anything.
     */
    public function test_the_poller_is_a_quiet_no_op_when_nothing_is_configured(): void
    {
        $this->artisan('tasks:poll-inbound')
            ->expectsOutputToContain('No tasks mailbox configured')
            ->assertExitCode(0);
    }

    // ------------------------------------------------------------- configured

    public function test_a_configured_mailbox_answers_its_own_parts(): void
    {
        $this->configure();

        $this->assertTrue($this->mailbox->isImapConfigured());
        // Lower-cased on the way out: a domain is case-insensitive and the local
        // part is ours to normalise.
        $this->assertSame('tasks@example.test', $this->mailbox->address());
        $this->assertSame('tasks', $this->mailbox->localPart());
        $this->assertSame('example.test', $this->mailbox->domain());
        $this->assertSame('tasks+abc123@example.test', $this->mailbox->addressFor('abc123'));
        $this->assertSame('INBOX', $this->mailbox->imapFolder());
        $this->assertSame('tasks', $this->mailbox->stateKey());
    }

    public function test_there_is_no_address_to_show_before_the_mailbox_exists(): void
    {
        $this->assertSame('', $this->mailbox->addressFor('abc123'));
    }

    /**
     * ⚠️ `is_numeric` RATHER THAN A CAST — TaskSettings' rule. A settings row
     * saved blank makes `(int) ''` into 0, and port 0 is a connection nobody can
     * diagnose.
     */
    public function test_a_blank_port_falls_back_rather_than_becoming_zero(): void
    {
        $this->configure();
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_PORT, '');

        $this->assertSame(993, $this->mailbox->imapPort());

        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_PORT, '143');

        $this->assertSame(143, $this->mailbox->imapPort());
    }

    /**
     * The account to log in as is the forwarding address itself unless somebody
     * said otherwise, which is what a dedicated mailbox normally is.
     */
    public function test_the_username_defaults_to_the_address(): void
    {
        $this->mailbox->save(['address' => 'tasks@example.test', 'imap_username' => '']);

        $this->assertSame('tasks@example.test', $this->mailbox->imapUsername());
    }

    // ------------------------------------------------------------ the secret

    public function test_the_password_is_encrypted_at_rest(): void
    {
        $this->configure();

        $stored = (string) DB::table('settings')
            ->where('setting_key', TasksMailboxSettings::KEY_IMAP_PASSWORD)
            ->value('setting_value');

        $this->assertNotSame('an app password', $stored);
        $this->assertStringNotContainsString('an app password', $stored);
        $this->assertSame('an app password', $this->mailbox->imapPassword());
    }

    /**
     * ⚠️ THE GENERIC SETTINGS › INTEGRATIONS TABLE WRITES THIS KEY IN PLAIN TEXT
     * — GoogleCalendarSettings' reasoning verbatim. Blindly decrypting would make
     * a password typed there unusable, and the failure would look like the IMAP
     * server refusing the login.
     */
    public function test_a_plaintext_password_is_passed_straight_through(): void
    {
        $this->configure();
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_PASSWORD, 'typed in the other screen');

        $this->assertSame('typed in the other screen', $this->mailbox->imapPassword());
    }

    /**
     * ⚠️ A ROTATED APP_KEY LEAVES CIPHERTEXT NOBODY CAN OPEN, and handing that
     * blob to a server as if it were a password produces a failure the reader
     * cannot diagnose. Empty reads as "not configured", which is what it now is.
     */
    public function test_an_unreadable_password_reads_as_no_password(): void
    {
        $this->configure();

        // A well-formed Laravel payload encrypted under a key this app does not
        // have — what an APP_KEY rotation leaves behind.
        $foreign = Crypt::encryptString('a secret');
        $foreign = base64_encode(strtr(base64_decode($foreign), ['"mac":"' => '"mac":"0']));
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_PASSWORD, $foreign);

        $this->assertNull($this->mailbox->imapPassword());
        $this->assertFalse($this->mailbox->isImapConfigured());
    }

    /**
     * The form never renders a password back, so submitting it to change the
     * host would otherwise wipe the credential every time.
     */
    public function test_a_blank_password_submit_keeps_the_stored_one(): void
    {
        $this->configure();

        $this->mailbox->save(['imap_host' => 'imap2.example.test', 'imap_password' => '']);

        $this->assertSame('imap2.example.test', $this->mailbox->imapHost());
        $this->assertSame('an app password', $this->mailbox->imapPassword());
    }

    // -------------------------------------------------------- poll bookkeeping

    /**
     * ⚠️ ZERO IS THE HORIZON A FRESH MAILBOX STARTS AT — ticketing's posture, and
     * safe here only because nothing is created for a message whose token
     * matches nobody. See {@see TasksImapStateStore}'s header.
     */
    public function test_a_mailbox_nobody_has_polled_starts_at_the_beginning(): void
    {
        $state = new TasksImapStateStore();
        $state->begin();

        $this->assertSame(0, $state->lastUid());
        $this->assertNull($state->inFlightUid());
        $this->assertSame(0, $state->inFlightAttempts());
    }

    /**
     * The breadcrumb is the only thing a PHP fatal leaves behind, and its attempt
     * count is what eventually quarantines a message that keeps killing the
     * poller.
     */
    public function test_the_in_flight_breadcrumb_counts_attempts_and_then_clears(): void
    {
        $state = new TasksImapStateStore();

        $state->markInFlight(41);
        $this->assertSame(41, $state->inFlightUid());
        $this->assertSame(1, $state->inFlightAttempts());

        $state->markInFlight(41);
        $this->assertSame(2, $state->inFlightAttempts());

        // A different UID starts its own count.
        $state->markInFlight(42);
        $this->assertSame(1, $state->inFlightAttempts());

        $state->commitHandled(42);
        $this->assertSame(42, $state->lastUid());
        $this->assertNull($state->inFlightUid());
        $this->assertSame(0, $state->inFlightAttempts());
    }

    public function test_quarantined_uids_are_remembered_and_bounded(): void
    {
        $state = new TasksImapStateStore();

        $state->quarantine(7, TasksImapStateStore::REASON_OVERSIZE, 40000000, 0);

        $this->assertSame([7 => true], $state->quarantinedUids([5, 7, 9]));

        // The list cannot grow without bound: it is diagnostic, and the poller's
        // own watermark is what actually stops a quarantined UID coming back.
        for ($uid = 100; $uid < 100 + TasksImapStateStore::QUARANTINE_KEEP + 10; $uid++) {
            $state->quarantine($uid, TasksImapStateStore::REASON_FATAL, null, 2);
        }

        $this->assertSame(
            TasksImapStateStore::QUARANTINE_KEEP,
            $state->summary()['quarantined']
        );
    }

    public function test_a_failed_poll_is_recorded_and_a_good_one_clears_it(): void
    {
        $state = new TasksImapStateStore();

        $state->recordError(new \RuntimeException('imap said no'), 60, 'Tasks IMAP');

        $summary = $state->summary();
        $this->assertSame('imap said no', $summary['last_error']);
        $this->assertNotNull($summary['last_error_at']);
        $this->assertSame(1, $summary['poll_count']);

        $state->markPolled();

        $summary = $state->summary();
        $this->assertNull($summary['last_error']);
        $this->assertNull($summary['last_error_at']);
        $this->assertSame(2, $summary['poll_count']);
    }
}
