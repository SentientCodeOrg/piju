/**
 * The "New note" composer's own space picker — a trigger plus quick add's
 * OWN `BoardPanel` (`../quickAdd/panels/BoardPanel.tsx`) as the popup body,
 * so the composer draws the identical grouped list quick add's destination
 * pill opens: "My tasks" first, under no heading, then every other space
 * grouped under its workspace's.
 *
 * ⚠️ REUSE, NOT A PORT. `BoardPanel` already owns the whole list — the
 * grouping (`groupBoards`), the filter (`filterBoards`, `BOARD_FILTER_FROM`),
 * the collision hint, the scroll cap. Nothing about a row, a heading or the
 * search box is redrawn here; this file is only the missing half quick add's
 * own pill+panel chrome does not publish on its own — a closed control that
 * opens one, `NotePane.tsx`'s composer having no five-panel row to hang
 * `BoardPanel` off of the way `QuickAddBox.tsx` does.
 *
 * ⚠️ THE TRIGGER IS `MineInlinePicker`'s OWN CONTROL, NOT A NEW WIDGET —
 * copied because that file's control is the one control already used for
 * this exact spot (`NotePane.tsx`'s composer, before this round) and its
 * `wrap`/`control`/`value` styles are already the shape every reader of this
 * page has seen. What changes is only what opens under it.
 *
 * ⚠️ NO CLICK-OUTSIDE DISMISSAL, no arrow-key roving — `MineInlinePicker.tsx`'s
 * own docblock states why Tier A has neither (no `document` to listen on);
 * this control has one fewer keyboard affordance than that one still, since
 * `BoardPanel`'s rows are plain `Pressable`s a mouse or Tab reaches, not a
 * listbox this trigger drives by index. Escape and a second press both
 * close it.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { BoardPanel } from '../quickAdd/panels/BoardPanel';
import { groupBoards } from '../quickAdd/quickAddCalc';
import type { Board } from '../quickAdd/quickAddSpec';

export interface NoteBoardPickerProps {
  /** `String(value) === String(board.id)` decides the check, exactly as `BoardPanel` itself compares. */
  value: number | string | null;
  /** Every board the reader may create into — ungrouped/grouped by `groupBoards` here, once, for both the trigger's own label and the open panel. */
  boards: Board[];
  accessibilityLabel: string;
  placeholder?: string;
  /** `BoardPanel`'s own two words: the filter field's placeholder, and the no-match line. */
  labels: { pickFilter: string; boardNoMatch: string };
  icon: (glyph: string) => React.ReactNode;
  onChange: (board: Board) => void;
  disabled?: boolean;
  /** So a host can raise its own enclosing Views while the list is open (docs/handbook/frontend/popovers.md). */
  onOpenChange?: (open: boolean) => void;
  testID?: string;
}

export function NoteBoardPicker(props: NoteBoardPickerProps): React.ReactElement {
  const tokens = useTokens();
  const [open, setOpen] = React.useState(false);
  const [filter, setFilter] = React.useState('');

  const groups = React.useMemo(() => groupBoards(props.boards, null), [props.boards]);
  const chosen = props.boards.find((board) => String(board.id) === String(props.value)) ?? null;

  const id = (suffix: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${suffix}`);

  const styles = StyleSheet.create({
    wrap: {
      position: 'relative',
    },
    // An open list sits above the siblings drawn after this control — every
    // RNW View is z-index 0 (`MineInlinePicker.tsx`'s own note).
    wrapOpen: {
      zIndex: 30,
    },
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
    value: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17,
      color: tokens.ink,
    },
    placeholder: {
      color: tokens.faint,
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
      minWidth: 220,
      maxWidth: 320,
      maxHeight: 320,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingVertical: 4,
      paddingHorizontal: 6.4,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.14,
      shadowRadius: 16,
    },
  });

  const show = (next: boolean): void => {
    if (props.disabled) return;

    setOpen(next);
    props.onOpenChange?.(next);
    if (next) setFilter('');
  };

  const pick = (board: Board): void => {
    props.onChange(board);
    show(false);
  };

  return (
    <View style={[styles.wrap, open && styles.wrapOpen]} testID={props.testID}>
      <Pressable
        role="combobox"
        aria-haspopup="listbox"
        accessibilityLabel={props.accessibilityLabel}
        accessibilityState={{ expanded: open, disabled: props.disabled }}
        disabled={props.disabled}
        onPress={() => show(!open)}
        onKeyDown={(event: { key: string }) => {
          if (event.key === 'Escape' && open) show(false);
        }}
        style={[styles.control, open && styles.controlOpen, props.disabled && styles.controlDisabled]}
        testID={id('control')}
      >
        <Text style={[styles.value, chosen === null && styles.placeholder]} numberOfLines={1}>
          {chosen?.name ?? props.placeholder ?? ''}
        </Text>
        <Text style={styles.disclosure}>{props.icon(open ? 'fas fa-chevron-up' : 'fas fa-chevron-down')}</Text>
      </Pressable>

      {open && (
        <View role="listbox" accessibilityLabel={props.accessibilityLabel} style={styles.list} testID={id('list')}>
          <BoardPanel
            groups={groups}
            chosen={chosen}
            filter={filter}
            onChangeFilter={setFilter}
            onPick={pick}
            labels={props.labels}
            icon={props.icon}
            testID={id('panel')}
          />
        </View>
      )}
    </View>
  );
}
