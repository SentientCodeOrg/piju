<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * How the reader has arranged the front page's quick-link bar.
 *
 * ⚠️ THE WHOLE BAR, NEVER ONE LINK, and this is the rule that makes ONE
 * endpoint enough for all three gestures. Dragging, taking a link off and
 * putting one on are the same write: the browser rebuilds the bar's keys from
 * the DOM — pills and the hidden markers standing where removed links were —
 * and posts the lot. {@see \App\Services\HomeLinkPreference::remember()}
 * states the same rule from the other side.
 *
 * ⚠️ THE KEYS ARE NOT VALIDATED AGAINST THE CATALOGUE HERE, on purpose, and for
 * the reason {@see HomeCardsRequest} gives: the service drops what it does not
 * know on the way in AND on the way out, which is where the rule belongs — it
 * also has to be true of a row written by an older version of this endpoint, or
 * naming a saved view that has since been deleted. A second copy of the
 * allow-list is the one that falls out of step.
 *
 * What IS enforced here is shape and size. A payload of ten thousand keys would
 * otherwise be decoded, walked and held in memory before the service filtered
 * it down to a handful.
 *
 * @package App\Http\Requests
 */
class HomeLinksRequest extends FormRequest
{
    /**
     * The longest a link key can be.
     *
     * ⚠️ A CEILING, NOT A SPELLING RULE — the allow-list is the service's. The
     * longest key that exists is `saved:` plus an id, so this is generous by an
     * order of magnitude and still refuses a paragraph.
     */
    private const KEY_MAX = 40;

    /**
     * The most links a bar can be posted with.
     *
     * ⚠️ IT COUNTS THE REMOVED ONES TOO, because they are in the string: a
     * reader with many saved views can genuinely put a dozen on and take a
     * dozen off, and the ceiling is here to refuse a payload no browser could
     * have built rather than to cap what somebody may arrange.
     */
    private const KEYS_MAX = 100;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ `present` RATHER THAN `required`. An empty bar is a real
            // arrangement — a reader may take every link off — and `required`
            // rejects an empty array. What the service does with it is its own
            // call, and it refuses to store nothing for a separate reason.
            'links' => ['present', 'array', 'max:' . self::KEYS_MAX],
            'links.*' => ['string', 'max:' . self::KEY_MAX],
        ];
    }

    /**
     * The bar as the service wants it: a plain list of strings.
     *
     * ⚠️ `array_values()`. JSON sent by a browser that has spliced an array can
     * arrive with holes, and PHP decodes `{"1": "week"}` to a keyed array —
     * which would store the reader's bar in an order nothing on screen was in.
     *
     * @return array<int, string>
     */
    public function links(): array
    {
        return array_map('strval', array_values((array) $this->validated()['links']));
    }
}
