<?php

/**
 * A WebAuthn authenticator, in PHP, for the tests.
 *
 * ⚠️ IT EXISTS BECAUSE THE ALTERNATIVE IS NOT TESTING PASSKEYS AT ALL. Every
 * check that matters — the signature, the RP-ID hash, the challenge, the
 * origin, the user-verification flag, the counter — only happens against a real
 * credential produced by something holding a real key. A test that feeds the
 * service a hand-written array exercises the JSON parsing and nothing else, and
 * would pass just as happily against a verifier that skipped the signature.
 *
 * So this generates a P-256 key, assembles the CBOR the specification
 * describes, and signs with it. What comes out is what a browser sends.
 *
 * ⚠️ AND IT CAN LIE ON PURPOSE. `assert()` takes a `$counter` and a `$sign`
 * closure so a test can replay an old counter or corrupt a signature and watch
 * the ceremony refuse it — which is the only way to know the ceremony is
 * running at all.
 *
 * @package Tests\Support
 */

namespace Tests\Support;

use CBOR\ByteStringObject;
use CBOR\MapObject;
use CBOR\NegativeIntegerObject;
use CBOR\TextStringObject;
use CBOR\UnsignedIntegerObject;
use ParagonIE\ConstantTime\Base64UrlSafe;
use RuntimeException;

class SoftwareAuthenticator
{
    /** User present. */
    private const FLAG_UP = 0x01;

    /** User verified — what `userVerification: required` insists on. */
    private const FLAG_UV = 0x04;

    /** Attested credential data is present; set on registration only. */
    private const FLAG_AT = 0x40;

    /** @var resource|\OpenSSLAsymmetricKey */
    private $key;

    private string $credentialId;

    private int $counter = 0;

    /**
     * ⚠️ KEPT FROM REGISTRATION, exactly as a real authenticator keeps it. A
     * discoverable credential returns the user handle on every assertion — it
     * is how the server knows whose key it is without being told an address —
     * and the ceremony refuses an assertion that omits it.
     */
    private string $userHandle = '';

    /**
     * ⚠️ THE KEY CAN BE CARRIED IN, and that is not for the tests. Verifying
     * the BROWSER half of this feature means registering in one PHP process
     * and asserting in another, with the page doing the encoding in between —
     * so `state()` and this parameter let one device outlive a process. The
     * tests never pass either and get a fresh key every time.
     *
     * @param string $rpId
     * @param string $origin
     * @param array{pem: string, credentialId: string, userHandle: string, counter: int}|null $state
     */
    public function __construct(
        private readonly string $rpId,
        private readonly string $origin,
        ?array $state = null,
    ) {
        if ($state !== null) {
            $key = openssl_pkey_get_private($state['pem']);

            if ($key === false) {
                throw new RuntimeException('Could not read the key: ' . openssl_error_string());
            }

            $this->key = $key;
            $this->credentialId = base64_decode($state['credentialId'], true) ?: '';
            $this->userHandle = base64_decode($state['userHandle'], true) ?: '';
            $this->counter = $state['counter'];

            return;
        }

        $key = openssl_pkey_new([
            'private_key_type' => OPENSSL_KEYTYPE_EC,
            'curve_name' => 'prime256v1',
        ]);

        if ($key === false) {
            throw new RuntimeException('Could not generate a key: ' . openssl_error_string());
        }

        $this->key = $key;
        $this->credentialId = random_bytes(32);
    }

    /**
     * Everything needed to rebuild this device in another process.
     *
     * @return array{pem: string, credentialId: string, userHandle: string, counter: int}
     */
    public function state(): array
    {
        $pem = '';
        openssl_pkey_export($this->key, $pem);

        return [
            'pem' => $pem,
            'credentialId' => base64_encode($this->credentialId),
            'userHandle' => base64_encode($this->userHandle),
            'counter' => $this->counter,
        ];
    }

    /**
     * @return string  base64url, as the browser reports `rawId`
     */
    public function credentialId(): string
    {
        return Base64UrlSafe::encodeUnpadded($this->credentialId);
    }

    /**
     * Answer a registration ceremony.
     *
     * ⚠️ TAKES THE WHOLE OPTIONS OBJECT, not just the challenge, because the
     * user handle in it has to be stored and handed back on every later
     * assertion — see $userHandle.
     *
     * @param array<string, mixed> $options  as the server sent them
     * @return array<string, mixed>
     */
    public function register(array $options): array
    {
        $challenge = (string) ($options['challenge'] ?? '');
        $this->userHandle = Base64UrlSafe::decodeNoPadding((string) ($options['user']['id'] ?? ''));

        $clientData = $this->clientData('webauthn.create', $challenge);

        $authData = $this->authenticatorData(
            self::FLAG_UP | self::FLAG_UV | self::FLAG_AT,
            $this->counter,
            $this->attestedCredentialData()
        );

        // ⚠️ `none` ATTESTATION, WHICH IS WHAT THE SERVICE ASKS FOR. An empty
        // statement, so there is no certificate chain to build and none to
        // check — see PasskeyService's note on why attestation is not wanted.
        $attestationObject = (new \CBOR\Encoder())->encode(
            MapObject::create()
                ->add(TextStringObject::create('fmt'), TextStringObject::create('none'))
                ->add(TextStringObject::create('attStmt'), MapObject::create())
                ->add(TextStringObject::create('authData'), ByteStringObject::create($authData))
        );

        return [
            'id' => $this->credentialId(),
            'rawId' => $this->credentialId(),
            'type' => 'public-key',
            'response' => [
                'clientDataJSON' => Base64UrlSafe::encodeUnpadded($clientData),
                'attestationObject' => Base64UrlSafe::encodeUnpadded($attestationObject),
                'transports' => ['internal'],
            ],
            'clientExtensionResults' => new \stdClass(),
        ];
    }

    /**
     * Answer a sign-in ceremony.
     *
     * @param string $challenge  base64url
     * @param int|null $counter  Override, so a test can replay an old one.
     * @param bool $corruptSignature  Sign, then break it.
     * @param string|null $origin  Override, so a test can come from elsewhere.
     * @return array<string, mixed>
     */
    public function assert(
        string $challenge,
        ?int $counter = null,
        bool $corruptSignature = false,
        ?string $origin = null,
    ): array {
        $this->counter++;

        $clientData = $this->clientData('webauthn.get', $challenge, $origin);
        $authData = $this->authenticatorData(
            self::FLAG_UP | self::FLAG_UV,
            $counter ?? $this->counter
        );

        // ⚠️ THE SIGNATURE IS OVER authData || sha256(clientDataJSON), in that
        // order and over the RAW bytes. Signing the base64url of either is the
        // classic way to produce something that looks right and verifies
        // nowhere.
        $signature = '';
        openssl_sign($authData . hash('sha256', $clientData, true), $signature, $this->key, OPENSSL_ALGO_SHA256);

        if ($corruptSignature) {
            $signature[10] = $signature[10] === "\x00" ? "\x01" : "\x00";
        }

        return [
            'id' => $this->credentialId(),
            'rawId' => $this->credentialId(),
            'type' => 'public-key',
            'response' => [
                'clientDataJSON' => Base64UrlSafe::encodeUnpadded($clientData),
                'authenticatorData' => Base64UrlSafe::encodeUnpadded($authData),
                'signature' => Base64UrlSafe::encodeUnpadded($signature),
                'userHandle' => $this->userHandle === ''
                    ? null
                    : Base64UrlSafe::encodeUnpadded($this->userHandle),
            ],
            'clientExtensionResults' => new \stdClass(),
        ];
    }

    /**
     * @param string $type
     * @param string $challenge
     * @param string|null $origin
     * @return string
     */
    private function clientData(string $type, string $challenge, ?string $origin = null): string
    {
        return (string) json_encode([
            'type' => $type,
            'challenge' => $challenge,
            'origin' => $origin ?? $this->origin,
            'crossOrigin' => false,
        ]);
    }

    /**
     * @param int $flags
     * @param int $counter
     * @param string $attested
     * @return string
     */
    private function authenticatorData(int $flags, int $counter, string $attested = ''): string
    {
        return hash('sha256', $this->rpId, true)
            . chr($flags)
            . pack('N', $counter)
            . $attested;
    }

    /**
     * AAGUID, then the credential id with its length, then the COSE key.
     *
     * @return string
     */
    private function attestedCredentialData(): string
    {
        return str_repeat("\x00", 16)
            . pack('n', strlen($this->credentialId))
            . $this->credentialId
            . $this->coseKey();
    }

    /**
     * The public key, as COSE_Key.
     *
     * kty 2 (EC2), alg -7 (ES256), crv 1 (P-256), then x and y as 32 bytes
     * each. openssl hands them back already that wide for this curve.
     *
     * @return string
     */
    private function coseKey(): string
    {
        $details = openssl_pkey_get_details($this->key);

        if ($details === false || !isset($details['ec']['x'], $details['ec']['y'])) {
            throw new RuntimeException('Could not read the key.');
        }

        return (new \CBOR\Encoder())->encode(
            MapObject::create()
                ->add(UnsignedIntegerObject::create(1), UnsignedIntegerObject::create(2))
                ->add(UnsignedIntegerObject::create(3), NegativeIntegerObject::create(-7))
                ->add(NegativeIntegerObject::create(-1), UnsignedIntegerObject::create(1))
                ->add(
                    NegativeIntegerObject::create(-2),
                    ByteStringObject::create(str_pad($details['ec']['x'], 32, "\x00", STR_PAD_LEFT))
                )
                ->add(
                    NegativeIntegerObject::create(-3),
                    ByteStringObject::create(str_pad($details['ec']['y'], 32, "\x00", STR_PAD_LEFT))
                )
        );
    }
}
