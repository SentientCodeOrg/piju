<?php

namespace App\Services;

/**
 * The quick-search overlay's own vocabulary — the 27 `__()` (and one bare
 * `__()`) calls `resources/views/app/partials/search-modal.blade.php` used to
 * make, now that its chrome is drawn in the browser by a React dialog under
 * `resources/js/web/chrome/`. {@see BlockRepeatChrome} is this class's own
 * precedent; read its docblock first, this one states only where the search
 * overlay's own arithmetic differs.
 *
 * ⚠️ THAT PARTIAL IS DELETED IN A LATER STEP, AND THIS CLASS IS WHERE ITS
 * ROOT-ONLY `__()` CALLS LIVE FROM HERE ON. Phase 8 round 4b-i takes the
 * markup; `App\Services\Chrome::dialogs()` puts the bundle below on the
 * shared `chrome` prop of every non-guest Inertia page, as a `search` sibling
 * of `blockRepeat`.
 *
 * ⚠️ TWENTY OF THE OVERLAY'S KEYS ARE ROOT-ONLY, AND THAT IS WHY THIS CLASS
 * EXISTS AT ALL. `PijuT`/`t()` in the browser reads only the `js` group of
 * `lang/{locale}/app.php` — checked in PHP, against `lang/en`, `lang/it` and
 * `lang/es` alike: `search_filters`, `search_kind_tasks`, `search_kind_notes`,
 * `search_kind_files`, `search_kind_off_person`, `any_assignee`,
 * `search_pick_me`, `search_pick_unassigned`, `search_pick_no_people`,
 * `space`, `any_space`, `search_pick_no_spaces`, `search_pick_filter`,
 * `search_prompt`, `no_results`, `no_results_narrowed`, `no_results_trash`,
 * `results_capped`, `search_advanced` and `search_advanced_hint` sit at ROOT
 * level alone — twenty keys, not nineteen: the brief this class was built
 * from labelled this list "(19)" but enumerated twenty, and counting it by
 * hand against `lang/en/app.php` in PHP confirms twenty is the real number.
 * A browser call `t('search_prompt')` would render the literal key on the
 * idle hint, in every locale — AGENTS.md's own house rule: a screen whose
 * sentences cannot change before the server speaks again gets them from its
 * controller as props.
 *
 * ⚠️ FOUR OF THOSE TWENTY ARE READ TWICE IN THE BLADE —
 * `search_kind_off_person`, `any_assignee`, `any_space` and
 * `search_pick_filter` each label two elements (a toggle's title and its
 * off-reason, a pill and its default pick, and so on) — which is why the
 * partial carried 27 call sites over only 23 unique `app.php` keys (20
 * root-only + the three below). One prop per KEY, not per call site: the
 * repeats read the same array entry twice, same as the Blade read the same
 * `__()` result twice.
 *
 * ⚠️ THE OTHER THREE — `search`, `search_placeholder`, `assignee` — EXIST IN
 * BOTH GROUPS AND TAKE THE PROP ANYWAY, RATHER THAN READING FROM `js`, for
 * {@see BlockRepeatChrome}'s own reason restated: the two copies agree today
 * and nothing keeps them in step. Twenty-three labels from one source beats
 * twenty-from-a-prop-and-three-from-`t()` — a dialog whose field label came
 * from `t()` while its empty-state hint came from a prop would be two sources
 * of truth for one panel, agreeing by coincidence rather than by
 * construction.
 *
 * ⚠️ A THIRD CHANNEL, AND IT IS THE ONE WORD IN THE BUNDLE THAT DOES NOT COME
 * FROM `app.php` AT ALL. The Blade's close button is `__('Close')`, with no
 * `app.` prefix — a dotless key resolves against `lang/{locale}.json`, a
 * mechanism `TranslationsAgreeTest` and `ServerTranslationsExistTest` do not
 * reach at all (both work file-and-key, and a JSON translation string has
 * neither). This repository carries no `lang/en.json`, so English falls
 * through to the key itself — which happens to already be the correct
 * English word — while `lang/it.json` and `lang/es.json` do translate it.
 * `Chrome::bottom()`'s own `'close' => __('Close')` is the existing
 * precedent for calling it exactly this way.
 *
 * ⚠️ DELIBERATELY NOT IN THIS BUNDLE: `result_kind_note`, `result_kind_file`
 * and `row_menu`. All three are composed AFTER an answer arrives — one per
 * result row, once `/search/results` has actually returned rows — and they
 * already live in the `js` group in every locale, read through `t()` by the
 * browser. Only the field names that cannot change once the page has
 * rendered belong in this bundle; {@see BlockRepeatChrome}'s own docblock and
 * {@see ScheduleChrome}'s draw the identical line for their own dialogs.
 *
 * ⚠️ AND `result_kind_task` IS IN NEITHER GROUP, IN ANY LOCALE — checked
 * alongside the twenty-three `app.php` keys above, not assumed. A task draws
 * no kind badge in the result list, which is exactly why nothing has ever
 * gone looking for this key and nothing has ever missed it.
 *
 * ⚠️ TWO FACTS RIDE BESIDE THE WORDS, DELIBERATELY NOT FOLDED INTO
 * `labels()`. The field's `maxlength` is `SpaceFilters::MAX_SEARCH` — the
 * same cap `SpaceFilters` applies server-side to the term it is handed — and
 * the "Search page" and "Trash" links are `route('app.search')` and
 * `route('app.trash')`. Neither is a translated word, and a method called
 * `labels()` returning an integer among twenty-four strings would be the
 * one entry in the array a reader has to stop and ask about. They ship from
 * {@see self::maxSearchLength()} and {@see self::urls()} instead — beside
 * `labels()`, in the same class, because they are still facts that cannot
 * change once the page has rendered and still belong on the shared `chrome`
 * prop rather than recomputed in the browser.
 *
 * ⚠️ ONE BUNDLE, NOT ONE PER SURFACE — {@see BlockRepeatChrome}'s own
 * argument restated. The overlay opens from the rail's search link and from
 * `⌘K`/`Ctrl+K` on every page in the product, so the wiring sends this
 * bundle once, on the SHARED chrome prop ({@see Chrome::dialogs()}), rather
 * than from whichever screen happens to be open when the shortcut fires.
 *
 * @package App\Services
 */
final class SearchChrome
{
    /**
     * Every word the overlay is drawn with. Twenty-three come from
     * `lang/{locale}/app.php` (twenty root-only, three in both groups — see
     * this class's own docblock); the twenty-fourth, `close`, comes from
     * `lang/{locale}.json` through a dotless `__('Close')`.
     *
     * @return array<string, string>
     */
    public static function labels(): array
    {
        return [
            // ⚠️ THE TWENTY ROOT-ONLY KEYS — see this class's own docblock.
            'searchFilters' => __('app.search_filters'),
            'searchKindTasks' => __('app.search_kind_tasks'),
            'searchKindNotes' => __('app.search_kind_notes'),
            'searchKindFiles' => __('app.search_kind_files'),
            'searchKindOffPerson' => __('app.search_kind_off_person'),
            'anyAssignee' => __('app.any_assignee'),
            'searchPickMe' => __('app.search_pick_me'),
            'searchPickUnassigned' => __('app.search_pick_unassigned'),
            'searchPickNoPeople' => __('app.search_pick_no_people'),
            'space' => __('app.space'),
            'anySpace' => __('app.any_space'),
            'searchPickNoSpaces' => __('app.search_pick_no_spaces'),
            'searchPickFilter' => __('app.search_pick_filter'),
            'searchPrompt' => __('app.search_prompt'),
            'noResults' => __('app.no_results'),
            'noResultsNarrowed' => __('app.no_results_narrowed'),
            'noResultsTrash' => __('app.no_results_trash'),
            'resultsCapped' => __('app.results_capped'),
            'searchAdvanced' => __('app.search_advanced'),
            'searchAdvancedHint' => __('app.search_advanced_hint'),

            // ⚠️ THE THREE IN BOTH GROUPS — taken as a prop anyway, one
            // source of truth rather than trusting the two copies to stay in
            // step. See this class's own docblock.
            'search' => __('app.search'),
            'searchPlaceholder' => __('app.search_placeholder'),
            'assignee' => __('app.assignee'),

            // ⚠️ THE THIRD CHANNEL — a dotless key, resolved against
            // `lang/{locale}.json` rather than `lang/{locale}/app.php`. See
            // this class's own docblock: there is no `lang/en.json` in this
            // repository, so English falls through to the key itself, which
            // is already correct English.
            'close' => __('Close'),

            // The palette on top of the box (ten `js` keys): its two group
            // heads and the eight actions. Taken as props like the rest, so
            // the desktop and the phone read them from the same bundle.
            'paletteGoTo' => __('app.js.palette_go_to'),
            'paletteDo' => __('app.js.palette_do'),
            'paletteNewTask' => __('app.js.palette_new_task'),
            'paletteNewNote' => __('app.js.palette_new_note'),
            'paletteHome' => __('app.js.palette_home'),
            'paletteMine' => __('app.js.palette_mine'),
            'palettePlan' => __('app.js.palette_plan'),
            'paletteHeld' => __('app.js.palette_held'),
            'paletteSettings' => __('app.js.palette_settings'),
            'paletteTheme' => __('app.js.palette_theme'),
        ];
    }

    /**
     * The field's own `maxlength` — the same cap `SpaceFilters` applies to
     * the term server-side, so a paste the box accepts is never silently
     * truncated somewhere the reader cannot see it happen.
     */
    public static function maxSearchLength(): int
    {
        return SpaceFilters::MAX_SEARCH;
    }

    /**
     * The two paths the overlay's own foot links to: the advanced search
     * page and the bin the empty state points at when nothing is narrowing
     * the search.
     *
     * Plus `go`: where the palette's "Go to" actions lead on the web. `inertia`
     * is {@see Chrome::isReact()}, which tells the browser a visit from a full
     * load. Settings opens its first tab, as the rail's item does.
     *
     * @return array{trash: string, search: string, go: array<string, array{href: string, inertia: bool}>}
     */
    public static function urls(): array
    {
        $go = static fn (string $href): array => ['href' => $href, 'inertia' => Chrome::isReact($href)];

        return [
            'trash' => route('app.trash', absolute: false),
            'search' => route('app.search', absolute: false),
            'go' => [
                'home' => $go(route('app', absolute: false)),
                'mine' => $go(route('app.mine', absolute: false)),
                'plan' => $go(route('app.plan', absolute: false)),
                'held' => $go(route('app.mine', absolute: false) . '?held=only'),
                'settings' => $go(route('app.account.index', absolute: false) . '/profile'),
                'newNote' => $go(route('app.notes', absolute: false) . '?new=1'),
            ],
        ];
    }
}
