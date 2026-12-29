<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Contracts\HostMailer;
use App\Contracts\PushResult;
use App\Contracts\PushSender;
use App\Models\Habit;
use App\Models\PushDevice;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Tell one person a habit reminder is due.
 *
 * Reuses the existing `reminder` notification preference
 * ({@see TaskNotificationPreferences}) so a reader who switched task
 * reminders off is not woken by habit ones either.
 *
 * ⚠️ QUIET HOURS ARE NOT CONSULTED. Habit reminders are the same kind of
 * moment as task reminders: the reader's own chosen time. Task reminders are
 * listed in {@see QuietHours::EXEMPT_EVENTS}; habit reminders follow that
 * rule without going through TaskNotifier — fire now, never delay.
 *
 * ⚠️ THE BELL IS SKIPPED. `alerts.space_id` is NOT NULL and a habit belongs
 * to no board, so there is nowhere honest to write an internal row. Email and
 * push are the channels that apply.
 *
 * @package App\Services
 */
final class HabitReminderNotifier
{
    /** Preference event key — same matrix row as task reminders. */
    public const EVENT = 'reminder';

    public function __construct(
        private readonly TaskNotificationPreferences $preferences,
    ) {
    }

    public function remind(Habit $habit, string $day, string $time): void
    {
        $userId = (int) $habit->user_id;
        $title = (string) $habit->title;

        Log::info('Habit reminder due', [
            'habit_id' => (int) $habit->id,
            'user_id' => $userId,
            'day' => $day,
            'time' => $time,
        ]);

        if ($this->preferences->wants($userId, self::EVENT, 'email')) {
            $this->sendMail($userId, $title);
        }

        if ($this->preferences->wants($userId, self::EVENT, 'push')) {
            $this->sendPush($userId, $title);
        }
    }

    private function sendMail(int $userId, string $title): void
    {
        if (getConfigValue('smtp_user', '') === '') {
            Log::info('Habit reminder email skipped: no SMTP sender configured', [
                'user_id' => $userId,
            ]);

            return;
        }

        try {
            $user = app(HostDirectory::class)->user($userId);
            if ($user === null || $user['email'] === '') {
                return;
            }

            $previous = app()->getLocale();
            app()->setLocale($user['language'] ?: 'en');

            try {
                $headline = __('app.habits_reminder_headline');
                $url = function_exists('getFullUrl') ? getFullUrl('/habits') : null;
                $settingsUrl = function_exists('getFullUrl')
                    ? getFullUrl('/account/notifications')
                    : null;

                $subject = __('app.notify_subject', [
                    'event' => $headline,
                    'title' => $title,
                ]);

                $html = view('app.emails.notification', [
                    'name' => $user['name'],
                    'headline' => $headline,
                    'title' => $title,
                    'actorName' => '',
                    'url' => $url,
                    'settingsUrl' => $settingsUrl,
                ])->render();

                $altBody = $headline . ': ' . $title
                    . ($url !== null ? "\n" . $url : '')
                    . "\n\n" . __('app.notify_email_footer', ['app' => config('app.name')])
                    . ' ' . __('app.notify_email_manage', ['app' => config('app.name')]);

                app(HostMailer::class)->send(
                    $user['email'],
                    $subject,
                    $html,
                    $user['name'] ?: null,
                    $altBody,
                    (string) config('app.name'),
                );
            } finally {
                app()->setLocale($previous);
            }
        } catch (Throwable $e) {
            // Same bargain as TaskNotifier: telling somebody must never fail
            // the claim that already recorded the send.
            Log::error('Habit reminder email failed', [
                'user_id' => $userId,
                'error' => $e->getMessage(),
            ]);
        }
    }

    private function sendPush(int $userId, string $title): void
    {
        try {
            $devices = PushDevice::query()->where('user_id', $userId)->get();
            if ($devices->isEmpty()) {
                return;
            }

            $user = app(HostDirectory::class)->user($userId);
            $locale = $user['language'] ?? 'en';
            $previous = app()->getLocale();
            app()->setLocale($locale);

            try {
                $pushTitle = __('app.habits_reminder_headline');
                $sender = app(PushSender::class);

                foreach ($devices as $device) {
                    $result = $sender->send($device, $pushTitle, $title, [
                        'event' => self::EVENT,
                        'path' => '/habits',
                    ]);

                    if ($result === PushResult::UNREGISTERED) {
                        $device->delete();
                    }
                }
            } finally {
                app()->setLocale($previous);
            }
        } catch (Throwable $e) {
            Log::error('Habit reminder push failed', [
                'user_id' => $userId,
                'error' => $e->getMessage(),
            ]);
        }
    }
}
