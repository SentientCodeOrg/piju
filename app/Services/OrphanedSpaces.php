<?php

namespace App\Services;

use App\Services\System\Pager;

use App\Models\Space;
use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\DB;

/**
 * Boards nobody can open any more, and why.
 *
 * ⚠️ THIS IS THE RESIDUE OF AN ERASURE, AND IT IS INVISIBLE BY CONSTRUCTION.
 * Deleting an account takes their `space_members` rows with it —
 * {@see TaskPurgeService::USER_OWNED_TABLES} — and nulls the columns that
 * merely named them, because "who created this board" is a fact about work that
 * happened. A private board whose only member was that person therefore stays
 * in the table, with its tasks, its sections and its labels, reachable by
 * nobody: {@see TaskAccessService::visibleSpaceIds()} answers from
 * `space_members`, `space_teams` and `visibility`, and all three now say no.
 * Nothing errors and no screen lists it. The same shape follows
 * {@see WorkspaceRoster::remove()}, which deletes the seat and the board
 * access and leaves everything the person made.
 *
 * ⚠️ AND THE TWO CAUSES MUST NOT BE SHOWN AS ONE. A board whose people are
 * DELETED is unreachable for good; a board whose people are merely SUSPENDED —
 * either product-wide (`users.is_active`, /system/users) or in that one
 * workspace (`tenant_users.suspended_at`, the People page) — is unreachable
 * until somebody presses the button that lifts it, and every row, role and
 * roster is deliberately kept so that lifting one puts them back exactly where
 * they were. Pruning the second is destroying a board its owner is about to
 * come back to. So the reason is carried on every row and only
 * {@see REASON_NOBODY} and {@see REASON_DANGLING} are ever offered an action.
 *
 * ⚠️ FOUR WAYS IN, NOT TWO. `space_members` and a team grant are the ones a
 * roster shows; a `tenant`-visible board is open to every live member of its
 * workspace, and a personal or demo board is reached through
 * `personal_user_id` / `demo_user_id` alone — {@see TaskSpaceService::personalSpaceIds()}
 * never looks at `space_members` at all. Miss either of the last two and this
 * offers to delete boards people are using every day.
 *
 * ⚠️ READ OVER `pgsql_reporting`, WHICH IS THE ONLY ROLE THAT CAN ANSWER IT.
 * The question is product-wide and the superadmin asking it is, in the normal
 * case, a member of none of the workspaces holding the answer — so the
 * application connection would return an empty page and call it good news.
 */
final class OrphanedSpaces
{
    /** Nobody is named on it at all: whoever could open it has been deleted. */
    public const REASON_NOBODY = 'nobody';

    /** Everybody named on it is suspended. Recoverable, and NOT to be pruned. */
    public const REASON_SUSPENDED = 'suspended';

    /**
     * A grant row names a user id with no `users` row behind it.
     *
     * ⚠️ THIS ONE IS A BUG REPORT, not a state the product means to reach.
     * `space_members.user_id` carries no foreign key — the module was built to
     * be portable — so an erasure that misses a table leaves rows pointing at
     * nothing. That is exactly what happened before 2026-09-04; the row is
     * listed under its own reason so a superadmin can tell "the account was
     * deleted properly" from "something did not clean up".
     */
    public const REASON_DANGLING = 'dangling';

    /**
     * How many boards the page lists at once.
     *
     * ⚠️ IT USED TO BE A CAP WITH NO WAY PAST IT. The reason given — that the
     * search box is the answer to a long list — held for the picker it was
     * borrowed from and not here: an orphaned board is one nobody can reach,
     * so its NAME is the last thing an operator knows to search for, and the
     * fifty-first was unreachable through the product exactly as the boards on
     * it were. {@see \App\Services\System\Pager}.
     */
    public const LIMIT = Pager::PER_PAGE;

    /**
     * Every board nobody can open, worst first.
     *
     * @param string $search Name of the board or of its workspace.
     * @return array{rows: array<int, array<string, mixed>>, matched: int}
     */
    public function all(string $search = '', int $offset = 0): array
    {
        $rows = $this->read($search, offset: $offset);

        return [
            'rows' => $rows,
            // ⚠️ THE WINDOW COUNT, NOT `count($rows)`. The rows are capped in
            // SQL, so counting them would answer "fifty" to a search that
            // matched five hundred and the page would stop saying it was
            // showing a slice.
            'matched' => $rows === [] ? 0 : (int) $rows[0]['matched'],
        ];
    }

    /**
     * Why this one board is unreachable, or null when somebody can still open it.
     *
     * ⚠️ THE WRITE ASKS AGAIN RATHER THAN TRUSTING THE PAGE. A list rendered a
     * minute ago is a list of what was true a minute ago, and the row between
     * then and now may have been given a member, had a suspension lifted, or
     * been made visible to the whole workspace. The button is a claim about the
     * board; this is the check.
     *
     * @param int $spaceId
     * @return string|null One of the REASON_* constants.
     */
    public function reasonFor(int $spaceId): ?string
    {
        foreach ($this->read('', $spaceId) as $row) {
            return (string) $row['reason'];
        }

        return null;
    }

    /**
     * The query itself.
     *
     * ⚠️ ONE STATEMENT, AND THE COUNTS COME BACK WITH THE ROWS. Asking per
     * board would be four queries a row against tables spanning every customer
     * in the product, and the page exists precisely because nobody is watching
     * these rows — a screen slow enough to avoid is a screen that stops being
     * looked at.
     *
     * @param string $search
     * @param int|null $only One board, for {@see reasonFor()}.
     * @return array<int, array<string, mixed>>
     */
    private function read(string $search, ?int $only = null, int $offset = 0): array
    {
        // ⚠️ A `scope` CTE RATHER THAN A PREDICATE ON THE OUTER QUERY, and it
        // is what makes {@see reasonFor()} affordable. `granted` is a UNION and
        // `board` groups over it, so a join predicate outside cannot be pushed
        // through either: without this, classifying ONE board aggregated every
        // grant row in the product — on every press of the trash button.
        $sql = <<<'SQL'
            with scope as (
                select s.id, s.tenant_id
                  from spaces s
                  join tenants t on t.id = s.tenant_id
                 where s.deleted_at is null
                   -- ⚠️ A WORKSPACE ON ITS WAY OUT TAKES ITS BOARDS WITH IT.
                   -- `tenants.delete_after` is a deadline and every tenant
                   -- table cascades from that row, so listing a board inside
                   -- one is offering to delete something already being deleted.
                   and t.delete_after is null
                   and (:all or s.id = :only)
            ),
            live_member as (
                select tu.tenant_id, tu.user_id
                  from tenant_users tu
                  join users u on u.id = tu.user_id
                 where tu.suspended_at is null and u.is_active
                   and tu.tenant_id in (select tenant_id from scope)
            ),
            granted as (
                select m.space_id, sc.tenant_id, m.user_id
                  from space_members m join scope sc on sc.id = m.space_id
                union
                select st.space_id, sc.tenant_id, tm.user_id
                  from space_teams st
                  join scope sc on sc.id = st.space_id
                  join team_members tm on tm.team_id = st.team_id
                union
                select s.id, s.tenant_id, s.personal_user_id
                  from spaces s join scope sc on sc.id = s.id
                 where s.personal_user_id is not null
                union
                select s.id, s.tenant_id, s.demo_user_id
                  from spaces s join scope sc on sc.id = s.id
                 where s.demo_user_id is not null
            ),
            board as (
                select g.space_id,
                       count(*) filter (where lm.user_id is not null) as live,
                       count(*) filter (where lm.user_id is null and u.id is not null) as suspended,
                       count(*) filter (where u.id is null) as gone
                  from granted g
                  left join users u on u.id = g.user_id
                  left join live_member lm on lm.user_id = g.user_id and lm.tenant_id = g.tenant_id
                 group by g.space_id
            ),
            workspace as (
                select tu.tenant_id,
                       count(*) filter (where u.is_active and tu.suspended_at is null) as live,
                       count(*) filter (where u.id is not null and (not u.is_active or tu.suspended_at is not null)) as suspended
                  from tenant_users tu
                  left join users u on u.id = tu.user_id
                 where tu.tenant_id in (select tenant_id from scope)
                 group by tu.tenant_id
            ),
            unreachable as (
                select s.id, s.tenant_id, s.name, s.visibility, s.archived_at, s.created_at, s.updated_at,
                       t.name as workspace,
                       case when s.visibility = :open2 then coalesce(w.suspended, 0) else coalesce(b.suspended, 0) end as suspended,
                       coalesce(b.gone, 0) as gone,
                       (select count(*) from tasks k where k.space_id = s.id and k.deleted_at is null) as tasks
                  from scope sc
                  join spaces s on s.id = sc.id
                  join tenants t on t.id = s.tenant_id
                  left join board b on b.space_id = s.id
                  left join workspace w on w.tenant_id = s.tenant_id
                 where case when s.visibility = :open then coalesce(w.live, 0) else coalesce(b.live, 0) end = 0
            )
            select u.*, count(*) over () as matched
              from unreachable u
        SQL;

        $bindings = [
            'open' => Space::VISIBILITY_MODULE,
            'open2' => Space::VISIBILITY_MODULE,
            // `:all` is what turns the one-board narrowing off. A bound flag
            // rather than two spellings of the query: one statement, one plan,
            // and no chance of the list and the write disagreeing about what
            // "unreachable" means.
            'all' => $only === null,
            'only' => $only ?? 0,
        ];

        if ($search !== '') {
            // ⚠️ THE WILDCARDS ARE ESCAPED, the rule this section states
            // everywhere it takes a term: "%" alone is otherwise every board in
            // the product and "_" every two-letter name.
            $sql .= ' where (u.name ilike :term or u.workspace ilike :term2)';
            $bindings['term'] = '%' . addcslashes($search, '%_\\') . '%';
            $bindings['term2'] = $bindings['term'];
        }

        // ⚠️ THE CAP IS THE DATABASE'S, and `count(*) over ()` above is why it
        // can be: the window runs before the LIMIT, so one statement answers
        // both how many matched and the page's worth of them. Slicing in PHP
        // hydrated every orphaned board in the product to show fifty.
        // ⚠️ THE ID BREAKS THE TIE, AND PAGING IS WHY IT HAS TO. Two boards in
        // one workspace may share a name, so an order over `workspace, name`
        // alone lets the database choose between them — harmless for a single
        // capped screen, and on a PAGED list the way a row appears on page two
        // and again on page three while another never appears at all. The same
        // rule OrphanedWorkspaces states over `tenants.name`.
        $sql .= ' order by u.workspace, u.name, u.id limit ' . ($only === null ? self::LIMIT : 1);

        if ($only === null && $offset > 0) {
            $sql .= ' offset ' . (int) $offset;
        }

        return array_map(
            fn (object $row): array => [
                'matched' => (int) $row->matched,
                'id' => (int) $row->id,
                'tenant_id' => (int) $row->tenant_id,
                'workspace' => (string) $row->workspace,
                'name' => (string) $row->name,
                'visibility' => (string) $row->visibility,
                'archived' => $row->archived_at !== null,
                'created' => $row->created_at,
                'updated' => $row->updated_at,
                'tasks' => (int) $row->tasks,
                'reason' => $this->reason((int) $row->suspended, (int) $row->gone),
            ],
            DB::connection(Reporting::CONNECTION)->select($sql, $bindings)
        );
    }

    /**
     * Which of the three this board is.
     *
     * ⚠️ SUSPENDED WINS OVER EVERY OTHER ANSWER, and the order is the whole
     * safety of this page. A board with one deleted member and one suspended
     * one is a board somebody comes back to; calling it `nobody` because a
     * count of deleted people is larger would offer a button that destroys it.
     *
     * ⚠️ AND THE SUSPENDED COUNT IS "NAMED ON IT, ACCOUNT STILL THERE, CANNOT
     * REACH THAT WORKSPACE" — which is a hair wider than the word. It also
     * covers a live account with no membership in that workspace at all, a
     * state nothing in the product produces today ({@see WorkspaceRoster::remove()}
     * deletes the board access and the team seat along with the membership, and
     * a grant can only be written from inside the workspace) but which drift
     * could. Counted here on purpose: the wrong answer in that direction is a
     * board left alone with a slightly wrong sentence beside it, and in the
     * other it is a board deleted out from under somebody who is still here.
     *
     * @param int $suspended
     * @param int $gone
     * @return string
     */
    private function reason(int $suspended, int $gone): string
    {
        if ($suspended > 0) {
            return self::REASON_SUSPENDED;
        }

        return $gone > 0 ? self::REASON_DANGLING : self::REASON_NOBODY;
    }
}
