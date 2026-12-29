/**
 * The facts above a day note (D1 of dev-docs/2026-10-29-daily-note.md): the day
 * in the head, the arrows to its neighbours, and what the day held: priority,
 * tasks due and done, habits, blocks and meetings. Drawn by `NotePane` before the
 * note's contents on every client that shows the note. The web gets the facts from
 * `App\Services\JournalFacts`, the desktop and phone from core's `journalFacts()`.
 *
 * ⚠️ EVERY SENTENCE ARRIVES FINISHED. This file has no translator, and the long
 * date is the host's (`Formatter` on the server, `Intl` in core).
 *
 * ⚠️ A SECTION WITH NOTHING IN IT IS NOT DRAWN, and a day with nothing at all reads
 * one muted line: `labels.emptyPast` for a day that has gone by, `labels.emptyFuture`
 * for one that has not. The host says which (`past`), because it knows its own today.
 *
 * ⚠️ A ROW'S LABEL IS ITS ACCESSIBLE-NAME PREFIX, NEVER AN `aria-label`. The flag has
 * no word of its own, so `labels.priority` is a visually hidden `Text` in front of the
 * sentence, as the Plan page's week line does it. A tick and a struck-through title
 * say "done" to the eye; a hidden `labels.done` says it to everyone else. A habit's
 * glyph is the same: `labels.kept` / `missed` / `skipped` lead its name.
 *
 * ⚠️ ONE ACCENT, GOLD ON THE FLAG ONLY, FOREST FOR DONE (`2026-10-15-home-day-sheet.md`).
 * No eyebrows, no em-dashes; the arrows and a task row are 44 px targets. The block
 * hides itself from print: the facts are the session's, like the exports that never
 * carry them.
 *
 * ⚠️ AN ARROW OR A TASK IS A LINK WHEN IT HAS AN `href` AND A BUTTON WHEN IT HAS ONLY
 * `onPress`; a host passes one of the two. A `Pressable` given both would navigate
 * twice (`PressableProps.href`'s docblock).
 *
 * Tier A: no DOM, no translator.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';
import type { JournalFacts } from '@piju/core/view/journal';
import { clockLabel } from '@piju/core/when/format';

import { useTokens } from '@piju/ui/tokens';

/** One of the two arrows. */
export interface JournalHeaderNav {
  /** "Previous day" / "Next day": the arrow's accessible name and tooltip. */
  label: string;
  href?: string;
  onPress?: () => void;
}

export interface JournalHeaderLabels {
  priority: string;
  due: string;
  done: string;
  habits: string;
  dayPlan: string;
  emptyPast: string;
  emptyFuture: string;
  /** The words for a habit's state, spoken in front of its name: the glyph is for the eye. */
  kept: string;
  missed: string;
  skipped: string;
}

export interface JournalHeaderProps {
  /** "Thursday 29 October", already spoken. */
  longDate: string;
  prev: JournalHeaderNav;
  next: JournalHeaderNav;
  facts: JournalFacts;
  labels: JournalHeaderLabels;
  /** The day has gone by (the host's today): picks which empty sentence a bare day reads. */
  past: boolean;
  /** The reader's clock, resolved (`resolveClock()`): blocks and meetings keep their wire `HH:MM` and are drawn through it. */
  clock: '24h' | '12h';
  /** A task row's press on a client with no URL to follow (desktop, phone). Absent: the row is a link to `url`. */
  onOpenTask?: (id: number, url: string) => void;
  testID?: string;
}

const srOnly = { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden' } as const;

/** `09:00–09:30` (`9:00 AM–9:30 AM` at 12h), the start alone when only it is known, nothing for an all-day event. */
const span = (start: string | null, end: string | null, clock: '24h' | '12h'): string =>
  start === null ? '' : end === null ? clockLabel(start, clock) : `${clockLabel(start, clock)}–${clockLabel(end, clock)}`;

export function JournalHeader(props: JournalHeaderProps): React.ReactElement {
  const tokens = useTokens();
  const { facts, labels } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    root: { gap: 4, paddingBottom: 12, marginBottom: 12, borderBottomWidth: 1, borderStyle: 'solid', borderBottomColor: tokens.line },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 44 },
    arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    arrowOn: { backgroundColor: tokens['surface-2'] },
    arrowGlyph: { fontFamily: tokens['font-sans'], fontSize: 24, lineHeight: 36, color: tokens.muted },
    date: { flex: 1, minWidth: 0, textAlign: 'center', fontFamily: tokens['font-sans'], fontSize: 15.2, lineHeight: 22.8, fontWeight: 600, color: tokens.ink },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, minHeight: 30 },
    label: { width: 72, flexShrink: 0, fontFamily: tokens['font-sans'], fontSize: 13.6, lineHeight: 20.4, fontWeight: 600, color: tokens.muted },
    flag: { width: 72, flexShrink: 0, fontFamily: tokens['font-sans'], fontSize: 15.2, lineHeight: 22.8, color: tokens.gold },
    items: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 14, rowGap: 2 },
    item: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
    task: { minHeight: 44, alignItems: 'center' },
    text: { fontFamily: tokens['font-sans'], fontSize: 13.6, lineHeight: 20.4, color: tokens.ink },
    textStruck: { color: tokens.muted, textDecorationLine: 'line-through' },
    time: { fontFamily: tokens['font-sans'], fontSize: 13.6, lineHeight: 20.4, color: tokens.muted },
    glyph: { fontFamily: tokens['font-sans'], fontSize: 13.6, lineHeight: 20.4, color: tokens.muted },
    glyphKept: { color: tokens.forest },
    glyphFaint: { color: tokens.faint },
    empty: { fontFamily: tokens['font-sans'], fontSize: 13.6, lineHeight: 20.4, color: tokens.muted },
    srOnly,
  });

  const arrow = (nav: JournalHeaderNav, glyph: string, name: string): React.ReactElement => (
    <Pressable
      href={nav.href}
      onPress={nav.onPress}
      title={nav.label}
      style={({ hovered }) => [styles.arrow, hovered && styles.arrowOn]}
      testID={part(name)}
    >
      <Text style={styles.arrowGlyph} aria-hidden>{glyph}</Text>
      <Text style={styles.srOnly}>{nav.label}</Text>
    </Pressable>
  );

  /** A task, as a link to its page, or a press the host answers. `sayDone` is false inside the Done section, whose label already says it. */
  const task = (row: { id: number; title: string; url: string }, done: boolean, sayDone: boolean, name: string): React.ReactElement => {
    const content = (
      <>
        <Text style={done ? [styles.glyph, styles.glyphKept] : styles.glyph} aria-hidden>{done ? '☑' : '◻'}</Text>
        {done && sayDone && <Text style={styles.srOnly}>{labels.done}</Text>}
        <Text style={done ? [styles.text, styles.textStruck] : styles.text}>{row.title}</Text>
      </>
    );

    return props.onOpenTask === undefined
      ? <Pressable key={row.id} href={row.url} style={[styles.item, styles.task]} testID={part(name)}>{content}</Pressable>
      : <Pressable key={row.id} onPress={() => props.onOpenTask?.(row.id, row.url)} style={[styles.item, styles.task]} testID={part(name)}>{content}</Pressable>;
  };

  const section = (name: string, label: string, items: React.ReactNode): React.ReactElement => (
    <View style={styles.row} testID={part(name)}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.items}>{items}</View>
    </View>
  );

  // Blocks and meetings in one run, by start: an all-day event has none and leads, ties keep the block first.
  const plan = [
    ...facts.blocks.map((one) => ({ start: one.start as string | null, end: one.end as string | null, title: one.title })),
    ...facts.meetings,
  ]
    .map((one, order) => ({ ...one, order }))
    .sort((a, b) => ((a.start ?? '') < (b.start ?? '') ? -1 : (a.start ?? '') > (b.start ?? '') ? 1 : a.order - b.order));

  const priority = facts.priority;
  const empty = priority === null && facts.due.length === 0 && facts.done.length === 0 && facts.habits.length === 0 && plan.length === 0;

  return (
    <View style={styles.root} dataSet={{ print: 'hide' }} testID={props.testID}>
      <View style={styles.head}>
        {arrow(props.prev, '‹', 'prev')}
        <Text style={styles.date} testID={part('date')}>{props.longDate}</Text>
        {arrow(props.next, '›', 'next')}
      </View>

      {priority !== null && (
        <View style={styles.row} testID={part('priority')}>
          <Text style={styles.flag} aria-hidden>⚑</Text>
          <View style={styles.items}>
            <Text style={styles.srOnly}>{labels.priority}</Text>
            <Text style={priority.done === true ? [styles.text, styles.textStruck] : styles.text}>{priority.title}</Text>
            {priority.done === true && <Text style={[styles.glyph, styles.glyphKept]} aria-hidden>☑</Text>}
            {priority.done === true && <Text style={styles.srOnly}>{labels.done}</Text>}
          </View>
        </View>
      )}

      {facts.due.length > 0 && section('due', labels.due, facts.due.map((row) => task(row, row.done, true, `due-${row.id}`)))}

      {facts.done.length > 0 && section('done', labels.done, facts.done.map((row) => task(row, true, false, `done-${row.id}`)))}

      {facts.habits.length > 0 && section('habits', labels.habits, facts.habits.map((habit) => (
        <View key={habit.id} style={styles.item} testID={part(`habit-${habit.id}`)}>
          <Text
            style={habit.state === 'kept' ? [styles.glyph, styles.glyphKept] : habit.state === 'skipped' ? [styles.glyph, styles.glyphFaint] : styles.glyph}
            aria-hidden
          >
            {habit.state === 'kept' ? '●' : habit.state === 'missed' ? '○' : '⊘'}
          </Text>
          <Text style={styles.srOnly}>{labels[habit.state]}</Text>
          <Text style={styles.text}>{habit.name}</Text>
        </View>
      )))}

      {plan.length > 0 && section('day', labels.dayPlan, plan.map((one) => (
        <Text key={one.order} style={styles.text} testID={part(`day-${one.order}`)}>
          <Text style={styles.time}>{span(one.start, one.end, props.clock)}</Text>
          {one.start === null ? '' : ' '}
          {one.title}
        </Text>
      )))}

      {empty && <Text style={styles.empty} testID={part('empty')}>{props.past ? labels.emptyPast : labels.emptyFuture}</Text>}
    </View>
  );
}
