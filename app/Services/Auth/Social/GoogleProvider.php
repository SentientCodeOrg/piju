<?php

namespace App\Services\Auth\Social;

use App\Support\OAuthError;
use Illuminate\Support\Facades\Http;

/**
 * Signing in with a Google account.
 *
 * ⚠️ THE SAME OAUTH CLIENT THE CALENDAR USES, deliberately — one client per
 * product, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, the rule
 * {@see \App\Services\Google\GoogleCalendarSettings} already states. A second
 * client would mean a second consent screen to verify and a second pair to
 * rotate, for the same application. What it does need is its own REDIRECT URI
 * registered beside the calendar one: Google matches those literally.
 *
 * ⚠️ AND THE SCOPES ARE THE THREE THAT SAY WHO SOMEBODY IS. `openid email
 * profile` and nothing else — this is a sign-in, not an integration, and a
 * consent screen that asked for a calendar to let somebody in would be asking
 * for something the button did not promise.
 *
 * @package App\Services\Auth\Social
 */
final class GoogleProvider implements SocialProvider
{
    public const AUTH_URI = 'https://accounts.google.com/o/oauth2/v2/auth';
    public const TOKEN_URI = 'https://oauth2.googleapis.com/token';

    /** Both spellings Google mints, and it uses each of them. */
    private const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

    /** Seconds a request to the token endpoint may take. */
    private const TIMEOUT = 15;

    public function slug(): string
    {
        return 'google';
    }

    public function label(): string
    {
        return (string) config('social.providers.google.label', 'Google');
    }

    public function isConfigured(): bool
    {
        return $this->clientId() !== '' && $this->clientSecret() !== '';
    }

    public function usesFormPost(): bool
    {
        return false;
    }

    public function authUrl(string $redirectUri, string $state, string $nonce): string
    {
        return self::AUTH_URI . '?' . http_build_query([
            'client_id' => $this->clientId(),
            'redirect_uri' => $redirectUri,
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'state' => $state,
            'nonce' => $nonce,
            // ⚠️ NO `access_type=offline` AND NO `prompt=consent`, which is the
            // opposite of the calendar connection and right for the opposite
            // reason. A refresh token is a credential to keep, and this flow
            // keeps nothing: the id_token is read once, in this request, to
            // learn who pressed the button. Asking for consent every time would
            // also make signing in slower than typing a password.
            'include_granted_scopes' => 'false',
        ]);
    }

    public function claims(string $code, string $redirectUri, string $nonce): array
    {
        $response = Http::asForm()
            ->timeout(self::TIMEOUT)
            ->post(self::TOKEN_URI, [
                'code' => $code,
                'client_id' => $this->clientId(),
                'client_secret' => $this->clientSecret(),
                'redirect_uri' => $redirectUri,
                'grant_type' => 'authorization_code',
            ]);

        $body = (array) $response->json();

        if ($response->failed() || isset($body['error'])) {
            throw new SocialRefused(OAuthError::sentence($body, $response->status()));
        }

        $idToken = (string) ($body['id_token'] ?? '');

        if ($idToken === '') {
            throw new SocialRefused('Google returned no id_token');
        }

        return IdToken::claims($idToken, self::ISSUERS, $this->clientId(), $nonce);
    }

    /**
     * @return string Empty when unset.
     */
    private function clientId(): string
    {
        return trim((string) config('social.providers.google.client_id', ''));
    }

    /**
     * @return string Empty when unset.
     */
    private function clientSecret(): string
    {
        return trim((string) config('social.providers.google.client_secret', ''));
    }
}
