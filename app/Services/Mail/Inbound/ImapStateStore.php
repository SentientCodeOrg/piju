<?php

namespace App\Services\Mail\Inbound;

use Throwable;

/**
 * Durable poll bookkeeping for one mailbox: how far we got, what we are in
 * the middle of, and what we have given up on.
 *
 * Every consumer keeps its own tables (ticketing_imap_state /
 * donorcare_imap_state and their quarantine twins) rather than sharing rows,
 * so one module's migrations never have to reason about another's data.
 *
 * ⚠️ `begin()` is where the two consumers deliberately differ. Ticketing
 * creates a missing state row at last_uid = 0 — a fresh support mailbox
 * should ingest what is in it. A mailbox being adopted from years of real use
 * must do the opposite and fail closed, or the first poll walks its entire
 * history 25 UIDs at a time.
 */
interface ImapStateStore
{
    public const REASON_OVERSIZE = 'oversize';
    public const REASON_FATAL = 'fatal';

    /**
     * Prepare the state row for this poll.
     *
     * @throws \RuntimeException When the implementation refuses to poll
     *                           without pre-seeded state.
     */
    public function begin(): void;

    public function lastUid(): int;

    public function inFlightUid(): ?int;

    public function inFlightAttempts(): int;

    /**
     * Record that we are about to touch $uid, before doing anything that
     * could kill the process. Must be durable on return — it is the only
     * trace a PHP fatal leaves.
     */
    public function markInFlight(int $uid): void;

    /** $uid is done with: advance past it and clear the breadcrumb. */
    public function commitHandled(int $uid): void;

    /** A poll finished without incident. */
    public function markPolled(): void;

    /** A poll failed; persist it and log at most once per cooldown window. */
    public function recordError(Throwable $e, int $cooldownMinutes, string $logPrefix): void;

    public function quarantine(int $uid, string $reason, ?int $sizeBytes, int $attempts): void;

    /**
     * @param  int[] $uids
     * @return array<int,true> quarantined UIDs, as a lookup set
     */
    public function quarantinedUids(array $uids): array;
}
