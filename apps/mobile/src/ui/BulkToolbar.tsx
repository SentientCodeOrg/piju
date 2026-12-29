/**
 * The phone's own bulk-selection toolbar — Mail/Reminders/Asana's pattern:
 * one row of icon buttons under the list, replacing the tab bar while
 * selecting. Owner feedback (this round): the hosted web `MineBulkBar` reads
 * as a desktop toolbar at phone width (wraps to four rows, a stray ✕ row) —
 * this is that surface's phone-native replacement. `MineBulkBar` itself is
 * untouched; the web still hosts it.
 *
 * ⚠️ SIX BUTTONS, NEVER MORE. Complete/Reopen, Priority, Assign, Move,
 * Deadline, Delete — the same acts `MineBulkBar` already offered (Deadline
 * added alongside the web's `BulkDeadline`), just drawn as a bottom toolbar
 * instead of a wrapping row of controls.
 *
 * ⚠️ `Deadline` NEEDS NO `ownsPickers`: unlike Assign/Move, a date is valid on
 * any board, mixed selection or not.
 *
 * ⚠️ EVERY BUTTON DISABLED AT ZERO, `Priority`/`Assign`/`Move` DISABLED
 * WITHOUT `ownsPickers` TOO — a picker over a mixed selection (My tasks'
 * cross-workspace rows) has no honest destination to answer with.
 *
 * ⚠️ `MoreMenu` DOES NOT FIT HERE: its own trigger is always a bare `⋯`
 * glyph with no room for a button's own icon+label — see its own docblock.
 * Each of these three opens the same JS `ContextMenu` `MoreMenu`'s own
 * Android branch does, anchored at the PRESS ITSELF (`pointOf(event) ??
 * CORNER` — the touch point, not a measured ref: `measureInWindow`'s own
 * callback never lands inside a `fireEvent.click` in this harness, and the
 * press point is what a held row already anchors at). Near the bottom of
 * the screen `ContextMenu`'s own flip logic already opens it upward
 * (`ContextMenu.tsx`'s `top`/`under` — the same reason a header menu near
 * the FOOT of a short screen already opens upward there too), so no
 * separate "open above" concept is needed here.
 */

import React, { useState } from 'react';
import { Pressable, Text, type GestureResponderEvent } from 'react-native';

import { Chrome } from './surface';
import { Glyph, ICON, type IconName } from './icons';
import { CORNER, ContextMenu, pointOf, type Anchor, type MenuGroup } from './sheets/ContextMenu';
import { colour, space, text, themed } from './theme';

export interface BulkChoice { value: string; label: string }

export interface BulkToolbarLabels {
  complete: string;
  reopen: string;
  priority: string;
  assignee: string;
  move: string;
  deadline: string;
  noDeadline: string;
  delete: string;
  cancel: string;
}

export interface BulkToolbarProps {
  count: number;
  /** Every ticked row already done — the Complete button becomes Reopen. */
  allDone: boolean;
  /** My tasks: false over a mixed/cross-workspace selection — no honest destination. */
  ownsPickers: boolean;
  labels: BulkToolbarLabels;
  priorityOptions: BulkChoice[];
  assigneeOptions: BulkChoice[];
  /** Sections of the owning board, then (if given) every OTHER space to move to. */
  sectionOptions: BulkChoice[];
  spaceOptions?: BulkChoice[];
  moveToSpaceLabel?: string;
  onComplete: () => void;
  onReopen: () => void;
  onPriority: (value: string) => void;
  onAssign: (value: string) => void;
  onSection: (value: string) => void;
  onMoveSpace?: (value: string) => void;
  /** Opens the phone's own date picker to set a deadline on every ticked task. */
  onDeadline: () => void;
  /** Clears the deadline on every ticked task directly — no picker needed. */
  onNoDeadline: () => void;
  onDelete: () => void;
  /** `mine-bulk` / `board-bulk` — every row's own testID is `${testIDPrefix}-<key>`. */
  testIDPrefix: string;
}

function useAnchoredMenu(): {
  at: Anchor | null;
  open: (event?: GestureResponderEvent) => void;
  close: () => void;
} {
  const [at, setAt] = useState<Anchor | null>(null);

  return {
    at,
    open: (event) => setAt(pointOf(event) ?? CORNER),
    close: () => setAt(null),
  };
}

export function ToolButton({ icon, label, disabled, onPress, testID, danger }: {
  icon: IconName;
  label: string;
  disabled: boolean;
  onPress: (event?: GestureResponderEvent) => void;
  testID: string;
  danger?: boolean;
}): React.ReactElement {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      testID={testID}
      style={styles.button}
    >
      <Glyph name={icon} size={ICON.rail} color={disabled ? colour.faint : danger === true ? colour.brickInk : colour.inkSoft} />
      <Text style={[text.small, styles.buttonLabel, disabled ? styles.buttonLabelOff : null]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function BulkToolbar({
  count, allDone, ownsPickers, labels, priorityOptions, assigneeOptions, sectionOptions, spaceOptions, moveToSpaceLabel,
  onComplete, onReopen, onPriority, onAssign, onSection, onMoveSpace, onDeadline, onNoDeadline, onDelete, testIDPrefix,
}: BulkToolbarProps): React.ReactElement {
  const priorityMenu = useAnchoredMenu();
  const assigneeMenu = useAnchoredMenu();
  const moveMenu = useAnchoredMenu();
  const deadlineMenu = useAnchoredMenu();
  const empty = count === 0;
  const pickable = !empty && ownsPickers;

  const choiceGroup = (key: string, choices: BulkChoice[], choose: (value: string) => void, close: () => void): MenuGroup => ({
    key,
    items: choices.map((one) => ({ key: `${key}-${one.value}`, label: one.label, onPress: () => { close(); choose(one.value); } })),
  });

  return (
    <Chrome style={styles.bar} isInteractive>
      <ToolButton
        icon={allDone ? 'sync' : 'tick'}
        label={allDone ? labels.reopen : labels.complete}
        disabled={empty}
        onPress={allDone ? onReopen : onComplete}
        testID={`${testIDPrefix}-complete`}
      />
      {/* Fix round, finding 6: Priority is a plain field edit, gated on count
          alone — same as Complete/Delete — never on `ownsPickers` (that gate
          is for Assign/Move, which need one workspace's own destination list). */}
      <ToolButton
        icon="priority"
        label={labels.priority}
        disabled={empty}
        onPress={priorityMenu.open}
        testID={`${testIDPrefix}-priority`}
      />
      <ToolButton
        icon="person"
        label={labels.assignee}
        disabled={!pickable}
        onPress={assigneeMenu.open}
        testID={`${testIDPrefix}-assign`}
      />
      <ToolButton
        icon="section"
        label={labels.move}
        disabled={!pickable}
        onPress={moveMenu.open}
        testID={`${testIDPrefix}-move`}
      />
      {/* No `ownsPickers` gate — a date is valid on any board, mixed selection or not. */}
      <ToolButton
        icon="when"
        label={labels.deadline}
        disabled={empty}
        onPress={deadlineMenu.open}
        testID={`${testIDPrefix}-deadline`}
      />
      <ToolButton
        icon="bin"
        label={labels.delete}
        disabled={empty}
        onPress={onDelete}
        testID={`${testIDPrefix}-delete`}
        danger
      />

      {priorityMenu.at ? (
        <ContextMenu
          at={priorityMenu.at}
          closeLabel={labels.cancel}
          onClose={priorityMenu.close}
          groups={[choiceGroup('priority', priorityOptions, onPriority, priorityMenu.close)]}
        />
      ) : null}
      {assigneeMenu.at ? (
        <ContextMenu
          at={assigneeMenu.at}
          closeLabel={labels.cancel}
          onClose={assigneeMenu.close}
          groups={[choiceGroup('assign', assigneeOptions, onAssign, assigneeMenu.close)]}
        />
      ) : null}
      {moveMenu.at ? (
        <ContextMenu
          at={moveMenu.at}
          closeLabel={labels.cancel}
          onClose={moveMenu.close}
          groups={[
            choiceGroup('section', sectionOptions, onSection, moveMenu.close),
            ...(spaceOptions && spaceOptions.length > 0 && onMoveSpace ? [{
              key: 'space',
              title: moveToSpaceLabel,
              items: spaceOptions.map((one) => ({
                key: `space-${one.value}`, label: one.label,
                onPress: () => { moveMenu.close(); onMoveSpace(one.value); },
              })),
            }] : []),
          ]}
        />
      ) : null}
      {deadlineMenu.at ? (
        <ContextMenu
          at={deadlineMenu.at}
          closeLabel={labels.cancel}
          onClose={deadlineMenu.close}
          groups={[{
            key: 'deadline',
            items: [
              { key: 'deadline-set', label: labels.deadline, onPress: () => { deadlineMenu.close(); onDeadline(); } },
              { key: 'deadline-clear', label: labels.noDeadline, onPress: () => { deadlineMenu.close(); onNoDeadline(); } },
            ],
          }]}
        />
      ) : null}
    </Chrome>
  );
}

const styles = themed(() => ({
  bar: {
    flexDirection: 'row', alignItems: 'stretch', justifyContent: 'space-around',
    paddingVertical: space.sm,
  },
  button: { flex: 1, alignItems: 'center', gap: 2, minHeight: 44, justifyContent: 'center' },
  buttonLabel: { color: colour.inkSoft },
  buttonLabelOff: { color: colour.faint },
}));
