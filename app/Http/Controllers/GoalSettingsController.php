<?php

/**
 * Goal Settings Controller
 *
 * The two numbers one admin is measured against: tasks a day, and tasks a week.
 *
 * ⚠️ PERSONAL, LIKE THE NOTIFICATIONS TAB AND UNLIKE REMINDERS. Nothing here
 * changes what anybody else sees, so nothing here is gated beyond `auth` — the
 * same posture, and the same argument, as `/account/notifications`. The reader
 * is the session's admin; there is
 * deliberately no admin id in the path or in the payload.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\GoalSettingsRequest;
use App\Services\TaskGoals;
use App\Services\TaskStatsReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class GoalSettingsController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * GET /tasks/account/goals
     *
     * ⚠️ TWO ANSWERS FROM ONE `$props` ARRAY — the React settings dialog's
     * transport (`dev-docs/2026-09-05-react-settings-dialog.md` §3.3): the
     * dialog's own JSON fetch and the Inertia page. The vanilla modal's old
     * `?panel=1` Blade fragment is gone with the flip. Nothing here is an
     * Eloquent model; every sentence is finished with `__()`/`trans_choice()`
     * before it leaves this method, the read-mostly rule
     * (`docs/handbook/frontend/react.md`) this tab qualifies for since
     * nothing on it changes before the server speaks again.
     *
     * @param Request $request
     * @param TaskGoals $goals
     * @param TaskStatsReport $report
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request, TaskGoals $goals, TaskStatsReport $report): InertiaResponse|JsonResponse
    {
        $adminId = $this->adminId();

        // ⚠️ THE SUMMARY, NOT THE FULL REPORT, and it is guarded. A settings tab
        // that cannot be opened because the history query failed is a tab
        // somebody cannot use to FIX the numbers — the fields below are the
        // point of the page and the two counts beside them are context.
        $summary = $report->summary($adminId);
        $facts = $goals->forAdmin($adminId);
        $defaults = TaskGoals::defaults();
        // ⚠️ THE CEILINGS COME FROM THE SERVICE, not from a literal typed into
        // the view. They are the request's validation bounds too, so a number
        // the screen offers cannot be one the save refuses — the rule
        // ReminderSettingsController states for its own three.
        $maxDaily = TaskGoals::maxDaily();
        $maxWeekly = TaskGoals::maxWeekly();
        $maxGrace = TaskGoals::MAX_GRACE;

        $graceOptions = [];
        for ($days = 0; $days <= $maxGrace; $days++) {
            $graceOptions[] = [
                'value' => (string) $days,
                'label' => $days === 0
                    ? __('app.goal_grace_none')
                    : trans_choice('app.goal_grace_choice', $days, ['count' => $days]),
            ];
        }

        // ⚠️ TWO SENTENCES, NOT ONE WITH A CONDITIONAL INSIDE IT — the Blade
        // original's own rule: two people can be measured against 5 a day for
        // opposite reasons, and only the one who has never opened this tab
        // wants to be told the number came from somewhere else.
        $note = $facts['chosen']
            ? __('app.goal_chosen_note', ['daily' => $defaults['daily'], 'weekly' => $defaults['weekly']])
            : __('app.goal_default_note', ['daily' => $defaults['daily'], 'weekly' => $defaults['weekly']]);

        $labels = [
            'todayLabel' => __('app.goal_today_so_far'),
            'weekLabel' => __('app.goal_week_so_far'),
            'numbersHeading' => __('app.goals'),
            'dailyLabel' => __('app.goal_daily_label'),
            'dailyHint' => __('app.goal_daily_hint', ['max' => $maxDaily]),
            'weeklyLabel' => __('app.goal_weekly_label'),
            'weeklyHint' => __('app.goal_weekly_hint', ['max' => $maxWeekly]),
            'measureHeading' => __('app.goal_measure_heading'),
            'offLabel' => __('app.goal_off_label'),
            // ⚠️ ONE HINT, JOINED — the Blade original prints both sentences in
            // one paragraph (`goal_off_hint` then `goal_off_note`); `Toggle`
            // takes a single `hint` string, so the join happens here rather
            // than inventing a second hint slot on a shared Tier A component.
            'offHint' => trim(__('app.goal_off_hint') . ' ' . __('app.goal_off_note')),
            'graceLabel' => __('app.goal_grace_label'),
            'graceHint' => __('app.goal_grace_hint'),
            'note' => $note,
            'save' => __('app.goal_save'),
            'resetButton' => __('app.goal_reset_button'),
        ];

        $flash = $this->getFlashMessage();

        $props = [
            'title' => __('app.goals'),
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],
            'dateline' => __('app.goal_dateline'),
            'statsUrl' => route('app.stats'),
            'statsLabel' => __('app.goal_see_stats'),
            'today' => (string) $summary['today'],
            'week' => (string) $summary['week'],
            'chosen' => $facts['chosen'],
            'graceOptions' => $graceOptions,
            'labels' => $labels,
            'values' => [
                'daily_goal' => (string) $facts['daily'],
                'weekly_goal' => (string) $facts['weekly'],
                'goals_off' => $facts['off'],
                'grace_days' => (string) $facts['grace'],
            ],
        ];

        return $this->settingsTab($request, 'Account/Goals', $props);
    }

    /**
     * POST /tasks/account/goals
     *
     * ⚠️ THE RETURN IS READ. TaskGoals::remember() catches its own exception
     * and answers false — a table missing on a half-migrated instance, a write
     * that lost a race — and a controller that ignored it would flash "saved"
     * over a write that never happened, then redraw the OLD numbers underneath
     * the notice. Nothing but the container's stderr would say otherwise.
     *
     * @param GoalSettingsRequest $request
     * @param TaskGoals $goals
     * @return RedirectResponse|JsonResponse
     */
    public function update(GoalSettingsRequest $request, TaskGoals $goals): RedirectResponse|JsonResponse
    {
        // ⚠️ THE NUMBERS GO IN EVEN WHEN THE SWITCH IS OFF. Turning goals off
        // is asking not to be measured, not asking to be forgotten — the target
        // has to still be there when it is turned back on, and the form keeps
        // its fields live for the same reason. `reset` below is the act that
        // actually clears the row.
        $saved = $goals->remember(
            $this->adminId(),
            $request->dailyGoal(),
            $request->weeklyGoal(),
            $request->goalsOff(),
            $request->graceDays()
        );

        return $this->answered($request, $saved, $saved ? __('app.goal_saved') : __('app.goal_save_failed'));
    }

    /**
     * POST /tasks/account/goals/reset
     *
     * ⚠️ ITS OWN ROUTE RATHER THAN A SENTINEL IN THE FORM. "Put me back on the
     * instance default" is a different act from "store these two numbers", and
     * expressing it as a magic value — a blank field, a nought — would collide
     * with the floor the request exists to enforce.
     *
     * @param Request $request
     * @param TaskGoals $goals
     * @return RedirectResponse|JsonResponse
     */
    public function reset(Request $request, TaskGoals $goals): RedirectResponse|JsonResponse
    {
        $forgotten = $goals->forget($this->adminId());

        return $this->answered($request, $forgotten, $forgotten ? __('app.goal_reset') : __('app.goal_save_failed'));
    }

    /**
     * The answer to a write. On `/api/v1` `settingsSaved()` answers JSON and
     * never touches the session.
     *
     * @param Request $request
     * @param bool $ok
     * @param string $message
     * @return RedirectResponse|JsonResponse
     */
    private function answered(Request $request, bool $ok, string $message): RedirectResponse|JsonResponse
    {
        $this->setFlashMessage($message, $ok ? 'success' : 'error');

        return $this->settingsSaved($request, '/account/goals');
    }
}
