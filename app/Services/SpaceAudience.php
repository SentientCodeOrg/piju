<?php

/**
 * Who can read a board, in the two facts a header has room for: a few faces and
 * a number.
 *
 * The full answer is the Access panel — audience, named people, team grants.
 * This is what stands in the masthead beside the button that opens it, so that
 * "who is this shared with" has an answer before anybody presses anything.
 *
 * @package App\Services
 */

namespace App\Services;

use App\Models\User;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\SpaceTeam;
use Illuminate\Support\Collection;

class SpaceAudience
{
    /**
     * How many discs a masthead can carry before the row wraps on a laptop.
     *
     * ⚠️ IT IS THE WHOLE PILE, TEAMS INCLUDED, and it used to be three FACES.
     * A board granted to two teams draws two squares before it draws anybody's
     * photo, and counting only the photos put five discs on a row sized for
     * three.
     */
    public const FACES = 3;

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * A few of the people who can read this board, and how many there are.
     *
     * ⚠️ OWNERS FIRST, and that is the whole reason this is not a `LIMIT 3`.
     * The one face worth showing is the person to ask about the board — a
     * three-face pile that happens to be whoever the id order put first answers
     * a question nobody asked. Owners come first in name order, then the rest of
     * the readers in theirs.
     *
     * ⚠️ THE COUNT IS EVERY READER, not `count($faces)`. It includes the ones
     * with no face on screen, which is what makes "+4" mean something, and on a
     * board open to the whole module it is the module's roster — which is the
     * honest number, and the reason the audience is stated in words beside it.
     *
     * ⚠️ A PERSONAL BOARD IS NOT AUDIENCE-LESS, it is an audience of one. It
     * still returns its owner and a count of 1; the caller decides whether to
     * draw anything, because the personal board has no Access panel to open.
     *
     * ⚠️ AND A TEAM IS A DISC OF ITS OWN, WHICH IS WHY THE FACES ARE NOT THE
     * WHOLE PILE. "Shared with Marketing" is one fact; the eleven faces it
     * expands into are eleven ways to not say it. The teams come back
     * separately so the pile can draw them as Notion draws a group — a square
     * of initials — and they take slots off `$limit`, because the row has three
     * and not three-plus-however-many-teams-there-are.
     *
     * ⚠️ THE FACES ARE DRAWN FIRST AND THE SQUARES AFTER THEM, which is
     * space-share.blade.php's loop order and is stated here because this
     * docblock used to claim the opposite. The owner leads the pile — the
     * ordering below is what puts them there, and the stylesheet ranks the
     * first disc on top — so the person to ask is the one face nothing covers.
     *
     * @param Space $space
     * @param int $limit How many discs to return, teams and faces together.
     * @return array{people: Collection<int, User>, teams: Collection<int, SpaceTeam>, count: int}
     */
    public function preview(Space $space, int $limit = self::FACES): array
    {
        $readerIds = $this->access->adminsWhoCanView((int) $space->id);

        if ($readerIds === []) {
            return ['people' => collect(), 'teams' => collect(), 'count' => 0];
        }

        // ⚠️ NOT ON A PERSONAL BOARD, and not because the query would be slow:
        // TaskSpaceService refuses every team grant there, so the table cannot
        // hold a row for one. Asked anyway it is a query per personal board on
        // a page that draws no pile at all.
        // ⚠️ THE TEAMS LEAVE ROOM FOR ONE FACE, which is what keeps the pile
        // inside `$limit`. Taking `$limit` squares and then `max(1, ...)` faces
        // put FOUR discs on a row sized for three — and tasks.css only ranks
        // the first three by z-index, so the fourth fell to `auto` and painted
        // underneath the other three as a sliver.
        $teams = $space->isPersonal()
            ? collect()
            : $space->teamGrants()
                ->with('team')
                ->get()
                ->filter(static fn (SpaceTeam $grant): bool => $grant->team !== null)
                ->values()
                ->take(max(0, $limit - 1));

        $ownerIds = $this->ownerIds($space);

        // ⚠️ ONE QUERY FOR THE FACES, NOT ONE PER FACE, and it asks for more
        // than `$limit` rows only because the ordering below cannot be done in
        // SQL without a join on a set that is usually three ids long. The rows
        // are admins, so this is bounded by the module's roster either way.
        $people = User::query()
            ->whereIn('id', $readerIds)
            ->orderBy('full_name')
            ->orderBy('username')
            ->get(['id', 'full_name', 'username', 'avatar_path']);

        $ranked = $people
            ->sortBy(fn (User $admin): int => in_array((int) $admin->id, $ownerIds, true) ? 0 : 1)
            ->values()
            // ⚠️ WHAT THE TEAMS LEFT, and never fewer than one. The owner is
            // the face worth showing above all others — see the ordering above
            // — so a board granted to three teams still names the person to
            // ask rather than dropping them for a third square. The squares
            // above already stood down by one to guarantee that room, so this
            // and `$teams` together never exceed `$limit`.
            ->take(max(1, $limit - count($teams)));

        return ['people' => $ranked, 'teams' => $teams, 'count' => count($readerIds)];
    }

    /**
     * The admins holding `owner` on this board.
     *
     * ⚠️ THE PERSONAL BOARD HAS NO MEMBER ROW AT ALL — it is one admin's by a
     * column, not by a grant — so its owner is read off `personal_user_id`.
     * Without this the one board that certainly has an owner would have shown
     * none.
     *
     * ⚠️ AND `created_by` IS THE LAST RESORT, not the first. A board whose
     * owner left and handed it on has a member row saying so and a `created_by`
     * that has not been true for a year; the column only answers where there is
     * no grant to read, which is a board mid-migration or mid-repair.
     *
     * @param Space $space
     * @return int[]
     */
    private function ownerIds(Space $space): array
    {
        if ($space->personal_user_id !== null) {
            return [(int) $space->personal_user_id];
        }

        $owners = $space->members()
            ->where('role', SpaceMember::ROLE_OWNER)
            ->pluck('user_id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        if ($owners !== []) {
            return $owners;
        }

        return $space->created_by === null ? [] : [(int) $space->created_by];
    }
}
