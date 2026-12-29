/**
 * Task reminders rung by the phone itself, from data it already holds — so a
 * reminder rings on time with no signal. Server push stays as the fallback
 * for a change this phone has not pulled yet. See
 * dev-docs/2026-09-25-phone-local-reminders.md.
 *
 * ⚠️ THE IDENTIFIER IS THE SERVER'S TAG (`piju.r.<t>.<epoch>`). The phone
 * reports the tags it holds; the server skips its push to this device for
 * those, and the platform collapses a local copy and a push with the same tag
 * into one entry when both arrive.
 *
 * ⚠️ `focus-notify.ts`'s shape: a generation guard for `cancelReminders`
 * racing a plan in flight, the Android channel set before scheduling, DATE
 * triggers. Plans run one at a time (a promise chain), because every revision
 * asks for one.
 */

import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import type { Db } from '@piju/core/store/db';
import { wantedReminders } from '@piju/core/store/reminders';
import { readMark, storedReminderSettings, writeMark } from '@piju/core/store/store';

import { canScheduleExactAlarms, openExactAlarmSettings } from '../../modules/exact-alarms';
import { isDevBuild } from './dev-build';

const PREFIX = 'piju.r.';
const ANDROID_CHANNEL = 'reminders';
export const REMINDER_PLAN_MARK = 'reminder_plan';
/** A fired tag stays reported this long: past the server's 120-minute catch-up window. */
const FIRED_FOR_MS = 3 * 60 * 60 * 1000;
/** A report older than this is sent again even unchanged: the server trusts one for 48 h. */
const REPORT_FRESH_MS = 24 * 60 * 60 * 1000;
/** `POST /api/v1/devices/push` takes at most this many tags. */
const REPORT_MAX = 200;

export interface ReminderLabels {
  /** `notify_event_reminder` — the push's own title, so a collapsed pair reads the same. */
  title: string;
  /** `mobile_reminder_channel`. */
  channel: string;
}

interface Plan {
  /** `[tag, epoch ms]` of every reminder scheduled at the last plan. */
  wanted: [string, number][];
  /** Scheduled tags whose instant has passed within {@link FIRED_FOR_MS}. */
  fired: [string, number][];
  /** What the server should be told this phone holds. */
  report: string[];
  /** The last report the server took (a 2xx), or null for never. */
  reported: string[] | null;
  /** When the server took it, epoch ms. */
  reportedAt?: number;
}

let generation = 0;
let queue: Promise<unknown> = Promise.resolve();
/** Android: the first plan of a JS process re-schedules everything (see {@link plan}). */
let forcedThisProcess = false;
let lastExact: boolean | null = null;

async function readPlan(db: Db): Promise<Plan | null> {
  const raw = await readMark(db, REMINDER_PLAN_MARK);

  return raw ? JSON.parse(raw) as Plan : null;
}

const same = (a: readonly string[] | null | undefined, b: readonly string[] | null | undefined): boolean =>
  !!a && !!b && a.length === b.length && [...a].sort().every((tag, i) => tag === [...b].sort()[i]);

/** What makes a scheduled entry current: its tag, body and the ids it carries. */
function keyOf(identifier: string, title: string, body: string | null | undefined, data: Record<string, unknown> | null | undefined): string {
  return [identifier, title, body ?? '', String(data?.task_id ?? ''), String(data?.client_token ?? '')].join('|');
}

/**
 * Bring the scheduled `piju.r.*` notifications in line with what the store
 * says, and write down what to report. Serialised; never throws.
 *
 * ⚠️ ANDROID RE-SCHEDULES EVERYTHING on its first plan of a process and on
 * any flip of the exact-alarm grant (`force` too). A force-stop or a revoke
 * clears AlarmManager but not expo's own record of what is scheduled, so a
 * diff alone would see everything as present, report it, and the server
 * would skip a push nothing is left to replace.
 */
export function planReminders(db: Db, labels: ReminderLabels, options: { force?: boolean; now?: number } = {}): Promise<void> {
  const run = queue.then(() => plan(db, labels, options)).catch(() => {});

  queue = run;

  return run;
}

async function plan(db: Db, labels: ReminderLabels, { force = false, now = Date.now() }: { force?: boolean; now?: number }): Promise<void> {
  const mine = generation;
  const stale = (): boolean => mine !== generation;

  // PiJu Dev pairs with the release app on one phone; only the release build
  // arms local reminders, or both would ring for the same one (dev-build.ts).
  // `wanted` empty makes the diff below cancel any already armed.
  const granted = !isDevBuild() && (await Notifications.getPermissionsAsync()).granted;
  const wanted = granted ? await wantedReminders(db, now) : [];
  const exact = canScheduleExactAlarms();

  if (Platform.OS === 'android' && (!forcedThisProcess || (lastExact !== null && lastExact !== exact))) {
    force = true;
  }

  const scheduled = (await Notifications.getAllScheduledNotificationsAsync())
    .filter((request) => request.identifier.startsWith(PREFIX));
  if (stale()) return;

  const held = new Map(scheduled.map((request) => [
    request.identifier,
    keyOf(request.identifier, request.content.title ?? '', request.content.body, request.content.data as Record<string, unknown>),
  ]));
  const want = new Set(wanted.map((w) => w.identifier));

  // Cancels first, and never one still wanted: re-scheduling an identifier replaces it.
  await Promise.all(scheduled
    .filter((request) => !want.has(request.identifier))
    .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier).catch(() => {})));
  if (stale()) return;

  // Always, not only with something to schedule: a push names this channel.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
      name: labels.channel,
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  for (const w of wanted) {
    const data: Record<string, string | number> = { event: 'reminder' };

    if (w.taskId > 0) data.task_id = w.taskId;
    if (w.clientToken) data.client_token = w.clientToken;

    if (!force && held.get(w.identifier) === keyOf(w.identifier, labels.title, w.title, data)) continue;
    if (stale()) return;

    await Notifications.scheduleNotificationAsync({
      identifier: w.identifier,
      content: { title: labels.title, body: w.title, data, interruptionLevel: 'timeSensitive' },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: w.at,
        channelId: Platform.OS === 'android' ? ANDROID_CHANNEL : undefined,
      },
    });
  }
  if (stale()) return;

  forcedThisProcess = true;
  lastExact = exact;

  const previous = await readPlan(db);
  const fired = new Map<string, number>(
    [...(previous?.fired ?? []), ...(previous?.wanted ?? [])].filter(([, at]) => at <= now && at > now - FIRED_FOR_MS)
  );
  const next: Plan = {
    wanted: wanted.map((w) => [w.identifier, w.at]),
    fired: [...fired],
    // Inexact (no grant) rings late: report nothing, and let the push ring too.
    // Nearest first (`wanted` is sorted), then the ones that rang, capped at what the server takes.
    report: exact ? [...want, ...fired.keys()].slice(0, REPORT_MAX) : [],
    reported: previous?.reported ?? null,
    reportedAt: previous?.reportedAt,
  };

  if (stale()) return;
  await writeMark(db, REMINDER_PLAN_MARK, JSON.stringify(next));
}

/**
 * Tell the server which reminders this phone holds, through `send` (the push
 * registration). `always` sends even when the server already has this set —
 * every registration carries it. A report the server took over 24 h ago
 * counts as changed. Nothing planned yet sends `undefined`, which the server
 * stores as "reports nothing". Never throws.
 *
 * ⚠️ A REGISTRATION IS NEVER LOST TO THE REPORT: with `always`, a failure
 * reading the plan still sends — without it.
 */
export async function reportReminders(
  db: Db, send: (tags: string[] | undefined) => Promise<boolean>, always = false, now = Date.now()
): Promise<void> {
  let sent = false;

  try {
    const current = await readPlan(db);
    const fresh = current !== null && same(current.report, current.reported) && now - (current.reportedAt ?? 0) < REPORT_FRESH_MS;

    if (!always && (current === null || fresh)) return;
    sent = true;
    if (!(await send(current?.report)) || current === null) return;

    // Re-read: a plan may have landed while the request was out.
    const latest = await readPlan(db);

    if (latest) await writeMark(db, REMINDER_PLAN_MARK, JSON.stringify({ ...latest, reported: current.report, reportedAt: now }));
  } catch {
    if (always && !sent) await send(undefined).catch(() => false);
    // Otherwise the next sync or launch reports again.
  }
}

/**
 * Unpair: cancel every `piju.r.*`, and stop a plan in flight from writing.
 * Queued BEHIND any plan already asked for, so one queued before it cannot
 * schedule after it; `unpair` calls this again after `forgetEverything`, when
 * a plan queued in between finds no reader and wants nothing. Both marks go
 * with `forgetEverything`'s `marks`. Safe with nothing scheduled.
 */
export function cancelReminders(): Promise<void> {
  generation += 1;

  const run = queue.then(async () => {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();

    await Promise.all(scheduled
      .filter((request) => request.identifier.startsWith(PREFIX))
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier).catch(() => {})));
  }).catch(() => {
    // Best-effort, like every other clear on sign-out.
  });

  queue = run;

  return run;
}

/** Why a reminder picked in `WhenSheet` may not ring on time here — at most one, in this order. */
export type ReminderNote = 'notifications' | 'push' | 'exact';

/**
 * What `WhenSheet` needs about local reminders: the note to show, and the
 * zone and all-day hour to grey past offers with (null before a pull says).
 */
export async function reminderEnvironment(db: Db | null | undefined): Promise<{ note: ReminderNote | null; zone: string | null; allDayHour: number | null }> {
  const settings = db ? await storedReminderSettings(db).catch(() => null) : null;
  const granted = await Notifications.getPermissionsAsync().then((held) => held.granted, () => true);
  const note: ReminderNote | null = !granted ? 'notifications'
    : settings?.push === false ? 'push'
      : Platform.OS === 'android' && !canScheduleExactAlarms() ? 'exact'
        : null;

  return { note, zone: settings?.zone ?? null, allDayHour: settings?.all_day_hour ?? null };
}

/** The note's button: the app's notification settings, or Android's exact-alarm page. */
export function openReminderSettings(note: ReminderNote): void {
  if (note === 'notifications') void Linking.openSettings().catch(() => {});
  if (note === 'exact') openExactAlarmSettings();
}
