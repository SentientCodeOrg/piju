<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskSettings;

/**
 * The product's three instance-wide numbers, on their way to `settings`.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 that nothing would render.
 *
 * ⚠️ `required` IS WHAT KEEPS A BLANK OFF THE DESTRUCTIVE ZERO.
 * ConvertEmptyStringsToNull turns an emptied box into null, and null fails
 * `required` — so an administrator who clears the catch-up field is told to
 * fill it in, instead of silently saving a `0` that burns every reminder the
 * scan was late for. The zero has to be typed, which is the whole distinction
 * {@see \App\Services\TaskReminderService} draws.
 *
 * @package App\Http\Requests
 */
class ReminderSettingsRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // The hours a clock has. 0 is midnight and is allowed — see the
            // hint beside the field, which says what that costs.
            'all_day_hour' => ['required', 'integer', 'between:0,23'],
            // 0 is "deliver nothing that is already late", up to a week.
            'catch_up_minutes' => ['required', 'integer', 'between:0,' . TaskSettings::MAX_CATCH_UP_MINUTES],
            // ⚠️ MINIMUM 1, unlike the two above: a digest with a zero-day
            // horizon is an empty mail that still goes out every morning, and
            // `0` is the value TaskSettings reads as "nobody said" — so it
            // could not be stored as an instruction even if it were offered.
            'due_soon_days' => ['required', 'integer', 'between:1,' . TaskSettings::MAX_DUE_SOON_DAYS],
        ];
    }

    /**
     * ⚠️ EVERY RULE EACH FIELD CAN FAIL, not only `between`.
     *
     * A field with one overridden message and two that fall through answers a
     * cleared box with Laravel's generic "The catch up minutes field is
     * required." — a sentence assembled from the snake_case input name, which
     * is neither the label above the box nor a phrase that exists in Italian or
     * Spanish on the two instances that read those. The same message serves all
     * three rules here because all three have the same remedy: type a whole
     * number in this range. Saying the range IS the instruction.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $hour = __('app.reminder_settings_hour_invalid');
        $catchUp = __('app.reminder_settings_catch_up_invalid', [
            'max' => TaskSettings::MAX_CATCH_UP_MINUTES,
        ]);
        $dueSoon = __('app.reminder_settings_due_soon_invalid', [
            'max' => TaskSettings::MAX_DUE_SOON_DAYS,
        ]);

        return [
            'all_day_hour.required' => $hour,
            'all_day_hour.integer' => $hour,
            'all_day_hour.between' => $hour,
            'catch_up_minutes.required' => $catchUp,
            'catch_up_minutes.integer' => $catchUp,
            'catch_up_minutes.between' => $catchUp,
            'due_soon_days.required' => $dueSoon,
            'due_soon_days.integer' => $dueSoon,
            'due_soon_days.between' => $dueSoon,
        ];
    }

    /**
     * The hour an all-day task's reminder is measured from, 0-23.
     *
     * ⚠️ THREE ACCESSORS RATHER THAN ONE ARRAY, matching
     * {@see TaskSettings::save()}'s three parameters. An array travelling
     * between them is a shape only a docblock enforces, and a key missing from
     * it writes `0` — midnight, or no catch-up at all.
     *
     * @return int
     */
    public function allDayHour(): int
    {
        return (int) $this->input('all_day_hour');
    }

    /**
     * How far back the scan still delivers, in minutes. Zero is deliberate.
     *
     * @return int
     */
    public function catchUpMinutes(): int
    {
        return (int) $this->input('catch_up_minutes');
    }

    /**
     * How far ahead the digest looks, in days.
     *
     * @return int
     */
    public function dueSoonDays(): int
    {
        return (int) $this->input('due_soon_days');
    }
}
