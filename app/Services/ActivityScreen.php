<?php

namespace App\Services;

use App\Support\Formatter;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Workspaces;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;

/**
 * The Activity page's own sentences, dates, days and hrefs — every scalar
 * `resources/js/ui/app/ActivityView.tsx` draws, read once here instead of
 * once per row in a template.
 *
 * See dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.2 for the contract this
 * builds, key for key — `scratchpad/activity-props-contract.md` is the same
 * document. {@see App\Services\TaskStatsReport::forScreen()} is this page's
 * model: the raw report stays where it is, a second method turns it into
 * finished strings.
 *
 * ⚠️ NOT ON {@see TaskActivityFeed}, WHICH STAYS SHARED AND UNEDITED. Its
 * `render()` answers a bundle shape the rail's unseen count also reads
 * ({@see TaskActivityFeed::unseen()}), and {@see \SentientOS\Tests\Tasks\TaskActivityFeedTest}
 * pins that shape apart from anything a page does with it. A day label, the
 * divider, an actor's or a board's href, the "N more changes" summary — none
 * of it is a fact about the event log, all of it is this page's own reading
 * of one, and bending it into a feed two callers share is how the rail's
 * badge acquires a French sentence it never asked for.
 *
 * @package App\Services
 */
final class ActivityScreen
{
    /**
     * The feed's bundles, as the page draws them — `ActivityBundle[]`.
     *
     * ⚠️ `$lastSeen` IS NULL ON A CURSOR PAGE, ALWAYS, and this method only
     * obeys what it is given: the caller is what enforces "paging further
     * back is not looking again" — the divider is drawn once, on the first
     * page, never on one appended after it.
     *
     * @param array<int, array<string, mixed>> $bundles {@see TaskActivityFeed::for()}'s own shape.
     * @param string|null $lastSeen 'Y-m-d H:i', or null to draw no divider at all.
     * @param array<string, int|string> $query {@see \App\Http\Controllers\ActivityController::linkQuery()}, plus the lens.
     * @param \Illuminate\Support\Carbon $readerToday Midnight, on the READER's
     *        own clock — never resolved in here. `dayLabel()` needs it to say
     *        "Today"/"Yesterday" about the right day, and the caller is the one
     *        that already holds the admin id `HostClock::nowFor()` wants; see
     *        {@see \App\Http\Controllers\ActivityController}, which resolves it
     *        once and threads it through both entry points.
     * @return array<int, array<string, mixed>> ActivityBundle[]
     */
    public function bundles(array $bundles, ?string $lastSeen, array $query, \Illuminate\Support\Carbon $readerToday): array
    {
        $dividerDrawn = false;
        // ⚠️ DERIVED FROM THE QUERY, NOT PASSED SEPARATELY — the partial's own
        // $onBoard, kept exactly: whether the answer is about one board is
        // "is there a board in the filters", and a second flag computing that
        // by hand is a second place to disagree with this one.
        $onBoard = ($query['space'] ?? null) !== null;

        $rows = [];

        foreach ($bundles as $bundle) {
            $at = (string) ($bundle['at'] ?? '');
            $day = $at === '' ? '' : substr($at, 0, 10);
            // ⚠️ THE LABEL `TaskActivityFeed` NOW SENDS NEXT TO `at`, NOT A
            // RE-SLICE OF IT — `at` stays the raw 'Y-m-d H:i' the divider
            // above compares against, and slicing it gave every reader a
            // fixed 24h clock face whatever their own preference said
            // (week-start-and-time-format plan §4). The fallback keeps this
            // safe against an older `$bundle` with no `label` key.
            $time = $bundle['label'] ?? ($at === '' ? '' : substr($at, 11, 5));

            $newAbove = false;

            if (!$dividerDrawn && $lastSeen !== null && $at !== '' && $at <= $lastSeen) {
                $dividerDrawn = true;
                $newAbove = true;
            }

            // ⚠️ ONE KIND, RESOLVED ONCE. The href, the React key and the
            // subject's own `kind` all answer the same question about the same
            // row, and three ladders over two booleans is three places to get
            // a fourth kind of row right — which is the edit this method has
            // now taken twice.
            $kind = match (true) {
                (bool) ($bundle['is_workspace'] ?? false) => 'workspace',
                (bool) ($bundle['is_board'] ?? false) => 'board',
                default => 'task',
            };
            $workspaceId = (int) ($bundle['workspace_id'] ?? 0);
            $exists = (bool) ($bundle['exists'] ?? true);
            $taskId = (int) ($bundle['task']['id'] ?? 0);
            $spaceId = (int) ($bundle['task']['space_id'] ?? 0);
            $title = (string) ($bundle['task']['title'] ?? '');
            $actorId = (int) ($bundle['actor']['id'] ?? 0);
            $spaceName = (string) ($bundle['task']['space_name'] ?? '');
            $more = (int) ($bundle['more'] ?? 0);

            $subjectHref = null;

            if ($exists) {
                // ⚠️ A BOARD ROW LINKS TO THE BOARD, A TASK ROW TO THE TASK —
                // the partial's own two branches, and a subject that is GONE
                // is neither: `$exists` guards both so a deleted task or a
                // purged board never renders a link to a 404.
                // ⚠️ AND A WORKSPACE ROW LINKS TO THE ROSTER ONLY WHEN THE
                // READER IS ACTING IN THAT WORKSPACE. `/workspace/people`
                // carries `tenant.admin`, which asks whether they run the
                // workspace the request ARRIVED in — not the one in the query
                // — so an admin of one workspace reading a join in ANOTHER
                // would follow this link into a 403. That is the same broken
                // promise `$exists` is here to prevent, made by a page instead
                // of by a missing row: no destination, so no link, and the
                // name is drawn as words.
                $subjectHref = match (true) {
                    $kind === 'workspace' => $workspaceId === TenantContext::applied()
                        ? route('app.workspace.people', ['workspace' => $workspaceId])
                        : null,
                    $kind === 'board' => url(space_path(['id' => $spaceId, 'name' => $title])),
                    default => url('/t/' . $taskId),
                };
            }

            $rows[] = [
                // Unique by construction: one person's run on one subject has
                // one head time. Stable across an appended page, which is
                // what lets the view key React's list on it.
                'key' => $at . '|' . match ($kind) {
                    'workspace' => 'w' . $workspaceId,
                    'board' => 's' . $spaceId,
                    default => 't' . $taskId,
                } . '|' . $actorId,
                'day' => [
                    'key' => $day,
                    'label' => $day === '' ? '' : $this->dayLabel($day, $readerToday),
                ],
                'newAbove' => $newAbove,
                'type' => (string) ($bundle['lines'][0]['type'] ?? ''),
                'glyph' => (string) ($bundle['icon'] ?? ''),
                'actor' => [
                    'name' => (string) ($bundle['actor']['name'] ?? ''),
                    // ⚠️ THE ACTOR'S NAME IS A FILTER, NOT DECORATION — see
                    // ActivityController::linkQuery()'s own note on why this is
                    // built here and not from `request()->fullUrlWithQuery()`.
                    'href' => $actorId > 0
                        ? route('app.activity', array_merge($query, ['actor' => $actorId]))
                        : null,
                ],
                'text' => (string) ($bundle['text'] ?? ''),
                'subject' => [
                    'kind' => $kind,
                    'title' => $title,
                    'href' => $subjectHref,
                    'gone' => !$exists,
                    'done' => (bool) ($bundle['task']['completed'] ?? false),
                ],
                // ⚠️ NULL ON A BOARD-NARROWED PAGE, deliberately: every row is
                // that board by construction there, so naming it forty times
                // over says nothing the reader does not already know.
                'space' => (!$onBoard && $spaceName !== '') ? [
                    'name' => $spaceName,
                    'href' => route('app.activity', array_merge($query, ['space' => $spaceId])),
                ] : null,
                'time' => $time,
                'at' => $at,
                'more' => $more === 0 ? null : [
                    'label' => trans_choice('app.activity_more_changes', $more, ['count' => $more]),
                    'lines' => array_map(static fn (array $line): array => [
                        'glyph' => (string) ($line['icon'] ?? ''),
                        'text' => (string) ($line['text'] ?? ''),
                        // The label `TaskActivityFeed` sends next to `at` —
                        // same reasoning as `$time` above.
                        'time' => $line['label'] ?? substr((string) ($line['at'] ?? ''), 11, 5),
                    ], array_slice($bundle['lines'], 1)),
                ],
            ];
        }

        return $rows;
    }

    /**
     * "Showing only Marta." — drawn whenever `?actor=` narrows the record.
     *
     * @param array{actor?: int|null} $filters {@see \App\Http\Controllers\ActivityController::filters()}.
     * @param array<int, array<string, mixed>> $bundles THIS page's own bundles — {@see self::bundles()}'s
     *        output. The name comes off the rows on screen, never a lookup by
     *        id: resolving `?actor=41` against `users` would turn this page
     *        into a way to read the staff list by walking ids.
     * @param array<string, int|string> $query
     * @return array{text: string, everyone: array{label: string, href: string}}|null
     */
    public function narrowed(array $filters, array $bundles, array $query): ?array
    {
        if (($filters['actor'] ?? null) === null) {
            return null;
        }

        $name = $bundles === [] ? null : ($bundles[0]['actor']['name'] ?? null);

        return [
            'text' => $name === null
                ? __('app.activity_only_person')
                : __('app.activity_only_named', ['name' => $name]),
            // ⚠️ ALWAYS `route('app.activity', …)`, EVEN ON THE BOARD TAB. The
            // Blade partial drew this line once for both entry points and
            // never built it from `$spaceUrl` — pressing it widens off the
            // board tab onto the module-wide record, filtered to this board,
            // which reads as a surprise until you notice it is the same
            // behaviour the template already had. Reproduced exactly.
            'everyone' => [
                'label' => __('app.activity_show_everyone'),
                'href' => route('app.activity', collect($query)->except('actor')->all()),
            ],
        ];
    }

    /**
     * "Nothing happened" — and why, and how to widen it.
     *
     * @param array<int, array<string, mixed>> $bundles THIS page's own bundles.
     * @param string $kind '' or one of {@see \App\Http\Controllers\ActivityController}'s KINDS keys.
     * @param int $days
     * @param array<string, int|string> $query
     * @param string|null $spaceUrl null off the board tab.
     * @param array<string, mixed> $boardQuery The board's own filters, order and grouping.
     * @return array{text: string, allKinds: array{label: string, href: string}|null}|null
     */
    public function emptyState(array $bundles, string $kind, int $days, array $query, ?string $spaceUrl, array $boardQuery): ?array
    {
        if ($bundles !== []) {
            return null;
        }

        $text = $kind === ''
            ? trans_choice('app.activity_empty', $days, ['count' => $days])
            : trans_choice('app.activity_empty_filtered', $days, ['count' => $days]);

        $allKinds = null;

        if ($kind !== '') {
            // ⚠️ IT DROPS THE KIND AND KEEPS EVERYTHING ELSE, the board's own
            // filters included on its own tab — built from $boardQuery for
            // the reason the Blade partial gave: an "Everything" built from
            // $query alone reset the window too, and a reader who had asked
            // for a year and pressed it was quietly given thirty days.
            $href = $spaceUrl !== null
                ? $spaceUrl . '?' . http_build_query(array_merge(
                    $boardQuery,
                    collect($query)->except(['kind', 'space'])->all(),
                    ['view' => 'activity']
                ))
                : route('app.activity', collect($query)->except('kind')->all());

            $allKinds = ['label' => __('app.activity_all_kinds'), 'href' => $href];
        }

        return ['text' => $text, 'allKinds' => $allKinds];
    }

    /**
     * The three selects — `ActivityFilters` — built for the ACTION (and
     * hidden fields) one entry point wears.
     *
     * ⚠️ CALLED FROM A CLOSURE, ALWAYS — see the controller. Every option's
     * href is built here, at the cost of one string per option; run on every
     * partial reload it would be the board picker's query paid again for a
     * response that never carries the prop.
     *
     * @param string $action route('app.activity') on index(), $spaceUrl on the board tab.
     * @param bool $onBoardTab True from forSpace(): the board is not a choice there, and every option href carries `view=activity` in place of a `space=` field.
     * @param array{space?: int|null, actor?: int|null} $filters
     * @param int $days
     * @param string $kind
     * @param array<int, int> $windows ActivityController::WINDOWS.
     * @param array<int, string> $kinds array_keys(ActivityController::KINDS), in the product's own order.
     * @param Collection<int, mixed> $spaces Every board this reader may see, id/name/tenant_id — ignored entirely on the board tab.
     * @param int|null $workspaceLens The membership-checked lens, or null.
     * @return array<string, mixed> ActivityFilters
     */
    public function filters(
        string $action,
        bool $onBoardTab,
        array $filters,
        int $days,
        string $kind,
        array $windows,
        array $kinds,
        Collection $spaces,
        ?int $workspaceLens
    ): array {
        // ⚠️ THE SHARED BASE, ONE PER CALL — "the form with one value
        // changed" starts from what every OTHER field is currently set to,
        // exactly as submitting the Blade form after touching one select did.
        $base = [];

        if ($workspaceLens !== null) {
            $base['workspace'] = $workspaceLens;
        }

        if ($onBoardTab) {
            $base['view'] = 'activity';
        } else {
            $base['space'] = $filters['space'] ?? '';
        }

        $base['kind'] = $kind;
        $base['days'] = (string) $days;

        if (($filters['actor'] ?? null) !== null) {
            $base['actor'] = $filters['actor'];
        }

        return [
            'board' => $onBoardTab ? null : $this->boardFilter($action, $base, $filters, $spaces),
            'kind' => $this->kindFilter($action, $base, $kind, $kinds),
            'window' => $this->windowFilter($action, $base, $days, $windows),
        ];
    }

    /**
     * The board picker, grouped by workspace exactly as the Blade `@php`
     * block grouped it: {@see Workspaces::names()} for the order,
     * {@see Workspaces::several()} for whether to group at all. A workspace
     * with no boards among `$spaces` draws no group — there is nothing in it
     * to pick.
     *
     * @param string $action
     * @param array<string, mixed> $base
     * @param array{space?: int|null} $filters
     * @param Collection<int, mixed> $spaces
     * @return array{label: string, value: string, all: array<string, string>, groups: array<int, array<string, mixed>>}
     */
    private function boardFilter(string $action, array $base, array $filters, Collection $spaces): array
    {
        $names = Workspaces::names();
        $grouped = Workspaces::several($names)
            ? $spaces->groupBy(static fn ($board): int => (int) $board->tenant_id)
            : null;

        $groups = [];

        if ($grouped === null) {
            $groups[] = [
                'label' => null,
                'options' => $spaces->map(fn ($board): array => [
                    'value' => (string) $board->id,
                    'label' => (string) $board->name,
                    'href' => $this->optionHref($action, $base, 'space', (string) $board->id),
                ])->values()->all(),
            ];
        } else {
            foreach ($names as $workspaceId => $workspaceName) {
                if (!$grouped->has($workspaceId)) {
                    continue;
                }

                $groups[] = [
                    'label' => $workspaceName,
                    'options' => $grouped[$workspaceId]->map(fn ($board): array => [
                        'value' => (string) $board->id,
                        'label' => (string) $board->name,
                        'href' => $this->optionHref($action, $base, 'space', (string) $board->id),
                    ])->values()->all(),
                ];
            }
        }

        // ⚠️ FALLS BACK TO '' WHEN THE CURRENT BOARD ISN'T AMONG THE OPTIONS —
        // the deleted Blade's own note: `?space=` can name a board outside
        // this lens (a workspace switch that stepped over a board pick left
        // in the URL), and a controlled `<select>` whose value names no
        // `<option>` renders blank rather than "Every board".
        $currentSpace = (string) ($filters['space'] ?? '');

        if ($currentSpace !== '' && !$spaces->contains(static fn ($board): bool => (string) $board->id === $currentSpace)) {
            $currentSpace = '';
        }

        return [
            'label' => __('app.activity_filter_board'),
            'value' => $currentSpace,
            'all' => [
                'value' => '',
                'label' => __('app.activity_all_boards'),
                'href' => $this->optionHref($action, $base, 'space', ''),
            ],
            'groups' => $groups,
        ];
    }

    /**
     * @param string $action
     * @param array<string, mixed> $base
     * @param string $kind
     * @param array<int, string> $kinds
     * @return array{label: string, value: string, options: array<int, array<string, string>>}
     */
    private function kindFilter(string $action, array $base, string $kind, array $kinds): array
    {
        $options = [[
            'value' => '',
            'label' => __('app.activity_all_kinds'),
            'href' => $this->optionHref($action, $base, 'kind', ''),
        ]];

        foreach ($kinds as $key) {
            $options[] = [
                'value' => $key,
                'label' => __('app.activity_kind_' . $key),
                'href' => $this->optionHref($action, $base, 'kind', $key),
            ];
        }

        return ['label' => __('app.activity_filter_kind'), 'value' => $kind, 'options' => $options];
    }

    /**
     * @param string $action
     * @param array<string, mixed> $base
     * @param int $days
     * @param array<int, int> $windows
     * @return array{label: string, value: string, options: array<int, array<string, string>>}
     */
    private function windowFilter(string $action, array $base, int $days, array $windows): array
    {
        $options = [];

        foreach ($windows as $window) {
            $options[] = [
                'value' => (string) $window,
                'label' => trans_choice('app.activity_window_days', $window, ['count' => $window]),
                'href' => $this->optionHref($action, $base, 'days', (string) $window),
            ];
        }

        return ['label' => __('app.activity_filter_window'), 'value' => (string) $days, 'options' => $options];
    }

    /**
     * `{action}?{query}` with this option's own value substituted for
     * `$changedKey` in the shared base query — "the form with one value
     * changed", for every option on every one of the three selects.
     *
     * ⚠️ THE KEY ORDER AND THE DROP RULE ARE PART OF THE CONTRACT, not
     * incidental to `http_build_query()`: `space=`/`kind=` are dropped when
     * empty — cleaner than what the browser's own GET would have sent for the
     * same page — and `days` is never dropped, because every window carries a
     * real value. `workspace`, `view` and `actor` ride along from `$base`
     * unchanged, exactly as the Blade form's hidden inputs did.
     *
     * @param string $action
     * @param array<string, mixed> $base
     * @param string $changedKey
     * @param string $changedValue
     * @return string
     */
    private function optionHref(string $action, array $base, string $changedKey, string $changedValue): string
    {
        $query = $base;
        $query[$changedKey] = $changedValue;

        $ordered = [];

        foreach (['workspace', 'view', 'space', 'kind', 'days', 'actor'] as $key) {
            if (!array_key_exists($key, $query)) {
                continue;
            }

            $value = $query[$key];

            if ($value === '' && $key !== 'days') {
                continue;
            }

            $ordered[$key] = $value;
        }

        return $action . ($ordered === [] ? '' : '?' . http_build_query($ordered));
    }

    /**
     * The board's own view-switch — moved to {@see SpaceTabStrip::for()}
     * (work surfaces page 4), which Files calls too with a `$viewHref` of its
     * own. This is a one-line delegate passing `'activity'` as the current
     * tab and Activity's own href closure — the plain `$boardQuery +
     * ['view' => $wanted]` build, unchanged from before this moved.
     *
     * @param int $spaceId
     * @param string $spaceUrl SpacePath::for($spaceId, $name).
     * @param array<string, mixed> $boardQuery Carried by every tab, the way the toolbar filters, order and grouping survive stepping onto this tab and back.
     * @param int $tenantId The board's workspace — see {@see SpaceTabStrip::for()}.
     * @return array{label: string, items: array<int, array<string, mixed>>}
     */
    public function tabs(int $spaceId, string $spaceUrl, array $boardQuery, int $tenantId = 0): array
    {
        return SpaceTabStrip::for($spaceId, $spaceUrl, $boardQuery, 'activity', tenantId: $tenantId);
    }

    /**
     * "Showing :name only." — `app.partials.workspace-lens` as data.
     *
     * ⚠️ ALWAYS NULL ON A BOARD TAB, but not because this method special-cases
     * one — {@see \App\Http\Controllers\ActivityController::forSpace()} never
     * calls it at all. A board tab carries no lens whatever `?workspace=` on
     * its own URL happens to say, and not calling this is a cleaner guarantee
     * of that than asking the method to notice where it was called from.
     *
     * @param Request $request
     * @return array{text: string, clear: array{label: string, href: string}}|null
     */
    public function lensNote(Request $request): ?array
    {
        // ⚠️ MOVED TO {@see WorkspaceLensNote::for()}. Focus (work surfaces
        // page 3) is the second page to need this body, and
        // dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.4 moves a shared
        // piece to its own class the day a second caller arrives rather than
        // before. `cursor` is this URL's own paging state, not the lens's, and
        // the clear link must not carry it onto the widened record — the
        // reason this call still passes it to drop.
        return WorkspaceLensNote::for($request, ['cursor']);
    }

    /**
     * Today and yesterday by name, everything else by date in the instance's
     * own format — the partial's own `$dayLabel`.
     *
     * ⚠️ `$readerToday`, NEVER `Carbon::now()`. The process clock is the
     * server's — UTC in this instance's storage — and "Today"/"Yesterday" is a
     * claim about the READER's own day. `bundles()` takes it as a required
     * parameter for exactly this call. See AGENTS.md and
     * dev-docs/2026-09-02-pijuapp-time-zones.md.
     *
     * @param string $day 'Y-m-d'.
     * @param \Illuminate\Support\Carbon $readerToday Midnight, in the reader's own zone.
     * @return string
     */
    private function dayLabel(string $day, \Illuminate\Support\Carbon $readerToday): string
    {
        $today = $readerToday->format('Y-m-d');
        $yesterday = $readerToday->copy()->subDay()->format('Y-m-d');

        if ($day === $today) {
            return __('app.activity_today');
        }

        if ($day === $yesterday) {
            return __('app.activity_yesterday');
        }

        return Formatter::date($day);
    }
}
