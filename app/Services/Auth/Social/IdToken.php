<?php

namespace App\Services\Auth\Social;

/**
 * The claims inside an OpenID Connect id_token, and the four checks that make
 * them mean something.
 *
 * ⚠️ THE SIGNATURE IS NOT VERIFIED HERE, AND THAT IS SAFE FOR EXACTLY ONE
 * REASON: this application only ever reads a token it fetched ITSELF, over TLS,
 * from the provider's own token endpoint, in direct answer to a code exchange
 * authenticated with our client credentials. Google documents that case as one
 * where verification may be skipped, and Apple's token endpoint is the same
 * shape. The transport is the proof.
 *
 * ⚠️ WHICH MEANS ONE CHANGE WOULD BREAK IT: accepting an id_token that arrived
 * from a BROWSER — the implicit flow, a "sign in with Google" JavaScript
 * button, a mobile client posting one to an API. A token from a browser is
 * attacker-supplied and a payload nobody checked the signature of is a payload
 * anybody can write. If that day comes, this class fetches JWKS first and
 * nothing else here is reusable.
 *
 * ⚠️ AND THE FOUR CHECKS ARE NOT OPTIONAL EITHER. `aud` stops a token minted
 * for a different application being replayed at ours; `iss` stops a provider
 * being impersonated by whatever else answers on that host; `exp` stops one
 * being kept; `nonce` ties it to the flow THIS browser started, which is what
 * makes the whole exchange a sign-in rather than something an attacker can hand
 * somebody.
 *
 * @package App\Services\Auth\Social
 */
final class IdToken
{
    /** Seconds of clock skew tolerated on `exp`. */
    private const LEEWAY = 60;

    /**
     * Read a token and refuse it unless every check passes.
     *
     * @param string $jwt      The compact token, as the token endpoint returned it.
     * @param array<int, string> $issuers Accepted `iss` values — Google has two spellings.
     * @param string $audience Our client id at this provider.
     * @param string $nonce    The nonce this browser's flow put in the request.
     * @return array<string, mixed>
     * @throws SocialRefused
     */
    public static function claims(string $jwt, array $issuers, string $audience, string $nonce): array
    {
        $parts = explode('.', $jwt);

        if (count($parts) !== 3) {
            throw new SocialRefused('id_token is not a compact JWS');
        }

        $json = self::decode($parts[1]);

        if ($json === null) {
            throw new SocialRefused('id_token payload is not base64url');
        }

        $claims = json_decode($json, true);

        if (!is_array($claims)) {
            throw new SocialRefused('id_token payload is not a JSON object');
        }

        $iss = (string) ($claims['iss'] ?? '');
        if (!in_array($iss, $issuers, true)) {
            throw new SocialRefused("id_token issuer is {$iss}");
        }

        // ⚠️ `aud` MAY BE A LIST, and a string comparison against an array is
        // not merely wrong here, it is a refusal of every valid token.
        $aud = $claims['aud'] ?? '';
        $audiences = is_array($aud) ? array_map('strval', $aud) : [(string) $aud];
        if ($audience === '' || !in_array($audience, $audiences, true)) {
            throw new SocialRefused('id_token was minted for another application');
        }

        if ((int) ($claims['exp'] ?? 0) + self::LEEWAY <= time()) {
            throw new SocialRefused('id_token has expired');
        }

        // ⚠️ BOTH SIDES MUST BE NON-EMPTY. `hash_equals('', '')` is TRUE, so a
        // provider that dropped the claim would match a flow that never minted
        // one — and the tie to this browser, the only thing making the exchange
        // a sign-in rather than a gift, would silently stop existing.
        $given = (string) ($claims['nonce'] ?? '');
        if ($nonce === '' || $given === '' || !hash_equals($nonce, $given)) {
            throw new SocialRefused('id_token nonce does not match the flow that started here');
        }

        if ((string) ($claims['sub'] ?? '') === '') {
            throw new SocialRefused('id_token names no subject');
        }

        return $claims;
    }

    /**
     * @param string $value
     * @return string|null Null when the input is not valid base64url.
     */
    private static function decode(string $value): ?string
    {
        $padded = strtr($value, '-_', '+/');
        $padded .= str_repeat('=', (4 - strlen($padded) % 4) % 4);

        $decoded = base64_decode($padded, true);

        return $decoded === false ? null : $decoded;
    }
}
