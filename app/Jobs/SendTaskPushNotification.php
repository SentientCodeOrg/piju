<?php

namespace App\Jobs;

use App\Contracts\HostDirectory;
use App\Contracts\PushResult;
use App\Contracts\PushSender;
use App\Jobs\Middleware\ActsInTenants;
use App\Models\PushDevice;
use App\Models\Task;
use App\Services\TaskAccessService;

/**
 * One task notification, by push, to every device one person has paired.
 *
 * ⚠️ THE ACCESS CHECK IS REPEATED HERE, exactly as it is in
 * {@see SendTaskNotificationEmail}, and for a reason a phone makes sharper. A
 * job sits in the table for as long as the queue is behind, and a membership
 * revoked in between must stop the notification — but a push is worse than a
 * late mail, because it puts the task's title on a LOCK SCREEN, where it is
 * read by whoever is holding the phone and cannot be recalled. This is the
 * last gate before a title leaves the building.
 *
 * ⚠️ ONE JOB PER PERSON, NOT PER DEVICE. The access check, the task lookup and
 * the recipient lookup are per-person questions; asking them once per handset
 * would multiply the work by however many devices somebody owns, and a
 * membership revoked mid-fan-out would be honoured for some of their devices
 * and not others. The per-device loop is inside {@see handle()}, after every
 * decision has been made once.
 *
 * ⚠️ A DEAD TOKEN IS DEREGISTERED RATHER THAN RETRIED, which is the entire
 * reason {@see PushResult} has three cases instead of two. An uninstalled app
 * leaves a registration behind that both APNs and FCM will reject forever;
 * retrying it means every future notification to that person carries a
 * guaranteed failure, and the row never goes away on its own. Deleting on
 * `UNREGISTERED` is what stops the registry accumulating dead handsets.
 *
 * ⚠️ AND THE JOB DOES NOT FAIL WHEN A SEND FAILS. `$this->fail()` on a
 * transport error would put the whole person's notification in `failed_jobs`
 * even though other devices may have received it; the retry would then send
 * again to those. Individual failures are logged and left for the next
 * notification, because a push is news that goes stale — a reminder retried
 * twenty minutes later is worse than one not sent.
 *
 * @package App\Jobs
 */
class SendTaskPushNotification extends BaseJob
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
     * The devices a retry is for, or null on the first run.
     *
     * ⚠️ THIS IS WHAT MAKES A RETRY POSSIBLE AT ALL WITHOUT SENDING TWICE.
     * `$tries` and `$backoff` above were inert: a FAILED send was logged and
     * the job then completed normally, so a provider token that had expired,
     * an APNs outage or a timeout dropped every notification in flight and left
     * `failed_jobs` empty — the shape AGENTS.md describes, where the healthy
     * screen and the broken screen are the same screen. Releasing the whole job
     * instead would have re-notified every handset that already rang, so the
     * release narrows it to the ones that did not.
     *
     * ⚠️ DECLARED WITH A DEFAULT, for the reason `$linkPath` is: a job
     * serialised before this property existed is unserialised WITHOUT running
     * the constructor.
     *
     * @var array<int>|null
     */
    public ?array $onlyDeviceIds = null;

    /**
     * @param int         $userId      Who is being told.
     * @param int         $spaceId     The board the news belongs to; what access is checked against.
     * @param string      $event       One of TaskNotificationPreferences::EVENTS.
     * @param int|null    $taskId      Null for space-level news.
     * @param string      $subjectLine The task's title, or the board's or note's name.
     * @param string      $actorName   Who caused it; empty when nobody did.
     * @param string|null $linkPath    Where the notification points, when it is not a task.
     *        ⚠️ DECLARED WITH A DEFAULT for the reason
     *        {@see SendTaskNotificationEmail} gives: a job serialised before a
     *        parameter existed is unserialised WITHOUT running the
     *        constructor, so an uninitialised typed property would kill every
     *        notification queued across the deploy.
     * @param string|null $tag         A reminder's tag (`piju.r.…`), computed from the
     *        CLAIMED task; a device whose fresh report holds it rings it locally
     *        and is skipped. Defaulted for the same deploy-serialisation reason.
     */
    public function __construct(
        private int $userId,
        private int $spaceId,
        private string $event,
        private ?int $taskId,
        private string $subjectLine,
        private string $actorName = '',
        private ?string $linkPath = null,
        private ?string $tag = null
    ) {
    }

    /**
     * Read as the recipient — see {@see ActsInTenants}.
     *
     * @return array<int, object>
     */
    public function middleware(): array
    {
        return [ActsInTenants::forUser($this->userId)];
    }

    /**
     * @param TaskAccessService $access
     * @param PushSender        $sender
     * @return void
     */
    public function handle(TaskAccessService $access, PushSender $sender): void
    {
        if (!$access->canView($this->spaceId, $this->userId)) {
            $this->log('Task push dropped: recipient can no longer read the space', 'info', [
                'user_id' => $this->userId,
                'space_id' => $this->spaceId,
            ]);

            return;
        }

        // A task deleted between the event and the worker is news about
        // nothing, and the payload would send the app to a screen that 404s.
        if ($this->taskId !== null && Task::find($this->taskId) === null) {
            return;
        }

        $devices = PushDevice::where('user_id', $this->userId)
            ->when(
                is_array($this->onlyDeviceIds),
                fn ($query) => $query->whereIn('id', $this->onlyDeviceIds ?? [])
            )
            ->get();

        // A phone that scheduled this very reminder locally, and said so
        // within the last 48 h, rings it itself — a push would ring it twice.
        if ($this->tag !== null) {
            $devices = $devices->reject(function (PushDevice $device): bool {
                $held = is_array($device->local_reminders)
                    && in_array($this->tag, $device->local_reminders, true)
                    && $device->local_reminders_at?->gt(now()->subHours(48));

                if ($held) {
                    $this->log('Task push skipped: held locally', 'info', [
                        'device_id' => (int) $device->id,
                        'user_id' => $this->userId,
                    ]);
                }

                return $held;
            });
        }

        if ($devices->isEmpty()) {
            return;
        }

        // ⚠️ THE READER'S OWN LANGUAGE, resolved once. A push is the one
        // channel with no "view in browser" escape hatch — whatever language
        // it arrives in is the one it is read in.
        $user = app(HostDirectory::class)->user($this->userId);
        $locale = $user['language'] ?? 'en';

        $previous = app()->getLocale();
        app()->setLocale($locale);

        // Hoisted out of the try, so that a throw between here and the loop
        // cannot leave `retryFailed()` reading a variable that was never set.
        $failed = [];

        try {
            $title = __('app.notify_event_' . $this->event);
            $body = $this->actorName === ''
                ? $this->subjectLine
                : $this->actorName . ' — ' . $this->subjectLine;

            foreach ($devices as $device) {
                if ($this->deliver($sender, $device, $title, $body) === PushResult::FAILED) {
                    $failed[] = (int) $device->id;
                }
            }
        } finally {
            app()->setLocale($previous);
        }

        $this->retryFailed($failed);
    }

    /**
     * Put the handsets that did not ring back on the queue, and nothing else.
     *
     * ⚠️ ONE DEVICE'S TRANSPORT FAILURE STILL MUST NOT COST THE OTHERS THEIR
     * NOTIFICATION — that is why this narrows rather than throwing. Throwing
     * would fail the whole job, and the retry would re-send to every handset
     * that already rang; a person with a phone and a tablet would get one
     * notification twice because the other device timed out.
     *
     * ⚠️ AND THE LAST ATTEMPT SAYS SO AT `error`. A push nobody is watching
     * that has now been given up on is exactly what `/system/jobs` is for.
     *
     * @param array<int> $failed
     * @return void
     */
    private function retryFailed(array $failed): void
    {
        if ($failed === []) {
            return;
        }

        if ($this->attempts() >= $this->tries) {
            $this->log('Push gave up after every retry; the devices stay registered', 'error', [
                'device_ids' => $failed,
                'user_id' => $this->userId,
                'event' => $this->event,
                'attempts' => $this->attempts(),
            ]);

            return;
        }

        $this->onlyDeviceIds = $failed;

        $this->release($this->backoff[$this->attempts() - 1] ?? (int) end($this->backoff));
    }

    /**
     * Send to one device, and act on what the platform said.
     *
     * @param PushSender $sender
     * @param PushDevice $device
     * @param string     $title
     * @param string     $body
     * @return PushResult What the platform said, so the caller can retry it.
     */
    private function deliver(PushSender $sender, PushDevice $device, string $title, string $body): PushResult
    {
        // ⚠️ IDS ONLY, NEVER CONTENT, in the data payload. It is stored by the
        // OS and readable by anything that can read the app's notification
        // record; the title and body are already as much as belongs on a lock
        // screen, and the app fetches the rest through the API once opened.
        $result = $sender->send($device, $title, $body, [
            'event' => $this->event,
            'task_id' => $this->taskId,
            'space_id' => $this->spaceId,
            'path' => $this->linkPath,
            'tag' => $this->tag,
        ]);

        if ($result === PushResult::UNREGISTERED) {
            $device->delete();

            $this->log('Push device deregistered: the platform says the token is dead', 'info', [
                'device_id' => (int) $device->id,
                'user_id' => $this->userId,
            ]);

            return $result;
        }

        if ($result === PushResult::FAILED) {
            // Logged, not thrown — see the class docblock on why one device's
            // transport failure must not fail the whole person's notification.
            // {@see self::retryFailed()} is what gives it another go.
            $this->log('Push send failed; the device stays registered', 'warning', [
                'device_id' => (int) $device->id,
                'user_id' => $this->userId,
                'event' => $this->event,
            ]);
        }

        return $result;
    }
}
