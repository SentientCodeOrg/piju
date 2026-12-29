<?php

namespace App\Services;

use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Facades\DB;

/**
 * Who is in a workspace, and what removing them has to take with them.
 *
 * The tenancy tables have carried `tenant_users` since the first migration and
 * nothing has ever LISTED it: a workspace could be joined through an
 * invitation and left only by a shell. So an admin could not see who was in the
 * workspace they pay for, could not correct a role granted by a link minted
 * weeks ago, and could not take anybody out of it.
 *
 * ⚠️ THE TENANT IS NAMED IN EVERY QUERY, never left to the policy — the rule
 * {@see \App\Support\Tenancy\Workspaces} states at length. The SELECT policy
 * on `tenant_users` is `tenant_id = ANY (app.tenant_ids)`, the reader's WHOLE
 * membership list, so an unfiltered read here would answer "who is in this
 * workspace" with the union of every workspace the admin belongs to —
 * and a roster showing the other company's people is the exact failure
 * {@see \App\Support\Directory} was bitten by.
 *
 * ⚠️ REMOVING SOMEBODY IS FOUR DELETES, NOT ONE, and the other three are the
 * ones that would be forgotten. `tenant_users` is what row-level security
 * reads, so dropping that row alone does make the workspace unreadable to
 * them today — which is precisely why the leftovers are silent. `team_members`
 * is what a SEAT is counted off, so a roster row left behind bills the
 * workspace for somebody who is not in it; `space_members` is direct board
 * access, which would be handed straight back the day they are invited again;
 * and an `invitations` row nobody has taken yet is a STANDING GRANT OF
 * MEMBERSHIP they minted while they were an admin here. None of the three
 * shows up as a refusal in the meantime.
 *
 * ⚠️ THAT FOURTH ONE IS THE ONE THAT LETS SOMEBODY BACK IN. The other two are
 * leaks of billing and of reach; a live link is a way for a person who has just
 * been taken out of a company to keep admitting people to it — with the role
 * the link carries, which may be `admin`. The one route that mints asks
 * {@see \App\Http\Controllers\Concerns\ManagesWorkspace::assertAdminOf()}
 * and revoking asks {@see \App\Services\Invitations::isAdminOf()} — the same
 * question of `tenant_users` either way — so the authority is checked at
 * minting time and never again: the token is the whole of the link's security,
 * and it outlives the membership that justified it.
 *
 * ⚠️ AND THREE VERBS END THAT AUTHORITY, NOT ONE. Removing somebody is the
 * obvious one; suspending them and demoting them to `member` take away exactly
 * the same right to mint, and left exactly the same links live. One helper —
 * {@see withdrawLinksOf()} — is called by all three, because a fourth verb
 * added tomorrow is written by somebody who will find that name and not this
 * paragraph.
 */
final class WorkspaceRoster
{
    /**
     * Everybody in one workspace, in name order.
     *
     * ⚠️ SEATS ARE ANSWERED IN ONE QUERY, not per row. {@see \App\Support\Tenancy\PlanUsage::holdsSeat()}
     * asks about one person, which is right where one person is being added and
     * wrong for a table — a twenty-person workspace would be twenty round
     * trips to draw a column.
     *
     * ⚠️ AND BOTH SIDES ARE CAST. Postgres hands `bigint` back as a STRING
     * through PDO, so an `in_array($id, $seated, true)` against uncast ids
     * matches nothing and reports the whole roster as free — the trap
     * {@see TenantRole::adminTenantIds()} records for the same reason.
     *
     * @param int $tenantId
     * @return array<int, array{id: int, name: string, email: string, username: string|null, role: string, admin: bool, lastAdmin: bool, suspended: bool, seat: bool}>
     */
    public function of(int $tenantId): array
    {
        if ($tenantId === 0) {
            return [];
        }

        $seated = DB::table('team_members')
            ->where('tenant_id', $tenantId)
            ->distinct()
            ->pluck('user_id')
            ->map('intval')
            ->all();

        // ⚠️ THE SAME QUESTION {@see isLastAdmin()} ANSWERS, asked once for the
        // whole table rather than once per row. The screen has to know it: a
        // control that is drawn, pressed and then refused teaches somebody that
        // the product is broken, and this particular refusal is the one they
        // will hit while trying to hand the workspace over.
        //
        // ⚠️ AND IT COUNTS ONLY ADMINS WHO ARE NOT SUSPENDED, because a
        // suspended admin cannot reach a single screen of this workspace —
        // so they are not somebody the last working admin can hand it to.
        $workingAdmins = DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('role', TenantRole::ADMIN)
            ->whereNull('suspended_at')
            ->pluck('user_id')
            ->map('intval')
            ->all();

        return DB::table('tenant_users as tu')
            ->join('users as u', 'u.id', '=', 'tu.user_id')
            ->where('tu.tenant_id', $tenantId)
            ->orderBy('u.name')
            ->orderBy('u.id')
            ->get(['tu.user_id', 'tu.role', 'tu.suspended_at', 'u.name', 'u.email', 'u.username'])
            ->map(static fn (object $row): array => [
                'id' => (int) $row->user_id,
                'name' => (string) $row->name,
                'email' => (string) $row->email,
                'username' => $row->username === null ? null : (string) $row->username,
                'role' => (string) $row->role,
                'admin' => (string) $row->role === TenantRole::ADMIN,
                // Whether taking the admin role off this person would leave the
                // workspace with nobody who can change anything. The row
                // draws no role control, no suspend and no remove when it is
                // true, and says why instead.
                'lastAdmin' => (string) $row->role === TenantRole::ADMIN
                    && array_values(array_diff($workingAdmins, [(int) $row->user_id])) === [],
                // ⚠️ A SUSPENDED PERSON IS STILL ON THIS LIST, and that is the
                // point. `TenantContext::membershipsFor()` drops them from
                // `app.tenant_ids` so the database refuses them everything;
                // this read goes at `tenant_users` directly, so the admin who
                // suspended them can see them and lift it. A screen that hid
                // them would be a state with no way out.
                'suspended' => $row->suspended_at !== null,
                // ⚠️ AND THEY STILL HOLD THEIR SEAT. A seat is a person on at
                // least one team and suspension does not touch `team_members`
                // — which is what makes lifting one exact. Drawn per row
                // because an admin looking at a seat count that did not move
                // would otherwise think the suspension had not taken.
                'seat' => in_array((int) $row->user_id, $seated, true),
            ])
            ->all();
    }

    /**
     * Stop somebody acting in a workspace without taking anything away.
     *
     * ⚠️ IT WRITES ONE COLUMN AND TAKES ONE THING AWAY. Their role, their teams
     * and their board grants are all left exactly as they are, which is what
     * makes {@see unsuspend()} put them back precisely rather than
     * approximately — and an admin who suspends the wrong person has broken
     * nothing they cannot hand straight back.
     *
     * The refusal happens in the database, not here: `membershipsFor()` stops
     * listing this workspace for them, so `app.tenant_ids` no longer names
     * it and every policy answers nothing.
     *
     * ⚠️ EXCEPT THE LINKS THEY MINTED, WHICH THE DATABASE CANNOT REFUSE FOR US.
     * An invitation is taken by SOMEBODY ELSE, whose own `app.tenant_ids` is
     * what the accept path runs under, so a suspension stops the suspended
     * person reaching the workspace and does nothing whatever to the tokens
     * they handed out — a suspended admin would go on admitting people to a
     * company they cannot themselves open. {@see withdrawLinksOf()}.
     *
     * ⚠️ AND `unsuspend()` DOES NOT BRING THEM BACK. A link is a secret that has
     * already been sent to somebody; the only way to stop one is to delete the
     * row, and there is nothing to restore afterwards but the token, which this
     * table has never held. Minting a fresh one is one press on the People
     * page. That is the one asymmetry in a pair of verbs that are otherwise
     * exact opposites, and it is the honest one.
     *
     * @param int $tenantId
     * @param int $userId
     * @param int $byUserId
     * @return void
     */
    public function suspend(int $tenantId, int $userId, int $byUserId): void
    {
        TenantContext::actIn($tenantId);

        DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->update([
                'suspended_at' => now(),
                'suspended_by' => $byUserId,
                'updated_at' => now(),
            ]);

        $this->withdrawLinksOf($tenantId, $userId);

        TenantRole::forget();
    }

    /** Let them back in, exactly as they were. */
    public function unsuspend(int $tenantId, int $userId): void
    {
        TenantContext::actIn($tenantId);

        DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->update([
                'suspended_at' => null,
                'suspended_by' => null,
                'updated_at' => now(),
            ]);

        TenantRole::forget();
    }

    /** Whether this membership is currently suspended. */
    public function isSuspended(int $tenantId, int $userId): bool
    {
        return DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->whereNotNull('suspended_at')
            ->exists();
    }

    /**
     * Would this leave the workspace with nobody who runs it?
     *
     * ⚠️ THE RULE `piju:superadmin` ALREADY FOLLOWS, one scope down: the last
     * superadmin cannot be revoked. A workspace whose only admin is demoted
     * or removed has no way back — the settings tab, the teams tab and the
     * invitation form are all `tenant.admin`, so nobody left in it can mint a
     * link to let anybody in, and the remedy is a shell on the production
     * database. The refusal is cheap; the recovery is not.
     *
     * @param int $tenantId
     * @param int $userId Whoever is about to be demoted or removed.
     * @return bool False when they are not an admin, or when somebody else is.
     */
    public function isLastAdmin(int $tenantId, int $userId): bool
    {
        // ⚠️ ASKED OF `tenant_users` DIRECTLY RATHER THAN OF `TenantRole`,
        // which memoises per (tenant, user) and would answer for a person the
        // caller has just changed. It is also the read that has to see a
        // SUSPENDED admin as an admin — the subject here may be somebody whose
        // suspension is about to be lifted or who is about to be removed.
        $isAdmin = DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->where('role', TenantRole::ADMIN)
            ->exists();

        if (!$isAdmin) {
            return false;
        }

        // ⚠️ A SUSPENDED ADMIN IS NOT A SECOND ADMIN. They cannot reach any of
        // this workspace's screens — `membershipsFor()` drops the
        // membership, so `app.tenant_ids` does not name it and every policy
        // answers nothing — so counting them would let the working admin step
        // down and leave nobody who can lift the suspension. Whichever way that
        // is undone afterwards, it is a shell on the production database.
        return !DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('role', TenantRole::ADMIN)
            ->whereNull('suspended_at')
            ->where('user_id', '!=', $userId)
            ->exists();
    }

    /**
     * Move somebody between `admin` and `member`.
     *
     * The caller has checked that it may, and that this is not the last admin.
     *
     * ⚠️ A DEMOTION TAKES THE LINKS THEY MINTED WITH IT. `member` cannot mint
     * one — every route that does asks {@see \App\Services\Invitations::isAdminOf()}
     * — so leaving their live links standing would mean the demotion took away
     * the button and none of the invitations already sent, which is the half of
     * the authority that actually admits people. A promotion takes nothing
     * away, so it withdraws nothing.
     *
     * ⚠️ IT ASKS WHAT THE ROLE IS NOW, NOT WHAT IT WAS. Setting `member` on
     * somebody who is already one withdraws links they should not have had
     * anyway — minted while they were an admin, on an earlier pass of this same
     * method — and that is the right answer rather than a special case.
     *
     * @param int $tenantId
     * @param int $userId
     * @param string $role
     * @return void
     */
    public function setRole(int $tenantId, int $userId, string $role): void
    {
        if (!in_array($role, [TenantRole::ADMIN, TenantRole::MEMBER], true)) {
            throw new \InvalidArgumentException("Unknown tenant role {$role}");
        }

        // The row belongs to $tenantId, and an UPDATE lands in the ACTIVE
        // workspace: without this the WITH CHECK refuses every edit made
        // from a session sitting somewhere else. AGENTS.md's seam.
        TenantContext::actIn($tenantId);

        DB::table('tenant_users')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->update(['role' => $role, 'updated_at' => now()]);

        if ($role !== TenantRole::ADMIN) {
            $this->withdrawLinksOf($tenantId, $userId);
        }

        // ⚠️ THE MEMO IS THIS PROCESS'S, AND IT HAS JUST GONE STALE.
        // `TenantRole` answers from a per-(tenant, user) cache that is dropped
        // on `apply()` and `clear()` — neither of which a write like this
        // calls — so the page drawn straight after would show the role that was
        // there before.
        TenantRole::forget();
    }

    /**
     * Put out the links this person minted here that nobody has taken.
     *
     * ⚠️ CALLED BY THREE VERBS — {@see remove()}, {@see suspend()} and a
     * demotion in {@see setRole()} — because all three end the right to mint
     * and none of them ended the links already minted. The authority is checked
     * once, when the link is made; nothing asks again, because the token is the
     * whole of its security.
     *
     * ⚠️ `created_by`, NOT THE TENANT ALONE. A sweep on `tenant_id` would
     * withdraw every other admin's live links as a side effect of one person
     * losing their role, and nothing would say why the invitation somebody was
     * waiting on had stopped working.
     *
     * ⚠️ ONLY THE UNTAKEN ONES. A spent invitation is the record of how a
     * person who is NOT the subject of this came to be a member; and it is a
     * DELETE rather than an `accepted_at` of convenience for the reason
     * {@see \App\Services\Invitations::revoke()} gives — a link marked accepted
     * cannot be told from one somebody actually used, in the one table that
     * records who joined how.
     *
     * ⚠️ EXPIRED ONES GO TOO. They admit nobody, so this is tidiness rather
     * than safety — and `revoke()` draws the line in the same place, which
     * matters more than the handful of inert rows either way.
     *
     * @param int $tenantId
     * @param int $userId
     * @return int How many were withdrawn.
     */
    private function withdrawLinksOf(int $tenantId, int $userId): int
    {
        return DB::table('invitations')
            ->where('tenant_id', $tenantId)
            ->where('created_by', $userId)
            ->whereNull('accepted_at')
            ->delete();
    }

    /**
     * Take somebody out of a workspace, and out of everything in it.
     *
     * The caller has checked that it may, and that this is not the last admin.
     *
     * ⚠️ NOTHING THEY WROTE IS TOUCHED. Their tasks, comments and history stay
     * where they are, under their id, exactly as they would if they had simply
     * stopped signing in — this is leaving a workspace, not being erased
     * from the product. Erasure is a different operation with a different
     * guarantee, and it spans every workspace rather than one:
     * {@see \App\Support\Tenancy\TenantSpan::erase()}.
     *
     * ⚠️ AN UNTAKEN INVITATION IS NOT SOMETHING THEY WROTE, WHICH IS WHY IT IS
     * THE ONE EXCEPTION. It is authority they were holding on this
     * workspace's behalf, and they are not holding it any more. The ones
     * somebody has already taken stay exactly as they are: that row is the
     * record of how a person who is NOT being removed came to be a member, and
     * `created_by` still names an account that exists — this is a removal, not
     * an erasure, so there is nobody to take the name off.
     *
     * @param int $tenantId
     * @param int $userId
     * @return void
     */
    public function remove(int $tenantId, int $userId): void
    {
        TenantContext::actIn($tenantId);

        DB::transaction(function () use ($tenantId, $userId): void {
            // The seat. Counted off `team_members`, so this is what stops the
            // workspace paying for somebody who has left it.
            DB::table('team_members')
                ->where('tenant_id', $tenantId)
                ->where('user_id', $userId)
                ->delete();

            // Direct board access, which survives the membership going and
            // would be handed back in full the day they accept a new link.
            DB::table('space_members')
                ->where('tenant_id', $tenantId)
                ->where('user_id', $userId)
                ->delete();

            // The links they minted here that nobody has taken.
            $this->withdrawLinksOf($tenantId, $userId);

            DB::table('tenant_users')
                ->where('tenant_id', $tenantId)
                ->where('user_id', $userId)
                ->delete();
        });

        TenantRole::forget();
    }
}
