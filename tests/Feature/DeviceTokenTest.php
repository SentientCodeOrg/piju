<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\NewAccessToken;
use Tests\Concerns\BuildsTaskSchema;
use App\Services\Api\CommandFailed;
use Tests\TestCase;

/**
 * `App\Services\Api\DeviceTokens` and `App\Http\Controllers\DeviceTokenController`
 * — pairing and unpairing a phone with a person's own account, and the
 * ability gate that is the entire reason a device token is narrower than
 * `$user->createToken('name')`'s default `['*']`.
 *
 * Four session-authenticated routes (`routes/app.php`) mint, list and
 * revoke devices; two API routes (`routes/api.php`) are what a minted token
 * is actually FOR — `ability:tasks:read` / `ability:tasks:write` gate them,
 * and this file is the one that proves those gates constrain a bearer TOKEN
 * without touching a first-party SESSION request. Fixture conventions (the
 * `admin()`/`buildSchema()` pair, the `TaskSpaceService`/`TaskService` built
 * by hand, a real Sanctum bearer token rather than `actingAs()` for the API
 * routes) follow `TaskCommandApiTest` and `TaskSyncFeedTest` — `actingAs()`
 * never goes near the `auth:sanctum` guard the ability middleware depends
 * on, so the ability-gate tests below mint a real token instead.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Feature/DeviceTokenTest.php
 */
final class DeviceTokenTest extends TestCase
{
    use BuildsTaskSchema;

    private const DEVICES = '/account/devices';
    private const SYNC = '/api/v1/tasks/sync';
    private const COMMANDS = '/api/v1/tasks/commands';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private DeviceTokens $deviceTokens;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->deviceTokens = app(DeviceTokens::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        // A space to write into, for the ability-gate tests that need a
        // command that can actually succeed rather than merely be refused
        // for a reason unrelated to the ability check.
        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    // ------------------------------------------------------------- helpers

    /**
     * Mint a device token straight through the service, bypassing
     * `DeviceTokenController::store()`'s own HTTP validation — used
     * wherever a test needs a token with SPECIFIC abilities or an expiry,
     * and the act of minting over HTTP is not itself what is under test.
     */
    private function mintToken(User $user, array $abilities, ?Carbon $expiresAt = null): NewAccessToken
    {
        return $this->deviceTokens->mint($user, 'phone', $abilities, $expiresAt);
    }

    /** @return array<string, string> */
    private function bearer(string $plainTextToken, array $extra = []): array
    {
        return array_merge(['Authorization' => 'Bearer ' . $plainTextToken], $extra);
    }

    /**
     * ⚠️ `Route::flushController()`, FOLLOWING `TaskSyncFeedTest`. This suite
     * keeps one Application alive across every call inside a test method, so
     * a route's already-resolved controller — and whatever it captured, such
     * as `TaskAccessService`'s memoised visibility cache — is reused rather
     * than rebuilt the way a fresh production request would be. Cheap and
     * harmless to call even where nothing actually went stale, so every call
     * to `sync()` below does it rather than reasoning per-test about whether
     * this particular pair of calls needed it.
     */
    private function flushRouteController(string $name): void
    {
        $route = Route::getRoutes()->getByName($name);

        if ($route !== null) {
            $route->flushController();
        }
    }

    /** @param array<string, string> $headers */
    private function sync(array $headers): TestResponse
    {
        $this->flushRouteController('api.v1.tasks.sync');

        return $this->getJson(self::SYNC, $headers);
    }

    /**
     * @param array<string, string> $headers
     * @param array<int, array<string, mixed>> $commands
     */
    private function postCommands(array $headers, array $commands): TestResponse
    {
        return $this->postJson(self::COMMANDS, ['commands' => $commands], $headers);
    }

    /** One well-formed `task.create` command against the fixture space. */
    private function createCommand(string $title = 'From a device token'): array
    {
        return ['id' => 'c1', 'type' => 'task.create', 'args' => ['space_id' => $this->spaceId, 'title' => $title]];
    }

    // ------------------------------------------------ minting refusals

    /**
     * An empty ability list is refused by the request, and by the service too.
     *
     * ⚠️ TWO REFUSALS, AT TWO LEVELS, AND THEY ANSWER IN DIFFERENT SHAPES ON
     * PURPOSE. The controller validates `abilities` as `required|array|min:1`,
     * and Laravel's `required` treats an empty array as absent, so `[]` dies in
     * `$request->validate()` and comes back in the framework's own
     * validation-exception shape rather than the product's
     * `{"success": false, "error": …}`. That is the same convention
     * `TaskCommandController` states explicitly for its envelope: a malformed
     * REQUEST is the framework's to answer, and a refused OPERATION is the
     * product's.
     *
     * ⚠️ SO THE SERVICE GUARD IS NOT DEAD, IT IS JUST NOT REACHABLE FROM HERE,
     * and testing it only through HTTP would have left it untested while
     * looking covered. `DeviceTokens` has callers that are not this controller
     * — a console command, a future endpoint — and for them an empty list is
     * exactly the silent mistake the guard exists for: a token that can do
     * nothing is never what anybody meant. It is asserted directly, below.
     *
     * @return void
     */
    public function test_an_empty_ability_list_is_refused_by_the_request(): void
    {
        $response = $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'Phone',
            'abilities' => [],
        ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors('abilities');
    }

    /**
     * The service refuses it too, for the callers that are not the controller.
     *
     * @return void
     */
    public function test_an_empty_ability_list_is_refused_by_the_service_itself(): void
    {
        $this->expectException(CommandFailed::class);
        $this->expectExceptionMessage(__('api.device_needs_an_ability'));

        app(DeviceTokens::class)->mint($this->owner, 'Phone', []);
    }

    /**
     * ⚠️ THE OFFENDING VALUE, NOT ONLY THE STATUS. Sanctum matches abilities
     * by exact string (`PersonalAccessToken::can()` is a plain `in_array()`),
     * so a typo'd ability produces a token that is silently WEAKER than
     * intended and only fails later, at whatever call site needed the
     * ability that never made it in — far from the typo. Naming the value
     * here is what lets the mistake be caught where it was made.
     */
    public function test_minting_with_an_ability_outside_the_allowed_list_names_the_offending_value(): void
    {
        $response = $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'Phone',
            'abilities' => [DeviceTokens::READ, 'tasks:launch-missiles'],
        ]);

        $response->assertStatus(422);

        // ⚠️ `error.message`, BECAUSE `error` IS THE API'S OBJECT NOW. This
        // controller's refusal path used to answer `{success, error: "<sentence>"}`
        // — a shape neither the settings dialog nor an API client could read,
        // while every other refusal in `/api/v1` carries `{code, message,
        // http_status}`. See DeviceTokenController::store().
        $this->assertStringContainsString(
            'tasks:launch-missiles',
            (string) $response->json('error.message'),
            'the refusal must name which ability was not recognised'
        );
        $this->assertSame('device_unknown_ability', $response->json('error.code'));
    }

    /**
     * ⚠️ BOTH HALVES: the ceiling actually stops a mint, AND an EXPIRED token
     * does not occupy a slot. A ceiling that also blocked on dead rows would
     * make a phone's old, already-useless pairing prevent it from ever
     * pairing again without somebody remembering to revoke by hand.
     */
    public function test_minting_past_the_limit_is_refused_until_an_expired_token_frees_a_slot(): void
    {
        for ($i = 0; $i < DeviceTokens::LIMIT; $i++) {
            $this->actingAs($this->owner)->postJson(self::DEVICES, [
                'name' => 'Device ' . $i,
                'abilities' => [DeviceTokens::READ],
            ])->assertStatus(200);
        }

        $blocked = $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'One too many',
            'abilities' => [DeviceTokens::READ],
        ]);
        $blocked->assertStatus(422);
        $this->assertSame(__('api.device_limit_reached'), $blocked->json('error.message'));
        $this->assertSame('device_limit_reached', $blocked->json('error.code'));

        // Age one of the LIMIT live tokens out — not a revoke, the way a
        // pairing nobody ever comes back to is expected to stop counting on
        // its own.
        $oldest = DB::table('personal_access_tokens')
            ->where('tokenable_id', $this->owner->id)
            ->where('tokenable_type', User::class)
            ->orderBy('id')
            ->first();
        $this->assertNotNull($oldest, 'the fixture must have minted at least one token for this to mean anything');

        DB::table('personal_access_tokens')->where('id', $oldest->id)->update([
            'expires_at' => Carbon::now()->subMinute(),
        ]);

        $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'Room again',
            'abilities' => [DeviceTokens::READ],
        ])->assertStatus(200);
    }

    // --------------------------------------------------- the plaintext exists once

    /**
     * ⚠️ BOTH HALVES, NOT JUST ONE. That the response carries a token proves
     * `store()` returns something usable; that the stored row is a HASH of
     * it (not the string itself) is the property `forUser()`'s docblock
     * leans on — there is nothing left in the database ever able to show the
     * plaintext again, on purpose.
     */
    public function test_store_returns_the_plaintext_once_and_the_database_never_holds_it(): void
    {
        $response = $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'Phone',
            'abilities' => [DeviceTokens::READ, DeviceTokens::WRITE],
        ]);
        $response->assertStatus(200);

        $plainTextToken = $response->json('token');
        $this->assertIsString($plainTextToken);
        $this->assertNotSame('', $plainTextToken);

        $deviceId = (int) $response->json('device.id');
        $this->assertGreaterThan(0, $deviceId);

        $stored = DB::table('personal_access_tokens')->where('id', $deviceId)->first();
        $this->assertNotNull($stored, 'the row store() just answered for must actually exist');

        // Sanctum's plaintext is "{id}|{raw}"; the column holds
        // hash('sha256', {raw}) — see HasApiTokens::createToken().
        [, $raw] = explode('|', $plainTextToken, 2);

        $this->assertNotSame($plainTextToken, $stored->token, 'the stored value must not be the plaintext itself');
        $this->assertSame(
            hash('sha256', $raw),
            $stored->token,
            'the stored value must be exactly the sha256 hash of the plaintext, not merely "some other string"'
        );
    }

    /**
     * ⚠️ EVERY DEVICE, NOT JUST THE ONE JUST MINTED. `forUser()`'s docblock
     * says the plaintext exists nowhere the list could show it even if it
     * wanted to — this proves the map never tries, for a fixture with more
     * than one row so the loop cannot pass by having nothing to iterate.
     */
    public function test_the_device_list_never_carries_a_token_key(): void
    {
        $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'Phone A',
            'abilities' => [DeviceTokens::READ],
        ])->assertStatus(200);
        $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'Phone B',
            'abilities' => [DeviceTokens::WRITE],
        ])->assertStatus(200);

        $response = $this->actingAs($this->owner)->getJson(self::DEVICES);
        $response->assertStatus(200);

        $devices = $response->json('devices');
        $this->assertCount(2, $devices, 'the fixture minted two devices — a shorter list would pass the loop below vacuously');

        foreach ($devices as $device) {
            $this->assertArrayNotHasKey('token', $device);
        }
    }

    // -------------------------------------------------------- revocation

    /**
     * ⚠️ THE CREDENTIAL DYING, NOT ONLY THE ROW DISAPPEARING. A row count is
     * consistent with a database that deleted the record but left the
     * bearer token still authenticating through some other path (a cache, a
     * stale guard) — the only claim that matters is that the SAME plaintext,
     * reused, is refused after revoke() where it worked before it.
     */
    public function test_revoking_your_own_device_deletes_the_row_and_kills_the_credential(): void
    {
        $mint = $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'Phone',
            'abilities' => [DeviceTokens::READ],
        ]);
        $mint->assertStatus(200);

        $plainTextToken = $mint->json('token');
        $deviceId = (int) $mint->json('device.id');

        // ⚠️ `actingAsGuest()`, BEFORE EVERY BEARER-ONLY CHECK BELOW. Laravel's
        // `actingAs()` above set $this->owner directly on the 'web' guard
        // instance rather than through a real session cookie round trip, and
        // that guard instance — and the user set on it — persists across
        // every later HTTP call in THIS test method, not just the one it was
        // meant for. Sanctum's own guard checks `Auth::guard('web')->user()`
        // BEFORE ever looking at a bearer token (see Laravel\Sanctum\Guard::
        // __invoke()), so left uncleared, sync() below would authenticate as
        // $this->owner via that leftover session regardless of what — or
        // whether — a bearer token was sent, and this test would pass for
        // the wrong reason even if the token itself were garbage. Measured
        // directly: without this line, sync() after revoke() answered 200,
        // not the 401 this test is actually about.
        $this->actingAsGuest();

        $this->sync($this->bearer($plainTextToken))->assertStatus(200);

        $this->actingAs($this->owner)
            ->postJson(self::DEVICES . "/{$deviceId}/revoke")
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->actingAsGuest();

        $this->assertNull(
            DB::table('personal_access_tokens')->where('id', $deviceId)->first(),
            'the row must actually be gone'
        );

        $this->sync($this->bearer($plainTextToken))
            ->assertStatus(401, 'the same token, reused after revoke(), must no longer authenticate at all');
    }

    /**
     * ⚠️ 404, ASSERTED AS THE STATUS ITSELF — NOT MERELY "NOT 200". A 403
     * would confirm the id belongs to somebody; `DeviceTokens::revoke()`
     * answers the same `false` for "no such row" and "somebody else's row"
     * for exactly that reason, and `destroy()` turns both into the same 404.
     * The victim's device must be provably untouched: still in the table,
     * and still able to authenticate.
     */
    public function test_revoking_somebody_elses_device_is_a_404_and_their_token_still_works(): void
    {
        $stranger = $this->admin('stranger');

        $mint = $this->actingAs($stranger)->postJson(self::DEVICES, [
            'name' => "Stranger's phone",
            'abilities' => [DeviceTokens::READ],
        ]);
        $mint->assertStatus(200);

        $plainTextToken = $mint->json('token');
        $deviceId = (int) $mint->json('device.id');

        $response = $this->actingAs($this->owner)->postJson(self::DEVICES . "/{$deviceId}/revoke");

        $response->assertStatus(404);
        $this->assertSame(__('api.device_not_found'), $response->json('error'));

        $this->assertNotNull(
            DB::table('personal_access_tokens')->where('id', $deviceId)->first(),
            'a stranger\'s guessed-id revoke must not have deleted the row'
        );

        // See the matching note in test_revoking_your_own_device_...() above:
        // the failed revoke attempt just now was made as $this->owner via
        // actingAs(), and that leftover 'web'-guard user would otherwise let
        // the check below pass by authenticating as the OWNER rather than by
        // the stranger's bearer token actually working.
        $this->actingAsGuest();

        $this->sync($this->bearer($plainTextToken))
            ->assertStatus(200, 'the victim\'s token must still authenticate — nothing about it was touched');
    }

    /**
     * ⚠️ ISOLATION IN BOTH DIRECTIONS. `revokeAll()` is a bare
     * `$user->tokens()->delete()`, scoped by the `tokens()` relation's own
     * `tokenable_id`/`tokenable_type` — this proves that scope actually
     * holds under a real HTTP call, for a caller who is not the only person
     * with rows in the table.
     */
    public function test_revoke_all_removes_every_one_of_the_callers_devices_and_none_of_anybody_elses(): void
    {
        $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'A',
            'abilities' => [DeviceTokens::READ],
        ])->assertStatus(200);
        $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'B',
            'abilities' => [DeviceTokens::WRITE],
        ])->assertStatus(200);

        $stranger = $this->admin('stranger');
        $strangerMint = $this->actingAs($stranger)->postJson(self::DEVICES, [
            'name' => 'C',
            'abilities' => [DeviceTokens::READ],
        ]);
        $strangerMint->assertStatus(200);
        $strangerDeviceId = (int) $strangerMint->json('device.id');

        $response = $this->actingAs($this->owner)->postJson(self::DEVICES . '/revoke-all');
        $response->assertStatus(200);
        $this->assertSame(2, $response->json('revoked'));

        $this->assertSame(
            0,
            DB::table('personal_access_tokens')
                ->where('tokenable_id', $this->owner->id)
                ->where('tokenable_type', User::class)
                ->count(),
            'every one of the caller\'s own devices must be gone'
        );

        $this->assertNotNull(
            DB::table('personal_access_tokens')->where('id', $strangerDeviceId)->first(),
            'a stranger\'s device must survive somebody else\'s revoke-all'
        );
    }

    // ----------------------------------------------------- the ability gate

    /**
     * ⚠️ BOTH HALVES OF THE SAME TOKEN, IN ONE TEST. A token that merely
     * failed on `commands` would be equally consistent with the whole route
     * being broken; pairing it with the SAME token succeeding on `sync` is
     * what proves the ability check is discriminating, not just refusing
     * everything.
     */
    public function test_a_read_only_token_may_sync_but_not_post_commands(): void
    {
        $token = $this->mintToken($this->owner, [DeviceTokens::READ])->plainTextToken;

        $this->sync($this->bearer($token))->assertStatus(200);

        $this->postCommands($this->bearer($token), [$this->createCommand()])
            ->assertStatus(403);
    }

    /** The mirror image of the read-only test, above. */
    public function test_a_write_only_token_may_post_commands_but_not_sync(): void
    {
        $token = $this->mintToken($this->owner, [DeviceTokens::WRITE])->plainTextToken;

        $this->sync($this->bearer($token))->assertStatus(403);

        $response = $this->postCommands($this->bearer($token), [$this->createCommand('Allowed by write')]);
        $response->assertStatus(200);
        $this->assertSame('ok', $response->json('results.0.status'));
    }

    /**
     * ⚠️ PINNED, NOT ASSUMED. `Laravel\Sanctum\TransientToken::can()` returns
     * true for every ability unconditionally — a first-party session caller
     * was never who `ability:` exists to constrain (see routes/api.php's own
     * docblock on both routes). A passing session request through these two
     * gates is the gate working exactly as scoped, and this test exists so a
     * future reader does not mistake it for evidence the gate is broken.
     */
    public function test_a_session_caller_passes_both_ability_gates(): void
    {
        $this->actingAs($this->owner);

        $this->flushRouteController('api.v1.tasks.sync');
        $this->getJson(self::SYNC)->assertStatus(200);

        $response = $this->postJson(self::COMMANDS, ['commands' => [$this->createCommand('From a session')]]);
        $response->assertStatus(200);
        $this->assertSame('ok', $response->json('results.0.status'));
    }

    /**
     * ⚠️ TIME IS FROZEN, NOT SLEPT THROUGH. `Carbon::setTestNow()` is what the
     * sibling sync-feed tests use for exactly this — a token minted with a
     * real 10-minute expiry, and the clock then moved past it, so the test
     * cannot be flaky against however long the assertions above it took to
     * run.
     */
    public function test_an_expired_token_is_401_on_an_api_route(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-06-01T00:00:00Z'));
        $token = $this->mintToken($this->owner, [DeviceTokens::READ], Carbon::now()->addMinutes(10))->plainTextToken;

        Carbon::setTestNow(Carbon::parse('2026-06-01T00:11:00Z'));

        $this->sync($this->bearer($token))->assertStatus(401);
    }

    // --------------------------------------------------- routing and access

    /**
     * ⚠️ ASSERTS WHAT THE `auth` MIDDLEWARE REALLY DOES HERE, NOT THE
     * REDIRECT-TO-LOGIN A DIFFERENT LARAVEL VERSION USED TO DEFAULT TO.
     * `Illuminate\Auth\Middleware\Authenticate::redirectTo()` only returns a
     * path when `Authenticate::redirectUsing()` (or
     * `AuthenticationException::redirectUsing()`) has registered a callback
     * — grepping this application turns up no such call anywhere, so the
     * exception's own `redirectTo` is `null`. `Handler::unauthenticated()`
     * then falls through past the "redirect if we have somewhere to send
     * them" branch to `response()->noContent(401)`. These are JSON requests
     * (`getJson()`/`postJson()`, matching how every other test in this file
     * — and the sibling API tests — talks to this application), so
     * `shouldReturnJson()` is additionally true and the body is
     * `{"message": "Unauthenticated."}`; either way the status is 401, never
     * a 302. Confirmed by reading `vendor/laravel/framework`'s installed
     * `Handler::unauthenticated()` and `Authenticate::redirectTo()`
     * directly, not assumed from the older behaviour `routes/web.php`'s own
     * `/login` comment describes.
     */
    public function test_a_guest_is_refused_with_401_on_every_device_route(): void
    {
        $this->getJson(self::DEVICES)->assertStatus(401);

        $this->postJson(self::DEVICES, [
            'name' => 'Should never mint',
            'abilities' => [DeviceTokens::READ],
        ])->assertStatus(401);

        $this->postJson(self::DEVICES . '/revoke-all')->assertStatus(401);

        $this->postJson(self::DEVICES . '/1/revoke')->assertStatus(401);
    }

    /**
     * ⚠️ BY EFFECT, NOT BY INSPECTING THE ROUTE TABLE — so this survives a
     * reordering of the two `revoke-all` / `{token}/revoke` route
     * declarations. If the literal `/revoke-all` segment were ever shadowed
     * by `{token}`, PHP's implicit string-to-int coercion on `destroy(int
     * $token)` would turn "revoke-all" into `destroy(0)`: a 404 for a
     * nonexistent token id zero, and BOTH devices below would still be
     * standing afterwards.
     */
    public function test_revoke_all_route_reaches_destroy_all_not_destroy_of_token_zero(): void
    {
        $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'A',
            'abilities' => [DeviceTokens::READ],
        ])->assertStatus(200);
        $this->actingAs($this->owner)->postJson(self::DEVICES, [
            'name' => 'B',
            'abilities' => [DeviceTokens::WRITE],
        ])->assertStatus(200);

        $this->actingAs($this->owner)->postJson(self::DEVICES . '/revoke-all')->assertStatus(200);

        $remaining = $this->actingAs($this->owner)->getJson(self::DEVICES)->json('devices');
        $this->assertSame(
            [],
            $remaining,
            'a route swallowed as destroy(0) would 404 on a token that never existed and leave both devices standing'
        );
    }

    // ----------------------------------------------------------- translations

    /**
     * ⚠️ `require`, NOT `trans()`/`__()`. A missing key falls back to
     * returning the key itself, which is truthy — a check built on `__()`
     * would pass whether or not the key actually exists in the file.
     */
    public function test_all_four_device_translation_keys_exist_in_every_locale(): void
    {
        $keys = [
            'device_unknown_ability',
            'device_needs_an_ability',
            'device_limit_reached',
            'device_not_found',
        ];

        foreach (['en', 'it', 'es'] as $locale) {
            $translations = require base_path("lang/{$locale}/api.php");

            foreach ($keys as $key) {
                $this->assertArrayHasKey($key, $translations, "lang/{$locale}/api.php is missing '{$key}'");
            }
        }
    }
}
