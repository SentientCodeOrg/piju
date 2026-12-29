<?php

namespace App\Services\Auth\Social;

use App\Support\Jose;
use RuntimeException;

/**
 * Apple's client secret, which is not a secret you store but one you mint.
 *
 * ⚠️ APPLE IS THE ONLY PROVIDER HERE WITH NO FIXED SECRET. What its token
 * endpoint wants in `client_secret` is a JWT signed ES256 with the `.p8` key
 * downloaded once from the developer portal — issued by the team, about the
 * services id, addressed to Apple. It may live up to six months; this mints one
 * per exchange, because a credential kept nowhere cannot leak from anywhere and
 * the signature costs under a millisecond.
 *
 * ⚠️ THE BYTES MOVED TO {@see \App\Support\Jose} AND THE CLAIMS DID NOT. ES256
 * is not `openssl_sign`'s output — OpenSSL answers with an ASN.1 DER SEQUENCE
 * and JOSE wants two 32-byte halves — and a `.p8` out of `.env` has its
 * newlines escaped, because a dotenv value cannot span lines. Both of those are
 * true of APNs' provider token as well, and the second copy of that conversion
 * would have been the one that stayed broken. What stays HERE is what only this
 * caller knows: that Apple is the audience of its own client secret, that the
 * issuer is the team and the subject is the services id, and that a refusal
 * arrives as `invalid_client` rather than as anything about a signature.
 *
 * @package App\Services\Auth\Social
 */
final class AppleClientSecret
{
    /** Apple is the audience of its own client secret. */
    public const AUDIENCE = 'https://appleid.apple.com';

    /** How long a minted secret is good for. Apple's ceiling is six months. */
    private const LIFETIME = 3600;

    /**
     * @param string $teamId
     * @param string $keyId
     * @param string $clientId The services id.
     * @param string $privateKey PEM, possibly with escaped newlines.
     * @return string
     * @throws SocialRefused When the key will not load or will not sign.
     */
    public static function mint(string $teamId, string $keyId, string $clientId, string $privateKey): string
    {
        $now = time();

        try {
            return Jose::es256(
                ['kid' => $keyId],
                [
                    'iss' => $teamId,
                    'iat' => $now,
                    'exp' => $now + self::LIFETIME,
                    'aud' => self::AUDIENCE,
                    'sub' => $clientId,
                ],
                Jose::privateKey($privateKey)
            );
        } catch (RuntimeException $e) {
            // ⚠️ RE-THROWN AS THIS PACKAGE'S OWN REFUSAL, because every caller
            // of this class catches `SocialRefused` and nothing catches a bare
            // RuntimeException — a key that will not load would otherwise be a
            // 500 on the sign-in page rather than the refusal it is.
            //
            // ⚠️ `RuntimeException`, NOT `Throwable`. Jose raises exactly that
            // for the four things that can go wrong with a key or a signature,
            // and every one of them is a deployment that is wrong rather than
            // code that is broken. Catching Throwable also swallowed a TypeError
            // or an Error out of Jose — a genuine bug — and reported it to the
            // visitor as an ordinary failed sign-in, logged at `warning`, when
            // it should have been the 500 it is.
            //
            // ⚠️ AND THE PROVIDER IS NAMED WITHOUT BEING GLUED ONTO A SENTENCE.
            // This read `'the Apple signing key ' . $e->getMessage()`, and
            // Jose's messages are already whole clauses — so a malformed `.p8`
            // logged "the Apple signing key the signing key will not load as a
            // private key", and a signature fault produced a sentence that sent
            // the reader to check the key when the fault was in the bytes.
            throw new SocialRefused('Apple sign-in: ' . $e->getMessage());
        }
    }
}
