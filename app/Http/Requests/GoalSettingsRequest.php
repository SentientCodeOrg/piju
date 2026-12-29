<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskGoals;

/**
 * One reader's daily and weekly goals, on their way to `task_goal_preferences`.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 nothing would render — the posture
 * {@see ReminderSettingsRequest} takes for the same reason.
 *
 * ⚠️ THE FLOOR IS 1, AND IT IS NOT NEGOTIABLE. A goal of nought is met by every
 * day that has ever existed, so every streak would run as far back as the
 * product does and every badge would be earned on the first load. The numbers
 * would still be true and would mean nothing. `TaskGoals::clamp()` enforces the
 * same floor on the way to storage; this is the half that tells the reader.
 *
 * ⚠️ AND `required` IS WHAT KEEPS A BLANK OFF IT. ConvertEmptyStringsToNull
 * turns an emptied box into null, and null fails `required` — so somebody who
 * clears the field is told to fill it in rather than silently handed the floor.
 *
 * ⚠️ THE SWITCH IS `nullable`, AND IT HAS TO BE. An unticked checkbox is not
 * posted at all, so a `required` rule on it would refuse every save from a
 * reader who wants goals ON — the state the form spends most of its life in.
 * Absence IS the answer, and {@see goalsOff()} reads it as one.
 *
 * ⚠️ THE ALLOWANCE'S FLOOR IS NOUGHT, UNLIKE THE TWO GOALS. "No blank days" is
 * what the product did before grace existed and what most readers want; refusing
 * it the way a goal of nought is refused would make the off state unreachable.
 *
 * @package App\Http\Requests
 */
class GoalSettingsRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'daily_goal' => [
                'required',
                'integer',
                'between:' . TaskGoals::MIN . ',' . TaskGoals::maxDaily(),
            ],
            'weekly_goal' => [
                'required',
                'integer',
                'between:' . TaskGoals::MIN . ',' . TaskGoals::maxWeekly(),
            ],
            'goals_off' => ['nullable', 'boolean'],
            'grace_days' => [
                'required',
                'integer',
                'between:0,' . TaskGoals::MAX_GRACE,
            ],
        ];
    }

    /**
     * ⚠️ EVERY RULE EACH FIELD CAN FAIL, not only `between` — see the note on
     * {@see ReminderSettingsRequest::messages()}. A rule left to fall through
     * answers with a sentence assembled from the snake_case input name, which
     * exists in no translation file on any of the three instances.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $daily = __('app.goal_daily_invalid', ['max' => TaskGoals::maxDaily()]);
        $weekly = __('app.goal_weekly_invalid', ['max' => TaskGoals::maxWeekly()]);
        $grace = __('app.goal_grace_invalid', ['max' => TaskGoals::MAX_GRACE]);

        return [
            'daily_goal.required' => $daily,
            'daily_goal.integer' => $daily,
            'daily_goal.between' => $daily,
            'weekly_goal.required' => $weekly,
            'weekly_goal.integer' => $weekly,
            'weekly_goal.between' => $weekly,
            'goals_off.boolean' => __('app.goal_off_invalid'),
            'grace_days.required' => $grace,
            'grace_days.integer' => $grace,
            'grace_days.between' => $grace,
        ];
    }

    /**
     * How many tasks a day this reader is aiming to finish.
     *
     * @return int
     */
    public function dailyGoal(): int
    {
        return (int) $this->input('daily_goal');
    }

    /**
     * How many a week.
     *
     * @return int
     */
    public function weeklyGoal(): int
    {
        return (int) $this->input('weekly_goal');
    }

    /**
     * Whether this reader has asked not to be measured at all.
     *
     * ⚠️ `boolean()` READS AN ABSENT KEY AS FALSE, which is exactly what an
     * unticked checkbox means and why the rule above is `nullable`.
     *
     * @return bool
     */
    public function goalsOff(): bool
    {
        return $this->boolean('goals_off');
    }

    /**
     * How many days in any seven a daily streak may survive unmet.
     *
     * @return int
     */
    public function graceDays(): int
    {
        return (int) $this->input('grace_days');
    }
}
