import type { HomeFile, HomeNote, HomeNotesCard } from '@piju/core/view/homeCards';
import type { Card } from '@piju/core/view/cards';
import { addDays, daysBetween, isDay, nextWeekday } from '@piju/core/when/day';
import { clockLabel, datedDay, dayLabel, localMoment } from '@piju/core/when/format';
import { shiftPlan } from '@piju/core/when/shift';
import type { HomeLabels } from '@piju/ui/home-labels';
import type { DayHeadShape, DueSoonShape, HomeCard, HomeTaskRowShape, NeedsYouShape } from '@piju/ui/components/app/HomeView';
import type { HomeNoteRowShape } from '@piju/ui/components/app/home/HomeNoteRow';
import type { ShiftShape } from '../../../../resources/js/web/app/home/ShiftDialog';
import { label as dueLabel, parse as parseDay } from '../chrome/dueLabel';
import type { HomeFileRowShape } from '@piju/ui/components/app/home/HomeFileRow';
// ⚠️ IMPORTED, NOT DEFINED HERE — `@piju/ui/components/app/home/cards/shapes`
// holds the arithmetic the web's server and the phone share (`forYouCard()`,
// `comingUpShape()`, `spaceCard()`); re-exported so `Home.tsx` imports every
// shaper from one place.
import { HOME_FOLD_ROWS, comingUpShape, forYouCard, homeShowMore, spaceCard, spaceHref } from '@piju/ui/components/app/home/cards/shapes';
export { HOME_FOLD_ROWS, comingUpShape, forYouCard, homeShowMore, spaceCard, spaceHref };

export function homeFileKey(file: HomeFile): string {
  return `${file.task.tenantId}:${file.id}`;
}

function dayOf(iso: string | null, today: string, locale?: string): string | null {
  const moment = iso === null ? null : localMoment(iso);
  return moment === null ? null : dayLabel(moment.day, today, locale);
}

export function homeFileRowModel(file: HomeFile, today: string, manyWorkspaces = true, locale?: string): HomeFileRowShape {
  const taskHref = `/items/${file.task.id}/open`;
  return {
    id: file.id, rowKey: homeFileKey(file), name: file.name, sizeBytes: file.sizeBytes,
    previewKind: null, openHref: taskHref, taskHref, href: taskHref, taskTitle: file.task.title,
    by: null, when: dayOf(file.createdAt, today, locale), workspace: manyWorkspaces ? file.task.workspaceName : null,
  };
}

// ── Home's task rows, lists and cards, in the web's own shapes ─────────────

/** `DueBucket::for()` — the row's `data-urgency`. */
function dueBucket(ymd: string | null, today: string): string {
  if (ymd === null || !isDay(ymd.slice(0, 10))) return 'undated';
  const away = daysBetween(today, ymd.slice(0, 10));
  return away < 0 ? 'overdue' : away === 0 ? 'today' : away <= 7 ? 'soon' : 'later';
}

export interface HomeRowFacts {
  today: string;
  /** The reader's clock setting (`useRegion().clock`) — a due time is drawn in it. */
  clock?: '24h' | '12h';
  /** The reader's language: a row's "when" is said in it. */
  locale?: string;
  words: HomeLabels;
  /** `parentTitles()` — "tenant:id" → title. */
  parents: ReadonlyMap<string, string>;
  /** Whether the reader may change this card — My tasks' `mayEdit()` over `space_roles`, and a device that can write at all. */
  canEdit: (card: Card) => boolean;
  /**
   * `app.js.open_subtasks_tick`, count-taking — `generated/home` carries no
   * such key, so this borrows `taskRowLabels(locale).openSubtasks` (the host
   * builds it once, off `Card.openSubtasks`, never a server sentence here).
   */
  openSubtasksLabel?(count: number): string;
}

/**
 * `HomeScreen::taskRows()` over one local card.
 *
 * ⚠️ `due` IS THE READ-ONLY ARM (`rowDue()`'s `chip`/`none`), NEVER `edit`:
 * the web's inline date control is `SchedulePickerHost`, which this screen
 * does not host — the task panel is where a date changes here.
 *
 * ⚠️ `repeats` IS FALSE: no recurrence reaches this device's store.
 */
export function homeTaskRowModel(card: Card, facts: HomeRowFacts, waitingFor = 0): HomeTaskRowShape {
  const { today, words } = facts;
  const openSubtasks = card.openSubtasks;
  const openSubtasksLabel = openSubtasks > 0 ? facts.openSubtasksLabel?.(openSubtasks) ?? null : null;
  const kind = card.type || 'task';
  const ymd = card.dueDate === null ? null : card.dueDate.slice(0, 10);
  const away = ymd === null || !isDay(ymd) ? null : daysBetween(ymd, today);
  const lateBy = away !== null && away >= 1 ? away : null;
  const said = ymd === null ? '' : dueLabel(ymd, (key, fallback) => words.whenKeys[key] ?? fallback, parseDay(today) ?? undefined);
  const parent = card.parentTaskId === null ? undefined : facts.parents.get(`${card.tenantId}:${card.parentTaskId}`);
  const priority = card.priority ?? '';
  const canEdit = facts.canEdit(card);
  return {
    id: card.id, rowKey: `${card.tenantId}:${card.id}`, title: card.title, kind, canEdit,
    canTick: canEdit && kind !== 'approval', approval: kind === 'approval',
    priority,
    priorityChip: priority !== '' && priority !== 'medium'
      ? { text: words.priorities[priority] ?? priority, tone: priority === 'urgent' ? 'urgent' : priority === 'high' ? 'high' : '' }
      : null,
    urgency: dueBucket(ymd, today), repeats: false,
    late: lateBy !== null, lateText: lateBy !== null && lateBy > 1 ? words.daysLate(lateBy) : null,
    where: card.spaceName,
    parent: parent === undefined ? null : { id: card.parentTaskId as number, title: parent, label: words.subtaskOf(parent) },
    waitingFor: waitingFor > 0 ? { count: waitingFor, text: words.waiting(waitingFor) } : null,
    due: ymd === null ? { kind: 'none' } : { kind: 'chip', text: said, title: ymd, overdue: lateBy !== null },
    openSubtasks, openSubtasksLabel,
  };
}

/** `/mine?view=list&group=due&done=hide` — "See all"'s own address, answered by `Home`'s link guard. */
export const SEE_ALL_HREF = '/mine?view=list&group=due&done=hide';
/** `/notes` — the notes card's door, the spanning screen over every board this reader can see. */
export const MY_NOTES_HREF = '/notes';

/**
 * ⚠️ THE ADAPTER FROM CORE'S "NEEDS YOU NOW" SLICE TO THE WEB'S SHAPE —
 * `HomeScreen::needsYou()`. `seeAll` is core's (`WorkLens.seeAll`);
 * `overdue`/`today` are the headline's uncapped counts, which also decide the
 * shift control, and `lateOldest` is the oldest of THAT SAME late set (the
 * unfiltered `homeOverdueDates`), which the late bar names.
 */
export interface NeedsYouSlice { cards: Card[]; seeAll: boolean; overdue: number; today: number; lateOldest: string | null }

/** `HomeScreen::todayRowsSayTime()` — every today row sits under the "Today" heading now, so a date chip says the time, or goes. */
function sayTimeUnderToday(rows: HomeTaskRowShape[], cards: readonly Card[], facts: HomeRowFacts): HomeTaskRowShape[] {
  if (!rows.some(row => row.urgency === 'today')) return rows;
  return rows.map((row, at) => {
    if (row.urgency !== 'today' || row.due.kind !== 'chip') return row;
    const time = cards[at].dueTime;
    return { ...row, due: time ? { ...row.due, text: clockLabel(time, facts.clock) } : { kind: 'none' } };
  });
}

/**
 * `unpinned` are the rows the pinned band already draws (one row per task id).
 * `empty` follows the CORE list, as the server's does: a band that took every row must not say "nothing due".
 */
export function needsYouShape(slice: NeedsYouSlice, facts: HomeRowFacts, pinnedKeys: ReadonlySet<string> = new Set()): NeedsYouShape {
  const { words } = facts;
  const total = slice.overdue + slice.today;
  const rows = sayTimeUnderToday(slice.cards.map(card => homeTaskRowModel(card, facts)), slice.cards, facts).filter(row => !pinnedKeys.has(row.rowKey ?? ''));
  return {
    heading: words.needsYou,
    shift: slice.overdue > 0 ? { label: words.shiftOverdueN(slice.overdue), overdue: slice.overdue } : null,
    // "Showing x of y" where the list is capped, "See all" where it is not — present whenever something is due.
    more: total > 0 ? { href: SEE_ALL_HREF, label: total > slice.cards.length ? words.showingOf(rows.length, total) : words.seeAll } : null,
    lateBar: slice.overdue > 0 && slice.lateOldest !== null
      ? { title: words.lateTitle(slice.overdue), oldest: words.lateOldest(datedDay(slice.lateOldest, facts.today)) }
      : null,
    rows,
    groups: { today: words.today, overdue: words.overdue },
    empty: slice.cards.length === 0 ? words.nothingDue : null,
  };
}

/** `HomeScreen::dueSoon()`. */
export function dueSoonShape(cards: readonly Card[], facts: HomeRowFacts): DueSoonShape {
  return {
    heading: facts.words.dueSoon,
    count: cards.length === 0 ? null : cards.length,
    rows: cards.map(card => homeTaskRowModel(card, facts)),
    empty: facts.words.noneSoon,
  };
}

/**
 * `HomeScreen::masthead()` for this device: the date line (with "N done this week"), and the headline sentence over the
 * counts the page already shows. The subline and the buttons are the host's (`Home.tsx`).
 */
export function dayHeadShape(counts: { overdue: number; today: number; done: number | null }, words: HomeLabels, today: string): DayHeadShape {
  return {
    date: datedDay(today, today),
    doneText: counts.done !== null && counts.done > 0 ? words.doneThisWeek(counts.done) : null,
    headline: words.headline(counts.overdue, counts.today),
  };
}

/** Carbon's `D j M` in this device's language, the shift dialog's own date. */
function dayMonth(day: string, locale: string): string {
  const at = parseDay(day) as Date;
  return `${at.toLocaleDateString(locale, { weekday: 'short' })} ${at.getDate()} ${at.toLocaleDateString(locale, { month: 'short' })}`;
}

/**
 * `HomeScreen::shift()` — Today and Tomorrow, each with how many tasks it
 * moves and the last day the run reaches, over the same `shiftPlan()` the
 * write (`rescheduleLate()`) runs. Null with nothing overdue.
 */
export function shiftShape(
  dates: readonly { dueDate: string }[], today: string, words: HomeLabels, locale: string, close: { cancel: string; close: string }
): ShiftShape | null {
  if (dates.length === 0) return null;
  const due: Record<number, string> = {};
  dates.forEach((one, at) => { due[at] = one.dueDate; });
  const todayDate = parseDay(today) ?? undefined;
  return {
    title: words.shiftOverdue, said: words.shiftExplained, startLabel: words.shiftStart, goLabel: words.shiftDo,
    cancelLabel: close.cancel, closeLabel: close.close,
    // Today, tomorrow, and the next Monday (skipped when it IS tomorrow) — `HomeScreen::shift()`'s three starts.
    options: [0, 1, daysBetween(today, nextWeekday(today, 1))].filter((start, at) => at < 2 || start > 1).map((start, at) => {
      const day = addDays(today, start);
      const landed = Object.values(shiftPlan(due, day));
      const last = landed.length === 0 ? null : landed.reduce((a, b) => (a > b ? a : b));
      return {
        start, word: [words.when.today, words.when.tomorrow, words.when.nextMonday][at], day: dayMonth(day, locale),
        count: words.shiftCount(landed.length),
        reaches: last === null ? null : words.shiftReaches(dueLabel(last, (key, fallback) => words.whenKeys[key] ?? fallback, todayDate)),
      };
    }),
  };
}

/** A task-list card — approvals and blocked share `TaskListCardShape`. */
export function taskListCard(
  name: string, chrome: { name: string; glyph: string }, cards: readonly Card[], facts: HomeRowFacts, empty: string | null, showMore: (count: number) => string
): HomeCard {
  return {
    card: name, name: chrome.name, glyph: chrome.glyph, count: cards.length, face: null,
    rows: cards.map(card => homeTaskRowModel(card, facts, name === 'blocked' ? card.blockedCount : 0)),
    empty, showMore: homeShowMore(cards.length, showMore),
  };
}

function noteRow(note: HomeNote, today: string, locale?: string): HomeNoteRowShape {
  const href = `/notes/${note.id}/open`;
  return {
    id: note.id, rowKey: `${note.tenantId}:${note.id}`, title: note.title, pinned: note.pinned, href, openHref: href, offers: 'pin postit',
    where: note.spaceName, by: null, when: dayOf(note.updatedAt, today, locale),
  };
}

/**
 * `HomeScreen::notesCard()`. `by` is null — the editor's name is not in this
 * device's store — and `when` is a day, not "3 hours ago", files' own rule.
 */
export function notesCard(notes: HomeNotesCard, today: string, words: HomeLabels, showMore: (count: number) => string, locale?: string): HomeCard {
  const panel = (rows: HomeNote[], empty: string) => ({ rows: rows.map(one => noteRow(one, today, locale)), empty, showMore: homeShowMore(rows.length, showMore) });
  return {
    card: 'notes', name: words.notes, glyph: 'fas fa-note-sticky', count: notes.latest.length, face: null,
    tabs: { latest: words.notesLatest, pinned: words.pinned, label: words.notes },
    latest: panel(notes.latest, words.noneNotes),
    pinned: panel(notes.pinned, words.noneNotesPinned),
    more: { href: MY_NOTES_HREF, label: words.notesMine },
  };
}

