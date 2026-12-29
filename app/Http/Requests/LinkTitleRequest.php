<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * One address, on its way to being asked what it is called.
 *
 * ⚠️ NOTHING IS VALIDATED ABOUT THE URL HERE beyond its being a bounded string,
 * and that is deliberate. Which addresses may be fetched is a security question
 * with a dozen parts to it — scheme, credentials, port, name, and every address
 * the name resolves to — and it is answered in one place,
 * {@see \App\Services\Links\OutboundUrlGuard}. A `url` rule here would
 * look like that answer without being it: Laravel's validator is happy with
 * `http://127.0.0.1/`.
 *
 * @package App\Http\Requests
 */
class LinkTitleRequest extends FormRequest
{
    /**
     * The longest address entertained.
     *
     * Matches the guard's own ceiling. Real URLs run long — a tracking-tagged
     * one easily passes a kilobyte — and this is well past any of them while
     * still being a bound.
     */
    public const MAX_LENGTH = 2048;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'url' => ['required', 'string', 'max:' . self::MAX_LENGTH],
        ];
    }
}
