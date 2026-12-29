/**
 * What this handset would set on the account, if anything, to stop lying about
 * where and in what language its reader lives.
 *
 * ⚠️ A PHONE IS NOT A BORROWED BROWSER, AND THAT IS THE WHOLE ARGUMENT. The web
 * deliberately refuses to write `language_preference` from `Accept-Language`
 * and refuses to overwrite `users.timezone` from a posted zone — see
 * `App\Support\BrowserLocale` and `App\Support\BrowserTimezone`, both of which
 * say why: one office machine borrowed for an afternoon must not rewrite what
 * somebody chose. None of that describes a handset. A phone is paired once,
 * deliberately, to one account, and its owner has already answered both
 * questions in the operating system's own settings. On a phone, "follow the
 * product" is a question nobody can answer and the device's answer is the one
 * a reader expects — so the phone offers no product default at all and this is
 * what makes that true rather than a caption on a screen.
 *
 * ⚠️ IT STILL ONLY EVER FILLS A NULL, WITH ONE EXCEPTION. A stored value is
 * somebody's choice until they say otherwise, and silently overwriting it is
 * the exact trap the two web classes above were written to avoid. The
 * exception is a zone the reader has explicitly put in this mode:
 * `timezone_auto` is a standing "follow my device", it is set from the web as
 * well as from here, and keeping it in step is the only thing it means.
 *
 * ⚠️ AND THE LANGUAGE HAS NO SUCH SWITCH, so it is filled once and then left.
 * `timezone_auto` has a control on BOTH clients; a `language_auto` would have
 * one on neither, which would leave a reader whose phone and account disagree
 * with no way to say "stop" — so the phone sets the language of somebody who
 * has never chosen one and never touches it again.
 */

import type { ProfileEdits, ProfileRow } from '@piju/core/wire/profile';

export function phoneEdits(
  row: ProfileRow,
  /** {@link deviceTimezone}, or null on a build with no ICU. */
  zone: string | null,
  /** {@link deviceLanguage}, or null when it is not a tag. */
  language: string | null
): ProfileEdits | null {
  const edits: ProfileEdits = {};

  if (zone !== null && zone !== row.timezone && (row.timezone === null || row.timezoneAuto)) {
    edits.timezone = zone;

    // ⚠️ THE SWITCH GOES ON WITH THE FIRST ADOPTION, not on every one. Turning
    // it on again for a zone that is already following would be a preferences
    // write per launch for a value that has not moved.
    if (row.timezone === null) {
      edits.timezone_auto = true;
    }
  }

  // ⚠️ ONLY A LANGUAGE THIS SERVER SHIPS. `languages` is the list the API will
  // accept; a phone set to Swedish asking for `sv` gets a 422 every launch, and
  // the honest answer for it is the product's own language rather than an
  // error nobody sees.
  if (row.language === null && language !== null && row.languages.includes(language)) {
    edits.language = language;
  }

  return Object.keys(edits).length > 0 ? edits : null;
}
