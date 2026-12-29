/**
 * What to tell the reader about a bulk tally from the bin.
 *
 * ⚠️ SHARED, AND TIER A: the web's bin (`resources/js/web/screens/Trash.tsx`)
 * and the phone's (`apps/mobile/src/ui/screens/BinScreen.tsx`) print the same
 * sentence over the same tally.
 *
 * ⚠️ PORTED FROM `resources/js/app/trash.js`, WHICH THE REACT SCREEN REPLACED.
 * Deleting the module would have deleted this with it and left the screen
 * saying "Restored" over an act that restored eighteen of twenty and gave a
 * reason for the other two. The nine tests that guarded it came across too, to
 * `__tests__/trash-report.test.ts`.
 *
 * ⚠️ IT NAMES THE REFUSAL WHEN THERE IS ONE. "18 restored" over a selection of
 * twenty is a number nobody can act on; the server sends the first reason back
 * precisely so this can say what stopped the other two.
 *
 * ⚠️ AND IT REPORTS WHAT IS LEFT. Emptying a bin larger than one call may take
 * is not a failure and must not read as one — but a screen that said "200
 * deleted permanently" and still had rows on it would look like the act had not
 * worked.
 *
 * ⚠️ EVERY COUNT HERE IS IN ROWS OF THE BIN. The server used to send the number
 * of TASKS it had hard-deleted, descendants included, which made ":count
 * deleted permanently" say six over three removed rows and let `remaining`
 * underflow to zero on an unfinished bin.
 *
 * ⚠️ AND `purged: 0` IS A PURGE, NOT AN EMPTY RESTORE. The branch reads
 * `typeof tally.purged === 'number'` rather than its truthiness, because a
 * purge that did nothing must still be reported in the purge's own words.
 */

export interface Tally {
  purged?: number | null;
  restored?: number | null;
  skipped?: number | null;
  remaining?: number | null;
  reason?: string | null;
}

export interface Report {
  message: string;
  status: 'success' | 'warning' | 'danger';
}

type Translator = (key: string, params?: Record<string, string | number>) => string;

/** Add "N still in the trash" when the act did not reach the end of it. */
function appendRemaining(sentence: string, remaining: number | null | undefined, t: Translator): string {
  if (remaining === null || remaining === undefined || remaining <= 0) return sentence;

  return sentence + ' ' + t('trash_still_there', { count: remaining });
}

export function reportOn(tally: Tally, t: Translator): Report {
  const purging = typeof tally.purged === 'number';
  const done = (purging ? tally.purged : tally.restored) ?? 0;
  const missed = tally.skipped ?? 0;

  if (done === 0) {
    return {
      message: tally.reason !== null && tally.reason !== undefined && tally.reason !== ''
        ? tally.reason
        : t('trash_bulk_none'),
      status: 'danger',
    };
  }

  if (missed > 0) {
    const sentence =
      t('trash_bulk_partial', { done, missed }) +
      (tally.reason !== null && tally.reason !== undefined && tally.reason !== '' ? ' ' + tally.reason : '');

    return { message: appendRemaining(sentence, tally.remaining, t), status: 'warning' };
  }

  const sentence = purging
    ? t('trash_bulk_purged', { count: done })
    : t('trash_bulk_restored', { count: done });

  return { message: appendRemaining(sentence, tally.remaining, t), status: 'success' };
}
