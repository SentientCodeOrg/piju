<?php

namespace App\Http\Requests;

use App\Models\CalendarSubscription;
use App\Http\Requests\FormRequest;

/**
 * Subscribing to a calendar, and changing one.
 *
 * ⚠️ THIS VALIDATES THE SHAPE OF THE FORM, NOT THE SAFETY OF THE ADDRESS.
 * Whether this instance may fetch a URL at all is
 * {@see \App\Services\Links\OutboundUrlGuard}'s decision — scheme,
 * credentials, port, reserved names and every address the name resolves to —
 * and it is made in the service, where its refusal reason can be turned into a
 * sentence. A `url` rule here would look like the check and is not one:
 * `https://127.0.0.1/x` passes every framework URL validator there is.
 *
 * ⚠️ NO `authorize()` OF ITS OWN. Ownership is not decidable from the payload:
 * the id is re-matched against the session's admin in one query inside
 * {@see \App\Services\Subscriptions\SubscriptionService::find()}, which
 * is the only place that can answer it.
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
class CalendarSubscriptionRequest extends FormRequest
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
            // ⚠️ NOT `url`. See the class docblock: the framework's rule would
            // wave through every private address there is, and it would refuse
            // `webcal://`, which is what Apple and Google actually hand out.
            'url' => ['required', 'string', 'max:2048'],
            'name' => ['nullable', 'string', 'max:' . CalendarSubscription::NAME_MAX],
            // A closed list, because the value ends up in a `style` attribute.
            'color' => ['nullable', 'string', 'in:' . implode(',', CalendarSubscription::COLOURS)],
        ];
    }

    /**
     * The address as pasted.
     *
     * @return string
     */
    public function feedUrl(): string
    {
        return trim((string) $this->input('url', ''));
    }

    /**
     * What the reader called it, if anything.
     *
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
     * ⚠️ AN ABSENT CHECKBOX IS "NO". A browser sends nothing at all for an
     * unticked box, so `boolean` validation on a missing key is not the same
     * question — this reads the absence as the answer it is.
     *
     * @return bool
     */
    public function isShown(): bool
    {
        return $this->boolean('is_shown');
    }
}
