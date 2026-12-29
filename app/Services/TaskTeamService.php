<?php

namespace App\Services;

use App\Models\Team;
use App\Support\Tenancy\Membership;
use App\Support\Tenancy\PlanUsage;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Facades\DB;

/**
 * Teams: named groups of admins, grantable to a space in one row.
 *
 * Owned by the Tasks module until a second consumer appears. Managing a team is
 * a module-level right, not a per-space one — a team outlives any space it is
 * granted on, and its roster changes the access of every space at once. So the
 * gate here is the tenant admin of the team's own workspace — see
 * assertCanManageTeams().
 *
 * ⚠️ Changing a roster changes who can read spaces. `TaskAccessService`
 * memoises per request, so a caller that adds a member and then asks about
 * access in the same request must `flush()` first.
 *
 * @package App\Services
 */
class TaskTeamService
{
    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * Create a team.
     *
     * @param string $name
     * @param string|null $description
     * @param int $actorId
     * @return Team
     * @throws TaskAccessDenied When the actor cannot edit in the module.
     * @throws TaskRuleViolation When the workspace's plan allows no more teams.
     */
    public function create(string $name, ?string $description, int $actorId): Team
    {
        $this->assertCanManageTeams($actorId);
        $this->assertPlanHasRoomForATeam();

        return Team::create([
            'name' => $name,
            'description' => $description,
            'created_by' => $actorId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * Rename a team or change its description.
     *
     * @param Team $team
     * @param array<string, mixed> $attributes Only name and description are read.
     * @param int $actorId
     * @return Team
     * @throws TaskAccessDenied
     */
    public function update(Team $team, array $attributes, int $actorId): Team
    {
        $this->assertCanManageTeams($actorId);

        $team->fill(array_intersect_key($attributes, array_flip(['name', 'description'])));
        $team->updated_at = now();
        $team->save();

        return $team;
    }

    /**
     * Archive a team.
     *
     * Archiving keeps every grant it carries — it only takes the team out of
     * the pickers. Removing access is `revokeTeam()` on the space, which is a
     * decision somebody has to make per space rather than a side effect of
     * tidying up a list.
     *
     * @param Team $team
     * @param int $actorId
     * @return Team
     * @throws TaskAccessDenied
     */
    public function archive(Team $team, int $actorId): Team
    {
        $this->assertCanManageTeams($actorId);

        $team->archived_at = now();
        $team->save();

        return $team;
    }

    /**
     * Bring an archived team back.
     *
     * @param Team $team
     * @param int $actorId
     * @return Team
     * @throws TaskAccessDenied
     */
    public function restore(Team $team, int $actorId): Team
    {
        $this->assertCanManageTeams($actorId);

        $team->archived_at = null;
        $team->save();

        return $team;
    }

    /**
     * Delete a team outright.
     *
     * Its space grants go with it (`task_space_teams.team_id` cascades), so
     * everybody who reached a space only through this team loses it.
     *
     * @param Team $team
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function delete(Team $team, int $actorId): void
    {
        $this->assertCanManageTeams($actorId);

        $team->delete();
        $this->access->flush();
    }

    /**
     * Add an admin to a team, or leave the membership as it is.
     *
     * @param Team $team
     * @param int $adminId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation When the person is in another workspace.
     */
    public function addMember(Team $team, int $adminId, int $actorId): void
    {
        $this->assertCanManageTeams($actorId);

        // ⚠️ THE ROSTER IS DRAWN FROM THE TEAM'S OWN WORKSPACE. This
        // endpoint takes a bare `admin_id` off the request with no `exists`
        // rule at all, and a team's roster is what grants access to every space
        // the team is on — so an id from the other workspace, or from no
        // workspace of the actor's at all, would read those boards.
        //
        // `actOn()` has already moved the active workspace to this team's,
        // which is what makes the row itself land correctly; the row landing
        // correctly is precisely what hides this.
        // ⚠️ READ BACK WHEN THE MODEL CANNOT SAY, for the reason
        // TaskSpaceService::tenantOf() gives at length: a team straight out of
        // a create carries no `tenant_id`, because the column takes the default
        // TenantContext moves rather than anything the writer passed.
        $tenant = $team->tenant_id !== null
            ? (int) $team->tenant_id
            : (int) DB::table('teams')->where('id', (int) $team->id)->value('tenant_id');

        if (!Membership::has($tenant, $adminId)) {
            throw TaskRuleViolation::rosterBelongsToAnotherWorkspace();
        }

        // ⚠️ THE SEAT IS TAKEN HERE AND NOWHERE ELSE. AGENTS.md's rule: a seat
        // is a distinct person on at least one team, so joining the
        // workspace costs nothing and joining a roster costs one — which is
        // why this check is in `addMember` and not in the invitation.
        //
        // ⚠️ AND IT ASKS ABOUT THIS PERSON FIRST. Somebody already on another of
        // the workspace's teams holds their seat already, so adding them to
        // a second one is free; refusing that would cap rosters rather than
        // seats, and would leave a workspace at its limit unable to move
        // its own people around.
        $this->assertPlanHasRoomForASeat($tenant, $adminId);

        // ⚠️ NO `created_by` — `team_members` HAS NO SUCH COLUMN, and writing
        // one is a 42703 that made adding anybody to any team impossible.
        // The table records the roster role instead; `teams.created_by` is the
        // column that does exist and it is a different table.
        //
        // ⚠️ AND insertOrIgnore, NOT updateOrInsert. The second array of an
        // updateOrInsert is written on BOTH branches, so re-adding somebody
        // already in the team would restamp their `created_at` — this method
        // documents itself as "add, or leave the membership as it is", and the
        // unique key on (team_id, user_id) is what makes ignoring correct.
        DB::table('team_members')->insertOrIgnore([
            'team_id' => $team->id,
            'user_id' => $adminId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->access->flush();
    }

    /**
     * Remove an admin from a team.
     *
     * @param Team $team
     * @param int $adminId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function removeMember(Team $team, int $adminId, int $actorId): void
    {
        $this->assertCanManageTeams($actorId);

        DB::table('team_members')
            ->where('team_id', $team->id)
            ->where('user_id', $adminId)
            ->delete();

        $this->access->flush();
    }

    /**
     * Managing teams is the tenant admin's, in the TEAM'S workspace.
     *
     * ⚠️ THE ACTIVE WORKSPACE, NOT THE SESSION'S. `tenant.admin` asks about
     * the workspace the request arrived in; `TeamController::actOn()` and
     * `actInChosen()` then move to the team's — so a member of B who runs A
     * passed the route gate from A and wrote B's rosters. Every caller has
     * moved the active workspace to the team's before it gets here
     * (WorkspacePreassignment::apply() too, with the minter as actor).
     *
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanManageTeams(int $actorId): void
    {
        if (!$this->access->canEditApp($actorId)) {
            throw new TaskAccessDenied('Managing teams needs edit access to the Tasks module.', 0, $actorId, false);
        }

        if (!TenantRole::isAdminOf(TenantContext::active(), $actorId)) {
            throw new TaskAccessDenied('Managing teams is for the admin of the team\'s workspace.', 0, $actorId, true);
        }
    }

    /**
     * The plan's team allowance, checked before a team is made.
     *
     * ⚠️ THE ACTIVE WORKSPACE IS THE RIGHT ONE TO ASK, and only because the
     * controller has already moved it: `TeamController::store()` calls
     * `actInChosen()` first, which is what decides where the row lands. So the
     * workspace this counts is the workspace the team is about to be
     * created in — the same fact the column DEFAULT is about to read.
     *
     * ⚠️ THE LIMIT IS READ OFF THE ROW, not off {@see Plans}. The catalogue
     * writes those columns; a superadmin may have moved one by hand, and the
     * check has to honour the number the workspace actually holds rather
     * than the one its plan would give it today.
     *
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertPlanHasRoomForATeam(): void
    {
        $tenantId = TenantContext::active();

        if ($tenantId === 0) {
            return;
        }

        // ⚠️ `?? 0` WAS HERE AND IT IS NOW THE WRONG DEFAULT. `null` on this
        // column means UNLIMITED — see Plans — so reading it as nought would
        // refuse every create on the plan that has no ceiling, and name a limit
        // of nought while doing it. `Plans::roomFor()` is the one place that
        // null is interpreted.
        $max = DB::table('tenants')->where('id', $tenantId)->value('max_teams');
        $max = $max === null ? null : (int) $max;

        // A personal workspace never has members, so a team there would be
        // empty — whatever its plan says.
        if (DB::table('tenants')->where('id', $tenantId)->whereNotNull('personal_for_user_id')->exists()) {
            throw TaskRuleViolation::personalWorkspaceNoTeams();
        }

        if (!Plans::roomFor($max, PlanUsage::teams($tenantId))) {
            throw TaskRuleViolation::planAllowsNoMoreTeams($max);
        }
    }

    /**
     * The plan's seat allowance, checked before somebody joins a roster.
     *
     * @param int $tenantId The team's own workspace, already read back.
     * @param int $adminId  Who is being added.
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertPlanHasRoomForASeat(int $tenantId, int $adminId): void
    {
        if ($tenantId === 0 || PlanUsage::holdsSeat($tenantId, $adminId)) {
            return;
        }

        // Same as above: null is unlimited, and both paid plans are, because
        // the price is per person and a per-seat price with a seat cap is two
        // ways of charging for one thing.
        $max = DB::table('tenants')->where('id', $tenantId)->value('max_admins');
        $max = $max === null ? null : (int) $max;

        if (!Plans::roomFor($max, PlanUsage::seats($tenantId))) {
            throw TaskRuleViolation::planAllowsNoMoreSeats($max);
        }
    }
}
