<?php

namespace App\Services;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Team;
use App\Support\Tenancy\Membership;
use App\Support\Tenancy\TenantContext;

/**
 * The teams and boards somebody is put on at the moment they join.
 *
 * ⚠️ A MEMBERSHIP IS NOT ACCESS, and that is the gap this closes. `tenant_users`
 * holds settings and billing and no board reach whatever; reach comes from a
 * team's grants or from a direct `space_members` row. So "add Bob" and "invite
 * Bob" both ended with Bob in a product that shows him nothing, and the two
 * follow-up acts had to be remembered by the admin, on a different screen,
 * after an acceptance nothing tells them about.
 *
 * ⚠️ THE AUTHORITY IS THE ACTOR'S OWN, NOT THE WORKSPACE ADMIN ROLE. A tenant
 * admin may run the roster and may NOT read a board — AGENTS.md is explicit
 * that this is what makes an admin in no team a free seat — so a console that
 * granted board access on the strength of the admin role alone would hand every
 * admin a way onto every board in the workspace, by adding an account they
 * hold and then signing in as it. {@see offer()} therefore lists only the
 * boards the actor OWNS, which is exactly what
 * {@see TaskSpaceService::addMember()} demands of them one at a time, and
 * {@see apply()} lets that method ask again rather than trusting this list.
 *
 * ⚠️ AND IT FAILS CLOSED, ON PURPOSE. Everything here is re-resolved when it is
 * applied — a fortnight is long enough for a team to be deleted, a board to be
 * archived, or the minter to stop owning it — and anything that no longer
 * checks out is skipped, never forced. The person still joins: the membership
 * is written before this runs and does not depend on it. Granting less than
 * was asked for is a thing an admin can see on the roster and fix in one
 * press; granting more is not.
 */
final class WorkspacePreassignment
{
    /**
     * What a pre-added person may be given on a board.
     *
     * ⚠️ NO `owner`, THOUGH THE COLUMN HAS ONE. Ownership is what lets somebody
     * change a board's membership and delete it, and handing it out to a person
     * who has not yet accepted an invitation — from a screen that is about the
     * workspace rather than about that board — is a bigger act than the one
     * being asked for here. The board's own settings panel gives it, to
     * somebody who is already there.
     *
     * @var array<int, string>
     */
    public const SPACE_ROLES = [
        SpaceMember::ROLE_EDITOR,
        SpaceMember::ROLE_COMMENTER,
        SpaceMember::ROLE_VIEWER,
    ];

    public function __construct(
        private readonly TaskTeamService $teams,
        private readonly TaskSpaceService $spaces,
        private readonly TaskAccessService $access,
    ) {
    }

    /**
     * The teams and boards this actor may put somebody on, in this workspace.
     *
     * ⚠️ THE WORKSPACE IS NAMED IN BOTH QUERIES rather than left to the policy.
     * The SELECT policies answer for the actor's WHOLE membership list, so an
     * unnamed read offers the other company's teams in a picker whose POST
     * would then refuse them — {@see \App\Support\Tenancy\Workspaces} states
     * the rule.
     *
     * @param int $tenantId
     * @param int $actorId
     * @return array{teams: array<int, array{id: int, name: string}>, spaces: array<int, array{id: int, name: string}>}
     */
    public function offer(int $tenantId, int $actorId): array
    {
        if ($tenantId === 0 || $actorId === 0) {
            return ['teams' => [], 'spaces' => []];
        }

        $teams = Team::query()
            ->where('tenant_id', $tenantId)
            ->active()
            ->orderBy('name')
            ->orderBy('id')
            ->get(['id', 'name'])
            ->map(static fn (Team $team): array => [
                'id' => (int) $team->id,
                'name' => (string) $team->name,
            ])
            ->all();

        // ⚠️ PERSONAL AND DEMO BOARDS ARE NOT SHAREABLE, and the first is
        // refused by `TaskSpaceService::assertNotPersonal()` rather than by
        // anything here — a picker offering a choice the server turns down
        // teaches somebody the product is broken.
        $spaces = Space::query()
            ->where('tenant_id', $tenantId)
            ->whereNull('archived_at')
            ->whereNull('personal_user_id')
            ->whereNull('demo_user_id')
            ->orderBy('name')
            ->orderBy('id')
            ->get(['id', 'name'])
            ->filter(fn (Space $space): bool => $this->access->canManageSpace((int) $space->id, $actorId))
            ->map(static fn (Space $space): array => [
                'id' => (int) $space->id,
                'name' => (string) $space->name,
            ])
            ->values()
            ->all();

        return ['teams' => $teams, 'spaces' => $spaces];
    }

    /**
     * Turn what was ticked into what may be stored, dropping anything else.
     *
     * ⚠️ IT INTERSECTS WITH {@see offer()} RATHER THAN VALIDATING THE IDS. A
     * `exists:teams,id` rule is satisfied by every team on the product, and an
     * id lifted out of the other workspace's page satisfies it perfectly —
     * the failure {@see Membership} exists to name. What may be offered is the
     * only list that answers this, so it is the list that is used.
     *
     * @param int $tenantId
     * @param int $actorId
     * ⚠️ THE ROLE IS PER SPACE, NOT ONE FOR THE BATCH. A person is usually an
     * editor on the board they were hired for and a viewer on the one they
     * only need to watch, so a single select over every tick forced an admin
     * to either over-grant or to add the boards one at a time on their own
     * settings panels — which is the errand this whole screen removes.
     *
     * ⚠️ AND A MISSING OR UNKNOWN ROLE IS `editor`, not a refusal. The map is
     * keyed by space id out of a form, so a tick whose select never arrived —
     * an older cached page, a hand-made post — should place the person rather
     * than fail the whole submission; `editor` is what the column itself
     * defaults to.
     *
     * @param array<int, mixed> $teamIds
     * @param array<int, mixed> $spaceIds
     * @param array<array-key, mixed> $spaceRoles Space id => role.
     * @return array{teams: array<int, int>, spaces: array<int, array{id: int, role: string}>}
     */
    public function choose(int $tenantId, int $actorId, array $teamIds, array $spaceIds, array $spaceRoles): array
    {
        $plan = ['teams' => [], 'spaces' => []];

        if ($teamIds === [] && $spaceIds === []) {
            return $plan;
        }

        $offer = $this->offer($tenantId, $actorId);

        $wantedTeams = array_map('intval', $teamIds);
        $wantedSpaces = array_map('intval', $spaceIds);

        foreach ($offer['teams'] as $team) {
            if (in_array($team['id'], $wantedTeams, true)) {
                $plan['teams'][] = $team['id'];
            }
        }

        foreach ($offer['spaces'] as $space) {
            if (!in_array($space['id'], $wantedSpaces, true)) {
                continue;
            }

            $plan['spaces'][] = ['id' => $space['id'], 'role' => self::roleFor($spaceRoles, $space['id'])];
        }

        return $plan;
    }

    /**
     * The role chosen for one space, or `editor` when there is no usable one.
     *
     * @param array<array-key, mixed> $spaceRoles
     * @param int $spaceId
     * @return string
     */
    private static function roleFor(array $spaceRoles, int $spaceId): string
    {
        $role = $spaceRoles[$spaceId] ?? ($spaceRoles[(string) $spaceId] ?? null);

        return is_string($role) && in_array($role, self::SPACE_ROLES, true)
            ? $role
            : SpaceMember::ROLE_EDITOR;
    }

    /**
     * Put one person on the teams and boards a plan names.
     *
     * ⚠️ THE MEMBERSHIP COMES FIRST AND THIS IS NOT PART OF IT. Every caller
     * has already written `tenant_users` — by adding them or by accepting their
     * invitation — and nothing here can undo that. A plan that cannot be
     * applied leaves somebody in the workspace with nothing to read, which is
     * exactly where the product was before this class existed.
     *
     * ⚠️ THE CONTEXT HAS TO BE MOVED BY THE CALLER WHEN THE PERSON HAS JUST
     * JOINED. `actIn()` is a no-op for a workspace outside `app.tenant_ids`,
     * and the acceptor's list was read before they were a member of this one —
     * so {@see Invitations::accept()} re-applies the whole list first. Here we
     * only move the ACTIVE one, which is what the writes below take their
     * `tenant_id` default from.
     *
     * ⚠️ AND THE ACCESS CACHE IS FLUSHED FIRST, not only afterwards. It is
     * keyed by workspace and answers "who is in this one" out of the
     * directory, which was asked before this person was — so
     * `TaskSpaceService::addMember()`'s own notification would find them
     * invisible and say nothing.
     *
     * @param int $tenantId
     * @param int $userId Whoever has just joined.
     * @param array{teams?: array<int, mixed>, spaces?: array<int, mixed>}|null $plan
     * @param int $actorId The admin whose authority this is — the minter, for
     *        an invitation taken a fortnight later.
     * @return array{teams: array<int, int>, spaces: array<int, array{id: int, role: string}>, skipped: int}
     *         What was actually given, which is not always what was asked for.
     */
    public function apply(int $tenantId, int $userId, ?array $plan, int $actorId): array
    {
        $done = ['teams' => [], 'spaces' => [], 'skipped' => 0];

        if ($plan === null || $tenantId === 0 || $userId === 0 || $actorId === 0) {
            return $done;
        }

        // ⚠️ AN EMPTY PLAN IS THE COMMON CASE and it is not free to run
        // through: the two `flush()` calls below drop the access cache AND the
        // directory under it, so an ordinary add with nothing ticked made the
        // rest of the request rebuild both for no reason.
        if (($plan['teams'] ?? []) === [] && ($plan['spaces'] ?? []) === []) {
            return $done;
        }

        if (!Membership::has($tenantId, $userId)) {
            return $done;
        }

        TenantContext::actIn($tenantId);
        $this->access->flush();

        foreach ((array) ($plan['teams'] ?? []) as $teamId) {
            $team = Team::query()
                ->where('tenant_id', $tenantId)
                ->whereNull('archived_at')
                ->find((int) $teamId);

            if ($team === null) {
                $done['skipped']++;
                continue;
            }

            // ⚠️ EVERY RULE IS THE SERVICE'S, INCLUDING THE SEAT. A seat is
            // taken by a roster row and by nothing else, so a workspace that
            // filled up between the link being minted and being taken refuses
            // here — and the person still joins, without the team.
            try {
                $this->teams->addMember($team, $userId, $actorId);
                $done['teams'][] = (int) $team->id;
            } catch (TaskAccessDenied | TaskRuleViolation $refused) {
                $done['skipped']++;
            }
        }

        foreach ((array) ($plan['spaces'] ?? []) as $grant) {
            $spaceId = (int) (is_array($grant) ? ($grant['id'] ?? 0) : $grant);
            $role = is_array($grant) ? (string) ($grant['role'] ?? SpaceMember::ROLE_EDITOR) : SpaceMember::ROLE_EDITOR;

            if (!in_array($role, self::SPACE_ROLES, true)) {
                $role = SpaceMember::ROLE_EDITOR;
            }

            $space = Space::query()
                ->where('tenant_id', $tenantId)
                ->whereNull('archived_at')
                ->find($spaceId);

            if ($space === null) {
                $done['skipped']++;
                continue;
            }

            // ⚠️ THE OWNERSHIP IS ASKED AGAIN HERE, of the ACTOR, a fortnight
            // after they offered it. Losing a board does not withdraw the links
            // somebody minted — {@see WorkspaceRoster::withdrawLinksOf()} fires
            // on leaving the workspace, on suspension and on demotion, none of
            // which is what happens when a board owner is replaced.
            try {
                $this->spaces->addMember($space, $userId, $role, $actorId);
                $done['spaces'][] = ['id' => (int) $space->id, 'role' => $role];
            } catch (TaskAccessDenied | TaskRuleViolation $refused) {
                $done['skipped']++;
            }
        }

        $this->access->flush();

        return $done;
    }

    /**
     * What stored plans say, in words, for the admin looking at the listing.
     *
     * ⚠️ TWO QUERIES FOR THE TABLE, NOT TWO PER ROW. The People page describes
     * every outstanding link, and a listing is as long as an admin has minted —
     * so asking per row is an N+1 whose size the reader chooses.
     *
     * ⚠️ NAMES ARE READ NOW RATHER THAN STORED THEN. A team renamed after the
     * link was minted is the same team, and a listing repeating the old name
     * would describe a grant that no longer exists by that word.
     *
     * ⚠️ AND IT NAMES ONLY WHAT {@see apply()} WOULD ACTUALLY GIVE — the same
     * `archived_at` filters, the same soft-delete scope. A listing promising a
     * board that acceptance will skip is worse than one that says nothing:
     * the admin reads it as done.
     *
     * @param int $tenantId
     * @param array<array-key, array{teams?: array<int, mixed>, spaces?: array<int, mixed>}|null> $plans
     * @return array<array-key, array<int, string>>
     */
    public function describeEach(int $tenantId, array $plans): array
    {
        $told = array_fill_keys(array_keys($plans), []);

        if ($tenantId === 0 || $plans === []) {
            return $told;
        }

        $teamIds = [];
        $spaceIds = [];

        foreach ($plans as $plan) {
            if (!is_array($plan)) {
                continue;
            }

            foreach ((array) ($plan['teams'] ?? []) as $teamId) {
                $teamIds[] = (int) $teamId;
            }

            foreach ((array) ($plan['spaces'] ?? []) as $grant) {
                $spaceIds[] = (int) (is_array($grant) ? ($grant['id'] ?? 0) : $grant);
            }
        }

        $teamNames = $this->namesOf(Team::query()->whereNull('archived_at'), $tenantId, $teamIds);
        $spaceNames = $this->namesOf(Space::query()->whereNull('archived_at'), $tenantId, $spaceIds);

        foreach ($plans as $key => $plan) {
            if (!is_array($plan)) {
                continue;
            }

            $names = [];

            foreach ((array) ($plan['teams'] ?? []) as $teamId) {
                $name = $teamNames[(int) $teamId] ?? null;
                if ($name !== null) {
                    $names[] = $name;
                }
            }

            foreach ((array) ($plan['spaces'] ?? []) as $grant) {
                $name = $spaceNames[(int) (is_array($grant) ? ($grant['id'] ?? 0) : $grant)] ?? null;
                if ($name !== null) {
                    $names[] = $name;
                }
            }

            $told[$key] = $names;
        }

        return $told;
    }

    /**
     * Names by id, for one workspace's rows.
     *
     * ⚠️ THE WORKSPACE IS NAMED, never left to the policy: the SELECT policies
     * answer for the reader's whole membership list, so an id belonging to
     * another workspace of theirs would come back named rather than absent.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $tenantId
     * @param array<int, int> $ids
     * @return array<int, string>
     */
    private function namesOf($query, int $tenantId, array $ids): array
    {
        $ids = array_values(array_unique(array_filter($ids)));

        if ($ids === []) {
            return [];
        }

        $named = [];

        foreach ($query->where('tenant_id', $tenantId)->whereIn('id', $ids)->get(['id', 'name']) as $row) {
            $named[(int) $row->id] = (string) $row->name;
        }

        return $named;
    }
}
