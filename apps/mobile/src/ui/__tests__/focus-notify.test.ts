/**
 * `focus-notify.ts` — D17–D19's two fixed-id banners plus Android's Live
 * Update (`modules/focus-live`, stubbed the way `focusLiveUpdate.test.ts`
 * stubs it), driven against a real store (`freshDb`, `saveFocusRun`) and a
 * stubbed `expo-notifications` that just records what was called.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { fixedClock } from '@piju/core/when/clock';
import { saveFocusRun } from '@piju/core/store/store';
import { startRun } from '@piju/core/when/focusRun';
import { reconcileRun } from '@piju/core/actions/write';
import { focusLabels } from '@piju/ui/focus-labels';
import type { Db } from '@piju/core/store/db';

const platform = vi.hoisted(() => ({ OS: 'ios' as 'ios' | 'android' }));

vi.mock('react-native', () => ({ Platform: platform }));

const notifications = vi.hoisted(() => ({
  scheduled: [] as { identifier: string; content: unknown; trigger: unknown }[],
  cancelled: [] as string[],
  dismissed: [] as string[],
  channels: [] as string[],
}));

vi.mock('expo-notifications', () => ({
  setNotificationChannelAsync: vi.fn(async (id: string) => { notifications.channels.push(id); return null; }),
  scheduleNotificationAsync: vi.fn(async (request: { identifier: string; content: unknown; trigger: unknown }) => {
    notifications.scheduled = notifications.scheduled.filter((one) => one.identifier !== request.identifier);
    notifications.scheduled.push(request);

    return request.identifier;
  }),
  cancelScheduledNotificationAsync: vi.fn(async (id: string) => { notifications.cancelled.push(id); }),
  dismissNotificationAsync: vi.fn(async (id: string) => { notifications.dismissed.push(id); }),
  AndroidImportance: { HIGH: 6 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

const live = vi.hoisted(() => ({ show: vi.fn(), end: vi.fn() }));

import { cancelFocus, scheduleFocus, syncFocusNotifications } from '../focus-notify';

const TENANT = 1;
const CLOCK = fixedClock('2026-09-23');
const LABELS = focusLabels('en');

let db: Db;

const seed = async (): Promise<void> => {
  db = await freshDb();
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (?, 10, 'Board', 'team')", [TENANT]);
  await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (?, 100, 10, 'Task', 'task', 'medium')", [TENANT]);
};

beforeEach(async () => {
  platform.OS = 'ios';
  // `scheduledToken` is module state with no reset export of its own; a
  // cancel is the ordinary way to clear it, so each test starts as a fresh
  // process would — nothing believed scheduled.
  await cancelFocus();
  notifications.scheduled = [];
  notifications.cancelled = [];
  notifications.dismissed = [];
  notifications.channels = [];
  live.show.mockClear();
  live.end.mockClear();
  // `modules/focus-live` reads this at each call (its own docblock) — no `vi.mock`/`resetModules` needed.
  (globalThis as { expo?: unknown }).expo = { modules: { PijuFocusLive: live } };
});

afterEach(() => {
  vi.useRealTimers();
});

it('schedules both DATE banners by their fixed ids, with ids-only data', async () => {
  await seed();

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await scheduleFocus(run, LABELS, 'Task');

  const ids = notifications.scheduled.map((one) => one.identifier);

  expect(ids).toEqual(expect.arrayContaining(['piju.focus.run', 'piju.focus.break']));

  const runNotice = notifications.scheduled.find((one) => one.identifier === 'piju.focus.run')!;

  expect(runNotice.content).toMatchObject({ body: LABELS.focusTimerDone, data: { event: 'focus', task_id: 100 } });
  expect((runNotice.content as { data: Record<string, unknown> }).data).not.toHaveProperty('title');
});

it('skips the break banner when there is no break (D17)', async () => {
  await seed();

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 0, now: Date.now() });

  await scheduleFocus(run, LABELS, 'Task');

  expect(notifications.scheduled.some((one) => one.identifier === 'piju.focus.break')).toBe(false);
});

it('cancels both banners and dismisses the sticky one', async () => {
  await cancelFocus();

  expect(notifications.cancelled).toEqual(expect.arrayContaining(['piju.focus.run', 'piju.focus.break']));
  expect(notifications.dismissed).toContain('piju.focus.sticky');
});

it('posts the Android Live Update on schedule, with the title, both phase words, the bounds and the stop label — and does nothing on iOS', async () => {
  await seed();

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await scheduleFocus(run, LABELS, 'Task');
  expect(live.show).not.toHaveBeenCalled();

  platform.OS = 'android';
  await scheduleFocus(run, LABELS, 'Task');

  expect(live.show).toHaveBeenCalledWith(
    'Task', LABELS.focusTimerFocusPhase, LABELS.focusTimerBreakPhase, run.focusEndsAt, run.breakEndsAt, LABELS.focusTimerStop, run.clientToken,
  );
  // The expo sticky an older build posted is dismissed, not scheduled.
  expect(notifications.dismissed).toContain('piju.focus.sticky');
  expect(notifications.scheduled.some((one) => one.identifier === 'piju.focus.sticky')).toBe(false);
  expect(notifications.channels).toContain('focus');
});

it('ends the Android Live Update on every clear, alongside dismissing the pre-patch sticky id', async () => {
  await seed();
  platform.OS = 'android';

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await scheduleFocus(run, LABELS, 'Task');
  live.end.mockClear();
  notifications.dismissed = [];

  await cancelFocus();

  expect(live.end).toHaveBeenCalledTimes(1);
  expect(notifications.dismissed).toContain('piju.focus.sticky');
});

it('falls back to the pre-patch expo sticky on an Android binary built before the Live Update module', async () => {
  await seed();
  platform.OS = 'android';
  // The old-binary case: `PijuFocusLive` is absent, as on a build made before `modules/focus-live` shipped.
  (globalThis as { expo?: unknown }).expo = { modules: {} };

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await scheduleFocus(run, LABELS, 'Task');

  expect(live.show).not.toHaveBeenCalled();

  const sticky = notifications.scheduled.find((one) => one.identifier === 'piju.focus.sticky');

  expect(sticky).toBeTruthy();
  expect((sticky!.content as { sticky: boolean }).sticky).toBe(true);
});

it('syncFocusNotifications cancels when the run is gone (settle, sign-out, forgetWorkspace)', async () => {
  await seed();
  platform.OS = 'android';

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await scheduleFocus(run, LABELS, 'Task');
  notifications.cancelled = [];
  notifications.dismissed = [];

  // The store never held a run for this call — the sign-out/forgetWorkspace case.
  await syncFocusNotifications(db, Date.now(), null, LABELS);

  expect(notifications.cancelled).toEqual(expect.arrayContaining(['piju.focus.run', 'piju.focus.break']));
  expect(notifications.dismissed).toContain('piju.focus.sticky');
});

it('reposts the Android Live Update when reconcileRun answers "phase" (the break boundary)', async () => {
  await seed();
  platform.OS = 'android';

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() - 25 * 60_000 });

  await saveFocusRun(db, run);
  await scheduleFocus(run, LABELS, 'Task');
  live.show.mockClear();

  const answer = await reconcileRun(db, CLOCK, Date.now(), LABELS.focusTimerNote);

  expect(answer).toBe('phase');

  await syncFocusNotifications(db, Date.now(), answer, LABELS);

  expect(live.show).toHaveBeenCalledWith(
    'Task', LABELS.focusTimerFocusPhase, LABELS.focusTimerBreakPhase, run.focusEndsAt, run.breakEndsAt, LABELS.focusTimerStop, run.clientToken,
  );
});

it('ends (never reposts) the Android Live Update once the run is over', async () => {
  await seed();
  platform.OS = 'android';

  // Both phases already elapsed: `activityProps`/`phaseAt` read this run as 'over'.
  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() - 60 * 60_000 });

  await scheduleFocus(run, LABELS, 'Task');

  expect(live.end).toHaveBeenCalled();
  expect(live.show).not.toHaveBeenCalled();
});

it('a fresh launch reposts the Android Live Update for a live run it has not seen before, without touching the two banners', async () => {
  await seed();
  platform.OS = 'android';

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);
  // Nothing scheduled yet in THIS process — as after a kill and relaunch.

  await syncFocusNotifications(db, Date.now(), null, LABELS);

  expect(live.show).toHaveBeenCalledTimes(1);
  expect(notifications.scheduled.some((one) => one.identifier === 'piju.focus.run')).toBe(false);
  expect(notifications.cancelled).toHaveLength(0);
});

it('does nothing more once the Live Update has already been posted for this run and nothing changed', async () => {
  await seed();
  platform.OS = 'android';

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);
  await syncFocusNotifications(db, Date.now(), null, LABELS);
  live.show.mockClear();

  await syncFocusNotifications(db, Date.now(), null, LABELS);

  expect(live.show).not.toHaveBeenCalled();
});

it('a cancelFocus racing a sync in flight wins: no repost for a run it just settled (generation guard)', async () => {
  await seed();
  platform.OS = 'android';

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);
  // Nothing scheduled yet in THIS process (`scheduledToken` is null), so the
  // sync below takes the repost branch — exactly the cold-launch shape a
  // Stop tapped on the Live Update (`stopRun` → `cancelFocus`) can race.
  const syncing = syncFocusNotifications(db, Date.now(), null, LABELS);

  // `cancelFocus` bumps `generation` synchronously, before its own first
  // await — this lands in the gap while `syncing` is still awaiting the
  // store read, exactly like the race it is meant to catch.
  await cancelFocus();
  await syncing;

  expect(live.show).not.toHaveBeenCalled();
});

it('a cancelFocus racing between the store read and the title lookup also drops the repost (generation guard)', async () => {
  await seed();
  platform.OS = 'android';

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await saveFocusRun(db, run);

  const gate: { release: (() => void) | null } = { release: null };
  const originalGet = db.get.bind(db);
  let getCalls = 0;

  // `storedFocusRun` itself calls `db.get` once (the run row) before this
  // function's own second call (the title lookup) — gate only the SECOND,
  // so `cancelFocus` can land strictly BETWEEN them, proving the guard
  // placed after THIS await (not only the one before it) catches the race.
  vi.spyOn(db, 'get').mockImplementation(async (...args: Parameters<typeof originalGet>) => {
    getCalls += 1;

    if (getCalls === 2) await new Promise<void>((resolve) => { gate.release = () => resolve(); });

    return originalGet(...args);
  });

  const syncing = syncFocusNotifications(db, Date.now(), null, LABELS);

  await vi.waitFor(() => expect(gate.release).not.toBeNull());
  await cancelFocus();
  gate.release!();
  await syncing;

  expect(live.show).not.toHaveBeenCalled();
});

it('costs nothing when there is no run and nothing was ever scheduled (state.tsx calls this on every revision)', async () => {
  await seed();

  // No `scheduleFocus`/`syncFocusNotifications` has ever run in this process:
  // `scheduledToken` is still null, and the store never held a run.
  await syncFocusNotifications(db, Date.now(), null, LABELS);

  expect(notifications.cancelled).toHaveLength(0);
  expect(notifications.dismissed).toHaveLength(0);
});

it('still cancels for real when something WAS scheduled and the run vanished without going through cancelFocus (sign-out, forgetWorkspace)', async () => {
  await seed();

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  await scheduleFocus(run, LABELS, 'Task'); // scheduledToken is now set
  notifications.cancelled = [];
  notifications.dismissed = [];

  // The row is gone, but nothing called cancelFocus for it.
  await syncFocusNotifications(db, Date.now(), null, LABELS);

  expect(notifications.cancelled).toEqual(expect.arrayContaining(['piju.focus.run', 'piju.focus.break']));
  expect(notifications.dismissed).toContain('piju.focus.sticky');
});

it('a cancel that lands mid-schedule undoes the whole schedule (generation guard, D5.5)', async () => {
  await seed();
  platform.OS = 'android'; // so `scheduleFocus` actually awaits `setNotificationChannelAsync` first

  const run = startRun({ tenantId: TENANT, taskId: 100, minutes: 25, breakMinutes: 5, now: Date.now() });

  const gate: { release: (() => void) | null } = { release: null };
  const notifMod = await import('expo-notifications');

  vi.mocked(notifMod.setNotificationChannelAsync).mockImplementationOnce(async (id: string) => {
    await new Promise<void>((resolve) => { gate.release = () => resolve(); });
    notifications.channels.push(id);

    return null;
  });

  const scheduling = scheduleFocus(run, LABELS, 'Task');

  await Promise.resolve(); // let scheduleFocus reach the gated `ensureChannel` await
  await Promise.resolve();

  await cancelFocus(); // Stop, racing ahead of the schedule still in flight

  gate.release?.();
  await scheduling;

  // scheduleFocus saw the generation move and undid itself: neither banner
  // was ever scheduled for a run that no longer exists.
  expect(notifications.scheduled.some((one) => one.identifier === 'piju.focus.run')).toBe(false);
  expect(notifications.scheduled.some((one) => one.identifier === 'piju.focus.break')).toBe(false);
});
