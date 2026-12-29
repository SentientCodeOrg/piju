/**
 * "Copy this section — where to, called what, carrying what." The Tier A twin
 * of `resources/views/app/partials/section-duplicate.blade.php`, whose own
 * header docblock is the argument for every choice below and is not restated
 * here line for line.
 *
 * ⚠️ THE EIGHT DETAIL DEFAULTS ARE NOT UNIFORM, AND THAT IS THE POINT.
 * `section-duplicate.blade.php:107-120` ticks description, sub-tasks, labels,
 * fields, attachments and dependencies, and leaves ASSIGNEE and FOLLOWERS
 * unticked. It is a privacy choice, not an oversight: duplicating a section
 * must not quietly re-assign somebody else's work to them, nor subscribe them
 * to a copy they never asked for. A port that ticked all eight would look
 * right and behave wrong, which is why
 * `MINE_SECTION_DUPLICATE_DETAILS` below is the one place they are written and
 * why a test pins those two specifically.
 *
 * ⚠️ AND THE ORDER IS THE READING ORDER, NOT THE SERVICE'S ARRAY ORDER — that
 * same block's own comment: *"what the task IS, then who is around it, then
 * what hangs off it."* `App\Services\SectionDuplicator::DETAILS` lists the
 * identical eight KEYS in a different order (it is an allow-list, and the
 * request validates against it); neither list may be sorted, and this one may
 * not be re-derived from that one.
 *
 * ⚠️ `dependencies` MEANS **AMONG THE COPIED TASKS ONLY** — `SectionDuplicator`'s
 * own rule, and the reason the Blade says so at `:115-118`: a link out of the
 * section would have to point at the original, so the copy would arrive
 * blocked by live work. Nothing in this component narrows or widens that; the
 * box asks the server the same question the Blade box asks.
 *
 * ⚠️ WHAT IS NEVER COPIED IS SAID OUT LOUD, ALWAYS — `labels.never`. Comments,
 * history, logged time and the repeat are not offered as boxes at all, and a
 * reader who did not find one would otherwise have to duplicate a section to
 * discover it.
 *
 * ⚠️ ONE DIALOG, MOUNTED FOR ONE PRESS. Blade draws a single modal for the
 * whole page and `list-sections.js:1752-1843` re-seeds it on every open (the
 * name, the picker, the new-space name, the date). This component seeds all
 * four from its props at MOUNT, so a container that mounts it when the menu
 * row is pressed and unmounts it on close gets that reset by construction
 * rather than by a `refresh()` nobody may forget to call. `where` is what the
 * row that was pressed already answered — opening on "this space" after a
 * press of "In another space…" would make the row a lie
 * (`list-sections.js:1744-1751`).
 *
 * ⚠️ THE GREYING IS REAL, NOT DECORATION. `list-sections.js:1678-1704`:
 * unticking "Copy the tasks in it" greys the eight boxes AND disables them,
 * and does the same to the date box, because there is nothing to carry and
 * nothing to re-date. They grey rather than disappear so the reader can see
 * what they just turned off.
 *
 * ⚠️ THE TWO NOTES ARE MUTUALLY EXCLUSIVE AND NEITHER IS ALWAYS TRUE.
 * `labels.acrossBoards` shows ONLY when the copy is leaving this board for one
 * that already exists — labels and fields belong to a space, and somebody who
 * cannot open the target cannot hold work on it. `labels.intoNewSpace` shows
 * only for a board this copy is about to make, where the vocabulary is created
 * alongside the work and only the PEOPLE half still holds. On the board being
 * read, neither.
 *
 * ⚠️ A DATE INPUT IS HANDED IN, NOT DRAWN — the same render-prop hole
 * `TaskDetailView.tsx`'s own `renderDateInput` opens, for the same reason:
 * `@piju/ui`'s `TextInput` exposes no `type` (its own closed allow-list) and
 * Tier A may not reach the DOM, so a native day picker can only come from the
 * container. Without one this draws a plain field, and a reader has to type
 * `2026-09-14` by hand — which is why a web caller should always supply it.
 *
 * ⚠️ TWO DISCLOSED GAPS AGAINST THE BLADE, NEITHER SILENT.
 *
 *   1. The seeded name is FOCUSED but not SELECTED. Blade calls `.select()` so
 *      the first keystroke replaces the suggestion; `@piju/ui`'s `TextInput`
 *      exposes `autoFocus` and nothing that selects a range.
 *   2. The date field cannot be made inert by this file when the tasks are not
 *      coming — `TextInputProps` carries no `editable`/`disabled`. The
 *      container's `renderDateInput` IS told (`disabled`), so a web caller
 *      closes it; the fallback field stays typable. It cannot change the
 *      outcome either way: `answers()` reports `shiftTo: ''` whenever
 *      `copyTasks` is off, exactly as `duplicatePayload()` reads
 *      `shift && !shift.disabled ? shift.value : ''`.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MineInlinePicker } from '@piju/ui/components/app/mine/MineInlinePicker';
import type { MineSectionDuplicateWhere } from './MineSectionMenu';

/** The eight keys `App\Services\SectionDuplicator::DETAILS` allows and `DuplicateSectionRequest` validates, one `details.<key>` rule each. */
export type MineSectionDuplicateDetailKey =
  | 'description'
  | 'subtasks'
  | 'labels'
  | 'fields'
  | 'assignee'
  | 'followers'
  | 'attachments'
  | 'dependencies';

/**
 * The grid, in reading order, with the glyph and the tick each box starts at.
 *
 * ⚠️ READ OFF `section-duplicate.blade.php:107-120`, ENTRY FOR ENTRY. `assignee`
 * and `followers` are `false` there and are `false` here; see this file's own
 * docblock for why that asymmetry is load-bearing and must not be tidied.
 */
export const MINE_SECTION_DUPLICATE_DETAILS: readonly {
  key: MineSectionDuplicateDetailKey;
  glyph: string;
  on: boolean;
}[] = [
  { key: 'description', glyph: 'fas fa-align-left', on: true },
  { key: 'subtasks', glyph: 'fas fa-diagram-project', on: true },
  { key: 'labels', glyph: 'fas fa-tag', on: true },
  { key: 'fields', glyph: 'fas fa-sliders', on: true },
  { key: 'assignee', glyph: 'fas fa-user', on: false },
  { key: 'followers', glyph: 'fas fa-users', on: false },
  { key: 'attachments', glyph: 'fas fa-paperclip', on: true },
  { key: 'dependencies', glyph: 'fas fa-link', on: true },
];

/** The picker's one entry that is not a board — `section-duplicate.blade.php:58`'s own `<option value="new">`. */
export const MINE_SECTION_DUPLICATE_NEW = 'new';

/** A board this copy may go to — `{id, name}` off the wire, as strings for the picker. */
export interface MineSectionDuplicateSpace {
  id: number;
  name: string;
}

/** Every sentence the dialog draws, already translated — Tier A calls no translator of its own. */
export interface MineSectionDuplicateLabels {
  /** `js.duplicate_section` — the dialog's own title. */
  title: string;
  /** The ✕'s accessible name — Blade's `__('Close')`. */
  close: string;
  /** `js.duplicate_to`. */
  to: string;
  /** `js.duplicate_new_space` — the picker's "➕ New space…" entry. */
  newSpace: string;
  /** `js.duplicate_new_space_name`. */
  newSpaceName: string;
  /** `js.duplicate_new_space_hint`. */
  newSpaceHint: string;
  /** `js.duplicate_name` — the field's own label. */
  name: string;
  /** `js.duplicate_of` — "Duplicate of :name", the copy's suggested name. The `:name` is substituted here, not by the caller. */
  of: string;
  /** `js.duplicate_details` — the legend over the grid. */
  details: string;
  /** `js.duplicate_tasks` — the master box. */
  tasks: string;
  /** One per detail key, `js.duplicate_<key>`. */
  detail: Record<MineSectionDuplicateDetailKey, string>;
  /** `js.duplicate_dates` — the legend over the date box. */
  dates: string;
  /** `js.duplicate_shift_to`. */
  shiftTo: string;
  /** `js.duplicate_shift_hint`. */
  shiftHint: string;
  /** `js.duplicate_across_boards` — shown only leaving this board for one that exists. */
  acrossBoards: string;
  /** `js.duplicate_into_new_space` — shown only for a board this copy will make. */
  intoNewSpace: string;
  /** `js.duplicate_never` — always shown. */
  never: string;
  /** Blade's `__('Cancel')`. */
  cancel: string;
  /** `js.duplicate_go`. */
  go: string;
}

/** What the reader answered, in this component's own vocabulary — the container turns it into the request body. */
export interface MineSectionDuplicateAnswers {
  /** Trimmed, and never empty: a blank name refuses the press, as it does in Blade. */
  name: string;
  /** The picker's raw value — a board id as a string, or `MINE_SECTION_DUPLICATE_NEW`. */
  target: string;
  /** Trimmed. Meaningless unless `target` is the sentinel; the container decides that, not this file. */
  newSpaceName: string;
  copyTasks: boolean;
  /** Every one of the eight keys, always — never only the ticked ones. */
  details: Record<MineSectionDuplicateDetailKey, boolean>;
  /** `YYYY-MM-DD`, or `''` for "keep the dates the originals have". Always `''` when `copyTasks` is off. */
  shiftTo: string;
}

export interface MineSectionDuplicateProps {
  /** The section being copied — seeds both the copy's name and the new board's. */
  sectionName: string;
  /** The board being read. Decides which picker entry is "here", and therefore which of the two notes is drawn. */
  spaceId: number;
  /**
   * Where a copy may go — `MineScreen::duplicateDestinations()`'s own list,
   * boards this reader may WRITE. May be empty: the reader whose only other
   * board is archived still gets this dialog, and "In this space" / "In a new
   * space…" still work for them.
   */
  spaces: readonly MineSectionDuplicateSpace[];
  /** Which destination row opened this — the picker starts there. */
  where: MineSectionDuplicateWhere;
  labels: MineSectionDuplicateLabels;
  icon: (glyph: string) => React.ReactNode;
  /** The request is in flight — the Create button goes inert, exactly as `go.disabled = true` does in Blade. */
  submitting?: boolean;
  /** A real day picker from Tier B — see this file's own docblock. */
  renderDateInput?: (field: {
    defaultValue: string;
    onChange: (value: string) => void;
    disabled: boolean;
    label: string;
  }) => React.ReactNode;
  onCancel: () => void;
  onSubmit: (answers: MineSectionDuplicateAnswers) => void;
  testID?: string;
}

const GLYPH = {
  close: 'fas fa-xmark',
  info: 'fas fa-circle-info',
  chevron: 'fas fa-chevron-down',
  tick: 'fas fa-check',
};

/**
 * `list-sections.js:1768-1769`'s own `:name` substitution, trap included.
 *
 * ⚠️ A REPLACER FUNCTION, NEVER THE BARE STRING. `String.replace` reads `$&`,
 * `$'` and friends inside a STRING replacement as substitution patterns, so a
 * section called `Q3 $& Q4` came back as "Duplicate of Q3 :name Q4". A
 * function is handed the text verbatim.
 */
function duplicateOf(pattern: string, sectionName: string): string {
  return pattern.replace(':name', () => sectionName);
}

/**
 * The first destination that is not the board being read —
 * `list-sections.js:139-166`'s own `otherBoardOption()`, ported.
 *
 * ⚠️ IT DECIDES A MENU ROW AS WELL AS A DEFAULT. "In another space…" is drawn
 * only when this answers, because a row opening a dialog that cannot do what
 * the row says is worse than no row.
 */
export function mineOtherDuplicateSpace(
  spaces: readonly MineSectionDuplicateSpace[],
  spaceId: number
): MineSectionDuplicateSpace | null {
  for (const space of spaces) {
    if (space.id !== spaceId) return space;
  }

  return null;
}

/**
 * Where the picker opens — `list-sections.js:1772-1801`, branch for branch.
 *
 * ⚠️ AND "here" ONLY IF THE PICKER CARRIES IT. A `<select>` told to take a
 * value none of its options has goes to `selectedIndex -1` and reports `''`;
 * that file's own comment calls it "not a corner", because
 * `writableSpaces()` filters ARCHIVED boards out and a reader on an archived
 * board is therefore missing from their own picker. Falling back to the "New
 * space…" entry leaves them on something they can actually use, which is the
 * entry that was added for exactly them.
 */
function openingTarget(
  where: MineSectionDuplicateWhere,
  spaces: readonly MineSectionDuplicateSpace[],
  spaceId: number
): string {
  if (where === 'new') return MINE_SECTION_DUPLICATE_NEW;

  if (where === 'space') {
    const other = mineOtherDuplicateSpace(spaces, spaceId);

    return other === null ? String(spaceId) : String(other.id);
  }

  return spaces.some((space) => space.id === spaceId) ? String(spaceId) : MINE_SECTION_DUPLICATE_NEW;
}

function startingDetails(): Record<MineSectionDuplicateDetailKey, boolean> {
  const out = {} as Record<MineSectionDuplicateDetailKey, boolean>;

  for (const detail of MINE_SECTION_DUPLICATE_DETAILS) out[detail.key] = detail.on;

  return out;
}

export function MineSectionDuplicate(props: MineSectionDuplicateProps): React.ReactElement {
  const tokens = useTokens();
  const [name, setName] = useState(() => duplicateOf(props.labels.of, props.sectionName));
  const [target, setTarget] = useState(() => openingTarget(props.where, props.spaces, props.spaceId));
  const [newSpaceName, setNewSpaceName] = useState(() => props.sectionName);
  const [copyTasks, setCopyTasks] = useState(true);
  const [details, setDetails] = useState(startingDetails);
  const [shiftTo, setShiftTo] = useState('');

  const toNew = target === MINE_SECTION_DUPLICATE_NEW;
  // `refreshDuplicate()`'s own two conditions, unchanged: the cross-board
  // warning is false on the board being read AND on a board this copy is
  // about to make, and the second of those has a sentence of its own.
  const acrossBoards = !toNew && target !== String(props.spaceId);

  const styles = StyleSheet.create({
    dialog: {
      width: 544,
      maxWidth: '100%',
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingVertical: 14,
      paddingHorizontal: 18,
      borderStyle: 'solid',
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 16,
      fontWeight: '700',
      lineHeight: 24,
      color: tokens.ink,
    },
    close: {
      padding: 3,
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 21,
      color: tokens.muted,
    },
    body: {
      paddingVertical: 16,
      paddingHorizontal: 18,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens.muted,
      marginBottom: 4,
    },
    field: {
      width: '100%',
      paddingVertical: 6,
      paddingHorizontal: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 6,
      backgroundColor: tokens.surface,
      fontFamily: tokens['font-sans'],
      fontSize: 13.5,
      color: tokens.ink,
    },
    gap: {
      marginBottom: 14,
    },
    tight: {
      marginBottom: 4,
    },
    details: {
      paddingVertical: 11,
      paddingHorizontal: 13,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 8,
    },
    all: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    allLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.5,
      fontWeight: '700',
      lineHeight: 20,
      color: tokens.ink,
    },
    // Two columns, and one on a narrow dialog — `app.css:8055-8065`. Tier A
    // has no media query, so the rows wrap instead and a narrow box lands on
    // one column by itself.
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      marginTop: 10,
      paddingLeft: 22,
    },
    gridOff: {
      opacity: 0.45,
    },
    detail: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      width: '50%',
      minWidth: 150,
      paddingVertical: 3,
      minHeight: 24,
    },
    detailGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 19,
      width: 14,
      textAlign: 'center',
      color: tokens.faint,
    },
    detailLabel: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.5,
      lineHeight: 20,
      color: tokens.ink,
    },
    box: {
      width: 16,
      height: 16,
      flexShrink: 0,
      borderWidth: 1,
      borderStyle: 'solid',
      borderRadius: 4,
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxOn: {
      borderColor: tokens.accent,
      backgroundColor: tokens.accent,
    },
    boxOff: {
      borderColor: tokens['line-strong'],
      backgroundColor: 'transparent',
    },
    boxTick: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      lineHeight: 14,
      color: tokens['on-accent'],
    },
    legend: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens.muted,
      marginTop: 14,
      marginBottom: 6,
    },
    shift: {
      marginTop: 14,
    },
    shiftOff: {
      opacity: 0.45,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 17,
      color: tokens.muted,
    },
    note: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      marginTop: 11,
    },
    noteGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 17,
      marginTop: 2,
      color: tokens.faint,
    },
    noteText: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 17,
      color: tokens.muted,
    },
    foot: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
      paddingVertical: 13,
      paddingHorizontal: 18,
      borderStyle: 'solid',
      borderTopWidth: 1,
      borderTopColor: tokens.line,
    },
    button: {
      paddingVertical: 6,
      paddingHorizontal: 13,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    buttonPrimary: {
      borderColor: tokens.accent,
      backgroundColor: tokens.accent,
    },
    buttonInert: {
      opacity: 0.55,
    },
    buttonText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens.ink,
    },
    buttonTextPrimary: {
      color: tokens['on-accent'],
    },
  });

  const options = props.spaces
    .map((space) => ({ value: String(space.id), label: space.name }))
    .concat([{ value: MINE_SECTION_DUPLICATE_NEW, label: props.labels.newSpace }]);

  function answers(): MineSectionDuplicateAnswers {
    return {
      name: name.trim(),
      target,
      newSpaceName: newSpaceName.trim(),
      copyTasks,
      details,
      // ⚠️ `''` WHENEVER THE TASKS ARE NOT COMING — `duplicatePayload()`'s own
      // `shift && !shift.disabled ? shift.value : ''`. There is nothing to
      // re-date, and a day left in the box would otherwise ride along.
      shiftTo: copyTasks ? shiftTo : '',
    };
  }

  function submit(): void {
    const answered = answers();

    // `list-sections.js:1901-1904` — a section cannot be made without a name,
    // and the press simply does nothing rather than posting an empty one.
    if (answered.name === '') return;

    // `:1908-1918` — the endpoint reads an empty name as "no new space" and
    // would copy onto THIS one instead, which is not what was asked.
    if (answered.target === MINE_SECTION_DUPLICATE_NEW && answered.newSpaceName === '') return;

    props.onSubmit(answered);
  }

  const submitting = props.submitting === true;
  const child = (id: string): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-${id}`;

  return (
    <View style={styles.dialog} testID={props.testID}>
      <View style={styles.head}>
        <Text style={styles.title}>{props.labels.title}</Text>
        <Pressable style={styles.close} accessibilityLabel={props.labels.close} onPress={props.onCancel} testID={child('close')}>
          <Text style={styles.closeGlyph}>{props.icon(GLYPH.close)}</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        <Text style={styles.label}>{props.labels.to}</Text>
        <View style={styles.gap}>
          <MineInlinePicker
            value={target}
            options={options}
            accessibilityLabel={props.labels.to}
            onChange={setTarget}
            icon={props.icon}
            testID={child('space')}
          />
        </View>

        {toNew && (
          <View style={styles.gap}>
            <Text style={styles.label}>{props.labels.newSpaceName}</Text>
            <TextInput
              style={[styles.field, styles.tight]}
              accessibilityLabel={props.labels.newSpaceName}
              defaultValue={newSpaceName}
              onChangeText={setNewSpaceName}
              maxLength={160}
              autoComplete="off"
              autoFocus={props.where === 'new'}
              testID={child('new-name')}
            />
            <Text style={styles.hint}>{props.labels.newSpaceHint}</Text>
          </View>
        )}

        <Text style={styles.label}>{props.labels.name}</Text>
        <TextInput
          style={[styles.field, styles.gap]}
          accessibilityLabel={props.labels.name}
          defaultValue={name}
          onChangeText={setName}
          maxLength={120}
          autoComplete="off"
          autoFocus={props.where !== 'new'}
          onSubmitEditing={submit}
          testID={child('name')}
        />

        <Text style={styles.legend}>{props.labels.details}</Text>

        <View style={styles.details}>
          <Pressable
            style={styles.all}
            role="checkbox"
            accessibilityLabel={props.labels.tasks}
            accessibilityState={{ checked: copyTasks }}
            onPress={() => setCopyTasks((was) => !was)}
            testID={child('tasks')}
          >
            <View style={[styles.box, copyTasks ? styles.boxOn : styles.boxOff]}>
              {copyTasks && <Text style={styles.boxTick}>{props.icon(GLYPH.tick)}</Text>}
            </View>
            <Text style={styles.allLabel}>{props.labels.tasks}</Text>
          </Pressable>

          <View style={[styles.grid, !copyTasks && styles.gridOff]} testID={child('grid')}>
            {MINE_SECTION_DUPLICATE_DETAILS.map((detail) => {
              const on = details[detail.key];

              return (
                <Pressable
                  key={detail.key}
                  style={styles.detail}
                  role="checkbox"
                  accessibilityLabel={props.labels.detail[detail.key]}
                  accessibilityState={{ checked: on }}
                  disabled={!copyTasks}
                  onPress={() => setDetails((was) => ({ ...was, [detail.key]: !was[detail.key] }))}
                  testID={child(`detail-${detail.key}`)}
                >
                  <View style={[styles.box, on ? styles.boxOn : styles.boxOff]}>
                    {on && <Text style={styles.boxTick}>{props.icon(GLYPH.tick)}</Text>}
                  </View>
                  <Text style={styles.detailGlyph}>{props.icon(detail.glyph)}</Text>
                  <Text style={styles.detailLabel} numberOfLines={1}>
                    {props.labels.detail[detail.key]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Text style={styles.legend}>{props.labels.dates}</Text>

        <View style={[styles.shift, !copyTasks && styles.shiftOff]} testID={child('shift')}>
          <Text style={styles.label}>{props.labels.shiftTo}</Text>
          {props.renderDateInput === undefined ? (
            <TextInput
              style={[styles.field, styles.tight]}
              accessibilityLabel={props.labels.shiftTo}
              defaultValue=""
              onChangeText={setShiftTo}
              autoComplete="off"
              testID={child('shift-field')}
            />
          ) : (
            props.renderDateInput({
              defaultValue: '',
              onChange: setShiftTo,
              disabled: !copyTasks,
              label: props.labels.shiftTo,
            })
          )}
          <Text style={styles.hint}>{props.labels.shiftHint}</Text>
        </View>

        {acrossBoards && (
          <View style={styles.note} testID={child('note-across')}>
            <Text style={styles.noteGlyph}>{props.icon(GLYPH.info)}</Text>
            <Text style={styles.noteText}>{props.labels.acrossBoards}</Text>
          </View>
        )}

        {toNew && (
          <View style={styles.note} testID={child('note-new')}>
            <Text style={styles.noteGlyph}>{props.icon(GLYPH.info)}</Text>
            <Text style={styles.noteText}>{props.labels.intoNewSpace}</Text>
          </View>
        )}

        <View style={styles.note} testID={child('note-never')}>
          <Text style={styles.noteGlyph}>{props.icon(GLYPH.info)}</Text>
          <Text style={styles.noteText}>{props.labels.never}</Text>
        </View>
      </View>

      <View style={styles.foot}>
        <Pressable style={styles.button} accessibilityLabel={props.labels.cancel} onPress={props.onCancel} testID={child('cancel')}>
          <Text style={styles.buttonText}>{props.labels.cancel}</Text>
        </Pressable>
        <Pressable
          style={[styles.button, styles.buttonPrimary, submitting && styles.buttonInert]}
          accessibilityLabel={props.labels.go}
          disabled={submitting}
          onPress={submit}
          testID={child('go')}
        >
          <Text style={[styles.buttonText, styles.buttonTextPrimary]}>{props.labels.go}</Text>
        </Pressable>
      </View>
    </View>
  );
}
