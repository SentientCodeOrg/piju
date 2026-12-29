/**
 * The timer, where the day is.
 *
 * Phase T2 of dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md.
 * T1 put one running clock on the planner page, on `/plan/head`, on the
 * home Today card and in the evening's reckoning; this is what draws it, and
 * what puts a ▶ on the hour the reader is living.
 *
 * ⚠️ NO SECOND TIMER, AND NO SECOND ENDPOINT. Every press here is one of the
 * three POSTs that already existed — `/items/{task}/timer/start`,
 * `/timer/stop`, `/timer/discard`. The whole file is a way of
 * REACHING them from the surface the reader is already on.
 *
 * ⚠️ ONE RUN PER PAGE, AND THE PAGE SAYS SO IN ONE PLACE. `[data-run-presence]`
 * is the carrier: the server stamps `data-run-task` and `data-run-started` on it
 * when the payload had a run, and everything else on the screen — every chip's
 * clock face, every chip's ▶ — is painted FROM it. A run drawn per chip would be
 * the same fact written a dozen times, free to disagree with itself the moment
 * one of them was repainted.
 *
 * ⚠️ THE ELAPSED IS DERIVED FROM `started_at`, NEVER ACCUMULATED. A tab in the
 * background is throttled to roughly one timer a second at best and stops
 * entirely when the machine sleeps, so a clock that counted its own ticks reads
 * short by however long the reader looked away — focus-timer.js states the same
 * rule about its deadline, and for the same reason. Every paint is a
 * subtraction from an absolute instant.
 *
 * ⚠️ AND THE SERVER'S CLOCK WINS OVER THE BROWSER'S. T1 sends `elapsed_seconds`
 * beside `started_at`, which is the two of them measured against each other at
 * the moment the payload was built; the difference is kept as a skew and added
 * to every reading. A browser five minutes slow would otherwise draw a run five
 * minutes short and then BANK it short, which is the same error landing in the
 * table a funder reads. Re-taken from every payload this file crosses — the page
 * load, a start's own answer, a head refresh.
 *
 * ⚠️ NOTHING HERE IS CREATED BY A SCRIPT. Every control is server-drawn and
 * starts `hidden`; this file reveals and conceals, and writes text into elements
 * that are already there. `[hidden]` is the idiom (uikit.min.css ships
 * `[hidden]{display:none!important}`), so no rule of ours has to defend it, and
 * a page whose JavaScript never ran shows the ▶ it can honestly show rather than
 * flashing controls it then takes away.
 *
 * ⚠️ THE ONE SENTENCE THIS FILE COMPOSES IS THE SWAP QUESTION, and it is
 * composed from `t()` keys with parameters rather than by joining
 * fragments. The server genuinely cannot write it: when it renders a chip it
 * does not know which OTHER task the reader will still have running by the time
 * they press it. Everything else — the labels, the redacted title — is Blade's.
 *
 * ⚠️ AND THE SWAP IS SEQUENCED, NEVER PARALLEL. `stop()` then `start()`, the
 * second inside the first's `.then`. One run per admin is a unique key on
 * `task_time_runs`: fired together, the start would land while the old run was
 * still open and be refused, leaving the reader with the clock they were trying
 * to leave.
 *
 * ⚠️ AND A STOP CARRIES THE BLOCK IT WAS PRESSED FROM. A cluster on a block chip
 * knows its own `data-run-block`, so the entry lands linked to the planned hour
 * it came out of; the presence and the reckoning drawer press the same stop with
 * no block at all, because neither is standing inside one.
 *
 * ⚠️ AND EVERY STOP NAMES THE CLOCK IT MEANT. `started_at` goes back with the
 * figure, because one run per admin makes the start that run's whole identity —
 * and a tab left open on last Tuesday holds a start and a figure computed from
 * it. Without the identity the server takes the figure and files it against
 * whatever is running NOW: the wrong task, the wrong length, no trace. The
 * server refuses a mismatch in words and leaves the clock going.
 *
 * ⚠️ IDENTITIES ARE THE FAMILY'S. `data-run-task` and `data-run-block`, never
 * `data-task-id` and never `data-block-id` — twenty files in this product bind
 * those two, and a control wearing either would be handed to the drawer, both
 * drag engines, the row cursor and the menu at once. The planner's own spellings
 * (`data-plan-task`, `data-block-task`, `data-close-task`) are the precedent.
 *
 * Exports `window.TasksRunChip`: the pure half for tests, plus four calls for
 * the files outside it — `sync()` (planner.js's head refresh and plan-close.js's
 * reckoning, which is how a run this page never started reaches the carrier),
 * `stop()` and `discard()` (the reckoning's two verbs) and `rescan()` (agenda.js,
 * when it builds a cluster on a block that was just dropped). All four live past
 * the DOM guard and are read at press time.
 *
 * ⚠️ AND THE GLOBAL STAYS, EVEN THOUGH NEITHER VANILLA READER DOES ANY MORE.
 * This paragraph used to read: "two vanilla modules still read it at press
 * time: `resources/js/app/agenda.js` asks for `rescan` when it builds a
 * cluster on a block that was just dropped, and `resources/js/app/
 * task-drawer.js` asks for `renamed` when a title changes. Both are loaded by
 * `web/drawer.ts`." `agenda.js` is gone (its four thousand lines never ran on
 * any document in this product — see `web/drawer.ts`'s own docblock) and
 * round 5 (2026-09-18) deleted `task-drawer.js` too; neither `rescan` nor
 * `renamed` has a caller left anywhere in the tree. The publisher below stays
 * module scope regardless, never an effect — `web/seams.ts`'s `runChip()`
 * goes on reading the same window property its callers already read. See the
 * publisher's own docblock.
 */

import { t } from './t';
/**
 * The one place in the browser that turns minutes into "1h 30m" — imported
 * rather than read off `window.TasksAgenda`, which `resources/js/app/agenda.js`
 * published and which is gone with it.
 */
import { durationLabel } from '../ui/app/mine/agendaCalc';

/**
 * One run payload, as the timer endpoints send it.
 *
 * ⚠️ THE SHAPE IS THE SERVER'S, `TaskTimeService::runPayload()`. The three
 * `string` arms are not laxity: the page-load read and {@see refound()} both
 * build one of these out of `getAttribute()`, which answers a string or null.
 */
export interface RunPayload {
  task_id?: number | string | null;
  started_at?: string | null;
  elapsed_seconds?: number | string | null;
  title?: string | null;
}

/** What {@see runFrom} reads a payload into — the clock's own shape. */
export interface Run {
  taskId: number;
  startedAt: string;
  startedAtMs: number;
  skewMs: number;
  title: string | null;
}

/**
 * Past this, a run proposes no figure at all.
 *
 * ⚠️ `TaskTimeService::RUNAWAY_HOURS` SAID TO THE BROWSER, and the JS test
 * reads the constant out of the PHP rather than retyping it — the bargain
 * tests/js/tasks-plan-close.test.mjs already makes with `NOTE_MAX`.
 *
 * ⚠️ AND IT IS HERE BECAUSE A LIVE STOP CANNOT ASK. What a run is worth
 * changes every second it goes on, so a figure the server proposed when the
 * page loaded would file five minutes for an afternoon. The arithmetic has
 * to happen at press time, which means it happens here — and the refusal
 * past the threshold has to come with it, or this would be the one door in
 * the product that banks a plausible number for an overnight clock.
 */
export const RUNAWAY_SECONDS = 6 * 3600;

/**
 * Read one run payload into what a clock needs, or answer null.
 *
 * ⚠️ THE SHAPE IS THE SERVER'S, `TaskTimeService::runPayload()` — this
 * takes `task_id`, `started_at` and `elapsed_seconds` and invents nothing.
 * A payload missing the first two is not a run this file can draw, and a
 * guessed start would be a clock counting from the moment the page happened
 * to load.
 *
 * ⚠️ `elapsed_seconds` IS OPTIONAL AND ITS ABSENCE IS ZERO SKEW, which is
 * exactly the behaviour every other clock in this product already has. It
 * makes the reading better where it is sent and never worse where it is not.
 *
 * ⚠️ AND THE TITLE RIDES WITH IT WHERE THE SERVER SENDS ONE.
 * `openRunFacts()` carries `title` — the reader's own words, redacted where
 * they have lost sight of the task — and every payload this file crosses
 * except the start endpoint's has it. Keeping it here is what makes a run
 * started in ANOTHER tab arrive with a name, a run swapped elsewhere stop
 * wearing the old one, and a title redacted mid-run actually change on
 * screen. See {@see rename()} for what happens when a payload has none.
 *
 * ⚠️ `started_at` IS KEPT AS THE SERVER SPELT IT as well as parsed. The
 * string is the run's IDENTITY — one clock per person, so the start is
 * enough to name it — and the stop sends it back so a tab left open on last
 * Tuesday cannot bank its stale figure against whatever is running now.
 *
 * Pure.
 *
 * @param nowMs The instant the payload arrived.
 */
export function runFrom(payload: RunPayload | null | undefined, nowMs?: number): Run | null {
  if (!payload) {
    return null;
  }

  const taskId = Math.round(Number(payload.task_id));
  const startedAtMs = Date.parse(String(payload.started_at));

  if (!isFinite(taskId) || taskId <= 0 || isNaN(startedAtMs)) {
    return null;
  }

  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  // ⚠️ NOT `Number(payload.elapsed_seconds)`, AND THE DIFFERENCE IS A
  // WHOLE AFTERNOON. `Number(null)` is 0 and so is `Number('')` — and
  // `getAttribute()` answers null for an attribute the server did not
  // draw, which is exactly how "absent" reaches this function. Read that
  // way, an absent elapsed says "the server measured nought seconds",
  // which is a skew of minus the entire run: the face freezes at 0:00 for
  // ever and a one-press stop banks one minute for the afternoon. Only
  // `undefined` reaches NaN on its own, so absence is spelt out.
  const said = payload.elapsed_seconds;
  const elapsed = (said === null || said === undefined || said === '')
    ? NaN
    : Number(said);
  let skewMs = 0;

  if (isFinite(elapsed) && elapsed >= 0) {
    // Where the server's clock stood when it built this, minus where
    // ours stands now. See the file head.
    skewMs = (startedAtMs + (elapsed * 1000)) - now;
  }

  return {
    taskId: taskId,
    startedAt: String(payload.started_at),
    startedAtMs: startedAtMs,
    skewMs: skewMs,
    // ⚠️ NULL RATHER THAN '' FOR "THE PAYLOAD SAID NOTHING", because
    // the two are different answers: '' is a title the server sent and
    // null is a payload that carries none (the start endpoint's). Only
    // the second lets the chip's own words stand.
    title: typeof payload.title === 'string' ? payload.title : null
  };
}

/**
 * How long a run has been going, in whole seconds.
 *
 * Pure.
 *
 * @returns Never negative: a start a moment in the future — a skew read across
 *          a clock correction — reads as nought rather than as a countdown.
 */
export function elapsedSeconds(run: { startedAtMs: number; skewMs: number } | null, nowMs: number): number {
  if (!run) {
    return 0;
  }

  return Math.max(0, Math.floor((nowMs + run.skewMs - run.startedAtMs) / 1000));
}

/**
 * Seconds as a clock somebody can read at a glance.
 *
 * ⚠️ HOURS ONLY WHEN THERE ARE ANY — task-drawer.js's `clockText()`, said
 * the same way here because the two faces are read on the same screen and a
 * reader who has learnt one has learnt the other. "0:04:11" reads as four
 * hours to anybody scanning.
 *
 * Pure.
 */
export function faceOf(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  const pad = function (n: number): string { return n < 10 ? '0' + n : String(n); };

  return hours > 0
    ? hours + ':' + pad(minutes) + ':' + pad(rest)
    : minutes + ':' + pad(rest);
}

/**
 * What a one-press stop would write down, or nothing.
 *
 * ⚠️ `TaskTimeService::proposedMinutes()`, RULE FOR RULE: rounded rather
 * than floored, never under one minute, and NULL past the runaway
 * threshold. That last one is the whole point — the alternative everybody
 * reaches for is to cap it and offer the capped figure, which produces a
 * plausible number, and the same inattention that left the timer running
 * accepts a plausible number with one press. The caller draws a sentence
 * instead and leaves the clock open.
 *
 * ⚠️ AND THE FACE GOES ON SAYING THE TRUTH MEANWHILE. `faceOf()` is how
 * long it has been going, which stays honest for as long as it runs because
 * it claims nothing; this is what it is WORTH, which is a claim.
 *
 * Pure.
 */
export function bankedMinutes(seconds: number): number | null {
  if (seconds > RUNAWAY_SECONDS) {
    return null;
  }

  return Math.max(1, Math.round(Math.max(0, seconds) / 60));
}

/**
 * The day a run began, in the reader's own timezone.
 *
 * ⚠️ NOT `toISOString().slice(0, 10)`, and not the day the STOP happens
 * either. task-drawer.js's `startedOn()`, verbatim in intent: the UTC day
 * names yesterday for the first hours of every local morning east of
 * Greenwich, and a run begun at 23:50 belongs to the evening it was worked
 * in rather than to the ten minutes of the next day it spilled into.
 *
 * Pure.
 *
 * @returns `YYYY-MM-DD`
 */
export function dayOf(startedAtMs: number): string {
  const at = new Date(startedAtMs);
  const pad = function (n: number): string { return n < 10 ? '0' + n : String(n); };

  return at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate());
}

/**
 * The window members this file reads off other modules, and the one it writes.
 *
 * ⚠️ EVERY ONE OF THESE IS READ AT PRESS TIME AND GUARDED, which is the
 * product's standing bargain for a cross-file offer and what keeps this file's
 * place in the script stack a convention rather than a dependency. They are
 * typed here rather than imported from `web/seams.ts` because that file types
 * THIS module, not the other way round — the same arrangement `web/liveSave.ts`
 * and `web/drag/engine.ts` already keep with their own globals.
 */
interface RunChipHost {
  TasksRunChip?: {
    RUNAWAY_SECONDS: number;
    runFrom: typeof runFrom;
    elapsedSeconds: typeof elapsedSeconds;
    faceOf: typeof faceOf;
    bankedMinutes: typeof bankedMinutes;
    dayOf: typeof dayOf;
    stop?: (blockId: number | null) => Promise<boolean>;
    discard?: () => Promise<boolean>;
    sync?: (payload: RunPayload | null) => void;
    rescan?: () => void;
    renamed?: (taskId: number | string | null, words: string) => boolean;
  };
  TasksFlash?: {
    say?: (message: string, status: string, options: { pos: string; timeout: number }) => unknown;
  };
  TasksPlanner?: { refreshHead?: () => void };
  TasksConfirm?: {
    ask?: (question: { title: string; body: string[]; confirm: string; icon: string }) => Promise<boolean>;
  };
  /**
   * ⚠️ OPTIONAL BECAUSE THE GUARD BELOW READS IT AS A FEATURE DETECT, which
   * `lib.dom` declares impossible — it types `fetch` as always present. The
   * runtime guarantee is the opposite: this module is reached by browsers old
   * enough to have none, and by `new Function`-style harnesses that hand it a
   * window with whatever they chose to put on it.
   */
  fetch?: typeof window.fetch;
  Promise: PromiseConstructor;
  confirm: (message?: string) => boolean;
  setInterval: typeof window.setInterval;
  clearInterval: typeof window.clearInterval;
}

/**
 * `window.TasksRunChip`'s pure half — published HERE, at MODULE SCOPE, the
 * instant this file evaluates.
 *
 * ⚠️ NOT AN EFFECT, AND NOT A HOOK. This used to be true because two vanilla
 * modules read this global at press time — `resources/js/app/agenda.js`
 * called `rescan()` when it built a cluster on a block that was just dropped,
 * and `resources/js/app/task-drawer.js` called `renamed()` when a title
 * changed. `agenda.js` is gone (its four thousand lines never ran on any
 * document in this product) and round 5 (2026-09-18) deleted `task-drawer.js`
 * too, so neither call happens any more — but the global still has to be
 * there the moment this file runs, because `web/seams.ts`'s `runChip()` goes
 * on reading exactly the property it read before, and nothing has moved that
 * read into an effect.
 *
 * ⚠️ AND NOTHING GUARANTEES THE ORDER, DELIBERATELY — the arrangement this
 * module already shipped in. `web/drawer.ts` never imports it: the global is
 * there only if `web/app/run/runClock.ts`'s own mount-time `import()` happened
 * first. Both readers guard on the global's absence from their own side, and
 * both say so in their own words.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/drag/engine.ts` and `web/liveSave.ts`
 * publish under the same guard, for the same reason.
 */
if (typeof window !== 'undefined') {
  const host = window as unknown as RunChipHost;

  host.TasksRunChip = {
    RUNAWAY_SECONDS: RUNAWAY_SECONDS,
    runFrom: runFrom,
    elapsedSeconds: elapsedSeconds,
    faceOf: faceOf,
    bankedMinutes: bankedMinutes,
    dayOf: dayOf
  };

  bind(host, window.document);
}

/**
 * Everything past the DOM guard: the live half, and the four calls the files
 * outside this one press.
 *
 * ⚠️ IT IS A FUNCTION BECAUSE THE GUARD IS AN EARLY RETURN. The IIFE this
 * replaces returned out of itself when there was no presence to draw, leaving
 * the pure half published and nothing bound — the shape plan-close.js,
 * plan-ai.js and planner.js already ship. A module has no `return` at top
 * level, so the body that used to be the IIFE's is this function's, called
 * AFTER the export above and never before it.
 */
function bind(host: RunChipHost, document: Document): void {
  // ⚠️ AFTER THE EXPORT, NEVER BEFORE IT — plan-close.js's and planner.js's
  // own rule, and what lets the module's own test reach the reading above with
  // a document that answers null to every query. A page with no presence
  // element draws no clock anywhere, so this file ships its pure half
  // and binds nothing.
  let presence = document.querySelector('[data-run-presence]');

  if (!presence || !host.fetch) {
    return;
  }

  /**
   * The run this page believes is going, or null.
   */
  let run: Run | null = null;

  /**
   * The two parts of the presence this file writes into.
   *
   * ⚠️ FOUND ONCE. The presence is server-drawn, always rendered and never
   * rebuilt — the whole point of it being drawn `hidden` rather than created —
   * so re-finding these on every tick would be two DOM reads a second for
   * elements that cannot have moved.
   */
  let presenceClock = presence.querySelector('[data-run-clock]');

  let presenceTitle = presence.querySelector('[data-run-title]');

  /** The one-second repaint, while there is a run to repaint. */
  let ticker: number | null = null;

  /** Whether a press of ours is on the wire. One at a time. */
  let busy = false;

  function notify(message: string, status?: string): void {
    // ⚠️ `timeout: 5000` IS UIkit's OWN DEFAULT, STATED. `TasksFlash.say`
    // defaults to 6000, so leaving it out would lengthen this toast.
    if (host.TasksFlash && host.TasksFlash.say) {
      host.TasksFlash.say(message, status || 'danger', {
        pos: 'bottom-right',
        timeout: 5000
      });
    }
  }

  /**
   * The sentence a refusal is read as.
   *
   * ⚠️ THREE PLACES, AND THE ORDER IS WHOSE WORDS THEY ARE. `error` is this
   * product's own key — every refusal it composes on purpose travels there,
   * and after T3 that includes both of the stop's designed 404s. `message` is
   * the framework's, which is what a 419 (an expired CSRF token) and an
   * unhandled 500 carry, and is still a truer answer than a shrug. The
   * fallback is for a body with neither, and for a body that was not JSON at
   * all.
   *
   * ⚠️ THE MIDDLE ONE IS NOT DECORATION. Before it, EVERY 404 on this path
   * reached the reader as "Could not save" — including "that task has been
   * deleted, throw the clock away", which is the one refusal on this screen
   * that names the way out.
   *
   * @param body The parsed answer, where there was one.
   */
  function sentenceOf(body: { error?: unknown; message?: unknown } | null): string {
    if (body && typeof body.error === 'string' && body.error !== '') {
      return body.error;
    }

    if (body && typeof body.message === 'string' && body.message !== '') {
      return body.message;
    }

    return t('save_failed');
  }

  /**
   * A POST that answers with this application's own shape.
   *
   * ⚠️ NO `_token` AND NO HEADER OF ITS OWN. `partials/csrf.blade.php`'s
   * transport interceptor attaches the token to every same-origin mutating
   * fetch on the page — a second copy here would be one more place for it to
   * go stale.
   *
   * ⚠️ AND THE PARSE IS WRAPPED, because not every answer is JSON. A 419 from
   * an expired token, an HTML error page from a proxy, an empty 502 — every
   * one of them made `response.json()` reject with a raw `SyntaxError`, and
   * the catch on the far side put "Unexpected token < in JSON" in a toast.
   * A body nobody can parse is a body with no sentence in it, which is what
   * the fallback is for.
   */
  function post(url: string, payload?: Record<string, unknown>): Promise<StopAnswer> {
    // The guard at the top of this function's own enclosing scope is what
    // makes `host.fetch` present here; `lib.dom` cannot express that.
    const fetched = host.fetch as typeof window.fetch;

    return fetched(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload || {})
    }).then(function (response) {
      return response.json().catch(function () {
        return null;
      }).then(function (body: StopAnswer | null) {
        if (!response.ok || !body || !body.success) {
          // The server's own sentence, never re-worded here.
          throw new Error(sentenceOf(body));
        }

        return body;
      });
    });
  }

  /**
   * @returns 0 where there is nothing readable, which every caller
   *          treats as absence.
   */
  function idOf(node: Element, attribute: string): number {
    const id = Math.round(Number(node.getAttribute(attribute)));

    return isFinite(id) && id > 0 ? id : 0;
  }

  /**
   * Every run cluster on the page, with its four parts already found.
   *
   * ⚠️ RESOLVED ONCE AND HELD, because {@see paint()} runs every second for
   * as long as a clock is going and a full planner can carry a dozen
   * clusters. Read fresh, one tick cost a document-wide `querySelectorAll`
   * plus five reads per cluster — sixty-odd DOM lookups a second to write two
   * strings, all of them answering the same thing they answered a second ago.
   *
   * ⚠️ AND IT IS DROPPED ON EVERY {@see settle()}, which is the one door every
   * server answer comes through, so the list can never outlive the page state
   * it was read from. A cluster built by a script between two settles —
   * agenda.js drawing a block that was just dropped — says so through
   * {@see rescan()} rather than being waited for.
   */
  let mapped: Cluster[] | null = null;

  function clusters(): Cluster[] {
    if (mapped === null) {
      mapped = Array.from(
        document.querySelectorAll('[data-run-chip]')
      ).map(function (node) {
        return {
          node: node,
          taskId: idOf(node, 'data-run-task'),
          clock: node.querySelector('[data-run-clock]'),
          start: node.querySelector('[data-run-start]'),
          stop: node.querySelector('[data-run-stop]'),
          discard: node.querySelector('[data-run-discard]')
        };
      });
    }

    return mapped;
  }

  /**
   * Say that the page's clusters have changed, and redraw.
   *
   * ⚠️ FOR THE ONE CALLER THAT BUILDS A CLUSTER: agenda.js, when a block is
   * dropped or made on today's canvas. The markup alone is enough to make the
   * controls WORK — the click handler is delegated on `document` — but a ▶
   * that arrived after the last settle would sit in a stale list and never be
   * painted, so a freshly dropped block showed a play control while another
   * clock was running on it.
   */
  function rescan(): void {
    mapped = null;
    paint();
  }

  /**
   * Find the presence and the clusters again, because the server redrew the
   * view around them.
   *
   * ⚠️ EVERYTHING THIS FILE HOLDS IS A NODE, AND A SWAP REPLACES NODES.
   * view-refresh.js asks the same url for the same page and writes the
   * answer's markup into the view's root — so a cluster resolved before it is
   * a cluster that is no longer on screen, and on the product's front page the
   * PRESENCE itself is inside that root: the "Today" card draws it at its
   * foot, and `.tasks-home` is what gets swapped. Held across one, this file
   * goes on writing a running clock into a detached element while the fresh
   * one on screen sits at whatever the server drew — and the next ▶ starts a
   * run the reader cannot see start.
   *
   * ⚠️ IT COST NOTHING UNTIL RECENTLY AND COSTS SOMETHING NOW. A swap was
   * once only a drag or a drawer write; the right-click menu asks for one
   * after every act it does, which puts a redraw within one press of the very
   * chips this file paints.
   *
   * ⚠️ THE OLD PRESENCE IS KEPT WHERE THE NEW PAGE HAS NONE. A reader who has
   * hidden the "Today" card gets an answer with no presence in it at all, and
   * a null here would throw on the next paint — holding the detached one
   * makes every write a no-op, which is the honest reading: there is nowhere
   * on this page for a clock to be drawn.
   *
   * ⚠️ AND THE ANSWER'S OWN RUN FACTS ARE TAKEN, NOT DISCARDED. The fresh
   * presence carries `data-run-task`, `data-run-started` and
   * `data-run-elapsed` exactly as the page did at load — it IS the server's
   * answer — so a settle from them is the same reading this file already
   * makes from a page load, a head refresh and a stop. Repainting `run` over
   * the top instead would put a clock the reader stopped in another tab back
   * on screen and keep it ticking, because this tab's copy would never hear
   * about it. That was tolerable while a swap meant a drag or a drawer write;
   * a redraw now follows every right-click act, every bulk action and every
   * composer submit, so "this tab knows better" stops being true within
   * seconds.
   *
   * ⚠️ EXCEPT WHILE A PRESS OF OURS IS ON THE WIRE. `busy` is up between a
   * start and its answer, and a swap that lands in that window carries markup
   * fetched before the server was told — settling from it would take away the
   * clock the reader just started, and the start's own answer would then put
   * it back. Keeping what this tab knows is right for exactly that window and
   * nothing wider.
   */
  function refound(): void {
    const found = document.querySelector('[data-run-presence]');

    if (!found) {
      rescan();

      return;
    }

    presence = found;
    presenceClock = presence.querySelector('[data-run-clock]');
    presenceTitle = presence.querySelector('[data-run-title]');

    if (busy) {
      rescan();

      return;
    }

    // ⚠️ NO `mapped = null` OF ITS OWN: settle() drops the held list before
    // it paints, for exactly this reason and in those words — "every settle
    // follows something that may have redrawn the page".
    settle(runFrom({
      task_id: presence.getAttribute('data-run-task'),
      started_at: presence.getAttribute('data-run-started'),
      elapsed_seconds: presence.getAttribute('data-run-elapsed'),
      // The server's own words, already drawn — the same read the first
      // settle at the foot of this file makes, and for its reason.
      title: presenceTitle ? presenceTitle.textContent : null
    }, Date.now()));
  }

  /**
   * Say that a task has been renamed, wherever this page is drawing its name.
   *
   * ⚠️ THE PRESENCE WAS THE ONE SURFACE THE DRAWER COULD NOT REACH.
   * `task-drawer.js` used to patch every drawing of a renamed task it could
   * find by attribute, the play clusters among them — `data-run-title-said`
   * is theirs — but the name in the bar at the top of the screen was written
   * by rename() from the run's own payload, and nothing outside this file was
   * allowed to write it: it is the sentence the swap question quotes, and a
   * title patched from outside would have been a second writer for one fact.
   * Round 5 (2026-09-18) deleted `task-drawer.js`, and with it the only
   * caller of this function — `seams.ts`'s `runChip()` still publishes
   * `renamed`, but nothing in this tree calls `.renamed(` any more. The
   * argument for keeping `run.title` and the element in step stands
   * regardless of whether anything is currently pressing the button that
   * used to trigger it.
   *
   * So the drawer says what happened and this file decides what that means:
   * the clusters take the new name for the run they might yet start, and the
   * presence takes it only if the task being renamed is the one running.
   *
   * ⚠️ IT WRITES `run.title` AS WELL AS THE ELEMENT, because settle() is
   * where the name is otherwise decided and the next one — a tick of the
   * head refresh, a stop — would otherwise put the old name straight back.
   *
   * @param words The name as it is now stored.
   * @returns Whether this page was drawing that task's run.
   */
  function renamed(taskId: number | string | null, words: string): boolean {
    const id = Math.round(Number(taskId));

    if (!isFinite(id) || id <= 0 || run === null || run.taskId !== id) {
      return false;
    }

    run.title = words;

    if (presenceTitle) {
      // textContent, never innerHTML: a task title is a colleague's free
      // text — the rule rename() and nameFrom() both state.
      presenceTitle.textContent = words;
    }

    return true;
  }

  /**
   * Show or hide one part of a cluster, where the server drew it.
   *
   * ⚠️ `hidden` IS READ THROUGH A NARROWER SHAPE because `lib.dom` puts it on
   * `HTMLElement` and every one of these was found by `querySelector`, which
   * answers `Element`. The runtime guarantee is Blade's: each of the four is a
   * `<button>` or a `<span>` the server drew inside the cluster.
   */
  function show(part: Element | null, on: boolean): void {
    if (part) {
      (part as HTMLElement).hidden = !on;
    }
  }

  /**
   * Draw the whole page's clock: the presence, and every cluster on it.
   *
   * ⚠️ EVERY CLUSTER ON EVERY PAINT, not only the one that changed. Which
   * chip is the running one is decided by comparing task ids, and a paint
   * scoped to the chip that was pressed would leave the PREVIOUS running chip
   * still showing a clock it no longer owns — which is precisely the state a
   * swap passes through.
   */
  function paint(): void {
    const seconds = elapsedSeconds(run, Date.now());
    const face = run === null ? '' : faceOf(seconds);

    (presence as HTMLElement).hidden = run === null;

    if (presenceClock && run !== null) {
      presenceClock.textContent = face;
    }

    clusters().forEach(function (part) {
      const mine = run !== null && part.taskId === run.taskId;

      if (part.clock && mine) {
        part.clock.textContent = face;
      }

      // ⚠️ THE ▶ GOES AWAY ONLY ON THE CHIP THAT IS RUNNING. Everywhere
      // else it stays pressable while another clock is going: that press
      // is what OFFERS the swap, and a page that hid every play control
      // the moment anything was running would answer the reader's "start
      // this instead" with nothing at all.
      show(part.start, !mine);
      show(part.clock, mine);
      show(part.stop, mine);
      show(part.discard, mine);

      part.node.classList.toggle('is-running', mine);
    });
  }

  function stopTicking(): void {
    if (ticker !== null) {
      host.clearInterval(ticker);
      ticker = null;
    }
  }

  /**
   * Take a run — or the absence of one — as the truth, and redraw.
   *
   * ⚠️ THE ONE DOOR EVERY SERVER ANSWER COMES THROUGH: the page's own
   * attributes at load, a start's answer, a head refresh, a stop. Which is
   * what makes the skew re-taken rather than assumed, and what means no caller
   * has to remember to restart the ticker.
   *
   * ⚠️ AND IT IS ALSO WHERE THE NAME IS SETTLED, for the same reason. The
   * clock face and the title are one fact about one run; painted from
   * different doors they drift, and the drift is not cosmetic — the swap
   * question quotes that title, so a stale one asks the reader to stop a
   * clock on a task that is not the one about to be stopped.
   */
  function settle(next: Run | null): void {
    const previous = run;

    run = next;

    stopTicking();

    // ⚠️ THE CLUSTER LIST GOES WITH IT. Every settle follows something that
    // may have redrawn the page — a head refresh above all — so the held
    // list is dropped rather than trusted. See clusters().
    mapped = null;

    rename(next, previous);

    if (run !== null) {
      ticker = host.setInterval(paint, 1000);
    }

    paint();
  }

  /**
   * Put the right name beside the clock, or take the wrong one away.
   *
   * ⚠️ THE PAYLOAD'S TITLE WINS WHENEVER THERE IS ONE, and there is one on
   * every payload but the start endpoint's. That is what makes a run started
   * in another tab arrive with a name rather than a blank, a run SWAPPED
   * elsewhere stop wearing the name of the task it left, and a title the
   * server has begun redacting mid-run actually change on screen — three
   * things the presence got wrong for as long as only a local start could
   * write here.
   *
   * ⚠️ AND A SETTLE ABOUT A DIFFERENT TASK NEVER KEEPS THE OLD NAME. A
   * payload with no title at all is the start endpoint's answer, which
   * {@see nameFrom()} is about to fill in from the chip that was pressed; the
   * name on screen until then must not be the previous run's, because that is
   * a sentence naming the wrong work. Same task and no title is the one case
   * where what is there already is still true.
   *
   * ⚠️ `textContent`, both ways. A task title is a colleague's free text.
   */
  function rename(next: Run | null, previous: Run | null): void {
    if (!presenceTitle || next === null) {
      return;
    }

    if (typeof next.title === 'string') {
      presenceTitle.textContent = next.title;

      return;
    }

    if (previous === null || previous.taskId !== next.taskId) {
      presenceTitle.textContent = '';
    }
  }

  /**
   * The title beside the clock, taken from the chip that was pressed.
   *
   * ⚠️ TAKEN, NEVER BUILT — the product's rule about every string a script
   * shows. `/items/{task}/timer/start` answers with a run and no words
   * (see `TaskController::startTimer()`), so after a client-side start the
   * only honest name for the task is the one the server already drew on the
   * very chip the reader pressed. A page load or a head refresh replaces it
   * with the server's own, redaction and all.
   *
   * ⚠️ AND IT IS `textContent`, both ways. A task title is a colleague's free
   * text.
   *
   * ⚠️ IT WRITES THE RUN AS WELL AS THE SCREEN, so the two cannot disagree. A
   * later settle about the SAME task with no title of its own leaves what is
   * on screen alone (see {@see rename()}); without this the run would still be
   * carrying null and the next payload that did have a title would look like
   * the first one to name anything.
   *
   * @param node The cluster that was pressed, where there was one.
   */
  function nameFrom(node: Element | null): void {
    const from = node ? node.getAttribute('data-run-title-said') : null;

    if (typeof from !== 'string' || from === '') {
      return;
    }

    if (presenceTitle) {
      presenceTitle.textContent = from;
    }

    if (run !== null) {
      run.title = from;
    }
  }

  /**
   * Ask the page for the day's head again, which is also where the clock
   * re-syncs.
   *
   * ⚠️ THE PAGE'S OWN REFRESH, NOT A FETCH OF THIS FILE'S. `/plan/head`
   * is what planner.js re-asks after every act on the day, and since T1 its
   * answer carries the run — so the seam this reaches for is the same one a
   * block write already uses, and the answer comes back through
   * {@see sync()}. A second endpoint here would be a second opinion about one
   * clock.
   *
   * ⚠️ AND IT IS READ AT PRESS TIME, never at load — the product's standing
   * bargain for a cross-file offer, and what keeps this file's order in the
   * script stack a convention rather than a dependency. Absent on a page with
   * no head to refresh (the home cards, My Tasks), which is not an error:
   * nothing up there was showing this clock's figures to begin with.
   */
  function refreshDay(): void {
    if (host.TasksPlanner && host.TasksPlanner.refreshHead) {
      host.TasksPlanner.refreshHead();
    }
  }

  /**
   * Take a server payload as the truth about the clock.
   *
   * ⚠️ THE SEAM EVERY LATER ANSWER ARRIVES THROUGH, and the drift rule's
   * other half: the browser ticks between server payloads, and every payload
   * it crosses re-derives the start AND re-takes the skew. planner.js calls
   * this from `refreshHead()`, so a planner left open all day corrects itself
   * on every drop rather than only on a reload.
   *
   * ⚠️ AND `null` IS AN ANSWER, not an absence. A head refresh that says no
   * run is running is how a clock stopped in another tab disappears from this
   * one.
   *
   * @param payload `TaskTimeService::runPayload()`'s shape.
   */
  function sync(payload: RunPayload | null): void {
    settle(runFrom(payload, Date.now()));
  }

  /**
   * Stop the clock and write what it was worth.
   *
   * ⚠️ THE MINUTES ARE COMPUTED AT PRESS TIME. See {@see bankedMinutes()}:
   * a figure the server proposed when the page loaded would file five minutes
   * for an afternoon.
   *
   * ⚠️ AND A RUNAWAY CLOCK IS NOT STOPPED FROM HERE AT ALL. Past the
   * threshold there is no honest figure for a one-press stop, so this refuses
   * in words and leaves the run open — the reader settles it in the task's own
   * panel, where there is a box to type in. Discard still works: throwing a
   * clock away writes nothing, so there is no number to be wrong about.
   *
   * @param blockId The planned hour the press came out of, or null.
   * @returns Whether the clock was stopped.
   */
  function stop(blockId: number | null): Promise<boolean> {
    if (run === null) {
      // ⚠️ IT SAYS SO RATHER THAN ANSWERING false IN SILENCE, and that
      // silence is exactly how the reckoning drawer's Stop shipped inert:
      // it handed the press over, this branch resolved false, and nothing
      // posted, nothing changed and nothing was said — beside a Discard
      // that worked. Every caller now guards its own state; this is the
      // floor under all of them, and a floor that says nothing cannot be
      // told from a floor that works.
      notify(t('run_stop_gone'), 'warning');

      return host.Promise.resolve(false);
    }

    const minutes = bankedMinutes(elapsedSeconds(run, Date.now()));

    if (minutes === null) {
      notify(t('run_stop_unattended'), 'warning');

      return host.Promise.resolve(false);
    }

    const payload: Record<string, unknown> = {
      minutes: minutes,
      entry_date: dayOf(run.startedAtMs),
      note: null,
      // ⚠️ WHICH CLOCK THIS PRESS IS ABOUT, said back exactly as the
      // server spelt it. One run per admin means the start is the run's
      // whole identity, and without it a tab left open on Tuesday — or a
      // presence in a second window, or this drawer beside a stop pressed
      // elsewhere — banks a figure computed from Tuesday's start against
      // whatever run happens to be open now: the wrong task, the wrong
      // length, and nothing on the row to say a substitution happened.
      // The server refuses a mismatch in words and leaves the clock
      // going; a caller that sends nothing is still accepted, which is
      // what keeps Focus working.
      started_at: run.startedAt
    };

    // ⚠️ ABSENT, NEVER `block_id: null`, when the press did not come out of
    // a block. The key rides `TimeEntryRequest`'s existing `nullable`
    // rule either way — this is about the sentence the request makes, which
    // is "I am not telling you about a block" rather than "there is no
    // block".
    if (blockId) {
      payload.block_id = blockId;
    }

    return post('/timer/stop', payload).then(function () {
      settle(null);
      refreshDay();

      return true;
    }).catch(function (error: Error | null) {
      notify(error && error.message ? error.message : t('save_failed'));

      return false;
    });
  }

  /**
   * Throw the clock away, writing nothing.
   */
  function discard(): Promise<boolean> {
    return post('/timer/discard').then(function () {
      settle(null);
      refreshDay();

      return true;
    }).catch(function (error: Error | null) {
      notify(error && error.message ? error.message : t('save_failed'));

      return false;
    });
  }

  /**
   * Start the clock on one task, taking the answer as the truth.
   *
   * @param node The cluster pressed, for the title.
   */
  function start(taskId: number, node: Element | null): Promise<void> {
    return post('/items/' + taskId + '/timer/start').then(function (body) {
      settle(runFrom(body.timer, Date.now()));
      nameFrom(node);
      refreshDay();
    }).catch(function (error: Error | null) {
      notify(error && error.message ? error.message : t('save_failed'));
    });
  }

  /**
   * Ask before one clock is stopped so another can start.
   *
   * ⚠️ THE COST IS NAMED, WHICH IS THE WHOLE POINT OF ASKING. "Stop the other
   * clock?" without the minutes is the same press with the consequence left
   * out: the run being stopped is about to become a row in the table a funder
   * reads, and this is the only moment the reader is shown what that row will
   * say. `askAboutSeriesStop()` in web/menu/row.ts is the pattern — a question
   * whose small print states the thing the reader cannot see.
   *
   * ⚠️ AND A RUNAWAY CLOCK IS NOT SWAPPED EITHER. There is no figure to name,
   * so the question cannot be honestly asked; the same refusal {@see stop()}
   * gives, said before anything is stopped rather than after.
   *
   * ⚠️ THE TITLE IN IT IS THE PRESENCE'S, which is the server's — redacted
   * where the reader has lost sight of the task. This file never names a task
   * from anything but words the server already drew.
   */
  function askAboutSwap(): Promise<boolean> {
    const minutes = bankedMinutes(elapsedSeconds(run, Date.now()));

    if (minutes === null) {
      notify(t('run_stop_unattended'), 'warning');

      return host.Promise.resolve(false);
    }

    const title = (presence as Element).querySelector('[data-run-title]');
    const body = t('run_swap_body', {
        title: title && title.textContent !== null ? title.textContent : '',
        amount: amountSaid(minutes)
      });

    // ⚠️ THE PRODUCT'S OWN WINDOW WHERE THERE IS ONE, and the browser's
    // where there is not. confirm-dialog.js is not on every page that draws
    // a clock, and a swap that silently did nothing on those would be the
    // worse failure by a distance — a reader pressing ▶ and getting no
    // answer at all.
    if (host.TasksConfirm && host.TasksConfirm.ask) {
      return host.TasksConfirm.ask({
        title: t('run_swap_title'),
        body: [body],
        confirm: t('run_swap_confirm'),
        icon: 'fa-stopwatch'
      });
    }

    return host.Promise.resolve(host.confirm(body));
  }

  /**
   * A length in the words this product says lengths in.
   *
   * ⚠️ `agendaCalc.durationLabel()` AND NOT A SECOND SPELLING. It is the one
   * place in the browser that turns minutes into "1h30", in the reader's own
   * language, off the same unit keys `DurationLabel` uses on the server —
   * planner.js's `said()` borrows it for exactly this reason.
   *
   * ⚠️ THE UNITS ARE HANDED IN NOW, AND THEY ARE THE SAME TWO KEYS. The
   * version of this function that lived in `agenda.js` resolved
   * `duration_unit_hour`/`duration_unit_minute` through a `t()` shim of its
   * own (`agenda.js:601,607`); the Tier A port calls no translator at all —
   * `agendaCalc.ts`'s own docblock says why — so its caller supplies them.
   * `duration_unit_minute` below is the same key, read the same way, which is
   * what keeps the label and the floor under it saying one thing.
   *
   * ⚠️ AND THE BARE NUMBER STAYS AS THE FLOOR, though nothing can reach it
   * today. It used to catch a page that had loaded this file without
   * `agenda.js`; with an import there is no such page, and the only remaining
   * way to an empty label is a non-positive or non-finite `minutes` —
   * `bankedMinutes()` answers `Math.max(1, …)` or `null`, and the one caller
   * returns early on `null`. Kept rather than dropped: deleting it would make
   * this function answer `''` for a length, which is the one thing the
   * sentence it goes into cannot take.
   */
  function amountSaid(minutes: number): string {
    const label = durationLabel(minutes, {
      hour: t('duration_unit_hour'),
      minute: t('duration_unit_minute')
    });

    return label || (minutes + t('duration_unit_minute'));
  }

  /**
   * One press of ▶, wherever it came from.
   *
   * @param node The cluster pressed.
   */
  function pressedStart(node: Element): void {
    const taskId = idOf(node, 'data-run-task');

    if (taskId === 0) {
      return;
    }

    // Nothing running: straight through, no question to ask.
    if (run === null) {
      wire(start(taskId, node));

      return;
    }

    // Already running here. The ▶ is hidden on that chip, so this is a
    // press that raced a repaint; doing nothing is the honest answer.
    if (run.taskId === taskId) {
      return;
    }

    wire(askAboutSwap().then(function (agreed) {
      if (!agreed) {
        return null;
      }

      // ⚠️ SEQUENCED. See the file head: fired together, the start would
      // meet the old run's unique key and be refused.
      //
      // ⚠️ AND THE SWAP'S STOP CARRIES NO BLOCK. The reader is pressing ▶
      // on THIS block; the clock being stopped was started somewhere else
      // and this cluster's `data-run-block` says nothing true about it.
      // The service would refuse it anyway — a block whose task is not the
      // run's is a 404 — and being refused is not the same as not asking.
      return stop(null).then(function (stopped) {
        return stopped ? start(taskId, node) : null;
      });
    }));
  }

  /**
   * Hold the page while one press is on the wire.
   *
   * ⚠️ ONE AT A TIME, AND IT IS THE UNIQUE KEY THIS PROTECTS. Two ▶ presses a
   * moment apart both pass the client's "nothing is running" test and the
   * second is refused by the server — which is correct, and reads to the
   * reader as the product refusing something they plainly may do.
   */
  function wire(flight: Promise<unknown>): void {
    busy = true;

    flight.then(function () {
      busy = false;
    }, function () {
      busy = false;
    });
  }

  document.addEventListener('click', function (event) {
    // ⚠️ `closest` IS READ AS A FEATURE DETECT, which `lib.dom` declares
    // impossible — it puts `closest` on every `Element`. The runtime
    // guarantee is the opposite: a delegated listener's `target` is whatever
    // was pressed, including a text node's parent in older engines and the
    // document itself.
    const target = event.target as (Element & { closest?: Element['closest'] }) | null;

    if (busy || !target || !target.closest) {
      return;
    }

    const press = target.closest(
      '[data-run-start], [data-run-stop], [data-run-discard]'
    );

    if (!press) {
      return;
    }

    const node = press.closest('[data-run-chip]');

    if (press.hasAttribute('data-run-start')) {
      if (node) {
        pressedStart(node);
      }

      return;
    }

    if (press.hasAttribute('data-run-discard')) {
      wire(discard());

      return;
    }

    // ⚠️ THE BLOCK COMES OFF THE CLUSTER, AND ONLY OFF A CLUSTER. A stop
    // pressed in the presence has no `[data-run-chip]` above it and so
    // sends nothing — which is right: the presence is the page's chrome and
    // is not standing inside any planned hour.
    wire(stop(node ? idOf(node, 'data-run-block') || null : null));
  });

  // ⚠️ THE PAGE'S OWN ANSWER, READ ONCE. The three attributes are the server's
  // `openRunFacts()`, so a page that loaded with a clock going draws it before
  // anything is pressed — and a page that loaded without one has an empty
  // presence sitting `hidden`, ready for the first ▶.
  //
  // ⚠️ THE TITLE IS READ BACK OFF THE ELEMENT rather than out of a fourth
  // attribute. Blade has already written the server's words — redaction and
  // all — into `[data-run-title]`, and a title stamped a second time as an
  // attribute would be the same string in two places, free to disagree. Read
  // this way the first paint writes back exactly what is already there, and
  // {@see rename()} has a title on the very first settle rather than a null it
  // would have to treat as "clear the name the server just drew".
  settle(runFrom({
    task_id: presence.getAttribute('data-run-task'),
    started_at: presence.getAttribute('data-run-started'),
    elapsed_seconds: presence.getAttribute('data-run-elapsed'),
    title: presenceTitle ? presenceTitle.textContent : null
  }, Date.now()));

  // ⚠️ AND AGAIN WHENEVER THE SERVER REDRAWS THE VIEW — see refound(). The
  // same contract agenda.js, the list's folded sections and the board's
  // pickers all put their own state back on: `tasks:view-redrawn` bubbles
  // from the root that was swapped, and a file that owns a piece of state
  // listens for it where that state is already defined.
  //
  // ⚠️ AND ONLY FOR A REDRAW THAT COULD HAVE TAKEN THE PRESENCE WITH IT.
  // This file has no root of its own — a cluster is drawn on the agenda's
  // chips AND on the front page's rows — so the test is against the presence,
  // which is the one element it cannot work without. On the product's front
  // page that element is inside `.tasks-home` and every swap moves it; on a
  // board it is not drawn at all, and home-live.js swaps that page on every
  // task update, so an unguarded listener re-queried the document and
  // repainted every cluster for redraws that had touched nothing of ours.
  document.addEventListener('tasks:view-redrawn', function (event) {
    const root = (event as CustomEvent<{ root?: Element | null } | null>).detail?.root;

    if (!root || !root.querySelector) {
      return;
    }

    // ⚠️ THE TEST IS AGAINST THE FRESH MARKUP AND THE OLD NODE, NEVER
    // `root.contains(presence)`. The event is dispatched AFTER the swap has
    // written `innerHTML`, so a presence that WAS inside that root is
    // already detached by the time this runs and the obvious test answers
    // false in precisely the case it exists to catch.
    //
    // So: ours if the answer drew either of the two things this file
    // paints, or if the swap has just taken our presence off the page.
    if (!root.querySelector('[data-run-presence], [data-run-chip]')
      && document.contains(presence)) {
      return;
    }

    refound();
  });

  // ⚠️ PAST THE DOM GUARD, so a page with no presence exports the pure half
  // and none of these — the shape planner.js's `book` and `planNextSlot`
  // already ship in. Every caller reads them at press time and guards.
  //
  // ⚠️ AND THE OBJECT IS THE ONE PUBLISHED ABOVE, which is why this reads it
  // back off the host rather than closing over a local: one publisher, one
  // object, and `web/seams.ts`'s `runChip()` answers the same thing before
  // and after this line.
  const published = host.TasksRunChip as NonNullable<RunChipHost['TasksRunChip']>;

  published.stop = stop;
  published.discard = discard;
  published.sync = sync;
  published.rescan = rescan;

  // ⚠️ HOW A RENAME USED TO REACH THE CLOCK. task-drawer.js patched every
  // drawing of a renamed task it could find by attribute, and the play
  // clusters were among them — but the name in the bar was this file's
  // alone. Round 5 (2026-09-18) deleted task-drawer.js, and `renamed` has had
  // no caller since; still published, unchanged, for the same reason
  // `rescan`/`sync`/`stop`/`discard` are. See renamed()'s own docblock.
  published.renamed = renamed;
}

/** One `app.partials.run-chip`, with its four parts already found. */
interface Cluster {
  node: Element;
  taskId: number;
  clock: Element | null;
  start: Element | null;
  stop: Element | null;
  discard: Element | null;
}

/**
 * What {@see post} resolves to — this application's own answer shape.
 *
 * `timer` is the start endpoint's run payload; `/timer/stop` and
 * `/timer/discard` answer with neither, which is why it is optional.
 */
interface StopAnswer {
  success?: unknown;
  error?: unknown;
  message?: unknown;
  timer?: RunPayload | null;
}
