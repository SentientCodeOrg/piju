<?php

/**
 * Habit Settings Controller
 *
 * Whether this reader's habits tracker appears in the rail, and which
 * play-money currency their reward stash uses.
 *
 * ⚠️ PERSONAL, LIKE THE GOALS AND FOCUS TABS. Nothing here changes what
 * anybody else sees, so nothing here is gated beyond `auth`.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\HabitSettingsRequest;
use App\Services\HabitPreferences;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class HabitSettingsController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * GET /account/habits
     *
     * @param Request $request
     * @param HabitPreferences $preferences
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request, HabitPreferences $preferences): InertiaResponse|JsonResponse
    {
        $facts = $preferences->forUser($this->adminId());

        $currencyOptions = [];
        foreach (HabitPreferences::CURRENCIES as $code) {
            $currencyOptions[] = [
                'value' => $code,
                'label' => $code,
            ];
        }

        $labels = [
            'trackerHeading' => __('app.habits_settings_tracker_heading'),
            'enabledLabel' => __('app.habits_enabled'),
            'enabledHint' => __('app.habits_enabled_hint'),
            'currencyHeading' => __('app.habits_settings_currency_heading'),
            'currencyLabel' => __('app.habits_currency'),
            'currencyHint' => __('app.habits_currency_hint'),
            'quietHoursHeading' => __('app.habits_settings_quiet_hours_heading'),
            'quietHoursLabel' => __('app.habits_settings_quiet_hours_label'),
            'quietHoursHint' => __('app.habits_settings_quiet_hours_hint'),
            'save' => __('app.habits_settings_save'),
        ];

        $flash = $this->getFlashMessage();

        $props = [
            'title' => __('app.habits'),
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],
            'dateline' => __('app.habits_settings_dateline'),
            'openUrl' => '/habits',
            'openLabel' => __('app.habits_settings_open'),
            'labels' => $labels,
            'currencyOptions' => $currencyOptions,
            'values' => [
                'enabled' => $facts['enabled'],
                'reward_currency' => $facts['reward_currency'],
                'reminders_respect_quiet_hours' => $facts['reminders_respect_quiet_hours'],
            ],
        ];

        return $this->settingsTab($request, 'Account/Habits', $props);
    }

    /**
     * POST /account/habits
     *
     * @param HabitSettingsRequest $request
     * @param HabitPreferences $preferences
     * @return RedirectResponse|JsonResponse
     */
    public function update(HabitSettingsRequest $request, HabitPreferences $preferences): RedirectResponse|JsonResponse
    {
        $saved = $preferences->remember($this->adminId(), [
            'enabled' => $request->trackerEnabled(),
            'reward_currency' => $request->rewardCurrency(),
            'reminders_respect_quiet_hours' => $request->remindersRespectQuietHours(),
        ]);

        $this->setFlashMessage(
            $saved !== null ? __('app.habits_settings_saved') : __('app.habits_settings_failed'),
            $saved !== null ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/account/habits');
    }
}
