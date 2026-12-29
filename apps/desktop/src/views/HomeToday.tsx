/** Home's timeline uses the web card online and the same timed sources offline. */
import { useDesktopTimer } from '../chrome/DesktopTimer';
import { useEffect, useMemo, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { storedMe } from '@piju/core/store/store';
import { cardsWhere, pendingKeys } from '@piju/core/view/cards';
import { mineWhere } from '@piju/core/view/mine';
import type { Card } from '@piju/core/view/cards';
import { planScreen, planWindow } from '@piju/core/view/plan';
import { dedupeEvents, timelineRows, type GlanceRow } from '@piju/core/view/todayGlance';
import type { Transport } from '@piju/core/wire/types';
import { clockLabel } from '@piju/core/when/format';
import TodayPlanCard, { type TodayPlanCardShape } from '@piju/ui/components/app/home/cards/today_plan';
import type { TodayPlanRowShape } from '@piju/ui/components/app/home/TodayRow';
import type { HomeCard } from '@piju/ui/components/app/HomeView';
import { eventTodayRow, useLocalEvents, type LocalEvent } from '../chrome/localEvents';
import { useRegion } from '../region';
import { desktopLocale } from '../locale';
import { journalStrings } from '@piju/ui/generated/journal';
import { glanceLines } from '../../../../resources/js/web/app/home/glance';
import { t, tChoice } from '../../../../resources/js/web/t';
import { GoogleEventDialog } from './GoogleEventDialog';
import { MenuPanel, placeFor, type RowMenuPlace } from './MineRowMenu';
import { openUrl } from '@tauri-apps/plugin-opener';
import { safeUrl } from '../../../../resources/js/web/chrome/eventDetailStore';

export { timelineRows };

const emptyRow = (title: string, time: string, minutes: number): TodayPlanRowShape => ({
  type: 'task', title, time, minutes, done: false, muted: false, next: false, glyph: null,
  repeats: false, taskId: null, canEdit: false, taskType: 'task', blockId: null, blockOpenUrl: null,
  blockFocusUrl: null, blockTask: null, blockTaskDo: false, blockTaskTime: false, blockRepeat: null,
  eventId: null, eventUrl: null, url: null, menued: false,
});

export function useHomeToday({ db, tasks, today, now, lens, revision, online, transport, shown, dueCount = tasks.length }: {
  db?: Db; dueCount?: number; tasks: Card[]; today: string; now: number; lens: number | null; revision: number;
  online: boolean; transport?: Transport; shown: boolean;
}) {
  const region = useRegion();
  const events = useLocalEvents(today, today, shown);
  const [saved, setSaved] = useState<TodayPlanRowShape[]>([]);
  const [localDueCount, setLocalDueCount] = useState<number | null>(null);
  const [remote, setRemote] = useState<(TodayPlanCardShape & HomeCard) | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [hours, setHours] = useState<{ start: string; end: string } | null>(null);
  const [refs, setRefs] = useState(new Map<number, Card>());
  const [blockRefs, setBlockRefs] = useState(new Map<number, { tenantId: number; done: boolean }>());
  useEffect(() => {
    setRemote(null);
    if (!shown || !online || !transport) return;
    let active = true;
    void transport({ method: 'GET', path: `/api/v1/home/today${lens === null ? '' : `?workspace=${lens}`}`, headers: { Accept: 'application/json' } })
      .then(answer => { if (active && answer.status === 200 && answer.body && Array.isArray((answer.body as TodayPlanCardShape).rows)) setRemote(answer.body as TodayPlanCardShape & HomeCard); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [shown, online, transport, lens, revision, today, now, refreshKey]);
  useEffect(() => {
    if (!shown) return;
    let active = true;
    void (async () => {
      const me = db ? await storedMe(db) : null;
      const mine = mineWhere(me?.id ?? null);
      const visible = db ? await cardsWhere(db, mine.sql, mine.params, today, await pendingKeys(db)) : tasks;
      const rows: TodayPlanRowShape[] = [];
      const identities = new Map<number, Card>();
      const blockIdentities = new Map<number, { tenantId: number; done: boolean }>();
      for (const task of visible) {
        if (!task.dueTime || task.dueDate !== today || task.done || task.type === 'approval' || (lens !== null && task.tenantId !== lens)) continue;
        identities.set(task.id, task);
        rows.push({ ...emptyRow(task.title, task.dueTime, task.durationMinutes ?? 60), taskId: task.id, menued: true, canEdit: task.canEdit !== false });
      }
      if (db) {
        const plan = await planScreen(db, today, today, { lens, now });
        for (const block of plan.blocks) {
          if (lens !== null && block.taskTenantId !== null && block.taskTenantId !== lens) continue;
          blockIdentities.set(block.id, { tenantId: block.tenantId, done: block.done });
          if (block.taskId !== null && block.taskTenantId !== null) {
            const linked = visible.find(task => task.id === block.taskId && task.tenantId === block.taskTenantId);
            if (linked) identities.set(linked.id, linked);
          }
          rows.push({ ...emptyRow(block.title ?? block.taskTitle ?? t('time_block'), `${String(Math.floor(block.start / 60)).padStart(2, '0')}:${String(block.start % 60).padStart(2, '0')}`, block.minutes),
            type: 'time_block', glyph: 'fa-hourglass-half', done: block.done, blockId: block.id, blockTask: block.taskId, menued: true,
            blockTaskTime: block.taskId !== null && block.taskId > 0 && !block.taskDone,
            url: block.taskTenantId === null ? null : `/items/${block.taskId}/open` });
        }
      }
      if (active) {
        setSaved(rows); setRefs(identities); setBlockRefs(blockIdentities);
        setLocalDueCount(visible.filter(task => !task.done && task.type !== 'approval' && task.dueDate === today && (lens === null || task.tenantId === lens)).length);
      }
    })().catch(() => { if (active) setSaved([]); });
    return () => { active = false; };
  }, [db, tasks, today, lens, revision, shown]);
  useEffect(() => {
    if (!shown) return;
    const served = remote?.window as { start: string; end: string } | undefined;
    if (served) { setHours(served); return; }
    let active = true;
    const face = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    if (db) void planWindow(db).then(plan => { if (active) setHours({ start: face(plan.start), end: face(plan.end) }); }).catch(() => undefined);
    return () => { active = false; };
  }, [db, shown, remote]);
  const card = useMemo(() => {
    const localRows = events.flatMap(event => {
      const row = eventTodayRow(event, today, time => time);
      return row ? [{ ...row, eventId: event.eventId }] : [];
    });
    const timeline = timelineRows([...(remote?.rows ?? saved), ...localRows], now, remote?.overflow?.count ?? 0);
    // The glance sums over the WHOLE day: the server's uncapped `spans`, not the eight rows it drew.
    const day: GlanceRow[] = dedupeEvents([...(remote?.spans ?? remote?.rows ?? saved), ...localRows]);
    return { card: 'today_plan', name: t('home_today_plan'), glyph: 'fas fa-hourglass-half', face: null,
      ...remote, count: timeline.rows.length, rows: timeline.rows.map(row => ({ ...row, label: clockLabel(row.time, region.clock),
        tenantId: refs.get(row.taskId ?? row.blockTask ?? -1)?.tenantId ?? blockRefs.get(row.blockId ?? -1)?.tenantId ?? null })),
      nowLineIndex: timeline.nowLineIndex,
      overflow: timeline.overflow ? { count: timeline.overflow, text: tChoice('home_today_plan_more', timeline.overflow, { count: timeline.overflow }), href: '/plan', upcoming: timeline.overflowUpcoming || !!remote?.overflow?.upcoming } : null,
      empty: remote?.empty ?? tChoice('home_today_plan_empty', localDueCount ?? dueCount, { count: localDueCount ?? dueCount }),
      run: remote?.run ?? null, unclosed: remote?.unclosed ?? null, lastWeek: remote?.lastWeek ?? null,
      // The daily note's door, the same local words online and off: the press opens the note here (`onOpenJournal`), the href is never followed.
      journal: { href: '/notes/today', text: (journalStrings[desktopLocale()] ?? journalStrings.en).journal_today },
      cta: { href: '/plan', label: t('desktop_plan_title') },
      glance: hours ? glanceLines(day, now, hours, region.clock) : undefined,
    } satisfies TodayPlanCardShape & HomeCard;
  }, [remote, saved, refs, blockRefs, events, today, now, region.clock, dueCount, localDueCount, hours]);
  const openTask = async (id: number, open: (task: { tenantId: number; taskId: number }) => void) => {
    const known = refs.get(id);
    if (known) { open({ tenantId: known.tenantId, taskId: known.id }); return; }
    const task = await db?.get<{ tenant_id: number }>('select tenant_id from tasks where id = ?', [id]);
    if (task) open({ tenantId: Number(task.tenant_id), taskId: id });
  };
  return { card, events, openTask, taskFor: (id: number) => refs.get(id), blockFor: (id: number) => blockRefs.get(id), refresh: () => setRefreshKey(key => key + 1) };
}

export function HomeToday({ card, onOpenTask, onOpenPlan, onOpenEvent, onOpenJournal, onRowMenu, onComplete, onBlockComplete, onOpenFocus, onEventHidden, transport, ctaInMasthead }: {
  card: TodayPlanCardShape & HomeCard; onOpenTask(id: number): void; onOpenPlan(day?: string): void; onOpenEvent(id: string): void;
  /** Today's note, found or made. Absent: the card draws no "Today's note" line. */
  onOpenJournal?(): void;
  /** The day sheet's masthead already holds "Plan my day": the card's footer door is not said twice. */
  ctaInMasthead?: boolean;
  onRowMenu?(id: number, anchor: Element | null): void; onComplete?(id: number): void;
  onBlockComplete?(id: number, done: boolean): void; onOpenFocus?(id: number): void;
  /** Resolves to whether the write took — the meeting dialog flips its button only then. */
  onEventHidden?(id: string, hidden: boolean): Promise<boolean> | void;
  transport?: Transport;
}) {
  const timer = useDesktopTimer();
  const region = useRegion();
  const shown = { ...card, journal: onOpenJournal ? card.journal : null, run: timer ? (timer.run && { ...timer.run, canStop: timer.online && timer.run.canStop, canDiscard: timer.online && timer.run.canDiscard }) : null, rows: card.rows.map(row => ({ ...row, blockTaskTime: row.blockTaskTime && timer?.online === true })) };
  const [meeting, setMeeting] = useState<TodayPlanRowShape | null>(null);
  const [blockMenu, setBlockMenu] = useState<{ row: TodayPlanRowShape; place: RowMenuPlace } | null>(null);
  const [eventMenu, setEventMenu] = useState<{ row: TodayPlanRowShape; place: RowMenuPlace } | null>(null);
  const menuPlace = (anchor: Element | null) => {
    const rect = anchor?.getBoundingClientRect();
    return placeFor(rect
      ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, pointer: false }
      : { left: 0, right: document.documentElement.clientWidth, top: 0, bottom: 0, pointer: false }, 150);
  };
  const openBlockMenu = (id: number, anchor: Element | null) => {
    const row = card.rows.find(one => one.blockId === id);
    if (!row) return;
    setBlockMenu({ row, place: menuPlace(anchor) });
  };
  const openEventMenu = (id: string, anchor: Element | null) => {
    const row = card.rows.find(one => one.eventId === id);
    if (row) setEventMenu({ row, place: menuPlace(anchor) });
  };
  return <><div onContextMenu={event => {
    const row = (event.target as Element).closest<HTMLElement>('[data-today-row]');
    if (!row) return;
    event.preventDefault();
    if (row.dataset.taskId) onRowMenu?.(Number(row.dataset.taskId), row.querySelector('[data-row-menu]'));
    else if (row.dataset.blockId) openBlockMenu(Number(row.dataset.blockId), row.querySelector('[data-row-menu]'));
    else if (row.dataset.eventId) openEventMenu(row.dataset.eventId, row.querySelector('[data-row-menu]'));
  }} onClickCapture={event => {
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!anchor) return;
    event.preventDefault();
    const block = anchor.closest<HTMLElement>('[data-block-task]');
    if (anchor.hasAttribute('data-today-journal')) onOpenJournal?.();
    else if (block?.dataset.blockTask) onOpenTask(Number(block.dataset.blockTask));
    // The server's "Close yesterday" link names its day (`?day=`); every other link is the plan as it stands.
    else onOpenPlan(new URL((anchor as HTMLAnchorElement).href, 'http://x').searchParams.get('day') ?? undefined);
  }}>
    <TodayPlanCard card={shown} ctaInMasthead={ctaInMasthead} runFace={timer?.face}
      runStartLabel={t('run_start')} runStopLabel={t('run_stop')} runDiscardLabel={t('run_discard')} runPauseLabel={t('run_pause')} runResumeLabel={t('run_resume')}
      onRunStart={id => timer?.start(id, card.rows.find(row => row.blockTask === id)?.title ?? '')}
      onRunStop={id => timer?.stop(id)} onRunDiscard={() => timer?.discard()} onRunTogglePause={() => timer?.togglePause?.()} icon={glyph => <i className={glyph} aria-hidden="true" />} rowMenuLabel={onRowMenu || onBlockComplete || onEventHidden ? t('row_menu') : null}
      open arranging={false} revealed={false} onReveal={() => {}} markCompleteLabel={t('mark_complete')}
      onOpenParent={onOpenTask} onRowMenu={id => onRowMenu?.(id, document.querySelector(`[data-today-row][data-task-id="${id}"] [data-row-menu]`))} onComplete={id => onComplete?.(id)} onOpenEvent={() => {}} onOpenNote={() => {}} onOpenFile={() => {}}
      onBlockMenu={id => openBlockMenu(id, document.querySelector(`[data-today-row][data-block-id="${id}"] [data-row-menu]`))}
      onEventMenu={id => openEventMenu(id, Array.from(document.querySelectorAll<HTMLElement>('[data-today-row][data-event-id]'))
        .find(row => row.dataset.eventId === id)?.querySelector('[data-row-menu]') ?? null)}
      onOpenTask={onOpenTask} onOpenMeeting={id => {
        const row = card.rows.find(one => one.eventId === id);
        if (row?.type === 'gcal') setMeeting(row); else onOpenEvent(id);
      }} timeBlockDoneLabel={t('time_block_done')}
      repeatLabel={t('repeat')} runPresenceLabel={t('desktop_run_presence')} testID="home-today-timeline" />
  </div>{blockMenu && <MenuPanel bare keys label={blockMenu.row.title} place={blockMenu.place} onClose={() => setBlockMenu(null)} items={[
    { key: 'done', label: t(blockMenu.row.done ? 'time_block_mark_undone' : 'time_block_mark_done'), icon: 'fa-circle-check',
      onPress: () => { onBlockComplete?.(blockMenu.row.blockId!, !blockMenu.row.done); setBlockMenu(null); } },
    ...(blockMenu.row.blockTask ? [{ key: 'open', label: t('time_block_open_task'), icon: 'fa-eye',
      onPress: () => { onOpenTask(blockMenu.row.blockTask!); setBlockMenu(null); } },
      { key: 'focus', label: t('open_in_focus'), icon: 'fa-circle-dot',
        onPress: () => { onOpenFocus?.(blockMenu.row.blockTask!); setBlockMenu(null); } }] : []),
  ]} />}{eventMenu && <MenuPanel bare keys label={eventMenu.row.title} place={eventMenu.place} onClose={() => setEventMenu(null)} items={[
    { key: 'details', label: t('event_open_details'), icon: 'fa-eye', onPress: () => {
      if (eventMenu.row.type === 'gcal') setMeeting(eventMenu.row); else onOpenEvent(eventMenu.row.eventId!);
      setEventMenu(null);
    } },
    ...(safeUrl(eventMenu.row.eventUrl) ? [{ key: 'google', label: t('event_open_google'), icon: 'fa-arrow-up-right-from-square',
      onPress: () => { void openUrl(safeUrl(eventMenu.row.eventUrl)); setEventMenu(null); } }] : []),
    { key: 'hidden', label: t(eventMenu.row.muted ? 'event_show' : 'event_hide'), icon: 'fa-eye-slash',
      onPress: () => { onEventHidden?.(eventMenu.row.eventId!, !eventMenu.row.muted); setEventMenu(null); } },
  ]} />}{meeting && <GoogleEventDialog id={meeting.eventId!} title={meeting.title} when={clockLabel(meeting.time, region.clock)} url={meeting.eventUrl} hidden={meeting.muted}
    transport={transport} setHidden={onEventHidden && (hidden => onEventHidden(meeting.eventId!, hidden))} onClose={() => setMeeting(null)} />}</>;
}
