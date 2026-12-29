/** Main owns the store and Focus writes; the menu window receives plain snapshots. */
import { useEffect, useRef, useState } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import type { Db } from '@piju/core/store/db';
import { readFocusRun } from '@piju/core/store/store';
import type { FocusRun } from '@piju/core/when/focusRun';
import { search } from '@piju/core/view/search';
import { searchNotes } from '@piju/core/view/searchContent';
import { useFocusController } from '@piju/ui/components/app/focus/useFocusController';
import { focusLabels } from '@piju/ui/focus-labels';
import { desktopLocale } from '../screens/workLabels';
import type { TaskRef } from '../views/shared';
import { toHtml } from '@piju/core/prose/html';
import { htmlContext, richWords, useDesktopProse } from '../rich/ProseHtml';
import { attachmentIds, resolveImages } from '../rich/images';
import { t } from '../../../../resources/js/lang/store.js';
import type { Transport } from '@piju/core/wire/types';
import { activityScreen } from '@piju/core/view/activity';
import { useHomeToday } from '../views/HomeToday';
import type { Card } from '@piju/core/view/cards';

const NO_TASKS: Card[] = [];

export type TrayFocusSnapshot = {
  task: { tenantId: number; id: number; title: string; spaceName: string | null } | null;
  descriptionHtml?: string;
  /** The description's attachment images, drawable (`rich/images.ts`); the tray holds no token. */
  descriptionImages?: Record<number, string>;
  descriptionCanTick?: boolean;
  hasPrevious?: boolean; hasNext?: boolean;
  run: FocusRun | null; minutes: number; busy: boolean; ready: boolean;
  steps: { id: number; title: string; done: boolean; busy: boolean }[];
};
type FocusRequest = { action: string; tenantId?: number; taskId?: number; stepId?: number; done?: boolean; minutes?: number };
type Props = { db: Db; today: string; revision: number; lens: number | null; locked: boolean;
  online?: boolean; transport?: Transport; onChanged(): void; onOpen(task?: TaskRef): void };

export function TrayBridge(props: Props) {
  const minute = () => { const now = new Date(); return now.getHours() * 60 + now.getMinutes(); };
  const [now, setNow] = useState(minute);
  useEffect(() => { const id = window.setInterval(() => setNow(minute()), 60_000); return () => clearInterval(id); }, []);
  const timeline = useHomeToday({ db: props.db, tasks: NO_TASKS, today: props.today, now, lens: props.lens,
    revision: props.revision, online: props.online ?? false, transport: props.transport, shown: true });
  const timelineRef = useRef(timeline.card);
  timelineRef.current = timeline.card;
  const activityRef = useRef<Awaited<ReturnType<typeof activityScreen>>['bundles']>([]);
  useEffect(() => { void emitTo('tray', 'tray://today', timeline.card).catch(() => undefined); }, [timeline.card]);
  useEffect(() => {
    let alive = true;
    void activityScreen(props.db, props.today, { days: 7, lens: props.lens, lastSeen: null,
      someone: t('desktop_event_someone'), limit: 12 }).then(feed => {
      if (alive) { activityRef.current = feed.bundles; void emitTo('tray', 'tray://activity', feed.bundles).catch(() => undefined); }
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [props.db, props.today, props.lens, props.revision]);
  const [selection, setSelection] = useState<{ task?: TaskRef; key: number }>({ key: 0 });
  const [request, setRequest] = useState(0);
  const act = useRef<(request: FocusRequest) => void>(() => {});
  const live = useRef(props);
  live.current = props;
  useEffect(() => {
    let alive = true;
    let searchGeneration = 0;
    const focus = listen<FocusRequest>('menu://tray-focus', async ({ payload }) => {
      if (!alive) return;
      if (payload.action === 'focus') {
        setSelection(previous => ({ task: { tenantId: payload.tenantId!, taskId: payload.taskId! }, key: previous.key + 1 }));
      } else if (payload.action === 'resume') {
        const run = await readFocusRun(live.current.db).catch(() => null);
        if (alive && run?.kind === 'focus' && run.breakEndsAt > Date.now()) setSelection(previous => ({ key: previous.key + 1 }));
        if (alive) setRequest(value => value + 1);
      } else if (payload.action === 'request') setRequest(value => value + 1);
      else act.current(payload);
    }).catch(() => () => {});
    const find = listen<string>('menu://search-request', ({ payload }) => {
      const generation = ++searchGeneration;
      const query = payload.trim();
      const { db, today } = live.current;
      void Promise.all([search(db, query, today), searchNotes(db, query)]).then(([tasks, notes]) => {
        if (alive && generation === searchGeneration) return emitTo('tray', 'tray://search', {
          query, tasks: tasks.results, notes: notes.results, capped: tasks.capped || notes.capped,
        });
      }).catch(() => { if (alive && generation === searchGeneration) void emitTo('tray', 'tray://note-error', t('desktop_unavailable_label')).catch(() => undefined); });
    }).catch(() => () => {});
    const todayRequest = listen('menu://today-request', () => {
      void emitTo('tray', 'tray://today', timelineRef.current).catch(() => undefined);
      void emitTo('tray', 'tray://activity', activityRef.current).catch(() => undefined);
    }).catch(() => () => {});
    return () => {
      alive = false; void focus.then(off => off()); void find.then(off => off()); void todayRequest.then(off => off());
      void emitTo('tray', 'tray://session-ended', null).catch(() => undefined);
    };
  }, []);
  return <TrayFocusController {...props} key={selection.key} task={selection.task} request={request} act={act} />;
}

function TrayFocusController({ db, today, revision, lens, locked, onChanged, onOpen, task, request, act }: Props & {
  task?: TaskRef; request: number; act: React.RefObject<(request: FocusRequest) => void>;
}) {
  const [localRevision, setLocalRevision] = useState(0);
  const words = focusLabels(desktopLocale());
  const controller = useFocusController({ db, today, revision: revision + localRevision, lens,
    task: task ? { tenantId: task.tenantId, id: task.taskId } : null, note: words.focusTimerNote,
    onTouch: () => { setLocalRevision(value => value + 1); onChanged(); },
    onFailed: () => { void emitTo('tray', 'tray://note-error', words.focusFailed).catch(() => undefined); },
  });
  const { screen, steps, doneSteps, busySteps, busy, focusMinutes } = controller;
  const prose = useDesktopProse(db, screen?.task ?? null, revision + localRevision);
  act.current = payload => {
    if (payload.action === 'app') {
      onOpen(screen?.task ? { tenantId: screen.task.tenantId, taskId: screen.task.id } : undefined);
      return;
    }
    if (payload.action === 'tick') {
      const matches = screen?.task?.tenantId === payload.tenantId && screen?.task?.id === payload.taskId;
      const result = !locked && screen?.canTick && matches && Number.isInteger(payload.stepId) && payload.stepId! >= 0
        ? controller.onTick(payload.stepId!) : Promise.resolve(false);
      void result.then(ok => emitTo('tray', 'tray://description-ticked', { ...payload, ok })).catch(() => undefined);
      return;
    }
    if (locked) return;
    if (payload.action === 'start') void controller.onStart(payload.minutes ?? undefined);
    if (payload.action === 'stop') void controller.onStop();
    if (payload.action === 'done') void controller.onDone();
    if (payload.action === 'previous') void controller.onPrevious();
    if (payload.action === 'another') void controller.onAnother();
    if (payload.action === 'step' && steps.some(step => step.id === payload.stepId)) void controller.onStep(payload.stepId!, payload.done === true);
  };
  useEffect(() => {
    let alive = true;
    void readFocusRun(db).then(async run => {
      if (!alive) return;
      const snapshot: TrayFocusSnapshot = {
        descriptionCanTick: Boolean(screen?.canTick) && !locked,
        descriptionHtml: screen?.description ? toHtml(screen.description, prose
          ? { ...htmlContext(prose), image: 'attachments' }
          : { mention: () => null, unknown: richWords().mentionUnknown, image: 'attachments' }) : '',
        hasPrevious: controller.hasPrevious, hasNext: screen?.more ?? false,
        task: screen?.task ?? null, run, minutes: focusMinutes, busy: busy || locked, ready: screen !== null,
        steps: steps.map(step => ({ ...step, done: doneSteps.includes(step.id), busy: busySteps.includes(step.id) })),
      };
      await emitTo('tray', 'tray://focus', snapshot);
      // Sent first with stand-ins; again once main has the pictures (cache, else one fetch).
      const ids = attachmentIds(screen?.description ?? '');
      if (!prose?.image || ids.length === 0) return;
      const descriptionImages = await resolveImages(ids, prose.image);
      if (alive && Object.keys(descriptionImages).length > 0) await emitTo('tray', 'tray://focus', { ...snapshot, descriptionImages });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [db, controller.hasPrevious, screen, prose, steps, doneSteps, busySteps, busy, locked, focusMinutes, revision, localRevision, request]);
  return null;
}
