<?php

namespace App\Http\Requests;

use App\Models\CalendarSubscription;
use App\Http\Requests\FormRequest;

/**
 * Renaming a subscribed calendar, recolouring it, or taking it off the grid.
 *
 * ⚠️ ITS OWN CLASS BECAUSE `url` IS REQUIRED ON THE WAY IN AND ABSENT
 * AFTERWARDS. Sharing {@see CalendarSubscriptionRequest} made every rename fail
 * validation and bounce — the row's address is not in the edit form, and it must
 * not be: re-rendering a credential into a page so a validator can see it again
 * is the opposite of what this feature does with it. The pair mirrors
 * {@see CalendarFeedRequest} / {@see CalendarFeedUpdateRequest} next door.
 *
 * ⚠️ NO `authorize()` OF ITS OWN. Ownership is not decidable from the payload:
 * the id is re-matched against the session's admin in one query inside
 * {@see \App\Services\Subscriptions\SubscriptionService::find()}.
 *
 * ⚠️ IT EXTENDS THIS APPLICATION'S OWN `FormRequest`, NOT LARAVEL'S. It used
 * to extend `Illuminate\Foundation\Http\FormRequest` directly, so a refusal
 * answered Laravel's stock `{message, errors}` — which the React settings
 * dialog's one transport (`resources/js/web/settings/useSettingsForm.ts`) can
 * read, but nothing else in this product's ~770 fetch() callers can. The base
 * class emits `{success, error, message, errors}` at 422 as well, and
 * `$respondsWithJson = false` keeps today's behaviour for a classic browser
 * post exactly: a form submitted by a browser still bounces back to the screen
 * with the error bag, because `wantsJsonFailure()` is false unless the caller
 * asked for JSON or sent `X-Requested-With` — which every fetch here does. See
 * dev-docs/2026-09-05-react-settings-dialog.md §3.3.
 *
 * @package App\Http\Requests
 */
class CalendarSubscriptionUpdateRequest extends FormRequest
{
    /** A browser form as well as a fetch(): fail a classic post back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return bool
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['nullable', 'string', 'max:' . CalendarSubscription::NAME_MAX],
            // A closed list, because the value ends up in a `style` attribute.
            'color' => ['nullable', 'string', 'in:' . implode(',', CalendarSubscription::COLOURS)],
        ];
    }

    /**
     * @return string
     */
    public function subscriptionName(): string
    {
        return trim((string) $this->input('name', ''));
    }

    /**
     * @return string|null
     */
    public function colour(): ?string
    {
        $colour = $this->input('color');

        return is_string($colour) && $colour !== '' ? $colour : null;
    }

    /**
     * Whether this one is drawn on the grid.
     *
     * ⚠️ AN ABSENT CHECKBOX IS "NO", and that is the whole reason this is a
     * method rather than a validation rule. A browser sends nothing at all for
     * an unticked box, so `boolean` validation on a missing key answers a
     * different question — this reads the absence as the answer it is.
     *
     * @return bool
     */
    public function isShown(): bool
    {
        return $this->boolean('is_shown');
    }
}
