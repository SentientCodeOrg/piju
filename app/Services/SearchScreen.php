<?php

namespace App\Services;

use App\Models\Attachment;
use App\Models\Note;
use App\Models\Task;
use App\Support\Tenancy\Workspaces;
use Illuminate\Support\Arr;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * The `/search` page's own sentences, rows and hrefs — every scalar
 * `resources/js/web/screens/App/Search.tsx` draws, read once here instead of
 * once per row in a template.
 *
 * See `scratchpad/search-props-contract.md` §3 for the contract this builds,
 * key for key — {@see App\Services\SpacesScreen} (page 5) is this class's
 * model: static methods, one per bundle the page needs, resolving
 * collaborators through the container rather than carrying them as
 * constructor state.
 *
 * ⚠️ `for()` DOES NO QUERY OF ITS OWN, UNLIKE `SpacesScreen`. Every row this
 * page draws was already fetched by {@see \App\Http\Controllers\SearchController::index()}
 * — the same collections, the same caps, the same per-space `canEdit` map —
 * because that controller keeps every query it runs today unchanged. This
 * class only re-reads what it is handed.
 *
 * ⚠️ EVERY TOP-LEVEL PROP IS A BARE CLOSURE. `SearchProps` is never
 * `Inertia::optional()` or `Inertia::defer()` — the contract's §3.3 is explicit
 * that this page has no partial reload on the first paint to carry a second
 * round trip — but the ONE partial reload it does answer (the drawer's own
 * quiet re-pull of `tasks`/`taskGroups` after a write) is cheap only because a
 * closure not asked for is a closure never run. `SearchController::index()`
 * wraps every key `for()`/`filterPanel()` return in `fn () => …` for exactly
 * that reason.
 *
 * ⚠️ CONSUMES NOTHING FROM `packages/core`. `shapeSearch()` caps at 40 where
 * the server caps at 100, sorts a second time over an already-ordered page,
 * and `Card` has no shape for a note or a file at all — see the contract's
 * §7. This class is the one place that union of task/note/file lives instead.
 *
 * ⚠️ THE FILTER PANEL IS A FULL PORT OF `app.partials.filters`, not a
 * simplification. §8.2's one deliberate divergence: every option loses its own
 * `href` (eleven dimensions × up to ~200 options would be ~10 kB of
 * near-duplicate query strings) in favour of one `apply.hidden` the container
 * merges a change into — see {@see self::filterPanel()}.
 *
 * @package App\Services
 */
final class SearchScreen
{
    /**
     * Everything `SearchProps` names, from what `index()` already computed.
     *
     * ⚠️ `$tasks`/`$notes`/`$files` ARE THE CAPPED PAGES (`index()`'s
     * `$page`/`$notePage`/`$filePage`), not the uncapped `answer()` result —
     * the truncation flags are computed separately, off the uncapped counts,
     * exactly as `index()` already does it.
     *
     * ⚠️ `$kindPills` IS THE RAW `SearchController::kindPills()` ANSWER
     * (`{kind, on, count, url}[]`) — that method is read and not touched by
     * this batch, so the pill's word and the `href` rename happen here
     * instead of there. See {@see self::kindPillsWire()}.
     *
     * @param SpaceFilters $filters
     * @param array<int, string> $kinds
     * @param Collection<int, Task> $tasks
     * @param Collection<int, Note> $notes
     * @param Collection<int, Attachment> $files
     * @param bool $tasksTruncated
     * @param bool $notesTruncated
     * @param bool $filesTruncated
     * @param array<int, bool> $editableSpaces Keyed by space id.
     * @param array<int, array{name: string, workspace: string|null}> $spaceHeadings Keyed by space id.
     * @param array<int, array{kind: string, on: bool, count: int, url: ?string}> $kindPills
     * @param int $limit `SearchController::LIMIT`.
     * @param Carbon $readerNow The reader's own now — {@see SearchController::index()}'s
     *        `HostClock::nowFor($adminId)`, never `Carbon::now()`. `taskRows()`
     *        is the only consumer: a due date said as "Today" or "3 days ago"
     *        is a question about whoever is reading it, per AGENTS.md.
     * @return array<string, \Closure>
     */
    public static function for(
        SpaceFilters $filters,
        array $kinds,
        Collection $tasks,
        Collection $notes,
        Collection $files,
        bool $tasksTruncated,
        bool $notesTruncated,
        bool $filesTruncated,
        array $editableSpaces,
        array $spaceHeadings,
        array $kindPills,
        int $limit,
        Carbon $readerNow,
    ): array {
        $state = self::state($filters, $tasks, $notes, $files);

        return [
            'state' => fn (): string => $state,
            'chips' => fn (): array => self::chips(
                $filters,
                $kinds,
                $tasks,
                $notes,
                $files,
                $tasksTruncated,
                $notesTruncated,
                $filesTruncated,
                $limit
            ),
            'kindPills' => fn (): array => self::kindPillsWire($kindPills),
            'kinds' => fn (): array => $kinds,
            'search' => fn (): array => self::searchForm($filters),
            'tasks' => fn (): array => self::taskRows($tasks, $editableSpaces, $readerNow),
            'taskGroups' => fn (): array => self::taskGroups($tasks, $spaceHeadings),
            'notes' => fn (): array => self::noteRows($notes, $spaceHeadings, $filters->search),
            'files' => fn (): array => self::fileRows($files, $spaceHeadings),
            'truncated' => fn (): array => [
                'tasks' => $tasksTruncated,
                'notes' => $notesTruncated,
                'files' => $filesTruncated,
            ],
            'empty' => fn (): ?array => self::empty($state, $filters, $kinds, $kindPills),
            'labels' => fn (): array => self::labels(),
        ];
    }

    /**
     * The filter panel's own bundle — `SearchFilterPanel`, contract §8.
     *
     * ⚠️ THE PAGE'S PANEL STANDS OPEN AND HOLDS EVERY DIMENSION, which is what
     * `/search` is FOR: the modal narrows what is already on screen from
     * behind a button, and a reader who came to the page came to set filters.
     * So `controls` is every definition this reader's vocabulary can build —
     * not the set ones — and `offer` is empty, because there is nothing left
     * for "+ Add filter" to reveal. `SearchFilters.tsx` draws neither a
     * disclosure button nor the add menu.
     *
     * ⚠️ `$vocabulary` IS `SearchController::filterVocabulary()`'S OWN ANSWER
     * (`assignable`/`labels`/`spaces`), unchanged and read, never re-queried
     * here.
     *
     * @param SpaceFilters $filters
     * @param array{assignable: array<int, array{id: int, name: string, initials: string, avatar: ?string}>, labels: Collection, spaces: Collection} $vocabulary
     * @return array<string, mixed>
     */
    public static function filterPanel(SpaceFilters $filters, array $vocabulary): array
    {
        $assignable = $vocabulary['assignable'];
        $labels = $vocabulary['labels'];
        $spaces = $vocabulary['spaces'];

        $workspaceNames = Workspaces::names();
        $byWorkspace = Workspaces::several($workspaceNames)
            && $spaces->contains(static fn ($space): bool => isset($space->tenant_id));

        $spaceGroups = [];
        $spacesLoose = $spaces;

        if ($byWorkspace) {
            $grouped = $spaces->groupBy(static fn ($space): int => (int) ($space->tenant_id ?? 0));

            foreach ($workspaceNames as $tenantId => $tenantName) {
                if ($grouped->has($tenantId)) {
                    $spaceGroups[$tenantName] = $grouped[$tenantId];
                }
            }

            $spacesLoose = $spaces->reject(
                static fn ($space): bool => isset($workspaceNames[(int) ($space->tenant_id ?? 0)])
            );
        }

        $quickChips = self::quickChipDefinitions($filters);

        $quick = array_map(static fn (array $chip): array => [
            'key' => $chip['key'],
            'glyph' => $chip['glyph'],
            'label' => $chip['label'],
            'on' => $chip['on'],
            'href' => '/search' . $filters->toQuery($chip['delta']),
        ], $quickChips);

        // ⚠️ WHICH DIMENSIONS ARE SET — read by `apply.hidden` below, and by
        // nothing else. It used to decide what the panel DREW as well; the
        // page's panel draws every dimension now, whether it narrows anything
        // or not, so a set dimension is no longer a drawn one.
        $shown = [
            'assignee' => $filters->assignee !== null,
            'creator' => $filters->creator !== null,
            'priority' => $filters->priority !== null,
            'label' => $filters->label !== null,
            'done' => $filters->hideDone,
            'due' => $filters->due !== null,
            'created' => $filters->created !== null,
            'modified' => $filters->modified !== null,
            'completed' => $filters->completed !== null,
            'space' => $filters->space !== null,
            'workspace' => $filters->workspace !== null,
        ];

        $definitions = self::controlDefinitions(
            $filters,
            $assignable,
            $labels,
            $workspaceNames,
            $spaceGroups,
            $spacesLoose,
            $byWorkspace
        );

        $controls = [];

        // ⚠️ EVERY DIMENSION, EVERY REQUEST — THE PAGE'S PANEL IS NOT A
        // DROPDOWN. `/search` exists so that the filters are READY: standing
        // open under the field, all of them, rather than behind a button and
        // then behind "+ Add filter". So this no longer keeps only the
        // dimensions the reader has set — it keeps every definition the
        // vocabulary could build. The three that can still be absent are
        // absent for the same reason they always were: `label`, `space` and
        // `workspace` answer `null` from `controlDefinitions()` when this
        // reader has no labels, no boards, or only one workspace, and a
        // control with nothing in it is not a filter.
        //
        // ⚠️ AND A DIMENSION A LIT QUICK CHIP ALSO WRITES IS DRAWN TOO. The
        // dropdown used to hide, say, Due while "Overdue" was on, because the
        // chip was standing in for the control; a panel that is always open
        // cannot have controls appearing and disappearing under the reader —
        // that is the same "not ready" the button was. Both write the same
        // query parameter and every control carries the current value, so the
        // chip and the select always agree (`quickChipDefinitions()`'s own
        // `covers`/`sole` say which dimension each chip writes; nothing reads
        // them here now).
        //
        // ⚠️ THE PANEL'S OWN ORDER — filters.blade.php's four groups, read top
        // to bottom: who (assignee, creator), what (priority, label, done),
        // when (due, created, modified, completed), where (workspace, space).
        foreach (['assignee', 'creator', 'priority', 'label', 'done', 'due', 'created', 'modified', 'completed', 'workspace', 'space'] as $key) {
            if (($definitions[$key] ?? null) !== null) {
                $controls[] = $definitions[$key];
            }
        }

        // ⚠️ NOTHING IS LEFT TO OFFER, AND THE KEY STAYS. Every dimension is
        // on the panel already, so "+ Add filter" has nothing to reveal —
        // `SearchFilters.tsx` draws no such button when this is empty. The
        // field itself is kept on the wire because the component still knows
        // how to reveal a dimension for a caller that sends a partial panel.
        $offer = [];

        // ⚠️ EVERY DIMENSION THAT IS SET MUST RIDE ALONG, DRAWN OR NOT — a real
        // `<form method="get">` (filters.blade.php:312-884) submits every
        // `<select>`'s value in one request, including the ones it marks
        // `hidden` rather than disabled (its own comment at :440: "the value
        // must go on submitting"). The container's `apply` visit is not a form
        // submit — it is `{...hidden, ...changed}` — so `hidden` has to
        // reconstruct what a submit gave for free, for the control the reader
        // is about to change as much as for the ones it never draws. Filtering
        // this list down to only the undrawn dimensions (as an earlier version
        // did) meant changing one drawn filter dropped every OTHER drawn one:
        // the `...changed` spread only overrides the single key that moved.
        $rawValues = [
            'assignee' => $filters->assignee,
            'creator' => $filters->creator,
            'priority' => $filters->priority,
            'label' => $filters->label,
            'done' => $filters->hideDone ? 'hide' : null,
            'due' => $filters->due,
            'created' => $filters->created,
            'modified' => $filters->modified,
            'completed' => $filters->completed,
            'space' => $filters->space,
            'workspace' => $filters->workspace,
        ];

        $hidden = [];

        if ($filters->search !== null) {
            $hidden[] = ['name' => 'q', 'value' => $filters->search];
        }

        foreach ($shown as $key => $isShown) {
            if ($isShown) {
                $hidden[] = ['name' => $key, 'value' => (string) $rawValues[$key]];
            }
        }

        $activeCount = $filters->activeCount();

        return [
            'label' => $activeCount === 0
                ? __('app.filter')
                : trans_choice('app.filters_count', $activeCount, ['count' => $activeCount]),
            'on' => $activeCount > 0,
            'clearHref' => $activeCount === 0
                ? null
                : '/search' . ViewState::query($filters->search === null ? [] : ['q' => $filters->search]),
            'quick' => $quick,
            'controls' => $controls,
            'offer' => $offer,
            'apply' => [
                'action' => '/search',
                'hidden' => $hidden,
            ],
            // ⚠️ `SearchFilterLabels` IS NAMED IN THE CONTRACT (§8.1) AND NEVER
            // DEFINED THERE — no batch had yet written the Tier B component
            // that would fix its field names, the way `SpacesCreateLabels`
            // was only pinned once `SpaceCreate.tsx` existed (see
            // `SpacesScreen`'s own docblock on that).
            //
            // ⚠️ THE CONSUMER'S SHAPE WON, AND THE CONSUMER IS
            // `resources/js/web/app/SearchFilters.tsx`. The contract named
            // `SearchFilterLabels` once and never spelled it out, so three
            // batches inferred it and inferred differently — this list shipped
            // four keys, the panel read seven, and `quickLegend` was the same
            // sentence as `quick` under another name. Every one of the seven
            // already existed in `lang/`; not one is new. `closePanel` is read
            // out of the `js` group ON PURPOSE and server-side, exactly as
            // `FilesController::pickers()` reads it — one sentence defined
            // once, in the group that already holds it, rather than a second
            // top-level key saying the same words.
            'labels' => [
                'clear' => __('app.clear_filters'),
                'title' => __('app.filter'),
                'quick' => __('app.quick_filters'),
                'add' => __('app.add_filter'),
                'empty' => __('app.no_more_filters'),
                'remove' => __('app.remove_filter'),
                'closePanel' => __('app.js.close_panel'),
                // ⚠️ THE WORD "on", SAID RATHER THAN ONLY COLOURED. Blade drew
                // `<span class="tasks-quick-state">` inside a lit quick chip
                // (`filters.blade.php:381-383`) precisely so a reader who does
                // not see the colour is still told the chip is on; the port
                // kept `aria-current` alone, which a sighted reader gets
                // nothing from.
                'quickOn' => __('app.quick_on'),
            ],
        ];
    }

    /**
     * `SearchProps.state` — decided here, once, never re-derived by the view.
     *
     * @param SpaceFilters $filters
     * @param Collection $tasks
     * @param Collection $notes
     * @param Collection $files
     * @return string 'prompt' | 'empty' | 'results'
     */
    private static function state(SpaceFilters $filters, Collection $tasks, Collection $notes, Collection $files): string
    {
        if ($filters->search === null) {
            return 'prompt';
        }

        return ($tasks->isEmpty() && $notes->isEmpty() && $files->isEmpty()) ? 'empty' : 'results';
    }

    /**
     * `SearchChips` — search.blade.php:22-64's whole `@if`/`@php` tree, decided
     * server-side.
     *
     * @param SpaceFilters $filters
     * @param array<int, string> $kinds
     * @param Collection $tasks
     * @param Collection $notes
     * @param Collection $files
     * @param bool $tasksTruncated
     * @param bool $notesTruncated
     * @param bool $filesTruncated
     * @param int $limit
     * @return array<string, ?string>
     */
    private static function chips(
        SpaceFilters $filters,
        array $kinds,
        Collection $tasks,
        Collection $notes,
        Collection $files,
        bool $tasksTruncated,
        bool $notesTruncated,
        bool $filesTruncated,
        int $limit,
    ): array {
        if ($filters->search === null) {
            return [
                'prompt' => __('app.search_prompt'),
                'task' => null,
                'note' => null,
                'file' => null,
                'capped' => null,
            ];
        }

        // ⚠️ A READER WHO NARROWED TO FEWER THAN THREE KINDS ASKED ON PURPOSE —
        // search.blade.php:46's `$askedFor`. A zero is worth saying once the
        // reader asked; on an ordinary (all-three) search an empty chip stays
        // silent instead.
        $askedFor = count($kinds) < 3;

        $taskOn = in_array('task', $kinds, true);
        $noteOn = in_array('note', $kinds, true);
        $fileOn = in_array('file', $kinds, true);

        $noteChip = $notes->isNotEmpty() || ($askedFor && $noteOn);
        $fileChip = $files->isNotEmpty() || ($askedFor && $fileOn);

        return [
            'prompt' => null,
            'task' => $taskOn
                ? trans_choice('app.result_count', $tasks->count(), ['count' => $tasks->count()])
                : null,
            'note' => $noteChip
                ? trans_choice('app.result_count_notes', $notes->count(), ['count' => $notes->count()])
                : null,
            'file' => $fileChip
                ? trans_choice('app.result_count_files', $files->count(), ['count' => $files->count()])
                : null,
            'capped' => ($tasksTruncated || $notesTruncated || $filesTruncated)
                ? __('app.results_capped', ['limit' => $limit])
                : null,
        ];
    }

    /**
     * `SearchKindPill[]`, from `SearchController::kindPills()`'s own answer.
     *
     * @param array<int, array{kind: string, on: bool, count: int, url: ?string}> $pills
     * @return array<int, array<string, mixed>>
     */
    private static function kindPillsWire(array $pills): array
    {
        $labels = [
            'task' => __('app.search_kind_tasks'),
            'note' => __('app.search_kind_notes'),
            'file' => __('app.search_kind_files'),
        ];

        return array_map(static fn (array $pill): array => [
            'kind' => $pill['kind'],
            'label' => $labels[$pill['kind']] ?? $pill['kind'],
            'on' => $pill['on'],
            // ⚠️ null WHEN THE PILL IS OFF — search.blade.php:216's own rule:
            // an off pill never printed a "0" it never counted.
            'count' => $pill['on'] ? (int) $pill['count'] : null,
            'href' => $pill['url'],
        ], $pills);
    }

    /**
     * `SearchForm`.
     *
     * @param SpaceFilters $filters
     * @return array<string, mixed>
     */
    private static function searchForm(SpaceFilters $filters): array
    {
        $kept = array_filter(
            Arr::except($filters->toArray(), ['q']),
            static fn ($value): bool => $value !== null && $value !== ''
        );

        $hidden = [];

        foreach ($kept as $name => $value) {
            $hidden[] = ['name' => $name, 'value' => (string) $value];
        }

        return [
            'action' => '/search',
            'value' => (string) ($filters->search ?? ''),
            'hidden' => $hidden,
            'maxLength' => SpaceFilters::MAX_SEARCH,
            'clearHref' => $filters->search === null ? null : '/search' . ViewState::query($kept),
        ];
    }

    /**
     * `TaskRowTask[]`, flat, in the same board-then-order sequence the page
     * has always drawn them in — see {@see self::groupedTasks()}.
     *
     * @param Collection<int, Task> $tasks
     * @param array<int, bool> $editableSpaces
     * @param Carbon $readerNow The reader's own now — {@see for()}'s own note.
     * @return array<int, array<string, mixed>>
     */
    private static function taskRows(Collection $tasks, array $editableSpaces, Carbon $readerNow): array
    {
        $rows = [];

        foreach (self::groupedTasks($tasks) as $group) {
            foreach ($group as $task) {
                $rows[] = self::taskRow($task, $editableSpaces, $readerNow);
            }
        }

        return $rows;
    }

    /**
     * One row — `TaskRowTask`.
     *
     * @param Task $task
     * @param array<int, bool> $editableSpaces
     * @param Carbon $readerNow The reader's own now — {@see for()}'s own note.
     * @return array<string, mixed>
     */
    private static function taskRow(Task $task, array $editableSpaces, Carbon $readerNow): array
    {
        $done = $task->completed_at !== null;

        return [
            'id' => (int) $task->id,
            'title' => (string) $task->title,
            'kind' => $task->kind(),
            'kindLabel' => match (true) {
                $task->isMilestone() => __('app.type_milestone'),
                $task->isApproval() => __('app.type_approval'),
                default => null,
            },
            'done' => $done,
            'doneLabel' => $done ? __('app.task_done') : null,
            'labels' => $task->labels->map(static fn ($label): array => self::labelChip($label))->values()->all(),
            'assignee' => $task->assignee === null ? null : [
                'name' => (string) $task->assignee->full_name,
            ],
            'due' => $task->due_date === null ? null : [
                'text' => DueLabel::forDate($task->due_date, $readerNow),
                'title' => $task->due_date->format('d/m/Y'),
                // ⚠️ `$readerNow`, THE SAME DAY `text` ABOVE IS SAID ON. The
                // tone and the word are one chip, and answering them on two
                // clocks is what put an "overdue" tone under the word "Today".
                'tone' => $task->isOverdue($readerNow) ? 'overdue' : 'plain',
            ],
            'canEdit' => !empty($editableSpaces[(int) $task->space_id]),
        ];
    }

    /**
     * `LabelChipShape`, colour re-validated here exactly as
     * `label-chip.blade.php:14` did — a row predating `LabelRequest`'s regex
     * reaches this unguarded otherwise.
     *
     * @param \App\Models\Label $label
     * @return array{id: int, name: string, color: ?string}
     */
    private static function labelChip($label): array
    {
        $color = preg_match('/^#[0-9a-fA-F]{6}$/', (string) $label->color) === 1 ? $label->color : null;

        return [
            'id' => (int) $label->id,
            'name' => (string) $label->name,
            'color' => $color,
        ];
    }

    /**
     * `SearchTaskGroup[]`, in the same order {@see self::taskRows()} draws —
     * both walk {@see self::groupedTasks()}.
     *
     * @param Collection<int, Task> $tasks
     * @param array<int, array{name: string, workspace: string|null}> $headings
     * @return array<int, array<string, mixed>>
     */
    private static function taskGroups(Collection $tasks, array $headings): array
    {
        $groups = [];

        foreach (self::groupedTasks($tasks) as $spaceId => $group) {
            $heading = $headings[$spaceId] ?? null;

            $groups[] = [
                'key' => (string) $spaceId,
                'name' => $heading['name'] ?? __('app.space'),
                'workspace' => $heading['workspace'] ?? null,
                'count' => $group->count(),
                'taskIds' => $group->map(static fn (Task $task): int => (int) $task->id)->values()->all(),
            ];
        }

        return $groups;
    }

    /**
     * Grouped by board id, in the order each board is first seen — the same
     * grouping `search.blade.php:289`'s own `$grouped` drew from.
     *
     * @param Collection<int, Task> $tasks
     * @return Collection<int, Collection<int, Task>>
     */
    private static function groupedTasks(Collection $tasks): Collection
    {
        // ⚠️ BY `->space`, WHICH SearchController PINNED to the board this
        // reader can see — `space_id` is the home, which may be private.
        return $tasks->groupBy(static fn (Task $task): int => (int) $task->space?->id);
    }

    /**
     * `ResultRow[]` for the notes section.
     *
     * @param Collection<int, Note> $notes
     * @param array<int, array{name: string, workspace: string|null}> $headings
     * @param string|null $search Centres each snippet on its match (D6).
     * @return array<int, array<string, mixed>>
     */
    private static function noteRows(Collection $notes, array $headings, ?string $search = null): array
    {
        return $notes->map(static fn (Note $note): array => [
            'id' => (int) $note->id,
            'kind' => 'note',
            'kindLabel' => __('app.result_kind_note'),
            'kindGlyph' => 'fas fa-note-sticky',
            'title' => (string) $note->title,
            'pinned' => $note->isPinned(),
            'second' => [
                'text' => $note->snippet(120, $search),
                'glyph' => null,
            ],
            'where' => [
                'name' => (string) ($note->space?->name ?? __('app.space')),
                'workspace' => $headings[(int) $note->space_id]['workspace'] ?? null,
            ],
            'href' => '/notes/' . (int) $note->id . '/open',
            'download' => false,
            // ⚠️ web/noteMenu.ts's own vocabulary, verbatim — search.blade.php:429.
            'offers' => 'pin postit',
        ])->values()->all();
    }

    /**
     * `ResultRow[]` for the files section.
     *
     * ⚠️ `second.text` IS NEVER NULL ON A FILE — `attachments.task_id` is
     * `NOT NULL` (contract §1, correction #9), so a file with no task is dead
     * markup and is not ported.
     *
     * @param Collection<int, Attachment> $files
     * @param array<int, array{name: string, workspace: string|null}> $headings
     * @return array<int, array<string, mixed>>
     */
    private static function fileRows(Collection $files, array $headings): array
    {
        return $files->map(static fn (Attachment $file): array => [
            'id' => (int) $file->id,
            'kind' => 'file',
            'kindLabel' => __('app.result_kind_file'),
            'kindGlyph' => 'fas fa-paperclip',
            'title' => (string) $file->original_name,
            'pinned' => false,
            'second' => [
                'text' => (string) ($file->task->title ?? $file->note->title ?? ''),
                'glyph' => 'fas fa-list-check',
            ],
            'where' => [
                'name' => (string) ($file->task?->space?->name ?? $file->note?->space?->name ?? __('app.space')),
                'workspace' => $headings[(int) ($file->task?->space?->id ?? $file->note?->space_id ?? 0)]['workspace'] ?? null,
            ],
            'href' => '/attachments/' . (int) $file->id,
            'download' => true,
            'offers' => null,
        ])->values()->all();
    }

    /**
     * `SearchEmpty`, or null off the `results`/`prompt` states.
     *
     * @param string $state
     * @param SpaceFilters $filters
     * @param array<int, string> $kinds
     * @param array<int, array{kind: string, on: bool, count: int, url: ?string}> $kindPills
     * @return array<string, mixed>|null
     */
    private static function empty(string $state, SpaceFilters $filters, array $kinds, array $kindPills): ?array
    {
        if ($state !== 'empty') {
            return null;
        }

        $allPillsOn = count($kindPills) === count(array_filter(
            $kindPills,
            static fn (array $pill): bool => $pill['on']
        ));

        $narrowed = $filters->isActive() || !$allPillsOn;
        $inTasks = in_array('task', $kinds, true);

        return [
            'title' => $narrowed
                ? __('app.no_results_narrowed', ['term' => $filters->search])
                : __('app.no_results', ['term' => $filters->search]),
            'binHref' => $inTasks ? '/trash' . ViewState::query(['q' => $filters->search]) : null,
            'binLabel' => $inTasks ? __('app.no_results_trash') : null,
        ];
    }

    /**
     * `SearchLabels` — every fixed word on the page.
     *
     * @return array<string, string>
     */
    private static function labels(): array
    {
        return [
            'search' => __('app.search'),
            'prompt' => __('app.search_prompt'),
            'searchPlaceholder' => __('app.search_placeholder'),
            'searchClear' => __('app.search_clear'),
            'clear' => __('app.clear_filters'),
            'kindsGroup' => __('app.search_filters'),
            'unassigned' => __('app.unassigned'),
            'notesHeading' => __('app.notes_view'),
            'filesHeading' => __('app.files_view'),
            'space' => __('app.space'),
            'rowMenu' => __('app.row_menu'),
        ];
    }

    /**
     * The five quick chips' raw definitions — filters.blade.php:224-278,
     * restricted to the five this page carries.
     *
     * @param SpaceFilters $filters
     * @return array<int, array{key: string, glyph: string, label: string, on: bool, covers: string, sole: bool, delta: array<string, mixed>}>
     */
    private static function quickChipDefinitions(SpaceFilters $filters): array
    {
        $doneWindow = TaskDateWindow::SET;

        return [
            [
                'key' => 'incomplete',
                'glyph' => 'far fa-circle',
                'label' => __('app.quick_incomplete'),
                'on' => $filters->hideDone,
                'covers' => 'done',
                'sole' => true,
                'delta' => $filters->hideDone
                    ? ['done' => null]
                    : ['done' => 'hide', 'completed' => null],
            ],
            [
                'key' => 'completed',
                'glyph' => 'fas fa-circle-check',
                'label' => __('app.quick_completed'),
                'on' => $filters->completed === $doneWindow,
                'covers' => 'completed',
                'sole' => false,
                'delta' => $filters->completed === $doneWindow
                    ? ['completed' => null]
                    : ['completed' => $doneWindow, 'done' => null],
            ],
            [
                'key' => 'mine',
                'glyph' => 'fas fa-user',
                'label' => __('app.quick_mine'),
                'on' => $filters->assignee === SpaceFilters::ME,
                'covers' => 'assignee',
                'sole' => false,
                'delta' => ['assignee' => $filters->assignee === SpaceFilters::ME ? null : SpaceFilters::ME],
            ],
            [
                'key' => 'overdue',
                'glyph' => 'fas fa-triangle-exclamation',
                'label' => __('app.window_overdue'),
                'on' => $filters->due === TaskDateWindow::OVERDUE,
                'covers' => 'due',
                'sole' => false,
                'delta' => ['due' => $filters->due === TaskDateWindow::OVERDUE ? null : TaskDateWindow::OVERDUE],
            ],
            [
                'key' => 'due-week',
                'glyph' => 'fas fa-calendar-week',
                'label' => __('app.window_next_week'),
                'on' => $filters->due === TaskDateWindow::WEEK,
                'covers' => 'due',
                'sole' => false,
                'delta' => ['due' => $filters->due === TaskDateWindow::WEEK ? null : TaskDateWindow::WEEK],
            ],
        ];
    }

    /**
     * Every dimension's own `SearchFilterControl`, keyed by name — including
     * ones the panel will not draw this request (`self::filterPanel()` filters
     * by `$drawn` afterwards). `label`/`space`/`workspace` are null when this
     * page has none to offer, exactly as their `@if` guards in
     * filters.blade.php draw nothing at all rather than an empty control.
     *
     * @param SpaceFilters $filters
     * @param array<int, array{id: int, name: string}> $assignable
     * @param Collection $labels
     * @param array<int, string> $workspaceNames
     * @param array<string, Collection> $spaceGroups
     * @param Collection $spacesLoose
     * @param bool $byWorkspace
     * @return array<string, array<string, mixed>|null>
     */
    private static function controlDefinitions(
        SpaceFilters $filters,
        array $assignable,
        Collection $labels,
        array $workspaceNames,
        array $spaceGroups,
        Collection $spacesLoose,
        bool $byWorkspace,
    ): array {
        $dueWindows = [
            TaskDateWindow::OVERDUE => __('app.window_overdue'),
            TaskDateWindow::TODAY => __('app.window_today'),
            TaskDateWindow::WEEK => __('app.window_next_week'),
            TaskDateWindow::MONTH => __('app.window_next_month'),
            TaskDateWindow::SET => __('app.window_dated'),
            TaskDateWindow::NONE => __('app.window_undated'),
        ];

        $pastWindows = [
            TaskDateWindow::TODAY => __('app.window_today'),
            TaskDateWindow::WEEK => __('app.window_last_week'),
            TaskDateWindow::MONTH => __('app.window_last_month'),
        ];

        $completedWindows = $pastWindows + [
            TaskDateWindow::SET => __('app.window_finished'),
            TaskDateWindow::NONE => __('app.window_unfinished'),
        ];

        $windowControl = static fn (string $name, string $label, ?string $value, string $anyLabel, array $windows): array => [
            'name' => $name,
            'label' => $label,
            'kind' => 'select',
            'value' => (string) ($value ?? ''),
            'options' => array_merge(
                [['value' => '', 'label' => $anyLabel, 'group' => null]],
                array_map(
                    static fn (string $windowValue, string $windowLabel): array => [
                        'value' => $windowValue,
                        'label' => $windowLabel,
                        'group' => null,
                    ],
                    array_keys($windows),
                    array_values($windows)
                )
            ),
        ];

        return [
            'assignee' => self::peopleControl(
                'assignee',
                __('app.assignee'),
                (string) ($filters->assignee ?? ''),
                __('app.any_assignee'),
                __('app.assigned_to_me'),
                __('app.unassigned'),
                $assignable
            ),
            'creator' => self::peopleControl(
                'creator',
                __('app.created_by'),
                (string) ($filters->creator ?? ''),
                __('app.any_creator'),
                __('app.created_by_me'),
                __('app.creator_unknown'),
                $assignable
            ),
            'priority' => [
                'name' => 'priority',
                'label' => __('app.priority'),
                'kind' => 'select',
                'value' => (string) ($filters->priority ?? ''),
                'options' => array_merge(
                    [['value' => '', 'label' => __('app.any_priority'), 'group' => null]],
                    array_map(
                        static fn (string $priority): array => [
                            'value' => $priority,
                            'label' => __('app.priority_' . $priority),
                            'group' => null,
                        ],
                        ['urgent', 'high', 'medium', 'low']
                    )
                ),
            ],
            'label' => $labels->isEmpty() ? null : [
                'name' => 'label',
                'label' => __('app.labels'),
                'kind' => 'select',
                'value' => (string) ($filters->label ?? ''),
                'options' => array_merge(
                    [
                        ['value' => '', 'label' => __('app.any_label'), 'group' => null],
                        ['value' => 'none', 'label' => __('app.unlabelled'), 'group' => null],
                    ],
                    $labels->map(static fn ($label): array => [
                        'value' => (string) $label->id,
                        'label' => (string) $label->name,
                        'group' => null,
                    ])->values()->all()
                ),
            ],
            'done' => [
                'name' => 'done',
                'label' => __('app.completion_status'),
                // ⚠️ THE SWITCH SAYS SOMETHING ELSE FROM ITS CAPTION, and
                // filters.blade.php:647-653 is where the pair comes from: the
                // caption names the DIMENSION ("Completion status") and the
                // switch names what turning it on DOES ("Hide completed").
                // The React port sent one label for both, which drew the field
                // as "Completion status / Completion status"; it was only ever
                // visible while the reader had already hidden completed tasks,
                // and the always-open panel puts it on every search.
                'switchLabel' => __('app.hide_completed'),
                'kind' => 'switch',
                'value' => $filters->hideDone ? 'hide' : '',
                'options' => [],
            ],
            'due' => $windowControl('due', __('app.filter_due'), $filters->due, __('app.any_due'), $dueWindows),
            'created' => $windowControl('created', __('app.created_on'), $filters->created, __('app.any_time'), $pastWindows),
            'modified' => $windowControl('modified', __('app.modified_on'), $filters->modified, __('app.any_time'), $pastWindows),
            'completed' => $windowControl('completed', __('app.completed_on'), $filters->completed, __('app.any_time'), $completedWindows),
            'workspace' => $byWorkspace ? [
                'name' => 'workspace',
                'label' => __('app.workspace'),
                'kind' => 'select',
                'value' => (string) ($filters->workspace ?? ''),
                'options' => array_merge(
                    [['value' => '', 'label' => __('app.any_workspace'), 'group' => null]],
                    array_map(
                        static fn (int $id, string $name): array => [
                            'value' => (string) $id,
                            'label' => $name,
                            'group' => null,
                        ],
                        array_keys($workspaceNames),
                        array_values($workspaceNames)
                    )
                ),
            ] : null,
            'space' => $spacesLoose->isEmpty() && $spaceGroups === [] ? null : [
                'name' => 'space',
                'label' => __('app.space'),
                'kind' => 'select',
                'value' => (string) ($filters->space ?? ''),
                'options' => array_merge(
                    [['value' => '', 'label' => __('app.any_space'), 'group' => null]],
                    self::spaceOptions($spaceGroups, $spacesLoose)
                ),
            ],
        ];
    }

    /**
     * One "who" control — assignee or created-by, the same shape
     * `filter-people.blade.php` draws with a native `<select>` in place of the
     * board's own typeahead (§8.3's named, deliberate loss).
     *
     * @param string $name
     * @param string $label
     * @param string $value
     * @param string $anyLabel
     * @param string $mineLabel
     * @param string $nobodyLabel
     * @param array<int, array{id: int, name: string}> $assignable
     * @return array<string, mixed>
     */
    private static function peopleControl(
        string $name,
        string $label,
        string $value,
        string $anyLabel,
        string $mineLabel,
        string $nobodyLabel,
        array $assignable,
    ): array {
        $options = [
            ['value' => '', 'label' => $anyLabel, 'group' => null],
            ['value' => SpaceFilters::ME, 'label' => $mineLabel, 'group' => null],
            ['value' => 'none', 'label' => $nobodyLabel, 'group' => null],
        ];

        foreach ($assignable as $person) {
            $options[] = ['value' => (string) $person['id'], 'label' => $person['name'], 'group' => null];
        }

        return [
            'name' => $name,
            'label' => $label,
            'kind' => 'select',
            'value' => $value,
            'options' => $options,
        ];
    }

    /**
     * The board select's own options — grouped by workspace where the reader
     * is in several, flat otherwise, exactly as filters.blade.php:871-884
     * draws them.
     *
     * @param array<string, Collection> $spaceGroups
     * @param Collection $spacesLoose
     * @return array<int, array{value: string, label: string, group: ?string}>
     */
    private static function spaceOptions(array $spaceGroups, Collection $spacesLoose): array
    {
        $options = [];

        foreach ($spaceGroups as $workspaceName => $spacesInGroup) {
            foreach ($spacesInGroup as $space) {
                $options[] = ['value' => (string) $space->id, 'label' => (string) $space->name, 'group' => $workspaceName];
            }
        }

        foreach ($spacesLoose as $space) {
            $options[] = ['value' => (string) $space->id, 'label' => (string) $space->name, 'group' => null];
        }

        return $options;
    }
}
