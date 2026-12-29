<?php

namespace App\Services\Auth\Social;

use App\Models\AppleGrant;
use App\Support\OAuthError;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Signing in with an Apple account.
 *
 * ⚠️ THREE THINGS APPLE DOES THAT GOOGLE DOES NOT, and every one of them
 * reaches further than this class:
 *
 *  1. **The client secret is minted, not stored.** {@see AppleClientSecret}.
 *  2. **It answers with a form POST**, because asking for any scope forces
 *     `response_mode=form_post`. A cross-site POST carries no `SameSite=Lax`
 *     cookie, so that request reaches us with no session at all — the whole
 *     reason `SocialController::form()` exists.
 *  3. **The name is given once and never again.** Apple posts `user` — a JSON
 *     blob with the person's name in it — alongside the FIRST authorisation and
 *     never afterwards. A deployment that discards it has no way to ask for it
 *     again short of the person revoking the app in their Apple settings, so
 *     the controller reads it on the way past and hands it here.
 *
 * ⚠️ AND THE ADDRESS MAY BE A RELAY. Somebody who chooses "Hide My Email" gets
 * an `@privaterelay.appleid.com` address that forwards to their real one. It is
 * a real, deliverable, unique address and this application treats it as one —
 * mail to it arrives. What it is not is a way to recognise the same human
 * elsewhere, which is exactly why the identity is the `sub` claim and never the
 * address.
 *
 * @package App\Services\Auth\Social
 */
final class AppleProvider implements SocialProvider
{
    public const AUTH_URI = 'https://appleid.apple.com/auth/authorize';
    public const TOKEN_URI = 'https://appleid.apple.com/auth/token';
    public const REVOKE_URI = 'https://appleid.apple.com/auth/revoke';

    private const ISSUERS = ['https://appleid.apple.com'];

    /** Seconds a request to the token endpoint may take. */
    private const TIMEOUT = 15;

    /** What the last {@see claims()} exchange handed back, for {@see keepGrant()}. */
    private string $refreshToken = '';

    public function slug(): string
    {
        return 'apple';
    }

    public function label(): string
    {
        return (string) config('social.providers.apple.label', 'Apple');
    }

    public function isConfigured(): bool
    {
        return $this->clientId() !== ''
            && $this->setting('team_id') !== ''
            && $this->setting('key_id') !== ''
            && $this->setting('private_key') !== '';
    }

    public function usesFormPost(): bool
    {
        return true;
    }

    public function authUrl(string $redirectUri, string $state, string $nonce): string
    {
        return self::AUTH_URI . '?' . http_build_query([
            'client_id' => $this->clientId(),
            'redirect_uri' => $redirectUri,
            'response_type' => 'code',
            // ⚠️ ASKING FOR THESE IS WHAT FORCES `form_post`. Apple allows a
            // query-string answer only to a request that asks for nothing —
            // and a sign-in that learns no address makes an account nobody can
            // be invited to, mailed about, or recover.
            'scope' => 'name email',
            'response_mode' => 'form_post',
            'state' => $state,
            'nonce' => $nonce,
        ]);
    }

    public function claims(string $code, string $redirectUri, string $nonce): array
    {
        $secret = AppleClientSecret::mint(
            $this->setting('team_id'),
            $this->setting('key_id'),
            $this->clientId(),
            $this->setting('private_key'),
        );

        $response = Http::asForm()
            ->timeout(self::TIMEOUT)
            ->post(self::TOKEN_URI, [
                'code' => $code,
                'client_id' => $this->clientId(),
                'client_secret' => $secret,
                'redirect_uri' => $redirectUri,
                'grant_type' => 'authorization_code',
            ]);

        $body = (array) $response->json();

        if ($response->failed() || isset($body['error'])) {
            throw new SocialRefused(OAuthError::sentence($body, $response->status()));
        }

        $idToken = (string) ($body['id_token'] ?? '');
        $this->refreshToken = (string) ($body['refresh_token'] ?? '');

        if ($idToken === '') {
            throw new SocialRefused('Apple returned no id_token');
        }

        return IdToken::claims($idToken, self::ISSUERS, $this->clientId(), $nonce);
    }

    /**
     * Keep the refresh token this sign-in was issued, so deleting the account
     * can revoke it — App Store guideline 5.1.1(v). One row per person and
     * issuing client; a later sign-in replaces it.
     *
     * @param int $userId
     * @return void
     */
    public function keepGrant(int $userId): void
    {
        if ($this->refreshToken === '') {
            return;
        }

        // Never a reason to refuse the sign-in — e.g. a deploy before its migration.
        try {
            AppleGrant::updateOrCreate(
                ['user_id' => $userId, 'client_id' => $this->clientId()],
                ['refresh_token' => $this->refreshToken],
            );
        } catch (Throwable $e) {
            Log::warning('Apple grant not kept', ['user_id' => $userId, 'exception' => $e::class]);
        }
    }

    /**
     * Revoke these grants at Apple, under the client that issued each.
     *
     * ⚠️ BEST EFFORT, AND IT NEVER THROWS. It runs while an account is being
     * deleted; Apple being slow or refusing must not keep the account. A
     * failure is logged with the status or exception CLASS — never the token,
     * never a message that might carry it.
     *
     * @param iterable<AppleGrant> $grants
     * @return void
     */
    public function revoke(iterable $grants): void
    {
        // No key, no client secret, nothing to sign a revocation with. Said out
        // loud, because the caller deletes the grants either way and this is
        // the last trace that Apple still holds one.
        if ($this->setting('team_id') === '' || $this->setting('key_id') === '' || $this->setting('private_key') === '') {
            $held = collect($grants);

            if ($held->isNotEmpty()) {
                Log::warning('Apple tokens not revoked: Sign in with Apple is not configured', [
                    'user_id' => $held->first()->user_id,
                    'grants' => $held->count(),
                ]);
            }

            return;
        }

        foreach ($grants as $grant) {
            try {
                $response = Http::asForm()
                    ->timeout(self::TIMEOUT)
                    ->post(self::REVOKE_URI, [
                        'client_id' => $grant->client_id,
                        'client_secret' => AppleClientSecret::mint(
                            $this->setting('team_id'),
                            $this->setting('key_id'),
                            $grant->client_id,
                            $this->setting('private_key'),
                        ),
                        'token' => $grant->refresh_token,
                        'token_type_hint' => 'refresh_token',
                    ]);

                if ($response->failed()) {
                    Log::warning('Apple token revocation refused', ['user_id' => $grant->user_id, 'status' => $response->status()]);
                }
            } catch (Throwable $e) {
                Log::warning('Apple token revocation failed', ['user_id' => $grant->user_id, 'exception' => $e::class]);
            }
        }
    }

    /**
     * The name out of the `user` blob Apple posts with a first authorisation.
     *
     * ⚠️ IT IS A STRING OF JSON IN A FORM FIELD, and it is attacker-shaped
     * input like any other: the POST it rides on is unauthenticated by
     * definition. Nothing here decides WHO anybody is — that is the `sub` claim
     * inside a token we fetched ourselves — so the worst a hostile value
     * achieves is a silly display name on an account it cannot reach.
     *
     * @param mixed $raw The raw `user` field, if there was one.
     * @return string|null
     */
    public static function nameFrom(mixed $raw): ?string
    {
        if (!is_string($raw) || $raw === '') {
            return null;
        }

        $decoded = json_decode($raw, true);

        if (!is_array($decoded) || !is_array($decoded['name'] ?? null)) {
            return null;
        }

        $name = trim(
            (string) ($decoded['name']['firstName'] ?? '')
            . ' '
            . (string) ($decoded['name']['lastName'] ?? '')
        );

        return $name === '' ? null : mb_substr($name, 0, 191);
    }

    /**
     * @return string Empty when unset.
     */
    private function clientId(): string
    {
        return $this->setting('client_id');
    }

    /**
     * @param string $key
     * @return string Empty when unset.
     */
    private function setting(string $key): string
    {
        return trim((string) config("social.providers.apple.{$key}", ''));
    }
}
