<?php

/**
 * System › AI spend by workspace — superadmins only.
 *
 * ⚠️ THE ONE SCREEN THAT READS ACROSS EVERY WORKSPACE, through the
 * reporting role rather than the request's connection; see
 * {@see \App\Services\Ai\AiSpendByWorkspace} for why the request's own
 * connection would answer with the reader's memberships and call it the
 * product. The route carries the `superadmin` middleware; the tab is offered
 * to nobody else (TasksNavigation::superadminOnly()).
 *
 * ⚠️ NOTHING HERE IS A WAY IN. A workspace's name, its plan, and numbers.
 * No task, no prompt, no person — the AI call's text is never stored, and this
 * page adds nothing that would make a row a door.
 *
 * ⚠️ THE TABLE IS FILTERED AND CAPPED, THE CARDS ARE NOT. `tenants` holds a
 * row per REGISTRATION, so the list has to be narrowed to be readable; the
 * product-wide figures come from their own SQL and describe every
 * workspace whatever the table is showing. The tier, the search and the cap
 * are {@see \App\Services\WorkspacePicker}'s — the same ones the
 * workspace picker on /system/usage offers, deliberately not a second set —
 * and the page states the cap when it bites, through {@see \App\Services\System\Pager}.
 *
 * ⚠️ EVERY SENTENCE IS BUILT HERE, NOT IN THE BROWSER. This is a
 * `RendersSystemScreen` page: `resources/js/ui/system/AiUsageView.tsx` reads
 * no translator and formats no number or date — `__()`/`trans_choice()` and
 * `App\Support\Formatter` finish every string and every figure below, and
 * `Inertia\Response` carries them as props. See
 * docs/handbook/frontend/react.md for the rule this follows.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Services\Ai\AiSpendByWorkspace;
use App\Services\System\Pager;
use App\Services\WorkspacePicker;
use App\Support\Formatter;
use App\Support\Tenancy\Plans;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Inertia\Response as InertiaResponse;

class AiUsageController extends Controller
{
    use RendersSystemScreen;

    /**
     * GET /system/ai-usage
     *
     * @param Request $request
     * @param AiSpendByWorkspace $spend
     * @param WorkspacePicker $picker
     * @return InertiaResponse
     */
    public function show(Request $request, AiSpendByWorkspace $spend, WorkspacePicker $picker): InertiaResponse
    {
        // Both guarded rather than cast — `?tier[]=` and `?q[]=` hand back
        // arrays, and the picker treats anything that is not a string as
        // nothing asked for.
        $tier = WorkspacePicker::tier($request->query('tier'));
        $search = WorkspacePicker::search($request->query('q'));

        $matched = $spend->matches($tier, $search);

        $pager = Pager::from($request->query('page'), $matched);

        $rows = $spend->rows($tier, $search, $pager->offset());

        // ⚠️ NOT `$spend->totals($rows)` ANY MORE. These are the product's,
        // read in SQL, so a search that shows four rows still reports what
        // AI assist costs across every workspace.
        $totals = $spend->totals();

        // The same counts the Usage page draws, against the same search.
        $tierCounts = $picker->counts($search);

        $usd = static fn (float $amount): string => '$' . Formatter::number($amount, 2);
        $count = static fn (int $n): string => Formatter::number($n, 0);

        return $this->systemScreen($request, 'System/AiUsage', __('app.ai_usage'), [
            'dateline' => __('app.ai_usage_dateline'),
            'note' => __('app.ai_usage_note'),
            'totals' => [
                ['label' => __('app.ai_usage_month'), 'value' => $usd($totals['usd_month'])],
                ['label' => __('app.ai_usage_all_time'), 'value' => $usd($totals['usd_all_time'])],
                ['label' => __('app.ai_usage_calls'), 'value' => $count($totals['calls_month'])],
                ['label' => __('app.ai_usage_workspaces_active'), 'value' => $count($totals['workspaces_month'])],
            ],
            'rows' => array_map(static fn (array $row): array => self::rowProps($row, $usd, $count), $rows),
            'matched' => $matched,
            'pager' => $pager->props('/system/ai-usage', ['q' => $search, 'tier' => $tier]),
            'tier' => $tier,
            'tiers' => array_map(static fn (string $option): array => [
                'value' => $option,
                'label' => __('app.usage_tier_option', [
                    'name' => $option === WorkspacePicker::TIER_ALL
                        ? __('app.usage_tier_all')
                        : __(Plans::label($option)),
                    'count' => $tierCounts[$option] ?? 0,
                ]),
            ], WorkspacePicker::tiers()),
            'search' => $search,
            // ⚠️ CHOSEN EXACTLY AS THE BLADE PARTIAL CHOSE — a search or a
            // non-default plan that matches nothing says so specifically
            // (`usage_workspace_none`); an empty product says the other
            // thing (`ai_usage_empty`).
            'emptyMessage' => $matched === 0 && ($search !== '' || $tier !== WorkspacePicker::DEFAULT_TIER)
                ? __('app.usage_workspace_none')
                : __('app.ai_usage_empty'),
            'labels' => [
                'productHeading' => __('app.ai_usage_product_heading'),
                'workspacesHeading' => __('app.ai_usage_heading'),
                'tierLabel' => __('app.usage_tier_label'),
                'searchPlaceholder' => __('app.usage_workspace_search'),
                'go' => __('app.usage_workspace_go'),
                'never' => __('app.ai_usage_never'),
                'colWorkspace' => __('app.ai_usage_col_workspace'),
                'colPlan' => __('app.ai_usage_col_plan'),
                'colCalls' => __('app.ai_usage_col_calls'),
                'colTokensIn' => __('app.ai_usage_col_tokens_in'),
                'colTokensOut' => __('app.ai_usage_col_tokens_out'),
                'colMonth' => __('app.ai_usage_col_month'),
                'colAllTime' => __('app.ai_usage_col_all_time'),
                'colLastUsed' => __('app.ai_usage_col_last_used'),
                'pagerPrevious' => __('app.system_pager_previous'),
                'pagerNext' => __('app.system_pager_next'),
            ],
        ]);
    }

    /**
     * One workspace row, in the shape `AiUsageView.tsx` draws — every
     * sentence already translated, every figure already formatted, `idle`
     * already decided.
     *
     * @param array<string, mixed> $row One row of {@see AiSpendByWorkspace::rows()}.
     * @param Closure(float): string $usd
     * @param Closure(int): string $count
     * @return array<string, mixed>
     */
    private static function rowProps(array $row, Closure $usd, Closure $count): array
    {
        return [
            'key' => $row['tenant_id'],
            'name' => $row['name'],
            'isPersonal' => $row['is_personal'],
            'personalChip' => __('app.usage_tier_personal_one'),
            'ownerEmail' => $row['owner_email'],
            // ⚠️ THE CATALOGUE WORDS THE PLAN, not the raw value. /system/usage
            // draws the same chip beside this table, and it words it the same
            // way — two pages spelling `workspace` two ways is the second
            // vocabulary the picker exists to avoid.
            'planChip' => __(Plans::label($row['plan'])),
            'calls' => $count($row['calls_month']),
            'tokensIn' => $count($row['input_tokens_month']),
            'tokensOut' => $count($row['output_tokens_month']),
            'usdMonth' => $usd($row['usd_month']),
            'usdAllTime' => $usd($row['usd_all_time']),
            // ⚠️ THE DATE, TRANSLATED; THE CLOCK, THIS READER'S OWN — a fixed
            // 'H:i' inside `translatedFormat()` drew 24h for every superadmin
            // whatever their own preference said (plan §4).
            'lastUsed' => $row['last_used_at'] === null
                ? null
                : (static function () use ($row): string {
                    $at = Carbon::parse($row['last_used_at']);

                    return $at->translatedFormat('j M Y') . ', ' . Formatter::clock($at->format('H:i'));
                })(),
            // ⚠️ QUIET WHERE THERE IS NOTHING TO SAY. A workspace that has
            // never called is a row of zeros, and a page of bold zeros reads
            // as a bug — `ai-usage-body.blade.php`'s own
            // `tasks-usage-row--idle` class dimmed exactly this row.
            'idle' => $row['usd_all_time'] <= 0,
        ];
    }
}
