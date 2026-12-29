<?php

namespace App\Services\Mail\Inbound;

use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;
use Webklex\PHPIMAP\Client;
use Webklex\PHPIMAP\ClientManager;
use Webklex\PHPIMAP\Folder;
use Webklex\PHPIMAP\IMAP;
use Webklex\PHPIMAP\Message;

/**
 * IMAP implementation of {@see InboundMailSource} using webklex/php-imap.
 *
 * Extracted from the ticketing module on 2026-08-01 so a second consumer can
 * poll its own mailbox without forking any of this. Everything that knew about
 * tickets moved behind two interfaces: {@see MailboxConnection} (credentials)
 * and {@see ImapStateStore} (poll bookkeeping).
 *
 * Targets Google Workspace with App Password authentication — documented as
 * the supported mode for v1. OAuth2 is out of scope.
 *
 * Failure posture: any connection or authentication error is caught inside
 * fetch() so the scheduler never crashes. Errors are persisted through the
 * state store so a settings page can surface them, and are rate-limited to one
 * log entry per cooldown window to avoid flooding.
 *
 * Memory posture: messages are fetched one UID at a time. webklex's batch
 * query pulls the full RFC822 body of every message in the batch into memory
 * at once and parses each eagerly, so a single large message inside a large
 * batch can exhaust `memory_limit`. That failure is a PHP fatal rather than a
 * Throwable — nothing here would run, not even `finally` — so the poller also
 * writes the in-flight breadcrumb before touching a message and quarantines
 * any UID that survives being marked in-flight across `maxMessageAttempts`
 * polls. Without that breadcrumb, one unparseable message halts inbound mail
 * forever.
 *
 * ⚠️ TWO COMMIT MODES, AND THE DEFAULT IS THE OLD ONE. See
 * {@see self::__construct()}'s `$commitOnAck` and {@see self::settle()}: by
 * default `fetch()` commits each UID the moment it has handed it over, which is
 * what ticketing and DonorCare have always done and what their state tables and
 * tests describe. A consumer that can retry a message opts into committing on
 * {@see ack()} instead.
 */
class ImapInboundSource implements InboundMailSource
{
    private ?Client $client = null;

    private ?Folder $folder = null;

    /**
     * The UIDs this poll offered, ascending. Commit-on-ack only.
     *
     * @var int[]
     */
    private array $offered = [];

    /**
     * The UIDs of this poll that are finished with — acked by the consumer, or
     * decided about inside {@see fetch()} without ever being yielded (oversize,
     * quarantined, unparseable). Commit-on-ack only.
     *
     * @var array<int, true>
     */
    private array $settled = [];

    /**
     * Which UID each yielded message came from, so {@see ack()} can name it.
     *
     * ⚠️ A `WeakMap`, NOT AN `spl_object_id()` ARRAY. Ids are recycled the
     * moment an object is freed, and this class exists to hold at most one
     * message alive at a time — so a consumer that drops each DTO as it goes
     * would let the next one inherit the previous one's id and ack the wrong
     * UID. A WeakMap keys on the object itself and forgets it when it dies,
     * which keeps the one-message-at-a-time memory posture intact.
     *
     * @var \WeakMap<InboundMessage, int>|null
     */
    private ?\WeakMap $ackUids = null;

    /**
     * @param MailboxConnection $connection
     * @param ImapStateStore $state
     * @param ImapLimits $limits
     * @param string $logPrefix Prefixes every log line, e.g. 'Ticketing IMAP'.
     * @param bool $commitOnAck Whether `last_uid` waits for {@see ack()}.
     *        DEFAULTS TO FALSE, WHICH IS THE BEHAVIOUR EVERY CONSUMER HAD
     *        BEFORE THIS PARAMETER EXISTED — see {@see settle()} for the model
     *        and for what a consumer must provide before turning it on.
     */
    public function __construct(
        private MailboxConnection $connection,
        private ImapStateStore $state,
        private ImapLimits $limits,
        private string $logPrefix = 'IMAP',
        private bool $commitOnAck = false,
    ) {
    }

    /**
     * Whether `last_uid` waits for {@see ack()} on this source.
     *
     * Exists so a test can pin the mode a consumer actually constructed rather
     * than infer it from behaviour it could get for another reason.
     *
     * @return bool
     */
    public function commitsOnAck(): bool
    {
        return $this->commitOnAck;
    }

    public function isConfigured(): bool
    {
        return $this->connection->isImapConfigured();
    }

    protected function connection(): MailboxConnection
    {
        return $this->connection;
    }

    protected function state(): ImapStateStore
    {
        return $this->state;
    }

    protected function mailboxKey(): string
    {
        return $this->connection->stateKey();
    }

    public function fetch(): iterable
    {
        if (!$this->isConfigured()) {
            return [];
        }

        try {
            // Refuses rather than invents when a consumer requires pre-seeded
            // state; ticketing creates the row here.
            $this->state->begin();
        } catch (Throwable $e) {
            Log::error($this->logPrefix . ': refusing to poll', [
                'mailbox' => $this->mailboxKey(),
                'error' => $e->getMessage(),
            ]);
            return [];
        }

        $cooldown = $this->limits->errorLogCooldownMinutes;
        $maxBytes = $this->limits->maxMessageBytes();

        // Per-poll bookkeeping for commit-on-ack. Reset here rather than in the
        // constructor: one source object may be polled more than once.
        $this->offered = [];
        $this->settled = [];
        $this->ackUids = $this->commitOnAck ? new \WeakMap() : null;

        try {
            // A UID still marked in-flight means the previous poll never came
            // back from it. Runs before we connect: the verdict is local.
            $this->recoverInFlightUid();

            $this->openMailbox();

            $uids = $this->pendingUids($this->state->lastUid());
            if ($uids === []) {
                $this->state->markPolled();
                return;
            }

            $this->offered = $uids;
            $quarantined = $this->state->quarantinedUids($uids);
            $sizes = $this->fetchSizes($uids);

            foreach ($uids as $uid) {
                // Already given up on. Step over it so `last_uid` still moves.
                if (isset($quarantined[$uid])) {
                    $this->settle($uid);
                    continue;
                }

                $size = (int) ($sizes[$uid] ?? 0);
                if ($maxBytes > 0 && $size > $maxBytes) {
                    $this->state->quarantine($uid, ImapStateStore::REASON_OVERSIZE, $size, 0);
                    Log::warning($this->logPrefix . ': quarantined an oversize message', [
                        'mailbox' => $this->mailboxKey(),
                        'uid' => $uid,
                        'size_bytes' => $size,
                        'limit_bytes' => $maxBytes,
                    ]);
                    $this->settle($uid);
                    continue;
                }

                // Everything from here to commitHandled() can take the whole
                // process down (parsing and attachment storage both allocate
                // several times the message size). Commit the breadcrumb
                // first — it is the only thing that outlives a fatal.
                $this->state->markInFlight($uid);

                try {
                    $dto = $this->fetchMessage($uid);
                } catch (Throwable $e) {
                    // Survivable: bad date header, UID deleted mid-poll. Skip
                    // it rather than quarantine — the process is still alive.
                    Log::warning($this->logPrefix . ': failed to parse one message', [
                        'mailbox' => $this->mailboxKey(),
                        'uid' => $uid,
                        'error' => $e->getMessage(),
                    ]);
                    $this->settle($uid);
                    continue;
                }

                if ($dto === null) {
                    $this->settle($uid);
                    continue;
                }

                if ($this->ackUids !== null) {
                    $this->ackUids[$dto] = $uid;
                }

                // Keyed by UID so a consumer can record WHICH message it was
                // when something goes wrong — the donor hub's skip-log is
                // useless for tracing a swallowed letter without it. Keys are
                // free for `foreach (… as $message)` consumers, which is every
                // ticketing call site, and the one iterator_to_array() on this
                // generator passes preserve_keys: false.
                yield $uid => $dto;

                // ⚠️ THE DEFAULT COMMITS HERE, WHICH IS THE OLD BEHAVIOUR AND
                // IS WHY A THROWING CONSUMER USED TO LOSE THE MESSAGE. In
                // commit-on-ack mode nothing happens until ack() names this
                // DTO; see settle().
                if (!$this->commitOnAck) {
                    $this->state->commitHandled($uid);
                }
            }

            $this->state->markPolled();
        } catch (Throwable $e) {
            $this->state->recordError($e, $cooldown, $this->logPrefix);
        } finally {
            $this->closeMailbox();
        }
    }

    /**
     * The consumer is finished with this message.
     *
     * DEFAULT MODE: a no-op, because fetch() advanced `last_uid` as the message
     * was handed over and the ordering state is already durable.
     *
     * COMMIT-ON-ACK MODE: this is what makes the UID durable. A message the
     * consumer never acks — because handling it threw — is offered again on the
     * next poll.
     *
     * @param InboundMessage $message
     * @return void
     */
    public function ack(InboundMessage $message): void
    {
        if ($this->ackUids === null || !isset($this->ackUids[$message])) {
            // Default mode, or a DTO from an earlier batch / already acked.
            return;
        }

        $uid = (int) $this->ackUids[$message];
        unset($this->ackUids[$message]);

        $this->settle($uid);
    }

    /**
     * Record that this UID is finished with, and move the watermark as far as
     * it honestly can.
     *
     * ⚠️ THE WATERMARK MODEL, WHICH IS THE WHOLE OF COMMIT-ON-ACK. There is one
     * number — `last_uid` — and {@see pendingUids()} offers everything above it.
     * There is nowhere to record a hole, so a hole must never be created:
     *
     *  - DEFAULT: `last_uid` becomes this UID the moment it is settled, in the
     *    ascending order `fetch()` walks. Monotonic by construction. Ticketing
     *    and DonorCare are here and this branch is byte-for-byte what they had.
     *  - COMMIT-ON-ACK: `last_uid` becomes the last CONTIGUOUSLY settled UID of
     *    this poll's offer. Settling UID 6 while 5 is still un-acked moves
     *    nothing; settling 5 afterwards moves it to 6 in one step.
     *
     * The consequence, and the contract a consumer accepts by opting in: the
     * next poll re-offers from the first un-acked UID, so a UID that was already
     * acked ABOVE a failed one IS handed over a second time. That is why this
     * mode is only for a consumer with its own idempotency ledger — for
     * {@see \App\Services\Mail\TasksInboundMailService} the second sighting
     * is one indexed read and a `skipped`.
     *
     * The second consequence: a message that fails for ever holds the head of
     * the batch for ever, since the watermark cannot pass it. The source will
     * not break that deadlock — its own in-flight counter only catches a PHP
     * FATAL, which kills the process before any consumer catch runs. A
     * catchable failure is the consumer's to cap, which is what
     * `TasksInboundMailService`'s attempt counter does.
     *
     * `commitHandled()` also clears the in-flight breadcrumb, which is wanted on
     * every settle whether or not the watermark could move: this UID is no
     * longer the one we are in the middle of.
     *
     * @param int $uid
     * @return void
     */
    private function settle(int $uid): void
    {
        if (!$this->commitOnAck) {
            $this->state->commitHandled($uid);

            return;
        }

        $this->settled[$uid] = true;

        $watermark = $this->state->lastUid();

        foreach ($this->offered as $candidate) {
            if (!isset($this->settled[$candidate])) {
                break;
            }

            $watermark = max($watermark, $candidate);
        }

        $this->state->commitHandled($watermark);
    }

    /**
     * New UIDs to consider this poll, oldest first and capped to the batch
     * size. Quarantined UIDs stay in the list so `last_uid` can step past
     * them; they are never fetched.
     *
     * ⚠️ IN COMMIT-ON-ACK MODE THIS RE-OFFERS. `last_uid` is the last
     * contiguously acked UID (see {@see settle()}), so a poll whose second
     * message threw starts the next batch at that message and hands over
     * everything above it again — including UIDs the consumer already acked.
     * The consumer's ledger is what makes that free.
     *
     * @return int[]
     */
    private function pendingUids(int $lastUid): array
    {
        $uids = $this->searchUids($lastUid + 1);

        // "UID n:*" is a range, not a ">" — an IMAP server may still hand
        // back the highest existing UID when it is below n. Filter for real.
        $uids = array_values(array_filter($uids, fn (int $uid) => $uid > $lastUid));
        sort($uids);

        $batchSize = max(1, $this->limits->batchSize);

        return array_slice($uids, 0, $batchSize);
    }

    /**
     * The previous poll died between markInFlight() and commitHandled().
     * Retry a few times — an unrelated restart shouldn't discard real mail —
     * then quarantine the UID and move past it.
     *
     * ⚠️ THIS COUNTS FATALS, NOT FAILURES. The breadcrumb is only ever left
     * behind by something that killed the process outright, because every
     * survivable path in `fetch()` settles the UID before returning. A consumer
     * whose handler merely threw is a different problem with a different fix —
     * see {@see settle()}.
     *
     * ⚠️ IN COMMIT-ON-ACK MODE IT MUST NOT JUMP THE WATERMARK. The in-flight UID
     * is the highest one this poller touched, and in that mode a LOWER one may
     * still be waiting for its retry — committing past it would be the hole the
     * whole model exists to avoid. So the UID is quarantined and the breadcrumb
     * cleared, and `last_uid` steps over it in the ordinary way on the next
     * batch, where {@see fetch()}'s quarantine branch settles it in sequence.
     */
    private function recoverInFlightUid(): void
    {
        $uid = $this->state->inFlightUid();
        if ($uid === null) {
            return;
        }

        $attempts = $this->state->inFlightAttempts();
        $limit = max(1, $this->limits->maxMessageAttempts);
        if ($attempts < $limit) {
            return;
        }

        $this->state->quarantine($uid, ImapStateStore::REASON_FATAL, null, $attempts);
        Log::error($this->logPrefix . ': quarantined a message that repeatedly killed the poller', [
            'mailbox' => $this->mailboxKey(),
            'uid' => $uid,
            'attempts' => $attempts,
        ]);

        // Re-committing the current watermark is how the breadcrumb is cleared
        // without moving anything; see the header.
        $this->state->commitHandled($this->commitOnAck ? $this->state->lastUid() : $uid);
    }

    // -----------------------------------------------------------------
    // IMAP boundary. Kept to four thin calls so the orchestration above
    // can be driven by a test double — see FakeImapInboundSource.
    // -----------------------------------------------------------------

    protected function openMailbox(): void
    {
        $manager = new ClientManager();
        $client = $manager->make([
            'host' => $this->connection->imapHost(),
            'port' => $this->connection->imapPort(),
            'encryption' => $this->connection->imapEncryption(),
            'validate_cert' => true,
            'username' => $this->connection->imapUsername(),
            'password' => $this->connection->imapPassword(),
            'protocol' => 'imap',
            'authentication' => null,
            'timeout' => 30,
        ]);
        $client->connect();
        $this->client = $client;

        $path = $this->connection->imapFolder();
        $folder = $client->getFolderByPath($path);
        if (!$folder) {
            throw new RuntimeException('IMAP mailbox folder not found: ' . $path);
        }
        $client->openFolder($folder->path);
        $this->folder = $folder;
    }

    protected function closeMailbox(): void
    {
        $this->folder = null;
        if ($this->client === null) {
            return;
        }
        try {
            $this->client->disconnect();
        } catch (Throwable) {
            // Swallow disconnect errors — nothing meaningful to do.
        }
        $this->client = null;
    }

    /**
     * UIDs at or above $startUid. Cheap: SEARCH returns identifiers only.
     *
     * @return int[]
     */
    protected function searchUids(int $startUid): array
    {
        $uids = $this->client->getConnection()
            ->search(['UID ' . $startUid . ':*'], IMAP::ST_UID)
            ->validatedData();

        return array_map('intval', array_values($uids));
    }

    /**
     * RFC822 size of each UID, so an oversize message can be rejected before
     * a single byte of it is pulled into memory.
     *
     * @param  int[] $uids
     * @return array<int,int> uid => bytes
     */
    protected function fetchSizes(array $uids): array
    {
        if ($uids === []) {
            return [];
        }

        $sizes = $this->client->getConnection()->sizes($uids, IMAP::ST_UID)->validatedData();

        $out = [];
        foreach ($sizes as $uid => $size) {
            $out[(int) $uid] = (int) $size;
        }

        return $out;
    }

    /**
     * Fetch and map exactly one message. Nothing else may hold a reference to
     * the webklex Message: it carries the raw body and every decoded part, so
     * keeping one alive per batch is what exhausted memory in the first place.
     */
    protected function fetchMessage(int $uid): ?InboundMessage
    {
        $message = $this->folder->query()->getMessageByUid($uid);
        if (!$message) {
            return null;
        }

        $dto = $this->toDto($message);
        unset($message);

        return $dto;
    }

    /**
     * Map a webklex Message to a source-agnostic {@see InboundMessage} DTO.
     */
    private function toDto(Message $message): InboundMessage
    {
        $headers = $this->extractHeaders($message);

        $fromArray = $message->getFrom();
        $from = is_array($fromArray) && !empty($fromArray) ? $fromArray[0] : null;
        $fromEmail = $from?->mail ? trim((string) $from->mail) : '';
        $fromName = $from?->personal ? $this->decodeMimeWords((string) $from->personal) : null;
        if ($fromName !== null && trim($fromName) === '') {
            $fromName = null;
        }

        // Webklex occasionally fails to split a malformed/encoded From header
        // and leaves `mail` empty, or fills `mail` but leaves `personal` empty
        // even when the header carries a display name. Re-parse the raw From
        // (then Reply-To / Sender) headers ourselves to recover both pieces.
        if ($fromEmail === '' && $fromName && filter_var($fromName, FILTER_VALIDATE_EMAIL)) {
            $fromEmail = $fromName;
            $fromName = null;
        }
        if ($fromEmail === '' || $fromName === null) {
            foreach (['from', 'reply-to', 'sender'] as $headerName) {
                $parsed = $this->parseFirstAddressFromHeader($headers[$headerName] ?? null);
                if ($parsed === null) {
                    continue;
                }
                if ($fromEmail === '' && $parsed['email'] !== null) {
                    $fromEmail = $parsed['email'];
                }
                if ($fromName === null && $parsed['name'] !== null) {
                    $fromName = $parsed['name'];
                }
                if ($fromEmail !== '' && $fromName !== null) {
                    break;
                }
            }
        }
        if ($fromEmail === '') {
            $fromEmail = 'unknown@unknown.invalid';
        }

        $to = [];
        foreach (['getTo', 'getCc'] as $method) {
            $collection = $message->{$method}();
            if (is_array($collection)) {
                foreach ($collection as $addr) {
                    if (!empty($addr->mail)) {
                        $to[] = strtolower((string) $addr->mail);
                    }
                }
            }
        }

        $subject = (string) $message->getSubject();
        $messageId = $this->cleanHeaderId($headers['message-id'] ?? null);
        $inReplyTo = $this->cleanHeaderId($headers['in-reply-to'] ?? null);
        $references = [];
        if (!empty($headers['references'])) {
            // ⚠️ MAY BE AN ARRAY. A message carrying two References headers —
            // legal, and what some list servers emit — makes this value an
            // array, and `(string) $array` is an ErrorException, not a
            // TypeError. The poller's per-message catch swallows it, logs a
            // warning and COMMITS THE UID: the letter is dropped with no skip
            // row and no retry. cleanHeaderId() has guarded against exactly
            // this since it was written; this call site never did.
            $raw = $headers['references'];
            $raw = is_array($raw) ? implode(' ', array_map('strval', $raw)) : (string) $raw;

            foreach (preg_split('/[\s]+/', $raw) ?: [] as $ref) {
                $clean = trim($ref, '<> \t\r\n');
                if ($clean !== '') {
                    $references[] = $clean;
                }
            }
        }

        $textBodies = $message->getTextBodies();
        $htmlBodies = $message->getHTMLBodies();
        $bodyText = is_array($textBodies) && !empty($textBodies)
            ? (string) $textBodies[0]
            : ((string) $message->getTextBody() ?: null);
        $bodyHtml = is_array($htmlBodies) && !empty($htmlBodies)
            ? (string) $htmlBodies[0]
            : ((string) $message->getHTMLBody() ?: null);

        $attachments = [];
        foreach ($message->getAttachments() as $attachment) {
            try {
                $attachments[] = new InboundAttachment(
                    originalName: (string) ($attachment->getName() ?? 'attachment'),
                    contents: (string) $attachment->getContent(),
                    mimeType: (string) ($attachment->getMimeType() ?? null) ?: null
                );
            } catch (Throwable $e) {
                Log::warning($this->logPrefix . ': failed to read attachment', [
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return new InboundMessage(
            headers: $headers,
            fromEmail: $fromEmail,
            fromName: $fromName,
            toAddresses: $to,
            subject: $subject,
            messageId: $messageId,
            inReplyTo: $inReplyTo,
            references: $references,
            bodyText: $bodyText,
            bodyHtml: $bodyHtml,
            attachments: $attachments,
            // Deliberately no sourceHandle: it would keep the webklex Message
            // — raw body plus every decoded part — alive for as long as the
            // DTO. Nothing reads it, and ack() no longer needs it.
        );
    }

    /**
     * Flatten webklex's Header object into a map keyed by lower-cased RFC
     * header names. See {@see self::normaliseHeaderAttributes()} for why the
     * re-keying is not cosmetic.
     *
     * @return array<string,string|array<string>>
     */
    private function extractHeaders(Message $message): array
    {
        return self::headerMap($message->getHeader());
    }

    /**
     * Headers whose SEPARATE INSTANCES carry meaning, and which therefore have
     * to be read from the raw block rather than from webklex.
     *
     * Only Authentication-Results so far, and it earns its place: RFC 8601 §5
     * says to ignore every instance you did not add yourself, which is only
     * possible if you can still tell them apart.
     */
    private const RAW_INSTANCE_HEADERS = ['authentication-results'];

    /**
     * The finished header map for one message.
     *
     * Two passes, because neither alone is correct: webklex's parsed attributes
     * for everything (it MIME-decodes and unwraps, which we want), then the raw
     * block for the handful of headers where webklex's parsing destroys the
     * thing we need.
     *
     * @param  object|null $header webklex Header, or null when absent.
     * @return array<string,string|array<string>>
     */
    public static function headerMap(?object $header): array
    {
        if (!$header) {
            return [];
        }

        $map = self::normaliseHeaderAttributes(
            method_exists($header, 'getAttributes') ? $header->getAttributes() : []
        );

        $raw = property_exists($header, 'raw') ? (string) $header->raw : '';

        if ($raw === '') {
            return $map;
        }

        foreach (self::RAW_INSTANCE_HEADERS as $name) {
            $instances = self::rawHeaderInstances($raw, $name);

            if ($instances !== []) {
                $map[$name] = count($instances) === 1 ? $instances[0] : $instances;
            }
        }

        return $map;
    }

    /**
     * Every instance of one header, in the order the message carries them,
     * read from the raw header block with RFC 5322 unfolding.
     *
     * ⚠️ THIS EXISTS BECAUSE webklex CANNOT BE ASKED THE QUESTION.
     *
     * A previous fix tried to keep repeated headers apart by reading
     * `Attribute::all()` instead of `toString()`, on the belief that only
     * toString() joined them. It does not hold: webklex CONCATENATES repeated
     * headers during parse(), long before either accessor runs. Given
     *
     *     Authentication-Results: mx.example.org; dmarc=fail header.from=evil.example
     *     Authentication-Results: forged.example; dmarc=pass header.from=evil.example
     *
     * `all()` returns ONE string with both in it, and a verdict reader looking
     * for `dmarc=pass` finds the sender's own claim and calls it verified. The
     * attacker needs nothing but the ability to add a header to a message they
     * are already sending. That was live, and the code carried a comment
     * asserting the opposite.
     *
     * Order is the whole point: an MTA PREPENDS its Authentication-Results, so
     * instance 0 is the receiving server's own verdict and everything below it
     * arrived with the message.
     *
     * @return array<int,string>
     */
    public static function rawHeaderInstances(string $raw, string $name): array
    {
        $needle = strtolower(trim($name));
        $lines = preg_split('/\r\n|\n|\r/', $raw) ?: [];

        $instances = [];
        $collecting = false;

        foreach ($lines as $line) {
            // A blank line ends the header block; anything after it is body.
            if (trim($line) === '') {
                break;
            }

            // Continuation of the previous field: leading whitespace, unfolded
            // into a single space per RFC 5322 §2.2.3.
            if ($line !== '' && ($line[0] === ' ' || $line[0] === "\t")) {
                if ($collecting) {
                    $instances[count($instances) - 1] .= ' ' . trim($line);
                }
                continue;
            }

            $colon = strpos($line, ':');
            if ($colon === false) {
                $collecting = false;
                continue;
            }

            if (strtolower(trim(substr($line, 0, $colon))) === $needle) {
                $instances[] = trim(substr($line, $colon + 1));
                $collecting = true;
            } else {
                $collecting = false;
            }
        }

        return $instances;
    }

    /**
     * Re-key webklex's attribute map to the RFC spelling of each header name.
     *
     * ⚠️ THIS REKEYING IS LORE, NOT TIDINESS. webklex normalises header names
     * by replacing '-' with '_' — Header::set() does it for everything, and
     * Header::parse() does it by hand for `message_id` and `in_reply_to`. Every
     * lookup in this codebase spells them the way the RFC does
     * (`$headers['message-id']`, `header('Authentication-Results')`), so
     * without this line all three resolve to null on every message.
     *
     * That was live for months: 109 of 109 inbound ticket_messages on 4l1 have
     * a NULL message_id_header AND a NULL in_reply_to_header, which silently
     * disabled the In-Reply-To and References steps of InboundMessageMatcher
     * and left every sender's Authentication-Results verdict unknown.
     *
     * Underscores are unrecoverable either way: webklex has already collapsed
     * `X-Spam_Score` and `X-Spam-Score` to the same key by the time we see it,
     * so translating back to hyphens loses nothing that still existed.
     *
     * Public and static purely so a test can drive it from a real Header —
     * every test that predated this bug built the map by hand with hyphenated
     * keys and so asserted our own spelling against itself.
     *
     * @param  iterable<string, mixed> $attributes
     * @return array<string, string|array<string>>
     */
    public static function normaliseHeaderAttributes(iterable $attributes): array
    {
        $out = [];

        foreach ($attributes as $name => $attribute) {
            $key = str_replace('_', '-', strtolower((string) $name));
            if (is_object($attribute) && method_exists($attribute, 'all')) {
                // ⚠️ Repeated headers are kept SEPARATE. webklex's toString()
                // joins them with ", ", which silently merges a header the
                // sender supplied with the one our own MTA added — and for
                // Authentication-Results that turns a forged `dkim=pass` into
                // part of the receiving server's verdict. `header()` returns
                // the first entry, which for headers an MTA prepends is ours.
                $values = array_values(array_map('strval', $attribute->all()));
                $out[$key] = count($values) === 1 ? $values[0] : $values;
            } elseif (is_object($attribute) && method_exists($attribute, 'toString')) {
                $out[$key] = $attribute->toString();
            } elseif (is_object($attribute) && method_exists($attribute, 'get')) {
                $value = $attribute->get();
                $out[$key] = is_scalar($value) ? (string) $value : (array) $value;
            } elseif (is_scalar($attribute)) {
                $out[$key] = (string) $attribute;
            }
        }
        return $out;
    }

    /**
     * Pull the first RFC 5322 address out of a raw header value
     * ("Name <a@b>" or "a@b, c@d"). Returns the email and the display
     * name (MIME-decoded, quotes stripped) when present, or null if no
     * valid email parses.
     *
     * @return array{email: ?string, name: ?string}|null
     */
    private function parseFirstAddressFromHeader(mixed $value): ?array
    {
        if (is_array($value)) {
            $value = $value[0] ?? null;
        }
        if ($value === null) {
            return null;
        }
        $str = trim((string) $value);
        if ($str === '') {
            return null;
        }
        $first = trim(strtok($str, ',') ?: $str);
        $name = null;
        if (preg_match('/^(.*?)<([^>]+)>\s*$/', $first, $m)) {
            $email = trim($m[2]);
            $rawName = trim($m[1]);
            $rawName = trim($rawName, "\"' \t");
            if ($rawName !== '') {
                $name = $this->decodeMimeWords($rawName);
                if (trim((string) $name) === '') {
                    $name = null;
                }
            }
        } else {
            $email = $first;
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return null;
        }
        return ['email' => strtolower($email), 'name' => $name];
    }

    /**
     * Decode RFC 2047 encoded-words (e.g. =?UTF-8?Q?Tiziana_Borello?=) to
     * UTF-8. Falls back to the input unchanged when iconv isn't available
     * or the value isn't encoded.
     */
    private function decodeMimeWords(string $value): string
    {
        if ($value === '' || !str_contains($value, '=?')) {
            return $value;
        }
        if (function_exists('iconv_mime_decode')) {
            $decoded = @iconv_mime_decode($value, ICONV_MIME_DECODE_CONTINUE_ON_ERROR, 'UTF-8');
            if (is_string($decoded) && $decoded !== '') {
                return $decoded;
            }
        }
        if (function_exists('mb_decode_mimeheader')) {
            $decoded = @mb_decode_mimeheader($value);
            if (is_string($decoded) && $decoded !== '') {
                return $decoded;
            }
        }
        return $value;
    }

    private function cleanHeaderId(mixed $value): ?string
    {
        if (is_array($value)) {
            $value = $value[0] ?? null;
        }
        if ($value === null) {
            return null;
        }
        $str = trim((string) $value, "<> \t\r\n");
        return $str !== '' ? $str : null;
    }
}
