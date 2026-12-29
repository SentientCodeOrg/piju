<?php

namespace App\Services;

use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\DB;

/**
 * The product's own size: every workspace at once.
 *
 * ⚠️ THIS IS THE QUESTION THE USAGE PAGE COULD NOT ANSWER. Everything on it is
 * read inside {@see Reporting::asWorkspace()} — one workspace at a time,
 * chosen in a picker — so "how big is this product" meant choosing every
 * customer in turn and adding up by hand. The numbers here are the sums that
 * exercise was reaching for.
 *
 * ⚠️ ONE READ ACROSS EVERY TENANT, NOT A LOOP OVER `asWorkspace()`. Setting
 * the context per workspace and counting is N round trips that grow with the
 * customer list, and the per-workspace policies would then be doing work
 * whose whole purpose is to be undone by the sum.
 *
 * ⚠️ AND IT IS `pgsql_reporting`, WHICH IS THE ONLY ROLE THAT MAY. That role
 * reads across tenants and cannot write — AGENTS.md's table of three — and it
 * is the same connection the AI spend page and the workspace picker already
 * use for exactly this. The application role would answer for the tenants the
 * reader happens to belong to and call that the product.
 *
 * ⚠️ COUNTS AND BYTES, PLUS WORKSPACE NAMES. No task title, no space name,
 * no file name, no address — the contract {@see TaskUsageReport} states, with
 * the one addition this page's own picker already makes: a superadmin choosing
 * a workspace sees its name, so a table ranking workspaces by size may
 * name them too.
 */
final class ProductTotals
{
    /**
     * How many workspaces the "biggest" table lists.
     *
     * ⚠️ A FIXED FIVE, NOT A QUERY PARAMETER. The bound on what this page
     * discloses is the length of the list, so it belongs here rather than in a
     * URL — the same reasoning {@see TaskUsageReport::HEAVIEST} gives for its
     * ten file names.
     */
    public const BIGGEST = 5;

    /**
     * Every workspace, every person, and everything they have made.
     *
     * ⚠️ SOFT-DELETED ROWS ARE LEFT OUT, and that is what makes these agree
     * with the per-workspace page. `deleted_at` is how this schema retires a
     * space and a task; counting them would report a product bigger than
     * anything anybody can open. A file has no such column — it goes when its
     * task does, which is why it is counted through one.
     *
     * ⚠️ AN WORKSPACE SCHEDULED FOR DELETION IS STILL COUNTED. It keeps
     * working normally for its grace period — the Danger dialog says so — and a
     * total that dropped it the moment the button was pressed would disagree
     * with every screen its people are still using.
     *
     * @return array{workspaces: int, people: int, spaces: int, tasks: int, tasks_open: int, files: int, files_bytes: int}
     */
    public function totals(): array
    {
        $tenants = (int) $this->read('tenants')->count();

        // ⚠️ DISTINCT PEOPLE, NOT MEMBERSHIP ROWS. Somebody in four
        // workspaces is one person, and `tenant_users` has four rows for
        // them — a count of that table is a headline that grows every time an
        // existing customer invites an existing user.
        $people = (int) $this->read('tenant_users')->distinct()->count('user_id');

        $spaces = (int) $this->read('spaces')->whereNull('deleted_at')->count();

        $tasks = $this->read('tasks')->whereNull('deleted_at');

        // ⚠️ FILES ARE SCOPED THROUGH THEIR TASK, WHICH IS WHERE THE DELETE
        // LIVES. `attachments` carries no `deleted_at` of its own — a file
        // goes when its task does — so counting the table flat reports storage
        // for work nobody can open, and disagrees with the per-workspace
        // page, which reaches them the same way.
        $fileRow = $this->read('attachments')
            ->where(fn ($owner) => $owner
                ->whereIn('task_id', $this->read('tasks')->whereNull('deleted_at')->select('id'))
                ->orWhereIn('note_id', $this->read('notes')->whereNull('deleted_at')->select('id')))
            ->selectRaw('COUNT(*) as tally')
            ->selectRaw('COALESCE(SUM(size_bytes), 0) as bytes')
            ->first();

        return [
            'workspaces' => $tenants,
            'people' => $people,
            'spaces' => $spaces,
            'tasks' => (int) (clone $tasks)->count(),
            'tasks_open' => (int) (clone $tasks)->whereNull('completed_at')->count(),
            'files' => (int) ($fileRow->tally ?? 0),
            'files_bytes' => (int) ($fileRow->bytes ?? 0),
        ];
    }

    /**
     * Signups and interactive sign-ins over 7 and 30 days.
     *
     * ⚠️ `last_login_at` ONLY, which a token or the phone never updates, so
     * "signed in" is a person at a browser, not "active".
     *
     * @return array{signups_7d: int, signups_30d: int, signed_in_7d: int, signed_in_30d: int}
     */
    public function recent(): array
    {
        $week = now()->subDays(7);
        $month = now()->subDays(30);

        $row = $this->read('users')
            ->selectRaw('count(*) filter (where created_at >= ?) as signups_7d', [$week])
            ->selectRaw('count(*) filter (where created_at >= ?) as signups_30d', [$month])
            ->selectRaw('count(*) filter (where last_login_at >= ?) as signed_in_7d', [$week])
            ->selectRaw('count(*) filter (where last_login_at >= ?) as signed_in_30d', [$month])
            ->first();

        return [
            'signups_7d' => (int) $row->signups_7d,
            'signups_30d' => (int) $row->signups_30d,
            'signed_in_7d' => (int) $row->signed_in_7d,
            'signed_in_30d' => (int) $row->signed_in_30d,
        ];
    }

    /**
     * The workspaces carrying the most, biggest first.
     *
     * ⚠️ RANKED BY TASKS AND NOT BY BYTES, because tasks are what this product
     * is. A ranking by disk puts whoever attached a video at the top of a table
     * headed "the biggest customers", which is a different and much less
     * interesting fact — the bytes are a column here, beside the measure.
     *
     * ⚠️ EVERY WORKSPACE HAS A ROW, INCLUDING AN EMPTY ONE. The measures are
     * correlated subqueries, which answer zero rather than dropping the tenant
     * — a join would rank only the customers who have started, and the ones who
     * have not are the interesting half of "who is using this".
     *
     * @param int $limit
     * @return array<int, array{id: int, name: string, plan: string, people: int, spaces: int, tasks: int, files: int, files_bytes: int}>
     */
    public function biggest(int $limit = self::BIGGEST): array
    {
        // ⚠️ SUBQUERIES PER MEASURE, NOT FOUR JOINS ON ONE ROW. Joining
        // `tasks`, `spaces`, `attachments` and `tenant_users` together
        // multiplies their rows against each other, and every count on the
        // result is that product rather than the tally — the classic fan-out,
        // which is silent and always too big.
        $rows = DB::connection(Reporting::CONNECTION)
            ->table('tenants as t')
            ->selectRaw('t.id, t.name, t.plan')
            ->selectSub(
                DB::connection(Reporting::CONNECTION)->table('tenant_users')
                    ->selectRaw('count(*)')->whereColumn('tenant_id', 't.id'),
                'people'
            )
            ->selectSub(
                DB::connection(Reporting::CONNECTION)->table('spaces')
                    ->selectRaw('count(*)')->whereNull('deleted_at')->whereColumn('tenant_id', 't.id'),
                'spaces'
            )
            ->selectSub(
                DB::connection(Reporting::CONNECTION)->table('tasks')
                    ->selectRaw('count(*)')->whereNull('deleted_at')->whereColumn('tenant_id', 't.id'),
                'tasks'
            )
            ->selectSub($this->filesOf('count(*)'), 'files')
            ->selectSub($this->filesOf('coalesce(sum(size_bytes), 0)'), 'files_bytes')
            ->orderByDesc('tasks')
            // ⚠️ A SECOND KEY, BECAUSE THE FIRST TIES CONSTANTLY. Every
            // workspace with no tasks scores zero, and an ORDER BY with one
            // key leaves those in whatever order the plan happened to produce —
            // so the "biggest five" changed between two loads of the same page.
            ->orderBy('t.id')
            ->limit(max(1, $limit))
            ->get();

        return $rows->map(static fn (object $row): array => [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'plan' => (string) $row->plan,
            'people' => (int) $row->people,
            'spaces' => (int) $row->spaces,
            'tasks' => (int) $row->tasks,
            'files' => (int) $row->files,
            'files_bytes' => (int) $row->files_bytes,
        ])->all();
    }

    /**
     * One workspace's files, reached through its live tasks.
     *
     * ⚠️ THE TENANT IS NAMED ON BOTH TABLES. `attachments.tenant_id` is what
     * the outer row is being counted for; the join to `tasks` is what excludes
     * a file whose task is deleted. Narrowing only the inner table would count
     * this workspace's files against every workspace's live tasks.
     *
     * @param string $measure
     * @return \Illuminate\Database\Query\Builder
     */
    private function filesOf(string $measure)
    {
        return DB::connection(Reporting::CONNECTION)->table('attachments as a')
            ->selectRaw($measure)
            ->whereColumn('a.tenant_id', 't.id')
            ->where(fn ($owner) => $owner
                ->whereExists(function ($task): void {
                    $task->selectRaw('1')
                        ->from('tasks as tk')
                        ->whereColumn('tk.id', 'a.task_id')
                        ->whereNull('tk.deleted_at');
                })
                // A live note's files count too (`attachments_one_owner`).
                ->orWhereExists(function ($note): void {
                    $note->selectRaw('1')
                        ->from('notes as nt')
                        ->whereColumn('nt.id', 'a.note_id')
                        ->whereNull('nt.deleted_at');
                }));
    }

    /**
     * @param string $table
     * @return \Illuminate\Database\Query\Builder
     */
    private function read(string $table)
    {
        return DB::connection(Reporting::CONNECTION)->table($table);
    }
}
