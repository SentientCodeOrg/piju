<?php

namespace App\Services\Mail;

use App\Services\Mail\Inbound\ImapStateStore;
use Illuminate\Support\Carbon;
use App\Support\SystemSettings;
use Throwable;

/**
 * How far the tasks poller got, what it is in the middle of, and what it has
 * given up on — in the `settings` table rather than a pair of tables of its own.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md, phase E1.
 *
 * ⚠️ THE CONTRACT'S OWN DOCBLOCK SAYS EVERY CONSUMER KEEPS ITS OWN TABLES, AND
 * THIS DELIBERATELY DOES NOT. {@see ImapStateStore} gives the reason for that
 * rule — "so one module's migrations never have to reason about another's data"
 * — and the reason is honoured here: every key below is under a `tasks_mail_`
 * prefix nothing else writes. What is NOT honoured is the shape, and the
 * difference is arity. `ticketing_imap_state` is keyed by `mailbox_key` because
 * ticketing has many mailboxes; this module has exactly one by construction (see
 * {@see TasksMailboxSettings}), so the table would hold one row for ever and its
 * key column could hold one value. Two migrations for that is a cost with no
 * matching benefit, and the proposal's own table list names two tables, neither
 * of which is this.
 *
 * ⚠️ THE COST IS THE SAME EITHER WAY. `SystemSettings::set()` is an `updateOrInsert()`
 * on a primary key, which is the statement `TicketingImapState::save()` issues.
 * Per-message bookkeeping is two of them, exactly as it is over there.
 *
 * ⚠️ {@see begin()} CREATES THE HORIZON AT ZERO — ticketing's posture, not
 * DonorCare's refusal, and the reason is specific to what this consumer does
 * with a message. DonorCare fails closed because it is adopting an address with
 * years of real correspondence behind it, and its first poll would turn all of
 * it into donor conversations. This mailbox is dedicated and new, and — the part
 * that actually makes it safe — NOTHING IS CREATED FOR A MESSAGE WHOSE
 * PLUS-TOKEN MATCHES NO ADMIN. Everything already sitting in it that was not
 * deliberately forwarded to somebody's secret address is skipped as `unmatched`.
 * So "ingest what is in it" costs at most the genuine forwards people sent
 * before the poller was switched on, which is what they were asking for.
 *
 * ⚠️ DO NOT COPY THIS POSTURE TO A CONSUMER THAT CREATES SOMETHING FOR EVERY
 * MESSAGE. The token is what makes it safe, not the newness of the mailbox.
 *
 * ⚠️ THE QUARANTINE LIST IS BOUNDED AND IS DIAGNOSTIC. Both call sites in
 * {@see \App\Services\Mail\Inbound\ImapInboundSource} quarantine a UID and then
 * immediately {@see commitHandled()} it, so `last_uid` moves past it and the
 * poller's `UID last_uid+1:*` search never offers it again — the lookup exists
 * as belt and braces for a poll that died between the two. Keeping the most
 * recent {@see QUARANTINE_KEEP} is therefore lossless for the check and enough
 * for the settings screen to say what was dropped.
 *
 * @package App\Services\Mail
 */
final class TasksImapStateStore implements ImapStateStore
{
    public function __construct(private readonly TasksMailPollHealth $health = new TasksMailPollHealth())
    {
    }

    /** How far the poller has read. */
    public const KEY_LAST_UID = 'tasks_mail_state_last_uid';

    /** The breadcrumb a PHP fatal leaves behind. */
    public const KEY_IN_FLIGHT_UID = 'tasks_mail_state_in_flight_uid';
    public const KEY_IN_FLIGHT_ATTEMPTS = 'tasks_mail_state_in_flight_attempts';

    /**
     * ⚠️ THE HEALTH KEYS BELONG TO NEITHER TRANSPORT, which is why they are
     * {@see TasksMailPollHealth}'s and only aliased here. `/system/mailbox`
     * reads them to say whether mail is arriving, and a second poller writing a
     * second set would leave that screen answering about whichever one it
     * happened to know about while the other failed in silence.
     */
    public const KEY_LAST_POLL_AT = TasksMailPollHealth::KEY_LAST_POLL_AT;
    public const KEY_POLL_COUNT = TasksMailPollHealth::KEY_POLL_COUNT;
    public const KEY_LAST_ERROR = TasksMailPollHealth::KEY_LAST_ERROR;
    public const KEY_LAST_ERROR_AT = TasksMailPollHealth::KEY_LAST_ERROR_AT;

    /** JSON: `{"<uid>": {"reason": …, "size_bytes": …, "attempts": …, "at": …}}`. */
    public const KEY_QUARANTINE = 'tasks_mail_state_quarantine';

    /** How many quarantined UIDs are remembered. See the class header. */
    public const QUARANTINE_KEEP = 50;

    /**
     * The longest stored error message.
     *
     * An IMAP failure can carry a whole server banner, and this lands in a
     * `settings` row a screen will eventually print.
     */
    public const ERROR_MAX = TasksMailPollHealth::ERROR_MAX;

    /**
     * Nothing to prepare: the keys default to "never polled" on their own.
     *
     * ⚠️ IT DOES NOT REFUSE, unlike {@see \App\Services\Donorcare\Comms\DonorcareImapStateStore}.
     * See the class header for why that is safe here and would not be there.
     *
     * @return void
     */
    public function begin(): void
    {
        // Deliberately empty. A missing key reads as 0, which is ticketing's
        // `firstOrCreate(['last_uid' => 0])` without the row.
    }

    /**
     * @return int
     */
    public function lastUid(): int
    {
        return $this->number(self::KEY_LAST_UID) ?? 0;
    }

    /**
     * @return int|null
     */
    public function inFlightUid(): ?int
    {
        return $this->number(self::KEY_IN_FLIGHT_UID);
    }

    /**
     * @return int
     */
    public function inFlightAttempts(): int
    {
        return $this->number(self::KEY_IN_FLIGHT_ATTEMPTS) ?? 0;
    }

    /**
     * @param int $uid
     * @return void
     */
    public function markInFlight(int $uid): void
    {
        $attempts = $this->inFlightUid() === $uid ? $this->inFlightAttempts() : 0;

        SystemSettings::set(self::KEY_IN_FLIGHT_UID, (string) $uid);
        SystemSettings::set(self::KEY_IN_FLIGHT_ATTEMPTS, (string) ($attempts + 1));
    }

    /**
     * @param int $uid
     * @return void
     */
    public function commitHandled(int $uid): void
    {
        SystemSettings::set(self::KEY_LAST_UID, (string) $uid);
        SystemSettings::set(self::KEY_IN_FLIGHT_UID, '');
        SystemSettings::set(self::KEY_IN_FLIGHT_ATTEMPTS, '0');
    }

    /**
     * @return void
     */
    public function markPolled(): void
    {
        $this->health->markPolled();
    }

    /**
     * @param Throwable $e
     * @param int $cooldownMinutes
     * @param string $logPrefix
     * @return void
     */
    public function recordError(Throwable $e, int $cooldownMinutes, string $logPrefix): void
    {
        $this->health->recordError($e, $cooldownMinutes, $logPrefix);
    }

    /**
     * @param int $uid
     * @param string $reason
     * @param int|null $sizeBytes
     * @param int $attempts
     * @return void
     */
    public function quarantine(int $uid, string $reason, ?int $sizeBytes, int $attempts): void
    {
        $list = $this->quarantineList();

        // First writer wins, {@see \App\Services\Ticketing\Sources\TicketingImapStateStore}'s
        // `firstOrCreate`: the reason a UID was first given up on is the useful
        // one.
        if (!array_key_exists((string) $uid, $list)) {
            $list[(string) $uid] = [
                'reason' => mb_substr($reason, 0, 40),
                'size_bytes' => $sizeBytes,
                'attempts' => $attempts,
                'at' => Carbon::now()->format('Y-m-d H:i:s'),
            ];
        }

        if (count($list) > self::QUARANTINE_KEEP) {
            // Highest UIDs are the most recent; keep those.
            uksort($list, static fn (string $a, string $b): int => (int) $b <=> (int) $a);
            $list = array_slice($list, 0, self::QUARANTINE_KEEP, true);
        }

        SystemSettings::set(self::KEY_QUARANTINE, (string) json_encode($list));
    }

    /**
     * @param int[] $uids
     * @return array<int, true>
     */
    public function quarantinedUids(array $uids): array
    {
        $list = $this->quarantineList();
        $out = [];

        foreach ($uids as $uid) {
            if (array_key_exists((string) $uid, $list)) {
                $out[(int) $uid] = true;
            }
        }

        return $out;
    }

    /**
     * Everything the settings screen needs to say how the poller is doing.
     *
     * ⚠️ NO TOKENS AND NO CREDENTIALS PASS THROUGH HERE. It is poll bookkeeping
     * only, which is what makes it safe to render.
     *
     * @return array{last_uid: int, last_poll_at: ?string, poll_count: int, last_error: ?string, last_error_at: ?string, quarantined: int}
     */
    public function summary(): array
    {
        return [
            'last_uid' => $this->lastUid(),
            'last_poll_at' => $this->text(self::KEY_LAST_POLL_AT),
            'poll_count' => $this->number(self::KEY_POLL_COUNT) ?? 0,
            'last_error' => $this->text(self::KEY_LAST_ERROR),
            'last_error_at' => $this->text(self::KEY_LAST_ERROR_AT),
            'quarantined' => count($this->quarantineList()),
        ];
    }

    // --------------------------------------------------------- internals

    /**
     * @return array<string, array<string, mixed>>
     */
    private function quarantineList(): array
    {
        $raw = trim((string) SystemSettings::get(self::KEY_QUARANTINE, ''));

        if ($raw === '') {
            return [];
        }

        $decoded = json_decode($raw, true);

        return is_array($decoded) ? $decoded : [];
    }

    /**
     * A stored integer, or null when nobody has written one.
     *
     * ⚠️ `is_numeric` RATHER THAN A CAST — {@see \App\Services\TaskSettings}'s
     * rule. A blank row makes `(int) ''` into 0, and 0 is a real instruction for
     * `in_flight_uid`: it would claim the poller died on UID 0, which exists on
     * no IMAP server.
     *
     * @param string $key
     * @return int|null
     */
    private function number(string $key): ?int
    {
        $value = trim((string) SystemSettings::get($key, ''));

        return is_numeric($value) ? (int) $value : null;
    }

    /**
     * @param string $key
     * @return string|null
     */
    private function text(string $key): ?string
    {
        $value = trim((string) SystemSettings::get($key, ''));

        return $value === '' ? null : $value;
    }
}
