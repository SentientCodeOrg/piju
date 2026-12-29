/**
 * The bar that acts on every ticked row in `/mine`'s list — the Tier A twin
 * of `resources/views/app/partials/bulk-bar.blade.php`, work-surfaces page 11
 * stage 2. `resources/js/web/app/mine/useMineSelection.ts` (Tier B) owns the
 * selection itself, the write and the redraw; this file only draws what that
 * hook decides — every prop below is already a finished, translated value,
 * the same "Tier A draws, Tier B decides" split `MineListRow.tsx`'s own
 * `MineRowEditing` keeps.
 *
 * ⚠️ IT FOLLOWS THE MODE, NOT THE COUNT — bulk-bar.blade.php's own top
 * docblock, unchanged here: a caller renders this component once selection
 * mode is on, with nothing picked yet, so "Select all" is reachable on
 * screen the instant the mode starts rather than only after the first tick.
 * This component does not read "the mode" itself — it has no such concept —
 * a parent conditionally renders it (`{selecting && <MineBulkBar ... />}`),
 * which is the ordinary React shape for "shown or not" and needs no `hidden`
 * prop of its own.
 *
 * ⚠️ NOT PINNED TO THE VIEWPORT — a disclosed gap, not an oversight.
 * `bulk-bar.blade.php`'s own docblock fixes it to the foot of the screen so
 * acting on a selection never moves the rows the reader is looking at.
 * `packages/ui/style.ts` refuses `position: 'fixed'` AND `position: 'sticky'`
 * outright (`REFUSED_VALUES.position` — React Native has `relative` and
 * `absolute` only), on every node, Tier A or not — so no composition of
 * `@piju/ui` primitives can pin anything to the viewport. This component
 * therefore renders as an ordinary flex row; whoever mounts it needs a Tier B
 * wrapper with REAL CSS (a plain `<div style={{position: 'fixed', bottom: 0,
 * ...}}>`, outside `@piju/ui`'s style system entirely) the same way
 * `ListHost.tsx`'s own `MineDateBox` reaches for a raw `<input>` and real
 * `React.CSSProperties` where Tier A has no portable equivalent. See this
 * batch's own report for what is NOT done here.
 *
 * ⚠️ THREE PICKERS, NONE OF THEM A REAL `<select>` — `MineInlinePicker`
 * (another batch's file, read-only here), the same rebuild the row's own
 * priority/assignee/section cells already use. It carries no `disabled` prop
 * at all, so a picker this bar must SHUT (nothing picked, or a selection
 * spanning more than one board) is not drawn as a real `MineInlinePicker`
 * with the interaction merely suppressed — it is swapped for a plain,
 * natively-`disabled` `Pressable` wearing the identical placeholder-plus-
 * caret shape (`BulkPicker` below), because `Pressable.disabled` genuinely
 * blocks a press where nothing on `MineInlinePickerProps` could.
 *
 * ⚠️ MATCH BLADE'S GLYPHS, NOT THEIR MEANING. `fa-circle-check` (Complete),
 * `fa-rotate-left` (Reopen — NOT `fa-rotate`, which is the row's own repeat
 * chip and a different mark), `fa-trash` (Delete), `fa-xmark` (Clear),
 * `fa-chevron-down`/`fa-chevron-up` (a closed/open picker, `MineInlinePicker`'s
 * own caret). "Select all"/"Select none" carries no icon in Blade and carries
 * none here.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type Style } from '../../../index';

import { useTokens } from '../../../tokens';
import { MineInlinePicker, type MineOption } from './MineInlinePicker';

export type { MineOption } from './MineInlinePicker';

/** A plain `{value, label}` pair — `MineOption` without the swatch colour, which nothing in this bar draws. */
export interface MineBulkOption {
  value: string;
  label: string;
}

/**
 * Every word this bar draws, already translated — `bulk-bar.blade.php`'s own
 * `__()` calls, one field each. `selectAllLabel` is already resolved between
 * "Select all"/"Select none": the hook knows whether every reachable row is
 * ticked, this component does not.
 */
export interface MineBulkBarLabels {
  /** `app.bulk_actions` — the region's own `aria-label`. */
  regionLabel: string;
  /** `app.bulk_selected` — the word after the count. */
  selectedWord: string;
  /** `app.bulk_select_all` or `app.bulk_select_none`, whichever applies right now. */
  selectAllLabel: string;
  /** `app.mark_complete`. */
  complete: string;
  /** `app.mark_incomplete`. */
  reopen: string;
  /** `app.priority` — the picker's own `aria-label`, no ellipsis. */
  priorityLabel: string;
  /** `app.priority` + "…" — `bulk-bar.blade.php:59`'s own literal ellipsis, the placeholder text shown while nothing is chosen. */
  priorityPlaceholder: string;
  /** `app.assignee`. */
  assigneeLabel: string;
  /** `app.assignee` + "…". */
  assigneePlaceholder: string;
  /** `app.sections`. */
  sectionsLabel: string;
  /** `app.sections` + "…". */
  sectionsPlaceholder: string;
  /** `app.delete`. */
  deleteLabel: string;
  /** `app.bulk_clear` — the ✕'s own `aria-label`/title. */
  clearLabel: string;
  /** `app.bulk_deadline` — read by the phone's `BulkToolbar`, not this component; the web hosts `BulkDeadline` off `t()` directly. */
  deadlineLabel?: string;
  /** `app.bulk_no_deadline` — same phone-only note as {@link deadlineLabel}. */
  noDeadlineLabel?: string;
}

export interface MineBulkBarProps {
  /** How many rows are ticked — `bulk-actions.js`'s own `picked().length`, not filtered by what is currently reachable. */
  count: number;
  /** An act is in flight — every control here (never a row's own tick) is shut while this holds, `bulk-actions.js:549-552`'s own `bar.classList.add('is-busy')`. */
  busy: boolean;
  labels: MineBulkBarLabels;
  /** `low`/`medium`/`high`/`urgent`, in that order — no "none" entry; a bulk act never clears priority. */
  priorityOptions: readonly MineBulkOption[];
  /** "Unassigned" first (`value: 'none'`), then this board's own people. */
  assigneeOptions: readonly MineBulkOption[];
  /** "Unsectioned" first (`value: 'none'`), then this board's own sections. */
  sectionOptions: readonly MineBulkOption[];
  /** Whether every ticked row belongs to this page's own board — `ownsPickers()`, ported. Assignee/section are shut when this is false, layered on top of the blanket `count === 0` shut. */
  ownsPickers: boolean;
  /** Whether "Select all" has anything to reach — `reachable().length > 0`. */
  canSelectAll: boolean;
  onToggleSelectAll: () => void;
  onComplete: () => void;
  onReopen: () => void;
  /** Fires immediately on a pick — `bulk-bar.blade.php`'s selects apply `on change`, no separate confirm step. */
  onPriority: (value: string) => void;
  onAssign: (value: string) => void;
  onSection: (value: string) => void;
  /** The confirmation is Tier B's — see `useMineSelection.ts`'s own `deleteSelected`. This fires once the reader has already agreed. */
  onDelete: () => void;
  /**
   * The deadline control, drawn after the section picker. A slot rather than
   * a picker of this file's own: a date needs a real `<input type="date">`,
   * which Tier A cannot draw — the web host supplies `BulkDeadline`.
   */
  deadlineSlot?: React.ReactNode;
  /** Leaves selection mode entirely, not only the ticks — `bulk-bar.blade.php`'s own `data-bulk-clear`. */
  onClear: () => void;
  /** A glyph, from Tier B — the same injection every other Tier A component in this feature takes. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

/**
 * One of the three option-driven acts — `MineInlinePicker` when it may be
 * pressed, a plain disabled look-alike when it may not. See this file's own
 * top docblock on why the swap, rather than a `disabled` prop neither
 * `MineInlinePicker` nor its own trigger carries.
 */
function BulkPicker(props: {
  options: readonly MineBulkOption[];
  accessibilityLabel: string;
  placeholder: string;
  disabled: boolean;
  onChange: (next: string) => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const styles = pickerStyles(tokens);

  if (props.disabled) {
    return (
      <Pressable
        disabled
        role="combobox"
        accessibilityLabel={props.accessibilityLabel}
        style={styles.control}
        testID={props.testID}
      >
        <Text style={styles.placeholder}>{props.placeholder}</Text>
        <Text style={styles.disclosure}>{props.icon('fas fa-chevron-down')}</Text>
      </Pressable>
    );
  }

  return (
    <MineInlinePicker
      // ⚠️ NEVER A REAL VALUE — bulk-bar.blade.php's own selects always show
      // their own label, never "the" priority/assignee/section of a
      // selection spanning many rows; `''` matches none of `options`'
      // 'low'/'medium'/…/'none'/a numeric id, so the placeholder always
      // shows and every pick always fires `onChange` — see
      // `MineInlinePicker`'s own title-only guard, which a same-value pick
      // can never trip here.
      value=""
      options={props.options as MineOption[]}
      accessibilityLabel={props.accessibilityLabel}
      placeholder={props.placeholder}
      onChange={props.onChange}
      // Both hosts pin the bar to the window's foot, so a list opening down falls off-screen.
      placement="top"
      icon={props.icon}
      testID={props.testID}
    />
  );
}

type BulkBtnKey = 'selectAll' | 'complete' | 'reopen' | 'delete' | 'clear' | `act-${string}`;

/** One act of a bar that brings its own — {@link MineBulkBarActsProps}. `danger` takes the delete button's hover. */
export interface MineBulkAct {
  key: string;
  label: string;
  glyph: string;
  disabled?: boolean;
  danger?: boolean;
  onPress?: () => void;
  /** Given, the act is a `BulkPicker` over these and a pick calls `onChoose` — the web's notes Move. */
  options?: readonly MineBulkOption[];
  onChoose?: (value: string) => void;
}

/** A bar whose acts are its own in place of the task ones — the desktop's notes list; count, select all and ✕ as ever. */
export type MineBulkBarActsProps = Omit<MineBulkBarProps, 'priorityOptions' | 'assigneeOptions' | 'sectionOptions' | 'ownsPickers'
  | 'onComplete' | 'onReopen' | 'onPriority' | 'onAssign' | 'onSection' | 'onDelete' | 'deadlineSlot'> & { acts: readonly MineBulkAct[] };

export function MineBulkBar(props: MineBulkBarProps | MineBulkBarActsProps): React.ReactElement {
  const tokens = useTokens();
  const styles = barStyles(tokens);
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const actsDisabled = props.busy || props.count === 0;
  const pickersDisabled = actsDisabled || !('ownsPickers' in props && props.ownsPickers);
  const selectAllDisabled = props.busy || !props.canSelectAll;

  // `.tasks-bulk-btn:hover:not(:disabled)` (app.css:12508) and its two
  // siblings below — one flag naming which button, since only one is ever
  // hovered, and a Tier A `Text`'s `color` needs restating on the icon/label
  // children the same way every other button in this batch does.
  const [hoveredBtn, setHoveredBtn] = useState<BulkBtnKey | null>(null);
  const unhover = (key: BulkBtnKey) => setHoveredBtn((was) => (was === key ? null : was));

  return (
    <View role="region" accessibilityLabel={props.labels.regionLabel} style={styles.bar} testID={props.testID}>
      <Text style={styles.count} aria-live="polite" testID={part('count')}>
        <Text style={styles.countNumber}>{String(props.count)}</Text> {props.labels.selectedWord}
      </Text>

      {/* `bulk-bar.blade.php`'s own placement — IN the bar, ahead of the
          acts, because there is no column heading left to hang a header
          checkbox off once selection is a mode rather than a per-row
          affordance. */}
      <Pressable
        disabled={selectAllDisabled}
        accessibilityLabel={props.labels.selectAllLabel}
        onPress={props.onToggleSelectAll}
        onHoverIn={() => setHoveredBtn('selectAll')}
        onHoverOut={() => unhover('selectAll')}
        style={[styles.btn, styles.btnQuiet, !selectAllDisabled && hoveredBtn === 'selectAll' && styles.btnHover]}
        testID={part('select-all')}
      >
        <Text style={[styles.btnLabel, !selectAllDisabled && hoveredBtn === 'selectAll' && styles.btnLabelHover]}>{props.labels.selectAllLabel}</Text>
      </Pressable>

      <View style={styles.acts}>
        {'acts' in props ? props.acts.map((act) => {
          const off = actsDisabled || act.disabled === true;
          const on = !off && hoveredBtn === `act-${act.key}`;

          if (act.options !== undefined) {
            return (
              <BulkPicker key={act.key} options={act.options} accessibilityLabel={act.label} placeholder={`${act.label}…`}
                disabled={off} onChange={(value) => act.onChoose?.(value)} icon={props.icon} testID={part(act.key)} />
            );
          }

          return (
            <Pressable
              key={act.key}
              disabled={off}
              accessibilityLabel={act.label}
              title={act.label}
              onPress={act.onPress}
              onHoverIn={() => setHoveredBtn(`act-${act.key}`)}
              onHoverOut={() => unhover(`act-${act.key}`)}
              style={[styles.btn, on && (act.danger ? styles.btnDangerHover : styles.btnHover)]}
              testID={part(act.key)}
            >
              <Text style={[styles.btnIcon, on && (act.danger ? styles.btnDangerIconHover : styles.btnIconHover)]}>{props.icon(act.glyph)}</Text>
              <Text style={[styles.btnLabel, on && (act.danger ? styles.btnDangerLabelHover : styles.btnLabelHover)]}>{act.label}</Text>
            </Pressable>
          );
        }) : (
          <>
          <Pressable
            disabled={actsDisabled}
            accessibilityLabel={props.labels.complete}
            title={props.labels.complete}
            onPress={props.onComplete}
            onHoverIn={() => setHoveredBtn('complete')}
            onHoverOut={() => unhover('complete')}
            style={[styles.btn, !actsDisabled && hoveredBtn === 'complete' && styles.btnHover]}
            testID={part('complete')}
          >
            <Text style={[styles.btnIcon, !actsDisabled && hoveredBtn === 'complete' && styles.btnIconHover]}>{props.icon('fas fa-circle-check')}</Text>
            <Text style={[styles.btnLabel, !actsDisabled && hoveredBtn === 'complete' && styles.btnLabelHover]}>{props.labels.complete}</Text>
          </Pressable>

          <Pressable
            disabled={actsDisabled}
            accessibilityLabel={props.labels.reopen}
            title={props.labels.reopen}
            onPress={props.onReopen}
            onHoverIn={() => setHoveredBtn('reopen')}
            onHoverOut={() => unhover('reopen')}
            style={[styles.btn, !actsDisabled && hoveredBtn === 'reopen' && styles.btnHover]}
            testID={part('reopen')}
          >
            <Text style={[styles.btnIcon, !actsDisabled && hoveredBtn === 'reopen' && styles.btnIconHover]}>{props.icon('fas fa-rotate-left')}</Text>
            <Text style={[styles.btnLabel, !actsDisabled && hoveredBtn === 'reopen' && styles.btnLabelHover]}>{props.labels.reopen}</Text>
          </Pressable>

          <BulkPicker
            options={props.priorityOptions}
            accessibilityLabel={props.labels.priorityLabel}
            placeholder={props.labels.priorityPlaceholder}
            disabled={actsDisabled}
            onChange={props.onPriority}
            icon={props.icon}
            testID={part('priority')}
          />

          {/* Shut a second time, AFTER the blanket "nothing picked" shut and
              for a second reason — bulk-bar.blade.php's own comment on why the
              order used to matter for the DOM original. React reads both
              conditions in one expression (`pickersDisabled` above), so there
              is no write-order hazard left to reproduce — see this batch's
              own report. */}
          <BulkPicker
            options={props.assigneeOptions}
            accessibilityLabel={props.labels.assigneeLabel}
            placeholder={props.labels.assigneePlaceholder}
            disabled={pickersDisabled}
            onChange={props.onAssign}
            icon={props.icon}
            testID={part('assignee')}
          />

          <BulkPicker
            options={props.sectionOptions}
            accessibilityLabel={props.labels.sectionsLabel}
            placeholder={props.labels.sectionsPlaceholder}
            disabled={pickersDisabled}
            onChange={props.onSection}
            icon={props.icon}
            testID={part('section')}
          />

          {props.deadlineSlot}

          <Pressable
            disabled={actsDisabled}
            accessibilityLabel={props.labels.deleteLabel}
            title={props.labels.deleteLabel}
            onPress={props.onDelete}
            onHoverIn={() => setHoveredBtn('delete')}
            onHoverOut={() => unhover('delete')}
            style={[styles.btn, !actsDisabled && hoveredBtn === 'delete' && styles.btnDangerHover]}
            testID={part('delete')}
          >
            <Text style={[styles.btnIcon, !actsDisabled && hoveredBtn === 'delete' && styles.btnDangerIconHover]}>{props.icon('fas fa-trash')}</Text>
            <Text style={[styles.btnLabel, !actsDisabled && hoveredBtn === 'delete' && styles.btnDangerLabelHover]}>{props.labels.deleteLabel}</Text>
          </Pressable>
          </>
        )}
      </View>

      <Pressable
        disabled={props.busy}
        accessibilityLabel={props.labels.clearLabel}
        title={props.labels.clearLabel}
        onPress={props.onClear}
        onHoverIn={() => setHoveredBtn('clear')}
        onHoverOut={() => unhover('clear')}
        style={styles.close}
        testID={part('clear')}
      >
        <Text style={[styles.closeGlyph, hoveredBtn === 'clear' && styles.closeGlyphHover]}>{props.icon('fas fa-xmark')}</Text>
      </Pressable>
    </View>
  );
}

function barStyles(tokens: ReturnType<typeof useTokens>): Record<string, Style> {
  return StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.16,
      shadowRadius: 20,
    },
    count: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.muted,
    },
    countNumber: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.ink,
      fontWeight: '700',
    },
    acts: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    btn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 30,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    btnQuiet: {
      backgroundColor: 'transparent',
      borderColor: 'transparent',
    },
    // `.tasks-bulk-btn:hover:not(:disabled)` (app.css:12508) — `border-color`/
    // `color` to `--accent`; restated on the Pressable and (since a Tier A
    // `Text`'s own `color` cannot inherit it the way the DOM button's icon
    // and label do) on `btnIcon`/`btnLabel` below.
    btnHover: {
      borderColor: tokens.accent,
    },
    btnIconHover: {
      color: tokens.accent,
    },
    btnLabelHover: {
      color: tokens.accent,
    },
    // ⚠️ NO BASE `.tasks-bulk-btn--danger` RULE EXISTS — the brick look is
    // `:hover:not(:disabled)` ONLY (app.css:12520); the delete button reads as
    // every other act button until pointed at. The previous style applied it
    // unconditionally, which is not what Blade does and left nothing for a
    // hover to reveal — moved to `btnDangerHover` below.
    btnDangerHover: {
      borderColor: tokens.brick,
      backgroundColor: tokens['brick-tint'],
    },
    btnIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    btnLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.ink,
    },
    // `brick-ink`, not the literal `--brick` Blade's own hover names — this
    // pair's own text-safe variant, the same substitution `accent-deep` makes
    // for `accent` text elsewhere in this batch.
    btnDangerLabelHover: {
      color: tokens['brick-ink'],
    },
    btnDangerIconHover: {
      color: tokens['brick-ink'],
    },
    close: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 26,
      height: 26,
      borderRadius: 13,
    },
    // `.tasks-bulk-close:hover` (app.css:12545) — `color: var(--ink)`.
    closeGlyphHover: {
      color: tokens.ink,
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
  });
}

function pickerStyles(tokens: ReturnType<typeof useTokens>): Record<string, Style> {
  return StyleSheet.create({
    control: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 30,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
      opacity: 0.55,
    },
    placeholder: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.faint,
    },
    disclosure: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.faint,
    },
  });
}
