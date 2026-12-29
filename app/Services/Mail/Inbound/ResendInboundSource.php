<?php

namespace App\Services\Mail\Inbound;

use App\Services\Mail\TasksResendStateStore;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;
use WeakMap;

/**
 * Resend's receiving API as an {@see InboundMailSource}.
 *
 * ⚠️ A POLLER RATHER THAN A WEBHOOK, AND THAT IS THE WHOLE DESIGN DECISION.
 * Resend's `email.received` webhook carries metadata only — no body, no
 * headers, no attachment bytes — so a webhook would have to turn round and call
 * this API anyway. Polling it directly buys three things a webhook would have
 * cost: no public endpoint on the sign-in host, no signature scheme to get
 * wrong, and — the one that matters most here — mail is still parsed in the
 * SUBPROCESS the scheduler starts rather than in a web request. See
 * {@see \App\Console\Commands\PollTaskInboundMail}'s header: a parser that
 * exhausts memory is a PHP fatal, not a Throwable, and ticketing lost eight
 * hours of inbound mail to one in a shared process.
 *
 * ⚠️ AND RESEND HAS ALREADY PARSED THE MIME. `webklex/php-imap` — the part that
 * can fatal — is not in this path at all: what arrives is JSON with the
 * headers and both bodies in it. The memory posture is inherited rather than
 * earned, and the subprocess stays anyway because the cost of keeping it is a
 * line in the scheduler.
 *
 * ⚠️ WHAT IS NEW IS DECIDED HERE, NOT BY THE API. `after`/`before` name a page
 * and exclude the id given; nothing documents the order as one to hang inbound
 * mail on. So this reads the newest page and keeps what is newer than the
 * watermark and not already in the ring — see {@see TasksResendStateStore}.
 *
 * @package App\Services\Mail\Inbound
 */
class ResendInboundSource implements InboundMailSource
{
    /**
     * Which received email each yielded message came from, so ack() can name it.
     *
     * ⚠️ A `WeakMap` FOR THE REASON {@see ImapInboundSource} GIVES: object ids
     * are recycled the moment an object is freed, so a consumer that drops each
     * DTO as it goes would let the next one inherit the previous one's id and
     * ack the wrong message.
     *
     * @var WeakMap<InboundMessage, array{id: string, created_at: string}>
     */
    private WeakMap $handles;

    /**
     * @param ResendInboundApi $api
     * @param TasksResendStateStore $state
     * @param ImapLimits $limits Shared with the IMAP source: batch size, the
     *        attachment ceiling and the error-log cooldown are the mailbox's
     *        limits rather than any one transport's.
     * @param string $logPrefix
     */
    public function __construct(
        private readonly ResendInboundApi $api,
        private readonly TasksResendStateStore $state,
        private readonly ImapLimits $limits = new ImapLimits(),
        private readonly string $logPrefix = 'tasks inbound (resend)',
    ) {
        $this->handles = new WeakMap();
    }

    public function isConfigured(): bool
    {
        return true;
    }

    /**
     * ⚠️ EVERY FAILURE IS SWALLOWED AND RECORDED, never thrown. This runs from
     * the scheduler every minute; an API that is down must leave a sentence on
     * the mailbox screen and a log line once an hour, not a non-zero exit and a
     * failure mail per minute.
     *
     * @return iterable<InboundMessage>
     */
    public function fetch(): iterable
    {
        try {
            $listed = $this->api->listReceived($this->limits->batchSize);
        } catch (Throwable $e) {
            $this->state->recordError($e, $this->limits->errorLogCooldownMinutes, $this->logPrefix);

            return;
        }

        $this->state->markPolled();

        foreach ($this->newest($listed) as $summary) {
            $id = (string) ($summary['id'] ?? '');
            $createdAt = (string) ($summary['created_at'] ?? '');

            if ($id === '') {
                continue;
            }

            try {
                $full = $this->api->retrieve($id);
            } catch (Throwable $e) {
                // ⚠️ ONE MESSAGE, NOT THE POLL. A single email Resend will not
                // hand over must not stop the ones behind it — and because the
                // watermark only moves on ack, this one is offered again next
                // minute rather than lost.
                $this->state->recordError($e, $this->limits->errorLogCooldownMinutes, $this->logPrefix);

                continue;
            }

            $message = $this->toMessage($id, $summary, $full);

            if ($message === null) {
                continue;
            }

            $this->handles[$message] = ['id' => $id, 'created_at' => $createdAt];

            yield $message;
        }
    }

    /**
     * ⚠️ THE WATERMARK MOVES HERE AND NOWHERE ELSE, which is what makes a
     * message survive a handler that threw. {@see \App\Services\Mail\TasksInboundMailService::processPending()}
     * withholds the ack on a failure, so the next poll offers it again.
     *
     * @param InboundMessage $message
     * @return void
     */
    public function ack(InboundMessage $message): void
    {
        $handle = $this->handles[$message] ?? null;

        if ($handle === null) {
            return;
        }

        try {
            $this->state->commitHandled($handle['id'], Carbon::parse($handle['created_at']));
        } catch (Throwable $e) {
            // A stamp Resend sent that Carbon will not read. Remember the id so
            // the ring still stops it coming back, and let the watermark wait.
            $this->state->commitHandled($handle['id'], Carbon::now());
        }
    }

    /**
     * The listed emails this poller has not finished with, oldest first.
     *
     * ⚠️ OLDEST FIRST, WHATEVER ORDER THE API ANSWERED IN. Two mails a minute
     * apart become two tasks, and the one that arrived first should be the one
     * created first — the ledger does not care, but a person reading their
     * backlog does.
     *
     * @param array<int, array<string, mixed>> $listed
     * @return array<int, array<string, mixed>>
     */
    private function newest(array $listed): array
    {
        $watermark = $this->state->watermark();
        $seen = $this->state->seen();

        $fresh = [];

        foreach ($listed as $summary) {
            $id = (string) ($summary['id'] ?? '');

            if ($id === '' || in_array($id, $seen, true)) {
                continue;
            }

            $createdAt = $this->stamp($summary['created_at'] ?? null);

            if ($createdAt === null) {
                // ⚠️ KEPT, NOT DROPPED. A message with no readable stamp is
                // still a message somebody forwarded; the ring stops it coming
                // back a second time, and the ledger stops it becoming a second
                // task if it does.
                $fresh[] = ['summary' => $summary, 'at' => Carbon::now()];

                continue;
            }

            // ⚠️ STRICTLY OLDER IS SKIPPED, EQUAL IS NOT, and that asymmetry is
            // the whole reason the ring exists. Two messages arriving in the
            // same second are one watermark: acking the first would put the
            // stamp on both, and `>` would then drop the second — fetched,
            // never handled, gone. So the stamp only excludes what is
            // definitely older and the ring excludes what is definitely done.
            // Anything that slips past both is caught downstream by the
            // ledger, which turns a second offer into a skip rather than a
            // second task.
            if ($watermark !== null && $createdAt->lessThan($watermark)) {
                continue;
            }

            $fresh[] = ['summary' => $summary, 'at' => $createdAt];
        }

        usort($fresh, static fn (array $a, array $b): int => $a['at']->getTimestamp() <=> $b['at']->getTimestamp());

        return array_map(static fn (array $row): array => $row['summary'], $fresh);
    }

    /**
     * Resend's JSON as the shape every consumer of this mailbox already reads.
     *
     * @param string $id
     * @param array<string, mixed> $summary
     * @param array<string, mixed> $full
     * @return InboundMessage|null
     */
    private function toMessage(string $id, array $summary, array $full): ?InboundMessage
    {
        $headers = $this->headers($full['headers'] ?? null);

        $from = (string) ($full['from'] ?? $summary['from'] ?? '');
        $fromEmail = $this->addressIn($from);

        if ($fromEmail === '') {
            Log::warning($this->logPrefix . ': a received email names no sender', ['id' => $id]);

            return null;
        }

        // ⚠️ `received_for` LEADS THE RECIPIENT LIST WHEN RESEND SENDS IT. It is
        // the address the mail was actually accepted FOR, which is exactly what
        // the token matcher is trying to recover from `To:` — and it survives
        // the cases `To:` does not: a forward, a bcc, a list.
        $to = [];

        foreach ([$full['received_for'] ?? null] as $receivedFor) {
            if (is_string($receivedFor) && $receivedFor !== '') {
                $to[] = $receivedFor;
            }
        }

        foreach ([['to', $full, $summary], ['cc', $full, $summary], ['bcc', $full, $summary]] as [$field, $a, $b]) {
            foreach ((array) ($a[$field] ?? $b[$field] ?? []) as $address) {
                if (is_string($address) && $address !== '') {
                    $to[] = $address;
                }
            }
        }

        return new InboundMessage(
            headers: $headers,
            fromEmail: $fromEmail,
            fromName: $this->nameIn($from),
            toAddresses: array_values(array_unique($to)),
            subject: (string) ($full['subject'] ?? $summary['subject'] ?? ''),
            messageId: $this->firstString($full['message_id'] ?? $summary['message_id'] ?? null),
            inReplyTo: $this->headerValue($headers, 'in-reply-to'),
            references: $this->references($headers),
            bodyText: $this->firstString($full['text'] ?? null),
            bodyHtml: $this->firstString($full['html'] ?? null),
            attachments: $this->attachments($id, $summary, $full),
        );
    }

    /**
     * ⚠️ SIZES ARE READ FROM METADATA, SO AN OVERSIZE ATTACHMENT IS NEVER
     * DOWNLOADED. The IMAP source can only find out by fetching; here the list
     * says so first, which is the one place this transport is strictly better.
     *
     * @param string $emailId
     * @param array<string, mixed> $summary
     * @param array<string, mixed> $full
     * @return array<int, InboundAttachment>
     */
    private function attachments(string $emailId, array $summary, array $full): array
    {
        $listed = $full['attachments'] ?? $summary['attachments'] ?? [];
        $out = [];

        if (!is_array($listed)) {
            return $out;
        }

        foreach ($listed as $attachment) {
            if (!is_array($attachment)) {
                continue;
            }

            $attachmentId = (string) ($attachment['id'] ?? '');
            $size = (int) ($attachment['size'] ?? 0);

            if ($attachmentId === '') {
                continue;
            }

            if ($size > $this->limits->maxMessageBytes()) {
                Log::warning($this->logPrefix . ': attachment past the size limit, left behind', [
                    'email' => $emailId,
                    'bytes' => $size,
                ]);

                continue;
            }

            try {
                $out[] = new InboundAttachment(
                    originalName: (string) ($attachment['filename'] ?? 'attachment'),
                    contents: $this->api->attachment($emailId, $attachmentId),
                    mimeType: $this->firstString($attachment['content_type'] ?? null),
                );
            } catch (Throwable $e) {
                // The mail is still worth a task without its attachment, which
                // is what the IMAP source decided about an unreadable part too.
                Log::warning($this->logPrefix . ': failed to read attachment', [
                    'email' => $emailId,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return $out;
    }

    /**
     * ⚠️ LOWER-CASED KEYS, because that is what {@see InboundMessage::header()}
     * looks up and what the loop guards compare. Resend sends them as they
     * arrived, and `Auto-Submitted` is not `auto-submitted` to an array.
     *
     * @param mixed $headers
     * @return array<string, string|array<string>>
     */
    private function headers(mixed $headers): array
    {
        if (!is_array($headers)) {
            return [];
        }

        $out = [];

        foreach ($headers as $name => $value) {
            if (!is_string($name)) {
                continue;
            }

            if (is_array($value)) {
                $out[mb_strtolower($name)] = array_values(array_map('strval', $value));

                continue;
            }

            if (is_scalar($value)) {
                $out[mb_strtolower($name)] = (string) $value;
            }
        }

        return $out;
    }

    /**
     * @param array<string, string|array<string>> $headers
     * @param string $name
     * @return string|null
     */
    private function headerValue(array $headers, string $name): ?string
    {
        $value = $headers[$name] ?? null;

        if (is_array($value)) {
            $value = $value[0] ?? null;
        }

        return is_string($value) && $value !== '' ? $value : null;
    }

    /**
     * @param array<string, string|array<string>> $headers
     * @return array<int, string>
     */
    private function references(array $headers): array
    {
        $raw = $this->headerValue($headers, 'references');

        if ($raw === null) {
            return [];
        }

        return array_values(array_filter(preg_split('/\s+/', trim($raw)) ?: []));
    }

    /**
     * `Ada Lovelace <ada@example.test>` is one string in this API's JSON.
     *
     * @param string $value
     * @return string
     */
    private function addressIn(string $value): string
    {
        if (preg_match('/<([^>]+)>/', $value, $match) === 1) {
            return trim($match[1]);
        }

        return trim($value);
    }

    /**
     * @param string $value
     * @return string|null
     */
    private function nameIn(string $value): ?string
    {
        if (preg_match('/^\s*"?([^"<]*)"?\s*</', $value, $match) !== 1) {
            return null;
        }

        $name = trim($match[1]);

        return $name === '' ? null : $name;
    }

    /**
     * @param mixed $value
     * @return string|null
     */
    private function firstString(mixed $value): ?string
    {
        if (is_array($value)) {
            $value = $value[0] ?? null;
        }

        return is_string($value) && $value !== '' ? $value : null;
    }

    /**
     * @param mixed $value
     * @return Carbon|null
     */
    private function stamp(mixed $value): ?Carbon
    {
        if (!is_string($value) || trim($value) === '') {
            return null;
        }

        try {
            return Carbon::parse($value);
        } catch (Throwable) {
            return null;
        }
    }
}
