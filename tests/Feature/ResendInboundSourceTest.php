<?php

namespace Tests\Feature;

use App\Services\Mail\Inbound\InboundMessage;
use App\Services\Mail\Inbound\ImapLimits;
use App\Services\Mail\Inbound\ResendInboundApi;
use App\Services\Mail\Inbound\ResendInboundSource;
use App\Services\Mail\TasksResendStateStore;
use App\Support\SystemSettings;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Reading the tasks mailbox out of Resend's receiving API.
 *
 * ⚠️ THE CURSOR IS THE WHOLE RISK. Everything else here is JSON mapping, which
 * fails loudly; a watermark that moves too early loses mail silently, and one
 * that never moves turns every message into a task once a minute for ever.
 *
 * @package Tests\Feature
 */
class ResendInboundSourceTest extends TestCase
{
    private const LIST = ResendInboundApi::BASE . '/emails/receiving';

    /**
     * ⚠️ THE SETTINGS CACHE IS STATIC AND SURVIVES A TRUNCATE. `SystemSettings`
     * memoises every read in a static array, so a watermark written by the test
     * before this one is still answered after its row has gone — which reads as
     * this source dropping mail rather than as the cache doing its job. Four
     * other files in this suite clear it for the same reason.
     */
    protected function setUp(): void
    {
        parent::setUp();

        SystemSettings::clearCache();
    }

    /**
     * @param array<int, array<string, mixed>> $listed
     * @param array<string, array<string, mixed>> $retrieved
     * @return void
     */
    private function fakeResend(array $listed, array $retrieved = [], array $attachments = []): void
    {
        $stubs = [
            self::LIST . '?*' => Http::response(['object' => 'list', 'has_more' => false, 'data' => $listed]),
            self::LIST => Http::response(['object' => 'list', 'has_more' => false, 'data' => $listed]),
        ];

        foreach ($retrieved as $id => $body) {
            $stubs[self::LIST . '/' . $id] = Http::response($body);
        }

        foreach ($attachments as $path => $body) {
            $stubs[self::LIST . '/' . $path] = Http::response($body);
        }

        Http::fake($stubs);
    }

    /**
     * @return ResendInboundSource
     */
    private function source(): ResendInboundSource
    {
        return new ResendInboundSource(
            new ResendInboundApi('re_test_key'),
            new TasksResendStateStore(),
            new ImapLimits(batchSize: 25, maxMessageMb: 1),
            'Tasks Resend (test)',
        );
    }

    /**
     * @param array<string, mixed> $overrides
     * @return array<string, mixed>
     */
    private function received(string $id, string $createdAt, array $overrides = []): array
    {
        return array_merge([
            'id' => $id,
            'created_at' => $createdAt,
            'from' => 'Ada Lovelace <ada@example.test>',
            'to' => ['tasks+abc123@piju.app'],
            'subject' => 'Please do the thing',
            'message_id' => '<' . $id . '@example.test>',
            'attachments' => [],
        ], $overrides);
    }

    // ------------------------------------------------------------- mapping

    public function test_a_received_email_becomes_the_shape_every_consumer_reads(): void
    {
        $this->fakeResend(
            [$this->received('em_1', '2026-09-02T10:00:00Z')],
            ['em_1' => $this->received('em_1', '2026-09-02T10:00:00Z', [
                'text' => 'the body',
                'html' => '<p>the body</p>',
                'received_for' => 'tasks+abc123@piju.app',
                'headers' => ['Message-ID' => '<em_1@example.test>', 'Auto-Submitted' => 'no'],
            ])]
        );

        $messages = iterator_to_array($this->source()->fetch());

        $this->assertCount(1, $messages);

        $message = $messages[0];
        $this->assertInstanceOf(InboundMessage::class, $message);
        $this->assertSame('ada@example.test', $message->fromEmail);
        $this->assertSame('Ada Lovelace', $message->fromName);
        $this->assertSame('Please do the thing', $message->subject);
        $this->assertSame('the body', $message->bodyText);
        $this->assertSame('<p>the body</p>', $message->bodyHtml);
        // ⚠️ LOWER-CASED, because that is what header() and the loop guards
        // look up. Resend sends them as they arrived.
        $this->assertSame('no', $message->header('auto-submitted'));
        // The address it was RECEIVED FOR leads, which is what the token
        // matcher is trying to recover — it survives a forward, a bcc, a list.
        $this->assertSame('tasks+abc123@piju.app', $message->toAddresses[0]);
        $this->assertSame('abc123', $message->extractPlusAddressToken('tasks', 'piju.app'));
    }

    // -------------------------------------------------------------- cursor

    public function test_nothing_is_offered_twice_once_it_is_acked(): void
    {
        $this->fakeResend(
            [$this->received('em_1', '2026-09-02T10:00:00Z')],
            ['em_1' => $this->received('em_1', '2026-09-02T10:00:00Z', ['text' => 'one'])]
        );

        $source = $this->source();
        $first = iterator_to_array($source->fetch());
        $this->assertCount(1, $first);

        $source->ack($first[0]);

        // The same page, a minute later.
        $this->assertSame([], iterator_to_array($this->source()->fetch()));
    }

    /**
     * ⚠️ THE ACK IS THE RETRY. `processPending()` withholds it when handling
     * threw, and a message that was fetched but not acked has to come back —
     * otherwise a deadlock inside the create transaction loses the mail.
     */
    public function test_a_message_that_was_never_acked_comes_back(): void
    {
        $this->fakeResend(
            [$this->received('em_1', '2026-09-02T10:00:00Z')],
            ['em_1' => $this->received('em_1', '2026-09-02T10:00:00Z', ['text' => 'one'])]
        );

        $this->assertCount(1, iterator_to_array($this->source()->fetch()));
        $this->assertCount(1, iterator_to_array($this->source()->fetch()));
    }

    public function test_older_mail_than_the_watermark_is_left_alone(): void
    {
        SystemSettings::set(TasksResendStateStore::KEY_WATERMARK, '2026-09-02T12:00:00+00:00');

        $this->fakeResend(
            [
                $this->received('em_old', '2026-09-02T10:00:00Z'),
                $this->received('em_new', '2026-09-02T13:00:00Z'),
            ],
            [
                'em_old' => $this->received('em_old', '2026-09-02T10:00:00Z', ['text' => 'old']),
                'em_new' => $this->received('em_new', '2026-09-02T13:00:00Z', ['text' => 'new']),
            ]
        );

        $messages = iterator_to_array($this->source()->fetch());

        $this->assertCount(1, $messages);
        $this->assertSame('new', $messages[0]->bodyText);
    }

    /** Two mails a minute apart become two tasks in the order they arrived. */
    public function test_messages_are_handed_over_oldest_first(): void
    {
        $this->fakeResend(
            [
                $this->received('em_2', '2026-09-02T10:05:00Z'),
                $this->received('em_1', '2026-09-02T10:00:00Z'),
            ],
            [
                'em_1' => $this->received('em_1', '2026-09-02T10:00:00Z', ['text' => 'first']),
                'em_2' => $this->received('em_2', '2026-09-02T10:05:00Z', ['text' => 'second']),
            ]
        );

        $messages = iterator_to_array($this->source()->fetch());

        $this->assertSame(['first', 'second'], array_map(static fn ($m) => $m->bodyText, $messages));
    }

    /**
     * ⚠️ THE RING, NOT THE STAMP. Two messages sharing a second would otherwise
     * cost one of them: the watermark is `>` so the second looks handled.
     */
    public function test_a_second_message_in_the_same_second_is_not_lost(): void
    {
        $this->fakeResend(
            [
                $this->received('em_a', '2026-09-02T10:00:00Z'),
                $this->received('em_b', '2026-09-02T10:00:00Z'),
            ],
            [
                'em_a' => $this->received('em_a', '2026-09-02T10:00:00Z', ['text' => 'a']),
                'em_b' => $this->received('em_b', '2026-09-02T10:00:00Z', ['text' => 'b']),
            ]
        );

        $source = $this->source();
        $first = iterator_to_array($source->fetch());
        $this->assertCount(2, $first);

        // Only the first is acked — the watermark now equals the second's stamp.
        $source->ack($first[0]);

        $again = iterator_to_array($this->source()->fetch());

        $this->assertCount(1, $again, 'The message sharing that second was swallowed by the watermark.');
        $this->assertSame('b', $again[0]->bodyText);
    }

    // ---------------------------------------------------------- attachments

    /**
     * ⚠️ SIZES COME FROM METADATA, so an oversize attachment is never
     * downloaded — the one thing this transport does that IMAP cannot.
     */
    public function test_an_oversize_attachment_is_never_fetched(): void
    {
        $listed = $this->received('em_1', '2026-09-02T10:00:00Z', [
            'attachments' => [[
                'id' => 'att_1',
                'filename' => 'huge.pdf',
                'content_type' => 'application/pdf',
                'size' => 5 * 1024 * 1024,
            ]],
        ]);

        $this->fakeResend([$listed], ['em_1' => array_merge($listed, ['text' => 'body'])]);

        $messages = iterator_to_array($this->source()->fetch());

        $this->assertSame([], $messages[0]->attachments);
        Http::assertNotSent(static fn ($request): bool => str_contains($request->url(), '/attachments/'));
    }

    public function test_an_attachment_within_the_limit_is_carried(): void
    {
        $listed = $this->received('em_1', '2026-09-02T10:00:00Z', [
            'attachments' => [[
                'id' => 'att_1',
                'filename' => 'note.txt',
                'content_type' => 'text/plain',
                'size' => 11,
            ]],
        ]);

        $this->fakeResend(
            [$listed],
            ['em_1' => array_merge($listed, ['text' => 'body'])],
            ['em_1/attachments/att_1' => ['content' => base64_encode('hello there')]]
        );

        $messages = iterator_to_array($this->source()->fetch());

        $this->assertCount(1, $messages[0]->attachments);
        $this->assertSame('note.txt', $messages[0]->attachments[0]->originalName);
        $this->assertSame('hello there', $messages[0]->attachments[0]->contents);
    }

    // -------------------------------------------------------------- failure

    /**
     * ⚠️ A REFUSAL IS RECORDED, NOT THROWN. This runs every minute from the
     * scheduler: an API that is down must leave a sentence on the mailbox
     * screen, not a failed command per minute.
     */
    public function test_an_api_refusal_is_recorded_rather_than_thrown(): void
    {
        Http::fake([self::LIST . '*' => Http::response(['message' => 'Invalid API key'], 401)]);

        $this->assertSame([], iterator_to_array($this->source()->fetch()));

        $this->assertStringContainsString(
            'Invalid API key',
            (string) SystemSettings::get(\App\Services\Mail\TasksMailPollHealth::KEY_LAST_ERROR, '')
        );
    }

    /** One message Resend will not hand over must not stop the ones behind it. */
    public function test_one_unreadable_message_does_not_stop_the_batch(): void
    {
        Http::fake([
            self::LIST . '/em_1' => Http::response(['message' => 'gone'], 404),
            self::LIST . '/em_2' => Http::response($this->received('em_2', '2026-09-02T10:05:00Z', ['text' => 'second'])),
            self::LIST . '*' => Http::response(['data' => [
                $this->received('em_1', '2026-09-02T10:00:00Z'),
                $this->received('em_2', '2026-09-02T10:05:00Z'),
            ]]),
        ]);

        $messages = iterator_to_array($this->source()->fetch());

        $this->assertCount(1, $messages);
        $this->assertSame('second', $messages[0]->bodyText);
    }
}
