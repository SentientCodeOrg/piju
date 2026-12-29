<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\HomeCardPreference;

/**
 * How the reader has arranged the front page's cards.
 *
 * ⚠️ THE WHOLE ARRANGEMENT, NEVER ONE CARD. There is no "hide this one" write,
 * because a partial update could not say where a card that is not mentioned
 * belongs — {@see HomeCardPreference::remember()} states the same rule from the
 * other side. So `stacks` is required and is the complete answer.
 *
 * ⚠️ THE NAMES ARE NOT VALIDATED AGAINST THE CARD LIST HERE, on purpose. The
 * service drops what it does not know on the way in AND on the way out, which
 * is where the rule belongs — it is the thing that also has to be true of a row
 * written by an older version of this endpoint. Rejecting here as well would be
 * a second copy of the allow-list, and the one that could fall out of step.
 *
 * What IS enforced here is shape and size: stacks of short strings, no more of
 * them than the page draws. A payload of ten thousand names would otherwise be
 * filtered down to seven by the service, having first been decoded, walked and
 * held in memory.
 *
 * @package App\Http\Requests
 */
class HomeCardsRequest extends FormRequest
{
    /**
     * The longest a card name can be, which is generous for the six that exist.
     *
     * ⚠️ A CEILING, NOT A SPELLING RULE. The allow-list is the service's.
     */
    private const NAME_MAX = 40;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return self::stackRules();
    }

    /**
     * The `stacks` rules on their own, for `home.arrange`
     * ({@see \App\Services\Api\Commands\ArrangeHome}) to validate the same
     * shape rather than a second copy of it drifting from this one.
     *
     * @return array<string, mixed>
     */
    public static function stackRules(): array
    {
        return [
            // ⚠️ `array` AND A SIZE, READ OFF THE SERVICE. However many
            // stacks the page draws is what the service will keep; more is not
            // an arrangement this page could have produced.
            'stacks' => ['required', 'array', 'max:' . HomeCardPreference::STACKS],
            // A stack may be EMPTY — dragging every card out of one is an
            // arrangement, and the separator has to survive it — so no `min`.
            'stacks.*' => ['present', 'array', 'max:50'],
            'stacks.*.*' => ['string', 'max:' . self::NAME_MAX],
        ];
    }

    /**
     * The stacks as the service wants them: plain lists of strings.
     *
     * @return array<int, array<int, string>>
     */
    public function stacks(): array
    {
        return self::normalized((array) $this->validated()['stacks']);
    }

    /**
     * `$validated['stacks']` (or a command's own `Validator::validated()`
     * output — {@see \App\Services\Api\Commands\ArrangeHome}) put back into
     * plain, correctly ordered lists of strings.
     *
     * ⚠️ `ksort()` BEFORE `array_values()`, AND THE ORDER IS THE POINT.
     * `Validator::validated()` reconstructs a wildcard-matched array (`stacks.*`)
     * by walking its OWN internal rule groups rather than the posted order —
     * an array mixing empty and non-empty stacks comes back with every EMPTY
     * one first, keys intact (`2`, `3`, `0`, `1`) but iterated out of order. A
     * bare `array_values()` on that then bakes the scramble in as the new
     * indices, so a reader's second and third stacks silently traded places
     * with an empty one. The keys stay right the whole time — 0..3 name the
     * stack a card was actually posted in — so sorting by them before
     * flattening is the fix, not a defensive `array_values()` that never
     * looks at what it is flattening.
     *
     * ⚠️ AND `array_values()` STILL RUNS ON BOTH LEVELS AFTER THE SORT. JSON
     * sent by a caller that has spliced an array can arrive with holes, and
     * PHP decodes `{"1": "notes"}` to a keyed array — which would put a stack
     * at index 1 with nothing at 0 and silently shift the reader's right-hand
     * column into their left.
     *
     * @param array<int|string, mixed> $stacks
     * @return array<int, array<int, string>>
     */
    public static function normalized(array $stacks): array
    {
        ksort($stacks);

        return array_map(
            static fn ($names): array => array_map('strval', array_values((array) $names)),
            array_values($stacks)
        );
    }
}
