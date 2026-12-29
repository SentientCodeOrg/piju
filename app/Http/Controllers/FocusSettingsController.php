<?php

/**
 * Focus Settings Controller
 *
 * How one admin's timer on the focus screen behaves: how long a run is, how
 * long the rest after it is, and whether a completed run is written down as
 * time worked.
 *
 * ⚠️ PERSONAL, LIKE THE GOALS AND NOTIFICATIONS TABS AND UNLIKE REMINDERS.
 * Nothing here changes what anybody else sees, so nothing here is gated beyond
 * `auth` — no `tenant.admin`, which is what the workspace's own tabs carry.
 * The reader is the session's admin;
 * there is deliberately no admin id in the path or in the payload.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\FocusSettingsRequest;
use App\Services\FocusTimerPreferences;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class FocusSettingsController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * GET /tasks/account/focus
     *
     * ⚠️ TWO ANSWERS FROM ONE `$props` ARRAY — see
     * `GoalSettingsController::show()`'s own docblock for the shape this
     * repeats: nothing here is an Eloquent model, every sentence is finished
     * with `__()` before it leaves this method. The vanilla modal's old
     * `?panel=1` Blade fragment is gone with the flip.
     *
     * @param Request $request
     * @param FocusTimerPreferences $timer
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request, FocusTimerPreferences $timer): InertiaResponse|JsonResponse
    {
        $facts = $timer->forAdmin($this->adminId());
        $defaults = FocusTimerPreferences::defaults();
        // ⚠️ THE BOUNDS COME FROM THE SERVICE, not from literals typed into the
        // view. They are the request's validation bounds too, so a number the
        // screen offers cannot be one the save refuses — the rule
        // GoalSettingsController states for its own two.
        $minMinutes = FocusTimerPreferences::MIN_MINUTES;
        $maxMinutes = FocusTimerPreferences::MAX_MINUTES;
        $maxBreak = FocusTimerPreferences::MAX_BREAK;

        // ⚠️ TWO SENTENCES, NOT ONE WITH A CONDITIONAL INSIDE IT — the Goals
        // tab's own rule, restated: two people can be on 25 minutes for
        // opposite reasons, and only the one who has never opened this tab
        // wants to be told the number came from somewhere else.
        $note = $facts['chosen']
            ? __('app.focus_chosen_note', ['minutes' => $defaults['focus']])
            : __('app.focus_default_note', ['minutes' => $defaults['focus']]);

        $labels = [
            'runHeading' => __('app.focus_settings_run_heading'),
            'focusLabel' => __('app.focus_minutes_label'),
            'focusHint' => __('app.focus_minutes_hint', ['min' => $minMinutes, 'max' => $maxMinutes]),
            'breakLabel' => __('app.focus_break_label'),
            'breakHint' => __('app.focus_break_hint', ['max' => $maxBreak]),
            'logHeading' => __('app.focus_log_heading'),
            'logLabel' => __('app.focus_log_label'),
            // ⚠️ ONE HINT, JOINED — the Blade original prints both sentences in
            // one paragraph (`focus_log_hint` then `focus_log_warning`);
            // `Toggle` takes a single `hint` string, the same join
            // `GoalSettingsController` makes for its own switch.
            'logHint' => trim(__('app.focus_log_hint') . ' ' . __('app.focus_log_warning')),
            'note' => $note,
            'save' => __('app.focus_settings_save'),
            'resetButton' => __('app.focus_settings_reset_button'),
        ];

        $flash = $this->getFlashMessage();

        $props = [
            'title' => __('app.focus'),
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],
            'dateline' => __('app.focus_settings_dateline'),
            // ⚠️ A LITERAL PATH, NOT A ROUTE — `focus.blade.php:37` links
            // `href="/focus"` directly, with no named route behind it.
            'openUrl' => '/focus',
            'openLabel' => __('app.focus_settings_open'),
            'chosen' => $facts['chosen'],
            'labels' => $labels,
            'values' => [
                'focus_minutes' => (string) $facts['focus'],
                'break_minutes' => (string) $facts['break'],
                'log_time' => $facts['log_time'],
            ],
        ];

        return $this->settingsTab($request, 'Account/Focus', $props);
    }

    /**
     * POST /tasks/account/focus
     *
     * ⚠️ THE RETURN IS READ. FocusTimerPreferences::remember() catches its own
     * exception and answers false — a table missing on a half-migrated
     * instance, a write that lost a race — and a controller that ignored it
     * would flash "saved" over a write that never happened, then redraw the OLD
     * values underneath the notice.
     *
     * ⚠️ AND THAT MATTERS MORE FOR `log_time` THAN FOR THE TWO NUMBERS. A
     * reader who has just switched time-logging OFF and been told it saved,
     * when it did not, goes on working while a countdown keeps filing claims
     * they believe they stopped.
     *
     * @param FocusSettingsRequest $request
     * @param FocusTimerPreferences $timer
     * @return RedirectResponse|JsonResponse
     */
    public function update(FocusSettingsRequest $request, FocusTimerPreferences $timer): RedirectResponse|JsonResponse
    {
        $saved = $timer->remember(
            $this->adminId(),
            $request->focusMinutes(),
            $request->breakMinutes(),
            $request->logsTime()
        );

        $this->setFlashMessage(
            $saved ? __('app.focus_settings_saved') : __('app.focus_settings_failed'),
            $saved ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/account/focus');
    }

    /**
     * POST /tasks/account/focus/reset
     *
     * ⚠️ ITS OWN ROUTE RATHER THAN A SENTINEL IN THE FORM, the rule
     * {@see GoalSettingsController::reset()} states: "put me back on the
     * default" is a different act from "store these values", and expressing it
     * as a magic value would collide with the floors the request enforces.
     *
     * @param Request $request
     * @param FocusTimerPreferences $timer
     * @return RedirectResponse|JsonResponse
     */
    public function reset(Request $request, FocusTimerPreferences $timer): RedirectResponse|JsonResponse
    {
        $forgotten = $timer->forget($this->adminId());

        $this->setFlashMessage(
            $forgotten ? __('app.focus_settings_reset') : __('app.focus_settings_failed'),
            $forgotten ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/account/focus');
    }
}
