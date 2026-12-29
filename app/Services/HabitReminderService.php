<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\Habit;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Deliver habit reminders whose wall-clock minute has come, once each.
 *
 * Habit reminders live as `HH:MM` strings on the habit, in the owner's timezone
 * ({@see HostClock::nowFor()}). The claim is an INSERT into
 * `habit_reminder_sends` whose unique key `(habit_id, day, time)` is what
 * stops a second run — scheduled or manual — from telling the same person
 * twice about the same minute.
 *
 * ⚠️ QUIET HOURS MAY APPLY when `habit_preferences.reminders_respect_quiet_hours`
 * is true ({@see HabitPreferences::respectsQuietHours()}). Task reminders stay
 * exempt ({@see QuietHours::EXEMPT_EVENTS} includes `reminder`).
 *
 * ⚠️ CATCH-UP IS SHORT BY DEFAULT. When quiet hours are respected the window
 * widens to cover the full quiet span so a slot that fell during silence can
 * still fire right after the window ends.
 *
 * @package App\Services
 */
final class HabitReminderService
{
    /** How far back a run still delivers when nobody has said. */
    public const DEFAULT_CATCH_UP_MINUTES = 5;

    public function __construct(
        private readonly HostClock $clock,
        private readonly HabitPreferences $preferences,
        private readonly TaskNotificationPreferences $taskPreferences,
        private readonly HabitReminderNotifier $notifier,
    ) {
    }

    /**
     * Send every habit reminder that matches the owner's current minute
     * (or falls inside the catch-up window and has not been claimed yet).
     *
     * @param int|null $catchUpMinutes Null uses {@see DEFAULT_CATCH_UP_MINUTES}.
     *        Zero means exact-minute only.
     * @return array{sent: int, skipped: int, log: list<string>}
     */
    public function dispatchDue(?int $catchUpMinutes = null): array
    {
        $result = ['sent' => 0, 'skipped' => 0, 'log' => []];

        try {
            $userIds = $this->candidateUserIds();
        } catch (Throwable $e) {
            $result['log'][] = 'Habit reminders are not available yet: ' . $e->getMessage();

            return $result;
        }

        foreach ($userIds as $userId) {
            if (!$this->preferences->enabled($userId)) {
                continue;
            }

            $now = $this->clock->nowFor($userId)->startOfMinute();
            $window = $this->effectiveCatchUpMinutes($userId, $catchUpMinutes);

            if ($this->preferences->respectsQuietHours($userId)) {
                $quietWindow = $this->taskPreferences->quietHours($userId);
                $holdUntil = QuietHours::holdUntil($quietWindow, $now);
                if ($holdUntil !== null && $now->lt($holdUntil)) {
                    continue;
                }
            }

            $day = $now->format('Y-m-d');
            $slotDays = [$day];
            if ($this->preferences->respectsQuietHours($userId)
                && $this->quietWrapsMidnight($this->taskPreferences->quietHours($userId))
            ) {
                // Evening slots silenced overnight must claim against yesterday's
                // day key once quiet ends (e.g. 23:00 held until 08:00).
                $slotDays[] = $now->subDay()->format('Y-m-d');
            }

            $habits = Habit::query()
                ->where('user_id', $userId)
                ->whereNull('archived_at')
                ->whereRaw("jsonb_typeof(reminders) = 'array' AND jsonb_array_length(reminders) > 0")
                ->get();

            foreach ($habits as $habit) {
                $startsOn = $habit->starts_on?->format('Y-m-d');
                $endsOn = $habit->ends_on?->format('Y-m-d');
                $times = is_array($habit->reminders) ? $habit->reminders : [];

                foreach ($slotDays as $slotDay) {
                    if ($startsOn !== null && $slotDay < $startsOn) {
                        continue;
                    }
                    if ($endsOn !== null && $slotDay > $endsOn) {
                        continue;
                    }

                    if ($this->isPausedOn($habit, $slotDay)) {
                        continue;
                    }

                    if (!HabitSchedule::expects(
                        (string) ($habit->frequency ?: Habit::FREQUENCY_DAILY),
                        is_array($habit->schedule) ? $habit->schedule : [],
                        $slotDay,
                        $startsOn,
                        $endsOn,
                    )) {
                        continue;
                    }

                    foreach ($times as $time) {
                        if (!is_string($time) || !preg_match('/^\d{2}:\d{2}$/', $time)) {
                            continue;
                        }

                        if (!$this->isDueAt($time, $slotDay, $now, $window)) {
                            continue;
                        }

                        if (!$this->claim($habit, $userId, $slotDay, $time, $now)) {
                            $result['skipped']++;
                            $result['log'][] = sprintf(
                                'Habit %d @ %s: already claimed.',
                                (int) $habit->id,
                                $time,
                            );
                            continue;
                        }

                        try {
                            $this->notifier->remind($habit, $slotDay, $time);
                            $result['sent']++;
                            $result['log'][] = sprintf(
                                'Habit %d: reminded for %s on %s.',
                                (int) $habit->id,
                                $time,
                                $slotDay,
                            );
                        } catch (Throwable $e) {
                            // Claim stays — same bargain as task reminders: a
                            // half-delivered nudge re-armed is a double send.
                            $result['skipped']++;
                            $result['log'][] = sprintf(
                                'Habit %d: reminder failed — %s',
                                (int) $habit->id,
                                $e->getMessage(),
                            );
                            Log::error('Habit reminder failed', [
                                'habit_id' => (int) $habit->id,
                                'error' => $e->getMessage(),
                            ]);
                        }
                    }
                }
            }
        }

        return $result;
    }

    /**
     * How many (habit, time) pairs are due right now, without claiming.
     */
    public function dueCount(?int $catchUpMinutes = null): int
    {
        $count = 0;

        try {
            $userIds = $this->candidateUserIds();
        } catch (Throwable) {
            return 0;
        }

        foreach ($userIds as $userId) {
            if (!$this->preferences->enabled($userId)) {
                continue;
            }

            $now = $this->clock->nowFor($userId)->startOfMinute();
            $window = $this->effectiveCatchUpMinutes($userId, $catchUpMinutes);

            if ($this->preferences->respectsQuietHours($userId)) {
                $quietWindow = $this->taskPreferences->quietHours($userId);
                $holdUntil = QuietHours::holdUntil($quietWindow, $now);
                if ($holdUntil !== null && $now->lt($holdUntil)) {
                    continue;
                }
            }

            $day = $now->format('Y-m-d');
            $slotDays = [$day];
            if ($this->preferences->respectsQuietHours($userId)
                && $this->quietWrapsMidnight($this->taskPreferences->quietHours($userId))
            ) {
                $slotDays[] = $now->subDay()->format('Y-m-d');
            }

            $habits = Habit::query()
                ->where('user_id', $userId)
                ->whereNull('archived_at')
                ->whereRaw("jsonb_typeof(reminders) = 'array' AND jsonb_array_length(reminders) > 0")
                ->get(['id', 'reminders', 'frequency', 'schedule', 'starts_on', 'ends_on', 'paused_until']);

            foreach ($habits as $habit) {
                $startsOn = $habit->starts_on?->format('Y-m-d');
                $endsOn = $habit->ends_on?->format('Y-m-d');
                $times = is_array($habit->reminders) ? $habit->reminders : [];

                foreach ($slotDays as $slotDay) {
                    if ($startsOn !== null && $slotDay < $startsOn) {
                        continue;
                    }
                    if ($endsOn !== null && $slotDay > $endsOn) {
                        continue;
                    }

                    if ($this->isPausedOn($habit, $slotDay)) {
                        continue;
                    }

                    if (!HabitSchedule::expects(
                        (string) ($habit->frequency ?: Habit::FREQUENCY_DAILY),
                        is_array($habit->schedule) ? $habit->schedule : [],
                        $slotDay,
                        $startsOn,
                        $endsOn,
                    )) {
                        continue;
                    }

                    foreach ($times as $time) {
                        if (!is_string($time) || !preg_match('/^\d{2}:\d{2}$/', $time)) {
                            continue;
                        }
                        if (!$this->isDueAt($time, $slotDay, $now, $window)) {
                            continue;
                        }
                        $exists = DB::table('habit_reminder_sends')
                            ->where('habit_id', $habit->id)
                            ->where('day', $slotDay)
                            ->where('time', $time)
                            ->exists();
                        if (!$exists) {
                            $count++;
                        }
                    }
                }
            }
        }

        return $count;
    }

    /**
     * @return list<int>
     */
    private function candidateUserIds(): array
    {
        return Habit::query()
            ->whereNull('archived_at')
            ->whereRaw("jsonb_typeof(reminders) = 'array' AND jsonb_array_length(reminders) > 0")
            ->distinct()
            ->orderBy('user_id')
            ->pluck('user_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();
    }

    /** True when the reminder's wall-clock on $slotDay is within $window minutes of $now. */
    private function isDueAt(string $time, string $slotDay, CarbonImmutable $now, int $window): bool
    {
        [$h, $m] = array_map('intval', explode(':', $time, 2));
        if ($h < 0 || $h > 23 || $m < 0 || $m > 59) {
            return false;
        }

        try {
            $scheduled = CarbonImmutable::createFromFormat('Y-m-d H:i', $slotDay . ' ' . sprintf('%02d:%02d', $h, $m), $now->timezoneName)
                ->startOfMinute();
        } catch (Throwable) {
            return false;
        }

        $elapsed = (int) floor(($now->getTimestamp() - $scheduled->getTimestamp()) / 60);

        return $elapsed >= 0 && $elapsed <= $window;
    }

    private function claim(
        Habit $habit,
        int $userId,
        string $day,
        string $time,
        CarbonImmutable $sentAt,
    ): bool {
        // insertOrIgnore: the unique key is the claim. Zero rows means another
        // run got there first (or this run already claimed it).
        $inserted = DB::table('habit_reminder_sends')->insertOrIgnore([
            'habit_id' => (int) $habit->id,
            'user_id' => $userId,
            'day' => $day,
            'time' => $time,
            'sent_at' => $sentAt,
        ]);

        return $inserted > 0;
    }

    private function isPausedOn(Habit $habit, string $day): bool
    {
        if ($habit->paused_until === null) {
            return false;
        }

        return $day <= $habit->paused_until->format('Y-m-d');
    }

    /** @param array{from?: mixed, to?: mixed}|null $quietWindow */
    private function quietWrapsMidnight(?array $quietWindow): bool
    {
        if ($quietWindow === null) {
            return false;
        }

        $from = QuietHours::minutesOf($quietWindow['from'] ?? null);
        $to = QuietHours::minutesOf($quietWindow['to'] ?? null);

        return $from !== null && $to !== null && $from > $to;
    }

    private function effectiveCatchUpMinutes(int $userId, ?int $catchUpMinutes): int
    {
        $base = max(0, $catchUpMinutes ?? self::DEFAULT_CATCH_UP_MINUTES);

        if (!$this->preferences->respectsQuietHours($userId)) {
            return $base;
        }

        $quietWindow = $this->taskPreferences->quietHours($userId);
        if ($quietWindow === null) {
            return $base;
        }

        $from = QuietHours::minutesOf($quietWindow['from']);
        $to = QuietHours::minutesOf($quietWindow['to']);
        if ($from === null || $to === null || $from === $to) {
            return $base;
        }

        $quietSpan = $from < $to
            ? ($to - $from)
            : ((24 * 60 - $from) + $to);

        return max($base, $quietSpan);
    }
}
