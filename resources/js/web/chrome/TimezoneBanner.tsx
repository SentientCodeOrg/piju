/**
 * "Your device says you are in Europe/Rome now." — the consent bar that lets
 * a reader's zone move after it has been learned once.
 *
 * ⚠️ THIS HAS NO BLADE TWIN, AND THAT IS THE OPPOSITE CHOICE FROM
 * `ConfirmEmailBanner.tsx`. That one is duplicated in
 * `app/partials/confirm-email-banner.blade.php`, class for class, because it
 * must be in the server's FIRST PAINT on both kinds of page — a Blade
 * document and the Inertia shell that repaints over it. This bar cannot be
 * in any first paint at all: whether to show it turns on the DEVICE's zone
 * (`Intl.DateTimeFormat().resolvedOptions().timeZone`), which only the
 * browser knows, so the server has nothing to paint and a Blade twin would
 * buy nothing but a second copy to keep in sync. `chrome.timezone` carries
 * only what the server DOES know — the stored zone and the standing
 * preference — and everything downstream of comparing the two happens here.
 *
 * ⚠️ `learn-timezone.js` OWNS THE EMPTY CASE AND IS UNTOUCHED. Its own
 * `window.TASKS_TIMEZONE_UNKNOWN` guard fires only while `users.timezone` is
 * `''`; this component's first check is the same condition stated the other
 * way (`timezone.stored === ''`), so the two never both act on one reader,
 * whatever the standing preference happens to say for one.
 *
 * ⚠️ THE DECISION IS A `useMemo` OVER THE TWO PRIMITIVES THE SERVER SENDS —
 * NOT A `useState` LAZY INITIALIZER, AND NOT AN EFFECT. It was a lazy
 * initializer for one round, and a lazy initializer runs exactly once for the
 * life of the component: `Shell` stays mounted across every Inertia visit it
 * handles (`Shell.tsx`'s own docblock), so a reader who fixed their zone in
 * the Profile picker — rather than by pressing the button here — was left
 * looking at a bar about a difference that no longer existed, whose two
 * buttons now both did the wrong thing. Memoising on `stored` and `auto`
 * instead re-asks the question exactly when the SERVER's answer changes, and
 * a re-render carrying a new `chrome` object of identical content still
 * recomputes nothing. `deviceTimezone()` and the `localStorage` reads are
 * plain reads, the same kind `Shell.tsx`'s own `readCollapsed()` makes, so
 * there is no impurity to move into an effect — and the div below can exist,
 * empty, on the very first commit. The network POST is the one thing that
 * must never ride along: React invokes a memo factory as often as it likes.
 *
 * ⚠️ ONCE PER QUESTION, NOT ONCE PER RENDER OR ONCE PER MOUNT. `acted` below
 * holds the `<stored>→<device>` pairs this component has already acted on, so
 * a re-render cannot post twice, a StrictMode mount → cleanup → mount cannot
 * post twice (the case a stable dependency array alone does NOT survive —
 * `TimezoneBanner.test.tsx` renders under `<StrictMode>` to prove it), and a
 * genuinely new pair — the server's stored zone moved — is still asked about.
 *
 * ⚠️ TWO SPELLINGS OF ONE CLOCK ARE NOT A DIFFERENCE. `clean()` accepts the
 * backward-compatible names on purpose, so the column can hold `UTC` while
 * the device reports `Etc/UTC`, or `Asia/Calcutta` against `Asia/Kolkata`,
 * `Europe/Kiev` against `Europe/Kyiv`, `Asia/Saigon` against
 * `Asia/Ho_Chi_Minh` — the same clock, asked about for ever, and with `auto`
 * on the column flapping between the two on every page load. {@link sameClock}
 * folds both through the engine's own canonicaliser before comparing.
 *
 * ⚠️ THE SAME DISCIPLINE `learn-timezone.js` STATES FOR ITSELF, AND IT IS
 * ABOUT THE WRITE NOBODY ASKED FOR: the STANDING preference's silent post
 * fails silently. Nothing on the page depends on it having worked, the reader
 * did not ask for it now, and the next page they open asks again.
 * `write.ts`'s own `post()` resolves rather than rejects when `fetch` itself
 * throws, so there is nothing to catch on that path either.
 *
 * ⚠️ A WRITE THE READER PRESSED A BUTTON FOR IS THE OPPOSITE CASE. For one
 * round `onUpdate` posted and took the bar down in the same breath, so a
 * refusal, a 429 from this route's own `throttle:30,1` and an offline failure
 * were all indistinguishable from success — the row still said Rome, and the
 * only correction was the bar coming back on the next full document load,
 * which reads as the product asking the same question twice rather than as
 * the first answer having been lost. The bar now stays up until the write is
 * known: its two buttons go inert while the POST is in flight
 * (`aria-busy`), it comes down on `accepted`, and on anything else it says so
 * in the same live region, keeping "Not now" — and keeping "Update my time
 * zone" too, except after the one answer that will never change.
 *
 * ⚠️ BUT A REFUSAL IS NOT A FAILURE, AND IT IS REMEMBERED. `accepted: false`
 * is the server saying this exact write cannot land — a zone `clean()`
 * dropped, a fixed offset consent degraded to a fill it could not perform —
 * and asking again would be answered identically
 * (`ProfileController::timezone()`'s own docblock). For one round that field
 * was read and then dropped on the floor, so a device reporting a refused
 * zone with `auto` on POSTed it again on every full document load, for the
 * life of the account: the very loop the field was added to close. The pair
 * is now written to `localStorage` and neither posted nor asked about again
 * until it ages out.
 *
 * ⚠️ A STALE PROFILE DRAFT IS MERGED INTO, NOT THROWN AWAY — AND SO IS A
 * PROFILE TAB THAT IS OPEN RIGHT NOW. `useSettingsForm`'s `values` are seeded
 * once and never re-read from props, so a consent given here (asked, or
 * standing) moved `users.timezone` under a mounted form that went on holding
 * the zone the page was rendered with; the reader's next Save posted it
 * straight back, and the next load asked again, for ever. `clearDraft` — the
 * first round's remedy — reached neither of those: it deletes a map entry, so
 * it did nothing to a mounted form at all, and to a stored draft it did too
 * much, taking a half-typed display name and a pending email change with it.
 * `drafts.ts`'s `patchDraft()` is the one that fits: the single field the
 * server moved, merged into the draft if there is one, handed to the mounted
 * form if there is one — and, since the round that only did those two,
 * recorded for the tab that is NEITHER, which is the state the reader who
 * presses this button is usually in. See `drafts.ts` on why that record is a
 * map of its own rather than a draft invented on their behalf.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';

import { patchDraft } from '../settings/drafts';
import { t } from '../t';
import { post, type WriteResult } from '../write';

import type { ChromeTimezone } from './types';

/**
 * `Profile.tsx`'s own `TAB` export, restated rather than imported: that
 * module is the whole Profile tab's Tier B container (its avatar picker, its
 * zone picker, its delete dialog), and pulling it into the bundle every page's
 * chrome loads, just to read one string, is a worse trade than a second
 * literal — the same call `COLLAPSED_KEY` (`Shell.tsx`) and the dismissed-key
 * prefix below already make for a shared constant with nowhere cheap to live.
 */
const PROFILE_DRAFT_TAB = 'account-profile';

/** The field of that tab's form this bar can move. */
const PROFILE_ZONE_FIELD = 'timezone';

/**
 * `localStorage`, keyed by the PAIR `<stored>→<device>` and worth a date, not
 * a bare `'1'`. Neither alone closed both leaks an adversarial review found:
 * keyed only by the device zone, with no expiry, "Not now" for a one-week
 * trip never expired, so a reader who later moved to that zone for good was
 * never asked again on that browser; and a dismissal with a date but no pair
 * still let a stored zone changed through Profile itself — never through
 * this banner — hide behind a "Not now" that was never about it. Pairing on
 * `stored` means a change in the stored zone is a question this banner has
 * never actually asked before, even against a device zone it HAS seen —
 * "Not now" for Rome→New York says nothing about Chicago→New York. The date
 * is what lets that same "Not now" stop covering a permanent move a year
 * later: read back past `DISMISS_TTL_MS`, it counts as though it had never
 * been pressed at all.
 */
const DISMISSED_PREFIX = 'piju.timezone-moved.dismissed.';
const DISMISS_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The SERVER's "no" for the same pair, kept apart from the reader's own and
 * kept for a day rather than a month.
 *
 * ⚠️ THE TWO ARE NOT THE SAME FACT AND MUST NOT SHARE A KEY. "Not now" is a
 * choice, and a reader who makes it should not have it quietly extended by a
 * server error; `accepted: false` is a verdict, and a reader never saw it at
 * all. A day is the compromise the two refusals it actually covers deserve:
 * a zone this application will never store stops costing a POST per page
 * load and costs one a day instead, and an UPDATE that threw — the one
 * transient member of that set — heals itself by tomorrow rather than next
 * month. Nothing here is written for a network failure: `write.ts`'s `post()`
 * answers a dropped connection with an empty body, which {@link refusedOutright}
 * deliberately does not read as a verdict.
 */
const REFUSED_PREFIX = 'piju.timezone-moved.refused.';
const REFUSED_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * How many of each kind this browser profile keeps — see {@link prune}.
 *
 * ⚠️ A BOUND IS NOT A TTL, AND THE TTL ALONE IS NOT A BOUND. Both records age
 * out when READ, which is the only thing their freshness is ever asked about;
 * nothing removed them, so a reader who travels accumulated one key per
 * distinct `<stored>→<device>` pair for the life of the profile, plus the
 * orphans of every key shape this file has had (the device-only one, the
 * undated `'1'`). Twelve is more pairs than a reader can plausibly have live
 * at once — a month of dismissals, a day of refusals — and small enough that
 * the sweep below stays a handful of string comparisons.
 */
const MAX_REMEMBERED = 12;

function pairKey(prefix: string, stored: string, device: string): string {
  return `${prefix}${stored}→${device}`;
}

/** Which of this file's two memories a key belongs to, and for how long. */
function ttlFor(key: string): number | null {
  if (key.startsWith(DISMISSED_PREFIX)) return DISMISS_TTL_MS;
  if (key.startsWith(REFUSED_PREFIX)) return REFUSED_TTL_MS;

  return null;
}

function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

/**
 * The engine's own name for a zone — `Etc/UTC` and `UTC` both answer `UTC`,
 * `Asia/Kolkata` and `Asia/Calcutta` both answer whichever of the two this
 * engine calls primary. Throws for a name it does not know.
 */
function canonicalZone(zone: string): string {
  return Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone || zone;
}

/**
 * Whether two identifiers name one clock.
 *
 * ⚠️ THE CANONICALISER IS PROVEN BEFORE IT IS BELIEVED, on every call. It is
 * the same `Intl.DateTimeFormat` the device zone comes from, and two things
 * can make it answer something other than the zone it was asked about: an
 * engine old enough not to fold aliases, and — the one that actually bites —
 * a test that stubs the whole constructor to report one fixed zone whatever
 * it is handed (`Shell.test.tsx` does exactly that, legitimately, to place
 * the strip in the DOM). Believing it there would fold EVERY pair of zones
 * together and the bar would never draw at all. Two identifiers this engine
 * cannot be wrong about are asked first; if either comes back as something
 * else, the comparison degrades to the exact string match this used to be —
 * never worse than the previous round, and right in the common case.
 *
 * Measured in this repository's own runner (node 26 / jsdom): `UTC` and
 * `Etc/UTC` both answer `UTC`, `Asia/Kolkata` and `Asia/Calcutta` both answer
 * `Asia/Calcutta`, `Europe/Kyiv` and `Europe/Kiev` both answer `Europe/Kiev`.
 */
function sameClock(left: string, right: string): boolean {
  if (left === right) return true;

  try {
    if (canonicalZone('UTC') !== 'UTC' || canonicalZone('Europe/Rome') !== 'Europe/Rome') return false;

    return canonicalZone(left) === canonicalZone(right);
  } catch {
    return false;
  }
}

/**
 * Every read is wrapped: a private window or blocked site data must still let
 * the bar work.
 *
 * ⚠️ AND EVERY READ HAS A FLOOR AS WELL AS A CEILING. `Date.now() - at < TTL`
 * alone passes for a large NEGATIVE age, which is what a device with a dead
 * CMOS battery produces: it writes a stamp years in the future, NTP corrects
 * the clock an hour later, and the record reads as fresh until the real time
 * catches up with it — years. The absent (`null` → `0`), corrupt (`NaN`) and
 * legacy-`'1'` (an age far past any TTL) cases were already answered here and
 * are answered the same way still.
 */
function isFresh(key: string, ttl: number): boolean {
  try {
    const at = Number(localStorage.getItem(key));

    if (!Number.isFinite(at) || at <= 0) return false;

    const age = Date.now() - at;

    return age >= 0 && age < ttl;
  } catch {
    return false;
  }
}

/**
 * Every record of this file's that is no longer worth keeping, dropped.
 *
 * ⚠️ IT SWEEPS BY PREFIX, NOT BY PAIR, WHICH IS WHAT COLLECTS THE ORPHANS.
 * Two earlier key shapes are still out there in readers' profiles — the
 * device-only `…dismissed.Asia/Tokyo`, and the undated `'1'` — and neither
 * names a pair this file would ever look up again. Both fail the same test the
 * live ones are judged by ({@link isFresh}'s, restated here over a key this
 * did not have to construct), so no separate migration is needed for them.
 *
 * ⚠️ AND THEN A HARD CAP, because a traveller's records can all be genuinely
 * fresh. The oldest go first: a dismissal made a month ago is the one closest
 * to ageing out anyway, and the pair being written right now is the newest
 * record there is, so a write can never evict itself.
 *
 * ⚠️ COLLECT, THEN REMOVE. `localStorage.key(i)` is a live index — removing
 * inside the loop shifts every key after it down one and silently skips it.
 */
function prune(): void {
  try {
    const kept: { key: string; prefix: string; at: number }[] = [];
    const doomed: string[] = [];

    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      const ttl = key === null ? null : ttlFor(key);

      if (key === null || ttl === null) continue;

      const at = Number(localStorage.getItem(key));
      const age = Date.now() - at;

      if (!Number.isFinite(at) || at <= 0 || age < 0 || age >= ttl) {
        doomed.push(key);
        continue;
      }

      kept.push({ key, prefix: key.startsWith(DISMISSED_PREFIX) ? DISMISSED_PREFIX : REFUSED_PREFIX, at });
    }

    for (const prefix of [DISMISSED_PREFIX, REFUSED_PREFIX]) {
      const mine = kept.filter((record) => record.prefix === prefix).sort((a, b) => a.at - b.at);

      doomed.push(...mine.slice(0, Math.max(0, mine.length - MAX_REMEMBERED)).map((record) => record.key));
    }

    doomed.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Nothing to prune with — the same browser that refuses a read refuses the
    // write below, so there is nothing accumulating either.
  }
}

function remember(key: string): void {
  try {
    localStorage.setItem(key, String(Date.now()));
  } catch {
    // No persistence to remember it with; the reader is simply asked again
    // next time this pair differs from what has been dismissed.
  }

  // After the write, so the record just made is the newest one the cap sees.
  prune();
}

/**
 * `POST /account/timezone` answers `{success, ok, stored, accepted}` — always
 * 200, always JSON, never throws. `success` and `ok` are the SAME boolean,
 * written twice on purpose: `success` is `write.ts`'s own envelope, which is
 * what decides `post()`'s `kind` (an accepted consent now comes back as
 * `kind: 'ok'`, where it used to fall through to `kind: 'refused'` carrying a
 * perfectly good body), and `ok` is this endpoint's own word for the same
 * fact. `stored` is `users.timezone` read back from the row AFTER the write,
 * `''` when the column is still null. `accepted` is the one field this
 * function trusts: true iff the row now holds the zone just posted, false for
 * every refusal at once — a zone `clean()` dropped, a fixed offset the
 * consenting write degraded to a fill it could not perform, the standing rule
 * declining because the column was already filled with no consent, or a write
 * that threw.
 *
 * ⚠️ AND `ok: false` IS A THIRD ANSWER, NOT A REFUSAL — `{success: false, ok:
 * false, stored: '', accepted: false}`, for a request the server handled but
 * whose ROW it could not then prove either way (the read-back itself failed).
 * `stored` and `accepted` say nothing at all in that answer. It deliberately
 * lands on the branch this file already had for "the server never spoke":
 * {@link refusedOutright} is false, so no 24-hour suppression is written for a
 * zone that may in fact be stored, and the next document load asks again.
 * There is no branch of its own for it here, and adding one would be the bug —
 * the round before this one reported exactly that case as a refusal and
 * silenced a reader's real question over a transient failure.
 *
 * `queued` cannot mean "accepted": the offline outbox that would produce it
 * answers for exactly two other endpoints (`write.ts`'s own docblock), so a
 * `queued` result here would mean this write was never seen by the row at all.
 */
function wasAccepted(result: WriteResult): boolean {
  return result.kind !== 'queued' && result.body.accepted === true;
}

/**
 * Whether the SERVER refused, as opposed to never having spoken.
 *
 * ⚠️ `!wasAccepted()` IS NOT THE SAME QUESTION, and using it to write the
 * refusal memory would be a bug with a month-long tail. `post()` answers a
 * dropped connection, a proxy reset, a 429 from this route's own throttle and
 * a 500 with the same shape it answers a real refusal — `kind: 'refused'`,
 * body empty or Laravel's — and none of those means "this zone can never be
 * stored". The one thing that does is this endpoint's own envelope saying so:
 * `ok: true` (it answered about the row, in its own language) beside
 * `accepted: false` — which is also why `ok: false`, the answer for a row the
 * server could not prove either way, reads as "never spoke" here rather than
 * as a verdict. See {@link wasAccepted}'s docblock for that third shape.
 */
function refusedOutright(result: WriteResult): boolean {
  return result.kind !== 'queued' && result.body.ok === true && result.body.accepted === false;
}

/** What the row holds now, per the answer — falling back to what was posted. */
function rowNowHolds(result: WriteResult, posted: string): string {
  if (result.kind === 'queued') return posted;

  const stored = result.body.stored;

  return typeof stored === 'string' && stored !== '' ? stored : posted;
}

/**
 * What became of a write the READER asked for — the auto branch ignores it,
 * and always did.
 *
 * ⚠️ `refused` AND `failed` ARE ONE SENTENCE BUT NOT ONE STATE. Both are "the
 * row did not take it", and the reader is told so either way. They differ in
 * whether pressing the button again could ever help: `failed` is a dropped
 * connection, this route's own `throttle:30,1`, a 500 — all of which pass —
 * and `refused` is this endpoint saying the zone itself cannot be stored, the
 * one answer that will be identical next time
 * (`ProfileController::timezone()`'s own docblock). Offering "Update my time
 * zone" again after that is offering a button that cannot work, which is the
 * loop `accepted: false` was added to close.
 */
type Outcome = 'accepted' | 'refused' | 'failed';

/**
 * POSTs `/account/timezone` with consent, through the one transport every
 * other React write uses (`write.ts`'s `post()`) rather than a second
 * hand-rolled `fetch` reading its own, separately-kept CSRF token.
 * `learn-timezone.js` already states the house rule this used to break: a
 * hand-set `X-CSRF-TOKEN` is "a second place the token is read from, and the
 * one that goes stale" — `transport-interceptor.js`'s own CSRF hook only
 * fills a header that is ABSENT, so a stale hand-set one would have shipped
 * regardless. `post()` also carries `X-Requested-With: XMLHttpRequest`,
 * which the old code here never sent at all, and never rejects when `fetch`
 * itself throws — see this file's own docblock on why nothing here catches.
 */
async function postTimezone(stored: string, device: string): Promise<Outcome> {
  const result = await post('/account/timezone', { timezone: device, consent: true });

  if (wasAccepted(result)) {
    // The row's own value, not the device's string: the two differ whenever
    // `clean()` normalised what was sent, and the form must hold what a Save
    // would post back.
    patchDraft(PROFILE_DRAFT_TAB, { [PROFILE_ZONE_FIELD]: rowNowHolds(result, device) });

    return 'accepted';
  }

  if (refusedOutright(result)) {
    remember(pairKey(REFUSED_PREFIX, stored, device));

    return 'refused';
  }

  return 'failed';
}


interface Decision {
  /** Draw the bar and wait for a press. */
  ask: boolean;
  /** Post immediately, silently — the standing preference's own branch. */
  auto: boolean;
  /** `timezone.stored` at the moment this was decided — the pair the memories key on. */
  stored: string;
  /** The device's own zone, or `''` when it could not be read, or names the same clock as `stored`. */
  device: string;
}

/**
 * Made from the two primitives the server sends, in a `useMemo` — see this
 * file's own docblock on why that is safe here and the POST is not.
 */
function decide(stored: string, auto: boolean): Decision {
  const idle: Decision = { ask: false, auto: false, stored, device: '' };

  // `learn-timezone.js` owns a reader with no stored zone at all.
  if (stored === '') return idle;

  const device = deviceTimezone();

  if (device === '' || sameClock(device, stored)) return { ...idle, device };

  // The server has already said it will not take this exact pair. Posting it
  // again — or offering a button that posts it again — is the loop
  // `accepted: false` exists to close.
  if (isFresh(pairKey(REFUSED_PREFIX, stored, device), REFUSED_TTL_MS)) return { ...idle, device };

  if (auto) return { ask: false, auto: true, stored, device };

  if (isFresh(pairKey(DISMISSED_PREFIX, stored, device), DISMISS_TTL_MS)) return { ...idle, device };

  return { ask: true, auto: false, stored, device };
}

export function TimezoneBanner({ timezone }: { timezone: ChromeTimezone }): React.ReactElement | null {
  const { stored, auto } = timezone;
  const decision = useMemo(() => decide(stored, auto), [stored, auto]);
  const question = `${decision.stored}→${decision.device}`;

  // ⚠️ KEYED BY THE QUESTION, NOT A BARE BOOLEAN. A reader who pressed a
  // button, or was announced to, about Rome→Tokyo has said nothing about
  // Chicago→Tokyo — and `Shell` outlives the visit where the stored zone
  // moves, so a bare flag would carry the first answer onto the second
  // question and leave the bar permanently down.
  const [announcedFor, setAnnouncedFor] = useState<string | null>(null);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  // What became of the write this reader asked for, and for WHICH question —
  // keyed for the same reason the two above are.
  const [wrote, setWrote] = useState<{ question: string; outcome: Outcome | 'posting' } | null>(null);
  const acted = useRef<Set<string>>(new Set());
  const phase = wrote !== null && wrote.question === question ? wrote.outcome : null;

  useEffect(() => {
    if (acted.current.has(question)) return;
    acted.current.add(question);

    if (decision.auto) {
      void postTimezone(decision.stored, decision.device);

      return;
    }

    if (decision.ask) {
      // ⚠️ THE SECOND MUTATION, DELIBERATELY SEPARATE FROM THE FIRST. The div
      // below is already in the DOM — with role="status" and nothing inside
      // it — on the render this effect was scheduled from; only this state
      // update, landing in its own later commit, makes it a bar and fills the
      // words in. A `role="status"` region has to exist before its content
      // changes for a screen reader to pick the change up at all; inserting
      // the div and its sentence together in one mutation, the way this file
      // used to, is the textbook way to build a live region that announces
      // nothing.
      setAnnouncedFor(question);
    }
  }, [decision, question]);

  if (!decision.ask || dismissedFor === question) return null;

  const onUpdate = (): void => {
    if (phase === 'posting') return;

    setWrote({ question, outcome: 'posting' });

    // ⚠️ THE BAR COMES DOWN WHEN THE WRITE IS KNOWN TO HAVE LANDED, NOT WHEN
    // THE BUTTON IS PRESSED. For one round this posted and dismissed in the
    // same breath, so a refusal, a 429 from this route's own `throttle:30,1`
    // and a dropped connection all looked exactly like success — and the only
    // correction was the bar coming back on the next full document load,
    // which reads as the product asking twice rather than as the first
    // attempt having failed.
    void postTimezone(decision.stored, decision.device)
      .then((outcome) => {
        if (outcome === 'accepted') {
          setDismissedFor(question);

          return;
        }

        setWrote({ question, outcome });
      })
      .catch(() => setWrote({ question, outcome: 'failed' }));
  };

  const onDismiss = (): void => {
    remember(pairKey(DISMISSED_PREFIX, decision.stored, decision.device));
    setDismissedFor(question);
  };

  // ⚠️ THE EMPTY LIVE REGION CARRIES NEITHER THE ID NOR THE CLASS, AND THAT IS
  // THE POINT OF IT. `#timezone-banner` is not decoration: `resources/css/app.css`
  // reserves 55px for it (`--app-confirm-h`) and turns `body.app`/`#app` into a
  // flex column on `:has(> #timezone-banner)` alone, and `AppBar.tsx`'s
  // `bands()` looks the id up to publish `--tasks-chrome-h`. Committed with the
  // id, the mark and both buttons and NO sentence — which is what this file did
  // — the first commit paints a blank strip the height of the real one, moves
  // the page under the reader, and offers "Update my time zone" to somebody who
  // has been shown no question. An unclassed, empty div is none of those things
  // and is still a live region the second commit can speak through.
  //
  // ⚠️ AND THE SECOND COMMIT ADDS CHILDREN, WHICH IS WHAT `AppBar` CAN SEE. Its
  // `MutationObserver` watches `document.body` for `childList` in the subtree,
  // not for attributes — an id appearing on a div nobody added would go
  // unnoticed and the chrome height would stay 55px short, the offset bug
  // `AppBar.tsx`'s own docblock describes. The mark, the words and the actions
  // arriving in that same commit are childList mutations, so it republishes.
  if (announcedFor !== question) return <div role="status" aria-atomic="true" />;

  const failed = phase === 'failed' || phase === 'refused';

  return (
    // ⚠️ `role="status"`, NOT AN ALERT DIALOG. This bar appears after the
    // page has already been read and painted, so it is announced the way a
    // toast is: politely, without moving focus off whatever the reader was
    // doing. `aria-atomic` is what makes a screen reader read the whole
    // sentence rather than only the words that changed — which is also what
    // makes the failure below arrive as a whole sentence rather than as a
    // diff against the question it replaces. Both actions are plain
    // `<button>`s, reachable and dismissible by Tab and Enter/Space like any
    // other control on the page — no extra keyboard wiring is needed for that
    // half of the requirement.
    <div
      className="piju-timezone"
      id="timezone-banner"
      role="status"
      aria-atomic="true"
      aria-busy={phase === 'posting' ? true : undefined}
    >
      <span className="piju-timezone-mark" aria-hidden="true">
        <i className="fa-regular fa-clock" />
      </span>

      {/* ⚠️ `js.settings_save_failed`, NOT A SENTENCE OF ITS OWN. "That could
          not be saved. Check your connection and try again." is what every
          other settings write in this product says when it does not land, and
          the zone IS a setting — a second string for the same event would be
          a second thing to translate and to keep true. */}
      <span className="piju-timezone-words">
        {failed ? t('settings_save_failed') : t('timezone_moved', { zone: decision.device })}
      </span>

      <span className="piju-timezone-actions">
        {phase !== 'refused' && (
          <button
            type="button"
            className="piju-timezone-act"
            onClick={onUpdate}
            disabled={phase === 'posting'}
          >
            {t('timezone_moved_update')}
          </button>
        )}
        <button
          type="button"
          className="piju-timezone-dismiss"
          onClick={onDismiss}
          disabled={phase === 'posting'}
        >
          {t('timezone_moved_dismiss')}
        </button>
      </span>
    </div>
  );
}
