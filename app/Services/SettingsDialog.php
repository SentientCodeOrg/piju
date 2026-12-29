<?php

namespace App\Services;

use Illuminate\Http\Request;

/**
 * Everything the React settings dialog draws, as one array.
 *
 * ⚠️ THE SAME BUILDER FEEDS THE INERTIA `settings` PROP AND THE BLADE
 * ISLAND'S JSON BLOB, so the two hosts can never disagree — one call from
 * {@see \App\Http\Middleware\HandleInertiaRequests::share()}, one from the
 * Blade partial `settings-dialog.blade.php` a later step writes. Neither
 * host is allowed a second copy of this filtering.
 *
 * ⚠️ IT READS THE SAME TABLES THE VANILLA MODAL'S `settings-modal.blade.php`
 * (deleted by the flip) USED TO READ, AND FILTERS THEM THE SAME WAY:
 * `TasksNavigation::groups()['account']` through the same three gates the
 * tab bar and that modal both ran — `canEditApp()`,
 * `isSuperadminUser()`, `isTenantAdmin()`, exactly as {@see Chrome::gates()}
 * calls them — and `TasksSettingsIndex::entries()` through the same
 * `mayOpenPage` rule that file's `:84` stated. A tab this reader
 * may not open must not be offered here either, or the dialog fetches a
 * route that 403s.
 *
 * ⚠️ EVERY SENTENCE LEAVES HERE TRANSLATED, THROUGH THE SAME KEYS THE BLADE
 * PARTIAL ALREADY USES. No new `js`-group key is minted for this — a label
 * with no existing key ships as an English literal with a `// TODO(lang)`
 * marker naming the key a later pass should add, per AGENTS.md's rule that a
 * batch never edits `lang/*` itself.
 */
final class SettingsDialog
{
    /**
     * @return array<string, mixed>
     */
    public function props(Request $request): array
    {
        $isTenantAdminHere = fn (): bool => function_exists('isTenantAdmin') && isTenantAdmin();
        $tabs = TasksNavigation::permitted(
            TasksNavigation::groups()['account'] ?? [],
            fn (): bool => function_exists('canEditApp') && canEditApp(),
            fn (): bool => function_exists('isSuperadminUser') && isSuperadminUser(),
            $isTenantAdminHere
        );

        return [
            'sections' => $this->sections($tabs),
            'tabs' => $this->tabs($tabs),
            'index' => $this->index($tabs, $isTenantAdminHere, $request),
            'labels' => $this->labels(),
        ];
    }

    /**
     * The three labelled groups the dialog's rail draws, in
     * {@see TasksNavigation::sections()}'s own order — a section none of the
     * permitted tabs name is dropped rather than drawn over nothing, the same
     * rule the vanilla modal's `settings-modal.blade.php:71` (deleted by the
     * flip) stated.
     *
     * @param array<string, array<string, mixed>> $tabs Already permission-filtered.
     * @return list<array{key: string, label: string}>
     */
    private function sections(array $tabs): array
    {
        $named = array_column($tabs, 'section');
        $out = [];

        foreach (TasksNavigation::sections() as $key => $label) {
            if (in_array($key, $named, true)) {
                $out[] = ['key' => $key, 'label' => __($label)];
            }
        }

        return $out;
    }

    /**
     * @param array<string, array<string, mixed>> $tabs Already permission-filtered.
     * @return list<array<string, mixed>>
     */
    private function tabs(array $tabs): array
    {
        $out = [];

        foreach ($tabs as $key => $tab) {
            // ⚠️ `label` AND `title` ARE THE SAME STRING ON PURPOSE. The rail
            // row and the pane head say the same thing — the vanilla modal's
            // `settings-modal.blade.php:201,204` (deleted by the flip)
            // printed `__($tab['label'])` for the row and the identical value
            // again as `data-title` for the head; this is that duplication,
            // named twice for the two props the dialog's shell wants.
            $label = __($tab['label']);

            $out[] = [
                'key' => $key,
                'section' => (string) ($tab['section'] ?? ''),
                'label' => $label,
                'icon' => (string) $tab['icon'],
                'title' => $label,
                'dateline' => isset($tab['dateline']) ? __($tab['dateline']) : '',
                'path' => (string) $tab['path'],
            ];
        }

        return $out;
    }

    /**
     * The search index, filtered exactly as the vanilla modal's
     * `settings-modal.blade.php:101-129` (deleted by the flip) filtered it,
     * with `kind` added so the dialog's rail can tell a hit that
     * opens a tab from one that leaves the dialog for a page.
     *
     * @param array<string, array<string, mixed>> $tabs Already permission-filtered.
     * @return list<array<string, mixed>>
     */
    private function index(array $tabs, callable $isTenantAdminHere, Request $request): array
    {
        // The pages the active workspace shows: a personal one has no People or Teams, and Payments only on a paid plan.
        $admin = $isTenantAdminHere();
        $context = $admin ? WorkspaceSectionContext::forRequest($request) : ['personal' => false, 'plan' => ''];
        $pages = array_column(WorkspaceSection::pagesFor($context['personal'], $context['plan']), 'path');
        $mayOpenPage = static fn (array $entry): bool => ($entry['gate'] ?? '') !== 'admin'
            || ($admin && in_array($entry['page'], $pages, true) && !($context['personal'] && $entry['anchor'] === 'workspace-plan'));
        // ⚠️ EVERY INDEXED STRING TAKES THE PRODUCT'S NAME, because the index
        // is pure keys and cannot know which of them carry `:app` — the
        // vanilla modal's `settings-modal.blade.php:99` (deleted by the flip)
        // stated the same rule.
        $productName = ['app' => config('app.name')];

        $entries = array_filter(
            TasksSettingsIndex::entries(),
            static fn (array $entry): bool => isset($entry['page'])
                ? $mayOpenPage($entry)
                : isset($tabs[$entry['tab']])
        );

        return array_values(array_map(
            function (array $entry) use ($tabs, $productName, $context): array {
                $label = __($entry['label'], $productName);
                $hint = $entry['hint'] ? __($entry['hint'], $productName) : '';

                if (isset($entry['page'])) {
                    // ⚠️ THE ANCHOR RIDES IN THE HREF, NOT AS A SEPARATE KEY —
                    // `PageSearchEntry` (`packages/core/settings/search.ts`)
                    // never carried one; the vanilla modal's
                    // `settings-modal.js:378` (deleted at `8cb4aeb`) built
                    // this exact string as `hit.page + '#' + hit.anchor`.
                    // `Dialog.tsx`'s `onOpenPage` still takes the whole href
                    // as one string, so this is the one place that promise
                    // can be kept.
                    $anchor = (string) ($entry['anchor'] ?? '');

                    return [
                        'kind' => 'page',
                        'href' => url($entry['page']) . ($anchor !== '' ? '#' . $anchor : ''),
                        'label' => $label,
                        'hint' => $hint,
                        'where' => __($context['personal'] ? 'app.personal_workspace' : 'app.collaboration') . ' › '
                            . __((string) WorkspaceSection::labelFor($entry['page'])),
                    ];
                }

                $out = [
                    'kind' => 'tab',
                    'tab' => $entry['tab'],
                    'label' => $label,
                    'hint' => $hint,
                    'where' => __($tabs[$entry['tab']]['label']),
                ];

                if (($entry['anchor'] ?? '') !== '') {
                    $out['anchor'] = $entry['anchor'];
                }

                if (($entry['query'] ?? '') !== '') {
                    $out['query'] = $entry['query'];
                }

                return $out;
            },
            $entries
        ));
    }

    /**
     * The dialog's own chrome, in the keys the vanilla modal's
     * `settings-modal.blade.php` (deleted by the flip) used where one
     * existed.
     *
     * `loading`, `retry` and `unavailable` are this dialog's own keys: the
     * vanilla modal's spinner carried no text, its failed-tab message had no
     * retry button, and it never met a tab with no component behind it.
     *
     * @return array<string, string>
     */
    private function labels(): array
    {
        return [
            // The long form is the search box's own aria-label — the vanilla
            // modal's `settings-modal.blade.php:184` (deleted by the flip);
            // the short one is what sits in the box as a placeholder
            // (`:182`) — the dialog wants both as separate props rather than
            // one string doing both jobs.
            'searchLabel' => __('app.settings_search_placeholder'),
            'searchPlaceholder' => __('app.settings_search_short'),
            // ⚠️ `:term` LEFT LITERAL, the same trick `Chrome::rail()`'s
            // activity badge plays with `:count`: the term is only known once
            // the reader has typed one, in the browser, so the placeholder
            // rides in the string for the client to fill.
            'noHits' => __('app.settings_search_none', ['term' => ':term']),
            'close' => __('app.close'),
            'openInPage' => __('app.open_in_page'),
            'loading' => __('app.settings_loading'),
            'failed' => __('app.settings_panel_failed'),
            'retry' => __('app.settings_retry'),
            'unavailable' => __('app.settings_tab_unavailable'),
            // A phone shows the rail and the pane one at a time; this is the way back.
            'back' => __('app.settings_back'),
        ];
    }
}
