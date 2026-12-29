/**
 * A compact single-select popover — the Tier A stand-in for the real
 * `<select>` `list-row.blade.php`'s priority, assignee and section cells lay
 * over an icon or draw plain (`:637-669`, `:479-491`, `:728-735`).
 *
 * ⚠️ A REBUILD, NOT A PORT — `dev-docs/2026-09-09` stage-2 map's own §6.3.
 * Every one of those three Blade controls is a REAL `<select>`, kept
 * deliberately: "That is what makes the press open the NATIVE dropdown on
 * every browser and on a phone… and it keeps the control focusable, keyboard
 * operable and announced, which a click handler on an `<i>` is not"
 * (`list-row.blade.php:466-471`). Tier A has no `<select>` — `@piju/ui` wraps
 * react-native-web, which draws none — so arrow-key navigation, type-ahead and
 * the platform's own listbox announcement are NOT reproduced here. This
 * follows the one precedent already shipped in this tree for exactly this gap
 * (`resources/js/ui/app/spaceSettings/InlineSelect.tsx`): a `Pressable`
 * trigger with `role="combobox"` opening a `role="listbox"` panel of
 * `role="option"` rows, Escape closes it (the one keyboard affordance that
 * costs nothing to add — `RowMenu.tsx`'s own precedent), and picking an option
 * commits immediately, exactly as choosing a new value in a real `<select>`
 * fires `change` immediately with no separate "confirm" step.
 *
 * ⚠️ NO CLICK-OUTSIDE DISMISSAL, on purpose and not an oversight. Tier A has
 * no `document` to listen on — `TierAStaysPortableTest` refuses the literal —
 * and `InlineSelect.tsx` already shipped without one; a caller presses the
 * trigger again, picks an option, or presses Escape to close it. A Tier B
 * container wanting outside-click dismissal would need to compose this with
 * its own `document` listener, which no caller on this page does today.
 *
 * ⚠️ CONTROLLED, deliberately unlike `TextInput`. There is no native element
 * behind this to read a `defaultValue` off, so the current choice is simply
 * whichever option's `value` equals `props.value` — the same call
 * `InlineSelect.tsx` already made for the identical reason.
 *
 * ⚠️ THE SEARCH BOX (2026-09-10, the user's own rule: "if in a space there
 * are > 10 members, make it searchable; otherwise, just show the faces")
 * NEVER TAKES REAL FOCUS, AND THAT IS NOT AN OVERSIGHT — it is the one way
 * left to keep arrow roving, Home/End and Escape working at all. Checked
 * against the installed
 * `node_modules/react-native-web/src/exports/TextInput/index.js` itself, not
 * assumed: its own `handleKeyDown` calls `e.stopPropagation()`
 * UNCONDITIONALLY, on every key, before anything else — its own comment says
 * why: `// Prevent key events bubbling (see #612)`. There is no wrapper, no
 * capture-phase trick and no ref-and-`addEventListener` reach-around that
 * survives that: this package's own `TextInput` closes the door on its own
 * `<input>`'s keydown before it leaves the element, and `TextInputProps`
 * exposes no `onKeyDown` for a caller to countermand it with. So a keystroke
 * meant for the listbox has to be caught BEFORE it ever reaches the field —
 * on the trigger, which already owns Escape/arrows/Home/End/Enter and has
 * done since this component was first built — and the box only ever shows
 * what that trigger typed, an uncontrolled field remounted (`key={queryGen}`)
 * on every character so its `defaultValue` catches up. A reader who tabs or
 * clicks into the field directly can still type into it NORMALLY (its own
 * `onChangeText`/`onSubmitEditing` below need no bubbling at all — they are
 * `TextInput`'s own direct calls, not ancestor listeners) — they simply trade
 * away arrow roving for exactly as long as their focus sits inside it,
 * the same shape of documented, deliberate gap as "NO CLICK-OUTSIDE
 * DISMISSAL" above.
 */

import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type Style } from '../../../index';

import { fieldFocus } from '../../../focusRing';
import { useTokens } from '../../../tokens';

export interface MineOption {
  value: string;
  label: string;
  /** A validated hex — draws a small swatch beside the label. Select-type custom fields only. */
  color?: string | null;
  /**
   * A person's face, and the letters to draw where they have none.
   *
   * ⚠️ BLADE HAS DRAWN BOTH ALL ALONG — `list-row.blade.php:643-644` writes
   * `data-initials` and `data-avatar` onto every assignee option and `:656`
   * onto the one in the cell, and the wire has carried them since stage 0b
   * (`MinePerson.initials`/`avatarUrl`). The first React port of this picker
   * mapped people to `{value, label}` and dropped both, so a list of names
   * replaced a list of faces. Only the assignee picker sets these; a
   * priority or a section has no face and passes neither.
   */
  avatarUrl?: string | null;
  initials?: string | null;
  /**
   * A full Font Awesome class string, drawn through the caller's own
   * `icon()` seam where neither `avatarUrl` nor `initials` is set —
   * ADDED, STAGE 6 FIX ROUND, NEVER A CHANGED DEFAULT. Blade's own
   * `<option data-icon="…">` already draws one on exactly the rows that
   * have no face at all and are not simply absent an answer either: "Any
   * assignee"/"Any creator" (`filter-people.blade.php:48`, `fas
   * fa-users`) and "Unassigned"/"Creator unknown" (`:57`, `$peopleNoIcon`
   * — `far fa-circle-user` for assignee, `far fa-circle-question` for
   * creator; ported verbatim in `assignee-pick.js:139-150`'s own `disc()`,
   * which draws these with `.tasks-assign-none`, deliberately NOT the
   * `.tasks-person` face circle). This component drew bare text there
   * instead — no field existed to carry the glyph at all. Optional, and
   * read only when `avatarUrl`/`initials` are both absent (`MineFace`
   * below), so every existing caller — every row that has never set this —
   * renders exactly as it always has.
   *
   * ⚠️ THIS COMPONENT IS SHARED WITH OTHER SCREENS. Adding an optional
   * field changes nothing for a caller that never sets it; do not use this
   * as licence to change what an ABSENT `glyph` does.
   */
  glyph?: string;
}


/**
 * One person's face — their picture, or the letters that stand in for it —
 * or, absent BOTH, the caller's own glyph for a row that is not a person at
 * all (see `MineOption.glyph`'s own docblock).
 *
 * ⚠️ THE FALLBACK IS INITIALS, NOT A BLANK. `PersonInitials::of()` computes
 * them on the server and the wire has always carried them beside the avatar
 * URL, because a reader picking an assignee is scanning faces, and a row of
 * empty circles is worse than no circles at all.
 *
 * ⚠️ `icon` IS OPTIONAL AND THE GLYPH BRANCH IS NEW — STAGE 6 FIX ROUND. A
 * caller that never sets `option.glyph` (every one before this round) still
 * gets exactly `null` here, unchanged — this is an ADDITION, not a
 * different default. `props.styles.face`'s own box (size, centring,
 * `overflow: hidden`) is reused so a glyph row lines up with a face row of
 * the same `size`, but the fill colour is dropped: vanilla draws this case
 * with `.tasks-assign-none` (`assignee-pick.js:139-150`), a bare centred
 * icon with NO background, never `.tasks-person`'s filled circle — `app.css`
 * is off limits to this batch regardless, so the shape is approximated with
 * an inline override rather than a new stylesheet rule.
 */
function MineFace(props: {
  option: MineOption;
  size: number;
  styles: { face: Style; faceText: Style; glyph: Style };
  icon?: (glyph: string) => React.ReactNode;
}): React.ReactElement | null {
  const { option, size } = props;
  const url = option.avatarUrl ?? null;
  const letters = option.initials ?? null;

  if (url === null && (letters === null || letters === '')) {
    if (option.glyph === undefined || option.glyph === '' || props.icon === undefined) {
      return null;
    }

    return (
      <View style={[props.styles.face, { width: size, height: size, borderRadius: size, backgroundColor: 'transparent' }]}>
        <Text style={props.styles.glyph}>{props.icon(option.glyph)}</Text>
      </View>
    );
  }

  if (url !== null && url !== '') {
    return <Image source={{ uri: url }} style={[props.styles.face, { width: size, height: size, borderRadius: size }]} accessibilityLabel="" />;
  }

  return (
    <View style={[props.styles.face, { width: size, height: size, borderRadius: size }]}>
      <Text style={props.styles.faceText}>{letters}</Text>
    </View>
  );
}

/**
 * Case- and accent-insensitive fold, for the search box's own match — "José"
 * has to be found by typing "jose" (this product ships in en/es/it).
 * `TaskSurface.tsx`'s own `spacePath()` strips the same `\u0300-\u036f`
 * combining-mark block after `normalize`; this one calls for `'NFD'` rather
 * than that file's `'NFKD'` on the task's own instruction — the narrower of
 * the two decompositions, and enough for a plain accent strip with no
 * dependency either way.
 */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export interface MineInlinePickerProps {
  value: string;
  options: MineOption[];
  accessibilityLabel: string;
  onChange: (next: string) => void;
  /**
   * The panel just opened. `assignee-pick.js:302-345` asks a board for its
   * people *"once, the first time the menu is opened"* — this is that moment,
   * and the caller's own job to make it idempotent (that file caches the
   * promise per space; nothing here counts opens).
   */
  onOpen?: () => void;
  /**
   * The panel opened or closed.
   *
   * ⚠️ THE ROW IS RAISED, NOT THE PANEL, and this is how the row is told.
   * Every react-native-web `View` in the list is `position: relative;
   * z-index: 0`, so each row is its own stacking context and a `zIndex: 25`
   * INSIDE one is scoped to it — a later row paints over the panel whatever
   * number it carries. Found in a browser: `elementFromPoint` at the open
   * panel's centre returned the row below it, so the options were not merely
   * hard to read, they could not be clicked. Every suite was green.
   */
  onOpenChange?: (open: boolean) => void;
  /**
   * A glyph, from Tier B — the same injection `MineListRow` takes.
   *
   * ⚠️ THE CARET IS A CHEVRON, NOT A UNICODE TRIANGLE. Blade's picker is a
   * real `<select>` and UIkit draws its chevron as a background image
   * (`app.css:5810-5816` says so while explaining why the `background`
   * shorthand must never be used there). This drew a literal `▼`/`▲` until
   * 2026-09-10 — a geometric shape with its own metrics and weight, matching
   * neither UIkit's arrow nor `fas fa-chevron-down`, which is what every
   * other caret in this product is (`list-row.blade.php:259`,
   * `MineSectionHead`). Compared against the Blade page in a browser: no
   * Blade row contains that character at all.
   */
  icon: (glyph: string) => React.ReactNode;
  /** Drawn in place of a matching option's label when `value` matches none — an edge case `props.ts`'s own `MineTaskRow.priority` docblock names: the wire cannot tell an explicitly-`medium` priority from a never-set one, so a row that is genuinely `null` server-side still seeds this picker at `'medium'`. */
  placeholder?: string;
  /**
   * Above this many REAL options, the open menu draws a search box that
   * filters by label — the user's own rule, 2026-09-10: "if in a space
   * there are > 10 members, make it searchable; otherwise, just show the
   * faces." "Real" excludes a `value: ''` row (`MineOption.value`'s own
   * docblock: the assignee picker's `'Unassigned'` choice is not a member).
   * Default 10.
   */
  searchFrom?: number;
  /**
   * The search box's accessible name and its placeholder, one string for
   * both — exactly how `FacePicker.tsx`'s own icon search reads
   * `props.labels.search` twice. `js.assignee_search` today ("Find
   * somebody…").
   *
   * ⚠️ EMPTY (OR MISSING) MEANS NO BOX, EVEN OVER THE THRESHOLD — the same
   * call `FacePicker.tsx`'s own `searchable` gate makes for the identical
   * reason: an unlabelled field is worse than no field at all.
   */
  searchLabel?: string;
  /**
   * What the menu says when the typed text matches nothing —
   * `js.assignee_no_match` today ("Nobody by that name."). Missing draws no
   * sentence, the same fallback `FacePicker.tsx`'s own `searchNone ?? ''`
   * uses.
   */
  noMatchLabel?: string;
  /**
   * What the menu says when options is empty — e.g. "No colleagues available in this space."
   * Missing draws no sentence.
   */
  emptyLabel?: string;
  /**
   * Draw this glyph INSTEAD of the chosen option's words and the chevron —
   * the shape `list-row.blade.php:476-493`'s section picker has, and the only
   * one that fits where it sits.
   *
   * ⚠️ IT IS A WIDTH ARGUMENT, AND BLADE MAKES IT AT LENGTH. That control's
   * own comment is "AN ICON, WHERE A WHOLE COLUMN USED TO BE": naming the
   * section on every row "cost the task name a fifth of its width to say
   * something the reader can already read off the HEADING the row is sitting
   * under". Measured on the Blade page, 2026-09-10: `.tasks-section-pick` is
   * 24px and the whole hover cluster 99px. The words-and-chevron trigger this
   * component draws by default came out four times that, inside the same
   * column, pushing the open button and the ⋯ off the end of a narrow row.
   *
   * ⚠️ THE VALUE IS STILL ANNOUNCED. Blade keeps a real `<select>` under the
   * icon at zero opacity precisely so the control stays "focusable, keyboard
   * operable and announced"; Tier A has no `<select>`, so the chosen option's
   * label is appended to the accessible name instead — a glyph with no words
   * anywhere would be a control a screen reader could not read.
   */
  glyph?: string;
  /**
   * Whether the menu opens downwards ('bottom', default) or upwards ('top').
   * Used on the last row of a table to avoid clipping against container boundaries.
   */
  placement?: 'bottom' | 'top';
  /**
   * True stands the whole control down — the trigger no longer opens and a
   * press or a key does nothing. `NotePane.tsx`'s composer board picker locks
   * this way once the note exists (`notes.js:934`: a save past the create
   * goes to `update()`, which ignores the field).
   */
  disabled?: boolean;
  testID?: string;
  /**
   * Draw the open listbox through this instead of in place — the toolbar
   * popovers plan's step 9 seam. `undefined` (every caller before this) keeps
   * today's `position: absolute` box right here, unchanged. `FilterPicker.tsx`
   * is the one caller that passes it, wrapping the node in `HoistedPanel`
   * (Tier B, `web/app/task/HoistedPanel.tsx`) so the listbox portals to
   * `<body>` and Filter's own panel can finally get a scroll box without
   * clipping it — see that file's own docblock and `MineFilterPanel.tsx`'s
   * identical prop on its Add-filter menu.
   *
   * ⚠️ THE HOISTED BOX DROPS `list`'s OWN `position: absolute` OFFSETS
   * (`styles.listHoisted` below) — `HoistedPanel`'s wrapper is itself
   * `position: fixed` with no set size, so an absolutely-positioned-relative-
   * to-IT child would have nothing to measure a height from and collapse the
   * wrapper to zero. The wrapper already places itself where this box used
   * to sit (measured off a marker rendered in this box's place), so the
   * child only needs to render in flow inside it.
   */
  renderFloating?: (node: React.ReactNode) => React.ReactNode;
}

/** The identity `renderFloating` — what a caller that hoists nothing gets. */
const inFlow = (node: React.ReactNode): React.ReactNode => node;

export function MineInlinePicker(props: MineInlinePickerProps): React.ReactElement {
  const tokens = useTokens();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Bumped only when the TRIGGER writes `query` (see this file's own top
  // docblock) — the `key` that forces the otherwise-unfocused, uncontrolled
  // box to remount and pick up the new `defaultValue`. A reader typing
  // directly into a tabbed-or-clicked-into box never touches this: their own
  // keystrokes already show up in it without any help.
  const [queryGen, setQueryGen] = useState(0);
  // ⚠️ THE RING IS PAIRED BY HAND, NOT TAKEN FROM `FieldInput`. That wrapper
  // is the one-line way to get this ring, and it is what every other bordered
  // field here uses — but it forwards no `ref` (its own docblock says why: the
  // handle has no name Tier A may write), and the box's `ref` below is what
  // binds the keydown listener that keeps Escape and the arrows alive once a
  // caret is in the field. So this does what `SettingsRail.tsx` does, for the
  // same reason: raw `TextInput`, `fieldFocus` spread in by hand.
  const [searchFocused, setSearchFocused] = useState(false);
  const current = props.options.find((option) => option.value === props.value);

  // ⚠️ "REAL" EXCLUDES THE EMPTY-VALUE ROW — `MineOption.value`'s own
  // docblock says `''` is the assignee picker's "Unassigned" choice, and
  // counting it would search-gate a ten-person board a member early.
  const realOptionCount = props.options.filter((option) => option.value !== '').length;
  // See `searchLabel`'s own docblock: no words, no box, however many options.
  const searchLabel = props.searchLabel ?? '';
  const searchable = realOptionCount > (props.searchFrom ?? 10) && searchLabel !== '';
  const needle = searchable ? fold(query.trim()) : '';
  const filtering = needle !== '';
  const visibleOptions = filtering
    ? props.options.filter((option) => fold(option.label).includes(needle))
    : props.options;
  // "Nothing matches" only while actually searching — `FacePicker.tsx`'s own
  // `nothingMatches` gate, so an otherwise-empty picker draws no sentence.
  const nothingMatches = filtering && visibleOptions.length === 0;

  // ⚠️ THE KEYBOARD A REAL `<select>` GAVE FREE, WRITTEN OUT. Blade's picker
  // is a native `<select>`, and `list-row.blade.php:466-471` says that is
  // precisely why it stayed one: "it keeps the control focusable, keyboard
  // operable and announced, which a click handler on an `<i>` is not". Tier A
  // has no `<select>`, so arrow-key roving, Home/End, Enter and type-ahead
  // are ours to provide or ours to lose — and losing them was recorded as a
  // real regression when this component was first built.
  //
  // Focus stays on the control; `aria-activedescendant` is what moves. That
  // is the listbox pattern, and it is why the options need ids.
  const [active, setActive] = useState(-1);
  const typed = React.useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const optionId = (index: number): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-option-${index}-id`;

  /**
   * What this file reaches into the search box for, beyond `@piju/ui`'s own
   * props — never named as a DOM type, and every member optional so a native
   * ref (which has none of them) makes every call a no-op.
   */
  interface QueryBox {
    addEventListener?: (type: 'keydown', listener: (event: KeyboardEvent) => void) => void;
    removeEventListener?: (type: 'keydown', listener: (event: KeyboardEvent) => void) => void;
  }

  const boxRef = React.useRef<QueryBox | null>(null);

  /**
   * The trigger's own key handler, always the CURRENT render's — the box's
   * listener below is bound for the life of an open menu and would otherwise
   * close over the first render's `visibleOptions` and `active`.
   */
  const keyRef = React.useRef<(event: KeyboardEvent) => void>(() => undefined);

  React.useEffect(() => {
    const node = boxRef.current;

    if (node === null || !open || !searchable) return undefined;

    /**
     * ⚠️ FIVE KEYS AND NO MORE. Everything else is a character the field is
     * already handling through `onChangeText`; routing those to the trigger's
     * handler too would type each one twice. Home and End are deliberately
     * NOT among them — inside a text box they belong to the caret, which is
     * what every combobox does.
     */
    function onBoxKeyDown(event: KeyboardEvent): void {
      if (
        event.key !== 'Escape'
        && event.key !== 'ArrowDown'
        && event.key !== 'ArrowUp'
        && event.key !== 'Enter'
      ) {
        return;
      }

      keyRef.current(event);
    }

    node.addEventListener?.('keydown', onBoxKeyDown);

    return () => node.removeEventListener?.('keydown', onBoxKeyDown);
    // `queryGen` remounts the box, so the node this bound to is gone and a
    // fresh one needs binding — see that state's own docblock.
  }, [open, searchable, queryGen]);

  const show = (next: boolean): void => {
    if (props.disabled) return;
    if (next && !open) props.onOpen?.();

    setOpen(next);
    props.onOpenChange?.(next);

    if (next) {
      // The filter always opens empty, so "the previously-chosen option
      // stays the initial highlight if it survives the (empty) filter" is
      // just this line, unchanged: with nothing typed yet, every option
      // survives, so `props.options`' own index is already the right one.
      setQuery('');
      // Opening lands on what is chosen, so the first ArrowDown steps off it
      // rather than starting again from the top.
      setActive(Math.max(0, props.options.findIndex((option) => option.value === props.value)));
    }
  };

  const choose = (index: number): void => {
    const option = visibleOptions[index];

    if (option === undefined) return;

    setOpen(false);
    props.onOpenChange?.(false);

    // A real `<select>` fires no `change` when the reader picks what is
    // already showing.
    if (option.value === props.value) return;

    props.onChange(option.value);
  };

  /**
   * ⚠️ THE HIGHLIGHT IS RECONCILED HERE, SYNCHRONOUSLY, NOT LEFT TO DRIFT —
   * "the highlight must never point at a filtered-out option". `active` and
   * `visibleOptions` read below are still THIS render's, i.e. the ones the
   * reader was looking at the instant before this keystroke, which is
   * exactly what is needed to find the same option's new position, or fall
   * off it onto the new list's own first row.
   *
   * `fromKeyboard` is `true` only when the TRIGGER is the one writing —
   * see `queryGen`'s own docblock.
   */
  const applyQuery = (text: string, fromKeyboard: boolean): void => {
    setQuery(text);
    if (fromKeyboard) setQueryGen((gen) => gen + 1);

    const nextNeedle = fold(text.trim());
    const nextVisible =
      nextNeedle === '' ? props.options : props.options.filter((option) => fold(option.label).includes(nextNeedle));
    const wasOn = visibleOptions[active]?.value;
    const stillAt = wasOn === undefined ? -1 : nextVisible.findIndex((option) => option.value === wasOn);

    setActive(stillAt >= 0 ? stillAt : nextVisible.length > 0 ? 0 : -1);
  };

  // The field's own `onChangeText` — a reader typing directly into a
  // tabbed-or-clicked-into box. No `queryGen` bump: the box already shows
  // exactly what they typed, uncontrolled, on its own.
  const onQueryChange = (text: string): void => applyQuery(text, false);

  const ring = fieldFocus(tokens);

  const styles = StyleSheet.create({
    wrap: {
      position: 'relative',
    },
    // An open list sits above the siblings drawn after this control (a hint,
    // the next field) — every RNW View is z-index 0.
    wrapOpen: {
      zIndex: 30,
    },
    // `.tasks-inline.uk-select.uk-form-small` (app.css) — the row's own
    // compact control, never the settings dialog's taller one.
    control: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 22,
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    controlOpen: {
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    controlDisabled: {
      opacity: 0.5,
    },
    swatch: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    value: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17,
      color: tokens.ink,
    },
    placeholder: {
      color: tokens.faint,
    },
    // `app.css`'s own `.tasks-section-pick > i` — the icon IS the control, at
    // `--muted` like every other fact-glyph on the row, and the box around it
    // keeps the 24px Blade measures.
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 17,
      color: tokens.muted,
    },
    disclosure: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.faint,
    },
    list: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 2,
      zIndex: 25,
      minWidth: 140,
      maxWidth: 260,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingVertical: 4,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.14,
      shadowRadius: 16,
    },
    listTop: {
      top: 'auto',
      bottom: '100%',
      marginTop: 0,
      marginBottom: 2,
      shadowOffset: { width: 0, height: -6 },
    },
    // See `renderFloating`'s own docblock — cancels `list`'s absolute offsets
    // for the one caller that hoists this box out to `HoistedPanel`'s own
    // `position: fixed` wrapper, which already places itself correctly. The
    // 2px gap (`list.marginTop`/`listTop.marginBottom`) stays — it is not an
    // offset this box needs cancelled, and `HoistedPanel` has no opinion on
    // the space between the trigger and the panel it wraps.
    listHoisted: {
      position: 'relative',
      top: 'auto',
      bottom: 'auto',
      left: 'auto',
    },
    optionsScroll: {
      maxHeight: 200,
    },
    search: {
      height: 26,
      marginHorizontal: 8,
      marginBottom: 4,
      paddingHorizontal: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
      // Unconditional, never beside `searchFocused` — see `focusRing.ts`: a
      // field that only turns the platform ring off while focused has already
      // been painted over by the time the style lands.
      ...ring.off,
    },
    searchFocused: ring.on,
    noMatch: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17,
      color: tokens.faint,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    // ⚠️ WHERE THE KEYBOARD IS, WHICH IS NOT WHAT IS CHOSEN. A reader arrowing
    // through has moved off the selected option without committing anything,
    // and the two states have to look different or the list stops telling
    // them where they are.
    optionActive: {
      backgroundColor: tokens.hover,
    },
    face: {
      backgroundColor: tokens['surface-2'],
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    faceText: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      fontWeight: '700',
      lineHeight: 13.5,
      color: tokens.muted,
    },
    optionSelected: {
      backgroundColor: tokens['accent-tint'],
    },
    optionSwatch: {
      width: 9,
      height: 9,
      borderRadius: 5,
    },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17,
      color: tokens.ink,
    },
  });

  // See `keyRef`: filled every render, read by the box's own listener.
  const onKeyDown = (event: {
    key: string;
    metaKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    preventDefault?: () => void;
  }): void => {
    if (props.disabled) return;

    const count = visibleOptions.length;
    const stop = (): void => event.preventDefault?.();

    if (event.key === 'Escape') {
      if (open) {
        stop();
        setOpen(false);
        props.onOpenChange?.(false);
      }

      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      stop();

      // ⚠️ A CLOSED PICKER OPENS ON AN ARROW, which is what a `<select>` does.
      if (!open) {
        show(true);

        return;
      }

      if (count === 0) return;

      const step = event.key === 'ArrowDown' ? 1 : -1;

      setActive((was) => (was < 0 ? (step > 0 ? 0 : count - 1) : (was + step + count) % count));

      return;
    }

    if (open && (event.key === 'Home' || event.key === 'End')) {
      stop();

      // ⚠️ NOT PAST THE END OF NOTHING. With the filter narrowed to no
      // matches, `count` is 0 and this used to set `active` to 0 or -1 — and
      // the trigger then advertised `aria-activedescendant` pointing at an
      // option id nothing renders, which is a screen reader told to look at a
      // row that is not there. Found by review, 2026-09-10.
      if (count === 0) {
        setActive(-1);

        return;
      }

      setActive(event.key === 'Home' ? 0 : count - 1);

      return;
    }

    // ⚠️ SPACE CHOOSES ONLY WITHOUT A BOX. With one, Space is a character
    // like any other — "Member Two" has one — so only Enter may commit while
    // it is shown; left unmatched here, the keystroke falls through to the
    // query branch below exactly like any other letter.
    if (open && (event.key === 'Enter' || (event.key === ' ' && !searchable))) {
      stop();
      choose(active);

      return;
    }

    if (!open && (event.key === 'Enter' || event.key === ' ')) {
      stop();
      show(true);

      return;
    }

    // ⚠️ THE QUERY IS BUILT HERE, ON THE TRIGGER — see this file's own top
    // docblock on why `TextInput` cannot be the one listening. Backspace only
    // acts once open (there is nothing to delete on a closed, always-empty
    // query); a letter opens a CLOSED picker first, exactly as the type-ahead
    // below already does, then feeds the very same keystroke into the query
    // — starting fresh, never appended to whatever was left over from a
    // previous, already-closed session.
    if (searchable && open && event.key === 'Backspace') {
      stop();
      applyQuery(query.slice(0, -1), true);

      return;
    }

    if (searchable && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      stop();

      const wasOpen = open;

      if (!wasOpen) show(true);

      applyQuery((wasOpen ? query : '') + event.key, true);

      return;
    }

    // ⚠️ TYPE-AHEAD, AND THE BUFFER EXPIRES. Typing "u" then "r" inside a
    // second means "ur"; a second later it means "r" again — which is how a
    // native select behaves, and without the timeout a picker becomes
    // unusable after one stray keystroke.
    //
    // ⚠️ ONLY REACHED WITHOUT A BOX — every `searchable` letter/Backspace was
    // already claimed above.
    if (event.key.length === 1 && event.key !== ' ') {
      const now = Date.now();
      const text = (now - typed.current.at < 600 ? typed.current.text : '') + event.key.toLowerCase();

      typed.current = { text, at: now };

      const found = props.options.findIndex((option) => option.label.toLowerCase().startsWith(text));

      if (found === -1) return;

      stop();

      if (!open) {
        show(true);
      }

      setActive(found);
    }
  };

  keyRef.current = onKeyDown;

  // ⚠️ THE LIST CAN CHANGE UNDER AN OPEN MENU, and the highlight has to follow
  // the PERSON rather than the index. On a row from somebody else's board the
  // assignee picker opens holding two entries — "Unassigned" and whoever has
  // the task — and swaps to that board's whole roster the moment the fetch
  // lands (`ListHost.tsx`'s `loadAssignable`). `active` was chosen against the
  // short list, so without this it stays on an index that now names a
  // different colleague, one Enter away from being given the task. Found by
  // review, 2026-09-10.
  //
  // ⚠️ ONLY WITH AN EMPTY QUERY. Past that the index space is the FILTERED
  // list, and `applyQuery` already reconciles the highlight against it.
  const optionsKey = props.options.map((option) => option.value).join('\u0000');

  React.useEffect(() => {
    if (!open || query !== '') return;

    const chosen = props.options.findIndex((option) => option.value === props.value);

    setActive(chosen);
    // Only when the options themselves changed — see above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsKey]);

  return (
    <View style={[styles.wrap, open && styles.wrapOpen]} testID={props.testID}>
      <Pressable
        role="combobox"
        aria-haspopup="listbox"
        // ⚠️ THE CHOSEN OPTION RIDES IN THE NAME WHEN THE TRIGGER DRAWS NO
        // WORDS — see `glyph`. Blade's read-only twin does exactly this
        // (`list-row.blade.php:427`: `aria-label="{{ __('app.sections') }}:
        // {{ $sectionName }}"`), for the same reason and in the same shape.
        accessibilityLabel={
          props.glyph !== undefined && current !== undefined ? `${props.accessibilityLabel}: ${current.label}` : props.accessibilityLabel
        }
        accessibilityState={{ expanded: open, disabled: props.disabled }}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        disabled={props.disabled}
        onPress={() => show(!open)}
        onKeyDown={onKeyDown}
        // ⚠️ THE SAME MARK EVERY OTHER INLINE CONTROL ON THIS ROW WEARS.
        // `app.css:5817-5840` gives `.tasks-inline` — which on the Blade row is
        // every one of these pickers, each a real `<select>` — a transparent
        // bottom border that turns `--accent` on hover and on focus. Tier A
        // draws the focus half in `controlOpen` below; the hover half is a
        // stylesheet rule keyed on this. Found by review, 2026-09-10.
        dataSet={{ mineInline: '' }}
        style={[styles.control, open && styles.controlOpen, props.disabled && styles.controlDisabled]}
        testID={props.testID === undefined ? undefined : `${props.testID}-control`}
      >
        {props.glyph === undefined && current !== undefined && current.color != null && current.color !== '' && (
          <View style={[styles.swatch, { backgroundColor: current.color }]} />
        )}
        {props.glyph === undefined && current !== undefined && <MineFace option={current} size={16} styles={styles} icon={props.icon} />}
        {props.glyph === undefined ? (
          <>
            <Text style={[styles.value, current === undefined && styles.placeholder]}>
              {current?.label ?? props.placeholder ?? ''}
            </Text>
            <Text style={styles.disclosure}>{props.icon(open ? 'fas fa-chevron-up' : 'fas fa-chevron-down')}</Text>
          </>
        ) : (
          // ⚠️ NO CHEVRON EITHER — see `glyph`'s own docblock. Blade's icon
          // control has none: the whole 24px box IS the affordance, and a
          // disclosure caret beside a 12px glyph doubles the width of the one
          // thing this mode exists to keep narrow.
          <Text style={styles.glyph}>{props.icon(props.glyph)}</Text>
        )}
      </Pressable>

      {open && (props.renderFloating ?? inFlow)(
        <View
          role="listbox"
          accessibilityLabel={props.accessibilityLabel}
          style={[styles.list, props.placement === 'top' && styles.listTop, props.renderFloating !== undefined && styles.listHoisted]}
          testID={props.testID === undefined ? undefined : `${props.testID}-list`}
        >
          {searchable && (
            // ⚠️ NEVER `autoFocus`ED — see this file's own top docblock. Real
            // focus stays on the trigger, which is what keeps arrow roving,
            // Home/End and Escape alive; `key={queryGen}` is what makes this
            // otherwise-uncontrolled field catch up with what the trigger
            // typed.
            //
            // ⚠️ AND IF A READER CLICKS INTO IT ANYWAY, THE KEYBOARD STILL
            // WORKS — added on review, 2026-09-10. react-native-web's
            // `TextInput.handleKeyDown` calls `stopPropagation()` on every
            // key, so a reader whose caret is in this box could not reach the
            // arrows, Home/End or even ESCAPE: the menu became undismissable
            // from the keyboard. The field's own node is bound directly
            // (never `document` — this is the field's event, not a delegated
            // one), the same idiom `spaceSettings/SectionNote.tsx` already
            // uses and for the same reason. Optional-chained throughout, so a
            // native ref, which has none of these members, makes it a silent
            // no-op.
            <TextInput
              ref={(node) => {
                // `HTMLElement` (what `TextInput`'s own ref forwards) declares
                // no `addEventListener` this file may narrow to a `keydown`
                // pair; the double cast through `unknown` is what lets it ask
                // without naming the DOM type it is casting away from —
                // `spaceSettings/SectionNote.tsx:193-198`'s own note.
                boxRef.current = node as unknown as QueryBox | null;
              }}
              key={queryGen}
              defaultValue={query}
              spellCheck={false}
              placeholder={searchLabel}
              placeholderTextColor={tokens.faint}
              accessibilityLabel={searchLabel}
              onChangeText={onQueryChange}
              onSubmitEditing={() => choose(active)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              style={[styles.search, searchFocused && styles.searchFocused]}
              testID={props.testID === undefined ? undefined : `${props.testID}-search`}
            />
          )}

          <ScrollView style={styles.optionsScroll}>
            {visibleOptions.map((option, index) => {
              const selected = option.value === props.value;

              return (
                <Pressable
                  key={option.value}
                  id={optionId(index)}
                  role="option"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected }}
                  onKeyDown={onKeyDown}
                  // ⚠️ ONE COMMIT PATH FOR POINTER AND KEYBOARD — `choose()`
                  // holds the "a real `<select>` fires no `change` when the
                  // reader picks what is already showing" rule, so Enter and a
                  // click cannot come to disagree about it.
                  onPress={() => choose(index)}
                  style={[styles.option, selected && styles.optionSelected, index === active && styles.optionActive]}
                  testID={props.testID === undefined ? undefined : `${props.testID}-option-${option.value}`}
                >
                  {option.color != null && option.color !== '' && (
                    <View style={[styles.optionSwatch, { backgroundColor: option.color }]} />
                  )}
                  <MineFace option={option} size={20} styles={styles} icon={props.icon} />
                  <Text style={styles.optionText}>{option.label}</Text>
                </Pressable>
              );
            })}

            {nothingMatches && (
              // Non-selectable, on purpose — no `role="option"`, no `id` from
              // `optionId()`, so it can never become `active` and Enter can
              // never land on it.
              <Text style={styles.noMatch} testID={props.testID === undefined ? undefined : `${props.testID}-no-match`}>
                {props.noMatchLabel ?? ''}
              </Text>
            )}

            {props.options.length === 0 && Boolean(props.emptyLabel) && (
              <Text style={styles.noMatch} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
                {props.emptyLabel}
              </Text>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

