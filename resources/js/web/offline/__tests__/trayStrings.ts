/**
 * The real English sentences `conflictTray.test.ts` asserts, and the guard
 * that keeps them real.
 *
 * ⚠️ THIS IS `./strings.ts`'S OWN PATTERN, COPIED BESIDE IT, NOT INTO IT.
 * `strings.ts` holds the four `outbox_*` keys the pill speaks and its own
 * `agreesWithTheLangFile()` checks only those. The tray speaks a further
 * ~30 `conflict_*` keys, and hand-kept prose with no drift guard is exactly
 * the failure that file's own docblock names — a test asserting a sentence
 * that lives in the test. So this file holds the tray's half of the map and
 * runs the identical check against `lang/en/app.php`, rather than growing
 * `strings.ts` past the one file it is named for.
 *
 * ⚠️ AND THE TRANSLATOR HERE FALLS THROUGH TO `strings.ts`'S OWN. offline.ts
 * reads one bare `PijuT` for both halves of what it says — `sentenceFor()`
 * asks it for `outbox_refused` the moment the pill goes to "danger", and the
 * tray asks it for everything else. A translator that only knew the
 * `conflict_*` keys would hand the pill back its own key as the sentence the
 * instant a refusal exists, which is precisely the state most of this file's
 * tests boot into.
 */

import enSource from '../../../../../lang/en/app.php?raw';
import { translator as outboxTranslator } from './strings';

/**
 * Every `conflict_*` sentence `web/offline/offline.ts` says, as
 * `lang/en/app.php`'s `js` group writes it.
 */
export const ENGLISH: Record<string, string> = {
  conflict_tray_title: 'Changes that were not saved',
  conflict_tray_close: 'Close',
  conflict_task: 'Task #:id',
  conflict_act_complete: 'Completing',
  conflict_act_reopen: 'Reopening',
  conflict_act_create: 'Creating',
  conflict_act_move: 'Moving',
  conflict_act_delete: 'Deleting',
  conflict_act_edit: 'An edit',
  conflict_yours: 'You wrote',
  conflict_theirs: 'Now on the server',
  conflict_empty: '(empty)',
  conflict_keep_mine: 'Keep mine',
  conflict_keep_theirs: 'Keep theirs',
  conflict_kept_mine: 'Your value was saved.',
  conflict_kept_theirs: 'You kept the value on the server.',
  conflict_sending: 'Sending…',
  conflict_send_failed: 'That could not be sent. It is still here.',
  conflict_moved_again: 'It changed again while you were deciding.',
  conflict_applied: ':count other field of this change was saved.'
    + '|:count other fields of this change were saved.',
  conflict_exhausted: 'This never reached the server, and the queue stopped trying.',
  conflict_refused: 'The server would not accept this.',
  conflict_forget: 'Let it go',
  conflict_discard_hint: 'Nothing still in this list was saved. Discarding lets it go for good.',
  conflict_discard_all: 'Discard :count change|Discard :count changes',
  conflict_field_title: 'Title',
  conflict_field_description: 'Description',
  conflict_field_priority: 'Priority',
  conflict_field_due_date: 'Due date',
  conflict_field_due_time: 'Time',
  conflict_field_start_date: 'Start date',
  conflict_field_duration_minutes: 'Length',
  conflict_field_source_url: 'Source link'
};

/**
 * `PijuT`, over the map above, falling through to `strings.ts`'s own map and
 * substitution for anything this file does not hold — the pill's three
 * `outbox_*` keys, chiefly.
 *
 * ⚠️ SAME SUBSTITUTION AS `strings.ts`: `split().join()`, every occurrence,
 * because `resources/js/lang/store.js:97-99` does and a fake must copy it.
 */
export function translator(key: string, params?: Record<string, string | number>): string {
  if (!Object.prototype.hasOwnProperty.call(ENGLISH, key)) {
    return outboxTranslator(key, params);
  }

  let out = ENGLISH[key];

  for (const name of Object.keys(params ?? {})) {
    out = out.split(':' + name).join(String((params ?? {})[name]));
  }

  return out;
}

/**
 * Is the map above still what the lang file says?
 *
 * Returns the keys that have drifted, so the caller can name them.
 */
export function agreesWithTheLangFile(): { size: number; drifted: string[] } {
  const drifted: string[] = [];

  for (const key of Object.keys(ENGLISH)) {
    // Every one of these is written on one line in `lang/en/app.php`, as a
    // single-quoted PHP string — `strings.ts`'s own floor, copied.
    const found = new RegExp("'" + key + "'\\s*=>\\s*'((?:[^'\\\\]|\\\\.)*)'").exec(enSource);
    const said = found ? found[1].split("\\'").join("'") : null;

    if (said !== ENGLISH[key]) {
      drifted.push(key);
    }
  }

  return { size: enSource.length, drifted: drifted };
}
