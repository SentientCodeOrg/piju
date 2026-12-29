<?php

/**
 * Passkeys: registering one, and signing in with one.
 *
 * ⚠️ NOTHING HERE VERIFIES A SIGNATURE BY HAND. `web-auth/webauthn-lib` does
 * the ceremony — challenge, origin, RP-ID hash, user presence, algorithm,
 * attestation format, signature and counter — as an ordered list of steps this
 * class assembles and then gets out of the way of. The alternative, which the
 * application this was extracted from took, is 1,100 lines of hand-rolled CBOR
 * parsing and COSE key handling in which every one of those checks is a place
 * to be subtly wrong and nothing tells you that you are.
 *
 * ⚠️ THE CHALLENGE LIVES IN THE SESSION AND IS SPENT ON FIRST USE. It is the
 * only thing that makes an assertion fresh: a replayed one carries a challenge
 * that is no longer there, and a ceremony whose challenge can be reused is a
 * recorded sign-in that works twice.
 *
 * ⚠️ AND THE WHOLE OPTIONS OBJECT IS STORED, not just the challenge. The
 * library compares the response against the options that produced it — the
 * user handle, the allowed credentials, the user-verification requirement —
 * so rebuilding a fresh set at check time would be checking the response
 * against whatever we happen to ask for now rather than against what was asked.
 *
 * @package App\Services\Auth
 */

namespace App\Services\Auth;

use App\Models\Passkey;
use App\Models\User;
use Illuminate\Support\Facades\Session;
use ParagonIE\ConstantTime\Base64UrlSafe;
use RuntimeException;
use Symfony\Component\Serializer\SerializerInterface;
use Webauthn\AttestationStatement\AttestationStatementSupportManager;
use Webauthn\AttestationStatement\NoneAttestationStatementSupport;
use Webauthn\AuthenticatorAssertionResponse;
use Webauthn\AuthenticatorAssertionResponseValidator;
use Webauthn\AuthenticatorAttestationResponse;
use Webauthn\AuthenticatorAttestationResponseValidator;
use Webauthn\AuthenticatorSelectionCriteria;
use Webauthn\CeremonyStep\CeremonyStepManagerFactory;
use Webauthn\Denormalizer\WebauthnSerializerFactory;
use Webauthn\PublicKeyCredential;
use Webauthn\PublicKeyCredentialCreationOptions;
use Webauthn\PublicKeyCredentialDescriptor;
use Webauthn\PublicKeyCredentialParameters;
use Webauthn\PublicKeyCredentialRequestOptions;
use Webauthn\PublicKeyCredentialRpEntity;
use Webauthn\PublicKeyCredentialSource;
use Webauthn\PublicKeyCredentialUserEntity;

class PasskeyService
{
    private const CREATION_OPTIONS = 'webauthn.creation';
    private const REQUEST_OPTIONS = 'webauthn.request';

    /**
     * ⚠️ THE ALGORITHMS THE LIBRARY'S DEFAULT MANAGER CAN ACTUALLY CHECK.
     * `CeremonyStepManagerFactory` ships ES256 and RS256, so offering an
     * algorithm here that the verifier cannot handle would produce a
     * credential this application can register and never authenticate.
     * -7 is ES256, -257 is RS256.
     */
    private const ALGORITHMS = [-7, -257];

    // ------------------------------------------------------------ the ceremony

    /**
     * What the browser needs to CREATE a key, as the JSON it expects.
     *
     * @param User $user
     * @return array<string, mixed>
     */
    public function registrationOptions(User $user): array
    {
        $options = PublicKeyCredentialCreationOptions::create(
            rp: new PublicKeyCredentialRpEntity($this->rpName(), $this->rpId()),
            user: $this->userEntity($user),
            challenge: random_bytes(32),
            pubKeyCredParams: array_map(
                static fn (int $alg): PublicKeyCredentialParameters
                    => PublicKeyCredentialParameters::create('public-key', $alg),
                self::ALGORITHMS
            ),
            authenticatorSelection: AuthenticatorSelectionCriteria::create(
                // ⚠️ NO `authenticatorAttachment`. Pinning it to `platform`
                // would refuse a hardware key on a USB port, and pinning it to
                // `cross-platform` would refuse Touch ID. The person picking
                // knows which they have.
                residentKey: AuthenticatorSelectionCriteria::RESIDENT_KEY_REQUIREMENT_REQUIRED,
                userVerification: AuthenticatorSelectionCriteria::USER_VERIFICATION_REQUIREMENT_REQUIRED,
            ),
            // ⚠️ `none`. Attestation says which MAKE of authenticator this is,
            // which nothing here decides anything with — and asking for it
            // shows the person a privacy prompt for information we would
            // discard. It also drags in a metadata service to verify.
            attestation: PublicKeyCredentialCreationOptions::ATTESTATION_CONVEYANCE_PREFERENCE_NONE,
            // ⚠️ SO THE SAME DEVICE CANNOT BE ADDED TWICE. Without this the
            // browser happily makes a second credential on an authenticator
            // that already holds one, and the person ends up with two rows
            // called "MacBook" and no way to tell them apart.
            excludeCredentials: $this->descriptorsFor((int) $user->id),
            timeout: (int) config('webauthn.timeout', 60000),
        );

        Session::put(self::CREATION_OPTIONS, $this->serializer()->serialize($options, 'json'));

        return $this->toArray($options);
    }

    /**
     * Verify what came back and store the key.
     *
     * @param User $user
     * @param array<string, mixed> $credential  The browser's response, as JSON.
     * @param string $name
     * @return Passkey
     * @throws RuntimeException  When there is nothing pending, or it does not check out.
     */
    public function register(User $user, array $credential, string $name): Passkey
    {
        $stored = Session::pull(self::CREATION_OPTIONS);

        if (!is_string($stored)) {
            throw new RuntimeException('No registration is pending.');
        }

        /** @var PublicKeyCredentialCreationOptions $options */
        $options = $this->serializer()->deserialize(
            $stored,
            PublicKeyCredentialCreationOptions::class,
            'json'
        );

        $publicKeyCredential = $this->parse($credential);
        $response = $publicKeyCredential->response;

        if (!$response instanceof AuthenticatorAttestationResponse) {
            throw new RuntimeException('That is not a registration response.');
        }

        $record = AuthenticatorAttestationResponseValidator::create(
            $this->ceremonies()->creationCeremony()
        )->check($response, $options, $this->rpId());

        $source = $record instanceof PublicKeyCredentialSource
            ? $record
            : PublicKeyCredentialSource::fromCredentialRecord($record);

        return Passkey::create([
            'user_id' => $user->id,
            'credential_id' => Base64UrlSafe::encodeUnpadded($source->publicKeyCredentialId),
            'source' => json_decode((string) $this->serializer()->serialize($source, 'json'), true),
            'name' => $name,
            'aaguid' => $source->aaguid->__toString(),
        ]);
    }

    /**
     * What the browser needs to USE a key.
     *
     * ⚠️ NO `allowCredentials` WHEN NOBODY IS NAMED, and that is the whole
     * point of discoverable keys: the sign-in page does not know who is at it,
     * so it asks the authenticator to offer whatever it holds for this site.
     * Listing credentials for an address typed into the form would turn the
     * sign-in page into a way to ask which addresses have accounts.
     *
     * @return array<string, mixed>
     */
    public function assertionOptions(): array
    {
        $options = PublicKeyCredentialRequestOptions::create(
            challenge: random_bytes(32),
            rpId: $this->rpId(),
            allowCredentials: [],
            userVerification: PublicKeyCredentialRequestOptions::USER_VERIFICATION_REQUIREMENT_REQUIRED,
            timeout: (int) config('webauthn.timeout', 60000),
        );

        Session::put(self::REQUEST_OPTIONS, $this->serializer()->serialize($options, 'json'));

        return $this->toArray($options);
    }

    /**
     * Verify an assertion and say whose key it was.
     *
     * ⚠️ THE COUNTER IS WRITTEN BACK. An authenticator that reports one
     * increments it on every use, and the library refuses a value that has not
     * moved — which is what catches a cloned key. Not persisting the new value
     * would make every second sign-in fail; persisting it is what makes the
     * check mean anything.
     *
     * @param array<string, mixed> $credential
     * @return Passkey
     * @throws RuntimeException
     */
    public function assert(array $credential): Passkey
    {
        $stored = Session::pull(self::REQUEST_OPTIONS);

        if (!is_string($stored)) {
            throw new RuntimeException('No sign-in is pending.');
        }

        /** @var PublicKeyCredentialRequestOptions $options */
        $options = $this->serializer()->deserialize(
            $stored,
            PublicKeyCredentialRequestOptions::class,
            'json'
        );

        $publicKeyCredential = $this->parse($credential);
        $response = $publicKeyCredential->response;

        if (!$response instanceof AuthenticatorAssertionResponse) {
            throw new RuntimeException('That is not a sign-in response.');
        }

        $passkey = Passkey::where(
            'credential_id',
            Base64UrlSafe::encodeUnpadded($publicKeyCredential->rawId)
        )->first();

        if ($passkey === null) {
            throw new RuntimeException('That key is not registered here.');
        }

        /** @var PublicKeyCredentialSource $source */
        $source = $this->serializer()->deserialize(
            (string) json_encode($passkey->source),
            PublicKeyCredentialSource::class,
            'json'
        );

        $updated = AuthenticatorAssertionResponseValidator::create(
            $this->ceremonies()->requestCeremony()
        )->check(
            $source,
            $response,
            $options,
            $this->rpId(),
            // ⚠️ `null`, AND PASSING `$response->userHandle` HERE WOULD BE
            // CIRCULAR. That argument is "the user this ceremony was started
            // for", which for a discoverable sign-in is nobody — the whole
            // point is that the page does not know. Given null, the library
            // requires the authenticator's handle to be present and to match
            // the STORED credential's; given the response's own handle it
            // would be comparing the response with itself.
            null,
        );

        $newSource = $updated instanceof PublicKeyCredentialSource
            ? $updated
            : PublicKeyCredentialSource::fromCredentialRecord($updated);

        $passkey->forceFill([
            'source' => json_decode((string) $this->serializer()->serialize($newSource, 'json'), true),
            'last_used_at' => now(),
        ])->save();

        return $passkey;
    }

    /**
     * Throw away a pending ceremony.
     *
     * @return void
     */
    public function forgetPending(): void
    {
        Session::forget([self::CREATION_OPTIONS, self::REQUEST_OPTIONS]);
    }

    // ------------------------------------------------------------------ pieces

    /**
     * ⚠️ THE USER HANDLE IS NOT THE EMAIL AND NOT THE ID IN THE CLEAR. It is
     * stored on the authenticator and shown by some of them in a key list, so
     * it must not be an address; and a bare row id would let anybody holding a
     * dumped authenticator enumerate this application's accounts. A hash of the
     * id is stable, opaque, and all the ceremony needs.
     *
     * @param User $user
     * @return PublicKeyCredentialUserEntity
     */
    private function userEntity(User $user): PublicKeyCredentialUserEntity
    {
        return PublicKeyCredentialUserEntity::create(
            // The name the authenticator shows in its own list. An address is
            // right here: it is what the person will recognise, and it never
            // leaves their device.
            name: (string) ($user->email ?: $user->username ?: ('user-' . $user->id)),
            id: hash('sha256', 'piju-user:' . $user->id, true),
            displayName: (string) ($user->full_name ?: $user->email ?: 'PiJu'),
        );
    }

    /**
     * @param int $userId
     * @return PublicKeyCredentialDescriptor[]
     */
    private function descriptorsFor(int $userId): array
    {
        return Passkey::where('user_id', $userId)
            ->pluck('credential_id')
            ->map(static fn (string $id): PublicKeyCredentialDescriptor
                => PublicKeyCredentialDescriptor::create(
                    'public-key',
                    Base64UrlSafe::decodeNoPadding($id)
                ))
            ->all();
    }

    /**
     * @param array<string, mixed> $credential
     * @return PublicKeyCredential
     */
    private function parse(array $credential): PublicKeyCredential
    {
        /** @var PublicKeyCredential $parsed */
        $parsed = $this->serializer()->deserialize(
            (string) json_encode($credential),
            PublicKeyCredential::class,
            'json'
        );

        return $parsed;
    }

    /**
     * @param object $options
     * @return array<string, mixed>
     */
    private function toArray(object $options): array
    {
        /** @var array<string, mixed> $array */
        $array = json_decode((string) $this->serializer()->serialize($options, 'json'), true);

        return $array;
    }

    /**
     * The ceremony steps, with this deployment's origins already on them.
     *
     * ⚠️ BUILT PER CALL RATHER THAN ONCE. `origins()` reads the request when no
     * split is configured, and this service is resolved from the container —
     * a memoised list would be whichever host happened to be served first.
     *
     * @return CeremonyStepManagerFactory
     */
    private function ceremonies(): CeremonyStepManagerFactory
    {
        $factory = new CeremonyStepManagerFactory();

        // ⚠️ `securedRelyingPartyId` IS WHAT MAKES LOCAL DEVELOPMENT POSSIBLE.
        // WebAuthn requires TLS, and the origin check refuses `http://` — so
        // without naming the loopback hosts as secured, every ceremony on a
        // developer's machine fails on the origin rather than on anything
        // real. Only ever the loopback names, and they are not reachable from
        // anywhere else by definition.
        $factory->setSecuredRelyingPartyId(['localhost', '127.0.0.1']);
        $factory->setAllowedOrigins($this->origins());

        return $factory;
    }

    /**
     * @return SerializerInterface
     */
    private function serializer(): SerializerInterface
    {
        // ⚠️ THE LIST GOES IN THE CONSTRUCTOR. `add()` returns void, so the
        // chained form silently hands the factory a null and every
        // deserialisation dies on a type error rather than on anything to do
        // with the credential.
        return (new WebauthnSerializerFactory(
            AttestationStatementSupportManager::create([
                NoneAttestationStatementSupport::create(),
            ])
        ))->create();
    }

    /**
     * The relying party id: the host every credential is bound to.
     *
     * ⚠️ THE SIGN-IN HOST WHEN THERE IS ONE. See config/webauthn.php: a key
     * registered under `web.piju.app` cannot be used on `piju.app`, which is
     * where signing in happens, and `piju.app` covers both.
     *
     * @return string
     */
    public function rpId(): string
    {
        $configured = config('webauthn.rp_id');

        if (is_string($configured) && $configured !== '') {
            return $configured;
        }

        $host = (string) (request()?->getHost() ?? '');

        return $host !== '' ? $host : 'localhost';
    }

    /**
     * @return string
     */
    private function rpName(): string
    {
        return (string) config('webauthn.rp_name', config('app.name', 'PiJu'));
    }

    /**
     * Every origin a ceremony may be driven from.
     *
     * ⚠️ BOTH HOSTS, BECAUSE THE FLOW SPANS BOTH. A key is registered on the
     * application host and used on the sign-in host, and the ceremony refuses
     * an origin that is not on this list — so leaving one off breaks exactly
     * half of the feature, in whichever half you did not test.
     *
     * @return string[]
     */
    private function origins(): array
    {
        /** @var string[] $configured */
        $configured = (array) config('webauthn.origins', []);

        $hosts = array_filter([
            (string) config('piju.hosts.auth', ''),
            (string) config('piju.hosts.app', ''),
        ]);

        foreach ($hosts as $host) {
            $configured[] = 'https://' . $host;
        }

        if ($configured === []) {
            // No split configured: one host, and it is whatever is being
            // served right now. `getSchemeAndHttpHost()` is the same
            // serialisation the browser writes into clientDataJSON, port and
            // all, and it reads X-Forwarded-Proto — which is why TrustProxies
            // has to be right for this to say https on a proxied deployment.
            $origin = (string) (request()?->getSchemeAndHttpHost() ?? '');

            if ($origin !== '') {
                $configured[] = $origin;
            }
        }

        return array_values(array_unique($configured));
    }
}
