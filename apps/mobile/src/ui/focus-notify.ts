/**
 * Local notifications for a live Focus run (D17–D19).
 *
 * ⚠️ TWO FIXED IDS, NEVER A THIRD. `piju.focus.run` and `piju.focus.break` are
 * the DATE-triggered banners a phone that is asleep or killed still gets, set
 * once at Start (`scheduleFocus`) and left alone after that — the OS holds
 * them regardless of whether this process is alive. A relaunch must not
 * reschedule them from the run's original deadlines, or a phone that opens
 * mid-break would re-fire "Run finished" out of nowhere. What a relaunch or a
 * foreground DOES own is Android's sticky notification (`piju.focus.sticky`,
 * D19): unlike the two banners it is not delivered by the OS on its own, it is
 * this file re-posting the same fixed id with the current phase's end time,
 * and it can be swiped away or go stale after a kill, which is why the next
 * launch reposts it rather than trusting it survived. Since the Live Update
 * module (`modules/focus-live`) that sticky is Android's own chronometer
 * notification — promoted to a status-bar chip on Android 16+ — which flips
 * itself to the break with no JS running; `piju.focus.sticky` is only
 * dismissed now, for a phone still showing one from an older build.
 *
 * ⚠️ PAYLOAD IS `{event: 'focus', task_id}`, IDS ONLY — see `push.ts`'s own
 * docblock on why a lock-screen notification never carries a title.
 *
 * iOS's Live Activity (D21, `../live/FocusActivity.tsx`) rides the same three
 * entry points: started by `scheduleFocus`, ended `'immediate'` by every
 * clear, and re-sent (break, or a leftover found at launch) by
 * `syncFocusNotifications` (which reads the title from the stored task). It
 * shows the task's title (owner, 2026-09-23, reversing D21's "never the
 * title"; the banners above still carry ids only), and carries BOTH phases'
 * bounds with a staleDate of the current phase's end, so the system flips it
 * to the break on a locked phone with no JS running. Past the break's end it
 * reads 0:00 until the next launch ends it; the banner carries the news.
 */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { LiveActivityFactory } from 'expo-widgets';

import type { Db } from '@piju/core/store/db';
import { storedFocusRun } from '@piju/core/store/store';
import { phaseAt, type FocusRun } from '@piju/core/when/focusRun';
import { clockLabel } from '@piju/core/when/format';
import type { focusLabels } from '@piju/ui/focus-labels';

import { endFocusLiveUpdate, isFocusLiveAvailable, showFocusLiveUpdate } from '../../modules/focus-live';

import type { FocusActivityProps } from '../live/FocusActivity';
import { FOCUS_URL } from '../live/focusLink';

type FocusLabels = ReturnType<typeof focusLabels>;

/** The two timed banners' ids — exported so `push.ts` can hide THEM by id (never the sticky) while the Focus screen is mounted. */
export const FOCUS_RUN_ID = 'piju.focus.run';
export const FOCUS_BREAK_ID = 'piju.focus.break';
const FOCUS_STICKY_ID = 'piju.focus.sticky';
const ANDROID_CHANNEL = 'focus';

/** What this process last scheduled notifications for — ponytail: in-memory only, see the file docblock for why a relaunch does not need it seeded. */
let scheduledToken: string | null = null;

/**
 * Bumped by every {@link cancelFocus}, and checked by {@link scheduleFocus}
 * after each of its own awaits. `scheduleFocus` is several native calls deep
 * (a permission ask happens before it, in `FocusScreen`) — Stop pressed
 * during any of them settles the run and calls `cancelFocus` while the
 * schedule is still in flight, and without this the schedule would finish
 * afterwards and leave banners running for a run that no longer exists.
 */
let generation = 0;

const swallow = (): void => {};

let activityFactory: Promise<LiveActivityFactory<FocusActivityProps> | null> | null = null;
/** Whether this process has looked for an activity a previous one left behind. */
let leftoversChecked = false;

/**
 * The Live Activity factory, or null: Android and web have none, and neither
 * has an iOS binary built before `expo-widgets` (a peer's dev client on a
 * shared Metro) — importing it there would throw at `requireNativeModule`,
 * so the module is loaded lazily, and only once the native side is known to
 * exist. The deployment target (16.4) already rules out iOS < 16.2.
 */
function focusActivity(): Promise<LiveActivityFactory<FocusActivityProps> | null> {
  const native = (globalThis as { expo?: { modules?: Record<string, unknown> } }).expo?.modules?.ExpoWidgets;

  if (Platform.OS !== 'ios' || !native) return Promise.resolve(null);

  activityFactory ??= import('../live/FocusActivity').then((module) => module.default, () => null);

  return activityFactory;
}

/** Both phases' words and bounds, and the task's title (owner, reversing D21). Null once the run is over. */
function activityProps(run: FocusRun, title: string, now: number, labels: FocusLabels): FocusActivityProps | null {
  if (phaseAt(run, now) === 'over') return null;

  return {
    title,
    focusWord: labels.focusTimerFocusPhase,
    breakWord: labels.focusTimerBreakPhase,
    start: run.startedAt,
    focusEnds: run.focusEndsAt,
    breakEnds: run.breakEndsAt,
  };
}

/**
 * `'start'` ends whatever is live and starts one for `run`; `'update'` moves
 * the live ones to `run`'s current phase, or ends them when there is none.
 * Swallowed throughout: Live Activities switched off in Settings make
 * `start` throw, and that is a worse lock screen, never a failed run.
 */
async function showActivity(
  run: FocusRun | null, title: string, labels: FocusLabels | null, mode: 'start' | 'update'
): Promise<void> {
  const factory = await focusActivity();

  if (!factory) return;

  try {
    const props = run && labels ? activityProps(run, title, Date.now(), labels) : null;
    const live = factory.getInstances();
    // The current phase's end, never a past date: a past staleDate at start drew nothing on the simulator.
    const staleDate = run ? new Date(Date.now() < run.focusEndsAt ? run.focusEndsAt : run.breakEndsAt) : undefined;

    if (props && mode === 'update') {
      await Promise.all(live.map((one) => one.update(props, staleDate)));

      return;
    }

    // Settled, not all: one leftover that fails to end must not cost the new run its activity.
    await Promise.allSettled(live.map((one) => one.end('immediate')));

    if (props && mode === 'start') factory.start(props, FOCUS_URL, staleDate);
  } catch {
    // See the docblock: the run goes on without it.
  }
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;

  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
    name: 'Focus',
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/** `24h` or `12h` (plan D9) — the device's own local hour and minute, drawn the reader's way rather than by `Intl`'s own clock options. */
function clockTime(at: number, clock: '24h' | '12h'): string {
  const on = new Date(at);
  const hhmm = `${String(on.getHours()).padStart(2, '0')}:${String(on.getMinutes()).padStart(2, '0')}`;

  return clockLabel(hhmm, clock);
}

/** The pre-Live-Update sticky (D19), for an Android binary built before `modules/focus-live` shipped. */
async function postStickyLegacy(run: FocusRun, now: number, labels: FocusLabels, clock: '24h' | '12h'): Promise<void> {
  const phase = phaseAt(run, now);

  if (phase === 'over') {
    await Notifications.dismissNotificationAsync(FOCUS_STICKY_ID).catch(swallow);

    return;
  }

  await ensureChannel();

  const endsAt = phase === 'focus' ? run.focusEndsAt : run.breakEndsAt;
  const body = (phase === 'focus' ? labels.mobileFocusUntil : labels.mobileBreakUntil).replaceAll(':time', clockTime(endsAt, clock));

  await Notifications.scheduleNotificationAsync({
    identifier: FOCUS_STICKY_ID,
    content: { title: labels.focus, body, sticky: true, data: { event: 'focus', task_id: run.taskId } },
    trigger: { channelId: ANDROID_CHANNEL },
  });
}

/** Android's Live Update for the CURRENT phase (D19): the system counts it down and flips to the break. A no-op elsewhere; falls back to {@link postStickyLegacy} on a binary built before `modules/focus-live`. */
async function postSticky(run: FocusRun, now: number, labels: FocusLabels, title: string, clock: '24h' | '12h'): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (!isFocusLiveAvailable()) return postStickyLegacy(run, now, labels, clock);

  // The expo sticky an older build posted: the Live Update replaces it.
  await Notifications.dismissNotificationAsync(FOCUS_STICKY_ID).catch(swallow);

  const props = activityProps(run, title, now, labels);

  if (!props) return endFocusLiveUpdate();

  await ensureChannel();
  showFocusLiveUpdate({ ...props, stopLabel: labels.focusTimerStop, runToken: run.clientToken });
}

/**
 * Start: the two DATE banners plus Android's channel and initial sticky.
 * Fixed ids, so a second run started while an earlier one's were still
 * scheduled simply replaces them — there is never a third notification.
 */
export async function scheduleFocus(run: FocusRun, labels: FocusLabels, title: string, clock: '24h' | '12h' = '24h'): Promise<void> {
  const mine = generation;
  const stale = (): boolean => mine !== generation;

  await showActivity(run, title, labels, 'start');
  if (stale()) return clearNotifications();

  await ensureChannel();
  if (stale()) return clearNotifications();

  const channelId = Platform.OS === 'android' ? ANDROID_CHANNEL : undefined;

  await Notifications.scheduleNotificationAsync({
    identifier: FOCUS_RUN_ID,
    content: { title: labels.focus, body: labels.focusTimerDone, data: { event: 'focus', task_id: run.taskId } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: run.focusEndsAt, channelId },
  });
  if (stale()) return clearNotifications();

  // No break, or it collapses onto the run's own end (D17): nothing to schedule.
  if (run.breakMinutes > 0 && run.breakEndsAt !== run.focusEndsAt) {
    await Notifications.scheduleNotificationAsync({
      identifier: FOCUS_BREAK_ID,
      content: { title: labels.focus, body: labels.focusTimerBreakOver, data: { event: 'focus', task_id: run.taskId } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: run.breakEndsAt, channelId },
    });
  } else {
    await Notifications.cancelScheduledNotificationAsync(FOCUS_BREAK_ID).catch(swallow);
  }
  if (stale()) return clearNotifications();

  await postSticky(run, Date.now(), labels, title, clock);
  if (stale()) return clearNotifications();

  scheduledToken = run.clientToken;
}

/** The native calls `cancelFocus` and a stale `scheduleFocus` both need, without touching {@link generation} a second time. */
async function clearNotifications(): Promise<void> {
  scheduledToken = null;
  endFocusLiveUpdate();

  await Promise.all([
    showActivity(null, '', null, 'update'),
    Notifications.cancelScheduledNotificationAsync(FOCUS_RUN_ID).catch(swallow),
    Notifications.cancelScheduledNotificationAsync(FOCUS_BREAK_ID).catch(swallow),
    Notifications.dismissNotificationAsync(FOCUS_STICKY_ID).catch(swallow),
  ]);
}

/** Settle: cancel both banners by id and dismiss the sticky one. Safe to call with nothing scheduled. */
export async function cancelFocus(): Promise<void> {
  generation += 1;
  await clearNotifications();
}

/**
 * What every reconcile caller shares (D17's wiring note): given the answer a
 * `reconcileRun` just gave (or the one `useFocusTimer` already gave the
 * screen), bring the notifications up to date with the stored run.
 *
 * - No stored run (settled, gone, or cleared by a sign-out/`forgetWorkspace`
 *   that emptied `focus_run` directly, without going through `cancelFocus`)
 *   → cancel everything, but only when {@link scheduledToken} says this
 *   process believes something is still out there to cancel. `state.tsx`
 *   calls this on EVERY revision (a sync, a keystroke, a sign-out) so that a
 *   sign-out or `forgetWorkspace` is always caught; without this guard that
 *   would mean three native calls on every one of them, forever, for the
 *   overwhelmingly common case where Focus was never touched this session.
 * - A run this process has not seen yet (a fresh launch or foreground finding
 *   one already live) or `'phase'` (focus just crossed into break) → repost
 *   the sticky notification so Android shows the current phase's end time.
 * - Otherwise, nothing to do — the two DATE banners were set once at Start
 *   and need no upkeep from here.
 */
export async function syncFocusNotifications(
  db: Db, now: number, answer: 'settled' | 'phase' | null, labels: FocusLabels, clock: '24h' | '12h' = '24h'
): Promise<void> {
  // ⚠️ THE SAME GENERATION GUARD `scheduleFocus` USES. A cold-launch sync and
  // a Stop tapped from the Live Update (`stopRun` → `cancelFocus`) can race:
  // both read the store at once, and without this a `cancelFocus` that lands
  // in the gap would still be followed by this call reposting the Live
  // Update (and rearming Android's break alarm) for a run that was just
  // settled.
  const mine = generation;
  const stale = (): boolean => mine !== generation;

  const run = await storedFocusRun(db, now);
  const firstLook = !leftoversChecked;

  leftoversChecked = true;

  if (stale()) return;

  if (run === null) {
    if (scheduledToken !== null) {
      await cancelFocus();
    } else if (firstLook) {
      // Launch: an activity a killed process left behind, for a run now over.
      await showActivity(null, '', null, 'update');
    }

    return;
  }

  if (answer === 'phase' || scheduledToken !== run.clientToken) {
    scheduledToken = run.clientToken;
    const task = await db.get<{ title: string }>('select title from tasks where tenant_id = ? and id = ?', [run.tenantId, run.taskId]);

    if (stale()) return;

    await Promise.all([postSticky(run, now, labels, task?.title ?? '', clock), showActivity(run, task?.title ?? '', labels, 'update')]);
  }
}
