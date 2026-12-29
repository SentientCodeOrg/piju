/**
 * The timer, where the day is.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-run-chip.test.mjs`, ASSERTION FOR ASSERTION,
 * and that file is gone. It ran `resources/js/app/run-chip.js` through
 * `new Function("window", "document", source)` against a hand-made window and a
 * hand-made DOM (`tests/js/helpers/dom.mjs`), once per `mount()`, which is what
 * gave every test its own module instance.
 *
 * Node cannot import TypeScript and there is no IIFE left to hand a window to,
 * so the mechanism is different here and the difference is worth stating: jsdom
 * is the document, and each `mount()` makes a FRESH one
 * (`document.implementation.createHTMLDocument()`), stubs it as `document`, and
 * re-evaluates the module with `vi.resetModules()`. That last part is not
 * tidiness — this module binds two delegated listeners on the document it is
 * given, so a second evaluation over the SAME document would leave the previous
 * test's instance listening, and its `pressedStart()` would post a second time
 * for every press. One document per instance is the browser's own arrangement,
 * restated.
 *
 * ⚠️ THE FAKE CLOCK IS VITEST'S, NOT A `Date` PASSED AS A PARAMETER. The old
 * harness shadowed `Date` for the file under test alone, because `new Function`
 * bodies see the real realm; `vi.useFakeTimers()` fakes `Date` and
 * `setInterval` together for the test, which is the same guarantee said once.
 *
 * ⚠️ ONE ASSERTION COULD NOT BE TRANSLATED LITERALLY, AND IT IS SAID WHERE IT
 * LIVES: "a control on a cluster built after load works without being re-bound"
 * proved the press reached the wire by letting the fixture THROW at an
 * unanswered path and catching it out of `fire()`. jsdom does not let a
 * listener's exception out of `dispatchEvent` — it reports it to the window
 * instead — so the same fact is asserted the positive way, against the path
 * that was actually written to.
 *
 * ⚠️ AND THE SEVEN MARKUP QUESTIONS ARE STILL HERE, about `RunPresence.tsx`,
 * `RunChip.tsx`, `MineAgendaBlock.tsx` and `AgendaHost.tsx`. They were in the
 * deleted file and are about the same feature from the React side; moving them
 * would have been a second change wearing this one's clothes.
 */

import { afterEach, beforeAll, expect, it, vi } from 'vitest';

import taskTimeServiceSource from '../../../../app/Services/TaskTimeService.php?raw';
import mineAgendaBlockSource from '../../../../packages/ui/components/app/mine/MineAgendaBlock.tsx?raw';
import runChipComponentSource from '../../../../packages/ui/components/app/run/RunChip.tsx?raw';
import runPresenceSource from '../../../../packages/ui/components/app/run/RunPresence.tsx?raw';
import agendaHostSource from '../app/mine/AgendaHost.tsx?raw';
import source from '../runChip.ts?raw';

// The module's own pure half, imported once. This evaluation meets an empty
// document, so its DOM guard fires and nothing is bound — the shape
// `web/__tests__/seams.test.ts` depends on, and the shape plan-close.js,
// plan-ai.js and planner.js already ship.
import { RUNAWAY_SECONDS, bankedMinutes, dayOf, elapsedSeconds, faceOf, runFrom } from '../runChip';

// ⚠️ THE CODE WITHOUT ITS COMMENTS, for the "this never appears" assertions
// below. The file's own docblocks NAME the attributes it refuses to use — that
// is what makes them readable — so a bare grep over the source would fail on the
// prose that states the rule.
const stripComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');

const code = stripComments(source);

// ⚠️ THE CODE WITHOUT ITS COMMENTS, same reason and same shape as `code`
// above: both files' own docblocks NAME the attributes and components they
// compare themselves against in prose (`RunPresence.tsx` says "like
// `RunChip`'s" of itself), so a bare grep for "RunChip" or "runStart" over
// the raw file would fail on the sentence that explains the rule rather than
// on real code.
const runPresenceCode = stripComments(runPresenceSource);
const runChipCode = stripComments(runChipComponentSource);

// ⚠️ THE SERVICE'S OWN THRESHOLD, read out of the PHP rather than retyped here.
// Past it the server proposes no figure at all, and a browser that banked one
// anyway would be the single door in this file that files a plausible lie.
// Pinned the way tests/js/tasks-plan-close.test.mjs pins NOTE_MAX: against the
// thing that will actually judge it.
//
// ⚠️ READ THROUGH VITE'S `?raw`, NOT `node:fs`. This program's `types` is
// `vite/client` alone, so `node:fs` typechecks nowhere — `web/liveSave.ts`'s own
// test states the same constraint.
const RUNAWAY_HOURS = Number(
  /public const RUNAWAY_HOURS = (\d+);/.exec(taskTimeServiceSource)?.[1]
);

/**
 * The real English strings, as `lang/en/app.php` writes them.
 *
 * ⚠️ IMPORTED AT RUN TIME, BECAUSE THE MODULE IS GENERATED AND GITIGNORED —
 * `web/__tests__/liveSave.test.ts`'s own reason, and the same shape.
 */
let english: ((key: string, params?: Record<string, string | number>) => string) | undefined;

beforeAll(async () => {
  await import('../../lang/store.js');
  await import('../../lang/en.js');

  english = (globalThis as unknown as { PijuT?: typeof english }).PijuT;
});

// ---------------------------------------------------------------- the fixture
//
// ⚠️ THE ACTING HALF IS MOUNTED, NOT READ. Everything past the DOM guard — the
// delegated press, the sequence a swap fires its two writes in, what a settle
// leaves on screen, what a refusal says out loud — used to be pinned by regular
// expressions over the source string, which is the code read aloud rather than
// run. Both bugs the review rounds found lived there and matched every pattern
// the file already had.
//
// The page below is what the two Blade partials drew, in the arrangement the
// planner put them in: one presence carrying the run, and a cluster per
// task-backed block.

const STARTED_AT = '2026-08-28T08:35:00Z';
const STARTED_MS = Date.parse(STARTED_AT);
const NOW = STARTED_MS + 1500000; // Twenty-five minutes in.

/** The day a run begun at STARTED_MS belongs to, in whatever zone this runs in. */
const startedOn = (() => {
  const at = new Date(STARTED_MS);
  const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
})();

interface Answer {
  ok?: boolean;
  status?: number;
  unparsable?: boolean;
  body?: unknown;
}

type Route = Answer | ((call: Call) => Answer | Promise<Answer>);

interface Call {
  url: string;
  path: string;
  method: string;
  body: Record<string, unknown> | null;
}

/**
 * The transport, recording what was written where.
 *
 * ⚠️ AN UNANSWERED PATH THROWS, which is `tests/js/helpers/dom.mjs`'s own rule:
 * a fixture that silently answered every url would let a test pass over a write
 * to an endpoint nobody meant.
 */
function createFetch(routes: Record<string, Route>) {
  const calls: Call[] = [];

  const stub = (url: string, init: RequestInit = {}): Promise<Response> => {
    const whole = String(url);
    const path = whole.split('?')[0] ?? whole;
    const route = Object.prototype.hasOwnProperty.call(routes, whole) ? routes[whole] : routes[path];

    if (route === undefined) {
      throw new Error(`the page asked for ${whole}, which this fixture does not answer`);
    }

    const call: Call = {
      url: whole,
      path: path,
      method: (init.method || 'GET').toUpperCase(),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : null
    };

    calls.push(call);

    return Promise.resolve(typeof route === 'function' ? route(call) : route).then((answer) => ({
      ok: answer.ok !== false,
      status: answer.status || (answer.ok === false ? 422 : 200),
      json: () =>
        answer.unparsable
          ? Promise.reject(new SyntaxError('Unexpected token < in JSON'))
          : Promise.resolve(answer.body)
    } as unknown as Response));
  };

  return {
    fetch: stub,
    calls,
    /** The paths that were written to, in order. */
    paths: (method = 'POST'): string[] =>
      calls.filter((one) => one.method === method).map((one) => one.path)
  };
}

/** A promise nobody resolves until a test says so. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });

  return { promise, resolve };
}

/** Let every pending microtask land. */
async function flush(turns = 32): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

interface ChipSpec {
  task: number;
  block?: number | null;
  title?: string;
}

interface RunSpec {
  task: number;
  title?: string | null;
  said?: string;
  startedAt?: string;
  elapsed?: number | null;
}

interface Note {
  message: string;
  status: string;
  pos?: string;
  timeout?: number;
}

interface Said {
  key: string;
  params: Record<string, string | number> | null;
}

interface Question {
  title: string;
  body: string[];
  confirm: string;
  icon: string;
}

/** One `app.partials.run-chip`: four controls, three of them hidden. */
function clusterFor(doc: Document, { task, block = null, title = '' }: ChipSpec): HTMLElement {
  const node = doc.createElement('div');

  node.className = 'tasks-run-chip';
  node.setAttribute('data-run-chip', '');
  node.setAttribute('data-run-task', String(task));

  if (block !== null) {
    node.setAttribute('data-run-block', String(block));
  }

  node.setAttribute('data-run-title-said', title);

  const start = doc.createElement('button');
  const glyph = doc.createElement('i');

  glyph.className = 'fas fa-play';
  start.setAttribute('data-run-start', '');
  start.appendChild(glyph);

  const clock = doc.createElement('span');

  clock.className = 'tasks-run-clock';
  clock.setAttribute('data-run-clock', '');
  clock.hidden = true;

  const stop = doc.createElement('button');

  stop.setAttribute('data-run-stop', '');
  stop.hidden = true;

  const discard = doc.createElement('button');

  discard.setAttribute('data-run-discard', '');
  discard.hidden = true;

  node.append(start, clock, stop, discard);

  return node;
}

/**
 * One `app.partials.run-presence` as the server draws it.
 *
 * `run` absent means a page it has not been told about a clock on: everything
 * there, and hidden.
 */
function presenceFor(doc: Document, run?: RunSpec | null) {
  const title = doc.createElement('span');

  title.className = 'tasks-run-title';
  title.setAttribute('data-run-title', '');

  const face = doc.createElement('span');

  face.className = 'tasks-run-clock';
  face.setAttribute('data-run-clock', '');

  const stop = doc.createElement('button');

  stop.setAttribute('data-run-stop', '');

  const discard = doc.createElement('button');

  discard.setAttribute('data-run-discard', '');

  if (run) {
    title.textContent = run.title === undefined ? 'Alpha' : run.title;
    face.textContent = run.said || '25m';
  }

  const node = doc.createElement('div');

  node.className = 'tasks-run-presence';
  node.setAttribute('data-run-presence', '');
  node.hidden = !run;

  if (run) {
    node.setAttribute('data-run-task', String(run.task));
    node.setAttribute('data-run-started', run.startedAt || STARTED_AT);
    node.setAttribute('data-run-elapsed', String(run.elapsed === undefined ? 1500 : run.elapsed));
  }

  node.append(title, face, stop, discard);

  return { node, title, face, stop, discard };
}

/** Press a control the way a reader does: on the glyph inside it. */
function press(button: Element): void {
  const target = button.firstElementChild ?? button;

  target.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
}

interface MountOptions {
  run?: RunSpec | null;
  chips?: ChipSpec[];
  agree?: boolean | null;
  routes?: Record<string, Route>;
}

interface LiveHalf {
  RUNAWAY_SECONDS: number;
  runFrom: typeof runFrom;
  elapsedSeconds: typeof elapsedSeconds;
  faceOf: typeof faceOf;
  bankedMinutes: typeof bankedMinutes;
  dayOf: typeof dayOf;
  stop?: (blockId: number | null) => Promise<boolean>;
  discard?: () => Promise<boolean>;
  sync?: (payload: unknown) => void;
  rescan?: () => void;
  renamed?: (taskId: unknown, words: string) => boolean;
}

function host(): { TasksRunChip?: LiveHalf } & Record<string, unknown> {
  return window as unknown as { TasksRunChip?: LiveHalf } & Record<string, unknown>;
}

/**
 * Evaluate the module afresh over a page that draws a presence and some
 * clusters.
 *
 * @param agree The swap question's answer, or the absence of confirm-dialog.js
 *        when `null`.
 * @param routes Answers overriding the working ones.
 */
async function mount({
  run = null,
  chips = [{ task: 9, block: 4, title: 'Beta' }],
  agree = true,
  routes = {}
}: MountOptions = {}) {
  const doc = document.implementation.createHTMLDocument('run chip');

  vi.stubGlobal('document', doc);

  const presence = presenceFor(doc, run);
  const clusters = chips.map((one) => clusterFor(doc, one));

  doc.body.appendChild(presence.node);
  clusters.forEach((one) => doc.body.appendChild(one));

  const working: Record<string, Route> = {
    '/timer/stop': { body: { success: true } },
    '/timer/discard': { body: { success: true } }
  };

  chips.forEach((one) => {
    working[`/items/${one.task}/timer/start`] = {
      body: {
        success: true,
        // ⚠️ THE START ENDPOINT ANSWERS WITH A RUN AND NO WORDS —
        // TaskController::startTimer(). Which is why the title has to come off
        // the chip that was pressed.
        timer: { task_id: one.task, started_at: '2026-08-28T09:00:00Z', elapsed_seconds: 0 }
      }
    };
  });

  const net = createFetch({ ...working, ...routes });
  const notes: Note[] = [];
  const said: Said[] = [];
  const questions: Question[] = [];
  const refreshed: true[] = [];

  vi.stubGlobal('fetch', net.fetch);

  // ⚠️ NO `TasksAgenda` STUB ANY MORE, AND THAT IS AN IMPROVEMENT. This
  // fixture used to seed `{ durationLabel: (minutes) => `${minutes}m` }` onto
  // the window, so the swap question's amount was this file's own arithmetic
  // agreeing with itself. `amountSaid()` imports
  // `ui/app/mine/agendaCalc.ts`'s `durationLabel` now and composes the units
  // from `duration_unit_hour`/`duration_unit_minute` through `web/t.ts` — and
  // the REAL `js` group is loaded above, where those two keys are 'h' and 'm'.
  // So the `'25m'` asserted below is the product's own answer end to end.
  //
  // ⚠️ THE TOAST IS `TasksFlash.say`, AND THIS MODULE READS NOTHING ELSE OFF
  // UIkit. Flattened so `pos` and `timeout` can be asserted beside the
  // sentence.
  host().TasksFlash = {
    say: (message: string, status: string, options: { pos: string; timeout: number }) =>
      notes.push({ message, status, ...options })
  };
  host().TasksPlanner = { refreshHead: () => refreshed.push(true) };

  if (agree === null) {
    delete host().TasksConfirm;
    vi.stubGlobal('confirm', () => true);
  } else {
    host().TasksConfirm = {
      ask(question: Question) {
        questions.push(question);

        return Promise.resolve(agree);
      }
    };
  }

  // ⚠️ THE RECORDER WRAPS THE REAL ENGLISH ONE, so assertions about what a
  // reader sees keep working alongside assertions about which keys were
  // reached for. `web/t.ts` reads `PijuT` at CALL time, so this stays
  // installed for the whole test rather than only around the evaluation the
  // old `new Function` harness had to wrap.
  vi.stubGlobal('PijuT', (key: string, params?: Record<string, string | number>) => {
    said.push({ key, params: params ?? null });

    return english ? english(key, params) : key;
  });

  vi.useFakeTimers();
  vi.setSystemTime(NOW);

  vi.resetModules();

  await import('../runChip');

  const find = (taskId: number): HTMLElement =>
    doc.querySelector(`[data-run-chip][data-run-task="${taskId}"]`) as HTMLElement;

  return {
    document: doc,
    net,
    notes,
    said,
    questions,
    refreshed,
    api: host().TasksRunChip as LiveHalf,
    presence: presence.node,
    /** What the presence is calling the run. */
    title: (): string | null => presence.title.textContent,
    /** The presence's clock face. */
    face: (): string | null => presence.face.textContent,
    chip: find,
    /** The four parts of one cluster, by the attribute the server drew. */
    part: (taskId: number, which: string): HTMLElement =>
      find(taskId).querySelector(`[data-run-${which}]`) as HTMLElement,
    /** Press one control on a cluster, as a reader would: on the glyph inside it. */
    press(taskId: number, which: string): void {
      press(find(taskId).querySelector(`[data-run-${which}]`) as Element);
    },
    /** Press one of the presence's own two verbs. */
    pressPresence(which: string): void {
      press(which === 'stop' ? presence.stop : presence.discard);
    },
    /** How many repaints are pending. */
    pending: (): number => vi.getTimerCount(),
    /** Let the ticker run. */
    advance: (ms: number): void => { vi.advanceTimersByTime(ms); },
    /** The keys this page was asked to translate. */
    keys: (): string[] => said.map((one) => one.key)
  };
}

type Page = Awaited<ReturnType<typeof mount>>;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();

  const win = host();

  delete win.TasksFlash;
  delete win.TasksPlanner;
  delete win.TasksConfirm;
});

// -------------------------------------------------------------------- the guard

it('the pure half is exported even with no presence on the page', async () => {
  const doc = document.implementation.createHTMLDocument('empty');

  vi.stubGlobal('document', doc);
  vi.resetModules();
  await import('../runChip');

  const chip = host().TasksRunChip as LiveHalf;

  expect(typeof chip.runFrom).toBe('function');
  expect(typeof chip.elapsedSeconds).toBe('function');
  expect(typeof chip.faceOf).toBe('function');
  expect(typeof chip.bankedMinutes).toBe('function');
  expect(typeof chip.dayOf).toBe('function');
});

it('the acting half is NOT exported without one', async () => {
  // stop/discard/sync/rescan live past the DOM guard, planner.js's own shape
  // for `book`. A page with no clock to draw offers no verbs to press.
  const doc = document.implementation.createHTMLDocument('empty');

  vi.stubGlobal('document', doc);
  vi.resetModules();
  await import('../runChip');

  const chip = host().TasksRunChip as LiveHalf;

  expect(chip.stop).toBeUndefined();
  expect(chip.discard).toBeUndefined();
  expect(chip.sync).toBeUndefined();
  expect(chip.rescan).toBeUndefined();
  expect(chip.renamed).toBeUndefined();
});

it('and IS exported the moment a presence is there to draw', async () => {
  const page = await mount();

  expect(typeof page.api.stop).toBe('function');
  expect(typeof page.api.discard).toBe('function');
  expect(typeof page.api.sync).toBe('function');
  expect(typeof page.api.rescan).toBe('function');
});

// ---------------------------------------------------------------- reading a run

it('a payload without both a task and a start is not a run', () => {
  expect(runFrom(null)).toBeNull();
  expect(runFrom({})).toBeNull();
  expect(runFrom({ task_id: 7 })).toBeNull();
  expect(runFrom({ started_at: '2026-08-28T09:00:00+00:00' })).toBeNull();
  // A start nobody can parse is not repaired into "now": that would be a clock
  // counting from the moment the page happened to load.
  expect(runFrom({ task_id: 7, started_at: 'some day' })).toBeNull();
  expect(runFrom({ task_id: 0, started_at: '2026-08-28T09:00:00+00:00' })).toBeNull();
});

it('the task id is read as a number, however the attribute spelt it', () => {
  // The presence carries it as an HTML attribute, so it arrives as a string.
  const run = runFrom({ task_id: '42', started_at: '2026-08-28T09:00:00Z' });

  expect(run?.taskId).toBe(42);
  expect(run?.startedAtMs).toBe(Date.parse('2026-08-28T09:00:00Z'));
});

it('the skew is the two clocks measured against each other, not zero by faith', () => {
  const startedAt = '2026-08-28T09:00:00Z';
  const startedAtMs = Date.parse(startedAt);
  // The browser is a full minute behind the server: it thinks 600s have passed
  // where the server measured 660.
  const now = startedAtMs + 600000;
  const run = runFrom({ task_id: 3, started_at: startedAt, elapsed_seconds: 660 }, now);

  expect(run?.skewMs).toBe(60000);
  // And the reading corrects for it, which is the whole point: a stop pressed
  // this instant banks eleven minutes, not ten.
  expect(elapsedSeconds(run, now)).toBe(660);
  expect(bankedMinutes(elapsedSeconds(run, now))).toBe(11);
});

it('a payload with no elapsed reads as no skew, never as broken', () => {
  const startedAt = '2026-08-28T09:00:00Z';
  const now = Date.parse(startedAt) + 300000;
  const run = runFrom({ task_id: 3, started_at: startedAt }, now);

  expect(run?.skewMs).toBe(0);
  expect(elapsedSeconds(run, now)).toBe(300);
});

it('an ABSENT elapsed attribute is absence, not a server that measured nought', () => {
  // ⚠️ `Number(null)` IS 0 AND SO IS `Number('')`, and `getAttribute()` answers
  // null for an attribute the server did not draw — which is exactly how the
  // page-load read spells "no elapsed". Read as nought it is a skew of minus
  // the whole run: the face freezes at 0:00 for ever and a one-press stop banks
  // one minute for the afternoon.
  const startedAt = '2026-08-28T09:00:00Z';
  const now = Date.parse(startedAt) + 3600000;

  for (const said of [null, undefined, '']) {
    const run = runFrom({ task_id: 3, started_at: startedAt, elapsed_seconds: said }, now);

    expect(run?.skewMs, String(said)).toBe(0);
    expect(elapsedSeconds(run, now), String(said)).toBe(3600);
    expect(bankedMinutes(elapsedSeconds(run, now)), String(said)).toBe(60);
  }
});

it('the run keeps the start as the server spelt it, which is its identity', () => {
  // One clock per person, so `started_at` names the run — and the stop sends it
  // back so a tab left open on last Tuesday cannot bank its stale figure
  // against whatever is running now.
  const run = runFrom({ task_id: 3, started_at: '2026-08-28T09:00:00+02:00' });

  expect(run?.startedAt).toBe('2026-08-28T09:00:00+02:00');
});

it('the title rides with the run, and its absence is null rather than empty', () => {
  // ⚠️ THE TWO ARE DIFFERENT ANSWERS. '' is a title the server sent; null is a
  // payload carrying none — the start endpoint's, which answers with a run and
  // no words — and only the second lets the pressed chip's own name stand.
  expect(runFrom({ task_id: 3, started_at: '2026-08-28T09:00:00Z', title: 'The appeal' })?.title)
    .toBe('The appeal');
  expect(runFrom({ task_id: 3, started_at: '2026-08-28T09:00:00Z', title: '' })?.title).toBe('');
  expect(runFrom({ task_id: 3, started_at: '2026-08-28T09:00:00Z' })?.title).toBeNull();
});

it('the elapsed is derived from the start, never accumulated', () => {
  const startedAtMs = Date.parse('2026-08-28T09:00:00Z');
  const run = { startedAtMs: startedAtMs, skewMs: 0 };

  // A tab asleep for two hours comes back saying two hours, because nothing was
  // counting — focus-timer.js's rule about its own deadline.
  expect(elapsedSeconds(run, startedAtMs + 7200000)).toBe(7200);
  expect(elapsedSeconds(null, Date.now())).toBe(0);
});

it('a start in the future reads as nought, never as a countdown', () => {
  const startedAtMs = Date.parse('2026-08-28T09:00:00Z');

  expect(elapsedSeconds({ startedAtMs: startedAtMs, skewMs: 0 }, startedAtMs - 5000)).toBe(0);
});

// --------------------------------------------------------------------- the face

it('hours appear only when there are any', () => {
  // "0:04:11" reads as four hours to anybody scanning — task-drawer.js's rule
  // for the same face on the same screen.
  expect(faceOf(0)).toBe('0:00');
  expect(faceOf(9)).toBe('0:09');
  expect(faceOf(251)).toBe('4:11');
  expect(faceOf(3599)).toBe('59:59');
  expect(faceOf(3600)).toBe('1:00:00');
  expect(faceOf(3661)).toBe('1:01:01');
  expect(faceOf(-40)).toBe('0:00');
});

// ----------------------------------------------------------------- what it banks

it('what a one-press stop writes is proposedMinutes(), rule for rule', () => {
  // Never nought: assertMinutes() refuses a claim of no time at all.
  expect(bankedMinutes(0)).toBe(1);
  expect(bankedMinutes(20)).toBe(1);
  // Rounded, not floored — this is a claim, not a clock face.
  expect(bankedMinutes(89)).toBe(1);
  expect(bankedMinutes(90)).toBe(2);
  expect(bankedMinutes(3600)).toBe(60);
});

it('past the runaway threshold it proposes nothing at all', () => {
  const runaway = RUNAWAY_HOURS * 3600;

  expect(RUNAWAY_SECONDS).toBe(runaway);
  // On the threshold is still a figure; past it is not.
  expect(bankedMinutes(runaway)).toBe(runaway / 60);
  expect(bankedMinutes(runaway + 1)).toBeNull();
  expect(bankedMinutes(runaway * 4)).toBeNull();
});

// ---------------------------------------------------------------------- the day

it("the entry date is the day the run BEGAN, in the reader's own zone", () => {
  // A run begun at 23:50 belongs to the evening it was worked in, not to the
  // ten minutes of the next day it spilled into.
  const local = new Date(2026, 7, 28, 23, 50, 0);

  expect(dayOf(local.getTime())).toBe('2026-08-28');
  expect(dayOf(new Date(2026, 0, 5, 0, 30, 0).getTime())).toBe('2026-01-05');
  // ⚠️ AND NOT `toISOString().slice(0, 10)`, which east of Greenwich names
  // yesterday for the first hours of every local morning.
  expect(/toISOString/.test(code)).toBe(false);
});

// -------------------------------------------------------------- the first paint

it('a page that loaded with a clock going draws it before anything is pressed', async () => {
  const page = await mount({ run: { task: 9 }, chips: [{ task: 9, block: 4, title: 'Beta' }] });

  expect(page.presence.hidden).toBe(false);
  // The server's words ("25m") become a ticking face as this file runs.
  expect(page.face()).toBe('25:00');
  expect(page.part(9, 'clock').textContent).toBe('25:00');
  expect(page.part(9, 'clock').hidden).toBe(false);
  expect(page.part(9, 'start').hidden, 'the ▶ goes away on the running chip').toBe(true);
  expect(page.part(9, 'stop').hidden).toBe(false);
  expect(page.part(9, 'discard').hidden).toBe(false);
  expect(page.chip(9).classList.contains('is-running')).toBe(true);
});

it('the ▶ stays pressable on every OTHER chip, which is what offers the swap', async () => {
  const page = await mount({
    run: { task: 9 },
    chips: [{ task: 9, block: 4, title: 'Beta' }, { task: 11, block: 5, title: 'Gamma' }]
  });

  expect(page.part(11, 'start').hidden).toBe(false);
  expect(page.part(11, 'clock').hidden).toBe(true);
  expect(page.part(11, 'stop').hidden).toBe(true);
  expect(page.chip(11).classList.contains('is-running')).toBe(false);
});

it('the face is repainted every second, and reads the server\'s clock not ours', async () => {
  // The presence says the server had measured 1560s when it drew this, against
  // a start 1500s ago: a browser a minute slow, which must draw — and bank —
  // twenty-six minutes rather than twenty-five.
  const page = await mount({ run: { task: 9, elapsed: 1560 } });

  expect(page.face()).toBe('26:00');

  page.advance(1000);
  expect(page.face()).toBe('26:01');

  page.advance(59000);
  expect(page.face()).toBe('27:00');
  expect(page.part(9, 'clock').textContent).toBe('27:00');
});

it('a page with no run draws an empty presence, hidden, and every ▶ pressable', async () => {
  const page = await mount({ run: null });

  expect(page.presence.hidden).toBe(true);
  expect(page.part(9, 'start').hidden).toBe(false);
  expect(page.part(9, 'clock').hidden).toBe(true);
  // And nothing is ticking, so a sleeping page costs nothing.
  expect(page.pending()).toBe(0);
});

// ------------------------------------------------------------------- the press

it('a ▶ on an idle page starts straight through, with no question asked', async () => {
  const page = await mount({ run: null });

  page.press(9, 'start');
  await flush();

  expect(page.net.paths()).toEqual(['/items/9/timer/start']);
  expect(page.questions.length, 'there is no other clock to ask about').toBe(0);
  expect(page.presence.hidden).toBe(false);
  expect(page.chip(9).classList.contains('is-running')).toBe(true);
  // And the page's own head is re-asked, which is where the day's figures live.
  expect(page.refreshed.length).toBe(1);
});

it('the name beside the clock is taken off the chip that was pressed', async () => {
  // ⚠️ THE START ENDPOINT ANSWERS WITH A RUN AND NO WORDS, so the only honest
  // name for the task is the one the server already drew on the very chip the
  // reader pressed.
  const page = await mount({ run: null, chips: [{ task: 9, block: 4, title: 'Draft the appeal' }] });

  page.press(9, 'start');
  await flush();

  expect(page.title()).toBe('Draft the appeal');
});

it('a ▶ on the chip that is ALREADY running does nothing at all', async () => {
  // The ▶ is hidden there, so this is a press that raced a repaint.
  const page = await mount({ run: { task: 9 } });

  page.press(9, 'start');
  await flush();

  expect(page.net.paths()).toEqual([]);
  expect(page.questions.length).toBe(0);
});

// -------------------------------------------------------------------- the swap

it('the swap is sequenced: the start waits for the stop to land', async () => {
  // ⚠️ ONE RUN PER ADMIN IS A UNIQUE KEY. Fired together, the start would meet
  // the old run still open and be refused, leaving the reader on the very clock
  // they were trying to leave. The regex this replaces could see `stop(null)
  // .then(...)` in the source; it could not see whether anything awaited it.
  const gate = deferred<void>();
  const page = await mount({
    run: { task: 7 },
    chips: [{ task: 9, block: 4, title: 'Beta' }],
    routes: { '/timer/stop': () => gate.promise.then(() => ({ body: { success: true } })) }
  });

  page.press(9, 'start');
  await flush();

  expect(page.net.paths(), 'the start has not been fired').toEqual(['/timer/stop']);

  gate.resolve();
  await flush();

  expect(page.net.paths()).toEqual(['/timer/stop', '/items/9/timer/start']);
});

it('the swap\'s stop carries no block, and names the clock it is stopping', async () => {
  // ⚠️ THE READER IS PRESSING ▶ ON *THIS* BLOCK; the clock being stopped was
  // started somewhere else, and this cluster's `data-run-block` says nothing
  // true about it.
  const page = await mount({ run: { task: 7 }, chips: [{ task: 9, block: 4, title: 'Beta' }] });

  page.press(9, 'start');
  await flush();

  const stopped = page.net.calls[0];

  expect(Object.prototype.hasOwnProperty.call(stopped?.body ?? {}, 'block_id')).toBe(false);
  expect(stopped?.body?.started_at).toBe(STARTED_AT);
  expect(stopped?.body?.minutes).toBe(25);
  expect(stopped?.body?.entry_date).toBe(startedOn);
});

it('the swap question names the other task and what stopping it writes down', async () => {
  // ⚠️ THE COST IS NAMED, WHICH IS THE WHOLE POINT OF ASKING. The run being
  // stopped is about to become a row in the table a funder reads, and this is
  // the only moment the reader is shown what that row will say.
  const page = await mount({ run: { task: 7, title: 'The appeal' } });

  page.press(9, 'start');
  await flush();

  expect(page.questions.length).toBe(1);

  const body = page.said.find((one) => one.key === 'run_swap_body');

  expect(body?.params?.title, "the presence's title, which is the server's").toBe('The appeal');
  expect(body?.params?.amount, "durationLabel(), the module's one spelling").toBe('25m');
  expect(page.keys().filter((key) => key.startsWith('run_swap_')))
    .toEqual(['run_swap_body', 'run_swap_title', 'run_swap_confirm']);

  // ⚠️ AND BOTH UNIT KEYS WERE REACHED FOR, BY NAME. `agendaCalc.durationLabel`
  // takes its units as an argument rather than resolving them itself, so the
  // two `js`-group keys `agenda.js` used to read through its own `t()` shim
  // (`duration_unit_hour`, `duration_unit_minute`) are now this module's to
  // name — and a typo in either is a label that says the KEY back to the
  // reader, in every locale, which no assertion about the sentence would
  // catch on a 25-minute run whose hours are zero.
  expect(page.keys()).toContain('duration_unit_hour');
  expect(page.keys()).toContain('duration_unit_minute');
});

// ⚠️ AN HOUR AND A HALF, WHICH IS THE CASE THAT READS BOTH UNITS AT ONCE. The
// 25-minute run above never composes an hours half, so a swapped pair
// (`{ hour: t('duration_unit_minute'), minute: t('duration_unit_hour') }`)
// draws exactly the same `'25m'` there and a plainly wrong `'1m 30h'` here.
it('a swap of an hour and a half is said hours-first, in the reader\u2019s own units', async () => {
  const page = await mount({ run: { task: 7, title: 'The appeal', elapsed: 90 * 60 } });

  page.press(9, 'start');
  await flush();

  const body = page.said.find((one) => one.key === 'run_swap_body');

  expect(body?.params?.amount).toBe('1h 30m');
});

it('a swap the reader declines stops nothing and starts nothing', async () => {
  const page = await mount({ run: { task: 7 }, agree: false });

  page.press(9, 'start');
  await flush();

  expect(page.net.paths()).toEqual([]);
  expect(page.title(), 'the clock they kept is still named').toBe('Alpha');
  expect(page.chip(9).classList.contains('is-running')).toBe(false);
});

it('a swap whose stop is refused never starts the new clock', async () => {
  // Being refused is not the same as not asking — and a start fired anyway
  // would meet the old run's unique key.
  const page = await mount({
    run: { task: 7 },
    routes: { '/timer/stop': { ok: false, body: { error: 'That clock has moved on.' } } }
  });

  page.press(9, 'start');
  await flush();

  expect(page.net.paths()).toEqual(['/timer/stop']);
  expect(page.notes[0]?.message).toBe('That clock has moved on.');
  // ⚠️ THE CORNER AND THE DURATION, PINNED. `notify()` passed `pos` and took
  // UIkit's own 5000 by default; the shim would give bottom-center at 6000, so
  // both are stated at the call site — and a toast that moved corners is a
  // change a reader notices long before they notice a missing test.
  expect(page.notes[0]?.pos).toBe('bottom-right');
  expect(page.notes[0]?.timeout).toBe(5000);
});

it('a runaway clock is not swapped either, and is refused before anything stops', async () => {
  // ⚠️ THERE IS NO FIGURE TO NAME, so the question cannot be honestly asked.
  const page = await mount({
    run: {
      task: 7,
      startedAt: new Date(NOW - (RUNAWAY_HOURS + 1) * 3600000).toISOString(),
      elapsed: null
    }
  });

  page.press(9, 'start');
  await flush();

  expect(page.net.paths()).toEqual([]);
  expect(page.questions.length).toBe(0);
  expect(page.keys()).toContain('run_stop_unattended');
  expect(page.notes[0]?.status).toBe('warning');
});

it('a page without confirm-dialog.js still asks, through the browser\'s own window', async () => {
  // A swap that silently did nothing on those pages would be the worse failure
  // by a distance: a reader pressing ▶ and getting no answer at all.
  const page = await mount({ run: { task: 7 }, agree: null });

  page.press(9, 'start');
  await flush();

  expect(page.net.paths()).toEqual(['/timer/stop', '/items/9/timer/start']);
});

// -------------------------------------------------------------------- the stop

it('a stop pressed on a cluster carries its block; one in the presence does not', async () => {
  // The presence is the page's chrome and is standing inside no planned hour.
  const page = await mount({ run: { task: 9 }, chips: [{ task: 9, block: 4, title: 'Beta' }] });

  page.press(9, 'stop');
  await flush();

  expect(page.net.calls[0]?.body?.block_id).toBe(4);

  const second = await mount({ run: { task: 9 }, chips: [{ task: 9, block: 4, title: 'Beta' }] });

  second.pressPresence('stop');
  await flush();

  expect(
    Object.prototype.hasOwnProperty.call(second.net.calls[0]?.body ?? {}, 'block_id'),
    'absent, never block_id: null'
  ).toBe(false);
});

it('a stop names the clock it meant and the day that clock began', async () => {
  // Without the identity the server takes the figure and files it against
  // whatever is running NOW: the wrong task, the wrong length, no trace.
  const page = await mount({ run: { task: 9 } });

  page.press(9, 'stop');
  await flush();

  expect(page.net.calls[0]?.body).toEqual({
    minutes: 25,
    entry_date: startedOn,
    note: null,
    started_at: STARTED_AT,
    block_id: 4
  });
});

it('a settled stop puts the page back to idle and stops the ticking', async () => {
  const page = await mount({ run: { task: 9 } });

  page.press(9, 'stop');
  await flush();

  expect(page.presence.hidden).toBe(true);
  expect(page.part(9, 'start').hidden).toBe(false);
  expect(page.part(9, 'clock').hidden).toBe(true);
  expect(page.chip(9).classList.contains('is-running')).toBe(false);
  expect(page.pending(), 'nothing repaints a clock that is not running').toBe(0);
  expect(page.refreshed.length).toBe(1);
});

it('a stop with no clock left says so out loud rather than answering false in silence', async () => {
  // ⚠️ THE BUG THIS PINS. The reckoning drawer's Stop shipped inert: it handed
  // the press over, this branch resolved false, and nothing posted, nothing
  // changed and nothing was said — beside a Discard that worked. A floor that
  // says nothing cannot be told from a floor that works.
  const page = await mount({ run: null });

  const answered = await page.api.stop?.(null);

  expect(answered).toBe(false);
  expect(page.net.paths()).toEqual([]);
  expect(page.notes.length).toBe(1);
  expect(page.keys()).toContain('run_stop_gone');
  expect(page.notes[0]?.status).toBe('warning');
});

it('a runaway clock is refused in words and left running', async () => {
  // ⚠️ THE ALTERNATIVE EVERYBODY REACHES FOR is to cap it and offer the capped
  // figure, which produces a plausible number — and the same inattention that
  // left the timer running accepts a plausible number with one press.
  const page = await mount({
    run: {
      task: 9,
      startedAt: new Date(NOW - (RUNAWAY_HOURS + 1) * 3600000).toISOString(),
      elapsed: null
    }
  });

  const answered = await page.api.stop?.(null);

  expect(answered).toBe(false);
  expect(page.net.paths(), 'nothing is written').toEqual([]);
  expect(page.presence.hidden, 'and nothing is thrown away').toBe(false);
  expect(page.chip(9).classList.contains('is-running')).toBe(true);
  expect(page.keys()).toContain('run_stop_unattended');
});

it('a discard writes nothing, and works on a runaway clock the stop refuses', async () => {
  // Throwing a clock away writes nothing, so there is no number to be wrong
  // about.
  const page = await mount({
    run: {
      task: 9,
      startedAt: new Date(NOW - (RUNAWAY_HOURS + 1) * 3600000).toISOString(),
      elapsed: null
    }
  });

  const answered = await page.api.discard?.();

  expect(answered).toBe(true);
  expect(page.net.paths()).toEqual(['/timer/discard']);
  expect(page.net.calls[0]?.body).toEqual({});
  expect(page.presence.hidden).toBe(true);
});

it('one press at a time: a second while the first is on the wire is ignored', async () => {
  // ⚠️ IT IS THE UNIQUE KEY THIS PROTECTS. Two ▶ presses a moment apart both
  // pass the client's "nothing is running" test, and the second is refused by
  // the server — which reads to the reader as the file refusing something
  // they plainly may do.
  const gate = deferred<Answer>();
  const page = await mount({
    run: null,
    routes: { '/items/9/timer/start': () => gate.promise }
  });

  page.press(9, 'start');
  page.press(9, 'start');
  await flush();

  expect(page.net.paths().length).toBe(1);

  gate.resolve({
    body: {
      success: true,
      timer: { task_id: 9, started_at: '2026-08-28T09:00:00Z', elapsed_seconds: 0 }
    }
  });
  await flush();
});

// ----------------------------------------------------------------- the refusal

it('a refusal reaches the reader in the server\'s own words, or the framework\'s', async () => {
  // ⚠️ `error` FIRST — the file's own key, which after T3 carries both of the
  // stop's designed 404s. `message` second: a 419's CSRF sentence and an
  // unhandled 500's are still truer than a shrug. And only then the fallback.
  const own = await mount({
    run: { task: 9 },
    routes: { '/timer/stop': { ok: false, body: { error: 'That task has been deleted.' } } }
  });

  own.press(9, 'stop');
  await flush();

  expect(own.notes[0]?.message).toBe('That task has been deleted.');

  const framework = await mount({
    run: { task: 9 },
    routes: { '/timer/stop': { ok: false, body: { message: 'CSRF token mismatch.' } } }
  });

  framework.press(9, 'stop');
  await flush();

  expect(framework.notes[0]?.message).toBe('CSRF token mismatch.');
});

it('a body nobody can parse is a body with no sentence in it', async () => {
  // A 419 from an expired token, an HTML error page from a proxy, an empty 502:
  // every one of them made `response.json()` reject with a raw SyntaxError, and
  // the catch on the far side put "Unexpected token < in JSON" in a toast.
  const page = await mount({
    run: { task: 9 },
    routes: { '/timer/stop': { ok: false, unparsable: true } }
  });

  page.press(9, 'stop');
  await flush();

  expect(page.notes[0]?.message).toBe('Could not save');
  expect(page.keys()).toContain('save_failed');
  // And the clock the server would not stop is still running here.
  expect(page.presence.hidden).toBe(false);
});

it('a refused write leaves the run exactly where it was', async () => {
  const page = await mount({
    run: { task: 9 },
    routes: { '/timer/discard': { ok: false, body: { error: 'no' } } }
  });

  page.press(9, 'discard');
  await flush();

  expect(page.presence.hidden).toBe(false);
  expect(page.chip(9).classList.contains('is-running')).toBe(true);
  expect(page.refreshed.length, 'nothing changed, so nothing is re-asked').toBe(0);
});

// -------------------------------------------------------------------- the sync

it('a run started in another tab arrives through sync(), name and all', async () => {
  // ⚠️ THE BUG THIS PINS. Only a LOCAL start ever wrote the title, so a run
  // started elsewhere arrived blank — and it matched every pattern the tests
  // had, because the write it was missing was the one nobody had thought to
  // grep for.
  const page = await mount({ run: null });

  page.api.sync?.({
    task_id: 9,
    started_at: STARTED_AT,
    elapsed_seconds: 1500,
    title: 'Started in the other window'
  });

  expect(page.presence.hidden).toBe(false);
  expect(page.title()).toBe('Started in the other window');
  expect(page.face()).toBe('25:00');
  expect(page.chip(9).classList.contains('is-running')).toBe(true);
});

it('a title the server has begun redacting changes on screen', async () => {
  const page = await mount({ run: { task: 9, title: 'The appeal to the board' } });

  page.api.sync?.({
    task_id: 9,
    started_at: STARTED_AT,
    elapsed_seconds: 1500,
    title: 'A task you can no longer see'
  });

  expect(page.title()).toBe('A task you can no longer see');
});

it('a run swapped elsewhere stops wearing the name of the task it left', async () => {
  // ⚠️ A SENTENCE NAMING THE WRONG WORK. The swap question quotes this title,
  // so a stale one asks the reader to stop a clock on a task that is not the
  // one about to be stopped.
  const page = await mount({ run: { task: 9, title: 'Beta' } });

  // The start endpoint's shape: a run, and no words at all.
  page.api.sync?.({ task_id: 11, started_at: STARTED_AT, elapsed_seconds: 1500 });

  expect(page.title(), 'the old name is taken down rather than kept').toBe('');
});

it('a settle about the SAME task with no title leaves what is there alone', async () => {
  // Same task and no title is the one case where what is on screen is still
  // true — and it is the case a local start lands in.
  const page = await mount({ run: { task: 9, title: 'Beta' } });

  page.api.sync?.({ task_id: 9, started_at: STARTED_AT, elapsed_seconds: 1500 });

  expect(page.title()).toBe('Beta');
});

it('sync(null) is an answer: a clock stopped in another tab disappears from this one', async () => {
  const page = await mount({ run: { task: 9 } });

  page.api.sync?.(null);

  expect(page.presence.hidden).toBe(true);
  expect(page.part(9, 'start').hidden).toBe(false);
  expect(page.part(9, 'clock').hidden).toBe(true);
  expect(page.pending()).toBe(0);
});

it('every sync re-takes the skew rather than trusting the last one', async () => {
  // A planner left open all day corrects itself on every drop rather than only
  // on a reload.
  const page = await mount({ run: { task: 9, elapsed: 1500 } });

  expect(page.face()).toBe('25:00');

  // The server now says two minutes more have passed than this browser thinks.
  page.api.sync?.({ task_id: 9, started_at: STARTED_AT, elapsed_seconds: 1620 });

  expect(page.face()).toBe('27:00');
});

// ------------------------------------------------------------------ the rescan

it('a cluster built after load is dark until rescan() says so', async () => {
  // ⚠️ THE HELD LIST IS THE POINT. paint() runs once a second for as long as a
  // clock is going and a full planner carries a dozen clusters; read fresh that
  // is a document-wide query plus five reads per cluster, every tick, to write
  // two strings. So a cluster that arrived after the last settle sits in a
  // stale list — which is how a freshly dropped block showed a ▶ while another
  // clock was running on it.
  const page = await mount({ run: { task: 9 } });
  const late = clusterFor(page.document, { task: 9, block: 6, title: 'Beta again' });

  page.document.body.appendChild(late);
  page.advance(1000);

  expect(
    (late.querySelector('[data-run-clock]') as HTMLElement).hidden,
    'still in the stale list'
  ).toBe(true);

  page.api.rescan?.();

  expect((late.querySelector('[data-run-clock]') as HTMLElement).hidden).toBe(false);
  expect(late.querySelector('[data-run-clock]')?.textContent).toBe('25:01');
  expect((late.querySelector('[data-run-start]') as HTMLElement).hidden).toBe(true);
});

it('a control on a cluster built after load works without being re-bound', async () => {
  // The click handler is delegated on `document`, which is what lets agenda.js
  // draw markup and nothing else.
  //
  // ⚠️ THE OLD FILE PROVED THIS BY LETTING THE FIXTURE THROW at an unanswered
  // path and catching the throw out of its own `fire()`. jsdom reports a
  // listener's exception to the window rather than letting it out of
  // `dispatchEvent`, so the same fact is asserted from the other side: the
  // late cluster's ▶ is pressed and the path it wrote to is read back.
  const page = await mount({
    run: null,
    chips: [{ task: 9, block: 4, title: 'Beta' }],
    routes: {
      '/items/11/timer/start': {
        body: {
          success: true,
          timer: { task_id: 11, started_at: '2026-08-28T09:00:00Z', elapsed_seconds: 0 }
        }
      }
    }
  });
  const late = clusterFor(page.document, { task: 11, block: 6, title: 'Gamma' });

  page.document.body.appendChild(late);
  page.net.calls.length = 0;
  page.api.rescan?.();

  press(late.querySelector('[data-run-start]') as Element);
  await flush();

  expect(page.net.paths()).toEqual(['/items/11/timer/start']);
});

// ------------------------------------------------------------- the view redrawn

/**
 * Swap the whole page for fresh server markup, the way view-refresh.js does.
 *
 * ⚠️ IT REPLACES NODES, WHICH IS THE WHOLE DIFFICULTY. The refresher asks the
 * same url for the same page and writes the answer into the view's root — so
 * every element this file resolved at load is off the page afterwards. On the
 * product's front page the PRESENCE is inside that root: the "Today" card draws
 * it at its own foot, and `.tasks-home` is what gets swapped.
 */
function redrawn(page: Page, chips: ChipSpec[] = [{ task: 9, block: 4, title: 'Beta' }], run?: RunSpec) {
  Array.from(page.document.body.children).forEach((node) => node.remove());

  const presence = presenceFor(page.document, run);
  const clusters = chips.map((one) => clusterFor(page.document, one));

  page.document.body.appendChild(presence.node);
  clusters.forEach((one) => page.document.body.appendChild(one));

  // ⚠️ WITH THE ROOT IN `detail`, because that is view-refresh.js's contract
  // and this module guards on it — an event without one must reach nothing.
  page.document.body.dispatchEvent(
    new window.CustomEvent('tasks:view-redrawn', {
      bubbles: true,
      detail: { root: page.document.body, fresh: null }
    })
  );

  return { presence, clusters };
}

it('a running clock is drawn again on the markup the server just swapped in', async () => {
  const page = await mount({ run: { task: 9 } });

  expect(page.presence.hidden, 'it was drawn where it loaded').toBe(false);

  const fresh = redrawn(page, [{ task: 9, block: 4, title: 'Beta' }], { task: 9 });

  // ⚠️ WITHOUT THE REBIND this file goes on writing into the detached presence
  // while the one on screen sits at whatever the server drew — a clock the
  // reader watched start, gone, with the work still being timed.
  expect(fresh.presence.node.hidden, 'the run is put back on screen').toBe(false);
  expect(fresh.presence.face.textContent).toBe('25:00');
  expect((fresh.clusters[0]?.querySelector('[data-run-stop]') as HTMLElement).hidden).toBe(false);
  expect((fresh.clusters[0]?.querySelector('[data-run-start]') as HTMLElement).hidden).toBe(true);
});

it('the swapped-in clock goes on ticking', async () => {
  const page = await mount({ run: { task: 9 } });
  const fresh = redrawn(page, [{ task: 9, block: 4, title: 'Beta' }], { task: 9 });

  page.advance(1000);

  expect(fresh.presence.face.textContent).toBe('25:01');
  expect(fresh.clusters[0]?.querySelector('[data-run-clock]')?.textContent).toBe('25:01');
});

/**
 * ⚠️ THE PRESS IS DELEGATED ON `document`, so a swapped-in control WORKS
 * without any of this — but the paint it provokes would land on the old nodes,
 * and the reader would press ▶ and watch nothing happen.
 */
it('a start pressed on swapped-in markup is drawn where it was pressed', async () => {
  const page = await mount({ run: null });
  const fresh = redrawn(page);

  press(fresh.clusters[0]?.querySelector('[data-run-start]') as Element);
  await flush();

  expect(fresh.presence.node.hidden, 'the clock the reader just started is visible').toBe(false);
  expect((fresh.clusters[0]?.querySelector('[data-run-stop]') as HTMLElement).hidden).toBe(false);
});

/**
 * ⚠️ THE OLD PRESENCE IS KEPT WHERE THE ANSWER HAS NONE. A reader who has
 * hidden the "Today" card gets a page with no presence in it at all, and a null
 * here would throw on the very next tick. Holding the detached one makes every
 * write a no-op, which is the honest reading: there is nowhere for a clock to
 * be drawn.
 */
it('a redraw that leaves no presence behind does not take the page with it', async () => {
  const page = await mount({ run: { task: 9 } });

  Array.from(page.document.body.children).forEach((node) => node.remove());
  page.document.body.dispatchEvent(new window.CustomEvent('tasks:view-redrawn', { bubbles: true }));

  expect(() => page.advance(1000)).not.toThrow();
});

/**
 * ⚠️ THE ANSWER'S RUN FACTS WIN, AND THAT IS THE POINT OF READING THEM. A clock
 * stopped in another tab is stopped; the swap carries the server saying so, and
 * a repaint from this tab's own `run` would put it back on screen and keep it
 * ticking with nothing left to correct it.
 */
it('a clock stopped elsewhere does not come back with the swap', async () => {
  const page = await mount({ run: { task: 9 } });

  expect(page.presence.hidden).toBe(false);

  const fresh = redrawn(page); // No run in the fresh markup: the server's answer.

  expect(fresh.presence.node.hidden, 'the presence is put away').toBe(true);
  expect((fresh.clusters[0]?.querySelector('[data-run-start]') as HTMLElement).hidden).toBe(false);
  expect((fresh.clusters[0]?.querySelector('[data-run-stop]') as HTMLElement).hidden).toBe(true);
});

it('the swap takes the server\'s run when it names another task', async () => {
  const page = await mount({ run: { task: 9 }, chips: [{ task: 9 }, { task: 11 }] });
  const fresh = redrawn(page, [{ task: 9 }, { task: 11 }], { task: 11 });

  expect(fresh.presence.node.hidden).toBe(false);
  expect(
    (fresh.clusters[0]?.querySelector('[data-run-stop]') as HTMLElement).hidden,
    'task 9 is not it'
  ).toBe(true);
  expect(
    (fresh.clusters[1]?.querySelector('[data-run-stop]') as HTMLElement).hidden,
    'task 11 is'
  ).toBe(false);
});

/**
 * ⚠️ EXCEPT WHILE A PRESS OF OURS IS ON THE WIRE. A swap that lands between a
 * start and its answer carries markup fetched before the server was told, and
 * settling from it would take away the clock the reader just started.
 */
it('a swap mid-start does not undo the clock the reader just started', async () => {
  const start = deferred<Answer>();
  const page = await mount({
    run: null,
    chips: [{ task: 9, block: 4, title: 'Beta' }],
    // Held open, so the swap below lands while the press is still on the wire.
    routes: { '/items/9/timer/start': () => start.promise }
  });

  page.press(9, 'start');
  await flush();

  const fresh = redrawn(page, [{ task: 9, block: 4, title: 'Beta' }]);

  expect(
    fresh.presence.node.hidden,
    'nothing is claimed yet — the start has not answered'
  ).toBe(true);

  start.resolve({
    body: {
      success: true,
      timer: { task_id: 9, started_at: STARTED_AT, elapsed_seconds: 1500 }
    }
  });
  await flush();

  expect(
    fresh.presence.node.hidden,
    'and the answer lands on the fresh markup, not on the nodes it was pressed from'
  ).toBe(false);
});

/**
 * ⚠️ THE GUARD IS AGAINST THE FRESH MARKUP AND THE OLD NODE, never
 * `root.contains(presence)`: the event fires AFTER the swap, so a presence that
 * WAS inside that root is already detached and the obvious test answers false
 * in exactly the case it exists to catch.
 */
it('a redraw of a view this file draws nothing in is ignored', async () => {
  const page = await mount({ run: { task: 9 } });
  const board = page.document.createElement('div');

  board.id = 'tasks-board';
  page.document.body.appendChild(board);
  board.dispatchEvent(
    new window.CustomEvent('tasks:view-redrawn', { bubbles: true, detail: { root: board, fresh: null } })
  );

  expect(page.presence.hidden, 'our own presence is untouched').toBe(false);
  expect(page.part(9, 'stop').hidden).toBe(false);
});

it('an event carrying no root reaches nothing', async () => {
  const page = await mount({ run: { task: 9 } });

  Array.from(page.document.body.children).forEach((node) => node.remove());
  page.document.body.dispatchEvent(new window.CustomEvent('tasks:view-redrawn', { bubbles: true }));

  expect(() => page.advance(1000)).not.toThrow();
});

// ------------------------------------------------------------------ the rename

/**
 * ⚠️ THE PRESENCE IS THE ONE SURFACE THE DRAWER CANNOT REACH. It patches every
 * cluster's `data-run-title-said` by attribute, but the words beside a RUNNING
 * clock were written here from the run's own payload — so a rename left the bar
 * announcing the old name for as long as the clock went on.
 */
it('renaming the running task renames the bar', async () => {
  const page = await mount({ run: { task: 9, title: 'Alpha' } });

  expect(page.title()).toBe('Alpha');
  expect(page.api.renamed?.(9, 'Alpha, revised')).toBe(true);
  expect(page.title()).toBe('Alpha, revised');
});

/**
 * ⚠️ AND IT WRITES `run.title` TOO, or the next settle puts the old name back:
 * a head refresh answers with the payload it has, and rename() is where the
 * name is otherwise decided.
 */
it('the new name survives the next settle', async () => {
  const page = await mount({ run: { task: 9, title: 'Alpha' } });

  page.api.renamed?.(9, 'Alpha, revised');
  // A payload with no title at all — the start endpoint's shape — must leave
  // the name for the SAME task alone.
  page.api.sync?.({ task_id: 9, started_at: STARTED_AT, elapsed_seconds: 1500 });

  expect(page.title()).toBe('Alpha, revised');
});

it('renaming any other task leaves the bar alone', async () => {
  const page = await mount({ run: { task: 9, title: 'Alpha' } });

  expect(page.api.renamed?.(11, 'Gamma')).toBe(false);
  expect(page.title()).toBe('Alpha');
});

it('renaming with no clock running is answered, not thrown', async () => {
  const page = await mount({ run: null });

  expect(page.api.renamed?.(9, 'Beta')).toBe(false);
});

it('an id that is not one is refused before anything is written', async () => {
  const page = await mount({ run: { task: 9, title: 'Alpha' } });

  ['', 'abc', '9.5', '-9', null].forEach((bad) => {
    expect(page.api.renamed?.(bad, 'Nope'), String(bad)).toBe(false);
  });

  expect(page.title()).toBe('Alpha');
});

/**
 * ⚠️ textContent, NEVER innerHTML. A task title is a colleague's free text, and
 * this one arrives from another file.
 */
it('a name that looks like markup is written as text', async () => {
  const page = await mount({ run: { task: 9, title: 'Alpha' } });

  page.api.renamed?.(9, '<img src=x onerror=alert(1)>');

  expect(page.title()).toBe('<img src=x onerror=alert(1)>');
  expect(page.presence.querySelector('img')).toBeNull();
});

// ------------------------------------------------------------- what it presses

it('every write is one of the three endpoints that already existed', () => {
  expect(source).toMatch(/'\/items\/' \+ taskId \+ '\/timer\/start'/);
  expect(source).toMatch(/'\/timer\/stop'/);
  expect(source).toMatch(/'\/timer\/discard'/);
  // No fourth, and in particular no time-entry endpoint of its own: a stop is
  // a stop, and this file never files a hand-typed claim.
  expect(/'\/items\/' \+ [a-zA-Z]+ \+ '\/time'/.test(code)).toBe(false);
});

it('a title a script writes is text, never markup', () => {
  // A task title is a colleague's free text — and this file writes two of them.
  expect(/innerHTML/.test(code)).toBe(false);
});

// ⚠️ "agenda.js BUILDS THE CLUSTER FOR A BLOCK DROPPED ON TODAY, AND TELLS THE
// CLOCK" RETIRED WITH ITS SUBJECT. Every one of its assertions read
// `resources/js/app/agenda.js`'s own `addRunCluster()` — the four server gates
// restated at the drop, the two `data-run-*` identities, the
// `window.TasksRunChip && window.TasksRunChip.rescan` call that made this
// module's own global worth publishing. That file is deleted: its
// `[data-agenda-canvas]` guard returned on every document in this product, so
// `addRunCluster` had not run in a long time, and there is nothing left to
// read. The React replacement is `AgendaHost.tsx`'s own per-chip `canRun`,
// which this file DOES still assert against — see "the run cluster is built
// per chip" below, which reads `agendaHostSource`.

// ⚠️ "THE HEAD — AND THE RUN ON IT — IS RE-ASKED THROUGH THE PAGE'S OWN SEAM"
// RETIRED WITH `planner.js` AT WORK SURFACES PAGE 13. Both of its assertions
// read planner.js's own source — that it called `TasksRunChip.sync` and
// exported `window.TasksPlanner.refreshHead` for this module's guarded
// `window.TasksPlanner && window.TasksPlanner.refreshHead()` call (still here,
// now permanently a no-op — the cross-file bargain this file's other docblocks
// describe). `/plan` is `screens/App/Plan.tsx` now; its own run-sync contract
// is out of this file's scope, which is `resources/js/web/runChip.ts`.
//
// ⚠️ NO SECOND FETCH OF ITS OWN survives as its own assertion, because it
// needs no planner.js to check: `/plan/head` is the page's answer, and a
// read here would be a second opinion about one clock.
it('it fetches no head of its own', () => {
  expect(/plan\/head/.test(code)).toBe(false);
});

it('no request carries a CSRF token of its own — the interceptor owns that', () => {
  expect(/\b_token\b/.test(code)).toBe(false);
  expect(/X-CSRF/i.test(code)).toBe(false);
});

it('it never binds the identities twenty other files bind', () => {
  // A control wearing `data-task-id` would be handed to the drawer, both drag
  // engines, the row cursor and the menu the moment it appeared.
  expect(/data-task-id/.test(code)).toBe(false);
  expect(/data-block-id/.test(code)).toBe(false);
  expect(code).toMatch(/data-run-task/);
  expect(code).toMatch(/data-run-block/);
});

it('nothing binds without the presence, and the pure half survives anyway', () => {
  expect(source).toMatch(/querySelector\('\[data-run-presence\]'\)/);
  // ⚠️ `host.fetch`, NOT `window.fetch` — the module takes the window it
  // publishes on as an argument now, which is the only wording this assertion
  // lost in the move.
  expect(source).toMatch(/if \(!presence \|\| !host\.fetch\) \{\s*\n\s*return;/);
  // The screen is declared, never sniffed.
  expect(/location\.(pathname|href)/.test(code)).toBe(false);
});

// -------------------------------------------------------------------- the markup

/**
 * A button's `accessibilityLabel`/`title` pair, both reading the same
 * `props.labels.<key>` a few lines apart — the React shape of Blade's own
 * `aria-label="{{ __('app.run_*') }}" title="{{ __('app.run_*') }}"` pair.
 */
function pairedLabel(src: string, key: string): void {
  const at = src.indexOf(`accessibilityLabel={props.labels.${key}}`);

  expect(at, `${key} is never used as an accessible label`).not.toBe(-1);
  expect(
    src.slice(at, at + 120).includes(`title={props.labels.${key}}`),
    `${key}'s accessibilityLabel and title have drifted apart`
  ).toBe(true);
}

it('the presence carries the run, and nothing else on the page does', () => {
  // ⚠️ `runPresenceReact`, NEVER THE BARE `runPresence`. The bare key draws
  // `data-run-presence` — this module's own DOM guard, asserted a few tests
  // up: it live-binds the FIRST node wearing that attribute and drives its
  // `hidden` from the run IT knows about, which on a React page is forever
  // `null`, so the line saying something is running would be hidden for
  // exactly as long as something is running. Renamed in 7fc372f3;
  // `RunPresence.tsx`'s own comment at the `dataSet` carries the reasoning,
  // and `web/app/run/__tests__/RunPresenceRunChipSeam.test.tsx` pins the seam
  // from the rendered DOM's side.
  expect(runPresenceCode).toMatch(/dataSet=\{\{ runPresenceReact: '', runTask: String\(run\.taskId\) \}\}/);
  expect(
    /dataSet=\{\{[^}]*\brunPresence:/.test(runPresenceCode),
    'the presence must never draw the bare data-run-presence this module binds to'
  ).toBe(false);
  // The skew's other half, and the run's identity — carried as typed props
  // now rather than stringified `data-*` attributes (there is no DOM
  // round-trip left to read them back off): `OpenRun`'s own three fields.
  expect(runPresenceCode).toMatch(/taskId: number;/);
  expect(runPresenceCode).toMatch(/startedAt: string;/);
  expect(runPresenceCode).toMatch(/elapsedSeconds: number;/);
  // Drawn as nothing rather than hidden — the React reading of the same
  // rule, this file's own top docblock says so directly: "a run can be
  // STARTED from a RunChip sitting ABOVE this line on the very same card".
  expect(runPresenceCode).toMatch(/if \(run === null\) \{\s*\n\s*return null;/);
});

it('the presence draws two verbs and no play', () => {
  expect(runPresenceCode).toMatch(/dataSet=\{\{ runStop: '' \}\}/);
  expect(runPresenceCode).toMatch(/dataSet=\{\{ runDiscard: '' \}\}/);
  // ⚠️ AND NO CLUSTER AROUND THEM, which is what makes its stop send no
  // block: the presence never imports or renders `RunChip`.
  expect(/RunChip/.test(runPresenceCode)).toBe(false);
  // ⚠️ AND NO PLAY OF ITS OWN. `runStart` is `RunChip`'s key, never this
  // file's — a bare substring here would pass for the wrong reason on a
  // component that draws no play at all.
  expect(/runStart/.test(runPresenceCode)).toBe(false);
});

it('a cluster draws only the controls its state calls for, and the gate is per task', () => {
  // ⚠️ TWO STATES, NOT FOUR CONTROLS TO TOGGLE — `RunChip.tsx`'s own top
  // docblock: Blade drew all four and revealed three with `[hidden]`; React
  // renders only what the state calls for. `!running` draws ▶ alone;
  // `running` draws the clock plus ■ and ✕, and ▶ is gone.
  const idle = runChipCode.slice(runChipCode.indexOf('{!running && ('), runChipCode.indexOf('{running && ('));

  expect(idle).toMatch(/dataSet=\{\{ runStart: '' \}\}/);
  expect(/runStop|runDiscard/.test(idle), 'the idle branch must draw neither verb').toBe(false);

  const running = runChipCode.slice(runChipCode.indexOf('{running && ('));

  expect(running).toMatch(/testID=\{part\('clock'\)\}/);
  expect(running).toMatch(/dataSet=\{\{ runStop: '' \}\}/);
  expect(running).toMatch(/dataSet=\{\{ runDiscard: '' \}\}/);
  expect(/runStart/.test(running), 'the running branch must not also offer to start it again').toBe(false);

  // Built by the caller and handed down finished — never decided by
  // `RunChip.tsx` itself (this file's own "the caller's gate, not this
  // file's" rule).
  //
  // ⚠️ AND NOT AT ALL WITHOUT EDIT ON THIS BLOCK'S TASK. `$runCanPress` used
  // to be the MODULE's edit grant, handed down page-wide; here that is
  // membership, so it said yes to everyone who could see the canvas and a
  // space viewer got four buttons whose every answer is a 403.
  // `AgendaHost.tsx`'s own `canRun` is the per-chip replacement, folding in
  // `wire.block_task_time` — the wire's own per-block answer, not a
  // page-wide flag.
  expect(agendaHostSource).toMatch(
    /const canRun = column\.isToday && wire\.block_task !== null && wire\.block_task !== undefined && wire\.block_task_time === true;/
  );
  // And what is built when the gate refuses is `undefined`, which
  // `MineAgendaBlock.tsx` reads as "draw no cluster at all" below — never a
  // page-wide grant standing in for the per-block one.
  expect(agendaHostSource).toMatch(/const run: Omit<RunChipProps, 'testID'> \| undefined = canRun/);
});

it('the presence keeps its line without the right and loses the verb it cannot offer', () => {
  // ⚠️ THE ASYMMETRY IS THE POINT. Knowing a clock is running is worth having
  // whether or not this reader may settle it from here, and a button whose only
  // answer is a 403 is the case being removed.
  //
  // ⚠️ AND THE TWO VERBS ARE GATED SEPARATELY, which is not tidying: STOP
  // writes a time entry against the task and needs edit on it, DISCARD deletes
  // the caller's own row and needs nothing. Gated together — as they were, on
  // one page-wide `$runCanPress` — a reader who lost edit mid-run would have a
  // clock they could neither settle nor abandon.
  expect(runPresenceCode).toMatch(/\{run\.canStop && \(/);
  expect(runPresenceCode).toMatch(/\{run\.canDiscard && \(/);
  expect(
    /runCanPress/.test(runPresenceCode),
    'the presence must read the run, not a page fact'
  ).toBe(false);

  // The title and the clock face are drawn ahead of both gates, not inside
  // either — `run.title`/`props.face` sit above `{run.canStop && (` in the
  // component's own return.
  const beforeGates = runPresenceCode.slice(0, runPresenceCode.indexOf('{run.canStop && ('));

  expect(beforeGates).toMatch(/\{run\.title\}/);
  expect(beforeGates).toMatch(/\{props\.face\}/);
});

it('every glyph in both components carries its words, doubly — aria-label and title', () => {
  // ▶, ■ and ✕ say nothing to a screen reader.
  pairedLabel(runPresenceCode, 'runStop');
  pairedLabel(runPresenceCode, 'runDiscard');
  pairedLabel(runChipCode, 'runStart');
  pairedLabel(runChipCode, 'runStop');
  pairedLabel(runChipCode, 'runDiscard');

  // And each key's own JSDoc still names the `__('app.run_*')` it replaces —
  // the fact this pair once came from Blade, kept as a paper trail.
  for (const [src, key, docKey] of [
    [runPresenceSource, 'runStop', 'run_stop'],
    [runPresenceSource, 'runDiscard', 'run_discard'],
    [runChipComponentSource, 'runStart', 'run_start'],
    [runChipComponentSource, 'runStop', 'run_stop'],
    [runChipComponentSource, 'runDiscard', 'run_discard']
  ] as Array<[string, string, string]>) {
    expect(src).toMatch(new RegExp(`${key}: string;`));
    expect(
      src.includes(`__('app.${docKey}')`),
      `${key} has lost its __('app.${docKey}') paper trail`
    ).toBe(true);
  }
});

it('neither component ever draws the identities the rest of the product binds', () => {
  // ⚠️ `runTask`/`runBlock`, NEVER `taskId`/`blockId` — `RunChip.tsx`'s own
  // rule, carried over from `run-chip.blade.php`: twenty files in this
  // product bind the bare spellings, and a `dataSet` key of `taskId` would
  // render as the exact `data-task-id` one of them walks up to.
  expect(/dataSet=\{\{[^}]*\btaskId:/.test(runPresenceCode)).toBe(false);
  expect(/dataSet=\{\{[^}]*\btaskId:/.test(runChipCode)).toBe(false);
  expect(/dataSet=\{\{[^}]*\bblockId:/.test(runPresenceCode)).toBe(false);
  expect(/dataSet=\{\{[^}]*\bblockId:/.test(runChipCode)).toBe(false);

  // And the presence carries no block identity at all — it stands inside no
  // planned hour, which is what makes its stop send none.
  expect(/runBlock/.test(runPresenceCode)).toBe(false);
});

// ⚠️ THE BLOCK IS ITS OWN COMPONENT NOW, and this test follows it there. A
// block is drawn identically by the day agenda and by the week clock (both
// windows of the same `AgendaHost.tsx`), so the markup lives in
// `MineAgendaBlock.tsx`/`AgendaHost.tsx` and both windows share it —
// reading `agenda.blade.php` (or, now, `agenda.js`) for this gate would pass
// over files that no longer draw a block at all.
it("the play is drawn on today's own task-backed blocks and nowhere else", () => {
  // The gate — `canRun`, checked above — already pins `column.isToday` and
  // `wire.block_task`; what is left here is that a refused gate really does
  // draw nothing, not a disabled cluster left sitting in the DOM.
  expect(mineAgendaBlockSource).toMatch(/\{props\.run !== undefined && \(/);

  const wrap = mineAgendaBlockSource.slice(
    mineAgendaBlockSource.indexOf('{props.run !== undefined && ('),
    mineAgendaBlockSource.indexOf('{props.run !== undefined && (') + 700
  );

  expect(wrap).toMatch(/<RunChip \{\.\.\.props\.run\} revealed=\{hovered\} testID=\{part\('run'\)\} \/>/);
});
