<?php

/**
 * Task Stats Controller
 *
 * What the signed-in admin has finished, how steadily, and what that has
 * earned them.
 *
 * ⚠️ ONE READER, ALWAYS THE SESSION'S. There is deliberately no admin id in the
 * path and none in the query: this is a personal page, and a `/tasks/stats/{id}`
 * would be a league table nobody asked for, gated by nothing, over work on
 * boards its reader may not be able to open. The Usage tab is where the
 * instance-wide question is answered, and it is superadmin-only and returns no
 * names of work at all.
 *
 * ⚠️ AND IT IS NOT `,edit`-GATED. Reading what you have already done changes
 * nothing and discloses nothing to anybody else — a view-only admin who closes
 * tasks assigned to them has as much right to their own history as anybody.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\TaskStatsReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class StatsController extends Controller
{
    use RendersAppScreen;
    use ResolvesTaskAccess;

    /**
     * GET /stats
     *
     * ⚠️ NO REQUEST STATE, for the reason Home has none: there is one
     * question here and one answer to it. A range picker would turn "what have
     * I done" into a report builder, and the two charts already say the two
     * things anybody asks — the fortnight and the quarter.
     *
     * ⚠️ THE REPORT IS UNGUARDED HERE, unlike the front page's card. This page
     * is ABOUT these numbers: one drawn as noughts because a table was missing
     * would be a page lying quietly, where a failure is a page saying so.
     * {@see TaskStatsReport::summary()} carries the guard for the card.
     *
     * ⚠️ `forScreen()` BUILDS EVERY NUMBER; THIS METHOD BUILDS EVERY WORD THAT
     * IS NOT ABOUT A NUMBER. `labels` is a flat map, the same shape
     * `UsageController::show()` builds its own in — every value already
     * `__()`'d, so `StatsView` prints strings and asks no lang key of its own.
     * `goalsHref` and `planHref` are routes, and a report has no request to
     * build one from, which is the entire reason they are added here rather
     * than inside {@see TaskStatsReport::forScreen()}.
     *
     * @param Request $request
     * @param TaskStatsReport $report
     * ⚠️ THE `/api/v1/stats` MOUNT ANSWERS THE SAME PROPS AS JSON (D16 of the
     * mobile web-parity plan): one report, two transports.
     *
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request, TaskStatsReport $report): InertiaResponse|JsonResponse
    {
        $adminId = $this->adminId();

        // ⚠️ NO READER FIRST DAY HERE — owner decision, D13 covers all of
        // this report now: the week bars, the weekly goal and the streak all
        // stay ISO Monday, agreeing with Plan and the week close. See
        // {@see TaskStatsReport::counted()}.
        $props = $report->forScreen($adminId) + [
            'labels' => $this->labels(),
            'goalsHref' => route('app.account.goals'),
            'planHref' => route('app.plan'),
        ];

        if ($request->routeIs('api.*')) {
            return response()->json($props);
        }

        return $this->appScreen($request, 'App/Stats', __('app.stats'), $props);
    }

    /**
     * Every sentence on the screen that is not built from a count, a date or
     * a duration — the furniture, not the numbers.
     *
     * @return array<string, string>
     */
    private function labels(): array
    {
        return [
            'dateline' => __('app.stats_dateline'),
            'editGoals' => __('app.stats_edit_goals'),
            'empty' => __('app.stats_empty'),
            'emptyHint' => __('app.stats_empty_hint'),
            'goalsOff' => __('app.stats_goals_off'),
            'goalsOffLink' => __('app.stats_goals_off_link'),
            'countsNote' => __('app.stats_counts_note'),
            'goalMet' => __('app.stats_goal_met'),
            'streaks' => __('app.stats_streaks'),
            'streakNote' => __('app.stats_streak_note'),
            'rhythm' => __('app.stats_rhythm'),
            'activeDays' => __('app.stats_active_days'),
            'bestDay' => __('app.stats_best_day'),
            'where' => __('app.stats_where'),
            'whereElsewhere' => __('app.stats_where_elsewhere'),
            'whereNone' => __('app.stats_where_none'),
            'whereNote' => __('app.stats_where_note'),
            'punctuality' => __('app.stats_punctuality'),
            'punctualityNone' => __('app.stats_punctuality_none'),
            'punctualityNote' => __('app.stats_punctuality_note'),
            'calibration' => __('app.stats_calibration'),
            'badges' => __('app.stats_badges'),
            'badgesNext' => __('app.stats_badges_next'),
            'badgesAll' => __('app.stats_badges_all'),
            'plan' => __('app.stats_plan'),
            'planPlanned' => __('app.stats_plan_planned'),
            'planDone' => __('app.stats_plan_done'),
            'planUnavailable' => __('app.stats_plan_unavailable'),
            'planNone' => __('app.stats_plan_none'),
            'planNoneHint' => __('app.stats_plan_none_hint'),
            'planOpen' => __('app.plan_title'),
            'planNote' => __('app.stats_plan_note'),
        ];
    }
}
