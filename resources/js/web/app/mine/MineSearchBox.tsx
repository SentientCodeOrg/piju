/**
 * `/mine`'s toolbar search — the Tier B twin of `search-box.blade.php` +
 * `search-box.js`. Stage 6, batch 5
 * (dev-docs/vanilla-maps/stage6-build-plan.md §6, "Batch 5").
 *
 * ⚠️ TIER B, DELIBERATELY — SETTLED WITH THE USER 2026-09-12, NOT AN
 * OVERSIGHT (plan §2.1). `@piju/ui` has neither a `<form>` nor a
 * `type="search"` input, and the collapse is a CSS width transition keyed on
 * `.is-open` (`app.css:15449-15473`, `0 → auto` over `.16s`) plus a scripted
 * `field.tabIndex = -1` while collapsed (`search-box.js:50-68`) — React
 * Native has no transition and Tier A carries no class to key one on.
 * `SearchToolbar.tsx:1-11` made and documented the identical trade for
 * `/search`'s own field; this file is the same trade a second time.
 *
 * ⚠️ THE FIELD NEVER LEAVES THE DOM AND NEVER LOSES ITS VALUE ON COLLAPSE —
 * only WIDTH and `tabIndex` change. `display: none`/`visibility: hidden`
 * both make an element unfocusable, and the icon's whole job is to open the
 * field AND drop the caret into it in one gesture — impossible on a field
 * that had to be inserted first. `open` and `searching` below are kept as
 * two SEPARATE facts for the reason `search-box.js` keeps them separate:
 * `open` is "is the box wide right now" (a UI toggle); `searching` is "does
 * a `q` currently narrow the page" (a fact about `page.filters.search`). A
 * box can be wide with nothing committed yet (just clicked open), and must
 * never narrow itself just because it happens to be wide — only Escape and
 * blur-while-empty may do that, and only while NOT `searching`.
 *
 * ⚠️ `window.TasksSearchBox = { open, close }` IS REGISTERED FROM HERE, or
 * `shortcuts.js:263-264`'s `s` key stops opening this box — a real parity
 * loss, since that module loads on every page (Blade and Inertia alike) and
 * reads nothing else to decide it. A LOCAL CAST, never a `declare global` —
 * `resources/js/web/settings/capture.ts`'s own rule: a second ambient
 * `Window` augmentation with a different shape than another file's is a
 * type conflict across the whole program, not just this one.
 * `open`/`close` are NOT the same function: `open` (the external door,
 * `search-box.js`'s own `toggle(true, true)`) always opens and focuses;
 * the toolbar button's own press (`onButtonPress` below) TOGGLES — it can
 * also close, exactly as `search-box.js`'s `toggle(searching() ||
 * !isOpen, true)` can.
 *
 * ⚠️ THIS BOX IS `MinePickerGroup`'s COORDINATOR MEMBER `tasks-search-box`
 * (plan §1.1's eight-member table) — wired once `resources/js/ui/app/mine/
 * MinePickerGroup.tsx` (batch 1) existed. Opening it calls `group.open(…)`,
 * which closes every other picker "by construction" — replacing
 * `toolbar-picker.js:341-343`'s own "shut every `[data-picker-toggle]`
 * when the search opens". A `useEffect` on `group.openId` is the OTHER
 * direction — replacing `toolbar-picker.js:159-168`/`:358-360`'s own
 * `window.TasksSearchBox.close()` call: when some OTHER member becomes the
 * open one, this box collapses itself, guarded by the identical
 * `searching` rule vanilla's own `close()` keeps. `useMinePickerGroup()`
 * answers `null` with no provider above (every test below), and every call
 * is written `group?.…` for exactly that reason — nothing here requires the
 * coordinator to render or to keep working stand-alone.
 *
 * ⚠️ NOT WIRED: `register`/`focusTrigger`. Those exist for
 * `useMinePickerEscape.ts`'s own `panelIdContaining()`, which looks for the
 * FOCUSED element's closest `[data-picker-panel]` ancestor — a marker this
 * box does not and must not carry (`app.css:8891`'s
 * `.tasks-picker:has(> [data-picker-panel]) { display: contents }` would
 * fire on this wrapper too, collapsing its own box model, which is written
 * for a picker WITH a separate panel to collapse INTO — this control has
 * none). The gap this leaves, disclosed rather than hidden: pressing
 * Escape while focus sits on the submit arrow or the clear ✕ (not the
 * field itself, where this file's own `onFieldKeyDown` already answers it)
 * closes everything via `group.closeAll()` but does not programmatically
 * return focus to this box's own icon, because `panelIdContaining()` finds
 * no `[data-picker-panel]` to name. A low-traffic case — Tab from the field
 * to one of those two controls, then Escape rather than Enter/click — and
 * not one of this batch's own four listed requirements.
 *
 * ⚠️ THE SEARCH SUBMITS THROUGH `mineFilterQuery`, NEVER A NATIVE
 * `<form method="get">` — a native GET is exactly how stage 6's defect 1
 * happens (plan §5): a submit naming only `q` would silently drop every
 * other filter, the order and the grouping already chosen — the mirror
 * image of the hidden `q` the filter panel itself carries. `onSubmit`
 * therefore always `preventDefault()`s and visits a URL built from the
 * WHOLE current state, `preserveState: true` (§1.3a — required, not an
 * optimisation, or the visit slams every other open panel shut the moment
 * it lands).
 *
 * ⚠️ BLADE'S HIDDEN `<input type="hidden">` FIELDS ARE NOT PORTED. Their
 * only job is feeding a native form's own query-string encoding; since this
 * file never lets that submission happen, they would be inert DOM carried
 * for nothing. `mineFilterKeeps()` reads the same values from `page` instead,
 * at the moment a visit is actually made.
 *
 * ⚠️ THE "KEEPS" — view/scope/sort/group/the calendar's whole window,
 * `my-tasks.blade.php:94-137`'s `$keepsWithFilters` + `$calendarKeeps` —
 * LIVE IN THEIR OWN MODULE, `./mineFilterKeeps.ts`, NOT HERE. This box was
 * the first caller (it lives on all four views — `my-tasks.blade.php:439`'s
 * `@include` sits OUTSIDE the per-view `@elseif` chain, unlike the
 * view-tool slot — and a search submitted from the calendar must keep the
 * window it was submitted from), and this file's own first draft built the
 * gatherer locally with a docblock warning that the filter/sort/group
 * pickers would need the identical thing next. They did — `FilterPicker
 * .tsx` built a second, narrower copy that drops the calendar window
 * entirely, a real defect fixed in the stage 6 fix round — before this hoist
 * happened. `nav.ts`'s own top docblock ("FOUR COPIES BECAME ONE") is the
 * precedent this follows: written once, in `mineFilterKeeps.ts`, and
 * imported rather than restated.
 */

import React from 'react';
import { router } from '@inertiajs/react';

import { mineFilterQuery } from './mineFilterQuery';
import { mineFilterKeeps } from './mineFilterKeeps';
import { MineSearchField } from './MineSearchField';
import type { MineProps } from './props';
import { t } from '../../t';

export interface MineSearchBoxProps {
  page: MineProps;
  /**
   * THE PAGE'S OWN BASE PATH — `AppScreenProps.url`, which
   * `RendersAppScreen::appScreen()` sets to `$request->getPathInfo()`: the PATH
   * ALONE (no query string) and specifically the path the reader arrived by.
   *
   * ⚠️ IT IS NOT ON `page`, AND THAT IS WHY IT IS A SECOND PROP. `MineProps` is
   * the wire's DATA (`MineWire::forView()`); `url` rides on `AppScreenProps`
   * beside it, so this box cannot reach it through the object it already has —
   * `CalendarHost.tsx` solved the same gap by widening its own `page` type with
   * the key, and this control has no `page` type of its own to widen.
   *
   * ⚠️ IT USED TO BE THE LITERAL `'/mine'` IN BOTH PLACES THIS FILE BUILDS A
   * URL — the submit visit and the ✕'s own `href`. On `/spaces/{space}` both
   * would have navigated the reader off the board they were searching. Blade
   * never had it: `search-box.blade.php` is handed its base by whichever page
   * includes it.
   */
  basePath: string;
  /**
   * `$searchShortcut ?? true` — whether the `s` key reaches this box.
   * Nobody passes `false` today; the parameter exists for the page that one
   * day carries two search surfaces at once, matching
   * `search-box.blade.php`'s own docblock.
   */
  searchShortcut?: boolean;
  testID?: string;
}

/** The body is {@link MineSearchField}; this reads the page, visits it, and words it through `PijuT`. */
export function MineSearchBox({ page, basePath, searchShortcut = true, testID }: MineSearchBoxProps): React.ReactElement {
  const visit = (href: string): void => {
    router.visit(href, { preserveState: true, preserveScroll: true });
  };

  return (
    <MineSearchField
      search={page.filters.search}
      clearHref={mineFilterQuery(basePath, mineFilterKeeps(page))}
      // See `basePath`: the page's own path, never the `/mine` literal these two
      // lines used to carry.
      onSearch={(value) => visit(mineFilterQuery(basePath, { ...mineFilterKeeps(page), q: value }))}
      onClear={visit}
      words={{ search: t('search'), placeholder: t('search_placeholder'), clear: t('search_clear') }}
      searchShortcut={searchShortcut}
      testID={testID}
    />
  );
}
