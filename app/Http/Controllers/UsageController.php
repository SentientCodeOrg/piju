<?php

/**
 * Task Usage Controller
 *
 * The instance's own use of the product: how many spaces exist, how much work is
 * on them, and what each person's share of it is.
 *
 * ⚠️ SUPERADMIN-ONLY, enforced by the route's `superadmin` middleware. This is
 * the one screen in Tasks that counts across spaces its reader cannot open — a
 * private space is closed to superadmins like everybody else, and the page
 * answers the different question of whether the product is being used at all.
 *
 * ⚠️ COUNTS, DATES AND NAMES OF PEOPLE. No space name, no task title, no id
 * that could be pasted into a URL. {@see \App\Services\TaskUsageReport}
 * holds that contract and `TaskUsageReportTest` asserts it; this controller
 * hands `System/Usage` a payload of finished strings — every sentence built
 * with `__()`/`trans_choice()`, every number and date through
 * `App\Support\Formatter` — and the view formats nothing of its own.
 *
 * ⚠️ PLUS TEN FILE NAMES, which is the report's one deliberate exception —
 * see `TaskUsageReport::heaviestFiles()`. This controller asks for it with NO
 * arguments on purpose: the length of that list is the bound on the
 * disclosure, so it is the service's to set and never the query string's.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Services\Admin\AvatarService;
use App\Services\AttachmentPreview;
use App\Services\PersonInitials;
use App\Services\ProductTotals;
use App\Services\SpaceFileLister;
use App\Services\TaskUsageReport;
use App\Services\WorkspacePicker;
use App\Support\Formatter;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use App\Services\HomeCardUsage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Lang;
use Inertia\Response as InertiaResponse;

class UsageController extends Controller
{
    use RendersSystemScreen;

    /**
     * GET /system/usage — the system section, superadmins only.
     *
     * @param Request $request
     * @param TaskUsageReport $report
     * @param WorkspacePicker $picker
     * @param ProductTotals $product
     * @return InertiaResponse
     */
    public function show(
        Request $request,
        TaskUsageReport $report,
        WorkspacePicker $picker,
        ProductTotals $product,
    ): InertiaResponse {
        // ⚠️ THE SORT IS WHITELISTED IN THE SERVICE, and an unknown one falls
        // back rather than raising: this page is bookmarked by column, and a
        // renamed column should redraw the page, not break it.
        //
        // ⚠️ AND GUARDED RATHER THAN CAST. `?sort[]=name` makes `query()` hand
        // back an ARRAY, and `(string)` on one is the literal "Array" plus a
        // warning — in the log on every such request, and in the page itself
        // wherever display_errors is on. Anything that is not a string becomes
        // the empty string here and falls through the whitelist below like any
        // other unknown column.
        $asked = $request->query('sort');
        $wantedDirection = $request->query('dir');

        $sort = is_string($asked) ? $asked : '';
        $direction = is_string($wantedDirection) && strtolower($wantedDirection) === 'asc' ? 'asc' : 'desc';

        if (!in_array($sort, TaskUsageReport::sortable(), true)) {
            $sort = TaskUsageReport::DEFAULT_SORT;
        }

        // ⚠️ WHICH WORKSPACE, SAID AND CHOSEN, rather than whichever one
        // the session happened to be in. This is a system page: it reads the
        // workspace asked for AS that workspace (see
        // Reporting::asWorkspace()), so a superadmin who belongs to none of
        // them still gets every report.
        //
        // ⚠️ AND THE LIST IT IS CHOSEN FROM IS FILTERED, SEARCHED AND CAPPED.
        // It used to be every tenant as an `<option>`, which is one row per
        // REGISTRATION rather than one per customer — see WorkspacePicker.
        $tier = WorkspacePicker::tier($request->query('tier'));
        $search = WorkspacePicker::search($request->query('q'));
        $offered = $picker->offer($tier, $search);
        // ⚠️ COUNTED AGAINST THE SEARCH, NOT THE WHOLE TABLE. A filter whose
        // number ignored the search box says "Plus 40" beside a list of two.
        $tierCounts = $picker->counts($search);

        $asked = $request->query('workspace');
        $asked = is_string($asked) && ctype_digit($asked) ? (int) $asked : 0;

        // An id no tenant has falls back rather than 404s, the same way an
        // unknown sort column does — this page is bookmarked by workspace.
        $chosen = $picker->find($asked)
            ?? $picker->find(TenantContext::active())
            ?? $picker->find((int) ($offered['rows'][0]['id'] ?? 0));

        $workspace = (int) ($chosen['id'] ?? 0);

        // ⚠️ THE CHOSEN ONE IS ALWAYS IN THE LIST, even when the tier or the
        // search excludes it. Left out, the select draws somebody ELSE as
        // selected and the next submit quietly moves the report to them.
        $workspaces = $offered['rows'];
        if ($chosen !== null && !in_array($workspace, array_column($workspaces, 'id'), true)) {
            array_unshift($workspaces, $chosen);
        }

        $built = Reporting::asWorkspace($workspace, static fn (): array => [
            'totals' => $report->totals(),
            'heaviest' => $report->heaviestFiles(),
            'rows' => $report->rows($sort, $direction),
        ]);

        $matched = $offered['matched'];
        $capped = $offered['capped'];

        $listNote = $matched === 0
            ? __('app.usage_workspace_none')
            : ($capped
                ? __('app.usage_workspace_capped', [
                    'shown' => WorkspacePicker::LIMIT,
                    'matched' => Formatter::number($matched, 0),
                ])
                : null);

        $totals = $built['totals'];

        return $this->systemScreen($request, 'System/Usage', __('app.usage'), [
            'workspace' => $workspace,
            'workspaceName' => (string) ($chosen['name'] ?? ''),
            'workspaceLine' => $workspace > 0 ? [
                'kindChip' => ($chosen['is_personal'] ?? false)
                    ? __('app.usage_tier_personal_one')
                    : __('app.usage_tier_workspace_one'),
                // ⚠️ THE PLAN IS WORDED BY THE CATALOGUE, not drawn as its own
                // column value — see the Blade original's own note on this.
                'planChip' => __('app.usage_plan_chip', ['plan' => __(Plans::label((string) ($chosen['plan'] ?? '')))]),
                'members' => trans_choice('app.usage_members_count', (int) ($chosen['members'] ?? 0), [
                    'count' => (int) ($chosen['members'] ?? 0),
                ]),
            ] : null,
            // ⚠️ THE ADDRESS IS WHAT TELLS TWO PEOPLE OF THE SAME NAME APART,
            // exactly as the Blade `<option>` loop said — see the loop below.
            'workspaces' => array_map(static fn (array $row): array => [
                'id' => $row['id'],
                'label' => $row['owner_email'] === null ? $row['name'] : $row['name'] . ' — ' . $row['owner_email'],
            ], $workspaces),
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
            'listNote' => $listNote,
            'privacyNote' => __('app.usage_privacy_note'),
            'product' => [
                'totals' => self::productTotalItems($product->totals()),
                'biggest' => array_map(static fn (array $row): array => [
                    'id' => $row['id'],
                    'name' => $row['name'],
                    'planChip' => __(Plans::label($row['plan'])),
                    'href' => '/system/usage?' . http_build_query(['workspace' => $row['id'], 'tier' => $tier, 'q' => $search]),
                    'people' => Formatter::number($row['people'], 0),
                    'spaces' => Formatter::number($row['spaces'], 0),
                    'tasks' => Formatter::number($row['tasks'], 0),
                    'files' => Formatter::number($row['files'], 0),
                    'disk' => SpaceFileLister::weightLabel($row['files_bytes']),
                ], $product->biggest()),
            ],
            'spaces' => self::spaceTotalItems($totals),
            'work' => self::workTotalItems($totals),
            'files' => self::fileTotalItems($totals),
            'heaviest' => array_map(static fn (array $file): array => [
                'name' => $file['name'],
                'size' => SpaceFileLister::sizeLabel((int) $file['size_bytes']),
                'who' => $file['uploader'] ?? __('app.files_uploader_unknown'),
                'when' => $file['uploaded_at'] === null
                    ? __('app.usage_heaviest_no_date')
                    : Formatter::date($file['uploaded_at']),
                'iconClass' => SpaceFileLister::glyphFor(AttachmentPreview::kind($file['name']) ?? 'other'),
            ], $built['heaviest']),
            'people' => [
                'totals' => [
                    ['label' => __('app.usage_total_people_module'), 'value' => Formatter::number((int) $totals['people_with_the_module'], 0)],
                    ['label' => __('app.usage_total_people_active'), 'value' => Formatter::number((int) $totals['people_active'], 0)],
                ],
                'columns' => self::peopleColumns($sort, $direction, $workspace, $tier, $search),
                'rows' => array_map(static fn (array $row): array => self::personRow($row), $built['rows']),
            ],
            // ⚠️ PRODUCT-WIDE, NOT THE CHOSEN WORKSPACE'S: the counters carry no tenant.
            'homeCards' => self::homeCards(),
            'labels' => [
                'dateline' => __('app.usage_dateline'),
                'productHeading' => __('app.usage_product_heading'),
                'productBiggestHeading' => __('app.usage_product_biggest', ['count' => ProductTotals::BIGGEST]),
                'productColWorkspace' => __('app.ai_usage_col_workspace'),
                'productColPeople' => __('app.usage_product_people'),
                'productColSpaces' => __('app.usage_product_spaces'),
                'productColTasks' => __('app.usage_product_tasks'),
                'productColFiles' => __('app.usage_product_files'),
                'productColDisk' => __('app.usage_product_disk'),
                'workspaceLabel' => __('app.usage_workspace_label'),
                'workspaceSearchPlaceholder' => __('app.usage_workspace_search'),
                'workspaceGo' => __('app.usage_workspace_go'),
                'tierLabel' => __('app.usage_tier_label'),
                'spacesHeading' => __('app.usage_spaces_heading'),
                'workHeading' => __('app.usage_work_heading'),
                'filesHeading' => __('app.usage_files_heading'),
                'heaviestHeading' => __('app.usage_heaviest_heading'),
                'heaviestNote' => __('app.usage_heaviest_note'),
                'heaviestEmpty' => __('app.usage_heaviest_empty'),
                'heaviestColFile' => __('app.usage_heaviest_col_file'),
                'heaviestColSize' => __('app.usage_heaviest_col_size'),
                'heaviestColUploader' => __('app.usage_heaviest_col_uploader'),
                'heaviestColWhen' => __('app.usage_heaviest_col_when'),
                'peopleHeading' => __('app.usage_people_heading'),
                'membersNote' => __('app.usage_members_note'),
                'empty' => __('app.usage_empty'),
                'superadmin' => __('app.usage_superadmin'),
            ],
        ]);
    }

    /**
     * "Home cards — last 30 days": how often each card was hidden, restored,
     * folded, unfolded and opened. Words built here, per the system rule.
     *
     * @return array{heading: string, empty: string, columns: array<int, string>, rows: array<int, array{card: string, cells: array<int, string>}>}
     */
    private static function homeCards(): array
    {
        $actions = HomeCardUsage::ACTIONS;

        return [
            'heading' => __('app.usage_home_heading'),
            'empty' => __('app.usage_home_empty'),
            'columns' => array_merge([__('app.usage_home_col_card')], array_map(
                static fn (string $action): string => __('app.usage_home_col_' . $action),
                $actions
            )),
            'rows' => array_map(static fn (array $row): array => [
                'card' => Lang::has('app.home_' . $row['card']) ? __('app.home_' . $row['card']) : $row['card'],
                'cells' => array_map(
                    static fn (string $action): string => Formatter::number($row['counts'][$action] ?? 0, 0),
                    $actions
                ),
            ], HomeCardUsage::lastDays()),
        ];
    }

    /**
     * The instance's own six counts plus the disk figure, in the Blade's own
     * order — see `usage-body.blade.php`'s `usage-product-totals` grid.
     *
     * @param array<string, int> $totals {@see ProductTotals::totals()}.
     * @return array<int, array{label: string, value: string}>
     */
    private static function productTotalItems(array $totals): array
    {
        $items = [];

        foreach ([
            'workspaces' => 'app.usage_product_workspaces',
            'people' => 'app.usage_product_people',
            'spaces' => 'app.usage_product_spaces',
            'tasks' => 'app.usage_product_tasks',
            'tasks_open' => 'app.usage_product_tasks_open',
            'files' => 'app.usage_product_files',
        ] as $key => $label) {
            $items[] = ['label' => __($label), 'value' => Formatter::number($totals[$key] ?? 0, 0)];
        }

        $items[] = ['label' => __('app.usage_product_disk'), 'value' => SpaceFileLister::weightLabel((int) ($totals['files_bytes'] ?? 0))];

        return $items;
    }

    /**
     * @param array<string, mixed> $totals {@see TaskUsageReport::totals()}.
     * @return array<int, array{label: string, value: string}>
     */
    private static function spaceTotalItems(array $totals): array
    {
        return self::items($totals, [
            'usage_total_spaces' => 'spaces',
            'usage_total_spaces_private' => 'spaces_private',
            'usage_total_spaces_team' => 'spaces_team',
            'usage_total_spaces_module' => 'spaces_module',
            'usage_total_spaces_personal' => 'spaces_personal',
            'usage_total_spaces_archived' => 'spaces_archived',
            'usage_total_teams' => 'teams',
            'usage_total_teams_archived' => 'teams_archived',
        ]);
    }

    /**
     * @param array<string, mixed> $totals {@see TaskUsageReport::totals()}.
     * @return array<int, array{label: string, value: string}>
     */
    private static function workTotalItems(array $totals): array
    {
        return self::items($totals, [
            'usage_total_tasks' => 'tasks',
            'usage_total_tasks_open' => 'tasks_open',
            'usage_total_tasks_completed' => 'tasks_completed',
            'usage_total_tasks_overdue' => 'tasks_overdue',
            'usage_total_tasks_unassigned' => 'tasks_unassigned',
            'usage_total_comments' => 'comments',
            'usage_total_notes' => 'notes',
        ]);
    }

    /**
     * ⚠️ THE UNATTRIBUTED PAIR ONLY APPEARS ONCE A FILE HAS LOST ITS UPLOADER
     * — see the Blade original's own note on why the cards would otherwise
     * disagree with the Files column beneath them.
     *
     * @param array<string, mixed> $totals {@see TaskUsageReport::totals()}.
     * @return array<int, array{label: string, value: string}>
     */
    private static function fileTotalItems(array $totals): array
    {
        $items = [
            ['label' => __('app.usage_total_files'), 'value' => Formatter::number((int) $totals['files'], 0)],
            ['label' => __('app.usage_total_files_size'), 'value' => SpaceFileLister::weightLabel((int) $totals['files_bytes'])],
        ];

        if ((int) $totals['files_unattributed'] > 0) {
            $items[] = ['label' => __('app.usage_total_files_unattributed'), 'value' => Formatter::number((int) $totals['files_unattributed'], 0)];
            $items[] = ['label' => __('app.usage_total_files_unattributed_size'), 'value' => SpaceFileLister::weightLabel((int) $totals['files_bytes_unattributed'])];
        }

        return $items;
    }

    /**
     * @param array<string, mixed> $totals
     * @param array<string, string> $keys lang key => totals key.
     * @return array<int, array{label: string, value: string}>
     */
    private static function items(array $totals, array $keys): array
    {
        return array_map(
            static fn (string $label, string $key): array => [
                'label' => __('app.' . $label),
                'value' => Formatter::number((int) $totals[$key], 0),
            ],
            array_keys($keys),
            array_values($keys)
        );
    }

    /**
     * The people table's fourteen column headings: the person, the
     * {@see TaskUsageReport::COLUMNS} metrics, and last-active — each one
     * sortable, each one carrying the picker's own state so a sort never
     * drops the tier, the search or the chosen workspace.
     *
     * @param string $sort
     * @param string $direction
     * @param int $workspace
     * @param string $tier
     * @param string $search
     * @return array<int, array{key: string, label: string, sortUrl: string, sort: string|null, align: string|null}>
     */
    private static function peopleColumns(string $sort, string $direction, int $workspace, string $tier, string $search): array
    {
        $columns = [self::personColumn('name', __('app.usage_col_person'), $sort, $direction, $workspace, $tier, $search, null)];

        foreach (TaskUsageReport::COLUMNS as $key => $label) {
            $columns[] = self::personColumn($key, __($label), $sort, $direction, $workspace, $tier, $search, 'right');
        }

        $columns[] = self::personColumn('last_active_at', __('app.usage_col_last_active'), $sort, $direction, $workspace, $tier, $search, null);

        return $columns;
    }

    /**
     * @param string $key
     * @param string $label Already translated.
     * @param string $sort
     * @param string $direction
     * @param int $workspace
     * @param string $tier
     * @param string $search
     * @param string|null $align
     * @return array{key: string, label: string, sortUrl: string, sort: string|null, align: string|null}
     */
    private static function personColumn(
        string $key,
        string $label,
        string $sort,
        string $direction,
        int $workspace,
        string $tier,
        string $search,
        ?string $align
    ): array {
        return [
            'key' => $key,
            'label' => $label,
            'sortUrl' => self::sortUrl($key, $sort, $direction, $workspace, $tier, $search),
            'sort' => $sort === $key ? $direction : null,
            'align' => $align,
        ];
    }

    /**
     * One sortable column's link — the Blade partial's own `$sortHref`
     * closure, moved here so the container can reissue it as a
     * `router.get()` visit instead of an `<a href>`.
     *
     * Clicking the column already sorted flips it; any other column starts
     * descending, because every column but the name answers "who most".
     *
     * ⚠️ AND IT CARRIES THE PICKER'S OWN STATE. The tier and the search are
     * what the select was drawn from; a sort link that dropped them would
     * redraw the table under a list the reader had already narrowed.
     *
     * @param string $column
     * @param string $sort
     * @param string $direction
     * @param int $workspace
     * @param string $tier
     * @param string $search
     * @return string
     */
    private static function sortUrl(string $column, string $sort, string $direction, int $workspace, string $tier, string $search): string
    {
        $next = $sort === $column
            ? ($direction === 'asc' ? 'desc' : 'asc')
            : ($column === 'name' ? 'asc' : 'desc');

        return '/system/usage?' . http_build_query([
            'workspace' => $workspace,
            'tier' => $tier,
            'q' => $search,
            'sort' => $column,
            'dir' => $next,
        ]);
    }

    /**
     * One row of the people table, every number already worded — bytes as a
     * weight, everything else as a plain count — and the two chips
     * (superadmin, deactivated/no-grant) already decided.
     *
     * @param array<string, mixed> $row One row of {@see TaskUsageReport::rows()}.
     * @return array<string, mixed>
     */
    private static function personRow(array $row): array
    {
        $cells = [];

        foreach (TaskUsageReport::COLUMNS as $column => $label) {
            $value = (int) $row[$column];

            $cell = [
                'value' => in_array($column, TaskUsageReport::BYTE_COLUMNS, true)
                    ? SpaceFileLister::weightLabel($value)
                    : Formatter::number($value, 0),
            ];

            // ⚠️ TWO COLUMNS SAY SOMETHING EXTRA — see the Blade original's
            // own note: overdue goes red when there is any, and "named on"
            // carries how many of those are owned.
            if ($column === 'tasks_assigned_overdue' && $value > 0) {
                $cell['late'] = true;
            }

            if ($column === 'spaces_member' && (int) $row['spaces_owner'] > 0) {
                $cell['sub'] = __('app.usage_owns', ['count' => (int) $row['spaces_owner']]);
            }

            $cells[] = $cell;
        }

        $cells[] = [
            'value' => $row['last_active_at'] === null ? __('app.usage_never') : Formatter::date($row['last_active_at']),
        ];

        return [
            'key' => $row['user_id'],
            'name' => $row['name'],
            'initials' => PersonInitials::of((string) $row['name']) ?: '?',
            'avatarUrl' => AvatarService::urlFor((int) $row['user_id'], $row['avatar_path'] ?? null),
            'superadmin' => (bool) $row['is_superadmin'],
            'chip' => !$row['is_active']
                ? __('app.usage_deactivated')
                : (!$row['has_the_module'] ? __('app.usage_no_grant') : null),
            'cells' => $cells,
        ];
    }

    /**
     * GET /system/workspaces/picker — what the picker offers, as JSON.
     *
     * ⚠️ THIS IS THE SAME OFFER THE PAGE RENDERS, asked for again as somebody
     * types. Blade's control was a Tom Select over the page's own `<select>`;
     * the React container (`resources/js/web/screens/System/Usage.tsx`) now
     * asks this endpoint itself, on a debounce, and refills the DOM `<select>`
     * from the JSON — see that file's own docblock. The alternative to this
     * endpoint is shipping every tenant to the browser so it can search them
     * there, which is the thing the cap exists to stop.
     *
     * ⚠️ SUPERADMIN-ONLY, by being in the `/system` group. The list names every
     * customer and the address each personal workspace was signed up with,
     * so it is gated exactly as the page is and by the same middleware.
     *
     * ⚠️ IT ANSWERS WITH WHAT TO DRAW, NOT WITH ROW DATA. The kind and the plan
     * are worded here because they are worded on the page already; a browser
     * that had to name them would need a second copy of three plan names and
     * two tier names in `app.js`, in three locales, kept in step with these.
     *
     * @param Request $request
     * @param WorkspacePicker $picker
     * @return JsonResponse
     */
    public function workspaces(Request $request, WorkspacePicker $picker): JsonResponse
    {
        $tier = WorkspacePicker::tier($request->query('tier'));
        $offered = $picker->offer($tier, WorkspacePicker::search($request->query('q')));

        return response()->json([
            // `value` and `text` are Tom Select's own field names, kept as-is
            // so the container's own fetch reads the same shape Blade's
            // enhancement did.
            'workspaces' => array_map(static fn (array $row): array => [
                'value' => (string) $row['id'],
                'text' => $row['name'],
                'detail' => $row['owner_email'] ?? '',
                'kind' => __($row['is_personal'] ? 'app.usage_tier_personal_one' : 'app.usage_tier_workspace_one'),
                'plan' => __('app.usage_plan_chip', ['plan' => __(Plans::label($row['plan']))]),
            ], $offered['rows']),
            'matched' => $offered['matched'],
            'capped' => $offered['capped'],
        ]);
    }
}
