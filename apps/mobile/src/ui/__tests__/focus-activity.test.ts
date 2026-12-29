/**
 * `focus-notify.ts`'s Live Activity wiring (D21): started at Start, updated at
 * the break, ended `'immediate'` on every settle, and a leftover from a killed
 * process ended or updated at launch — against a real store and a stubbed
 * `expo-widgets` factory. Android, and an iOS binary without the native
 * module, touch nothing.
 */
import { beforeEach, expect, it, vi } from 'vitest';

import { reconcileRun } from '@piju/core/actions/write';
import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import { saveFocusRun } from '@piju/core/store/store';
import { fixedClock } from '@piju/core/when/clock';
import { startRun } from '@piju/core/when/focusRun';
import { focusLabels } from '@piju/ui/focus-labels';

const platform = vi.hoisted(() => ({ OS: 'ios' as 'ios' | 'android' }));

vi.mock('react-native', () => ({ Platform: platform }));

vi.mock('expo-notifications', () => ({
  setNotificationChannelAsync: vi.fn(async () => null),
  scheduleNotificationAsync: vi.fn(async () => 'id'),
  cancelScheduledNotificationAsync: vi.fn(async () => {}),
  dismissNotificationAsync: vi.fn(async () => {}),
  AndroidImportance: { HIGH: 6 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

type Props = { title: string; focusWord: string; breakWord: string; start: number; focusEnds: number; breakEnds: number };
type Instance = { props: Props; update: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };

const widgets = vi.hoisted(() => {
  const state = {
    live: [] as Instance[],
    started: [] as Props[],
    staleDates: [] as (Date | undefined)[],
    urls: [] as (string | undefined)[],
    instance: (props: Props): Instance => {
      const one: Instance = {
        props,
        update: vi.fn(async (next: Props) => { one.props = next; }),
        end: vi.fn(async () => { state.live = state.live.filter((other) => other !== one); }),
      };

      state.live.push(one);

      return one;
    },
  };

  return state;
});

vi.mock('expo-widgets', () => ({
  createLiveActivity: () => ({
    start: (props: Props, url?: string, staleDate?: Date) => {
      widgets.started.push(props);
      widgets.urls.push(url);
      widgets.staleDates.push(staleDate);

      return widgets.instance(props);
    },
    getInstances: () => [...widgets.live],
  }),
}));
vi.mock('@expo/ui/swift-ui', () => ({}));
vi.mock('@expo/ui/swift-ui/modifiers', () => ({}));

const TENANT = 1;
const CLOCK = fixedClock('2026-09-23');
const LABELS = focusLabels('en');
const expoGlobal = globalThis as { expo?: { modules?: Record<string, unknown> } };

let db: Db;
let notify: typeof import('../focus-notify');

beforeEach(async () => {
  platform.OS = 'ios';
  expoGlobal.expo = { modules: { ExpoWidgets: {} } };
  widgets.live = [];
  widgets.started = [];
  widgets.staleDates = [];
  widgets.urls = [];
  // A fresh module each test is a fresh process: nothing scheduled, leftovers unchecked.
  vi.resetModules();
  notify = await import('../focus-notify');
  db = await freshDb();
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 10, 'Board', 'team')", [TENANT]);
  await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, 100, 10, 'Task', 'task', 'medium')", [TENANT]);
});

const OLD: Props = { title: 'Old', focusWord: 'Focus', breakWord: 'Break', start: 0, focusEnds: 1, breakEnds: 2 };

const TITLE = 'Task';

/** The task's title (the owner's reversal of D21) and both phases' words and bounds. */
const bothPhases = (run: Awaited<ReturnType<typeof liveRun>>): Props => ({
  title: TITLE,
  focusWord: LABELS.focusTimerFocusPhase,
  breakWord: LABELS.focusTimerBreakPhase,
  start: run.startedAt,
  focusEnds: run.focusEndsAt,
  breakEnds: run.breakEndsAt,
});

const liveRun = async (startedAt = Date.now()) => {
  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: startedAt });

  await saveFocusRun(db, run);

  return run;
};

it('Start starts one activity with the title and both phases, ending a stale one first', async () => {
  const stale = widgets.instance(OLD);
  const run = await liveRun();

  await notify.scheduleFocus(run, LABELS, TITLE);

  expect(stale.end).toHaveBeenCalledWith('immediate');
  expect(widgets.started).toEqual([bothPhases(run)]);
  expect(widgets.live).toHaveLength(1);
});

it('Start sets the staleDate to the focus end, so a locked phone flips to the break with no JS running', async () => {
  const run = await liveRun();

  await notify.scheduleFocus(run, LABELS, TITLE);

  expect(widgets.staleDates).toEqual([new Date(run.focusEndsAt)]);
  // A tap on the activity opens Focus (`focusLink.ts`).
  expect(widgets.urls).toEqual(['piju://focus']);
  expect(Object.keys(widgets.started[0] ?? {}).sort()).toEqual(['breakEnds', 'breakWord', 'focusEnds', 'focusWord', 'start', 'title']);
});

it('a leftover whose end rejects does not stop Start from starting the new activity', async () => {
  const stuck = widgets.instance(OLD);

  stuck.end.mockRejectedValueOnce(new Error('gone'));
  const run = await liveRun();

  await notify.scheduleFocus(run, LABELS, TITLE);

  expect(widgets.started).toEqual([bothPhases(run)]);
});

it('every settle (Stop, Done, Not now, Show me another all call cancelFocus) ends the activity immediately', async () => {
  await notify.scheduleFocus(await liveRun(), LABELS, TITLE);
  const [started] = widgets.live;

  await notify.cancelFocus();

  expect(started?.end).toHaveBeenCalledWith('immediate');
  expect(widgets.live).toEqual([]);
});

it('a reconcile that settles the run (D16, or its time ran out) ends the activity', async () => {
  await notify.scheduleFocus(await liveRun(), LABELS, TITLE);
  const [started] = widgets.live;
  const later = Date.now() + 31 * 60_000;
  const answer = await reconcileRun(db, CLOCK, later, LABELS.focusTimerNote);

  expect(answer).toBe('settled');
  await notify.syncFocusNotifications(db, later, answer, LABELS);

  expect(started?.end).toHaveBeenCalledWith('immediate');
  expect(widgets.live).toEqual([]);
});

it('at the break, a live app re-sends both phases, stale from the break end', async () => {
  const run = await liveRun(Date.now() - 26 * 60_000);

  await notify.scheduleFocus(run, LABELS, TITLE);
  const [started] = widgets.live;

  await notify.syncFocusNotifications(db, Date.now(), 'phase', LABELS);

  expect(started?.update).toHaveBeenCalledWith(bothPhases(run), new Date(run.breakEndsAt));
});

it('launch with no run left ends an activity a killed process left behind', async () => {
  const leftover = widgets.instance(OLD);

  await notify.syncFocusNotifications(db, Date.now(), null, LABELS);

  expect(leftover.end).toHaveBeenCalledWith('immediate');
});

it('launch with the run still live updates the leftover to the run', async () => {
  const leftover = widgets.instance(OLD);
  const run = await liveRun(Date.now() - 26 * 60_000);

  await notify.syncFocusNotifications(db, Date.now(), null, LABELS);

  expect(leftover.update).toHaveBeenCalledWith(bothPhases(run), new Date(run.breakEndsAt));
  expect(leftover.end).not.toHaveBeenCalled();
});

it('touches nothing on Android, nor on an iOS binary built without expo-widgets', async () => {
  const leftover = widgets.instance(OLD);

  for (const setup of [() => { platform.OS = 'android'; }, () => { platform.OS = 'ios'; expoGlobal.expo = undefined; }]) {
    setup();
    vi.resetModules();
    notify = await import('../focus-notify');

    await notify.scheduleFocus(await liveRun(), LABELS, TITLE);
    await notify.syncFocusNotifications(db, Date.now(), 'phase', LABELS);
    await notify.cancelFocus();
  }

  expect(widgets.started).toEqual([]);
  expect(leftover.update).not.toHaveBeenCalled();
  expect(leftover.end).not.toHaveBeenCalled();
});
