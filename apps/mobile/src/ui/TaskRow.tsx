/**
 * One card, on every list that draws one.
 *
 * ⚠️ A HELD ROW IS AN EDGE AND A DASHED RING, NOT A WARNING. "Not saved yet" is
 * the ordinary condition of a phone, not an error state — both competitors
 * treat it as one — so it is marked where it is true and the words for it live
 * on Sync.
 *
 * ⚠️ A MILESTONE HAS NO TICK. It is a point in time rather than a thing you do,
 * which is what `tasks.type` says; drawing a checkbox on one invites a tap that
 * means nothing.
 */

import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import type { Card } from '@piju/core/view/cards';
import { MILESTONE } from '@piju/core/view/cards';
import { TaskRowContent, type RowColumnKey } from '@piju/ui/components/app/task/TaskRowContent';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { taskRowModel } from './taskRowModel';
import { SharedTokens } from './SharedTokens';
import { Swipeable } from './parts';
import { knock } from './haptics';
import { useTaskSwipe, type MoveTarget } from './rowPickers';
import { useApp } from './state';
import { useAssigneeFace } from './personPhotos';
import { pointOf, type Anchor } from './sheets/ContextMenu';
import { Glyph, ICON } from './icons';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { colour, densityFactor, activeDensity, priorityStripe, space, themed } from './theme';
import { SUBTASK_TICK_GLYPH } from '@piju/ui/components/app/task/priorityTick';

export function TaskRow({ card, onOpen, onToggle, move, onLongPress, onPressOut, trailing, bare, selecting, selected, onSelectToggle, hideSelf, dayShown, hidden }: {
  card: Card;
  /** The tick and the title only — a drawer's subtask checklist. */
  bare?: boolean;
  onOpen?: () => void;
  onToggle?: () => void;
  /**
   * O21: where the swipe's Move puts the card — omitted is its home board
   * (`TaskActions`' own Move), null is no Move (`useTaskSwipe`).
   */
  move?: MoveTarget | null;
  /** A list that is all the reader's (Home, My tasks): their own avatar on it is nothing new. */
  hideSelf?: boolean;
  /** Under a day heading the date is said already — the chip keeps the time alone. */
  dayShown?: boolean;
  /** Web `column_preferences` — `useRowColumns`'s own answer for this space. */
  hidden?: ReadonlySet<RowColumnKey>;
  /**
   * D7: the bulk bar's own mode. A row keeps drawing exactly as it always
   * has — the same swipe, the same long press — with one addition, a
   * checkbox ahead of the stripe; a press anywhere on the row toggles the
   * tick instead of opening the task, and the swipe/long-press affordances
   * that would otherwise fight a rubber-band selection are withdrawn.
   */
  selecting?: boolean;
  selected?: boolean;
  onSelectToggle?: () => void;
  /**
   * The long press, which every list wants and none of them should implement.
   * Given the press point — `undefined` for a press with none, a screen
   * reader's activation among them — so a caller that opens `TaskActions` can
   * anchor its menu at the finger rather than falling back to a bottom sheet.
   *
   * ⚠️ IT DOES NOT FIGHT THE SWIPE, AND THAT IS WHY THE PAN RESPONDER CLAIMS
   * LATE. `Swipeable` only takes the gesture once it has moved 12px and is
   * clearly horizontal, so a finger held still on a row is never stolen from
   * the press. A responder that grabbed on the first pixel would make the long
   * press unreachable and the list feel broken in a way nobody could describe.
   */
  onLongPress?: (at?: Anchor) => void;
  /**
   * The finger leaving the row, however it left — `useDragReorder`'s own
   * hand-off: a long press that lifted the row opens its menu HERE, on the
   * let-go, unless the finger moved on and made it a drag.
   */
  onPressOut?: () => void;
  /** A line under the title that only some lists want — "also on", "1 of 2". */
  trailing?: string | null;
}): React.ReactElement {
  // Hiding the priority column drops its ring on the tick (`TaskRowContent`'s
  // own rule) — the stripe is the same signal a second time, so it goes too.
  const stripe = bare || hidden?.has('priority') ? null : priorityStripe(card.priority);
  const app = useApp();
  const self = !!hideSelf && app.me !== null && card.assignedTo === app.me;
  const facePerson = bare || self ? null : card.assignee;
  const faceUri = useAssigneeFace(app.pairing ?? null, card.tenantId, facePerson);
  const assigneeFace = faceUri ? <Image source={{ uri: faceUri }} style={styles.avatarImage} /> : undefined;

  const labels = taskRowLabels(app.locale);
  const toggle = card.type === MILESTONE ? undefined : onToggle;
  // ⚠️ THE SAME COLOUR AS `priorityTick`, READ OFF THIS FILE'S OWN TOKENS —
  // a Phosphor SVG does not inherit a `Text` style's `color`, so it is passed
  // explicitly; `priorityStripe` already maps urgent/high to brick/gold the
  // way `priorityTick` does, `muted` otherwise.
  const subtaskGlyphColour = priorityStripe(card.priority) ?? colour.muted;
  const tickIcon = (glyph: string): React.ReactNode =>
    glyph === SUBTASK_TICK_GLYPH ? <Glyph name="subtasks" size={ICON.tick} color={subtaskGlyphColour} weight="bold" /> : null;
  const model = bare
    ? { ...taskRowModel(card, labels, app.manyWorkspaces, undefined, app.look.muteColours), labels: [], assignee: null, due: null, priority: null, board: null, workspace: null }
    : taskRowModel(card, labels, app.manyWorkspaces, trailing, app.look.muteColours, self, dayShown, app.clockFormat);
  // ⚠️ THE TICK INSIDE THIS PRESSABLE IS NOT ITS OWN ELEMENT ON iOS, so the
  // priority word and the complete/reopen verb are put on the row itself.
  const spoken = card.priority === 'urgent' || card.priority === 'high' ? model.priority?.label : undefined;
  const canToggle = !!toggle && !selecting;
  // O21: When, Priority, Move — the swipe's buttons, and the same three as actions.
  const swipe = useTaskSwipe(card, { move, off: selecting || bare });
  const actions = [
    ...(canToggle ? [{ name: 'toggle', label: card.done ? labels.reopen : labels.complete }] : []),
    ...swipe.actions,
  ];
  const body = (
    <Pressable
      accessibilityRole={onOpen || selecting ? 'button' : undefined}
      accessibilityValue={spoken ? { text: spoken } : undefined}
      accessibilityActions={actions.length > 0 ? [{ name: 'activate' }, ...actions] : undefined}
      onAccessibilityAction={actions.length > 0 ? (event) => {
        const name = event.nativeEvent.actionName;

        if (name === 'toggle') toggle?.();
        else if (name === 'activate') onOpen?.();
        else swipe.run(name);
      } : undefined}
      // ⚠️ SELECTING TAKES OVER THE PRESS, NEVER ADDS A SECOND WAY IN. A row
      // in bulk mode is a tick to flip, not a task to open — Todoist and
      // TickTick both swap the row's own tap the same way once selection
      // mode is on, rather than asking for a second, smaller target.
      onPress={selecting ? onSelectToggle : onOpen}
      onLongPress={!selecting && onLongPress ? (event) => {
        // ⚠️ THE BUZZ COMES BEFORE THE MENU, NOT WITH IT. It is the only thing
        // that says the press was REGISTERED rather than that a finger is
        // resting on a row for no reason; arriving with the sheet it would say
        // nothing the sheet does not already say.
        knock();
        onLongPress(pointOf(event));
      } : undefined}
      // ⚠️ LONGER THAN THE 500ms DEFAULT. A list is scrolled by dragging from
      // anywhere on it, and a menu that opens while somebody is deciding which
      // way to flick is a menu they did not ask for.
      delayLongPress={600}
      onPressOut={onPressOut}
      testID={`task-row-${card.tenantId}-${card.id}`}
      style={({ pressed }) => [
        styles.row,
        // D-phone-redesign, item 5: a `bare` row (the drawer's own compact
        // sub-task checklist) drops the card tint and shrinks to ~44pt —
        // `bare` is used nowhere else, so this touches only that list.
        bare ? styles.rowBare : null,
        card.pending ? styles.held : null,
        { opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {stripe ? <View style={[styles.stripe, { backgroundColor: stripe }]} /> : null}

      {selecting ? (
        <View
          accessibilityRole="checkbox"
          accessibilityState={{ checked: !!selected }}
          accessibilityLabel={`${mineLabels(app.locale).vocabulary.selectTask}: ${card.title}`}
          testID="task-row-checkbox"
          style={[styles.checkbox, selected ? styles.checkboxOn : null]}
        >
          {selected ? <Glyph name="tick" size={ICON.tiny} color={colour.paper} weight="bold" /> : null}
        </View>
      ) : null}

      <TaskRowContent task={model}
        labels={{ ...labels, unassigned: undefined }} onToggle={selecting ? undefined : toggle} icon={tickIcon}
        assigneeFace={bare ? undefined : assigneeFace}
        // D-phone-redesign: comfortable/compact — `bare` (the drawer's own
        // sub-task checklist) draws neither, and keeps its own look.
        {...(bare ? {} : {
          compact: activeDensity() === 'compact', metaOneLine: true, labelsInline: true,
          hidePriorityWord: !(card.priority === 'urgent' || card.priority === 'high'), assigneeAvatarEnd: true, hidden,
          workspaceMark: { glyph: <Glyph name="workspace" size={ICON.tiny} color={colour.muted} />, label: mobileLabels(app.locale).workspace },
        })} />
    </Pressable>
  );

  // Selecting withdraws the swipe too — a rubber-band selection and a
  // one-finger swipe would otherwise fight the same gesture. A `bare` row (a
  // sub-task in the drawer) has none either (owner): a swipe inside a sheet
  // fights the sheet's own drag. Nor does a row the reader cannot edit.
  if (swipe.leading.length + swipe.trailing.length === 0) {
    return <SharedTokens>{body}</SharedTokens>;
  }

  return (
    <SharedTokens><Swipeable leading={swipe.leading} trailing={swipe.trailing}>
      {body}
    </Swipeable></SharedTokens>
  );
}

const styles = themed(() => ({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    // Density's one knob (row 7a) — compact tightens this alone.
    paddingVertical: space.md * densityFactor(),
    paddingHorizontal: space.lg,
    backgroundColor: colour.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colour.line,
  },
  held: {
    borderLeftWidth: 3,
    borderLeftColor: colour.gold,
    borderStyle: 'dashed',
  },
  rowBare: {
    // Fix round item 6: transparent showed rows THROUGH a lifted (dragged)
    // sub-task on Android — the drawer sheet's own root background
    // (`DrawerSheet.tsx`'s `screen` style), not see-through.
    backgroundColor: colour.paper,
    alignItems: 'center',
    minHeight: 44,
    paddingVertical: space.sm,
  },
  stripe: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colour.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxOn: {
    borderColor: colour.accentDeep,
    backgroundColor: colour.accentDeep,
  },
  // ⚠️ ABSOLUTE FILL, not 100% — the avatar box has only a min size, so an in-flow
  // image's intrinsic size (a full-resolution photo) grew the box to hundreds of points.
  avatarImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
}));
