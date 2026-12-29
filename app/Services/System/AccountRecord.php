<?php

namespace App\Services\System;

use App\Services\AccountDeletion;
use App\Support\Tenancy\Reporting;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One account, whole — for System › Users.
 *
 * ⚠️ THE LIST ANSWERED "WHO HAS AN ACCOUNT"; THIS ANSWERS "WHAT IS WRONG WITH
 * THIS ONE". The three tickets a superadmin actually gets — I cannot sign in,
 * my data is gone, I am in the wrong workspace — were each a shell on the
 * production database, because the facts that settle them are spread over
 * nine tables and no screen joined them: which workspaces they are in and
 * with what role, what they can sign in WITH, what an erasure would take, and
 * what would refuse it.
 *
 * ⚠️ EVERY READ IS OVER `pgsql_reporting`, WHICH CANNOT WRITE. The reader is a
 * member of none of these workspaces, so the application connection would
 * describe the superadmin's OWN memberships and call it this person's account
 * — an answer that is not empty, merely wrong, which is the worst shape a bug
 * on a support screen can take.
 *
 * ⚠️ AND IT SHOWS WHAT SOMEBODY CAN SIGN IN WITH, NEVER THE MATERIAL. Whether
 * a password is set, how many passkeys, whether TOTP is confirmed, how many
 * recovery codes are left: the hash, the credential source, the TOTP secret
 * and the code hashes are not read at all. A support screen that renders a
 * credential is one screenshot away from being the incident.
 *
 * @package App\Services\System
 */
final class AccountRecord
{
    use CapsItsLists;

    /** Rows drawn at most in any one of the lists below. */
    private const LIMIT = 25;

    public function __construct(
        private readonly AccountDeletion $accounts,
        private readonly AccountFootprint $footprint,
    ) {
    }

    /**
     * The people whose email, name or username contains a term, or whose id it
     * is. Over `users as u`; an empty term changes nothing.
     *
     * ⚠️ THE WILDCARDS ARE ESCAPED. A term of "%" is otherwise every account and
     * "_" is every two-letter name — the same guard the workspace picker states.
     */
    public static function whereMatches(Builder $query, string $search): Builder
    {
        if ($search === '') {
            return $query;
        }

        $term = '%' . addcslashes($search, '%_\\') . '%';

        return $query->where(function ($match) use ($term, $search): void {
            $match->where('u.email', 'ilike', $term)
                ->orWhere('u.full_name', 'ilike', $term)
                ->orWhere('u.name', 'ilike', $term)
                ->orWhere('u.username', 'ilike', $term);

            if (ctype_digit($search)) {
                $match->orWhere('u.id', (int) $search);
            }
        });
    }

    /**
     * Everything the page draws, or null if there is no such account.
     *
     * @param int $userId
     * @return array<string, mixed>|null
     */
    public function find(int $userId): ?array
    {
        if ($userId <= 0) {
            return null;
        }

        $person = DB::connection(Reporting::CONNECTION)
            ->table('users')
            ->where('id', $userId)
            ->first([
                'id', 'name', 'full_name', 'username', 'email', 'is_active', 'is_superadmin',
                'created_at', 'last_login_at', 'timezone', 'language_preference',
                'email_verified_at',
            ]);

        if ($person === null) {
            return null;
        }

        $workspaces = $this->workspaces($userId);
        $teams = $this->teams($userId);
        $signin = $this->signin($userId);

        return [
            'id' => (int) $person->id,
            'name' => (string) ($person->full_name ?: $person->name),
            'username' => $person->username === null ? null : (string) $person->username,
            'email' => (string) $person->email,
            'verified' => $person->email_verified_at !== null,
            'active' => (bool) $person->is_active,
            'superadmin' => (bool) $person->is_superadmin,
            'created' => $person->created_at,
            'last_login' => $person->last_login_at,
            'timezone' => $person->timezone === null ? null : (string) $person->timezone,
            'locale' => $person->language_preference === null ? null : (string) $person->language_preference,
            'workspaces' => $workspaces[0],
            'teams' => $teams[0],
            'signin' => $signin,
            // ⚠️ WHICH LISTS WERE CUT SHORT. See CapsItsLists: a page consulted
            // before an erasure must not quietly show twenty-five of thirty.
            'capped' => [
                'workspaces' => $workspaces[1],
                'teams' => $teams[1],
                'identities' => $signin['identities_capped'],
                'passkeys' => $signin['passkeys_capped'],
                'devices' => $signin['devices_capped'],
            ],
            'invitations' => $this->invitations($userId),
            // ⚠️ WITHOUT `users.id`, WHICH IS THE ACCOUNT ITSELF AND NOT THEIR
            // WORK. `AccountDeletion::provenColumns()` merges it in so the
            // erasure PROVES the person's own row went, which is right there
            // and noise here: it made "what deleting them would do" always
            // lead with `users.id: 1` and made the empty state — "nothing of
            // theirs is anywhere" — unreachable, so the page could never say
            // the one thing that settles a deletion at a glance.
            'goes' => array_diff_key($this->footprint->goes($userId), ['users.id' => true]),
            'stays' => $this->footprint->stays($userId),
            // ⚠️ THE SAME REFUSAL /system/users ASKS BEFORE IT ERASES, and
            // asked here so the page can say WHY the button will say no before
            // anybody presses it. A refusal a screen only discovers on the
            // press is a refusal somebody typed an address to reach.
            'last_admin_of' => $this->accounts->blockers($userId),
        ];
    }

    /**
     * Every workspace they belong to — SUSPENDED MEMBERSHIPS INCLUDED.
     *
     * ⚠️ THE SUSPENDED ONES ARE THE POINT. `TenantContext::membershipsFor()`
     * drops them, correctly, because that list is what every policy in the
     * database reads; this list is a support screen, and "why can they not see
     * the board they are talking about" is answered by exactly the row that
     * question omits.
     *
     * @param int $userId
     * @return array{0: array<int, array<string, mixed>>, 1: bool}
     */
    private function workspaces(int $userId): array
    {
        $rows = DB::connection(Reporting::CONNECTION)
            ->table('tenant_users as tu')
            ->join('tenants as t', 't.id', '=', 'tu.tenant_id')
            ->where('tu.user_id', $userId)
            ->orderBy('t.name')
            ->limit(self::LIMIT + 1)
            ->get([
                't.id', 't.name', 't.plan', 't.delete_after', 't.personal_for_user_id',
                'tu.role', 'tu.suspended_at', 'tu.created_at as joined_at',
            ]);

        return $this->capAt(self::LIMIT, $rows, static fn (object $row): array => [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'plan' => (string) $row->plan,
            'role' => (string) $row->role,
            'personal' => $row->personal_for_user_id !== null,
            'suspended_at' => $row->suspended_at,
            'delete_after' => $row->delete_after,
            'joined_at' => $row->joined_at,
        ]);
    }

    /**
     * The teams they are on, across every workspace — which is what a seat is.
     *
     * @param int $userId
     * @return array{0: array<int, array<string, mixed>>, 1: bool}
     */
    private function teams(int $userId): array
    {
        $rows = DB::connection(Reporting::CONNECTION)
            ->table('team_members as tm')
            ->join('teams as te', 'te.id', '=', 'tm.team_id')
            ->join('tenants as t', 't.id', '=', 'te.tenant_id')
            ->where('tm.user_id', $userId)
            ->orderBy('t.name')
            ->orderBy('te.name')
            ->limit(self::LIMIT + 1)
            ->get(['te.id', 'te.name', 'te.archived_at', 't.name as workspace', 'tm.role']);

        return $this->capAt(self::LIMIT, $rows, static fn (object $row): array => [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'workspace' => (string) $row->workspace,
            'role' => (string) $row->role,
            'archived' => $row->archived_at !== null,
        ]);
    }

    /**
     * What they can get in with.
     *
     * @param int $userId
     * @return array<string, mixed>
     */
    private function signin(int $userId): array
    {
        $reporting = DB::connection(Reporting::CONNECTION);

        $factors = $reporting->table('two_factor_settings')->where('user_id', $userId)
            ->first(['totp_confirmed_at', 'email_enabled', 'recovery_codes']);

        $codes = 0;
        if ($factors !== null && $factors->recovery_codes !== null) {
            $decoded = json_decode((string) $factors->recovery_codes, true);
            $codes = is_array($decoded) ? count($decoded) : 0;
        }

        $identities = $this->capAt(
            self::LIMIT,
            $reporting->table('identities')->where('user_id', $userId)
                ->orderBy('provider')->limit(self::LIMIT + 1)
                ->get(['provider', 'email', 'display_name', 'created_at']),
            static fn (object $row): array => [
                'provider' => (string) $row->provider,
                'email' => $row->email === null ? null : (string) $row->email,
                'name' => $row->display_name === null ? null : (string) $row->display_name,
                'created' => $row->created_at,
            ]
        );

        // ⚠️ `nulls last`, BECAUSE `last_used_at` IS NULLABLE. AGENTS.md's
        // schema rule states it: Postgres sorts NULL last ASCENDING, so first
        // descending — a passkey registered and never used would sort above the
        // one the person actually signs in with, and an account holding more
        // than the cap would show only the unused ones.
        $passkeys = $this->capAt(
            self::LIMIT,
            $reporting->table('passkeys')->where('user_id', $userId)
                ->orderByRaw('last_used_at desc nulls last')->limit(self::LIMIT + 1)
                ->get(['name', 'last_used_at', 'created_at']),
            static fn (object $row): array => [
                'name' => (string) $row->name,
                'last_used' => $row->last_used_at,
                'created' => $row->created_at,
            ]
        );

        $devices = $this->capAt(
            self::LIMIT,
            $reporting->table('known_devices')->where('user_id', $userId)
                ->orderByDesc('last_seen_at')->limit(self::LIMIT + 1)
                ->get(['browser', 'platform', 'ip_address', 'last_seen_at', 'trusted_until']),
            static fn (object $row): array => [
                'browser' => $row->browser === null ? null : (string) $row->browser,
                'platform' => $row->platform === null ? null : (string) $row->platform,
                'ip' => $row->ip_address === null ? null : (string) $row->ip_address,
                'last_seen' => $row->last_seen_at,
                'trusted_until' => $row->trusted_until,
            ]
        );

        return [
            // ⚠️ `password_hash`, NOT `password`. Both columns exist and only
            // the first is read — AGENTS.md states it, and a screen answering
            // "yes, they have a password" from the wrong one would send
            // somebody looking for a password reset that is not the problem.
            'password' => $reporting->table('users')->where('id', $userId)
                ->whereNotNull('password_hash')->exists(),
            'identities' => $identities[0],
            'identities_capped' => $identities[1],
            'passkeys' => $passkeys[0],
            'passkeys_capped' => $passkeys[1],
            'totp' => $factors !== null && $factors->totp_confirmed_at !== null,
            'email_codes' => $factors !== null && (bool) $factors->email_enabled,
            'recovery_codes' => $codes,
            'devices' => $devices[0],
            'devices_capped' => $devices[1],
            // ⚠️ COUNTED, NOT LISTED. A session row carries a serialised
            // payload; nothing on a support screen needs it, and a page that
            // renders one is a page that can leak whatever the framework
            // happened to put there.
            //
            // ⚠️ NULL, NOT ZERO, OFF THE DATABASE DRIVER. `SESSION_DRIVER=redis`
            // keys a session by its own id with no per-user index at all — see
            // dev-docs/2026-09-07-pijuapp-database-capacity.md §5 — so the count
            // is genuinely unavailable rather than merely unread, and building
            // an index for it is exactly the kind of extra write this move was
            // meant to avoid. A support screen answering "0" here would tell a
            // signed-in person they have no sessions.
            'sessions' => (config('session.driver') === 'database' && Schema::hasTable('sessions'))
                ? (int) $reporting->table('sessions')->where('user_id', $userId)->count()
                : null,
        ];
    }

    /**
     * Invitations they minted, and what became of them.
     *
     * @param int $userId
     * @return array{minted: int, accepted: int, unspent: int}
     */
    private function invitations(int $userId): array
    {
        $reporting = DB::connection(Reporting::CONNECTION);

        $minted = (int) $reporting->table('invitations')->where('created_by', $userId)->count();
        $accepted = (int) $reporting->table('invitations')
            ->where('created_by', $userId)->whereNotNull('accepted_at')->count();

        return [
            'minted' => $minted,
            'accepted' => $accepted,
            // ⚠️ UNSPENT AND UNEXPIRED, which is the only one that is a live
            // fact: a link somebody could still use to join a workspace.
            'unspent' => (int) $reporting->table('invitations')
                ->where('created_by', $userId)
                ->whereNull('accepted_at')
                ->where('expires_at', '>', now())
                ->count(),
        ];
    }
}
