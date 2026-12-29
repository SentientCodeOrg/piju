/**
 * A row's own pickers — When, Priority, Move — and its swipe (O21).
 *
 * ⚠️ ONE QUESTION, TWO WAYS IN. `TaskActions`' Priority and Move ask exactly
 * what a row's swipe buttons ask, from the same builders here, so the two
 * cannot drift into offering different choices for one act.
 */

import React from 'react';

import { editTask, moveTask, scheduleTask } from '@piju/core/actions/write';
import { PRIORITIES } from '@piju/core/capture/parse';
import { sections as storedSections } from '@piju/core/store/store';
import type { Card } from '@piju/core/view/cards';
import { mineLabels } from '@piju/ui/mine-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { Swipeable, type SwipeButton } from './parts';
import type { ChoiceSheetProps } from './sheets/ChoiceSheet';
import type { WhenSheetProps } from './sheets/WhenSheet';
import { useSheet } from './sheets/host';
import { useApp, useView, type App } from './state';

type Question = ChoiceSheetProps<string | number>;

/** "No section" — a negative no real id can be. */
const NO_SECTION = -1;

// ponytail: one read per (db, revision, day, key), the last revision only — every
// row asks the same few questions of the same store.
let memo = { db: null as unknown, revision: NaN, today: '', reads: new Map<string, Promise<unknown>>() };

export function once<T>(held: App, key: string, read: () => Promise<T>): Promise<T> {
  if (memo.db !== held.db || memo.revision !== held.revision || memo.today !== held.today) {
    memo = { db: held.db, revision: held.revision, today: held.today, reads: new Map() };
  }

  if (!memo.reads.has(key)) memo.reads.set(key, read());

  return memo.reads.get(key) as Promise<T>;
}

export function priorityQuestion(locale: string, chosen: string, onChoose: (priority: string) => void, onClose: () => void): Question {
  const labels = taskRowLabels(locale).priorities;

  return {
    title: taskDetailLabels(locale).priority,
    choices: PRIORITIES.map((one) => ({ value: one, label: labels[one] })),
    chosen,
    onChoose: (value) => onChoose(String(value)),
    onClose,
  };
}

/**
 * ⚠️ THE SECTIONLESS COLUMN IS A PLACE, NOT AN ABSENCE. Every board has one
 * whether it wants one or not — `board()` says so — so leaving it out would
 * make a card dropped there unmovable back.
 */
export function sectionQuestion(
  locale: string,
  sections: readonly { id: number; name: string }[],
  onChoose: (sectionId: number | null) => void,
  onClose: () => void,
  /** The section the task is in (`null` unsectioned), when known — ticked. */
  current?: number | null
): Question {
  return {
    title: taskDetailLabels(locale).moveTo,
    choices: [
      { value: NO_SECTION, label: mineLabels(locale).unsectioned },
      ...sections.map((one) => ({ value: one.id, label: one.name })),
    ],
    chosen: current === undefined ? undefined : current ?? NO_SECTION,
    onChoose: (value) => onChoose(value === NO_SECTION ? null : Number(value)),
    onClose,
  };
}

/** Where a row's Move puts it: the sections offered, and the write. */
export interface MoveTarget {
  sections: readonly { id: number; name: string }[];
  place: (card: Card, sectionId: number | null) => Promise<unknown>;
}

const noop = () => {};

export function useRowPickers(): {
  when: (card: Card) => void;
  priority: (card: Card) => void;
  move: (card: Card, target: MoveTarget) => void;
} {
  const app = useApp();
  const openChoice = useSheet<Question>('choiceSheet');
  const openWhen = useSheet<WhenSheetProps>('whenSheet');

  return {
    when: (card) => void openWhen({
      today: app.today,
      value: { due_date: card.dueDate, due_time: card.dueTime, duration_minutes: card.durationMinutes },
      onSet: async (schedule) => { await scheduleTask(app.db, card.tenantId, card.id, schedule); app.touch(); },
      onClose: noop,
    }),
    priority: (card) => void openChoice(priorityQuestion(app.locale, card.priority, async (priority) => {
      await editTask(app.db, card.tenantId, card.id, { priority });
      app.touch();
    }, noop)),
    // ⚠️ `at: 'end'` (the callers' `place`), WHICH IS THE ONLY HONEST ANSWER
    // FROM A MENU: a menu says which list, never where in it.
    move: (card, target) => void openChoice(sectionQuestion(app.locale, target.sections, async (sectionId) => {
      await target.place(card, sectionId);
      app.touch();
    }, noop)),
  };
}

export interface TaskSwipeActs {
  leading: SwipeButton[];
  trailing: SwipeButton[];
  /** The same three, as a row's `accessibilityActions`. */
  actions: { name: string; label: string }[];
  /** Runs the named act; false when it is not one of these. */
  run: (name: string) => boolean;
}

/**
 * O21: When leading (swipe right); Priority and Move trailing (swipe left).
 * None when `off` (selecting, a bare row) or the reader cannot edit the row.
 * `move` undefined is the card's home board, exactly `TaskActions`' Move;
 * null is no Move. Move is offered only where the target has a section.
 */
export function useTaskSwipe(card: Card, { move, off = false }: { move?: MoveTarget | null; off?: boolean } = {}): TaskSwipeActs {
  const app = useApp();
  const pickers = useRowPickers();
  const on = !off && card.canEdit !== false;
  const readHome = on && move === undefined;
  const home = useView(
    (held) => readHome
      ? once(held, `sections:${card.tenantId}:${card.spaceId}`, () => storedSections(held.db, card.tenantId, card.spaceId))
      : Promise.resolve(null),
    [readHome, card.tenantId, card.spaceId]
  );

  if (!on) return { leading: [], trailing: [], actions: [], run: () => false };

  const target: MoveTarget | null = move !== undefined ? move : home && home.length > 0 ? {
    sections: home.map((one) => ({ id: Number(one.id), name: one.name })),
    place: (row, sectionId) => moveTask(app.db, row.tenantId, row.id, { sectionId, at: 'end' }),
  } : null;
  const words = mobileLabels(app.locale);
  const leading: SwipeButton[] = [{ key: 'when', label: words.schedule, glyph: 'when', onPress: () => pickers.when(card) }];
  const trailing: SwipeButton[] = [
    { key: 'priority', label: taskDetailLabels(app.locale).priority, glyph: 'priority', onPress: () => pickers.priority(card) },
    ...(target && target.sections.length > 0
      ? [{ key: 'move', label: words.swipeMove, glyph: 'board' as const, onPress: () => pickers.move(card, target) }]
      : []),
  ];
  const all = [...leading, ...trailing];

  return {
    leading,
    trailing,
    actions: all.map((one) => ({ name: one.key, label: one.label })),
    run: (name) => {
      const hit = all.find((one) => one.key === name);

      hit?.onPress();

      return hit !== undefined;
    },
  };
}

/**
 * {@link useTaskSwipe} for a row that is not a `TaskRow` (Home, Inbox):
 * `children` gets the acts, to add them to its own `accessibilityActions`.
 */
export function TaskSwipe({ card, move, bleed, children }: {
  card: Card;
  move?: MoveTarget | null;
  /** `Swipeable`'s own: the padding of the card a flush row sits in. */
  bleed?: number;
  children: (acts: TaskSwipeActs) => React.ReactElement;
}): React.ReactElement {
  const acts = useTaskSwipe(card, { move });
  const body = children(acts);

  return acts.leading.length + acts.trailing.length > 0
    ? React.createElement(Swipeable, { leading: acts.leading, trailing: acts.trailing, bleed, children: body })
    : body;
}
