/**
 * Quick add — the PORTABLE half of the store: everything
 * `resources/js/web/quickAdd/box.ts` held in the closure `wire()` opened (its
 * lines 1718-6067, before round 4b-ii deleted that file), minus the DOM,
 * `fetch` and `sessionStorage` call sites, which stay in
 * `resources/js/web/chrome/quickAddStore.ts` behind {@link QuickAddPort}. That
 * file builds the real port (real `fetch`, `document`, `window`,
 * `sessionStorage`), calls {@link configureQuickAddPort}, and re-exports this
 * module's surface under its own name — every existing importer keeps working
 * unchanged. `QuickAddHost.tsx` still renders from that path, and
 * `window.TasksQuickAdd` is still opened from there too; this module has no
 * DOM of its own to open one on.
 *
 * `searchOverlayStore.ts` is this file's template — round 4b-i ported the
 * search overlay exactly this way — so this docblock states only where quick
 * add's own shape differs.
 *
 * ⚠️ EVERY `box.ts:NNNN` IN THE QUICK-ADD PORT POINTS INTO A FILE THAT NO
 * LONGER EXISTS, AND THIS IS THE ONE PLACE THAT SAYS SO. There are 128 of
 * them across 30 files — 35 in this one — and they are the port's provenance:
 * each names the line the behaviour below was read off. Round 4b-ii's flip
 * deleted `resources/js/web/quickAdd/box.ts`, so not one of them can be
 * corrected, because there is no line to correct them TO. They are kept rather
 * than stripped: a port whose every decision cites its source is the reason
 * this port could be reviewed at all, and a reader who wants the original has
 * it verbatim at
 *
 *     git show d5cdc4e7:resources/js/web/quickAdd/box.ts
 *
 * — the commit that built this store and mounted it nowhere, where the file
 * still stands and every one of those line numbers resolves. Write no NEW
 * citation into it; name the function here instead.
 *
 * ⚠️ `publishQuickAdd()` IS NOT CALLED FROM THIS MODULE'S SCOPE, which is the
 * one place this file departs from `searchOverlayStore.ts`, and the departure
 * outlived its original reason. That reason was the split: through round
 * 4b-ii's commit A the Blade box and `box.ts` were still the live quick add,
 * `box.ts:1556` assigned `win.TasksQuickAdd = published` bare, and a second
 * bare assignment from here would have made the winner whichever module the
 * document ran last — exactly what bit round 4a on four dialogs. The flip
 * deleted that module, so the collision is gone; the call stays in
 * `QuickAddHost.tsx`'s module scope because that is what makes the switch a
 * single fact — this store is imported by the host and by nothing else, so
 * `Shell.tsx` importing the host is the whole of "quick add is React now". It
 * is still at MODULE scope and never in an effect, which is the property the
 * search precedent was protecting: `web/shortcuts.ts:359` binds the `q` key
 * and `web/menu/row.ts:2094` reads `RANKS` at render time, either of which can
 * happen before any effect has run.
 *
 * ⚠️ THE STATE IS MODULE SCOPE, AND THAT IS WHAT MAKES A CLOSED BOX KEEP ITS
 * SENTENCE. `box.ts` kept its draft in the `<input>` itself, because a UIkit
 * modal is hidden and never unmounted — closing the box with Escape is
 * somebody stepping away from a half-written task, and `opened()` deliberately
 * does NOT clear the field. A host that rendered `null` while shut would throw
 * the sentence away on every ✕. The same argument `searchOverlayStore.ts`
 * makes for its narrowing, over a bigger object.
 *
 * ⚠️ WHAT IS NOT IN `QuickAddState` IS NOT DRAWN. The idempotency token, the
 * words the last send was made from, the untouched paste, the in-flight
 * vocabulary reads and the status line's ownership mark are module variables
 * rather than state: nothing renders from them, and putting them in state
 * would be a repaint of the whole box every time one moved.
 *
 * ⚠️ THE PURE HALF IS IMPORTED, NEVER RESTATED —
 * `resources/js/ui/app/quickAdd/quickAddCalc.ts` is `box.ts:1-1563` already
 * ported, and every arithmetic answer below comes from it. What this file adds
 * back is the half that has a clock, a network and a caret, which is what
 * `wire()` was.
 *
 * ⚠️ THREE THINGS `quickAddCalc.ts` DID NOT TAKE, AND ALL THREE ARE HERE.
 * `typeIntoNote`/`browserTypes` touch a real `HTMLTextAreaElement`, so Tier A
 * refused them and this is the tier they belong in — copied from
 * `box.ts:1123-1180` unchanged. `optionsFor`/`nameCollisions`/`doneHint` are
 * pure but were never exported from `box.ts` at all: they live inside
 * `wire()`'s closure, reading `state`, so they come across here rather than
 * into a Tier A module this batch may not write. And `firstSpelling` is
 * `quickAddCalc.ts`'s own module-private helper — three lines, restated below
 * with a note, because it is not exported and this file may not add an export
 * to it.
 *
 * ⚠️ THE WORDS ARE A PROP, ALL SEVENTY-THREE OF THEM. See
 * `App\Services\QuickAddChrome` and `resources/js/ui/app/quickAdd/quickAddView.ts`:
 * 26 of them are ROOT-group keys `PijuT` cannot reach and one is a Laravel
 * JSON short-key, so `t()` would render more than a third of this box as
 * their own lang keys. (This said fifty-five and sixteen. Both were wrong:
 * `QuickAddLabels` declares 73 members, counted by listing them, and
 * `QuickAddChrome`'s own docblock has said 46 + 26 + 1 from the start.)
 * `setQuickAddChrome()` is where they arrive, and
 * `available` — the whole of what `open()` answers off — is whether they have.
 */

import {
  EVENING,
  LENGTHS,
  PERSONAL,
  RANKS,
  defaultSentence,
  destinationFor,
  durationLabel,
  groupBoards,
  isPersonalId,
  lengthForNewTime,
  lengthGoneFrom,
  lengthsFrom,
  monthGrid,
  payloadFor,
  revalidate,
  rewrite,
  sectionPick,
  splitPaste,
  timeFaces,
  timeText,
  tokenFor as tokenOf,
  ymd,
  shift,
} from '@piju/ui/components/app/quickAdd/quickAddCalc';
import type {
  Board,
  Cell,
  Defaults,
  Dropped,
  Held,
  Label,
  Mark,
  Month,
  Option,
  Parsed,
  Payload,
  Person,
  Repeat,
  Section,
  Vocabulary,
} from '@piju/ui/components/app/quickAdd/quickAddSpec';
import type {
  QuickAddLabels,
  QuickAddPanel,
  QuickAddStatus,
  QuickAddWhen,
  QuickSuggestion,
  QuickWords,
} from '@piju/ui/components/app/quickAdd/quickAddView';

import { parse } from './parse';

/**
 * What this box needs from a held attachment — a name to show and to carry to
 * the port. Not `File`: that is a browser type, and a Tauri desktop host
 * (local SQLite, no `File`) or React Native phone has no such thing. The web
 * port narrows a real `File` back at the one call site that builds `FormData`.
 */
export interface QuickAddFile {
  readonly name: string;
}

/**
 * The DOM/fetch/storage half of this box — the exact shape the web chrome's
 * call sites use. See `resources/js/web/chrome/quickAddStore.ts` for the real
 * implementation (browser `fetch`, `document`, `window`, `sessionStorage`) and
 * this module's own `configureQuickAddPort()`.
 */
export interface QuickAddPort {
  /** `GET /quick-add/boards`. Rejects on a network failure or a refusal. */
  loadBoards(): Promise<BoardsAnswer>;
  /** `GET /{spaceId}/quick-add`. Rejects on a network failure or a refusal. */
  loadVocabulary(spaceId: number): Promise<VocabularyAnswer>;
  /** `POST` the JSON body to the endpoint the board resolves to — `endpointFor()`, port-side. */
  create(board: Board, payload: Payload): Promise<{ ok: boolean; answer: CreateAnswer }>;
  /** `POST /items/{id}/delete`. */
  undo(taskId: number): Promise<{ ok: boolean; answer: Answer }>;
  /** `POST /items/{id}/attachments`, multipart. `null` on an unparseable body. */
  attach(taskId: number, file: QuickAddFile): Promise<Answer | null>;
  /** `document.dispatchEvent(new CustomEvent('tasks:task-created', …))`. */
  notifyTaskCreated(taskId: number, spaceId: number | null): void;
  /** `document.dispatchEvent(new CustomEvent('tasks:task-updated', …))`. */
  notifyTaskUpdated(taskId: number): void;
  /** Close the box, then open the task in place — `seams.ts`'s `openDrawer()`. */
  openTask(taskId: number): void;
  /** `window.sessionStorage`, read/write/clear of {@link DRAFT_KEY}. */
  draft: {
    read(): string | null;
    write(json: string): void;
    clear(): void;
  };
  /** `document.documentElement.lang || 'en'`. */
  locale(): string;
  /** `crypto.randomUUID()`, falling back where there is none. */
  newToken(): string;
  /** `window.TASKS_SPACE_ID`. */
  pageBoardId(): number | string | null;
  /**
   * The reader's first day of the week, ISO (1 Monday, 6 Saturday, 7 Sunday) —
   * what "next week" counts from. Absent reads as Monday.
   */
  weekStart?(): number;
  /**
   * The reader's own finished tasks matching `term` (`GET /quick-add/suggestions`
   * on the web, `view/suggest.ts` on a device). Absent: the box offers none.
   */
  suggest?(term: string): Promise<QuickSuggestion[]>;
}

/**
 * Never configured is a store nobody can use yet, and that is a mistake to
 * surface loudly rather than fail a fetch silently.
 */
const NO_PORT: QuickAddPort = new Proxy({} as QuickAddPort, {
  get(): never {
    throw new Error('quickAddState: configureQuickAddPort() was never called');
  },
});

let port: QuickAddPort = NO_PORT;

/** Wire the DOM/fetch/storage half in — called once, at the host's module scope. */
export function configureQuickAddPort(next: QuickAddPort): void {
  port = next;
}

/**
 * The fifty-five words and the twenty-eight parser spellings — `App\Services\QuickAddChrome`'s
 * bundle. Restated here rather than imported from `resources/js/web/chrome/types.ts`,
 * which Tier A may not reach; the two declarations describe the same shape.
 */
export interface QuickAddChromeBundle {
  labels: QuickAddLabels;
  quickWords: QuickWords;
  /** The web's copy of the reader's suggestions switch; absent is on (a device's port asks its own store). */
  suggestions?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────
// The constants `box.ts` carries above its own DOM guard.
// ─────────────────────────────────────────────────────────────────────────

/**
 * How long a space that refused its vocabulary is left alone —
 * `box.ts:404`, unchanged.
 *
 * ⚠️ A FAILURE IS NOT CACHED, BUT IT IS NOT RETRIED ON EVERY KEY EITHER.
 * Caching an empty vocabulary made `@person`, `#label` and `>column` resolve
 * to nothing for the life of the box after one dropped connection; retrying
 * with no pause is one request per character typed into a space that is down.
 */
export const RETRY_PAUSE = 3000;

/**
 * Where a half-written task waits out a reload — `box.ts:4363`, unchanged.
 *
 * ⚠️ sessionStorage, NOT localStorage, and the reason is the machine rather
 * than the mechanism: a draft is this tab's unfinished act, so it should
 * survive F5 and should NOT be sitting there tomorrow for whoever signs in
 * next on a shared desk.
 */
export const DRAFT_KEY = 'app.quickAdd.draft';

/** `box.ts:389`, unchanged. `key` is now a {@link QuickAddLabels} member. */
const REPEATS: Array<{ kind: string; unit: string; label: keyof QuickAddLabels }> = [
  { kind: 'daily', unit: 'day', label: 'repeatDaily' },
  { kind: 'weekly', unit: 'week', label: 'repeatWeekly' },
  { kind: 'monthly', unit: 'month', label: 'repeatMonthly' },
  { kind: 'yearly', unit: 'year', label: 'repeatYearly' },
  { kind: 'weekdays', unit: 'weekday', label: 'repeatWeekdays' },
];

/** Which label says what a change of space took away, by the kind it took. */
const DROPPED_WORD: Record<string, keyof QuickAddLabels> = {
  assignee: 'assigneeDropped',
  section: 'sectionDropped',
  label: 'labelDropped',
};

/** The four ranks' own words, by the value `RANKS` and the parser both use. */
const RANK_WORD: Record<string, keyof QuickAddLabels> = {
  urgent: 'priorityUrgent',
  high: 'priorityHigh',
  medium: 'priorityMedium',
  low: 'priorityLow',
};

// ─────────────────────────────────────────────────────────────────────────
// What the two endpoints answer with — `box.ts`'s own interfaces.
// ─────────────────────────────────────────────────────────────────────────

export interface BoardsAnswer {
  personal: { id: unknown; name: unknown };
  personals?: Array<{ id: unknown; name: unknown; default?: unknown }>;
  boards?: Array<{ id: unknown; name: unknown; workspace: unknown; tenant_id: unknown }>;
  preferred?: unknown;
  defaults?: Defaults | null;
}

/**
 * The shape read out of `/{space}/quick-add`.
 *
 * ⚠️ `users` IS THE ENDPOINT'S NAME AND `admins` IS OURS, deliberately — the
 * vocabulary is read by `quickAdd/parse.ts` under its own name.
 * `box.ts:2470` says the same thing and names what reading the wrong one cost
 * the drawer.
 */
export interface VocabularyAnswer {
  sections?: Section[];
  labels?: Label[];
  users?: Person[];
}

export interface CreateAnswer {
  success?: unknown;
  error?: unknown;
  task_id?: unknown;
}

/** `/items/{id}/delete`'s and `/items/{id}/attachments`'s shared shape. */
export interface Answer {
  success?: unknown;
  error?: unknown;
}

/** The parsed JSON body of a stored draft, before its fields are checked. */
interface DraftPayload {
  title?: unknown;
  note?: unknown;
  lines?: unknown;
}

/** What `nameCollisions` reads off a row's item beyond the `id` every kind carries. */
interface WithSpaceHint {
  workspace?: string;
  spaceId?: number | null;
}

/** One attachment held in the box, with a key that outlives a splice. */
interface HeldQuickFile {
  key: string;
  file: QuickAddFile;
}

// ─────────────────────────────────────────────────────────────────────────
// The state.
// ─────────────────────────────────────────────────────────────────────────

export interface QuickAddState {
  /** Whether the box is on screen. */
  open: boolean;
  /** The sentence, verbatim. Survives a close — see this file's own docblock. */
  value: string;
  /** Where the caret is, which is what decides the pending sigil token. */
  caret: number | null;
  /** The description, verbatim. */
  note: string;
  /** What the parser made of `value`. Null before the first parse. */
  parsed: Parsed | null;

  boards: Board[];
  /** The workspace whose boards are drawn first, or null. */
  preferred: number | null;
  /** What this reader's new tasks start out as. */
  defaults: Defaults | null;
  destination: Board | null;
  /** The space taken from the MENU, when one was — a pick is not ambiguous. */
  picked: Board | null;
  /** The section taken from a ROW, for the same reason. */
  pickedSection: Section | null;
  vocabularies: Record<string, { sections: Section[]; labels: Label[]; admins: Person[] } | undefined>;

  /** Whether the reader has taken a length OUT of this sentence. */
  lengthRemoved: boolean;
  link: Held | null;
  files: HeldQuickFile[];

  options: Option[];
  activeOption: number;

  panel: QuickAddPanel;
  when: QuickAddWhen;
  /** The month the calendar is showing — HELD, not derived from the date. */
  month: Month | null;

  status: QuickAddStatus | null;
  /** What a change of destination took away. */
  dropped: Dropped[];

  /**
   * Untouched multi-line paste: one task per line until collapsed or filed.
   * Null means the box is a single task again.
   */
  lines: string[] | null;
  /**
   * Bumped when `lines` is replaced wholesale (paste / restore), so Tier A can
   * remount uncontrolled row inputs. Keystroke edits do not bump it.
   */
  linesEpoch: number;

  sending: boolean;
  dragging: boolean;

  /** Keys the reader has clicked a mark to un-match, for the life of THIS draft. */
  rejected: string[];
  /** The reader's own finished tasks matching the title so far; see {@link askSuggestions}. */
  suggestions: QuickSuggestion[];
}

const EMPTY: QuickAddState = {
  open: false,
  value: '',
  caret: null,
  note: '',
  parsed: null,
  boards: [],
  preferred: null,
  defaults: null,
  destination: null,
  picked: null,
  pickedSection: null,
  vocabularies: {},
  lengthRemoved: false,
  link: null,
  files: [],
  options: [],
  activeOption: -1,
  panel: null,
  when: null,
  month: null,
  status: null,
  dropped: [],
  lines: null,
  linesEpoch: 0,
  sending: false,
  dragging: false,
  rejected: [],
  suggestions: [],
};

let state: QuickAddState = EMPTY;
const listeners = new Set<() => void>();

/** Whether a mounted host has the words to draw the box with. */
let available = false;

/** The fifty-five words and the twenty-eight parser spellings, or null. */
let bundle: QuickAddChromeBundle | null = null;

/** Vocabulary requests in flight, by space key. */
let loading: Record<string, Promise<void> | undefined> = {};

/** When a space's vocabulary last failed to load, by space key. */
let failedAt: Record<string, number | undefined> = {};

/** This attempt's idempotency key, and the identity it was minted for. */
let token: string | null = null;
let tokenFor: string | null = null;

/** The words the last successful send was made from, for Undo. */
let sent: { title: string; note: string } | null = null;

/**
 * Whether the Undo offered on the status line is already deleting.
 *
 * ⚠️ IT IS `box.ts:2092`'s `press.disabled`, AND IT HAS TO LIVE HERE BECAUSE
 * THE CONTROL HAS NO ATTRIBUTE. `QuickAddStatus.undo` is a label and a
 * callback; there is nowhere on it to say "busy". Released by
 * {@link announceSaved} — a fresh announcement is a fresh button in `box.ts` —
 * and by a refusal, which is the one case that re-enabled it there too.
 */
let undoing = false;

/**
 * Which "this has no name" sentence the status line is carrying, or false.
 *
 * ⚠️ IT IS AN OWNERSHIP CLAIM, NOT A CONDITION — `box.ts`'s own `state.naming`.
 * The same line carries refusals, the labels a board switch dropped, "filed in
 * Marketing" and the split offer, so the hint may only clear a line it wrote
 * itself.
 */
let naming: string | false = false;

/** A file's key, so a chip can be removed by identity rather than by index. */
let fileKeys = 0;

/** How many nested elements a file drag is currently inside. {@see enterQuickAddDrag} */
let dropDepth = 0;

/** Text to put in the box the next time it opens — `box.ts`'s own `seed`. */
let seed = '';

function notify(): void {
  listeners.forEach((listener) => listener());
}

function put(next: Partial<QuickAddState>): void {
  state = { ...state, ...next };
  notify();
}

/** For `QuickAddHost`'s `useSyncExternalStore`. */
export function subscribeQuickAdd(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function readQuickAdd(): QuickAddState {
  return state;
}

// ─────────────────────────────────────────────────────────────────────────
// The words.
// ─────────────────────────────────────────────────────────────────────────

/**
 * One of the fifty-five, or its own name while no bundle has arrived.
 *
 * ⚠️ THE KEY IS THE FALLBACK, exactly as `web/t.ts` answers a miss. A
 * plausible English sentence here would be the defect `t(key, 'Could not
 * save')` already cost this product once — English answered to Italian and
 * Spanish readers for the life of the repository.
 */
function word(name: keyof QuickAddLabels): string {
  return bundle === null ? String(name) : bundle.labels[name];
}

/**
 * A translated sentence with its own placeholders filled.
 *
 * ⚠️ DONE HERE BECAUSE THE SERVER CANNOT. `__()` resolved these on the way out
 * with no parameters, so `:board`, `:count` and `:name` arrive literal — the
 * same contract `ChromeBadge.title` already states for the activity count.
 */
function fill(text: string, params: Record<string, string | number>): string {
  let said = text;

  Object.keys(params).forEach((name) => {
    said = said.split(':' + name).join(String(params[name]));
  });

  return said;
}

/**
 * The spelling a picker writes, out of the pipe-separated list a locale offers.
 *
 * ⚠️ RESTATED, NOT IMPORTED, AND THAT IS NOT A CHOICE. `quickAddCalc.ts` has
 * this function and keeps it module-private; this batch may not add an export
 * to that file. Three lines, identical to `box.ts:876` and to
 * `quickAddCalc.ts`'s own — the first spelling in TABLE order, which is why
 * each entry lists the grammatical singular first.
 */
function firstSpelling(entry: unknown): string {
  return String(entry || '').split('|')[0].trim();
}

/** The sigil table the parser matches against. Empty until a bundle arrives. */
function quickWords(): QuickWords {
  return bundle === null ? {} : bundle.quickWords;
}

/**
 * The two words `durationLabel()` needs, and the only two this box takes from
 * the browser translator.
 *
 * ⚠️ ON THE BUNDLE, LIKE EVERY OTHER WORD IN THIS BOX. An earlier draft read
 * these two through `t()` on the argument that they are `js`-group keys
 * `PijuT` reaches perfectly well — which is true, and beside the point. The
 * date panel is Tier A and cannot call `t()` at all, so the words have to
 * travel as props whatever channel would have reached them; splitting two
 * words off onto a second channel only meant that the box drawing "1h 30m"
 * and the box drawing "1h 30min" were the same box on two different pages.
 * `QuickAddLabels` declares both (`durationUnitHour`/`durationUnitMinute`) and
 * `QuickAddChrome::labels()` ships both.
 */
function units(): { hour: string; minute: string } {
  return { hour: word('durationUnitHour'), minute: word('durationUnitMinute') };
}

// ─────────────────────────────────────────────────────────────────────────
// Saying things.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Put a sentence on the status line, or take one off.
 *
 * ⚠️ `tone` NAMES `box.ts`'s THREE STATES, AND THE MIDDLE ONE HAS NO CLASS.
 * `tell(message, true)` is a statement and draws `.is-quiet`; `tell(message)`
 * is a REFUSAL and draws neither class, leaving the line in its own colour;
 * `announceSaved`/`announceMany` draw `.is-done`. `QuickAddStatus.tone` spells
 * those 'quiet', 'refusal' and 'done'. An earlier draft of this file emitted
 * 'asking' for the middle one: `is-asking` was a real class, but it belonged
 * to `.tasks-qa-link`'s pulse (`app-quick-add.css:354`, deleted in round 6
 * (2026-09-18); `box.ts:2583`) — a
 * different element answering a different question, already carried by
 * `Held.asking`.
 *
 * @param message Empty clears the line.
 * @param quiet A statement rather than a refusal.
 */
function tell(message: string, quiet?: boolean): void {
  put({
    status: message === '' ? null : { text: message, tone: quiet === true ? 'quiet' : 'refusal' },
  });
}

/**
 * Say a task was made, and offer the two things to do next.
 *
 * ⚠️ A FILE THAT WOULD NOT GO IS SAID HERE AND NOWHERE ELSE. It is not a
 * failed save — the task exists, and Undo is still the right offer — so it is
 * a sentence added to this line rather than a refusal replacing it. The
 * server's own message is carried through: it names the limit.
 *
 * @param taskId
 * @param boardName
 * @param failures Files that could not be attached.
 * @param carried How many were held when the task was made.
 */
function announceSaved(taskId: number, boardName: string, failures: string[], carried: number): void {
  // ⚠️ A NEW CONTROL IS A NEW BUTTON, AND `box.ts` DISABLED THE BUTTON.
  // {@link undoQuickAdd}'s guard is this file's stand-in for `press.disabled`,
  // and `box.ts` built a fresh `<button>` per announcement — so the guard has
  // to be released when a fresh one is offered, or the SECOND task filed in a
  // session would have an Undo that silently did nothing.
  undoing = false;

  const missed = failures || [];
  let said = fill(word('saved'), { board: boardName });

  if (missed.length > 0) {
    said += ' ' + (missed.length === carried
      ? (missed.length === 1 ? missed[0] : word('filesNone') + ' ' + missed[0])
      : fill(word('uploadPartial'), { failed: missed.length, total: carried }) + ' ' + missed[0]);
  }

  put({
    status: {
      text: said,
      tone: 'done',
      open: { label: word('openTask'), href: openTaskHref(taskId), onPress: () => openQuickAddTask(taskId) },
      undo: { label: word('undo'), onPress: () => undoQuickAdd(taskId) },
    },
  });
}

/** @param count @param boardName */
function announceMany(count: number, boardName: string): void {
  put({
    status: {
      text: fill(word('splitDone'), { count, board: boardName }),
      tone: 'done',
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────
// The two things a finished create offers.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The way back out of a task that has just been filed.
 *
 * ⚠️ IT IS THE SAME DELETE THE REST OF THE PRODUCT USES, so an undone task is
 * in the bin rather than gone: this is a composer's undo, not a shredder. And
 * the sentence comes back where nothing has been typed over it, because undo
 * means "as it was".
 */
export function undoQuickAdd(taskId: number): void {
  // ⚠️ ONE PRESS, AND THE SECOND ONE IS REFUSED — `box.ts:2092`'s own
  // `press.disabled = true`, which this control has no attribute for
  // (`QuickAddStatus.undo` is a label and a callback) and therefore has to
  // hold itself. Two presses sent two `POST /items/{id}/delete`: the first
  // deleted the task and said "undone", the second was refused by a server that
  // no longer had it, and its failure overwrote the line with "undoFailed" —
  // the box telling the reader their undo had failed immediately after it
  // worked.
  if (undoing) {
    return;
  }

  undoing = true;

  const was = sent;

  port.undo(Number(taskId))
    .then(({ ok, answer }) => {
      if (!ok || !answer.success) {
        throw new Error(String(answer.error || word('saveFailed')));
      }

      return answer;
    })
    .then(() => {
      // ⚠️ ONLY INTO A BOX NOBODY HAS TOUCHED. The box stays open after an
      // add, so by the time Undo is pressed there may be a second task half
      // typed in it — putting the first one back over that would be a second
      // mistake to undo.
      if (was && state.value === '' && state.note.trim() === '') {
        put({ value: was.title, note: was.note });
        renderAt(was.title.length);
      }

      // ⚠️ AND THE PAGE BEHIND IS TOLD, because it was told about the add.
      port.notifyTaskUpdated(Number(taskId));

      tell(word('undone'), true);
    })
    .catch(() => {
      // ⚠️ AND IT COMES BACK ON A REFUSAL, exactly as `box.ts` re-enables its
      // own button there: a delete that failed is one the reader may well want
      // to try again, and the line they are being shown says so.
      undoing = false;
      tell(word('undoFailed'));
    });
}

/**
 * Where the task just made lives, as an address.
 *
 * ⚠️ IT IS A LINK BECAUSE IT HAS TO SURVIVE A MIDDLE CLICK. `box.ts:2168`
 * draws `<a href="/items/{id}/open">` here rather than a `<button>` wherever
 * `window.TasksDrawer.open` is absent, and the reason is not the fallback: it
 * is that this control is the only way back to the task just filed, because
 * the space behind the box is deliberately not repainted. An earlier draft of
 * this file argued the branch had no case left — `TaskPanelHost` is mounted
 * beside this box on every page `Shell.tsx` draws, so the panel is never
 * absent — and that argument answers the wrong question. `QuickAddStatus.open`
 * carries an `href` AND an `onPress`: the address is what a middle click, a
 * ⌘-click and "open in new tab" use, and the press below is what a plain one
 * takes. Both, not either.
 */
function openTaskHref(taskId: number): string {
  return '/items/' + Number(taskId) + '/open';
}

/**
 * The way to the task just made, on a plain press.
 *
 * ⚠️ CLOSED FIRST, AND THE PANEL OPENED ONCE IT IS — `box.ts:2211`'s
 * `openInPlace()`, whose whole argument is that two overlays each taking the
 * page's scroll away leave the body locked by one that is already gone.
 *
 * ⚠️ AND IT IS `seams.ts`'s `openDrawer()`, NOT `window.TasksDrawer`.
 * `box.ts` feature-detects that global; this host is mounted by `Shell.tsx`
 * alone and `TaskPanelHost` is mounted beside it on every one of those pages,
 * so the panel is always there to open in place. {@see openTaskHref} for the
 * half of this control that a plain press does NOT take.
 */
export function openQuickAddTask(taskId: number): void {
  closeQuickAdd();
  port.openTask(Number(taskId));
}

// ─────────────────────────────────────────────────────────────────────────
// Reading the sentence.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The vocabulary a space offers, or an empty one while it is being fetched.
 *
 * ⚠️ THE SPACE LIST IS ALWAYS IN IT, whichever space is chosen: `/space` has to
 * go on resolving after a switch, or the reader could change destination
 * exactly once.
 */
function vocabularyFor(board: Board | null): Vocabulary {
  const held = board ? state.vocabularies[String(board.id)] : undefined;

  return {
    boards: state.boards,
    sections: held ? held.sections : [],
    labels: held ? held.labels : [],
    admins: held ? held.admins : [],
  };
}

/**
 * The parse, with a picked section put back over the one the NAME resolved to.
 *
 * ⚠️ AND THE PICK DROPS ITSELF HERE rather than being cleared from outside.
 * Every parse goes through this, so a pick that has gone stale cannot survive
 * one.
 *
 * @param parsed Mutated in place. @returns The same object.
 */
function ownSection(parsed: Parsed, board: Board | null): Parsed {
  const pick = sectionPick(parsed.section, state.pickedSection, vocabularyFor(board).sections);

  state = { ...state, pickedSection: pick };

  if (pick !== null) {
    parsed.section = pick;
  }

  return parsed;
}

/**
 * Read a task out of ANY sentence, against a space.
 *
 * ⚠️ `rejected` RIDES EVERY CALL, not only the ones the reader triggers by
 * typing: a paste, a board switch's re-parse and a length-panel redraw all go
 * through here and all must keep honouring a click made on an earlier parse of
 * this same draft.
 */
function readText(text: string, board: Board | null, caret: number | null): Parsed {
  const parsed = parse(text, {
    now: new Date(),
    locale: port.locale(),
    words: quickWords(),
    vocabulary: vocabularyFor(board),
    rejected: state.rejected,
    caret,
    weekStart: port.weekStart?.(),
  }) as unknown as Parsed;

  return ownSection(parsed, board);
}

// ─────────────────────────────────────────────────────────────────────────
// What is fetched — through the port. See {@link QuickAddPort}.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The spaces this reader may file into, fetched once.
 *
 * ⚠️ THE PERSONAL SPACE LEADS, and it is the only entry whose id is not a
 * number. It may also have no id at all — nobody has one until they use it,
 * and its endpoint makes it on the way past.
 */
/**
 * Bumped by {@link resetQuickAddCaches}: an answer asked for before a reset
 * lands after the newer one would otherwise put the old boards back.
 */
let generation = 0;

function loadBoards(): Promise<void> {
  if (state.boards.length > 0) {
    return Promise.resolve();
  }

  const asked = generation;

  return port.loadBoards().then((answer) => {
    if (asked !== generation) {
      return;
    }

    // ⚠️ ONE "MY TASKS", ABOVE THE WORKSPACES. Older answers that carried one
    // per workspace are collapsed to the default so a cached response cannot
    // put three of them back under the headings.
    const personals = answer.personals && answer.personals.length > 0
      ? answer.personals
      : [{ id: answer.personal.id, name: answer.personal.name, default: true }];
    const chosen = personals.find((entry) => entry.default) || personals[0];
    const boards: Board[] = [{
      id: PERSONAL,
      name: String(chosen.name || ''),
      spaceId: chosen.id === null || chosen.id === undefined ? null : Number(chosen.id),
      // ⚠️ EMPTY ON PURPOSE. `groupBoards` keys by tenantId; null puts this row
      // in the nameless group drawn above every company heading.
      workspace: '',
      tenantId: null,
    }];

    (answer.boards || []).forEach((board) => {
      boards.push({
        id: Number(board.id),
        name: String(board.name || ''),
        spaceId: Number(board.id),
        workspace: String(board.workspace || ''),
        // ⚠️ THE ID IS WHAT THE PANEL GROUPS BY, not the name — two workspaces
        // may be called the same thing.
        tenantId: Number(board.tenant_id || 0) || null,
      });
    });

    // ⚠️ A DESTINATION THE NEW LIST NO LONGER HAS — archived, or access
    // lost since the last answer — is chosen again rather than filed into.
    const was = state.destination;
    const destination = was && !boards.some((board) => board.id === was.id)
      ? destinationFor(null, port.pageBoardId(), boards)
      : was;

    put({
      boards,
      destination,
      preferred: Number(answer.preferred || 0) || null,
      defaults: answer.defaults || null,
    });
  });
}

/**
 * One space's sections, labels and people.
 *
 * ⚠️ THE PERSONAL SPACE THAT DOES NOT EXIST YET HAS NO VOCABULARY, and asking
 * for one would mean creating it — which opening a picker is not a request to
 * do.
 */
function loadVocabulary(board: Board): Promise<void> {
  const key = String(board.id);

  if (state.vocabularies[key]) {
    return Promise.resolve();
  }

  if (board.spaceId === null) {
    put({ vocabularies: { ...state.vocabularies, [key]: { sections: [], labels: [], admins: [] } } });

    return Promise.resolve();
  }

  // Two readers of this method — the space-change branch and the per-keystroke
  // top-up — must not both put the same request on the wire.
  const inFlight = loading[key];

  if (inFlight) {
    return inFlight;
  }

  // ⚠️ A FAILURE IS NOT CACHED, BUT IT IS NOT RETRIED ON EVERY KEY EITHER.
  // {@see RETRY_PAUSE}
  const failed = failedAt[key];

  if (failed !== undefined && Date.now() - failed < RETRY_PAUSE) {
    return Promise.resolve();
  }

  // ⚠️ `/{spaceId}/quick-add`, AND IT 302s TO `/spaces/{id}/quick-add` —
  // measured in a browser. Anything matching on the redirect TARGET (a test's
  // fetch stub, a service worker rule, a proxy) never matches: the request
  // this module makes is the short one.
  const asked = generation;
  const flight = port.loadVocabulary(Number(board.spaceId))
    .then((answer) => {
      if (asked !== generation) {
        return;
      }

      put({
        vocabularies: {
          ...state.vocabularies,
          [key]: {
            sections: answer.sections || [],
            labels: answer.labels || [],
            // The wire says `users` and this object says `admins`.
            admins: answer.users || [],
          },
        },
      });

      delete failedAt[key];
    })
    .catch(() => {
      failedAt[key] = Date.now();

      // The box goes on working meanwhile — a title, a date and a time need no
      // vocabulary — so this says what still works rather than what does not.
      tell(word('vocabularyFailed'), true);
    })
    .then(() => {
      delete loading[key];
    });

  loading[key] = flight;

  return flight;
}

/**
 * Make sure the destination's vocabulary is on its way, and redraw when it
 * lands.
 *
 * ⚠️ CALLED ON EVERY RENDER, not only when the space changes. The space-change
 * branch was the only thing that ever asked, so a load that failed was never
 * asked for again. This is the top-up that makes "not cached on failure" mean
 * something.
 */
function ensureVocabulary(board: Board | null): void {
  const key = board ? String(board.id) : '';

  if (!board || state.vocabularies[key] || loading[key]) {
    return;
  }

  void loadVocabulary(board).then(() => {
    // Only if it actually arrived: a paused retry resolves too.
    if (state.vocabularies[key] && state.destination && String(state.destination.id) === key) {
      draw(readText(state.value, board, state.caret));
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────
// The whole draw.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Parse, resolve the destination, and repaint everything.
 *
 * ⚠️ A CHANGE OF SPACE IS RE-READ, NOT PATCHED, AND THIS BRANCH RETURNS.
 * Falling through to the draw at the foot painted the new destination beside
 * chips still resolved against the space before it — an assignee under a space
 * that cannot see them, on screen for as long as the fetch took.
 */
function renderAt(caret: number | null): void {
  const against = state.destination;
  const parsed = readText(state.value, against, caret);
  let chosen = parsed.board;

  state = { ...state, caret };

  // ⚠️ A PICKED SPACE BEATS THE TEXT THAT NAMES IT, for as long as the text
  // still names it. Two spaces may be called the same thing and the parser can
  // only match a name.
  if (state.picked !== null) {
    if (chosen && String(chosen.name) === String(state.picked.name)) {
      chosen = state.picked;
    } else {
      state = { ...state, picked: null };
    }
  }

  if (chosen && (!state.destination || String(chosen.id) !== String(state.destination.id))) {
    moveTo(chosen, parsed);

    return;
  }

  if (!state.destination) {
    state = {
      ...state,
      destination: destinationFor(null, port.pageBoardId(), state.boards),
    };
  }

  ensureVocabulary(state.destination);

  draw(parsed);
}

/**
 * Move the draft to another space, and say what the move took away —
 * `box.ts:3985-4013`, extracted here because TWO doors reach it.
 *
 * ⚠️ A CHANGE OF SPACE IS RE-READ, NOT PATCHED. Everything a sigil resolved was
 * resolved against the space that was chosen at the time, so the sentence is
 * parsed again against the new one and the two answers compared — the parser
 * stays the only authority on what resolves.
 *
 * ⚠️ AND NOTHING IS DRAWN UNTIL THE VOCABULARY LANDS. `renderAt` RETURNS at the
 * call above rather than falling through to its own draw: painting the new
 * destination beside chips still resolved against the space before it puts an
 * assignee under a space that cannot see them on screen for as long as the
 * fetch takes. One frame, and it states something untrue.
 *
 * ⚠️ IT WAS EXTRACTED BECAUSE THE PERSONAL SPACE NEVER REACHED IT.
 * `pickQuickAddBoard` writes NO token for "My tasks" — `destinationFor()`
 * already answers with it, and `/My tasks` in the sentence would be a word the
 * reader then has to delete to file anywhere else — so the re-parse finds no
 * space named in the sentence, `renderAt`'s branch above never fires, and a
 * move onto My tasks dropped the assignee, the section and the labels in
 * silence. It is the one destination in the list where dropping them is
 * CERTAIN: a personal space has no members and no columns.
 *
 * ⚠️ AND IT IS A FIX, NOT A PORT. `box.ts:2864`'s `pickBoard()` writes
 * `'/' + board.name` for EVERY row including the personal one, so the Blade
 * reaches its own copy of this branch through the parser — at the cost of
 * `/My tasks` sitting in the sentence, which is the thing this store
 * deliberately does not do. Keeping the improvement is what opened the hole,
 * and the user ruled in round 4b-ii's review that a defect met on the way is
 * fixed rather than documented.
 *
 * @param to The space the draft is moving to.
 * @param was The sentence as it parsed against the space it is leaving.
 */
function moveTo(to: Board, was: Parsed): void {
  state = { ...state, destination: to };

  void loadVocabulary(to).then(() => {
    const now = readText(state.value, to, state.caret);
    const dropped = revalidate(was, now);

    if (dropped.length > 0) {
      put({
        dropped,
        status: {
          text: dropped
            .map((one) => fill(word(DROPPED_WORD[one.kind] || 'labelDropped'), {
              name: one.name,
              board: to.name,
            }))
            .join(' '),
          tone: 'refusal',
        },
      });
    } else {
      put({ dropped: [], status: null });
    }

    draw(now);
  });
}

/**
 * Which row of a freshly built menu is under the keyboard — `box.ts:3853-3861`,
 * `drawMenu()`'s own two branches.
 *
 * ⚠️ A MENU WITH ROWS IN IT ALWAYS HAS ONE LIT, AND IT IS ROW 0. That is not
 * decoration: `Enter` over an open menu ACCEPTS the active row, and with `-1`
 * there is nothing to accept — `box.ts`'s own `accept(-1, …)` returns at its
 * guard, so Enter fell through and filed a task literally named "Draft the
 * brief @ma". The Blade box lights the first row the instant `@` offers
 * anything (`scratchpad/shots-blade/qa--menu-person.png`), and every key this
 * store answers reads the index from here.
 *
 * @param rows How many the menu is about to draw.
 */
function activeRow(rows: number): number {
  if (rows === 0) {
    return -1;
  }

  return state.activeOption < 0 || state.activeOption >= rows ? 0 : state.activeOption;
}

/**
 * Everything that follows from one parse.
 *
 * ⚠️ `keepDraft()` RUNS ON EVERY DRAW, which is what makes "throw this away"
 * survive a reload: it removes what it holds the moment both fields are empty.
 */
function draw(parsed: Parsed): void {
  const options = optionsFor(parsed);

  put({
    lengthRemoved: lengthGoneFrom(state.parsed, parsed, state.lengthRemoved),
    parsed,
    options,
    activeOption: activeRow(options.length),
  });

  keepDraft();
  drawNameHint();
}

/**
 * Say that the words so far are all grammar, before anybody presses.
 *
 * ⚠️ THE MARK, NOT A FLAG, so an unchanged hint is left alone: rebuilding it on
 * every keystroke would put the quiet styling back over a refusal somebody has
 * just been given, and take the promote button out from under a pointer on its
 * way to it.
 */
function drawNameHint(): void {
  // Multi-line paste owns the status line (Add as description). A grammar-only
  // first row must not replace that offer with the "no name" hint.
  if (state.lines !== null && state.lines.length > 1) {
    return;
  }

  const empty = state.parsed === null || state.parsed.title === '';
  const wanted = empty && (state.value !== '' || state.note.trim() !== '') ? nameMark() : false;

  if (wanted === naming) {
    return;
  }

  if (wanted === false) {
    // ⚠️ ONLY A LINE THIS HINT WROTE ITSELF. See `naming`'s own note.
    if (naming !== false) {
      naming = false;
      tell('');
    }

    return;
  }

  naming = wanted;
  sayNoName(true);
}

/** Which of the two "no name" sentences this box is carrying. {@see sayNoName} */
function nameMark(): string {
  const brief = state.note.trim() !== '';

  return (state.value === '' && brief ? 'in_note' : 'no_name') + (brief ? ':offer' : '');
}

/**
 * Say that this box has no name in it, in the words its state deserves.
 *
 * ⚠️ TWO SENTENCES, BECAUSE THEY ARE TWO MISTAKES. A title that parsed to
 * nothing is a reader who typed only grammar; an empty title under a written
 * brief is a reader who typed the task one field too low. The second one is
 * also the one this file can fix, so it comes with the button that fixes it.
 *
 * @param quiet A statement rather than a refusal.
 * @returns The mark now on the line. {@see nameMark}
 */
function sayNoName(quiet: boolean): string {
  const brief = state.note.trim() !== '';

  put({
    status: {
      text: word(state.value === '' && brief ? 'nameInNote' : 'noName'),
      tone: quiet ? 'quiet' : 'refusal',
      // ⚠️ IT MOVES THE WORDS AND STOPS THERE, where the split offer beside it
      // files. Promoting a line puts it under the grammar, so the reader has
      // to SEE what the sentence became before it is filed.
      undo: brief ? { label: word('useNoteLine'), onPress: promoteNote } : null,
    },
  });

  return nameMark();
}

/**
 * Take the brief's first written line and put it in front of the sentence.
 *
 * ⚠️ IN FRONT OF IT, NOT OVER IT — the title may already hold the grammar this
 * whole hint is about. ⚠️ AND ONLY THE FIRST WRITTEN LINE: a brief that opens
 * with a blank line has one because somebody pressed Enter.
 */
function promoteNote(): void {
  const lines = state.note.split('\n');
  let at = 0;

  while (at < lines.length && lines[at].trim() === '') {
    at += 1;
  }

  if (at >= lines.length) {
    return;
  }

  const moved = lines[at].trim();
  const left = lines.slice(0, at).concat(lines.slice(at + 1)).join('\n');
  const value = state.value === '' ? moved : moved + ' ' + state.value;

  naming = false;
  put({ value, note: left.trim() === '' ? '' : left, status: null });
  renderAt(moved.length);
}

// ─────────────────────────────────────────────────────────────────────────
// The sigil menu — `box.ts:3729`'s `optionsFor`, its two helpers, and nothing
// else. Pure, but never exported from `box.ts`: all three read `state`.
// ─────────────────────────────────────────────────────────────────────────

/** What a done section says about itself, beside its name. */
function doneHint(section: Section | null): string | null {
  return section && section.is_done ? word('sectionDone') : null;
}

/**
 * Give rows that share a name something to tell them apart by.
 *
 * ⚠️ ONLY WHERE THERE IS A COLLISION, and it APPENDS rather than overwrites —
 * sections come in carrying a hint of their own, and a number that replaced
 * that warning would be the disambiguation costing the reader the fact that
 * matters more.
 *
 * @param rows Mutated in place.
 */
function nameCollisions(rows: Option[]): void {
  const seen: Record<string, number> = {};

  // ⚠️ THE WORKSPACE ALREADY TELLS TWO ROWS APART. Every workspace's "My tasks"
  // is called "My tasks", and each row already carries its workspace as the
  // hint — a number after that is noise.
  // ⚠️ `\u0000` AS AN ESCAPE, NEVER AS A LITERAL BYTE — `box.ts:3826` writes
  // it this way and so must this. A real NUL in a source file makes every
  // tool that reads the tree treat this module as binary: `grep` answers
  // "Binary file … matches" and prints nothing, so a search for anything in
  // this 2,400-line file silently returns no lines at all.
  const keyOf = (row: Option): string =>
    row.name + '\u0000' + (row.item && (row.item as WithSpaceHint).workspace
      ? String((row.item as WithSpaceHint).workspace)
      : '');

  rows.forEach((row) => {
    seen[keyOf(row)] = (seen[keyOf(row)] || 0) + 1;
  });

  rows.forEach((row) => {
    const number = row.item ? (row.item as WithSpaceHint).spaceId || row.item.id : null;

    if (seen[keyOf(row)] > 1 && number) {
      row.hint = row.hint ? row.hint + ' · #' + number : '#' + number;
    }
  });
}

/** The rows the sigil under the caret offers. */
function optionsFor(parsed: Parsed): Option[] {
  if (!parsed.pending) {
    return [];
  }

  const query = parsed.pending.query.toLowerCase();
  const vocabulary = vocabularyFor(state.destination);
  const rows: Option[] = [];

  function offer(
    items: Array<Board | Section | Label | Person>,
    field: string,
    hint: string | null,
    kind: string
  ): void {
    items.forEach((item) => {
      const row = item as unknown as Record<string, unknown>;
      const name = String(row[field] || '');
      // ⚠️ THE HINT IS SEARCHED TOO, WHERE THERE IS ONE — `@` writes a username
      // into the sentence and a username need not be a piece of the name it
      // belongs to.
      const also = hint ? String(row[hint] || '') : '';

      if (
        query === ''
        || name.toLowerCase().indexOf(query) !== -1
        || (also !== '' && also.toLowerCase().indexOf(query) !== -1)
      ) {
        rows.push({ kind, name, hint: also, item });
      }
    });
  }

  if (parsed.pending.sigil === '@') {
    offer(vocabulary.admins, 'name', 'username', 'assignee');
  } else if (parsed.pending.sigil === '#') {
    offer(vocabulary.labels, 'name', null, 'label');
  } else if (parsed.pending.sigil === '/') {
    offer(vocabulary.boards, 'name', 'workspace', 'board');
    nameCollisions(rows);
  } else if (parsed.pending.sigil === '>') {
    offer(vocabulary.sections, 'name', null, 'section');

    // A post-pass, because `offer` reads a hint off a NAMED FIELD and this one
    // is a sentence about a boolean.
    rows.forEach((row) => {
      row.hint = doneHint(row.item as Section | null) || '';
    });

    nameCollisions(rows);
  }

  // ⚠️ "Create the label «x»" IS A ROW IN THE SAME LIST, last and only when
  // nothing is called that already — offered as a choice rather than happening
  // silently, because it adds a word the whole space then lives with.
  if (parsed.pending.sigil === '#' && query !== '') {
    const exact = vocabulary.labels.some((label) => String(label.name).toLowerCase() === query);

    if (!exact) {
      rows.push({
        kind: 'create-label',
        name: parsed.pending.query,
        hint: '',
        item: null,
        create: true,
      });
    }
  }

  return rows;
}

// ─────────────────────────────────────────────────────────────────────────
// Writing into the sentence.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The mark of one kind, for a span to replace.
 *
 * ⚠️ THE LAST, NOT THE FIRST — `box.ts:2644`, and it agrees with the parser:
 * on the single-valued tokens the parser takes the last one it read, because
 * "!3 … !1" is somebody changing their mind rather than two priorities. Taking
 * `found[0]` here made every picker in the box write over the token the parser
 * had already discarded: "Buy milk !3 later !1" with High picked became "Buy
 * milk !2 later !1", which still reads as urgent — the pick visibly did
 * nothing, and it is the same for the date, the time and the repeat rule.
 */
function markOf(parsed: Parsed | null, kind: string, matching?: (mark: Mark) => boolean): Mark | null {
  if (!parsed) {
    return null;
  }

  const found = parsed.marks.filter((mark) => mark.kind === kind && (!matching || matching(mark)));

  return found.length > 0 ? found[found.length - 1] : null;
}

/**
 * One token written into the sentence, replaced, or taken out.
 *
 * ⚠️ AND THE MENU'S ROW GOES WITH IT — `box.ts`'s own `writeToken` sets
 * `state.active = -1` before it re-renders. The sentence this writes is not the
 * sentence the row was chosen against, so carrying the index over would leave
 * the keyboard pointing at whatever now happens to sit at that offset.
 * {@link draw} puts it back to 0 the moment there are rows again.
 */
function writeToken(span: { start: number; end: number } | null, written: string): void {
  const next = rewrite(state.value, span, written);

  put({ value: next.text, activeOption: -1 });
  renderAt(next.caret);
}

// ─────────────────────────────────────────────────────────────────────────
// The draft.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Remember the sentence, the brief, and an open multi-line paste.
 *
 * ⚠️ THE TEXT AND NOTHING ELSE. A picked space, a resolved assignee and a
 * section id were all resolved against a vocabulary that may have changed
 * while the draft sat there.
 *
 * ⚠️ AND A DRAFT OF NOTHING IS NOT A DRAFT. Emptying both fields (and any
 * multi-line rows) removes it, so a box that was cleared does not come back
 * full.
 */
function keepDraft(): void {
  try {
    const many = state.lines !== null && state.lines.length > 1;

    if (state.value === '' && state.note.trim() === '' && !many) {
      port.draft.clear();

      return;
    }

    port.draft.write(JSON.stringify({
      title: state.value,
      note: state.note,
      lines: many ? state.lines : null,
    }));
  } catch {
    // A draft that cannot be remembered is still on screen. Private mode throws
    // on the accessor itself, which is not a reason to stop composing.
  }
}

/** The draft, if there is one worth putting back. Every field checked. */
function draft(): { title: string; note: string; lines: string[] | null } | null {
  try {
    const raw = port.draft.read();

    if (!raw) {
      return null;
    }

    const held: unknown = JSON.parse(raw);

    if (!held || typeof held !== 'object') {
      return null;
    }

    const stored = held as DraftPayload;
    const title = typeof stored.title === 'string' ? stored.title : '';
    const brief = typeof stored.note === 'string' ? stored.note : '';
    const lines = Array.isArray(stored.lines)
      ? stored.lines.filter((line): line is string => typeof line === 'string' && line.trim() !== '')
      : null;

    if (lines !== null && lines.length > 1) {
      return { title: lines[0] ?? title, note: '', lines };
    }

    return title === '' && brief === '' ? null : { title, note: brief, lines: null };
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// The files.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Post one held file to the task that has just been made.
 *
 * ⚠️ NO Content-Type HEADER. The browser has to set it itself so it can add the
 * multipart boundary; a JSON header would make the body unparseable and
 * `$request->file('file')` null.
 *
 * @returns Rejects with the server's own message.
 */
function postFile(taskId: number, file: QuickAddFile): Promise<void> {
  return port.attach(taskId, file).then((answer) => {
    if (!answer || !answer.success) {
      // The size and blocked-extension refusals arrive here naming the actual
      // limit. Ours would tell the reader less.
      throw new Error(String((answer && answer.error) || word('saveFailed')));
    }
  });
}

/**
 * Send the whole held selection to a task that now exists.
 *
 * ⚠️ SEQUENTIAL. Every upload is a full multipart body against a 25 MB limit,
 * so firing five at once is five uploads competing for one connection pool with
 * no way to say which is where. In sequence the counter means something and a
 * refusal names its file.
 *
 * ⚠️ IT NEVER REJECTS. One file over the limit is no reason to report the TASK
 * as unsaved — it was saved, and the caller has already cleared the box.
 *
 * @returns What could not be attached, named.
 */
function attachTo(taskId: number, carried: QuickAddFile[]): Promise<string[]> {
  if (!taskId || carried.length === 0) {
    return Promise.resolve([]);
  }

  const failures: string[] = [];

  function next(index: number): Promise<string[]> {
    if (index >= carried.length) {
      return Promise.resolve(failures);
    }

    tell(
      carried.length > 1
        ? fill(word('uploadingCount'), { done: index + 1, total: carried.length })
        : word('uploading'),
      true
    );

    return postFile(taskId, carried[index])
      .catch((error: Error) => {
        failures.push((carried[index].name || '') + ': ' + error.message);
      })
      .then(() => next(index + 1));
  }

  return next(0);
}

// ─────────────────────────────────────────────────────────────────────────
// The send.
// ─────────────────────────────────────────────────────────────────────────

/**
 * POST one payload and answer with what the server said.
 *
 * ⚠️ THE ONE PLACE A TASK IS CREATED FROM THIS BOX. Both the single send and
 * the split share it, so "the server refused" reads the same either way.
 */
function postTask(payload: Payload, board: Board): Promise<Record<string, unknown>> {
  // ⚠️ NO `tenant_id` FOR "MY TASKS". `/personal/items` always creates in the
  // personal workspace and ignores any workspace the client might still name.
  return port.create(board, payload).then(({ ok, answer }) => {
    if (!ok || !answer.success) {
      throw new Error(String(answer.error || word('saveFailed')));
    }

    return answer as Record<string, unknown>;
  });
}

/** Shut the box's two fields for the length of a write, or open them again. */
function working(busy: boolean): void {
  put({ sending: busy });
}

/** Put the default sentence in an EMPTY box, and the caret after it. */
function seedDefaults(): boolean {
  if (state.value !== '') {
    return false;
  }

  const opening = defaultSentence(state.defaults, quickWords());

  if (opening === '') {
    return false;
  }

  put({ value: opening });
  renderAt(opening.length);

  return true;
}

// ─────────────────────────────────────────────────────────────────────────
// What the box answers back with — the view's own callbacks.
// ─────────────────────────────────────────────────────────────────────────

/**
 * A keystroke in the sentence.
 *
 * ⚠️ THE STATUS LINE IS CLEARED BY ANY KEYSTROKE, and so is the multi-line
 * draft — except while that draft is open: editing the first row updates
 * `lines[0]` and leaves the rest alone. `box.ts`'s own `input` listener, and
 * the link rule is not "when the box is empty": typing over a selected
 * sentence replaces it in one step and never passes through empty, so a link
 * pasted for one task was filed in the description of the next one typed here.
 */
export function changeQuickAddValue(value: string, caret: number | null): void {
  naming = false;

  const link = state.link !== null && value.indexOf(state.link.title) === -1 ? null : state.link;

  if (state.lines !== null && state.lines.length > 1) {
    const next = state.lines.slice();

    next[0] = value;
    put({ value, lines: next, dropped: [], link });
    renderAt(caret);

    return;
  }

  put({ value, status: null, dropped: [], link, lines: null });
  renderAt(caret);
  askSuggestions();
}

/**
 * A keystroke on a paste-preview row below the first.
 *
 * ⚠️ INDEX IS INTO `state.lines`, NOT THE SLICE THE VIEW MAPS. Row 2 is
 * index 1. The first row goes through {@link changeQuickAddValue}.
 */
export function changeQuickAddLine(index: number, value: string): void {
  if (state.lines === null || index < 1 || index >= state.lines.length) {
    return;
  }

  const next = state.lines.slice();

  next[index] = value;
  put({ lines: next });
}

/**
 * Drop one row from a multi-line paste.
 *
 * ⚠️ BELOW TWO ROWS THE BOX IS A SINGLE TASK AGAIN — the multi draft and its
 * status offer both go. Clearing every row is still {@link clearQuickAdd}.
 */
export function removeQuickAddLine(index: number): void {
  if (state.lines === null || index < 0 || index >= state.lines.length) {
    return;
  }

  const next = state.lines.filter((_, at) => at !== index);

  if (next.length < 2) {
    const title = next[0] ?? '';

    put({ lines: null, value: title, note: '', status: null });
    renderAt(title.length);

    return;
  }

  // Index keys on uncontrolled row inputs — drop one and the last row's
  // DOM node is what unmounts unless everything remounts with the new list.
  put({ lines: next, value: next[0] ?? '', linesEpoch: state.linesEpoch + 1 });
  renderAt((next[0] ?? '').length);
}

/**
 * The caret moved, and nothing else did.
 *
 * ⚠️ IT IS NOT A KEYSTROKE, AND `changeQuickAddValue` IS THE WRONG DOOR FOR
 * IT. That one clears the status line, drops the split offer and lets go of a
 * pasted address whose name has been typed away — none of which a reader
 * pressing Home or clicking into the middle of their own sentence has asked
 * for. What a caret move DOES change is `parsed.pending`, and with it whether
 * `@`, `#`, `/` and `>` are offering anything at all, which is why `box.ts`
 * re-renders on `click` and on the four caret keys (`:5355`, `:5441`) and does
 * nothing else there either.
 *
 * ⚠️ AND IT IS THE CONTAINER THAT CALLS IT. `@piju/ui`'s `TextInput` has no
 * selection channel — `QuickAddBoxProps.caret`'s own docblock — so
 * `QuickAddHost.tsx` reads `selectionStart` off the real field, scoped to the
 * overlay's own root, and hands the offset here.
 *
 * @param caret Where the caret is now, or `null` where the field has none.
 */
export function moveQuickAddCaret(caret: number | null): void {
  if (caret === state.caret) {
    return;
  }

  renderAt(caret);
}

/** A keystroke in the brief. */
export function changeQuickAddNote(note: string): void {
  put(state.lines !== null ? { note, lines: null, status: null } : { note });
  renderAt(state.caret);
}

/** Which of the five panels is open, or none. */
export function openQuickAddPanel(panel: QuickAddPanel): void {
  if (panel === state.panel) {
    put({ panel: null, when: null });

    return;
  }

  // ⚠️ THE MONTH IS SEEDED HERE AND THEN LEFT ALONE — a reader who has stepped
  // forward to November is looking at November, and re-deriving it on the next
  // repaint would walk them back to today under their own hand.
  const month = panel === 'date' && state.month === null ? monthOf(state.parsed) : state.month;

  put({ panel, when: null, month });

  if (panel === 'board') {
    void loadBoards().catch(() => tell(word('boardsFailed')));
  }
}

/** The month the calendar opens on: the sentence's date, or today. */
function monthOf(parsed: Parsed | null): Month {
  const from = parsed && parsed.dueDate ? new Date(parsed.dueDate + 'T00:00:00') : new Date();

  return { year: from.getFullYear(), month: from.getMonth() + 1 };
}

/**
 * Which layer of the date panel is open, or none.
 *
 * ⚠️ `time` AND `length` ARE INERT UNTIL THE SENTENCE CARRIES A DATE. The rows
 * draw grey and the press returns silently — `box.ts`'s own behaviour, measured
 * in a browser rather than read off the markup.
 */
export function openQuickAddWhen(when: QuickAddWhen): void {
  const dated = state.parsed !== null && state.parsed.dueDate !== null;

  if ((when === 'time' || when === 'length') && !dated) {
    return;
  }

  put({ when: when === state.when ? null : when });
}

/**
 * The calendar's `‹`, `›` and the month name between them.
 *
 * ⚠️ `0` — "this month" — GOES TO *TODAY'S* MONTH, DELIBERATELY, AND THIS IS
 * THE ONE PLACE THE REACT BOX DOES NOT DO WHAT THE BLADE ONE DOES. `box.ts`'s
 * own home button sets `state.month = null` and lets `drawCalendar()` re-derive
 * it, which lands on the month of the day already IN the sentence whenever
 * there is one — so a reader two months ahead who presses it while "3 November"
 * is written stays on November and the button reads as broken. The user ruled
 * on this one in round 4b-ii's review: the control is called "this month" and
 * it goes to this month. A REGRESSION IT IS NOT — it is a decision, and the
 * only one in this file taken against the Blade rather than from it. Everything
 * else about the panel (below, and in {@link pickQuickAddDay}) is ported.
 */
export function stepQuickAddMonth(by: -1 | 0 | 1): void {
  const now = state.month || monthOf(state.parsed);

  if (by === 0) {
    put({ month: monthOf(null) });

    return;
  }

  const at = new Date(now.year, now.month - 1 + by, 1);

  put({ month: { year: at.getFullYear(), month: at.getMonth() + 1 } });
}

/**
 * The 42 cells of the month on screen.
 *
 * ⚠️ TODAY IS HANDED IN, AND IT IS THE THIRD ARGUMENT NOBODY WAS PASSING.
 * `monthGrid(year, month)` leaves `todayYmd` undefined, and its own
 * `iso === todayYmd` is then false for all 42 cells — so `Cell.isToday` was
 * false everywhere and no calendar this box ever drew marked today at all.
 * `box.ts:3082`/`:3103` reads `const here = ymd(new Date())` and passes it.
 *
 * ⚠️ AND THE CLOCK IS READ PER CALL, NOT CACHED. A box left open across
 * midnight redraws with the new day marked; a module constant would keep
 * yesterday lit for as long as the tab lived.
 *
 * @param firstDay The reader's first day of the week, as an ISO weekday
 *   (1|6|7) — plan D6/D10. Defaults to Monday, which reproduces every
 *   existing caller's output unchanged.
 */
export function quickAddCells(month: Month | null, firstDay = 1): Cell[] {
  const now = month || monthOf(null);

  return monthGrid(now.year, now.month, ymd(new Date()), firstDay);
}

/**
 * Give the sentence a day — `box.ts:3508-3553`.
 *
 * ⚠️ TODAY AND TOMORROW GO IN AS WORDS, every other day as `YYYY-MM-DD`. The
 * words are the grammar's own, so the sentence reads the way somebody would
 * have typed it and cannot drift from what the parser accepts.
 *
 * ⚠️ THE TIME/LENGTH LAYER CLOSES, AND IT CLOSES BEFORE THE WRITE.
 * `box.ts:3529` sets `state.when = null` above its own `writeToken` for the
 * reason `pickQuickAddTime` already states in this file: `writeToken` renders,
 * and a null set afterwards is a null nothing has read. Left open, the hour
 * rows sat over the grid claiming a time the new day had just cleared.
 *
 * ⚠️ AND THE MONTH FOLLOWS THE DAY (`box.ts:3524`/`:3540-3544`). The calendar's
 * month is HELD — a reader who stepped forward to November is looking at
 * November — but a day taken from the four quick buttons is a day somewhere
 * else entirely: from two months ahead, "In 7 days" left the old month up with
 * no cell selected in it, which reads as a press that did nothing. A written
 * `YYYY-MM-DD` moves the grid to that day's month; `today`/`tomorrow` go in as
 * WORDS and have no month to read, so the hold is released instead and the
 * panel re-derives from the sentence on its next open.
 */
export function pickQuickAddDay(kind: string): void {
  const words = quickWords();
  let written = kind;
  const day = kind === 'tonight' ? 'today' : kind;

  if (day === 'today' || day === 'tomorrow') {
    written = firstSpelling(words[day]) || ymd(shift(new Date(), day === 'tomorrow' ? 1 : 0));
  } else if (kind === 'week') {
    written = ymd(shift(new Date(), 7));
  }

  const landed = /^\d{4}-\d{2}-\d{2}$/.test(written) ? new Date(written + 'T00:00:00') : null;
  const span = markOf(state.parsed, 'date');

  state = { ...state, when: null };
  writeToken(span, written);

  // ⚠️ TONIGHT IS TODAY PLUS AN HOUR, and it is the only pick that writes two
  // tokens. Deliberately not "tomorrow evening" after six: a quick pick that
  // quietly chose a different day from the one on its face would be worse than
  // one that is occasionally in the past.
  //
  // ⚠️ AFTER THE DAY, NOT WITH IT. `writeToken` re-parses on its way out, so
  // `state.parsed` is already the sentence WITH the date in it by the time this
  // runs — which is what makes the hour's own span and the date's two separate
  // edits that cannot land on top of each other.
  if (kind === 'tonight') {
    pickQuickAddTime(EVENING);
  }

  // ⚠️ READ BACK OFF THE PARSE, NOT OFF THE STRING THAT WAS WRITTEN, which is
  // what `box.ts` is doing one level down: its `state.month = null` hands the
  // question to `drawCalendar()`, and that re-derives from `parsed.dueDate`.
  // The words "today" and "tomorrow" carry no month of their own, and tomorrow
  // is in the NEXT month once a year in thirty.
  const showing = state.parsed !== null && state.parsed.dueDate !== null
    ? new Date(state.parsed.dueDate + 'T00:00:00')
    : landed;

  put({ month: showing === null ? null : { year: showing.getFullYear(), month: showing.getMonth() + 1 } });
}

/** The four rows above the calendar. */
export function pickQuickAddQuickDay(which: 'today' | 'tonight' | 'tomorrow' | 'week'): void {
  pickQuickAddDay(which);
}

/**
 * Write the hour and the length back into the sentence as one token.
 *
 * ⚠️ ONE TOKEN, because that is what the parser reads: `timeAt` claims
 * "10:30-11:00" — and the "at" in front of it — as a single match.
 *
 * ⚠️ AND THE ROW IS CLOSED BEFORE THE WRITE, not after: `writeToken` renders,
 * and a null set afterwards is a null nothing has read.
 */
export function pickQuickAddTime(hhmm: string | null): void {
  const span = markOf(state.parsed, 'time');
  const minutes = hhmm === null
    ? null
    : lengthForNewTime(
      state.parsed ? state.parsed.dueDuration : null,
      state.lengthRemoved ? null : state.defaults,
      state.lengthRemoved
    );

  state = { ...state, when: null };
  writeToken(span, timeText(hhmm, minutes === 0 ? null : minutes));
}

/**
 * The date panel's own clear button — the hour, and the day with it.
 *
 * ⚠️ THE HOUR GOES WITH THE DAY, ALWAYS. `TaskService` clears a time on a task
 * with no date on the way in, so leaving "10:30" in the sentence would be the
 * box showing a chip for something the write is about to throw away.
 * `box.ts:5789`'s own handler, in the same order.
 *
 * ⚠️ AND THE DAY ONLY WHERE THERE IS ONE TO CLEAR. A date the repeat rule
 * IMPLIED has no span in the sentence — it is derived from the rule's own
 * token — so writing an empty word at a null span is `rewrite()`'s "append",
 * which for an empty word is a no-op: the date would stand and the time would
 * be gone. `parsed.dueDateImplied` is the same flag `drawDayClear()` reads to
 * choose which of the two words the button is wearing, so the button and the
 * act behind it can never disagree.
 */
export function clearQuickAddDate(): void {
  const implied = state.parsed !== null && state.parsed.dueDateImplied;

  state = { ...state, when: null };
  writeToken(markOf(state.parsed, 'time'), '');

  if (!implied) {
    writeToken(markOf(state.parsed, 'date'), '');
  }
}

export function pickQuickAddLength(minutes: number | null): void {
  const start = state.parsed ? state.parsed.dueTime : null;
  const span = markOf(state.parsed, 'time');

  state = { ...state, when: null };
  writeToken(span, timeText(start, minutes));
}

/**
 * How often it comes back, in the parser's own vocabulary.
 *
 * ⚠️ AN ABSENT TABLE WRITES NOTHING rather than English into an Italian
 * sentence, AND SAYS SO — a menu that answers a press by closing is
 * indistinguishable from one that misread the sentence.
 */
export function pickQuickAddRepeat(frequency: string | null): void {
  const span = markOf(state.parsed, 'repeat');
  const written = frequency === null || frequency === '' ? '' : repeatText(frequency);

  // ⚠️ CHECKED BEFORE THE ROW IS CLOSED. Closing first and returning on a
  // missing word answered a press by shutting the menu and doing nothing.
  if (written === null) {
    tell(word('repeatUnavailable'));

    return;
  }

  state = { ...state, when: null };
  writeToken(span, written);
}

/** The words one of the offered rules is written as, or null for none. */
function repeatText(kind: string): string | null {
  const words = quickWords();
  const chosen = REPEATS.filter((rule) => rule.kind === kind)[0];
  const every = firstSpelling(words.every);
  const unit = chosen ? firstSpelling(words[chosen.unit]) : '';

  return every === '' || unit === '' ? null : every + ' ' + unit;
}

export function pickQuickAddPriority(rank: string | null): void {
  const span = markOf(state.parsed, 'priority');
  const chosen = RANKS.filter((one) => one.value === rank)[0];

  put({ panel: null });
  writeToken(span, chosen ? '!' + chosen.digit : '');
}

/**
 * A space taken from the destination panel.
 *
 * ⚠️ THE PICK IS HELD AS WELL AS WRITTEN. Two spaces may be called the same
 * thing and the sentence can only carry a name, so without `picked` the next
 * keystroke silently re-resolves the destination to the other one.
 */
export function pickQuickAddBoard(board: Board): void {
  const span = markOf(state.parsed, 'board');
  const personal = isPersonalId(board.id);
  const moving = state.destination === null || String(state.destination.id) !== String(board.id);

  state = { ...state, picked: board, panel: null };

  // ⚠️ THE PERSONAL SPACE IS THE DEFAULT AND WRITES NO TOKEN — `destinationFor`
  // already answers with it, and `/My tasks` in the sentence would be a word
  // the reader then has to delete to file anywhere else.
  writeToken(span, personal ? '' : '/' + board.name);

  // ⚠️ AND THAT ABSENCE IS WHY THIS BRANCH EXISTS. With no `/name` in the
  // sentence there is nothing for `renderAt` to resolve a new destination
  // FROM, so the move has to be made here — through the same door a named
  // space goes through, which is what puts "Mario is not available on My
  // tasks." on the line instead of dropping them without a word.
  // {@see moveTo} for the whole argument, and for the user's ruling on it.
  if (personal && moving) {
    moveTo(board, state.parsed ?? readText(state.value, null, state.caret));
  }
}

/**
 * File the draft into a section, or stop filing it into one —
 * `box.ts:3018-3026`.
 *
 * ⚠️ THE SECOND PRESS ON THE TICKED ROW UN-FILES IT. A task sits in ONE
 * section, so the row that is already ticked is the only control there is for
 * taking it out again: pressing it wrote `>Doing` back over `>Doing` and left
 * the reader with a tick they could not clear. Blade gives `Ship it`; this gave
 * `Ship it >Doing `.
 *
 * ⚠️ ASKED OF THE RESOLVED SECTION, NOT OF THE MARK'S. With two sections called
 * the same thing the mark holds whichever the parser reached and
 * `parsed.section` holds whichever was PICKED, so a test against the mark would
 * refuse to switch the pick off again.
 *
 * ⚠️ AND THE SPAN IS WHICHEVER SECTION THE SENTENCE ALREADY NAMES, not only
 * this one: picking a different section REPLACES the token rather than adding a
 * second, or ">Todo >Doing" would leave a word behind that the parser silently
 * ignores.
 */
export function pickQuickAddSection(section: Section): void {
  const here = state.parsed !== null
    && state.parsed.section !== null
    && Number(state.parsed.section.id) === Number(section.id);
  const span = markOf(state.parsed, 'section');

  state = { ...state, pickedSection: here ? null : section, panel: null };
  writeToken(span, here ? '' : '>' + section.name);
}

/** ⚠️ SEVERAL AT ONCE — this panel is the one that does not close on a press. */
export function toggleQuickAddLabel(label: Label): void {
  const on = state.parsed !== null
    && state.parsed.labels.some((one) => Number(one.id) === Number(label.id));

  if (on) {
    const span = markOf(
      state.parsed,
      'label',
      (mark) => Number((mark.value as Label).id) === Number(label.id)
    );

    writeToken(span, '');

    return;
  }

  writeToken(null, '#' + label.name);
}

/**
 * Whether the drop veil is showing.
 *
 * ⚠️ AN UNCHANGED ANSWER IS NOT AN EVENT. `dragover` fires continuously — tens
 * of times a second for as long as a pointer is held over the box — and the
 * host called this on every one of them, so a `put()` rebuilt the state object
 * and repainted the whole dialog, its five panels and every row in them, on a
 * timer nobody could see. `readQuickAdd()` is `useSyncExternalStore`'s snapshot
 * and it is compared by identity.
 */
export function setQuickAddDragging(dragging: boolean): void {
  if (dragging === state.dragging) {
    return;
  }

  put({ dragging });
}

/**
 * A drag crossing INTO the box, and the counter that makes the veil hold —
 * `box.ts:5490-5545`, the whole `(function () { let depth = 0; … }())` block.
 *
 * ⚠️ A COUNTER, NOT A BOOLEAN, AND THAT IS THE WHOLE POINT. `dragleave` fires
 * every time the pointer crosses into a CHILD element, so a veil cleared on the
 * first one strobes as the pointer moves over the field, the pills and the
 * chips. The host's own first attempt dodged that by ignoring any `dragleave`
 * not aimed at the backdrop itself — which strobes less and sticks instead: a
 * drag that leaves the WINDOW from over the dialog fires its last `dragleave`
 * at the dialog, the guard drops it, and the veil stays up over a box nobody is
 * dragging anything into, until the next drop.
 *
 * ⚠️ AND NOT WHILE A WRITE IS IN FLIGHT. The box is shut for the length of a
 * send, and an invitation to drop into a draft that has already gone is an
 * invitation to lose a file. The depth is still counted — the drag is real,
 * whatever the box is doing about it — so the `dragleave` that matches this
 * `dragenter` does not take the count negative.
 */
export function enterQuickAddDrag(): void {
  dropDepth += 1;

  if (state.sending) {
    return;
  }

  setQuickAddDragging(true);
}

/** A drag crossing back OUT, and the veil only once the last one has. */
export function leaveQuickAddDrag(): void {
  dropDepth = Math.max(0, dropDepth - 1);

  if (dropDepth === 0) {
    setQuickAddDragging(false);
  }
}

/**
 * The drag is over, however it ended — `box.ts`'s `depth = 0; veil(false);`.
 *
 * ⚠️ CALLED FOR EVERY DROP, INCLUDING ONE THIS BOX THEN IGNORES. A drop made
 * while a create is on the wire is refused, and a drop carrying no files at all
 * adds nothing — `addQuickAddFiles()` returns at its own guard before it can
 * lower the veil — so neither can be left to do it.
 */
export function endQuickAddDrag(): void {
  dropDepth = 0;
  setQuickAddDragging(false);
}

/** Which row of the sigil menu is under the keyboard. */
export function activateQuickAddOption(index: number): void {
  put({ activeOption: index });
}

/**
 * ArrowDown and ArrowUp over an open sigil menu — `box.ts:5368-5390`.
 *
 * ⚠️ IT WRAPS, IN BOTH DIRECTIONS, and the modulo is the original's. Down off
 * the last row goes back to the first; up off the first goes to the last. A
 * five-name menu is a list somebody is scanning, not a form to walk off the end
 * of.
 *
 * ⚠️ AND A CLOSED MENU IS LEFT ALONE. `box.ts` guards on `open` before it
 * touches the index at all, so an arrow key with nothing offered is the caret
 * key it has always been — which is exactly what {@link moveQuickAddCaret} is
 * then told about.
 *
 * @param by 1 for the next row, -1 for the previous one.
 */
export function stepQuickAddOption(by: 1 | -1): void {
  const rows = state.options.length;

  if (rows === 0) {
    return;
  }

  // `activeRow` first: a menu whose row was cleared by a write is at -1, and
  // `(-1 + 1) % rows` would be 0 for Down but `(-1 - 1 + rows) % rows` would be
  // the LAST row for Up — the same keystroke answering from two different
  // starting points.
  const from = activeRow(rows);

  put({ activeOption: by === 1 ? (from + 1) % rows : (from - 1 + rows) % rows });
}

/**
 * Escape over an open sigil menu — `box.ts:5424-5435`.
 *
 * ⚠️ IT PUTS THE MENU AWAY AND NOTHING ELSE. Escape in this box means "close
 * the thing that is over the thing I am writing", one layer at a time, and the
 * innermost layer is the completion list — a reader who has typed `@ma` and
 * decided against it wants the menu gone, not the half-written task gone.
 * `box.ts` bought that with a `stopPropagation()` so UIkit did not take the
 * modal as well; `QuickAddHost.tsx` buys it by standing an `openOverlay()`
 * entry on top of the box's own for as long as there are rows.
 *
 * ⚠️ AND IT IS NOT A LATCH. The list is derived from `parsed.pending` on every
 * draw, so the next keystroke — or the next caret move — offers it again. That
 * is `box.ts`'s own behaviour: `drawMenu()` rebuilds from the parse and has no
 * memory of a dismissal.
 */
export function dismissQuickAddMenu(): void {
  if (state.options.length === 0) {
    return;
  }

  put({ options: [], activeOption: -1 });
}

/**
 * Take a menu row into the sentence.
 *
 * ⚠️ THE HANDLE FOR A PERSON, THE NAME FOR EVERYTHING ELSE — `tokenFor()`'s own
 * rule, and the asymmetry is the vocabulary's.
 */
export function acceptQuickAddOption(index: number): void {
  const parsed = state.parsed;
  const option = state.options[index];

  if (!parsed || !parsed.pending || !option) {
    return;
  }

  if (option.kind === 'board' && option.item) {
    state = { ...state, picked: option.item as Board };
  }

  if (option.kind === 'section' && option.item) {
    state = { ...state, pickedSection: option.item as Section };
  }

  const span = { start: parsed.pending.start, end: parsed.pending.end };

  put({ activeOption: -1 });
  // `quickAddCalc.ts`'s own `tokenFor`, imported under a second name because
  // this module already has a `tokenFor` — the identity the idempotency key was
  // minted for. Same function, by identity.
  writeToken(span, parsed.pending.sigil + tokenOf(option));
}

/**
 * Hold, or stop holding, the files this sentence will be filed with.
 *
 * ⚠️ IT APPENDS. The reader may drop twice, or drop and then use the pill;
 * replacing would quietly lose the first handful.
 *
 * ⚠️ NOTHING IS CHECKED HERE — not the size, not the extension. The server owns
 * both limits and answers with a message naming the actual one; a second
 * opinion in the browser is a number that goes stale the day the config moves.
 */
export function addQuickAddFiles(files: QuickAddFile[]): void {
  const added = (files || []).map((file) => {
    fileKeys += 1;

    return { key: 'f' + fileKeys, file };
  });

  if (added.length === 0) {
    return;
  }

  // Files belong to ONE task — collapse a multi-line paste into title + brief.
  if (state.lines !== null && state.lines.length > 1) {
    const title = state.lines[0] ?? '';
    const note = state.lines.slice(1).join('\n');

    put({
      files: state.files.concat(added),
      dragging: false,
      lines: null,
      value: title,
      note,
      status: null,
    });
    renderAt(title.length);

    return;
  }

  put({ files: state.files.concat(added), dragging: false });
}

export function removeQuickAddFile(key: string): void {
  put({ files: state.files.filter((held) => held.key !== key) });
}

/** The chip's ✕ on a pasted address. */
export function dropQuickAddLink(): void {
  put({ link: null });
  renderAt(state.caret);
}

/** An address pasted in, and the page's name once the server has found one. */
export function holdQuickAddLink(held: Held | null): void {
  put({ link: held });
  renderAt(state.caret);
}

/**
 * Keep the draft, forget where it was going: the next open lands it on the
 * page's board (`pageBoardId()`), unless the sentence names another.
 *
 * ⚠️ FOR ADD SUBTASK (D24): a draft kept from an ordinary capture would
 * otherwise file on its old board, and a parent is only sent on its own.
 */
export function unaimQuickAdd(): void {
  state = { ...state, destination: null, picked: null, pickedSection: null };
}

/**
 * Throw the draft away and start again.
 *
 * ⚠️ EVERYTHING THE SENTENCE DECIDED GOES WITH IT, not only the text. ⚠️ IT DOES
 * NOT CLOSE: somebody who wanted the box gone would have closed it.
 */
export function clearQuickAdd(): void {
  token = null;
  tokenFor = null;
  naming = false;

  put({
    value: '',
    note: '',
    files: [],
    picked: null,
    pickedSection: null,
    destination: null,
    activeOption: -1,
    rejected: [],
    month: null,
    when: null,
    panel: null,
    link: null,
    status: null,
    dropped: [],
    lines: null,
  });

  dropSuggestions();
  renderAt(0);
}

/**
 * The four kinds a press can un-match — `box.ts`'s own list.
 *
 * ⚠️ A NAME, A LABEL AND A SPACE ARE NOT ON IT, and that is not an oversight:
 * those the reader wrote with a sigil and meant, and there is a whole menu for
 * changing one. What this gesture is for is the match the parser made out of
 * ordinary prose — "Books tomorrow" is a book about tomorrow, not a book due
 * tomorrow — which only the four below can be.
 */
const REJECTABLE = ['date', 'time', 'priority', 'repeat'];

/**
 * Mark the match under the caret as one the reader does not want.
 *
 * ⚠️ HELD FOR THE LIFE OF ONE DRAFT and passed into every `parse()` call, so a
 * rejected match stays out of the sentence until the box is cleared, submitted
 * or reopened.
 *
 * ⚠️ STRICTLY INSIDE, NEITHER EDGE — `box.ts`'s `rejectMarkUnderCaret()`, and
 * its own docblock is the argument. `mark.end` is exclusive, the caret position
 * immediately AFTER a token's last character, and for a trailing match that is
 * the end of the line: the caret a press in the input's own blank area to the
 * right lands on. Taking `caret <= mark.end` silently and permanently drops
 * "tomorrow" from "Books tomorrow" on a press nowhere near the word.
 * `mark.start` is symmetric — that caret sits immediately BEFORE the first
 * character, which is a press on whatever came in front of the token. An
 * earlier draft of this file read BOTH edges as inside AND accepted every kind
 * of mark, so a press at the end of any sentence un-matched whatever the last
 * match happened to be.
 *
 * @param caret A collapsed caret position — never a selection's start.
 */
export function rejectQuickAddMark(caret: number | null): void {
  const parsed = state.parsed;

  if (!parsed || caret === null) {
    return;
  }

  const hit = parsed.marks.filter(
    (mark) => REJECTABLE.indexOf(mark.kind) !== -1 && caret > mark.start && caret < mark.end
  )[0];

  if (!hit || state.rejected.indexOf(hit.key) !== -1) {
    return;
  }

  put({ rejected: state.rejected.concat([hit.key]) });
  renderAt(caret);
}

/**
 * The ✕ on a parse mark's chip: leave this token's words in the title.
 *
 * ⚠️ BY KEY, NOT BY CARET, which is what lets it reach the tokens
 * {@link REJECTABLE} keeps out — a `#label`, `@person`, `/space` or `>section`
 * that a caret press must go on reopening the completion menu for. The rejected
 * token stays in the title literally; the same key list as the caret path, so
 * the parse honours both.
 */
export function keepQuickAddText(key: string): void {
  if (state.rejected.indexOf(key) !== -1) {
    return;
  }

  put({ rejected: state.rejected.concat([key]) });
  renderAt(state.caret);
}

// ─────────────────────────────────────────────────────────────────────────
// Suggestions from the reader's own finished tasks.
// ─────────────────────────────────────────────────────────────────────────

/** How many the list draws — `view/suggest.ts`'s and the server's own five. */
const SUGGEST_LIMIT = 5;

/** How long after the last keystroke the port is asked — the owner's 150 ms. */
const SUGGEST_PAUSE = 150;

let suggestTimer: ReturnType<typeof setTimeout> | null = null;
let suggestAsked = 0;

/** The title already asked about, so a caret move or a re-parse asks nothing. */
let suggestedFor = '';

/** Forget the list and anything still on its way. */
function dropSuggestions(): void {
  if (suggestTimer !== null) {
    clearTimeout(suggestTimer);
    suggestTimer = null;
  }

  suggestAsked += 1;
  suggestedFor = '';

  if (state.suggestions.length > 0) {
    put({ suggestions: [] });
  }
}

/**
 * From two typed characters of the TITLE (the sentence without its tokens),
 * 150 ms after the last keystroke, never while a sigil menu is open and never
 * for a multi-line paste. An answer for a title the reader has since typed
 * past is dropped.
 */
function askSuggestions(): void {
  const title = state.parsed === null ? '' : state.parsed.title.trim();
  const unwanted = title.length < 2 || state.options.length > 0 || (state.lines !== null && state.lines.length > 1);

  if (unwanted || bundle?.suggestions === false || typeof port.suggest !== 'function') {
    dropSuggestions();

    return;
  }

  if (title === suggestedFor) {
    // Back to the title already answered: an ask still waiting for a longer
    // one would land its matches under this one.
    if (suggestTimer !== null) {
      clearTimeout(suggestTimer);
      suggestTimer = null;
      suggestAsked += 1;
    }

    return;
  }

  if (suggestTimer !== null) {
    clearTimeout(suggestTimer);
  }

  const asked = ++suggestAsked;

  suggestTimer = setTimeout(() => {
    suggestTimer = null;
    suggestedFor = title;

    void port.suggest!(title).then((found) => {
      if (asked !== suggestAsked || !state.open) {
        return;
      }

      // The line already says it: offering a task its own title is noise.
      put({ suggestions: found.filter((one) => one.title.toLowerCase() !== title.toLowerCase()).slice(0, SUGGEST_LIMIT) });
    }).catch(() => {
      // A suggestion is a convenience: a refusal is no reason to say anything.
      suggestedFor = '';
    });
  }, SUGGEST_PAUSE);
}

/** What a pick keeps of the sentence it replaces: the when, not the where or the what. */
const KEPT_ON_PICK = ['date', 'time', 'duration', 'reminder', 'repeat'];

/**
 * Take suggestion `index`: the line becomes `title #label… !p`, plus whatever
 * date the reader had already typed, and the draft moves to the space the task
 * came from when the reader may write there.
 *
 * ⚠️ THE LABELS GO ONLY WITH THE SPACE THEY BELONG TO. Written for another
 * destination each `#name` would be a `new_labels` entry, and picking would
 * create labels the reader never asked for.
 */
export function pickQuickAddSuggestion(index: number): void {
  const pick = state.suggestions[index];

  if (!pick) {
    return;
  }

  const board = state.boards.filter((one) => one.spaceId !== null && Number(one.spaceId) === Number(pick.spaceId))[0] ?? null;
  const moving = board !== null && (state.destination === null || String(state.destination.id) !== String(board.id));
  const rank = RANKS.filter((one) => one.value === pick.priority && one.value !== 'medium')[0];
  const kept = (state.parsed?.marks ?? [])
    .filter((mark) => KEPT_ON_PICK.indexOf(mark.kind) !== -1)
    .map((mark) => state.value.slice(mark.start, mark.end));
  const words = [pick.title]
    .concat(board !== null ? pick.labelNames.map((name) => '#' + name) : [])
    .concat(rank ? ['!' + rank.digit] : [])
    .concat(board !== null && moving && !isPersonalId(board.id) ? ['/' + board.name] : [])
    .concat(kept);
  const value = words.join(' ') + ' ';

  dropSuggestions();
  suggestedFor = pick.title;
  put({ value, picked: moving ? board : state.picked, panel: null, activeOption: -1, rejected: [] });
  renderAt(value.length);

  // The personal space is the default and writes no `/name`: the move is made
  // here, as `pickQuickAddBoard` does.
  if (board !== null && moving && isPersonalId(board.id)) {
    moveTo(board, state.parsed ?? readText(state.value, null, state.caret));
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Sending.
// ─────────────────────────────────────────────────────────────────────────

/**
 * File the task the sentence describes.
 *
 * ⚠️ THE TOKEN SURVIVES A FAILURE AND NOTHING ELSE. A second Enter after "Could
 * not save" is the same attempt; a different title is a different task — and
 * the BRIEF is part of what "the same attempt" means, because the server
 * answers a spent token with the task it already made, so a failed send whose
 * description was then rewritten would file the OLD prose and report success.
 */
export function submitQuickAdd(): void {
  if (state.lines !== null && state.lines.length > 1) {
    sendManyQuickAdd(state.lines);

    return;
  }

  const parsed = state.parsed;

  if (!parsed || state.sending) {
    return;
  }

  if (parsed.title === '') {
    naming = sayNoName(false);

    return;
  }

  if (!state.destination) {
    tell(word('noWritableSpace'));

    return;
  }

  const identity = parsed.title + '\n' + state.note;

  if (token === null || tokenFor !== identity) {
    token = port.newToken();
    tokenFor = identity;
  }

  working(true);
  tell('');

  const board = state.destination;

  void postTask(
    payloadFor(
      parsed,
      token,
      state.link,
      // ⚠️ NO DEFAULT WHERE THE READER DELETED ONE. {@see lengthGoneFrom}
      state.lengthRemoved ? null : state.defaults,
      state.note
    ),
    board
  )
    .then((answer) => {
      // Spent: the next sentence typed here is a different task.
      token = null;
      tokenFor = null;

      // ⚠️ KEPT BEFORE IT IS CLEARED, and only here: Undo puts the box back the
      // way it was, which is the words rather than the parse.
      sent = { title: state.value, note: state.note };

      // ⚠️ TAKEN OUT OF THE BOX BEFORE THE UPLOADS START. The box stays open for
      // the next task, and a file still held while the previous task's upload
      // drains is a file that would ride the next create as well.
      const carried = state.files.map((held) => held.file);

      put({ files: [], link: null, value: '', note: '', rejected: [] });
      dropSuggestions();
      renderAt(0);

      // ⚠️ AND THE DEFAULTS COME BACK FOR THE NEXT ONE.
      seedDefaults();

      // ⚠️ THE FILES GO AFTER THE TASK, WHICH IS THE WHOLE SHAPE OF THIS
      // FEATURE. `/items/{task}/attachments` needs an id, so a file dropped
      // into a composer cannot be posted until the create has answered.
      //
      // ⚠️ RETURNED, so `working(false)` waits for it: the button that files a
      // task must not come back to life while that task's files are still on
      // the wire.
      return attachTo(Number(answer.task_id), carried).then((failures) => {
        announceSaved(Number(answer.task_id), board.name, failures, carried.length);

        // ⚠️ AFTER THE FILES, NOT BEFORE THEM. Everything that listens answers
        // by asking the server again, and a task announced while its
        // attachments were still on the wire would be drawn once without them
        // and never redrawn with them.
        port.notifyTaskCreated(Number(answer.task_id), board.spaceId === null ? null : Number(board.spaceId));
      });
    })
    .catch((error: Error) => {
      tell(error.message || word('saveFailed'));
    })
    .then(() => {
      working(false);
    });
}

/**
 * Offer to keep the paste as one task with a description instead of N titles.
 *
 * ⚠️ NOT OFFERED WHILE THE BOX IS HOLDING FILES. A drop is a statement about
 * ONE task; there is no line among four that the files belong to more than the
 * others.
 *
 * ⚠️ AND IT LIVES ONLY AS LONG AS THE UNTOUCHED PASTE — any keystroke in either
 * field drops the multi-line draft, because once the words have been edited
 * nobody can say which N tasks this would make.
 */
function offerMany(lines: string[]): void {
  if (state.files.length > 0) {
    return;
  }

  put({
    lines,
    linesEpoch: state.linesEpoch + 1,
    value: lines[0] ?? '',
    note: '',
    status: {
      text: word('pasteSplit'),
      tone: 'quiet',
      undo: {
        label: word('split'),
        onPress: () => keepPasteAsDescription(),
      },
    },
  });
  renderAt((lines[0] ?? '').length);
}

/**
 * Collapse a multi-line paste into one title + description.
 *
 * ⚠️ THE DEFAULT AFTER PASTE IS N TASKS. This is the opt-out: first line stays
 * the name, the rest becomes the brief, and Add files one task.
 */
export function keepPasteAsDescription(): void {
  const lines = state.lines;

  if (lines === null || lines.length < 2) {
    return;
  }

  const title = lines[0] ?? '';
  const note = lines.slice(1).join('\n');

  put({ lines: null, value: title, note, status: null });
  renderAt(title.length);
}

/**
 * File one task per line.
 *
 * ⚠️ ONE AT A TIME, IN ORDER, AND IT STOPS AT THE FIRST REFUSAL. Fired off
 * together they would arrive in whatever order the network chose — and a list
 * is written in the order it is meant to be read. Stopping keeps the report
 * true: what is left in the box afterwards is exactly what was not filed.
 *
 * ⚠️ EVERY LINE GOES THROUGH THE SAME PARSER as a sentence typed by hand.
 */
export function sendManyQuickAdd(lines: string[] | null): void {
  if (!lines || lines.length < 2 || state.sending) {
    return;
  }

  if (!state.destination) {
    tell(word('noWritableSpace'));

    return;
  }

  const board = state.destination;
  const left = lines.slice();
  let made = 0;
  let last: number | null = null;
  let chain: Promise<void | null> = Promise.resolve();

  working(true);
  tell('');
  put({ lines: null });

  lines.forEach((line) => {
    chain = chain.then(() => {
      const parsed = readText(line, board, null);

      // A line that is only a date or only a name is not a task. It is consumed
      // either way: it was in the paste, and leaving it behind would report it
      // as work that failed to file.
      if (parsed.title === '') {
        left.shift();

        return null;
      }

      return postTask(payloadFor(parsed, port.newToken(), null, state.defaults), board).then((answer) => {
        made += 1;
        last = Number(answer.task_id);
        left.shift();
      });
    });
  });

  void chain
    .then(() => {
      clearQuickAdd();
      announceMany(made, board.name);

      // ⚠️ ONE EVENT FOR THE BATCH, not one per task: everything that listens
      // answers by asking the server again, so ten events are ten identical
      // round trips for one answer.
      if (last !== null) {
        port.notifyTaskCreated(last, board.spaceId === null ? null : Number(board.spaceId));
      }
    })
    .catch((error: Error) => {
      // Leftovers stay a multi-line draft when more than one row remains —
      // the product default after paste is N titles, not title+brief.
      if (left.length > 1) {
        put({
          lines: left,
          linesEpoch: state.linesEpoch + 1,
          value: left[0] ?? '',
          note: '',
          status: {
            text: fill(word('splitStopped'), { count: made, total: lines.length, error: error.message }),
            tone: 'refusal',
            undo: {
              label: word('split'),
              onPress: () => keepPasteAsDescription(),
            },
          },
        });
        renderAt((left[0] ?? '').length);

        return;
      }

      const value = left.length > 0 ? left[0] : '';

      put({ value, note: '', lines: null });
      renderAt(value.length);
      tell(fill(word('splitStopped'), { count: made, total: lines.length, error: error.message }));
    })
    .then(() => {
      working(false);
    });
}

/**
 * A paste into the sentence, split where it carries more than one line.
 *
 * ⚠️ AN `<input>` FLATTENS A PASTE, and this box is the only place the newlines
 * still exist. Default: one task name per line. Opt-out: keep as one title
 * with the rest as the brief.
 *
 * @returns Whether the paste was handled here, which is what the host answers
 *          `preventDefault()` off.
 */
export function pasteIntoQuickAdd(text: string, selectionStart: number, selectionEnd: number): boolean {
  const split = splitPaste(text);

  if (split === null) {
    return false;
  }

  const ownBrief = state.note.trim() !== '';
  const before = state.value.slice(0, selectionStart);
  const after = state.value.slice(selectionEnd);

  const lines = [split.title]
    .concat(split.note.split('\n'))
    .map((line) => line.trim())
    .filter((line) => line !== '');

  // Multi-task preview only when the paste IS the draft — surrounding words
  // mean "insert this prose", not "here are N titles".
  const alone = before === '' && after === '';

  if (!ownBrief && alone && state.files.length === 0 && lines.length > 1) {
    offerMany(lines);

    return true;
  }

  const caret = (before + split.title).length;
  const note = state.note.trim() === ''
    ? split.note
    : state.note.replace(/\s+$/, '') + '\n\n' + split.note;

  put({ value: before + split.title + after, note, lines: null });
  renderAt(caret);
  tell(word('pasteSplit'), true);

  return true;
}

// ─────────────────────────────────────────────────────────────────────────
// The description's own Enter — the half Tier A could not take.
//
// ⚠️ `typeIntoNote`/`browserTypes`/`continueQuickAddList` STAY IN THE WEB
// STORE, UNMOVED. They take a real `HTMLTextAreaElement` and call
// `document.execCommand`/`document.activeElement`, which Tier A refuses
// outright — see `quickAddCalc.ts`'s own docblock, which names them as the
// two things that never came across. They read no module state here, so the
// web file keeps them exactly as `box.ts:1123` had them and re-exports
// nothing else in their place.
// ─────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────
// What the panels are drawn from.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Every board the reader may write to, bucketed by workspace.
 *
 * ⚠️ UNFILTERED, AND THAT IS THE VIEW'S CONTRACT RATHER THAN AN OMISSION.
 * `QuickAddBoxProps.boardGroups` is "every board the reader may write to" and
 * `BoardPanelProps.filter` says the BOX owns the filter field — "the box owns
 * it; the panel never stores it" — so the box is where `filterBoards()` is
 * called and this store never holds a term at all. A second copy here would be
 * a filter the reader can see two answers to.
 */
export function quickAddBoardGroups(): Array<{ key: string; name: string; boards: Board[] }> {
  return groupBoards(state.boards, state.preferred);
}

/**
 * What the destination offers the three pickers and the sigil menu.
 *
 * ⚠️ THE SPACE LIST RIDES IN IT whichever space is chosen, so `/space` goes on
 * resolving after a switch. {@see vocabularyFor}
 */
export function quickAddVocabulary(): Vocabulary {
  return vocabularyFor(state.destination);
}

/**
 * Whether the destination's own vocabulary has ARRIVED — `box.ts:2896`/`:2989`'s
 * `known`.
 *
 * ⚠️ AN EMPTY LIST AND AN UNANSWERED ONE ARE DIFFERENT SENTENCES.
 * `vocabularyFor()` answers with empty arrays while the fetch is in the air, so
 * a panel gating "No sections yet" on `length === 0` alone tells the reader
 * their space has no columns during every load — including the slow ones, and
 * the ones that are about to fail. `QuickAddBoxProps.vocabularyKnown` is what
 * the panels read instead, and this is the only place that can answer it.
 */
/** Whether the destination is the default one — the page's board, else personal. */
export function quickAddDestinationIsDefault(): boolean {
  const home = destinationFor(null, port.pageBoardId(), state.boards);

  return state.destination !== null && home !== null && String(state.destination.id) === String(home.id);
}

export function quickAddVocabularyKnown(): boolean {
  return state.destination !== null
    && state.vocabularies[String(state.destination.id)] !== undefined;
}

/** The half-hour faces the time row offers. */
export function quickAddTimeFaces(): string[] {
  return timeFaces();
}

/** The lengths that fit before midnight, given where the block starts. */
export function quickAddLengths(): number[] {
  const start = state.parsed ? state.parsed.dueTime : null;

  return start === null ? LENGTHS.slice() : lengthsFrom(start);
}

/** How a length reads once chosen. {@see units} */
export function quickAddLengthLabel(minutes: number): string {
  return durationLabel(minutes, units());
}

/** The repeat rows, in the parser's own vocabulary. */
export function quickAddRepeatRows(): Array<{ kind: string; label: string }> {
  return REPEATS.map((rule) => ({ kind: rule.kind, label: word(rule.label) }));
}

/**
 * Which of the five offered rules a parsed one IS, or null for the rest —
 * `box.ts:3340`'s own `repeatKindOf()`, ported unchanged.
 *
 * ⚠️ NULL IS AN ANSWER AND NOT A FAILURE. "every 2 weeks" and "every monday
 * and thursday" are rules this menu cannot draw a tick beside, and ticking the
 * nearest one would tell the reader their sentence said something it did not.
 *
 * ⚠️ AND THERE IS A SECOND COPY OF THIS, IN `panels/DatePanel.tsx`, WHICH IS
 * CORRECT. That one decides which ROW of the list wears a tick and is Tier A;
 * this one decides whether the READOUT above the list has to fall back to the
 * reader's own words, and it lives here because that fallback needs the
 * sentence and its marks — neither of which a panel is handed.
 * `quickAddCalc.ts` exports neither, and rightly not: it is not shared
 * arithmetic, it is what one list can draw.
 */
function repeatKindOf(rule: Repeat | null): string | null {
  if (rule === null || Number(rule.interval) !== 1) {
    return null;
  }

  const days = rule.weekdays || [];

  if (rule.frequency === 'weekly' && days.length > 0) {
    return days.join(',') === '1,2,3,4,5' ? 'weekdays' : null;
  }

  return days.length === 0 ? rule.frequency : null;
}

/**
 * How the repeat row reads when the rule is one the list cannot tick — the
 * sentence's OWN words, `box.ts:3364`'s `repeatSaid()`, minus the branch the
 * panel already has.
 *
 * ⚠️ THE FREQUENCY WORD ALONE IS WRONG, AND WRONG IN A WAY THAT READS RIGHT.
 * A panel handed only the parsed `Repeat` can do no better than "Every week"
 * for a sentence that says "every 2 weeks" — the same word a plain weekly rule
 * gets — so the interval is silently dropped from the one place the reader
 * could check it before filing. `box.ts` never had to choose: it slices the
 * words out of the box itself.
 *
 * ⚠️ AND IT IS A SLICE, NOT A SENTENCE THIS FILE COMPOSES. Building "every 2
 * weeks" from `rule.interval` and a label would mean pluralising in three
 * locales against words that are finished sentences rather than slots —
 * `repeatWeekly` is "Every week", not ":count weeks" — and the words are the
 * readout everywhere else in this box. A second wording of the same fact is a
 * second thing to keep true.
 *
 * ⚠️ NULL FOR A RULE THE LIST CAN TICK, which is the prop's own contract and
 * the same test `box.ts` makes: a kind `REPEATS` knows is left to that row's
 * own tick, and only a kind it does not know falls through to the slice. The
 * membership test is not redundant beside {@link repeatKindOf} — that function
 * answers `rule.frequency` verbatim for a daily-interval-1 rule of ANY
 * frequency the parser might one day read, and a frequency with no row cannot
 * be ticked by one.
 *
 * ⚠️ AND IT IS THE CONTAINER'S, THOUGH THE BOX HOLDS BOTH HALVES OF THE SLICE.
 * `value` and `parsed.marks` are both already props on `QuickAddBox`, and an
 * earlier draft of this round did compute it there — wrongly, in the direction
 * this function exists to prevent: slicing for EVERY rule with a repeat mark
 * hands an Italian reader their own typed words back where `box.ts:3372` shows
 * the localised label, because the preset branch answers `t(known.key)` and
 * Tier A cannot reach a `js`-group word. Choosing between the two is therefore
 * a decision that has to be made where the words live, which is here.
 * `QuickAddHost.tsx` calls this into `QuickAddBoxProps.repeatText`, the box
 * passes it through to `DatePanelProps.repeatText`, and that member's own
 * docblock is the longer argument.
 *
 * @returns The words under the repeat mark, or null.
 */
export function quickAddRepeatText(): string | null {
  const parsed = state.parsed;

  if (parsed === null || parsed.repeat === null) {
    return null;
  }

  const kind = repeatKindOf(parsed.repeat);

  if (kind !== null && REPEATS.some((rule) => rule.kind === kind)) {
    return null;
  }

  // ⚠️ THROUGH THE SAME `markOf` THE REPEAT PICKER WRITES THROUGH, so the span
  // this reads is by construction the span a press would replace. The parser
  // records ONE repeat mark — it takes the first rule it meets and stops — so
  // "last" and "only" are the same mark here; going through `markOf` anyway is
  // what keeps the readout and the write pointed at one thing.
  const mark = markOf(parsed, 'repeat');

  return mark === null ? null : state.value.slice(mark.start, mark.end);
}

/** The four ranks, with the words the priority panel draws them by. */
export function quickAddRankRows(): Array<{ value: string; digit: string; icon: string; label: string }> {
  return RANKS.map((rank) => ({ ...rank, label: word(RANK_WORD[rank.value]) }));
}

// ─────────────────────────────────────────────────────────────────────────
// Opening and closing.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Open the box.
 *
 * ⚠️ THE SPACES ARE FETCHED WHEN IT OPENS, not when the page loads. This box is
 * on every page in the product; a request per page load for a list most of them
 * never show is a request nobody asked for.
 *
 * ⚠️ IT SAYS WHETHER IT OPENED, exactly as `openSearchOverlay()` does and for
 * the same reason: a caller that suppressed a real press to get here has to
 * know when nothing appeared.
 *
 * @param text Pre-fill the sentence with this and put the caret after it.
 */
export function openQuickAdd(text?: string): boolean {
  if (!available) {
    return false;
  }

  seed = typeof text === 'string' ? text : '';

  // ⚠️ A BOX THAT IS ALREADY UP IS NOT RESET, AND THE SEED IS NOT SPENT.
  // `box.ts` hangs `opened()` off UIkit's own `shown`, which does not fire for
  // a `show()` on a modal that is already shown — so a second press while the
  // box is open leaves the half-written sentence alone and the seed waits for
  // the next real opening. Faithful, wart included: the seed outliving the
  // press that asked for it is the behaviour, not an improvement to make here.
  if (state.open) {
    return true;
  }

  put({ open: true });
  opened();

  return true;
}

/** Everything a fresh opening resets, and the three things that fill it. */
function opened(): void {
  naming = false;

  const keptLines = state.lines !== null && state.lines.length > 1 ? state.lines : null;

  put({
    picked: null,
    pickedSection: null,
    activeOption: -1,
    month: null,
    when: null,
    panel: null,
    status: null,
    dropped: [],
    // ⚠️ LINES SURVIVE CLOSE LIKE value/note — clearing them here dropped
    // rows 2+ while the first title stayed on screen.
    rejected: [],
  });

  // ⚠️ AFTER THE RESET ABOVE AND BEFORE loadBoards(), which is the only window
  // it survives. Consumed, so the next opening starts empty.
  if (seed !== '') {
    put({ value: seed, lines: null, note: '' });
    renderAt(seed.length);
    seed = '';
  }

  // ⚠️ AND A DRAFT THAT OUTLIVED A RELOAD COMES BACK HERE — BUT ONLY INTO A BOX
  // WITH NOTHING IN IT. A `seed` is a caller stating what this box opens with,
  // and a sentence already on screen is a draft that never went anywhere;
  // either one beats what was written to storage. Put back BEFORE loadBoards(),
  // so seedDefaults() finds a full box and leaves it alone rather than composing
  // a second date into somebody's draft.
  if (state.value === '' && state.note.trim() === '' && (state.lines === null || state.lines.length < 2)) {
    const held = draft();

    if (held !== null) {
      if (held.lines !== null && held.lines.length > 1) {
        offerMany(held.lines);
      } else {
        put({ value: held.title, note: held.note, lines: null });
        renderAt(held.title.length);
      }
    }
  } else if (keptLines !== null && state.lines === keptLines) {
    // Re-open with the multi draft still in memory — restore its status offer.
    put({
      status: {
        text: word('pasteSplit'),
        tone: 'quiet',
        undo: {
          label: word('split'),
          onPress: () => keepPasteAsDescription(),
        },
      },
    });
  }

  void loadBoards()
    .then(() => {
      // ⚠️ AND THE READER'S OWN DEFAULTS ONCE THEY HAVE LANDED — they ride this
      // read, so the seed cannot be written before it. seedDefaults() also
      // refuses a box that is no longer empty, which is what makes the wait
      // safe.
      seedDefaults();

      if (!state.destination) {
        state = { ...state, destination: destinationFor(null, port.pageBoardId(), state.boards) };
      }

      if (!state.destination) {
        tell(word('noWritableSpace'));
      }

      return state.destination ? loadVocabulary(state.destination) : null;
    })
    .catch(() => {
      // ⚠️ NOT `save_failed`. Nothing has been typed yet, let alone sent;
      // "Could not save" over an empty box is a message about a write that
      // never happened.
      tell(word('boardsFailed'));
    })
    .then(() => {
      renderAt(state.caret);
    });
}

/**
 * The ✕, the backdrop, Escape and an Inertia navigation — all the same answer.
 *
 * ⚠️ THE SENTENCE SURVIVES IT. Closing this box is somebody stepping away from
 * a half-written task, so the two fields, the files and the link stay exactly
 * where they were — `box.ts`'s `opened()` deliberately does not clear them
 * either.
 */
export function closeQuickAdd(): void {
  if (!state.open && state.panel === null) {
    return;
  }

  dropSuggestions();
  put({ open: false, panel: null, when: null });
}

/**
 * The words, and with them whether the box may be opened at all.
 *
 * ⚠️ AND A NULL BUNDLE CLOSES AN OPEN BOX. A host that stops drawing must not
 * leave a dialog nobody can close with the page's scroll still locked —
 * `setSearchOverlayAvailable()`'s own rule.
 */
export function setQuickAddChrome(next: QuickAddChromeBundle | null): void {
  bundle = next;
  available = next !== null;

  if (!available) {
    closeQuickAdd();
  }
}

/**
 * Forget the boards and the vocabularies, and nothing else.
 *
 * ⚠️ FOR A HOST WHOSE ANSWERS CHANGE UNDER IT. `loadBoards()` asks once per
 * process, which is right for a page that reloads and wrong for a phone that
 * pulls: a board made on the web, or the first pull after an install, would
 * never reach the picker. The draft, the destination and the status line are
 * the reader's and stay; an open box asks again at once.
 */
export function resetQuickAddCaches(): void {
  generation += 1;
  loading = {};
  // ⚠️ A DESTINATION WITH NO SPACE IS AN ANSWER FROM BEFORE THE STORE KNEW
  // ANY — "My tasks" that did not exist yet — and is asked for again with the
  // boards; one the reader was really filing into is kept.
  put({ boards: [], vocabularies: {}, destination: state.destination?.spaceId === null ? null : state.destination });

  if (state.open) {
    void loadBoards().catch(() => tell(word('boardsFailed'))).then(() => renderAt(state.caret));
  }
}

/** For tests: back to a box nobody has touched, with nothing cached. */
export function forgetQuickAdd(): void {
  // A sign-out's forget must not let the last account's answer land after it.
  generation += 1;
  state = EMPTY;
  bundle = null;
  available = false;
  loading = {};
  failedAt = {};
  token = null;
  tokenFor = null;
  sent = null;
  naming = false;
  undoing = false;
  seed = '';
  fileKeys = 0;
  dropDepth = 0;
  dropSuggestions();
}

