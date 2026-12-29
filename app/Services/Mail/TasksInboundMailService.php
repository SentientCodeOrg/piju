<?php

namespace App\Services\Mail;

use App\Models\Task;
use App\Models\MailMessage;
use App\Services\Mail\Inbound\InboundLoopGuards;
use App\Services\Mail\Inbound\InboundMailSource;
use App\Services\Mail\Inbound\InboundMessage;
use App\Services\TaskAccessDenied;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * Forward a mail to your own secret address and it is in your backlog by the
 * next minute.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md, phase E1.
 * The shape is {@see \App\Services\Ticketing\InboundMailService}'s — a loop over
 * a source's pending messages, one try/catch per message so a bad one never
 * stops the batch — and the routing is the only part that is new.
 *
 * ⚠️ THE TOKEN ROUTES, THE SENDER NEVER DOES. This is the difference from every
 * other inbound pipeline in the codebase, and it is the whole security model:
 * ticketing matches a message to a thread by who sent it, which is fine for a
 * public helpdesk and would be catastrophic here, because "somebody who knows
 * your email can put work in your backlog" is a way to harass a colleague. The
 * sender is recorded as provenance and is trusted for nothing.
 *
 * ⚠️ IT NEVER REPLIES, BOUNCES OR ACKNOWLEDGES. There is no mailer in this file
 * and there must not be one. An auto-reply to an unmatched message confirms to
 * whoever sent it that the address is live, which is exactly the fact the secret
 * is protecting — and a reply to a matched one would be a loop waiting for a
 * vacation responder.
 *
 * ⚠️ THE LOOP GUARDS ARE REUSED, NOT REWRITTEN.
 * {@see \App\Services\Ticketing\InboundMailService::looksLikeAutoResponder()} is
 * public, but reaching it means constructing the ticketing service with six
 * dependencies and a `TicketingMailbox`. It does not need to be reached: the
 * logic was extracted to {@see InboundLoopGuards} in the 2026-08-01 refactor
 * precisely so a second consumer could bring its own patterns, ticketing's own
 * two methods are one-line delegations to it, and
 * {@see \App\Services\Donorcare\Comms\DonorInboundService} — the second
 * consumer — already does exactly what this line does. So the guards here ARE
 * ticketing's guards, configured from `tasks.loop_detection`.
 *
 * ⚠️ EVERY DECISION LEAVES A ROW, AND SO DOES EVERY FAILURE. Ticketing has no
 * skip ledger, and its own docblock records what that cost: a message its guards
 * ate left no row, no log line and nothing to search, so a helpdesk fed through
 * a forwarder went quiet with no symptom. {@see MailMessage} is this
 * product's answer, and it is the idempotency key as well — one table doing both
 * jobs, because "have I decided about this message" and "what did I decide" are
 * the same row. A message whose handling THREW gets a provisional row of the
 * same shape ({@see MailMessage::REASON_ERROR}), which is what turns "we
 * will try again" from a hope into a fact somebody can read.
 *
 * ⚠️ AND THE RETRY IS REAL, WHICH IT WAS NOT. This service is built on a source
 * put into COMMIT-ON-ACK mode — see {@see processPending()} and
 * {@see \App\Console\Commands\PollTaskInboundMail}. Without that the source
 * advances its watermark the instant it hands a message over, and a deadlock
 * inside {@see createFor()} produced no task, no ledger row and no UID left to
 * come back to: the letter was gone, and four places in this codebase said the
 * opposite.
 *
 * ⚠️ TOKENS ARE NEVER LOGGED WHOLE — {@see TaskMailTokenService::fingerprint()}
 * on every line that mentions one. Neither is a subject or a body: a log line
 * here would otherwise carry the contents of somebody's private mail into
 * `laravel.log`. Only the sender, the message id and the outcome.
 *
 * @package App\Services\Mail
 */
class TasksInboundMailService
{
    /**
     * The longest title a message can produce.
     *
     * ⚠️ THE COLUMN, EXACTLY — {@see \App\Services\Google\GoogleEventNormaliser::TITLE_MAX}
     * and {@see \App\Services\Subscriptions\IcsEventNormaliser::TITLE_MAX}
     * are the same number for the same reason. `tasks.title` is `varchar(255)`,
     * so a longer subject is not something the row could hold whatever this said.
     */
    public const TITLE_MAX = 255;

    /**
     * The longest first note a message body can produce, in characters.
     *
     * {@see \App\Http\Requests\CommentRequest} caps a typed comment at the
     * same number, so this is the product's own bound rather than a second one.
     */
    public const BODY_MAX = 20000;

    /**
     * And in bytes, which is the bound that actually binds.
     *
     * ⚠️ `task_comments.body` IS `text`, WHICH IS 65,535 BYTES AND NOT 65,535
     * CHARACTERS. A twenty-thousand-character body of CJK or emoji is eighty
     * kilobytes, and MySQL in strict mode refuses the insert rather than cutting
     * it — which would turn a long forward into an error instead of a task. A
     * typed comment rarely gets near this; a forwarded mail thread routinely
     * does.
     */
    public const BODY_MAX_BYTES = 60000;

    /**
     * The earliest `Date:` header that is believed.
     *
     * ⚠️ THE HEADER IS WRITTEN BY THE SENDER, so it is not a fact — it is a
     * claim, and `received_at` is a `datetime` column that MySQL will refuse
     * outright outside its own range. A claim outside this window is read as no
     * claim at all and the moment of handling is stored instead.
     */
    public const DATE_FLOOR = '1990-01-01';

    /**
     * How many failed attempts a message gets before it is given up on.
     *
     * ⚠️ THE POISON-MESSAGE CAP, AND IT IS NOT OPTIONAL NOW THAT THE RETRY IS
     * REAL. {@see \App\Services\Mail\Inbound\ImapInboundSource}'s commit-on-ack
     * mode holds `last_uid` at the first un-acked message, so a letter that
     * fails for ever holds the head of the batch for ever and nothing behind it
     * is ever collected. This is what breaks the deadlock, in writing, with a
     * row a reader can find.
     *
     * Three, which is one more than `tasks.imap.max_message_attempts` — the
     * source's own counter for the PHP fatal it cannot catch. The two guard the
     * two ways one message can stop a mailbox, and this one is the more generous
     * because the failures it counts are the transient ones: a deadlock, a
     * connection that dropped, a table mid-migration. Three polls is three
     * minutes.
     */
    public const MAX_ATTEMPTS = 3;

    /**
     * Whether the ledger has its `attempts` column yet, for this poll.
     *
     * Null means "not asked". See {@see tracksAttempts()}.
     */
    private ?bool $tracksAttempts = null;

    /**
     * @param TaskMailTokenService $tokens
     * @param TaskService $tasks
     * @param TaskSpaceService $spaces
     * @param TaskCommentService $comments
     * @param TaskEventRecorder $events
     */
    public function __construct(
        private readonly TaskMailTokenService $tokens,
        private readonly TaskService $tasks,
        private readonly TaskSpaceService $spaces,
        private readonly TaskCommentService $comments,
        private readonly TaskEventRecorder $events
    ) {
    }

    /**
     * Process every pending message from a source.
     *
     * {@see \App\Services\Ticketing\InboundMailService::processPending()}'s loop:
     * one try/catch per message so a single bad letter never stops the batch.
     *
     * ⚠️ THE ACK IS THE RETRY, AND IT ONLY WORKS WITH A COMMIT-ON-ACK SOURCE.
     * {@see \App\Services\Mail\Inbound\ImapInboundSource} in its DEFAULT mode
     * commits each UID as it hands it over and its `ack()` is a no-op — so a
     * message whose handling threw was gone, with one log line, no task and no
     * ledger row. {@see \App\Console\Commands\PollTaskInboundMail} therefore
     * constructs the source with `commitOnAck: true`, and this loop holds up its
     * end of that bargain:
     *
     *  - a message that was DECIDED about is acked, so the watermark can pass
     *    it;
     *  - a message that THREW is not acked and gets a provisional ledger row
     *    ({@see MailMessage::REASON_ERROR}) with its attempt counted, so the
     *    next poll offers it again;
     *  - at {@see MAX_ATTEMPTS} the next poll finalises it in
     *    {@see handleMessage()} and acks, so one poisonous letter cannot hold
     *    the head of the batch for ever.
     *
     * Handed a default-mode source it still behaves sanely — the ack is simply
     * inert and the provisional rows are the only trace — which is what keeps
     * the tests that use a plain fake honest.
     *
     * @param InboundMailSource $source
     * @param TasksMailboxSettings $mailbox The instance's one mailbox — read for
     *        the local part and domain a plus-token hangs off, and for nothing
     *        else.
     * @return array{processed:int,skipped:int,errors:int}
     */
    public function processPending(InboundMailSource $source, TasksMailboxSettings $mailbox): array
    {
        $stats = ['processed' => 0, 'skipped' => 0, 'errors' => 0];

        // Asked once per poll, so a column landing mid-deploy is seen on the
        // next tick rather than never. See tracksAttempts().
        $this->tracksAttempts = null;

        if (!$source->isConfigured()) {
            return $stats;
        }

        // ⚠️ THE YOUNG-TABLE GUARD LIVES HERE, AT THE TOP, RATHER THAN AROUND
        // EACH READ — and it refuses the whole poll rather than degrading. The
        // ledger IS the idempotency guarantee, so a poll without it would create
        // a task for every message and then create it again on the next tick,
        // for as long as the deploy window lasts. A deploy checks out code
        // before it migrates; doing nothing for those few seconds is free, and
        // the messages are still in the mailbox afterwards.
        if (!Schema::hasTable('mail_messages')) {
            Log::info('Tasks inbound: the message ledger is not there yet, skipping this poll.');

            return $stats;
        }

        foreach ($source->fetch() as $message) {
            try {
                $result = $this->handleMessage($message, $mailbox);
                $stats[$result]++;

                // Decided about, one way or the other: the source may move on.
                $source->ack($message);
            } catch (Throwable $e) {
                $stats['errors']++;

                $attempt = $this->rememberError($message, $mailbox);

                // ⚠️ NOT ACKED, DELIBERATELY, AND THIS IS THE WHOLE FIX. On a
                // commit-on-ack source the UID stays un-acked, so the next poll
                // offers this message again instead of the letter vanishing
                // behind an advanced watermark.

                // ⚠️ THE EXCEPTION MESSAGE IS NOT INTERPOLATED INTO A STRING
                // ANYBODY READS AS PROSE, and the subject and body never appear:
                // a QueryException carries its bindings, and for this pipeline
                // that means somebody's whole private mail would reach
                // laravel.log. The class name and the message id are enough to
                // find it again.
                Log::error('Tasks inbound: handling one message failed', [
                    'message_id' => $message->messageId,
                    'from' => $message->fromEmail,
                    'exception' => $e::class,
                    'attempt' => $attempt,
                    'max_attempts' => self::MAX_ATTEMPTS,
                ]);
            }
        }

        return $stats;
    }

    /**
     * One message, end to end.
     *
     * The order is deliberate and is not ticketing's: token first, then the
     * ledger, then the guards.
     *
     *  - The TOKEN comes first because everything downstream is keyed by the
     *    admin it resolves to — the ledger row included, so there is nothing to
     *    look up before it is known.
     *  - The LEDGER comes before the guards because a message already decided
     *    about needs no second opinion, and re-running the guards on it would
     *    only risk recording a different reason for the same letter.
     *  - The GUARDS come last of the three because they are the only ones that
     *    read the whole message, and by then we know it is addressed to somebody
     *    who is accepting mail.
     *
     * @param InboundMessage $message
     * @param TasksMailboxSettings $mailbox
     * @return string `processed` when a task was made, `skipped` otherwise.
     *         Anything worse THROWS rather than returning a third word:
     *         {@see processPending()} is what counts errors, records the attempt
     *         and — crucially — withholds the ack so the source offers the
     *         message again.
     * @throws Throwable
     */
    public function handleMessage(InboundMessage $message, TasksMailboxSettings $mailbox): string
    {
        $key = $this->ledgerKey($message);
        $receivedAt = $this->receivedAt($message);

        // 1. Whose address was this sent to?
        $token = $this->extractToken($message, $mailbox);
        $adminId = $token === null ? null : $this->tokens->matchToken($token);

        if ($adminId === null) {
            // Told apart on purpose: "nobody has this address" and "somebody
            // switched theirs off" are different conversations to have with a
            // reader whose forward vanished, and the second one is recoverable
            // by flicking a switch.
            $paused = $token === null ? null : $this->tokens->matchTokenIgnoringSwitch($token);

            $this->rememberSkip(
                $paused ?? 0,
                $key,
                $paused === null ? MailMessage::REASON_UNMATCHED : MailMessage::REASON_DISABLED,
                $receivedAt
            );

            Log::info('Tasks inbound: message routed to nobody', [
                'reason' => $paused === null ? MailMessage::REASON_UNMATCHED : MailMessage::REASON_DISABLED,
                'user_id' => $paused,
                // Never the whole token. See the class header.
                'token' => $token === null ? '(none)' : TaskMailTokenService::fingerprint($token),
                'message_id' => $message->messageId,
                'from' => $message->fromEmail,
            ]);

            return 'skipped';
        }

        // 2. Have we decided about this letter before?
        $existing = $this->ledgerRow($adminId, $key);

        if ($existing !== null && (string) $existing->reason !== MailMessage::REASON_ERROR) {
            Log::info('Tasks inbound: message already handled, skipping', [
                'user_id' => $adminId,
                'message_id' => $message->messageId,
            ]);

            return 'skipped';
        }

        // 2b. A provisional row is NOT a decision — it is a message we have
        // failed on before. Try it again, unless it has used up its attempts.
        if ($existing !== null && $this->exhausted($existing)) {
            $this->finalizeError($existing);

            Log::error('Tasks inbound: giving up on a message that keeps failing', [
                'user_id' => $adminId,
                'message_id' => $message->messageId,
                'from' => $message->fromEmail,
                'attempts' => (int) $existing->attempts,
            ]);

            return 'skipped';
        }

        // 3. Vacation responders, list mail and bounces.
        $guards = $this->guards();
        $auto = $guards->looksLikeAutoResponder($message);

        if ($auto || $guards->looksLikeBounce($message)) {
            $reason = $auto ? MailMessage::REASON_AUTORESPONDER : MailMessage::REASON_BOUNCE;

            $this->rememberSkip($adminId, $key, $reason, $receivedAt);

            Log::info('Tasks inbound: message dropped by the loop guards', [
                'user_id' => $adminId,
                'guard' => $reason,
                'message_id' => $message->messageId,
                'from' => $message->fromEmail,
                // The two headers that decide it, so the reason is legible
                // without reproducing the message.
                'auto_submitted' => $message->header('Auto-Submitted'),
                'precedence' => $message->header('Precedence'),
            ]);

            return 'skipped';
        }

        // 4. A task in their own space.
        return $this->createFor($adminId, $message, $key, $receivedAt);
    }

    // ------------------------------------------------------------ routing

    /**
     * The plus-token on the tasks address, exactly as this method was given it.
     *
     * ⚠️ NOT {@see InboundMessage::extractPlusAddressToken()}, AND THE REASON IS
     * THAT IT READS `toAddresses` ONLY. A forward or an alias frequently leaves
     * the original `To:` intact and records the real recipient in
     * `Delivered-To:` or `X-Original-To:` — which is exactly the case this
     * feature is for, since staff forward mail to their tasks address, and a
     * token that only ever appeared in a delivery header would never be found.
     *
     * ⚠️ ITS OTHER DIFFERENCE — THAT IT LOWER-CASES WHAT IT RETURNS — IS NOT A
     * REASON, and saying it was, was wrong. `toAddresses` reaches this method
     * ALREADY LOWER-CASED: {@see \App\Services\Mail\Inbound\ImapInboundSource::toDto()}
     * does `strtolower()` on every To and Cc address it collects, and
     * {@see InboundMessage}'s own parameter docblock says so. A second
     * `strtolower()` over that path changes nothing.
     *
     * ⚠️ SO THE TWO KINDS OF CANDIDATE ARE NOT ALIKE, AND THIS IS THE HONEST
     * STATEMENT OF IT:
     *
     *  - `To:` and `Cc:` are pre-lowered by the source. An address that arrived
     *    SHOUTING its token there is lower-cased before we ever see it, and
     *    since the alphabet is lower-case ({@see TaskMailTokenService}) it
     *    MATCHES. In production this path is case-insensitive on the token, and
     *    a test asserting otherwise against a fake that skips the lowercasing is
     *    asserting the fake.
     *  - the four delivery headers are raw, read straight off
     *    {@see InboundMessage::header()}. There the case is whatever arrived,
     *    and a shouted token matches nobody.
     *
     * The TOKEN COMPARISON ITSELF is byte-exact on every path —
     * {@see TaskMailTokenService::matchToken()} against a `utf8mb4_bin` column —
     * which is what stops MySQL deciding some other reader's token equals this
     * one. What differs by path is only how much of the address's case survives
     * the journey.
     *
     * @param InboundMessage $message
     * @param TasksMailboxSettings $mailbox
     * @return string|null Null when no recipient is this mailbox with a token on
     *         it — including when the bare address was written to directly.
     */
    private function extractToken(InboundMessage $message, TasksMailboxSettings $mailbox): ?string
    {
        $local = $mailbox->localPart();
        $domain = $mailbox->domain();

        if ($local === '' || $domain === '') {
            return null;
        }

        // ⚠️ To AND Cc BOTH, because that is what `toAddresses` holds — the
        // source collects `getTo()` and `getCc()` into one list. Being Cc'd on a
        // mail addressed to somebody else routes it just as a To does, which is
        // the behaviour a reader gets when they Cc their own tasks address into
        // a thread. Already lower-cased; see the method header.
        $candidates = $message->toAddresses;

        // The delivery headers, in the order a mail server writes them. See the
        // method header: on a forward these are often the only place the tasks
        // address appears at all, and unlike the list above they arrive raw.
        foreach (['delivered-to', 'x-original-to', 'x-forwarded-to', 'envelope-to'] as $header) {
            $value = $message->header($header);

            if ($value !== null && $value !== '') {
                $candidates[] = $value;
            }
        }

        foreach ($candidates as $candidate) {
            $token = $this->tokenIn((string) $candidate, $local, $domain);

            if ($token !== null) {
                return $token;
            }
        }

        return null;
    }

    /**
     * The token in one recipient value, or null.
     *
     * @param string $value Either a bare address or a `Name <addr>` header.
     * @param string $local Lower-cased.
     * @param string $domain Lower-cased.
     * @return string|null Case preserved.
     */
    private function tokenIn(string $value, string $local, string $domain): ?string
    {
        $address = trim($value);

        // `Name <addr>` — take the angle-bracketed address, which is the only
        // part with a defined meaning when a display name is present.
        if (preg_match('/<([^>]+)>/', $address, $m) === 1) {
            $address = trim($m[1]);
        }

        // A header can carry several addresses. Only the first is examined here
        // because each candidate is offered separately by the caller; a
        // Delivered-To with a list in it is not a shape any MTA writes.
        $at = strrpos($address, '@');

        if ($at === false || $at === 0) {
            return null;
        }

        // ⚠️ THE COMPARISON IS CASE-INSENSITIVE AND THE RETURN IS NOT. Domains
        // are case-insensitive by DNS, and the mailbox's own local part is ours
        // to normalise; the token is a secret and is compared byte for byte.
        if (strcasecmp(substr($address, $at + 1), $domain) !== 0) {
            return null;
        }

        $localPart = substr($address, 0, $at);
        $plus = strpos($localPart, '+');

        if ($plus === false) {
            return null;
        }

        if (strcasecmp(substr($localPart, 0, $plus), $local) !== 0) {
            return null;
        }

        $token = substr($localPart, $plus + 1);

        return $token === '' ? null : $token;
    }

    // ----------------------------------------------------------- creation

    /**
     * Make the task, its first note, and the row that says both happened.
     *
     * @param int $adminId
     * @param InboundMessage $message
     * @param string $key
     * @param Carbon $receivedAt
     * @return string
     */
    private function createFor(int $adminId, InboundMessage $message, string $key, Carbon $receivedAt): string
    {
        // ⚠️ THE WORKSPACE IS DECIDED HERE, AND UNTIL IT WAS THIS COMMAND
        // COULD NOT BE SCHEDULED AT ALL. `mail_tokens` is orgless — a token
        // names a PERSON — while `spaces` is tenant-scoped, so a poller with no
        // context asks row-level security for a personal space and is shown
        // nothing: every message became a `no_space` row, for everybody, in
        // silence. The answer is the one the product already gives everywhere
        // else a create arrives with no board: their DEFAULT WORKSPACE.
        //
        // ⚠️ RE-CHECKED AGAINST THE MEMBERSHIP LIST, never taken as given. The
        // stored default is a preference nobody re-validates on write, so it
        // outlives leaving a workspace — and `app.tenant_ids` is the entire
        // blast radius of this application's isolation. What is set here is
        // read out of `tenant_users` and nothing else.
        $memberships = TenantContext::membershipsFor($adminId);

        if ($memberships === []) {
            // In no workspace: suspended everywhere, or an account being
            // wound down. There is nowhere for this to land.
            $this->rememberSkip($adminId, $key, MailMessage::REASON_NO_SPACE, $receivedAt);

            Log::info('Tasks inbound: recipient belongs to no workspace', [
                'user_id' => $adminId,
                'message_id' => $message->messageId,
            ]);

            return 'skipped';
        }

        $preferred = DefaultWorkspace::for($adminId);
        $active = in_array($preferred, $memberships, true) ? (int) $preferred : $memberships[0];

        // ⚠️ RESTORED IN A `finally`, because this runs in a LOOP over messages
        // that belong to different people. A context left behind is the next
        // message written into the previous recipient's workspace, which is
        // the one failure here that nothing would report.
        $restore = TenantContext::current();

        try {
            TenantContext::apply($memberships, $active);

            return $this->createInContext($adminId, $message, $key, $receivedAt);
        } finally {
            $restore['ids'] === []
                ? TenantContext::clear()
                : TenantContext::apply($restore['ids'], $restore['active']);
        }
    }

    /**
     * The create itself, with the recipient's workspace already active.
     *
     * @param int $adminId
     * @param InboundMessage $message
     * @param string $key
     * @param Carbon $receivedAt
     * @return string
     */
    private function createInContext(int $adminId, InboundMessage $message, string $key, Carbon $receivedAt): string
    {
        try {
            // ⚠️ THE PERSONAL SPACE, MADE ON FIRST USE. No space routing in V1 —
            // the proposal is explicit that a wrong-space guess is worse than
            // none, and re-homing a task is two clicks.
            $space = $this->spaces->personalFor($adminId);
        } catch (TaskAccessDenied $e) {
            // They hold a token but may no longer write in this product — a
            // permission revoked, or an account being wound down. Recorded
            // rather than thrown, so the poller carries on and the reason is
            // findable.
            $this->rememberSkip($adminId, $key, MailMessage::REASON_NO_SPACE, $receivedAt);

            Log::info('Tasks inbound: recipient has no writable personal space', [
                'user_id' => $adminId,
                'message_id' => $message->messageId,
            ]);

            return 'skipped';
        }

        // ⚠️ ONE TRANSACTION AROUND THE TASK AND THE ROW THAT RECORDS IT, so
        // that "a task exists" and "the ledger says so" cannot come apart. They
        // could, and the consequence is the bug this whole table exists to
        // prevent: a task written and a ledger row that failed leaves the
        // message looking undecided, and the next poll mints a twin. The note is
        // inside it too — it is part of what the message became — but its own
        // failure is caught and does NOT roll the task back; see
        // {@see firstNote()}.
        $task = DB::transaction(function () use ($space, $message, $adminId, $key, $receivedAt): Task {
            // ⚠️ `create()`, NOT `createForSystem()`. The proposal asks for "the
            // same path every surface uses — events, notifications, badges all
            // free", and the edit check it adds is one this caller WANTS: the
            // actor is the owner of the space, so it passes, and the day it does
            // not is the day the task should not be written.
            $task = $this->tasks->create(
                (int) $space->id,
                ['title' => $this->title($message)],
                $adminId
            );

            // ⚠️ THE PROVENANCE GOES ON THE TIMELINE, NOT INTO A NEW COLUMN. The
            // proposal's own wording — "stored on the task's event record the
            // way other creations record theirs" — and it is what lets E2 draw
            // "arrived by email from …" with no storage of its own.
            $this->events->arrivedByEmail(
                $task,
                $adminId,
                $message->fromEmail,
                $message->fromName,
                $receivedAt->format('Y-m-d H:i:s')
            );

            $this->firstNote($task, $message, $adminId);

            // ⚠️ A REASON BESIDE A TASK ID. V1 carries no files, and the proposal
            // wants the gap measurable before it is built rather than discovered
            // from a complaint: `SELECT COUNT(*) … WHERE reason = 'attachments_dropped'`
            // is the question it wants answerable.
            $dropped = $message->attachments !== []
                ? MailMessage::REASON_ATTACHMENTS_DROPPED
                : null;

            // ⚠️ NO TOLERANT CATCH HERE, unlike the skip paths. A UNIQUE
            // violation on this insert means another poller has already decided
            // about this message — so the task just made is a twin, and rolling
            // the transaction back is exactly right.
            $this->remember($adminId, $key, (int) $task->id, $dropped, $receivedAt);

            return $task;
        });

        Log::info('Tasks inbound: task created from a message', [
            'user_id' => $adminId,
            'task_id' => (int) $task->id,
            'message_id' => $message->messageId,
            'from' => $message->fromEmail,
            'attachments_dropped' => count($message->attachments),
        ]);

        return 'processed';
    }

    /**
     * The subject, or words for a message that had none.
     *
     * ⚠️ `(no subject)` IS REFUSED IN FAVOUR OF OUR OWN SENTENCE, which is the
     * proposal's wording. Several clients write that literal rather than leaving
     * the header out, so trusting the header would give one reader a task called
     * `(no subject)` and another one called `Senza oggetto` depending on whose
     * mail client sent it.
     *
     * @param InboundMessage $message
     * @return string
     */
    private function title(InboundMessage $message): string
    {
        $subject = trim($message->subject);

        // The literals mail clients write for an empty subject, in the three
        // languages this application ships.
        $empty = ['(no subject)', 'no subject', '(nessun oggetto)', '(sin asunto)', '(senza oggetto)'];

        if ($subject === '' || in_array(mb_strtolower($subject), $empty, true)) {
            return __('app.mail_task_untitled');
        }

        // `mb_substr` then `rtrim`, {@see \App\Services\TaskWeekCloseService::normaliseNote()}'s
        // reasoning: cutting by bytes would split a multi-byte character, and
        // cutting mid-sentence tends to leave the space that was about to be a
        // word.
        return rtrim(mb_substr($subject, 0, self::TITLE_MAX));
    }

    /**
     * The body, as the task's first note.
     *
     * ⚠️ PLAIN TEXT, AND HTML REDUCED TO IT BY {@see plainTextFrom()}.
     * {@see \App\Services\Ticketing\InboundMailService::handleMessage()} prefers
     * `bodyText` and falls back to a bare `strip_tags($bodyHtml)`; this prefers
     * the same body and reduces the other one more carefully, for the reasons
     * that method sets out. The store is Markdown and
     * {@see \App\Services\TaskMarkdown} renders it with `html_input:
     * strip`, so nothing here can reach the drawer's `innerHTML` as markup — but
     * reducing at ingestion means the reader sees the words rather than a wall
     * of tags or a stylesheet.
     *
     * ⚠️ THE MENTION PIPELINE RUNS ON WHAT COMES OUT.
     * {@see TaskCommentService::create()} resolves `@name` in any body it is
     * given and notifies whoever it finds, so an `@` in a forwarded message can
     * raise a notification. It is bounded rather than open:
     * {@see \App\Services\TaskMentions::inTask()} keeps only admins who can
     * VIEW this task, and the task is in the recipient's own personal space —
     * whose only viewer is the recipient. So the worst a stranger's mail can do
     * is notify the person who asked for the mail. That bound is the personal
     * space's, not this method's: the day a message lands anywhere shared, this
     * is where a no-mentions option would have to be passed.
     *
     * ⚠️ AN EMPTY BODY WRITES NOTHING. A one-line forward whose whole content is
     * its subject should not open a note that says nothing.
     *
     * ⚠️ AND A FAILURE HERE DOES NOT UNDO THE TASK. The task is the thing the
     * reader asked for; losing it because a note could not be written would be
     * the worst trade in the feature, and the ledger already says a task was
     * made.
     *
     * @param Task $task
     * @param InboundMessage $message
     * @param int $adminId
     * @return void
     */
    private function firstNote(Task $task, InboundMessage $message, int $adminId): void
    {
        $body = (string) ($message->bodyText ?? '');

        if (trim($body) === '' && $message->bodyHtml !== null) {
            $body = $this->plainTextFrom($message->bodyHtml);
        }

        // A mail body arrives with hard-wrapped lines and a signature; trimming
        // the ends is all that is done to it. Reflowing somebody's message would
        // be rewriting it.
        $body = trim($body);

        if ($body === '') {
            return;
        }

        $body = rtrim(mb_substr($body, 0, self::BODY_MAX));
        // Then by bytes, on a character boundary. See BODY_MAX_BYTES.
        $body = rtrim((string) mb_strcut($body, 0, self::BODY_MAX_BYTES));

        if ($body === '') {
            return;
        }

        try {
            $this->comments->create($task, $body, $adminId);
        } catch (Throwable $e) {
            Log::warning('Tasks inbound: first note not written', [
                'task_id' => (int) $task->id,
                'user_id' => $adminId,
                'exception' => $e::class,
            ]);
        }
    }

    /**
     * What a reader would call the plain text of an HTML mail.
     *
     * ⚠️ `strip_tags()` ALONE IS NOT ENOUGH, AND THE WAY IT FAILS IS LOUD.
     * It removes the TAGS and keeps everything between them — which for
     * `<style>` and `<script>` is the whole point of the element. A newsletter
     * or an HTML-only mail from Outlook routinely carries several kilobytes of
     * CSS in its head, so the first note of an email-born task opened with
     * `@media only screen and (max-width:600px){.wrapper{width:100%}}` and the
     * message somewhere below it. Both elements are therefore removed WITH
     * their contents, before any stripping happens.
     *
     * ⚠️ AN UNCLOSED `<style>` TAKES THE REST OF THE DOCUMENT WITH IT, which
     * looks aggressive and is what a browser does: everything after an unclosed
     * `<style>` is inside it. Leaving it would put the stylesheet in the note
     * again by another route.
     *
     * ⚠️ ENTITIES ARE DECODED AFTERWARDS, not before. Before, `&lt;b&gt;` would
     * become a `<b>` that the strip then ate, which is a way to lose words a
     * sender deliberately escaped. After, `&nbsp;` and `&amp;` read as the
     * characters they are — which is the whole difference between "plain text"
     * and "markup with the pointy bits removed". Nothing here can become markup
     * later: {@see \App\Services\TaskMarkdown} renders the note with
     * `html_input: strip`.
     *
     * @param string $html
     * @return string
     */
    private function plainTextFrom(string $html): string
    {
        // Well-formed blocks first, then a trailing unclosed one.
        $clean = preg_replace('#<(script|style)\b[^>]*>.*?</\1\s*>#is', ' ', $html) ?? $html;
        $clean = preg_replace('#<(script|style)\b[^>]*>.*#is', ' ', $clean) ?? $clean;

        return html_entity_decode(strip_tags($clean), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }

    // ------------------------------------------------------------- ledger

    /**
     * This message's ledger row, or null when there is none.
     *
     * ⚠️ A ROW IS NOT THE SAME AS A DECISION — {@see handleMessage()} reads
     * `reason` before believing it. {@see MailMessage::REASON_ERROR} is
     * provisional and means the opposite: we tried, it threw, try again.
     *
     * ⚠️ GUARDED, THOUGH {@see processPending()} HAS ALREADY REFUSED THE POLL
     * WHEN THE TABLE IS ABSENT. This catch is for the table going away BETWEEN
     * that check and this read — a migration landing mid-poll — and it answers
     * "no row", which sends the message on to a create whose own insert fails
     * inside its transaction. The task rolls back, the message counts as an
     * error, the ack is withheld, and the next poll picks it up: nothing
     * created, nothing silently swallowed.
     *
     * @param int $adminId
     * @param string $key
     * @return MailMessage|null
     */
    private function ledgerRow(int $adminId, string $key): ?MailMessage
    {
        try {
            // access-checked: `WHERE user_id = ?` — the ledger is read per
            // person, which is also what makes one message forwarded to two
            // addresses into two tasks.
            return MailMessage::query()
                ->where('user_id', $adminId)
                ->where('message_id', $key)
                ->first();
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * Whether a provisional row has used up its attempts.
     *
     * ⚠️ FALSE WHEN THE COLUMN IS NOT THERE YET, which is the honest answer for
     * the length of a deploy window: without a counter there is nothing to cap
     * on, and retrying for another minute is better than giving up on a message
     * that has failed once. See {@see tracksAttempts()}.
     *
     * @param MailMessage $row
     * @return bool
     */
    private function exhausted(MailMessage $row): bool
    {
        return $this->tracksAttempts() && (int) $row->attempts >= self::MAX_ATTEMPTS;
    }

    /**
     * Turn a provisional failure into a final one.
     *
     * ⚠️ THIS IS WHAT MAKES THE MESSAGE ACKABLE. {@see handleMessage()} returns
     * `skipped` straight after, so {@see processPending()} acks it and the
     * source's watermark can finally pass a letter nothing can handle.
     *
     * @param MailMessage $row
     * @return void
     */
    private function finalizeError(MailMessage $row): void
    {
        $row->setAttribute('reason', MailMessage::REASON_ERROR_FINAL);
        $row->save();
    }

    /**
     * Whether the ledger has its `attempts` column on this instance.
     *
     * ⚠️ ASKED ONCE PER POLL, NOT ONCE PER MESSAGE — the answer cannot change
     * inside a batch in any way that matters, and `hasColumn()` is a DESCRIBE.
     * {@see processPending()} clears the memo at the top of each poll so a
     * column that lands mid-deploy is picked up on the next tick.
     *
     * @return bool
     */
    private function tracksAttempts(): bool
    {
        if ($this->tracksAttempts === null) {
            try {
                $this->tracksAttempts = Schema::hasColumn('mail_messages', 'attempts');
            } catch (Throwable $e) {
                $this->tracksAttempts = false;
            }
        }

        return $this->tracksAttempts;
    }

    /**
     * Write the row that says what happened.
     *
     * ⚠️ IT UPDATES A PROVISIONAL ROW RATHER THAN INSERTING BESIDE ONE.
     * `UNIQUE(user_id, message_id)` means there is one row per letter per
     * person, so a message that failed twice and then succeeded must REPLACE its
     * own {@see MailMessage::REASON_ERROR} row — an insert would raise a
     * unique violation and roll the freshly-made task back for ever.
     *
     * ⚠️ AND THE INSERT IS STILL THE PATH FOR EVERYTHING ELSE, so a genuine race
     * still raises the unique violation the create path wants: matching zero
     * provisional rows and then colliding on insert means another poller decided
     * about this message while we were working, and the task just made is a twin.
     *
     * @param int $adminId 0 when the token matched nobody.
     * @param string $key
     * @param int|null $taskId
     * @param string|null $reason
     * @param Carbon $receivedAt
     * @return void
     * @throws QueryException
     */
    private function remember(int $adminId, string $key, ?int $taskId, ?string $reason, Carbon $receivedAt): void
    {
        // access-checked: `WHERE user_id = ?` and the message key — this only
        // ever rewrites a provisional row this pipeline wrote itself.
        $replaced = MailMessage::query()
            ->where('user_id', $adminId)
            ->where('message_id', $key)
            ->where('reason', MailMessage::REASON_ERROR)
            ->update([
                'task_id' => $taskId,
                'reason' => $reason,
                'received_at' => $receivedAt->format('Y-m-d H:i:s'),
            ]);

        if ($replaced > 0) {
            return;
        }

        MailMessage::create([
            'user_id' => $adminId,
            'message_id' => $key,
            'task_id' => $taskId,
            'reason' => $reason,
            'received_at' => $receivedAt->format('Y-m-d H:i:s'),
        ]);
    }

    /**
     * Count one failed attempt at this message, so the next poll knows.
     *
     * ⚠️ IT RESOLVES THE RECIPIENT AGAIN, on purpose. The row has to be filed
     * under the same `(user_id, message_id)` the retry will look it up by, and
     * the admin is only known by matching the token — which {@see handleMessage()}
     * did before it threw and cannot hand back through an exception. Two indexed
     * reads on a path that only runs when something has already gone wrong is
     * the cheap half of that trade.
     *
     * ⚠️ AND IT SWALLOWS ITS OWN FAILURE. The message has already failed; a
     * second failure while writing that down must not escape the per-message
     * catch and stop the batch. When this write is the thing that is broken —
     * a deadlock, a table that is not there — the message simply stays un-acked
     * and is offered again, which is the behaviour with or without the row.
     *
     * @param InboundMessage $message
     * @param TasksMailboxSettings $mailbox
     * @return int The attempt this was, or 0 when nothing could be recorded.
     */
    private function rememberError(InboundMessage $message, TasksMailboxSettings $mailbox): int
    {
        try {
            $key = $this->ledgerKey($message);
            $token = $this->extractToken($message, $mailbox);
            $adminId = 0;

            if ($token !== null) {
                $adminId = $this->tokens->matchToken($token)
                    ?? $this->tokens->matchTokenIgnoringSwitch($token)
                    ?? 0;
            }

            $existing = $this->ledgerRow($adminId, $key);

            if ($existing !== null) {
                // Only a provisional row may be overwritten. Anything else is a
                // finished decision, and a later failure — the note that could
                // not be written, say — must not undo it.
                if ((string) $existing->reason !== MailMessage::REASON_ERROR) {
                    return 0;
                }

                $attempt = $this->tracksAttempts() ? ((int) $existing->attempts) + 1 : 0;

                if ($this->tracksAttempts()) {
                    $existing->setAttribute('attempts', $attempt);
                    $existing->save();
                }

                return $attempt;
            }

            $attributes = [
                'user_id' => $adminId,
                'message_id' => $key,
                'task_id' => null,
                'reason' => MailMessage::REASON_ERROR,
                'received_at' => $this->receivedAt($message)->format('Y-m-d H:i:s'),
            ];

            if ($this->tracksAttempts()) {
                $attributes['attempts'] = 1;
            }

            MailMessage::create($attributes);

            return $this->tracksAttempts() ? 1 : 0;
        } catch (Throwable $e) {
            Log::warning('Tasks inbound: could not record a failed attempt', [
                'message_id' => $message->messageId,
                'exception' => $e::class,
            ]);

            return 0;
        }
    }

    /**
     * Record a message that became nothing.
     *
     * ⚠️ A UNIQUE VIOLATION IS SWALLOWED HERE AND NOTHING ELSE IS, which is the
     * opposite of the create path's posture and right for the same reason. Two
     * pollers racing on one message is the only way to arrive twice, and for a
     * SKIP the row already there is the row that was wanted — there is nothing
     * to undo. Anything else — a column that has not landed, a deadlock, a
     * connection that dropped — must travel, so the message counts as an error
     * and is not quietly forgotten. The re-read is what tells the two apart;
     * {@see \App\Services\TaskWeekCloseService::close()} settles it the
     * same way, and for the same reason: believing the exception class alone
     * would report a decision that was never recorded.
     *
     * @param int $adminId
     * @param string $key
     * @param string $reason
     * @param Carbon $receivedAt
     * @return void
     * @throws QueryException
     */
    private function rememberSkip(int $adminId, string $key, string $reason, Carbon $receivedAt): void
    {
        try {
            $this->remember($adminId, $key, null, $reason, $receivedAt);
        } catch (QueryException $e) {
            $again = MailMessage::query()
                ->where('user_id', $adminId)
                ->where('message_id', $key)
                ->exists();

            if (!$again) {
                throw $e;
            }
        }
    }

    /**
     * The idempotency key for one message.
     *
     * ⚠️ A MESSAGE WITHOUT A `Message-ID` STILL GETS ONE. The header is required
     * by RFC 5322 and is nonetheless absent from mail written by scripts and by
     * some webmail clients, and a null key would mean either a row that cannot be
     * written or an address that mints a twin on every re-forward. The digest is
     * over the three things that identify a letter to a human — who sent it, what
     * it was about, when they sent it — so a genuine re-forward is still
     * recognised, and the `sha1:` prefix cannot collide with a real id, which is
     * always `left@right`.
     *
     * ⚠️ TRUNCATED TO THE COLUMN. A `Message-ID` longer than 255 characters is
     * malformed; cutting it keeps the write from failing, and two ids sharing
     * their first 255 characters would already be indistinguishable to the index.
     *
     * @param InboundMessage $message
     * @return string
     */
    private function ledgerKey(InboundMessage $message): string
    {
        $id = trim((string) ($message->messageId ?? ''), "<> \t\r\n");

        if ($id !== '') {
            return mb_substr($id, 0, 255);
        }

        return 'sha1:' . sha1(implode("\0", [
            $message->fromEmail,
            $message->subject,
            (string) $message->header('Date'),
        ]));
    }

    /**
     * When the message says it was sent, or when we handled it — in the
     * application's own timezone.
     *
     * ⚠️ THE HEADER IS A CLAIM, NOT A FACT. It is written by the sender, so a
     * forged or broken one must not be able to make the write fail —
     * `received_at` is a `datetime`, and MySQL refuses a year outside 1000–9999
     * outright. Anything unparseable, older than {@see DATE_FLOOR} or more than a
     * day ahead of the clock is read as no claim at all.
     *
     * ⚠️ AND IT CARRIES THE SENDER'S OFFSET, WHICH IS NOT OURS. `Date:` is a
     * full RFC 5322 timestamp — `Wed, 26 Aug 2026 09:15:00 +0900` — and
     * `Carbon::parse()` keeps that `+0900`. Formatting it straight to a string
     * would store 09:15 into a `datetime` column every reader in this
     * application reads as local time, so a colleague in Tokyo forwarding
     * something at breakfast would have it filed at breakfast Rome time: seven
     * hours in the future, on the drawer's provenance line and in the ledger.
     * The column stores no offset, so the conversion has to happen here.
     *
     * The comparisons happen after the conversion for the same reason — the
     * "more than a day ahead" test is against OUR clock, so both sides have to
     * be in our zone before `gt()` means anything.
     *
     * @param InboundMessage $message
     * @return Carbon
     */
    private function receivedAt(InboundMessage $message): Carbon
    {
        $now = Carbon::now();
        $header = trim((string) $message->header('Date'));

        if ($header === '') {
            return $now;
        }

        try {
            $parsed = Carbon::parse($header)->setTimezone((string) config('app.timezone', 'UTC'));
        } catch (Throwable $e) {
            return $now;
        }

        if ($parsed->lt(Carbon::parse(self::DATE_FLOOR)) || $parsed->gt($now->copy()->addDay())) {
            return $now;
        }

        return $parsed;
    }

    // ------------------------------------------------------- housekeeping

    /**
     * Trim the ledger's skip rows, keeping every row that points at a task.
     *
     * ⚠️ THE TABLE IS OTHERWISE IMMORTAL AND ANYBODY CAN WRITE TO IT. The
     * mailbox is a published address: every stranger's letter, every newsletter
     * a stale forwarding rule keeps pushing at it, every bounce, leaves one row
     * that nothing has ever deleted. That is the half this trims.
     *
     * ⚠️ A ROW WITH A `task_id` IS NEVER TRIMMED, AT ANY AGE, AND NOT BECAUSE
     * SOMETHING JOINS IT. Nothing does — this service is the table's only
     * reader, and the drawer's provenance line comes from `task_events`, not
     * from here. The reason is idempotency: that row is the whole record that
     * this message already became a task, and the create migration declined a
     * foreign key precisely so `tasks:purge-deleted` hard-deleting the task
     * ninety days after it was binned would not take the row with it — "the next
     * re-forward of that message would mint a second task". Trimming those rows
     * on a ninety-day window is that same bug, arrived at from the other side.
     *
     * ⚠️ AND TRIMMING A SKIP ROW COSTS NOTHING, which is why the asymmetry is
     * safe. Every one of them records that NOTHING was created. Seeing the same
     * message again — which needs the watermark to have been reset, since the UID
     * is long past — simply re-decides it the same way and writes the row again.
     *
     * ⚠️ `received_at`, NOT A CREATION CLOCK, because there is no other. The row
     * has no timestamps ({@see MailMessage}), and `received_at` is the
     * message's own `Date:` — or the moment of handling when it carried none.
     * A forged old `Date:` therefore ages its own row out sooner, which costs a
     * diagnostic row for a message that was refused anyway.
     *
     * @param int $days Rows whose `received_at` is older than this go.
     * @param bool $testMode Count them without deleting anything.
     * @return array{deleted:int,kept:int}
     */
    public function pruneLedger(int $days, bool $testMode = false): array
    {
        if (!Schema::hasTable('mail_messages')) {
            return ['deleted' => 0, 'kept' => 0];
        }

        $cutoff = Carbon::now()->subDays(max(1, $days))->format('Y-m-d H:i:s');

        // access-checked: housekeeping over the whole table by construction —
        // this is the retention sweep, and it is scoped by age and by "became
        // nothing", never by person.
        $doomed = MailMessage::query()
            ->whereNull('task_id')
            ->where('received_at', '<', $cutoff);

        $count = (int) $doomed->count();

        if (!$testMode && $count > 0) {
            $doomed->delete();
        }

        // What is left afterwards. In test mode nothing was deleted, so the
        // number a real run would leave has to be worked out rather than read.
        $kept = (int) MailMessage::query()->count() - ($testMode ? $count : 0);

        return ['deleted' => $count, 'kept' => $kept];
    }

    /**
     * The shared guards, configured with this product's own patterns.
     *
     * ⚠️ THE CONFIG BLOCK IS OURS AND MUST STAY OURS. {@see InboundLoopGuards}'
     * own docblock says every consumer passes its own, and ticketing's list was
     * written for an English-speaking support desk. Reading
     * `ticketing.loop_detection` here would tie this product's behaviour to a
     * change somebody makes for a helpdesk.
     *
     * @return InboundLoopGuards
     */
    private function guards(): InboundLoopGuards
    {
        return new InboundLoopGuards((array) config('tasks.loop_detection', []));
    }
}
