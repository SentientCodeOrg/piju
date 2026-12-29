<?php

namespace App\Support;

use OpenSSLAsymmetricKey;
use RuntimeException;

/**
 * Signing a JWT, in the two shapes this product actually needs.
 *
 * ⚠️ IT EXISTS BECAUSE THE ES256 CONVERSION WAS ABOUT TO BE WRITTEN TWICE.
 * {@see \App\Services\Auth\Social\AppleClientSecret} mints Apple's client
 * secret; {@see \App\Support\Push\ApnsPushSender} mints APNs' provider token.
 * They are different credentials with different claims and the SAME footgun in
 * the middle, and a second copy of that conversion is a second copy that can be
 * fixed in one place and stay broken in the other. The claims stay with their
 * callers, who know what they mean; the bytes are here.
 *
 * ⚠️ ES256 IS NOT `openssl_sign`'s OUTPUT. OpenSSL answers with an ASN.1 DER
 * SEQUENCE of two INTEGERs, and JOSE wants the two 32-byte halves concatenated,
 * unsigned and zero-padded. Handing a server the DER bytes produces a refusal
 * that names the CLIENT rather than the signature — Apple's is
 * `invalid_client` — which sends you to check an identifier for an hour.
 *
 * ⚠️ AND A KEY OUT OF `.env` HAS ITS NEWLINES ESCAPED, because a dotenv value
 * cannot span lines. A PEM whose line breaks are the two characters
 * backslash-n is not a PEM, and OpenSSL's answer to it is `false` with no
 * reason attached. {@see privateKey()} is the one place that is undone.
 *
 * @package App\Support
 */
final class Jose
{
    /** A P-256 signature is two of these. */
    private const HALF = 32;

    /**
     * Base64url, unpadded — the only encoding a JOSE segment has.
     *
     * @param string $value
     * @return string
     */
    public static function encode(string $value): string
    {
        return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
    }

    /**
     * A PEM as OpenSSL will take it, whatever a dotenv file did to the newlines.
     *
     * @param string $pem
     * @return OpenSSLAsymmetricKey
     * @throws RuntimeException When the bytes will not load as a private key.
     */
    public static function privateKey(string $pem): OpenSSLAsymmetricKey
    {
        $key = openssl_pkey_get_private(str_replace('\n', "\n", trim($pem)));

        if ($key === false) {
            throw new RuntimeException('the signing key will not load as a private key');
        }

        return $key;
    }

    /**
     * `header.payload.signature`, signed ES256.
     *
     * @param array<string, mixed> $header  `alg` and `kid` are the caller's.
     * @param array<string, mixed> $claims
     * @param OpenSSLAsymmetricKey $key
     * @return string
     * @throws RuntimeException When the key will not sign.
     */
    public static function es256(array $header, array $claims, OpenSSLAsymmetricKey $key): string
    {
        return self::signed(self::head('ES256', $header), $claims, $key, true);
    }

    /**
     * `header.payload.signature`, signed RS256 — Google's service accounts.
     *
     * @param array<string, mixed> $header
     * @param array<string, mixed> $claims
     * @param OpenSSLAsymmetricKey $key
     * @return string
     * @throws RuntimeException When the key will not sign.
     */
    public static function rs256(array $header, array $claims, OpenSSLAsymmetricKey $key): string
    {
        return self::signed(self::head('RS256', $header), $claims, $key, false);
    }

    /**
     * `alg`, then whatever the caller named, then `typ`.
     *
     * ⚠️ THE ORDER IS ASSERTED BY A TEST AND IS NOT MERELY TIDINESS. JSON
     * object order carries no meaning to a verifier, so nothing would break —
     * which is exactly why it is worth pinning: a header this product mints is
     * compared byte for byte in `SocialProvidersTest`, and a decoded header
     * whose keys move is a diff nobody can explain months later.
     *
     * @param string $alg
     * @param array<string, mixed> $header
     * @return array<string, mixed>
     */
    private static function head(string $alg, array $header): array
    {
        return ['alg' => $alg] + $header + ['typ' => 'JWT'];
    }

    /**
     * @param array<string, mixed> $header
     * @param array<string, mixed> $claims
     * @param OpenSSLAsymmetricKey $key
     * @param bool $ecdsa Whether the DER signature needs converting.
     * @return string
     */
    private static function signed(array $header, array $claims, OpenSSLAsymmetricKey $key, bool $ecdsa): string
    {
        $input = self::encode((string) json_encode($header)) . '.' . self::encode((string) json_encode($claims));
        $signature = '';

        if (!openssl_sign($input, $signature, $key, OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('the signing key would not sign the token');
        }

        return $input . '.' . self::encode($ecdsa ? self::derToJose($signature) : $signature);
    }

    /**
     * An ASN.1 DER ECDSA signature as JOSE wants it: R and S, 32 bytes each.
     *
     * @param string $der
     * @return string
     * @throws RuntimeException When the bytes are not the SEQUENCE they must be.
     */
    public static function derToJose(string $der): string
    {
        $offset = 0;

        if (($der[$offset++] ?? '') !== "\x30") {
            throw new RuntimeException('ECDSA signature is not a DER sequence');
        }

        // A P-256 signature is short enough that the length is one byte, but
        // the long form is legal and costs two lines to accept.
        $length = ord($der[$offset++] ?? "\x00");

        if ($length > 0x80) {
            $offset += $length - 0x80;
        }

        $parts = [];

        for ($i = 0; $i < 2; $i++) {
            if (($der[$offset++] ?? '') !== "\x02") {
                throw new RuntimeException('ECDSA signature is missing an integer');
            }

            $size = ord($der[$offset++] ?? "\x00");
            $value = substr($der, $offset, $size);
            $offset += $size;

            // ⚠️ DER INTEGERS ARE SIGNED AND JOSE'S ARE NOT. A value whose top
            // bit is set carries a leading zero byte that must come off, and a
            // short value must be padded back up to 32 — get either wrong and
            // the signature verifies on roughly 254 attempts in 255.
            $parts[] = str_pad(ltrim($value, "\x00"), self::HALF, "\x00", STR_PAD_LEFT);
        }

        return $parts[0] . $parts[1];
    }
}
