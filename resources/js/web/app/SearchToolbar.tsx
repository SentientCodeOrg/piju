/**
 * `/search`'s own toolbar strip — the field and its ✕ — plus, as a SEPARATE
 * export, the three kind pills, reproduced class for class from
 * `search.blade.php:96-227` so `resources/css/app.css`'s existing
 * `.tasks-search-*` rules keep deciding how it looks. Tier B, not Tier A: a
 * real `<input type="search">` and a real `<form>` are the product's own
 * controls (`@piju/ui` has none), the same trade `ActivityFilters.tsx` already
 * made for its three `<select>`s. Batch 6c of page 6's work-surfaces plan —
 * see `scratchpad/search-props-contract.md` §3.2 (the wire shapes below), §9
 * (`Pressable`'s new `href`) and §11 (file ownership — this file and
 * `SearchFilters.tsx` are 6c's).
 *
 * ⚠️ TWO EXPORTS, BECAUSE BLADE DREW TWO SIBLINGS AND ONLY ONE OF THEM IS IN
 * THE TOOLBAR. `search.blade.php` closes `.tasks-toolbar` at `:171` and draws
 * `.tasks-search-pills--page` AFTER it (`:187-227`), outside. The first port
 * returned both halves from one component as a fragment, and the container put
 * that fragment inside `.tasks-toolbar--search` — which moved the pill row
 * INTO a `display: flex; flex-wrap: wrap; justify-content: flex-end` box
 * (`app.css:8436-8455`) as an ordinary flex item with no `order`, i.e. `0`:
 * the same slot as `.tasks-search-form`, and AHEAD of the filter button
 * (`order: 4`) and of the rule `.tasks-toolbar-break` sits on (`order: 10`).
 * Measured against `scratchpad/measure6-blade.json` (`results` state, @1280):
 * Blade drew the row at `top 130.4, w 966.8` — a full-width band 16px under
 * the rule — and the fragment drew it on the toolbar's FIRST line,
 * right-aligned, ~200px wide; at 375 Blade drew `w 331.8, top 180.3` and the
 * fragment put it on line 2 beside the filter button. `.tasks-search-pills`
 * also carries `overflow-x: auto`, so as a shrinkable flex item it can
 * collapse into a tiny scrolling box. ⚠️ ANOTHER `.tasks-toolbar-break` IS NOT
 * THE FIX — the break is `order: 10` and the pills are `order: 0`, so no
 * arrangement of breaks places them while they remain children of the toolbar.
 * The row has to be a SIBLING of `.tasks-toolbar`, which is why
 * `SearchKindPills` is its own export and `web/screens/App/Search.tsx` renders
 * it between the toolbar's `</div>` and `.tasks-pane`. `.tasks-toolbar`'s own
 * `margin: 0 0 1rem` is what produces the 17px gap Blade measured.
 *
 * ⚠️ THE ✕ AND THE PILLS ARE PLAIN `<a href>`, NOT `@piju/ui`'s `Pressable` —
 * A DELIBERATE DEPARTURE FROM §9'S OWN TABLE, RECORDED HERE AND IN THIS
 * BATCH'S REPLY. §9 names "a kind pill" and "the search ✕" as `Pressable
 * href` consumers because a TIER A component (like `ui/app/SearchView.tsx`,
 * which cannot render a bare `<a>` at all — `TierAStaysPortableTest` refuses
 * one) has no other way to keep ⌘-click, middle-click and "copy link
 * address" once it stops using a dead `onPress`-only control. This file is
 * TIER B: it already reproduces `search.blade.php`'s markup with raw HTML
 * (`<input>`, `<form>`), and `@piju/ui`'s `Pressable` has no `className` prop
 * at all (`packages/ui/primitives.tsx`'s own wrapper destructures a closed
 * list that does not include one — the "closed prop allowlist" hazard the
 * brief warns about, this time on the OTHER side: a prop `View`/`Pressable`
 * would forward if it reached them, that this package's own wrapper never
 * passes through). Reaching for `Pressable` here would mean losing every
 * `.tasks-search-*` class this file exists to keep, for no gain: a plain
 * `<a href>` already gives a browser ⌘-click, middle-click and "copy link
 * address" for free, with no primitive required. `Pressable`'s `href` still
 * matters — `packages/ui/primitives.tsx` gained it this round because
 * `ui/app/NoteRow.tsx`/`TaskRow.tsx` (batch 6b, Tier A) have no other route
 * to a real anchor — this file simply is not one of its Tier A callers.
 *
 * ⚠️ THE CONTRACT NEVER DEFINES `SearchForm`/`SearchKindPill` AS IMPORTABLE
 * TYPES — `ui/app/SearchView.tsx` (batch 6b, running in parallel) is where
 * the contract says the whole `SearchProps` tree is defined, the way
 * `ActivityFilters.tsx` imports `ActivityFilters as ActivityFiltersShape`
 * from `../../ui/app`. Since that file did not exist yet when this one was
 * written, the shapes below are copied from the contract's §3.2 verbatim as
 * LOCAL types rather than imported — reported in this batch's reply so the
 * orchestrator can point this file at `../../ui/app`'s real export once 6b
 * lands, instead of carrying two copies that can drift.
 *
 * ⚠️ THE CONTAINER OWNS INERTIA, THIS FILE OWNS NEITHER `router` NOR `fetch`.
 * `onSearch`/`onVisit` are callbacks exactly like `ActivityFilters.tsx`'s own
 * `onVisit` — the container (`web/screens/App/Search.tsx`, batch 6d) is the
 * one place `router.visit` is called, matching §8.2's own words ("the
 * container does `router.visit(...)`") applied here to the search field too:
 * `onSearch(value)` hands up the raw term, and the container merges it with
 * `search.hidden` (everything else the query already carries) the same way
 * it will for `SearchFilters`'s `onApply`. This keeps `WorkSurfacesWrite
 * WithFetchTest` green without either file needing to know it exists — a GET
 * `router.visit` is not one of the write calls that test refuses, but nothing
 * here calls it regardless.
 *
 * ⚠️ THE FIELD IS UNCONTROLLED AND KEYED ON `search.value`. A plain
 * `defaultValue` does not resync when the SAME mounted component receives a
 * new `search.value` from a fresh Inertia visit — `preserveState: true` keeps
 * this component mounted across a filter change, a pill press or the ✕
 * itself, so the ✕ clearing `q` would otherwise leave stale text sitting in a
 * field that claims to be empty. `key={search.value}` forces React to treat a
 * changed server value as a new field, which is the cheapest correct fix
 * short of turning it into a controlled input.
 *
 * ⚠️ `href` + A PLAIN `onClick` CAN NAVIGATE TWICE — §9's own open question,
 * answered here for a plain anchor rather than for `Pressable` (see above):
 * the ✕ and each kind pill are same-app, Inertia destinations, so a plain
 * left click must become `onVisit(href)` (a `router.visit` on the
 * container's side) INSTEAD OF the anchor's own navigation, not alongside
 * it. That rule now lives in ONE module, `web/nav.ts`, rather than in a copy
 * per file — `SearchFilters.tsx` held a byte-identical twin of the helper
 * this file used to declare, and `Files.tsx` (page 4) called
 * `preventDefault()` unconditionally on three anchors, killing ⌘/ctrl/shift
 * click there. Read `nav.ts` for what an unconditional `preventDefault()`
 * does and does not break: the modifier clicks, yes; middle-click and "copy
 * link address", no — those never travelled through `click` at all.
 */

import React, { useRef } from 'react';

import { handleVisit } from '../nav';

export type SearchKind = 'task' | 'note' | 'file';

/** `search-props-contract.md` §3.2, `SearchForm`. */
export interface SearchForm {
  /** '/search'. */
  action: string;
  /** The server's trimmed term, or '' — never the raw query. */
  value: string;
  /** Every other filter, so typing a word does not drop them. Already flattened. */
  hidden: Array<{ name: string; value: string }>;
  /** `SpaceFilters::MAX_SEARCH` — 120. */
  maxLength: number;
  /** The ✕. null when nothing has been typed. */
  clearHref: string | null;
}

/** `search-props-contract.md` §3.2, `SearchKindPill`. */
export interface SearchKindPill {
  kind: SearchKind;
  label: string;
  on: boolean;
  /** null when the pill is off — an off pill never shows a count it never counted. */
  count: number | null;
  /** null on the last pill still on — drawn as a pressed, disabled control, never a dead anchor. */
  href: string | null;
}

/** The slice of `SearchLabels` (§3.2) this toolbar draws with. */
export interface SearchToolbarLabels {
  /** `__('app.search')` — the field's `aria-label` and the submit button's word. */
  search: string;
  /** `__('app.search_placeholder')`. */
  searchPlaceholder: string;
  /** `__('app.search_clear')` — the ✕'s `title` AND `aria-label`. */
  searchClear: string;
  /** `__('app.search_filters')` — the pill row's `aria-label`. */
  kindsGroup: string;
}

export interface SearchToolbarProps {
  search: SearchForm;
  labels: SearchToolbarLabels;
  /** The field's own submit (Enter, or the Search button). Never composes a URL — see this file's own docblock. */
  onSearch: (value: string) => void;
  /** A finished href a plain click turns into a visit: the ✕. */
  onVisit: (href: string) => void;
}

export function SearchToolbar({ search, labels, onSearch, onVisit }: SearchToolbarProps): React.ReactElement {
  const fieldRef = useRef<HTMLInputElement | null>(null);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSearch(fieldRef.current?.value ?? search.value);
  };

  return (
    /*
      ⚠️ NO `data-testid="search-toolbar"` HERE — the container
      (`web/screens/App/Search.tsx`) already puts that id on the
      `.tasks-toolbar.tasks-toolbar--search` div this component is rendered
      inside of; a second element claiming it would make
      `getByTestId('search-toolbar')` ambiguous the moment both render
      together.
    */
    <form className="tasks-search-form" onSubmit={onSubmit}>
      <input
        key={search.value}
        ref={fieldRef}
        className="tasks-search-field uk-input uk-form-small"
        type="search"
        name="q"
        data-search-shortcut
        defaultValue={search.value}
        autoFocus
        maxLength={search.maxLength}
        placeholder={labels.searchPlaceholder}
        aria-label={labels.search}
        data-testid="search-field"
      />

      <button className="nl-btn nl-btn-primary nl-btn-sm" type="submit" data-testid="search-go">
        {labels.search}
      </button>

      {search.clearHref !== null && (
        <a
          className="tasks-search-clear"
          href={search.clearHref}
          title={labels.searchClear}
          aria-label={labels.searchClear}
          onClick={handleVisit(search.clearHref, onVisit)}
          data-testid="search-clear"
        >
          <i className="fas fa-xmark" aria-hidden="true" />
        </a>
      )}
    </form>
  );
}

export interface SearchKindPillsProps {
  /**
   * The three kind pills, or `null` to draw nothing at all.
   *
   * ⚠️ THE SERVER'S OWN ARRAY IS NEVER EMPTY — `search-props-contract.md`
   * §3.2 says `kindPills` is "always all three" on the wire, independent of
   * `state`. Blade only draws the row under `@if ($filters->search !== null)`
   * (`search.blade.php:187`) — i.e. outside the "prompt" state — so THAT gate
   * is the container's to apply before this prop is handed down (`state ===
   * 'prompt' ? null : props.kindPills`), rather than this file re-deriving
   * "prompt" from `search.value === ''`, which is exactly the kind of second
   * copy of a server decision `SearchProps.state`'s own docblock warns against.
   */
  pills: SearchKindPill[] | null;
  /** `__('app.search_filters')` — the row's `aria-label`. */
  label: string;
  onVisit: (href: string) => void;
}

/**
 * The kind pills — a SIBLING of `.tasks-toolbar`, never a child of it. See
 * this file's own docblock for the measurement that made it a second export.
 */
export function SearchKindPills({ pills, label, onVisit }: SearchKindPillsProps): React.ReactElement | null {
  if (pills === null) {
    return null;
  }

  return (
    <div className="tasks-search-pills tasks-search-pills--page" role="group" aria-label={label} data-testid="search-pills">
      {pills.map((pill) =>
        pill.href === null ? (
          // ⚠️ A <span>, NOT A DEAD <a> — the contract's own words for the
          // last pill still on: "a pressed control that cannot be
          // unpressed", announced rather than left unreachable.
          <span
            key={pill.kind}
            className="tasks-search-pill is-on"
            role="button"
            aria-pressed="true"
            aria-disabled="true"
            tabIndex={0}
            data-testid={`search-pill-${pill.kind}`}
          >
            <span>{pill.label}</span>
            <span className="tasks-search-pill-count">{pill.count}</span>
          </span>
        ) : (
          <a
            key={pill.kind}
            className={`tasks-search-pill${pill.on ? ' is-on' : ''}`}
            href={pill.href}
            role="button"
            aria-pressed={pill.on ? 'true' : 'false'}
            onClick={handleVisit(pill.href, onVisit)}
            data-testid={`search-pill-${pill.kind}`}
          >
            <span>{pill.label}</span>
            {pill.on && <span className="tasks-search-pill-count">{pill.count}</span>}
          </a>
        )
      )}
    </div>
  );
}
