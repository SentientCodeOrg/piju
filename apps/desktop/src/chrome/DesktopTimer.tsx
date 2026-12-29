/** One task clock across Home, calendars, Plan and the menu bar. */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import type { Db } from '@piju/core/store/db';
import { readMark } from '@piju/core/store/store';
import type { OpenRun } from '@piju/ui/components/app/run/RunPresence';
import { RunHost, type RunHostParts } from '../../../../resources/js/web/app/run/RunHost';
import type { Json, WriteResult } from '../../../../resources/js/web/write';
import '../../../../resources/js/web/runChip';
import { t } from '../../../../resources/js/lang/store.js';

export type RecentTimer = { taskId: number; title: string; spaceName: string | null; startedAt: string };
const RECENTS_KEY = 'desktop-timer-recents';
export type TrayTimerSnapshot = { run: OpenRun | null; observedAt: number; online: boolean; spaceName?: string | null; recents?: RecentTimer[] };
type Timer = RunHostParts & { online: boolean };
const Context = createContext<Timer | null>(null);
export const useDesktopTimer = () => useContext(Context);
let generation = Date.now();

export function DesktopTimerHost({ db, transport, online, revision, onChanged, onOpen, children }: {
  db?: Db; transport?: Transport; online: boolean; revision: number; onChanged(): void; onOpen(taskId: number): void; children: ReactNode;
}) {
  const [run, setRun] = useState<OpenRun | null>(null);
  const [refresh, setRefresh] = useState(0);
  const writes = useRef(0);
  const available = online && !!transport;
  useEffect(() => {
    const refresh = () => setRefresh(n => n + 1);
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(interval); window.removeEventListener('focus', refresh); };
  }, []);
  useEffect(() => {
    if (!available || !transport) return;
    let active = true;
    const reading = writes.current;
    void transport({ method: 'GET', path: '/api/v1/timer/current', headers: { Accept: 'application/json' } }).then(answer => {
      if (!active || reading !== writes.current || answer.status !== 200) return;
      const held = (answer.body as { run?: Record<string, unknown> } | null)?.run;
      setRun(held && typeof held.task_id === 'number' && typeof held.started_at === 'string' ? {
        taskId: held.task_id, startedAt: held.started_at, elapsedSeconds: Number(held.elapsed_seconds ?? 0),
        title: String(held.title ?? ''), elapsedSaid: String(held.elapsed_said ?? ''), canStop: held.can_stop === true,
        canDiscard: held.can_discard === true, unattended: held.unattended === true,
        proposedMinutes: Number(held.proposed_minutes ?? 0), paused: held.paused === true,
      } : null);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [transport, available, revision, refresh]);
  const write = async (path: string, body: Json): Promise<WriteResult> => {
    if (!available || !transport) return { kind: 'refused', error: t('mobile_needs_connection'), body: {} };
    writes.current += 1;
    const endpoint = path.startsWith('/items/') ? path.replace(/^\/items\/(\d+)\//, '/api/v1/tasks/$1/') : `/api/v1${path}`;
    try {
      const answer = await transport({ method: 'POST', path: endpoint, headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body });
      if (answer.status >= 300) return { kind: 'refused', error: (answer.body as { error?: string } | null)?.error ?? t('save_failed'), body: {} };
      onChanged();
      return { kind: 'ok', body: answer.body as Record<string, unknown> };
    } catch { return { kind: 'refused', error: t('save_failed'), body: {} }; }
  };
  return <RunHost run={run} write={write} labels={{ runStop: t('run_stop'), runDiscard: t('run_discard'),
    runPresence: t('desktop_run_presence'), runPause: t('run_pause'), runResume: t('run_resume') }} icon={glyph => <i className={glyph} aria-hidden="true" />}>
    {parts => <TimerBridge db={db} revision={revision} parts={parts} online={available} onOpen={onOpen}>{children}</TimerBridge>}
  </RunHost>;
}

function TimerBridge({ db, revision, parts, online, onOpen, children }: { db?: Db; revision: number; parts: RunHostParts; online: boolean; onOpen(taskId: number): void; children: ReactNode }) {
  const [space, setSpace] = useState<{ taskId: number; name: string | null } | null>(null);
  const taskId = parts.run?.taskId;
  const [recents, setRecents] = useState<RecentTimer[]>([]);
  const [recentsRead, setRecentsRead] = useState(false);
  const recentRows = useRef<RecentTimer[]>([]);
  const remembered = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    void (db ? readMark(db, RECENTS_KEY) : Promise.resolve(null)).then(raw => {
      if (!active) return;
      let rows: RecentTimer[] = [];
      try {
        const saved: unknown = JSON.parse(raw ?? '[]');
        if (Array.isArray(saved)) rows = saved.filter((row): row is RecentTimer => row && Number.isInteger(row.taskId) && typeof row.title === 'string' && typeof row.startedAt === 'string' && (row.spaceName === null || typeof row.spaceName === 'string'));
      } catch { /* An unreadable local history starts empty. */ }
      recentRows.current = rows; setRecents(rows); setRecentsRead(true);
    }).catch(() => { if (active) setRecentsRead(true); });
    return () => { active = false; };
  }, [db]);
  const saveRecents = (rows: RecentTimer[]) => {
    recentRows.current = rows; setRecents(rows);
    // Queue behind sync transactions so a rolled-back pull cannot undo a removal.
    if (db) void db.alone([{ sql: 'insert into marks (name, at) values (?, ?) on conflict (name) do update set at = excluded.at',
      params: [RECENTS_KEY, JSON.stringify(rows)] }]).catch(() => {
        void emitTo('tray', 'tray://timer-error', t('desktop_change_save_failed')).catch(() => undefined);
      });
  };
  useEffect(() => {
    if (!db || taskId === undefined) return;
    let active = true;
    void db.get<{ name: string }>(`select s.name from tasks t join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id where t.id = ?`, [taskId])
      .then(row => { if (active) setSpace({ taskId, name: row?.name ?? null }); }).catch(() => undefined);
    return () => { active = false; };
  }, [db, taskId, revision]);
  const spaceName = space?.taskId === taskId ? space?.name ?? null : null;
  useEffect(() => {
    const run = parts.run;
    if (!recentsRead || !run || (db && space?.taskId !== run.taskId)) return;
    const identity = `${run.taskId}:${run.startedAt}`;
    if (remembered.current === identity) return;
    remembered.current = identity;
    // ponytail: retain the last 100 distinct task clocks; add paging if a longer history is needed.
    saveRecents([{ taskId: run.taskId, title: run.title, spaceName, startedAt: run.startedAt },
      ...recentRows.current.filter(row => row.taskId !== run.taskId)].slice(0, 100));
  }, [recentsRead, parts.run, space, db]);
  // The native ticker keeps running when the webview is hidden or suspended.
  const observedAt = useMemo(() => Date.now(), [parts.run]);
  const snapshot = useMemo<TrayTimerSnapshot>(() => ({ run: parts.run, observedAt, online, spaceName, recents }),
    [parts.run, observedAt, online, spaceName, recents]);
  const live = useRef({ parts, snapshot, onOpen, saveRecents });
  live.current = { parts, snapshot, onOpen, saveRecents };
  useEffect(() => {
    const held = snapshot.run;
    void invoke('timer_schedule', { generation: ++generation, schedule: held ? {
      observedAt: snapshot.observedAt, elapsedSeconds: held.elapsedSeconds, paused: !!held.paused,
      title: t('desktop_timer'),
    } : null }).catch(() => undefined);
    void emitTo('tray', 'tray://timer', snapshot).catch(() => undefined);
  }, [snapshot]);
  useEffect(() => {
    let active = true;
    const listening = listen<string | { action: string; taskId?: number }>('menu://tray-timer', ({ payload }) => {
      const { parts, snapshot, onOpen, saveRecents } = live.current;
      const { action, taskId: recentId } = typeof payload === 'string' ? { action: payload, taskId: undefined } : payload;
      if (!active) return;
      if (action === 'request') void emitTo('tray', 'tray://timer', snapshot).catch(() => undefined);
      else if (action === 'app' && parts.run) onOpen(parts.run.taskId);
      else if (action === 'clear') saveRecents([]);
      else if (action === 'remove') saveRecents(recentRows.current.filter(row => row.taskId !== recentId));
      else if (snapshot.online && action === 'start' && !parts.run) {
        const row = recentRows.current.find(row => row.taskId === recentId);
        if (row) parts.start(row.taskId, row.title);
        else if (db && recentId) void db.get<{ title: string }>('select title from tasks where id = ? and completed_at is null', [recentId])
          .then(task => { if (task) live.current.parts.start(recentId, task.title); });
      }
      else if (snapshot.online && action === 'stop') parts.stop(null);
      else if (snapshot.online && action === 'pause') parts.togglePause?.();
    }).catch(() => () => {});
    return () => {
      active = false; void listening.then(off => off());
      void invoke('timer_schedule', { schedule: null, generation: ++generation }).catch(() => undefined);
      void emitTo('tray', 'tray://timer', { run: null, observedAt: Date.now(), online: false }).catch(() => undefined);
    };
  }, []);
  return <Context.Provider value={{ ...parts, online }}>{children}</Context.Provider>;
}
