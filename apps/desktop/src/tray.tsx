import type { TrayTimerSnapshot } from './chrome/DesktopTimer';
import { useEffect, useRef, useState } from 'react';
import { linksViaMain, useLinkClicks, routeInApp } from './rich/links';
import { DesktopTheme } from './DesktopTheme';
import { mirroredLook, publishLook } from './look';
import { Button } from '@piju/ui/components/system/Button';
import { RenderedProse, type TickAnswer } from '../../../resources/js/web/app/RenderedProse';
import { useImageHost } from './rich/images';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { t } from '../../../resources/js/lang/store.js';
import { installTooltips } from '../../../resources/js/web/tooltip';
import { applyLocale, LOCALE_CHANGED, mirroredLocale } from './locale';
import { DESKTOP_BASE_URL } from './session/session';
import type { TrayFocusSnapshot } from './chrome/TrayBridge';
import type { Card } from '@piju/core/view/cards';
import type { TodayPlanCardShape } from '@piju/ui/components/app/home/cards/today_plan';
import type { ActivityBundle } from '@piju/core/view/activity';
import { FocusStart } from '@piju/ui/components/app/focus/FocusStart';
import { FOCUS_CLAMPS } from '@piju/core/view/focus';
import { focusLabels } from '@piju/ui/focus-labels';
import { countdownLabel } from '@piju/core/when';
import { addDays } from '@piju/core/when/day';
import { clockLabel, localMoment } from '@piju/core/when/format';
import { useRegion } from './region';
import { ArrowBendDownRightIcon } from '@phosphor-icons/react/dist/csr/ArrowBendDownRight';
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
import { StopIcon } from '@phosphor-icons/react/dist/csr/Stop';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/csr/ArrowRight';
import { FocusNavigation } from '@piju/ui/components/app/focus/FocusNavigation';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/csr/ArrowSquareOut';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretUpIcon } from '@phosphor-icons/react/dist/csr/CaretUp';
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock';
import { HourglassIcon } from '@phosphor-icons/react/dist/csr/Hourglass';
import { WaveformIcon } from '@phosphor-icons/react/dist/csr/Waveform';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { CopyIcon } from '@phosphor-icons/react/dist/csr/Copy';
import { FolderIcon } from '@phosphor-icons/react/dist/csr/Folder';
import { FunnelSimpleIcon } from '@phosphor-icons/react/dist/csr/FunnelSimple';
import { GearSixIcon } from '@phosphor-icons/react/dist/csr/GearSix';
import { LinkSimpleIcon } from '@phosphor-icons/react/dist/csr/LinkSimple';
import { ListChecksIcon } from '@phosphor-icons/react/dist/csr/ListChecks';
import { ListPlusIcon } from '@phosphor-icons/react/dist/csr/ListPlus';
import { NoteIcon } from '@phosphor-icons/react/dist/csr/Note';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { PushPinIcon } from '@phosphor-icons/react/dist/csr/PushPin';
import { PowerIcon } from '@phosphor-icons/react/dist/csr/Power';
import { SignInIcon } from '@phosphor-icons/react/dist/csr/SignIn';
import { SquaresFourIcon } from '@phosphor-icons/react/dist/csr/SquaresFour';
import { TargetIcon } from '@phosphor-icons/react/dist/csr/Target';
import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import '../../../resources/css/tokens.css';
import '../../../resources/css/shared/rich.css';
import './tray.css';

type Row = { tenantId: number; taskId: number; title: string; priority: string;
  spaceName: string | null; workspaceName: string | null; isPersonal: boolean; openSubtasks: number; dueDate: string | null };
type ContextFacts = { tenantId: number; taskId: number; canEdit: boolean; online: boolean; pending: boolean;
  type: string; subtasks: number; targets: { spaceId: number; name: string; isPersonal: boolean }[];
  parents: { id: number; title: string }[]; parentsLoading?: boolean; error?: boolean };
type ContextStage = 'menu' | 'convert' | 'spaces' | 'parent' | 'delete' | 'milestone' | 'note' | 'space' | 'copy';
type TaskContext = { row: Row; x: number; y: number; stage: ContextStage; facts: ContextFacts | null; includeSubtasks: boolean };
type Glance = {
  today: string;
  heading: string; openLabel: string; completeLabel: string; priorityLabel: string;
  allLabel: string; urgentLabel: string; highLabel: string; mediumLabel: string; lowLabel: string;
  emptyLabel: string; rows: Row[]; needsRows: Row[]; tomorrowRows: Row[]; weekRows: Row[]; assignedRows: Row[];
};
type Scope = 'needs' | 'today' | 'tomorrow' | 'week' | 'assigned';
type Group = 'priority' | 'date' | 'space' | 'none';
type Sort = 'date' | 'priority' | 'title';
type Order = 'asc' | 'desc';
type Snapshot = { glance: Glance | null; priority: string; scope: Scope; openAtLogin: boolean; focusActive?: boolean; timerActive?: boolean };
type TrayNote = { tenantId: number; id: number; title: string; spaceName: string | null; pinned: boolean; colour?: string; folderName?: string | null };
type NotesSnapshot = { query: string; latest?: TrayNote[]; pinned?: TrayNote[]; results?: TrayNote[] };
type NoteContext = { note: TrayNote; x: number; y: number; deleting: boolean };
type ShortcutRow = { which: string; keys: string; problem: string | null };

function shortcutLabel(keys: string, mac: boolean): string {
  const names: Record<string, [string, string]> = {
    ctrl: ['⌃', 'Ctrl'], control: ['⌃', 'Ctrl'], alt: ['⌥', 'Alt'], option: ['⌥', 'Alt'],
    shift: ['⇧', 'Shift'], super: ['⌘', 'Win'], cmd: ['⌘', 'Win'], command: ['⌘', 'Win'],
  };
  return keys.split('+').map(part => names[part.toLowerCase()]?.[mac ? 0 : 1] ?? part.replace(/^(Key|Digit)/, ''))
    .join(mac ? '' : '+');
}

const actionIcons = {
  task: ListPlusIcon, note: NoteIcon, focus: TargetIcon, open: ArrowSquareOutIcon,
  complete: CheckIcon, link: LinkSimpleIcon, duplicate: CopyIcon, followup: ArrowBendDownRightIcon,
  convert: SquaresFourIcon, space: FolderIcon, delete: TrashIcon, back: ArrowLeftIcon,
  settings: GearSixIcon, autostart: SignInIcon, quit: PowerIcon, pin: PushPinIcon,
};

function ActionIcon({ name }: { name: keyof typeof actionIcons }) {
  const Icon = actionIcons[name];
  return <Icon className="tray-action-icon" size={18} weight="regular" aria-hidden="true" />;
}

function FocusDescription({ focus }: { focus: TrayFocusSnapshot }) {
  const words = focusLabels(mirroredLocale() ?? 'en');
  const body = useRef<HTMLDivElement>(null);
  // Main resolved them (`TrayBridge`): this window holds no token. A late map remounts this (its key).
  const images = useImageHost(async id => focus.descriptionImages?.[id] ?? null);
  useLinkClicks(body);
  useEffect(() => routeInApp((kind, id) => {
    void invoke(kind === 'note' ? 'tray_note_open' : 'tray_task', kind === 'note'
      ? { tenantId: focus.task!.tenantId, noteId: id, action: 'window' }
      : { tenantId: focus.task!.tenantId, taskId: id, action: 'app' }).catch(() => undefined);
  }), [focus.task?.tenantId]);
  // A note link's popover offers its post-it too: main opens it.
  useEffect(() => linksViaMain(id => { void invoke('tray_note_open', { tenantId: focus.task!.tenantId, noteId: id, action: 'postit' }).catch(() => undefined); }),
    [focus.task?.tenantId]);
  const tick = async (index: number): Promise<TickAnswer> => {
    const task = focus.task!;
    return new Promise(resolve => {
      let stop = () => {};
      let settled = false;
      const finish = (ok: boolean) => { settled = true; clearTimeout(timeout); stop(); resolve(ok ? { ok: true } : { ok: false, stale: false, html: null }); };
      const timeout = window.setTimeout(() => finish(false), 10000);
      void listen<{ tenantId: number; taskId: number; stepId: number; ok: boolean }>('tray://description-ticked', ({ payload }) => {
        if (payload.tenantId === task.tenantId && payload.taskId === task.id && payload.stepId === index) finish(payload.ok);
      }).then(off => {
        stop = off;
        if (settled) { off(); return; }
        return invoke('tray_focus', { action: 'tick', tenantId: task.tenantId, taskId: task.id, stepId: index });
      }).catch(() => finish(false));
    });
  };
  return <div ref={body} className="tray-focus-description" tabIndex={0} role="region" aria-label={t('description')}><div ref={images} style={{ display: 'contents' }}><RenderedProse expanded html={focus.descriptionHtml!} canTick={Boolean(focus.descriptionCanTick) && !focus.busy}
    moreLabel={words.focusDescriptionMore} lessLabel={words.focusDescriptionLess} onTick={tick} /></div></div>;
}

function TaskContextItems({ context, action, stage, toggleSubtasks }: {
  context: TaskContext; action(which: string, targetId?: number): void; stage(next: ContextStage): void; toggleSubtasks(): void;
}) {
  const facts = context.facts;
  const editable = facts?.canEdit === true;
  const onlineEdit = editable && facts.online && !facts.pending;
  const item = (icon: keyof typeof actionIcons, label: string, press: () => void, disabled = false, danger = false) =>
    <button type="button" role="menuitem" disabled={disabled} className={danger ? 'tray-danger' : undefined} onClick={press}>
      <ActionIcon name={icon} />{label}
    </button>;
  const back = <button type="button" role="menuitem" className="tray-context-back" onClick={() => stage('menu')}>
    <ActionIcon name="back" />{t('menu_back')}
  </button>;
  const form = (key: string, multiple: boolean) => { const words = t(key).split('|'); return words[multiple ? 1 : 0] ?? words[0]; };
  const choice = (value: string, label: string, targetId?: number) => item('complete', label, () => action(value, targetId));
  switch (context.stage) {
    case 'convert': return <>{back}
      {choice('convert-task', t('type_task'))}
      {item('convert', t('type_milestone'), () => stage('milestone'))}
      {choice('convert-approval', t('type_approval'))}
      {item('followup', t('convert_subtask'), () => stage('parent'), !onlineEdit)}
      {item('note', t('convert_note'), () => stage('note'), !onlineEdit)}
      {item('space', t('convert_space'), () => stage('space'), !onlineEdit)}
    </>;
    case 'spaces': return <>{back}{(facts?.subtasks ?? 0) > 0 && <button type="button" role="menuitemcheckbox"
      aria-checked={context.includeSubtasks} onClick={toggleSubtasks}>
      <ActionIcon name="complete" />{t('include_subtasks')}: {context.includeSubtasks ? '✓' : ''}
    </button>}{facts?.targets.length ? facts.targets.map(target =>
      <div key={target.spaceId}>{choice('link-space', target.isPersonal ? t('personal_space') : target.name, target.spaceId)}</div>)
      : <p className="tray-context-note">{t('desktop_tray_today_empty')}</p>}</>;
    case 'copy': return <>{back}<p className="tray-context-note">{t('copy_task_link_body')}</p>
      <input className="tray-copy" aria-label={t('prompt_link')} readOnly value={`${DESKTOP_BASE_URL}/items/${context.row.taskId}/open`}
        onFocus={event => event.currentTarget.select()} /></>;
    case 'parent': return <>{back}{facts?.parents.length ? facts.parents.map(parent =>
      <div key={parent.id}>{choice('convert-subtask', parent.title, parent.id)}</div>)
      : <p className="tray-context-note">{t(facts?.parentsLoading ? 'loading' : 'no_parent_options')}</p>}</>;
    case 'milestone': case 'note': case 'space': {
      const kind = context.stage;
      return <>{back}<p className="tray-context-note">{t(`confirm_${kind}`)}</p>
        {kind === 'milestone' ? <p className="tray-context-note">{t('confirm_milestone_cost')}</p>
          : kind === 'note' ? <><p className="tray-context-note">{t('confirm_note_body')}</p>
            <p className="tray-context-note">{t('confirm_note_keeps')} {t('confirm_note_loses')}</p></>
            : <><p className="tray-context-note">{t('confirm_space_body')}</p>
              <p className="tray-context-note">{t('confirm_space_subtasks')} {t('confirm_space_grants')} {t('confirm_space_loses')}</p></>}
        {item('convert', t(`confirm_${kind}_go`), () => action(`convert-${kind}`))}</>;
    }
    case 'delete': {
      const multiple = (facts?.subtasks ?? 0) !== 1;
      return <>{back}<p className="tray-context-note">{t('delete_title')} {t('delete_bin_note')}</p>
        {(facts?.subtasks ?? 0) > 0 ? <>
          {item('delete', form('delete_take', multiple), () => action('delete'), false, true)}
          {item('space', form('delete_keep', multiple), () => action('delete-promote'), false, true)}
        </> : item('delete', t('delete_go'), () => action('delete'), false, true)}</>;
    }
    default: return <>
      {!facts && <p className="tray-context-note">{t('loading')}</p>}
      {facts?.error && <p className="tray-context-note">{t('desktop_unavailable_label')}</p>}
      {item('duplicate', t('duplicate_task'), () => action('duplicate'), !onlineEdit)}
      {item('followup', t('create_follow_up'), () => action('follow-up'), !onlineEdit)}
      {item('complete', facts?.type === 'approval' ? t('open_task_details') : t('mark_complete'),
        () => action(facts?.type === 'approval' ? 'open' : 'complete'), !facts)}
      {item('convert', `${t('convert_to')} ›`, () => stage('convert'), !editable)}
      {item('space', `${t('add_to_space')} ›`, () => stage('spaces'), !editable || !facts.targets.length)}
      <div className="tray-menu-rule" />
      {item('open', t('open_task_details'), () => action('open'))}
      {item('open', t('desktop_tray_open_note_in_app'), () => action('app'))}
      {item('focus', t('open_in_focus'), () => action('focus'))}
      {item('link', t('copy_task_link'), () => action('copy'), context.row.taskId < 0)}
      <div className="tray-menu-rule" />
      {item('delete', t('delete_task'), () => stage('delete'), !editable, true)}
    </>;
  }
}

export function Tray() {
  const mac = /mac/i.test(navigator.platform || navigator.userAgent);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const region = useRegion();
  const [view, setView] = useState<'tasks' | 'today' | 'notes' | 'activity' | 'search' | 'focus' | 'timer'>('tasks');
  const [todayPlan, setTodayPlan] = useState<TodayPlanCardShape | null>(null);
  const [activity, setActivity] = useState<ActivityBundle[]>([]);
  const [todayMenu, setTodayMenu] = useState<{ row: TodayPlanCardShape['rows'][number] & { tenantId?: number | null }; x: number; y: number } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<{ query: string; tasks: Card[]; notes: TrayNote[]; capped: boolean } | null>(null);
  const [searchContext, setSearchContext] = useState<{ task: Card; x: number; y: number } | null>(null);
  const [timer, setTimer] = useState<TrayTimerSnapshot | null>(null);
  const timerIdentity = useRef<string | null>(null);
  const [timerQuery, setTimerQuery] = useState('');
  const timerAction = (action: string, taskId?: number) => { void invoke('tray_timer', { action, ...(taskId === undefined ? {} : { taskId }) }).catch(() => setError(t('desktop_change_save_failed'))); };
  const [focus, setFocus] = useState<TrayFocusSnapshot | null>(null);
  const [now, setNow] = useState(Date.now());
  const focusWords = focusLabels(mirroredLocale() ?? 'en');
  const focusAction = (action: string, extra = {}) => { void invoke('tray_focus', { action, ...extra }).catch(() => setError(t('desktop_change_save_failed'))); };
  const [notesTab, setNotesTab] = useState<'latest' | 'pinned'>('latest');
  const [noteQuery, setNoteQuery] = useState('');
  const [notes, setNotes] = useState<NotesSnapshot | null>(null);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<'scope' | 'notes-scope' | 'filter' | 'group' | 'sort' | 'order' | 'priority' | 'actions' | 'app' | null>(null);
  const [group, setGroup] = useState<Group>(() => (['priority', 'date', 'space', 'none'].includes(localStorage.getItem('tray-group') ?? '') ? localStorage.getItem('tray-group') : 'priority') as Group);
  const [sort, setSort] = useState<Sort>(() => (['date', 'priority', 'title'].includes(localStorage.getItem('tray-sort') ?? '') ? localStorage.getItem('tray-sort') : 'date') as Sort);
  const [order, setOrder] = useState<Order>(() => localStorage.getItem('tray-order') === 'desc' ? 'desc' : 'asc');
  const [shortcuts, setShortcuts] = useState<ShortcutRow[]>([]);
  const [context, setContext] = useState<TaskContext | null>(null);
  const [noteContext, setNoteContext] = useState<NoteContext | null>(null);
  const [closing, setClosing] = useState(false);
  const contextRef = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const refresh = () => { void invoke<Snapshot>('tray_snapshot').then(setSnapshot).catch(() => setError(t('desktop_unavailable_label'))); };

  useEffect(() => {
    void applyLocale(mirroredLocale(), { mirror: false }).then(() => redraw(n => n + 1));
    const syncLook = () => publishLook(mirroredLook());
    window.addEventListener('storage', syncLook);
    const onFocus = () => {
      syncLook();
      void invoke('tray_today_request').catch(() => undefined);
      void invoke<Snapshot>('tray_snapshot').then(value => {
        setSnapshot(value);
        if (value?.timerActive) { setView('timer'); timerAction('request'); }
        else if (value?.focusActive) { setView('focus'); focusAction('resume'); }
      }).catch(() => setError(t('desktop_unavailable_label')));
    };
    onFocus();
    window.addEventListener('focus', onFocus);
    const changed = listen('tray://changed', refresh);
    const taskContext = listen<ContextFacts>('tray://task-context', event => setContext(previous =>
      previous?.row.tenantId === event.payload.tenantId && previous.row.taskId === event.payload.taskId
        ? { ...previous, facts: event.payload } : previous));
    const noteRows = listen<NotesSnapshot>('tray://notes', event => {
      setNotes(event.payload);
      setResults(previous => previous?.query === event.payload.query && event.payload.results
        ? { ...previous, notes: event.payload.results } : previous);
    });
    const noteError = listen<string>('tray://note-error', event => setError(event.payload));
    const opening = listen('tray://opening', () => { setClosing(false); onFocus(); });
    const searchRows = listen<NonNullable<typeof results>>('tray://search', event => setResults(event.payload));
    const timerError = listen<string>('tray://timer-error', ({ payload }) => setError(payload));
    const timerState = listen<TrayTimerSnapshot>('tray://timer', ({ payload }) => {
      const identity = payload.run?.startedAt ?? null;
      if (identity && identity !== timerIdentity.current) setView('timer');
      timerIdentity.current = identity;
      setTimer(payload);
    });
    const focusState = listen<TrayFocusSnapshot>('tray://focus', event => setFocus(event.payload));
    const todayState = listen<TodayPlanCardShape>('tray://today', event => setTodayPlan(event.payload));
    const activityState = listen<ActivityBundle[]>('tray://activity', event => setActivity(event.payload));
    const sessionEnded = listen('tray://session-ended', () => {
      timerIdentity.current = null;
      setTimer(null); setTimerQuery(''); setFocus(null); setResults(null); setNotes(null); setSearchQuery(''); setNoteQuery('');
      setContext(null); setNoteContext(null); setSearchContext(null); setTodayMenu(null); setTodayPlan(null); setActivity([]); setMenu(null); setView('tasks'); refresh();
    });
    const hiding = listen('tray://closing', () => setClosing(true));
    const locale = listen<string>(LOCALE_CHANGED, event => {
      void applyLocale(event.payload, { mirror: false }).then(() => redraw(n => n + 1));
    });
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', syncLook);
      void changed.then(off => off());
      void taskContext.then(off => off());
      void noteRows.then(off => off());
      void noteError.then(off => off());
      void opening.then(off => off());
      void searchRows.then(off => off());
      void focusState.then(off => off());
      void todayState.then(off => off());
      void activityState.then(off => off());
      void timerState.then(off => off());
      void timerError.then(off => off());
      void sessionEnded.then(off => off());
      void hiding.then(off => off());
      void locale.then(off => off());
    };
  }, []);
  useEffect(() => {
    if (view !== 'search') return;
    const request = () => { void invoke('tray_search', { query: searchQuery }).catch(() => setError(t('desktop_unavailable_label'))); };
    const timer = window.setTimeout(request, 150);
    window.addEventListener('focus', request);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', request); };
  }, [view, searchQuery]);
  useEffect(() => {
    if (view !== 'focus' && view !== 'timer') return;
    if (view === 'timer') timerAction('request'); else focusAction('request');
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [view]);
  useEffect(() => {
    setMenu(null); setContext(null); setNoteContext(null); setSearchContext(null);
  }, [view]);
  useEffect(() => {
    if (!searchContext) return;
    contextRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setSearchContext(null); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [searchContext]);
  useEffect(() => {
    if (view !== 'notes') return;
    const request = () => { void invoke('tray_notes', { query: noteQuery }).catch(() => setError(t('desktop_unavailable_label'))); };
    const timer = window.setTimeout(() => {
      request();
    }, 150);
    window.addEventListener('focus', request);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', request); };
  }, [view, noteQuery]);
  useEffect(() => {
    if (!context) return;
    contextRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setContext(null); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [context]);
  useEffect(() => {
    if (!noteContext) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setNoteContext(null); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [noteContext]);

  const glance = snapshot?.glance;
  const priority = snapshot?.priority ?? 'all';
  const scope = snapshot?.scope ?? 'needs';
  const source = glance ? ({ needs: glance.needsRows, today: glance.rows, tomorrow: glance.tomorrowRows,
    week: glance.weekRows, assigned: glance.assignedRows })[scope] ?? glance.needsRows : [];
  const rows = source.filter(row => priority === 'all' || row.priority === priority);
  const rank = (value: string) => ({ urgent: 0, high: 1, medium: 2, low: 3 }[value] ?? 4);
  const compare = (a: Row, b: Row) => {
    const value = sort === 'priority' ? rank(a.priority) - rank(b.priority)
      : sort === 'title' ? a.title.localeCompare(b.title) : (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
    return (order === 'asc' ? value : -value) || a.title.localeCompare(b.title);
  };
  const groupKey = (row: Row) => group === 'priority' ? row.priority : group === 'date' ? row.dueDate ?? ''
    : group === 'space' ? row.spaceName ?? row.workspaceName ?? '' : '';
  const grouped: Record<string, Row[]> = {};
  for (const row of rows) (grouped[groupKey(row)] ??= []).push(row);
  const groups = Object.entries(grouped).sort(([a], [b]) =>
    (group === 'priority' ? rank(a) - rank(b) : a.localeCompare(b)) * (order === 'asc' ? 1 : -1));
  const scopes: [Scope, string][] = [['needs', t('desktop_tray_needs_you')], ['today', t('due_today')],
    ['tomorrow', t('due_tomorrow')], ['week', t('desktop_tray_next_seven')], ['assigned', t('scope_assigned')]];
  const scopeLabel = scopes.find(([key]) => key === scope)?.[1] ?? scopes[0][1];
  const priorities = glance ? [
    ['all', glance.allLabel], ['urgent', glance.urgentLabel], ['high', glance.highLabel],
    ['medium', glance.mediumLabel], ['low', glance.lowLabel],
  ] : [];
  const groupOptions: [Group, string][] = [['priority', t('priority')], ['date', t('desktop_tray_date')],
    ['space', t('space')], ['none', t('desktop_tray_none')]];
  const sortOptions: [Sort, string][] = [['date', t('desktop_tray_date')], ['priority', t('priority')], ['title', t('desktop_tray_title')]];
  const orderOptions: [Order, string][] = [['asc', t('desktop_tray_ascending')], ['desc', t('desktop_tray_descending')]];
  const saveView = (kind: 'group' | 'sort' | 'order', value: string) => {
    localStorage.setItem(`tray-${kind}`, value);
    if (kind === 'group') setGroup(value as Group);
    else if (kind === 'sort') setSort(value as Sort);
    else setOrder(value as Order);
    setMenu('filter');
  };
  const shortcut = (which: string) => {
    const row = shortcuts.find(one => one.which === which);
    return row?.keys && !row.problem ? shortcutLabel(row.keys, mac) : '';
  };
  const commandKey = mac ? '⌘' : 'Ctrl+';
  const hint = (label: string) => label ? <span className="tray-action-shortcut" aria-hidden="true">{label}</span> : null;

  const choose = (value: string) => {
    if (!snapshot) return;
    setMenu(null);
    setSnapshot({ ...snapshot, priority: value });
    void invoke<Snapshot>('tray_priority_set', { priority: value }).then(setSnapshot).catch(() => refresh());
  };
  const chooseScope = (value: Scope) => {
    if (!snapshot) return;
    setMenu(null);
    setSnapshot({ ...snapshot, scope: value });
    void invoke<Snapshot>('tray_scope_set', { scope: value }).then(setSnapshot).catch(refresh);
  };
  const dueLabel = (date: string | null): string => {
    if (!date) return '';
    if (date === glance?.today) return t('due_today');
    if (glance?.today && date === addDays(glance.today, 1)) return t('due_tomorrow');
    return new Intl.DateTimeFormat(mirroredLocale() ?? undefined, { day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00`));
  };
  const subtasksLabel = (count: number) => {
    const words = t('open_subtasks_tick', { count }).split('|');
    return words[count === 1 ? 0 : 1] ?? words[0];
  };
  const where = (row: Row) => row.isPersonal ? t('personal_space') : row.workspaceName ?? '';
  const shownNotes = notes?.query === noteQuery.trim() ? notes : null;
  const noteRows = noteQuery.trim().length >= 2 ? shownNotes?.results ?? [] : shownNotes?.[notesTab] ?? [];
  const noteWhere = (note: TrayNote) => [note.spaceName, note.folderName].filter(Boolean).join(' · ');
  const openNote = (note: TrayNote) => {
    void invoke('tray_note_open', { tenantId: note.tenantId, noteId: note.id })
      .catch(() => setError(t('desktop_unavailable_label')));
  };
  const noteAction = (note: TrayNote, which: 'postit' | 'app' | 'pin' | 'unpin' | 'delete') => {
    setNoteContext(null);
    setError('');
    void invoke('tray_note_open', { tenantId: note.tenantId, noteId: note.id, action: which, query: view === 'search' ? searchQuery.trim() : noteQuery.trim() })
      .catch(() => setError(t('desktop_change_save_failed')));
  };
  const openNoteContext = (event: React.MouseEvent, note: TrayNote) => {
    event.preventDefault();
    setMenu(null);
    setContext(null);
    setNoteContext({ note, x: Math.max(8, Math.min(event.clientX, window.innerWidth - 232)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 210)), deleting: false });
  };
  const task = async (row: Row, action: 'open' | 'app' | 'complete' | 'focus') => {
    try {
      setError('');
      await invoke('tray_task', { tenantId: row.tenantId, taskId: row.taskId, action });
      if (action === 'focus') { setFocus(null); setView('focus'); }
      if (action === 'complete') setSnapshot(previous => {
        if (!previous?.glance) return previous;
        const keep = (other: Row) => other.tenantId !== row.tenantId || other.taskId !== row.taskId;
        const g = previous.glance;
        return { ...previous, glance: { ...g, rows: g.rows.filter(keep), needsRows: g.needsRows.filter(keep),
          tomorrowRows: g.tomorrowRows.filter(keep), weekRows: g.weekRows.filter(keep), assignedRows: g.assignedRows.filter(keep) } };
      });
    } catch { setError(t('desktop_change_save_failed')); refresh(); }
  };
  const action = (which: string) => {
    setMenu(null);
    if (which === 'focus') { setView('focus'); focusAction('resume'); return; }
    void invoke('tray_action', { action: which }).then(() => {
      if (which === 'autostart') refresh();
    }).catch(() => setError(t('desktop_unavailable_label')));
  };
  const contextAction = (row: Row, which: string, targetId?: number) => {
    if (which === 'copy') {
      void (navigator.clipboard?.writeText(`${DESKTOP_BASE_URL}/items/${row.taskId}/open`) ?? Promise.reject())
        .then(() => { setError(''); setContext(null); }, () => setContext(previous => previous && { ...previous, stage: 'copy' }));
      return;
    }
    setContext(null);
    if (which === 'complete' || which === 'open' || which === 'app' || which === 'focus') void task(row, which);
    else void invoke('tray_task', { tenantId: row.tenantId, taskId: row.taskId, action: which, targetId,
      includeSubtasks: context?.includeSubtasks ?? true }).catch(() => setError(t('desktop_change_save_failed')));
  };
  const openContext = (event: React.MouseEvent, row: Row) => {
    event.preventDefault();
    setMenu(null);
    setContext({ row, x: Math.max(8, Math.min(event.clientX, window.innerWidth - 232)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 400)), stage: 'menu', facts: null, includeSubtasks: true });
    void invoke('tray_task', { tenantId: row.tenantId, taskId: row.taskId, action: 'context' })
      .catch(() => setContext(previous => previous && { ...previous, facts: { tenantId: row.tenantId, taskId: row.taskId,
        canEdit: false, online: false, pending: true, type: 'task', subtasks: 0, targets: [], parents: [], error: true } }));
  };

  const groupLabel = (key: string) => group === 'priority' ? t(`priority_${key}`) : group === 'date' ? dueLabel(key || null) || t('desktop_tray_none')
    : key || t('desktop_tray_none');

  const found = results?.query === searchQuery.trim() ? results : null;
  const searchTask = (card: Card, action: 'open' | 'app') => {
    setSearchContext(null);
    void task({ ...card, taskId: card.id, isPersonal: false, openSubtasks: 0 }, action);
  };
  const taskElapsed = timer?.run ? timer.run.elapsedSeconds + (timer.run.paused ? 0 : Math.max(0, now - timer.observedAt) / 1000) : 0;
  const todayTask = (row: TodayPlanCardShape['rows'][number] & { tenantId?: number | null }, action: 'open' | 'complete' | 'reopen' | 'focus') => {
    const taskId = row.taskId ?? row.blockTask;
    if (!taskId || !row.tenantId) return;
    setTodayMenu(null);
    void invoke('tray_task', { tenantId: row.tenantId, taskId, action })
      .then(() => { if (action === 'focus') setView('focus'); })
      .catch(() => setError(t('desktop_change_save_failed')));
  };
  const todayBlock = (row: TodayPlanCardShape['rows'][number] & { tenantId?: number | null }) => {
    if (!row.blockId || !row.tenantId) return;
    setTodayMenu(null);
    void invoke('tray_block', { tenantId: row.tenantId, blockId: row.blockId, done: !row.done })
      .catch(() => setError(t('desktop_change_save_failed')));
  };
  const openTodayMenu = (event: React.MouseEvent, row: TodayPlanCardShape['rows'][number] & { tenantId?: number | null }) => {
    event.preventDefault();
    if (!row.taskId && !row.blockId) return;
    setTodayMenu({ row, x: Math.max(8, Math.min(event.clientX, window.innerWidth - 232)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 150)) });
  };
  const running = focus?.run?.kind === 'focus' && focus.run.breakEndsAt > now ? focus.run : null;
  const inBreak = running !== null && now >= running.focusEndsAt;

  const renderFocus = (duration: React.ReactNode, start: React.ReactNode) => <section className="tray-focus-panel" aria-label={focusWords.focus}>
        <div className="tray-focus-heading tray-focus-top">
          <p className="tray-focus-space">{focus?.task?.spaceName}</p>
          {focus?.ready && focus.task && <FocusNavigation previousLabel={focusWords.focusPrevious} nextLabel={t('focus_next')}
          hasPrevious={focus.hasPrevious ?? false} hasNext={focus.hasNext ?? true} disabled={focus.busy}
          icon={glyph => glyph === 'fas fa-arrow-left' ? <ArrowLeftIcon size={18} /> : <ArrowRightIcon size={18} />}
          onPrevious={() => focusAction('previous')} onNext={() => focusAction('another')} />}
          <button className="tray-icon" type="button" data-tip={t('desktop_tray_open_note_in_app')}
            aria-label={t('desktop_tray_open_note_in_app')} onClick={() => focusAction('app')}><ActionIcon name="open" /></button>
        </div>
      <div className="tray-list tray-focus-page">
        {!focus?.ready ? <p className="tray-empty">{t('loading')}</p> : focus.task ? <>
          <h1>{focus.task.title}</h1>
          {focus.descriptionHtml && <FocusDescription key={`${focus.task.tenantId}:${focus.task.id}:${focus.descriptionHtml}:${Object.keys(focus.descriptionImages ?? {}).length}`} focus={focus} />}
          {running && <div className="tray-countdown" role="timer">
            <strong>{countdownLabel(((inBreak ? running.breakEndsAt : running.focusEndsAt) - now) / 1000)}</strong>
            <span>{inBreak ? focusWords.focusTimerBreakPhase : focusWords.focusTimerFocusPhase}</span>
          </div>}
          {duration && <div style={{ marginBottom: 16 }}>{duration}</div>}
          {focus.steps.map(step => <label className="tray-focus-step" key={step.id}>
            <input type="checkbox" checked={step.done} disabled={focus.busy || step.busy}
              onChange={event => focusAction('step', { stepId: step.id, done: event.target.checked })} />{step.title}
          </label>)}
        </> : <p className="tray-empty">{focusWords.focusNone}</p>}
      </div>
      {focus?.ready && focus.task && <div className="tray-focus-actions">
        {start ?? (running && <button className="tray-focus-stop" type="button" disabled={focus.busy} onClick={() => focusAction('stop')}><StopIcon size={16} aria-hidden="true" />{focusWords.focusTimerStop}</button>)}
        <Button tone="primary" size="md" icon={<ActionIcon name="complete" />} disabled={focus.busy} onPress={() => focusAction('done')} label={focusWords.focusDone} />

      </div>}
    </section>;

  return <DesktopTheme><main className={`tray${closing ? ' tray-closing' : ''}`}>
    <nav className="tray-tabs" aria-label={t('desktop_tray_view_options')}>
      <button type="button" aria-label={t('tasks')} data-tip={t('tasks')} aria-current={view === 'tasks' ? 'page' : undefined} onClick={() => { setView('tasks'); setMenu(null); }}><ListChecksIcon size={20} aria-hidden="true" /></button>
      <button type="button" aria-label={t('home_today_plan')} data-tip={t('home_today_plan')} aria-current={view === 'today' ? 'page' : undefined} onClick={() => { setView('today'); setMenu(null); void invoke('tray_today_request'); }}><HourglassIcon size={20} aria-hidden="true" /></button>
      <button type="button" aria-label={t('desktop_tray_notes')} data-tip={t('desktop_tray_notes')} aria-current={view === 'notes' ? 'page' : undefined} onClick={() => { setView('notes'); setMenu(null); }}><NoteIcon size={20} aria-hidden="true" /></button>
      <button type="button" aria-label={t('activity_tab')} data-tip={t('activity_tab')} aria-current={view === 'activity' ? 'page' : undefined} onClick={() => { setView('activity'); setMenu(null); void invoke('tray_today_request'); }}><WaveformIcon size={20} aria-hidden="true" /></button>
      <button type="button" aria-label={t('search')} data-tip={t('search')} aria-current={view === 'search' ? 'page' : undefined} onClick={() => setView('search')}><MagnifyingGlassIcon size={20} aria-hidden="true" /></button>
      <button type="button" aria-label={focusWords.focus} data-tip={focusWords.focus} aria-current={view === 'focus' ? 'page' : undefined} onClick={() => setView('focus')}><TargetIcon size={20} aria-hidden="true" /></button>
      <button type="button" aria-label={t('desktop_timer')} data-tip={t('desktop_timer')} aria-current={view === 'timer' ? 'page' : undefined} onClick={() => setView('timer')}><ClockIcon size={20} aria-hidden="true" /></button>
    </nav>
    {view === 'tasks' && <header className="tray-head">
      <button className="tray-scope" type="button" aria-haspopup="menu" aria-expanded={menu === 'scope'}
        onClick={() => { setContext(null); setMenu(menu === 'scope' ? null : 'scope'); }}>
        {scopeLabel}<CaretDownIcon className="tray-scope-caret" size={14} weight="bold" aria-hidden="true" />
      </button>
      <button className="tray-icon" type="button" aria-label={t('desktop_tray_view_options')}
        aria-haspopup="menu" aria-expanded={menu === 'filter'} onClick={() => { setContext(null); setMenu(menu === 'filter' ? null : 'filter'); }}>
        <FunnelSimpleIcon size={18} aria-hidden="true" />
      </button>
    </header>}
    {view === 'today' && <header className="tray-head"><strong>{t('home_today_plan')}</strong>
      <button className="tray-icon" type="button" aria-label={todayPlan?.cta.label ?? t('home_today_plan')}
        data-tip={todayPlan?.cta.label ?? t('home_today_plan')} onClick={() => action('plan')}>
        <i className="fas fa-arrow-right" aria-hidden="true" />
      </button>
    </header>}
    {view === 'activity' && <header className="tray-head tray-notes-head"><strong>{t('activity_tab')}</strong></header>}
    {view === 'notes' && <header className="tray-head tray-notes-head">
      <button className="tray-scope" type="button" aria-haspopup="menu" aria-expanded={menu === 'notes-scope'}
        onClick={() => { setContext(null); setNoteContext(null); setMenu(menu === 'notes-scope' ? null : 'notes-scope'); }}>
        {notesTab === 'latest' ? t('desktop_tray_latest') : t('desktop_pinned')}
        <CaretDownIcon className="tray-scope-caret" size={14} weight="bold" aria-hidden="true" />
      </button>
    </header>}
    {menu && <><button className="tray-dismiss" type="button" aria-label={t('desktop_sync_dismiss')} onClick={() => setMenu(null)} />
      <div className={`tray-menu tray-menu-${menu}`} role="menu" aria-label={menu === 'scope' ? scopeLabel : menu === 'notes-scope' ? t('desktop_tray_notes') : t('desktop_tray_more_actions')}>
        {menu === 'scope' ? scopes.map(([value, label]) => <button type="button" role="menuitemradio"
          aria-checked={scope === value} key={value} onClick={() => chooseScope(value)}>
          <span className="tray-menu-check">{scope === value ? '✓' : ''}</span>{label}
        </button>) : menu === 'notes-scope' ? ([['latest', t('desktop_tray_latest')], ['pinned', t('desktop_pinned')]] as const).map(([value, label]) =>
          <button type="button" role="menuitemradio" aria-checked={notesTab === value} key={value}
            onClick={() => { setNotesTab(value); setMenu(null); }}>
            <span className="tray-menu-check">{notesTab === value ? '✓' : ''}</span>{label}
          </button>) : menu === 'filter' ? <>
          <button role="menuitem" type="button" onClick={() => setMenu('group')}>{t('desktop_tray_group_by')}<span className="tray-menu-value">{groupOptions.find(([key]) => key === group)?.[1]} ›</span></button>
          <button role="menuitem" type="button" onClick={() => setMenu('sort')}>{t('desktop_tray_sort_by')}<span className="tray-menu-value">{sortOptions.find(([key]) => key === sort)?.[1]} ›</span></button>
          <button role="menuitem" type="button" onClick={() => setMenu('order')}>{t('desktop_tray_order')}<span className="tray-menu-value">{orderOptions.find(([key]) => key === order)?.[1]} ›</span></button>
          <div className="tray-menu-rule" />
          <button role="menuitem" type="button" onClick={() => setMenu('priority')}>{glance?.priorityLabel ?? t('priority')}<span className="tray-menu-value">{priorities.find(([key]) => key === priority)?.[1]} ›</span></button>
        </> : menu === 'group' || menu === 'sort' || menu === 'order' ? <>
          <button role="menuitem" type="button" onClick={() => setMenu('filter')}>‹ {t('menu_back')}</button>
          {(menu === 'group' ? groupOptions : menu === 'sort' ? sortOptions : orderOptions).map(([value, label]) =>
            <button type="button" role="menuitemradio" aria-checked={(menu === 'group' ? group : menu === 'sort' ? sort : order) === value}
              key={value} onClick={() => saveView(menu, value)}><span className="tray-menu-check">{(menu === 'group' ? group : menu === 'sort' ? sort : order) === value ? '✓' : ''}</span>{label}</button>)}
        </> : menu === 'priority' ? priorities.map(([value, label]) => <button type="button" role="menuitemradio"
          aria-checked={priority === value} key={value} onClick={() => choose(value)}>
          <span className="tray-menu-check">{priority === value ? '✓' : ''}</span>{label}
        </button>) : menu === 'actions' ? <>
          <button role="menuitem" type="button" onClick={() => action('task')}><ActionIcon name="task" />{t('desktop_menu_new_task_ellipsis')}{hint(shortcut('task'))}</button>
          <button role="menuitem" type="button" onClick={() => action('note')}><ActionIcon name="note" />{t('desktop_menu_new_note')}{hint(shortcut('note'))}</button>
          <button role="menuitem" type="button" onClick={() => action('focus')}><ActionIcon name="focus" />{t('desktop_menu_new_focus')}{hint(`${commandKey}6`)}</button>
        </> : <>
          <button role="menuitem" type="button" onClick={() => action('settings')}><ActionIcon name="settings" />{t('desktop_menu_settings')}{hint(`${commandKey},`)}</button>
          <button role="menuitem" type="button" onClick={() => action('open')}><ActionIcon name="open" />{t('desktop_tray_open_main')}</button>
          <div className="tray-menu-rule" />
          <button role="menuitemcheckbox" aria-checked={snapshot?.openAtLogin ?? false} type="button" onClick={() => action('autostart')}>
            <ActionIcon name="autostart" />{t('desktop_menu_open_at_login')}
            <span className="tray-action-check">{snapshot?.openAtLogin ? '✓' : ''}</span>
          </button>
          <div className="tray-menu-rule" />
          <button role="menuitem" type="button" onClick={() => action('quit')}><ActionIcon name="quit" />{t('desktop_menu_quit', { app: 'PiJu' })}{hint(`${commandKey}Q`)}</button>
        </>}
      </div></>}
    {view === 'tasks' ? <div className="tray-list" role="list" aria-live="polite" onContextMenu={event => event.preventDefault()}>
      {rows.length ? groups.map(([key, groupRows]) => <section key={key}>
        {group !== 'none' && <div className="tray-group">{groupLabel(key)}</div>}
        {groupRows.sort(compare).map(row => <div className="tray-row" role="listitem" key={`${row.tenantId}:${row.taskId}`}
        onContextMenu={event => openContext(event, row)}>
        <button className="tray-check" type="button" role="checkbox" aria-checked="false" data-priority={row.priority}
          aria-label={`${glance!.completeLabel}: ${row.title}${row.openSubtasks ? `, ${subtasksLabel(row.openSubtasks)}` : ''}`}
          title={glance!.completeLabel} onClick={() => void task(row, 'complete')}>
          {row.openSubtasks > 0 && <ListChecksIcon className="tray-action-icon" size={11} weight="bold" aria-hidden="true" />}
        </button>
        <div className="tray-row-main">
          <button className="tray-title" type="button" title={`${glance!.openLabel}: ${row.title}`}
            onClick={() => void task(row, 'open')}>{row.title}</button>
          {(where(row) || row.priority === 'urgent' || row.priority === 'high') && <div className="tray-row-meta">
            {where(row) && <span>{where(row)}</span>}
            {(row.priority === 'urgent' || row.priority === 'high') && <span data-priority={row.priority}>{t(`priority_${row.priority}`)}</span>}
          </div>}
        </div>
        <div className="tray-row-end">
        {row.dueDate && <span className="tray-due" data-late={glance?.today && row.dueDate < glance.today ? 'true' : undefined}>{dueLabel(row.dueDate)}</span>}
        <button className="tray-focus" type="button" data-tip={t('open_in_focus')}
          aria-label={`${t('open_in_focus')}: ${row.title}`} onClick={() => void task(row, 'focus')}>
          <ActionIcon name="focus" />
        </button>
        </div>
      </div>)}</section>) : <p className="tray-empty">{glance?.emptyLabel ?? t('desktop_tray_today_empty')}</p>}
    </div> : view === 'today' ? <div className="tray-list tray-today" role="list">
      {todayPlan?.rows.length ? todayPlan.rows.map((row, index) => {
        const target = row as typeof row & { tenantId?: number | null; label?: string };
        const runningHere = timer?.run?.taskId === row.blockTask && row.blockTask !== null;
        return <div key={`${row.type}:${row.taskId ?? row.blockId ?? row.eventId ?? index}`} className="tray-today-row" role="listitem"
          data-next={row.next || undefined} data-done={row.done || undefined} onContextMenu={event => openTodayMenu(event, target)}>
          <span className="tray-today-time">{target.label ?? row.time}</span>
          <span className="tray-today-kind" aria-hidden="true"><i className={`fas ${row.type === 'task' ? 'fa-list-check'
            : row.glyph ?? (row.type === 'time_block' ? 'fa-hourglass-half' : 'fa-calendar')}`} /></span>
          <button type="button" className="tray-today-title" disabled={!row.eventId && (!target.tenantId || (!row.taskId && !row.blockTask))}
            onClick={() => row.eventId ? action('plan') : todayTask(target, 'open')}>{row.title}</button>
          {row.blockTask && (runningHere ? <button type="button" className="tray-today-run" onClick={() => timerAction('stop')}>{countdownLabel(taskElapsed)}</button>
            : row.blockTaskTime && <button type="button" className="tray-today-run" aria-label={`${t('run_start')}: ${row.title}`}
                onClick={() => timerAction('start', row.blockTask!)}><PlayIcon size={15} weight="fill" aria-hidden="true" /></button>)}
          {(row.taskId || row.blockId) && <button type="button" className="tray-today-more" aria-label={`${t('row_menu')}: ${row.title}`}
            onClick={event => openTodayMenu(event, target)}><DotsThreeIcon size={20} weight="bold" aria-hidden="true" /></button>}
        </div>;
      }) : <p className="tray-empty">{todayPlan?.empty ?? t('loading')}</p>}
      {todayPlan?.overflow && <button type="button" className="tray-today-link" onClick={() => action('plan')}>{todayPlan.overflow.text}</button>}
      {todayPlan?.unclosed && <button type="button" className="tray-today-link" onClick={() => action('plan')}><i className="fas fa-moon" aria-hidden="true" />{todayPlan.unclosed.text}</button>}
      {todayPlan?.lastWeek && <button type="button" className="tray-today-link" onClick={() => action('plan')}><i className="fas fa-moon" aria-hidden="true" />{todayPlan.lastWeek.text}</button>}
      {todayPlan?.journal && <button type="button" className="tray-today-link" onClick={() => action('journal')}><i className="fas fa-calendar-day" aria-hidden="true" />{todayPlan.journal.text}</button>}
      {timer?.run && <div className="tray-today-presence" role="timer">{timer.run.title} · {countdownLabel(taskElapsed)}</div>}
    </div> : view === 'activity' ? <div className="tray-list" role="list">
      {activity.length ? activity.map(bundle => <div className="tray-activity-row" role="listitem" key={bundle.key}>
        <span className="tray-activity-actor">{bundle.actor}</span>
        {bundle.subject.kind === 'task' ? <button type="button" className="tray-activity-text" onClick={() => {
          void invoke('tray_task', { tenantId: bundle.tenantId, taskId: bundle.subject.id, action: 'open' });
        }}>{bundle.text}</button> : <span className="tray-activity-text">{bundle.text}</span>}
        <time dateTime={bundle.at}>{new Intl.DateTimeFormat(mirroredLocale() ?? undefined, { day: 'numeric', month: 'short' }).format(new Date(bundle.at))} {clockLabel(localMoment(bundle.at)?.time ?? null, region.clock)}</time>
      </div>) : <p className="tray-empty">{t('desktop_activity_empty', { count: 7 })}</p>}
    </div> : view === 'notes' ? <>
      <label className="tray-notes-search"><MagnifyingGlassIcon size={17} aria-hidden="true" />
        <input type="search" aria-label={t('desktop_search_notes_label')} placeholder={t('desktop_search_notes_label')} value={noteQuery} onChange={event => setNoteQuery(event.target.value)} />
      </label>
      <div className="tray-list tray-notes-list" role="list" onContextMenu={event => event.preventDefault()}>
        {noteRows.map(note => <div className="tray-note" role="listitem" key={`${note.tenantId}:${note.id}`}
          onContextMenu={event => openNoteContext(event, note)}>
          <button type="button" onClick={() => openNote(note)}><span className="tray-note-glyph" data-colour={note.colour ?? 'yellow'}>
            <NoteIcon size={18} aria-hidden="true" /></span>
            <span className="tray-note-main"><span className="tray-note-title">{note.title}</span><small>{noteWhere(note)}</small></span>
            {note.pinned && <PushPinIcon size={16} aria-label={t('desktop_pinned')} />}
          </button>
        </div>)}
        {shownNotes && noteRows.length === 0 && <p className="tray-empty">{noteQuery.trim().length >= 2 ? t('desktop_search_notes_empty') : notesTab === 'pinned' ? t('desktop_tray_no_pinned_notes') : t('desktop_tray_no_recent_notes')}</p>}
      </div>
    </> : view === 'search' ? <>
      <label className="tray-notes-search"><MagnifyingGlassIcon size={17} aria-hidden="true" />
        <input autoFocus type="search" aria-label={t('search')} placeholder={t('search')} value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
      </label>
      <div className="tray-list" role="list" aria-live="polite">
        {searchQuery.trim().length < 2 ? <p className="tray-empty">{t('desktop_tray_search_waiting')}</p> : !found ? <p className="tray-empty">{t('loading')}</p> : <>
          {found.tasks.length > 0 && <div className="tray-group">{t('tasks')}</div>}
          {found.tasks.map(card => <div className="tray-note" role="listitem" data-done={card.done || undefined} key={`task:${card.tenantId}:${card.id}`}
            onContextMenu={event => { event.preventDefault(); setNoteContext(null); setSearchContext({ task: card,
              x: Math.max(8, Math.min(event.clientX, window.innerWidth - 232)), y: Math.max(8, Math.min(event.clientY, window.innerHeight - 90)) }); }}>
            <button type="button" onClick={() => searchTask(card, 'open')}><ListChecksIcon size={18} aria-hidden="true" />
              <span className="tray-note-main"><span className="tray-note-title">{card.title}</span><small>{[card.workspaceName, card.spaceName].filter(Boolean).join(' · ')}</small></span>
            </button>
          </div>)}
          {found.notes.length > 0 && <div className="tray-group">{t('desktop_tray_notes')}</div>}
          {found.notes.map(note => <div className="tray-note" role="listitem" key={`note:${note.tenantId}:${note.id}`}
            onContextMenu={event => { setSearchContext(null); openNoteContext(event, note); }}>
            <button type="button" onClick={() => openNote(note)}><NoteIcon size={18} aria-hidden="true" />
              <span className="tray-note-main"><span className="tray-note-title">{note.title}</span><small>{noteWhere(note)}</small></span>
            </button>
          </div>)}
          {!found.tasks.length && !found.notes.length && <p className="tray-empty">{t('desktop_tray_search_empty')}</p>}
          {found.capped && <p className="tray-empty">{t('desktop_search_capped')}</p>}
        </>}
      </div>
    </> : view === 'timer' ? <section className="tray-list tray-focus-page" aria-label={t('desktop_timer')}>
      {timer?.run ? <>
        <div className="tray-focus-heading"><p className="tray-focus-space">{timer.spaceName}</p>
          <button className="tray-icon" type="button" data-tip={t('desktop_tray_open_note_in_app')} aria-label={t('desktop_tray_open_note_in_app')} onClick={() => timerAction('app')}><ActionIcon name="open" /></button>
        </div>
        <h1>{timer.run.title}</h1>
        <div className="tray-countdown" role="timer"><strong>{countdownLabel(taskElapsed)}</strong></div>
        <div className="tray-focus-controls">
          <Button tone="ghost" size="md" disabled={!timer.online || !timer.run.canStop} onPress={() => timerAction('pause')} label={t(timer.run.paused ? 'run_resume' : 'run_pause')} />
          <button className="tray-focus-stop" type="button" disabled={!timer.online || !timer.run.canStop} onClick={() => timerAction('stop')}>{t('run_stop')}</button>
        </div>
      </> : <>
        <div className="tray-focus-heading"><strong>{t('desktop_timer_recent')}</strong>
          {!!timer?.recents?.length && <button className="tray-focus-stop" type="button" onClick={() => timerAction('clear')}>{t('desktop_timer_clear')}</button>}
        </div>
        <label className="tray-notes-search"><MagnifyingGlassIcon size={17} aria-hidden="true" />
          <input type="search" aria-label={t('desktop_timer_search')} placeholder={t('desktop_timer_search')} value={timerQuery} onChange={event => setTimerQuery(event.target.value)} />
        </label>
        {(timer?.recents ?? []).filter(row => `${row.title} ${row.spaceName ?? ''}`.toLocaleLowerCase().includes(timerQuery.trim().toLocaleLowerCase())).map(row => <div className="tray-timer-recent" key={row.taskId}>
          <button className="tray-timer-start" type="button" disabled={!timer?.online} aria-label={t('desktop_timer_restart', { title: row.title })} onClick={() => timerAction('start', row.taskId)}>
            <ClockIcon size={18} aria-hidden="true" /><span className="tray-note-main"><span className="tray-note-title">{row.title}</span><small>{row.spaceName}</small></span>
          </button>
          <button className="tray-icon" type="button" aria-label={t('desktop_timer_remove', { title: row.title })} data-tip={t('desktop_timer_remove', { title: row.title })} onClick={() => timerAction('remove', row.taskId)}><TrashIcon size={16} aria-hidden="true" /></button>
        </div>)}
        {!(timer?.recents ?? []).some(row => `${row.title} ${row.spaceName ?? ''}`.toLocaleLowerCase().includes(timerQuery.trim().toLocaleLowerCase())) && <p className="tray-empty">{t(timerQuery.trim() ? 'desktop_tray_search_empty' : 'desktop_timer_recent_empty')}</p>}
        {timer && !timer.online && <p className="tray-empty">{t('mobile_needs_connection')}</p>}
      </>}

    </section> : (focus?.ready && focus.task && !running
      ? <FocusStart key={`${focus.task.tenantId}:${focus.task.id}:${focus.minutes}`} minutes={focus.minutes}
          min={FOCUS_CLAMPS.minMinutes} max={FOCUS_CLAMPS.maxMinutes} busy={focus.busy}
          labels={{ duration: t('focus_run_duration'), hint: t('focus_run_duration_hint'), invalid: focusWords.focusMinutesInvalid, start: focusWords.focusTimerStart }}
          icon={<PlayIcon size={16} weight="fill" aria-hidden="true" />} onStart={minutes => focusAction('start', { minutes })}>{renderFocus}</FocusStart>
      : renderFocus(null, null))}
    {searchContext && <><button className="tray-context-dismiss" type="button" aria-label={t('desktop_sync_dismiss')} onClick={() => setSearchContext(null)} />
      <div className="tray-context" role="menu" ref={contextRef} style={{ left: searchContext.x, top: searchContext.y }}>
        <button type="button" role="menuitem" onClick={() => searchTask(searchContext.task, 'app')}><ActionIcon name="open" />{t('desktop_tray_open_note_in_app')}</button>
      </div>
    </>}
    {error && <p className="tray-error" role="alert">{error}</p>}
    <footer className="tray-footer">
      <button type="button" aria-label={t('desktop_tray_more_actions')} aria-haspopup="menu" aria-expanded={menu === 'actions'}
        onClick={() => { setContext(null); setMenu(menu === 'actions' ? null : 'actions');
          void invoke<ShortcutRow[]>('shortcuts').then(setShortcuts).catch(() => setShortcuts([])); }}>
        <ActionIcon name="task" />{t('desktop_tray_new')} <CaretUpIcon className="tray-footer-arrow" size={14} aria-hidden="true" />
      </button>
      <button type="button" aria-haspopup="menu" aria-expanded={menu === 'app'}
        onClick={() => { setContext(null); setMenu(menu === 'app' ? null : 'app'); }}>
        <ActionIcon name="settings" />PiJu <CaretUpIcon className="tray-footer-arrow" size={14} aria-hidden="true" />
      </button>
    </footer>
    {context && <><button className="tray-context-dismiss" type="button" aria-label={t('desktop_sync_dismiss')}
      onClick={() => setContext(null)} />
      <div className="tray-context" role="menu" ref={contextRef}
        aria-label={`${t('desktop_tray_more_actions')}: ${context.row.title}`}
        style={{ left: context.x, top: context.y, maxHeight: window.innerHeight - context.y - 16 }}>
        <TaskContextItems context={context} action={(which, targetId) => contextAction(context.row, which, targetId)}
          stage={next => setContext(previous => previous && { ...previous, stage: next })}
          toggleSubtasks={() => setContext(previous => previous && { ...previous, includeSubtasks: !previous.includeSubtasks })} />
      </div></>}
    {todayMenu && <><button className="tray-context-dismiss" type="button" aria-label={t('desktop_sync_dismiss')} onClick={() => setTodayMenu(null)} />
      <div className="tray-context" role="menu" style={{ left: todayMenu.x, top: todayMenu.y }}>
        {(todayMenu.row.taskId || todayMenu.row.blockTask) && <button type="button" role="menuitem" onClick={() => todayTask(todayMenu.row, 'open')}><ActionIcon name="open" />{t('open_in_new_window')}</button>}
        {todayMenu.row.taskId && <button type="button" role="menuitem" onClick={() => todayTask(todayMenu.row, todayMenu.row.done ? 'reopen' : 'complete')}>
          <ActionIcon name="complete" />{t(todayMenu.row.done ? 'mark_incomplete' : 'mark_complete')}</button>}
        {todayMenu.row.blockId && <button type="button" role="menuitem" onClick={() => todayBlock(todayMenu.row)}>
          <ActionIcon name="complete" />{t(todayMenu.row.done ? 'time_block_mark_undone' : 'time_block_mark_done')}</button>}
        {todayMenu.row.taskId || todayMenu.row.blockTask ? <button type="button" role="menuitem" onClick={() => todayTask(todayMenu.row, 'focus')}><ActionIcon name="focus" />{t('open_in_focus')}</button> : null}
      </div></>}
    {noteContext && <><button className="tray-context-dismiss" type="button" aria-label={t('desktop_sync_dismiss')}
      onClick={() => setNoteContext(null)} />
      <div className="tray-context" role="menu" aria-label={`${t('desktop_tray_more_actions')}: ${noteContext.note.title}`}
        style={{ left: noteContext.x, top: noteContext.y, maxHeight: window.innerHeight - noteContext.y - 16 }}>
        {noteContext.deleting ? <>
          <p className="tray-context-note">{t('note_confirm_delete')}</p>
          <button type="button" role="menuitem" onClick={() => setNoteContext(null)}><ActionIcon name="back" />{t('confirm_cancel')}</button>
          <button type="button" role="menuitem" className="tray-danger" onClick={() => noteAction(noteContext.note, 'delete')}>
            <ActionIcon name="delete" />{t('delete_go')}
          </button>
        </> : <>
          <button type="button" role="menuitem" onClick={() => noteAction(noteContext.note, 'postit')}><ActionIcon name="note" />{t('note_postit')}</button>
          <button type="button" role="menuitem" onClick={() => noteAction(noteContext.note, 'app')}><ActionIcon name="open" />{t('desktop_tray_open_note_in_app')}</button>
          <button type="button" role="menuitem" onClick={() => noteAction(noteContext.note, noteContext.note.pinned ? 'unpin' : 'pin')}>
            <ActionIcon name="pin" />{t(noteContext.note.pinned ? 'note_unpin' : 'note_pin')}
          </button>
          <div className="tray-menu-rule" />
          <button type="button" role="menuitem" className="tray-danger" onClick={() => setNoteContext({ ...noteContext, deleting: true })}>
            <ActionIcon name="delete" />{t('note_delete')}
          </button>
        </>}
      </div></>}
  </main></DesktopTheme>;
}

installTooltips();
const root = document.getElementById('root');
if (root) createRoot(root).render(<Tray />);
