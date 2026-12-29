<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskComposeDefaults;
use Illuminate\Validation\Rule;

/**
 * What one reader's new tasks start out as, on its way to
 * `task_compose_preferences`.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 nothing would render — the posture
 * {@see GoalSettingsRequest} takes for the same reason.
 *
 * ⚠️ ALL THREE FIELDS ARE `nullable`, AND THAT IS THE FEATURE. "No default" is a
 * real answer for any of them, and it is the answer everybody starts on — the
 * opposite of {@see GoalSettingsRequest}, where a blank is somebody clearing a
 * field that has to hold a number. ConvertEmptyStringsToNull turns the "None"
 * option's empty value into null before these rules see it, which is exactly
 * what is wanted here.
 *
 * @package App\Http\Requests
 */
class ComposeSettingsRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ THE VOCABULARY IS THE RULE, the way `priority` is validated on
            // TaskRequest: the column is a plain string, so without the list a
            // hand-made POST could store a rank no screen in this product can
            // draw and the box would seed a token the parser does not read.
            'default_priority' => ['nullable', Rule::in(TaskComposeDefaults::PRIORITIES)],
            // ⚠️ TWO WORDS, NOT A DATE. A stored date would be yesterday's
            // answer by the morning; see the note on DUE_CHOICES.
            'default_due' => ['nullable', Rule::in(TaskComposeDefaults::DUE_CHOICES)],
            // ⚠️ FOUR LENGTHS, AND `integer` BEFORE THE LIST. Without the cast
            // rule a posted "30 " or "0030" would fail `Rule::in` against the
            // integers the service names, and the reader would be told to pick
            // one of the four they just picked.
            'default_duration' => ['nullable', 'integer', Rule::in(TaskComposeDefaults::DURATIONS)],
            // ⚠️ THE PAIR IS VALIDATED AS A PAIR. A start with no end is not a
            // working window — nothing could draw it and every reader
            // afterwards would have to guess which half was meant — so
            // `required_with` in both directions makes "neither" and "both" the
            // only two answers. Neither is how everybody starts.
            'work_starts_hour' => ['nullable', 'integer', 'min:0', 'max:23', 'required_with:work_ends_hour'],
            // ⚠️ `gt`, NOT `gte`, AND IT IS THE WHOLE RULE. A day that ends
            // when it begins draws no hours at all; the agenda would clamp it
            // back to one row (DayAgenda refuses to throw over a stored number)
            // and the reader would be looking at a grid that disagreed with the
            // form they had just saved. The floor of 1 and the ceiling of 24 are
            // the same fact said at the ends: an end is the hour AFTER the last
            // drawn row, so 24 means "to midnight".
            //
            // ⚠️ AND `gt` IS ONLY ASKED WHERE THERE IS A START TO BE GREATER
            // THAN. Laravel compares against an ABSENT field as though it were
            // nought, so an end with no start failed `gt` as well as
            // `required_with` and the reader was told two things — one of them
            // untrue ("your day has to end after it starts" about a day with no
            // start). One mistake, one sentence.
            'work_ends_hour' => array_merge(
                ['nullable', 'integer', 'min:1', 'max:24', 'required_with:work_starts_hour'],
                is_numeric($this->input('work_starts_hour')) ? ['gt:work_starts_hour'] : []
            ),
        ];
    }

    /**
     * ⚠️ EVERY RULE EACH FIELD CAN FAIL. A rule left to fall through answers
     * with a sentence assembled from the snake_case input name, which exists in
     * no translation file on any of the three instances — the note
     * {@see ReminderSettingsRequest::messages()} makes at length.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'default_priority.in' => __('app.new_task_priority_invalid'),
            'default_due.in' => __('app.new_task_due_invalid'),
            'default_duration.in' => __('app.new_task_duration_invalid'),
            'default_duration.integer' => __('app.new_task_duration_invalid'),
            'work_starts_hour.integer' => __('app.new_task_hours_invalid'),
            'work_starts_hour.min' => __('app.new_task_hours_invalid'),
            'work_starts_hour.max' => __('app.new_task_hours_invalid'),
            'work_starts_hour.required_with' => __('app.new_task_hours_pair'),
            'work_ends_hour.integer' => __('app.new_task_hours_invalid'),
            'work_ends_hour.min' => __('app.new_task_hours_invalid'),
            'work_ends_hour.max' => __('app.new_task_hours_invalid'),
            'work_ends_hour.required_with' => __('app.new_task_hours_pair'),
            'work_ends_hour.gt' => __('app.new_task_hours_order'),
        ];
    }

    /**
     * The rank a new task starts at, or null for none.
     *
     * @return string|null
     */
    public function defaultPriority(): ?string
    {
        return TaskComposeDefaults::priorityOrNull($this->input('default_priority'));
    }

    /**
     * The day a new task starts on, or null for none.
     *
     * @return string|null
     */
    public function defaultDue(): ?string
    {
        return TaskComposeDefaults::dueOrNull($this->input('default_due'));
    }

    /**
     * How long a new task is when it is given a time, or null for none.
     *
     * @return int|null
     */
    public function defaultDuration(): ?int
    {
        return TaskComposeDefaults::durationOrNull($this->input('default_duration'));
    }

    /**
     * When this reader's day begins, in MINUTES from midnight, or null.
     *
     * ⚠️ HOURS ON THE WIRE, MINUTES IN THE COLUMN, and the conversion happens
     * exactly here. The form offers whole hours because that is the granularity
     * anybody sets a working day at; the column holds minutes because every
     * consumer of the answer counts in them — the agenda's origin, the CSS
     * custom property, the planner's free figure. One multiplication in one
     * place beats four divisions in four.
     *
     * @return int|null
     */
    public function workStartsMinute(): ?int
    {
        return self::hourAsMinutes($this->input('work_starts_hour'));
    }

    /**
     * And when it ends, exclusive.
     *
     * @return int|null
     */
    public function workEndsMinute(): ?int
    {
        return self::hourAsMinutes($this->input('work_ends_hour'));
    }

    /**
     * An hour as minutes from midnight, or null when it is not one.
     *
     * ⚠️ NUMERIC RATHER THAN `is_int`: a form posts strings, and the rules
     * above have already refused anything that is not a whole hour in range.
     *
     * @param mixed $raw
     * @return int|null
     */
    private static function hourAsMinutes($raw): ?int
    {
        return is_numeric($raw) ? ((int) $raw) * 60 : null;
    }
}
