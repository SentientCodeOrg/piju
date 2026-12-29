/**
 * A box that saves itself: the timing, the single-flight rule and the transport.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE THE RULES ARE THE HARD PART, not the fetch. Three
 * of them are things every "saves as you type" surface gets wrong once:
 *
 *   - **`keepalive` is a BYTE budget.** The flag lets a request outlive the
 *     document that started it, which is the only way a save fired by clicking
 *     the next thing in a list survives the navigation — but the spec caps the
 *     body at 64KB of BYTES, and a request over the cap is REJECTED rather than
 *     downgraded. Measuring `body.length` instead counts UTF-16 code units, so
 *     a note of accented prose passes a character check and fails the byte one;
 *     with no fallback that save never lands, and since the difference is still
 *     outstanding every later pause fails the same way. Forever.
 *   - **A failed request is not always JSON.** A proxy restarting mid-deploy
 *     answers with an HTML error page, and `response.json()` then rejects with
 *     the browser's own parser message — `Unexpected token '<'` — which is what
 *     the reader is shown in place of "could not save".
 *   - **The pause that never arrives.** Closing the tab, following a link or
 *     pressing a button on the same page all end the document before a debounce
 *     fires. An edit made WHILE a save was in flight is the case that gets
 *     lost: the timer has already been cleared, so a flush that asks "is a
 *     timer pending" answers no and sends nothing.
 *
 * ⚠️ TWO CALLERS TODAY, one of each kind, and that is deliberate rather than
 * premature. `web/screens/App/Notes.tsx` wires the notes pane through
 * `web/seams.ts`'s `liveSave()`, and `resources/js/web/notePostIt/index.ts`
 * wires a post-it by importing `wire` outright.
 *
 * ⚠️ THE THIRD CALLER THIS PARAGRAPH WAS WAITING FOR ARRIVED FROM THE OTHER
 * DIRECTION. It used to say the drawer's description saved on `change` alone
 * through `saveField()`, welded to that panel's per-field re-rendering
 * (`syncViews`, `reflectInList`, `reload`) and unable to move here without
 * moving all of it. `resources/js/app/task-drawer.js` is deleted (round 5,
 * 2026-09-18) and the React panel commits its description through
 * `TaskSurface.tsx`'s `onDescriptionCommit` instead — which does not go
 * through this module either, so the count above stands at two. The three
 * rules are still here for whoever is third.
 *
 * ⚠️ IT KNOWS NOTHING ABOUT NOTES. What is being saved is `reading()`, what the
 * wire wants is `shape()`, and what to do with the answer is `onSaved()` — so
 * the next caller hands over three functions and no markup.
 *
 * ⚠️ IT KNOWS NOTHING ABOUT TRANSLATION EITHER, AND THAT IS NOT AN OVERSIGHT.
 * Every sentence it reports is asked for through the caller's own `words()`;
 * there is no `PijuT` read in this file and there never was one. A caller that
 * hands over no translator gets the KEY on screen, which is the arrangement
 * `web/t.ts`'s docblock describes — `save_failed` in a state line is a bug
 * report, and a plausible English sentence in an Italian browser is a bug
 * nobody reports.
 *
 * ⚠️ THE GLOBAL STAYS, PUBLISHED FROM MODULE SCOPE, BECAUSE ONE OTHER MODULE
 * STILL READS IT. `resources/js/web/noteMenu.ts` borrows `readAnswer` for its
 * own fetch — TypeScript since its own port, but through a `declare global` of
 * its own rather than an import, so it agrees with this file only as TEXT,
 * checked by `web/__tests__/liveSave.test.ts` and by nothing else.
 *
 * ⚠️ THE SECOND READER HAS GONE AND IT WAS THE ONE THAT NEEDED `wire`.
 * `resources/js/app/note-postit.js` guarded its whole foot on
 * `window.TasksLiveSave`, wired every post-it with it and borrowed
 * `readAnswer` for its card fetch; `web/notePostIt/index.ts` imports both
 * names instead, so `wire` lost its only witness on this door. That is asked
 * in the import's own shape rather than dropped from the scan.
 *
 * ⚠️ AND IT IS LOADED BY A BLADE LAYOUT ENTRY, NOT BY REACT.
 * `resources/js/pages/app-layouts-admin-3.js` imports this module on every
 * document in the product — which is why `seams.ts`'s `liveSave()` is not async
 * and why nothing in the React tree imports this file by name.
 */

/**
 * How long a pause has to last before what is on screen is written.
 *
 * ⚠️ A WRITE, NOT A LOOKUP, which is why it is far longer than a picker's
 * debounce: a request per word typed is a request per word typed. The box
 * also commits on blur, so this decides how much is at risk while somebody
 * KEEPS typing — not whether their work is saved when they stop.
 */
export const WAIT = 1200;

/**
 * The body size above which `keepalive` is not asked for, in BYTES.
 *
 * ⚠️ UNDER THE SPEC'S 64KB, not equal to it: the quota is shared across
 * every keepalive request in flight from this document, so a body that
 * exactly fills it fails whenever anything else is also in the air.
 */
export const KEEPALIVE_CEILING = 60000;

/** How long "Saved" stands before it stops being a claim about now. */
export const VERDICT_WAIT = 2500;

/**
 * An object shape, as far as anything here ever looks at one.
 *
 * ⚠️ A TYPE GUARD RATHER THAN `answer && answer.success`, and it answers the
 * same for every value JSON can produce. A string, a number or `true` all have
 * no `success` property, so the loose read was falsy for exactly the values
 * this refuses — the difference is that TypeScript can see why.
 */
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * How many bytes a string takes on the wire.
 *
 * ⚠️ NOT `.length`, WHICH IS UTF-16 CODE UNITS. "però" is four of those and
 * five bytes; a page of Italian is a few percent over its own character
 * count, and a CJK note is three times it.
 *
 * ⚠️ AND THE DETECT STAYS, THOUGH `lib.dom` SAYS IT CANNOT FAIL. `TextEncoder`
 * is declared as a constructor on every browser TypeScript knows about, so the
 * type system calls this branch dead — the runtime guarantee is weaker than the
 * type, which is the whole reason a feature detect was written here. It is read
 * through a shape that admits the absence rather than deleted.
 *
 * @param text
 * @returns Bytes, or Infinity where they cannot be counted — which
 *          reads as "too big for keepalive", the safe answer.
 */
export function byteLength(text: string): number {
  const host: { TextEncoder?: typeof TextEncoder } = window;

  if (typeof host.TextEncoder !== 'function') {
    return Infinity;
  }

  return new host.TextEncoder().encode(text).length;
}

/**
 * What has moved since the server last confirmed a value.
 *
 * ⚠️ ONLY WHAT MOVED. A surface that posts every field on every save makes
 * two people editing one thing undo each other's untouched fields — writing
 * a sentence would restate the title and the filing as well.
 *
 * ⚠️ ONE-SIDED, and deliberately: a key absent from `now` is a control the
 * page does not draw, not a value being cleared.
 *
 * @param kept What the server is known to hold.
 * @param now What the controls say.
 * @returns The differing keys, with their new values.
 */
export function changed(
  kept: Record<string, unknown>,
  now: Record<string, unknown>
): Record<string, unknown> {
  const moved: Record<string, unknown> = {};

  Object.keys(now).forEach(function (key) {
    if (String(now[key]) !== String(kept[key])) {
      moved[key] = now[key];
    }
  });

  return moved;
}

/**
 * Anything `readAnswer()` can be handed.
 *
 * ⚠️ WIDER THAN `Response`, ON PURPOSE AND BY ONE MEMBER. All three callers
 * pass a real `Response` — `post()` below, `web/notePostIt/index.ts:1689` (an
 * importer since the post-it port, not a reader of the global) and
 * `web/noteMenu.ts:476` — and naming the one method this reads is what lets a
 * test ask "what does an unreadable body do" without manufacturing a whole
 * Response.
 * A `Response` satisfies it, so nothing at any call site changes.
 */
interface Answerable {
  json(): Promise<unknown>;
}

/**
 * Read one answer, and refuse anything that is not a success envelope.
 *
 * ⚠️ THE PARSER'S MESSAGE NEVER REACHES THE READER. A 502 from the proxy is
 * an HTML page, and letting `response.json()` reject would put
 * `Unexpected token '<'` in the line where the save is meant to report
 * itself. An unreadable body is `null` here, which becomes an empty reason,
 * which is the caller's own translated fallback.
 *
 * ⚠️ AND `ok` IS NOT THE TEST, the envelope is. This application answers a
 * refusal with `{success: false, error}` and a 403 or 422 status, so a body
 * that parsed still has to SAY it worked.
 *
 * @param response
 */
export function readAnswer(response: Answerable): Promise<Record<string, unknown>> {
  return response.json()
    .catch(function (): null {
      // Not JSON at all: a gateway's error page, or an empty body.
      return null;
    })
    .then(function (answer: unknown): Record<string, unknown> {
      if (record(answer) && answer.success) {
        return answer;
      }

      throw new Error(
        record(answer) && typeof answer.error === 'string' ? answer.error : ''
      );
    });
}

/**
 * Post one body, asking for `keepalive` only where it can be honoured.
 *
 * ⚠️ THE RETRY IS ON THE `fetch` REJECTION AND NOTHING ELSE. A refusal the
 * server actually sent arrives as a RESOLVED response and is read by
 * readAnswer(), so the only way into the second argument here is a
 * transport failure — the keepalive quota among them. Retrying a refusal
 * would double every rejected write.
 *
 * @param url
 * @param body Already serialised.
 * @param keepalive
 */
function post(url: string, body: string, keepalive: boolean): Promise<Record<string, unknown>> {
  return fetch(url, {
    method: 'POST',
    keepalive: keepalive,
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: body
  }).then(function (response: Response): Promise<Record<string, unknown>> {
    // ⚠️ A 404 IS THE ROW GONE, not a refusal to read: `wire()` stops on it
    // where the caller named a `gone` word.
    if (response.status === 404) {
      throw new Gone();
    }

    return readAnswer(response);
  }, function (error: unknown): Promise<Record<string, unknown>> {
    // ⚠️ THE QUOTA IS THE ONE WE EXPECT and cannot test for: a body
    // over it rejects with a TypeError indistinguishable from a dropped
    // connection. So the flag is dropped and the save tried once more —
    // which is right for both, because a plain fetch has no quota and a
    // dropped connection deserves the second attempt anyway.
    if (keepalive) {
      return post(url, body, false);
    }

    throw error;
  });
}

/**
 * Why a save failed, in the words the thrower used.
 *
 * ⚠️ `instanceof Error` WHERE THE LOOSE VERSION READ `error.message`. Every
 * rejection that reaches it is an `Error`: `readAnswer()` throws one, and
 * `fetch` rejects with a `TypeError`. A thrown string or a plain object with a
 * `message` would have been shown before and is an empty reason now — which
 * lands on the caller's own `save_failed`, the same place an unreadable body
 * lands.
 */
/** The thing being saved no longer exists — the server answered 404. */
class Gone extends Error {}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : '';
}

/** What `wire()` is handed. */
export interface LiveSaveOptions {
  /**
   * Where a save is posted.
   *
   * ⚠️ A FUNCTION WHERE IT CAN MOVE, and it moves exactly once: a composer's
   * first save CREATES and every save after it UPDATES, so the surface only
   * learns its own address by being written. Asked for on every save rather
   * than captured, which is the difference between the second save going to
   * the right endpoint and creating a second row.
   */
  url: string | (() => string);
  /** The controls' current values. */
  reading(): Record<string, unknown>;
  /**
   * The wire's spelling of a moved map — for a control whose empty answer is
   * not an empty string. Identity when absent.
   */
  shape?(moved: Record<string, unknown>): Record<string, unknown>;
  /**
   * Extra payload keys that are NOT a field difference — an instruction rather
   * than a value, like "make this folder". Asked for on every save and, when it
   * answers, enough on its own to make one worth sending.
   */
  intent?(): Record<string, unknown> | null;
  /**
   * Extra payload keys for a save that is ALREADY going out, and never a reason
   * to start one.
   *
   * ⚠️ THE DIFFERENCE FROM `intent` IS WHETHER AN UNTOUCHED SURFACE WRITES
   * ITSELF. An idempotency key belongs here: it has to reach the create, but a
   * key that also JUSTIFIED a save would make every abandoned composer write an
   * empty row on its way out — the unload flush asks `intent()` too.
   */
  rider?(): Record<string, unknown> | null;
  /** What the page does with an answer: (answer, sent). */
  onSaved?(answer: Record<string, unknown>, sent: Record<string, unknown>): void;
  /** Report progress: (message, isBad). An empty message means "say nothing". */
  say?(message: string, bad: boolean): void;
  /**
   * Translator.
   *
   * ⚠️ ONE ARGUMENT, AND A MISS COMES BACK AS THE KEY. It used to take
   * `(key, fallback)` and default to returning the fallback, so every caller
   * wrote a shim whose whole job was to throw the fallback away — and a caller
   * that forgot got plausible English in every locale, which is the bug this
   * project's translation layer exists to make impossible. `save_failed` on
   * screen is a bug report.
   */
  words?(key: string): string;
  /** Override the pause. */
  wait?: number;
  /**
   * Keys whose last confirmed value rides along as `base: {key: kept[key]}`
   * whenever that key moved — what the server compares to see a stale write
   * (`TaskNoteService::save`). A resend carries the same base.
   */
  baseOf?: string[];
  /**
   * The word said, through `words()`, when the save answers 404. Given, a 404
   * stops every later save — the text stays in the box and `kept` is left
   * alone; absent, a 404 is an ordinary failure retried on the next pause.
   */
  gone?: string;
  /**
   * Carry one payload instead of posting it to `url` — the desktop's queued
   * `note.update`. Resolves with the answer, rejects as a refusal. Absent, the
   * save is `post()`, exactly as before.
   */
  send?(payload: Record<string, unknown>): Promise<Record<string, unknown>>;
}

/** What `wire()` answers with. */
export interface LiveSave {
  /** Somebody paused. */
  schedule(): void;
  /**
   * Somebody left, or pressed Enter.
   *
   * ⚠️ RESOLVES ONCE THE REQUEST HAS LANDED, not once it has been SENT — a
   * caller reading the note back (a post-it, opened where the pane that was
   * writing it just closed) needs the write to be OVER, or it reads what the
   * pane was holding before the flush, not what it flushed.
   *
   * `unloading`: the page is going — the unload write (`keepalive`, the base
   * dropped where it alone breaks the ceiling), for a save a host owes at unload.
   */
  flush(unloading?: boolean): Promise<void>;
  /** Unhook the document and cancel the pending timer. Never flushes — see `wire()`. */
  stop(): void;
  /** Record what the server left a control holding. */
  settle(key: string, value: unknown): void;
  /** What each control was last known to hold. */
  kept: Record<string, unknown>;
}

/**
 * Wire one surface up to save itself.
 *
 * @param options
 */
export function wire(options: LiveSaveOptions): LiveSave {
  const address = options.url;
  const url = typeof address === 'function' ? address : function (): string { return address; };
  const reading = options.reading;
  const shape = options.shape ?? function (moved: Record<string, unknown>): Record<string, unknown> { return moved; };
  const intent = options.intent ?? function (): Record<string, unknown> | null { return null; };
  const rider = options.rider ?? function (): Record<string, unknown> | null { return null; };
  const onSaved = options.onSaved ?? function (): void {};
  const say = options.say ?? function (): void {};
  const words = options.words ?? function (key: string): string { return key; };
  const wait = typeof options.wait === 'number' ? options.wait : WAIT;

  // ⚠️ WHAT THE SERVER IS KNOWN TO HOLD, seeded from the markup it
  // rendered. Every save compares against this rather than against the
  // last thing typed, so a request that FAILS leaves the difference
  // outstanding and the next pause tries again.
  const kept = reading();
  let timer: number | null = null;
  let verdictTimer: number | null = null;
  let inFlight = false;
  let askAgain = false;
  let gone = false;

  /**
   * Say something, and stop saying it after a while.
   *
   * ⚠️ "Saved" IS A CLAIM ABOUT THE LAST FEW SECONDS. Left standing it
   * becomes a claim about a save that happened at some point, beside a
   * note nobody has touched since — which is the thing it was put there
   * instead of.
   *
   * @param message
   * @param bad
   * @param fades Whether to take it back down.
   */
  function report(message: string, bad: boolean, fades: boolean): void {
    if (verdictTimer) {
      window.clearTimeout(verdictTimer);
      verdictTimer = null;
    }

    say(message, bad);

    if (fades) {
      verdictTimer = window.setTimeout(function () {
        verdictTimer = null;
        say('', false);
      }, VERDICT_WAIT);
    }
  }

  /**
   * Whether anything is waiting to be written.
   *
   * ⚠️ THE QUESTION THE UNLOAD FLUSH HAS TO ASK. "Is a timer pending"
   * answers NO for the case that actually loses work: an edit made while
   * a save was in flight, whose timer has already been cleared and whose
   * only record is `askAgain`.
   */
  function outstanding(): boolean {
    return timer !== null
      || askAgain
      || intent() !== null
      || Object.keys(changed(kept, reading())).length > 0;
  }

  // ⚠️ THE CHAIN `flushed()` AWAITS. A caller that must not read the note back
  // until the write lands (`Notes.tsx`'s "close this pane, then open it as a
  // post-it") needs more than "a request went out" — it needs "the request
  // this call started, AND whatever it queued behind itself while in flight,
  // is done." `write()` composes it below by RETURNING its own recursive call
  // rather than firing it: a `.then()` that returns a promise makes the outer
  // one wait for it, so a `pending` read after the early "already inFlight"
  // branch still resolves after the request that answers `askAgain`.
  let pending: Promise<void> = Promise.resolve();

  /**
   * Write what has moved, if anything has.
   *
   * ⚠️ ONE REQUEST AT A TIME, with a flag for "and there is more". Two
   * saves of one thing in flight together can land in either order, and
   * the loser is the one that wrote LAST — so the newest sentence would
   * be overwritten by the oldest.
   */
  function write(unloading?: boolean): Promise<void> {
    if (timer) {
      window.clearTimeout(timer);
      timer = null;
    }

    if (gone) {
      return Promise.resolve();
    }

    if (inFlight) {
      askAgain = true;

      return pending;
    }

    const moved = changed(kept, reading());
    const asking = intent();

    if (Object.keys(moved).length === 0 && asking === null) {
      return Promise.resolve();
    }

    // ⚠️ NOT A COPY, WHERE `shape` IS THE DEFAULT. Identity hands `moved`
    // straight back, so the two decorations below write into the very map
    // that is settled into `kept` and handed to `onSaved()` as `sent`. That
    // is how it has always behaved and no caller triggers it — the one
    // surface with an `intent` and a `rider` passes its own `shape`, which
    // builds a fresh object — but a `shape`-less caller that grows an
    // `intent` would find the instruction filed as a saved field.
    const payload = shape(moved);
    const carried = rider();

    if (asking !== null) {
      Object.keys(asking).forEach(function (key) { payload[key] = asking[key]; });
    }

    // ⚠️ AFTER THE EARLY RETURN ABOVE, which is the whole point: a
    // rider decorates a save that was already happening and can never
    // be the reason one does.
    if (carried !== null) {
      Object.keys(carried).forEach(function (key) { payload[key] = carried[key]; });
    }

    (options.baseOf ?? []).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(moved, key)) {
        payload.base = { ...(payload.base as Record<string, unknown> | undefined), [key]: kept[key] };
      }
    });

    let body = JSON.stringify(payload);

    // ⚠️ AT UNLOAD ONLY, the base goes where it alone breaks the keepalive
    // ceiling: a save without conflict detection beats one that never lands.
    // ponytail: a 30–60 kB note loses detection on unload; a hash base fixes it.
    if (unloading === true && payload.base !== undefined && byteLength(body) >= KEEPALIVE_CEILING) {
      const bare = { ...payload };

      delete bare.base;

      const lighter = JSON.stringify(bare);

      if (byteLength(lighter) < KEEPALIVE_CEILING) {
        body = lighter;
      }
    }

    inFlight = true;
    askAgain = false;
    report(words('saving'), false, false);

    // ⚠️ `Promise.resolve().then(...)`, NOT A BARE CALL. A `send` that throws
    // SYNCHRONOUSLY — rather than returning a rejected promise — would throw
    // out of `write()` itself, before `inFlight` is ever cleared in the
    // `.then()` below: one throwing save and every pause after it finds the
    // single-flight flag stuck on forever. Deferred through a resolved
    // promise, the throw becomes an ordinary rejection the `.catch()` below
    // already handles.
    pending = (options.send ? Promise.resolve().then(function (): Promise<Record<string, unknown>> {
      return options.send!(payload);
    }) : post(url(), body, byteLength(body) < KEEPALIVE_CEILING))
      .then(function (answer) {
        // ⚠️ WHAT WAS SENT, NOT WHAT IS ON SCREEN. The reader has
        // very likely typed since; treating the current controls as
        // saved would lose everything written while the request was
        // in the air.
        Object.keys(moved).forEach(function (key) { kept[key] = moved[key]; });

        onSaved(answer, moved);
        report(words('saved'), false, true);
      })
      .catch(function (error: unknown) {
        // ⚠️ GONE STOPS THE LOOP. `kept` stays, so `outstanding()` stays
        // true and the text stays in the box; nothing is retried into a 404.
        if (error instanceof Gone && options.gone !== undefined) {
          gone = true;
          askAgain = false;
          report(words(options.gone), true, false);

          return;
        }

        // ⚠️ `kept` IS LEFT ALONE, which is what makes this
        // recoverable: the difference is still outstanding, so the
        // next pause — or the next blur — sends it again.
        report(reasonOf(error) || words('save_failed'), true, false);
      })
      .then(function () {
        inFlight = false;

        // ⚠️ RETURNED, NOT FIRED. `write()`'s own promise is what `pending` is
        // reassigned to inside it — returning it here chains this `.then()`'s
        // promise onto THAT one, so whoever is holding the outer `pending`
        // (read before this recursive call ran) resolves only once the queued
        // request does too.
        return askAgain ? write() : undefined;
      });

    return pending;
  }

  /** Ask for a save once the typing stops. */
  function schedule(): void {
    // The last verdict is about a document that has just changed.
    if (verdictTimer) {
      window.clearTimeout(verdictTimer);
      verdictTimer = null;
      say('', false);
    }

    if (timer) {
      window.clearTimeout(timer);
    }

    timer = window.setTimeout(function () { write(); }, wait);
  }

  // ⚠️ THE LAST CHANCE. Closing the tab, following a link or pressing one
  // of the page's own forms all end the document before a pause arrives —
  // and `keepalive` above is what lets the request that goes out here
  // outlive it.
  //
  // ⚠️ AND IT IS NAMED SO IT CAN BE TAKEN BACK. A surface that lives as
  // long as the page needs no teardown, which is what the notes screen is
  // — but a post-it is opened and closed over and over on one document,
  // and an anonymous listener per open is a listener per open FOR EVER,
  // each one holding a detached box and the whole editor inside it. See
  // `stop()` below.
  function atUnload(): void {
    if (outstanding()) {
      write(true);
    }
  }

  window.addEventListener('beforeunload', atUnload);

  return {
    schedule: schedule,
    flush: function (unloading?: boolean): Promise<void> { return write(unloading); },
    /**
     * Let this surface go.
     *
     * ⚠️ THE FLUSH IS NOT HERE, and deliberately: what is outstanding
     * when a surface closes is the CALLER's question — the post-it
     * flushes first and then stops, and a caller that wanted to abandon
     * an edit would want the opposite. This only unhooks the document.
     *
     * ⚠️ AND IT CANCELS THE PENDING TIMER, or a debounce armed by the
     * last keystroke fires into a box that is no longer on the page —
     * a save whose answer would be applied to nothing, reported into a
     * detached line, and counted against the single-flight flag.
     */
    stop: function (): void {
      if (timer) {
        window.clearTimeout(timer);
        timer = null;
      }

      if (verdictTimer) {
        window.clearTimeout(verdictTimer);
        verdictTimer = null;
      }

      window.removeEventListener('beforeunload', atUnload);
    },
    /**
     * Record what the server left a control holding.
     *
     * For an answer the page had to act on itself — a new folder whose
     * id only exists once the server has made it — so the next save
     * does not read it as a change.
     */
    settle: function (key: string, value: unknown): void { kept[key] = value; },
    kept: kept
  };
}

/**
 * `window.TasksLiveSave` — the door `web/noteMenu.ts` comes through.
 *
 * ⚠️ ONE PUBLISHER, AT MODULE SCOPE, SO THE GLOBAL IS THERE THE MOMENT THIS
 * FILE RUNS. That mattered most for `note-postit.js`, which read it while its
 * own IIFE evaluated and is an importer now; the layout entry still imports
 * this module before `web/noteMenu` (`pages/app-layouts-admin-3.js`) for the
 * same reason — an effect or a hook would be too late.
 *
 * ⚠️ AND IT STILL REFUSES TO REPLACE ONE. The file this replaced opened with
 * `if (window.TasksLiveSave) { return; }`, and `tasks-note-postit.test.mjs`
 * pinned it (both are deleted now), because the layout loads this on every page in the product while
 * the notes screen used to load it again itself: a second copy of the product
 * object while the handles already returned hold the first is two things where
 * the reader is entitled to one. ES module semantics make that unreachable —
 * one evaluation per document, however many entries import it — so this is the
 * guarantee restated rather than a branch anything can take today.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/drag/engine.ts` and
 * `web/chrome/flashStore.ts` publish under the same guard, for the same reason.
 */
if (typeof window !== 'undefined') {
  const host = window as unknown as {
    TasksLiveSave?: {
      WAIT: number;
      KEEPALIVE_CEILING: number;
      VERDICT_WAIT: number;
      byteLength: typeof byteLength;
      changed: typeof changed;
      readAnswer: typeof readAnswer;
      wire: typeof wire;
    };
  };

  if (!host.TasksLiveSave) {
    host.TasksLiveSave = {
      WAIT: WAIT,
      KEEPALIVE_CEILING: KEEPALIVE_CEILING,
      VERDICT_WAIT: VERDICT_WAIT,
      byteLength: byteLength,
      changed: changed,
      readAnswer: readAnswer,
      wire: wire
    };
  }
}
