<?php

namespace Tests\Feature;

use App\Models\PushDevice;
use App\Models\User;
use App\Services\Api\CommandFailed;
use App\Services\Api\DeviceTokens;
use App\Services\Api\PushDevices;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `App\Services\Api\PushDevices` — the push device registry, and the wiring
 * that makes `DeviceTokens::revoke()`/`revokeAll()` also purge it.
 *
 * Fixture conventions follow `DeviceTokenTest`: `admin()`/`buildSchema()`,
 * and the services resolved through the container rather than `new`d by
 * hand, since `DeviceTokens` now takes `PushDevices` as a constructor
 * dependency.
 *
 * ⚠️ EVERY `$tokenId` PASSED TO `register()` IS A REAL, MINTED SANCTUM TOKEN
 * ID. `push_devices.token_id` is `NOT NULL` and carries a cascading foreign
 * key to `personal_access_tokens.id`, so a made-up int (or `null`) now
 * violates either the type or the constraint. `tokenIdFor()`, at the bottom
 * of this file, mints a token and extracts its id in one line.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Feature/PushDeviceTest.php
 */
final class PushDeviceTest extends TestCase
{
    use BuildsTaskSchema;

    private PushDevices $pushDevices;
    private DeviceTokens $deviceTokens;

    private User $owner;
    private User $stranger;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->pushDevices = app(PushDevices::class);
        $this->deviceTokens = app(DeviceTokens::class);

        $this->owner = $this->admin('owner');
        $this->stranger = $this->admin('stranger');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    // ----------------------------------------------------------- register()

    /**
     * The plain case: a device is stored against the caller, on the
     * platform it named, carrying the token it named.
     */
    public function test_registering_a_device_stores_it_against_the_caller(): void
    {
        $tokenId = $this->tokenIdFor($this->owner);

        $device = $this->pushDevices->register($this->owner, PushDevices::APNS, 'apns-token-1', $tokenId);

        $this->assertInstanceOf(PushDevice::class, $device);
        $this->assertSame((int) $this->owner->id, (int) $device->user_id);
        $this->assertSame($tokenId, $device->token_id);
        $this->assertSame(PushDevices::APNS, $device->platform);
        $this->assertSame('apns-token-1', $device->device_token);

        $stored = PushDevice::where('device_token', 'apns-token-1')->first();
        $this->assertNotNull($stored);
        $this->assertSame((int) $this->owner->id, (int) $stored->user_id);
    }

    /**
     * ⚠️ THE WHOLE POINT OF THE GLOBAL UNIQUE INDEX. Registering the SAME
     * `(platform, device_token)` as a DIFFERENT user must MOVE the row, not
     * duplicate it: one row total in the table, owned by the second user,
     * and the first user's `forUser()` must no longer list it. This is the
     * "sold the phone" scenario `PushDevices::register()`'s docblock is
     * built around.
     */
    public function test_registering_the_same_device_as_a_different_user_moves_it(): void
    {
        $ownerTokenId = $this->tokenIdFor($this->owner);
        $strangerTokenId = $this->tokenIdFor($this->stranger);

        $this->pushDevices->register($this->owner, PushDevices::APNS, 'shared-token', $ownerTokenId);

        $this->assertCount(1, $this->pushDevices->forUser($this->owner));
        $this->assertCount(0, $this->pushDevices->forUser($this->stranger));

        $moved = $this->pushDevices->register($this->stranger, PushDevices::APNS, 'shared-token', $strangerTokenId);

        $this->assertSame(
            1,
            PushDevice::where('platform', PushDevices::APNS)->where('device_token', 'shared-token')->count(),
            'moving a device must not leave a second row behind'
        );

        $this->assertCount(0, $this->pushDevices->forUser($this->owner), 'the original owner must no longer see it');

        $strangerDevices = $this->pushDevices->forUser($this->stranger);
        $this->assertCount(1, $strangerDevices);
        $this->assertSame($moved->id, $strangerDevices->first()->id);
        $this->assertSame($strangerTokenId, $strangerDevices->first()->token_id);
    }

    /**
     * Re-registering the SAME device for the SAME user is not a move — it
     * is a refresh: `last_seen_at` (and `token_id`) update in place, and no
     * second row is created.
     */
    public function test_reregistering_the_same_device_for_the_same_user_updates_last_seen_and_does_not_duplicate(): void
    {
        $tokenId = $this->tokenIdFor($this->owner);

        Carbon::setTestNow(Carbon::parse('2026-06-01T00:00:00Z'));
        $first = $this->pushDevices->register($this->owner, PushDevices::APNS, 'my-phone', $tokenId);

        Carbon::setTestNow(Carbon::parse('2026-06-02T00:00:00Z'));
        $second = $this->pushDevices->register($this->owner, PushDevices::APNS, 'my-phone', $tokenId);

        $this->assertSame(
            1,
            PushDevice::where('platform', PushDevices::APNS)->where('device_token', 'my-phone')->count(),
            're-registering must update the existing row, not add another'
        );
        $this->assertSame($first->id, $second->id);
        $this->assertTrue(
            $second->last_seen_at->greaterThan($first->last_seen_at),
            'last_seen_at must have moved forward on the re-registration'
        );
    }

    /**
     * ⚠️ THE OFFENDING VALUE, NOT ONLY THE STATUS/EXCEPTION TYPE. The same
     * property `DeviceTokenTest` asserts for an unknown ability: naming the
     * bad platform in the message is what lets a typo be caught where it
     * was made.
     */
    public function test_an_unknown_platform_is_refused_with_the_translated_sentence(): void
    {
        $this->expectException(CommandFailed::class);
        $this->expectExceptionMessage(__('api.device_unknown_platform', ['platform' => 'windows-phone']));

        $this->pushDevices->register($this->owner, 'windows-phone', 'some-token', $this->tokenIdFor($this->owner));
    }

    /**
     * An unknown platform must not have written anything, even a row it
     * would immediately have needed to reverse.
     */
    public function test_an_unknown_platform_leaves_no_row_behind(): void
    {
        try {
            $this->pushDevices->register($this->owner, 'windows-phone', 'some-token', $this->tokenIdFor($this->owner));
        } catch (CommandFailed) {
            // expected
        }

        $this->assertSame(0, PushDevice::where('device_token', 'some-token')->count());
    }

    /**
     * ⚠️ `('apns', '')` IS A VALID UNIQUE KEY. Refused rather than stored:
     * every client shipping the same bug — sending an empty string before
     * its real registration token was ready — would otherwise take
     * ownership of ONE shared row in turn, each registration silently
     * deregistering the last, and that row could never receive a push
     * anyway.
     */
    public function test_an_empty_device_token_is_refused_and_leaves_no_row(): void
    {
        try {
            $this->pushDevices->register($this->owner, PushDevices::APNS, '', $this->tokenIdFor($this->owner));
            $this->fail('registering an empty device token must throw');
        } catch (CommandFailed $e) {
            $this->assertSame(__('api.device_token_required'), $e->getMessage());
        }

        $this->assertSame(
            0,
            PushDevice::where('platform', PushDevices::APNS)->where('device_token', '')->count()
        );
    }

    /**
     * A whitespace-only token is exactly as empty as `''` for this purpose
     * — `trim()` is what `register()` checks against, so this must be
     * refused the same way, with the same message, and leave the same
     * nothing behind.
     */
    public function test_a_whitespace_only_device_token_is_refused_the_same_way(): void
    {
        try {
            $this->pushDevices->register($this->owner, PushDevices::APNS, '   ', $this->tokenIdFor($this->owner));
            $this->fail('registering a whitespace-only device token must throw');
        } catch (CommandFailed $e) {
            $this->assertSame(__('api.device_token_required'), $e->getMessage());
        }

        $this->assertSame(
            0,
            PushDevice::where('platform', PushDevices::APNS)->where('device_token', '   ')->count()
        );
    }

    /**
     * ⚠️ A TRANSLATED 422 NAMING THE MAX, NOT A POSTGRES "value too long"
     * 500. Without this guard, `push_devices.device_token varchar(512)`
     * would be the thing that refuses an over-long token, and it would
     * surface as a database error far less useful than a clean refusal the
     * client can act on.
     */
    public function test_an_over_long_device_token_is_refused_naming_the_max(): void
    {
        $tooLong = str_repeat('a', PushDevices::TOKEN_MAX + 1);

        try {
            $this->pushDevices->register($this->owner, PushDevices::APNS, $tooLong, $this->tokenIdFor($this->owner));
            $this->fail('registering an over-long device token must throw');
        } catch (CommandFailed $e) {
            $this->assertSame(
                __('api.device_token_too_long', ['max' => PushDevices::TOKEN_MAX]),
                $e->getMessage()
            );
        }

        $this->assertSame(
            0,
            PushDevice::where('platform', PushDevices::APNS)->where('device_token', $tooLong)->count()
        );
    }

    /**
     * The boundary on the ALLOWED side: exactly `TOKEN_MAX` characters must
     * be accepted, so the refusal above is not off by one.
     */
    public function test_a_device_token_of_exactly_the_max_length_is_accepted(): void
    {
        $atMax = str_repeat('a', PushDevices::TOKEN_MAX);

        $device = $this->pushDevices->register($this->owner, PushDevices::APNS, $atMax, $this->tokenIdFor($this->owner));

        $this->assertSame($atMax, $device->device_token);
        $this->assertSame(
            1,
            PushDevice::where('platform', PushDevices::APNS)->where('device_token', $atMax)->count()
        );
    }

    // ------------------------------------------------------------- forget()

    /**
     * ⚠️ SAME ANSWER WHETHER IT NEVER EXISTED OR BELONGS TO SOMEBODY ELSE —
     * the property `DeviceTokens::revoke()` states, carried over here.
     */
    public function test_forget_deletes_only_the_callers_own_device(): void
    {
        $mine = $this->pushDevices->register($this->owner, PushDevices::APNS, 'mine', $this->tokenIdFor($this->owner));
        $theirs = $this->pushDevices->register(
            $this->stranger,
            PushDevices::APNS,
            'theirs',
            $this->tokenIdFor($this->stranger)
        );

        $this->assertTrue($this->pushDevices->forget($this->owner, (int) $mine->id));
        $this->assertNull(PushDevice::find($mine->id));

        $this->assertNotNull(PushDevice::find($theirs->id), 'a stranger\'s device must survive');
    }

    public function test_forget_answers_false_for_a_strangers_device(): void
    {
        $theirs = $this->pushDevices->register(
            $this->stranger,
            PushDevices::APNS,
            'theirs',
            $this->tokenIdFor($this->stranger)
        );

        $this->assertFalse($this->pushDevices->forget($this->owner, (int) $theirs->id));
        $this->assertNotNull(PushDevice::find($theirs->id), 'the guessed-id attempt must not have deleted it');
    }

    public function test_forget_answers_false_for_a_missing_device_the_same_as_a_strangers(): void
    {
        $this->assertFalse($this->pushDevices->forget($this->owner, 999999));
    }

    // ------------------------------------------------------- revocation wiring

    /**
     * ⚠️ THE POINT OF THE WHOLE CHANGE. Revoking a Sanctum token deletes the
     * push devices registered under it, and leaves devices registered under
     * that same person's OTHER tokens alone — a token revocation purging
     * every device regardless of which token registered it would be just as
     * wrong as purging none.
     */
    public function test_revoking_a_token_deletes_devices_registered_under_it_and_leaves_other_tokens_devices_alone(): void
    {
        $tokenAId = $this->tokenIdFor($this->owner, 'Phone A');
        $tokenBId = $this->tokenIdFor($this->owner, 'Phone B');

        $deviceA = $this->pushDevices->register($this->owner, PushDevices::APNS, 'device-a', $tokenAId);
        $deviceB = $this->pushDevices->register($this->owner, PushDevices::FCM, 'device-b', $tokenBId);

        $revoked = $this->deviceTokens->revoke($this->owner, $tokenAId);
        $this->assertTrue($revoked);

        $this->assertNull(PushDevice::find($deviceA->id), 'the device on the revoked token must be gone');
        $this->assertNotNull(PushDevice::find($deviceB->id), 'the device on the other, still-live token must survive');
    }

    /**
     * Revoking a token that does not belong to the caller must purge
     * nothing — the owner-scoping on the token delete gates the push-device
     * purge too.
     */
    public function test_revoking_somebody_elses_token_purges_no_devices(): void
    {
        $strangerTokenId = $this->tokenIdFor($this->stranger, 'Stranger phone');

        $device = $this->pushDevices->register($this->stranger, PushDevices::APNS, 'stranger-device', $strangerTokenId);

        $revoked = $this->deviceTokens->revoke($this->owner, $strangerTokenId);
        $this->assertFalse($revoked);

        $this->assertNotNull(PushDevice::find($device->id), 'a failed, not-mine revoke must not touch the victim\'s device');
    }

    /**
     * `revokeAll()` deletes every device this person holds, across every
     * token — and, mirroring `DeviceTokenTest`'s own `revoke_all` test,
     * none of a stranger's.
     */
    public function test_revoke_all_deletes_every_device_the_caller_holds_and_none_of_a_strangers(): void
    {
        $deviceA = $this->pushDevices->register(
            $this->owner,
            PushDevices::APNS,
            'device-a',
            $this->tokenIdFor($this->owner, 'Phone A')
        );
        $deviceB = $this->pushDevices->register(
            $this->owner,
            PushDevices::FCM,
            'device-b',
            $this->tokenIdFor($this->owner, 'Phone B')
        );

        $strangerDevice = $this->pushDevices->register(
            $this->stranger,
            PushDevices::APNS,
            'stranger-device',
            $this->tokenIdFor($this->stranger, 'Stranger phone')
        );

        $count = $this->deviceTokens->revokeAll($this->owner);
        $this->assertSame(2, $count);

        $this->assertNull(PushDevice::find($deviceA->id));
        $this->assertNull(PushDevice::find($deviceB->id));
        $this->assertNotNull(PushDevice::find($strangerDevice->id), 'a stranger\'s device must survive somebody else\'s revoke-all');
    }

    /**
     * `forgetAllFor()` on its own, directly — not only reached through
     * `revokeAll()`.
     */
    public function test_forget_all_for_deletes_every_device_regardless_of_token(): void
    {
        $this->pushDevices->register(
            $this->owner,
            PushDevices::APNS,
            'device-a',
            $this->tokenIdFor($this->owner, 'Phone A')
        );
        $this->pushDevices->register(
            $this->owner,
            PushDevices::FCM,
            'device-b',
            $this->tokenIdFor($this->owner, 'Phone B')
        );
        $strangerDevice = $this->pushDevices->register(
            $this->stranger,
            PushDevices::APNS,
            'stranger-device',
            $this->tokenIdFor($this->stranger)
        );

        $count = $this->pushDevices->forgetAllFor($this->owner);

        $this->assertSame(2, $count);
        $this->assertCount(0, $this->pushDevices->forUser($this->owner));
        $this->assertNotNull(PushDevice::find($strangerDevice->id));
    }

    /**
     * ⚠️ THE GUARANTEE NO LONGER DEPENDS ON A SERVICE REMEMBERING TO SWEEP.
     * `forgetForToken()` is exercised above, through `DeviceTokens::revoke()`
     * — this test bypasses the service entirely and deletes the
     * `personal_access_tokens` row DIRECTLY, the way Sanctum's own
     * `sanctum:prune-expired` (or any future code path nobody has written
     * yet) would. The cascading foreign key on `push_devices.token_id` is
     * what has to catch that, not application code that was never called.
     */
    public function test_deleting_the_token_row_directly_cascades_to_its_device(): void
    {
        $tokenId = $this->tokenIdFor($this->owner);
        $device = $this->pushDevices->register($this->owner, PushDevices::APNS, 'cascade-me', $tokenId);

        DB::table('personal_access_tokens')->where('id', $tokenId)->delete();

        $this->assertNull(
            PushDevice::find($device->id),
            'the foreign key must have cascaded the delete — no service method was called here'
        );
    }

    // ----------------------------------------------------------------- forUser()

    public function test_for_user_lists_newest_first(): void
    {
        $tokenId = $this->tokenIdFor($this->owner);

        Carbon::setTestNow(Carbon::parse('2026-06-01T00:00:00Z'));
        $older = $this->pushDevices->register($this->owner, PushDevices::APNS, 'older', $tokenId);

        Carbon::setTestNow(Carbon::parse('2026-06-02T00:00:00Z'));
        $newer = $this->pushDevices->register($this->owner, PushDevices::FCM, 'newer', $tokenId);

        $devices = $this->pushDevices->forUser($this->owner);

        $this->assertSame($newer->id, $devices->first()->id);
        $this->assertSame($older->id, $devices->last()->id);
    }

    /**
     * ⚠️ REGRESSION TEST FOR A MEASURED BUG. `forUser()`'s own docblock
     * records the symptom directly: a device acquired TODAY, whose row was
     * created in 2024 by its PREVIOUS owner, sorted LAST in a "newest
     * first" list and displayed a date from before the current owner had
     * ever touched it — because ordering by `created_at` reads the row's
     * ORIGINAL creation, and `register()`'s upsert deliberately leaves
     * `created_at` alone when it takes a row over. Ordering by
     * `last_seen_at` is what fixes it, since that column IS written on
     * every registration, including the one that transfers ownership.
     */
    public function test_ordering_survives_an_ownership_transfer(): void
    {
        Carbon::setTestNow(Carbon::parse('2024-01-01T00:00:00Z'));
        $this->pushDevices->register(
            $this->stranger,
            PushDevices::APNS,
            'handed-on-phone',
            $this->tokenIdFor($this->stranger)
        );

        Carbon::setTestNow(Carbon::parse('2026-06-01T00:00:00Z'));
        $this->pushDevices->register(
            $this->owner,
            PushDevices::APNS,
            'owners-phone-1',
            $this->tokenIdFor($this->owner, 'Phone A')
        );

        Carbon::setTestNow(Carbon::parse('2026-06-02T00:00:00Z'));
        $this->pushDevices->register(
            $this->owner,
            PushDevices::FCM,
            'owners-phone-2',
            $this->tokenIdFor($this->owner, 'Phone B')
        );

        // The owner takes over the stranger's phone — same platform, same
        // device_token, so this is a MOVE, not a new row.
        Carbon::setTestNow(Carbon::parse('2026-09-01T00:00:00Z'));
        $takenOver = $this->pushDevices->register(
            $this->owner,
            PushDevices::APNS,
            'handed-on-phone',
            $this->tokenIdFor($this->owner, 'Phone C')
        );

        $devices = $this->pushDevices->forUser($this->owner);

        $this->assertSame(
            $takenOver->id,
            $devices->first()->id,
            'the just-acquired device must sort first, however old its row actually is'
        );
        $this->assertSame(
            Carbon::parse('2024-01-01T00:00:00Z')->timestamp,
            $devices->first()->created_at->timestamp,
            'created_at must still show the ORIGINAL 2024 registration — this is exactly why created_at ordering was wrong'
        );
    }

    // ----------------------------------------------------------------- translations

    /**
     * ⚠️ `require`, NOT `trans()`/`__()`. A missing key falls back to
     * returning the key itself, which is truthy — a check built on `__()`
     * would pass whether or not the key actually exists in the file.
     */
    public function test_the_push_device_translation_keys_exist_in_every_locale(): void
    {
        $keys = [
            'device_unknown_platform',
            'device_token_required',
            'device_token_too_long',
            'device_credential_unknown',
        ];

        foreach (['en', 'it', 'es'] as $locale) {
            $translations = require base_path("lang/{$locale}/api.php");

            foreach ($keys as $key) {
                $this->assertArrayHasKey($key, $translations, "lang/{$locale}/api.php is missing '{$key}'");
            }
        }
    }

    /**
     * ⚠️ THE CREDENTIAL HAS TO BE THE CALLER'S OWN, AND UNTIL THIS CHECK
     * EXISTED NOTHING ASKED. The foreign key only requires that the token
     * ROW exists — it has no opinion on whose it is. So a caller could tie
     * their device to a stranger's credential, and because `token_id`
     * cascades, that stranger revoking their own token would silently delete
     * this person's registration: a deregistration one account can inflict on
     * another, with no trace on either side.
     *
     * ⚠️ AND THE REFUSAL IS THE SAME FOR "NO SUCH TOKEN" AS FOR "NOT YOURS",
     * the rule `DeviceTokens::revoke()` already follows — telling them apart
     * would make this an oracle for which token ids are real.
     */
    public function test_registering_against_somebody_elses_credential_is_refused(): void
    {
        $strangerTokenId = $this->tokenIdFor($this->stranger, 'Stranger phone');

        try {
            $this->pushDevices->register($this->owner, PushDevices::APNS, 'not-mine', $strangerTokenId);
            $this->fail('registering against a credential the caller does not own must be refused');
        } catch (CommandFailed $e) {
            $this->assertSame(422, $e->status);
            $this->assertSame('device_credential_unknown', $e->code);
            $this->assertSame(__('api.device_credential_unknown'), $e->getMessage());
        }

        $this->assertSame(0, PushDevice::where('device_token', 'not-mine')->count());
    }

    /**
     * The same refusal for a token id that belongs to nobody at all, so the
     * two cases are indistinguishable from outside.
     */
    public function test_registering_against_a_token_that_does_not_exist_is_refused_identically(): void
    {
        try {
            $this->pushDevices->register($this->owner, PushDevices::APNS, 'no-such', 999999);
            $this->fail('a token id that exists nowhere must be refused');
        } catch (CommandFailed $e) {
            $this->assertSame('device_credential_unknown', $e->code);
            $this->assertSame(__('api.device_credential_unknown'), $e->getMessage());
        }

        $this->assertSame(0, PushDevice::where('device_token', 'no-such')->count());
    }

    // ------------------------------------------------------------------ schema

    /**
     * ⚠️ NULLABILITY IS WHAT LET A DEVICE ESCAPE `forgetForToken()`. A row
     * with `token_id IS NULL` could not be found by ANY token-scoped sweep,
     * so a lost phone whose registration predated its token kept receiving
     * pushes after the owner revoked it in the UI and was told it was gone
     * — see the migration's own docblock. This test exists so nobody
     * restores the nullable column without meeting that argument again.
     */
    public function test_token_id_is_not_null_at_the_database_level(): void
    {
        $column = DB::selectOne(
            "SELECT is_nullable FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'push_devices' AND column_name = 'token_id'"
        );

        $this->assertNotNull($column, 'push_devices.token_id column not found — the guard would pass vacuously');
        $this->assertSame('NO', $column->is_nullable);
    }

    // ----------------------------------------------------------------- helpers

    /**
     * Sanctum's plaintext is `"{id}|{raw}"` — the id is the row id, which is
     * exactly what `PushDevices::register()` wants as `token_id`.
     */
    private function extractTokenId(string $plainTextToken): int
    {
        [$id] = explode('|', $plainTextToken, 2);

        return (int) $id;
    }

    /**
     * Mint a real Sanctum token for `$user` and return its
     * `personal_access_tokens.id` — the only value `register()`'s
     * `$tokenId` may honestly hold now that the column is a `NOT NULL`
     * cascading foreign key. One line, so a fixture that just needs *a*
     * valid token id does not have to spell out the mint-then-extract dance
     * at every call site.
     */
    private function tokenIdFor(User $user, string $name = 'phone'): int
    {
        $token = $this->deviceTokens->mint($user, $name, [DeviceTokens::READ]);

        return $this->extractTokenId($token->plainTextToken);
    }
}
