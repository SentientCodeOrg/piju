<?php

namespace App\Services\Mail;

use App\Support\SystemSettings;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Whether mail is arriving, said the same way by every source.
 *
 * ⚠️ ONE SET OF KEYS, BECAUSE THERE IS ONE SCREEN. `/system/mailbox` reads
 * `tasks_mail_state_last_poll_at`, `_poll_count`, `_last_error` and
 * `_last_error_at` to answer "is this working" — so a second source writing a
 * second set would leave the page answering about whichever poller it happened
 * to be told about, while the other one failed in silence.
 *
 * ⚠️ AND THE COOLDOWN IS WHY THIS IS SHARED RATHER THAN COPIED. A poller that
 * cannot reach its mailbox runs every minute; logging each failure fills a log
 * with one fact. The rule — record every time, log once per window — is the
 * kind that gets subtly different in a second copy.
 *
 * @package App\Services\Mail
 */
final class TasksMailPollHealth
{
    public const KEY_LAST_POLL_AT = 'tasks_mail_state_last_poll_at';
    public const KEY_POLL_COUNT = 'tasks_mail_state_poll_count';
    public const KEY_LAST_ERROR = 'tasks_mail_state_last_error';
    public const KEY_LAST_ERROR_AT = 'tasks_mail_state_last_error_at';

    /** The longest stored error message. The column is a text setting, the screen is not. */
    public const ERROR_MAX = 500;

    /**
     * A poll that got through. Clears the error: the screen says what is true
     * now, not what was true once.
     *
     * @return void
     */
    public function markPolled(): void
    {
        SystemSettings::set(self::KEY_LAST_POLL_AT, Carbon::now()->format('Y-m-d H:i:s'));
        SystemSettings::set(self::KEY_POLL_COUNT, (string) ($this->number(self::KEY_POLL_COUNT) + 1));
        SystemSettings::set(self::KEY_LAST_ERROR, '');
        SystemSettings::set(self::KEY_LAST_ERROR_AT, '');
    }

    /**
     * @param Throwable $e
     * @param int $cooldownMinutes
     * @param string $logPrefix
     * @return void
     */
    public function recordError(Throwable $e, int $cooldownMinutes, string $logPrefix): void
    {
        $now = Carbon::now();
        $lastAt = trim((string) SystemSettings::get(self::KEY_LAST_ERROR_AT, ''));
        $shouldLog = true;

        if ($lastAt !== '') {
            try {
                $shouldLog = Carbon::parse($lastAt)->diffInMinutes($now) >= $cooldownMinutes;
            } catch (Throwable) {
                // An unparseable stamp is one somebody edited by hand. Log.
                $shouldLog = true;
            }
        }

        if ($shouldLog) {
            Log::error($logPrefix . ': fetch failed', [
                'mailbox' => TasksMailboxSettings::STATE_KEY,
                'error' => $e->getMessage(),
            ]);
        }

        SystemSettings::set(self::KEY_LAST_ERROR, mb_substr($e->getMessage(), 0, self::ERROR_MAX));
        SystemSettings::set(self::KEY_LAST_ERROR_AT, $now->format('Y-m-d H:i:s'));
        SystemSettings::set(self::KEY_LAST_POLL_AT, $now->format('Y-m-d H:i:s'));
        SystemSettings::set(self::KEY_POLL_COUNT, (string) ($this->number(self::KEY_POLL_COUNT) + 1));
    }

    /**
     * @param string $key
     * @return int
     */
    private function number(string $key): int
    {
        $value = trim((string) SystemSettings::get($key, ''));

        return is_numeric($value) ? (int) $value : 0;
    }
}
