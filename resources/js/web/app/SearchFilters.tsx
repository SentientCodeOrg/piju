/**
 * `/search`'s filter panel — `resources/views/app/partials/filters.blade.php`
 * (977 lines), minus the custom-field trio (`/search` passes no `$fields`).
 * `ActivityFilters.tsx` is the model — Tier B, real `<select>`s, a change is a
 * visit — and its own docblock's opening line is the reason this file exists
 * at all: read it before this one. Batch 6c of page 6's work-surfaces plan —
 * see `scratchpad/search-props-contract.md` §8 (this panel's whole shape and
 * the one deliberate divergence from `ActivityFilters`), §9 (`Pressable`'s new
 * `href` — not used here; see below) and §11 (file ownership).
 *
 * ⚠️ THE PANEL STANDS OPEN, AND EVERY DIMENSION IS ON IT. It shipped as a
 * dropdown — a `.tasks-picker-btn` that revealed the SET dimensions, with
 * "+ Add filter" for the rest — which is the right shape everywhere filters
 * narrow work already on screen, and the wrong one here: `/search` is the page
 * a reader opens IN ORDER TO filter, and the quick modal is the surface that
 * already asks for a click. So the button is gone, `SearchScreen::filterPanel()`
 * sends every dimension in `controls`, and `offer` arrives empty — the add
 * menu below is drawn only for a caller that sends a partial panel.
 *
 * ⚠️ ONE `apply` BAG, NOT AN `href` PER OPTION — §8.2's own words. Eleven
 * dimensions and up to ~200 options would be ~10 kB of near-duplicate query
 * strings if each carried its own finished href the way `ActivityFilters`'s
 * three selects do; instead every control's change calls `onApply({[name]:
 * value})`, and the CONTAINER (`web/screens/App/Search.tsx`, batch 6d) is
 * the one place that turns that into `router.visit(filters.apply.action,
 * {data: {...kept(filters.apply.hidden), ...changed}})` — this file never
 * reads `filters.apply` at all, and never composes a URL. The five quick
 * chips and the panel's own "Clear" keep their own finished `href`s instead
 * (§8.2's last paragraph), which `onVisit` carries the same way
 * `ActivityFilters.tsx`'s does.
 *
 * ⚠️ "+ ADD FILTER" REVEALS A CONTROL LOCALLY, AND ASKS THE SERVER NOTHING.
 * (Nothing on `/search` reaches this any more — the server offers nothing to
 * add — but the machinery is what a partial panel would need, so it is
 * described and kept rather than deleted.)
 * The first port had the menu call `onApply({[name]: ''})`, which cannot
 * work: an empty string is not a value the server keeps —
 * `SpaceFilters::readAdmin('')`, `readId('')` and `readPriority('')` all
 * answer `null` — so the dimension came back unset, the control was never
 * drawn, and the menu went on offering it. The button did nothing, on the one
 * control the panel exists to provide. Blade had no such gap because
 * `filter-add.js` reveals a field that is ALREADY IN THE DOM —
 * `filters.blade.php:397-406`, "`hidden`, NOT ABSENT" — and this panel is
 * handed only the SET dimensions, so revealing has to be local state. It is
 * the `revealed` list below: pressing an offer adds the name, the dimension
 * is drawn with an empty value beside the server's own controls, its ✕
 * un-reveals it (a local edit — no `onApply`, no visit, nothing to undo on
 * the server, because nothing was ever set), and choosing a value applies
 * through the very same `onApply` as any other change. No sentinel, no
 * round-trip.
 *
 * ⚠️ AND AN OFFER STILL CARRIES WHAT A REVEALED CONTROL IS MADE OF. When this
 * file was written the wire's `offer` was `{name, label}` and nothing else, so
 * every revealed `<select>` came out with no options at all; `SearchScreen`
 * ships `kind`, `value` and `options` with each entry now. `SearchFilterOffer`
 * below keeps the two as OPTIONAL, because they are what a caller sending a
 * short offer would still leave out and `controlFor()` has an answer for
 * both.
 *
 * ⚠️ NO APPLY BUTTON. §8.3: a change applies immediately, the way
 * `filter-apply.js` already made the Blade page behave once it had loaded;
 * only "Clear" survives. ⚠️ `search-props-contract.md` §4.7's fixed testID
 * list still names `search-filters-apply` — reported in this batch's reply
 * as a leftover the panel's own §8.3 contradicts, not built here.
 *
 * ⚠️ "CLEAR" AND THE QUICK CHIPS ARE PLAIN `<a href>`, NOT `@piju/ui`'s
 * `Pressable` — the same call `SearchToolbar.tsx` makes and for the same
 * two reasons, read there in full: `Pressable` has no `className` a Tier B
 * file could hang `app.css`'s existing `.tasks-picker-off`/`.tasks-quick-
 * chip` rules from, and a plain anchor already gives a browser ⌘-click,
 * middle-click and "copy link address" with no primitive at all. `href`
 * still landed on `packages/ui/primitives.tsx` this round — batch 6b's Tier
 * A `NoteRow`/`TaskRow` have no other route to a real anchor — this file is
 * simply not one of its Tier A callers. The modifier guard itself is
 * `web/nav.ts` now, one module for what used to be a byte-identical copy in
 * this file and in `SearchToolbar.tsx` and an unconditional
 * `preventDefault()` at three anchors in `Files.tsx`.
 *
 * ⚠️ `SearchFilterLabels` IS NOT DEFINED ANYWHERE IN THE CONTRACT.
 * `SearchFilterPanel.labels: SearchFilterLabels` is named once (§8.1) and
 * never spelled out, and the container passes this file no OTHER labels
 * prop at all (`<SearchFilters filters={screen.filters} onVisit={visit}
 * onApply={onApplyFilters} />` — three props, no `labels`), so every word
 * this panel draws that is not a control's own `.label` has to live inside
 * `filters.labels`. The shape below — `clear`, `title`, `quick`, `add`,
 * `empty`, `remove`, `closePanel` — is this batch's own reconstruction from
 * `filters.blade.php`'s existing keys (`app.clear_filters`, `app.filter`,
 * `app.quick_filters`, `app.add_filter`, `app.no_more_filters`,
 * `app.remove_filter`) plus `app.close_panel` (already a JS-group key
 * `toolbar-picker.js` reads as `close_panel` for the same ✕ on every other
 * panel in the product — see `Files.tsx`'s own `labels.closePanel`
 * precedent). None of these are NEW strings; they are existing translations
 * this batch could not thread through `SearchScreen::filterPanel()` itself
 * (PHP is 6a's). Reported in this batch's reply.
 *
 * ⚠️ TWO OF THEM ARE NO LONGER DRAWN, AND STAY ON THE WIRE. `title` was the
 * panel head's word and `closePanel` the ✕ that shut it; an always-open panel
 * has no close and says `filters.label` (which carries the count) in the head
 * instead. Both are kept in the shape because `SearchScreen` still sends them
 * and because a caller drawing this panel as a dropdown would need them
 * again.
 *
 * ⚠️ ONE FLAT GRID, NOT BLADE'S FIVE `.tasks-filter-group`S. §8.1's
 * `controls: SearchFilterControl[]` is a single flat array "in the panel's
 * order" with no group boundaries on the wire at all — grouping the eleven
 * dimensions the way `filters.blade.php`'s five `<div class="tasks-filter-
 * group">` sections do would mean inventing a boundary the server never
 * sent. `.tasks-filter-grid`'s own CSS (`app.css:8853`,
 * `grid-template-columns: repeat(auto-fill, minmax(200px, 1fr))`) lays out
 * any number of fields the same way regardless of how many `<div class=
 * "tasks-filter-group">` wrappers they are split across, so one wrapper
 * holding every drawn control keeps the same visual grid and loses only the
 * (already-legend-less, per §8's own text) group seams — recorded here as
 * this page's own minor, deliberate loss.
 *
 * ⚠️ THE "+ ADD FILTER" MENU IS POSITIONED BY HAND, NOT BY `uk-dropdown`.
 * Blade's own menu opens via UIkit (`uk-dropdown="mode: click; …"`), which
 * is not loaded on an Inertia document; `app.css`'s own comment for
 * `.tasks-filter-add-menu` says it carries "WIDTHS AND PADDING ONLY — NEVER
 * `display`" because UIkit supplies the show/hide AND the floating position
 * itself. Toggling `hidden` (this file's own state) reproduces the first
 * half for free — `.tasks-picker-panel`'s base rule sets no `display` either,
 * so the browser's own `[hidden]` default is the whole show/hide mechanism
 * (the outer panel used to open the same way, before it stopped shutting) —
 * but the float has nothing left to supply it, so this file adds a plain
 * `position: absolute` (anchored on `.tasks-filter-add`'s existing `position:
 * relative`) as an inline style, the same "the deleted stylesheet's numbers
 * live here now, inline" trade `ActivityFilters.tsx`'s own docblock records.
 */

import React, { useState } from 'react';

import { handleVisit } from '../nav';

/** `search-props-contract.md` §8.1, `SearchQuickChip`. */
export interface SearchQuickChip {
  key: 'incomplete' | 'completed' | 'mine' | 'overdue' | 'due-week';
  /** A Font Awesome class, e.g. `'far fa-circle'`. */
  glyph: string;
  label: string;
  on: boolean;
  /** Already the answer — built through `SpaceFilters::toQuery()`. Never composed here. */
  href: string;
}

export interface SearchFilterOption {
  value: string;
  label: string;
  /** Flat where `null`; consecutive options sharing a `group` render inside one `<optgroup>`. */
  group: string | null;
}

/** `search-props-contract.md` §8.1, `SearchFilterControl`. */
export interface SearchFilterControl {
  /** The query parameter: 'assignee' | 'creator' | 'priority' | 'label' | 'due' | 'created' | 'modified' | 'completed' | 'workspace' | 'space' | 'done'. */
  name: string;
  label: string;
  /** 'done' is the only 'switch'. */
  kind: 'select' | 'switch';
  /**
   * What the SWITCH itself says, where that is not the dimension's own name:
   * `done`'s caption is "Completion status" and its switch is "Hide completed"
   * (`filters.blade.php:647-653`). Absent on a select, which has no second
   * word to say.
   */
  switchLabel?: string;
  /** '' for the "any" entry on a select, 'hide' for the switch when on. */
  value: string;
  options: SearchFilterOption[];
}

/**
 * One entry in the "+ Add filter" menu: a dimension that is NOT set.
 *
 * ⚠️ `kind` AND `options` ARE WHAT A REVEALED CONTROL IS DRAWN FROM, AND THE
 * SERVER DOES NOT SEND THEM YET — see this file's own docblock. They are
 * optional here so that `SearchScreen::filterPanel()` can start sending them
 * without a second edit to this file, and so that this file keeps
 * type-checking against `ui/app`'s current `offer: Array<{name, label}>`
 * until it does.
 */
export interface SearchFilterOffer {
  name: string;
  label: string;
  kind?: 'select' | 'switch';
  options?: SearchFilterOption[];
}

/**
 * ⚠️ NOT IN THE CONTRACT — see this file's own docblock, "`SearchFilterLabels`
 * IS NOT DEFINED ANYWHERE", for the full account of why this batch had to
 * reconstruct it and from which existing keys.
 */
export interface SearchFilterLabels {
  /** `app.clear_filters` = "Clear" — the panel's own "Clear" link. */
  clear: string;
  /** `app.filter` — the head title of a panel drawn as a dropdown. NOT DRAWN HERE: see the docblock. */
  title: string;
  /** `app.quick_filters` — the legend over the five quick chips. */
  quick: string;
  /** `app.add_filter` — the "+ Add filter" button's word. */
  add: string;
  /** `app.no_more_filters` — drawn in the Add-filter menu once every dimension is already on the panel. */
  empty: string;
  /** `app.remove_filter` — each drawn control's own ✕. */
  remove: string;
  /** `app.close_panel` — the ✕ that only shuts a panel. NOT DRAWN HERE: this one does not shut. */
  closePanel: string;
  /**
   * `app.quick_on` = "on" — said inside a LIT quick chip, so its state is
   * announced and not only coloured (`filters.blade.php:381-383`).
   *
   * ⚠️ OPTIONAL BECAUSE `SearchScreen::filterPanel()` DOES NOT SEND IT YET.
   * The string exists in all three locales; what is missing is one
   * `'quickOn' => __('app.quick_on'),` in that file's `labels` array (and the
   * field on `ui/app`'s own `SearchFilterLabels`). Both are other fixers'
   * files this round, so this is reported rather than written — and the span
   * is drawn only where the sentence actually arrived, never as an invented
   * English literal.
   */
  quickOn?: string;
}

/** `search-props-contract.md` §8.1, `SearchFilterPanel`. */
export interface SearchFilterPanel {
  /**
   * `__('app.filter')` when nothing narrows; `trans_choice('app.filters_count', …)`
   * when something does — the panel's own head, since the button that used to
   * wear it is gone.
   */
  label: string;
  /**
   * `activeCount() > 0`. NOT READ HERE any more: it lit the disclosure button.
   * Kept on the wire for a caller that draws one.
   */
  on: boolean;
  /** The panel's own Clear. `null` when nothing narrows. */
  clearHref: string | null;
  quick: SearchQuickChip[];
  /**
   * The dimensions to draw, in the panel's order. `/search` sends EVERY
   * dimension its vocabulary can build, set or not — see the docblock.
   */
  controls: SearchFilterControl[];
  /**
   * "+ Add filter": the dimensions that are NOT drawn and may be added. Empty
   * from `/search`, which draws them all; the menu is not rendered at all when
   * it is.
   */
  offer: SearchFilterOffer[];
  /** Where a change goes, and everything it must carry — read by the CONTAINER, never by this file. */
  apply: { action: string; hidden: Array<{ name: string; value: string }> };
  labels: SearchFilterLabels;
}

export interface SearchFiltersProps {
  filters: SearchFilterPanel;
  /** A quick chip, or either "Clear" — already a finished href. */
  onVisit: (href: string) => void;
  /** A control's own change, or its ✕ dropping a SET dimension — never a URL; see this file's own docblock. */
  onApply: (changed: Record<string, string>) => void;
}

/** Consecutive options sharing the same `group` become one `<optgroup>`; a `null` group renders flat. */
function chunkByGroup(options: SearchFilterOption[]): Array<{ group: string | null; options: SearchFilterOption[] }> {
  const chunks: Array<{ group: string | null; options: SearchFilterOption[] }> = [];

  for (const option of options) {
    const last = chunks[chunks.length - 1];

    if (last !== undefined && last.group === option.group) {
      last.options.push(option);
    } else {
      chunks.push({ group: option.group, options: [option] });
    }
  }

  return chunks;
}

/**
 * The control a revealed dimension is drawn as: the offer's own name and
 * label, no value at all, and whatever the server said it is made of.
 *
 * ⚠️ THE `kind` FALLBACK IS THE CONTRACT'S OWN SENTENCE, NOT A GUESS —
 * §8.1's `SearchFilterControl.kind` says "'done' is the only switch". It is
 * a fallback and not a rule: the moment an offer entry carries its own
 * `kind`, that is what is read. See this file's docblock for why the wire is
 * short of it today.
 */
function controlFor(offer: SearchFilterOffer): SearchFilterControl {
  return {
    name: offer.name,
    label: offer.label,
    kind: offer.kind ?? (offer.name === 'done' ? 'switch' : 'select'),
    value: '',
    options: offer.options ?? [],
  };
}

function QuickChip({
  chip,
  onLabel,
  onVisit,
}: {
  chip: SearchQuickChip;
  onLabel: string | undefined;
  onVisit: (href: string) => void;
}): React.ReactElement {
  return (
    <a
      className={`tasks-quick-chip${chip.on ? ' is-on' : ''}`}
      href={chip.href}
      // ⚠️ `aria-current`, NOT `aria-pressed` — these are links, and Blade's own
      // comment for this exact row (`filters.blade.php:369-375`) is why:
      // `aria-pressed` is only read on a button/toggle role and is dropped on
      // a link, which left the "on" state as colour alone.
      aria-current={chip.on ? 'true' : undefined}
      onClick={handleVisit(chip.href, onVisit)}
      data-testid={`search-quick-${chip.key}`}
    >
      <i className={chip.glyph} aria-hidden="true" />
      {chip.label}
      {/*
        ⚠️ AND THE WORD BESIDE IT SAYS THE SAME THING OUT LOUD — Blade drew
        `<span class="tasks-quick-state">{{ __('app.quick_on') }}</span>`
        inside a lit chip (`filters.blade.php:381-383`) for exactly the reason
        the comment above gives: `aria-current` alone is not read everywhere,
        and without this the "on" state is accent colour and nothing else.
      */}
      {chip.on && onLabel !== undefined && (
        <span className="tasks-quick-state" data-testid={`search-quick-${chip.key}-state`}>
          {onLabel}
        </span>
      )}
    </a>
  );
}

function SelectField({
  control,
  onApply,
}: {
  control: SearchFilterControl;
  onApply: (changed: Record<string, string>) => void;
}): React.ReactElement {
  return (
    <select
      className="tasks-filters-select uk-select uk-form-small"
      aria-label={control.label}
      value={control.value}
      onChange={(event) => onApply({ [control.name]: event.target.value })}
      data-testid={`search-filter-${control.name}-select`}
    >
      {chunkByGroup(control.options).map((chunk, index) =>
        chunk.group === null ? (
          chunk.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))
        ) : (
          <optgroup key={`${chunk.group}-${index}`} label={chunk.group}>
            {chunk.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </optgroup>
        )
      )}
    </select>
  );
}

function SwitchField({
  control,
  onApply,
}: {
  control: SearchFilterControl;
  onApply: (changed: Record<string, string>) => void;
}): React.ReactElement {
  // ⚠️ 'hide' IS THE LITERAL ON VALUE — `search-props-contract.md` §8.1's own
  // words for `SearchFilterControl.value`: "'' for the 'any' entry … 'hide'
  // for the switch". 'done' is the only switch dimension, so this is not a
  // guess at a convention; it is the one value the contract names.
  const checked = control.value !== '';

  return (
    <label className="tasks-filters-check">
      <input
        className="tasks-switch"
        type="checkbox"
        checked={checked}
        onChange={(event) => onApply({ [control.name]: event.target.checked ? 'hide' : '' })}
        data-testid={`search-filter-${control.name}-switch`}
      />
      {control.switchLabel ?? control.label}
    </label>
  );
}

/**
 * One drawn dimension.
 *
 * ⚠️ `onRemove` IS `null` WHERE THERE IS NOTHING TO TAKE BACK. The ✕ used to
 * be on every field because every field was one the reader had asked for —
 * either the server drew it because it was SET, or "+ Add filter" revealed it.
 * The page's panel now draws all eleven whether they narrow anything or not,
 * and a ✕ on an untouched control would apply `{name: ''}` to unset what is
 * already unset: a whole visit answering with the same page. So it is drawn
 * for a control that carries a value, and for a revealed one (whose ✕ takes
 * the reveal back), and for nothing else.
 */
function Field({
  control,
  removeLabel,
  onRemove,
  onApply,
}: {
  control: SearchFilterControl;
  removeLabel: string;
  onRemove: (() => void) | null;
  onApply: (changed: Record<string, string>) => void;
}): React.ReactElement {
  return (
    <div className="tasks-filter-field" data-filter-field={control.name} data-testid={`search-filter-${control.name}`}>
      {/* `filter-caption.blade.php`'s own shape: the dimension's name, and the ✕ that drops it. */}
      <span className="tasks-filter-caption">
        <span className="uk-form-label uk-text-muted">{control.label}</span>
        {onRemove !== null && (
          <button
            className="tasks-filter-drop"
            type="button"
            aria-label={removeLabel}
            title={removeLabel}
            onClick={onRemove}
            data-testid={`search-filter-${control.name}-remove`}
          >
            <i className="fas fa-xmark" aria-hidden="true" />
          </button>
        )}
      </span>

      {control.kind === 'select' ? <SelectField control={control} onApply={onApply} /> : <SwitchField control={control} onApply={onApply} />}
    </div>
  );
}

export function SearchFilters({ filters, onVisit, onApply }: SearchFiltersProps): React.ReactElement {
  const [addOpen, setAddOpen] = useState(false);

  /**
   * Whether the eleven controls are folded away — A PHONE'S QUESTION ONLY.
   *
   * ⚠️ THE FOLD IS CSS'S, NOT THIS STATE'S. Stacked one per line the controls
   * are ~1,100px of selects on a 375px screen, with the first result below all
   * of them; the quick chips are the row a phone actually reaches for. So
   * `≤640px` gets the chips and a "Filter" button that unfolds the rest, and
   * `≥641px` gets every dimension at once, which is the whole point of the
   * page.
   *
   * ⚠️ AND THE WIDE SCREEN NEVER READS THIS FLAG, WHICH IS WHY IT IS A CLASS
   * AND NOT `hidden`. `hidden` — or a `matchMedia` read at render — would take
   * the controls out of the accessibility tree on every screen until an effect
   * had run, and a screen reader on a desktop would be handed an empty panel.
   * `app.css`'s `.tasks-filter-group.is-folded { display: none }` lives inside
   * the phone's media query, so above 640px the class matches no rule at all,
   * the controls are simply drawn, and the button that toggles it is itself
   * `display: none` — out of the tree along with the question it asks.
   */
  const [folded, setFolded] = useState(true);

  /**
   * The dimensions "+ Add filter" has drawn that the server has not.
   *
   * ⚠️ LOCAL, AND IT SURVIVES THE VISIT. Every visit this panel causes is
   * `preserveState: true`, so this component is not remounted and a revealed
   * row is still revealed when the fresh props land — which is what makes
   * "reveal, then choose a value" one gesture instead of two.
   *
   * ⚠️ AN ORDERED LIST, NOT A SET, so two dimensions revealed one after the
   * other keep the order they were asked for. `Set` would too, in practice;
   * an array says it.
   */
  const [revealed, setRevealed] = useState<string[]>([]);

  const unreveal = (name: string): void => {
    setRevealed((was) => was.filter((each) => each !== name));
  };

  // ⚠️ THE OFFER IS THE SERVER'S, MINUS WHAT IS ALREADY ON SCREEN. A revealed
  // dimension must not go on being offered, or a second press draws it twice.
  const offered = filters.offer.filter((offer) => !revealed.includes(offer.name));

  // ⚠️ AND A REVEALED DIMENSION DISAPPEARS BY ITSELF ONCE IT IS SET. Choosing
  // a value makes the server draw it in `controls` and drop it from `offer`,
  // so it falls out of this list on the next props without anything having to
  // remember to clear it.
  const revealedControls = revealed
    .map((name) => filters.offer.find((offer) => offer.name === name))
    .filter((offer): offer is SearchFilterOffer => offer !== undefined)
    .map(controlFor);

  return (
    <div className="tasks-picker tasks-filter-menu" data-testid="search-filters">
      {/*
        ⚠️ NO DISCLOSURE BUTTON, AND THAT IS THE PAGE'S WHOLE POINT. The panel
        used to hang off a `.tasks-picker-btn` the way every other picker in
        the product does, which is right where filters narrow work already on
        screen — the board, Files, the quick search modal. `/search` is the
        opposite: a reader opens it TO set filters, so a page that hides all
        eleven of them behind a press (and then hides ten of those behind
        "+ Add filter") is asking for the click the modal already charged.
        The panel stands open, the server sends every dimension
        (`SearchScreen::filterPanel()`), and the toolbar keeps only the field.

        ⚠️ `.tasks-picker-off` GOES WITH IT. That ✕ existed to clear the
        filters WITHOUT opening the panel — `app.css` even welds it to the
        button's right edge with a negative margin — and there is nothing left
        for it to save: the panel's own "Clear" is on screen already.

        ⚠️ AND SO DOES THE PANEL'S OWN CLOSE ✕. It shut a panel; this one does
        not shut.
      */}
      <div
        className="tasks-picker-panel tasks-picker-panel-wide"
        // ⚠️ THE ATTRIBUTE STAYS THOUGH NO BUTTON IS LEFT TO NAME. `app.css`'s
        // `.tasks-toolbar > .tasks-picker:has(> [data-picker-panel])
        // { display: contents }` is what gives this panel
        // the full-width line under `.tasks-toolbar-break` instead of a slot
        // in the toolbar's own flex row; a picker without the attribute never
        // matches it. `toolbar-picker.js`, which is the module that pairs the
        // value with a button id, is not on an Inertia document at all.
        data-picker-panel="search-filters"
        data-testid="search-filters-panel"
      >
        <div className="tasks-picker-head">
          {/*
            ⚠️ `filters.label`, NOT `labels.title` — the count moved here when
            the button left. `label` is `__('app.filter')` while nothing
            narrows and `trans_choice('app.filters_count', …)` once something
            does, so the head says how many filters are on, which is what the
            lit button used to say.
          */}
          <span className="tasks-picker-title" data-testid="search-filters-title">
            {filters.label}
          </span>

          {filters.clearHref !== null && (
            <a
              className="tasks-picker-clear"
              href={filters.clearHref}
              onClick={handleVisit(filters.clearHref, onVisit)}
              data-testid="search-filters-clear"
            >
              {filters.labels.clear}
            </a>
          )}
        </div>

        {filters.quick.length > 0 && (
          <div className="tasks-quick" data-quick-filters>
            <p className="tasks-filter-legend">{filters.labels.quick}</p>
            <div className="tasks-quick-row">
              {filters.quick.map((chip) => (
                <QuickChip key={chip.key} chip={chip} onLabel={filters.labels.quickOn} onVisit={onVisit} />
              ))}
            </div>
          </div>
        )}

        {(filters.controls.length > 0 || revealedControls.length > 0) && (
          <>
            {/*
              The phone's own disclosure — `display: none` above 640px, where
              the panel is open and there is nothing left to disclose. Its word
              is `labels.title` (`app.filter`), which is what the toolbar
              button said before this panel stopped having one.
            */}
            <button
              className="tasks-filter-add-btn tasks-filters-more"
              type="button"
              aria-expanded={!folded}
              aria-controls="search-filter-controls"
              onClick={() => setFolded((was) => !was)}
              data-testid="search-filters-more"
            >
              <i className="fas fa-filter" aria-hidden="true" />
              {filters.labels.title}
              <i className="fas fa-chevron-down tasks-filter-add-caret" aria-hidden="true" />
            </button>

            <div
              className={`tasks-filter-group${folded ? ' is-folded' : ''}`}
              id="search-filter-controls"
              data-filter-group
            >
              <div className="tasks-filter-grid">
                {filters.controls.map((control) => (
                  <Field
                    key={control.name}
                    control={control}
                    removeLabel={filters.labels.remove}
                    // ⚠️ UN-REVEAL AS WELL AS UNSET. A dimension that was
                    // revealed here and then given a value is drawn by the
                    // SERVER now; dropping it sends it back to `offer`, and a
                    // stale name left in `revealed` would immediately redraw it
                    // as an empty control the reader did not ask for.
                    onRemove={
                      control.value === ''
                        ? null
                        : () => {
                            unreveal(control.name);
                            onApply({ [control.name]: '' });
                          }
                    }
                    onApply={onApply}
                  />
                ))}

                {revealedControls.map((control) => (
                  <Field
                    key={control.name}
                    control={control}
                    removeLabel={filters.labels.remove}
                    // ⚠️ NOTHING IS SET, SO NOTHING IS APPLIED. This ✕ takes
                    // back a local reveal; asking the server to unset a
                    // dimension it never had set would be a whole visit that
                    // answers with the same page.
                    onRemove={() => unreveal(control.name)}
                    onApply={onApply}
                  />
                ))}
              </div>
            </div>
          </>
        )}

        {/*
          ⚠️ NO OFFER, NO FOOT. `/search` sends every dimension in `controls`
          now, so `offer` is empty and "+ Add filter" would open on a menu
          saying only "nothing left to add" — a control whose sole act is to
          report that it has none. The machinery below is kept for a caller
          that sends a PARTIAL panel (the quick modal, when it is ported), and
          drawn only when there is something in it.
        */}
        {(offered.length > 0 || revealedControls.length > 0) && (
        <div className={`tasks-filters-foot${folded ? ' is-folded' : ''}`}>
          <div className="tasks-filter-add" style={{ position: 'relative' }}>
            <button
              className="tasks-filter-add-btn"
              type="button"
              id="search-filter-add-btn"
              aria-haspopup="true"
              aria-expanded={addOpen}
              onClick={() => setAddOpen((was) => !was)}
              data-testid="search-filter-add-btn"
            >
              <i className="fas fa-plus" aria-hidden="true" />
              {filters.labels.add}
              <i className="fas fa-chevron-down tasks-filter-add-caret" aria-hidden="true" />
            </button>

            {/* See this file's own docblock: positioned by hand, `uk-dropdown` never runs here. */}
            <div
              className="tasks-picker-panel tasks-filter-add-menu"
              hidden={!addOpen}
              style={{ position: 'absolute', top: '100%', left: 0, marginTop: 4, zIndex: 20 }}
              data-testid="search-filter-add-menu"
            >
              <div className="tasks-filter-add-list">
                {offered.map((offer) => (
                  <button
                    key={offer.name}
                    className="tasks-filter-add-option"
                    type="button"
                    onClick={() => {
                      setRevealed((was) => (was.includes(offer.name) ? was : [...was, offer.name]));
                      setAddOpen(false);
                    }}
                    data-testid={`search-filter-add-${offer.name}`}
                  >
                    {offer.label}
                  </button>
                ))}

                {offered.length === 0 && (
                  <p className="tasks-picker-empty" data-testid="search-filter-add-empty">
                    {filters.labels.empty}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
