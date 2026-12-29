<?php

namespace App\Services\Api;

use App\Models\User;
use App\Services\SystemAudit;
use App\Support\Demo;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\NewAccessToken;

/**
 * Mints, lists and revokes the phone's own tokens — the counterpart to
 * `TaskCommand`'s batch, which is what a minted token is actually FOR.
 *
 * ⚠️ THIS EXISTS BECAUSE `$user->createToken('name')` IS THE WHOLE ACCOUNT,
 * FOR EVER, INVISIBLY. Sanctum's own default abilities are `['*']` — every
 * ability, on every current and future route — and a token minted that way
 * never appears anywhere a person can see it or take it back. A phone that
 * only ever needs the sync feed and the command endpoint has no business
 * holding a key to the rest of the application, and a lost phone has no
 * business being a standing, unrevokable account takeover. Every method here
 * is in service of narrowing that: {@see mint()} refuses anything wider than
 * {@see ABILITIES}, {@see forUser()} makes a token's existence visible, and
 * {@see revoke()}/{@see revokeAll()} make it undoable.
 *
 * ⚠️ NOT A LOGIN ENDPOINT. Every method here assumes an already
 * session-authenticated caller acting on their OWN account — see
 * {@see \App\Http\Controllers\DeviceTokenController} for why an
 * email/password mint endpoint is deliberately not built alongside this.
 *
 * @package App\Services\Api
 */
final class DeviceTokens
{
    /** The sync feed — `GET /api/v1/tasks/sync`. */
    public const READ = 'tasks:read';

    /** The command endpoint — `POST /api/v1/tasks/commands`. */
    public const WRITE = 'tasks:write';

    /**
     * An AI agent's token — `POST /api/mcp` and nothing else.
     *
     * ⚠️ NOT IN {@see ABILITIES}, and never alongside them: an agent token
     * holds `[MCP]` alone, so it reaches no `ability:tasks:*` route (the
     * `/api/v1` writes include deletes an agent must not have) and a device
     * token cannot reach `/api/mcp`. The phone's sign-in validates against
     * `ABILITIES`, so it cannot mint one.
     */
    public const MCP = 'mcp';

    /**
     * Read-only system tools for a superadmin — `dev-docs/2026-10-03-mcp-system-tools.md`.
     *
     * ⚠️ ONLY EVER `[MCP, MCP_ADMIN]`, minted by a superadmin's explicit choice
     * and expiring {@see MCP_ADMIN_DAYS} days later whatever the caller asks.
     * Not in {@see ABILITIES}, so a phone's sign-in cannot ask for it, and
     * OAuth passes the literal `[MCP]`.
     */
    public const MCP_ADMIN = 'mcp:admin';

    /**
     * The people tools — `share_space` and `invite_to_workspace`, `dev-docs/2026-10-03-mcp-organise-tools.md` O13.
     *
     * ⚠️ ONLY EVER `[MCP, MCP_PEOPLE]`, minted by the person's explicit opt-in
     * (default OFF) and never beside `MCP_ADMIN` or a device ability. Not in
     * {@see ABILITIES}, so a phone's sign-in cannot ask for it.
     */
    public const MCP_PEOPLE = 'mcp:people';

    /** An admin token's fixed lifetime. */
    public const MCP_ADMIN_DAYS = 30;

    /**
     * Every ability a device token may be minted with.
     *
     * ⚠️ NEVER `['*']`. Sanctum's own wildcard is exactly the standing,
     * unbounded grant this class exists to stop a phone from holding — see
     * the class docblock. `mint()` refuses anything outside this list rather
     * than accepting a caller-supplied ability string verbatim, so the
     * wildcard can only reach a token by a future author adding it here on
     * purpose, in a diff that says so.
     *
     * @var array<int, string>
     */
    public const ABILITIES = [self::READ, self::WRITE];

    /**
     * The abilities a request asking for these should actually be given.
     *
     * ⚠️ WRITE IMPLIES READ, and that rule was written out in three places: the
     * settings form's controller, the API's sign-in request, and the sentence
     * in both their comments saying the other one says the same. A token
     * holding `tasks:write` alone could post a batch and could not sync — it
     * would be unable to see the board it was writing to — which is not what
     * "can change my tasks" says on any of the screens that offer it.
     *
     * ⚠️ AND IT BELONGS HERE, beside `ABILITIES` and the `mint()` that
     * validates against it. Add a third ability and one door would have handed
     * it out while the other silently dropped it, so a phone paired from the
     * browser and a phone paired by password would hold different powers under
     * the same on-screen label — a difference that only shows up at whichever
     * call site needed the ability that never made it in.
     *
     * @param array<int, string> $asked
     * @return array<int, string>
     */
    public static function implied(array $asked): array
    {
        return in_array(self::WRITE, $asked, true)
            ? [self::READ, self::WRITE]
            : [self::READ];
    }

    /**
     * The label a token's row shows in the paired-apps list.
     *
     * @param array<int, string> $abilities
     */
    public static function describe(array $abilities): string
    {
        return match (self::kind($abilities)) {
            'agent_admin' => __('security.paired_agent_admin'),
            'agent_people' => __('security.paired_agent_people'),
            'agent' => __('security.paired_agent'),
            'write' => __('security.paired_can_write'),
            default => __('security.paired_read_only'),
        };
    }

    /**
     * What a token is: `read`, `write`, `agent`, `agent_people` or `agent_admin`.
     *
     * @param array<int, string> $abilities
     */
    public static function kind(array $abilities): string
    {
        return match (true) {
            in_array(self::MCP_ADMIN, $abilities, true) => 'agent_admin',
            in_array(self::MCP_PEOPLE, $abilities, true) => 'agent_people',
            in_array(self::MCP, $abilities, true) => 'agent',
            in_array(self::WRITE, $abilities, true) => 'write',
            default => 'read',
        };
    }

    /**
     * Most live (non-expired) tokens one person may hold at once.
     *
     * ⚠️ NOT ARBITRARY. Without a ceiling, a client that retries a failed
     * mint in a loop — or a person re-pairing the same phone over and over
     * without ever revoking the last attempt — fills the table one row at a
     * time with nothing to stop it. {@see mint()} counts only tokens that
     * have not expired, so an old token ageing out on its own makes room
     * again without anybody having to revoke it by hand.
     */
    public const LIMIT = 20;

    /**
     * @param PushDevices $pushDevices {@see revoke()} and {@see revokeAll()}
     *        purge the push registrations riding on the token(s) being
     *        revoked — see their docblocks for why that is the whole point
     *        of this dependency existing.
     */
    public function __construct(private readonly PushDevices $pushDevices)
    {
    }

    /**
     * Mint a device token, narrowed to exactly the abilities asked for.
     *
     * ⚠️ AN UNKNOWN ABILITY IS REFUSED, NOT IGNORED. Sanctum matches
     * abilities by exact string — `PersonalAccessToken::can()` is a plain
     * `in_array()` — so an ability nobody grants simply never matches
     * anything. Silently dropping a typo'd ability (or silently keeping only
     * the ones this class recognises) would mint a token that is quietly
     * WEAKER than whoever asked for it intended, and the failure shows up
     * later, at whatever call site needed the ability that never made it in
     * — far from the mistake that caused it. Refusing the whole mint instead
     * makes the mistake visible exactly once, at the moment it was made.
     *
     * ⚠️ AN EMPTY ABILITY LIST IS REFUSED FOR THE SAME REASON. A token that
     * can do nothing is never what anybody meant to create — it is either a
     * caller that forgot to say what the device needs, or a caller that
     * meant `['*']` and left it out by omission, and neither should mint
     * silently.
     *
     * @param User $user
     * @param string $name A label the person chooses, so `forUser()` reads
     *        as a device list rather than a list of opaque ids.
     * @param array<int, string> $abilities Must be non-empty and a subset of
     *        {@see ABILITIES} — or exactly `[MCP]`, `[MCP, MCP_ADMIN]` or `[MCP, MCP_PEOPLE]`.
     * @param CarbonInterface|null $expiresAt Optional. See the class-level
     *        trade-off note on `revoke()`.
     * @return NewAccessToken Carries the plaintext token — see
     *         {@see forUser()} for why this is the only place it ever exists.
     * @throws CommandFailed 422 when `$abilities` is empty, names something
     *         outside {@see ABILITIES}, or the caller already holds
     *         {@see LIMIT} live tokens.
     */
    public function mint(User $user, string $name, array $abilities, ?CarbonInterface $expiresAt = null): NewAccessToken
    {
        // ⚠️ THE BACKSTOP FOR EVERY TOKEN PATH: the shared demo works in the browser only.
        if (Demo::is($user)) {
            throw new CommandFailed(403, 'demo_refused', Demo::refusal());
        }

        if ($abilities === []) {
            throw new CommandFailed(422, 'device_needs_an_ability', __('api.device_needs_an_ability'));
        }

        $unknown = array_values(array_diff($abilities, self::ABILITIES, [self::MCP, self::MCP_ADMIN, self::MCP_PEOPLE]));
        if ($unknown !== []) {
            throw new CommandFailed(422, 'device_unknown_ability', __('api.device_unknown_ability', [
                'ability' => implode(', ', $unknown),
            ]));
        }

        // ⚠️ AN AGENT TOKEN IS EXACTLY `[MCP]`, `[MCP, MCP_ADMIN]` OR `[MCP, MCP_PEOPLE]`, compared as
        // a sorted list with no repeats (`[mcp, mcp]` is refused, not stored). Mixed with a device ability it would be a phone
        // key that also opens the agent door, or an agent key holding the sync
        // feed's and the command endpoint's reach; `MCP_ADMIN` alone would pass
        // `ability:mcp` on nothing.
        $set = array_values($abilities);
        sort($set);
        $admin = in_array(self::MCP_ADMIN, $set, true);

        // `MCP_PEOPLE` is one of the three sets and never mixes with `MCP_ADMIN`.
        if (
            (in_array(self::MCP, $set, true) || $admin || in_array(self::MCP_PEOPLE, $set, true))
            && $set !== [self::MCP]
            && $set !== [self::MCP, self::MCP_ADMIN]
            && $set !== [self::MCP, self::MCP_PEOPLE]
        ) {
            throw new CommandFailed(422, 'device_unknown_ability', __('api.device_unknown_ability', [
                'ability' => implode(', ', $abilities),
            ]));
        }

        if ($admin) {
            if (!$user->is_superadmin) {
                throw new CommandFailed(422, 'device_admin_needs_superadmin', __('api.device_admin_needs_superadmin'));
            }

            // ⚠️ THE CALLER'S EXPIRY IS IGNORED: null, longer and shorter alike.
            $abilities = $set;
            $expiresAt = Carbon::now()->addDays(self::MCP_ADMIN_DAYS);
        }

        if (!$this->hasRoom($user)) {
            throw new CommandFailed(422, 'device_limit_reached', __('api.device_limit_reached'));
        }

        // ⚠️ A SYSTEM CREDENTIAL LEAVES A ROW THE OWNER CANNOT REVOKE AWAY: granting
        // a cross-tenant read is a superadmin act (AGENTS.md), recorded with the
        // token's id and expiry and nothing secret, in the same transaction.
        return DB::transaction(function () use ($user, $name, $abilities, $expiresAt, $admin): NewAccessToken {
            $new = $user->createToken($name, $abilities, $expiresAt);

            if ($admin) {
                app(SystemAudit::class)->user(SystemAudit::TOKEN_ADMIN_MINTED, (int) $user->id, (string) $user->email, [
                    'token_id' => (int) $new->accessToken->getKey(),
                    'expires_at' => $new->accessToken->expires_at?->toIso8601String(),
                ]);
            }

            return $new;
        });
    }

    /**
     * This person's own devices — never the token itself.
     *
     * ⚠️ THE STORED VALUE IS A HASH, NOT THE TOKEN. `personal_access_tokens.token`
     * holds `hash('sha256', $plainTextToken)` — see
     * {@see \Laravel\Sanctum\HasApiTokens::createToken()} — so there is
     * nothing to show again here even if this method wanted to: the
     * plaintext exists for exactly one response, {@see mint()}'s return
     * value, and never again after that.
     *
     * @param User $user
     * @return array<int, array<string, mixed>> Newest first, each carrying
     *         id, name, abilities, last_used_at, expires_at, created_at.
     */
    public function forUser(User $user): array
    {
        return $user->tokens()
            ->orderByDesc('created_at')
            ->get()
            ->map(static fn ($token): array => [
                'id' => (int) $token->id,
                'name' => (string) $token->name,
                'abilities' => $token->abilities,
                'last_used_at' => $token->last_used_at,
                'expires_at' => $token->expires_at,
                'created_at' => $token->created_at,
            ])
            ->all();
    }

    /**
     * Revoke one of this person's own devices.
     *
     * ⚠️ SCOPED BY THE OWNER, NOT JUST THE ID. Deleting by id alone would let
     * one person revoke another's device by guessing an integer — the query
     * below matches `tokenable_id`/`tokenable_type` (via the `tokens()`
     * relation) as well as the id, so a token belonging to somebody else is
     * indistinguishable from one that does not exist at all.
     *
     * ⚠️ RETURNS false RATHER THAN THROWING, ON PURPOSE. The controller
     * answers a false with 404, never 403 — the same rule
     * {@see \App\Http\Controllers\Concerns\ResolvesTaskAccess} states for a
     * space nobody can see: a distinct "that's not yours" response would
     * confirm the id belongs to *somebody*, which is exactly the fact a
     * revoke-by-guessed-id attack is fishing for.
     *
     * ⚠️ ALSO PURGES THE PUSH DEVICES REGISTERED UNDER THIS TOKEN, AND ONLY
     * AFTER THE OWNER-SCOPED DELETE ABOVE ACTUALLY DELETED A ROW. Revocation
     * that leaves a live push channel behind is not revocation — a lost or
     * stolen phone would keep receiving task titles on its lock screen after
     * the owner revoked it in the UI and was told it is gone. Ordering the
     * purge behind a confirmed `$deleted` is what keeps this call as
     * owner-scoped as the token delete itself: `forgetForToken()` never runs
     * for a `$tokenId` that did not just prove itself to be `$user`'s own, so
     * a guessed id cannot be used to wipe a stranger's push devices any more
     * than it can revoke their token.
     *
     * @param User $user
     * @param int $tokenId
     * @return bool True when a row belonging to `$user` was deleted.
     */
    public function revoke(User $user, int $tokenId): bool
    {
        $deleted = $user->tokens()->where('id', $tokenId)->delete() > 0;

        if ($deleted) {
            $this->pushDevices->forgetForToken($tokenId);
        }

        return $deleted;
    }

    /**
     * Revoke every device this person holds.
     *
     * ⚠️ REVOCATION IS THE WHOLE SAFETY STORY FOR AN EXPIRY-LESS TOKEN. See
     * `mint()`'s `$expiresAt` — a device token that never expires is a
     * standing credential, and that is only an acceptable trade-off because
     * this method (and `revoke()` above) actually work. "Lost my phone" has
     * to end here, not in a future expiry the person cannot make arrive
     * sooner.
     *
     * ⚠️ ALSO PURGES EVERY PUSH DEVICE THIS PERSON HOLDS, ACROSS EVERY TOKEN
     * — the same reasoning as `revoke()`'s own purge, above, extended to
     * "lost my phone AND I don't remember which token it was using". Scoped
     * by `$user` directly through {@see PushDevices::forgetAllFor()} rather
     * than by collecting the token ids just deleted, so it is exactly as
     * owner-scoped as `$user->tokens()->delete()` is.
     *
     * @param User $user
     * @return int How many tokens were deleted.
     */
    public function revokeAll(User $user): int
    {
        $count = $user->tokens()->delete();

        $this->pushDevices->forgetAllFor($user);

        return $count;
    }

    /**
     * Revoke every device EXCEPT the one asking.
     *
     * ⚠️ THIS IS WHAT A PASSWORD CHANGE DOES, and it is the API's half of a
     * rule the web already applies: changing a password is what somebody does
     * when they think another person has it, so every session goes and every
     * trusted browser stops being trusted. A paired phone is exactly that class
     * of credential — longer-lived than a session and answerable to nobody — so
     * it goes too, or the one thing the reader was trying to undo survives.
     *
     * ⚠️ AND THE CALLER'S OWN TOKEN SURVIVES, deliberately. Signing somebody
     * out of the handset they are holding, as a reward for changing their
     * password on it, is the interaction nobody would use twice — the web keeps
     * the current session for exactly this reason and re-issues it.
     *
     * ⚠️ THE PUSH ROWS GO WITH THEM, ONE TOKEN AT A TIME rather than through
     * `forgetAllFor()`. That method is scoped to the PERSON, so it would take
     * the calling device's push registration with it and leave a phone that is
     * still paired and silently no longer rings.
     *
     * ⚠️ AND `0` MEANS "KEEP NONE", WHICH IS THE RIGHT ANSWER TO THE ONE CASE
     * THAT PRODUCES IT. A caller authenticated by a SESSION rather than a
     * bearer token — possible on a stateful domain — has no
     * `currentAccessToken()` id to keep, and a password change made from a
     * browser should certainly not leave every paired handset signed in.
     *
     * @param User $user
     * @param int $keepTokenId The token this request authenticated with, or 0
     *        when the caller holds none.
     * @return int How many tokens were deleted.
     */
    public function revokeOthers(User $user, int $keepTokenId): int
    {
        $doomed = $user->tokens()->where('id', '!=', $keepTokenId)->pluck('id');

        foreach ($doomed as $id) {
            $this->pushDevices->forgetForToken((int) $id);
        }

        return $user->tokens()->where('id', '!=', $keepTokenId)->delete();
    }

    /**
     * Whether one more token fits under {@see LIMIT}. Expired rows do not count.
     */
    public function hasRoom(User $user): bool
    {
        return $this->liveCount($user) < self::LIMIT;
    }

    /**
     * How many of this person's tokens have not expired.
     *
     * ⚠️ ONLY UNEXPIRED TOKENS COUNT TOWARD `LIMIT`. A token that has already
     * expired cannot be used and costs nothing to leave in the table for
     * `forUser()`'s history — counting it against the ceiling would make an
     * old, dead pairing block a new one until somebody remembered to tidy up
     * rows that are already harmless.
     *
     * @param User $user
     * @return int
     */
    private function liveCount(User $user): int
    {
        return $user->tokens()
            ->where(function ($query): void {
                $query->whereNull('expires_at')
                    ->orWhere('expires_at', '>', Carbon::now());
            })
            ->count();
    }
}
