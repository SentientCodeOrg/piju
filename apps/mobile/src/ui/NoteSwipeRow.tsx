/**
 * One note on the Notes screen — `TaskRow`'s shape for a note: a press opens
 * it, a long press asks the screen for the row menu, and a swipe reveals Pin
 * or Unpin to the right, Move and Delete to the left (owner decision 5).
 *
 * ⚠️ THE SWIPE AND THE SCREEN READER'S ACTIONS ARE ONE LIST. A tile a sighted
 * reader can swipe to and an action VoiceOver cannot reach would be two
 * products; both are built from {@link buttons} below.
 *
 * ⚠️ SELECTING, OR A ROW THE READER CANNOT EDIT, HAS NO SWIPE. A rubber-band
 * selection and a one-finger swipe fight the same gesture (`TaskRow`'s own
 * rule), and a tile that writes to a board the reader only reads would be
 * refused by the server after the row already moved.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { NoteCard } from '@piju/core/view/notes';
import { clockLabel, dayLabel, localMoment } from '@piju/core/when/format';
import { NoteRowContent } from '@piju/ui/components/app/notes/NoteRowContent';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { SharedTokens } from './SharedTokens';
import { Swipeable, type SwipeButton } from './parts';
import { knock } from './haptics';
import { useApp } from './state';
import { pointOf, type Anchor } from './sheets/ContextMenu';
import { Glyph, ICON } from './icons';
import { colour, space, themed } from './theme';

/** The shared row's glyph names, drawn as the phone's own (a nested `Text` drops margins, so the gap is a View's). */
const noteIcon = (name: string): React.ReactNode => (
  <View style={styles.icon}>
    {/* The caption is "Workspace · Space": the task rows' own workspace mark (`TaskRow.tsx`). */}
    <Glyph name={name.includes('thumbtack') ? 'pin' : 'workspace'} size={ICON.tiny} color={name.includes('thumbtack') ? colour.accent : colour.muted} />
  </View>
);

export function NoteSwipeRow({ note, board, canEdit, selecting, selected, onOpen, onToggleSelect, onPin, onMove, onDelete, onLongPress, onPressOut, pinnedLabel }: {
  note: NoteCard;
  /** The spanning tab's "Workspace · Space" line; absent on one board's own screen. */
  board?: string;
  canEdit: boolean;
  selecting: boolean;
  selected: boolean;
  onOpen: () => void;
  onToggleSelect?: () => void;
  onPin: (pinned: boolean) => void;
  /** Absent: the note has nowhere else to go, so no Move. */
  onMove?: () => void;
  onDelete: () => void;
  /** `TaskRow`'s own long press — given the press point, or none for a screen reader's. */
  onLongPress?: (at?: Anchor) => void;
  onPressOut?: () => void;
  pinnedLabel: string;
}): React.ReactElement {
  const app = useApp();
  const words = mobileLabels(app.locale);
  // Last saved: the clock on a note touched today, the day otherwise (the web's `when`, iOS Notes' own rule).
  const saved = localMoment(note.updatedAt);
  const when = saved === null ? null : saved.day === app.today ? clockLabel(saved.time, app.clockFormat) : dayLabel(saved.day, app.today, app.locale);
  const swipes = canEdit && !selecting;
  const leading: SwipeButton[] = swipes
    ? [{ key: 'pin', glyph: note.pinned ? 'unpin' : 'pin', label: note.pinned ? words.swipeUnpin : words.swipePin, onPress: () => onPin(!note.pinned) }]
    : [];
  const trailing: SwipeButton[] = swipes ? [
    ...(onMove ? [{ key: 'move', glyph: 'folder' as const, label: words.swipeMove, onPress: onMove }] : []),
    { key: 'delete', glyph: 'bin', label: words.delete, onPress: onDelete },
  ] : [];
  const buttons = [...leading, ...trailing];

  const body = (
    <Pressable
      accessibilityRole="button"
      accessibilityActions={buttons.length > 0 ? [{ name: 'activate' }, ...buttons.map(({ key, label }) => ({ name: key, label }))] : undefined}
      onAccessibilityAction={buttons.length > 0 ? (event) => {
        const name = event.nativeEvent.actionName;

        if (name === 'activate') onOpen();
        else buttons.find((one) => one.key === name)?.onPress();
      } : undefined}
      onPress={selecting ? onToggleSelect : onOpen}
      onLongPress={!selecting && onLongPress ? (event) => {
        // `TaskRow`'s order: the buzz says the press registered, then the menu.
        knock();
        onLongPress(pointOf(event));
      } : undefined}
      delayLongPress={600}
      onPressOut={onPressOut}
      testID={`note-row-${note.tenantId}-${note.id}`}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      {selecting && canEdit ? (
        <View
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selected }}
          accessibilityLabel={`${mineLabels(app.locale).bulkSelectShort}: ${note.title}`}
          testID="note-row-checkbox"
          style={[styles.checkbox, selected ? styles.checkboxOn : null]}
        >
          {selected ? <Glyph name="tick" size={ICON.tiny} color={colour.paper} weight="bold" /> : null}
        </View>
      ) : null}
      <View style={styles.content}>
        <NoteRowContent note={{ title: note.title, pinned: note.pinned, preview: note.preview, board, when }} pinnedLabel={pinnedLabel} icon={noteIcon} />
      </View>
    </Pressable>
  );

  if (buttons.length === 0) return <SharedTokens>{body}</SharedTokens>;

  return <SharedTokens><Swipeable leading={leading} trailing={trailing}>{body}</Swipeable></SharedTokens>;
}

const styles = themed(() => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    // The swipe tiles are as tall as the row less their air: a one-line note must still hold an icon over a label.
    minHeight: 60,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: colour.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colour.line,
  },
  content: { flex: 1, minWidth: 0 },
  icon: { paddingRight: space.xs },
  checkbox: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colour.line,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxOn: { borderColor: colour.accentDeep, backgroundColor: colour.accentDeep },
}));
