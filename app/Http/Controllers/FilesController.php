<?php

/**
 * Files Controller
 *
 * One board's file cabinet: every attachment on its work, in one place.
 *
 * ⚠️ IT IS A READ AND IT IS GATED LIKE ONE — `auth` on the route group and the
 * board's own visibility here, through `findSpaceOr404()`, which is the gate
 * that actually decides anything. Nothing on
 * this page writes; deleting a file stays in the drawer, where the per-file rule
 * (the uploader may remove their own) already lives and is already enforced by
 * {@see \App\Services\TaskAttachmentService}. A second delete affordance
 * here would be a second copy of that rule.
 *
 * ⚠️ THE SCOPE IS THE WHOLE POINT. This lists files across a board rather than
 * one task, so the access check has to be the task-level one applied to every
 * row — leak surface #5 at board scale. {@see \App\Services\SpaceFileLister}
 * does it with `Task::visibleTo()`; this controller only resolves the board.
 *
 * ⚠️ THE PAGE IS REACT NOW (work surfaces page 4). `appScreen()` renders
 * `App/Files`; everything below builds its props rather than a Blade view's
 * variables. `mast` — the board's identity, audience, pin and the four
 * popover write endpoints — is {@see \App\Services\SpaceMast}'s, built once so
 * Notes and My tasks reuse it; `tabs` is {@see \App\Services\SpaceTabStrip}'s,
 * built once so Activity reuses it too. This controller's own job stays what
 * it always was: resolve the board and turn `SpaceFileLister`'s rows into the
 * cabinet's own props.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\AttachmentDocumentConverter;
use App\Services\SpaceFileLister;
use App\Services\SpaceMast;
use App\Services\SpaceTabStrip;
use App\Services\TaskSavedViewService;
use App\Services\ViewPreference;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use App\Support\SpacePath;

class FilesController extends Controller
{
    use RendersAppScreen;
    use ResolvesTaskAccess;

    /**
     * @param SpaceFileLister $files
     */
    public function __construct(private readonly SpaceFileLister $files)
    {
    }

    /**
     * Every file on one board.
     *
     * GET /tasks/{space}?view=files — routed here by SpaceController, the same
     * way the bin is. A view of a board belongs at the board's own URL: the
     * switcher that reaches it is the board's, and a reader who copies the link
     * hands somebody the board they were looking at.
     *
     * ⚠️ AND GET /tasks/mine?view=files, WHICH IS THE SAME SCREEN AT A SECOND
     * PATH. My tasks is anchored on the reader's own board, so "the files on
     * this board" is a question it CAN ask — of the one board it arranges. It
     * delegates here exactly as SpaceController does and hands `$basePath`,
     * because the one thing that must differ is where the page says it lives:
     * a switcher built from `/tasks/{id}` would walk the reader off My tasks
     * and onto the personal board's own page, which lists strictly less (it has
     * no work assigned to them elsewhere). Nothing else about the screen
     * changes, which is why this is a parameter rather than a second method.
     *
     * @param Request $request
     * @param int $space
     * @param string|null $basePath Where the page's own links point. The
     *                              board's numbered path when absent.
     * @return InertiaResponse
     */
    public function forSpace(Request $request, int $space, ?string $basePath = null): InertiaResponse
    {
        [$name, $props] = $this->screenForSpace($request, $space, $basePath);

        return $this->appScreen($request, 'App/Files', $name . ' · ' . __('app.files_view'), $props);
    }

    /** The same cabinet data for the desktop bearer, without Inertia's lazy popover props. */
    public function apiForSpace(Request $request, int $space): JsonResponse
    {
        [, $props] = $this->screenForSpace($request, $space);
        unset($props['access'], $props['identityCatalogue']);

        return response()->json($props);
    }

    /** @return array{0: string, 1: array<string, mixed>} */
    private function screenForSpace(Request $request, int $space, ?string $basePath = null): array
    {
        $found = $this->findSpaceOr404($space);
        $adminId = $this->adminId();
        $spaceId = (int) $found->id;

        // ⚠️ ASKED ONCE, FOR THE PAGE, and not per file — the same question
        // the drawer's payload asks for the same reason. Whether a .docx can
        // be previewed depends on a LibreOffice this instance may not have,
        // and the deploy hook does not rebuild the image; a tile offered
        // without it would 404 on every click.
        $canConvert = app(AttachmentDocumentConverter::class)->isAvailable();

        $query = $request->query();

        // ⚠️ WHAT THE BOARD PUT IN THE QUERY STRING, CARRIED THROUGH UNTOUCHED.
        // A reader arrives here from the board's own switcher with their
        // filters, order and grouping in the URL; every link and form on this
        // page hands them back, so stepping onto Files and back does not empty
        // controls the reader set and never touched. This page's OWN four
        // parameters wear an `f` prefix precisely so the two sets can share one
        // query string — see {@see SpaceFileLister::forSpace()}.
        $boardQuery = array_diff_key($query, array_flip(['view', 'fq', 'ftype', 'fby', 'fsort']));

        // ⚠️ WHERE THIS BOARD LIVES, for the reason the space page states:
        // every self-link is built from it, so the page keeps the path the
        // reader arrived by rather than jumping to the numbered one. On My
        // tasks that path is `/tasks/mine` — see $basePath above.
        $spaceUrl = $basePath ?? SpacePath::for($spaceId, $found->name);

        // The three controls' current answers, read back from the request
        // rather than from the rows: a filter that matched nothing must
        // still be drawn as chosen, or the reader is shown an empty page
        // with no explanation of why.
        $fileSearch = is_string($query['fq'] ?? null) ? trim((string) $query['fq']) : '';
        $fileType = in_array($query['ftype'] ?? null, SpaceFileLister::TYPES, true)
            ? (string) $query['ftype']
            : '';
        $fileUploader = is_numeric($query['fby'] ?? null) ? (int) $query['fby'] : 0;
        $fileSort = in_array($query['fsort'] ?? null, SpaceFileLister::SORTS, true)
            ? (string) $query['fsort']
            : SpaceFileLister::RECENT;

        // ⚠️ WHETHER THE BOARD TAB MAY STAY A BARE URL. A bare board URL
        // is the request a starred saved view answers AND the one the
        // remembered view preference answers, so a reader whose usual seat
        // is the list pressed "Board" here and landed on the list.
        // {@see TaskSavedViewService::switchTo()}, which every page drawing
        // the switcher goes through.
        //
        // ⚠️ '' FOR THE VIEW ON SCREEN, and deliberately: this screen is
        // not one of ViewPreference::VIEWS and is never remembered, so
        // storage is the whole answer here. {@see ViewPreference::claimsBareUrl()}.
        $bareUrlClaimed = ViewPreference::claimsBareUrl(
            app(ViewPreference::class)->stored($adminId, $spaceId),
            '',
            // ⚠️ WHOSE DEFAULT DEPENDS ON WHOSE TABS THESE ARE — the rule
            // lives in the service, because this exact branch was pasted
            // into two controllers. {@see TaskSavedViewService::defaultForScreen()}.
            app(TaskSavedViewService::class)->defaultForScreen($basePath, $spaceId, $adminId) !== null
        );

        // ⚠️ THREE QUESTIONS, ONE QUERY. SpaceFileLister memoises the board's
        // attachments for the life of the request, so asking it for the rows,
        // for the people in them and for whether it had to stop costs what
        // asking once used to — `uploaders` included, which never rides the
        // wire itself: it only shapes `pickers.uploader` below.
        $files = $this->files->forSpace($spaceId, $adminId, $query, $canConvert);
        $uploaders = $this->files->uploadersFor($spaceId, $adminId);
        $truncated = $this->files->truncated($spaceId, $adminId);

        $filesNarrowed = $fileSearch !== '' || $fileType !== '' || $fileUploader > 0;

        // What the three pickers keep between them. Each one below overrides
        // its own key and leaves the other two standing.
        $filesState = [
            'fq' => $fileSearch,
            'ftype' => $fileType,
            'fby' => $fileUploader > 0 ? (string) $fileUploader : '',
            'fsort' => $fileSort === SpaceFileLister::RECENT ? '' : $fileSort,
        ];

        // ⚠️ HOISTED, because every picker entry, the clear link and the
        // search form's hidden fields all append to the same base. See
        // files.blade.php's own note: a control that built its own idea of
        // what rides along is how one of them comes to quietly clear another.
        $filesQuery = static function (array $extra) use ($spaceUrl, $boardQuery): string {
            $parameters = array_filter(
                array_merge($boardQuery, ['view' => 'files'], $extra),
                static fn ($value): bool => $value !== null && $value !== ''
            );

            return $spaceUrl . '?' . http_build_query($parameters);
        };

        $totalBytes = (int) array_sum(array_column($files, 'size_bytes'));

        $props = [
            'mast' => SpaceMast::for($found, $adminId, $basePath),
            'tabs' => SpaceTabStrip::for(
                $spaceId,
                $spaceUrl,
                $boardQuery,
                'files',
                // ⚠️ FILES' OWN $viewHref, verbatim from files.blade.php — NOT
                // Activity's. Every tab here runs through switchTo() so the
                // Board tab names itself where a starred saved view or the
                // remembered preference would otherwise answer a bare URL.
                static function (?string $wanted) use ($spaceUrl, $boardQuery, $bareUrlClaimed): string {
                    $parameters = array_filter(
                        array_merge($boardQuery, [
                            'view' => TaskSavedViewService::switchTo($wanted, $bareUrlClaimed),
                        ]),
                        static fn ($value): bool => $value !== null && $value !== ''
                    );

                    return $spaceUrl . ($parameters === [] ? '' : '?' . http_build_query($parameters));
                },
                // My tasks has a fixed strip, no Activity view and — now that
                // its own Notes tab redirects to `/notes` — no Notes tab
                // either.
                without: $basePath === '/mine' ? ['activity', 'notes'] : null,
                tenantId: $basePath === '/mine' ? 0 : (int) $found->tenant_id
            ),
            'pickers' => $this->pickers($filesQuery, $filesState, $fileType, $fileUploader, $fileSort, $uploaders),
            'clearHref' => $filesNarrowed ? $filesQuery(['fsort' => $filesState['fsort']]) : null,
            'search' => [
                'action' => $spaceUrl,
                'value' => $fileSearch,
                'hidden' => $this->hiddenFields($boardQuery, $filesState),
            ],
            'files' => array_map([$this, 'row'], $files),
            'truncated' => $truncated,
            'truncatedNote' => $truncated
                ? __('app.files_truncated', ['count' => SpaceFileLister::CEILING])
                : null,
            'empty' => $files === [] ? [
                'title' => $filesNarrowed
                    ? __('app.files_empty_filtered')
                    : ($found->isPersonal() ? __('app.files_personal_empty') : __('app.files_empty')),
                'hint' => $filesNarrowed ? null : __('app.files_empty_hint'),
            ] : null,
            'countChip' => trans_choice('app.files_count', count($files), ['count' => count($files)]),
            'totalChip' => $files !== []
                ? __('app.files_total_size', ['size' => SpaceFileLister::weightLabel($totalBytes)])
                : null,
            'labels' => [
                'layoutGrid' => __('app.files_layout_grid'),
                'layoutList' => __('app.files_layout_list'),
                'clear' => __('app.files_clear'),
                // ⚠️ THE `js` GROUP READ FROM THE SERVER, DELIBERATELY. This is
                // `toolbar-picker.js`'s own word for the ✕ it injects into every
                // Blade panel head, and the React panel draws the same button in
                // the same corner — one sentence, defined once, rather than a
                // second top-level key saying "Close" beside the first.
                'closePanel' => __('app.js.close_panel'),

                'search' => __('app.files_search_placeholder'),
                'download' => __('app.files_download'),
                'preview' => __('app.files_preview'),
            ],
            // ⚠️ TOP-LEVEL, NOT NESTED IN `mast` — Inertia's `only` names
            // top-level keys and cannot reach inside an array prop. Both are
            // `Inertia::optional()`, so both are ABSENT from the first render
            // and answered only by the partial visit a popover's own open
            // fires — {@see \App\Services\SpaceMast::access()} and
            // {@see \App\Services\SpaceMast::identityCatalogue()}.
            'access' => Inertia::optional(static fn (): array => SpaceMast::access($found, $adminId)),
            'identityCatalogue' => Inertia::optional(static fn (): array => SpaceMast::identityCatalogue()),
        ];

        return [$found->name, $props];
    }

    /**
     * The three toolbar pickers — type, uploader, sort — in the order the
     * toolbar draws them.
     *
     * ⚠️ `clearHref` IS EACH PICKER'S OWN ✕, AND IT IS NOT `clearHref` AT THE
     * TOP OF THE PAGE. That one — `$filesNarrowed`'s — empties the type, the
     * uploader AND the words in a single press and keeps the order, because it
     * stands beside all three (`files.blade.php`'s own comment). These undo ONE
     * control each and nothing else, which is what `.tasks-picker-off` means
     * everywhere else in the product: `sort-menu.blade.php` welds one to the
     * order button, `filters.blade.php` to the filter button. The Files toolbar
     * was written without them and the stylesheet was not — `app.css` carries
     * `.tasks-toolbar > .tasks-files-picker > .tasks-picker-off` at two widths
     * with nothing to style — so a reader who had picked "Images" could only
     * get back by opening the panel again and finding "All files", or by
     * pressing a Clear that also threw away their search.
     *
     * Null where there is nothing to undo, so the view draws no ✕ on a picker
     * sitting at its default — including sort, whose default is RECENT rather
     * than an empty string.
     *
     * @param callable $filesQuery `fn(array $extra): string`.
     * @param array<string, string> $filesState
     * @param string $fileType
     * @param int $fileUploader
     * @param string $fileSort
     * @param array<int, array{id: int, name: string}> $uploaders
     * @return array{type: array<string, mixed>, uploader: array<string, mixed>|null, sort: array<string, mixed>}
     */
    private function pickers(
        callable $filesQuery,
        array $filesState,
        string $fileType,
        int $fileUploader,
        string $fileSort,
        array $uploaders
    ): array {
        $typeNames = ['' => __('app.files_type_all')];

        foreach (SpaceFileLister::TYPES as $typeKey) {
            $typeNames[$typeKey] = __('app.files_type_' . $typeKey);
        }

        $typeChoices = [];

        foreach ($typeNames as $key => $said) {
            $typeChoices[] = [
                'key' => $key,
                'label' => $said,
                'href' => $filesQuery(['ftype' => $key] + $filesState),
                'glyph' => $key === '' ? 'fas fa-asterisk' : 'fas ' . SpaceFileLister::glyphFor($key),
                'current' => $fileType === $key,
            ];
        }

        $typePicker = [
            'label' => $typeNames[$fileType] ?? $typeNames[''],
            'title' => __('app.files_type_all'),
            'glyph' => 'fas fa-filter',
            'on' => $fileType !== '',
            'choices' => $typeChoices,
            'clearHref' => $fileType === '' ? null : $filesQuery(['ftype' => ''] + $filesState),
        ];

        // ⚠️ NULL WHERE ONLY ONE PERSON HAS UPLOADED ANYTHING — a picker with
        // one option lies about having a choice.
        $uploaderPicker = null;

        if (count($uploaders) > 1) {
            $chosen = collect($uploaders)->firstWhere('id', $fileUploader);

            $uploaderChoices = [[
                'key' => '',
                'label' => __('app.files_by_all'),
                'href' => $filesQuery(['fby' => ''] + $filesState),
                'glyph' => 'fas fa-users',
                'current' => $fileUploader === 0,
            ]];

            foreach ($uploaders as $person) {
                $uploaderChoices[] = [
                    'key' => (string) $person['id'],
                    'label' => $person['name'],
                    'href' => $filesQuery(['fby' => (string) $person['id']] + $filesState),
                    'glyph' => 'fas fa-user',
                    'current' => $fileUploader === $person['id'],
                ];
            }

            $uploaderPicker = [
                'label' => $chosen['name'] ?? __('app.files_by_all'),
                'title' => __('app.files_by'),
                'glyph' => 'fas fa-user',
                'on' => $fileUploader > 0,
                'choices' => $uploaderChoices,
                'clearHref' => $fileUploader > 0 ? $filesQuery(['fby' => ''] + $filesState) : null,
            ];
        }

        $sortNames = [
            SpaceFileLister::RECENT => __('app.files_sort_recent'),
            SpaceFileLister::OLDEST => __('app.files_sort_oldest'),
            SpaceFileLister::NAME => __('app.files_sort_name'),
            SpaceFileLister::LARGEST => __('app.files_sort_largest'),
        ];

        $sortChoices = [];

        foreach ($sortNames as $key => $said) {
            $sortChoices[] = [
                'key' => $key,
                'label' => $said,
                'href' => $filesQuery(['fsort' => $key === SpaceFileLister::RECENT ? '' : $key] + $filesState),
                // The sort picker draws no glyph on its entries — files.blade.php's own.
                'glyph' => null,
                'current' => $fileSort === $key,
            ];
        }

        $sortPicker = [
            'label' => $sortNames[$fileSort],
            'title' => __('app.sort'),
            'glyph' => 'fas fa-arrow-down-short-wide',
            'on' => $fileSort !== SpaceFileLister::RECENT,
            'choices' => $sortChoices,
            'clearHref' => $fileSort === SpaceFileLister::RECENT
                ? null
                : $filesQuery(['fsort' => ''] + $filesState),
        ];

        return ['type' => $typePicker, 'uploader' => $uploaderPicker, 'sort' => $sortPicker];
    }

    /**
     * The search form's hidden fields — `$boardQuery`, ALREADY FLATTENED (an
     * array value becomes repeated entries whose name ends in `[]`), then the
     * three controls this form must not silently clear.
     *
     * @param array<string, mixed> $boardQuery
     * @param array<string, string> $filesState
     * @return array<int, array{name: string, value: string}>
     */
    private function hiddenFields(array $boardQuery, array $filesState): array
    {
        $hidden = [['name' => 'view', 'value' => 'files']];

        foreach ($boardQuery as $key => $value) {
            foreach ((is_array($value) ? $value : [$value]) as $one) {
                if (is_scalar($one)) {
                    $hidden[] = [
                        'name' => $key . (is_array($value) ? '[]' : ''),
                        'value' => (string) $one,
                    ];
                }
            }
        }

        foreach (['ftype' => $filesState['ftype'], 'fby' => $filesState['fby'], 'fsort' => $filesState['fsort']] as $key => $value) {
            if ($value !== '') {
                $hidden[] = ['name' => $key, 'value' => $value];
            }
        }

        return $hidden;
    }

    /**
     * One `SpaceFileLister` row, as `FilesRow`.
     *
     * @param array<string, mixed> $file
     * @return array<string, mixed>
     */
    private function row(array $file): array
    {
        $thumbHref = $file['thumbnail'] ? '/attachments/' . $file['id'] . '/preview' : null;

        return [
            'id' => (int) $file['id'],
            'name' => (string) $file['name'],
            'glyph' => 'fas ' . SpaceFileLister::glyphFor($file['type']),
            'preview' => $file['preview_kind'],
            'thumb' => (bool) $file['thumbnail'],
            'thumbHref' => $thumbHref,
            'downloadHref' => '/attachments/' . $file['id'],
            'taskHref' => $file['note_id'] !== null
                ? '/notes/' . $file['note_id'] . '/open'
                : '/items/' . $file['task_id'] . '/open',
            'taskTitle' => (string) $file['task_title'],
            'taskDone' => (bool) $file['task_done'],
            'uploader' => (string) $file['uploader'],
            'when' => inReaderZone($file['uploaded_at'], 'd/m/Y'),
            'whenFull' => inReaderZone($file['uploaded_at']),
            'size' => (string) $file['size'],
            'sizeBytes' => (int) $file['size_bytes'],
            // ⚠️ `openLabel`/`saveLabel` DROPPED HERE (fixer round,
            // 2026-09-06) — neither was a translated sentence, both were a
            // literal ': ' join of a label already on the wire (`labels.preview`
            // / `labels.download`) with `name`, itself already on the row. The
            // view composes them now; `taskLabel` stays because its
            // placeholder's word order is a real translation decision.
            'taskLabel' => $file['note_id'] !== null
                ? __('app.files_open_note', ['note' => $file['task_title']])
                : __('app.files_open_task', ['task' => $file['task_title']]),
        ];
    }
}
