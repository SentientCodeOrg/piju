<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\HabitPreferences;
use Illuminate\Validation\Rule;

/**
 * Account › Habits — tracker on/off and play-money currency.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 nothing would render — the posture
 * {@see FocusSettingsRequest} takes for the same reason.
 *
 * ⚠️ `enabled` IS A CHECKBOX: absent means off. Same rule Focus uses for
 * `log_time`.
 *
 * @package App\Http\Requests
 */
class HabitSettingsRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'enabled' => ['nullable', 'boolean'],
            'reward_currency' => ['required', 'string', Rule::in(HabitPreferences::CURRENCIES)],
            'reminders_respect_quiet_hours' => ['nullable', 'boolean'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        $currency = __('app.habits_settings_currency_invalid');

        return [
            'reward_currency.required' => $currency,
            'reward_currency.in' => $currency,
        ];
    }

    public function trackerEnabled(): bool
    {
        return $this->boolean('enabled');
    }

    public function rewardCurrency(): string
    {
        return HabitPreferences::normaliseCurrency($this->input('reward_currency'));
    }

    public function remindersRespectQuietHours(): bool
    {
        return $this->boolean('reminders_respect_quiet_hours');
    }
}
