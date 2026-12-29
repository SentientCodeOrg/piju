/**
 * The time zone: one combobox over four hundred identifiers, in place of the
 * search box sitting on top of a `<select>` that used to answer for it.
 *
 * ⚠️ ONE CONTROL, NOT TWO — the reported defect. A search `<input>` filtering
 * a `<select>` beneath it reads as two fields for one question, and the
 * search box itself stopped narrowing the list (the trap below explains the
 * shape that made that easy to break: two elements, two states, one of them
 * silently going stale). An ARIA `combobox`/`listbox` pair is the standard
 * accessible shape for "one text box, a filtered list under it, an exact
 * value at the end of it" — `role="combobox"` with `aria-expanded`,
 * `aria-controls` and `aria-autocomplete="list"` on the single `<input>`,
 * `role="listbox"` on the `<ul>` it opens, `aria-activedescendant` naming
 * the row arrow keys are on. `resources/js/ui/settings/Select.tsx` names the
 * same trio of roles for the dialog's short lists; this is Tier B's version
 * of that discipline for the one list too long for a Tier A disclosure.
 *
 * ⚠️ STILL TIER B, AND STILL NOT A `Select`. That component's own docblock
 * says so: ~400 entries with typeahead is not a Tier A control, and
 * `dev-docs/2026-09-05-react-settings-dialog.md` §3.5 names this leaf.
 * `resources/js/app/zone-select.js` used to upgrade a plain `<select>` with
 * Tom Select and keep it in the DOM so the form posted the same name and
 * value whether the script ran or not; mounting Tom Select on a React-drawn
 * node was never an option here (it rebuilds the element under React, and
 * the next re-render is a `removeChild` on a node that is no longer a
 * child — the trap `Usage.tsx` documents for the workspace picker). This
 * leaf draws its own listbox instead, for the same reason Tom Select drew
 * one: nobody hand-writes an accessible combobox from raw keydown handlers
 * twice in one codebase if they can help it, but nothing here can be
 * upgraded onto — it has to be built.
 *
 * ⚠️ STILL NOT A `<select>` UNDER A DATALIST, for the same reason as always.
 * A `<input list>` is a suggestion popover over a free-text box: it accepts
 * anything typed, it offers no way to browse four hundred entries by
 * scrolling, and on several browsers it shows nothing until the first
 * character lands. The one field on this tab whose value must be an exact
 * identifier is the one field a typo could reach through it.
 *
 * ⚠️ THE TRAP THIS LEAF EXISTS TO AVOID, RESTATED FOR A CONTROL WITH NO
 * `<select>` LEFT TO LEAN ON. The old shape was a controlled `<select>` whose
 * value has to match one of its own `<option>`s or the browser draws it
 * EMPTY — silently, with no error — and the next save would write back
 * whatever the browser happened to leave selected. Losing the `<select>`
 * does not retire that failure mode; it just removes the one thing that used
 * to fail loudly-ish (an empty box) in place of something that would fail
 * silently instead — a text box will happily hold `"Eu"` forever with no
 * native complaint. So `onChange` is never handed what the reader typed. It
 * is only ever handed an `option.value` out of `props.options`: from a
 * click, from Enter on the row `aria-activedescendant` names, or — the one
 * shortcut — when what is typed is an exact, case-sensitive match for some
 * option's `value` (typing the IANA identifier itself, e.g. pasting
 * `Europe/Rome`, commits it without opening the list first). Every path runs
 * through the same options array; there is no path from a keystroke straight
 * to `onChange`.
 *
 * ⚠️ THE DROPDOWN NO LONGER HAS TO KEEP THE CHOSEN ZONE IN VIEW. The old
 * `<select>`'s value and its visible option list were the same object, so
 * filtering the list could filter the value out from under itself — the
 * exact bug above. Here the value (`props.value`) and the filtered rows are
 * two different things: narrowing the list to "america" while the zone is
 * `Europe/Rome` changes nothing about `props.value` until something is
 * actually picked. Escape and blur-with-no-pick both restore the input's
 * text to the chosen zone's own label without touching the value at all,
 * because the value never moved.
 *
 * ⚠️ THE GROUPS ARE STILL THE SERVER'S. `ProfileController::zoneOptions()`
 * carries a `region` per row; a row with an empty region (the named "use the
 * workspace's own" choice) is drawn above every heading and, unlike every
 * other row, is never filtered out by what is typed — it is always there to
 * click, the same place the `<optgroup>`-free original always drew it.
 *
 * ⚠️ AT MOST ~40 ROWS ARE DRAWN AT A TIME, with a closing "type more to
 * narrow the list" row when the match count is bigger than that — four
 * hundred `<li>`s under one keystroke was the search box's other failure
 * mode, just a slower one than the stale-list bug. Narrowing the words typed
 * shrinks the count like it always did; this just stops drawing what nobody
 * can see the bottom of.
 *
 * ⚠️ THE LISTBOX'S OWN RULES ARE INLINE IN THIS FILE, NOT IN
 * `settings-dialog.css`. That stylesheet is scoped to exactly two classes —
 * `.piju-settings-backdrop` and `.piju-settings-overlay` — read only by
 * `resources/js/web/settings/Host.tsx`, and it says so in its own docblock.
 * This leaf is not only drawn inside that dialog: `Profile.tsx`'s own
 * docblock is explicit that the SAME container renders on the full
 * `/account/profile` page too (`resources/js/web/screens/Account/
 * Profile.tsx`), a route `settings-dialog.css` is never loaded on. Rules
 * living there would light the dropdown in the dialog and leave it unstyled
 * on the page. A small `<style>` scoped to `piju-zone-*` classes travels with
 * the component instead, onto both surfaces alike.
 *
 * ⚠️ THE LISTBOX IS IN FLOW, NOT `position: absolute`. The dialog's pane is a
 * `ScrollView` that clips overflow at its own edge, so a popover positioned
 * over the page was cut off there for a field near the bottom of the form.
 * The `<ul>` sits right after the input as an ordinary sibling and pushes the
 * rest of the card down while it is open instead — the one behaviour the
 * `<select>` this replaced never had to earn, because a native popover paints
 * above everything regardless of where its trigger sits.
 *
 * ⚠️ REGIONS ARE `role="group"`, NOT A BARE HEADING `<li>`. A `listbox` may
 * only contain `option` or `group` children; a heading drawn as
 * `role="presentation"` strips its OWN semantics but leaves its text as loose
 * content between options, which is still read out between rows. Each
 * region's `<li>` carries `role="group"` and `aria-labelledby` naming its own
 * heading `<div>`, wrapping a `role="none"` `<ul>` of that region's options —
 * the ARIA-legal shape for a grouped listbox, chosen over dropping the
 * headings because the server already hands this leaf `region` per row and a
 * sighted reader still benefits from the grouping the old `<optgroup>` drew.
 * None of this touches keyboard navigation: ArrowUp/ArrowDown and
 * `aria-activedescendant` are driven off `navigable`, a flat array built
 * alongside the nested `rows`, so a row is reached and announced the same way
 * regardless of how deep its `<li>` sits. The truncation note, which names no
 * option at all, is `aria-hidden` instead of merely `role="presentation"` —
 * there is no legal listbox role left for a bare line of prose.
 */

import React, { useId, useState } from 'react';

export interface ZoneOption {
  value: string;
  label: string;
  /** The heading this zone is drawn under; empty for the named default. */
  region: string;
}

export interface ZonePickerProps {
  label: string;
  hint: string;
  /** Shown as the input's placeholder when there is no text to show — `profile.timezone_search`. */
  searchPlaceholder: string;
  /** The truncation row's own sentence — `app.timezone_narrow` — never a literal here. */
  narrowLabel: string;
  options: ZoneOption[];
  value: string;
  onChange: (next: string) => void;
}

/** All words, anywhere, case-folded — the matcher the settings search uses. */
function matches(option: ZoneOption, term: string): boolean {
  const words = term.toLowerCase().split(/\s+/).filter((word) => word !== '');

  if (words.length === 0) return true;

  const hay = `${option.label} ${option.region}`.toLowerCase();

  return words.every((word) => hay.includes(word));
}

/** Rows actually offered a `value` — the group heading and the truncation note are not. */
interface PickableRow {
  option: ZoneOption;
  rowId: string;
  navIndex: number;
}

/**
 * `option` rows never nest (the always-present default is drawn above every
 * heading, exactly as the file's own docblock on the server's row order
 * says); `group` is one region, its heading and its own options nested under
 * it — see the render function's own ⚠️ for why a nested `<ul>` and not a
 * flat list of headings-as-siblings.
 */
type Row =
  | { kind: 'option'; row: PickableRow }
  | { kind: 'group'; region: string; options: PickableRow[] }
  | { kind: 'note' };

const MAX_ROWS = 40;

/** A region name turned into an id-safe fragment, for `aria-labelledby`. */
function regionSlug(region: string): string {
  return region.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase() || 'region';
}

/** Everything the open listbox draws, built fresh from the current term. */
function buildRows(options: ZoneOption[], term: string, idPrefix: string): { rows: Row[]; navigable: PickableRow[] } {
  const emptyRows = options.filter((option) => option.region === '');
  const rest = options.filter((option) => option.region !== '');
  const filtered = rest.filter((option) => matches(option, term));
  const limited = filtered.slice(0, MAX_ROWS);
  const truncated = filtered.length > limited.length;

  const regions: string[] = [];

  for (const option of limited) {
    if (!regions.includes(option.region)) regions.push(option.region);
  }

  // ⚠️ THE DEFAULT ROW IS ALWAYS FIRST TO SEE, BUT NOT ALWAYS FIRST TO ARROW
  // TO. It stays unfilterable and drawn above every heading (the server's own
  // order); but once a term narrows the list, ArrowDown from a fresh open
  // should land on the first actual match, not on the row that was always
  // going to be there regardless of what was typed. So the row that decides
  // *display* order (`rows`, built below) and the row that decides *keyboard*
  // order (`navigable`) are allowed to disagree: the default trails the
  // matches in `navigable` whenever there is at least one match to trail.
  const matchedInVisualOrder: ZoneOption[] = [];

  for (const region of regions) {
    limited.filter((option) => option.region === region).forEach((option) => matchedInVisualOrder.push(option));
  }

  const navOrder =
    term.trim() === '' || matchedInVisualOrder.length === 0
      ? [...emptyRows, ...matchedInVisualOrder]
      : [...matchedInVisualOrder, ...emptyRows];

  const navIndexByOption = new Map<ZoneOption, number>();

  navOrder.forEach((option, index) => navIndexByOption.set(option, index));

  const rowFor = (option: ZoneOption): PickableRow => {
    const navIndex = navIndexByOption.get(option) as number;

    return { option, rowId: `${idPrefix}-option-${navIndex}`, navIndex };
  };

  const rows: Row[] = [];

  emptyRows.forEach((option) => rows.push({ kind: 'option', row: rowFor(option) }));

  for (const region of regions) {
    rows.push({
      kind: 'group',
      region,
      options: limited.filter((option) => option.region === region).map(rowFor),
    });
  }

  if (truncated) rows.push({ kind: 'note' });

  return { rows, navigable: navOrder.map(rowFor) };
}

/** Clamped, not wrapped: ArrowDown/ArrowUp past either end just stay put. */
function nextIndex(current: number | null, length: number, delta: number): number | null {
  if (length === 0) return null;
  if (current === null) return delta > 0 ? 0 : length - 1;

  return Math.min(Math.max(current + delta, 0), length - 1);
}

export function ZonePicker(props: ZonePickerProps): React.ReactElement {
  const id = useId();
  const listboxId = `${id}-listbox`;
  // `null` is "idle": the input shows the chosen zone's own label. Any string,
  // including `''`, means the reader is typing and the input shows that instead.
  const [term, setTerm] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const chosen = props.options.find((option) => option.value === props.value);
  const chosenLabel = chosen?.label ?? '';
  const { rows, navigable } = buildRows(props.options, term ?? '', id);
  const active = activeIndex === null ? undefined : navigable[activeIndex];

  const pick = (option: ZoneOption): void => {
    props.onChange(option.value);
    setTerm(null);
    setOpen(false);
    setActiveIndex(null);
  };

  const close = (): void => {
    setOpen(false);
    setTerm(null);
    setActiveIndex(null);
  };

  /** One selectable row — shared by the default rows and every region's group. */
  const renderOption = (row: PickableRow): React.ReactElement => {
    const { option, rowId, navIndex } = row;
    const selected = option.value === props.value;

    return (
      <li
        key={option.value === '' ? '(default)' : option.value}
        id={rowId}
        className={`piju-zone-option${navIndex === activeIndex ? ' is-active' : ''}`}
        role="option"
        aria-selected={selected}
        data-value={option.value}
        // Prevents the input from ever losing focus over a click here,
        // so a plain click never races the blur handler's own restore.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => pick(option)}
      >
        {option.label}
      </li>
    );
  };

  return (
    <div className="tasks-field" data-zone-picker>
      <label className="tasks-drawer-label" htmlFor={id}>
        {props.label}
      </label>

      <div className="piju-zone-combobox">
        <input
          className="uk-input uk-form-small"
          id={id}
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder={props.searchPlaceholder}
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={active?.rowId}
          value={term ?? chosenLabel}
          data-testid="account-profile-timezone"
          onFocus={(event) => {
            setOpen(true);
            event.target.select();
          }}
          // ⚠️ FINDING 4 — A CLICK ON THE ALREADY-FOCUSED INPUT MUST REOPEN
          // IT. `open` only ever turns true from `onFocus`, a typed character
          // or an arrow key; a focused element fires no second `focus` on a
          // plain click, so `pick()` and `close()` (both of which leave focus
          // on the input, on purpose — see the docblock on the option rows'
          // own `onMouseDown`) left a focused-but-closed field nothing could
          // reopen except Tab-away-and-back, typing or an arrow key. The
          // `<select>` this replaced was always re-openable by a click.
          onMouseDown={() => setOpen(true)}
          onChange={(event) => {
            const next = event.target.value;

            setTerm(next);
            setActiveIndex(null);
            setOpen(true);

            // ⚠️ THE ONE SHORTCUT THAT STILL RUNS THROUGH `props.options` — see
            // the file's own docblock. Typing the exact identifier commits it
            // without requiring the list to be opened and a row clicked.
            if (next === '') return;

            const exact = props.options.find((option) => option.value === next);

            if (exact !== undefined) pick(exact);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((was) => nextIndex(was, navigable.length, 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((was) => nextIndex(was, navigable.length, -1));
            } else if (event.key === 'Enter') {
              if (!open) return;

              // An arrow key already named a row: that row, whatever it is.
              if (active !== undefined) {
                event.preventDefault();
                pick(active.option);
                return;
              }

              // ⚠️ NO ARROW YET PRESSED. An empty term (including idle, where
              // `term` is `null`) commits nothing — there is no "the obvious
              // one" to pick out of every zone there is. Otherwise pick the
              // first row `navigable` would have landed ArrowDown on: with
              // exactly one match that row IS the match; with several it is
              // "the first non-default match" the finding asks for, because
              // `buildRows` already orders `navigable` with the default row
              // trailing the matches while a term narrows the list.
              if ((term ?? '').trim() === '') return;

              const firstMatch = navigable.find((row) => row.option.region !== '');

              if (firstMatch === undefined) return;

              event.preventDefault();
              pick(firstMatch.option);
            } else if (event.key === 'Escape') {
              // ⚠️ ONLY AN OPEN LIST CLAIMS ESCAPE. The settings dialog's host
              // closes the whole dialog on a `document` keydown of Escape,
              // which this one bubbles into next; with the list open the key
              // means "close the list", so it stops here. With the list
              // already closed it is the dialog's to answer.
              if (!open) return;

              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }}
          onBlur={close}
        />

        {/*
         * ⚠️ FINDING 10 — INLINE, NOT `position: absolute`. The dialog's pane
         * is a `ScrollView` whose overlay clips overflow, so an absolutely
         * positioned popover near the bottom of the form was cut off at the
         * pane's own edge — reachable only by scrolling the pane underneath
         * it first. A `<ul>` in normal flow, right after the input, cannot be
         * clipped by anything above it; it pushes the rest of the form down
         * instead, which is the one behaviour every native `<select>` already
         * has and this control is standing in for.
         */}
        {open && (
          <ul className="piju-zone-listbox" id={listboxId} role="listbox" aria-label={props.label}>
            {rows.map((entry) => {
              if (entry.kind === 'option') return renderOption(entry.row);

              if (entry.kind === 'group') {
                // ⚠️ FINDING 11 — A `listbox` MAY ONLY CONTAIN `option` OR
                // `group` CHILDREN. A heading drawn as a bare `role="presentation"`
                // `<li>` removes ITS OWN semantics but leaves its text as loose
                // content between options, which a screen reader still reads out
                // — "region names and 'Type more...' as loose text between
                // options" is the review's own phrase for it. `role="group"` on
                // the region's own `<li>`, `aria-labelledby` naming the heading
                // text, and a `role="none"` nested `<ul>` for its options is the
                // ARIA-legal shape for a grouped listbox; `Select.tsx`'s own
                // roles are a flat list because it never groups, but a list too
                // long to browse ungrouped needs the real thing. None of this
                // touches keyboard navigation: ArrowUp/ArrowDown and
                // `aria-activedescendant` are driven entirely off `navigable`,
                // a flat array built alongside `rows` rather than off the DOM,
                // so nesting the markup one level deeper changes nothing about
                // how a row is reached or announced as active.
                const headingId = `${id}-heading-${regionSlug(entry.region)}`;

                return (
                  <li key={`group-${entry.region}`} className="piju-zone-group" role="group" aria-labelledby={headingId}>
                    <div id={headingId} className="piju-zone-heading">
                      {entry.region}
                    </div>
                    <ul className="piju-zone-options" role="none">
                      {entry.options.map(renderOption)}
                    </ul>
                  </li>
                );
              }

              // The truncation note is neither an option nor a group; the
              // ARIA-legal way to keep a bare line of prose inside a listbox
              // is to take it out of the accessibility tree entirely rather
              // than mislabel it — its information (there is more, keep
              // typing) has no `option` to attach to.
              return (
                <li key="note" className="piju-zone-note" role="presentation" aria-hidden="true">
                  {props.narrowLabel}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="tasks-settings-hint">{props.hint}</p>

      <style>{`
        .piju-zone-listbox {
          margin: 4px 0 0;
          padding: 4px 0;
          list-style: none;
          max-height: 240px;
          overflow-y: auto;
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: 8px;
          box-shadow: var(--shadow-md);
        }
        .piju-zone-group { list-style: none; }
        .piju-zone-options {
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .piju-zone-heading {
          padding: 6px 12px 2px;
          font-size: .72rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: .02em;
          color: var(--muted);
        }
        .piju-zone-option {
          padding: 6px 12px;
          font-size: .85rem;
          color: var(--ink);
          cursor: pointer;
        }
        .piju-zone-option.is-active,
        .piju-zone-option:hover {
          background: var(--accent-tint);
        }
        .piju-zone-option[aria-selected="true"] {
          font-weight: 600;
        }
        .piju-zone-note {
          padding: 6px 12px;
          font-size: .78rem;
          font-style: italic;
          color: var(--muted);
        }
      `}</style>
    </div>
  );
}
