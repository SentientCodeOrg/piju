<?php

/**
 * System › Overview: whether anything under this section is broken, and
 * whether anything is waiting for a decision.
 *
 * ⚠️ THIS IS NOT `/system/usage`. That page answers "is anybody using this
 * product" — counts, dates, the names of colleagues, deliberately access-
 * scoped to nothing a customer must ever see once billing lands. This page
 * answers a different question a superadmin had no single place to ask: is
 * the background half of the product running, and is anything sitting in a
 * queue waiting for a human. Ten pages lived under `/system` with no index
 * between them, so arriving here meant the rail or a bookmark, and there was
 * nowhere that said "nothing needs you" or pointed at the one thing that did.
 *
 * ⚠️ IT REUSES {@see \App\Http\Controllers\SystemJobsController}'S SERVICES
 * AND CONTRADICTS NONE OF ITS WORDING, on purpose. `ScheduleHealth`,
 * `QueueHealth`, `PushHealth` and `SsrHealth` are the same four services that
 * page already reads; this controller does not re-derive "stale" or "quiet"
 * or the SSR three-state, it asks the same questions those methods already
 * answer and picks one short sentence per card. `/system/jobs` is where the
 * detail lives — the failed rows, the exception line, the retry/forget verbs
 * — this page's whole job is to say THAT something needs attention and point
 * at the page that has the rest. A superadmin who cannot tell whether the two
 * pages agree stops trusting either of them.
 *
 * ⚠️ FIVE CARDS, ALWAYS FIVE, IN A FIXED ORDER. A dashboard that hides a row
 * when it happens to be healthy is a dashboard nobody can read as "nothing is
 * missing" — the empty state and the "I forgot to check" state look
 * identical. Every card renders, whether the news is good or not; only the
 * ALERTS list is allowed to be empty, and it is empty on purpose on a healthy
 * install (the screen draws `allClear` instead).
 *
 * ⚠️ AND THE PAGE MUST NOT CREATE THE VERY USE IT WOULD BE COUNTING. This
 * route sits in the `superadmin` group behind `withoutMiddleware(SeedTasksDemoSpace::class)`
 * — see the comment above that group in routes/app.php. A landing page that
 * seeded a demo board on every superadmin's first visit would be lying about
 * whether the product is idle, on the one screen whose job is to say so
 * honestly. `SystemOverviewTest` asserts a superadmin who has never opened
 * this page leaves it with the same space count they arrived with.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Services\BugReports\BugReportService;
use App\Services\NonprofitWaivers;
use App\Services\OrphanedSpaces;
use App\Services\OrphanedWorkspaces;
use App\Services\System\PushHealth;
use App\Services\System\QueueHealth;
use App\Services\System\ScheduleHealth;
use App\Services\System\SsrHealth;
use App\Support\Formatter;
use App\Support\Tenancy\Waivers;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class SystemOverviewController extends Controller
{
    use RendersSystemScreen;

    public function __construct(
        private readonly ScheduleHealth $schedule,
        private readonly QueueHealth $queue,
        private readonly PushHealth $push,
        private readonly SsrHealth $ssr,
        private readonly OrphanedSpaces $orphanedSpaces,
        private readonly OrphanedWorkspaces $orphanedWorkspaces,
        private readonly NonprofitWaivers $waivers,
        private readonly BugReportService $bugs,
    ) {
    }

    /**
     * GET /system
     *
     * ⚠️ EVERY SENTENCE IS BUILT HERE, NEVER IN THE BROWSER, the same rule
     * `SystemJobsController::show()` states for `System/Jobs`: `System/Overview`
     * is a Tier A view that reads no translator of its own.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function show(Request $request): InertiaResponse
    {
        $tasks = $this->schedule->rows();
        $late = $this->schedule->lateCount($tasks);

        $pending = $this->queue->pending();
        // ⚠️ ONLY `total` IS READ FROM THIS. `QueueHealth::failed()` has no
        // count-only method, and its `total` is a separate `count(*)` query
        // rather than `count($rows)` — see the class's own docblock — so
        // calling it with no offset and discarding the page of rows it hands
        // back still gives the right number rather than one capped at
        // `QueueHealth::LIMIT`.
        $failedTotal = $this->queue->failed()['total'];

        $push = $this->push->rows();
        $ssr = $this->ssr->rows();

        // ⚠️ THE SAME QUEUE {@see \App\Http\Controllers\SystemNonprofitsController::show()}
        // COUNTS, ASKED THE SAME WAY: read the whole queue and filter for
        // `Waivers::PENDING`, because `NonprofitWaivers` has no count-only
        // method either and a superadmin's own decision (granted, refused) is
        // not "waiting" any more.
        $pendingWaivers = count(array_filter(
            $this->waivers->queue(),
            static fn (array $row): bool => $row['status'] === Waivers::PENDING
        ));

        // ⚠️ `matched`, NEVER `count($rows)`. Both services cap what they
        // return at their own page size and carry the true total on this key
        // — see OrphanedSpaces::all()'s and OrphanedWorkspaces::all()'s own
        // docblocks. Counting the array would under-report a backlog past the
        // first page as exactly "fifty", for ever.
        $orphanedSpaces = $this->orphanedSpaces->all()['matched'];
        $orphanedWorkspaces = $this->orphanedWorkspaces->all()['matched'];

        // ⚠️ "ON AND NOT ANSWERING", NOT MERELY `healthy === false`. SSR has a
        // third state — see SsrHealth's own docblock — and `healthy` is only
        // ever `false` once the gateway actually dialled and got nothing back
        // (`rows()`'s `asks` gate is what keeps a switched-off or bundle-less
        // install out of this branch), so no separate `enabled` check is
        // needed here beyond reading `healthy` itself.
        $ssrDown = $ssr['healthy'] === false;

        $cards = [
            [
                'label' => __('app.system_overview_scheduler'),
                'value' => $late === 0
                    ? __('app.system_overview_ok')
                    : trans_choice('app.system_overview_late', $late, ['count' => $late]),
            ],
            [
                'label' => __('app.system_overview_queue'),
                // ⚠️ THE SAME PRIORITY `SystemJobsController::show()` GIVES
                // ITS QUEUE HINT: stale beats quiet beats a failed count,
                // because a queue that has not moved in fifteen minutes is
                // the worker being gone, which matters more than what is
                // sitting behind it.
                'value' => match (true) {
                    $pending['stale'] => __('app.system_overview_stale'),
                    $pending['pending'] === 0 && $pending['delayed'] === 0 && $pending['reserved'] === 0
                        => __('app.system_overview_quiet'),
                    $failedTotal > 0
                        => trans_choice('app.system_overview_failed', $failedTotal, ['count' => $failedTotal]),
                    default => __('app.system_overview_ok'),
                },
            ],
            [
                'label' => __('app.system_overview_push'),
                // ⚠️ A COARSER QUESTION THAN THE JOBS PAGE ASKS. `push.hint`
                // there also distinguishes a registered handset with no
                // transport ("unreachable") from no transport at all
                // ("none") — the finding that makes it worth a look. This
                // card has one job: is push switched on at all. The sharper
                // read lives one click away, at `/system/jobs`.
                'value' => $push['configured'] === 0
                    ? __('app.system_overview_off')
                    : __('app.system_overview_ok'),
            ],
            [
                'label' => __('app.system_overview_ssr'),
                // ⚠️ THE SAME FOUR-WAY MATCH `SystemJobsController::show()`
                // BUILDS `$ssrRenderer` FROM, WORD FOR WORD IN SHAPE: "not
                // asked" is its own state, never a bad "unhealthy" — see
                // SsrHealth's own docblock for why a switched-off or
                // bundle-less install must not read as down.
                'value' => match (true) {
                    !$ssr['enabled'] => __('app.system_overview_ssr_off'),
                    $ssr['healthy'] === null => __('app.system_overview_ssr_unasked'),
                    $ssr['healthy'] => __('app.system_overview_ssr_up'),
                    default => __('app.system_overview_ssr_down'),
                },
            ],
            [
                'label' => __('app.system_overview_waiting'),
                'value' => $pendingWaivers > 0
                    ? Formatter::number($pendingWaivers, 0)
                    : __('app.system_overview_none'),
            ],
        ];

        // ⚠️ ONLY WHAT IS ACTUALLY WRONG, IN THE SAME ORDER AS THE CARDS
        // ABOVE THAT NAME IT. An empty list is the healthy state — the view
        // draws `allClear` instead of an empty panel — so nothing here is
        // ever pushed "just in case".
        //
        // ⚠️ `tone` IS DECIDED HERE, NEVER IN THE VIEW. `OverviewView` draws
        // whatever `tone` it is handed as a `Notice` — see that component's
        // own docblock — and it must not go back to classifying "is this
        // actually a problem" from the sentence text, which is this
        // section's rule everywhere a Tier A component takes a finished
        // prop. `warning` is something broken or stopped: a late run, a
        // stale or failing queue, no push transport, SSR switched on and not
        // answering. `info` is something waiting on a person while the
        // product behaves exactly as designed: a waiver, an orphaned board,
        // an orphaned workspace. Getting this wrong reads as either crying
        // wolf over routine waiting work, or burying an actual outage in the
        // same grey as everything else.
        $alerts = [];

        if ($late > 0) {
            $alerts[] = [
                'text' => trans_choice('app.system_overview_alert_late', $late, ['count' => $late]),
                'href' => '/system/jobs',
                'tone' => 'warning',
            ];
        }

        if ($pending['stale']) {
            $alerts[] = [
                'text' => __('app.system_overview_alert_stale', ['minutes' => QueueHealth::STALE_MINUTES]),
                'href' => '/system/jobs',
                'tone' => 'warning',
            ];
        }

        if ($failedTotal > 0) {
            $alerts[] = [
                'text' => trans_choice('app.system_overview_alert_failed', $failedTotal, ['count' => $failedTotal]),
                'href' => '/system/jobs',
                'tone' => 'warning',
            ];
        }

        if ($push['configured'] === 0) {
            $alerts[] = [
                'text' => __('app.system_overview_alert_push'),
                'href' => '/system/jobs',
                'tone' => 'warning',
            ];
        }

        if ($ssrDown) {
            $alerts[] = [
                'text' => __('app.system_overview_alert_ssr'),
                'href' => '/system/jobs',
                'tone' => 'warning',
            ];
        }

        if ($pendingWaivers > 0) {
            $alerts[] = [
                'text' => trans_choice('app.system_overview_alert_waivers', $pendingWaivers, ['count' => $pendingWaivers]),
                'href' => '/system/non-profits',
                'tone' => 'info',
            ];
        }

        $openBugs = $this->bugs->openCount();

        if ($openBugs > 0) {
            $alerts[] = [
                'text' => trans_choice('app.system_overview_alert_bugs', $openBugs, ['count' => $openBugs]),
                'href' => '/system/bugs',
                'tone' => 'info',
            ];
        }

        if ($orphanedSpaces > 0) {
            $alerts[] = [
                'text' => trans_choice('app.system_overview_alert_spaces', $orphanedSpaces, ['count' => $orphanedSpaces]),
                'href' => '/system/spaces',
                'tone' => 'info',
            ];
        }

        if ($orphanedWorkspaces > 0) {
            $alerts[] = [
                'text' => trans_choice(
                    'app.system_overview_alert_workspaces',
                    $orphanedWorkspaces,
                    ['count' => $orphanedWorkspaces]
                ),
                'href' => '/system/workspaces',
                'tone' => 'info',
            ];
        }

        return $this->systemScreen($request, 'System/Overview', __('app.system_overview'), [
            'overview' => [
                'hint' => __('app.system_overview_hint'),
                'healthLabel' => __('app.system_overview_health'),
                'attentionLabel' => __('app.system_overview_attention'),
                'allClear' => __('app.system_overview_all_clear'),
                'cards' => $cards,
                'alerts' => $alerts,
            ],
        ]);
    }
}
