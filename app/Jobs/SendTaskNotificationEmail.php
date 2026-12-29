<?php

namespace App\Jobs;

use App\Contracts\HostDirectory;
use App\Contracts\HostMailer;
use App\Jobs\BaseJob;
use App\Jobs\Middleware\ActsInTenants;
use App\Models\Task;
use App\Services\TaskAccessService;
use RuntimeException;

/**
 * One task notification, by mail, to one admin who has not said no.
 *
 * ⚠️ MAIL IS THE DEFAULT, NOT AN OPT-IN — see
 * {@see \App\Services\TaskNotificationPreferences::defaults()}. Two
 * things follow: this job runs for practically every event on the instance, and
 * the body it renders MUST carry the notice saying where to switch it off.
 *
 * ⚠️ QUEUED, NEVER INLINE. This is reached from the middle of a comment or an
 * assignment, and one recipient with a slow mail server would otherwise hold
 * the request that wrote the task. The bell row is written synchronously
 * because it is a local INSERT; SMTP is not.
 *
 * ⚠️ THE ACCESS CHECK IS REPEATED HERE. {@see \App\Services\TaskNotifier}
 * already refused to queue this for anybody who could not read the space, but a
 * job sits in a table for as long as the queue is behind, and a membership
 * revoked in between must stop the mail. Cheap, and it is the last gate before
 * a task title leaves the building.
 *
 * @package App\Jobs
 */
class SendTaskNotificationEmail extends BaseJob
{
    /** @var string */
    public $queue = 'notifications';

    /** @var int */
    public $tries = 3;

    /** @var int */
    public $timeout = 60;

    /** @var array<int> */
    public $backoff = [30, 120, 300];

    /**
     * @param int $adminId Who is being told.
     * @param int $spaceId The board the news belongs to; what access is checked against.
     * @param string $event One of TaskNotificationPreferences::EVENTS.
     * @param int|null $taskId Null for space-level news (`added_to_space`).
     * @param string $subjectLine The task's title, or the board's or note's name.
     * @param string $actorName Who caused it; empty when nobody did.
     * @param string|null $linkPath Where the mail points, when it is not a task.
     *        ⚠️ DECLARED WITH A DEFAULT, and that is load-bearing: jobs
     *        serialised before this parameter existed are unserialised without
     *        running the constructor, so a property with no default would be
     *        uninitialised and every mail queued across the deploy would die on
     *        a typed-property error.
     */
    public function __construct(
        private int $adminId,
        private int $spaceId,
        private string $event,
        private ?int $taskId,
        private string $subjectLine,
        private string $actorName = '',
        private ?string $linkPath = null
    ) {
    }

    /**
     * Read as the recipient — see {@see ActsInTenants}.
     *
     * @return array<int, object>
     */
    public function middleware(): array
    {
        return [ActsInTenants::forUser($this->adminId)];
    }

    /**
     * @param TaskAccessService $access
     * @return void
     */
    public function handle(TaskAccessService $access): void
    {
        if (!$access->canView($this->spaceId, $this->adminId)) {
            $this->log('Task notification email dropped: recipient can no longer read the space', 'info', [
                'user_id' => $this->adminId,
                'space_id' => $this->spaceId,
            ]);

            return;
        }

        // A task deleted between the event and the worker has no mail worth
        // sending — the link would 404 and the title is news about nothing.
        if ($this->taskId !== null && Task::find($this->taskId) === null) {
            return;
        }

        // ⚠️ An instance with no SMTP sender is not a mail failure per event.
        // The transport still sets a From from `smtp_user` with PHPMailer in
        // exception mode, so an unset one fails inside Mailer — which
        // answers false, which this job turns into a throw — and with mail on
        // by default that would be one failed job for every assignment and
        // every comment. The guard is what keeps that a skip.
        if (getConfigValue('smtp_user', 'SMTP_USER', '') === '') {
            $this->log('Task notification email skipped: no SMTP sender configured', 'info', [
                'user_id' => $this->adminId,
                'event' => $this->event,
            ]);

            return;
        }

        // ⚠️ THE LANGUAGE AND THE `?:` NAME FALLBACK BOTH LIVE IN
        // HostDirectory NOW, with the reasons this block used to carry: sqlite
        // answers a SELECT naming a column it does not have with a string
        // literal rather than an error, so `language_preference` is genuinely
        // absent on a fixture that never added it, and English is the right
        // answer there rather than an ErrorException that loses the mail.
        $admin = app(HostDirectory::class)->user($this->adminId);

        if ($admin === null || $admin['email'] === '') {
            return;
        }

        $this->mail(
            $admin['email'],
            $admin['name'],
            $admin['language']
        );
    }

    /**
     * @param string $to
     * @param string $name
     * @param string $locale
     * @return void
     */
    private function mail(string $to, string $name, string $locale): void
    {
        $previousLocale = app()->getLocale();
        app()->setLocale($locale);

        try {
            $headline = __('app.notify_event_' . $this->event);
            // ⚠️ A PATH HANDED IN WINS over the task one. News about a note
            // carries no task id at all — it is space-level, like being added
            // to a board — and a mail about a note that linked nowhere would
            // name a page the reader then has to go and find.
            $path = $this->linkPath ?? ($this->taskId !== null
                ? '/items/' . $this->taskId . '/open'
                : null);
            $url = $path !== null && function_exists('getFullUrl')
                ? getFullUrl($path)
                : null;
            // Where the recipient goes to stop these. Email is on by default —
            // see TaskNotificationPreferences::defaults() — so this address is
            // the opt-out, and the body must carry the sentence with or without
            // it (getFullUrl() is absent from some console bootstraps).
            $settingsUrl = function_exists('getFullUrl')
                ? getFullUrl('/account/notifications')
                : null;

            $subject = __('app.notify_subject', [
                'event' => $headline,
                'title' => $this->subjectLine,
            ]);

            $html = view('app.emails.notification', [
                'name' => $name,
                'headline' => $headline,
                'title' => $this->subjectLine,
                'actorName' => $this->actorName,
                'url' => $url,
                'settingsUrl' => $settingsUrl,
            ])->render();

            $altBody = $headline . ': ' . $this->subjectLine
                . ($url !== null ? "\n" . $url : '')
                . "\n\n" . __('app.notify_email_footer', ['app' => config('app.name')])
                . ' ' . __('app.notify_email_manage', ['app' => config('app.name')])
                . ($settingsUrl !== null ? "\n" . $settingsUrl : '');
            $fromName = (string) config('app.name');
        } finally {
            // Restored before the send, so a throw cannot leave the worker in
            // the recipient's language for every job after this one.
            app()->setLocale($previousLocale);
        }

        // ⚠️ THE false IS TURNED BACK INTO A THROW, because this job's retry
        // depends on it: PHPMailer used to raise here, and a send that fails
        // quietly is a notification nobody is told was lost.
        if (!app(HostMailer::class)->send($to, $subject, $html, $name, $altBody, $fromName)) {
            throw new RuntimeException('Task notification mail was not accepted for ' . $to);
        }
    }

    /**
     * @return array<int, string>
     */
    public function tags(): array
    {
        return ['tasks', 'notification', 'email', $this->event];
    }
}
