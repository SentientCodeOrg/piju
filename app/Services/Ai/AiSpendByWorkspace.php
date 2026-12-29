<?php

namespace App\Services\Ai;

use App\Services\System\Pager;
use App\Services\WorkspacePicker;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * What AI assist has cost, workspace by workspace.
 *
 * ⚠️ READ OVER THE REPORTING ROLE, which is the point. `ai_usage` is
 * tenant-scoped, so through the application connection a superadmin sees the
 * workspaces they happen to belong to and nothing else — a page built on
 * that would list one bill and call it the total. `piju_reporting` reads
 * across every tenant and cannot write, which is exactly the shape of this
 * question. Nothing here is passed on to a write.
 *
 * ⚠️ EVERY WORKSPACE THAT MATCHES IS A ROW, spending or not — a list of the
 * ones that have spent is a list with the free-riders missing, and "which
 * workspaces have never used this" is half of what the page is for. But it
 * is the ones that MATCH, not all of them: this used to be a left join over
 * the whole `tenants` table with no bound, and `tenants` grows with
 * REGISTRATIONS rather than with customers, because every signup mints a
 * personal tenant. Ten thousand accounts drew ten thousand rows and summed
 * them in PHP.
 *
 * ⚠️ THE TIER, THE SEARCH AND THE CAP ARE {@see WorkspacePicker}'S, the same
 * ones the workspace picker on /system/usage offers — not a second set. This
 * table cannot use `offer()` (it aggregates `ai_usage` and orders by the bill,
 * not by the name), so it borrows the predicates through
 * {@see WorkspacePicker::constrain()} and nothing else.
 *
 * ⚠️ AND THE CARDS ARE NOT THE ROWS. {@see totals()} aggregates in SQL over
 * every workspace, so filtering or capping the table cannot quietly shrink
 * the product-wide figures above it. They were summed from the rows, which
 * was correct only for as long as the rows were everything.
 *
 * @package App\Services\Ai
 */
final class AiSpendByWorkspace
{
    private const CONNECTION = 'pgsql_reporting';

    /**
     * The workspaces matching the filter, biggest bill this month first,
     * capped at {@see WorkspacePicker::LIMIT}.
     *
     * The cap keeps the top of the order, so what it drops is the tail of the
     * cheapest — and {@see matches()} says how many were dropped.
     *
     * @param string $tier   One of {@see WorkspacePicker::tiers()} — a plan, or "all".
     * @param string $search What {@see WorkspacePicker::search()} answered.
     * @return array<int, array{
     *   tenant_id: int, name: string, plan: string, is_personal: bool,
     *   owner_email: string|null,
     *   calls_month: int, input_tokens_month: int, output_tokens_month: int,
     *   usd_month: float, usd_all_time: float, last_used_at: string|null
     * }>
     */
    public function rows(string $tier = WorkspacePicker::DEFAULT_TIER, string $search = '', int $offset = 0): array
    {
        $monthStart = $this->monthStart();

        // `created_at` is timestamptz, so the bound instant compares
        // absolutely whatever the session's time zone is — no clock arithmetic
        // of the kind AiUsage has to do for its own reads.
        //
        // ⚠️ `owner` RATHER THAN THE PICKER'S OWN `u`, which is `ai_usage`
        // here. Same LEFT join and same reason as WorkspacePicker::select():
        // `personal_for_user_id` carries no foreign key, so a deleted account
        // leaves a personal tenant pointing at nothing.
        $query = DB::connection(self::CONNECTION)
            ->table('tenants as t')
            ->leftJoin('ai_usage as u', 'u.tenant_id', '=', 't.id')
            ->leftJoin('users as owner', 'owner.id', '=', 't.personal_for_user_id')
            ->selectRaw('t.id AS tenant_id, t.name, t.plan, t.personal_for_user_id, owner.email AS owner_email')
            ->selectRaw('COUNT(u.id) FILTER (WHERE u.created_at >= ?) AS calls_month', [$monthStart])
            ->selectRaw('COALESCE(SUM(u.input_tokens) FILTER (WHERE u.created_at >= ?), 0) AS input_tokens_month', [$monthStart])
            ->selectRaw('COALESCE(SUM(u.output_tokens) FILTER (WHERE u.created_at >= ?), 0) AS output_tokens_month', [$monthStart])
            ->selectRaw('COALESCE(SUM(u.cost_usd) FILTER (WHERE u.created_at >= ?), 0) AS usd_month', [$monthStart])
            ->selectRaw('COALESCE(SUM(u.cost_usd), 0) AS usd_all_time')
            ->selectRaw('MAX(u.created_at) AS last_used_at');

        // ⚠️ THE FILTER GOES IN THE WHERE, not in a HAVING and not in PHP: it
        // has to cut the rows the aggregate is built over, or the cap below
        // would be a cap on a set that was already the whole table.
        WorkspacePicker::constrain($query, $tier, $search, 't', 'owner');

        $rows = $query
            ->groupBy('t.id', 't.name', 't.plan', 't.personal_for_user_id', 'owner.email')
            ->orderByDesc('usd_month')
            ->orderBy('t.name')
            ->orderBy('t.id')
            ->offset($offset)
            ->limit(Pager::PER_PAGE)
            ->get();

        return $rows->map(static fn (object $row): array => [
            'tenant_id' => (int) $row->tenant_id,
            'name' => (string) $row->name,
            'plan' => (string) $row->plan,
            'is_personal' => $row->personal_for_user_id !== null,
            'owner_email' => $row->owner_email === null ? null : (string) $row->owner_email,
            'calls_month' => (int) $row->calls_month,
            'input_tokens_month' => (int) $row->input_tokens_month,
            'output_tokens_month' => (int) $row->output_tokens_month,
            'usd_month' => (float) $row->usd_month,
            'usd_all_time' => (float) $row->usd_all_time,
            'last_used_at' => $row->last_used_at === null ? null : (string) $row->last_used_at,
        ])->all();
    }

    /**
     * How many workspaces the filter matches, before the cap.
     *
     * What the page needs to say "showing 100 of 12,431" — a cap nobody is
     * told about is indistinguishable from a product with a hundred customers.
     *
     * @param string $tier
     * @param string $search
     * @return int
     */
    public function matches(string $tier = WorkspacePicker::DEFAULT_TIER, string $search = ''): int
    {
        $query = DB::connection(self::CONNECTION)
            ->table('tenants as t')
            ->leftJoin('users as owner', 'owner.id', '=', 't.personal_for_user_id');

        WorkspacePicker::constrain($query, $tier, $search, 't', 'owner');

        return (int) $query->count();
    }

    /**
     * The whole product, aggregated in SQL.
     *
     * ⚠️ DELIBERATELY IGNORES THE FILTER AND THE CAP. The heading over these
     * says "the whole product", and it has to keep being true of a page that
     * is showing one search's worth of rows. Summing the rows — which is what
     * this did — made the cards agree with the table by making them both
     * wrong the moment the table stopped being everything.
     *
     * @return array{usd_month: float, usd_all_time: float, calls_month: int, workspaces_month: int}
     */
    public function totals(): array
    {
        $monthStart = $this->monthStart();

        // One pass over `ai_usage`. `workspaces_month` counts distinct
        // tenants that CALLED, so it needs no join to `tenants` — a row of
        // usage cannot exist without one.
        $row = DB::connection(self::CONNECTION)
            ->table('ai_usage')
            ->selectRaw('COALESCE(SUM(cost_usd) FILTER (WHERE created_at >= ?), 0) AS usd_month', [$monthStart])
            ->selectRaw('COALESCE(SUM(cost_usd), 0) AS usd_all_time')
            ->selectRaw('COUNT(*) FILTER (WHERE created_at >= ?) AS calls_month', [$monthStart])
            ->selectRaw('COUNT(DISTINCT tenant_id) FILTER (WHERE created_at >= ?) AS workspaces_month', [$monthStart])
            ->first();

        return [
            'usd_month' => (float) ($row->usd_month ?? 0),
            'usd_all_time' => (float) ($row->usd_all_time ?? 0),
            'calls_month' => (int) ($row->calls_month ?? 0),
            'workspaces_month' => (int) ($row->workspaces_month ?? 0),
        ];
    }

    /** The first instant of this month, on the application's clock. */
    private function monthStart(): string
    {
        return Carbon::now()->startOfMonth()->toIso8601String();
    }
}
