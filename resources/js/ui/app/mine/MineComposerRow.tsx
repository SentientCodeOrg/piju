/**
 * The two controls that let a reader add a task where they are reading — the
 * Tier A twins of `list.blade.php:1060-1080`'s `tr.tasks-list-add` and of the
 * draft row `task-create.js`'s `openListComposer()` (`:1559-1651`) inserts
 * above it.
 *
 * ⚠️ THE RULES ARE PORTED, THE DOM TECHNIQUE IS NOT. Vanilla CLONES a sibling
 * row (`draftRow()` → `listRowFor()`) and disables every control on the clone,
 * because hand-building a five-column row in JavaScript "would be a second copy
 * of the Blade partial, drifting from it the first time a column is added".
 * React has no such problem for the NAME cell and no such licence for the rest:
 * `MineListRow.tsx` is another batch's file and cannot be asked to draw a task
 * that has no id, so this draws the name cell for real and stands one INERT
 * placeholder in each remaining column. What the reader loses against Blade is
 * the sight of the disabled `Unassigned`/`Medium` controls a clone carried;
 * what they keep is every column width, so the draft sits IN the grid instead
 * of straddling it. Disclosed rather than smoothed over.
 *
 * ⚠️ THE COMPOSER STAYS OPEN AFTER ENTER, AND THAT IS THE CALLER'S DOING.
 * `openListComposer()`'s own last act on a success is `button.click()` — "a
 * list is usually filled in one go, so the next draft opens straight away".
 * Here that is the host's: it re-seeds `value` with `''` and bumps
 * `focusToken`, which remounts the box empty and puts the caret back in it.
 * This component never decides to stay or to go; it reports and is told.
 *
 * ⚠️ ESCAPE IS BOUND ON THE FIELD'S OWN NODE, NOT THROUGH `@piju/ui`.
 * `TextInputProps` (`packages/ui/primitives.tsx:726-919`) exposes
 * `onChangeText`, `onSubmitEditing`, `onFocus`, `onBlur`, `onPaste` and
 * nothing that observes a single keystroke — `MineSectionHead.tsx`'s own
 * docblock calls that a disclosed gap for its rename field and stops there.
 * It is NOT a gap this control may disclose: Escape is the only way out of a
 * composer with something typed in it, because a blur with text in the box
 * deliberately closes NOTHING (`:1622-1626`'s own `isSubmittable` guard) — so
 * without it a reader who opened one by accident and typed is left with a
 * draft row and no way to dismiss it but emptying the box.
 * `SectionNote.tsx:143-176` already binds `keydown` on a Tier A field's own
 * node for exactly this key, behind `node.addEventListener?.(…)` and a
 * locally-declared handle type — a native `TextInput` instance has neither
 * member and the optional call is a no-op there. Same technique, same reason,
 * named here rather than left to be found.
 *
 * ⚠️ NO `box-shadow` ON THE FIELD AND NO INSET BAR ON THE ROW.
 * `packages/ui/style.ts` refuses `boxShadow` outright, and `app.css:11825`'s
 * `inset 2px 0 0 var(--accent)` is a shadow too — drawn here as a 2px
 * absolutely-positioned `View` down the row's left edge instead, which paints
 * the same stripe and, unlike a `borderLeftWidth`, moves no cell by two
 * pixels.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '../../tokens';
import { type MineColumn, mineColumnWeight } from '@piju/ui/components/app/mine/MineColumnHead';

/**
 * The field's own node, described by the three members this file touches —
 * never a DOM type, which `TierAStaysPortableTest` refuses outright. A native
 * `TextInput` instance carries `focus()` and neither listener member, so every
 * call below is optional.
 */
type ComposerField = {
  focus?: () => void;
  addEventListener?: (type: string, handler: (event: ComposerKey) => void) => void;
  removeEventListener?: (type: string, handler: (event: ComposerKey) => void) => void;
};

/** The two members the Escape listener reads. Declared rather than imported, for the reason above. */
type ComposerKey = { key?: string; preventDefault?: () => void };

export interface MineAddTaskRowProps {
  /**
   * `app.add_task` — "Add task", `list.blade.php:1076`'s own word.
   *
   * ⚠️ IT IS THE ROOT KEY, NOT A `js` ONE. `app.js.add_task` exists in none of
   * the three locales (checked 2026-09-10); `app.js.section_add_task` — the
   * HEADING `+`'s tooltip — does. A host that reaches for the `js` group here
   * draws the word `add_task` on screen and every suite stays green.
   */
  label: string;
  icon: (glyph: string) => React.ReactNode;
  onPress: () => void;
  /**
   * The composer is open in this group — `openListComposer()`'s own
   * `button.hidden = true` (`:1651`). The row's box and its top rule stay
   * (Blade keeps the `<tr>` and hides only the button inside it); the button
   * is not drawn, so a second press cannot reach it while the draft above is
   * where the reader's attention is.
   */
  hidden?: boolean;
  testID?: string;
}

export interface MineComposerRowProps {
  /** `js.new_task` — the field's placeholder, `draftRow()`'s own `t('new_task')` (`:1430`). */
  placeholder: string;
  /** `app.tasks` — the title box's `aria-label`, the same column word `MineRowVocabulary.tasksField` carries for a real row (`list-row.blade.php:297`). */
  accessibilityLabel: string;
  /**
   * The columns PAST the name column — `MineListView`'s own `columns.slice(1)`.
   * Each draws one inert placeholder at its own `flexGrow`, so the draft holds
   * the grid open; a `hidden` column is skipped exactly as `MineListCells`
   * skips it.
   */
  columns: MineColumn[];
  /**
   * What the box holds. Read at MOUNT and at every `focusToken` bump, never in
   * between — the field is uncontrolled (`@piju/ui`'s own rule: "read the
   * field through `onChangeText`, set its initial text with `defaultValue`,
   * and never reach for `value`").
   *
   * ⚠️ IT IS ALSO WHAT SURVIVES THE WINDOW. `/mine`'s list unmounts what it
   * has scrolled past, this row included, and an uncontrolled box would come
   * back empty. The host mirrors every keystroke through `onChangeText` and
   * hands it back here, so a remount re-seeds what was typed.
   */
  value?: string;
  /**
   * The create is in the air — `openListComposer()`'s own `input.disabled =
   * true` before `createTask()` and `input.disabled = false` in its `.catch`.
   *
   * ⚠️ `editable={false}`, NOT A `disabled` PROP — `TextInputProps.editable`'s
   * own docblock: react-native-web maps it to `readOnly`, which keeps the box
   * focusable, selectable and in the tab order, where a real `disabled` drops
   * it out entirely. The reader's caret stays where it was for the round trip.
   */
  busy?: boolean;
  /**
   * Bumped by the host to put the caret back in a composer that is ALREADY
   * open — `openListComposer()`'s own first branch (`:1562-1566`): "a second
   * press with a composer already open focuses the existing one rather than
   * opening a second". A number rather than a ref, because the caller wiring
   * this holds no handle to the field and this file may hand none upward.
   *
   * ⚠️ IT IS THE FIELD'S REMOUNT KEY AS WELL, WHICH IS WHY ONE NUMBER ANSWERS
   * BOTH JOBS. An uncontrolled box does not follow `defaultValue`, so the
   * empty `value` the host sets after a commit would never reach the screen
   * without a remount — and `autoFocus` on the fresh box is the same act as
   * re-focusing the old one. A bump that does NOT change `value` (a second
   * press on an open composer) remounts with what was already typed, so
   * nothing is lost.
   */
  focusToken?: number;
  /** Every keystroke — the host's mirror. Never the commit. */
  onChangeText?: (next: string) => void;
  /**
   * Enter, with something worth sending in the box. Carries the TRIMMED title,
   * so the caller never has to have kept it (`createTask()` trims at `:1341`
   * and `openListComposer` trims again at `:1594`).
   */
  onSubmit: (title: string) => void;
  /**
   * Escape, or a blur with nothing submittable in the box — `close()` in both
   * of `openListComposer`'s own handlers. An empty or whitespace-only title on
   * Enter lands here too, never on `onSubmit`: `isSubmittable()` false means
   * the composer CLOSES rather than posting.
   */
  onClose: () => void;
  /**
   * The clipboard landed in the box. The same seam shape
   * `MineRowEditing.onTitlePaste` already established for a row's own name —
   * the host holds the element and the link module, this file holds neither.
   */
  onPaste?: (event: ClipboardEvent) => void;
  /**
   * `js.add_task` — the muted "↵ Add task" reminder at the end of the name
   * column. The field already commits on Enter; this only says so. Absent
   * draws no reminder (a host that has not yet wired the word).
   */
  confirmLabel?: string;
  /** `mineColumnWeight()`'s own `scale` — see that function's docblock. Absent is `1`, the identity. Must agree with `MineListRow`'s own, or the draft's placeholder cells drift from a real row's. */
  textScale?: number;
  testID?: string;
}

const GLYPH = {
  plus: 'fas fa-plus',
};

/**
 * Whether a typed title is worth sending — `task-create.js:215-217`'s own
 * `isSubmittable()`, character for character. Exported because the host has to
 * ask the same question about the title it is holding, and two copies of one
 * rule is how they come to disagree.
 */
export function isMineComposerSubmittable(title: string): boolean {
  return typeof title === 'string' && title.trim() !== '';
}

/** `list.blade.php:1069-1078`'s `tr.tasks-list-add` — the foot of one section. */
export function MineAddTaskRow(props: MineAddTaskRowProps): React.ReactElement {
  const tokens = useTokens();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const lit = hovered || focused;

  const styles = StyleSheet.create({
    // `.tasks-list-add > td` (`app.css:14468-14472`) — `.35rem .5rem` and a
    // hairline over it. `app.css:7309-7310` takes the BOTTOM rule off this row
    // on purpose ("it is the foot of the section and has the section's own gap
    // under it"), which is why there is none here.
    row: {
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      paddingVertical: 5.6,
      paddingHorizontal: 8,
    },
    // `.tasks-add-task` (`app.css:750-772`) under `.tasks-list-add`'s own
    // override (`:14474-14479`): left-aligned rather than centred, dashed, and
    // the border TRANSPARENT at rest — the words alone until the pointer or
    // the keyboard arrives.
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-start',
      gap: 6.4,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: 'transparent',
      borderRadius: 9,
      paddingVertical: 7.2,
      paddingHorizontal: 8,
    },
    // `:14481-14484` — the hover and focus pair, one rule for both in Blade.
    buttonLit: {
      borderColor: tokens['line-strong'],
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.32,
      lineHeight: 18.48,
      fontWeight: 700,
      letterSpacing: 0.25,
      color: tokens.faint,
    },
    labelLit: {
      color: tokens['accent-deep'],
    },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      {props.hidden !== true && (
        <Pressable
          role="button"
          accessibilityLabel={props.label}
          onPress={props.onPress}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.button, lit && styles.buttonLit]}
          // ⚠️ `mineAddTask` — ADDED ROUND 3. offline-view.js's `task.create`
          // entry needs a real hook for the control that OPENS a composer;
          // this button carried none. `MineBoardColumn.tsx`'s own foot
          // button wears the same key, so one selector,
          // `[data-mine-add-task]`, covers the identical act on the list
          // and the board.
          dataSet={{ mineAddTask: '' }}
          testID={props.testID === undefined ? undefined : `${props.testID}-button`}
        >
          <Text style={[styles.label, lit && styles.labelLit]}>{props.icon(GLYPH.plus)}</Text>
          <Text style={[styles.label, lit && styles.labelLit]} numberOfLines={1}>
            {props.label}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** The draft row `openListComposer()` inserts above the add-row — `.tasks-row-draft`. */
export function MineComposerRow(props: MineComposerRowProps): React.ReactElement {
  const tokens = useTokens();
  const seeded = props.value ?? '';
  const fieldRef = useRef<ComposerField | null>(null);

  /**
   * What is in the box, for the two handlers that have to read it.
   *
   * ⚠️ A REF AND NOT STATE, AND IT IS NOT AN OPTIMISATION. The Escape listener
   * below is bound once for this row's whole life, so a `useState` value read
   * inside it would be the one from the render that bound it — empty, on every
   * composer anybody actually typed into. The box is uncontrolled either way
   * (`@piju/ui`'s own rule), so nothing here needs a render to stay true.
   */
  const typedRef = useRef(seeded);

  function remember(next: string): void {
    typedRef.current = next;
    props.onChangeText?.(next);
  }

  // The host re-seeds after a commit (`''` for the next task) and after the
  // window has remounted this row. The box follows through its own remount
  // key below; this is the copy the handlers read.
  useEffect(() => {
    typedRef.current = seeded;
  }, [seeded]);

  function commit(): void {
    const title = typedRef.current.trim();

    // ⚠️ AN UNSUBMITTABLE TITLE CLOSES RATHER THAN POSTING — `:1587-1591`.
    // "Nothing typed" and "I have changed my mind" are the same act on this
    // control, and a composer that stayed open on an empty Enter would need a
    // second key to dismiss.
    if (!isMineComposerSubmittable(title)) {
      props.onClose();

      return;
    }

    props.onSubmit(title);
  }

  /**
   * `openListComposer()`'s own two-branch keydown (`:1573-1620`), minus the
   * Enter half — that arrives as `onSubmitEditing`, which `@piju/ui` already
   * carries and which react-native-web fires on the same key.
   *
   * ⚠️ RE-BOUND ON EVERY REMOUNT, WHICH IS WHAT `focusToken` IN THE DEPENDENCY
   * LIST IS FOR. The field's node is replaced whenever that key changes, and a
   * listener still pointing at the old one would leave Escape dead on the very
   * composer the reader is typing into.
   */
  const focusToken = props.focusToken;

  useEffect(() => {
    const node = fieldRef.current;

    if (node === null) return undefined;

    function onKeyDown(event: ComposerKey): void {
      if (event.key !== 'Escape') return;

      event.preventDefault?.();
      props.onClose();
    }

    node.addEventListener?.('keydown', onKeyDown);

    return () => node.removeEventListener?.('keydown', onKeyDown);
    // `props` is a fresh object every render; this effect's job is "bind for
    // as long as this node lives", not "resync on a prop churn" —
    // `SectionNote.tsx`'s own note about the identical effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusToken]);

  const styles = StyleSheet.create({
    // `.tasks-row-draft > td` (`app.css:11825-11828`) — the accent tint. The
    // geometry is `MineListRow`'s own `styles.row`, so a draft is exactly one
    // row tall and its cells line up with the rows above it.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      paddingVertical: 8,
      minHeight: 36,
      backgroundColor: tokens['accent-tint'],
      position: 'relative',
    },
    // The `inset 2px 0 0 var(--accent)` half of that same rule — see this
    // file's own docblock on why it is a box and not a border.
    stripe: {
      position: 'absolute',
      left: 0,
      top: 0,
      bottom: 0,
      width: 2,
      backgroundColor: tokens.accent,
    },
    // `MineListRow`'s own `mainCell`, restated rather than imported: that file
    // exports neither its styles nor a cell component, and this row has to
    // resolve the SAME weight through the SAME function or the name column
    // drifts from the rows above it.
    mainCell: {
      flexGrow: mineColumnWeight('title', props.textScale ?? 1),
      flexBasis: 0,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingLeft: 1,
      paddingRight: 8,
    },
    // The three gutters a real row draws before its title — grip (17.6),
    // twisty (18) and completion box (18) — stood in for, so the draft's own
    // name starts at the same x as every name above it. Inert on purpose:
    // there is no task yet to drag, unfold or complete, and vanilla's own
    // draft has all three DISABLED (`otherControls()`).
    gripGap: {
      width: 17.6,
    },
    twistyGap: {
      width: 18,
    },
    checkGap: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 1.5,
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      opacity: 0.5,
      flexShrink: 0,
    },
    titleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    // `.tasks-inline-title` (`app.css:5818-5831`) as `.tasks-row-draft`
    // repaints it (`:11830-11833`): the row's own name box, on `--surface`,
    // with its bottom hairline turned `--accent` — NOT `.tasks-composer`,
    // which is the BARE fallback `openBareComposer()` draws when there is no
    // row on the page to clone.
    //
    // ⚠️ NO HORIZONTAL PADDING, WHICH IS `MineListRow`'s CHOICE AND NOT
    // BLADE'S. That stylesheet says `.18rem .3rem` for every inline title on
    // the page, draft included; `MineListRow.editableTitle` drops both to 0.
    // Following Blade here would start the draft's text 4.8px right of every
    // title above it — a composer that does not line up with the list it is
    // adding to. The row's deviation is pre-existing and is another batch's
    // file; this one matches the page it is drawn on, and says so.
    field: {
      flexGrow: 1,
      minWidth: 40,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      fontWeight: '600',
      color: tokens.ink,
      backgroundColor: tokens.surface,
      borderWidth: 0,
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.accent,
      paddingVertical: 2.88,
      paddingHorizontal: 0,
    },
    // One inert stand-in per remaining column — `MineListCells`' own cell box
    // (`minWidth: 0`, `paddingHorizontal: 8`) with nothing in it.
    cell: {
      minWidth: 0,
      paddingHorizontal: 8,
      justifyContent: 'center',
    },
    // Muted "↵ Add task" at the END OF THE NAME COLUMN — decorative only;
    // Enter on the field is what commits. A small keycap makes the return
    // mark read as a key rather than a thin FA arrow that vanishes on the
    // accent tint. `tokens.muted` rather than `faint`: faint is the add-row's
    // resting word, and this sits ON that tint where faint would vanish.
    confirmHint: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      flexShrink: 0,
      paddingLeft: 8,
    },
    confirmKey: {
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      borderRadius: 4,
      paddingHorizontal: 5,
      paddingVertical: 1,
      minWidth: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    confirmKeyMark: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 14,
      fontWeight: 700,
      color: tokens.muted,
    },
    confirmHintText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.32,
      lineHeight: 18.48,
      fontWeight: 600,
      color: tokens.muted,
    },
  });

  const confirmHint =
    props.confirmLabel !== undefined && props.confirmLabel !== '' ? (
      <View
        style={styles.confirmHint}
        aria-hidden
        testID={props.testID === undefined ? undefined : `${props.testID}-confirm`}
      >
        <View style={styles.confirmKey}>
          <Text style={styles.confirmKeyMark}>{'↵'}</Text>
        </View>
        <Text style={styles.confirmHintText} numberOfLines={1}>
          {props.confirmLabel}
        </Text>
      </View>
    ) : null;

  return (
    // ⚠️ `mineComposer` — ADDED ROUND 3. The field a reader clicks BACK
    // into after looking elsewhere needs a real hook too — see this file's
    // own `task.create` entry in commands.ts for why the field and not only
    // the opener. `MineBoardComposer.tsx` wears the same key when it draws
    // a TASK draft (never when it draws a new section's), so one selector,
    // `[data-mine-composer]`, covers both screens' composer fields.
    <View style={styles.row} testID={props.testID} dataSet={{ mineComposer: '' }}>
      <View style={styles.stripe} aria-hidden />

      <View style={styles.mainCell}>
        <View style={styles.gripGap} aria-hidden />
        <View style={styles.checkGap} aria-hidden />
        <View style={styles.twistyGap} aria-hidden />

        <View style={styles.titleLine}>
          <TextInput
            key={`composer:${focusToken ?? 0}`}
            ref={(node) => {
              // `HTMLElement` (what `TextInput` forwards) is a name this tier
              // may not write — `SectionNote.tsx`'s own double cast, for the
              // same reason and through the same `unknown`.
              fieldRef.current = node as unknown as ComposerField | null;
            }}
            defaultValue={seeded}
            onChangeText={remember}
            onSubmitEditing={commit}
            onBlur={() => {
              // ⚠️ A BLUR COMMITS NOTHING — `:1622-1626`. It closes an EMPTY
              // composer and leaves a filled one exactly where it is, so
              // clicking onto another window never silently posts a half-typed
              // name.
              if (!isMineComposerSubmittable(typedRef.current)) props.onClose();
            }}
            onPaste={props.onPaste}
            editable={props.busy !== true}
            autoFocus
            maxLength={255}
            placeholder={props.placeholder}
            placeholderTextColor={tokens.faint}
            accessibilityLabel={props.accessibilityLabel}
            style={styles.field}
            testID={props.testID === undefined ? undefined : `${props.testID}-field`}
          />
          {confirmHint}
        </View>
      </View>

      {props.columns.map((column) =>
        column.hidden ? null : (
          <View
            key={column.key}
            style={[styles.cell, { flexGrow: mineColumnWeight(column.key, props.textScale ?? 1), flexBasis: 0 }]}
            aria-hidden
            testID={props.testID === undefined ? undefined : `${props.testID}-cell-${column.key}`}
          />
        )
      )}
    </View>
  );
}
