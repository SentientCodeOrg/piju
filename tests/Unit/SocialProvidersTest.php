<?php

namespace Tests\Unit;

use App\Services\Auth\Social\AppleClientSecret;
use App\Services\Auth\Social\SocialProviders;
use Illuminate\Support\Facades\Config;
use Tests\UnitTestCase;

/**
 * The two consumer identity providers, before any of it reaches a request.
 *
 * Two properties:
 *
 *  1. **Unconfigured is off.** A button that opens a consent screen for an
 *     empty client id fails at Google's end, with Google's error page.
 *  2. **Apple's client secret is a real ES256 JWT.** OpenSSL signs into ASN.1
 *     DER and JOSE wants the two halves raw — hand Apple the DER bytes and it
 *     answers `invalid_client`, a refusal that names the client rather than the
 *     signature and sends you to check the services id for an hour.
 *
 * @package Tests\Unit
 */
class SocialProvidersTest extends UnitTestCase
{
    public function test_a_provider_without_credentials_is_not_offered(): void
    {
        Config::set('social.providers.google.client_id', '');
        Config::set('social.providers.google.client_secret', '');

        $this->assertNull(SocialProviders::usable('google'));
        $this->assertSame([], array_filter(
            SocialProviders::configured(),
            static fn ($provider): bool => $provider->slug() === 'google'
        ));
    }

    public function test_a_provider_with_credentials_is(): void
    {
        Config::set('social.providers.google.client_id', 'client.apps.googleusercontent.com');
        Config::set('social.providers.google.client_secret', 'a-secret');

        $google = SocialProviders::usable('google');

        $this->assertNotNull($google);
        $this->assertSame('Google', $google->label());
        $this->assertFalse($google->usesFormPost());
    }

    /** A slug nobody has heard of answers exactly as an unconfigured one does. */
    public function test_an_unknown_slug_is_nothing(): void
    {
        $this->assertNull(SocialProviders::usable('facebook'));
    }

    /** A slug with no label — a row the removed Sentient OS handoff left — is drawn as itself. */
    public function test_a_label_falls_back_to_the_slug(): void
    {
        $this->assertSame('Google', SocialProviders::label('google'));
        $this->assertSame('4l1', SocialProviders::label('4l1'));
    }

    /**
     * The DER-to-JOSE conversion, checked the only way that means anything:
     * by verifying the signature it produces against the public half.
     */
    public function test_apples_client_secret_is_a_verifiable_es256_jwt(): void
    {
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        openssl_pkey_export($key, $pem);
        $public = openssl_pkey_get_details($key)['key'];

        // As it arrives out of `.env`: one line, newlines escaped.
        $escaped = str_replace("\n", '\n', $pem);

        $jwt = AppleClientSecret::mint('TEAMID1234', 'KEYID5678', 'app.piju.web', $escaped);

        [$header, $payload, $signature] = explode('.', $jwt);

        $this->assertSame(
            ['alg' => 'ES256', 'kid' => 'KEYID5678', 'typ' => 'JWT'],
            json_decode(self::decode($header), true)
        );

        $claims = json_decode(self::decode($payload), true);
        $this->assertSame('TEAMID1234', $claims['iss']);
        $this->assertSame('app.piju.web', $claims['sub']);
        $this->assertSame(AppleClientSecret::AUDIENCE, $claims['aud']);
        $this->assertGreaterThan(time(), $claims['exp']);

        $raw = self::decode($signature);
        $this->assertSame(64, strlen($raw), 'An ES256 signature is R and S, 32 bytes each.');

        $this->assertSame(
            1,
            openssl_verify($header . '.' . $payload, self::toDer($raw), $public, OPENSSL_ALGO_SHA256),
            'Apple would answer invalid_client to this secret.'
        );
    }

    public function test_a_key_that_is_not_a_key_is_refused_rather_than_signed_with(): void
    {
        $this->expectException(\App\Services\Auth\Social\SocialRefused::class);

        AppleClientSecret::mint('TEAM', 'KEY', 'app.piju.web', 'not a pem');
    }

    /**
     * @param string $value
     * @return string
     */
    private static function decode(string $value): string
    {
        $padded = strtr($value, '-_', '+/');

        return (string) base64_decode($padded . str_repeat('=', (4 - strlen($padded) % 4) % 4), true);
    }

    /**
     * The inverse of what AppleClientSecret does, so openssl_verify can read it.
     *
     * @param string $raw R and S, 32 bytes each.
     * @return string
     */
    private static function toDer(string $raw): string
    {
        $parts = [];

        foreach ([substr($raw, 0, 32), substr($raw, 32)] as $half) {
            $half = ltrim($half, "\x00");

            // A DER INTEGER is signed: a leading byte with its top bit set
            // needs a zero in front of it or it reads as negative.
            if ($half === '' || ord($half[0]) > 0x7f) {
                $half = "\x00" . $half;
            }

            $parts[] = "\x02" . chr(strlen($half)) . $half;
        }

        $body = implode('', $parts);

        return "\x30" . chr(strlen($body)) . $body;
    }
}
