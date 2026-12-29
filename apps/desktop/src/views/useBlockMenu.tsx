import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BlockRepeatLabels, BlockRepeatPayload } from '@piju/ui/components/app/blockRepeatSpec';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import type { Json } from '../../../../resources/js/web/write';
import { t } from '../../../../resources/js/web/t';
import { parse as parseTimeAmount } from '../../../../resources/js/web/timeAmount';
import type { AgendaBlock } from '../screens/localProjection';
import { useRegion } from '../region';
import { flash } from '../chrome/FlashHost';
import { BLOCK_MENU, contextPoint } from '../chrome/contextMenu';
import { BlockRepeatDesktopDialog } from './BlockRepeatDesktopDialog';
import { MenuPanel, placeFor, type RowMenuPlace } from './MineRowMenu';
import { DeleteConfirmHost, type WorkLabels } from './shared';
import type { AgendaBlockWrite } from './MineAgenda';

export type BlockMeta = Record<number, { recurrence: { id: number; frequency: string; interval: number; weekdays: string | null; ends_on: string | null } | null; taskDo: boolean }>;

/**
 * A time block's menu and everything behind it — done, open, focus, repeat, remove, stop, log time —
 * shared by the day grid (its ⋯) and the Agenda list (a right-click: a list block draws no ⋯, so
 * `contextMenu.ts` raises `BLOCK_MENU`). `listen` is the list's; the grid opens its own through `openFor`.
 */
export function useBlockMenu({ blocks, blockMeta = {}, canEdit, timerTransport, repeatLabels = null, logTime = false, labels, icon, locale, timeBlockLabel, listen = false,
  onBlock, onCompleteTask, onOpenBlockTask, onFocusBlockTask, onOnlineChanged }: {
  blocks: AgendaBlock[];
  blockMeta?: BlockMeta;
  canEdit: boolean;
  timerTransport?: Transport;
  repeatLabels?: BlockRepeatLabels | null;
  logTime?: boolean;
  labels: WorkLabels;
  icon(glyph: string): ReactNode;
  locale: string;
  timeBlockLabel: string;
  listen?: boolean;
  onBlock(write: AgendaBlockWrite): Promise<string | null>;
  onCompleteTask(task: { tenantId: number; taskId: number }): Promise<string | null>;
  onOpenBlockTask(task: { tenantId: number; taskId: number }): void;
  onFocusBlockTask?(task: { tenantId: number; taskId: number }): void;
  onOnlineChanged?(): void;
}) {
  const region = useRegion();
  const C = { timeBlock: timeBlockLabel };
  const [blockMenu, setBlockMenu] = useState<{ blockId: number; place: RowMenuPlace } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (blockMenu === null) return undefined;
    const close = (event: MouseEvent): void => { if (!menuRef.current?.contains(event.target as Node)) setBlockMenu(null); };
    document.addEventListener('mousedown', close, true);
    return () => document.removeEventListener('mousedown', close, true);
  }, [blockMenu]);
  const menuBlock = blockMenu === null ? undefined : blocks.find(one => one.id === blockMenu.blockId);
  const menuRule = menuBlock ? blockMeta[menuBlock.id]?.recurrence ?? null : null;
  const [removing, setRemoving] = useState<AgendaBlock | null>(null);
  const [stopping, setStopping] = useState<{ block: AgendaBlock; ruleId: number } | null>(null);
  const [repeating, setRepeating] = useState<{ block: AgendaBlock; rule: NonNullable<typeof menuRule> | null } | null>(null);
  const [logOffer, setLogOffer] = useState<{ blockId: number; taskId: number; blockDate: string; minutes: string } | null>(null);
  const said = (refusal: string | null): void => { if (refusal !== null) flash(refusal, 'danger'); };
  const timerWrite = async (path: string, body: Json) => {
    if (!timerTransport) return { kind: 'refused' as const, error: t('save_failed'), body: {} };
    const endpoint = path.startsWith('/items/') ? path.replace(/^\/items\/(\d+)\//, '/api/v1/tasks/$1/') : `/api/v1${path}`;
    try {
      const answer = await timerTransport({ method: 'POST', path: endpoint, headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body });
      return answer.status < 300 ? { kind: 'ok' as const, body: answer.body as Record<string, unknown> } :
        { kind: 'refused' as const, error: (answer.body as { error?: string } | null)?.error ?? t('save_failed'), body: {} };
    } catch { return { kind: 'refused' as const, error: t('save_failed'), body: {} }; }
  };
  const completeBlock = async (block: AgendaBlock, alsoTask: boolean) => {
    const task = block.task && block.taskId !== null ? { tenantId: block.task.tenantId, taskId: block.taskId } : null;
    if (!timerTransport || !logTime || block.id < 1) {
      const refusal = await onBlock({ type: 'block.complete', tenantId: block.tenantId, blockId: block.id, done: true });
      if (refusal !== null) { said(refusal); return; }
      if (alsoTask && task) said(await onCompleteTask(task));
      return;
    }
    const result = await timerWrite(`/blocks/${block.id}/complete`, { done: true });
    if (result.kind !== 'ok') { flash(result.error, 'danger'); return; }
    if (alsoTask && task) {
      const completed = await timerWrite(`/tasks/${task.taskId}/complete`, {});
      if (completed.kind !== 'ok') flash(completed.error, 'danger');
    }
    const answer = result.body as { changed?: boolean; already_logged?: boolean; can_log?: boolean;
      block?: { id?: number; task_id?: number | null; block_date?: string; duration_minutes?: number } };
    const saved = answer.block;
    if (answer.changed && !answer.already_logged && answer.can_log && saved && typeof saved.task_id === 'number'
      && typeof saved.block_date === 'string' && typeof saved.id === 'number') {
      setLogOffer({ blockId: saved.id, taskId: saved.task_id, blockDate: saved.block_date, minutes: String(saved.duration_minutes ?? block.durationMinutes) });
    } else onOnlineChanged?.();
  };
  const saveRepeat = async (target: NonNullable<typeof repeating>, payload: BlockRepeatPayload): Promise<string | null> => {
    const path = target.rule ? `/block-recurrences/${target.rule.id}/update` : `/blocks/${target.block.id}/repeat`;
    const result = await timerWrite(path, { ...payload });
    if (result.kind !== 'ok') return result.error;
    setRepeating(null);
    onOnlineChanged?.();
    return null;
  };
  /** Open the menu for a block — at the pointer, else under its ⋯ found in `scope`, else the top of the window. */
  function openFor(blockId: number, scope: ParentNode | null, at: { x: number; y: number } | null = contextPoint()): void {
    const rect = scope?.querySelector(`[data-row-menu-block="${blockId}"]`)?.getBoundingClientRect();
    const anchor = at ? { left: at.x, right: at.x, top: at.y, bottom: at.y, pointer: true } : rect
      ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, pointer: false }
      : { left: 0, right: document.documentElement.clientWidth, top: 0, bottom: 0, pointer: false };
    setBlockMenu({ blockId, place: placeFor(anchor, 120) });
  }
  useEffect(() => {
    if (!listen) return undefined;
    const on = (event: Event): void => { const { blockId, x, y } = (event as CustomEvent<{ blockId: string; x: number; y: number }>).detail; openFor(Number(blockId), null, { x, y }); };
    document.addEventListener(BLOCK_MENU, on);
    return () => document.removeEventListener(BLOCK_MENU, on);
  }, [listen]);
  const node = <>
    {/* `blockItemsFor()`'s order and words, as far as this device can act: the tick, the tick
        and the task, the task, then removal — confirmed first, `askAboutBlockRemoval()`. */}
    {blockMenu !== null && menuBlock !== undefined && <div ref={menuRef}><MenuPanel bare keys label={menuBlock.title ?? menuBlock.task?.title ?? C.timeBlock} place={blockMenu.place}
      onClose={() => setBlockMenu(null)} testID="mine-agenda-block-menu"
      items={[
        ...(canEdit ? [menuBlock.completedAt !== null
          ? { key: 'undone', label: t('time_block_mark_undone'), icon: 'fa-rotate-left',
            onPress: () => { setBlockMenu(null); void onBlock({ type: 'block.complete', tenantId: menuBlock.tenantId, blockId: menuBlock.id, done: false }).then(said); } }
          : { key: 'done', label: t('time_block_mark_done'), icon: 'fa-circle-check',
            onPress: () => { setBlockMenu(null); void completeBlock(menuBlock, false); } }] : []),
        ...(canEdit && menuBlock.completedAt === null && menuBlock.task !== null && !menuBlock.task.done && menuBlock.taskId !== null
          && (blockMeta[menuBlock.id] ? blockMeta[menuBlock.id].taskDo : !timerTransport) ? [{
          key: 'done-task', label: t('time_block_mark_done_complete'), icon: 'fa-square-check',
          onPress: () => {
            setBlockMenu(null);
            void completeBlock(menuBlock, true);
          },
        }] : []),
        ...(menuBlock.task !== null && menuBlock.taskId !== null ? [{
          key: 'open', label: t('time_block_open_task'), icon: 'fa-eye',
          onPress: () => { setBlockMenu(null); onOpenBlockTask({ tenantId: menuBlock.task!.tenantId, taskId: menuBlock.taskId! }); },
        }] : []),
        ...(onFocusBlockTask && menuBlock.task !== null && menuBlock.taskId !== null ? [{
          key: 'focus', label: t('open_in_focus'), icon: 'fa-circle-dot',
          onPress: () => { setBlockMenu(null); onFocusBlockTask({ tenantId: menuBlock.task!.tenantId, taskId: menuBlock.taskId! }); },
        }] : []),
        ...(timerTransport && repeatLabels && canEdit && menuBlock.id > 0 ? [{ key: 'repeat-sep', separator: true as const }, {
          key: 'repeat', label: t(menuRule ? 'time_block_recur_edit' : 'time_block_recur_repeat'), icon: 'fa-rotate',
          onPress: () => { setBlockMenu(null); setRepeating({ block: menuBlock, rule: menuRule }); },
        }] : []),
        ...(canEdit ? [{ key: 'sep', separator: true as const }, {
          key: 'remove', label: t(menuRule ? 'time_block_recur_remove_one' : 'time_block_remove'), icon: 'fa-trash', danger: true,
          onPress: () => { setBlockMenu(null); setRemoving(menuBlock); },
        }] : []),
        ...(menuRule && timerTransport ? [{ key: 'stop', label: t('time_block_recur_stop'), icon: 'fa-circle-stop', danger: true,
          onPress: () => { setBlockMenu(null); setStopping({ block: menuBlock, ruleId: menuRule.id }); },
        }] : []),
      ]} /></div>}
    {removing !== null && <DeleteConfirmHost labels={labels} busy={false} title={t('time_block_remove_confirm')} titleId="mine-agenda-block-remove-title"
      body={[t('time_block_remove_body'), ...(blockMeta[removing.id]?.recurrence ? [t('time_block_recur_remove_one_body')] : [])]}
      confirmLabel={t(blockMeta[removing.id]?.recurrence ? 'time_block_recur_remove_one' : 'time_block_remove')} icon={icon('fas fa-trash')}
      onCancel={() => setRemoving(null)}
      onConfirm={() => {
        const block = removing;
        setRemoving(null);
        void onBlock({ type: 'block.delete', tenantId: block.tenantId, blockId: block.id }).then(said);
      }} />}
    {stopping !== null && <DeleteConfirmHost labels={labels} busy={false} title={t('time_block_recur_stop_confirm')} titleId="mine-agenda-block-stop-title"
      body={[t('time_block_recur_stop_body'), t('time_block_recur_stop_kept')]} confirmLabel={t('time_block_recur_stop')} icon={icon('fas fa-circle-stop')}
      onCancel={() => setStopping(null)} onConfirm={() => {
        const target = stopping;
        setStopping(null);
        void timerWrite(`/block-recurrences/${target.ruleId}/delete`, {}).then(result => {
          if (result.kind === 'ok') onOnlineChanged?.(); else flash(result.error, 'danger');
        });
      }} />}
    {repeating !== null && repeatLabels !== null && <BlockRepeatDesktopDialog key={`${repeating.block.id}:${repeating.rule?.id ?? 'new'}`}
      rule={repeating.rule} labels={repeatLabels} locale={locale} firstDay={region.first}
      onCancel={() => setRepeating(null)} onSave={payload => saveRepeat(repeating, payload)} />}
    {logOffer !== null && createPortal(<div className="desktop-block-log-overlay" data-piju-overlay="" role="presentation">
      <div className="desktop-block-log" role="dialog" aria-modal="true" aria-labelledby="desktop-block-log-title"
        onKeyDown={event => { if (event.key === 'Escape') { setLogOffer(null); onOnlineChanged?.(); } }}>
        <h2 id="desktop-block-log-title">{t('time_block_log_confirm')}</h2>
        <p>{t('time_block_log_body')}</p>
        <label>{t('time_block_log_label')} <input autoFocus type="text" inputMode="numeric" value={logOffer.minutes}
          onChange={event => setLogOffer({ ...logOffer, minutes: event.target.value })} /></label>
        <div className="desktop-block-log-actions">
          <button type="button" onClick={() => { setLogOffer(null); onOnlineChanged?.(); }}>{t('confirm_cancel')}</button>
          <button type="button" onClick={() => {
            const target = logOffer;
            const minutes = parseTimeAmount(target.minutes);
            if (minutes === null || minutes < 1 || minutes > 1440) { flash(t('time_not_understood'), 'danger'); return; }
            void timerWrite(`/tasks/${target.taskId}/time`, { minutes, entry_date: target.blockDate,
              block_id: target.blockId, note: t('time_block_log_note') }).then(result => {
              if (result.kind === 'ok') { setLogOffer(null); onOnlineChanged?.(); } else flash(result.error, 'danger');
            });
          }}>{t('time_block_log_go')}</button>
        </div>
      </div>
    </div>, document.body)}
  </>;
  return { openFor, timerWrite, node };
}
