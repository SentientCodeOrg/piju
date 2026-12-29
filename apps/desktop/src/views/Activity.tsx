/**
 * `/activity` — the desktop's own Activity, mounted from the web's own Tier A
 * `ActivityView` with the web's `ActivityFilters` and `ViewSwitchTabs` (A of
 * `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`).
 *
 * ⚠️ SELF-FETCHING, LIKE `Focus.tsx`/`Stats.tsx`/`Habits.tsx`. `DesktopWork.tsx`
 * mounts this with only `db`/`today`/`revision`/`lens`/the route's own
 * filters; it reads the record itself, from two sources by window:
 *  - 7/30 days: `activityScreen()` (`packages/core/view/activity.ts`, D4),
 *    off this device's own synced copy (30 days kept, C1);
 *  - 90/365 days: the online read (`packages/core/wire/online.ts`'s
 *    `activity()`, S2) — paged with "Show more", scoped to the selected board
 *    on the server. This file applies the kind/actor filters itself and shows
 *    the shared offline note when there is no `transport`.
 *
 * ⚠️ SEEN MARK: `ActivityController.php:190`'s own rule, ported. Opening this
 * screen (a fresh mount — leaving and coming back remounts, since
 * `DesktopWork.tsx` only renders this file while `route.kind === 'activity'`)
 * queues `activity.seen` at "now" when, and only when, this is NOT a board
 * tab (`space` unset) and the rail's workspace lens is not narrowed
 * (`lens === null`) — the kind/actor/board FILTERS never gate it ("filtered
 * opens included"). Paging ("Show more") never marks — it runs no effect of
 * its own. The 90/365-day window never marks either, matching `online()`'s
 * own rule, which this file honours by simply never calling `markActivitySeen`
 * from that branch.
 *
 * ⚠️ THE BADGE (`ActivityBell`, drawn by `DesktopWork.tsx` in the app bar's
 * trailing area, the web's own placement — `web/chrome/Rail.tsx:133`'s
 * `useUnseen`) is a SEPARATE small component in this file: it re-reads
 * `unseenCount()` on every `revision` bump (a pull, or this screen's own
 * `markActivitySeen` write, both go through the same `onChanged`/`bumpAndSync`
 * wire every other screen already uses) and on every navigation (the
 * `watch` prop, `DesktopWork.tsx`'s own `route.kind`).
 *
 * ⚠️ TOKENS, NOT SERVER HREFS. Every link on this screen — a filter option, an
 * actor name, a board chip, a row's own subject — is a plain string this file
 * both writes and reads, because there is no server route to borrow one from
 * the way the web does (`App\Services\ActivityScreen`'s own "Option hrefs").
 * A SUBJECT's own open (`task:<tenantId>:<id>`, `board:<tenantId>:<id>`,
 * `workspace:<tenantId>`) carries the tenant, because `tasks`/`spaces` key on
 * `(tenant_id, id)` — a bare id can name two different rows in two different
 * workspaces (`world.ts`'s own "two workspaces, and both of them hold a task
 * 12"), unlike `Stats.tsx`'s `spaceIdFrom`, which only ever resolves a
 * board's `?best guess, take one` because a board rarely collides in
 * practice. A FILTER option (`board:<id>`, `kind:<key>`, `days:<n>`,
 * `actor:<id>`) carries no tenant, matching `activityScreen()`'s own
 * `spaceId`/`actorId` options, which take none either — see `onVisit`'s own
 * note on the cross-tenant edge this shares with core.
 *
 * ⚠️ A SUBJECT NOT HELD ON THIS DEVICE DRAWS PLAIN WORDS, NEVER A DEAD LINK —
 * `enrich()` answers `href: null` for a `gone` subject (`ActivityRow`'s own
 * contract: a null href is never a pressable), so `onOpen` only ever fires
 * for a row this device holds, and needs no browser fallback the way
 * `Stats.tsx`'s `onOpenSpace` does for a server-built href it cannot resolve
 * itself. A workspace row always opens the browser — `/workspace/people` is
 * session-scoped on the web, and this app tracks no "acting workspace".
 *
 * ⚠️ THE BOARD TAB'S OWN ENTRY POINT IS NOT WIRED IN THIS STEP. `route.space`
 * (and this file's own handling of it: a forced filter, no divider, no seen
 * mark) is ready and tested, but no row menu or toolbar press sets it yet —
 * disclosed rather than silently missing. `ViewSwitchTabs` is drawn once
 * something does, with the desktop's own shipped views
 * (`MineToolbar.tsx`'s `SHIPPED`) plus this tab, current; "honour hidden
 * tabs" (`SpaceTabs::hiddenFor()`) has no local data yet (nothing syncs a
 * board's tab list to this device), so every tab draws until that lands.
 */

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import { activity as onlineActivity, OnlineError, type OnlineActivityRow } from '@piju/core/wire/online';
import { markActivitySeen } from '@piju/core/actions/write';
import {
  ACTIVITY_KINDS, activityScreen, bundle, dayOf, kindOf, speak, unseenCount,
  type ActivityBundle as CoreBundle, type ActivityEvent, type ActivityKind,
} from '@piju/core/view/activity';
import { boards } from '@piju/core/view/boards';
import { storedActivitySeen } from '@piju/core/store/store';
import { clockLabel, dayLabel, localMoment } from '@piju/core/when/format';
import { useRegion } from '../region';
import {
  ActivityView, type ActivityBundle as UiBundle, type ActivityFilters as UiFilters,
  type ActivityGroup, type ActivityOption, type ActivityTab,
} from '@piju/ui/components/app/index';
import { ActivityFilters } from '../../../../resources/js/web/app/ActivityFilters';
import { ViewSwitchTabs } from '../../../../resources/js/web/app/ViewSwitchTabs';
import { calendarTabFace, calendarTabModes, type CalendarMode } from './mineCalendarPlan';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { activityLabels } from '@piju/ui/generated/activity';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import type { MineView } from './MineToolbar';
import { flash } from '../chrome/FlashHost';
import { desktopLocale } from '../screens/workLabels';
import { DESKTOP_BASE_URL } from '../session/session';
import type { TaskRef, WorkLabels } from './shared';

/** `TaskEventSentence::ICONS`, ported — one glyph per event type; the default is `TaskEventSentence::icon()`'s own fallback. */
const ICON: Record<string, string> = {
  created: 'fas fa-plus', assigned: 'fas fa-user-check', unassigned: 'fas fa-user-slash',
  moved: 'fas fa-arrow-right-arrow-left', completed: 'fas fa-circle-check', reopened: 'fas fa-rotate-left',
  restored: 'fas fa-trash-arrow-up', commented: 'fas fa-comment', comment_pinned: 'fas fa-thumbtack',
  attached: 'fas fa-paperclip', labelled: 'fas fa-tag', duplicated: 'fas fa-clone',
  followed_up: 'fas fa-diagram-next', type_changed: 'fas fa-shapes', approval: 'fas fa-stamp',
  merged: 'fas fa-code-merge', converted_to_space: 'fas fa-folder-tree', follower: 'fas fa-user-plus',
  dependency: 'fas fa-link', space_link: 'fas fa-layer-group', home_changed: 'fas fa-house',
  converted_to_note: 'fas fa-note-sticky', email_inbound: 'fas fa-envelope', due_date: 'fas fa-calendar-day',
  priority: 'fas fa-flag', renamed: 'fas fa-i-cursor', described: 'fas fa-align-left', deleted: 'fas fa-trash-can',
  field_set: 'fas fa-list-check', time_logged: 'fas fa-stopwatch', space_created: 'fas fa-square-plus',
  space_duplicated: 'fas fa-copy', space_renamed: 'fas fa-pen-to-square', space_member: 'fas fa-key',
  space_team: 'fas fa-users', space_visibility: 'fas fa-eye', space_archived: 'fas fa-box-archive',
  note: 'fas fa-note-sticky', member_joined: 'fas fa-right-to-bracket',
};
const DEFAULT_GLYPH = 'fas fa-circle';

const WINDOWS = [7, 30, 90, 365] as const;
type Window = (typeof WINDOWS)[number];

export interface ActivityFilterState {
  spaceId: number | null;
  actorId: number | null;
  kind: ActivityKind | null;
  days: Window;
}

/**
 * The app bar's bell (`fas fa-wave-square`), the web's own placement — the
 * classes, the `aria-current`, the badge's count folded into the name and
 * `data-tip` — `AppBar.tsx:203`'s own `BarAction`, ported (no `<Link>`: this
 * button always opens the same local `/activity`, never a server href).
 */
export function ActivityBell({ db, today, revision, lens, active, watch, label, onOpen }: {
  db: Db; today: string; revision: number; lens: number | null; active: boolean;
  /** Recomputed whenever this changes too — the caller's own navigation key. */
  watch: unknown;
  /** `labels.activity` — the button's own name, `BarAction`'s `link.label`. */
  label: string;
  onOpen(): void;
}) {
  const [count, setCount] = useState<number | '9+'>(0);
  useEffect(() => {
    let alive = true;
    void unseenCount(db, today, lens).then((n) => { if (alive) setCount(n); }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, today, revision, lens, watch]);

  const name = count === 0 ? label : `${label} — ${count}`;

  return (
    <button
      type="button"
      className={active ? 'app-bar-icon is-current' : 'app-bar-icon'}
      aria-label={name}
      aria-current={active ? 'page' : undefined}
      data-tip={name}
      data-tip-pos="bottom"
      onClick={onOpen}
      data-testid="activity-bell"
    >
      <i className="fas fa-wave-square" aria-hidden="true" />
      {count !== 0 && <span className="app-bar-icon-badge" aria-hidden="true" data-testid="activity-unseen">{count}</span>}
    </button>
  );
}

/** `dayOf`+`kindOf`+`speak`+`bundle`, applied to raw online rows the same way `activityScreen()` applies them to a SQL read. */
function screenFromRows(
  rows: readonly OnlineActivityRow[], people: ReadonlyMap<number, string>, today: string, someone: string,
  filters: { actorId: number | null; kind: ActivityKind | null; lens: number | null },
  lastSeen: string | null,
): { bundles: CoreBundle[]; empty: boolean } {
  const events: ActivityEvent[] = rows
    // ⚠️ THE RAIL'S LENS, APPLIED HERE — `online()` hands back every
    // workspace the reader belongs to (its own docblock: "NO LENS"), the
    // same way `activityScreen()`'s SQL narrows by `a.tenant_id = ?` for
    // 7/30 days; this is that same narrow, done client side because the
    // rows already crossed the wire.
    .filter((row) => (filters.lens === null ? true : row.tenant_id === filters.lens))
    .filter((row) => (filters.actorId ? row.actor_id === filters.actorId : true))
    .filter((row) => (filters.kind ? (ACTIVITY_KINDS[filters.kind] as readonly string[]).includes(row.type) : true))
    .map((row) => ({
      tenantId: row.tenant_id, id: row.id, taskId: row.task_id, spaceId: row.space_id, actorId: row.actor_id, type: row.type, at: row.at, text: row.text,
    }));
  const minute = (at: string): number => Math.floor(Date.parse(at) / 60000);
  let divider = false;
  const bundles = bundle(events).map((group): CoreBundle => {
    const [head, ...rest] = group;
    const subject = head.taskId !== null ? { kind: 'task' as const, id: head.taskId }
      : head.spaceId !== null ? { kind: 'board' as const, id: head.spaceId }
      : { kind: 'workspace' as const, id: head.tenantId };
    const newAbove = !divider && lastSeen !== null && minute(head.at) <= minute(lastSeen);
    divider = divider || newAbove;
    return {
      key: `online|${head.at}|${subject.kind[0]}${subject.id}|${head.actorId ?? 0}`,
      tenantId: head.tenantId, subject, actorId: head.actorId,
      actor: head.actorId === null ? someone : people.get(head.actorId) ?? someone,
      type: head.type, text: speak(head.text, people, someone), at: head.at,
      day: dayOf(head.at), heading: dayOf(head.at), kind: kindOf(head.type), newAbove,
      lines: rest.map((line) => ({ id: line.id, type: line.type, text: speak(line.text, people, someone), at: line.at })),
    };
  });
  return { bundles, empty: bundles.length === 0 };
}

/** Batched local lookups: task/board titles, a task's own board (for the chip), a workspace's name. */
async function enrich(db: Db, bundles: CoreBundle[], today: string, spaceNarrowed: boolean, labels: WorkLabels, clock: '24h' | '12h'): Promise<UiBundle[]> {
  // ⚠️ KEYED BY `tenantId:id`, NEVER BY A BARE ID — server ids are PER
  // TENANT (`tasks`'/`spaces`' own compound primary key), so two different
  // workspaces can hold the very same task or board id (`world.ts`'s own
  // "two workspaces, and both of them hold a task 12"). A bare-id lookup
  // would silently answer one workspace's row for the other's bundle.
  const taskKeys = [...new Set(bundles.filter((b) => b.subject.kind === 'task').map((b) => `${b.tenantId}:${b.subject.id}`))];
  const boardKeys = [...new Set(bundles.filter((b) => b.subject.kind === 'board').map((b) => `${b.tenantId}:${b.subject.id}`))];
  const wsIds = [...new Set(bundles.filter((b) => b.subject.kind === 'workspace').map((b) => b.tenantId))];
  const pairs = (keys: string[]) => keys.map((key) => key.split(':').map(Number) as [number, number]);

  const [taskRows, boardRows, wsRows] = await Promise.all([
    taskKeys.length === 0 ? [] : db.all<{ tenant_id: number; id: number; title: string; completed_at: string | null; space_id: number | null; space_name: string | null }>(
      `select t.tenant_id, t.id, t.title, t.completed_at, t.space_id, s.name as space_name
         from tasks t left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id
        where ${pairs(taskKeys).map(() => '(t.tenant_id = ? and t.id = ?)').join(' or ')}`, pairs(taskKeys).flat()),
    boardKeys.length === 0 ? [] : db.all<{ tenant_id: number; id: number; name: string }>(
      `select tenant_id, id, name from spaces where ${pairs(boardKeys).map(() => '(tenant_id = ? and id = ?)').join(' or ')}`, pairs(boardKeys).flat()),
    wsIds.length === 0 ? [] : db.all<{ tenant_id: number; name: string }>(
      `select tenant_id, name from workspaces where tenant_id in (${wsIds.map(() => '?').join(',')})`, wsIds),
  ]);
  const taskMap = new Map(taskRows.map((r) => [`${r.tenant_id}:${r.id}`, r]));
  const boardMap = new Map(boardRows.map((r) => [`${r.tenant_id}:${r.id}`, r]));
  const wsMap = new Map(wsRows.map((r) => [Number(r.tenant_id), r.name]));

  const line = (l: { type: string; text: string; at: string }) => ({ glyph: ICON[l.type] ?? DEFAULT_GLYPH, text: l.text, time: clockLabel(localMoment(l.at)?.time ?? null, clock) });

  return bundles.map((b): UiBundle => {
    let subject: UiBundle['subject'];
    let space: UiBundle['space'] = null;
    const key = `${b.tenantId}:${b.subject.id}`;

    if (b.subject.kind === 'task') {
      const row = taskMap.get(key);
      subject = row
        ? { kind: 'task', title: row.title, href: `task:${b.tenantId}:${b.subject.id}`, gone: false, done: row.completed_at !== null }
        : { kind: 'task', title: '', href: null, gone: true, done: false };
      if (row && !spaceNarrowed && row.space_id !== null && row.space_name) {
        // The board CHIP is a filter narrow (`onVisit`), not a subject open — its token matches the board SELECT's own (bare id, no tenant; see `onVisit`'s own docblock note on the pre-existing cross-tenant limit this shares with `activityScreen()`'s `spaceId` option).
        space = { name: row.space_name, href: `board:${row.space_id}` };
      }
    } else if (b.subject.kind === 'board') {
      const row = boardMap.get(key);
      subject = row
        ? { kind: 'board', title: row.name, href: `board:${b.tenantId}:${b.subject.id}`, gone: false, done: false }
        : { kind: 'board', title: '', href: null, gone: true, done: false };
    } else {
      subject = { kind: 'workspace', title: wsMap.get(b.tenantId) ?? '', href: `workspace:${b.tenantId}`, gone: false, done: false };
    }

    return {
      key: b.key,
      day: { key: b.day, label: dayLabel(b.day, today, desktopLocale()) },
      newAbove: b.newAbove,
      type: b.type,
      glyph: ICON[b.type] ?? DEFAULT_GLYPH,
      actor: { name: b.actor, href: b.actorId !== null && b.actorId > 0 ? `actor:${b.actorId}` : null },
      text: b.text,
      subject,
      space,
      time: clockLabel(localMoment(b.at)?.time ?? null, clock),
      at: b.at,
      more: b.lines.length === 0 ? null : {
        label: labels.activityMoreChanges(b.lines.length),
        lines: b.lines.map(line),
      },
    };
  });
}

export function Activity({
  db, today, revision, transport, online, lens, labels, lensNote, space, filters: routeFilters, onOpenTask, onOpenBoard, onFiltersChange, onChanged, onSwitchView, calendarMode,
}: {
  db: Db; today: string; revision: number; transport?: Transport; online: boolean;
  /** The rail's own lens — ignored while `space` is set (the board tab is always forced to that one board's workspace). */
  lens: number | null;
  labels: WorkLabels;
  /** `DesktopWork`'s own ready-built `<LensNote>` (the same one `Focus.tsx` draws) — absent on a board tab, `space` narrows it already. */
  lensNote?: ReactNode;
  /** Set only on a board's own tab — forces the board, draws no divider, never marks (see this file's own docblock). */
  space?: { tenantId: number; spaceId: number };
  filters?: Partial<ActivityFilterState>;
  onOpenTask(task: TaskRef): void;
  onOpenBoard(tenantId: number, spaceId: number): void;
  onFiltersChange?(filters: ActivityFilterState): void;
  onChanged?(): void;
  /** A board tab's own view switch, back to the board on another view — absent off a board tab. */
  /** `mode`: a pick from the Calendar tab's dropdown. */
  onSwitchView?(view: MineView, mode?: CalendarMode): void;
  /** The device's last-used calendar mode — the Calendar tab's word. */
  calendarMode?: CalendarMode;
}) {
  const words = activityLabels[desktopLocale()] ?? activityLabels.en;
  const effectiveLens = space ? space.tenantId : lens;
  const region = useRegion();

  const [filters, setFilters] = useState<ActivityFilterState>({
    spaceId: space ? space.spaceId : routeFilters?.spaceId ?? null,
    actorId: routeFilters?.actorId ?? null,
    kind: routeFilters?.kind ?? null,
    days: routeFilters?.days ?? 30,
  });
  useEffect(() => { onFiltersChange?.(filters); }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps

  const [boardList, setBoardList] = useState<Awaited<ReturnType<typeof boards>> | null>(null);
  useEffect(() => { void boards(db).then(setBoardList).catch(() => undefined); }, [db, revision]);

  const [screen, setScreen] = useState<{ bundles: UiBundle[]; more: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [online90, setOnline90] = useState<{ requestId: number; rows: OnlineActivityRow[]; people: Record<string, string>; cursor: string | null } | null>(null);
  // Local "Show more": `activityScreen()`'s own `limit`, grown by a page at a time.
  const [localLimit, setLocalLimit] = useState(40);
  // Bumped on every online fetch this screen starts — an in-flight answer
  // whose id no longer matches is a late one and is dropped (see the online
  // effect below).
  const onlineReqRef = useRef(0);

  const wideWindow = filters.days === 90 || filters.days === 365;
  const live = online && transport !== undefined;

  // The mark, read before it moves — `ActivityController.php:190`'s own
  // ordering ("read before the mark moves"). `null` while not yet loaded, so
  // the very first render draws no divider rather than a wrong one.
  //
  // ⚠️ RE-RUN ON EVERY FILTER/LENS CHANGE, NOT JUST ON MOUNT — `index()`'s own
  // rule is a property of the REQUEST, and every filter, kind or window
  // change the reader makes is a fresh Inertia visit to that same action, so
  // it reads-then-marks again each time (unlensed, no cursor). A component
  // that only marked once on mount would disagree with the web the moment a
  // reader narrowed by kind after opening unfiltered. `wideWindow` gates it
  // the other way `index()`'s own cursor gate does: the 90/365-day window
  // is a different endpoint (`online()`), which never marks at all.
  // `undefined` until read: the list waits for it, or it draws once without
  // its divider and "last looked" line and jumps when the mark lands.
  const [priorSeen, setPriorSeen] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void storedActivitySeen(db).then((seen) => {
      if (!alive) return;
      setPriorSeen(seen);
      // The seen mark itself: unlensed, un-scoped to a board, not the
      // 90/365-day window — filtered opens included. See this file's own docblock.
      if (!space && effectiveLens === null && !wideWindow) {
        void markActivitySeen(db, new Date().toISOString()).then(() => onChanged?.()).catch(() => undefined);
      }
    }).catch(() => { if (alive) setPriorSeen(null); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, space, effectiveLens, wideWindow, filters.spaceId, filters.actorId, filters.kind, filters.days]);

  useEffect(() => { setLocalLimit(40); }, [filters.spaceId, filters.actorId, filters.kind, filters.days, effectiveLens]);

  // 7/30 days — this device's own copy.
  useEffect(() => {
    if (wideWindow || (!space && priorSeen === undefined)) return;
    let alive = true;
    void activityScreen(db, today, {
      spaceId: filters.spaceId, actorId: filters.actorId, kind: filters.kind, days: filters.days as 7 | 30,
      lens: effectiveLens, lastSeen: space ? null : priorSeen ?? null, someone: labels.activitySomeone, limit: localLimit,
    }).then(async (result) => {
      const rows = await enrich(db, result.bundles, today, filters.spaceId !== null, labels, region.clock);
      if (alive) setScreen({ bundles: rows, more: result.more });
    }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, today, revision, filters.spaceId, filters.actorId, filters.kind, filters.days, effectiveLens, localLimit, priorSeen, region.clock]);

  // 90/365 days — the online read, paged and scoped to the selected board (see
  // this file's own docblock).
  //
  // ⚠️ A REQUEST ID, NOT JUST `alive` — a window flipped twice in quick
  // succession (90 → 365 → 90) fires two overlapping fetches; `alive` alone
  // only protects against an unmount, not against an EARLIER request
  // answering after a LATER one already has. `onlineReqRef` is bumped on
  // every fetch this effect starts, and only the promise still carrying the
  // current id is allowed to touch state.
  useEffect(() => {
    // No stale rows drawn while the window settles — from a wide window
    // going narrow, from one wide window to the other, or from narrow to
    // wide (the 7/30 effect below repopulates it once its own read lands).
    setScreen(null);
    const reqId = ++onlineReqRef.current;
    if (!wideWindow) { setOnline90(null); setError(null); return; }
    if (!live) { setOnline90(null); setError(words.loadFailed); return; }
    setError(null);
    setOnline90(null);
    setLoading(true);
    void onlineActivity(transport!, filters.days as 90 | 365, undefined, filters.spaceId).then((answer) => {
      if (onlineReqRef.current !== reqId) return; // superseded by a later window change.
      setOnline90({ requestId: reqId, rows: answer.activity, people: answer.activity_people, cursor: answer.next });
    }).catch((thrown: unknown) => {
      if (onlineReqRef.current !== reqId) return;
      setError(thrown instanceof OnlineError ? thrown.message : words.loadFailed);
    }).finally(() => { if (onlineReqRef.current === reqId) setLoading(false); });
    return () => { ++onlineReqRef.current; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wideWindow, live, transport, filters.days, filters.spaceId]);

  useEffect(() => {
    if (!wideWindow || online90 === null || online90.requestId !== onlineReqRef.current || (!space && priorSeen === undefined)) return;
    let alive = true;
    const people = new Map(Object.entries(online90.people).map(([id, name]) => [Number(id), name]));
    const built = screenFromRows(online90.rows, people, today, labels.activitySomeone, { ...filters, lens: effectiveLens }, space ? null : priorSeen ?? null);
    void enrich(db, built.bundles, today, false, labels, region.clock).then((rows) => {
      if (alive && online90.requestId === onlineReqRef.current) setScreen({ bundles: rows, more: online90.cursor !== null });
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wideWindow, online90, db, today, labels, filters.spaceId, filters.actorId, filters.kind, effectiveLens, priorSeen, space, region.clock]);

  const more = (): void => {
    if (loading) return;
    if (wideWindow) {
      if (online90 === null || online90.cursor === null) return;
      const reqId = onlineReqRef.current; // this page — dropped if the window moved on while it was in flight.
      setLoading(true);
      void onlineActivity(transport!, filters.days as 90 | 365, online90.cursor, filters.spaceId).then((answer) => {
        if (onlineReqRef.current !== reqId) return;
        setOnline90((was) => ({
          requestId: reqId,
          rows: [...(was?.rows ?? []), ...answer.activity],
          people: { ...(was?.people ?? {}), ...answer.activity_people },
          cursor: answer.next,
        }));
      }).catch(() => { if (onlineReqRef.current === reqId) flash(words.loadFailed, 'danger'); })
        .finally(() => { if (onlineReqRef.current === reqId) setLoading(false); });
      return;
    }
    if (screen?.more) setLocalLimit((was) => was + 40);
  };

  // ⚠️ NO "NOT HELD LOCALLY" BRANCH HERE — `enrich()` already answers `href:
  // null` for a `gone` subject (not found on this device), and a null href
  // draws plain words, never a pressable (`ActivityRow`'s own contract), so
  // `onOpen` only ever fires for a subject this device holds. The token
  // already carries the tenant `enrich()` read the row under
  // (`task:<tenantId>:<id>` / `board:<tenantId>:<id>` / `workspace:<tenantId>`)
  // — no second lookup, and no risk of the cross-tenant id collision a bare
  // id would carry (see `enrich()`'s own docblock).
  const onOpen = (href: string): void => {
    const [kind, a, b] = href.split(':');
    if (kind === 'task') onOpenTask({ tenantId: Number(a), taskId: Number(b) });
    else if (kind === 'board') onOpenBoard(Number(a), Number(b));
    else if (kind === 'workspace') void openUrl(`${DESKTOP_BASE_URL}/workspace/people`).catch(() => undefined);
  };

  // ⚠️ `spaceId`/`actorId` CARRY NO TENANT — the same shape `activityScreen()`'s
  // own `ActivityOptions` takes. Unlensed, on a workspace whose board id
  // collides with another's (rare, but possible — `tasks`/`spaces` key on
  // `(tenant_id, id)`, not a single global sequence), this could narrow to
  // the wrong workspace's board; core owns that option's shape, not this
  // file, so the fix (a tenant-qualified `spaceId`) belongs there.
  const onVisit = (href: string): void => {
    const sep = href.indexOf(':');
    const kind = href.slice(0, sep);
    const value = href.slice(sep + 1);
    if (kind === 'board') setFilters((f) => ({ ...f, spaceId: value === '' ? null : Number(value) }));
    else if (kind === 'kind') setFilters((f) => ({ ...f, kind: (value === '' ? null : value) as ActivityKind | null }));
    else if (kind === 'days') setFilters((f) => ({ ...f, days: Number(value) as Window }));
    else if (kind === 'actor') setFilters((f) => ({ ...f, actorId: value === '' ? null : Number(value) }));
  };

  const icon = (glyph: string): ReactNode => <i className={glyph} aria-hidden="true" />;

  const kindOption = (key: ActivityKind | '', label: string): ActivityOption => ({ value: key, label, href: `kind:${key}` });
  const uiFilters: UiFilters = {
    board: space ? null : {
      label: labels.activityFilterBoard, value: filters.spaceId === null ? '' : String(filters.spaceId),
      all: { value: '', label: labels.activityAllBoards, href: 'board:' },
      // ⚠️ UNDER A LENS, ONLY THAT WORKSPACE'S BOARDS — narrowing the list is
      // a plain UI fix (unlike the cross-tenant id collision `onVisit`'s own
      // docblock discloses, which core's `spaceId` option shape would have to
      // change to fix): a lensed reader has already said which workspace, so
      // there is nothing another workspace's board would add but a same-id
      // collision risk.
      groups: boardList === null ? [] : boardList.workspaces
        .filter((workspace) => effectiveLens === null || workspace.tenantId === effectiveLens)
        .map((workspace): ActivityGroup => ({
          label: boardList.workspaces.length > 1 && effectiveLens === null ? workspace.name : null,
          options: workspace.boards.map((b): ActivityOption => ({ value: String(b.spaceId), label: b.name, href: `board:${b.spaceId}` })),
        })),
    },
    kind: {
      label: labels.activityFilterKind, value: filters.kind ?? '',
      options: [
        kindOption('', labels.activityAllKinds),
        kindOption('done', labels.activityKindDone), kindOption('said', labels.activityKindSaid),
        kindOption('when', labels.activityKindWhen), kindOption('who', labels.activityKindWho),
        kindOption('where', labels.activityKindWhere), kindOption('new', labels.activityKindNew),
      ],
    },
    window: {
      label: labels.activityFilterWindow, value: String(filters.days),
      options: WINDOWS.map((n): ActivityOption => ({ value: String(n), label: labels.activityWindow(n), href: `days:${n}` })),
    },
  };

  const bundles = screen?.bundles ?? [];
  const narrowedActor = filters.actorId !== null;
  const narrowed = narrowedActor ? {
    text: bundles[0] ? labels.activityOnlyNamed(bundles[0].actor.name) : labels.activityOnlyPerson,
    everyone: { label: labels.activityShowEveryone, href: 'actor:' },
  } : null;
  const empty = screen !== null && bundles.length === 0 ? {
    text: filters.kind !== null ? labels.activityEmptyFiltered(filters.days) : labels.activityEmpty(filters.days),
    allKinds: filters.kind !== null ? { label: labels.activityAllKinds, href: 'kind:' } : null,
  } : null;

  // ⚠️ REAL TABS — `SpaceTabs::CATALOGUE`'s own board views, worded from
  // `mineLabels().toolbar` the way `MineToolbar.tsx` words them rather than
  // hardcoded English (AGENTS.md's own rule on the `js` group applies to a
  // borrowed label the same as a new one). A press navigates back to the
  // board on that view — `onSwitchView`, `DesktopWork.tsx`'s own bridge to
  // `chooseMineView`/`setRoute` — never a real href, since this file draws no
  // Inertia `<Link>` (`ViewSwitchTabs`'s own `link` prop, absent here).
  const toolbarWords = mineLabels(desktopLocale());
  const switchView = (view: MineView, mode?: CalendarMode): void => onSwitchView?.(view, mode);
  const tabs: { label: string; items: ActivityTab[] } | null = space ? {
    label: toolbarWords.view, items: [
      { key: 'board', glyph: 'fas fa-table-columns', label: toolbarWords.board, href: 'view:board', current: false, inertia: false },
      { key: 'list', glyph: 'fas fa-list', label: toolbarWords.list, href: 'view:list', current: false, inertia: false },
      { key: 'calendar', glyph: 'fas fa-calendar-days', label: toolbarWords.calendar, href: 'view:calendar', current: false, inertia: false,
        ...calendarTabFace(calendarMode, toolbarWords.calendarChrome.mode), modesLabel: toolbarWords.calendarChrome.window,
        modes: calendarTabModes(toolbarWords.calendarChrome.mode, mode => `view:calendar:${mode}`) },
      { key: 'timeline', glyph: 'fas fa-chart-gantt', label: toolbarWords.timeline, href: 'view:timeline', current: false, inertia: false },
      { key: 'activity', glyph: 'fas fa-wave-square', label: labels.activity, href: '', current: true, inertia: false },
    ],
  } : null;
  const onTabsClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
    const href = anchor?.getAttribute('href') ?? '';
    if (!href.startsWith('view:')) return;
    event.preventDefault();
    const [view, mode] = href.slice('view:'.length).split(':');
    switchView(view as MineView, mode as CalendarMode | undefined);
  };

  const cursor = wideWindow ? online90?.cursor ?? null : (screen?.more ? 'more' : null);
  const offline = wideWindow && !live;
  // ⚠️ THE MASTHEAD'S OWN CHIPS — `ActivityController::index()`/`forSpace()`'s
  // `chips`, ported: the window ("the last N days"), then a dot and
  // "you last looked on …" — display only, this device's own local clock,
  // never drawn on a board tab (`forSpace()`'s own `lastLooked: null`).
  const lastLookedAt = (iso: string): string => {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const chips = (
    <>
      <span>{labels.activityWindow(filters.days)}</span>
      {!space && priorSeen != null && (
        <>
          <span className="dot" />
          <span>{labels.activityLastLooked(lastLookedAt(priorSeen))}</span>
        </>
      )}
    </>
  );

  return (
    <>
      <AppBarPage title={labels.activity} heading={null} chips={chips} />
      <div className="tasks-shell tasks-shell--page">
        {tabs !== null && (
          <div className="tasks-toolbar" onClickCapture={onTabsClick}>
            <ViewSwitchTabs tabs={tabs} />
          </div>
        )}
        <div className="tasks-pane tasks-pane--stack tasks-activity" style={{ ['--stack-gap' as string]: '14px' }}>
          {!space && lensNote}
          <ActivityFilters filters={uiFilters} onVisit={onVisit} />
          {offline && <p data-testid="activity-offline">{taskDetailLabels(desktopLocale()).needsConnection}</p>}
          {wideWindow && live && error !== null && <p data-testid="activity-error">{error}</p>}
          {!offline && screen !== null && (
            <ActivityView
              bundles={bundles}
              cursor={cursor}
              narrowed={narrowed}
              empty={empty}
              labels={words}
              loading={loading}
              icon={icon}
              onVisit={onVisit}
              onOpen={onOpen}
              onMore={more}
            />
          )}
        </div>
      </div>
    </>
  );
}
