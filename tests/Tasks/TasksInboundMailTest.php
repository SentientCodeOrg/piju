<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Comment;
use App\Models\Activity;
use App\Models\MailMessage;
use App\Services\Mail\Inbound\ImapInboundSource;
use App\Services\Mail\Inbound\ImapLimits;
use App\Services\Mail\Inbound\InboundAttachment;
use App\Services\Mail\Inbound\InboundMailSource;
use App\Services\Mail\Inbound\InboundMessage;
use App\Services\Mail\TaskMailTokenService;
use App\Services\Mail\TasksImapStateStore;
use App\Services\Mail\TasksInboundMailService;
use App\Services\Mail\TasksMailboxSettings;
use App\Services\TaskAccessService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use App\Support\SystemSettings;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Email to task — phase E1 of
 * dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md.
 *
 * {@see \SentientOS\Tests\Unit\Tasks\TaskMailTokenServiceTest} covers the secret
 * itself. This file is about what a message BECOMES, and every case below is one
 * the proposal names:
 *
 *  - a matched message is a task in the recipient's own personal space, with the
 *    subject as its title, the body as its first note, and a timeline row saying
 *    it arrived by email from somebody;
 *  - the token routes and the sender never does — an unmatched or paused token
 *    creates nothing, and the ledger says which of the two it was;
 *  - a duplicate creates nothing and writes no second row;
 *  - vacation replies and bounces create nothing and say so;
 *  - an empty subject gets our own words rather than a mail client's, an empty
 *    body opens no note, and an HTML-only body is stripped into one;
 *  - attachments are dropped and the drop is RECORDED, so the gap is measurable
 *    before it is built;
 *  - the token is found in `Delivered-To` when the forward left `To` alone, and
 *    is compared byte for byte where the case survives the journey — which is
 *    the delivery headers and NOT `To`/`Cc`, because the source lower-cases
 *    those before anything here sees them;
 *  - a message whose handling THROWS is not acked, is retried on the next poll,
 *    and is given up on in writing once it has used up its attempts;
 *  - the `Date:` header's offset is honoured rather than stored as our own
 *    wall clock;
 *  - an HTML-only body does not open a note full of somebody's CSS;
 *  - old skip rows are pruned and a row that made a task never is;
 *  - nothing is created at all on an instance whose migrations have not landed.
 *
 * ⚠️ THE SOURCE IS A FAKE FOR MOST OF THIS, AND THAT IS THE POINT OF THE
 * CONTRACT. {@see InboundMailSource} is three methods, so everything above is
 * exercised without an IMAP server. The fake mirrors the two behaviours of the
 * real one that this product's correctness actually rests on — see
 * {@see self::source()} — and the watermark tests drive
 * {@see \App\Services\Mail\Inbound\ImapInboundSource} itself with only its four
 * IMAP calls replaced, because a fake asserting its own model would prove
 * nothing.
 *
 * ⚠️ NO MAILER IS ASSERTED ABSENT, because there is none to assert about: the
 * service has no mail dependency and cannot reply. The proposal's "never bounce,
 * never reply" is held by construction rather than by a test.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TasksInboundMailTest.php
 */
final class TasksInboundMailTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * On top of {@see BuildsTaskSchema::MIGRATIONS}.
     *
     * ⚠️ ADDED HERE RATHER THAN TO THE TRAIT, which is what that trait's own
     * policy says: the shared list is what a task READ needs, and these are this
     * file's own.
     *
     * ⚠️ `add_personal_admin_to_task_spaces` IS NOT OPTIONAL AND IS NOT THIS
     * FEATURE'S. Every message this service handles is written into
     * {@see TaskSpaceService::personalFor()}'s board, which is keyed by that
     * column — without it the insert fails with an error naming a column, which
     * reads like a bug in the code under test rather than in its fixture.
     */
    private const MAIL_MIGRATIONS = [
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        // ⚠️ NOT THIS FEATURE'S EITHER, AND NOT OPTIONAL SINCE THE DRAWER PIN
        // BELOW. The drawer payload eager-loads `comments.reactions` on every
        // open, so the one test here that reads a task the way a reader does
        // needs the table — `DrawerPermissionPayloadTest` lists it for the same
        // reason. Nothing in the inbound service touches it.
        '2026_08_28_120500_create_task_comment_reactions',
        '2026_08_29_083641_create_task_mail_tokens_table',
        '2026_08_29_083642_create_task_mail_messages_table',
        // ⚠️ A NO-OP ON SQLITE AND LISTED ANYWAY, so this fixture is the whole
        // set of migrations the table has rather than the ones that happen to
        // matter here. It guards on the driver and returns.
        '2026_08_29_110500_pin_task_mail_message_id_to_a_binary_collation',
        // ⚠️ NOT OPTIONAL. Without `attempts` the poison cap cannot fire, and
        // the service says so rather than assuming — so the retry tests below
        // would silently exercise the degraded path instead of the real one.
        '2026_08_29_110600_add_attempts_to_task_mail_messages',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    /** The instance's mailbox, in every test. */
    private const MAILBOX = 'tasks@example.test';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskMailTokenService $tokens;
    private TasksInboundMailService $inbound;
    private TasksMailboxSettings $mailbox;

    /** Holds the module and has an address. */
    private User $reader;
    /** Holds the module and has one too — nothing may cross between them. */
    private User $other;

    /** The parking name `activity` wears while a test has taken it away. */
    private const HIDDEN_ACTIVITY = 'activity__taken_away_by_test';

    private bool $activityHidden = false;

    private string $token = '';
    private string $otherToken = '';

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

        // Resolved rather than hand-built: the console command resolves it the
        // same way, so this also pins that every dependency is constructable.
        $this->inbound = app(TasksInboundMailService::class);
        $this->spaces = app(TaskSpaceService::class);
        $this->tokens = new TaskMailTokenService();
        $this->mailbox = new TasksMailboxSettings();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        SystemSettings::set(TasksMailboxSettings::KEY_ADDRESS, self::MAILBOX);

        $this->token = $this->tokens->issue((int) $this->reader->id)['token'];
        $this->otherToken = $this->tokens->issue((int) $this->other->id)['token'];
    }

    /**
     * ⚠️ THE SCHEMA IS BUILT ONCE PER PROCESS, NOT PER TEST. One test here
     * takes `activity` away on purpose and never puts it back, because what it
     * asserts is what happens when the failure NEVER clears. Without this, the
     * table would still be missing for every test that follows — in this class
     * and in every class after it — and the cascade would read as a hundred
     * unrelated regressions rather than as one test's deliberate mess.
     *
     * @return void
     */
    protected function tearDown(): void
    {
        $this->restoreTaskWrites();

        parent::tearDown();
    }

    // -------------------------------------------------------- the fixture

    /**
     * A source that hands over exactly the messages it was given.
     *
     * ⚠️ IT MIRRORS TWO THINGS THE REAL SOURCE DOES, and a fake that skipped
     * either would let this file assert itself instead of the code.
     *
     *  1. IT LOWER-CASES `toAddresses`.
     *     {@see \App\Services\Mail\Inbound\ImapInboundSource::toDto()} calls
     *     `strtolower()` on every To and Cc address it collects, and
     *     {@see InboundMessage}'s own parameter docblock says the field is
     *     lower-cased. A fake that handed the addresses over untouched made
     *     "a shouted token reaches nobody" pass here while production matched
     *     it — the test was a self-oracle. See the two casing tests below.
     *  2. IT ONLY RE-OFFERS FROM THE FIRST UN-ACKED MESSAGE, which is the
     *     commit-on-ack watermark model
     *     ({@see \App\Services\Mail\Inbound\ImapInboundSource::settle()}): the
     *     watermark is the last CONTIGUOUSLY acked UID, so a message that was
     *     acked ABOVE a failed one IS handed over a second time. That is what
     *     makes the retry tests below real rather than staged.
     *
     * @param InboundMessage[] $messages
     * @param bool $configured
     * @return InboundMailSource
     */
    private function source(array $messages, bool $configured = true): InboundMailSource
    {
        return new class ($messages, $configured) implements InboundMailSource {
            /** @var array<int, string|null> Message ids acked, in order. */
            public array $acked = [];

            /** @var array<int, string|null> Message ids handed over, across every fetch. */
            public array $offered = [];

            /** @var InboundMessage[] */
            private array $messages;

            /** @var array<int, true> Indexes the consumer acked. */
            private array $settled = [];

            /**
             * @param InboundMessage[] $messages
             * @param bool $configured
             */
            public function __construct(array $messages, private bool $configured)
            {
                $this->messages = array_map(
                    static fn (InboundMessage $m): InboundMessage => new InboundMessage(
                        headers: $m->headers,
                        fromEmail: $m->fromEmail,
                        fromName: $m->fromName,
                        // The one line this fake exists to copy.
                        toAddresses: array_map('strtolower', $m->toAddresses),
                        subject: $m->subject,
                        messageId: $m->messageId,
                        inReplyTo: $m->inReplyTo,
                        references: $m->references,
                        bodyText: $m->bodyText,
                        bodyHtml: $m->bodyHtml,
                        attachments: $m->attachments,
                    ),
                    array_values($messages)
                );
            }

            public function isConfigured(): bool
            {
                return $this->configured;
            }

            public function fetch(): iterable
            {
                $count = count($this->messages);
                $start = $count;

                foreach (array_keys($this->messages) as $i) {
                    if (!isset($this->settled[$i])) {
                        $start = $i;
                        break;
                    }
                }

                for ($i = $start; $i < $count; $i++) {
                    $this->offered[] = $this->messages[$i]->messageId;

                    yield $i => $this->messages[$i];
                }
            }

            public function ack(InboundMessage $message): void
            {
                $index = array_search($message, $this->messages, true);

                if ($index === false) {
                    return;
                }

                $this->settled[$index] = true;
                $this->acked[] = $message->messageId;
            }
        };
    }

    /**
     * The REAL {@see ImapInboundSource} with its four IMAP calls replaced.
     *
     * ⚠️ NOT THE FAKE ABOVE. That one mimics the watermark; this one IS it —
     * `settle()`, `pendingUids()`, the in-flight breadcrumb and
     * {@see TasksImapStateStore} are all the code under test, and only the
     * socket is gone. The shape is
     * {@see \SentientOS\Tests\Ticketing\Support\FakeImapInboundSource}'s, which
     * cannot be reused here: it extends TICKETING's subclass and is bound to
     * ticketing's state tables.
     *
     * @param array<int, InboundMessage> $byUid
     * @param bool $commitOnAck
     * @return ImapInboundSource
     */
    private function imapSource(array $byUid, bool $commitOnAck = true): ImapInboundSource
    {
        // ⚠️ THE REAL SOURCE ASKS `isConfigured()` FIRST and returns an empty
        // iterable otherwise — the quiet no-op every instance ships in. The rest
        // of this file needs only the address, so the credentials are set here.
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_HOST, 'imap.example.test');
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_USERNAME, 'tasks');
        (new TasksMailboxSettings())->save(['imap_password' => 'hunter2']);
        SystemSettings::clearCache();

        $source = new class (
            $this->mailbox,
            new TasksImapStateStore(),
            new ImapLimits(batchSize: 25, maxMessageMb: 0, maxMessageAttempts: 2, errorLogCooldownMinutes: 60),
            'Tasks IMAP (test)',
            $commitOnAck,
        ) extends ImapInboundSource {
            /** @var array<int, InboundMessage> */
            public array $byUid = [];

            protected function openMailbox(): void
            {
            }

            protected function closeMailbox(): void
            {
            }

            protected function searchUids(int $startUid): array
            {
                $uids = array_values(array_filter(
                    array_keys($this->byUid),
                    static fn (int $uid): bool => $uid >= $startUid
                ));
                sort($uids);

                return $uids;
            }

            protected function fetchSizes(array $uids): array
            {
                return array_fill_keys($uids, 1024);
            }

            protected function fetchMessage(int $uid): ?InboundMessage
            {
                return $this->byUid[$uid] ?? null;
            }
        };

        $source->byUid = $byUid;

        return $source;
    }

    /**
     * One message, with everything defaulted to the ordinary case.
     *
     * @param array<string, mixed> $overrides
     * @return InboundMessage
     */
    private function message(array $overrides = []): InboundMessage
    {
        $defaults = [
            'headers' => [],
            'fromEmail' => 'colleague@example.org',
            'fromName' => 'A Colleague',
            'toAddresses' => ['tasks+' . $this->token . '@example.test'],
            'subject' => 'Book the venue for the assembly',
            'messageId' => 'msg-' . bin2hex(random_bytes(6)) . '@example.org',
            'inReplyTo' => null,
            'references' => [],
            'bodyText' => "They need a deposit by Friday.\n\n-- \nSent from my phone",
            'bodyHtml' => null,
            'attachments' => [],
        ];

        $values = array_merge($defaults, $overrides);

        return new InboundMessage(
            headers: $values['headers'],
            fromEmail: $values['fromEmail'],
            fromName: $values['fromName'],
            toAddresses: $values['toAddresses'],
            subject: $values['subject'],
            messageId: $values['messageId'],
            inReplyTo: $values['inReplyTo'],
            references: $values['references'],
            bodyText: $values['bodyText'],
            bodyHtml: $values['bodyHtml'],
            attachments: $values['attachments'],
        );
    }

    /**
     * @param InboundMessage[] $messages
     * @return array{processed:int,skipped:int,errors:int}
     */
    private function poll(array $messages): array
    {
        return $this->inbound->processPending($this->source($messages), $this->mailbox);
    }

    private function ledger(string $messageId): ?MailMessage
    {
        return MailMessage::query()->where('message_id', $messageId)->first();
    }

    // ------------------------------------------------------- the happy path

    public function test_a_forwarded_message_becomes_a_task_in_the_readers_own_space(): void
    {
        $message = $this->message();

        $stats = $this->poll([$message]);

        $this->assertSame(['processed' => 1, 'skipped' => 0, 'errors' => 0], $stats);

        $task = Task::query()->firstOrFail();
        $this->assertSame('Book the venue for the assembly', $task->title);
        $this->assertSame(
            (int) $this->spaces->personalFor((int) $this->reader->id)->id,
            (int) $task->space_id,
            'V1 does no space routing: a task lands in the recipient\'s personal space.'
        );

        $row = $this->ledger((string) $message->messageId);
        $this->assertNotNull($row);
        $this->assertSame((int) $this->reader->id, $row->user_id);
        $this->assertSame((int) $task->id, $row->task_id);
        $this->assertNull($row->reason);
    }

    /**
     * ⚠️ THE QUESTION THAT KEPT THIS COMMAND UNSCHEDULED FOR A MONTH. A token
     * names a PERSON — `mail_tokens` is orgless — and `spaces` is tenant-scoped,
     * so the poller has to decide which workspace an emailed task lands in
     * before it can create anything. Run with no context at all, row-level
     * security showed it no space and every message became a `no_space` ledger
     * row, for everybody, in silence. That is what production did.
     *
     * The rule is the one the product already gives everywhere a create arrives
     * with no board: the recipient's DEFAULT workspace.
     */
    public function test_the_task_lands_in_the_recipients_default_workspace(): void
    {
        $second = (new \App\Services\TenantProvisioner())->workspace('Second Org', ownerId: (int) $this->reader->id);
        \App\Support\Tenancy\DefaultWorkspace::set((int) $this->reader->id, $second);

        // ⚠️ NO CONTEXT AT ALL, which is what a console command has. If the
        // service does not set one, this poll creates nothing.
        \App\Support\Tenancy\TenantContext::clear();

        $stats = $this->poll([$this->message()]);

        $this->assertSame(['processed' => 1, 'skipped' => 0, 'errors' => 0], $stats);

        \App\Support\Tenancy\TenantContext::apply([$second], $second);

        $task = Task::query()->firstOrFail();
        $this->assertSame($second, (int) $task->tenant_id, 'The task landed outside the default workspace.');
    }

    /**
     * ⚠️ THE STORED DEFAULT IS A PREFERENCE NOBODY RE-VALIDATES ON WRITE, so it
     * outlives leaving a workspace — and `app.tenant_ids` is the entire
     * blast radius of this application's isolation. It is checked against
     * `tenant_users` here, exactly as every request checks it.
     */
    public function test_a_default_they_have_left_falls_back_to_a_real_membership(): void
    {
        \App\Support\Tenancy\DefaultWorkspace::set((int) $this->reader->id, 999_999);

        \App\Support\Tenancy\TenantContext::clear();

        $stats = $this->poll([$this->message()]);

        $this->assertSame(['processed' => 1, 'skipped' => 0, 'errors' => 0], $stats);

        \App\Support\Tenancy\TenantContext::apply(
            \App\Support\Tenancy\TenantContext::membershipsFor((int) $this->reader->id)
        );

        $this->assertNotNull(Task::query()->first(), 'A stale default stopped the mail becoming anything.');
    }

    /**
     * ⚠️ AND THE CONTEXT IS PUT BACK, because the poll loops over messages
     * belonging to different people. One left behind writes the next person's
     * mail into the previous person's workspace — the one failure on this
     * path that nothing would report.
     */
    public function test_the_context_is_restored_after_each_message(): void
    {
        \App\Support\Tenancy\TenantContext::clear();

        $this->poll([$this->message()]);

        $this->assertSame([], \App\Support\Tenancy\TenantContext::current()['ids']);
    }

    public function test_the_body_becomes_the_tasks_first_note(): void
    {
        $this->poll([$this->message()]);

        $comment = Comment::query()->firstOrFail();
        $this->assertStringContainsString('They need a deposit by Friday.', (string) $comment->body);
        $this->assertSame((int) $this->reader->id, (int) $comment->user_id);
    }

    /**
     * ⚠️ THE PROVENANCE IS AN EVENT ROW AND NOT A COLUMN, so E2 can draw
     * "arrived by email from …" with no storage of its own. The `created` row is
     * still there beside it — an email-born task must stay visible to anything
     * counting creations.
     */
    public function test_the_timeline_records_who_it_arrived_from(): void
    {
        $this->poll([$this->message()]);

        $task = Task::query()->firstOrFail();

        $this->assertTrue(
            Activity::query()
                ->where('task_id', $task->id)
                ->where('event_type', Activity::TYPE_CREATED)
                ->exists(),
            'The ordinary create row must still be written.'
        );

        $event = Activity::query()
            ->where('task_id', $task->id)
            ->where('event_type', Activity::TYPE_EMAIL_INBOUND)
            ->firstOrFail();

        $this->assertSame((int) $this->reader->id, (int) $event->user_id);
        $this->assertSame('colleague@example.org', $event->payload['from'] ?? null);
        $this->assertSame('A Colleague', $event->payload['from_name'] ?? null);
        $this->assertNotEmpty($event->payload['received_at'] ?? null);
    }

    /**
     * ⚠️ THE OTHER HALF OF THE ROW ABOVE, AND THE ONE A READER ACTUALLY MEETS.
     * The event row being correct proves nothing about the drawer: the sentence
     * is assembled by {@see \App\Services\TaskEventSentence::text()}, whose
     * `default` branch says "created" — so a missing case would draw an
     * email-born task with two rows both reading "Created", which is the wrong
     * sentence twice and breaks no assertion about the row.
     *
     * Through the drawer's own endpoint rather than the service, because the
     * icon and the sentence are two different tables in that class and the panel
     * reads both out of this payload.
     */
    public function test_the_drawer_says_the_task_arrived_by_email_and_from_whom(): void
    {
        $this->poll([$this->message()]);

        $task = Task::query()->firstOrFail();

        $payload = $this->actingAs($this->reader)
            ->getJson('/items/' . (int) $task->id)
            ->assertStatus(200)
            ->json();

        $rows = array_values(array_filter(
            (array) ($payload['timeline'] ?? []),
            static fn (array $row): bool => ($row['icon'] ?? '') === 'fas fa-envelope'
        ));

        $this->assertCount(1, $rows, 'The drawer draws no envelope row for a task that arrived by email.');

        // ⚠️ THE SENDER IS IN THE SENTENCE AND THE RECIPIENT IS THE ACTOR. That
        // is the provenance rule made visible: the person named beside the row
        // is whose address it was sent to, and the address inside it is where
        // the words came from — never a claim that the sender acted here.
        $this->assertSame(
            __('app.event_email_inbound', ['from' => 'colleague@example.org']),
            $rows[0]['text'] ?? null
        );
        $this->assertSame($this->reader->full_name, $rows[0]['actor'] ?? null);

        // And the create row is still drawn beside it, in its own words.
        $this->assertContains(
            __('app.event_created'),
            array_column((array) $payload['timeline'], 'text')
        );
    }

    public function test_a_handled_message_is_acked_so_the_source_moves_on(): void
    {
        $message = $this->message();
        $source = $this->source([$message]);

        $this->inbound->processPending($source, $this->mailbox);

        $this->assertSame([$message->messageId], $source->acked);
    }

    // ---------------------------------------------------------- the routing

    /**
     * ⚠️ THE SECURITY BOUNDARY. Knowing somebody's email buys nothing; only the
     * secret does.
     */
    public function test_a_token_nobody_holds_creates_nothing(): void
    {
        $message = $this->message([
            'toAddresses' => ['tasks+' . TaskMailTokenService::mint() . '@example.test'],
        ]);

        $stats = $this->poll([$message]);

        $this->assertSame(1, $stats['skipped']);
        $this->assertSame(0, Task::query()->count());

        $row = $this->ledger((string) $message->messageId);
        $this->assertNotNull($row, 'A message that became nothing must still leave a trace.');
        $this->assertSame(0, $row->user_id, '0 is the sentinel for "matched nobody".');
        $this->assertSame(MailMessage::REASON_UNMATCHED, $row->reason);
        $this->assertNull($row->task_id);
    }

    public function test_the_bare_address_with_no_token_creates_nothing(): void
    {
        $message = $this->message(['toAddresses' => ['tasks@example.test']]);

        $this->poll([$message]);

        $this->assertSame(0, Task::query()->count());
        $this->assertSame(MailMessage::REASON_UNMATCHED, $this->ledger((string) $message->messageId)?->reason);
    }

    /**
     * ⚠️ TOLD APART FROM "UNMATCHED" ON PURPOSE: this one is recoverable by
     * flicking a switch, and the reader whose forward vanished needs to know
     * which of the two it was.
     */
    public function test_a_paused_address_creates_nothing_and_says_it_was_paused(): void
    {
        $this->tokens->setEnabled((int) $this->reader->id, false);

        $message = $this->message();
        $this->poll([$message]);

        $this->assertSame(0, Task::query()->count());

        $row = $this->ledger((string) $message->messageId);
        $this->assertSame(MailMessage::REASON_DISABLED, $row?->reason);
        $this->assertSame(
            (int) $this->reader->id,
            $row?->user_id,
            'A paused address still knows whose it is.'
        );
    }

    /**
     * ⚠️ BYTE-EXACT WHERE THE CASE SURVIVES, AND THAT IS THE DELIVERY HEADERS.
     * They are read raw off the header map, so a token shouted there is a
     * different string from the one that was issued and
     * {@see TaskMailTokenService::matchToken()} — `WHERE token = ?` against a
     * `utf8mb4_bin` column — refuses it on MySQL as well as on this SQLite.
     */
    public function test_a_shouted_token_in_a_delivery_header_reaches_nobody(): void
    {
        $message = $this->message([
            'toAddresses' => ['someone.else@example.org'],
            'headers' => ['delivered-to' => 'tasks+' . mb_strtoupper($this->token) . '@example.test'],
        ]);

        $this->poll([$message]);

        $this->assertSame(0, Task::query()->count());
        $this->assertSame(MailMessage::REASON_UNMATCHED, $this->ledger((string) $message->messageId)?->reason);
    }

    /**
     * ⚠️ AND IN `To:` IT MATCHES, WHICH IS THE TRUTH THIS FILE USED TO DENY.
     * {@see \App\Services\Mail\Inbound\ImapInboundSource::toDto()} lower-cases
     * every To and Cc address before the DTO exists, so by the time anything in
     * this product sees it the shouting is gone — and since the alphabet is
     * lower-case, what is left IS the issued token. The old assertion here said
     * the opposite and passed only because the fake source skipped that one
     * line; the fake copies it now, so this is production's answer.
     *
     * The comparison is still byte-exact. What changed on the way is the
     * address's case, not the rule.
     */
    public function test_a_shouted_token_in_to_still_matches_because_the_source_lowercased_it(): void
    {
        $this->poll([$this->message([
            'toAddresses' => ['tasks+' . mb_strtoupper($this->token) . '@example.test'],
        ])]);

        $this->assertSame(1, Task::query()->count());
    }

    /**
     * ⚠️ `toAddresses` IS `To:` AND `Cc:` — the source collects both into one
     * list — so Cc'ing your own tasks address into a thread routes it. Worth a
     * test rather than a comment: the field's name says To and its contents do
     * not.
     */
    public function test_a_cc_recipient_routes_like_a_to(): void
    {
        $this->poll([$this->message([
            'toAddresses' => ['someone.else@example.org', 'tasks+' . $this->token . '@example.test'],
        ])]);

        $this->assertSame(1, Task::query()->count());
    }

    /**
     * A forward often leaves the original `To:` intact and records the real
     * recipient in a delivery header — which is the case this feature is for.
     */
    public function test_the_token_is_found_in_a_delivery_header(): void
    {
        $message = $this->message([
            'toAddresses' => ['someone.else@example.org'],
            'headers' => ['delivered-to' => 'Tasks Inbox <tasks+' . $this->token . '@example.test>'],
        ]);

        $this->poll([$message]);

        $this->assertSame(1, Task::query()->count());
    }

    public function test_a_message_for_one_reader_never_lands_in_anothers_space(): void
    {
        $this->poll([$this->message([
            'toAddresses' => ['tasks+' . $this->otherToken . '@example.test'],
        ])]);

        $task = Task::query()->firstOrFail();

        $this->assertSame(
            (int) $this->spaces->personalFor((int) $this->other->id)->id,
            (int) $task->space_id
        );
    }

    // ------------------------------------------------------- idempotency

    public function test_the_same_message_twice_makes_one_task(): void
    {
        $message = $this->message();

        $this->poll([$message]);
        $stats = $this->poll([$message]);

        $this->assertSame(1, $stats['skipped']);
        $this->assertSame(1, Task::query()->count());
        $this->assertSame(
            1,
            MailMessage::query()->where('message_id', $message->messageId)->count(),
            'A duplicate must not write a second ledger row either.'
        );
    }

    /**
     * ⚠️ ONE MESSAGE FORWARDED TO TWO ADDRESSES IS TWO TASKS, one each, which is
     * what both readers asked for — the UNIQUE is scoped to the admin for
     * exactly this.
     */
    public function test_one_message_to_two_addresses_is_a_task_each(): void
    {
        $shared = 'shared-' . bin2hex(random_bytes(4)) . '@example.org';

        $this->poll([
            $this->message(['messageId' => $shared]),
            $this->message([
                'messageId' => $shared,
                'toAddresses' => ['tasks+' . $this->otherToken . '@example.test'],
            ]),
        ]);

        $this->assertSame(2, Task::query()->count());
        $this->assertSame(2, MailMessage::query()->where('message_id', $shared)->count());
    }

    /**
     * The header is required by RFC 5322 and is nonetheless missing from mail
     * written by scripts. A re-forward of the same one must still be recognised.
     */
    public function test_a_message_with_no_id_is_still_deduplicated(): void
    {
        $message = $this->message(['messageId' => null, 'headers' => ['date' => 'Wed, 26 Aug 2026 09:15:00 +0200']]);

        $this->poll([$message]);
        $this->poll([$message]);

        $this->assertSame(1, Task::query()->count());
        $this->assertStringStartsWith('sha1:', (string) MailMessage::query()->firstOrFail()->message_id);
    }

    // ------------------------------------------------------------ the retry

    /**
     * Take `activity` away, so the create transaction throws where a deadlock
     * would.
     *
     * ⚠️ THE FAILURE IS INSIDE {@see TasksInboundMailService::createFor()}'s
     * TRANSACTION, which is the case that used to lose the letter: the task
     * rolls back, the ledger row rolls back with it, and before the fix the
     * source had already committed the UID — so there was no task, no row and
     * nothing left to come back to.
     *
     * ⚠️ RENAMED AWAY, NOT DROPPED, and the difference is the assertion. The
     * point is to prove the retry SUCCEEDS rather than merely repeats, so the
     * table has to come back EXACTLY as it was — indexes, defaults and the RLS
     * policy included. Restoring it from DDL text was how this read on MySQL
     * (`SELECT sql FROM sqlite_master`, which is not a thing here, and would
     * not carry the policy if it were). A rename is the only reversal that
     * needs no DDL at all.
     *
     * @return void
     */
    private function breakTaskWrites(): void
    {
        if ($this->activityHidden) {
            return;
        }

        DB::statement('ALTER TABLE activity RENAME TO ' . self::HIDDEN_ACTIVITY);
        $this->activityHidden = true;
    }

    /**
     * Put it back. Idempotent, because {@see tearDown()} calls it for the tests
     * that deliberately never restore it themselves — one missing `activity`
     * would otherwise outlive this class and fail every test after it, since
     * the schema is built once per process and not per test.
     *
     * @return void
     */
    private function restoreTaskWrites(): void
    {
        if (!$this->activityHidden) {
            return;
        }

        DB::statement('ALTER TABLE ' . self::HIDDEN_ACTIVITY . ' RENAME TO activity');
        $this->activityHidden = false;
    }

    /**
     * ⚠️ THE FINDING THIS WHOLE MODE EXISTS FOR. Before it, `fetch()` committed
     * each UID straight after the `yield` and `ack()` was a documented no-op, so
     * a throwing handler left one log line and a letter nobody could find. The
     * assertion is not "an error was counted" — it is that the message comes
     * BACK.
     */
    public function test_a_message_whose_handling_throws_is_not_acked_and_is_retried(): void
    {
        $message = $this->message();
        $source = $this->source([$message]);

        $this->breakTaskWrites();

        $stats = $this->inbound->processPending($source, $this->mailbox);

        $this->assertSame(1, $stats['errors']);
        $this->assertSame(0, Task::query()->count());
        $this->assertSame([], $source->acked, 'A message that threw must not be acked, or the UID walks past it.');

        // The provisional row is the other half: "we tried, it threw, try
        // again" — and it must NOT read as a decision.
        $row = $this->ledger((string) $message->messageId);
        $this->assertSame(MailMessage::REASON_ERROR, $row?->reason);
        $this->assertSame(1, (int) $row?->attempts);
        $this->assertNull($row?->task_id);

        $this->restoreTaskWrites();

        $stats = $this->inbound->processPending($source, $this->mailbox);

        $this->assertSame(1, $stats['processed'], 'The next poll must be offered the same message again.');
        $this->assertSame(1, Task::query()->count());
        $this->assertSame([$message->messageId], $source->acked);

        // ⚠️ THE PROVISIONAL ROW WAS REPLACED, NOT JOINED. UNIQUE(admin, id)
        // means one row per letter per person, so a decision has to update the
        // row its own failures left behind.
        $this->assertSame(1, MailMessage::query()->where('message_id', $message->messageId)->count());
        $row = $this->ledger((string) $message->messageId);
        $this->assertNull($row?->reason);
        $this->assertNotNull($row?->task_id);
    }

    /**
     * ⚠️ HOLDING THE WATERMARK IS WHAT MAKES A CAP MANDATORY. `last_uid` cannot
     * pass an un-acked message, so a letter that fails for ever would hold the
     * head of the batch for ever and nothing behind it would ever be collected.
     * At {@see TasksInboundMailService::MAX_ATTEMPTS} the row is finalised and
     * the message IS acked.
     */
    public function test_a_message_that_keeps_failing_is_given_up_on_and_acked(): void
    {
        $message = $this->message();
        $source = $this->source([$message]);

        $this->breakTaskWrites();

        for ($attempt = 1; $attempt <= TasksInboundMailService::MAX_ATTEMPTS; $attempt++) {
            $stats = $this->inbound->processPending($source, $this->mailbox);

            $this->assertSame(1, $stats['errors'], 'Attempt ' . $attempt . ' should still be an error.');
            $this->assertSame([], $source->acked, 'Under the cap the message must stay un-acked.');
            $this->assertSame($attempt, (int) $this->ledger((string) $message->messageId)?->attempts);
        }

        // The poll after the last attempt gives up before trying again.
        $stats = $this->inbound->processPending($source, $this->mailbox);

        $this->assertSame(1, $stats['skipped']);
        $this->assertSame(0, $stats['errors']);
        $this->assertSame(
            [$message->messageId],
            $source->acked,
            'A finalised failure must be acked, or the mailbox stops here for ever.'
        );
        $this->assertSame(
            MailMessage::REASON_ERROR_FINAL,
            $this->ledger((string) $message->messageId)?->reason
        );
    }

    /**
     * ⚠️ RE-OFFERING IS FREE, WHICH IS THE PRICE OF THE WHOLE MODE. The
     * watermark cannot pass an un-acked message, so a batch that failed is
     * handed over again in full — and the ledger is what stops the second
     * sighting becoming a second task.
     */
    public function test_a_failed_batch_is_offered_again_and_makes_no_twins(): void
    {
        $source = $this->source([$this->message(), $this->message()]);

        $this->breakTaskWrites();

        $this->inbound->processPending($source, $this->mailbox);
        $this->restoreTaskWrites();

        $stats = $this->inbound->processPending($source, $this->mailbox);

        $this->assertSame(2, $stats['processed']);
        $this->assertSame(2, Task::query()->count());
        $this->assertSame(2, MailMessage::query()->count());

        // Two on the first poll, the same two again on the second because
        // neither was acked.
        $this->assertCount(4, $source->offered);
    }

    /**
     * ⚠️ THE WATERMARK MODEL ITSELF, THROUGH THE REAL SOURCE. Everything above
     * drives a fake that only mimics it; this drives
     * {@see \App\Services\Mail\Inbound\ImapInboundSource} with its four IMAP
     * calls replaced, so `settle()`, `pendingUids()` and the state store are the
     * code under test.
     *
     * Acking the SECOND message while the first is still un-acked must move
     * nothing: there is one number and nowhere to record a hole, so the only
     * safe answer is the last CONTIGUOUSLY acked UID.
     */
    public function test_the_source_commits_only_up_to_the_last_contiguous_ack(): void
    {
        $state = new TasksImapStateStore();
        $source = $this->imapSource([10 => $this->message(), 11 => $this->message()]);

        $handed = [];
        foreach ($source->fetch() as $uid => $dto) {
            $handed[$uid] = $dto;
        }

        $this->assertSame([10, 11], array_keys($handed));
        $this->assertSame(0, $state->lastUid(), 'Nothing may be committed before an ack.');

        $source->ack($handed[11]);
        $this->assertSame(
            0,
            $state->lastUid(),
            'Acking 11 while 10 is outstanding would leave a hole the watermark cannot express.'
        );

        // The next poll therefore re-offers BOTH, from the first un-acked.
        $again = [];
        foreach ($source->fetch() as $uid => $dto) {
            $again[$uid] = $dto;
        }
        $this->assertSame([10, 11], array_keys($again));

        $source->ack($again[10]);
        $this->assertSame(10, $state->lastUid(), 'With 10 acked the watermark reaches it.');

        $source->ack($again[11]);
        $this->assertSame(11, $state->lastUid(), 'And then steps to the contiguous end of the batch.');
    }

    /**
     * ⚠️ AND THE DEFAULT IS UNCHANGED, HERE TOO. Same real source, same
     * fixtures, `commitOnAck` left alone: the UID is committed as the message is
     * handed over and nothing is waited for. Ticketing and DonorCare depend on
     * exactly this.
     */
    public function test_the_default_source_still_commits_as_it_yields(): void
    {
        $state = new TasksImapStateStore();
        $source = $this->imapSource([10 => $this->message(), 11 => $this->message()], false);

        foreach ($source->fetch() as $dto) {
            // Deliberately never acked.
            unset($dto);
        }

        $this->assertSame(11, $state->lastUid());
        $this->assertFalse($source->commitsOnAck());
    }

    // ------------------------------------------------------- the loop guards

    public function test_a_vacation_reply_creates_nothing(): void
    {
        $message = $this->message([
            'subject' => 'Automatic reply: Book the venue',
            'headers' => ['auto-submitted' => 'auto-replied'],
        ]);

        $this->poll([$message]);

        $this->assertSame(0, Task::query()->count());
        $this->assertSame(
            MailMessage::REASON_AUTORESPONDER,
            $this->ledger((string) $message->messageId)?->reason
        );
    }

    /**
     * ⚠️ RFC 3834 §5 PERMITS A COMMENT AFTER THE KEYWORD, and `Auto-Submitted:
     * no (…)` is a legal way to say "this is NOT an auto-reply". Reading the
     * whole field would drop a real message — the bug
     * {@see \App\Services\Mail\Inbound\InboundLoopGuards} carries a warning about.
     */
    public function test_an_explicit_not_auto_submitted_header_is_believed(): void
    {
        $this->poll([$this->message([
            'headers' => ['auto-submitted' => 'no (generated by an automatic process)'],
        ])]);

        $this->assertSame(1, Task::query()->count());
    }

    public function test_a_bounce_creates_nothing(): void
    {
        $message = $this->message(['fromEmail' => 'mailer-daemon@example.org']);

        $this->poll([$message]);

        $this->assertSame(0, Task::query()->count());
        $this->assertSame(MailMessage::REASON_BOUNCE, $this->ledger((string) $message->messageId)?->reason);
    }

    // --------------------------------------------------- title and the note

    public function test_an_empty_subject_gets_our_own_words(): void
    {
        $this->poll([$this->message(['subject' => '   '])]);

        $this->assertSame(__('app.mail_task_untitled'), Task::query()->firstOrFail()->title);
    }

    /**
     * ⚠️ SEVERAL CLIENTS WRITE THE LITERAL rather than leaving the header out,
     * so trusting it would give one reader a task called `(no subject)` and
     * another `(senza oggetto)` depending on whose mail client sent it.
     */
    public function test_the_no_subject_literal_is_refused_too(): void
    {
        $this->poll([$this->message(['subject' => '(No Subject)'])]);

        $this->assertSame(__('app.mail_task_untitled'), Task::query()->firstOrFail()->title);
    }

    public function test_a_long_subject_is_cut_to_the_column(): void
    {
        $this->poll([$this->message(['subject' => str_repeat('e', 400)])]);

        $this->assertSame(
            TasksInboundMailService::TITLE_MAX,
            mb_strlen((string) Task::query()->firstOrFail()->title)
        );
    }

    public function test_an_empty_body_opens_no_note(): void
    {
        $this->poll([$this->message(['bodyText' => "  \n  ", 'bodyHtml' => null])]);

        $this->assertSame(1, Task::query()->count());
        $this->assertSame(0, Comment::query()->count());
    }

    /**
     * Ticketing's own fallback, reused: prefer the text part, strip the HTML one
     * when that is all there is.
     */
    public function test_an_html_only_body_is_stripped_into_the_note(): void
    {
        $this->poll([$this->message([
            'bodyText' => null,
            'bodyHtml' => '<p>Deposit by <b>Friday</b>.</p><script>alert(1)</script>',
        ])]);

        $body = (string) Comment::query()->firstOrFail()->body;

        $this->assertStringContainsString('Deposit by Friday.', $body);
        $this->assertStringNotContainsString('<b>', $body);
        $this->assertStringNotContainsString('<script>', $body);
    }

    /**
     * ⚠️ `strip_tags()` KEEPS THE INNER TEXT, which is the whole point of a
     * `<style>` element. An HTML-only mail from a newsletter tool carries
     * kilobytes of CSS in its head, and the first note of the task it became
     * opened with a media query. The elements go WITH their contents.
     */
    public function test_a_style_heavy_html_body_does_not_become_a_note_full_of_css(): void
    {
        $this->poll([$this->message([
            'bodyText' => null,
            'bodyHtml' => '<html><head><style type="text/css">'
                . '@media only screen and (max-width:600px){.wrapper{width:100%!important}}'
                . 'body{font-family:Helvetica,Arial,sans-serif;color:#333}'
                . '</style></head><body><p>Deposit&nbsp;by <b>Friday</b> &amp; confirm.</p>'
                . '<script>window.track("open")</script></body></html>',
        ])]);

        $body = (string) Comment::query()->firstOrFail()->body;

        $this->assertStringNotContainsString('max-width', $body);
        $this->assertStringNotContainsString('font-family', $body);
        $this->assertStringNotContainsString('window.track', $body);

        // ⚠️ AND THE ENTITIES ARE DECODED, because "plain text" is what a reader
        // would call plain text — not markup with the pointy bits removed.
        $this->assertStringContainsString('Deposit', $body);
        $this->assertStringContainsString('Friday', $body);
        $this->assertStringContainsString('& confirm.', $body);
        $this->assertStringNotContainsString('&amp;', $body);
        $this->assertStringNotContainsString('&nbsp;', $body);
    }

    /**
     * ⚠️ AN UNCLOSED `<style>` TAKES THE REST WITH IT, which is what a browser
     * does — everything after it is inside it. Leaving the rest would put the
     * stylesheet back in the note by another route.
     */
    public function test_an_unclosed_style_block_does_not_leak_css_into_the_note(): void
    {
        $this->poll([$this->message([
            'bodyText' => null,
            'bodyHtml' => '<p>Read this.</p><style>.a{color:red}',
        ])]);

        $body = (string) Comment::query()->firstOrFail()->body;

        $this->assertStringContainsString('Read this.', $body);
        $this->assertStringNotContainsString('color:red', $body);
    }

    // ------------------------------------------------------- attachments

    /**
     * ⚠️ THE TASK IS STILL MADE. V1 carries no files, and the proposal wants the
     * gap MEASURABLE before it is built rather than discovered from a complaint
     * — so the reason sits beside a `task_id` that is there.
     */
    public function test_attachments_are_dropped_and_the_drop_is_recorded(): void
    {
        $message = $this->message([
            'attachments' => [new InboundAttachment('quote.pdf', 'not really a pdf', 'application/pdf')],
        ]);

        $this->poll([$message]);

        $row = $this->ledger((string) $message->messageId);

        $this->assertSame(1, Task::query()->count());
        $this->assertNotNull($row?->task_id);
        $this->assertSame(MailMessage::REASON_ATTACHMENTS_DROPPED, $row?->reason);
    }

    // ------------------------------------------------------- the clock

    /**
     * ⚠️ THE `Date:` HEADER CARRIES THE SENDER'S OFFSET AND THE COLUMN CARRIES
     * NONE. `Carbon::parse('… +0900')` keeps the +0900, so formatting it
     * straight to a string stored Tokyo wall time into a `datetime` every reader
     * of this application reads as local time — a breakfast forward filed seven
     * hours in the future, on the drawer's provenance line and in the ledger.
     *
     * The header below is one instant; the assertion is what that instant is
     * called HERE.
     */
    public function test_a_date_header_from_another_timezone_is_stored_in_ours(): void
    {
        $header = 'Wed, 26 Aug 2026 09:15:00 +0900';

        $message = $this->message(['headers' => ['date' => $header]]);

        $this->poll([$message]);

        $stored = $this->ledger((string) $message->messageId)?->received_at;
        $this->assertNotNull($stored);

        // ⚠️ THE ASSERTION IS ABOUT THE INSTANT, NOT ABOUT THE CONVERSION. A
        // stored value read back in the application's timezone must be the SAME
        // MOMENT the sender wrote — which is what fails when the offset is
        // dropped and 09:15 Tokyo is filed as 09:15 here. Written this way on
        // purpose: recomputing `setTimezone(config('app.timezone'))` and
        // comparing would be asserting the code against itself.
        $this->assertTrue(
            $stored->equalTo(Carbon::parse($header)),
            'received_at must be the sender\'s instant, not their wall clock: stored ' . $stored->toIso8601String()
        );

        // The same moment reaches the timeline payload, which is where a reader
        // actually meets it.
        $event = Activity::query()->where('event_type', Activity::TYPE_EMAIL_INBOUND)->firstOrFail();
        $this->assertSame($stored->format('Y-m-d H:i:s'), $event->payload['received_at'] ?? null);
    }

    // ------------------------------------------------------- housekeeping

    /**
     * ⚠️ THE LEDGER WAS WRITE-ONLY AND IMMORTAL. The mailbox is a published
     * address, so every stranger's letter left a row nothing ever removed.
     *
     * ⚠️ AND A ROW WITH A `task_id` IS KEPT AT ANY AGE, which is not a retention
     * preference: it is the only record that this message already became a task,
     * and the create migration declined a foreign key precisely so
     * `tasks:purge-deleted` would not take it away and let a re-forward mint a
     * second one.
     */
    public function test_pruning_removes_old_skip_rows_and_never_a_row_that_made_a_task(): void
    {
        $made = $this->message();
        $this->poll([$made]);

        $skipped = $this->message([
            'toAddresses' => ['tasks+' . TaskMailTokenService::mint() . '@example.test'],
        ]);
        $this->poll([$skipped]);

        // Age both rows past the window.
        MailMessage::query()->update(['received_at' => now()->subDays(120)->format('Y-m-d H:i:s')]);

        $dry = $this->inbound->pruneLedger(90, true);
        $this->assertSame(1, $dry['deleted'], 'Only the skip row is doomed.');
        $this->assertSame(2, MailMessage::query()->count(), 'A test run deletes nothing.');

        $result = $this->inbound->pruneLedger(90);

        $this->assertSame(1, $result['deleted']);
        $this->assertSame(1, $result['kept']);
        $this->assertNull($this->ledger((string) $skipped->messageId));
        $this->assertNotNull($this->ledger((string) $made->messageId));
    }

    public function test_pruning_keeps_a_skip_row_that_is_still_inside_the_window(): void
    {
        $this->poll([$this->message([
            'toAddresses' => ['tasks+' . TaskMailTokenService::mint() . '@example.test'],
        ])]);

        $this->assertSame(0, $this->inbound->pruneLedger(90)['deleted']);
        $this->assertSame(1, MailMessage::query()->count());
    }

    // ------------------------------------------------------- young tables

    /**
     * ⚠️ THE WHOLE POLL IS REFUSED, not degraded. Without the ledger there is no
     * idempotency, so a poll would create a task for every message and create it
     * again on the next tick for as long as the deploy window lasted.
     */
    public function test_nothing_happens_before_the_ledger_migration_lands(): void
    {
        DB::statement('DROP TABLE mail_messages');

        $stats = $this->poll([$this->message()]);

        $this->assertSame(['processed' => 0, 'skipped' => 0, 'errors' => 0], $stats);
        $this->assertSame(0, Task::query()->count());
    }

    public function test_an_unconfigured_source_polls_nothing(): void
    {
        $source = $this->source([$this->message()], false);

        $stats = $this->inbound->processPending($source, $this->mailbox);

        $this->assertSame(['processed' => 0, 'skipped' => 0, 'errors' => 0], $stats);
        $this->assertSame(0, Task::query()->count());
    }

    /**
     * With no address stored there is no local part and no domain to match a
     * plus-token against, so every message routes to nobody rather than to
     * somebody arbitrary.
     */
    public function test_an_unconfigured_mailbox_matches_nobody(): void
    {
        SystemSettings::set(TasksMailboxSettings::KEY_ADDRESS, '');

        $this->poll([$this->message()]);

        $this->assertSame(0, Task::query()->count());
    }
}
