<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\CalendarFeed;

/**
 * A change to a calendar subscription already minted: its name, and whether
 * finished work rides along.
 *
 * ⚠️ IT EXISTS BECAUSE THE UPDATE PATH USED TO HAVE NO RULES AT ALL. The
 * creation form validated the name through {@see CalendarFeedRequest} and
 * answered a too-long one with `feed_name_invalid`; the rename took a plain
 * `Request`, handed the string to the service, and the service quietly cut it
 * at 120 characters — so the same value was refused on one screen and silently
 * truncated under a "Feed saved" notice on the other. Any rule added to
 * creation later would have been enforced on creation only.
 *
 * ⚠️ THE NAME IS NULLABLE HERE TOO, and means "leave it alone" rather than
 * "clear it": a feed with no name is a row nobody can tell from another in the
 * list, and the controller skips the rename when nothing was typed.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE — `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 nothing would render.
 *
 * @package App\Http\Requests
 */
class CalendarFeedUpdateRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['nullable', 'string', 'max:' . CalendarFeed::NAME_MAX],
        ];
    }

    /**
     * ⚠️ EVERY RULE THE FIELD CAN FAIL. A rule left to fall through answers with
     * a sentence assembled from the snake_case input name, which exists in no
     * translation file on any of the three instances.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $invalid = __('app.feed_name_invalid', ['max' => CalendarFeed::NAME_MAX]);

        return [
            'name.string' => $invalid,
            'name.max' => $invalid,
        ];
    }

    /**
     * The name the reader typed, or an empty string for "leave it".
     *
     * @return string
     */
    public function feedName(): string
    {
        return trim((string) $this->input('name', ''));
    }

    /**
     * Whether finished work rides along.
     *
     * ⚠️ `boolean()`, because an unticked checkbox posts NOTHING — "off" and
     * "the form never had the field" are the same answer here on purpose.
     *
     * @return bool
     */
    public function includeCompleted(): bool
    {
        return $this->boolean('include_completed');
    }

    /**
     * Whether the reader's own time blocks ride along.
     *
     * ⚠️ `boolean()` FOR THE REASON ABOVE, and it matters more here: this box
     * is the only way the switch is ever turned OFF. An unticked checkbox posts
     * nothing at all, so "off" and "the form did not carry the field" have to
     * be the same answer — which they are, and which is exactly what makes a
     * save from a client that has never heard of blocks leave them off rather
     * than on.
     *
     * @return bool
     */
    public function includeTimeBlocks(): bool
    {
        return $this->boolean('include_time_blocks');
    }
}
