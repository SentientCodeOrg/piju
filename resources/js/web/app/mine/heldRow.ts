import { datedDay } from '@piju/core/when/format';
import { post } from '../../write';
import { flash } from '../../seams';
import { t } from '../../t';
import type { MineTaskRow } from './props';

/**
 * A held row's chip ("Until Fri 17" / "Someday") and its way back: clearing both
 * flags is the row menu's own `unhold` (`POST /mine/items/{id}/flags`). `redraw`
 * asks for the list again, since the task leaves it.
 */
export function heldOf(
  row: Pick<MineTaskRow, 'id' | 'held'>,
  today: string | undefined,
  redraw: () => void
): { chip: string; backLabel: string; onBack: () => void } | undefined {
  if (row.held === undefined) return undefined;

  return {
    chip: row.held.until === null ? t('someday_chip') : t('snoozed_until', { date: datedDay(row.held.until, today) }),
    backLabel: t('held_back'),
    onBack: () => {
      void post(`/mine/items/${row.id}/flags`, { snoozed_until: null, parked: false }).then((result) => {
        if (result.kind === 'ok') redraw();
        // The row menu's refusal toast; queued offline is not a failure.
        else if (result.kind === 'refused') flash(result.error !== null && result.error !== '' ? result.error : t('save_failed'), 'danger');
      });
    },
  };
}
