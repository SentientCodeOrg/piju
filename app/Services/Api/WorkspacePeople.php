<?php

namespace App\Services\Api;

use App\Contracts\HostDirectory;
use App\Services\Admin\AvatarService;
use App\Services\PersonInitials;
use App\Services\TaskAccessService;

/**
 * Who a task in this workspace can be given to — the directory a phone needs
 * before `assigned_to` means anything.
 *
 * ⚠️ THE FEED HAS ALWAYS SENT A BARE USER ID AND NEVER A NAME, AND THAT IS WHY
 * THIS EXISTS. `TaskSyncFeed` sends `assigned_to` as an integer, which is the
 * right thing for a feed to send — a name is a fact about a person that changes
 * without the task changing, so denormalising it into every task row would go
 * stale on a device the moment somebody married. But the client then had a
 * number and nothing anywhere to resolve it against: no `/me`, no directory. So
 * "assigned to me" could not be COMPUTED, an assignee chip could not be drawn,
 * and a conflict card could not name who had made the other edit. Those were
 * not approximations that were left rough; they were absent, and the mobile
 * plan's §8 says so in as many words.
 *
 * ⚠️ THE SAME LIST THE WEB'S PICKER OFFERS, DERIVED THE SAME WAY. The rule is
 * `TaskAccessService::adminsWhoCanView()` over the boards the reader can see —
 * which is what {@see \App\Http\Controllers\SpaceController::assignableAdmins()}
 * asks per board and what {@see \App\Http\Controllers\SearchController} asks
 * across several. Assignment does not grant access, so anybody outside that set
 * is a choice the server refuses and a filter that returns nothing: a directory
 * wider than this would offer the phone people it cannot successfully assign.
 *
 * ⚠️ AND IT IS INTERSECTED WITH THE WORKSPACE FIRST, exactly as the sync feed
 * is and for the same reason its class docblock gives at length:
 * `visibleSpaceIds()` reads through a SELECT policy set to the UNION of every
 * workspace the reader belongs to, so left alone it spans all of them. A
 * directory that merged two workspaces' rosters under one workspace's answer
 * would put a colleague from another company in this board's assignee filter.
 *
 * @package App\Services\Api
 */
final class WorkspacePeople
{
    /**
     * @param TaskAccessService $access
     * @param HostDirectory $directory
     * @param AvatarService $avatars
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly HostDirectory $directory,
        private readonly AvatarService $avatars
    ) {
    }

    /**
     * Everybody the reader could hand a task to, in this workspace.
     *
     * ⚠️ SORTED ON THE NAME AS DRAWN, which is the same order the web's two
     * pickers use — `strcasecmp` over the resolved display name rather than an
     * `ORDER BY full_name`, because those differ for somebody with no full name
     * and the phone shows what this method returns.
     *
     * @param int $actorId
     * @param int $tenantId
     * @return array<int, array{id: int, name: string, initials: string, avatar: string|null, spaces: array<int, int>}>
     */
    public function inWorkspace(int $actorId, int $tenantId): array
    {
        // Rule 1 of TaskSyncFeed's docblock — and now the same CODE rather
        // than the same paragraph copied out. {@see TaskAccessService::visibleSpaceIdsIn()}
        $visible = $this->access->visibleSpaceIdsIn($actorId, $tenantId);

        // ⚠️ ASKED ONCE FOR THE WHOLE SET, not once per board. This looped
        // `adminsWhoCanView()` over every visible board, and that method
        // filters every seat in the workspace through `roleIn()` — so the cost
        // was (boards × seats) role lookups, each of them two uncached queries,
        // on an endpoint every paired device calls beside every sync.
        // {@see TaskAccessService::adminsWhoCanViewAny()} carries the same rule
        // and asks it per person.
        $ids = $this->access->adminsWhoCanViewAny($visible);

        if ($ids === []) {
            return [];
        }

        // ⚠️ `spaces` — WHICH OF THE READER'S OWN BOARDS EACH PERSON CAN SEE,
        // so a client offers a task's assignee picker exactly what
        // `SpaceController::assignableAdmins()` offers the web for that board
        // (and what `TaskService::assign()` accepts). Intersected with
        // `$visible`, never the person's whole set: a board the reader cannot
        // see is never named. Same predicate as above — `canView()` is
        // membership of `visibleSpaceIds()` ({@see TaskAccessService::adminsWhoCanViewAny()}).
        return array_map(fn (array $person): array => $person + [
            'spaces' => array_values(array_intersect($visible, $this->access->visibleSpaceIds($person['id']))),
        ], $this->name($ids));
    }

    /**
     * The reader themselves, whatever they can see.
     *
     * ⚠️ ANSWERED SEPARATELY FROM THE ROSTER AND NEVER LOOKED UP INSIDE IT. A
     * tenant admin in no team sees no boards at all — the tenancy model says
     * the tenant role grants settings and billing and no space access — so they
     * are legitimately absent from {@see inWorkspace()}, and a client that
     * found "me" by searching that list would decide the reader does not exist.
     * The one thing a token cannot tell its holder is whose it is, and this is
     * the whole answer to that.
     *
     * @param int $actorId
     * @return array{id: int, name: string, initials: string, avatar: string|null}|null
     *         Null only for an id the host directory does not know, which an
     *         authenticated caller's own id cannot be.
     */
    public function me(int $actorId): ?array
    {
        return $this->name([$actorId])[0] ?? null;
    }

    /**
     * Whether `$userId` is somebody `$actorId` could hand a task to, in
     * `$tenantId` — the same boundary {@see inWorkspace()} draws, asked about
     * ONE person rather than the whole roster.
     *
     * ⚠️ `PeopleController::photo()`'S OWN GUARD, and the reason it exists
     * separately rather than checking membership of `inWorkspace($actorId,
     * $tenantId)`'s result: a face is fetched by ID, off a URL this endpoint
     * already handed out, so there is no list to search — only one id to
     * clear against the same rule that built the list.
     *
     * ⚠️ ALWAYS TRUE OF THE CALLER'S OWN ID. `inWorkspace()` can legitimately
     * omit the reader themselves — a tenant admin in no team sees no boards at
     * all, {@see me()}'s own note — and a token holder asking for their own
     * face must not be refused it for a reason that has nothing to do with
     * whether anybody can see them.
     *
     * @param int $actorId
     * @param int $tenantId
     * @param int $userId
     * @return bool
     */
    public function isAssignable(int $actorId, int $tenantId, int $userId): bool
    {
        if ($userId === $actorId) {
            return true;
        }

        $visible = $this->access->visibleSpaceIdsIn($actorId, $tenantId);

        return in_array($userId, $this->access->adminsWhoCanViewAny($visible), true);
    }

    /**
     * Turn ids into the four fields this API promises.
     *
     * ⚠️ FOUR FIELDS NOW, AND THE RESTRAINT IS STILL THE SAME ONE
     * {@see \App\Http\Controllers\Api\WorkspaceController} argues for: a build
     * sits in an app store for months, so every field here is a promise kept
     * for as long as old versions are in the wild. Adding `avatar` is
     * compatible with every client already parsing the first three; removing
     * one later would not be.
     *
     * ⚠️ `avatar` IS `PeopleController::photo()`'S URL, NEVER
     * `profile.avatar.show`'s. That route is inside `routes/app.php`'s `auth`
     * group — the SESSION guard — which a bearer token cannot pass; sending
     * that address would be sending one every phone fails to load, and a
     * broken image is worse than the initials it would have replaced.
     * {@see AvatarService::apiUrlFor()} is the bearer-reachable sibling.
     *
     * ⚠️ ONE QUERY FOR THE WHOLE BATCH — {@see AvatarService::pathsFor()},
     * not `pathFor()` per row. See that method's own docblock for the shape
     * of N+1 this replaced.
     *
     * ⚠️ THE INITIALS ARE THE SERVER'S, for the reason `PersonInitials` gives:
     * worked out in the client instead, the same colleague would be abbreviated
     * one way on a card the web drew and another on a card the phone drew.
     *
     * @param array<int, int> $ids
     * @return array<int, array{id: int, name: string, initials: string, avatar: string|null}>
     */
    private function name(array $ids): array
    {
        $people = array_values($this->directory->users($ids));
        $paths = $this->avatars->pathsFor(array_map(static fn (array $p): int => (int) $p['id'], $people));

        usort($people, static fn (array $a, array $b): int => strcasecmp($a['name'], $b['name']));

        return array_map(static function (array $person) use ($paths): array {
            $id = (int) $person['id'];

            return [
                'id' => $id,
                'name' => (string) $person['name'],
                'initials' => PersonInitials::of((string) $person['name']),
                'avatar' => AvatarService::apiUrlFor($id, $paths[$id] ?? null),
            ];
        }, $people);
    }
}
