/** Shared task facts. Containers own navigation, gestures, menu anchors and persistence. */
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { priorityTick, SUBTASK_TICK_GLYPH } from './priorityTick';
import { LabelChip, type LabelChipShape } from '../LabelChip';
import { DateChip, type DateChipShape } from '../DateChip';

/** Web `column_preferences` keys — what a row can be told to hide. `'space'` is the board.
 * ⚠️ `'label'`, SINGULAR — `TaskSort::LABEL` (`app/Services/TaskSort.php`) is
 * the wire key; a phone-only `'labels'` here would never match the server's
 * answer and the switch would toggle nothing. */
export type RowColumnKey = 'due' | 'label' | 'priority' | 'assignee' | 'space' | 'workspace';

export interface TaskRowDisplay {
  title: string;
  kind: string;
  kindLabel?: string | null;
  done: boolean;
  doneLabel?: string | null;
  labels: readonly LabelChipShape[];
  assignee: { name: string; initials?: string; avatar?: string | null } | null;
  due: DateChipShape | null;
  priority?: { label: string; tone: 'urgent' | 'high' | 'medium' | 'low' } | null;
  board?: string | null;
  workspace?: string | null;
  pending?: boolean;
  readOnly?: boolean;
  trailing?: string | null;
  /** Rich server facts are already translated, including plural counts. */
  facts?: readonly { label: string; color?: string | null }[];
  /** Open, non-trashed direct children. The tick draws `SUBTASK_TICK_GLYPH` when this is > 0 and the task is not done. */
  openSubtasks?: number;
}
export interface TaskRowContentProps {
  task: TaskRowDisplay;
  /** Table aligns the web Search columns; compact wraps metadata for cards. */
  layout?: 'table' | 'compact';
  stacked?: boolean;
  labels: { unassigned?: string; pending?: string; readOnly?: string; complete?: string; reopen?: string; openSubtasks?: (count: number) => string };
  onOpen?: () => void;
  onLongPress?: () => void;
  delayLongPress?: number;
  openLabel?: string;
  onToggle?: () => void;
  toggleDisabled?: boolean;
  icon?: (glyph: string) => React.ReactNode;
  /** Avatar rendering is client-specific; task facts remain shared. */
  assigneeFace?: React.ReactNode;
  part?: (name: string) => string | undefined;
  /**
   * ⚠️ EVERY ONE OF THE NEXT FIVE PROPS IS PHONE-ONLY (D-phone-redesign) AND
   * DEFAULTS TO TODAY'S BEHAVIOUR — web (Search) and desktop pass none of
   * them, so their row is byte-identical to before this change.
   */
  /** One line total: checkbox, title, a small right-aligned cluster. Comfortable's own two-line row when false. */
  compact?: boolean;
  /** The meta line never wraps — clips its tail instead. No effect on `table`/`compact` layout. */
  metaOneLine?: boolean;
  /** Labels draw as a colour dot + name on the meta line, not their own `LabelChip` row. */
  labelsInline?: boolean;
  /**
   * The priority WORD never draws when true — the tick's own ring already carries the colour. Only the phone
   * passes it; a defined value also hides the drawn word from accessibility (the row's own `accessibilityValue` says it
   * once) and, when `false`, is what lets the compact row draw the word at all.
   */
  hidePriorityWord?: boolean;
  /** The assignee draws as a small avatar at the right end of the title line, not in the meta row. */
  assigneeAvatarEnd?: boolean;
  /** The workspace draws as this glyph + its name, spoken as "{label}: {name}", by default the web's building icon. */
  workspaceMark?: { glyph: React.ReactNode; label: string };
  /** Web `column_preferences`: hides that item outright. Hiding `'priority'` also drops the tick's ring colour. */
  hidden?: ReadonlySet<RowColumnKey>;
}
const KIND_GLYPH: Record<string, string> = { task: '', milestone: 'fas fa-diamond', approval: 'fas fa-stamp' };

export function TaskRowContent({
  task, layout = 'compact', stacked = true, labels, onOpen, onLongPress, delayLongPress, openLabel, onToggle, toggleDisabled, icon, assigneeFace, part = () => undefined,
  compact = false, metaOneLine = false, labelsInline = false, hidePriorityWord, assigneeAvatarEnd = false, hidden, workspaceMark,
}: TaskRowContentProps): React.ReactElement {
  const tokens = useTokens();
  const table = layout === 'table';
  const glyph = (name: string, fallback: string) => icon?.(name) ?? fallback;
  const hide = (key: RowColumnKey): boolean => hidden?.has(key) ?? false;
  // Hiding priority drops the ring too — the ring IS the priority signal once
  // the word is gone (phone always sets `hidePriorityWord`).
  const priority = hide('priority') ? null : task.priority;
  const styles = StyleSheet.create({
    titleCell: {
      flex: stacked ? undefined : 1,
      minWidth: 0,
    },
    titleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
    },
    // ⚠️ `lineHeight` IN PIXELS ON A GLYPH TOO. react-native-web's `Text`
    // inherits none of the body's typography, and a glyph without it draws at
    // the font's own box — 10–14% shorter than the line beside it, which is
    // what pulls a whole row up. 1.5 is the body's ratio, and it is the ratio
    // every measured text in this file already carries (13.44/20.16,
    // 14.4/21.6, 10.56/15.84).
    kindGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: stacked ? 10.6 : 9.68,
      lineHeight: stacked ? 15.9 : 14.52,
      marginEnd: 4.8,
      color: task.kind === 'milestone' ? tokens.gold : tokens['accent-deep'],
    },
    doneGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: stacked ? 10.6 : 9.68,
      lineHeight: stacked ? 15.9 : 14.52,
      marginEnd: 4.8,
      color: tokens.forest,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: stacked ? 14.72 : 13.44,
      lineHeight: stacked ? 22.08 : 20.16,
      fontWeight: 600,
      color: task.done ? tokens.faint : tokens.ink,
      textDecorationLine: task.done ? 'line-through' : 'none',
    },
    labelsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
      marginTop: 4,
    },
    assigneeCell: {
      width: stacked ? undefined : '24%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      minWidth: 0,
    },
    assigneeText: {
      fontFamily: tokens['font-sans'],
      fontSize: stacked ? 12.48 : 13.44,
      lineHeight: stacked ? 18.72 : 20.16,
      color: stacked ? tokens.muted : tokens['ink-soft'],
    },
    dueCell: {
      width: stacked ? undefined : '18%',
      minWidth: 0,
    },
    content: { flex: 1, minWidth: 0, flexDirection: table && !stacked ? 'row' : 'column', alignItems: table && !stacked ? 'center' : 'stretch', gap: table ? (stacked ? 3.2 : 0) : 4 },
    body: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    // ⚠️ ONE LINE, ENDING IN "…": each text on the line takes `numberOfLines={1}`
    // and the long ones (board, workspace, trailing, facts) may shrink
    // (`flexShrink: 1`) while priority, labels and pending never do, so the
    // tail is cut with an ellipsis and never mid-word. `overflow: hidden`
    // stays as the backstop for whatever cannot shrink.
    metaOneLine: { flexWrap: 'nowrap', overflow: 'hidden' },
    // ⚠️ 20 IS THE BOX AND 44 IS THE TOUCH TARGET, and they are not the same
    // number. Drawing the target made the tick wider than the title's line box
    // and turned a phone row into a row with a tile on it; the reach is
    // `hitSlop`'s to give, and it costs no layout.
    tick: { width: 20, height: 20, borderWidth: 1.5, borderColor: task.done ? tokens.forest : tokens['line-strong'], borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: task.done ? tokens.forest : 'transparent' },
    tickText: { color: task.done ? tokens['on-accent'] : tokens.muted, fontSize: 11, lineHeight: 14 },
    // ⚠️ `lineHeight` PINNED IN PX — see this file's own top note on the kind glyph for why.
    tickGlyph: { fontFamily: tokens['font-sans'], fontSize: 10, lineHeight: 12, color: priorityTick(tokens, priority?.tone)?.borderColor ?? tokens.muted },
    pending: { color: tokens.gold, fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, ...(metaOneLine && { flexShrink: 0 }) },
    priority: { color: priority?.tone === 'urgent' || priority?.tone === 'high' ? tokens.brick : tokens.muted, fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, ...(metaOneLine && { flexShrink: 0 }) },
    metaShrink: { flexShrink: 1, minWidth: 0 },
    labelDotRow: { flexDirection: 'row', alignItems: 'center', gap: 4, ...(metaOneLine && { flexShrink: 0 }) },
    labelDot: { width: 7, height: 7, borderRadius: 4 },
    // ⚠️ `minWidth`/`minHeight`, NOT `width`/`height` — the text-size setting
    // remifies `avatarText`'s numeric `fontSize` (see `Avatar.tsx`'s own note)
    // but a fixed-pixel box would not grow with it, clipping bigger initials.
    // A `min` lets the box grow to fit; `borderRadius: 999` keeps it a pill
    // either way.
    avatar: {
      minWidth: compact ? 18 : 22, minHeight: compact ? 18 : 22, borderRadius: 999, overflow: 'hidden',
      alignItems: 'center', justifyContent: 'center', backgroundColor: tokens['surface-2'], marginStart: 6,
    },
    avatarText: { fontFamily: tokens['font-sans'], fontSize: compact ? 8 : 9, fontWeight: 700, color: tokens['ink-soft'] },
    // A plain tone-coloured date word for the compact row — no chip background.
    compactDue: {
      fontFamily: tokens['font-sans'], fontSize: 11.04, lineHeight: 14, fontWeight: 700,
      color: task.due?.tone === 'plain' ? tokens.muted : tokens.brick,
    },
    compactRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
    compactTitle: { flex: 1, minWidth: 0 },
    compactMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
    compactPending: { color: tokens.gold, fontFamily: tokens['font-sans'], fontSize: 11 },
    compactReadOnly: { color: tokens.muted, fontFamily: tokens['font-sans'], fontSize: 11 },
    compactTrailing: { color: tokens.muted, fontFamily: tokens['font-sans'], fontSize: 11.04, lineHeight: 14, flexShrink: 1 },
  });
  const assigneeHidden = hide('assignee');
  // ⚠️ NO `<Image>` HERE — `task.assignee.avatar` is a bare `GET /api/v1/
  // people/{id}/photo` URL, and this component has no credential to attach
  // to it (an unauthenticated `<Image>` drew an empty circle). The photo, if
  // any, is the caller's job: it fetches with its own credential
  // (`cachePersonPhoto`/`usePersonPhotos`, `apps/mobile/src/ui/TaskRow.tsx`)
  // and hands back a resolved local file as `assigneeFace`. Initials are the
  // fallback whether `assigneeFace` is absent or the photo failed to load.
  const avatarNode = !assigneeHidden && task.assignee ? (
    <View style={styles.avatar} accessibilityLabel={task.assignee.name} testID={part('assignee')}>
      {assigneeFace ?? <Text style={styles.avatarText}>{(task.assignee.initials || task.assignee.name.slice(0, 2)).toUpperCase()}</Text>}
    </View>
  ) : null;
  const assignee = <View style={table ? styles.assigneeCell : undefined} testID={part('assignee')}>
    {assigneeHidden || task.assignee === null ? (!assigneeHidden && labels.unassigned ? <Text style={styles.assigneeText}>{labels.unassigned}</Text> : null)
      : assigneeFace ? <View accessibilityLabel={task.assignee.name}>{assigneeFace}</View>
      : <Text style={styles.assigneeText} accessibilityLabel={task.assignee.name}>{task.assignee.initials || task.assignee.name}</Text>}
  </View>;
  const due = <View style={table ? styles.dueCell : undefined} testID={part('due')}>
    {!hide('due') && task.due && <DateChip chip={task.due} icon={icon} />}
  </View>;
  // Phone-only: `numberOfLines` on the one-line meta; the drawn priority word is hidden from
  // accessibility whenever the caller passed `hidePriorityWord` (it says the word on the row itself).
  const one = metaOneLine ? 1 : undefined;
  const hiddenWord = hidePriorityWord === undefined ? {} : { 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no' as const };
  const extras = <>
    {labelsInline && !hide('label') && task.labels.map(label => (
      <View key={label.id} style={styles.labelDotRow} testID={part('labels')}>
        <View style={[styles.labelDot, { backgroundColor: label.color ?? tokens.muted }]} />
        <Text style={styles.assigneeText} numberOfLines={one}>{label.name}</Text>
      </View>
    ))}
    {!hidePriorityWord && priority && <Text style={styles.priority} {...hiddenWord}>{priority.label}</Text>}
    {!hide('space') && task.board && <Text style={[styles.assigneeText, one && styles.metaShrink]} numberOfLines={one}>{task.board}</Text>}
    {!hide('workspace') && task.workspace && (
      <View style={[styles.labelDotRow, one && styles.metaShrink]} testID={part('workspace')}>
        {workspaceMark ? workspaceMark.glyph : icon?.('fas fa-building')}
        <Text style={[styles.assigneeText, one && styles.metaShrink]} numberOfLines={one} accessibilityLabel={workspaceMark ? `${workspaceMark.label}: ${task.workspace}` : undefined}>{task.workspace}</Text>
      </View>)}
    {task.trailing && <Text style={[styles.assigneeText, one && styles.metaShrink]} numberOfLines={one}>{task.trailing}</Text>}
    {task.facts?.map((fact, index) => <Text key={index} style={[styles.assigneeText, one && styles.metaShrink, fact.color ? { color: fact.color } : undefined]} numberOfLines={one}>{fact.label}</Text>)}
    {task.pending && labels.pending && <Text style={styles.pending}>{labels.pending}</Text>}
    {task.readOnly && labels.readOnly && <Text style={[styles.assigneeText, one && styles.metaShrink]} numberOfLines={one}>{labels.readOnly}</Text>}
  </>;
  const doneGlyph = task.done && !onToggle && <Text style={styles.doneGlyph} accessibilityLabel={task.doneLabel ?? undefined}>{glyph('fas fa-circle-check', '✓')}</Text>;
  const kindGlyph = task.kindLabel && KIND_GLYPH[task.kind] && <Text style={styles.kindGlyph} accessibilityLabel={task.kindLabel}>{glyph(KIND_GLYPH[task.kind], task.kind === 'milestone' ? '◆' : '◈')}</Text>;
  // The compact row: everything on one line, meta reduced to a dot, a short
  // date word and an avatar — no `LabelChip`, no `DateChip` pill.
  const content = compact ? (
    <View style={styles.compactRow} testID={part('title')}>
      {doneGlyph}
      {kindGlyph}
      <Text style={[styles.title, styles.compactTitle]} numberOfLines={1}>{task.title}</Text>
      <View style={styles.compactMeta}>
        {task.trailing && <Text style={styles.compactTrailing} numberOfLines={1}>{task.trailing}</Text>}
        {hidePriorityWord === false && priority && <Text style={[styles.priority, { flexShrink: 0 }]} {...hiddenWord}>{priority.label}</Text>}
        {task.pending && labels.pending && <Text style={styles.compactPending} accessibilityLabel={labels.pending}>{glyph('fas fa-rotate', '↻')}</Text>}
        {task.readOnly && labels.readOnly && <Text style={styles.compactReadOnly} accessibilityLabel={labels.readOnly}>{glyph('fas fa-lock', '🔒')}</Text>}
        {!hide('label') && task.labels.length > 0 && <View style={[styles.labelDot, { backgroundColor: task.labels[0].color ?? tokens.muted }]} accessibilityLabel={task.labels[0].name} testID={part('labels')} />}
        {!hide('due') && task.due && <Text style={styles.compactDue}>{task.due.text}</Text>}
        {avatarNode}
      </View>
    </View>
  ) : (
    <>
      <View style={styles.titleCell} testID={part('title')}>
        <View style={styles.titleLine}>
          {doneGlyph}
          {kindGlyph}
          <Text style={styles.title} numberOfLines={table ? undefined : 2}>{task.title}</Text>
          {assigneeAvatarEnd && avatarNode}
        </View>
        {!labelsInline && !hide('label') && task.labels.length > 0 && <View style={styles.labelsRow} testID={part('labels')}>
          {task.labels.map(label => <LabelChip key={label.id} label={label} />)}
        </View>}
        {table && <View style={styles.meta}>{extras}</View>}
      </View>
      {table ? <>{assignee}{due}</>
        : <View style={[styles.meta, metaOneLine && styles.metaOneLine]}>{due}{extras}{!assigneeAvatarEnd && assignee}</View>}
    </>
  );
  const showOpenSubtasks = !task.done && (task.openSubtasks ?? 0) > 0;
  const openSubtasksWords = showOpenSubtasks ? labels.openSubtasks?.(task.openSubtasks ?? 0) : undefined;
  const tickLabel = `${task.done ? labels.reopen : labels.complete}: ${task.title}${openSubtasksWords ? `, ${openSubtasksWords}` : ''}`;
  return <View style={styles.body}>
    {onToggle && !task.readOnly && task.kind !== 'milestone' && <Pressable role="button" aria-pressed={task.done} accessibilityState={{ disabled: toggleDisabled }}
      accessibilityLabel={tickLabel} disabled={toggleDisabled}
      onPress={onToggle} hitSlop={12} style={({ focused }) => [styles.tick, !task.done && priorityTick(tokens, priority?.tone), focused && { borderColor: tokens.accent, borderWidth: 3 }, toggleDisabled && { opacity: 0.5 }]}>
      {task.done && <Text style={styles.tickText}>✓</Text>}
      {/* ⚠️ NATIVE DRAWS THE ICON BARE, NOT IN A `Text`: an SVG inside a Text is
          laid out as an inline character on the text baseline, so it sat low
          and spilled past the ring. The web's icon is a font glyph and needs
          the Text for its colour and size. */}
      {showOpenSubtasks && (Platform.OS !== 'web' && icon?.(SUBTASK_TICK_GLYPH)
        || <Text style={styles.tickGlyph}>{glyph(SUBTASK_TICK_GLYPH, '≡')}</Text>)}
    </Pressable>}
    {onOpen ? <Pressable onPress={onOpen} onLongPress={onLongPress} delayLongPress={delayLongPress} accessibilityLabel={openLabel}
      style={({ focused, hovered }) => [styles.content, focused && { borderColor: tokens.accent, borderWidth: 2, borderRadius: 4 }, hovered && { backgroundColor: tokens['surface-2'] }]}>{content}</Pressable>
      : <View style={styles.content}>{content}</View>}
  </View>;
}
