<?php

namespace App\Services;

use App\Services\System\Pager;

use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\DB;

/**
 * Workspaces nobody can open any more, and why.
 *
 * ⚠️ THE SAME QUESTION {@see OrphanedSpaces} ASKS, ONE FLOOR UP, AND THE
 * CONSEQUENCE IS WORSE. A board with nobody on it is work nobody can reach; a
 * WORKSPACE with nobody in it is a customer record nobody can reach — its
 * plan cannot change, its roster cannot change, nobody can be invited, and it
 * cannot be wound up either, because every route that would carries
 * `tenant.admin` and there is no admin left to hold it. It goes on being a row
 * in `tenants` with boards and tasks under it, and on an instance with billing
 * it goes on being a subject of one.
 *
 * ⚠️ `AccountDeletion` ALREADY TAKES THE OBVIOUS ONES. Erasing somebody deletes
 * every workspace they were the ONLY member of — {@see AccountDeletion::erase()}
 * — so what lands here is the case that walks past that guard: a workspace with
 * two people in it, emptied by a roster rather than by an erasure. The People
 * page can remove the last member of a workspace without a word, and
 * {@see WorkspaceRoster::remove()} deletes the seat and leaves everything.
 *
 * ⚠️ AND THE TWO CAUSES MUST NOT BE SHOWN AS ONE, for the reason the board page
 * gives at length: a workspace whose people are merely SUSPENDED — the
 * product's `users.is_active` or its own `tenant_users.suspended_at` — is empty
 * today and somebody's again the moment the suspension is lifted, and every
 * row, role and roster is deliberately kept so that lifting one puts them back
 * exactly where they were. Only {@see REASON_NOBODY} and {@see REASON_DANGLING}
 * are ever offered the clock.
 *
 * ⚠️ READ OVER `pgsql_reporting`, WHICH IS THE ONLY ROLE THAT CAN ANSWER IT.
 * The superadmin asking is, by construction, a member of none of these — that
 * is what makes them orphans — so the application connection would return an
 * empty page and call it good news.
 */
final class OrphanedWorkspaces
{
    /** Nobody is in it at all: whoever was has been deleted or removed. */
    public const REASON_NOBODY = 'nobody';

    /** Everybody in it is suspended. Recoverable, and NOT to be wound up. */
    public const REASON_SUSPENDED = 'suspended';

    /**
     * It is somebody's personal workspace, and that somebody is not there.
     *
     * ⚠️ A BUG REPORT, not a state the product means to reach.
     * `tenants.personal_for_user_id` is declared `foreignId()` without
     * `constrained()`, so it carries NO foreign key and nothing cascaded; a
     * complete erasure nulls it and takes the workspace with the person. A row
     * still naming a missing account is an erasure that stopped half way, and
     * the remedy is to finish it rather than to wind this up.
     */
    public const REASON_DANGLING = 'dangling';

    /**
     * How many workspaces the page lists at once.
     *
     * ⚠️ IT USED TO BE A CAP WITH NO WAY PAST IT, on the rule the picker
     * states. A workspace nobody is in is one nobody can name either, so a
     * search box is a poor answer here and the fifty-first was unreachable
     * through the product. {@see \App\Services\System\Pager}.
     */
    public const LIMIT = Pager::PER_PAGE;

    /**
     * Every workspace nobody can open.
     *
     * @param string $search Name of the workspace.
     * @return array{rows: array<int, array<string, mixed>>, matched: int}
     */
    public function all(string $search = '', int $offset = 0): array
    {
        $rows = $this->read($search, offset: $offset);

        // ⚠️ THE COUNT COMES OFF THE ROWS AND THEN LEAVES THEM. It is one fact
        // about the whole result set, carried on each row only because a window
        // function is how one statement can answer both questions — a template
        // reading `$workspace['matched']` would be reading something that is
        // not about that workspace at all.
        $matched = $rows === [] ? 0 : (int) $rows[0]['matched'];

        foreach ($rows as $index => $row) {
            unset($rows[$index]['matched']);
        }

        return ['rows' => $rows, 'matched' => $matched];
    }

    /**
     * Why this one workspace is unreachable, or null when somebody is still in it.
     *
     * ⚠️ THE WRITE ASKS AGAIN RATHER THAN TRUSTING THE PAGE, the rule
     * {@see OrphanedSpaces::reasonFor()} states: between the render and the
     * press somebody may have been invited back in or had a suspension lifted.
     *
     * @param int $tenantId
     * @return string|null One of the REASON_* constants.
     */
    public function reasonFor(int $tenantId): ?string
    {
        foreach ($this->read('', $tenantId) as $row) {
            return (string) $row['reason'];
        }

        return null;
    }

    /**
     * The query itself.
     *
     * ⚠️ A `scope` CTE, NOT A PREDICATE ON THE OUTER QUERY, so that asking
     * about ONE workspace does not tally every membership in the product — the
     * lesson {@see OrphanedSpaces::read()} carries.
     *
     * @param string $search
     * @param int|null $only One workspace, for {@see reasonFor()}.
     * @return array<int, array<string, mixed>>
     */
    private function read(string $search, ?int $only = null, int $offset = 0): array
    {
        $sql = <<<'SQL'
            with scope as (
                -- ⚠️ THE WHOLE ROW, NOT THE ID. `empty_ones` used to join
                -- `tenants` back to this, which is a self-join of the table it
                -- had just read to reproduce the rows it started from — every
                -- workspace in the product, on every load of the page.
                select t.*
                  from tenants t
                 where (:all or t.id = :only)
            ),
            roster as (
                select tu.tenant_id,
                       count(*) filter (where u.is_active and tu.suspended_at is null) as live,
                       count(*) filter (where u.id is not null and (not u.is_active or tu.suspended_at is not null)) as suspended,
                       count(*) as members
                  from tenant_users tu
                  left join users u on u.id = tu.user_id
                 where tu.tenant_id in (select id from scope)
                 group by tu.tenant_id
            ),
            empty_ones as (
                select t.id, t.name, t.plan, t.created_at, t.delete_after, t.personal_for_user_id,
                       coalesce(r.suspended, 0) as suspended,
                       coalesce(r.members, 0) as members,
                       -- ⚠️ THE OWNER OF A PERSONAL WORKSPACE, IF THE ROW STILL
                       -- NAMES ONE THAT IS NOT THERE. No foreign key, so this
                       -- is the only thing that would ever notice.
                       --
                       -- ⚠️ AS 0/1 AND NOT AS A BOOLEAN, because what PHP is
                       -- handed for a `boolean` column is the driver's choice:
                       -- pdo_pgsql only returns a native bool from 8.1, and the
                       -- string it returned before that is 'f' for false, which
                       -- casts to TRUE. Every workspace would have been labelled
                       -- "its person is not there" — the one reason whose hint
                       -- sends an operator off to finish an erasure.
                       case when t.personal_for_user_id is not null
                                 and not exists (select 1 from users u where u.id = t.personal_for_user_id)
                            then 1 else 0 end as dangling,
                       (select count(*) from spaces s where s.tenant_id = t.id and s.deleted_at is null) as spaces,
                       (select count(*) from tasks k where k.tenant_id = t.id and k.deleted_at is null) as tasks
                  from scope t
                  left join roster r on r.tenant_id = t.id
                 where coalesce(r.live, 0) = 0
            )
            select e.*, count(*) over () as matched
              from empty_ones e
        SQL;

        $bindings = [
            'all' => $only === null,
            'only' => $only ?? 0,
        ];

        if ($search !== '') {
            // ⚠️ THE WILDCARDS ARE ESCAPED, the rule this section states
            // everywhere it takes a term.
            $sql .= ' where e.name ilike :term';
            $bindings['term'] = '%' . addcslashes($search, '%_\\') . '%';
        }

        // ⚠️ THE ID BREAKS THE TIE. `tenants.name` is a plain string and two
        // customers may both be called Acme, so a LIMIT over the name alone
        // lets the database choose which of them makes the cut — and the row
        // an operator is looking at has to be the row the button acts on.
        $sql .= ' order by e.name, e.id limit ' . ($only === null ? self::LIMIT : 1);

        if ($only === null && $offset > 0) {
            $sql .= ' offset ' . (int) $offset;
        }

        return array_map(
            fn (object $row): array => [
                'matched' => (int) $row->matched,
                'id' => (int) $row->id,
                'name' => (string) $row->name,
                'plan' => (string) $row->plan,
                'created' => $row->created_at,
                'due' => $row->delete_after,
                // ⚠️ NAMED, BECAUSE THE HINT BESIDE A DANGLING ROW IS AN
                // INSTRUCTION. "Finish that erasure from the console" is
                // actionable only if the page says whose.
                'person' => $row->personal_for_user_id === null ? null : (int) $row->personal_for_user_id,
                'members' => (int) $row->members,
                'spaces' => (int) $row->spaces,
                'tasks' => (int) $row->tasks,
                'reason' => $this->reason((int) $row->suspended, (int) $row->dangling > 0),
            ],
            DB::connection(Reporting::CONNECTION)->select($sql, $bindings)
        );
    }

    /**
     * Which of the three this workspace is.
     *
     * ⚠️ SUSPENDED WINS OVER EVERY OTHER ANSWER, and the order is the whole
     * safety of this page: a workspace with one deleted member and one
     * suspended one is one somebody comes back to.
     *
     * @param int $suspended
     * @param bool $dangling
     * @return string
     */
    private function reason(int $suspended, bool $dangling): string
    {
        if ($suspended > 0) {
            return self::REASON_SUSPENDED;
        }

        return $dangling ? self::REASON_DANGLING : self::REASON_NOBODY;
    }
}
