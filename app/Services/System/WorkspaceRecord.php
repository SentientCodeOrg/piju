<?php

namespace App\Services\System;

use App\Services\OrphanedWorkspaces;
use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * One workspace, whole — for System › Workspaces.
 *
 * ⚠️ THE LIST NEXT DOOR SHOWS ONLY THE ORPHANS, AND THAT IS ITS JOB. A
 * workspace nobody is in is a state no other screen can see, so
 * {@see OrphanedWorkspaces} is deliberately narrow. It left the ordinary
 * question — open workspace 42, who is in it, what plan, is a clock running,
 * what is it costing — with no page at all: the Usage picker drills into
 * COUNTS, and everything else about a company was a shell.
 *
 * ⚠️ EVERY READ IS OVER `pgsql_reporting`, WHICH CANNOT WRITE, for the reason
 * {@see Reporting} states: a superadmin belongs to none of these workspaces,
 * so the application connection answers for the reader's own memberships and
 * a page built on it would describe the wrong company without ever being
 * empty.
 *
 * ⚠️ AND THE COUNTS ARE PLAIN `WHERE tenant_id` RATHER THAN
 * `Reporting::asWorkspace()`. That helper exists to run the PRODUCT'S OWN
 * reports — code that asks `app.tenant_id` for which workspace it is about —
 * as one workspace; these queries name the workspace themselves, and moving
 * the default connection for them would flush the request's access memo twice
 * to answer questions that never consult it.
 *
 * @package App\Services\System
 */
final class WorkspaceRecord
{
    use CapsItsLists;

    /** Rows drawn at most in any one of the lists below. */
    private const LIMIT = 50;

    /**
     * Tables counted for the work summary, as table => the column holding the
     * workspace. Every one of them is tenant-protected, which is why this
     * reads over reporting at all.
     */
    private const COUNTS = [
        'spaces' => 'tenant_id',
        'tasks' => 'tenant_id',
        'notes' => 'tenant_id',
        'attachments' => 'tenant_id',
        'time_entries' => 'tenant_id',
        'labels' => 'tenant_id',
    ];

    public function __construct(private readonly OrphanedWorkspaces $orphans)
    {
    }

    /**
     * Everything the page draws, or null if there is no such workspace.
     *
     * @param int $tenantId
     * @return array<string, mixed>|null
     */
    public function find(int $tenantId): ?array
    {
        if ($tenantId <= 0) {
            return null;
        }

        $row = DB::connection(Reporting::CONNECTION)
            ->table('tenants as t')
            ->leftJoin('users as owner', 'owner.id', '=', 't.personal_for_user_id')
            ->where('t.id', $tenantId)
            ->first([
                't.id', 't.name', 't.plan', 't.created_at', 't.delete_after',
                't.personal_for_user_id', 't.max_teams', 't.max_admins', 't.upload_quota_bytes',
                't.waiver_status', 't.waiver_until', 't.waiver_decided_at', 't.waiver_note',
                'owner.email as owner_email',
            ]);

        if ($row === null) {
            return null;
        }

        $people = $this->people($tenantId);
        $teams = $this->teams($tenantId);

        return [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'plan' => (string) $row->plan,
            'personal' => $row->personal_for_user_id !== null,
            'owner_email' => $row->owner_email === null ? null : (string) $row->owner_email,
            'created' => $row->created_at,
            'delete_after' => $row->delete_after,
            'max_teams' => (int) $row->max_teams,
            'max_admins' => (int) $row->max_admins,
            'upload_quota_bytes' => (int) $row->upload_quota_bytes,
            'waiver' => [
                'status' => $row->waiver_status === null ? null : (string) $row->waiver_status,
                'until' => $row->waiver_until,
                'decided_at' => $row->waiver_decided_at,
                'note' => $row->waiver_note === null ? null : (string) $row->waiver_note,
            ],
            'people' => $people[0],
            'teams' => $teams[0],
            // See CapsItsLists: this page is read before somebody decides to
            // wind a company up, so a list cut short has to say so.
            'capped' => ['people' => $people[1], 'teams' => $teams[1]],
            'counts' => $this->counts($tenantId),
            'ai' => $this->ai($tenantId),
            // ⚠️ ASKED HERE SO THE PAGE CAN SAY WHETHER ITS BUTTONS WILL WORK.
            // Winding a workspace up from this section is refused for one that
            // somebody can still reach — see SystemWorkspacesController — and a
            // button drawn regardless is a refusal discovered by typing a name.
            'orphan_reason' => $this->orphans->reasonFor($tenantId),
        ];
    }

    /**
     * Who is in it, with the two suspensions kept apart.
     *
     * ⚠️ TWO DIFFERENT SUSPENSIONS, AND MERGING THEM WOULD BE A LIE. `is_active`
     * is the PRODUCT's — they cannot sign in anywhere — and `suspended_at` is
     * this one company's, which leaves the account working everywhere else.
     * The People page of a workspace writes the second; /system/users writes
     * the first.
     *
     * @param int $tenantId
     * @return array{0: array<int, array<string, mixed>>, 1: bool}
     */
    private function people(int $tenantId): array
    {
        $rows = DB::connection(Reporting::CONNECTION)
            ->table('tenant_users as tu')
            ->join('users as u', 'u.id', '=', 'tu.user_id')
            ->where('tu.tenant_id', $tenantId)
            ->orderByRaw("case when tu.role = 'admin' then 0 else 1 end")
            ->orderBy('u.email')
            ->limit(self::LIMIT + 1)
            ->get(['u.id', 'u.email', 'u.name', 'u.full_name', 'u.is_active', 'u.last_login_at', 'tu.role', 'tu.suspended_at']);

        return $this->capAt(self::LIMIT, $rows, static fn (object $r): array => [
            'id' => (int) $r->id,
            'name' => (string) ($r->full_name ?: $r->name),
            'email' => (string) $r->email,
            'role' => (string) $r->role,
            'active' => (bool) $r->is_active,
            'suspended_at' => $r->suspended_at,
            'last_login' => $r->last_login_at,
        ]);
    }

    /**
     * The teams in it, with how many people are on each.
     *
     * @param int $tenantId
     * @return array{0: array<int, array<string, mixed>>, 1: bool}
     */
    private function teams(int $tenantId): array
    {
        $rows = DB::connection(Reporting::CONNECTION)
            ->table('teams as te')
            ->leftJoin('team_members as tm', 'tm.team_id', '=', 'te.id')
            ->where('te.tenant_id', $tenantId)
            ->groupBy('te.id', 'te.name', 'te.archived_at')
            ->orderBy('te.name')
            ->limit(self::LIMIT + 1)
            ->get(['te.id', 'te.name', 'te.archived_at', DB::raw('count(tm.id) as people')]);

        return $this->capAt(self::LIMIT, $rows, static fn (object $r): array => [
            'id' => (int) $r->id,
            'name' => (string) $r->name,
            'people' => (int) $r->people,
            'archived' => $r->archived_at !== null,
        ]);
    }

    /**
     * How much is in it.
     *
     * ⚠️ SOFT-DELETED ROWS ARE COUNTED SEPARATELY WHERE THERE ARE ANY. A board
     * in the bin is still a board somebody put work into, and a single number
     * that quietly folded the two together would say a workspace is emptier
     * than it is on the one screen somebody decides to wind it up from.
     *
     * @param int $tenantId
     * @return array<string, int>
     */
    private function counts(int $tenantId): array
    {
        $reporting = DB::connection(Reporting::CONNECTION);
        $counts = [];

        foreach (self::COUNTS as $table => $column) {
            if (!Schema::hasTable($table) || !Schema::hasColumn($table, $column)) {
                continue;
            }

            $query = $reporting->table($table)->where($column, $tenantId);

            if (Schema::hasColumn($table, 'deleted_at')) {
                $counts[$table . '_binned'] = (int) (clone $query)->whereNotNull('deleted_at')->count();
                $query->whereNull('deleted_at');
            }

            $counts[$table] = (int) $query->count();
        }

        // ⚠️ BOTH COLUMNS GUARDED, as every count in the loop above guards its
        // own. Naming `deleted_at` here while checking only `completed_at`
        // would take the whole page down with an undefined-column error on a
        // schema where one landed without the other, rather than dropping the
        // single card it belongs to — which is the point of the guards.
        if (Schema::hasTable('tasks') && Schema::hasColumn('tasks', 'completed_at')) {
            $open = $reporting->table('tasks')
                ->where('tenant_id', $tenantId)
                ->whereNull('completed_at');

            if (Schema::hasColumn('tasks', 'deleted_at')) {
                $open->whereNull('deleted_at');
            }

            $counts['tasks_open'] = (int) $open->count();
        }

        // ⚠️ `size_bytes`, WHICH IS WHAT THE COLUMN IS CALLED. A guarded
        // count over a column that does not exist answers zero rather than
        // erroring, so a misremembered name here is a workspace reported as
        // holding no files at all.
        if (Schema::hasTable('attachments') && Schema::hasColumn('attachments', 'size_bytes')) {
            $counts['files_bytes'] = (int) $reporting->table('attachments')
                ->where('tenant_id', $tenantId)
                ->sum('size_bytes');
        }

        return $counts;
    }

    /**
     * What AI assist has cost this workspace — the same table
     * {@see \App\Services\Ai\AiSpendByWorkspace} totals across every one.
     *
     * @param int $tenantId
     * @return array{usd_all_time: float, usd_month: float, calls_month: int, last_used_at: mixed}
     */
    private function ai(int $tenantId): array
    {
        if (!Schema::hasTable('ai_usage')) {
            return ['usd_all_time' => 0.0, 'usd_month' => 0.0, 'calls_month' => 0, 'last_used_at' => null];
        }

        $month = now()->startOfMonth();

        $row = DB::connection(Reporting::CONNECTION)
            ->table('ai_usage')
            ->where('tenant_id', $tenantId)
            ->selectRaw('coalesce(sum(cost_usd), 0) as usd_all_time')
            ->selectRaw('coalesce(sum(cost_usd) filter (where created_at >= ?), 0) as usd_month', [$month])
            ->selectRaw('count(*) filter (where created_at >= ?) as calls_month', [$month])
            ->selectRaw('max(created_at) as last_used_at')
            ->first();

        return [
            'usd_all_time' => (float) ($row->usd_all_time ?? 0),
            'usd_month' => (float) ($row->usd_month ?? 0),
            'calls_month' => (int) ($row->calls_month ?? 0),
            'last_used_at' => $row->last_used_at ?? null,
        ];
    }
}
