/**
 * The task drawer's custom-field wall — one row per field the space has
 * defined, per the frozen vocabulary's own `CustomField`
 * (`<SCRATCH>/p10-vocabulary.ts`): `{id, name, type, choices, choice_colors,
 * value, display, color}`, unchanged here down to the field names. One of
 * page 10's five new section families.
 *
 * ⚠️ TIER A. `@piju/ui`, this directory's own `Popover.tsx`/`ScheduleCalendar`
 * reuse, and tokens only. No DOM, no `matchMedia`, no transport — every
 * write is `props.onSetField(fieldId, value)`, a callback the CONTAINER
 * turns into `POST /items/{id}/fields`, the optimistic-then-reconcile
 * behaviour and the refusal rollback (`TaskSurface.tsx`'s own `onSetCustomField`).
 *
 * ⚠️ NO LONGER READ-ONLY — THIS DOCBLOCK USED TO SAY THE OPPOSITE, ON
 * PURPOSE, AND THAT SCOPE CUT IS WHAT THIS BATCH CLOSES. An earlier batch's
 * own note here read: *"NO CALLBACKS, ON PURPOSE … setting a custom field's
 * value is a write this batch was not asked to build a surface for."* The
 * human user compared this section against vanilla and asked for full
 * parity — vanilla's fields are a two-column grid of real, editable
 * controls (`task-drawer.js`'s own `controlFor()`/`saveCustomField()`/
 * `renderFields()`), not static text. This file now draws one.
 *
 * ⚠️ `value` IS NOW WHAT EVERY CONTROL READS. `display` (a select's choice
 * label rendered as-is, a date via `DueLabel`, a checkbox's "Yes"/"No") is
 * a FINISHED, server-formatted sentence for a READER — `controlFor()` never
 * touches it either: every control it builds sets `control.value =
 * field.value` (or `control.checked = field.value === '1'`), never
 * `field.display`. This file keeps that same discipline for the same
 * reason its OLD self gave for the opposite rule: re-deriving one from the
 * other here is the exact mistake that lets the browser and the server
 * quietly disagree. The one exception, flagged where it happens below, is
 * the DATE control's own CLOSED-state label, which draws `display` (a
 * relative day like "Tomorrow" via `DueLabel`) rather than the raw ISO
 * `value` a reader cannot parse at a glance — still the server's own
 * finished sentence, never reformatted here.
 *
 * ⚠️ A SELECT'S PER-CHOICE COLOUR IS READ FROM `choice_colors` LIVE, NEVER
 * FROM `color`. `color` is the STORED answer's own colour, resolved
 * server-side at the moment the page loaded — exactly right for a
 * read-only chip, but a beat behind an optimistic pick this file's own
 * container shows before the server has confirmed it. `choice_colors` (the
 * space's whole colour map, `{choice: hex}`) is looked up by whichever
 * choice is CURRENTLY showing, the identical thing `controlFor()`'s own
 * `paintChoice()` does in the browser off the same map — never re-derived,
 * never re-validated (the hex arrives six-digit-checked by the model,
 * `paintChoice()`'s own comment on why re-checking here would be a second
 * place for that check to be forgotten).
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type Style } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import { ScheduleCalendar } from '@piju/ui/components/app/schedule/ScheduleCalendar';
import type { ScheduleCalendarCalc } from '@piju/ui/components/app/schedule/ScheduleCalendar';
import { PopoverField, PopoverList } from './Popover';

/** `task-drawer.js`'s own `FIELD_SEARCH_FROM` — the search box appears only once the space has this many fields. */
const FIELD_SEARCH_FROM = 8;

/**
 * `controlFor()`'s own em dash — "clearing an answer has to be possible …
 * 'not filled in' is a real state." The SAME mark for every type but date
 * (see this file's own top docblock on why date is the one exception,
 * flagged again at `DateControl` below).
 */
const EMPTY_MARK = '—';

/** Unchanged from the frozen `CustomField` — same field names, same types. */
export interface CustomFieldItem {
  id: number;
  name: string;
  type: string;
  /** `controlFor()`'s own `<option>` list for a `select` field. Ignored by every other type. */
  choices: string[];
  /** The space's colour map for a `select` field's choices, `{choice: six-digit hex}` — see this file's own top docblock. Ignored by every other type. */
  choice_colors: Record<string, string>;
  /** What every control reads and writes — see this file's own top docblock. */
  value: string | null;
  /** Carried for `TaskDetailView`'s own "answered" count and, ONLY for `date`, this file's own closed-state label — see the top docblock. Never read for select/checkbox/text/number. */
  display: string;
  /** Carried, no longer read here — the select control's own live `choice_colors` lookup replaces it; see this file's own top docblock. */
  color: string | null;
}

/**
 * The real calendar a `date` field's control opens — the identical
 * `calc`/`today`/`labels`/`glyphs` bag `TaskDetailSubtaskDatePicker` already
 * carries for a sub-task's own deadline (`TaskDetailView.tsx`), structurally
 * the same type under a name local to this file: `TaskDetailView.tsx`
 * imports `CustomFieldList`, so importing ITS type back here would be
 * circular. TypeScript's structural typing means the SAME object literal
 * `TaskSurface.tsx` already builds for sub-tasks satisfies this one too —
 * see that file's own `sharedDatePicker`.
 */
export interface CustomFieldDatePicker {
  /**
   * Fix round: narrowed from the full `ScheduleCalc` (the repeat-and-reminder
   * calculator every OTHER schedule host carries) to the six sums and two
   * labels `ScheduleCalendar` — the only thing `DateControl` ever hands this
   * to — actually calls. A host with no recurrence at all (the phone; see
   * `WhenSheet.tsx`'s own identical calculator) had nothing to build the
   * wider shape's `repeatLabel` et al. out of, and never needed to.
   */
  calc: ScheduleCalendarCalc;
  /** Today, as `Y-m-d`. The server's day, never the browser's. */
  today: string;
  labels: { previousMonth: string; thisMonth: string; nextMonth: string };
  glyphs: { previousMonth: React.ReactNode; thisMonth: React.ReactNode; nextMonth: React.ReactNode };
}

export interface CustomFieldListProps {
  fields: CustomFieldItem[];
  /** Drawn when `fields` is empty. `null` renders nothing at all. */
  empty: string | null;
  /** `controlFor()`'s own `control.disabled = !canEdit` — disabled, never hidden or swapped for plain text. */
  viewerCanEdit: boolean;
  /**
   * `saveCustomField()`'s own single door, for every type: `'1'`/`''` for a
   * checkbox, the raw string otherwise. The CONTAINER owns the
   * `POST /items/{id}/fields` call, the optimistic-then-reconcile
   * behaviour, and the refusal rollback — this file only ever reports what
   * was picked, typed or ticked.
   */
  onSetField: (fieldId: number, value: string) => void;
  /** `undefined` draws a `date` field's control with no calendar to open — the same "nothing crashes" rule every optional picker bag on this page keeps. */
  datePicker?: CustomFieldDatePicker;
  /** `app.js.search_fields` — the fields-list search box, shown only from `FIELD_SEARCH_FROM` fields up. */
  fieldSearchPlaceholder: string;
  /** `app.js.no_field_matches` — said when that search narrows the list to nothing. */
  fieldNoMatchLabel: string;
  /** `app.js.search` — the SAME generic placeholder every other `PopoverList` search box on this page already uses, reused rather than a bespoke "search choices" string with no vanilla line to take it from. */
  choiceSearchPlaceholder: string;
  /** `app.js.clear_date` — a `date` field's own popover has no native "empty the box" the way a real `<input type=date>` does; see `DateControl`'s own docblock. */
  clearDateLabel: string;
  /**
   * The 640px single-column collapse — `app-drawer.css:2517-2520`'s own
   * `@media (max-width: 640px)`. Read LIVE, every render, unlike the fold
   * sections' own lazy-seeded `narrow` (`TaskDetailView.tsx`'s own
   * `FoldKey` docblock): vanilla's grid is a CSS media query, continuously
   * responsive to the viewport, not a value read once when a fold opens —
   * this mirrors that. Optional, defaulting to `false` (wide), matching
   * `Host.tsx`'s own `readNarrow()` reading an environment with no
   * `matchMedia` at all as wide rather than throwing.
   */
  narrow?: boolean;
  icon: (glyph: string) => React.ReactNode;
  /**
   * ⚠️ NEW. `SubtasksList`'s own idiom, unchanged: "something of mine is
   * open" bubbled up so `TaskDetailView`'s wrapper can raise itself over
   * whatever section follows this one — see `Popover.tsx`'s own top
   * docblock on why a THIRD relay (this file's own cell/row pair) sits
   * underneath it.
   */
  onPopoverOpenChange?: (open: boolean) => void;
  /**
   * ⚠️ NEW — POPOVER DISMISSAL. The one door back into `openFieldId` from
   * OUTSIDE this file: Escape and an outside click are the CONTAINER's
   * (`TaskSurface.tsx`'s own `popoverDismiss` ref, relayed through
   * `TaskDetailViewProps.popoverDismiss`), and neither that container nor
   * `TaskDetailView` can see this grid's own local state — the identical
   * gap, and the identical fix, as `SubtasksList`'s own `dismissRef`:
   * `TaskDetailView` holds a ref this list fills in and calls alongside its
   * own dismissal. Answers `true` when a field's popover WAS open, so the
   * key is only stopped when it actually shut something. `undefined` (a
   * caller with no such door, e.g. a future standalone use of this list)
   * leaves `openFieldId` reachable only from its own triggers, exactly as
   * before this prop existed.
   */
  dismissRef?: { current: (() => boolean) | null };
  testID?: string;
}

/** `items`, `columns`-at-a-time, in order — the plain-flexbox stand-in for `grid-template-columns: repeat(columns, …)`'s own row-major placement. See `CustomFieldListProps.narrow`'s sibling note on the grid itself for why this is flexbox rather than CSS Grid. */
function chunk<T>(items: T[], columns: number): T[][] {
  const rows: T[][] = [];

  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }

  return rows;
}

export function CustomFieldList(props: CustomFieldListProps): React.ReactElement | null {
  const tokens = useTokens();
  const narrow = props.narrow ?? false;
  const [query, setQuery] = useState('');
  /** Which ONE field's own popover (a `select`'s choices, a `date`'s calendar) is open — the same "only one at once" discipline every other picker on this page keeps. `checkbox`/`text`/`number` never set this. */
  const [openFieldId, setOpenFieldId] = useState<number | null>(null);

  const anyPopoverOpen = openFieldId !== null;

  // ⚠️ An effect, not a call during render — `TaskDetailView`'s own
  // `setState` may not run while THIS component is still rendering, the
  // same reason `SubtasksList`'s own `onPopoverOpenChange` is one.
  useEffect(() => {
    props.onPopoverOpenChange?.(anyPopoverOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyPopoverOpen]);

  /**
   * ⚠️ NEW — POPOVER DISMISSAL, THE IDENTICAL SHAPE AS `SubtasksList`'s OWN
   * `dismissRef` EFFECT. Re-assigned EVERY render, no dependency list: the
   * closure has to see the CURRENT `openFieldId`, and a `[]` effect would
   * hand `TaskDetailView` a callback that forever believed nothing was open
   * and answered `false` to every Escape — the same reasoning
   * `TaskDetailViewProps.popoverDismiss` gives for its own container-level
   * effect. Cleared on unmount so a container that outlives this grid never
   * calls into a dead component.
   */
  useEffect(() => {
    const handle = props.dismissRef;

    if (handle === undefined) return undefined;

    handle.current = (): boolean => {
      if (openFieldId === null) return false;

      setOpenFieldId(null);

      return true;
    };

    return () => {
      handle.current = null;
    };
  });

  const styles = StyleSheet.create({
    root: {
      gap: 8,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    search: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.ink,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 6,
      paddingVertical: 5,
      paddingHorizontal: 8,
    },
    // `.tasks-drawer-fields` — `display:grid; grid-template-columns:
    // repeat(2, minmax(0,1fr)); gap: .5rem .6rem`, one column under
    // `max-width:640px` (`app-drawer.css:2507-2520`). REFUSED outright in
    // Tier A (`packages/ui/style.ts`'s own `REFUSED_VALUES.display` —
    // "no CSS Grid in React Native"), so this is a plain flex column of
    // ROWS, each exactly `columns` cells wide and every cell `flex: 1` —
    // the ordinary RN idiom for N equal tracks with a gap and no `calc()`
    // anywhere. A raw `width: 'calc(50% - Npx)'` string would slip past
    // `assertStyle`'s denylist (a denylist, not an allowlist — see that
    // file's own docblock) but is not a property React Native has at all,
    // the exact kind of web-only escape hatch that guard exists to catch.
    grid: {
      gap: 8, // rowGap, `.5rem`
    },
    pairRow: {
      flexDirection: 'row',
      columnGap: 9.6, // `.6rem`
      // See `Popover.tsx`'s own top docblock — the THIRD instance of this
      // page's stacking-context fix. A field's own popover (open below its
      // trigger) must rise above whichever ROW follows it in this same
      // grid, or the next row — itself just as much a stacking context as
      // this one under react-native-web's base `View` — paints over it.
      position: 'relative',
      zIndex: 0,
    },
    pairRowAbove: {
      zIndex: 30,
    },
    cell: {
      flex: 1,
      minWidth: 0,
      gap: 2,
      // The SAME fix a second level deeper — two cells share one row, and
      // an open popover in the left one must also rise above the right
      // one, `BoardsRow`'s own `chipAbove` for the identical reason.
      position: 'relative',
      zIndex: 0,
    },
    cellAbove: {
      zIndex: 30,
    },
    // `applyFieldFilter()`'s own `row.hidden = !mine` — HIDDEN, NOT
    // REMOVED. Every control in this grid saves on change and several may
    // be mid-edit at once; rebuilding the list on each keystroke would take
    // the focus out of one of them and close a select or date popover the
    // reader had open. `display: 'none'` is the same `hidden` idiom
    // `TaskDetailView.tsx`'s own `foldBodyClosed` already uses — "mounted
    // at all times... hidden, not unmounted."
    cellHidden: {
      display: 'none',
    },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      fontWeight: 700,
      color: tokens.muted,
      textTransform: 'uppercase',
      letterSpacing: 0.46,
    },
  });

  if (props.fields.length === 0) {
    if (props.empty === null) return null;

    return (
      <Text style={styles.empty} testID={props.testID !== undefined ? `${props.testID}-empty` : undefined}>
        {props.empty}
      </Text>
    );
  }

  const showFieldSearch = props.fields.length >= FIELD_SEARCH_FROM;
  const needle = query.trim().toLowerCase();
  const matches = (field: CustomFieldItem): boolean => needle === '' || field.name.toLowerCase().includes(needle);
  const anyMatch = props.fields.some(matches);

  // ⚠️ COMPUTED FRESH EVERY RENDER, NOT SEEDED ONCE — see `narrow`'s own
  // docblock above: unlike the six folds' open/closed state, vanilla's
  // grid genuinely re-flows live as the viewport crosses 640px, so this
  // must too. ⚠️ REPORTED GAP: a viewport resize that crosses the
  // breakpoint WHILE a text/number field is focused and mid-edit changes
  // which pair-row that field's own cell sits in, which React remounts
  // (its identity is `field.id` within a NEW parent row, not the same
  // parent) — the in-progress, unsaved edit and the focus both go with it.
  // Vanilla's pure-CSS reflow never disturbs the DOM this way. Resizing a
  // live browser window across 640px mid-keystroke in one specific field is
  // narrow enough, and a fully calc()-free/CSS-Grid-free fix invasive
  // enough (flattening every cell to one un-nested wrapped row and
  // measuring it, `FileGrid.tsx`'s own `onLayout` idiom, would trade this
  // loss for a DIFFERENT one — see this file's own report), that this is
  // recorded rather than solved.
  const columns = narrow ? 1 : 2;
  const rows = chunk(props.fields, columns);

  return (
    <View style={styles.root} testID={props.testID}>
      {showFieldSearch && (
        <FieldInput
          style={styles.search}
          defaultValue=""
          onChangeText={setQuery}
          placeholder={props.fieldSearchPlaceholder}
          placeholderTextColor={tokens.faint}
          accessibilityLabel={props.fieldSearchPlaceholder}
          testID={props.testID !== undefined ? `${props.testID}-search` : undefined}
        />
      )}

      <View style={styles.grid} testID={props.testID !== undefined ? `${props.testID}-grid` : undefined}>
        {rows.map((rowFields, rowIndex) => {
          const rowAbove = rowFields.some((field) => field.id === openFieldId);

          return (
            // `rowFields[0]` always exists — `chunk()` never returns an empty group.
            <View style={[styles.pairRow, rowAbove && styles.pairRowAbove]} key={rowFields[0]?.id ?? rowIndex}>
              {rowFields.map((field) => {
                const cellTestID = props.testID !== undefined ? `${props.testID}-${field.id}` : undefined;
                // ⚠️ SUFFIXED, NOT THE BARE CELL ID — `PopoverField`'s own
                // wrap (for select/date) or the bare Pressable/TextInput
                // (checkbox/text) would otherwise carry the IDENTICAL
                // testID as the cell `View` wrapping it, and two elements
                // answering to one `getByTestId` throws in every test that
                // looks it up. Matches this file's own PRE-EXISTING
                // `-chip`/`-display` suffix convention.
                const controlTestID = cellTestID !== undefined ? `${cellTestID}-control` : undefined;
                const hidden = !matches(field);

                return (
                  <View
                    style={[styles.cell, field.id === openFieldId && styles.cellAbove, hidden && styles.cellHidden]}
                    key={field.id}
                    testID={cellTestID}
                  >
                    <Text style={styles.name}>{field.name}</Text>
                    <FieldControl
                      field={field}
                      disabled={!props.viewerCanEdit}
                      open={field.id === openFieldId}
                      // ⚠️ THE RENDER-TIME `openFieldId`, NEVER THE UPDATER'S
                      // `was` — `TaskDetailView.tsx`'s own `togglePopover()`
                      // states the reason, unchanged here: a press on the
                      // OPEN popover's own trigger can arrive in the same
                      // event as the container's own outside-click
                      // dismissal (`popoverDismiss`, wired above through
                      // `dismissRef`); read through `was`, this would see
                      // the `null` that dismissal just wrote and re-open
                      // the popover the reader just shut. Read from render,
                      // the decision is the one the reader could actually
                      // see when they pressed, which is what makes the
                      // toggle fire exactly once.
                      onToggle={() => setOpenFieldId(openFieldId === field.id ? null : field.id)}
                      onSetField={props.onSetField}
                      datePicker={props.datePicker}
                      choiceSearchPlaceholder={props.choiceSearchPlaceholder}
                      clearDateLabel={props.clearDateLabel}
                      icon={props.icon}
                      testID={controlTestID}
                    />
                  </View>
                );
              })}

              {/* A lone trailing field in an odd-count wide grid keeps its
                  own half-width column rather than stretching across both
                  — `grid-template-columns: repeat(2, minmax(0,1fr))`'s own
                  behaviour: a short last row leaves its second track empty
                  rather than spanning the one item over it. */}
              {rowFields.length < columns && <View style={styles.cell} aria-hidden />}
            </View>
          );
        })}
      </View>

      {showFieldSearch && needle !== '' && !anyMatch && (
        <Text style={styles.empty} testID={props.testID !== undefined ? `${props.testID}-none` : undefined}>
          {props.fieldNoMatchLabel}
        </Text>
      )}
    </View>
  );
}

/**
 * The one control a field's TYPE needs — `controlFor()`, read line for
 * line: `select` → a popover choice list, `checkbox` → a tick, `date` → a
 * calendar popover, anything else (`number`/`text`/an unrecognised type) →
 * a plain text box. Every branch shares ONE write door, `props.onSetField`.
 */
function FieldControl(props: {
  field: CustomFieldItem;
  disabled: boolean;
  /** Meaningless for `checkbox`/`text`/`number`, which open no popover. */
  open: boolean;
  onToggle: () => void;
  onSetField: (fieldId: number, value: string) => void;
  datePicker?: CustomFieldDatePicker;
  choiceSearchPlaceholder: string;
  clearDateLabel: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}): React.ReactElement {
  const { field } = props;

  if (field.type === 'select') {
    return (
      <SelectControl
        field={field}
        disabled={props.disabled}
        open={props.open}
        onToggle={props.onToggle}
        onSetField={props.onSetField}
        searchPlaceholder={props.choiceSearchPlaceholder}
        icon={props.icon}
        testID={props.testID}
      />
    );
  }

  if (field.type === 'checkbox') {
    return (
      <CheckboxControl field={field} disabled={props.disabled} onSetField={props.onSetField} icon={props.icon} testID={props.testID} />
    );
  }

  if (field.type === 'date') {
    return (
      <DateControl
        field={field}
        disabled={props.disabled}
        open={props.open}
        onToggle={props.onToggle}
        onSetField={props.onSetField}
        datePicker={props.datePicker}
        clearDateLabel={props.clearDateLabel}
        icon={props.icon}
        testID={props.testID}
      />
    );
  }

  // `controlFor()`'s own fallback branch — `number` and plain `text` alike,
  // and whatever a future field TYPE this list has not been taught yet.
  return (
    <TextControl
      field={field}
      disabled={props.disabled}
      onSetField={props.onSetField}
      testID={props.testID}
    />
  );
}

/**
 * The shared underline finish every non-checkbox control wears —
 * `app-drawer.css:1090-1131`'s own `#tasks-drawer-fields .tasks-field
 * .uk-input, #tasks-drawer-fields .tasks-field .uk-select`: transparent
 * background, no border but a 1px bottom one (transparent at rest), no
 * radius, no left padding ("so the line starts under the value rather than
 * 8px left of it"), and — the behaviour the human user named as missing —
 * the bottom border turns `accent` on hover and on focus.
 *
 * ⚠️ `backgroundColor`, NEVER A `background` SHORTHAND — `@piju/ui`'s style
 * objects have no implicit chevron image to clear the way UIkit's own
 * shorthand-vs-`background-color` hazard warns about, so this note is
 * belt-and-braces rather than a real risk here, kept only so nobody
 * "simplifies" this back into a shorthand without knowing why the CSS this
 * ports from is so specific about it.
 */
function useFieldShellStyles(): { rest: Style; accent: Style } {
  const tokens = useTokens();

  // Routed through `StyleSheet.create` — identity in production, plus the
  // dev-time `assertStyle` check every other style object on this page
  // gets, even though this pair is only ever spread into ANOTHER
  // `StyleSheet.create` call or dropped straight into a `style` array
  // rather than used on its own.
  return StyleSheet.create({
    rest: {
      backgroundColor: 'transparent',
      borderWidth: 0,
      borderBottomWidth: 1,
      borderBottomColor: 'transparent',
      borderRadius: 0,
      paddingLeft: 0,
      paddingVertical: 3,
      minHeight: 24,
      justifyContent: 'center',
    },
    accent: {
      borderBottomColor: tokens.accent,
    },
  });
}

/**
 * `type="text"` (and `type="number"`, and anything this list does not know
 * yet) — `controlFor()`'s own final branch. ⚠️ A NUMBER FIELD IS A TEXT
 * BOX, DELIBERATELY: `inputmode="decimal"`, never `type="number"` —
 * `controlFor()`'s own comment, read rather than re-argued: "`type=number`
 * silently refuses '1,5' and hands back an empty string, and half the
 * people using this type a comma; the service accepts both and
 * normalises."
 *
 * ⚠️ SAVES ON BLUR, NOT PER KEYSTROKE. `saveCustomField()` fires off ONE
 * delegated `change` listener (`task-drawer.js:11066`), and a browser's
 * own `change` event for a text input fires only when the value actually
 * differs from what it was when the field took focus — the same "nothing
 * typed, nothing saved" guard `onDescriptionCommit` keeps in
 * `TaskSurface.tsx`, and the same "compare against the value at focus"
 * shape `watchField()` uses for the title (`task-drawer.js:9115-9120`).
 * `onChangeText` only records what was typed; `onBlur` is the one thing
 * that ever calls `onSetField`.
 *
 * ⚠️ UNCONTROLLED, AND KEYED ON THE VALUE FOR THAT REASON. `@piju/ui`'s
 * `TextInput` takes no controlled `value` (`primitives.tsx`'s own
 * docblock), so the ONLY portable way to make the box redraw the SERVER'S
 * own answer — after a save normalises "1,5" to "1.5", or after a refusal
 * puts the old value back — is to remount it, `TaskSurface.tsx`'s own
 * `newLabelResetKey` idiom applied per field. `field.value` here is
 * already whatever the CONTAINER currently considers authoritative
 * (optimistic while a write is in flight, reconciled or rolled back once
 * it settles — see that file's own `onSetCustomField`), so keying on it
 * directly is enough: a value that has not visibly changed never remounts
 * the box, so a keystroke never does either.
 */
function TextControl(props: {
  field: CustomFieldItem;
  disabled: boolean;
  onSetField: (fieldId: number, value: string) => void;
  testID?: string;
}): React.ReactElement {
  const startValue = props.field.value ?? '';

  // ⚠️ THE `key` LIVES ON THIS WRAPPED SUB-COMPONENT, NOT ON A BARE
  // `<TextInput>` INSIDE AN UNKEYED ONE. `typed`/`focusValue` below are
  // `useRef`s — a `key` change only remounts the ELEMENT IT IS ON, so a key
  // on the `<TextInput>` alone would swap the rendered DOM node without
  // resetting refs that live one level up, leaving them holding the value
  // from BEFORE the remount. That stale pair still happens to compare equal
  // to itself on an untouched focus/blur (no false save), but a real edit
  // that happens to retype the SAME text the stale ref remembers would
  // then be silently dropped. Keying the whole ref-owning component instead
  // gives every remount a clean `useRef` start, seeded from the current
  // authoritative value.
  return (
    <TextControlInput
      key={startValue}
      field={props.field}
      startValue={startValue}
      disabled={props.disabled}
      onSetField={props.onSetField}
      testID={props.testID}
    />
  );
}

function TextControlInput(props: {
  field: CustomFieldItem;
  startValue: string;
  disabled: boolean;
  onSetField: (fieldId: number, value: string) => void;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const shell = useFieldShellStyles();
  const [focused, setFocused] = useState(false);
  const { field } = props;
  const typed = useRef(props.startValue);
  const focusValue = useRef(props.startValue);

  const styles = StyleSheet.create({
    input: {
      ...shell.rest,
      ...(focused ? shell.accent : {}),
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: tokens.ink,
    },
  });

  return (
    <TextInput
      style={styles.input}
      defaultValue={props.startValue}
      // A date is the one type left alone — the browser draws its own
      // dd/mm/yyyy and a second placeholder never shows. Every other empty
      // control says so with the same em dash the select's own blank
      // option carries.
      placeholder={EMPTY_MARK}
      placeholderTextColor={tokens.faint}
      inputMode={field.type === 'number' ? 'decimal' : undefined}
      editable={!props.disabled}
      accessibilityLabel={field.name}
      onChangeText={(next) => {
        typed.current = next;
      }}
      onFocus={() => {
        focusValue.current = typed.current;
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);

        if (typed.current !== focusValue.current) props.onSetField(field.id, typed.current);
      }}
      testID={props.testID}
    />
  );
}

/**
 * `type="checkbox"` — `controlFor()`'s own `control.checked = field.value
 * === '1'`, saved the instant it is pressed (a checkbox's native `change`
 * fires immediately, no blur to wait for).
 *
 * ⚠️ NEITHER OF THIS FILE'S TWO NAMED CANDIDATES IS A LITERAL SQUARE
 * CHECKBOX, AND THIS IS WHY ONE WAS PICKED OVER THE OTHER RATHER THAN
 * TAKEN AS-IS. `resources/js/ui/settings/Toggle.tsx`'s `Switch` is an
 * on/off SLIDER wearing its own label as part of the same row — the wrong
 * metaphor for `uk-checkbox`, and a control that draws its OWN label where
 * this grid already draws the field's name above the cell. The sub-task
 * row's own tick (`TaskDetailView.tsx`, `styles.tick`) is closer: a bare,
 * unlabelled `Pressable` that borders/fills/shows a checkmark glyph on
 * press, `role="checkbox"` already — but that file's own comment on it is
 * explicit that its ROUND shape is deliberate ("never `uk-checkbox`") for
 * reasons specific to that row. This control reuses the tick's
 * INTERACTION pattern (the bordered box that fills solid and shows
 * `fas fa-check` when set) with a SQUARE-ish radius instead of a circular
 * one — round vs. square is the one visual cue that tells a checkbox from
 * a radio/tick across every platform's own controls, so keeping the
 * interaction and changing only that one token is what makes this read as
 * `uk-checkbox` rather than a second copy of the subtask tick.
 */
function CheckboxControl(props: {
  field: CustomFieldItem;
  disabled: boolean;
  onSetField: (fieldId: number, value: string) => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const { field } = props;
  const checked = field.value === '1';

  const styles = StyleSheet.create({
    box: {
      width: 18,
      height: 18,
      borderRadius: 4,
      borderWidth: 1,
      borderStyle: 'solid',
      alignItems: 'center',
      justifyContent: 'center',
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 15,
      color: tokens.surface,
    },
  });

  return (
    <Pressable
      role="checkbox"
      accessibilityLabel={field.name}
      accessibilityState={{ checked, disabled: props.disabled }}
      disabled={props.disabled}
      onPress={() => props.onSetField(field.id, checked ? '' : '1')}
      style={[
        styles.box,
        { borderColor: checked ? tokens.accent : tokens.line, backgroundColor: checked ? tokens.accent : 'transparent' },
      ]}
      testID={props.testID}
    >
      {checked && (
        <Text style={styles.glyph} aria-hidden>
          {props.icon('fas fa-check')}
        </Text>
      )}
    </Pressable>
  );
}

/**
 * `type="select"` — `controlFor()`'s own `<select>`, ported to the
 * `PopoverField`/`PopoverList` idiom every other picker on this page now
 * uses (Tier A has no native `<select>` to reach for), capped at roughly
 * ten rows with scroll and search exactly as those do.
 *
 * ⚠️ THE BLANK CHOICE IS OPTION ZERO, NEVER A SEPARATE "CLEAR" AFFORDANCE
 * — `controlFor()`'s own first `<option value="">—</option>`, "clearing an
 * answer has to be possible … 'not filled in' is a real state." Prepended
 * to `field.choices` here as an ordinary, pickable row rather than a
 * second control.
 *
 * ⚠️ THE TRIGGER, NOT THE DROPDOWN ROWS, WEARS THE CHOICE'S COLOUR —
 * `paintChoice()`'s own target is the CLOSED `<select>` itself
 * (`app.css:10748-10751`'s `select.tasks-choice-select[style*="--choice-
 * color"]`); native `<option>`s carry no per-row colour in vanilla either,
 * so `PopoverList`'s own plain rows are left exactly as every other picker
 * on this page draws them. ⚠️ FLAT HEX, NOT `color-mix()` — the CSS this
 * ports mixes toward `--ink`/transparent for the text/border pair;
 * `@piju/ui`'s style guard has no CSS-function escape hatch
 * (`packages/ui/style.ts`), so this draws the flat server-validated hex
 * directly, the same simplification `LabelChip.tsx` already made and
 * documented for the identical reason.
 */
function SelectControl(props: {
  field: CustomFieldItem;
  disabled: boolean;
  open: boolean;
  onToggle: () => void;
  onSetField: (fieldId: number, value: string) => void;
  searchPlaceholder: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const shell = useFieldShellStyles();
  const { field } = props;
  const value = field.value ?? '';
  // `paintChoice()`'s own lookup, read live off the space's own map — see
  // this file's own top docblock on why never `field.color`.
  const currentColor = value !== '' ? field.choice_colors[value] : undefined;

  const styles = StyleSheet.create({
    trigger: {
      ...shell.rest,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    value: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: currentColor ?? tokens.ink,
    },
    valueEmpty: {
      color: tokens.faint,
    },
    chevron: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.faint,
    },
  });

  const options = [
    { id: '', label: EMPTY_MARK, current: value === '' },
    ...field.choices.map((choice) => ({ id: choice, label: choice, current: choice === value })),
  ];

  // `PopoverField`/`PopoverList` both take a REQUIRED `testID` — a fallback
  // so a caller that renders this list with no `testID` of its own (a
  // legitimate, if untested-by-name, production case) still type-checks.
  const baseTestID = props.testID ?? `field-${field.id}-select`;

  return (
    <PopoverField
      trigger={
        <Pressable
          role="button"
          accessibilityLabel={field.name}
          accessibilityState={{ expanded: props.open, disabled: props.disabled }}
          aria-haspopup="true"
          disabled={props.disabled}
          onPress={props.onToggle}
          style={({ hovered, focused }) => [
            styles.trigger,
            (hovered || focused) && shell.accent,
            !hovered && !focused && currentColor !== undefined ? { borderBottomColor: currentColor } : null,
          ]}
          testID={`${baseTestID}-open`}
        >
          <Text style={[styles.value, value === '' && styles.valueEmpty]} numberOfLines={1}>
            {value === '' ? EMPTY_MARK : value}
          </Text>
          <Text style={styles.chevron} aria-hidden>
            {props.icon('fas fa-chevron-right')}
          </Text>
        </Pressable>
      }
      open={props.open}
      onToggle={props.onToggle}
      testID={baseTestID}
    >
      <PopoverList
        options={options}
        onPick={(id) => {
          props.onSetField(field.id, String(id));
          props.onToggle();
        }}
        search={{ placeholder: props.searchPlaceholder }}
        testID={`${baseTestID}-options`}
      />
    </PopoverField>
  );
}

/**
 * `type="date"` — `controlFor()`'s own native `<input type="date">`, ported
 * to `ScheduleCalendar` behind a `PopoverField` — the identical shape
 * `SubtaskDateControl` already draws for a sub-task's own deadline
 * (`TaskDetailView.tsx`), reused rather than reinvented per this batch's
 * own brief.
 *
 * ⚠️ A HAND-TYPED DATE STRING WAS REJECTED IN AN EARLIER ROUND, so this is
 * the real calendar and not a text box parsing `YYYY-MM-DD`.
 *
 * ⚠️ THE TRIGGER'S CLOSED TEXT IS `display`, NOT `value` — THE ONE
 * EXCEPTION THIS FILE'S OWN TOP DOCBLOCK NAMES. `TaskFieldService::display()`
 * runs a `date` value through `DueLabel` (the same relative-day sentence —
 * "Tomorrow", "3 Sep" — every due-date chip on this page already shows),
 * so this is still the server's own finished sentence, never reformatted
 * here; the raw ISO `value` goes to `ScheduleCalendar.chosen` instead,
 * which is the only thing that needs to match a grid cell's own `ymd`.
 *
 * ⚠️ AN EMPTY DATE SHOWS THE SAME EM DASH EVERY OTHER TYPE'S EMPTY CONTROL
 * DOES — A DELIBERATE DEPARTURE FROM `controlFor()`'S OWN LETTER, KEPT TO
 * ITS SPIRIT. Vanilla draws no placeholder for an empty date ("the browser
 * draws its own dd/mm/yyyy"), because a REAL `<input type=date>` always
 * has one to draw. This control is a `Pressable` opening a calendar, not a
 * native date field, so there is no browser-drawn ghost text to lean on —
 * an empty box here would be exactly the failure vanilla's own dash exists
 * to prevent for every OTHER type: "a control with nothing to press and
 * nothing saying there is a field here at all."
 *
 * ⚠️ CLEARING NEEDS ITS OWN BUTTON, WHERE A NATIVE DATE INPUT NEEDS NONE.
 * A real `<input type=date>` has a built-in "×" the browser draws; a
 * calendar GRID has no blank cell to click for "no date" — so this control
 * grows the same `clearLabel` button `SubtaskDateControl` already draws,
 * `app.js.clear_date`, only once a date is actually set.
 */
function DateControl(props: {
  field: CustomFieldItem;
  disabled: boolean;
  open: boolean;
  onToggle: () => void;
  onSetField: (fieldId: number, value: string) => void;
  datePicker?: CustomFieldDatePicker;
  clearDateLabel: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const shell = useFieldShellStyles();
  const { field } = props;
  const value = field.value !== null && field.value !== '' ? field.value : null;

  const styles = StyleSheet.create({
    trigger: {
      ...shell.rest,
      flexDirection: 'row',
      alignItems: 'center',
    },
    value: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      color: tokens.ink,
    },
    valueEmpty: {
      color: tokens.faint,
    },
    clear: { marginTop: 4, alignItems: 'center', paddingVertical: 6, borderRadius: 6 },
    clearText: { fontFamily: tokens['font-sans'], fontSize: 12, fontWeight: 600, color: tokens.faint },
  });

  // See `SelectControl`'s own note — `PopoverField` takes a REQUIRED `testID`.
  const baseTestID = props.testID ?? `field-${field.id}-date`;

  return (
    <PopoverField
      trigger={
        <Pressable
          role="button"
          accessibilityLabel={field.name}
          accessibilityState={{ expanded: props.open, disabled: props.disabled }}
          aria-haspopup="true"
          disabled={props.disabled}
          onPress={props.onToggle}
          style={({ hovered, focused }) => [styles.trigger, (hovered || focused) && shell.accent]}
          testID={`${baseTestID}-open`}
        >
          <Text style={[styles.value, value === null && styles.valueEmpty]} numberOfLines={1}>
            {value === null ? EMPTY_MARK : field.display}
          </Text>
        </Pressable>
      }
      open={props.open}
      onToggle={props.onToggle}
      testID={baseTestID}
    >
      {props.datePicker !== undefined && (
        <ScheduleCalendar
          which="due"
          calc={props.datePicker.calc}
          chosen={value}
          paired={null}
          today={props.datePicker.today}
          labels={props.datePicker.labels}
          glyphs={props.datePicker.glyphs}
          onPick={(ymd) => {
            props.onSetField(field.id, ymd);
            props.onToggle();
          }}
          testID={`${baseTestID}-calendar`}
        />
      )}

      {value !== null && (
        <Pressable
          role="button"
          // ⚠️ BELT AND BRACES, NOT LOAD-BEARING — the popover this button
          // lives inside can only open through the trigger above, which is
          // itself `disabled={props.disabled}` and so unreachable for a
          // viewer who may not edit. Repeated here anyway: "disabled, never
          // hidden" is this file's own rule for every control a field
          // draws, not only its main one.
          disabled={props.disabled}
          onPress={() => {
            props.onSetField(field.id, '');
            props.onToggle();
          }}
          style={styles.clear}
          testID={`${baseTestID}-clear`}
        >
          <Text style={styles.clearText}>{props.clearDateLabel}</Text>
        </Pressable>
      )}
    </PopoverField>
  );
}
