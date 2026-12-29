<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\FocusTimerPreferences;

/**
 * One reader's timer settings, on their way to `task_focus_preferences`.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 nothing would render — the posture
 * {@see GoalSettingsRequest} takes for the same reason.
 *
 * ⚠️ THE FLOOR ON A RUN IS FIVE MINUTES AND THE CEILING IS NINETY. Not a
 * productivity opinion: a five-minute run is a real strategy for work somebody
 * has been circling for a week, and ninety is where "a stretch of attention"
 * stops and "I have mistaken this for a stopwatch" begins.
 *
 * ⚠️ A BREAK OF NOUGHT IS A REAL ANSWER, unlike a goal of nought. "No break,
 * just tell me the run is over" is a way of working, so the break's floor is 0
 * while the run's is 5.
 *
 * ⚠️ AND `log_time` IS A CHECKBOX, WHICH SENDS NOTHING WHEN IT IS OFF. So it is
 * `boolean` and NOT `required` — a required rule would make turning it off
 * impossible, which is the one direction this particular switch must always be
 * free to go: it is what decides whether a countdown writes into the table a
 * funder is shown.
 *
 * @package App\Http\Requests
 */
class FocusSettingsRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return self::fields() + ['log_time' => ['nullable', 'boolean']];
    }

    /**
     * The two lengths' rules on their own, for `focus.preferences`
     * ({@see \App\Services\Api\Commands\SetFocusPreferences}) to validate
     * the same bounds rather than a second copy of them. `log_time` is left to
     * each caller: absent means off on this form, and is refused on the command.
     *
     * @return array<string, mixed>
     */
    public static function fields(): array
    {
        return [
            'focus_minutes' => [
                'required',
                'integer',
                'between:' . FocusTimerPreferences::MIN_MINUTES . ',' . FocusTimerPreferences::MAX_MINUTES,
            ],
            'break_minutes' => [
                'required',
                'integer',
                'between:' . FocusTimerPreferences::MIN_BREAK . ',' . FocusTimerPreferences::MAX_BREAK,
            ],
        ];
    }

    /**
     * ⚠️ EVERY RULE EACH FIELD CAN FAIL, not only `between`. A rule left to
     * fall through answers with a sentence assembled from the snake_case input
     * name, which exists in no translation file on any of the three instances.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $focus = __('app.focus_minutes_invalid', [
            'min' => FocusTimerPreferences::MIN_MINUTES,
            'max' => FocusTimerPreferences::MAX_MINUTES,
        ]);
        $break = __('app.focus_break_invalid', ['max' => FocusTimerPreferences::MAX_BREAK]);

        return [
            'focus_minutes.required' => $focus,
            'focus_minutes.integer' => $focus,
            'focus_minutes.between' => $focus,
            'break_minutes.required' => $break,
            'break_minutes.integer' => $break,
            'break_minutes.between' => $break,
        ];
    }

    /**
     * How long one run of the timer is.
     *
     * @return int
     */
    public function focusMinutes(): int
    {
        return (int) $this->input('focus_minutes');
    }

    /**
     * How long the rest after it is.
     *
     * @return int
     */
    public function breakMinutes(): int
    {
        return (int) $this->input('break_minutes');
    }

    /**
     * Whether a completed run should write a time entry.
     *
     * ⚠️ ABSENT IS FALSE, and that is the checkbox's own semantics rather than
     * a guess: an unticked box posts no key at all. This is the one place in
     * the product where reading an absence as "no" is right, because the switch
     * itself defaults to off.
     *
     * @return bool
     */
    public function logsTime(): bool
    {
        return $this->boolean('log_time');
    }
}
