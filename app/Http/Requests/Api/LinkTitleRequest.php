<?php

namespace App\Http\Requests\Api;

use App\Http\Requests\FormRequest;

/**
 * One address, on its way to being asked what it is called — the device
 * counterpart of {@see \App\Http\Requests\LinkTitleRequest}.
 *
 * ⚠️ THE SCHEME IS CHECKED HERE, UNLIKE THE WEB TWIN. The web box answers a
 * refusal as a 200 with `success: false` because pasting a bad link into a
 * task is an ordinary thing to do; a device calling this endpoint with a
 * non-http(p) scheme sent malformed input, and a 422 says so. Everything past
 * the scheme — credentials, port, name, and every address the name resolves
 * to — is still {@see \App\Services\Links\OutboundUrlGuard}'s alone; this
 * class only reads `parse_url()`'s own idea of the scheme, never the guard's.
 *
 * @package App\Http\Requests\Api
 */
class LinkTitleRequest extends FormRequest
{
    /**
     * Matches {@see \App\Http\Requests\LinkTitleRequest::MAX_LENGTH} and the
     * guard's own ceiling.
     */
    public const MAX_LENGTH = 2048;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'url' => [
                'required',
                'string',
                'max:' . self::MAX_LENGTH,
                function (string $attribute, mixed $value, \Closure $fail): void {
                    $scheme = strtolower((string) parse_url((string) $value, PHP_URL_SCHEME));

                    if ($scheme !== 'http' && $scheme !== 'https') {
                        $fail(__('app.link_title_scheme_invalid'));
                    }
                },
            ],
        ];
    }
}
