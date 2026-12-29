<?php

namespace App\Services\Mail;

use App\Support\SystemSettings;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * What the Resend poller remembers between runs.
 *
 * ⚠️ A WATERMARK AND A RING OF IDS, NOT AN `after` CURSOR. Resend paginates by
 * id and excludes the one named, which is a PAGE cursor: it walks the list in
 * whatever order the list is in, and nothing documents that order as stable
 * enough to hang inbound mail on. So this remembers the newest `created_at`
 * that has been handled AND the last few ids, and the source keeps anything
 * newer than the stamp that is not already in the ring. The stamp alone would
 * drop a second message sharing a second with the first; the ring alone would
 * grow for ever.
 *
 * ⚠️ AND THE HEALTH KEYS ARE THE IMAP POLLER'S OWN. `/system/mailbox` reads
 * `tasks_mail_state_last_poll_at`, `_last_error` and `_poll_count` to say
 * whether mail is arriving — one screen, one set of facts, whichever source is
 * behind them. Writing a second set would give the page two answers and the
 * reader whichever one it happened to ask for. {@see TasksMailPollHealth}.
 *
 * @package App\Services\Mail
 */
final class TasksResendStateStore
{
    /** The newest `created_at` this poller has finished with. */
    public const KEY_WATERMARK = 'tasks_mail_resend_watermark';

    /** JSON list of the most recent handled ids, newest last. */
    public const KEY_SEEN = 'tasks_mail_resend_seen';

    /**
     * How many ids the ring holds.
     *
     * ⚠️ COMFORTABLY MORE THAN ONE BATCH. It only has to cover the messages
     * that could share the watermark's second with something newer; a batch of
     * 25 arriving in one second is already improbable, and 100 ids is a few
     * kilobytes of setting.
     */
    public const SEEN_KEEP = 100;

    public function __construct(private readonly TasksMailPollHealth $health = new TasksMailPollHealth())
    {
    }

    /**
     * Nothing handled yet is not the same as nothing to do: a first run with no
     * watermark takes the whole first page, which is what somebody who has just
     * turned this on expects to see.
     *
     * @return Carbon|null
     */
    public function watermark(): ?Carbon
    {
        $stored = trim((string) SystemSettings::get(self::KEY_WATERMARK, ''));

        if ($stored === '') {
            return null;
        }

        try {
            return Carbon::parse($stored);
        } catch (Throwable) {
            // Somebody edited it by hand. Treat it as a fresh start rather than
            // refusing to poll: the ring and the ledger both still dedupe.
            return null;
        }
    }

    /**
     * @return array<int, string>
     */
    public function seen(): array
    {
        $decoded = json_decode((string) SystemSettings::get(self::KEY_SEEN, '[]'), true);

        return is_array($decoded) ? array_values(array_filter($decoded, 'is_string')) : [];
    }

    /**
     * ⚠️ THE WATERMARK ONLY EVER MOVES FORWARD. Messages are handed over oldest
     * first, but an ack arriving out of order — or a retry of something older —
     * must not drag it back over mail that has already been done.
     *
     * @param string $id
     * @param Carbon $createdAt
     * @return void
     */
    public function commitHandled(string $id, Carbon $createdAt): void
    {
        $current = $this->watermark();

        if ($current === null || $createdAt->greaterThan($current)) {
            SystemSettings::set(self::KEY_WATERMARK, $createdAt->toIso8601String());
        }

        $seen = $this->seen();
        $seen[] = $id;

        if (count($seen) > self::SEEN_KEEP) {
            $seen = array_slice($seen, -self::SEEN_KEEP);
        }

        SystemSettings::set(self::KEY_SEEN, (string) json_encode(array_values(array_unique($seen))));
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
}
