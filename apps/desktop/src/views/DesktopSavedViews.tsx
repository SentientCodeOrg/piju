import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Db } from '@piju/core/store/db';
import { defaultSavedView, storedSavedViews, type StoredSavedView } from '@piju/core/store/store';
import { createSavedView, deleteSavedView, updateSavedView } from '@piju/core/actions/write';
import { presetsFor } from '@piju/core/view/presets';
import { writeViewState, type MineNarrow, type MineSortEntry, type MineGroupBy } from '@piju/core/view/mine';
import { MineSavedViews } from '@piju/ui/components/app/mine/MineSavedViews';
import { mineLabels } from '@piju/ui/mine-labels';
import { t } from '../../../../resources/js/lang/store.js';
import type { MineView } from './MineToolbar';

export interface SavedViewPlace {
  kind: 'mine' | 'board';
  tenantId?: number;
  spaceId?: number;
  view: MineView;
  mode: string | null;
  scope: string;
  narrow: MineNarrow;
  sorts: MineSortEntry[];
  group: MineGroupBy;
  filter: number | null;
  me: number | null;
}

const KINDS: Record<MineView, string> = {
  board: 'fas fa-table-columns', list: 'fas fa-list', calendar: 'fas fa-calendar-days', timeline: 'fas fa-chart-gantt', matrix: 'fas fa-table-cells-large',
};

/** The same local rows and queued commands as the phone, in the web's shared picker. */
export function DesktopSavedViews({ db, place, revision, locked, openDefault, locale, icon, onApply, onChanged }: {
  db: Db; place: SavedViewPlace; revision: number; locked: boolean; openDefault: boolean; locale: string;
  icon(glyph: string): ReactNode;
  onApply(view: StoredSavedView | { state: string }): void;
  onChanged(): void;
}) {
  const [views, setViews] = useState<StoredSavedView[]>([]);
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const defaultOpened = useRef(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const actions = useRef(new Map<string, () => void>());
  const scopeKey = place.kind === 'mine' ? 'mine' : `${place.tenantId}:${place.spaceId}`;
  useEffect(() => {
    let active = true;
    void storedSavedViews(db, place.kind === 'mine' ? { mine: true } : { tenantId: place.tenantId!, spaceId: place.spaceId! })
      .then(rows => {
        if (!active) return;
        setViews(rows);
        if (openDefault && !defaultOpened.current) {
          defaultOpened.current = true;
          const chosen = defaultSavedView(rows);
          if (chosen) onApply(chosen);
        }
      })
      .catch(error => { if (active) setStatus(String(error)); });
    return () => { active = false; };
  }, [db, scopeKey, revision, openDefault]);
  useEffect(() => {
    const node = wrapper.current;
    if (!node) return;
    const click = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      const action = anchor && node.contains(anchor) ? actions.current.get(anchor.getAttribute('href') ?? '') : undefined;
      if (action) { event.preventDefault(); action(); }
    };
    node.addEventListener('click', click, true);
    return () => node.removeEventListener('click', click, true);
  }, []);

  const state = writeViewState({ sort: place.sorts, group: place.group, narrow: place.narrow, filter: place.filter }, place.me);
  const current = views.find(one => one.state === state && (one.scope ?? 'all') === place.scope
    && one.view === place.view && (one.view !== 'calendar' || (one.mode ?? 'month') === (place.mode ?? 'month'))) ?? null;
  const words = mineLabels(locale);
  // The one list of smart lists (core), scoped to the screen; the first five names are the generated Mine words.
  const presetNames: Record<string, string> = {
    incomplete: words.toolbar.quickIncomplete, mine: t('quick_mine'), overdue: words.toolbar.windowOverdue,
    'due-week': words.toolbar.windowNextWeek, completed: words.toolbar.quickCompleted,
  };
  const presets = presetsFor(place.kind).map(one => ({ key: one.key, icon: one.icon, name: presetNames[one.key] ?? t(one.nameKey.replace(/^app\./, '')), state: one.state }));
  const links = new Map<string, () => void>();
  const link = (href: string, action: () => void) => { links.set(href, action); return href; };
  const presetRows = presets.map(one => ({ ...one, href: link(`#saved:preset:${one.key}`, () => onApply({ state: one.state })), isOn: current === null && place.scope === 'all' && state === one.state }));
  const rows = views.map(one => ({
    id: one.id, name: one.name,
    href: KINDS[one.view as MineView] ? link(`#saved:view:${one.id}`, () => onApply(one)) : null,
    unavailable: !KINDS[one.view as MineView],
    isCurrent: current?.id === one.id, isDefault: one.isDefault,
    kind: KINDS[one.view as MineView] ? { icon: KINDS[one.view as MineView], label: one.view === 'matrix' ? t('view_matrix') : words[one.view as Exclude<MineView, 'matrix'>] } : null,
  }));
  actions.current = links;
  const fail = (error: unknown) => setStatus(error instanceof Error ? error.message : String(error));
  const run = async (id: number, operation: () => Promise<unknown>) => {
    if (locked) return;
    setStatus(null);
    setBusy(was => new Set(was).add(id));
    try { await operation(); onChanged(); } catch (error) { fail(error); }
    finally { setBusy(was => { const next = new Set(was); next.delete(id); return next; }); }
  };
  const named = (id: number) => views.find(one => one.id === id)?.name ?? '';
  return <div ref={wrapper} className="tasks-picker tasks-saved-menu" data-picker-anchor="tasks-saved-btn">
    <MineSavedViews
      label={current?.name ?? presetRows.find(one => one.isOn)?.name ?? words.toolbar.savedViews}
      isOn={current !== null || presetRows.some(one => one.isOn)} title={words.toolbar.savedViews}
      closeLabel={words.toolbar.closePanel} presets={presetRows} rows={rows}
      showAddBox={!locked} showHint={false} hintText=""
      saveThisLabel={words.savedView.saveThis} nameHint={words.savedView.nameHint} nameMax={120}
      saveLabel={words.savedView.saveThis} renameLabel={words.savedView.rename}
      updateLabel={words.savedView.update} deleteLabel={words.savedView.delete}
      setDefaultLabel={t(place.kind === 'mine' ? 'saved_view_open_mine_here' : 'saved_view_set_default')}
      unsetDefaultLabel={t(place.kind === 'mine' ? 'saved_view_stop_mine_here' : 'saved_view_unset_default')}
      unavailableLabel={t('saved_view_unavailable')} statusMessage={status}
      createBusy={creating} busyIds={busy}
      onCreate={name => {
        if (locked) return;
        const trimmed = name.trim();
        if (views.some(one => one.name.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase())) { setStatus(words.savedView.nameTaken(trimmed)); return; }
        setCreating(true); setStatus(null);
        void createSavedView(db, { name: trimmed, view: place.view, mode: place.mode, scope: place.kind === 'mine' ? place.scope : null,
          state, ...(place.kind === 'board' ? { spaceId: place.spaceId } : {}) })
          .then(onChanged).catch(fail).finally(() => setCreating(false));
      }}
      onRename={async (id, name) => {
        if (locked) return { ok: false };
        if (views.some(one => one.id !== id && one.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) return { ok: false, error: words.savedView.nameTaken(name) };
        try { await updateSavedView(db, id, { name }); onChanged(); return { ok: true }; }
        catch (error) { fail(error); return { ok: false, error: String(error) }; }
      }}
      onToggleDefault={(id, nextOn) => void run(id, () => updateSavedView(db, id, { isDefault: nextOn }))}
      onUpdate={id => { if (window.confirm(`${t('saved_view_overwrite_title').replace(':name', named(id))}\n${t('saved_view_overwrite_body')}`))
        void run(id, () => updateSavedView(db, id, { view: place.view, mode: place.mode, state })); }}
      onDelete={id => { if (window.confirm(`${t('saved_view_delete_title').replace(':name', named(id))}\n${t('saved_view_delete_body')}`))
        void run(id, () => deleteSavedView(db, id)); }}
      icon={icon} testID="desktop-saved-views" />
  </div>;
}
