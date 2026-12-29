<?php

namespace App\Support;

/**
 * One short line about an OAuth token endpoint's refusal.
 *
 * ⚠️ SHARED BY EVERY OAUTH FLOW IN THE PRODUCT, and it has to be: the sign-in
 * providers and the calendar connection talk to the SAME Google token endpoint
 * and get the same `{error, error_description}` back. This was a private copy
 * in GoogleCalendarOAuth and a second copy beside the sign-in providers, which
 * is one formatter written twice and two places to fix a message.
 *
 * ⚠️ 200 CHARACTERS BECAUSE OF WHERE IT LANDS. The calendar writes it to
 * `google_accounts.last_error`, a varchar(255) the settings page prints; sign-in
 * writes it to the log. The tighter of the two bounds is the one to keep.
 *
 * ⚠️ AND ON THE SIGN-IN PATH IT NEVER REACHES A READER. "redirect_uri mismatch"
 * is a deployment mistake, not something the person pressing the button can act
 * on — they get one sentence, the log gets this.
 *
 * @package App\Support
 */
final class OAuthError
{
    /**
     * @param array<string, mixed> $body
     * @param int $status
     * @return string
     */
    public static function sentence(array $body, int $status): string
    {
        $error = (string) ($body['error'] ?? ('HTTP ' . $status));
        $detail = (string) ($body['error_description'] ?? '');

        $message = $detail === '' ? $error : ($error . ': ' . $detail);

        return mb_substr(preg_replace('/\s+/', ' ', $message) ?? $error, 0, 200);
    }
}
