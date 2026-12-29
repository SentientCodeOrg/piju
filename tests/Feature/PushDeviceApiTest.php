<?php

namespace Tests\Feature;

use App\Models\PushDevice;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Api\PushDevices;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\PersonalAccessToken;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `/api/v1/devices/push` — a phone saying where to push to, and taking it back.
 *
 * Authenticated with a real Sanctum bearer token rather than `actingAs()`,
 * for the reason {@see TaskCommandApiTest}'s docblock gives: `actingAs()`
 * never goes near the `auth:sanctum` guard these routes depend on. Here it
 * matters twice over, because the endpoint reads the request's OWN credential
 * to decide what the device is registered under — a session has no credential
 * row for it to read.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Feature/PushDeviceApiTest.php
 */
final class PushDeviceApiTest extends TestCase
{
    use BuildsTaskSchema;

    private const ENDPOINT = '/api/v1/devices/push';

    private User $owner;
    private User $stranger;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->owner = $this->admin('owner');
        $this->stranger = $this->admin('stranger');
    }

    // ------------------------------------------------------------- helpers

    /**
     * A bearer token for this person, and the id of the row behind it.
     *
     * @param User               $user
     * @param array<int, string> $abilities
     * @return array{0: string, 1: int} The plain-text token, and its row id.
     */
    private function bearer(User $user, array $abilities = [DeviceTokens::READ]): array
    {
        $new = app(DeviceTokens::class)->mint($user, 'phone', $abilities);

        return [$new->plainTextToken, (int) $new->accessToken->id];
    }

    /**
     * ⚠️ FORGETS THE RESOLVED GUARDS FIRST, AND WITHOUT THIS EVERY
     * TWO-PERSON TEST IN THIS FILE IS A LIE. Laravel keeps one application
     * instance for the whole test method, and once `auth:sanctum` has
     * resolved a user the guard holds onto it — so a SECOND request carrying
     * a DIFFERENT bearer token is still attributed to the FIRST person.
     *
     * Measured, not guessed: two registrations with two different tokens
     * produced two rows both owned by user 1, and the same pair with
     * `forgetGuards()` between them produced user 1 and user 2. Every
     * assertion here about one person not seeing another's device would
     * otherwise have been checking one person against themselves — passing,
     * and proving nothing.
     *
     * @param string               $token
     * @param array<string, mixed> $body
     * @return TestResponse
     */
    private function register(string $token, array $body): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson(self::ENDPOINT, $body, ['Authorization' => 'Bearer ' . $token]);
    }

    /**
     * An authenticated GET, with the same guard reset {@see register()} needs.
     *
     * @param string $token
     * @param string $path
     * @return TestResponse
     */
    private function getAs(string $token, string $path): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->getJson($path, ['Authorization' => 'Bearer ' . $token]);
    }

    /**
     * An authenticated DELETE, with the same guard reset.
     *
     * @param string $token
     * @param string $path
     * @return TestResponse
     */
    private function deleteAs(string $token, string $path): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->deleteJson($path, [], ['Authorization' => 'Bearer ' . $token]);
    }

    // ------------------------------------------------------------- register

    /**
     * The plain case, and the property that matters: the device is stored
     * against the token that authenticated the request.
     */
    public function test_a_phone_registers_itself_under_the_token_it_authenticated_with(): void
    {
        [$token, $tokenId] = $this->bearer($this->owner);

        $response = $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1']);

        $response->assertOk();
        $this->assertTrue($response->json('success'));

        $device = PushDevice::where('device_token', 'handset-1')->firstOrFail();
        $this->assertSame((int) $this->owner->id, (int) $device->user_id);
        $this->assertSame($tokenId, (int) $device->token_id);
        $this->assertSame('apns', $device->platform);
    }

    /**
     * ⚠️ THE ONE THAT MAKES REVOCATION MEAN ANYTHING. `push_devices.token_id`
     * carries a cascading foreign key precisely so that revoking a token kills
     * the push channel riding on it — and that guarantee is worth nothing if a
     * client can nominate which token it registers under. A body that names
     * somebody else's token id must be ignored outright, not merged, not
     * refused-and-logged: the controller reads `currentAccessToken()` and
     * never looks at the body for this.
     *
     * ⚠️ AND THE STRANGER'S TOKEN IS REAL, so this cannot pass merely because
     * the id was invalid. It is a live credential belonging to somebody else,
     * which is exactly the value an attacker would send.
     */
    public function test_a_token_id_in_the_body_is_ignored_in_favour_of_the_real_credential(): void
    {
        [$token, $tokenId] = $this->bearer($this->owner);
        [, $strangerTokenId] = $this->bearer($this->stranger);

        $this->register($token, [
            'platform' => 'apns',
            'device_token' => 'handset-1',
            'token_id' => $strangerTokenId,
        ])->assertOk();

        $device = PushDevice::where('device_token', 'handset-1')->firstOrFail();

        $this->assertSame(
            $tokenId,
            (int) $device->token_id,
            'the device must be tied to the credential that authenticated the request'
        );
        $this->assertNotSame($strangerTokenId, (int) $device->token_id);
    }

    /**
     * ⚠️ THE NEW FIELD, AND ITS DEFAULT. A phone that names its own gateway
     * has it stored; a phone that names none (every client built before this
     * field existed) leaves the column `null`, which is
     * `ApnsPushSender::gateway()`'s signal to fall back to
     * `config('push.apns.sandbox')` — today's behaviour, unchanged.
     */
    public function test_apns_env_is_stored_when_the_phone_names_one(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1', 'apns_env' => 'production'])
            ->assertOk();

        $device = PushDevice::where('device_token', 'handset-1')->firstOrFail();
        $this->assertSame('production', $device->apns_env);
    }

    public function test_apns_env_is_null_when_the_phone_names_none(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1'])->assertOk();

        $device = PushDevice::where('device_token', 'handset-1')->firstOrFail();
        $this->assertNull($device->apns_env);
    }

    /**
     * ⚠️ THE UPSERT OVERWRITES `apns_env` UNCONDITIONALLY, NEVER MERGES — the
     * same rule `PushDevices::register()`'s docblock already states for
     * `user_id`/`token_id`/`last_seen_at`. A phone re-registering after an
     * App Store release replaces a Debug/dev-client install must have its
     * gateway follow along, not stick to whatever the first registration
     * said.
     */
    public function test_reregistering_the_same_handset_changes_its_apns_env(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1', 'apns_env' => 'sandbox'])
            ->assertOk();
        $this->assertSame('sandbox', PushDevice::where('device_token', 'handset-1')->value('apns_env'));

        $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1', 'apns_env' => 'production'])
            ->assertOk();
        $this->assertSame('production', PushDevice::where('device_token', 'handset-1')->value('apns_env'));

        $this->assertSame(1, PushDevice::where('device_token', 'handset-1')->count(), 're-registering must not duplicate the row');
    }

    /**
     * `local_reminders` — the tags this phone rings itself. Stored and stamped
     * when sent; a registration without it (an older build, or the same
     * handset under a new owner) nulls BOTH columns, so nobody inherits a
     * report that would make the server skip their push.
     */
    public function test_local_reminders_are_stored_and_a_registration_without_them_nulls_both(): void
    {
        [$token] = $this->bearer($this->owner);
        $tags = ['piju.r.0123456789abcdef0123456789abcdef.1790000000', 'piju.r.i42.1790000060'];

        $this->register($token, ['platform' => 'fcm', 'device_token' => 'handset-1', 'local_reminders' => $tags])->assertOk();
        $device = PushDevice::where('device_token', 'handset-1')->firstOrFail();
        $this->assertSame($tags, $device->local_reminders);
        $this->assertNotNull($device->local_reminders_at);

        $this->register($token, ['platform' => 'fcm', 'device_token' => 'handset-1', 'local_reminders' => []])->assertOk();
        $this->assertSame([], PushDevice::where('device_token', 'handset-1')->firstOrFail()->local_reminders);

        $this->register($token, ['platform' => 'fcm', 'device_token' => 'handset-1'])->assertOk();
        $device = PushDevice::where('device_token', 'handset-1')->firstOrFail();
        $this->assertNull($device->local_reminders);
        $this->assertNull($device->local_reminders_at);
    }

    public function test_a_malformed_or_oversized_local_reminders_report_is_refused(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'fcm', 'device_token' => 'handset-1', 'local_reminders' => ['piju.r.ai-3f2a.1']])
            ->assertStatus(422)
            ->assertJsonValidationErrors('local_reminders.0');

        // Shaped right, but longer than APNs' 64-byte collapse id.
        $this->register($token, ['platform' => 'fcm', 'device_token' => 'handset-1', 'local_reminders' => ['piju.r.i' . str_repeat('9', 60) . '.1']])
            ->assertStatus(422)
            ->assertJsonValidationErrors('local_reminders.0');

        $this->register($token, ['platform' => 'fcm', 'device_token' => 'handset-1', 'local_reminders' => array_map(
            static fn (int $i): string => 'piju.r.i' . $i . '.1',
            range(1, 201)
        )])->assertStatus(422)->assertJsonValidationErrors('local_reminders');

        $this->assertSame(0, PushDevice::count());
    }

    /**
     * Anything outside `PushDevices::APNS_ENVIRONMENTS` is refused by the
     * route's own validator — the same shape as the `platform` check above —
     * rather than stored verbatim and read by nothing.
     */
    public function test_an_unknown_apns_env_is_refused(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1', 'apns_env' => 'staging'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('apns_env');

        $this->assertSame(0, PushDevice::count());
    }

    /**
     * Registering the same handset twice updates one row rather than making a
     * second — which is why this route carries no `idempotent` middleware.
     */
    public function test_registering_the_same_handset_twice_keeps_one_row(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1'])->assertOk();
        $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1'])->assertOk();

        $this->assertSame(1, PushDevice::where('device_token', 'handset-1')->count());
    }

    /**
     * ⚠️ A BROWSER SESSION CANNOT REGISTER FOR PUSH, AND THAT IS THE DESIGN
     * RATHER THAN A GAP. Sanctum gives a cookie-authenticated request a
     * `TransientToken`, which has no id because it is not a row — so there is
     * nothing for `token_id` to point at and nothing a later revocation could
     * revoke. Answered with a translated 422 saying exactly that, rather than
     * a 500 from a null id hitting a NOT NULL column.
     */
    public function test_a_browser_session_cannot_register_a_device(): void
    {
        $response = $this->actingAs($this->owner)
            ->postJson(self::ENDPOINT, ['platform' => 'apns', 'device_token' => 'from-a-browser']);

        $response->assertStatus(422);
        $this->assertFalse($response->json('success'));
        $this->assertSame(__('api.device_needs_a_token_credential'), $response->json('error'));
        $this->assertSame(0, PushDevice::count());
    }

    /**
     * An unknown platform is refused by the route's own validator, before the
     * service is reached.
     */
    public function test_an_unknown_platform_is_refused(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'windows-phone', 'device_token' => 'handset-1'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('platform');

        $this->assertSame(0, PushDevice::count());
    }

    /**
     * An empty registration token is refused. `('apns', '')` would otherwise
     * be a valid unique key that every buggy client fought over in turn.
     */
    public function test_an_empty_device_token_is_refused(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'apns', 'device_token' => ''])
            ->assertStatus(422);

        $this->assertSame(0, PushDevice::count());
    }

    /**
     * No credential at all is a 401 before any of the above is considered.
     */
    public function test_an_unauthenticated_request_is_refused(): void
    {
        $this->postJson(self::ENDPOINT, ['platform' => 'apns', 'device_token' => 'handset-1'])
            ->assertStatus(401);

        $this->assertSame(0, PushDevice::count());
    }

    // ----------------------------------------------------------------- list

    /**
     * ⚠️ THE REGISTRATION TOKEN IS NEVER RETURNED. It is the address of
     * somebody's handset; a response that echoed it would put a push address
     * into every client log and cache that stores this payload. The id is
     * what deregistering takes, and the id is all a client needs.
     */
    public function test_the_listing_shows_the_callers_own_devices_and_never_the_token(): void
    {
        [$token] = $this->bearer($this->owner);
        [$strangerToken] = $this->bearer($this->stranger);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'mine'])->assertOk();
        $this->register($strangerToken, ['platform' => 'apns', 'device_token' => 'theirs'])->assertOk();

        $response = $this->getAs($token, self::ENDPOINT);

        $response->assertOk();
        $this->assertCount(1, $response->json('devices'));
        $response->assertJsonMissing(['device_token' => 'mine']);
        $this->assertStringNotContainsString('mine', $response->getContent());
        $this->assertStringNotContainsString('theirs', $response->getContent());
    }

    // --------------------------------------------------------------- delete

    /**
     * Deregistering one's own device works.
     */
    public function test_a_device_can_be_deregistered(): void
    {
        [$token] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'mine'])->assertOk();
        $id = (int) PushDevice::where('device_token', 'mine')->value('id');

        $this->deleteAs($token, self::ENDPOINT . '/' . $id)->assertOk();

        $this->assertNull(PushDevice::find($id));
    }

    /**
     * ⚠️ 404 FOR SOMEBODY ELSE'S DEVICE, NOT 403, and the same answer as for
     * one that never existed — otherwise the difference between the two
     * statuses is an oracle for which device ids are real.
     */
    public function test_deleting_a_strangers_device_is_a_404_and_leaves_it_alone(): void
    {
        [$token] = $this->bearer($this->owner);
        [$strangerToken] = $this->bearer($this->stranger);

        $this->register($strangerToken, ['platform' => 'apns', 'device_token' => 'theirs'])->assertOk();
        $id = (int) PushDevice::where('device_token', 'theirs')->value('id');

        $this->deleteAs($token, self::ENDPOINT . '/' . $id)->assertStatus(404);

        $this->assertNotNull(PushDevice::find($id), 'a refused delete must not touch the victim\'s device');

        // The same status for an id that exists nowhere.
        $this->deleteAs($token, self::ENDPOINT . '/99999')->assertStatus(404);
    }

    // --------------------------------------------------------- the cascade

    /**
     * ⚠️ END TO END: REVOKING THE TOKEN KILLS THE PUSH CHANNEL. The registry
     * test proves the cascade at the database level; this proves the whole
     * path a person actually takes — pair a phone over the API, revoke that
     * device in the settings panel, and the registration is gone.
     */
    public function test_revoking_the_token_deregisters_the_device_it_registered(): void
    {
        [$token, $tokenId] = $this->bearer($this->owner);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'lost-phone'])->assertOk();
        $this->assertSame(1, PushDevice::where('device_token', 'lost-phone')->count());

        app(DeviceTokens::class)->revoke($this->owner, $tokenId);

        $this->assertSame(
            0,
            PushDevice::where('device_token', 'lost-phone')->count(),
            'a revoked token must take its push registration with it'
        );
        $this->assertNull(PersonalAccessToken::find($tokenId));
    }

    // --------------------------------------------------------- translations

    /**
     * ⚠️ `require`, NOT `trans()`/`__()`. A missing key falls back to
     * returning the key itself, which is truthy — a check built on `__()`
     * would pass whether or not the key exists in the file.
     */
    public function test_the_endpoint_translation_keys_exist_in_every_locale(): void
    {
        $keys = ['device_needs_a_token_credential', 'device_not_found', 'device_credential_unknown'];

        foreach (['en', 'it', 'es'] as $locale) {
            $translations = require base_path("lang/{$locale}/api.php");

            foreach ($keys as $key) {
                $this->assertArrayHasKey($key, $translations, "lang/{$locale}/api.php is missing '{$key}'");
            }
        }
    }

    /**
     * The route is gated on READ, so a WRITE-only token must not reach it —
     * pinning that the gate is a real constraint rather than decoration.
     */
    public function test_a_token_without_the_read_ability_is_refused(): void
    {
        [$token] = $this->bearer($this->owner, [DeviceTokens::WRITE]);

        $this->register($token, ['platform' => 'apns', 'device_token' => 'handset-1'])
            ->assertStatus(403);

        $this->assertSame(0, PushDevice::count());
    }
}
