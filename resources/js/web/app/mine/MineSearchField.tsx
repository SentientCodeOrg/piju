/**
 * {@link MineSearchBox}'s body with no Inertia, no `PijuT` and no page: the
 * search in force arrives as `search`, a submit and the ✕ leave through
 * `onSearch`/`onClear`, and the words come in. The web's box
 * (`MineSearchBox.tsx`, whose docblock is this control's contract) visits the
 * page's own URL; the desktop narrows its local list.
 */
import React, { useEffect, useRef, useState } from 'react';

import { handleVisit } from '../../nav';
import { useMinePickerGroup } from '@piju/ui/components/app/mine/MinePickerGroup';

/** `SpaceFilters::MAX_SEARCH` — 120. Mirrored, same as `SearchToolbar.tsx:116`/`SearchView.tsx:99`. */
const MAX_SEARCH = 120;

export interface MineSearchFieldProps {
  /** The search in force — `filters.search` — or null. */
  search: string | null;
  /** The ✕'s own href: the page without the search. */
  clearHref: string;
  /** Enter or the arrow, with the typed text as typed — the reader of it trims. */
  onSearch(value: string): void;
  /** The ✕, pressed without a modifier — {@link handleVisit}'s `go`. */
  onClear(href: string): void;
  words: { search: string; placeholder: string; clear: string };
  /** See `MineSearchBoxProps.searchShortcut`. */
  searchShortcut?: boolean;
  testID?: string;
}

export function MineSearchField({ search, clearHref, onSearch, onClear, words, searchShortcut = true, testID }: MineSearchFieldProps): React.ReactElement {
  const searching = search !== null;
  const [open, setOpen] = useState(searching);
  const fieldRef = useRef<HTMLInputElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  // §1.1's perimeter — this box is coordinator member `tasks-search-box`.
  // `useMinePickerGroup()` answers `null` outside a `MinePickerGroupProvider`
  // (every test below, and any page that has not wrapped `Mine.tsx` yet),
  // and every call below is written `group?.…` for exactly that reason —
  // `MinePickerGroup.tsx`'s own top docblock: "every consumer falls back to
  // its own state."
  const group = useMinePickerGroup();
  const openId = group?.openId ?? null;

  const part = (name: string): string | undefined => (testID === undefined ? undefined : `${testID}-${name}`);

  // "AND IT STAYS OPEN WHILE A SEARCH IS ON" — search-box.blade.php's own
  // words. Any fresh props that land with `filters.search` now set (a typed
  // submit, a saved view, a bookmarked URL) show the field open, whatever
  // this box's own local state was a moment ago. It is never forced shut
  // the other way from here — Escape and blur own that, both guarded by
  // `searching`, below.
  useEffect(() => {
    if (searching) setOpen(true);
  }, [searching]);

  // Row 3 of §1.3's six closes — replaces `toolbar-picker.js:159-168`'s own
  // "shut every other picker before opening one": when SOME OTHER member of
  // the coordinator becomes the open one, this box collapses — unless it
  // may not, the same `searching` guard the vanilla `close()` keeps.
  useEffect(() => {
    if (openId !== null && openId !== 'tasks-search-box' && !searching) {
      setOpen(false);
    }
  }, [openId, searching]);

  function focusFieldAtEnd(): void {
    const field = fieldRef.current;

    if (field === null) return;

    field.focus();
    // The caret at the end, not a selection — the commonest reason to
    // reopen a search is to add a word to it.
    field.setSelectionRange(field.value.length, field.value.length);
  }

  /** `search-box.js`'s own `open: function () { toggle(true, true); }` — ALWAYS opens, never toggles. The external door: `window.TasksSearchBox.open()`. */
  function openBox(): void {
    setOpen(true);
    // Row 3 of §1.3 the OTHER direction: opening the search closes every
    // other picker "by construction" — `open(id)` is the coordinator's own
    // one-`openId`-slot mechanism, no loop needed on this end either.
    group?.open('tasks-search-box');
    focusFieldAtEnd();
  }

  /** The toolbar icon's own press — `toggle(searching() || !isOpen, true)`, a TOGGLE that a `searching` box refuses to close. */
  function onButtonPress(): void {
    const next = searching || !open;

    setOpen(next);

    if (next) {
      group?.open('tasks-search-box');
      // Synchronous, not a `useEffect` keyed on `open` — pressing the icon
      // while ALREADY open (an active search) must still re-focus and move
      // the caret to the end even though `open` itself does not change, and
      // an effect keyed on `open` would never re-fire for that press. A
      // `tabIndex={-1}` field still accepts a PROGRAMMATIC `.focus()`; only
      // the keyboard's own Tab is what it stops.
      focusFieldAtEnd();
    } else {
      group?.close('tasks-search-box');
    }
  }

  function onFieldKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Escape') return;

    const field = fieldRef.current;

    if (field === null) return;

    // "Never mind" — back to what the page is actually filtered by, never
    // to empty: typing three letters and pressing Escape must not look like
    // clearing a search that is still on.
    field.value = field.defaultValue;

    // Only closes what may close — a search that is on stays open.
    if (searching) return;

    setOpen(false);
    group?.close('tasks-search-box');
    buttonRef.current?.focus();
  }

  function onFieldBlur(event: React.FocusEvent<HTMLInputElement>): void {
    const related = event.relatedTarget;

    // Not while the focus is still inside this control — the submit arrow
    // lives inside the field's own box, and closing on the way to it would
    // take the target out from under the pointer between mousedown and
    // click.
    if (related instanceof Node && wrapperRef.current?.contains(related) === true) return;

    // Only when it is empty AND not searching — reaching for the mouse with
    // something typed, or with a search already on, must not throw the
    // words away.
    if (fieldRef.current?.value === '' && !searching) {
      setOpen(false);
      group?.close('tasks-search-box');
    }
  }

  function onFormSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    onSearch(fieldRef.current?.value ?? '');
  }

  // `window.TasksSearchBox = { open, close }` — `search-box.js:159-189`'s
  // own vanilla shape, ported so `shortcuts.js:263-264`'s `s` key still
  // reaches this box. `close` keeps ONLY the `searching` guard, exactly as
  // vanilla's own does — NOT the blur handler's "and empty" half, because
  // collapsing keeps `field.value`: the words are still there when the icon
  // is pressed again, so there is nothing here for the blur guard's reason
  // to protect.
  useEffect(() => {
    const seam = {
      open: openBox,
      close: (): void => {
        if (searching) return;

        setOpen(false);
      },
    };

    (window as unknown as { TasksSearchBox?: typeof seam }).TasksSearchBox = seam;

    return () => {
      delete (window as unknown as { TasksSearchBox?: typeof seam }).TasksSearchBox;
    };
    // `openBox`/the inline `close` both close over `open`/`searching` from
    // this render, so the seam is re-published whenever either changes —
    // cheap, since neither changes on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, open]);

  return (
    <div
      ref={wrapperRef}
      className={`tasks-picker tasks-search-box is-collapsible${open ? ' is-open' : ''}`}
      data-search-box=""
      data-search-shortcut={searchShortcut ? '' : undefined}
      data-testid={testID}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`tasks-picker-btn tasks-search-open${searching ? ' is-on' : ''}`}
        id="tasks-search-open"
        aria-expanded={open ? 'true' : 'false'}
        aria-controls="tasks-search-q"
        aria-label={words.search}
        data-tip={words.search}
        onClick={onButtonPress}
        data-testid={part('open')}
      >
        <i className="fas fa-magnifying-glass" aria-hidden="true" />
      </button>

      {/* A line break, not a control — see search-box.blade.php's own
          comment: CSS cannot force a wrap between two flex siblings, and
          this empty item is what takes the rest of the row on a phone. */}
      <span className="tasks-search-break" aria-hidden="true" />

      {/* A real `<form>`, never submitted natively — see this file's own
          top docblock. `role="search"` and the field's own markup still
          match Blade byte for byte; only where the Enter/submit press GOES
          differs. */}
      <form className="tasks-search-form" role="search" onSubmit={onFormSubmit} data-testid={part('form')}>
        <i className="fas fa-magnifying-glass tasks-search-glass" aria-hidden="true" />

        {/* `key`s on the server's own value, `SearchToolbar.tsx`'s own
            precedent: `preserveState` keeps this component mounted across a
            visit, so a plain `defaultValue` would not resync when a FRESH
            `search` lands on the SAME mounted field — a clear
            or a different saved view would leave stale text sitting in a
            field that claims to be empty. */}
        <input
          key={search ?? ''}
          ref={fieldRef}
          className="tasks-search-q uk-input"
          id="tasks-search-q"
          type="search"
          name="q"
          defaultValue={search ?? ''}
          maxLength={MAX_SEARCH}
          autoComplete="off"
          placeholder={words.placeholder}
          aria-label={words.search}
          tabIndex={open ? 0 : -1}
          onKeyDown={onFieldKeyDown}
          onBlur={onFieldBlur}
          data-testid={part('field')}
        />

        <button className="tasks-search-go" type="submit" aria-label={words.search} data-testid={part('submit')}>
          <i className="fas fa-arrow-right-long" aria-hidden="true" />
        </button>
      </form>

      {/* Outside the form, same as Blade — a link beside a submit button's
          own box would be laid out as one control by the browser. */}
      {searching && (
        <a
          className="tasks-picker-off"
          href={clearHref}
          aria-label={words.clear}
          data-tip={words.clear}
          onClick={handleVisit(clearHref, onClear)}
          data-testid={part('clear')}
        >
          <i className="fas fa-xmark" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
