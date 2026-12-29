<?php

/**
 * System › Jobs: whether the background half of the product is running.
 *
 * ⚠️ THE LOG PAGE NEXT DOOR ANSWERS "WHAT WENT WRONG" AND CANNOT ANSWER THIS.
 * A scheduler that is not running writes nothing to the log, and a queue with
 * no worker on it raises nothing either — so for the two failures that silence
 * the whole of this product's background work, the healthy screen and the
 * broken screen were the same screen.
 *
 * ⚠️ AND THE SERVER RENDERER IS HERE FOR THE SAME REASON THE PUSH CARD IS.
 * It is a fourth daemon whose death changes nothing anybody can see: the
 * sign-in host keeps serving, because {@see \App\Support\Ssr\BoundedGateway}
 * falls through to client rendering, so Docker, Traefik and `/up` all read
 * healthy while eight pages paint a blank frame first. See
 * {@see \App\Services\System\SsrHealth}.
 *
 * ⚠️ TWO VERBS, AND BOTH ARE RECORDED. Retrying a failed job runs a
 * side-effecting operation again — a notification sent twice, mail delivered
 * twice — and forgetting one throws away the only record that it was ever
 * attempted. Neither is reversible in any useful sense, so both go through
 * {@see \App\Services\SystemAudit} like every other verb in this section.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Services\System\Pager;
use App\Services\System\PushHealth;
use App\Services\System\QueueHealth;
use App\Services\System\ScheduleHealth;
use App\Services\System\SsrHealth;
use App\Services\SystemAudit;
use App\Support\Formatter;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Inertia\Response as InertiaResponse;

class SystemJobsController extends Controller
{
    use RendersSystemScreen;

    public function __construct(
        private readonly ScheduleHealth $schedule,
        private readonly QueueHealth $queue,
        private readonly PushHealth $push,
        private readonly SsrHealth $ssr,
        private readonly SystemAudit $audit
    ) {
    }

    /**
     * GET /system/jobs
     *
     * ⚠️ EVERY SENTENCE IS BUILT HERE, NEVER IN THE BROWSER. `System/Jobs` is a
     * Tier A view (`resources/js/ui/system/JobsView.tsx`) that reads no
     * translator — the queue cards, the push state, the schedule chips and the
     * failed-job rows all arrive as the finished words `jobs.blade.php` used to
     * print, never as a key or a raw timestamp.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function show(Request $request): InertiaResponse
    {
        $tasks = $this->schedule->rows();

        // ⚠️ THE SCHEDULE IS NOT PAGED AND MUST NOT BE. It is a dozen rows that
        // come from `Schedule::events()` rather than from a table, and the one
        // question it answers — is anything late — is answered by seeing all of
        // them at once. Only the failed jobs grow without bound.
        $pager = Pager::from($request->query('page'));

        $failed = $this->queue->failed($pager->offset());

        $pager = $pager->withMatched($failed['total']);

        $pending = $this->queue->pending();
        $batches = $this->queue->batches();
        // ⚠️ THE ONE FAILURE THIS PAGE COULD NOT SEE. Everything above answers
        // "is the background half running"; with no push credentials
        // configured it is running perfectly and delivering nothing, because
        // the fallback driver answers SENT to every notification. See
        // {@see PushHealth} for why the handset count is beside it.
        $push = $this->push->rows();
        // ⚠️ THE FOURTH DAEMON, AND THE ONE NOTHING ELSE ON THIS BOX WATCHES.
        // See {@see SsrHealth} for why "not asked" is a third state rather
        // than a bad "unhealthy".
        $ssr = $this->ssr->rows();
        $late = $this->schedule->lateCount($tasks);
        $failedTotal = $failed['total'];

        // ⚠️ THE CLOSEST THING THERE IS TO A WORKER HEARTBEAT, drawn as
        // `jobs.blade.php`'s own `@if`/`@elseif` did: stale beats quiet, and an
        // empty-but-not-stale queue says nothing at all.
        //
        // ⚠️ ALL THREE COUNTS, NOT JUST `pending`. On the database driver
        // `pending` already counts every row, delayed and reserved included,
        // so this was equivalent to checking it alone; on redis `pending` is
        // the ready list ONLY (see QueueHealth::pendingFromRedis()), and a
        // queue holding nothing ready but something delayed for later is not
        // "quiet" the same way — it is working exactly as asked.
        $queueHint = null;
        if ($pending['stale']) {
            $queueHint = __('app.system_jobs_stale', ['minutes' => QueueHealth::STALE_MINUTES]);
        } elseif ($pending['pending'] === 0 && $pending['delayed'] === 0 && $pending['reserved'] === 0) {
            $queueHint = __('app.system_jobs_queue_quiet');
        } elseif (!$pending['age_tracked'] && $pending['pending'] > 0) {
            // ⚠️ A REAL, EXACTLY-COUNTED BACKLOG WHOSE AGE THIS PAGE CANNOT
            // READ — see QueueHealth's own class header. Saying nothing here
            // would read as the ready-list backlog being fine; saying "stale"
            // would be a guess this driver cannot make.
            $queueHint = __('app.system_jobs_age_not_tracked_hint');
        }

        $batchesHint = ($batches['running'] > 0 || $batches['with_failures'] > 0)
            ? __('app.system_jobs_batches', [
                'running' => $batches['running'],
                'failed' => $batches['with_failures'],
            ])
            : null;

        $pushHint = null;
        if ($push['unreachable'] > 0) {
            $pushHint = trans_choice(
                'app.system_jobs_push_unreachable',
                $push['unreachable'],
                ['count' => $push['unreachable']]
            );
        } elseif ($push['configured'] === 0) {
            $pushHint = __('app.system_jobs_push_none');
        }

        // ⚠️ THE SENTENCE IS CHOSEN FROM THE FIRST THING THAT IS WRONG, not
        // assembled from all of them: with SSR switched off there is no useful
        // thing to say about the bundle, and with no bundle on disk there is
        // nothing to say about a port nobody dialled.
        $ssrRenderer = match (true) {
            !$ssr['enabled'] => __('app.system_jobs_ssr_off'),
            $ssr['healthy'] === null => __('app.system_jobs_ssr_unasked'),
            $ssr['healthy'] => __('app.system_jobs_ssr_answering'),
            default => __('app.system_jobs_ssr_silent'),
        };

        $ssrHint = match (true) {
            !$ssr['enabled'] => __('app.system_jobs_ssr_disabled'),
            !$ssr['bundle'] => __('app.system_jobs_ssr_no_bundle'),
            $ssr['healthy'] === false => __('app.system_jobs_ssr_down'),
            $ssr['healthy'] === null => __('app.system_jobs_ssr_unasked_hint'),
            default => null,
        };

        $taskRows = array_map(static function (array $task): array {
            // ⚠️ NEVER AND LATE ARE MUTUALLY EXCLUSIVE, exactly as the Blade
            // page's `@if`/`@elseif` drew them — a task that has never run is
            // not additionally "late".
            $chips = [];

            if ($task['never']) {
                $chips[] = __('app.system_jobs_never');
            } elseif ($task['late']) {
                $chips[] = __('app.system_jobs_late');
            }

            if ($task['consecutive_failures'] > 1) {
                $chips[] = trans_choice(
                    'app.system_jobs_failing_since',
                    $task['consecutive_failures'],
                    ['count' => $task['consecutive_failures']]
                );
            }

            return [
                'name' => $task['name'],
                'command' => ($task['command'] !== null && $task['command'] !== $task['name'])
                    ? $task['command']
                    : null,
                'expression' => $task['expression'],
                'last' => $task['last_finished_at'] === null
                    ? __('app.system_jobs_never')
                    : Formatter::date($task['last_finished_at'], true),
                'chips' => $chips,
                'outcome' => $task['last_outcome'] !== null
                    ? __('app.system_jobs_outcome_' . $task['last_outcome'])
                    : null,
                // ⚠️ THE CLASS, NEVER THE MESSAGE — the rule the audit table
                // states, and it bites harder here because this row is written
                // by a process nobody is watching.
                'lastError' => $task['last_error'],
                'took' => $task['last_duration_ms'] === null
                    ? '—'
                    : Formatter::number($task['last_duration_ms'] / 1000, 1) . 's',
                'runs' => Formatter::number($task['runs'], 0),
            ];
        }, $tasks);

        $failedRows = array_map(static function (array $job): array {
            return [
                'uuid' => $job['uuid'],
                'job' => $job['job'],
                'queue' => $job['queue'],
                'failedAt' => Formatter::date($job['failed_at'], true),
                // ⚠️ ONE LINE, NOT THE TRACE — see `QueueHealth::failed()`.
                'why' => $job['why'],
                'forgetBody' => __('app.system_jobs_forget_body', ['job' => $job['job']]),
                'forgetNote' => __('app.system_jobs_forget_note'),
            ];
        }, $failed['rows']);

        return $this->systemScreen($request, 'System/Jobs', __('app.system_jobs'), [
            'queue' => [
                'pending' => Formatter::number($pending['pending'], 0),
                'reserved' => Formatter::number($pending['reserved'], 0),
                'delayed' => Formatter::number($pending['delayed'], 0),
                // ⚠️ "NOTHING WAITING" IS ONLY SAID WHEN THAT IS KNOWN, not
                // merely when `oldest` came back null. On redis a null
                // `oldest` means no delayed or reserved entry is overdue —
                // it says nothing about a ready-list backlog, which this
                // driver cannot date at all. `age_tracked` is what tells the
                // two apart; see QueueHealth's own class header.
                'oldest' => match (true) {
                    $pending['oldest'] !== null => Formatter::date($pending['oldest'], true),
                    !$pending['age_tracked'] && $pending['pending'] > 0 => __('app.system_jobs_age_not_tracked'),
                    default => __('app.system_jobs_queue_empty'),
                },
            ],
            'queueHint' => $queueHint,
            'batchesHint' => $batchesHint,
            'push' => [
                'platforms' => array_map(static function (array $platform): array {
                    return [
                        'label' => __('app.system_jobs_push_' . $platform['platform']),
                        'state' => $platform['configured']
                            ? __('app.system_jobs_push_sending')
                            : __('app.system_jobs_push_logging'),
                        'devices' => trans_choice(
                            'app.system_jobs_push_devices',
                            $platform['devices'],
                            ['count' => $platform['devices']]
                        ),
                    ];
                }, $push['platforms']),
                'hint' => $pushHint,
            ],
            'ssr' => [
                'renderer' => $ssrRenderer,
                'bundle' => $ssr['bundle']
                    ? __('app.system_jobs_ssr_bundle_built')
                    : __('app.system_jobs_ssr_bundle_missing'),
                'hint' => $ssrHint,
            ],
            'scheduleNote' => __('app.system_jobs_schedule_note', ['minutes' => ScheduleHealth::GRACE_MINUTES]),
            'tasks' => $taskRows,
            'failed' => $failedRows,
            // ⚠️ EXACTLY THIS SHAPE, UNDER EXACTLY THIS KEY — see
            // `App\Services\System\Pager::props()`.
            'pager' => $pager->props('/system/jobs', []),
            'late' => $late,
            'failedTotal' => $failedTotal,
            'lateChip' => trans_choice('app.system_jobs_late_count', $late, ['count' => $late]),
            'failedChip' => trans_choice(
                'app.system_jobs_failed_count',
                $failedTotal,
                ['count' => $failedTotal]
            ),
            'labels' => [
                'queueHeading' => __('app.system_jobs_queue'),
                'pending' => __('app.system_jobs_pending'),
                'reserved' => __('app.system_jobs_reserved'),
                'delayed' => __('app.system_jobs_delayed'),
                'oldest' => __('app.system_jobs_oldest'),
                'pushHeading' => __('app.system_jobs_push'),
                'ssrHeading' => __('app.system_jobs_ssr'),
                'ssrRenderer' => __('app.system_jobs_ssr_renderer'),
                'ssrBundle' => __('app.system_jobs_ssr_bundle'),
                'scheduleHeading' => __('app.system_jobs_schedule'),
                'colTask' => __('app.system_jobs_col_task'),
                'colWhen' => __('app.system_jobs_col_when'),
                'colLast' => __('app.system_jobs_col_last'),
                'colOutcome' => __('app.system_jobs_col_outcome'),
                'colTook' => __('app.system_jobs_col_took'),
                'colRuns' => __('app.system_jobs_col_runs'),
                'noTasks' => __('app.system_jobs_no_tasks'),
                'failedHeading' => __('app.system_jobs_failed'),
                'colJob' => __('app.system_jobs_col_job'),
                'colQueue' => __('app.system_jobs_col_queue'),
                'colFailedAt' => __('app.system_jobs_col_failed_at'),
                'colWhy' => __('app.system_jobs_col_why'),
                'retry' => __('app.system_jobs_retry'),
                'forget' => __('app.system_jobs_forget'),
                'noFailures' => __('app.system_jobs_no_failures'),
                'cancel' => __('app.js.confirm_cancel'),
                // `Pager.tsx` is Tier A and takes these as plain labels — see
                // `App\Services\System\Pager::props()`'s own docblock for why
                // they are not part of that array.
                'pagerPrevious' => __('app.system_pager_previous'),
                'pagerNext' => __('app.system_pager_next'),
            ],
        ]);
    }

    /**
     * POST /system/jobs/retry
     *
     * ⚠️ THE ID COMES FROM THE BODY AND IS LOOKED UP BEFORE IT IS USED, not
     * passed to the command on trust. `queue:retry` takes whatever it is given
     * and reports success for an id that is not there, so a page that did not
     * check would answer "put back on the queue" over a job that had already
     * been retried by somebody else a minute earlier.
     *
     * @param Request $request
     * @return RedirectResponse
     */
    public function retry(Request $request): RedirectResponse
    {
        $job = $this->job($request);

        if ($job === null) {
            return $this->answer(__('app.system_jobs_gone'), 'error');
        }

        Artisan::call('queue:retry', ['id' => [$job['uuid']]]);

        $this->audit->product(SystemAudit::JOB_RETRIED, $job['job'], [
            'uuid' => $job['uuid'],
            'queue' => $job['queue'],
        ]);

        return $this->answer(__('app.system_jobs_retried', ['job' => $job['job']]));
    }

    /**
     * POST /system/jobs/forget
     *
     * ⚠️ THIS IS THE DESTRUCTIVE ONE. A failed job is the only record that the
     * work was ever attempted, and forgetting it is what the audit entry beside
     * it exists for.
     *
     * @param Request $request
     * @return RedirectResponse
     */
    public function forget(Request $request): RedirectResponse
    {
        $job = $this->job($request);

        if ($job === null) {
            return $this->answer(__('app.system_jobs_gone'), 'error');
        }

        Artisan::call('queue:forget', ['id' => $job['uuid']]);

        $this->audit->product(SystemAudit::JOB_FORGOTTEN, $job['job'], [
            'uuid' => $job['uuid'],
            'queue' => $job['queue'],
        ]);

        return $this->answer(__('app.system_jobs_forgotten', ['job' => $job['job']]));
    }

    /**
     * The failed job the body names, or null.
     *
     * @param Request $request
     * @return array<string, mixed>|null
     */
    private function job(Request $request): ?array
    {
        // Guarded rather than cast — `?uuid[]=` hands `input()` an array, and
        // `(string)` on one is the literal "Array" plus a warning. The rule
        // every page in this section states for its search box.
        $uuid = $request->input('uuid');

        return is_string($uuid) && $uuid !== '' ? $this->queue->findFailed($uuid) : null;
    }

    /**
     * @param string $message
     * @param string $type
     * @return RedirectResponse
     */
    private function answer(string $message, string $type = 'success'): RedirectResponse
    {
        $this->setFlashMessage($message, $type);

        return redirect('/system/jobs');
    }
}
