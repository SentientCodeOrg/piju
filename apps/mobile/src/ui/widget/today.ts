/**
 * The home-screen widget's data (D18b, H-w of dev-docs/2026-09-23-mobile-web-parity.md):
 * the snapshots the app writes after each pull, and the ticks the widget leaves
 * behind for the app to drain. Platform-neutral — a {@link WidgetHost} is the
 * only thing that knows where the entries live (the App Group on iOS, through
 * `expo-widgets`; its SharedPreferences on Android, read back by `modules/today-widget`).
 *
 * ⚠️ TWO ENTRIES, NOW AND THE NEXT LOCAL MIDNIGHT. The second is tomorrow's
 * list (late flags and membership as of tomorrow), so a phone whose app stays
 * closed overnight does not wake to yesterday's.
 *
 * ⚠️ THE WIDGET NEVER WRITES TO THE SERVER. A tick is a key (`tenantId:id`)
 * in the DISPLAYED entry's `ticked`; the app drains the union of every entry's
 * into ONE queued `task.complete` each, through the same `completeTask` a
 * row's tick uses. `TodayWidget.tsx` builds the key; its test pins the format.
 *
 * ⚠️ CRASH-SAFE BY ORDER, NOT BY A TRANSACTION. {@link refreshWidget} queues the
 * completes FIRST and clears the drained keys only afterwards, when it writes
 * the next entries. A crash in between leaves the keys pending; the next drain
 * finds each task already done locally (the queue's optimistic apply) and
 * queues nothing for it — which is also what makes a duplicate harmless. And
 * the host removes only the keys it was handed, so a tick made during the
 * drain survives to the next one.
 *
 * ⚠️ ONE ACCOUNT. Every entry carries its writer's {@link widgetOwner}; ticks
 * under another owner are dropped, never queued, and a sign-out clears both.
 *
 * H-w: ONE SNAPSHOT, THREE WIDGETS. Each entry also carries `latest` (Home's
 * "Latest tasks", assigned to you — `homeAssigned`) and `spaces` (Home's space
 * cards — `homeSpaceCards`), in Home's own words. The host writes the same
 * entries to all three widgets; each draws only its own kind, and only Today
 * has buttons. "Added by you" (`homeCreated`) is left out: the desktop card
 * switches between the two with tabs, and a widget has no tab to switch.
 */
import { completeTask } from '@piju/core/actions/write';
import type { Db } from '@piju/core/store/db';
import { realIdFor } from '@piju/core/store/store';
import { homeAssigned, homeSpaceCards } from '@piju/core/view/homeCards';
import { myTasks } from '@piju/core/view/mine';
import { addDays } from '@piju/core/when/day';
import { homeLabels } from '@piju/ui/home-labels';
import { surfaceStrings } from '@piju/ui/generated/surface';
import { taskDetailStrings } from '@piju/ui/generated/task-detail';

import type { Pairing } from '../../session/secure';

/** How many rows the Today widget carries — the large family's height. */
export const TODAY_ROWS = 5;

export interface TodayRow {
  tenantId: number;
  id: number;
  clientToken: string | null;
  title: string;
  /** `Y-m-d`. */
  due: string | null;
  late: boolean;
}

export interface TodayKind {
  title: string;
  empty: string;
  /** Every overdue-or-today task, not only the {@link rows} carried. */
  total: number;
  /** Home's "Show :count more" — `one` for a count of 1 — for the widget to fill with what is left after ticks. */
  more: { one: string; many: string };
  /** The word a late row wears. */
  late: string;
  /** The tick's accessibility label, before the row's title. */
  tick: string;
  rows: TodayRow[];
}

/** How many rows the Latest tasks widget carries — the large family's height. */
export const LATEST_ROWS = 5;

export interface LatestRow {
  tenantId: number;
  id: number;
  clientToken: string | null;
  title: string;
  /** The board the assignment was raised on. */
  space: string;
  done: boolean;
}

export interface LatestKind {
  title: string;
  /** Which of the card's two lists this is: "Assigned to you". */
  subtitle: string;
  empty: string;
  rows: LatestRow[];
}

export interface SpaceRow {
  tenantId: number;
  id: number;
  name: string;
  emoji: string | null;
  open: number;
  late: number;
  soon: number;
}

export interface SpacesKind {
  title: string;
  empty: string;
  /** The count words: Open, Late, Next 7 days. */
  open: string;
  late: string;
  soon: string;
  rows: SpaceRow[];
}

export interface WidgetSnapshot {
  v: 1;
  /** {@link widgetOwner} of the account that wrote it; null once cleared. */
  owner: string | null;
  locale: string;
  /** When this entry starts showing, epoch ms. */
  at: number;
  kinds: { today?: TodayKind; latest?: LatestKind; spaces?: SpacesKind };
  /** Pending ticks, `tenantId:id` — written by the widget, drained by the app. */
  ticked: string[];
}

/**
 * Where the entries live. `read` answers them as stored (possibly rewritten by
 * the widget since). `write` replaces them, then removes exactly `drained` from
 * the pending ticks and keeps every other on every entry (a tick made
 * mid-drain); `null` clears the entries AND every tick.
 */
export interface WidgetHost {
  read(): Promise<Partial<WidgetSnapshot>[]>;
  write(entries: WidgetSnapshot[] | null, drained: string[]): Promise<void>;
}

/** The pairing's server and token id — never the secret half of `<id>|<secret>`. */
export function widgetOwner(pairing: Pairing): string {
  return `${pairing.baseUrl}#${pairing.token.split('|')[0]}`;
}

/** Every entry's pending ticks, once each. */
export function pendingTicks(entries: Partial<WidgetSnapshot>[]): string[] {
  return [...new Set(entries.flatMap((one) => (Array.isArray(one.ticked) ? one.ticked : [])))];
}

/**
 * Every kind as of `today`. Today is overdue plus due today, from the same
 * `myTasks(…, 'when')` My tasks draws, done hidden (the phone's own default);
 * Latest tasks and Spaces are Home's own cards.
 */
export async function todaySnapshot(db: Db, today: string, locale: string, owner: string, at = Date.now()): Promise<WidgetSnapshot> {
  const [mine, assigned, spaces] = await Promise.all([
    myTasks(db, today, null, 'all', { hideDone: true }, 'when', 'date', 'asc'), homeAssigned(db, today), homeSpaceCards(db, today),
  ]);
  const cards = mine.groups.filter((one) => one.key === 'overdue' || one.key === 'today').flatMap((one) => one.cards);
  const home = homeLabels(locale);
  const words = (key: string): string => surfaceStrings[locale]?.[key] ?? key;

  return {
    v: 1,
    owner,
    locale,
    at,
    ticked: [],
    kinds: {
      today: {
        title: home.today,
        empty: home.nothingDue,
        total: cards.length,
        more: { one: words('shared_home_show_more_one'), many: words('shared_home_show_more_count') },
        late: home.overdue,
        tick: home.markComplete,
        rows: cards.slice(0, TODAY_ROWS).map((card) => ({
          tenantId: card.tenantId,
          id: card.id,
          clientToken: card.clientToken ?? null,
          title: card.title,
          due: card.dueDate,
          late: card.late,
        })),
      },
      latest: {
        title: home.assigned,
        subtitle: home.assignedToYou,
        empty: home.noneAssigned,
        rows: assigned.slice(0, LATEST_ROWS).map(({ card, spaceName }) => ({
          tenantId: card.tenantId, id: card.id, clientToken: card.clientToken ?? null, title: card.title, space: spaceName, done: card.done,
        })),
      },
      spaces: {
        title: taskDetailStrings[locale]?.boards ?? 'boards',
        empty: home.noSpaces,
        open: home.space.open,
        late: home.space.late,
        soon: home.space.soon,
        rows: spaces.map((one) => ({
          tenantId: one.tenantId, id: one.spaceId, name: one.name, emoji: one.face.emoji, open: one.open, late: one.late, soon: one.soon,
        })),
      },
    },
  };
}

/** Today's entry from now, tomorrow's from the next local midnight. */
export async function todayEntries(db: Db, today: string, locale: string, owner: string, now = Date.now()): Promise<WidgetSnapshot[]> {
  const tomorrow = addDays(today, 1);
  const [y, m, d] = tomorrow.split('-').map(Number);

  return [
    await todaySnapshot(db, today, locale, owner, now),
    await todaySnapshot(db, tomorrow, locale, owner, new Date(y, m - 1, d).getTime()),
  ];
}

/**
 * The task a widget names, as this store holds it now — or null. A task made
 * on this phone is named by its local (negative) id; once its create settles
 * that id is gone, and its `clientToken` finds the real one (`realIdFor`, the
 * undo banner's own path).
 */
export async function resolveTask(
  db: Db, task: { tenantId: number; id: number; clientToken?: string | null },
): Promise<{ tenantId: number; id: number; clientToken: string | null } | null> {
  const clientToken = task.clientToken ?? null;

  if (await db.get('select 1 as found from tasks where tenant_id = ? and id = ?', [task.tenantId, task.id])) {
    return { tenantId: task.tenantId, id: task.id, clientToken };
  }

  const id = task.id < 0 && clientToken ? await realIdFor(db, task.tenantId, clientToken) : null;

  return id === null ? null : { tenantId: task.tenantId, id, clientToken };
}

/**
 * Queues one `task.complete` per pending tick of `owner`'s, from the stored
 * `entries`. Answers every key it READ (queued or deliberately skipped — a
 * duplicate, a foreign account's, a task this store does not hold or already
 * holds done), for the host to clear.
 */
export async function drainTicks(db: Db, entries: Partial<WidgetSnapshot>[], owner: string): Promise<{ queued: number; drained: string[] }> {
  const drained = pendingTicks(entries);

  if (drained.length === 0 || entries[0]?.owner !== owner) return { queued: 0, drained };

  const tokens = new Map(entries.flatMap((one) => one.kinds?.today?.rows ?? []).map((row) => [`${row.tenantId}:${row.id}`, row.clientToken]));
  let queued = 0;

  for (const key of drained) {
    const match = /^(\d+):(-?\d+)$/.exec(key);

    if (!match) continue;

    const task = await resolveTask(db, { tenantId: Number(match[1]), id: Number(match[2]), clientToken: tokens.get(key) });
    const row = task && await db.get<{ completed_at: string | null }>('select completed_at from tasks where tenant_id = ? and id = ?', [task.tenantId, task.id]);

    if (!task || !row || row.completed_at !== null) continue;

    await completeTask(db, task.tenantId, task.id);
    queued += 1;
  }

  return { queued, drained };
}

/**
 * A value as a property list holds it: no nulls (UserDefaults refuses NSNull,
 * so the host writes through this) and keys sorted, so an entry read back
 * compares equal to the one written.
 */
export function plist<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, one: unknown) => {
    if (one === null) return undefined;
    if (typeof one !== 'object' || Array.isArray(one)) return one;

    return Object.fromEntries(Object.entries(one as object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  })) as T;
}

/** What the entries show — everything but their pending ticks and the first entry's "from now". */
const content = (entries: Partial<WidgetSnapshot>[]): string =>
  JSON.stringify(plist(entries.map(({ ticked: _ticked, at, ...rest }, index) => ({ ...rest, at: index === 0 ? 0 : at }))));

type Account = { owner: string; today: string; locale: string } | null;

async function refreshOnce(host: WidgetHost, db: Db, account: Account): Promise<number> {
  const stored = await host.read();

  if (!account) {
    // ⚠️ READ, NOT REMEMBERED: the extension can write back an older entry
    // after this process last cleared, so a clear is decided by what is there.
    if (stored.some((one) => one.owner != null) || pendingTicks(stored).length > 0) await host.write(null, []);

    return 0;
  }

  const { queued, drained } = await drainTicks(db, stored, account.owner);
  const next = await todayEntries(db, account.today, account.locale, account.owner);

  // Unchanged and nothing to clear: no write, so no widget reload.
  if (drained.length > 0 || content(next) !== content(stored)) await host.write(next, drained);

  return queued;
}

let running: Promise<number> | null = null;
let dirty = false;
let latest: { host: WidgetHost; db: Db; account: Account } | null = null;

/**
 * Drain, then write the next entries (which clears what was drained) — or,
 * signed out, clear everything. Coalesced: one run in flight; calls arriving
 * meanwhile mark it dirty and share ONE more run with the latest arguments.
 * Answers how many completes were queued, so the caller can `touch()`.
 */
export function refreshWidget(host: WidgetHost, db: Db, account: Account): Promise<number> {
  latest = { host, db, account };

  if (running) {
    dirty = true;

    return running;
  }

  running = (async () => {
    let queued = 0;

    try {
      do {
        dirty = false;
        queued += await refreshOnce(latest!.host, latest!.db, latest!.account);
      } while (dirty);
    } finally {
      running = null;
    }

    return queued;
  })();

  return running;
}

/** For tests: forget any run in flight. */
export function resetWidgetMemo(): void {
  running = null;
  dirty = false;
  latest = null;
}
