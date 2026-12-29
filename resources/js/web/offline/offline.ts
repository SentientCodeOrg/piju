/**
 * The Tasks module's answer to a write that could not leave the machine.
 *
 * offline-outbox.js holds the queue, drains it and knows nothing about tasks.
 * This file is the product's half of that bargain and it is four things:
 *
 *   1. **The allowlist.** Which of the product's 152 write endpoints may be held
 *      and replayed, each argued past the two questions the outbox states —
 *      is a late arrival still true, and does the caller need the answer.
 *   2. **The marker.** A row whose tick has not left the machine says so, and
 *      stops saying so when it has.
 *   3. **The pill.** One line at the foot of the screen, present only while
 *      something is waiting, because a reader who does not know a save is
 *      pending will close the laptop on it.
 *   4. **The tray.** What was refused, why, and what to do about it.
 *
 * ⚠️ THE TRAY IS WHY PHASE 4 IS NOT FINISHED WITHOUT IT. That phase gives the
 * server a way to refuse PART of an edit — a field somebody else moved while
 * this one was queued — and answers with both values, `yours` and `theirs`, per
 * field. Delivered to a reader as a red pill saying a change was dropped, whose
 * one affordance is to make the message go away, that is a worse failure than
 * the silent overwrite it replaced: the work is gone AND they have been told
 * so, with nothing to do about it.
 *
 * ⚠️ AND NEITHER CHOICE NEEDS AN ENDPOINT NOBODY HAS WRITTEN. "Keep mine"
 * re-sends the one field with `base` set to the value the server said it holds,
 * which App\Services\EditBase then finds equal to the current value and
 * applies. "Keep theirs" sends nothing at all: the reader's value is dropped
 * and the server's is already what the page will draw. The whole resolution is
 * the ordinary edit endpoint, used honestly.
 *
 * ⚠️ AND DISMISSING WITHOUT CHOOSING IS STILL POSSIBLE AND IS NO LONGER
 * SILENT. It used to be the pill's only behaviour — one press, `clearDead()`,
 * the reader's work forgotten by a control whose label was "Dismiss". The
 * escape is kept, because a reader who cannot make the red thing go away will
 * reload the page and lose the queue as well; what has changed is where it
 * lives. The pill now OPENS the tray, and the only control that discards sits
 * at the foot of the list of what it discards, naming the count. Nobody throws
 * away a refusal they have not had drawn in front of them.
 *
 * ⚠️ AND A CONFLICT IS NOT THE ONLY WAY AN ENTRY DIES. `dead` also holds writes
 * the server refused for reasons of its own — a 403, a 404, a 422 — and writes
 * that never got an answer at all and ran out of attempts. Neither carries a
 * per-field verdict, and the tray must not invent one: they are listed with
 * what they were and why they stopped, and the only thing offered is to let
 * them go. See trayRowsFor().
 *
 * ⚠️ THE LIST IS THREE ENDPOINTS AND THAT IS STILL THE WHOLE POINT. Completing
 * and reopening are the acts this file exists for and the ones a reader
 * performs on a train; both are facts about a task that are as true when they
 * land five minutes late. Almost nothing else here passes:
 *
 *   - Anything that CREATES — a note, a comment, a time block — answers with a
 *     server-assigned id its caller reads back. A held write has no id to give,
 *     and the screen would draw a row nobody can open.
 *
 *     ⚠️ **A TASK IS THE EXCEPTION, AND ONLY BECAUSE THE CLIENT MINTS THE
 *     IDENTITY.** task-create.js has always sent a `client_token` — a
 *     `crypto.randomUUID()` minted before the request — and
 *     TaskService::create() has always been idempotent on it, through a lookup
 *     and a `uniq_tasks_client_token` race path that both answer a repeat with
 *     the row the first attempt wrote. So a create may be replayed any number
 *     of times and produce one task. What the caller loses offline is not the
 *     task's IDENTITY but its server id, and a composer that can draw a row
 *     without one — see `provisional()` below — passes the second question
 *     after all.
 *
 *     ⚠️ AND ONLY THE COMPOSERS THAT CAN DRAW ONE, which is why the rule
 *     carries a `header`. Five call sites post to that endpoint; two of them
 *     answer by asking the server to redraw the whole view, which is exactly
 *     what cannot happen offline. A blanket allowlist entry would hold their
 *     writes too and leave them redrawing nothing.
 *   - Anything that EDITS ONE FIELD was refused here for the first three
 *     phases of this work, and it failed the FIRST question rather than the
 *     second: a late arrival was NOT still true. A title typed in a tunnel and
 *     replayed twenty minutes later overwrote whatever somebody else had put
 *     there in the meantime, and nothing on the page — not the row, not the
 *     pill, not the timeline — ever said so. That is the same silent loss the
 *     ordering writes below are still kept off this list for, and it is not a
 *     thing a queue can be trusted with on its own.
 *
 *     ⚠️ **THE `base` MAP IS WHAT CHANGES THAT ANSWER, AND IT IS THE ONLY
 *     THING THAT DOES.** An edit may now carry, beside the fields it writes,
 *     the values the caller last SAW, and App\Services\EditBase
 *     compares each of them against the row before anything is written. A
 *     field nobody moved applies; a field somebody moved is refused ON ITS OWN
 *     — the rest of the same edit still lands — and comes back as a 409
 *     carrying both values, which is a refusal this file draws in the tray and
 *     the reader answers. So a stale edit is no longer applied in silence: it
 *     is either written against the value it was actually made against, or it
 *     is put in front of the person who made it, with what they typed beside
 *     what is there now. The overwrite is not made less likely, it is made
 *     VISIBLE — and being visible is the whole of what the first question asks
 *     for. Nothing else about this endpoint changed; a replay whose base still
 *     matches applies exactly as it always did, and so does one carrying no
 *     base at all.
 *
 *     ⚠️ AND THE SECOND QUESTION IS ANSWERED THE WAY THE CREATES ANSWER IT,
 *     WITH THE HEADER. A held write is answered `{success: true, queued: true}`
 *     and nothing else, so a caller that reads anything at all out of the reply
 *     cannot be held. Eleven call sites in this product post to
 *     `/items/{id}/update` and exactly two of them set the header: the
 *     list's inline field save and the drawer's plain field save. Three of the
 *     nine that do not COULD NOT, whatever anybody wanted — the two source-link
 *     saves adopt the STORED `source_url` out of the answer, and the
 *     right-click menu reloads the page, which is the one request no network
 *     can serve.
 *
 *     ⚠️ AND THE OTHER SIX READ NOTHING BACK EITHER, WHICH IS SAID OUT LOUD
 *     BECAUSE IT IS THE NEXT READER'S FIRST QUESTION. The sub-task rename, the
 *     sub-task deadline, the two `repeats_with_parent` toggles and the funded
 *     activity picker would all survive `{queued: true}`. They are left alone
 *     because passing the second question is not the whole of an opt-in: a
 *     caller also needs a value it can honestly send as `base`, and somewhere
 *     to DRAW the pending marker. A 20px repeat glyph has neither, and a
 *     confirmation that brings five steps back is one answer spread over five
 *     writes with nothing on screen to say which of them are still here. Each
 *     of them is another paragraph, not another header.
 *
 *     ⚠️ AND THE `base` IS WHAT EARNS THE HOLD, so the two travel together and
 *     a call site sets both or neither. A held write with no base is the old
 *     silent overwrite with a queue in front of it; a base sent by a caller
 *     that cannot be held buys nothing offline and would change what an ONLINE
 *     edit does, from a file that is about the offline one.
 *   - Every ORDERING write — a drag on the board, in the list, on the calendar
 *     — is a fact about an arrangement that two other people have since
 *     changed. Replaying "put this at position 3" silently overwrites their
 *     work with a stale ordering, and nothing on the page ever says so.
 *   - Deleting, merging and moving between spaces all change what other rows
 *     mean. A queue is the wrong place to decide that late.
 *
 * A fourth endpoint may be added here, but it needs its own paragraph, not
 * just its own line.
 *
 * ⚠️ AND A DRAIN THAT SENT SOMETHING LEAVES THE VIEW STALE BY CONSTRUCTION.
 * The writes that just landed are the reader's own, made minutes ago against a
 * page the server has not redrawn since — and a repeating task ticked offline
 * has a successor on the server that is on nobody's screen. So a drain that
 * actually sent asks for the view again, through the same path a drag does.
 *
 * The pure half hangs off window.TasksOffline for the Node tests.
 *
 * ⚠️ AND THE IIFE IS GONE, WHICH CHANGES WHERE THE TWO EARLY RETURNS LIVE. A
 * module cannot `return` at top level, so the statements that followed each
 * guard are `install()` below and the guards are inside it. The five marker
 * helpers are published with the other eleven, from ONE statement at module
 * scope, rather than hung on the object after the first guard — so on a
 * document with no `document.addEventListener` they are now DEFINED where the
 * old block was skipped wholesale. Nothing reads them there; it is stated
 * because it is a difference. `73f499ed` made the same move for the same
 * reason.
 */

import type { TasksOffline as TasksOfflineSeam } from '../seams';
import { showFlash } from '../chrome/flashStore';

/**
 * The product's own strings, published by resources/js/lang/store.js when the
 * layout's locale entry runs.
 *
 * ⚠️ A BARE `PijuT`, NOT `window.PijuT`, AND READ ONCE AT MODULE SCOPE — which
 * is what `web/completeToggle.ts` does and for the same reason: the bare name
 * is what a `new Function(source)` harness can resolve, and reading it once is
 * what lets a test install a map around the evaluation. `web/t.ts`'s `t()`
 * would look the translator up per call and find the real English strings.
 */
declare const PijuT: undefined | ((key: string, params?: Record<string, string | number>) => string);

// The product's own strings, published by resources/js/lang/store.js when the
// layout's locale entry runs. ⚠️ NO ENGLISH FALLBACK: a key with no
// translation comes back AS THE KEY, exactly as `__()` answers on the
// server. The layer this replaces took a fallback, so a string that resolved
// to nothing produced a plausible English sentence and looked like a working
// feature -- which is what it had been doing for every string, on every
// page, in every locale, because `window.t` was defined nowhere here.
const t = typeof PijuT === 'function' ? PijuT : function (key: string): string { return key; };

// ⚠️ THE CONTRACT WITH web/completeToggle.ts, SPELLED AS A LITERAL AT BOTH
// ENDS — the same way view-refresh.js and live.js agree on an event name.
// A file that read it off this one's exports would throw on a page that
// never loaded this one, which is exactly the page where it must do
// nothing at all.
const PENDING_CLASS = 'is-outbox-pending';

/**
 * One allowlist rule, as offline-outbox.js's `allow()` takes it.
 *
 * ⚠️ TYPED OFF THAT FILE'S OWN `@param` (`offline-outbox.js:1621-1623`) AND NOT
 * OFF A CALL SITE, which is `web/seams.ts`'s oldest rule applied across a
 * language boundary. Nothing in this file reads a rule: the list is projected
 * out of the vocabulary and handed straight to the outbox, so the shape here
 * exists to make the hand-off a compile error the day either end moves.
 */
interface OutboxRule {
  method: string;
  pattern: RegExp;
  label?: string;
  header?: string;
  collapse?: boolean;
}

/** One queued write, as the outbox stored it. */
interface OutboxEntry {
  id: string;
  url: string;
  method?: string;
  label?: string;
  body?: string | null;
}

/** One field somebody else moved, as `offline-outbox.js:conflictsIn()` normalises it. */
interface OutboxConflict {
  field: string;
  yours: string | null;
  theirs: string | null;
}

/** What the server said about a refusal, as `offline-outbox.js:334`'s `refusalOf()` keeps it. */
interface OutboxRefusal {
  error?: string;
  conflict?: true;
  applied?: string[];
  conflicts?: OutboxConflict[];
}

/**
 * One write the queue gave up on — `offline-outbox.js:2016` and `:2052`.
 *
 * ⚠️ `refusal` IS ALWAYS PRESENT AND MAY BE `null`, which that file states in
 * its own words: *"a tray that had to tell 'no detail' from 'not this kind of
 * record' by the absence of a key would get it wrong the first time an
 * exhausted entry went past."*
 */
interface BuriedRecord {
  entry: OutboxEntry;
  status: number;
  reason: string;
  refusal: OutboxRefusal | null;
}

/** The half of `window.SentientOutboxInstance` this file calls. */
interface OutboxInstance {
  allow(added: OutboxRule[]): void;
  clearDead(id?: string | null): unknown;
}

/** The half of `window.TasksOfflineCommands` this file reads — `offline-commands.js:657`. */
interface OfflineVocabulary {
  OPT_IN?: string;
  rules(): OutboxRule[];
}

/**
 * Everything this module reads off, or writes onto, the window.
 *
 * ⚠️ A LOCAL CAST AND NOT `declare global`. `web/completeToggle.ts:101` already
 * declares `Window.TasksOffline` for the whole program, under the one member it
 * calls (`markPending`); a second `declare global` naming the same property
 * with sixteen would be two declarations of one global and would not compile.
 * `web/drag/engine.ts:1500` publishes through the same local cast for the same
 * reason.
 */
interface OfflineHost {
  TasksOfflineCommands?: OfflineVocabulary;
  SentientOutboxInstance?: OutboxInstance;
  SentientOutbox?: { refusalOf?(text: string): OutboxRefusal | null };
  TasksViewRefresh?: { redraw?(): void };
  TasksOffline?: TasksOfflineApi;
  TasksConflicts?: { open(): void; close(): void };
  PijuCommandQueue?: {
    discard?(id: string): Promise<void>;
    discardAll?(): Promise<void>;
  };
  fetch?: typeof fetch;
}

/**
 * `window.TasksOffline` — every member, in the order the two old statements
 * wrote them.
 *
 * ⚠️ IT EXTENDS `web/seams.ts`'s OWN `TasksOffline`, so "the seam was typed off
 * the module by reading it" is a compile error the day the two drift rather
 * than a screen that silently does nothing. `c2170571` did the same for
 * `TasksDueLabel`, and `TheSeamsMatchTheirModulesTest`'s own docblock is the
 * argument: *"Both halves of the product were internally consistent and
 * disagreed with each other."*
 */
interface TasksOfflineApi extends TasksOfflineSeam {
  RULES: OutboxRule[];
  PENDING_CLASS: string;
  OPT_IN: string;
  TOKEN_ATTR: string;
  sentenceFor(state: OutboxState): { text: string; tone: string } | null;
  say(phrase: string, count: number): string;
  tokensIn(dead: BuriedRecord[] | null | undefined): string[];
  taskIdOf(url: string): number;
  fieldLabel(field: string): string;
  trayRowsFor(dead: BuriedRecord[] | null | undefined): TrayRow[];
  resendFor(row: TrayRow, entry: OutboxEntry, field: string): { url: string; method: string; body: string } | null;
  markPending(item: Element | null): void;
  markPendingTask(id: string | number | null | undefined): void;
  clearPending(): void;
  provisional(node: Element | null, token: string): void;
  dropProvisional(token: string): number;
}

/** What the outbox announces on `sentient:outbox-changed` — `offline-outbox.js:1570-1576`. */
interface OutboxState {
  pending?: number;
  parked?: boolean;
  dead?: BuriedRecord[];
}

/** One refused write, in the shape the tray draws — see trayRowsFor(). */
interface TrayRow {
  id: string;
  kind: 'conflict' | 'exhausted' | 'refused';
  status: number;
  act: string;
  taskId: number;
  title: string;
  error: string;
  applied: string[];
  conflicts: OutboxConflict[];
}

/** A command the batch API reached and rejected, kept apart from route-outbox refusals. */
interface TerminalCommand {
  id: string;
  type: string;
  args?: Record<string, unknown>;
  terminalResult?: Record<string, unknown>;
}

/** What the command queue announces after a drain, enqueue, or dismissal. */
interface CommandQueueState {
  pending: number;
  dead: TerminalCommand[];
}

/** The reader's answer to one field, or a state on the way to one. */
interface Mark {
  kind: 'busy' | 'mine' | 'theirs' | 'error';
  note: string;
}

/**
 * The window, where there is one.
 *
 * ⚠️ `undefined` UNDER SSR RATHER THAN A THROW. The IIFE this replaces read
 * `window.TasksOfflineCommands` as its fourth statement, which in Node is a
 * `ReferenceError` while the module is being imported — the exact failure
 * `TheSsrBundleNeedsNoBrowserTest` exists for. Nothing in `resources/js/ssr.tsx`
 * reaches this file today (only `pages/app-layouts-admin-6.js` imports it), so
 * this costs one comparison and is what stops that becoming a crash the day the
 * glob widens. `web/drag/engine.ts:1500` and `web/dueLabel.ts:211` guard their
 * publishers the same way.
 */
const host: OfflineHost | undefined = typeof window === 'undefined'
  ? undefined
  : (window as unknown as OfflineHost);

// ⚠️ THE HEADER A COMPOSER SETS TO SAY IT CAN DRAW WHAT IT QUEUED, TAKEN
// FROM THE VOCABULARY RATHER THAN SPELLED AGAIN. The rule that required it
// used to be written in this file, which is what made a local literal the
// honest thing; the rules moved to offline-commands.js and the literal
// stayed, so for a while this was a third copy of one string whose comment
// pointed at a list that was no longer here. It is re-exported below
// because web/completeToggle.ts and the drawer read it off this object.
//
// The fallback is the same literal, for the page that loaded this file
// without the vocabulary — the case RULES answers with an empty list.
const OPT_IN = (host && host.TasksOfflineCommands && host.TasksOfflineCommands.OPT_IN)
  || 'X-Offline-Queue';

// Where a provisional node keeps the `client_token` of the create that made
// it, so a refused write can be traced back to the row it drew.
const TOKEN_ATTR = 'data-client-token';

/**
 * Endpoints whose writes may be held.
 *
 * ⚠️ NOT WRITTEN HERE ANY MORE. offline-commands.js holds one vocabulary —
 * the nine command types the phone speaks, each with the session route the
 * WEB performs it through — and this is a projection of it. The argument
 * for every entry, and for the three that are named and deliberately not
 * held, is in that file; what used to live in this one was half of a pair
 * of hand-maintained lists that had to agree with offline-view.js's and had
 * nothing but attention keeping them in step.
 *
 * ⚠️ AND AN ABSENT VOCABULARY IS AN EMPTY LIST, NOT A THROW. A page that
 * loaded this file without that one gets no allowlist, which is exactly
 * what this product did before there was one: every write fails the instant
 * the network does. Loud in a test, silent and safe in a browser.
 */
const vocabulary = host ? host.TasksOfflineCommands : undefined;
const RULES: OutboxRule[] = vocabulary ? vocabulary.rules() : [];

/**
 * `:name` placeholders replaced, every occurrence of each.
 *
 * ⚠️ NOTHING IN THIS FILE CALLS IT, AND THAT WAS ALREADY TRUE BEFORE THE MOVE.
 * `PijuT` does its own `:name` substitution — `resources/js/lang/store.js:99`,
 * `split().join()`, every occurrence — so this is what is left of the
 * `window.t` era. Carried over unchanged rather than dropped, because a port
 * translates and a deletion is a separate decision; reported with the move.
 *
 * @param text
 * @param params
 */
function fill(text: string, params: Record<string, string | number>): string {
  let out = String(text);

  for (const name in params) {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      out = out.split(':' + name).join(String(params[name]));
    }
  }

  return out;
}

/**
 * What the pill says, for a queue of this size in this state.
 *
 * ⚠️ PARKED IS ITS OWN SENTENCE. "1 change waiting to save" over a lapsed
 * session is true and useless: nothing will send until the reader signs in,
 * and auth-modal.js is at that moment asking them to. Saying so is the
 * difference between a reader who waits and one who acts.
 *
 * @param state {pending, parked, dead}
 * @returns {text, tone} or null when there is nothing to say
 */
function sentenceFor(state: OutboxState): { text: string; tone: string } | null {
  if ((state.dead && state.dead.length) || terminalCommands.length) {
    return {
      tone: 'danger',
      text: t('outbox_refused')
    };
  }

  if (!state.pending && !commandPending) {
    return null;
  }

  if (state.parked) {
    return {
      tone: 'warning',
      text: t('outbox_parked')
    };
  }

  return {
    tone: 'muted',
    text: t('outbox_pending')
  };
}

/**
 * The half of a Laravel plural that fits this count, with the count in it.
 *
 * ⚠️ THE `|` FORM IS LARAVEL'S AND `PijuT` DOES NOT UNDERSTAND IT. It
 * substitutes `:count` and hands back whatever it was given, pipe and all —
 * which is how a pill comes to read "1 change waiting…|1 changes waiting…".
 * Every other plural in this product is chosen server-side; these three are
 * written by a script with no server to ask.
 *
 * ⚠️ AND THE SUBSTITUTION HAPPENS HERE, AFTER THE HALF IS CHOSEN. The paragraph
 * that used to stand here said this was because `window.t` is
 * `translation.replace(':' + param, value)` and fills only the FIRST
 * occurrence, so both halves handed over at once would leave the plural reading
 * ":count changes saved on this device". That was false about the world this
 * file already lived in: `window.t` is defined nowhere in this application and
 * the translator here has been `PijuT` since before the move, and `PijuT` is
 * `split().join()` — EVERY occurrence (`resources/js/lang/store.js:97-99`).
 * Choosing the half first is still right, and the reason is the pipe alone: a
 * substituted `:count` in the half nobody wanted is still in the string.
 *
 * ⚠️ AND `web/t.ts`'s `tChoice()` IS NOT WHAT THIS IS. That one reads Laravel's
 * `{n}` and `[a,*]` labels as well and picks by plural rule; this takes the
 * plain `singular|plural` and nothing else, which is what these three strings
 * are. Replacing one with the other is a behaviour change, not a translation.
 *
 * @param phrase
 * @param count
 */
function say(phrase: string, count: number): string {
  const halves = String(phrase).split('|');
  const half = halves.length < 2 ? String(phrase) : (count === 1 ? halves[0] : halves[1]);

  return half.split(':count').join(String(count));
}

/**
 * The `client_token`s of the writes in a list of refused entries.
 *
 * ⚠️ READ OUT OF THE BODY, because that is where the composer put it and
 * the outbox stores bodies verbatim. An entry whose body is not the JSON
 * this product sends contributes nothing rather than throwing — the dead
 * list is shared with every other endpoint on the allowlist, and most of
 * them have no token at all.
 *
 * @param dead
 */
function tokensIn(dead: BuriedRecord[] | null | undefined): string[] {
  const tokens: string[] = [];

  (dead || []).forEach(function (row) {
    const body = row && row.entry ? row.entry.body : null;

    if (typeof body !== 'string' || body === '') {
      return;
    }

    try {
      const parsed: unknown = JSON.parse(body);

      if (parsed && typeof (parsed as { client_token?: unknown }).client_token === 'string'
        && (parsed as { client_token: string }).client_token !== '') {
        tokens.push((parsed as { client_token: string }).client_token);
      }
    } catch (e) { /* not ours, or not JSON */ }
  });

  return tokens;
}

// --- what a refused write was about ---

/**
 * The bag of fields a stored body carries, or null where it says nothing.
 *
 * @param body An entry's body, as the outbox stored it.
 */
function fieldsIn(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'string' || body === '') {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(body);

    return (parsed && typeof parsed === 'object'
      && Object.prototype.toString.call(parsed) !== '[object Array]')
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (e) {
    return null;
  }
}

/**
 * The task a queued write was about, out of the URL it was going to.
 *
 * ⚠️ THE URL IS THE ONLY PLACE IT IS WRITTEN DOWN. A queued entry is a
 * method, a target and a body; nothing in the outbox knows what a task is,
 * and the 409 answers about FIELDS rather than about rows. `/items/9/…`
 * is the product's own shape and is what every one of these endpoints uses.
 *
 * ⚠️ AND A CREATE HAS NO ID AT ALL, which is not a failure to parse. It
 * posts to `/spaces/3/items`, and the row it was going to make does
 * not exist anywhere yet — that is the whole reason a refused create takes
 * its provisional node away rather than pointing at one. Zero, and the
 * caller says what it says instead.
 *
 * @param url
 * @returns 0 when the URL names no task
 */
function taskIdOf(url: string): number {
  const found = /\/items\/(\d+)(?:\/|$)/.exec(String(url || ''));

  return found ? Number(found[1]) : 0;
}

/**
 * What to call the write itself, given the rule that admitted it.
 *
 * ⚠️ THE LABEL IS THE ALLOWLIST'S WORD AND NOT A FIELD OF THE REQUEST. It
 * is copied onto the entry at capture, so an entry queued by an older page
 * carries whatever that page's list called it — and one queued before
 * labels existed carries nothing, which reads as the neutral sentence
 * rather than as an empty line.
 *
 * ⚠️ AND `edit` IS DELIBERATELY NOT IN THE MAP THOUGH IT IS ON THE LIST.
 * The fallback IS its sentence — "An edit" — so naming it would be a second
 * spelling of one string, and the map would then look like a list that has
 * to be complete. It is not one: it holds the labels whose act is NOT an
 * ordinary edit, which is what makes the default honest for a rule nobody
 * has added yet.
 *
 * @param act The entry's label.
 */
function actNamed(act: string): string {
  const known: Record<string, string> = {
    complete: t('conflict_act_complete'),
    reopen: t('conflict_act_reopen'),
    create: t('conflict_act_create'),
    move: t('conflict_act_move'),
    delete: t('conflict_act_delete')
  };

  return Object.prototype.hasOwnProperty.call(known, act)
    ? known[act]
    : t('conflict_act_edit');
}

/**
 * The words for a column name, where this product has any.
 *
 * ⚠️ THE RAW NAME IS THE FALLBACK, AND IT IS A DELIBERATE ONE. An edit may
 * name any column TaskRequest accepts and that list grows; a map that had
 * to be complete would be wrong the week a column was added, and wrong
 * SILENTLY, because the translator answers a missing key with the key
 * itself. `due_date` in front of a reader is worse than "Due date" and far
 * better than a blank space where the field's name should be.
 *
 * ⚠️ AND THE ID-VALUED COLUMNS ARE LEFT UNNAMED ON PURPOSE. `assigned_to`
 * conflicts as two numbers, and dressing those up as "Assignee" would put
 * a question in front of the reader — which person? — that the answer
 * cannot possibly settle. Named as the column it is, it at least says out
 * loud that it is machine data. A later phase that resolves ids to names
 * can name it then.
 *
 * @param field
 */
function fieldLabel(field: string): string {
  const named: Record<string, string> = {
    title: t('conflict_field_title'),
    description: t('conflict_field_description'),
    priority: t('conflict_field_priority'),
    due_date: t('conflict_field_due_date'),
    due_time: t('conflict_field_due_time'),
    start_date: t('conflict_field_start_date'),
    duration_minutes: t('conflict_field_duration_minutes'),
    source_url: t('conflict_field_source_url')
  };

  return Object.prototype.hasOwnProperty.call(named, field) ? named[field] : String(field);
}

/**
 * One row per refused write, in the shape the tray draws.
 *
 * ⚠️ THREE KINDS, AND THE THIRD IS WHY THIS IS NOT JUST A LIST OF
 * CONFLICTS. `dead` holds everything the queue gave up on: a write the
 * server DECIDED about with a per-field answer (`conflict`), a write it
 * refused for a reason of its own — gone, forbidden, invalid — with at most
 * a sentence (`refused`), and a write that never got an answer at all and
 * ran out of attempts (`exhausted`). Only the first can be resolved field
 * by field, and offering "keep mine" on the other two would be offering to
 * re-send a write the server already turned down, or to race the queue that
 * gave up on it.
 *
 * @param dead What the outbox buried.
 */
function trayRowsFor(dead: BuriedRecord[] | null | undefined): TrayRow[] {
  const rows: TrayRow[] = [];

  (dead || []).forEach(function (record) {
    if (!record || !record.entry || !record.entry.id) {
      return;
    }

    const refusal = record.refusal || null;
    const conflicts = (refusal && refusal.conflicts) ? refusal.conflicts : [];
    const body = fieldsIn(record.entry.body);

    rows.push({
      id: String(record.entry.id),
      kind: conflicts.length
        ? 'conflict'
        : (record.reason === 'exhausted' ? 'exhausted' : 'refused'),
      status: Number(record.status) || 0,
      act: actNamed(String(record.entry.label || '')),
      taskId: taskIdOf(record.entry.url),
      // A create carries the title the reader typed, which is the
      // only name the row it never made will ever have.
      title: (body && typeof body.title === 'string') ? body.title : '',
      error: (refusal && typeof refusal.error === 'string') ? refusal.error : '',
      applied: (refusal && refusal.applied) ? refusal.applied.slice() : [],
      conflicts: conflicts.map(function (one) {
        return { field: one.field, yours: one.yours, theirs: one.theirs };
      })
    });
  });

  return rows;
}

/**
 * The request "keep mine" makes for one conflicted field.
 *
 * ⚠️ THE MECHANIC FALLS OUT OF THE SERVER'S OWN DESIGN AND NEEDS NO
 * ENDPOINT OF ITS OWN. App\Services\EditBase applies a field when the
 * base the client sent equals what the row holds — so an edit re-sent with
 * `base` set to THEIRS is, by construction, an edit nobody has moved since,
 * and it applies. That is also why `theirs` travels back normalised: it is
 * in exactly the shape it has to be sent in.
 *
 * ⚠️ ONE FIELD, NEVER THE WHOLE BODY. The other fields of the same write
 * either applied already — `applied` names them — or are conflicts of their
 * own with their own row and their own choice. Re-sending them all would
 * quietly undo a "keep theirs" the reader had just made on the row above.
 *
 * ⚠️ AND THE VALUE IS THE ONE THAT WAS SENT, not the one that came back.
 * `yours` is the server's NORMALISATION of what was sent — a date flattened
 * to `Y-m-d`, a boolean spelled `1` — and is the right thing to compare and
 * the wrong thing to store. Where the stored body still holds the field,
 * that is what goes out again; `yours` is the fallback for a body this
 * product cannot read.
 *
 * ⚠️ AND IT CARRIES NO IDEMPOTENCY KEY OF THE ENTRY'S. That key names the
 * attempt the server has already answered — with the 409 in front of the
 * reader — and App\Http\Middleware\IdempotentWrite answers a repeat out of
 * the stored response. Re-sending under it would hand back the same refusal
 * for ever. This is a new act with a new base, and the page's own transport
 * stamps and signs it like any other write.
 *
 * @param row A row from trayRowsFor().
 * @param entry The buried entry itself, for its body and method.
 * @param field
 * @returns {url, method, body} or null when it cannot be made
 */
function resendFor(
  row: TrayRow,
  entry: OutboxEntry,
  field: string
): { url: string; method: string; body: string } | null {
  if (!row || !entry || !entry.url || !field) {
    return null;
  }

  let conflict: OutboxConflict | null = null;

  row.conflicts.forEach(function (one) {
    if (one.field === field) {
      conflict = one;
    }
  });

  if (!conflict) {
    return null;
  }

  // ⚠️ THE NARROWING IS THROWN AWAY BY THE CALLBACK ABOVE AND PUT BACK HERE.
  // `conflict` is assigned inside a `forEach`, which TypeScript cannot see
  // into, so after the `!conflict` floor the compiler still holds it at
  // `never`. The runtime guarantee is the floor itself: this line is reached
  // only when the loop assigned.
  const found: OutboxConflict = conflict;

  const body = fieldsIn(entry.body);
  const payload: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};

  payload[field] = (body && Object.prototype.hasOwnProperty.call(body, field))
    ? body[field]
    : found.yours;
  base[field] = found.theirs;
  payload.base = base;

  return {
    url: String(entry.url),
    method: String(entry.method || 'POST').toUpperCase(),
    body: JSON.stringify(payload)
  };
}

/**
 * An element as this file has to read one: with the two members `lib.dom`
 * says are always there and the old file tested for anyway.
 *
 * ⚠️ THE DETECTS ARE KEPT AND THE TYPE IS WHAT MOVED. `Element.getAttribute`,
 * `Element.setAttribute` and `Element.classList` are non-optional in
 * `lib.dom`, so `item && item.getAttribute` is a condition TypeScript calls
 * always-true — but the callers are vanilla modules and a Node harness, and one
 * of them hands this a plain object. Deleting a runtime guard because a type
 * declaration says it cannot fire is how a port breaks a caller it never read.
 */
interface MaybeElement {
  // Only the three that are actually DETECTED. `removeAttribute`, `parentNode`
  // and the rest are used through `Element` itself, past the detect.
  getAttribute?(name: string): string | null;
  setAttribute?(name: string, value: string): void;
  classList?: { add(name: string): void; remove(name: string): void };
}

/**
 * Say that this row's change has not left the machine.
 *
 * ⚠️ EVERY ELEMENT SHOWING THE TASK, not the one that was clicked. My tasks
 * draws a card and a row for the same task and a branch's sub-task row is a
 * third; one of them marked and two not is worse than none.
 *
 * @param item
 */
function markPending(item: Element | null): void {
  const id = item && (item as MaybeElement).getAttribute ? item.getAttribute('data-task-id') : '';

  if (!id) {
    if (item && (item as MaybeElement).classList) {
      item.classList.add(PENDING_CLASS);
    }

    return;
  }

  markPendingTask(id);
}

/**
 * The same, for a caller that holds an id rather than an element.
 *
 * ⚠️ AN EDIT'S SUBJECT IS A TASK AND NOT THE THING THAT WAS CLICKED, WHICH
 * IS WHY THIS EXISTS BESIDE markPending(). A tick starts at a checkbox
 * inside the row it is about, so web/completeToggle.ts has an element with the
 * id on it; the drawer has a panel that is not a drawing of any row and a
 * `current.id` that is. Passing the panel would have marked the panel — the
 * one element on screen the reader can already see the pending value in.
 *
 * ⚠️ AND WHAT AN EDIT'S MARKER MEANS IS NOT WHAT A CREATE'S MEANS, though
 * it is the same class. On a create the class rides on a node with no
 * `data-task-id` at all, which is what makes that node inert — and the node
 * itself is taken away when the write is refused or replaced when it lands.
 * On an edit the row is a real task the reader can go on using: the class
 * says only that one of the values it draws has not reached the server, and
 * it is taken off by clearPending() when the queue empties, with the redraw
 * that follows putting the server's own markup back.
 *
 * @param id
 */
function markPendingTask(id: string | number | null | undefined): void {
  if (id === null || id === undefined || id === '') {
    return;
  }

  Array.prototype.forEach.call(
    document.querySelectorAll('[data-task-id="' + String(id) + '"]'),
    function (twin: Element) { twin.classList.add(PENDING_CLASS); }
  );
}

function clearPending(): void {
  Array.prototype.forEach.call(
    document.querySelectorAll('.' + PENDING_CLASS),
    function (item: Element) { item.classList.remove(PENDING_CLASS); }
  );
}

/**
 * Mark a row or card the reader has just made that the server has not seen.
 *
 * ⚠️ IT KEEPS NO `data-task-id`, AND THAT IS THE SAFETY. Every behaviour in
 * this product addresses a task by that attribute — the drawer opens from
 * it, the drag engine moves it, the menus act on it, the section counts
 * count it — so a node without one is inert by construction rather than by
 * a list of things somebody remembered to disable. task-create.js's own
 * `draftRow()` has always relied on the same invariant.
 *
 * ⚠️ THE TOKEN IS WHAT MAKES IT RECONCILABLE. It is the `client_token` the
 * composer minted and put in the request body, so when the queue reports
 * that write refused, the node it produced can be found and taken away —
 * see dropProvisional().
 *
 * @param node
 * @param token
 */
function provisional(node: Element | null, token: string): void {
  if (!node || !(node as MaybeElement).setAttribute) {
    return;
  }

  node.removeAttribute('data-task-id');
  node.classList.add(PENDING_CLASS);

  if (token) {
    node.setAttribute(TOKEN_ATTR, String(token));
  }
}

/**
 * Take away a provisional node whose write the server refused.
 *
 * @param token
 * @returns how many were removed
 */
function dropProvisional(token: string): number {
  if (!token) {
    return 0;
  }

  const doomed = document.querySelectorAll('[' + TOKEN_ATTR + '="' + String(token) + '"]');

  Array.prototype.forEach.call(doomed, function (node: Element) {
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
  });

  return doomed.length;
}

// --- the pill ---

/**
 * The outbox, once `install()` has found one.
 *
 * ⚠️ A MODULE-SCOPE BINDING RATHER THAN A CLOSURE, BECAUSE THE IIFE IS GONE.
 * The old file read `window.SentientOutboxInstance` into a `var` and returned
 * from the IIFE when it was absent, which left everything below it — the pill,
 * the tray, the listener — inside a block that never ran. A module cannot
 * return at top level, so the guard moved into `install()` and this binding is
 * what the functions below share. The two calls on it are optional-chained for
 * that reason and for that reason only: nothing here is reachable until
 * `install()` has set it, because the tray is not built until then.
 */
let outbox: OutboxInstance | undefined;

let pill: HTMLElement | null = null;

/**
 * @returns the pill element
 */
function pillElement(): HTMLElement {
  if (pill) {
    return pill;
  }

  const made = document.createElement('div');

  pill = made;
  made.className = 'tasks-outbox-pill';
  made.setAttribute('role', 'status');

  // ⚠️ THE REFUSAL HAS TO BE ANSWERABLE, AND NOTHING ELSE HERE DOES.
  // `pending` and `parked` describe a queue that empties itself, so their
  // sentences go when the fact does. `dead` is a list the outbox keeps
  // until somebody says they have read it — without this the pill sits
  // there in red for the rest of the session, and the reader's only way
  // out is to reload the page they were told something went wrong on.
  //
  // ⚠️ AND WHAT IT OPENS IS THE TRAY, WHERE IT USED TO BE `clearDead()`.
  // A press that silently forgot the reader's work was the whole of what
  // this pill offered: it made the message go away and took the change
  // with it, without ever having said which change or what became of it.
  // The escape is still one press away — it is at the foot of the tray,
  // under the list of what it discards.
  function reviewIfRefused(): void {
    if (made.getAttribute('data-tone') === 'danger') {
      openTray();
    }
  }

  made.addEventListener('click', reviewIfRefused);
  // A role="button" that answers only a mouse is not a button.
  made.addEventListener('keydown', function (event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      reviewIfRefused();
    }
  });
  // ⚠️ `polite`, NOT `assertive`. This appears while somebody is typing
  // into a task; an assertive region interrupts a screen reader mid-word
  // to announce something that is not an error and needs no action.
  made.setAttribute('aria-live', 'polite');
  made.hidden = true;
  document.body.appendChild(made);

  return made;
}

/**
 * @param state
 */
function paint(state: OutboxState): void {
  const said = sentenceFor(state);
  const element = pillElement();

  if (!said) {
    element.hidden = true;
    element.textContent = '';

    return;
  }

  // ⚠️ `state.pending` IS TAKEN AS A NUMBER RATHER THAN DEFAULTED. The outbox
  // always announces one and the listener's own fallback object sets `0`, so
  // the cast is what the runtime guarantees; writing `?? 0` here would change
  // what a hand-dispatched detail with no `pending` draws, from the plural
  // half reading "undefined" to one reading "0", which is a behaviour this
  // move does not get to decide.
  const refused = (state.dead?.length || 0) + terminalCommands.length;
  element.textContent = say(said.text, refused || ((state.pending || 0) + commandPending));
  element.setAttribute('data-tone', said.tone);

  // ⚠️ A BUTTON ONLY WHEN THERE IS SOMETHING TO PRESS. Announcing a
  // dismiss affordance on the two states that clear themselves would send
  // a reader looking for a control that does nothing.
  if (said.tone === 'danger') {
    element.setAttribute('role', 'button');
    element.setAttribute('tabindex', '0');
    // ⚠️ THE WORD CHANGED WITH THE BEHAVIOUR. "Dismiss" on a control
    // that opens a list of choices is the wrong promise in the one
    // direction that matters: a reader who presses it expecting the
    // red thing to go away must not have their work thrown away by
    // a control they pressed to make a message disappear.
    element.title = t('outbox_review');
    element.setAttribute('aria-haspopup', 'dialog');
  } else {
    element.setAttribute('role', 'status');
    element.removeAttribute('tabindex');
    element.removeAttribute('title');
    element.removeAttribute('aria-haspopup');
  }

  element.hidden = false;
}

// --- the tray ---

let tray: HTMLElement | null = null;
let trayList: HTMLElement | null = null;
let trayDiscard: HTMLElement | null = null;

// What the outbox last said was buried, and the reader's answer to each
// field of it: marks[entryId][field] = {kind, note}.
//
// ⚠️ THE OUTBOX OWNS THE LIST AND THIS OWNS THE ANSWERS, and the split is
// deliberate. A refusal stops existing when it is resolved or discarded,
// which is `clearDead(id)` — an outbox fact. Whether the reader has already
// answered ONE FIELD of a refusal that still has two others outstanding is
// a fact about a panel that is open in front of them, and putting it in the
// queue would be persisting the state of a piece of furniture.
let buried: BuriedRecord[] = [];
let marks: Record<string, Record<string, Mark>> = {};
let terminalCommands: TerminalCommand[] = [];
let commandPending = 0;

// A resolution has left the page disagreeing with the server. Spent once,
// when there is nothing left to resolve — see finish().
let trayStale = false;

/**
 * One element, with attributes and text, in a single expression.
 *
 * ⚠️ `textContent`, NEVER `innerHTML`, AND THERE IS NO EXCEPTION HERE. Every
 * value this panel draws is prose somebody typed into a task — the title
 * they wrote, the title somebody else wrote over it — arriving from the
 * server as a plain string. There is exactly one safe way to put that on a
 * page.
 *
 * @param tag
 * @param className
 * @param text
 */
function node(tag: string, className: string, text?: string | null): HTMLElement {
  const made = document.createElement(tag);

  made.className = className;

  if (text !== undefined && text !== null) {
    made.textContent = String(text);
  }

  return made;
}

/**
 * The panel itself, built once and kept.
 *
 * ⚠️ `role="dialog"` AND `aria-modal` LEFT OFF, WHICH IS THE HONEST PAIR.
 * Nothing here traps focus or covers the page: the reader can go on working
 * while it is open, which is what they will want to do — a conflict about a
 * title is answered by looking at the task. Claiming `aria-modal="true"`
 * would tell a screen reader that everything outside this panel is inert,
 * which would be a lie, and the fix for that lie is a focus trap this does
 * not need.
 *
 * ⚠️ AND IT IS NOT INSIDE THE PILL'S LIVE REGION. The pill is
 * `aria-live="polite"`; a list of fields and buttons appended inside it
 * would be read out in full, every time a queue changed, over whatever the
 * reader was doing. Two siblings on <body>, and the pill's one line is all
 * that is ever announced.
 */
function trayElement(): HTMLElement {
  if (tray) {
    return tray;
  }

  const made = node('div', 'tasks-conflict-tray');

  tray = made;
  made.setAttribute('role', 'dialog');
  made.setAttribute('aria-label', t('conflict_tray_title'));
  // ⚠️ FOCUSABLE, NOT IN THE TAB ORDER. `-1` is what lets openTray() put
  // the reader inside the panel they just asked for — a dialog whose
  // content nobody's cursor was moved into is a dialog a screen-reader
  // user has to go looking for — while leaving Tab to walk the buttons
  // rather than the box around them.
  made.setAttribute('tabindex', '-1');
  made.hidden = true;

  const inner = node('div', 'tasks-conflict-tray__inner');
  const head = node('div', 'tasks-conflict-tray__head');

  head.appendChild(node('h2', 'tasks-conflict-tray__title', t('conflict_tray_title')));

  const close = node('button', 'tasks-conflict-tray__close', '×');

  close.setAttribute('type', 'button');
  close.setAttribute('data-choice', 'close');
  close.setAttribute('aria-label', t('conflict_tray_close'));
  head.appendChild(close);

  trayList = node('ul', 'tasks-conflict-tray__list');

  const foot = node('div', 'tasks-conflict-tray__foot');

  // ⚠️ THE ESCAPE, AND IT IS AT THE FOOT OF THE LIST RATHER THAN ON THE
  // PILL. Keeping it is not a courtesy: a reader who cannot make a red
  // message go away reloads the page, which on a bad network is how the
  // rest of the queue gets lost as well. What its position buys is that
  // nobody reaches it without the refusals having been drawn above it —
  // the dismissal is no longer silent, because the list IS the telling.
  const hint = node('p', 'tasks-conflict-tray__hint', t('conflict_discard_hint'));

  trayDiscard = node('button', 'tasks-conflict-tray__discard');
  trayDiscard.setAttribute('type', 'button');
  trayDiscard.setAttribute('data-choice', 'discard-all');

  foot.appendChild(hint);
  foot.appendChild(trayDiscard);

  inner.appendChild(head);
  inner.appendChild(trayList);
  inner.appendChild(foot);
  made.appendChild(inner);

  // ⚠️ ONE DELEGATED LISTENER FOR EVERY CONTROL IN HERE, because the list
  // is rebuilt from scratch on every change — a button bound at draw time
  // would be bound to a node that has already been thrown away by the
  // time the answer to the press it made comes back.
  made.addEventListener('click', pressed);
  made.addEventListener('keydown', function (event: KeyboardEvent) {
    if (event.key === 'Escape' || event.key === 'Esc') {
      event.preventDefault();
      closeTray();
    }
  });

  document.body.appendChild(made);

  return made;
}

/**
 * Show the panel and put the reader in it.
 */
function openTray(): void {
  // A panel with nothing in it is not a thing to show somebody. The only
  // control that leads here is a pill that is red because the list is not
  // empty, so this is a floor rather than a path.
  if (!buried.length && !terminalCommands.length) {
    return;
  }

  const element = trayElement();

  renderTray();
  element.hidden = false;
  element.focus();
}

/**
 * Hide it, leaving everything in it exactly as it was.
 *
 * ⚠️ CLOSING DISCARDS NOTHING. The pill is still there and still red, so
 * looking away costs the reader nothing and they can come back to it — and
 * a panel that threw work away when it was dismissed would be the failure
 * this whole file is arguing against, wearing a different control.
 */
function closeTray(): void {
  if (tray && !tray.hidden) {
    tray.hidden = true;

    // Back where the press came from, which is the only control that
    // leads here. A dialog that closes leaving focus on <body> puts a
    // keyboard reader back at the top of the document.
    if (pill && !pill.hidden && typeof pill.focus === 'function') {
      pill.focus();
    }
  }

  // ⚠️ AND HERE, NOT ONLY WHEN THE LIST EMPTIES. A reader may resolve one
  // refusal, leave three others for later and close the panel — the page
  // is then showing a value the server no longer holds, and the moment
  // they stop looking at the tray is the moment to put that right.
  finish();
}

/**
 * The buried record behind one row.
 *
 * @param id
 */
function recordFor(id: string): BuriedRecord | null {
  let found: BuriedRecord | null = null;

  buried.forEach(function (record) {
    if (record && record.entry && String(record.entry.id) === String(id)) {
      found = record;
    }
  });

  return found;
}

/**
 * The reader's answer to one field, if they have given one.
 *
 * @param id
 * @param field
 */
function markOf(id: string, field: string): Mark | null {
  return (marks[id] && marks[id][field]) ? marks[id][field] : null;
}

/**
 * Record an answer, or a state on the way to one.
 *
 * @param id
 * @param field
 * @param kind 'busy' | 'mine' | 'theirs' | 'error'
 * @param note
 */
function mark(id: string, field: string, kind: Mark['kind'], note?: string): void {
  if (!marks[id]) {
    marks[id] = {};
  }

  marks[id][field] = { kind: kind, note: note || '' };
}

/**
 * Is every field of this row answered?
 *
 * @param row
 */
function settled(row: TrayRow): boolean {
  return row.conflicts.every(function (one) {
    const made = markOf(row.id, one.field);

    return !!made && (made.kind === 'mine' || made.kind === 'theirs');
  });
}

/**
 * Draw the whole list from what the outbox holds and what the reader said.
 *
 * ⚠️ REBUILT RATHER THAN PATCHED. A refusal list changes for three
 * unrelated reasons — a drain buries another entry, the reader answers a
 * field, a re-send comes back — and a panel that tried to patch itself for
 * each would be three code paths agreeing about a DOM none of them owns
 * alone. It is at most a handful of rows.
 */
function renderTray(): void {
  if (!tray) {
    return;
  }

  // ⚠️ THE TWO ASSERTIONS ARE ONE RUNTIME FACT, AND THE GUARD ABOVE IS IT.
  // `trayElement()` assigns `tray`, `trayList` and `trayDiscard` in one
  // uninterrupted run, so a `tray` that exists is a `trayList` and a
  // `trayDiscard` that exist. Widening the guard to name all three would add
  // two conditions that can never fire.
  const list = trayList as HTMLElement;
  const discard = trayDiscard as HTMLElement;

  const rows = trayRowsFor(buried);
  // ⚠️ ASKED BEFORE THE REBUILD, BECAUSE THE ANSWER STOPS EXISTING
  // DURING IT. Every control in here is thrown away and made again, so a
  // reader working by keyboard has just had the button under their focus
  // deleted — and focus falls to <body>, which is the top of the
  // document. It is put back on the panel below, and ONLY where it was
  // in the panel to begin with: this redraws when a drain buries
  // something too, and pulling focus out of a task somebody is typing
  // into would be far worse than losing it.
  const wasInside = !!(document.activeElement && tray.contains(document.activeElement));

  // Answers to refusals that no longer exist are answers to nothing.
  Object.keys(marks).forEach(function (id) {
    if (!recordFor(id)) {
      delete marks[id];
    }
  });

  list.innerHTML = '';
  rows.forEach(function (row) {
    list.appendChild(drawRow(row));
  });
  terminalCommands.forEach(function (command) {
    list.appendChild(drawTerminalCommand(command));
  });

  discard.textContent = say(
    t('conflict_discard_all'),
    rows.length + terminalCommands.length
  );

  // Nothing left to answer: the panel closes itself rather than sitting
  // there empty, and whatever a resolution left stale is redrawn.
  if (!rows.length && !terminalCommands.length) {
    closeTray();

    return;
  }

  if (wasInside && document.activeElement && !tray.contains(document.activeElement)) {
    tray.focus();
  }
}

/**
 * A terminal result from the command API. It is deliberately not an outbox
 * row: the command endpoint has no per-field conflict protocol to resolve.
 */
function drawTerminalCommand(command: TerminalCommand): HTMLElement {
  const item = node('li', 'tasks-conflict-tray__entry');
  const result = command.terminalResult || {};
  const message = typeof result.message === 'string'
    ? result.message
    : (typeof result.code === 'string' ? result.code : t('conflict_refused'));

  item.setAttribute('data-command-entry', command.id);
  item.setAttribute('data-kind', 'command');
  item.appendChild(node('p', 'tasks-conflict-tray__what', command.type));
  item.appendChild(node('p', 'tasks-conflict-tray__why', t('conflict_refused')));
  item.appendChild(node('p', 'tasks-conflict-tray__said', message));

  const choices = node('div', 'tasks-conflict-tray__choices');
  const forget = node('button', 'tasks-conflict-tray__choice', t('conflict_forget'));
  forget.setAttribute('type', 'button');
  forget.setAttribute('data-choice', 'command-forget');
  choices.appendChild(forget);
  item.appendChild(choices);

  return item;
}

/**
 * Which task a refusal was about, in the words the reader would use.
 *
 * ⚠️ THE ID IS THE FALLBACK AND NOT THE ANSWER. "Task #9" identifies the
 * row to the server and to nobody else; the reader is being asked to choose
 * between two titles and has to know which task they belong to. The page is
 * almost always showing it — they edited it a moment ago — so its own words
 * are preferred, and the number is what is left when the row is not on
 * screen. It may be the title THEY typed rather than the server's, since
 * the edit was drawn optimistically, and that is still the task they mean.
 *
 * ⚠️ AND A CREATE HAS NEITHER. There is no row and no id: what names it is
 * the title out of the write's own body, which is the only name the task it
 * never made will ever have.
 *
 * @param row
 */
function nameFor(row: TrayRow): string {
  if (!row.taskId) {
    return row.title;
  }

  const holder = document.querySelector('[data-task-id="' + row.taskId + '"] [data-task-title]');
  const said = holder ? String(holder.textContent || '').trim() : '';

  return said || t('conflict_task', { id: row.taskId });
}

/**
 * One refused write.
 *
 * @param row
 */
function drawRow(row: TrayRow): HTMLElement {
  const item = node('li', 'tasks-conflict-tray__entry');
  const named = nameFor(row);

  item.setAttribute('data-entry', row.id);
  item.setAttribute('data-kind', row.kind);
  item.appendChild(node(
    'p',
    'tasks-conflict-tray__what',
    named ? row.act + ' · ' + named : row.act
  ));

  if (row.kind !== 'conflict') {
    drawOpaque(item, row);

    return item;
  }

  // ⚠️ SAID BEFORE THE CONFLICTS AND NOT AFTER THEM. A refusal that took
  // four of five fields with it and one that took only this one are very
  // different pieces of news, and the reader is about to make a decision
  // that depends on which it was.
  if (row.applied.length) {
    item.appendChild(node(
      'p',
      'tasks-conflict-tray__applied',
      say(
        t('conflict_applied'),
        row.applied.length
      )
    ));
  }

  row.conflicts.forEach(function (one) {
    item.appendChild(drawField(row, one));
  });

  return item;
}

/**
 * A refusal with no per-field verdict: given up on, or turned down flat.
 *
 * ⚠️ IT IS NOT DRESSED AS A CONFLICT, AND THAT IS THE POINT OF HAVING TWO
 * SHAPES. There is nothing to keep and nothing to overwrite: the server
 * either never answered — the queue tried twelve times and stopped — or
 * answered that it would not do this at all. Offering "keep mine" would be
 * offering to re-send a write that has already been refused, which is a
 * button that makes a promise nobody can honour.
 *
 * @param item
 * @param row
 */
function drawOpaque(item: HTMLElement, row: TrayRow): void {
  const why = row.kind === 'exhausted'
    ? t('conflict_exhausted')
    : t('conflict_refused');

  item.appendChild(node('p', 'tasks-conflict-tray__why', why));

  // The server's own sentence, where it sent one. It is the only thing on
  // this row that can say WHICH refusal this was.
  if (row.error) {
    item.appendChild(node('p', 'tasks-conflict-tray__said', row.error));
  }

  const choices = node('div', 'tasks-conflict-tray__choices');
  const forget = node('button', 'tasks-conflict-tray__choice', t('conflict_forget'));

  forget.setAttribute('type', 'button');
  forget.setAttribute('data-choice', 'forget');
  choices.appendChild(forget);
  item.appendChild(choices);
}

/**
 * One field somebody else moved: both values, and the two answers.
 *
 * @param row
 * @param conflict
 */
function drawField(row: TrayRow, conflict: OutboxConflict): HTMLElement {
  const made = markOf(row.id, conflict.field);
  const box = node('div', 'tasks-conflict-tray__field');

  box.setAttribute('data-field', conflict.field);
  box.appendChild(node('p', 'tasks-conflict-tray__field-name', fieldLabel(conflict.field)));
  box.appendChild(drawValue('yours', t('conflict_yours'), conflict.yours));
  box.appendChild(drawValue('theirs', t('conflict_theirs'), conflict.theirs));

  if (made && (made.kind === 'mine' || made.kind === 'theirs')) {
    box.appendChild(node(
      'p',
      'tasks-conflict-tray__settled',
      made.kind === 'mine'
        ? t('conflict_kept_mine')
        : t('conflict_kept_theirs')
    ));

    return box;
  }

  const choices = node('div', 'tasks-conflict-tray__choices');
  const mine = node('button', 'tasks-conflict-tray__choice', t('conflict_keep_mine')) as HTMLButtonElement;
  const theirs = node('button', 'tasks-conflict-tray__choice', t('conflict_keep_theirs')) as HTMLButtonElement;

  mine.setAttribute('type', 'button');
  mine.setAttribute('data-choice', 'mine');
  theirs.setAttribute('type', 'button');
  theirs.setAttribute('data-choice', 'theirs');

  // ⚠️ BOTH OF THEM WHILE ONE IS IN FLIGHT. "Keep theirs" while "keep
  // mine" is being sent is two answers to one question, and the one that
  // arrives second wins by accident.
  if (made && made.kind === 'busy') {
    mine.disabled = true;
    theirs.disabled = true;
  }

  choices.appendChild(mine);
  choices.appendChild(theirs);
  box.appendChild(choices);

  if (made && made.note) {
    box.appendChild(node('p', 'tasks-conflict-tray__note', made.note));
  }

  return box;
}

/**
 * One side of a conflict: whose value it is, and what it says.
 *
 * ⚠️ AN EMPTY FIELD IS SAID IN WORDS. `null` is a value here — "there is no
 * deadline" is a perfectly ordinary thing to have written — and drawn as
 * the empty string it would be an empty box the reader reads as a rendering
 * fault rather than as an answer.
 *
 * @param side
 * @param label
 * @param value
 */
function drawValue(side: string, label: string, value: string | null | undefined): HTMLElement {
  const box = node('div', 'tasks-conflict-tray__value');

  box.setAttribute('data-side', side);
  box.appendChild(node('span', 'tasks-conflict-tray__value-label', label));

  const said = node(
    'span',
    'tasks-conflict-tray__value-text',
    (value === null || value === undefined || value === '')
      ? t('conflict_empty')
      : value
  );

  if (value === null || value === undefined || value === '') {
    said.setAttribute('data-empty', '1');
  }

  box.appendChild(said);

  return box;
}

/**
 * Every press inside the panel.
 *
 * @param event
 */
function pressed(event: Event): void {
  // ⚠️ THE `closest` DETECT IS KEPT AND THE TYPE IS WHAT MOVED. `lib.dom`
  // declares `Element.closest` non-optional, so `event.target && event.target
  // .closest` is a condition TypeScript calls always-true — but the press may
  // arrive on a text node, and this file has always been evaluated against
  // hand-made documents that implement a subset.
  const target = event.target as ({ closest?(selector: string): Element | null } | null);
  const button = (target && target.closest)
    ? target.closest('[data-choice]') as HTMLButtonElement | null
    : null;

  if (!button || button.disabled) {
    return;
  }

  const choice = button.getAttribute('data-choice');

  if (choice === 'close') {
    closeTray();

    return;
  }

  if (choice === 'discard-all') {
    // ⚠️ THE WHOLE LIST, AND NOTHING IS SENT. This is the escape, and
    // it is honest about being one: every refusal above it goes, none
    // of them was saved, and the reader has had all of them on screen.
    marks = {};
    outbox?.clearDead();
    void host?.PijuCommandQueue?.discardAll?.();

    return;
  }

  const item = button.closest('[data-entry]');
  const id = item ? item.getAttribute('data-entry') : '';
  const commandItem = button.closest('[data-command-entry]');
  const commandId = commandItem ? commandItem.getAttribute('data-command-entry') : '';
  if (choice === 'command-forget' && commandId) {
    void host?.PijuCommandQueue?.discard?.(commandId);

    return;
  }
  const record = id ? recordFor(id) : null;

  if (!record) {
    return;
  }

  if (choice === 'forget') {
    outbox?.clearDead(id);

    return;
  }

  const box = button.closest('[data-field]');
  const field = box ? box.getAttribute('data-field') : '';
  const row = rowFor(id);

  if (!field || !row) {
    return;
  }

  if (choice === 'theirs') {
    keepTheirs(row, field);

    return;
  }

  if (choice === 'mine') {
    keepMine(row, record, field);
  }
}

/**
 * The drawn row for one buried entry.
 *
 * @param id
 */
function rowFor(id: string | null): TrayRow | null {
  let found: TrayRow | null = null;

  trayRowsFor(buried).forEach(function (row) {
    if (row.id === String(id)) {
      found = row;
    }
  });

  return found;
}

/**
 * Take the server's value, and send nothing at all.
 *
 * ⚠️ THERE IS NOTHING TO SEND, AND THAT IS THE WHOLE OF IT. The value the
 * reader is choosing is the one the row already holds — the server is
 * already right — so the only work is to stop claiming otherwise: the
 * answer is recorded, and when the last field of the write is answered the
 * refusal itself goes. The page is what is left disagreeing, and finish()
 * is where that is put right.
 *
 * @param row
 * @param field
 */
function keepTheirs(row: TrayRow, field: string): void {
  mark(row.id, field, 'theirs');
  trayStale = true;
  retire(row);
}

/**
 * Send the reader's value again, against what the server now holds.
 *
 * @param row
 * @param record
 * @param field
 */
function keepMine(row: TrayRow, record: BuriedRecord, field: string): void {
  const send = host ? host.fetch : undefined;
  const request = typeof send === 'function' ? resendFor(row, record.entry, field) : null;

  if (!request) {
    mark(row.id, field, 'error', t('conflict_send_failed'));
    renderTray();

    return;
  }

  mark(row.id, field, 'busy', t('conflict_sending'));
  renderTray();

  // ⚠️ THE PAGE'S OWN `fetch`, NOT A REPLAY THROUGH THE OUTBOX. This is
  // an edit the reader is making now, with a network they can see is
  // there — csrf-setup.js signs it on the way out and the interceptor
  // holds it if the network dies mid-press, exactly as it would any other
  // write in this product. Going through the queue would put it behind
  // whatever else is in there and answer the reader with `{queued: true}`
  // for a decision they are standing in front of.
  //
  // ⚠️ AND IT IS `host.fetch`, NOT THE BARE `fetch`. The old file read
  // `window.fetch` on both lines — the detect and the call — and the Node
  // harnesses that drive this install theirs on a hand-made window rather
  // than on the global, so a bare call would find the real one.
  (send as typeof fetch)(request.url, {
    method: request.method,
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: request.body
  }).then(function (response) {
    const status = response ? response.status : 0;

    // ⚠️ THE BODY IS READ ONLY WHERE IT SAYS SOMETHING, which is the
    // rule offline-outbox.js's drain follows for the same reason. A
    // success has nothing to add to the field disappearing from the
    // list, and a `text()` nobody needed is a body nobody had to have.
    if (status >= 200 && status < 300) {
      landed(row, field, status, null);

      return undefined;
    }

    return readAnswer(response).then(function (answer) {
      landed(row, field, status, answer);
    });
  }, function () {
    mark(row.id, field, 'error', t('conflict_send_failed'));
    renderTray();
  });
}

/**
 * A re-send's answer, as far as it can be read.
 *
 * ⚠️ THROUGH offline-outbox.js's OWN PROJECTION, so that a conflict read
 * here and a conflict read out of a buried entry are the same shape, capped
 * the same way, refusing the same malformed values. A second parser would
 * be a second set of rules about what a server may say, and the two would
 * disagree the first time either changed.
 *
 * @param response
 */
function readAnswer(response: Response): Promise<OutboxRefusal | null> {
  const outboxApi = host ? host.SentientOutbox : undefined;

  if (!response || typeof response.text !== 'function' || !outboxApi || !outboxApi.refusalOf) {
    return Promise.resolve(null);
  }

  // ⚠️ COPIED OUT BECAUSE THE NARROWING DOES NOT SURVIVE THE CALLBACK. The
  // floor above proved `refusalOf` is there; TypeScript forgets that inside the
  // `then`, since anything could have written to the object in between. Reading
  // it once is also what the old line did.
  const refusalOf = outboxApi.refusalOf;

  return Promise.resolve(response.text()).then(function (text) {
    return refusalOf(text);
  }, function () {
    return null;
  });
}

/**
 * What a re-send's answer means for the field it was about.
 *
 * ⚠️ A SECOND CONFLICT IS NOT A FAILURE, IT IS AN ANSWER. Somebody moved
 * the field again between the refusal and the press — which on a task two
 * people are working through is not rare — and the two values in front of
 * the reader are now the wrong pair. The row is redrawn with the pair the
 * server has just sent, and the choice is theirs to make again.
 *
 * ⚠️ AND A 202 COUNTS AS DONE, WHICH IS A CONTRACT WORTH KNOWING ABOUT
 * BEFORE IT MATTERS. Nothing this tray re-sends is on the outbox's
 * allowlist today, so a press with no network simply fails and the refusal
 * stays. The day the per-field edit endpoint is allowlisted, a press with
 * no network will instead be HELD — `{queued: true}`, 202 — and this will
 * read it as a success and retire the refusal. That is the right answer and
 * not an oversight: the write is safe on the device, the pill says so, and
 * if it conflicts again when it finally goes out it comes back here as a
 * fresh refusal carrying the values of that moment rather than of this one.
 *
 * @param row
 * @param field
 * @param status
 * @param answer
 */
function landed(row: TrayRow, field: string, status: number, answer: OutboxRefusal | null): void {
  if (status >= 200 && status < 300) {
    mark(row.id, field, 'mine');
    trayStale = true;
    retire(row);

    return;
  }

  let again: OutboxConflict | null = null;

  (answer && answer.conflicts ? answer.conflicts : []).forEach(function (one) {
    if (one.field === field) {
      again = one;
    }
  });

  if (again) {
    // The values the row draws come from the buried record, so the
    // record is where the fresher pair has to go.
    //
    // ⚠️ THE NARROWING IS THROWN AWAY BY THE CALLBACK ABOVE, exactly as it is
    // in resendFor(). The runtime guarantee is the `if` itself.
    replaceConflict(row.id, again as OutboxConflict);
    mark(row.id, field, 'error', t('conflict_moved_again'));
    renderTray();

    return;
  }

  mark(
    row.id,
    field,
    'error',
    (answer && answer.error) || t('conflict_send_failed')
  );
  renderTray();
}

/**
 * Put a fresher pair of values on a buried record's conflict.
 *
 * ⚠️ THIS WRITES INTO A RECORD THE OUTBOX OWNS, DELIBERATELY. `dead` is
 * announced as a shallow copy — the records themselves are shared — so
 * editing the conflict here is what makes the newer pair survive the next
 * announcement, and it is the only way to keep ONE set of values. The
 * alternative, a second copy held beside the marks, is two answers to
 * "what does the server hold" that would disagree the first time a redraw
 * came from the other side. Nothing in the outbox ever reads a refusal.
 *
 * @param id
 * @param conflict
 */
function replaceConflict(id: string, conflict: OutboxConflict): void {
  const record = recordFor(id);
  const list = (record && record.refusal && record.refusal.conflicts) ? record.refusal.conflicts : [];

  list.forEach(function (one, at) {
    if (one.field === conflict.field) {
      list[at] = { field: conflict.field, yours: conflict.yours, theirs: conflict.theirs };
    }
  });
}

/**
 * Drop a refusal once every field of it has been answered.
 *
 * @param row
 */
function retire(row: TrayRow): void {
  if (settled(row)) {
    // ⚠️ THE OUTBOX ANNOUNCES THE CHANGE AND THE PANEL REDRAWS FROM
    // THAT, rather than this removing the row itself. One list, one
    // source, and the pill's count and the tray's cannot drift apart.
    outbox?.clearDead(row.id);

    return;
  }

  renderTray();
}

/**
 * The view, once there is nothing left to answer.
 *
 * ⚠️ ONCE, AT THE END, AND NEVER PER PRESS. A redraw throws away and
 * rebuilds the whole view; doing it after each of five answers would pull
 * the page about under a reader who is still working through a list. And
 * `redraw`, never the ladder's `redrawOrReload` floor — reloading the
 * document out from under somebody who has just resolved three conflicts is
 * the one way to lose the other two.
 */
function finish(): void {
  if (!trayStale) {
    return;
  }

  trayStale = false;

  const refresher = host ? host.TasksViewRefresh : undefined;

  if (refresher && typeof refresher.redraw === 'function') {
    refresher.redraw();
  }
}

/**
 * Everything after the old IIFE's first `return`.
 *
 * ⚠️ IT IS A FUNCTION BECAUSE A MODULE CANNOT `return` AT TOP LEVEL, and the
 * two guards it opens with are the two the IIFE had, in the order it had them.
 * What has moved out of here is the publication: the five marker helpers the
 * old file hung on `window.TasksOffline` between these guards are in the one
 * statement above, so they exist on a document with no `addEventListener`
 * where the old block was skipped wholesale. Nothing reads them there.
 */
function install(win: OfflineHost): void {
  // ⚠️ THE DETECT IS KEPT AND THE TYPE IS WHAT MOVED. `lib.dom` declares
  // `Document.addEventListener` non-optional, so this reads to TypeScript as a
  // condition that cannot be false — but the file has always been evaluated
  // against hand-made documents in `tests/js`, and one of them is exactly the
  // "no listeners at all" case this line is the floor for.
  if (!(document as { addEventListener?: unknown }).addEventListener) {
    return;
  }

  const found = win.SentientOutboxInstance;

  // ⚠️ NO OUTBOX IS NOT AN ERROR. offline-outbox.js returns null where it
  // cannot run — a page without the transport interceptor, a browser refusing
  // to persist — and every write on this page then fails exactly as it did
  // before any of this existed. The marker helpers above are still published,
  // because web/completeToggle.ts only ever calls them behind a `queued` flag it
  // can only receive from an outbox that IS running.
  if (!found) {
    return;
  }

  outbox = found;

  outbox.allow(RULES);

  win.TasksConflicts = {
    open: openTray,
    close: closeTray
  };

  // ⚠️ ONE LISTENER, AND IT HAS TO BE. The clear below and the redraw after it
  // both ask "were there markers", and two listeners answer that question in
  // registration order — the first clears them, the second finds none and
  // never redraws. The bug is invisible: the page simply stays stale.
  document.addEventListener('sentient:outbox-changed', function (event: Event) {
    const state: OutboxState = (event as CustomEvent<OutboxState>).detail || { pending: 0, parked: false, dead: [] };
    const wasWaiting = !!document.querySelector('.' + PENDING_CLASS);

    // ⚠️ THE LIST IS TAKEN WHETHER OR NOT THE PANEL IS OPEN, and the panel
    // is redrawn only if it has been built. What the reader presses is the
    // pill, whose press opens a panel that has to know what to draw at that
    // instant; a tray that only started listening once it existed would
    // open on the queue as it was the last time somebody looked.
    // ⚠️ A DESCRIPTION FORK REFUSED 409 IS NOT THE TRAY'S (collab P8 review S4, the desktop's `queue.ts`
    // G-1): the server kept its words as a comment, so "Keep mine" would write them twice. Said, and dropped.
    const forks = (state.dead || []).filter((record) => record && record.entry && Number(record.status) === 409
      && /\/items\/\d+\/update$/.test(record.entry.url) && fieldsIn(record.entry.body)?.fork === true);

    forks.forEach((record) => outbox!.clearDead(record.entry.id));

    if (forks.length) showFlash(t('description_kept_as_comment'), 'warning');

    buried = (state.dead || []).filter((record) => !forks.includes(record));
    paint({ ...state, dead: buried });

    if (tray) {
      renderTray();
    }

    // ⚠️ A REFUSED CREATE TAKES ITS ROW WITH IT, WHATEVER ELSE IS PENDING.
    // The pill says a change was dropped; leaving the row it drew on screen
    // would leave the reader looking at the task it says was lost.
    tokensIn(state.dead).forEach(dropProvisional);

    if (state.pending || state.parked) {
      return;
    }

    // ⚠️ THE QUEUE EMPTIED, SO THE MARKERS ARE LIES. Cleared here rather
    // than per-entry on purpose: an entry knows the URL it was, not the rows
    // on screen drawn from it, and the queue reaching zero is the one moment
    // when EVERY marker is stale at once.
    clearPending();

    if (!wasWaiting) {
      return;
    }

    // ⚠️ AND THE VIEW IS STALE BY CONSTRUCTION. What just landed is the
    // reader's own work, made minutes ago against a page the server has not
    // redrawn since — and a REPEATING task ticked offline now has a
    // successor that is on nobody's screen, which is markup only the server
    // can draw. Asked for once, at zero, rather than per entry: five ticks
    // would otherwise redraw the board five times, each render throwing away
    // the markers the entries behind it still need.
    //
    // ⚠️ `redraw`, NOT `redrawOrReload`. The ladder's floor is
    // `location.reload()`, and this fires the moment a flaky network comes
    // back — reloading the page out from under somebody the instant their
    // queue drains is a worse failure than a view that stays stale until
    // they touch it. redraw() is absent on pages that load no refresher
    // (tasks/plan.blade.php draws composers and deliberately loads none),
    // which is the same page a reload would have been wrong on.
    const refresher = win.TasksViewRefresh;

    if (refresher && typeof refresher.redraw === 'function') {
      refresher.redraw();

      return;
    }

    // ⚠️ NO REFRESHER, SO THE PROVISIONAL ROWS HAVE TO GO BY HAND. The
    // redraw above is what normally replaces them with the server's own
    // markup; without it they would sit there forever as rows that look
    // like tasks and answer to nothing.
    Array.prototype.forEach.call(
      document.querySelectorAll('[' + TOKEN_ATTR + ']'),
      function (node: Element) { if (node.parentNode) { node.parentNode.removeChild(node); } }
    );
  });

  document.addEventListener('piju:command-queue-changed', function (event: Event) {
    const state: CommandQueueState = (event as CustomEvent<CommandQueueState>).detail || { pending: 0, dead: [] };
    commandPending = state.pending;
    // A description fork the server kept as a comment: said, and dropped (S4 above).
    const forks = state.dead.filter((one) => one.type === 'task.update' && one.args?.fork === true && Number(one.terminalResult?.http_status) === 409);

    forks.forEach((one) => void win.PijuCommandQueue?.discard?.(one.id));

    if (forks.length) showFlash(t('description_kept_as_comment'), 'warning');

    terminalCommands = state.dead.filter((one) => !forks.includes(one));
    paint({ pending: 0, parked: false, dead: buried });

    if (tray) {
      renderTray();
    }
  });
}

/**
 * `window.TasksOffline` — published HERE, at MODULE SCOPE, the instant this
 * file evaluates, and from ONE statement.
 *
 * ⚠️ ONE PUBLISHER, ONE OBJECT, THE FIVE MARKER HELPERS INCLUDED. The IIFE
 * this replaces built the pure half at its line 547 and hung `markPending`,
 * `markPendingTask`, `clearPending`, `provisional` and `dropProvisional` on
 * the result at its lines 683-687, with a `return` between them — so a
 * document with no `document.addEventListener` got an eleven-member object and
 * every other document got sixteen. Written as a single literal there is one
 * place to look for what the global holds.
 *
 * ⚠️ NOT AN EFFECT, AND NOT A HOOK. `resources/js/app/task-drawer.js:8604-8605`
 * used to read `window.TasksOffline.markPendingTask` when a queued field save
 * came back, until round 5 deleted the file (2026-09-18); `web/seams.ts`'s
 * `markTaskPending()` (`:1262`) calls the same method from the React side
 * now. `web/completeToggle.ts:875-876` reads `window.TasksOffline
 * .markPending` on a queued tick. All are or were use-time reads and none
 * import this module, so the global has to be there the moment this file
 * runs.
 *
 * ⚠️ AND `window.TasksConflicts` IS NOT HERE, because it never was. It is
 * published inside `install()` past the outbox guard, exactly where the old
 * file wrote it — a page with no queue has no panel to open. Nothing in this
 * tree reads it; it is kept because a port translates.
 */
const published: TasksOfflineApi = {
  RULES: RULES,
  PENDING_CLASS: PENDING_CLASS,
  OPT_IN: OPT_IN,
  TOKEN_ATTR: TOKEN_ATTR,
  sentenceFor: sentenceFor,
  say: say,
  tokensIn: tokensIn,
  taskIdOf: taskIdOf,
  fieldLabel: fieldLabel,
  trayRowsFor: trayRowsFor,
  resendFor: resendFor,
  markPending: markPending,
  markPendingTask: markPendingTask,
  clearPending: clearPending,
  provisional: provisional,
  dropProvisional: dropProvisional
};

if (host) {
  host.TasksOffline = published;

  install(host);
}
