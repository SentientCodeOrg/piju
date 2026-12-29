/**
 * The Mac's own calendars, main's side — S1a of
 * `dev-docs/2026-09-25-desktop-os-integration.md`. Rust reads EventKit
 * (`calendars.rs`); this holds the answer for the window on screen, IN MEMORY
 * ONLY: nothing reaches SQLite, the queue or the feed, so nothing can upload.
 *
 * Each event is drawn as a subscribed (`ics`) chip — the chip's read-only
 * branch: no Google control, no menu, no drag — in My tasks' calendar and
 * agenda (never a space's: `SubscribedEventChip`'s personal rule) and in
 * Home's Today rows. A change in the Mac's store (`local-events:changed`)
 * asks for the window again.
 *
 * The profile's switch and chosen calendars live in Rust's config
 * (`local_pick`): read when a profile opens (`session/runtime.ts`), removed at
 * its sign-out.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { MineCalendarChipShape } from '@piju/ui/components/app/mine/MineCalendarChip';
import type { TodayPlanRowShape } from '@piju/ui/components/app/home/TodayRow';
import { clampLength, hhmm, minutesOf } from '@piju/core/when/time';
import { clockLabel } from '@piju/core/when/format';
import { t } from '../../../../resources/js/lang/store.js';

/** `calendars.rs`'s `LocalEvent`: the ics chip's own fields. */
export interface LocalEvent {
  eventId: string;
  title: string;
  start: string;
  due: string;
  time: string | null;
  minutes: number | null;
  allDay: boolean;
  color: string | null;
  location: string | null;
  notes: string | null;
  calendar: string;
}

export interface LocalPick { on: boolean; ids: string[] }

export const LOCAL_EVENTS_CHANGED = 'local-events:changed';

const NO_EVENTS: LocalEvent[] = [];
const OFF: LocalPick = { on: false, ids: [] };
let held: { profileId: string | null; pick: LocalPick } = { profileId: null, pick: OFF };
const listeners = new Set<() => void>();
function publish(next: typeof held): void {
  held = next;
  listeners.forEach(listener => listener());
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** The profile just opened: its pick, off until Rust answers. */
export async function loadPick(profileId: string): Promise<void> {
  publish({ profileId, pick: OFF });
  const pick = await invoke<LocalPick>('local_pick', { profileId }).catch(() => OFF);
  if (held.profileId === profileId) publish({ profileId, pick: { on: pick?.on === true, ids: Array.isArray(pick?.ids) ? pick.ids : [] } });
}

let saving: Promise<void> = Promise.resolve();

/**
 * Settings' switch and checklist, saved by Rust first: a refusal throws and
 * changes nothing. One at a time, each built from the pick the last one left —
 * two quick ticks are two calendars, never the second alone.
 */
export function savePick(change: (pick: LocalPick) => LocalPick): Promise<void> {
  const run = saving.then(async () => {
    const { profileId } = held;
    if (profileId === null) return;
    const pick = change(held.pick);
    await invoke('local_pick_set', { profileId, on: pick.on, ids: pick.ids });
    if (held.profileId === profileId) publish({ profileId, pick });
  });
  saving = run.catch(() => undefined);
  return run;
}

/** Sign-out: the profile's calendars leave Rust's config, and nothing is drawn. A refusal throws: the erasure resumes it. */
export async function forgetPick(profileId: string): Promise<void> {
  publish({ profileId: null, pick: OFF });
  await invoke('local_pick_set', { profileId, on: false, ids: [] });
}

/**
 * One ask in flight and at most one more after it: a burst of
 * `local-events:changed` (a sync touching forty events) is two reads, not forty.
 */
export function coalesce(ask: () => Promise<unknown>): () => void {
  let running = false;
  let again = false;
  const run = (): void => {
    if (running) { again = true; return; }
    running = true;
    void ask().catch(() => undefined).finally(() => {
      running = false;
      if (again) { again = false; run(); }
    });
  };
  return run;
}

export function usePick(): LocalPick {
  return useSyncExternalStore(subscribe, () => held.pick);
}

/** A local `Y-m-d`'s midnight, `days` later, in epoch ms. */
function midnight(ymd: string, days = 0): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d + days).getTime();
}

/**
 * The chosen calendars' events from `from` to `to` (`Y-m-d`, both drawn),
 * sorted as the web sorts a feed's: by day, all-day first, then by the clock.
 * Nothing while `shown` is false, the switch is off or nothing is chosen.
 */
export function useLocalEvents(from: string, to: string, shown = true): LocalEvent[] {
  const pick = usePick();
  const wanted = shown && pick.on && pick.ids.length > 0;
  const key = `${from}:${to}:${pick.ids.join(',')}`;
  const [answer, setAnswer] = useState<{ key: string; events: LocalEvent[] }>({ key: '', events: [] });
  useEffect(() => {
    if (!wanted) return undefined;
    let alive = true;
    const ask = coalesce(() => invoke<LocalEvent[]>('local_events', { from: midnight(from), to: midnight(to, 1), calendarIds: pick.ids })
      .then(events => { if (alive) setAnswer({ key, events: Array.isArray(events) ? sortEvents(events) : [] }); }));
    ask();
    let stop: (() => void) | undefined;
    void listen(LOCAL_EVENTS_CHANGED, ask).then(off => { if (alive) stop = off; else off(); }).catch(() => undefined);
    return () => { alive = false; stop?.(); };
  }, [wanted, key]); // `key` carries from, to and the ids.
  return wanted && answer.key === key ? answer.events : NO_EVENTS;
}

/** `SubscriptionReader::chips()`'s order: start day, all-day first, the clock, then the title. */
export function sortEvents(events: LocalEvent[]): LocalEvent[] {
  return [...events].sort((a, b) => a.start.localeCompare(b.start)
    || Number(b.time === null) - Number(a.time === null)
    || (a.time ?? '').localeCompare(b.time ?? '')
    || a.title.localeCompare(b.title));
}

export const titleOf = (event: LocalEvent): string => event.title.trim() || t('desktop_mac_event_untitled');

/**
 * `SubscribedEventChip::from()`'s shape: kind `ics` with no task and no block
 * is the chip's read-only branch; its `eventId` is what opens the details
 * panel (`MacEventDialog.tsx`). The calendar rides in the slot a task uses for
 * its board — the place is the panel's.
 */
export function eventChip(event: LocalEvent): MineCalendarChipShape {
  return {
    taskId: null, eventId: event.eventId, blockId: null,
    title: titleOf(event),
    start: event.start, due: event.due, time: event.time, minutes: event.minutes,
    kind: 'ics', done: false, priority: '', color: event.color, canEdit: false, repeats: false, rank: '',
    fields: [], labels: [], assignee: null,
    context: event.calendar,
    eventHidden: false,
  };
}

/**
 * The panel's one line — `GoogleEventDetail::when()` and the web host's
 * `contentOf()`: the day (or the days), the clock, "All day", the calendar.
 */
export function eventWhen(event: LocalEvent, locale: string, clock: '24h' | '12h'): string {
  const long = (ymd: string): string => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(`${ymd}T12:00:00`));
  let day = event.start === event.due ? long(event.start) : `${long(event.start)} – ${long(event.due)}`;
  const from = minutesOf(event.time);
  if (from !== null) {
    day += ` · ${clockLabel(event.time, clock)}`;
    if (event.minutes) day += ` – ${clockLabel(hhmm((from + event.minutes) % 1440), clock)}`;
  }
  return [day, event.allDay ? t('event_all_day') : '', event.calendar].filter(part => part !== '').join(' · ');
}

/** A task row or an event row on Home's Today, in the card's order. */
export type TodayItem<T> = { task: T } | { event: LocalEvent; next: boolean };

/**
 * `TodayPlanCard::build()` over what this card holds: today's timed events
 * placed among the tasks (already in `byWhen` order) by minute, then title —
 * an untimed task after every clock — and the first timed row not yet over
 * (`end > now`), task or event, is next up. Only an event row wears it.
 */
export function todayItems<T extends { title: string; dueTime: string | null; durationMinutes: number | null }>(
  tasks: readonly T[], events: readonly LocalEvent[], today: string, nowMinutes: number,
): TodayItem<T>[] {
  const startOf = (time: string | null): number => minutesOf(time) ?? Infinity;
  const timed = events.filter(event => event.time !== null && event.start === today)
    .sort((a, b) => startOf(a.time) - startOf(b.time) || a.title.localeCompare(b.title));
  const items: { item: TodayItem<T>; start: number; minutes: number | null }[] = [];
  let at = 0;
  const eventItem = (event: LocalEvent) => ({ item: { event, next: false }, start: startOf(event.time), minutes: event.minutes });
  for (const task of tasks) {
    const start = startOf(task.dueTime);
    while (at < timed.length && (startOf(timed[at].time) < start || (startOf(timed[at].time) === start && timed[at].title.localeCompare(task.title) < 0))) {
      items.push(eventItem(timed[at++]));
    }
    items.push({ item: { task }, start, minutes: task.durationMinutes });
  }
  while (at < timed.length) items.push(eventItem(timed[at++]));
  const next = items.find(one => one.start !== Infinity && one.start + clampLength(one.minutes ?? 60, one.start) > nowMinutes);
  if (next && 'event' in next.item) next.item.next = true;
  return items.map(one => one.item);
}

/**
 * Home's Today row for an event starting today at a time — `TodayPlanCard`'s
 * rule: the card is a clock, so an all-day event has no row. No `eventId`:
 * that is `TodayRow`'s fourth, inert branch; Home wraps it in the press that
 * opens the panel, so no Google menu can ever answer for it.
 */
export function eventTodayRow(event: LocalEvent, today: string, clock: (time: string) => string, next = false): TodayPlanRowShape | null {
  if (event.time === null || event.start !== today) return null;
  return {
    type: 'ics', title: titleOf(event), time: clock(event.time), minutes: event.minutes ?? 0, done: false, muted: false, next,
    glyph: 'fa-calendar', repeats: false, taskId: null, canEdit: false, taskType: '', blockId: null, blockOpenUrl: null,
    blockFocusUrl: null, blockTask: null, blockTaskDo: false, blockTaskTime: false, blockRepeat: null, eventId: null,
    eventUrl: null, url: null, menued: false,
  };
}
