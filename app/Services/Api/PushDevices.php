<?php

namespace App\Services\Api;

use App\Models\PushDevice;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * The push device registry: which physical devices a person's push
 * notifications should reach, and on which channel.
 *
 * ⚠️ REGISTRY ONLY, NOT TRANSPORT. Nothing here talks to APNs or FCM, and
 * nothing here decides WHAT to push or WHEN — that is a separate, later
 * commit. This class answers exactly one question: for this person, which
 * devices, on which platform, with which token.
 *
 * ⚠️ THIS EXISTS BECAUSE A REGISTRATION THAT OUTLIVES ITS TOKEN IS A LOST
 * PHONE STILL RECEIVING TASK TITLES ON ITS LOCK SCREEN. The plan's own risk
 * table ({@see \dev-docs\2026-08-31-tasks-full-offline-plan.md}, "Local
 * store is org data at rest on a phone") requires the local store purged
 * "on sign-out and on token revocation" — {@see forgetForToken()} and
 * {@see forgetAllFor()} are what {@see DeviceTokens::revoke()} and
 * {@see DeviceTokens::revokeAll()} now call to make that true. See the note
 * on {@see register()} for the other half of the safety story: taking
 * ownership of a device rather than accumulating rows for it.
 *
 * @package App\Services\Api
 */
final class PushDevices
{
    /** Apple Push Notification service. */
    public const APNS = 'apns';

    /** Firebase Cloud Messaging. */
    public const FCM = 'fcm';

    /**
     * Every platform a device may register under.
     *
     * ⚠️ THE SAME SHAPE AS {@see DeviceTokens::ABILITIES}, FOR THE SAME
     * REASON: `register()` refuses anything outside this list rather than
     * accepting a caller-supplied platform string verbatim, so a typo or a
     * client bug cannot silently create a row nothing will ever push to.
     *
     * @var array<int, string>
     */
    public const PLATFORMS = [self::APNS, self::FCM];

    /** Which APNs gateway a token is valid on. Meaningless for an `fcm` row. */
    public const APNS_SANDBOX = 'sandbox';
    public const APNS_PRODUCTION = 'production';

    /**
     * Every value {@see register()}'s `$apnsEnv` accepts, besides `null` —
     * "the phone never said, fall back to `config('push.apns.sandbox')`".
     *
     * @var array<int, string>
     */
    public const APNS_ENVIRONMENTS = [self::APNS_SANDBOX, self::APNS_PRODUCTION];

    /**
     * Longest registration token accepted, matching the column.
     *
     * ⚠️ KEPT IN STEP WITH `push_devices.device_token` BY HAND, and checked
     * here so the refusal is a translated 422 instead of a Postgres "value too
     * long for type character varying(512)" arriving as a 500. If the column
     * grows, this grows with it — the constant is the one a reader of this
     * class can see.
     */
    public const TOKEN_MAX = 512;

    /**
     * Register a device to receive this person's push notifications.
     *
     * ⚠️ THE UNIQUE INDEX IS ON `(platform, device_token)` ACROSS ALL USERS,
     * AND REGISTERING MUST *MOVE* A DEVICE, NOT DUPLICATE IT. A physical
     * phone has one APNs (or FCM) token — it identifies the DEVICE, not
     * whoever happens to be signed in. If somebody sells or hands on their
     * phone and the new owner signs into the app, an insert that kept the
     * old row would push the previous owner's task titles to a stranger's
     * lock screen for ever: the old row is still a live registration for a
     * platform/token pair the new owner's phone now answers to. So this
     * upserts on `(platform, device_token)` and takes ownership outright —
     * `user_id`, `token_id` and `last_seen_at` are overwritten unconditionally
     * on a match, never merged or left alone. The migration's unique index is
     * what makes this possible: it is what "the same device" MEANS here, and
     * it is deliberately global rather than scoped to `user_id` — see the
     * migration's own docblock.
     *
     * ⚠️ AN UNKNOWN PLATFORM IS REFUSED, NOT IGNORED — the same rule
     * {@see DeviceTokens::mint()} applies to an unknown ability, for the same
     * reason: silently accepting (or silently dropping) a platform this class
     * does not recognise would register a device nothing will ever be able to
     * push to, and the failure would surface later, far from the caller that
     * made the typo.
     *
     * ⚠️ THE TOKEN IS VALIDATED AS WELL AS THE PLATFORM, AND BOTH REFUSALS
     * ARE TRANSLATED 422s RATHER THAN DATABASE ERRORS. An empty token is not
     * a harmless no-op: `('apns', '')` is a perfectly valid unique key, so
     * every client with the same bug would take ownership of ONE shared row
     * in turn, each registration silently deregistering the last — a row that
     * could never receive a push anyway. An over-long token would hit the
     * column's own `varchar(512)` and surface as a 500, which is a worse
     * answer to the same question the platform check answers cleanly.
     *
     * ⚠️ AND THE WRITE IS AN UPSERT, NOT `updateOrCreate()`. This table's
     * entire ownership model rests on one unique index, and check-then-write
     * races against exactly that: two registrations of the same device — an
     * ordinary thing when a phone retries a request it is not sure landed —
     * both find nothing, both insert, and the loser returns a 500 for what
     * should have been idempotent. `ON CONFLICT` makes the take-ownership
     * step atomic, which is the property this method is really promising.
     *
     * @param User $user The new owner of this device.
     * @param string $platform Must be one of {@see PLATFORMS}.
     * @param string $deviceToken The APNs/FCM registration token.
     * @param int $tokenId The `personal_access_tokens.id` this device
     *        registered under. Not optional: a registration no credential
     *        stands behind cannot be revoked — see the migration.
     * @param string|null $apnsEnv Which APNs gateway `$deviceToken` is valid
     *        on — one of {@see APNS_ENVIRONMENTS} — or `null` when the phone
     *        gave no answer (Android, or an iOS build with no reliable one),
     *        in which case {@see \App\Support\Push\ApnsPushSender} falls
     *        back to `config('push.apns.sandbox')` for this row, exactly the
     *        old behaviour. Not validated here — the caller (the request) is
     *        expected to have refused anything outside {@see APNS_ENVIRONMENTS}
     *        already, the same division of labour {@see PLATFORMS} has.
     * @param array<int, string>|null $localReminders The reminder tags the
     *        phone rings locally (validated by the request); null is a build
     *        that reports none. Stamped `local_reminders_at` when present.
     * @return PushDevice The row now owned by `$user` — either newly created,
     *         or an existing row that just changed hands.
     * ⚠️ TWO DIFFERENT THINGS ARE CALLED A "DEVICE TOKEN" AROUND HERE, AND
     * THIS METHOD TAKES BOTH. `$deviceToken` is the APNs/FCM REGISTRATION
     * token — the address of a handset, minted by Apple or Google. `$tokenId`
     * points at a Sanctum personal access token — a CREDENTIAL, minted by
     * {@see DeviceTokens::mint()}. They are unrelated, and the lang keys keep
     * the distinction: `device_token_*` is about the first, and
     * `device_credential_unknown` about the second.
     *
     * @throws CommandFailed 422 when `$platform` is not one of {@see PLATFORMS},
     *         when `$deviceToken` is empty or longer than {@see TOKEN_MAX}, or
     *         when `$tokenId` is not a live token belonging to `$user`.
     */
    public function register(User $user, string $platform, string $deviceToken, int $tokenId, ?string $apnsEnv = null, ?array $localReminders = null): PushDevice
    {
        if (!in_array($platform, self::PLATFORMS, true)) {
            throw new CommandFailed(422, 'device_unknown_platform', __('api.device_unknown_platform', [
                'platform' => $platform,
            ]));
        }

        if (trim($deviceToken) === '') {
            throw new CommandFailed(422, 'device_token_required', __('api.device_token_required'));
        }

        if (mb_strlen($deviceToken) > self::TOKEN_MAX) {
            throw new CommandFailed(422, 'device_token_too_long', __('api.device_token_too_long', [
                'max' => self::TOKEN_MAX,
            ]));
        }

        // ⚠️ THE CREDENTIAL MUST BE THIS PERSON'S OWN, AND NOTHING ELSE WAS
        // CHECKING IT. `$tokenId` is meant to be the id of the token the
        // caller is authenticating WITH, but the signature cannot say so and
        // the foreign key only asks that the row exists — not whose it is. A
        // caller passing somebody else's token id would tie their device to a
        // credential they do not control, and since `token_id` cascades, that
        // stranger revoking their own token would silently delete this
        // person's registration. Cheap to check, impossible to notice later.
        //
        // ⚠️ THE SAME ANSWER FOR "NO SUCH TOKEN" AND "NOT YOURS", the rule
        // {@see DeviceTokens::revoke()} already follows: distinguishing them
        // turns this into an oracle for which token ids exist.
        if (!$user->tokens()->whereKey($tokenId)->exists()) {
            throw new CommandFailed(422, 'device_credential_unknown', __('api.device_credential_unknown'));
        }

        PushDevice::upsert(
            [[
                'platform' => $platform,
                'device_token' => $deviceToken,
                'user_id' => $user->id,
                'token_id' => $tokenId,
                'apns_env' => $apnsEnv,
                'last_seen_at' => Carbon::now(),
                // ⚠️ ALWAYS WRITTEN, null included: a device that changes
                // hands, or an older build, must never inherit a report of
                // reminders it does not hold — the push would be skipped.
                'local_reminders' => $localReminders === null ? null : json_encode(array_values($localReminders)),
                'local_reminders_at' => $localReminders === null ? null : Carbon::now(),
            ]],
            ['platform', 'device_token'],
            ['user_id', 'token_id', 'apns_env', 'last_seen_at', 'local_reminders', 'local_reminders_at']
        );

        // ⚠️ READ BACK BY THE UNIQUE KEY, NOT BY AN ID THE UPSERT RETURNED —
        // `upsert()` reports a row count, not a model. The read is a separate
        // statement, so in principle another caller could take the device
        // over in between and this would answer with their row; the write
        // above is still correct and atomic, and the return value is
        // informational. Callers must not treat it as proof of ownership.
        return PushDevice::where('platform', $platform)
            ->where('device_token', $deviceToken)
            ->firstOrFail();
    }

    /**
     * This person's own registered devices, most recently seen first.
     *
     * ⚠️ ORDERED BY `last_seen_at`, NOT `created_at`, AND THE DIFFERENCE IS
     * VISIBLE THE FIRST TIME A DEVICE CHANGES HANDS. {@see register()} takes
     * over an existing row rather than inserting a new one, and an upsert
     * leaves `created_at` alone — so a phone acquired from somebody else
     * carries THEIR registration date. Measured: a device acquired today,
     * whose row was created in 2024 by its previous owner, sorted last in a
     * "newest first" list and displayed a date from before the current owner
     * had ever touched it. `last_seen_at` is written on every registration,
     * including the one that transfers ownership, so it is the field that
     * actually means "when did this become current".
     *
     * The id breaks ties: two devices registered in the same request would
     * otherwise come back in whatever order the planner chose.
     *
     * @param User $user
     * @return Collection<int, PushDevice> Most recently seen first.
     */
    public function forUser(User $user): Collection
    {
        return PushDevice::where('user_id', $user->id)
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id')
            ->get();
    }

    /**
     * Deregister one of this person's own devices.
     *
     * ⚠️ SCOPED BY THE OWNER, NOT JUST THE ID — exactly the property
     * {@see DeviceTokens::revoke()} states for revoking a token: the query
     * below matches `user_id` as well as the id, so a device belonging to
     * somebody else is indistinguishable from one that does not exist at
     * all, and answers with the same `false` either way. A caller wiring
     * this into a controller should turn `false` into a 404, never a 403,
     * for the same reason `DeviceTokens::revoke()`'s docblock gives.
     *
     * @param User $user
     * @param int $deviceId
     * @return bool True when a row belonging to `$user` was deleted.
     */
    public function forget(User $user, int $deviceId): bool
    {
        return PushDevice::where('user_id', $user->id)
            ->where('id', $deviceId)
            ->delete() > 0;
    }

    /**
     * Deregister every device registered under one Sanctum token.
     *
     * ⚠️ WHAT MAKES TOKEN REVOCATION ACTUALLY REVOKE PUSH, RATHER THAN JUST
     * API ACCESS. Called from {@see DeviceTokens::revoke()} so that revoking
     * a device token in the UI also stops that device receiving pushes — a
     * lost phone that keeps a live push channel after being "revoked" is not
     * revoked at all. Scoped by `token_id` alone: the caller already proved
     * ownership of the token before calling this, the same way `revoke()`
     * proves ownership before deleting the token row.
     *
     * ⚠️ THE DATABASE ALSO DOES THIS NOW, AND THIS CALL IS KEPT ANYWAY.
     * `push_devices.token_id` carries a cascading foreign key, so deleting a
     * token deletes its devices whatever path the delete came from — this
     * method can no longer be the only thing standing between a revoked token
     * and a live push channel. It stays because the guarantee should be
     * legible at the call site as well as in the schema, and because it
     * reports a count the caller can log. Expect it to return 0 once the
     * cascade has already run.
     *
     * @param int $tokenId
     * @return int How many device rows were deleted.
     */
    public function forgetForToken(int $tokenId): int
    {
        return PushDevice::where('token_id', $tokenId)->delete();
    }

    /**
     * Deregister every device this person holds, across every token.
     *
     * Called from {@see DeviceTokens::revokeAll()} for the same reason as
     * {@see forgetForToken()} — "revoke all my devices" must also mean "stop
     * pushing to all my devices".
     *
     * @param User $user
     * @return int How many device rows were deleted.
     */
    public function forgetAllFor(User $user): int
    {
        return PushDevice::where('user_id', $user->id)->delete();
    }
}
