<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\CalendarFeed;
use App\Services\MyTaskQuery;
use Illuminate\Validation\Rule;

/**
 * A new calendar subscription, on its way to `task_calendar_feeds`.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 nothing would render — the posture
 * {@see GoalSettingsRequest} takes for the same reason.
 *
 * ⚠️ THE SPACE IS NOT VALIDATED HERE. `exists:task_spaces,id` would accept any
 * board on the instance, including private ones this reader has never been
 * given — and the refusal shape would then differ between a board that does not
 * exist and one they may not open, which is the disclosure the product's 404s
 * exist to prevent. {@see \App\Services\TaskCalendarFeedService::create()}
 * asks TaskAccessService instead.
 *
 * @package App\Http\Requests
 */
class CalendarFeedRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'kind' => ['required', Rule::in(CalendarFeed::KINDS)],
            // ⚠️ NULLABLE, AND THE SERVICE NAMES IT. A reader who cannot think
            // of a name should not be stopped from minting a feed over it;
            // "My tasks" is a better default than a required field.
            'name' => ['nullable', 'string', 'max:' . CalendarFeed::NAME_MAX],
            'scope' => ['nullable', Rule::in(MyTaskQuery::SCOPES)],
            'space_id' => ['nullable', 'integer', 'min:1'],
        ];
    }

    /**
     * ⚠️ EVERY RULE EACH FIELD CAN FAIL. A rule left to fall through answers
     * with a sentence assembled from the snake_case input name, which exists in
     * no translation file on any of the three instances.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $invalid = __('app.feed_invalid');

        return [
            'kind.required' => $invalid,
            'kind.in' => $invalid,
            'name.string' => __('app.feed_name_invalid', ['max' => CalendarFeed::NAME_MAX]),
            'name.max' => __('app.feed_name_invalid', ['max' => CalendarFeed::NAME_MAX]),
            'scope.in' => $invalid,
            'space_id.integer' => $invalid,
            'space_id.min' => $invalid,
        ];
    }

    /**
     * The name the reader typed, or an empty string.
     *
     * @return string
     */
    public function feedName(): string
    {
        return trim((string) $this->input('name', ''));
    }

    /**
     * Which question this feed answers.
     *
     * @return string
     */
    public function kind(): string
    {
        return (string) $this->input('kind');
    }

    /**
     * The My Tasks scope, or null.
     *
     * @return string|null
     */
    public function scope(): ?string
    {
        $scope = $this->input('scope');

        return CalendarFeed::isKnownScope($scope) ? (string) $scope : null;
    }

    /**
     * The board, or null.
     *
     * @return int|null
     */
    public function spaceId(): ?int
    {
        $id = (int) $this->input('space_id', 0);

        return $id > 0 ? $id : null;
    }

    /**
     * Whether finished work rides along.
     *
     * ⚠️ `boolean()`, because an unticked checkbox posts NOTHING. A `filled`
     * rule would be false for "off" and for "the form never had the field",
     * which are the same here on purpose.
     *
     * @return bool
     */
    public function includeCompleted(): bool
    {
        return $this->boolean('include_completed');
    }

    /**
     * Whether the reader's own time blocks ride along from the first fetch.
     *
     * ⚠️ `boolean()` FOR THE REASON ABOVE, and the default that falls out of it
     * is the one this switch has always had: a form that does not carry the
     * field mints a feed with blocks OFF, which is what every client that has
     * never heard of them keeps doing.
     *
     * ⚠️ AND IT IS ON THE MINTING FORM SINCE PHASE 10 — see the note beside the
     * box in app.account.calendars.feeds, which is where the reversal is
     * argued. The reason it was left off is still true and is now stated to the
     * reader instead: publishing planned hours as BUSY time is a change to what
     * somebody's week says about them, so the box is drawn unticked, with the
     * same sentence the per-feed card carries under it.
     *
     * @return bool
     */
    public function includeTimeBlocks(): bool
    {
        return $this->boolean('include_time_blocks');
    }
}
