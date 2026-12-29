import { useEffect, useState } from 'react';
import { FilesView, type FilesEmpty, type FilesLabels, type FilesRow, type ActivityTab } from '@piju/ui/components/app/index';
import type { Transport } from '@piju/core/wire/types';
import type { Db } from '@piju/core/store/db';
import { t } from '../../../../resources/js/lang/store.js';

import { FilesToolbar, type FilesPicker, type FilesSearch } from '../../../../resources/js/web/app/FilesToolbar';
import { SpaceViewTabs } from './SpaceViewTabs';
import { calendarTabFace, type CalendarMode } from './mineCalendarPlan';
import { mineLabels } from '@piju/ui/mine-labels';
import { desktopLocale } from '../screens/workLabels';
import { ViewSwitchTabs } from '../../../../resources/js/web/app/ViewSwitchTabs';
import { useLayoutChoice } from '../../../../resources/js/web/app/board/useLayoutChoice';
interface CachedFile { id: number; name: string; task_id: number | null; note_id: number | null; task_title: string }

interface FileScreen {
  tabs: { label: string; items: ActivityTab[] };
  search: FilesSearch;
  clearHref: string | null;
  files: FilesRow[];
  truncated: boolean;
  truncatedNote: string | null;
  empty: FilesEmpty | null;
  labels: FilesLabels;
  countChip: string;
  totalChip: string | null;
  pickers: { type: FilesPicker; uploader: FilesPicker | null; sort: FilesPicker };
}

/** A board's web file cabinet over its authenticated online data. */
export function DesktopFiles({ db, tenantId, spaceId, transport, online, onBack, backLabel, onOpenFile, onOpenTask, onOpenNote, onView, onCounts, calendarMode }: {
  db?: Db;
  tenantId?: number;
  spaceId: number;
  transport?: Transport;
  online: boolean;
  onBack(): void;
  onView?(view: string, mode?: CalendarMode): void;
  /** The device's last-used calendar mode — the Calendar tab's word (over the server's, which is the web's). */
  calendarMode?: CalendarMode;
  onCounts?(count: string, total: string | null): void;
  backLabel: string;
  onOpenFile(file: Pick<FilesRow, 'id' | 'name'>): void;
  onOpenTask(taskId: number): void;
  /** A note's file names its note (A1). */
  onOpenNote?(noteId: number): void;
}) {
  const [screen, setScreen] = useState<FileScreen | null>(null);
  const [query, setQuery] = useState('?view=files&fsort=recent');
  const [layout, setLayout] = useLayoutChoice();
  const [cached, setCached] = useState<CachedFile[]>([]);

  useEffect(() => {
    if (online || !db || tenantId === undefined) return undefined;
    let active = true;
    void db.all<CachedFile>(
        // A task's files through its links; a note's (A1) through the note's own board.
        `select distinct a.id, a.original_name as name, a.task_id, a.note_id, coalesce(t.title, n.title) as task_title, a.created_at
         from attachments a
         left join tasks t on t.tenant_id = a.tenant_id and t.id = a.task_id
         left join links l on l.tenant_id = a.tenant_id and l.task_id = a.task_id
         left join notes n on n.tenant_id = a.tenant_id and n.id = a.note_id
         where a.tenant_id = ? and (l.space_id = ? or n.space_id = ?) order by a.created_at desc, a.id desc`, [tenantId, spaceId, spaceId]
      ).then(rows => {
      if (active) setCached(rows);
    }).catch(() => { if (active) setCached([]); });
    return () => { active = false; };
  }, [db, tenantId, spaceId, online]);

  useEffect(() => {
    if (!online || !transport) return undefined;
    let active = true;
    void transport({ method: 'GET', path: `/api/v1/spaces/${spaceId}/files${query}`, headers: { Accept: 'application/json' } })
      .then(answer => { if (active && answer.status === 200) setScreen(answer.body as FileScreen); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [spaceId, transport, online, query]);

  useEffect(() => { if (screen) onCounts?.(screen.countChip, screen.totalChip); }, [screen, onCounts]);

  if (!online) return <div className="tasks-shell tasks-shell--page">
    {onView ? <div className="tasks-toolbar"><SpaceViewTabs current="files" calendarMode={calendarMode} onView={onView} /></div>
      : <><button type="button" onClick={onBack}>← {backLabel}</button><h1>{t('desktop_files_title')}</h1></>}
    <div className="tasks-pane tasks-pane--stack">
    {cached.length === 0 && <p>{t('desktop_files_empty')}</p>}
    {cached.map(file => <div key={file.id} className="tasks-file-row">
      <button type="button" onClick={() => onOpenFile(file)}>{file.name}</button>
      <button type="button" onClick={() => file.note_id ? onOpenNote?.(file.note_id) : onOpenTask(file.task_id!)}>{file.task_title}</button>
    </div>)}
    </div>
  </div>;
  if (!screen) return <p>{t('loading')}</p>;

  const navigate = (href: string) => {
    const params = new URL(href, 'https://web.piju.app').searchParams;
    params.set('view', 'files');
    setQuery(`?${params}`);
  };
  return <div className="tasks-shell tasks-shell--page" onClickCapture={event => {
    const link = event.target instanceof Element ? event.target.closest('[data-view-switch] a') : null;
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const params = new URL(link.getAttribute('href')!, 'https://web.piju.app').searchParams;
    const view = params.get('view') ?? 'board';
    if (view !== 'files') onView ? onView(view, (params.get('cal') ?? undefined) as CalendarMode | undefined) : onBack();
  }}>
    <FilesToolbar tabs={<ViewSwitchTabs tabs={{ ...screen.tabs, items: screen.tabs.items.map(item => item.key === 'calendar'
      ? { ...item, ...calendarTabFace(calendarMode, mineLabels(desktopLocale()).calendarChrome.mode) } : item) }} />} pickers={screen.pickers} search={screen.search}
      clearHref={screen.clearHref} labels={screen.labels} layout={layout} chooseLayout={setLayout} onNavigate={navigate} />
    <div className="tasks-pane tasks-pane--stack">
    <FilesView files={screen.files} truncated={screen.truncated} truncatedNote={screen.truncatedNote} empty={screen.empty}
      labels={screen.labels} layout={layout} icon={glyph => <i className={glyph} aria-hidden="true" />}
      onOpen={onOpenFile} onNavigate={href => {
        const taskId = Number(href.match(/^\/items\/(\d+)\/open/)?.[1]);
        if (taskId > 0) { onOpenTask(taskId); return; }
        const noteId = Number(href.match(/^\/notes\/(\d+)\/open/)?.[1]);
        if (noteId > 0) { onOpenNote?.(noteId); return; }
        const fileId = Number(href.match(/^\/attachments\/(\d+)/)?.[1]);
        const file = screen.files.find(row => row.id === fileId);
        if (file) onOpenFile(file);
      }} />
    </div>
  </div>;
}
