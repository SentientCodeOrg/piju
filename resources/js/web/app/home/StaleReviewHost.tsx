/**
 * "Still relevant?" — the overlay around Tier A's `StaleReview`. It fetches
 * `GET /home/stale` when opened, keeps the index, and turns each press into
 * the write the row menu already makes (schedule / complete / delete), each
 * with the same undo the menu offers. Closing re-asks the page, because rows
 * have moved.
 *
 * ⚠️ DATES ARE THE ROW MENU'S OWN (`quickDates()` in `web/menu/row.ts`,
 * loaded on first use), counted from the server's `today`: Tomorrow, Next week = next Monday.
 * Someday is the reader's own flag (`parked`) and KEEPS the date: one meaning everywhere.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { StaleReview, type StaleItem, type StaleReviewLabels, type StaleWhen } from '@piju/ui/components/app/home/StaleReview';
import { OVERLAY_ATTR, openOverlay } from '../../chrome/overlayInert';
import { flash } from '../../seams';
import { t } from '../../t';
import { offer as offerDeleteUndo } from '../../taskUndo';
import { offer as offerUndo, offerCompleteChildren, offerUndoComplete, type UndoWords } from '../../undo';
import { post, read, type WriteResult } from '../../write';
import { workspaceQuery } from './bookDrag';

export interface StaleReviewHostProps {
  open: boolean;
  labels: StaleReviewLabels;
  /** The reader's day, `Y-m-d`, from the server. */
  today: string;
  doneWords: UndoWords;
  onClose(): void;
  /** Something changed (a write was undone, or the review closed): ask the page again. */
  onChanged(): void;
}

const CENTRE: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 991,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '1rem',
  overflowY: 'auto',
};

async function dateFor(today: string, when: Exclude<StaleWhen, 'someday'>): Promise<string> {
  const { quickDates } = await import('../../menu/row');
  const [y, m, d] = today.split('-').map(Number);
  const dates = quickDates(new Date(y, m - 1, d));

  return when === 'tomorrow' ? dates.tomorrow : dates.monday;
}

export function StaleReviewHost(props: StaleReviewHostProps): React.ReactElement | null {
  const [items, setItems] = useState<StaleItem[] | null>(null);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const centre = useRef<HTMLDivElement | null>(null);
  const latest = useRef(props);

  latest.current = props;

  const close = useCallback((): void => {
    latest.current.onClose();
    latest.current.onChanged();
  }, []);

  useEffect(() => {
    if (!props.open) {
      return undefined;
    }

    let live = true;

    setItems(null);
    setIndex(0);
    setBusy(false);

    // ⚠️ UNDER THE PAGE'S LENS: the Needs-you count this review opens from is lensed.
    read('/home/stale' + workspaceQuery().replace('&', '?'))
      .then((answer) => {
        if (!live) return;

        if (answer.kind !== 'ok') {
          flash(t('save_failed'), 'danger');
          latest.current.onClose();

          return;
        }

        setItems(Array.isArray(answer.body.items) ? (answer.body.items as StaleItem[]) : []);
      })
      .catch(() => {
        if (live) {
          flash(t('save_failed'), 'danger');
          latest.current.onClose();
        }
      });

    return () => {
      live = false;
    };
  }, [props.open]);

  useEffect(() => (props.open && items !== null ? openOverlay(close, centre.current) : undefined), [props.open, items !== null, close]);

  if (!props.open || items === null) {
    return null;
  }

  function run(write: () => Promise<WriteResult>, undone: (result: Extract<WriteResult, { kind: 'ok' }>) => void): void {
    setBusy(true);

    write()
      .then((result) => {
        if (result.kind === 'refused') {
          flash(result.error ?? t('save_failed'), 'danger');

          return;
        }

        if (result.kind === 'ok') {
          undone(result);
        }

        setIndex((was) => was + 1);
      })
      .catch(() => flash(t('save_failed'), 'danger'))
      .finally(() => setBusy(false));
  }

  const item = items[index];

  // Home's tick: open sub-tasks get their own offer, and the complete-undo is left
  // out so the two toasts do not stack.
  function doneFollowUp(id: number, result: Extract<WriteResult, { kind: 'ok' }>): void {
    const open = Array.isArray(result.body.openSubtaskIds) ? result.body.openSubtaskIds.map(Number) : [];

    if (open.length > 0) {
      offerCompleteChildren(open, props.onChanged);

      return;
    }

    offerUndoComplete(id, props.doneWords, props.onChanged);
  }

  return (
    <>
      <div className="tasks-create-veil" onClick={close} data-testid="home-stale-veil" />

      <div ref={centre} {...{ [OVERLAY_ATTR]: '' }} style={CENTRE} className="tasks-shell tasks-shift" data-testid="home-stale-overlay">
        <div style={{ position: 'relative', width: '100%', maxWidth: '30rem' }} className="tasks-shift-dialog" role="dialog" aria-modal="true" data-testid="home-stale-dialog">
          <StaleReview
            items={items}
            index={index}
            labels={props.labels}
            busy={busy}
            onSkip={() => setIndex((was) => was + 1)}
            onClose={close}
            onReschedule={(id, when) =>
              when === 'someday'
                ? run(
                    () => post(`/mine/items/${id}/flags`, { parked: true }),
                    () => offerUndo({ note: t('someday_move'), press: t('move_undo') }, () => post(`/mine/items/${id}/flags`, { parked: false }), props.onChanged)
                  )
                : run(
                async () => post(`/items/${id}/schedule`, { due_date: await dateFor(props.today, when) }),
                // The time goes back too: clearing a date clears the time with it.
                () => offerUndo({ note: t('due_changed_note'), press: t('move_undo') }, () => post(`/items/${id}/schedule`, { due_date: item?.due ?? null, ...(item?.due && item.time ? { due_time: item.time } : {}) }), props.onChanged)
              )
            }
            onDone={(id) => run(() => post(`/items/${id}/complete`, {}), (result) => doneFollowUp(id, result))}
            onDrop={(id) => {
              // ⚠️ THE ROW MENU'S OWN DOOR: the sub-task question first (null = cancelled, or no
              // dialog on the page, which is a refusal to delete rather than a delete).
              const dialog = (window as unknown as { TasksDeleteDialog?: { ask?(id: number): Promise<'delete' | 'promote' | null> } }).TasksDeleteDialog;

              if (!dialog?.ask) {
                flash(t('delete_unavailable'), 'danger');

                return;
              }

              setBusy(true);
              void dialog.ask(id).then(
                (mode) => (mode === null ? setBusy(false) : run(() => post(`/items/${id}/delete`, { subtasks: mode }, { 'X-Offline-Queue': '1' }), () => offerDeleteUndo(id))),
                () => setBusy(false)
              );
            }}
          />
        </div>
      </div>
    </>
  );
}
