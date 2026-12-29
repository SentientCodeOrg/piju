<?php

namespace App\Jobs;

use App\Contracts\HostDirectory;
use App\Contracts\HostMailer;
use App\Jobs\BaseJob;
use App\Jobs\Middleware\ActsInTenants;
use App\Models\Task;
use App\Services\TaskAccessService;
use App\Services\TaskNotificationBatch;
use RuntimeException;

/**
 * One reader's held notifications, as a single message.
 *
 * ⚠️ THE SIBLING OF {@see SendTaskNotificationEmail}, and everything true of
 * that one is true here: it is queued rather than inline, it re-checks access
 * when it runs, and its body carries the line saying where to switch this off.
 * What differs is that it carries MANY items and that the reader asked for them
 * to arrive together.
 *
 * ⚠️ THE ACCESS CHECK IS PER ITEM, not per message. A reader can be a member of
 * one board and have been removed from another between the comment and the
 * sweep, and a summary is exactly the shape where one stale line would leak a
 * title from a board they can no longer open.
 *
 * ⚠️ AND AN EMPTY SUMMARY IS NOT SENT. Every item may have been filtered — the
 * boards revoked, the tasks binned — and a mail saying nothing happened is
 * worse than no mail, because the reader will go and look.
 *
 * @package App\Jobs
 */
class SendBatchedTaskNotificationEmail extends BaseJob
{
    /** @var string */
    public $queue = 'notifications';

    /** @var int */
    public $tries = 3;

    /** @var int */
    public $timeout = 120;

    /** @var array<int> */
    public $backoff = [30, 120, 300];

    /**
     * @param int $adminId Who is being told.
     * @param array<int, array<string, mixed>> $items Each with `space_id`,
     *        `event`, `task_id`, `subject_line`, `actor_name`, `link_path`.
     *        ⚠️ THE PAYLOAD AND NOT THE ROW IDS. The rows are deleted by the
     *        sweep the moment this is queued, so a job carrying ids would
     *        summarise nothing by the time it ran — and the point of copying
     *        the title in at hold() time is that it survives a rename.
     * @param int $alsoWaiting How many were left out of this message because
     *        the sweep would not summarise more than
     *        {@see TaskNotificationBatch::MAX_ITEMS}. Nought normally.
     */
    public function __construct(
        private int $adminId,
        private array $items,
        private int $alsoWaiting = 0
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
        // Same bargain the single mail makes: an instance with no SMTP sender
        // is not a mail failure per sweep. See SendTaskNotificationEmail.
        if (getConfigValue('smtp_user', 'SMTP_USER', '') === '') {
            $this->log('Batched task notification skipped: no SMTP sender configured', 'info', [
                'user_id' => $this->adminId,
            ]);

            return;
        }

        $lines = $this->readable($access);

        if ($lines === []) {
            return;
        }

        // The language default and the `?:` name fallback are HostDirectory's
        // now — see SendTaskNotificationEmail for why both matter under sqlite.
        $admin = app(HostDirectory::class)->user($this->adminId);

        if ($admin === null || $admin['email'] === '') {
            return;
        }

        $this->mail(
            $admin['email'],
            $admin['name'],
            $admin['language'],
            $lines
        );
    }

    /**
     * The items this reader may still be told about, in order.
     *
     * @param TaskAccessService $access
     * @return array<int, array<string, mixed>>
     */
    private function readable(TaskAccessService $access): array
    {
        $lines = [];
        $seenSpaces = [];

        foreach ($this->items as $item) {
            $spaceId = (int) ($item['space_id'] ?? 0);

            // ⚠️ CACHED PER SPACE, not per item. A summary of forty comments on
            // one board would otherwise ask the access service the same
            // question forty times inside one job.
            if (!array_key_exists($spaceId, $seenSpaces)) {
                $seenSpaces[$spaceId] = $access->canView($spaceId, $this->adminId);
            }

            if (!$seenSpaces[$spaceId]) {
                continue;
            }

            $taskId = $item['task_id'] === null ? null : (int) $item['task_id'];

            // A task binned between the event and the sweep has no line worth
            // drawing: the link would 404 and the title is news about nothing.
            if ($taskId !== null && Task::find($taskId) === null) {
                continue;
            }

            $lines[] = $item;
        }

        return $lines;
    }

    /**
     * @param string $to
     * @param string $name
     * @param string $locale
     * @param array<int, array<string, mixed>> $lines
     * @return void
     */
    private function mail(string $to, string $name, string $locale, array $lines): void
    {
        $previousLocale = app()->getLocale();
        app()->setLocale($locale);

        try {
            $rows = [];

            foreach ($lines as $item) {
                $taskId = $item['task_id'] === null ? null : (int) $item['task_id'];
                $path = ($item['link_path'] ?? null) ?: ($taskId !== null
                    ? '/items/' . $taskId . '/open'
                    : null);

                $rows[] = [
                    'headline' => (string) __('app.notify_event_' . $item['event']),
                    'title' => (string) $item['subject_line'],
                    'actorName' => (string) ($item['actor_name'] ?? ''),
                    'url' => $path !== null && function_exists('getFullUrl') ? getFullUrl($path) : null,
                ];
            }

            $settingsUrl = function_exists('getFullUrl')
                ? getFullUrl('/account/notifications')
                : null;

            $subject = __('app.notify_batch_subject', ['count' => count($rows)]);

            $html = view('app.emails.notification-batch', [
                'name' => $name,
                'rows' => $rows,
                'alsoWaiting' => $this->alsoWaiting,
                'settingsUrl' => $settingsUrl,
            ])->render();

            $altBody = $this->plain($rows, $settingsUrl);
            $fromName = (string) config('app.name');
        } finally {
            // Restored before the send, so a throw cannot leave the worker in
            // the recipient's language for every job after this one.
            app()->setLocale($previousLocale);
        }

        // ⚠️ THE false IS TURNED BACK INTO A THROW — see the single-mail job.
        if (!app(HostMailer::class)->send($to, $subject, $html, $name, $altBody, $fromName)) {
            throw new RuntimeException('Batched task notification mail was not accepted for ' . $to);
        }
    }

    /**
     * @param array<int, array<string, mixed>> $rows
     * @param string|null $settingsUrl
     * @return string
     */
    private function plain(array $rows, ?string $settingsUrl): string
    {
        $body = '';

        foreach ($rows as $row) {
            $body .= '- ' . $row['headline'] . ': ' . $row['title']
                . ($row['url'] !== null ? "\n  " . $row['url'] : '') . "\n";
        }

        if ($this->alsoWaiting > 0) {
            $body .= "\n" . __('app.notify_batch_more', ['count' => $this->alsoWaiting]) . "\n";
        }

        return $body . "\n" . __('app.notify_email_footer', ['app' => config('app.name')])
            . ' ' . __('app.notify_email_manage', ['app' => config('app.name')])
            . ($settingsUrl !== null ? "\n" . $settingsUrl : '');
    }
}
