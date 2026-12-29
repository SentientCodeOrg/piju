import { useEffect, useRef, useState } from 'react';
import { BlockRepeatDialog } from '@piju/ui/components/app/BlockRepeatDialog';
import type { BlockRepeatDraft, BlockRepeatLabels, BlockRepeatPayload } from '@piju/ui/components/app/blockRepeatSpec';
import { FREQUENCIES, draftFrom, payloadOf, refusalOf, weekdayName, weekdaysToggle } from '../../../../resources/js/web/chrome/blockRepeatStore';
import { t } from '../../../../resources/js/web/t';

/** The shared repeat form in the desktop WebView's native modal top layer. */
export function BlockRepeatDesktopDialog({ rule, labels, locale, firstDay, onCancel, onSave }: {
  rule: { frequency: string; interval: number; weekdays: string | null; ends_on: string | null } | null;
  labels: BlockRepeatLabels;
  locale: string;
  firstDay: number;
  onCancel(): void;
  onSave(payload: BlockRepeatPayload): Promise<string | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeList = useRef<(() => void) | null>(null);
  const [draft, setDraft] = useState<BlockRepeatDraft>(() => draftFrom(rule));
  const draftRef = useRef(draft);
  const changeDraft = (next: (was: BlockRepeatDraft) => BlockRepeatDraft) => {
    draftRef.current = next(draftRef.current);
    setDraft(draftRef.current);
  };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close?.();
  }, []);
  const save = async () => {
    const refusal = refusalOf(draftRef.current);
    if (refusal) { setError(t(refusal)); return; }
    setBusy(true);
    try {
      const failed = await onSave(payloadOf(draftRef.current));
      if (failed) setError(failed);
    } catch { setError(t('save_failed')); }
    finally { setBusy(false); }
  };
  return <dialog ref={dialog} data-piju-overlay="" onCancel={event => { event.preventDefault(); if (closeList.current) closeList.current(); else onCancel(); }}
    onClick={event => { if (event.target === dialog.current) onCancel(); }}
    style={{ width: 'min(384px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 48px)', padding: 0, border: 0, borderRadius: 14,
      background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'var(--shadow-md)' }}>
    <BlockRepeatDialog titleId="desktop-block-repeat-title"
      title={t(rule ? 'time_block_recur_edit_title' : 'time_block_recur_new_title')}
      body={t(rule ? 'time_block_recur_edit_body' : 'time_block_recur_new_body')}
      labels={labels} frequencies={FREQUENCIES} draft={draft} firstDay={firstDay}
      weekdayNames={[1, 2, 3, 4, 5, 6, 7].map(day => weekdayName(day, locale))}
      error={error} goLabel={t('prompt_go')} cancelLabel={t('confirm_cancel')} closeLabel={t('close')}
      icon={<i className="fas fa-rotate" aria-hidden="true" />}
      endsOnPicker={<input type="date" aria-label={labels.repeatEndsOn} title={labels.repeatEndsNever} value={draft.ends_on}
        style={{ boxSizing: 'border-box', width: '100%', padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 8,
          background: 'var(--surface)', color: 'var(--ink)' }}
        onChange={event => { changeDraft(was => ({ ...was, ends_on: event.target.value })); setError(null); }}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void save(); } }} />}
      onFrequencyChange={frequency => changeDraft(was => draftFrom({ ...was, frequency, weekdays: frequency === 'weekly' ? was.weekdays : '' }))}
      onFrequencyListOpen={close => { closeList.current = close; return () => { if (closeList.current === close) closeList.current = null; }; }}
      onIntervalCommit={interval => changeDraft(was => ({ ...was, interval: draftFrom({ ...was, interval }).interval }))}
      onToggleWeekday={day => changeDraft(was => ({ ...was, weekdays: weekdaysToggle(was.weekdays, day) }))}
      onEndsCommit={ends_on => { changeDraft(was => ({ ...was, ends_on })); setError(null); }}
      onSubmit={() => void save()} onCancel={onCancel} busy={busy} testID="desktop-block-repeat" />
  </dialog>;
}
