/**
 * The agenda's per-minute composer — the inline box a reader opens by
 * pressing a bare hour on `/mine`'s day/days agenda, which creates either a
 * task at that minute or a bare time block. Stage 4b, batch C.
 *
 * Forks the GENERIC half of `useMineCalendarCreate.ts` (itself a fork of
 * `useMineTaskCreate.ts`): the draft state machine, `mineTokenFor()`'s
 * idempotency rule, and the offline-queue opt-in header. Adds the per-minute
 * fields `calendar-create.js:59-91`'s own `createPayload()` builds, the
 * `POST /blocks` bare-block path `agenda.js`'s `sendComposedBlock()` never
 * shared with the month grid, and a task/block MODE switch neither sibling
 * hook has any concept of.
 *
 * Specification: `stage4b-agenda-rest.md` §2 (state variables, `composable`/
 * `composesBlocks`/`onBareGrid`, `openComposer`, `buildModes`, `sendComposer`,
 * `sendComposedBlock`, the ghost slot) and §8 points 3-5 (what a React port
 * must decide about the composer, the two token slots, and the two payload
 * shapes). Read against `resources/js/app/agenda.js` and
 * `resources/js/app/calendar-create.js` directly — the markdown quotes both
 * verbatim, and this hook cites their line numbers as of this checkout.
 *
 * ⚠️ THIS FILE OWNS NO DOM. The composer is `QuickCreatePopover.tsx` (Tier
 * A), placed by `QuickCreateAnchor.tsx`; the ghost's dashed outline is
 * `MineAgendaComposerGhost`. This hook exposes the state and callbacks they
 * need (`draft`, `mode`, `ghost`, and the functions below) and renders nothing.
 *
 * ⚠️ SIX OF THE EIGHT NAMED STRINGS ARE NOT THIS FILE'S TO SPEAK. The brief
 * names `new_task`, `time_block`, `time_block_new`, `compose_mode`,
 * `duration_unit_hour`, `duration_unit_minute`, `no_writable_space`,
 * `save_failed` as already existing in the `js` lang group. The first six are
 * button labels, an `aria-label` and a duration-formatting vocabulary — all
 * DISPLAY, all owned by whichever Tier A component renders the box (the
 * `durationLabel()` `agendaCalc.ts` is due to export is presumably where the
 * duration_unit_* pair belongs). This hook renders nothing, so it only ever
 * calls `t()` for the two strings that back an actual refusal it raises
 * itself: `no_writable_space` and `save_failed` — exactly the same two
 * `useMineCalendarCreate.ts` and `useMineTaskCreate.ts` already call.
 *
 * ⚠️ THE GEOMETRY HELPERS BELOW ARE DUPLICATES, NOT IMPORTS, AND THAT IS
 * REPORTED RATHER THAN HIDDEN. `agenda.js`'s own `hhmm()` (:343-348),
 * `clampLength()` (:285-287), `clampStart()` (:238-244) and
 * `nextComposeStart()` (:271-276) are exactly what stage 4b's contract §4
 * assigns to batch T's NEW `resources/js/ui/app/mine/agendaCalc.ts` — but
 * that file does not exist yet in this checkout (confirmed: `ls
 * resources/js/ui/app/mine/` carries no such file), so there is nothing
 * "already exported" to import per the contract's own rule at §5 batch C.
 * Ported here verbatim in behaviour, kept private (not exported) so a later
 * consolidation is a pure delete-and-import once `agendaCalc.ts` lands — see
 * the "Pure geometry" section below (`hhmm`, `minutesOf`, `clampLength`,
 * `clampStart`, `nextComposeStart`, `chosenMinutesFrom`, `composeLength`) for
 * the exact functions affected.
 *
 * ⚠️ ONE COMPOSER, NOT ONE PER DAY/CANVAS — `agenda.js:4251-4256`'s own first
 * branch: a press on bare grid while a composer is already open MOVES it
 * (title, mode and held tokens all kept) rather than opening a second one.
 * This is the opposite instinct from `useMineCalendarCreate.ts`'s own
 * per-CELL composer, where a different day is a fresh draft with the old
 * token dropped — and it is right for the agenda specifically because
 * vanilla's `composer` is a single module-level object with a single DOM
 * node, never one per canvas.
 *
 * ⚠️ AND A GLITCH MET WHILE PORTING, FIXED RATHER THAN CARRIED: vanilla's
 * `openComposer()`, on that same "already open" branch, calls `drawComposer()`
 * ALONE — it never rewrites `composer.day`/`composer.canvas`. A press on
 * Tuesday's bare grid while the composer is open on Monday therefore
 * repositions the box within MONDAY's own column at the pixel height Tuesday's
 * click computed, never moving it to Tuesday at all. Nothing in
 * `stage4b-agenda-rest.md` names this as deliberate, and AGENTS.md's own rule
 * ("fix glitches you meet, say so") applies: `openComposer()` below moves
 * `day` along with `start`/`minutes` on every move, so the composer always
 * follows the column the reader actually pressed.
 *
 * ⚠️ THE POPOVER STAYS OPEN AFTER A CREATE, and says so: `draft.notice` names
 * what was added (or why not) and `draft.added` counts them, for the card's
 * strip. A length chosen by hand stays chosen for the next slot.
 *
 * ⚠️ THE WALK-ON STEP IS POSITION-GATED; CLEARING `busy`/`title` IS NOT — a
 * second glitch met in the same success handler. `sendComposer()`'s own
 * `input.disabled = false; input.value = '';` run unconditionally (there is
 * only ever one input, and it cannot have taken a second attempt while
 * disabled), but its NEXT-SLOT repositioning (`drawComposer(next)`) also runs
 * unconditionally, silently discarding wherever the reader has since moved
 * the box to. This hook splits the two: `busy`/`title` clear regardless of
 * where the composer now sits (matching vanilla's real behaviour), while the
 * walk-on (`was.day !== day || was.start !== start`) only repositions a
 * composer that is still exactly where this request was sent from —
 * borrowing `useMineCalendarCreate.ts`'s own guard shape for that one step,
 * applied identically to both the task and the block path.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { post, type Json, type WriteResult } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import { flash } from '../../seams';
import { t } from '../../t';
import { isMineComposerSubmittable } from '../../../ui/app/mine/MineComposerRow';
import { mineTokenFor } from './useMineTaskCreate';
import { extrasForSpace, extrasPayload, mergeExtras, NO_EXTRAS, quickCreateAttemptKey, type QuickCreateExtras, type QuickCreateExtrasChange, type QuickCreateHeldFile } from './quickCreateExtras';
import { attachHeldFiles } from './useQuickCreateFields';
import type { QuickCreateNotice } from '../../../ui/app/mine/QuickCreatePopover';
import { mineCalendarEndpointFor, postQuickCreate } from './useMineCalendarCreate';


/** `'task'` or `'block'` — `agenda.js:3948`'s own `composeMode`. */
export type MineAgendaComposeMode = 'task' | 'block';

/** Which composer is open, and what is in it. `null` means none is. */
export interface MineAgendaComposerDraft {
  /** `Y-m-d` — the column the composer is standing on right now. */
  day: string;
  /** Minutes from midnight — `agenda.js`'s own `composer.start`. */
  start: number;
  /**
   * How long the box is drawn, and what a create sends — `agenda.js`'s own
   * `composer.drawn`. Always a real, positive number (falls back to 60 with no
   * reader default): the card shows it, so the task stores it.
   */
  minutes: number;
  /** What the box holds, mirrored keystroke by keystroke. */
  title: string;
  /** The popover's description field — sent on the TASK path only, never on a block. */
  description: string;
  /** The reader chose a length in the popover: it stays chosen for the next slot after a create. */
  picked: boolean;
  /** `urgent`, `high`, `medium`, `low` or `null` — task path only. */
  priority: string | null;
  /** The space the reader picked in the popover, or `null` for the host's own default — task path only. */
  spaceId: string | null;
  /** The `+` menu's fields (section, labels, assignee, repeat, held files) — task path only, never sent on a block. */
  extras: QuickCreateExtras;
  /** A create is in the air — the field is read-only for as long as it is. */
  busy: boolean;
  /** Bumped to remount the box: empty after a commit, focused after any press that reaches an open composer. */
  focusToken: number;
  /** What the last attempt came to — the card's strip. `null` before the first. */
  notice: QuickCreateNotice | null;
  /** Creates taken since this composer opened. */
  added: number;
}

/** The dashed "would create here" preview that follows the pointer over bare grid — `agenda.js`'s own `ghostSlot`. */
export interface MineAgendaGhost {
  day: string;
  start: number;
  minutes: number;
}

/** One task the server (or the outbox) has taken from the composer's task path. */
export interface MineAgendaCreatedTask {
  day: string;
  start: number;
  /** The DRAWN length, never re-derived from what was actually stored — `agenda.js:4551-4557`'s own rule: "the reader who chose no default gets a task with no stored length, which this grid draws as DEFAULT_MINUTES ... so the box redraws at the same height it already had regardless of what was actually persisted." */
  minutes: number;
  /** `null` while the write is sitting in the outbox. */
  taskId: number | null;
  /** The attempt's own idempotency key — the only thing that names a queued create's chip. */
  clientToken: string;
  /** Trimmed, exactly as it was sent. */
  title: string;
}

/** One block the server (or the outbox) has taken from the composer's block path. */
export interface MineAgendaCreatedBlock {
  day: string;
  /** From the server's own stored value when it answered one, else what was asked — {@link mineAgendaBlockPlacement}. */
  start: number;
  /** Ditto. */
  minutes: number;
  /** `null` while the write is sitting in the outbox. */
  blockId: number | null;
  clientToken: string;
  title: string;
}

export interface UseMineAgendaComposeOptions {
  /**
   * `page.rememberSpaceId` — fed straight through to
   * {@link mineCalendarEndpointFor}, exactly as `useMineCalendarCreate.ts`
   * already resolves it. NOT re-derived here: `/mine` draws no
   * `#tasks-calendar-space` picker, so there is one copy of this rule.
   */
  pageSpaceId: number | null;
  /**
   * `MineCalendarProps.newTaskMinutes` — null off the single-day view BY THE
   * WIRE'S OWN DESIGN (`MyTasksController.php:970`: "asked only on the day
   * view, which is the only mode that draws one"). `chosenMinutesFrom()`
   * already reads `null` as "no default", so the multi-day agenda's composer
   * falls back to sixty minutes with no special-casing needed here — met,
   * not a gap.
   */
  newTaskMinutes: number | null;
  /**
   * `MineCalendarProps.timeBlocks` — gates the block path outright, not only
   * a toggle's visibility. When false, `onChangeMode('block')` is a no-op and
   * a stale `'block'` mode is snapped back to `'task'`.
   */
  timeBlocks: boolean;
  /**
   * The drawn grid's current bounds, in minutes from midnight — vanilla's own
   * `windowStart()`/`windowEnd()`, fold-state-dependent and read FRESH (never
   * cached) at the one moment this hook needs them: after a successful
   * create, to decide whether the next slot is still on the drawn grid.
   * `clampLength()` itself needs no window bounds (it only guards against
   * running past midnight), so this is asked nowhere else.
   *
   * ⚠️ REQUIRED, NOT DEFAULTED. Fold state belongs to whichever component
   * owns the grid (batch T's `agendaCalc.ts`/`MineAgendaGrid.tsx`), which does
   * not exist yet in this checkout. A silently-permissive default here
   * (`{windowStart: 0, windowEnd: 1440}`) would let the composer walk on
   * across a folded band that vanilla would have refused to enter — a real
   * behaviour difference nobody would see fail. Left required so the
   * integration is a type error, not a quiet regression, until the grid
   * wires the real fold bounds through.
   */
  getComposeWindow: () => { windowStart: number; windowEnd: number };
  /** The server (or the outbox) took a task via the composer's task path. */
  onTaskCreated: (task: MineAgendaCreatedTask) => void;
  /** The server (or the outbox) took a block via the composer's block path. */
  onBlockCreated: (block: MineAgendaCreatedBlock) => void;
  /** The space chip's default (its first row), read at submit: an untouched chip files where it says. */
  defaultSpaceId?: () => string | null;
  /**
   * The card is about to walk on to `start` after a create: bring that slot into view first (a no-op when it is).
   * Called BEFORE the walk commits — the popover hides, and an empty one closes, the moment its slot is off screen.
   */
  revealSlot?: (day: string, start: number, minutes: number) => void;
}

export interface UseMineAgendaComposeResult {
  draft: MineAgendaComposerDraft | null;
  /** `'task'` or `'block'` — outlives the composer but not the page, `agenda.js:3940-3946`'s own considered choice: a `useState` here, reset on remount, never persisted. */
  mode: MineAgendaComposeMode;
  /** The dashed preview, or `null` when nothing should be drawn. */
  ghost: MineAgendaGhost | null;
  /** A bare hour was pressed. Moves the existing composer if one is open (see this file's own top docblock), else opens a fresh one. */
  openComposer: (day: string, start: number) => void;
  /** Escape, a blur on an empty box, or an unsubmittable Enter. */
  closeComposer: () => void;
  /** Every keystroke. */
  onChangeTitle: (next: string) => void;
  /** A length was chosen in the popover — clamped to the day, drawn at once. */
  onChangeMinutes: (next: number) => void;
  /** The popover's priority chip. */
  onChangePriority: (next: string | null) => void;
  /** The popover's space chip. */
  onChangeSpace: (next: string) => void;
  /** Every keystroke in the description. */
  onChangeDescription: (next: string) => void;
  onChangeExtras: QuickCreateExtrasChange;
  /** One of the two mode buttons was pressed. A no-op for `'block'` when `timeBlocks` is false. */
  onChangeMode: (next: MineAgendaComposeMode) => void;
  /** Enter, with a trimmed submittable title. Branches on `mode`. */
  submit: (title: string) => void;
  /**
   * The pointer moved over bare grid — `agenda.js`'s own `onCanvasPointerMove`.
   * MOUSE-ONLY (`event.pointerType !== 'mouse'` hides rather than shows,
   * exactly as vanilla's own gate does) and suppressed while a composer is
   * open. A touch reader gets no preview at all for this same reason vanilla
   * gives: "a finger has no hover to draw this from" — the tap itself still
   * reaches {@link UseMineAgendaComposeResult.openComposer} unfiltered (that
   * function carries no pointer-type gate of its own, matching vanilla's
   * plain `'click'` delegate, which fires for a tap exactly as for a click).
   */
  showGhost: (input: { pointerType: string; day: string; start: number }) => void;
  /** Pointer left the canvas, or a drag started. */
  hideGhost: () => void;
}

// ─────────────────────────────────────────────────────────────────────────
// Pure geometry — duplicated from `agenda.js`, pending `agendaCalc.ts`. See
// this file's own top docblock for why these are not imports.
// ─────────────────────────────────────────────────────────────────────────

/** `agenda.js:49` — what a drag rounds to, and the step `chosenMinutesFrom()` validates against. */
const STEP = 5;

/** `agenda.js:52` / `DayAgenda::MIN_MINUTES` — the shortest block there is. */
const MIN_MINUTES = 5;

/** `agenda.js:55` / `DayAgenda::DEFAULT_MINUTES` — what a task nobody has timed is drawn as. */
const DEFAULT_MINUTES = 60;

/** `agenda.js:58` — minutes in a day, which nothing may run past. */
const DAY_MINUTES = 1440;

/** `agenda.js:343-348`'s own `hhmm()`, verbatim in behaviour. */
function hhmm(minutes: number): string {
  const whole = Math.max(0, Math.min(DAY_MINUTES - 1, Math.round(minutes)));
  const hour = Math.floor(whole / 60);

  return `${String(hour).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

/** `agenda.js:618-622`'s own `minutesOf()` — the inverse of {@link hhmm}, strict `HH:MM`. */
function minutesOf(value: string): number | null {
  const found = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);

  return found === null ? null : Number(found[1]) * 60 + Number(found[2]);
}

/** `agenda.js:285-287`'s own `clampLength()` — guards midnight only, no window bounds needed. */
function clampLength(minutes: number, start: number): number {
  return Math.max(MIN_MINUTES, Math.min(minutes, DAY_MINUTES - start));
}

/** `agenda.js:238-244`'s own `clampStart()`. */
function clampStart(start: number, minutes: number, windowStart: number, windowEnd: number): number {
  const last = windowEnd - minutes;

  // ⚠️ `Math.max` LAST, so a window too short for the block still answers its
  // own top rather than something above it — the same order vanilla keeps.
  return Math.max(windowStart, Math.min(start, last));
}

/** `agenda.js:271-276`'s own `nextComposeStart()` — `null` means the next slot has walked off the drawn grid, and the composer should close. */
function nextComposeStart(start: number, windowStart: number, windowEnd: number, minutes: number): number | null {
  const length = minutes > 0 ? Math.round(minutes) : DEFAULT_MINUTES;
  const next = start + length;

  return clampStart(next, length, windowStart, windowEnd) === next ? next : null;
}

/**
 * `agenda.js:3970-3978`'s own `chosenMinutes()`, adapted to read the wire's
 * `newTaskMinutes` prop rather than a `data-agenda-minutes` DOM attribute —
 * `null` (the multi-day agenda's own answer, see
 * {@link UseMineAgendaComposeOptions.newTaskMinutes}'s own docblock) reads as
 * "no default" exactly as an absent/malformed attribute would.
 */
function chosenMinutesFrom(newTaskMinutes: number | null): number {
  const minutes = Math.round(Number(newTaskMinutes));

  if (!Number.isFinite(minutes) || minutes < MIN_MINUTES || minutes > DAY_MINUTES) {
    return 0;
  }

  return minutes % STEP === 0 ? minutes : 0;
}

/** `agenda.js:3990-3992`'s own `composeLength()` — what the box is DRAWN as, chosen or not. */
function composeLength(newTaskMinutes: number | null): number {
  return chosenMinutesFrom(newTaskMinutes) || DEFAULT_MINUTES;
}

function blockOf(body: Json): Json | null {
  const value = body.block;

  return value !== null && typeof value === 'object' ? (value as Json) : null;
}

/**
 * `agenda.js:508-516`'s own `blockPlacement()` — the idempotency-replay
 * guard: draws from what the server actually STORED, never what was asked,
 * because a retried request (the token making the create idempotent) is
 * answered with the FIRST attempt's block, at the first attempt's minute and
 * length. Falls back to the asked values only when the server's own field is
 * absent or unusable (a queued write, or an answer this shape cannot read).
 *
 * Exported for direct testing — this is the one piece of the block path
 * subtle enough to deserve its own isolated cases, per `stage4b-agenda-rest.md`
 * §8 point 5.
 */
export function mineAgendaBlockPlacement(block: Json | null, askedStart: number, askedMinutes: number): { start: number; minutes: number } {
  const storedTime = block !== null && typeof block.start_time === 'string' ? block.start_time.slice(0, 5) : '';
  const parsedStart = minutesOf(storedTime);
  const storedMinutes = block !== null ? Math.round(Number(block.duration_minutes)) : NaN;

  return {
    start: parsedStart === null ? askedStart : parsedStart,
    minutes: Number.isFinite(storedMinutes) && storedMinutes > 0 ? storedMinutes : askedMinutes,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Payloads. Two explicit shapes, never merged into one generic "create agenda
// item" function — `stage4b-agenda-rest.md` §8 point 5 states why: the
// server-side contracts they mirror (`TaskRequest` vs `TaskTimeBlockService`)
// are genuinely different, down to which fields are ever optional.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The body the composer's TASK path takes — `calendar-create.js:59-94`'s own
 * `createPayload()`, ported whole (the month grid's own
 * `mineCalendarCreatePayload()` deliberately omits `due_time`/
 * `duration_minutes`; this is the fork that adds them back, per that file's
 * own top docblock naming this stage as the reason).
 *
 * ⚠️ `duration_minutes` ONLY WHERE `due_time` IS ALSO PRESENT, AND ONLY WHERE
 * IT IS A WHOLE NUMBER `TaskRequest` CAN ACCEPT (`min:5`, `max:1440`) — a
 * `0` fails the `>= 5` test, so the field is OMITTED, never sent as a literal
 * `0`. The composer itself always sends the length its card shows.
 */
export function mineAgendaTaskCreatePayload(title: string, day: string, token: string, time: string, minutes: number, description = '', priority: string | null = null, extras?: QuickCreateExtras): Json {
  const payload: Json = { title: title.trim(), due_date: day, ...extrasPayload(extras) };

  if (priority !== null) {
    payload.priority = priority;
  }

  if (description.trim() !== '') {
    payload.description = description.trim();
  }

  if (token !== '') {
    payload.client_token = token;
  }

  const hasTime = time !== '';

  if (hasTime) {
    payload.due_time = time;
  }

  const length = Math.round(minutes);

  if (hasTime && Number.isFinite(length) && length >= MIN_MINUTES && length <= DAY_MINUTES) {
    payload.duration_minutes = length;
  }

  return payload;
}

/**
 * The body `POST /blocks` takes — `agenda.js:475-482`'s own `blockCreate()`,
 * plus the `client_token` guard `sendComposedBlock()` (`:4654-4656`) adds
 * beside it. The composer only ever builds a BARE block (`title`, never
 * `task_id`) — `TimeBlockController::store()` reads exactly six keys and
 * `TaskTimeBlockService::assertExactlyOneOfTaskOrTitle()` refuses both or
 * neither, but nothing on the agenda's composer ever names a task.
 *
 * ⚠️ `duration_minutes` IS ALWAYS PRESENT AND NEVER ZERO HERE — unlike the
 * task path, there is no "nobody has said" for a block: "a block with no
 * length is not a block, so what is on the screen is what is stored"
 * (`agenda.js:4607-4608`). ⚠️ AND THERE IS NO `due_time` FIELD AT ALL — a bare
 * block has no task to carry a deadline.
 */
export function mineAgendaBlockCreatePayload(title: string, day: string, token: string, time: string, minutes: number): Json {
  const payload: Json = {
    title: title.trim(),
    block_date: day,
    start_time: time,
    duration_minutes: Math.round(minutes),
  };

  if (token !== '') {
    payload.client_token = token;
  }

  return payload;
}

/** ⚠️ The one call site per path that opts the outbox in — contract §2.2: `block.create` joins `task.create`'s existing entry in `offline-commands.js`, both `held: true, header: OPT_IN`. Sent on BOTH paths below. */
const HELD_IF_OFFLINE = { 'X-Offline-Queue': '1' };

/** The web's composer: {@link useAgendaCompose} with the web's two writes — `endpointFor()`'s space and `/blocks`, the outbox opted in. */
export function useMineAgendaCompose(options: UseMineAgendaComposeOptions): UseMineAgendaComposeResult {
  const { pageSpaceId, ...rest } = options;

  return useAgendaCompose({
    ...rest,
    attach: attachHeldFiles,
    // Asked at open, never at render: `defaultSpaceId` reads state the host declares after this call.
    taskWritable: () => mineCalendarEndpointFor(rest.defaultSpaceId?.() ?? null, pageSpaceId) !== null,
    sendTask: (payload, picked) => postQuickCreate(picked, pageSpaceId, payload),
    sendBlock: (payload) => {
      const commands = commandQueue();

      return post('/blocks', payload, commands === undefined ? HELD_IF_OFFLINE : undefined).then((result) =>
        admitUnreachable(result, { type: 'block.create', args: payload }, commands)
      );
    },
  });
}

export interface UseAgendaComposeOptions extends Omit<UseMineAgendaComposeOptions, 'pageSpaceId'> {
  /** Whether a task has somewhere to land — the web's `endpointFor()` answering a space. */
  taskWritable: boolean | (() => boolean);
  /**
   * The one write a composed task means — `mineAgendaTaskCreatePayload()`'s
   * body. `null`: nowhere to put it, refused before anything is sent.
   *
   * ⚠️ REQUIRED, BOTH — `cardDrag.ts`'s split. A default would draw a
   * composer that quietly wrote nothing.
   */
  sendTask: (payload: Json, spaceId: string | null, extras: QuickCreateExtras) => Promise<WriteResult> | null;
  /** The one write a composed block means — `mineAgendaBlockCreatePayload()`'s body. */
  sendBlock: (payload: Json) => Promise<WriteResult>;
  /** Files held with the draft, once the task create has answered (`taskId` null when only queued). Absent: the host cannot attach. */
  attach?: (taskId: number | null, files: QuickCreateHeldFile[]) => void;
}

/** The composer's state and its answers, over whatever writes the host names — the web's posts, the desktop's queued creates. */
export function useAgendaCompose(options: UseAgendaComposeOptions): UseMineAgendaComposeResult {
  const { taskWritable, sendTask, sendBlock, attach, newTaskMinutes, timeBlocks, getComposeWindow, onTaskCreated, onBlockCreated, defaultSpaceId, revealSlot } = options;

  const [draft, setDraft] = useState<MineAgendaComposerDraft | null>(null);
  // A refusal is said by the card's strip — once. Only a card already closed falls back to the toast.
  const openRef = useRef(draft);

  openRef.current = draft;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  /**
   * A refusal answered: the box comes back (`busy` off) and says so — but only on the card that made the attempt.
   * A card moved to another slot meanwhile is a fresh one that owes nothing to this answer, and a host that has
   * gone says it nowhere: both fall back to the toast, so a refusal is never said to no one.
   */
  const refuse = useCallback((said: string, day: string, start: number) => {
    const here = openRef.current;
    const stays = mountedRef.current && here !== null && here.day === day && here.start === start;

    setDraft((was) => (was === null ? was : { ...was, busy: false, ...(stays ? { notice: { kind: 'error' as const, text: said, count: was.added } } : {}) }));
    if (!stays) flash(said, 'danger');
  }, []);

  /** Before a create's walk-on commits, scroll the slot it walks to into view (see `revealSlot`). */
  const revealWalk = useCallback(
    (day: string, start: number, minutes: number) => {
      const here = openRef.current;

      if (revealSlot === undefined || here === null || here.day !== day || here.start !== start) return;

      const { windowStart, windowEnd } = getComposeWindow();
      const next = nextComposeStart(start, windowStart, windowEnd, minutes);

      if (next !== null) revealSlot(day, next, clampLength(here.picked ? here.minutes : composeLength(newTaskMinutes), next));
    },
    [revealSlot, getComposeWindow, newTaskMinutes]
  );
  const [mode, setMode] = useState<MineAgendaComposeMode>('task');
  const [ghost, setGhost] = useState<MineAgendaGhost | null>(null);

  /** `{token, title}` from the last TASK attempt, or `null` — `agenda.js`'s own `composer.held`. */
  const held = useRef<{ token: string; title: string } | null>(null);
  /** The BLOCK path's own slot, kept separate — `agenda.js`'s own `composer.heldBlock`: "typing a title, failing in block mode and then switching to task mode would otherwise spend a block's token on a task's create." */
  const heldBlock = useRef<{ token: string; title: string } | null>(null);

  // ⚠️ BELT AND BRACES, NOT A UI GUARD. The mode toggle should never be drawn
  // at all when `timeBlocks` is false (batch T's job), but a stale `'block'`
  // left over from a redraw that flipped the flag underneath must not go on
  // reaching `submitBlock()` — see that function's own belt-and-braces check
  // for the second half of this same guard.
  useEffect(() => {
    if (!timeBlocks) {
      setMode('task');
    }
  }, [timeBlocks]);

  const closeComposer = useCallback(() => {
    held.current = null;
    heldBlock.current = null;
    setDraft(null);
  }, []);

  const openComposer = useCallback(
    (day: string, start: number) => {
      setGhost(null);

      const minutes = clampLength(composeLength(newTaskMinutes), start);

      if (draft !== null) {
        // ⚠️ MOVES THE ONE COMPOSER — see this file's own top docblock. Title,
        // busy and both held tokens all survive; only position changes.
        setDraft({ ...draft, day, start, minutes, picked: false, focusToken: draft.focusToken + 1 });

        return;
      }

      // `agenda.js:4267-4270`'s own open-time refusal: only when the screen
      // draws no block toggle AT ALL AND the task endpoint has nowhere to go.
      // On `/mine` `pageSpaceId` is always the reader's real personal space,
      // so this is realistically unreachable — kept as the belt-and-braces
      // `useMineCalendarCreate.ts` itself keeps for the identical case.
      if (!timeBlocks && !(typeof taskWritable === 'function' ? taskWritable() : taskWritable)) {
        flash(t('no_writable_space'), 'danger');

        return;
      }

      held.current = null;
      heldBlock.current = null;

      setDraft({ day, start, minutes, title: '', description: '', picked: false, priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 0, notice: null, added: 0 });
    },
    [draft, timeBlocks, taskWritable, newTaskMinutes]
  );

  const onChangeTitle = useCallback((next: string) => {
    setDraft((was) => (was === null ? was : { ...was, title: next }));
  }, []);

  const onChangeMinutes = useCallback((next: number) => {
    setDraft((was) => (was === null ? was : { ...was, minutes: clampLength(next, was.start), picked: true }));
  }, []);

  const onChangePriority = useCallback((next: string | null) => {
    setDraft((was) => (was === null ? was : { ...was, priority: next }));
  }, []);

  // A new space takes its sections, labels and assignee with it — see `extrasForSpace`.
  const onChangeSpace = useCallback((next: string) => {
    setDraft((was) => (was === null ? was : { ...was, spaceId: next, extras: extrasForSpace(was.extras) }));
  }, []);

  const onChangeExtras = useCallback<QuickCreateExtrasChange>((change) => {
    setDraft((was) => (was === null ? was : { ...was, extras: mergeExtras(was.extras, change) }));
  }, []);

  const onChangeDescription = useCallback((next: string) => {
    setDraft((was) => (was === null ? was : { ...was, description: next }));
  }, []);

  const onChangeMode = useCallback(
    (next: MineAgendaComposeMode) => {
      // `timeBlocks` gates the block path outright — see this file's own top
      // docblock and `UseMineAgendaComposeOptions.timeBlocks`'s.
      if (next === 'block' && !timeBlocks) {
        return;
      }

      setMode(next);

      // ⚠️ AND THE CARET GOES BACK IN THE FIELD — `agenda.js:4444`'s own
      // `input.focus()`, the last line of the mode button's click handler and
      // the half this hook dropped (fix-review D3). Without it the press left
      // focus on the button: block mode was selectable and then not typable —
      // every keystroke after it went to the button, Enter found an empty
      // title, and the box closed having made nothing.
      //
      // ⚠️ `focusToken`, NOT A `ref.focus()` — this file owns no DOM (see its
      // own top docblock). The token is the composer's own remount-and-refocus
      // handle (`MineAgendaComposerDraft.focusToken`, `QuickCreatePopover.tsx`'s
      // `key`+`autoFocus` pair), already bumped for exactly this reason when a
      // press MOVES an open composer. What the reader typed survives the
      // remount: `title` is mirrored keystroke by keystroke and rides back in
      // as the new field's `defaultValue`.
      //
      // ⚠️ UNCONDITIONALLY, INCLUDING A PRESS ON THE MODE ALREADY IN FORCE —
      // vanilla's handler sets the mode, redraws the switch and focuses on
      // every click, never comparing against the mode it was already in.
      setDraft((was) => (was === null ? was : { ...was, focusToken: was.focusToken + 1 }));
    },
    [timeBlocks]
  );

  const submitTask = useCallback(
    (current: MineAgendaComposerDraft, trimmed: string) => {
      const { day, start, minutes } = current;
      // The length the card shows is the length sent — a reader with no default sees one, so it is stored.
      const space = current.spaceId ?? defaultSpaceId?.() ?? null;
      const attempt = mineTokenFor(held.current, quickCreateAttemptKey(trimmed, space, day, start, minutes, current.description, current.priority, current.extras));
      const payload = mineAgendaTaskCreatePayload(trimmed, day, attempt.token, hhmm(start), minutes, current.description, current.priority, current.extras);
      const sent = sendTask(payload, space, current.extras);

      // `agenda.js:4514-4520`'s own deferred refusal — the task path's
      // writable-space check happens HERE, at submit, not at open (the block
      // path has no such concept to check at all). Gives the input back
      // rather than closing.
      if (sent === null) {
        setDraft((was) => (was === null ? was : { ...was, notice: { kind: 'error', text: t('save_failed'), count: was.added } }));

        return;
      }

      held.current = attempt;
      setDraft((was) => (was === null ? was : { ...was, busy: true }));

      void sent.then(
        (result) => {
          if (result.kind === 'refused') {
            const said = result.error !== null && result.error !== '' ? result.error : t('save_failed');

            refuse(said, day, start);

            return;
          }

          // Read before the token is spent — a queued create has no id, so
          // this is the only thing that can identify the chip it drew.
          const clientToken = attempt.token;
          const taskId = result.kind === 'ok' && typeof result.body.task_id === 'number' ? result.body.task_id : null;

          held.current = null;

          onTaskCreated({ day, start, minutes, taskId, clientToken, title: trimmed });
          attach?.(taskId, current.extras.files);
          revealWalk(day, start, minutes);

          setDraft((was) => {
            if (was === null) {
              return was;
            }

            // ⚠️ `busy`/`title` CLEAR UNCONDITIONALLY — `agenda.js`'s own
            // `input.disabled = false; input.value = '';` run regardless of
            // where the (single, shared) composer now sits, because a second
            // attempt cannot have started while this one was in flight (the
            // input this token belongs to was disabled the whole time, even
            // after a move — see `openComposer()`'s own move branch, which
            // carries `busy` over rather than resetting it). Only the WALK-ON
            // below is gated on position: that is the one step vanilla itself
            // gets wrong (see this file's own top docblock) by repositioning
            // unconditionally.
            const added = was.added + 1;
            const notice: QuickCreateNotice = { kind: 'task', text: trimmed, start, count: added };
            const cleared = { title: '', description: '', priority: null, extras: NO_EXTRAS, busy: false, focusToken: was.focusToken + 1, notice, added };

            // The field remounts empty too (`focusToken`): a moved box kept its old `defaultValue` otherwise.
            if (was.day !== day || was.start !== start) {
              return { ...was, ...cleared };
            }

            const { windowStart, windowEnd } = getComposeWindow();
            const next = nextComposeStart(start, windowStart, windowEnd, minutes);

            if (next === null) {
              return null;
            }

            return { ...was, ...cleared, start: next, minutes: clampLength(was.picked ? was.minutes : composeLength(newTaskMinutes), next) };
          });
        }
      );
    },
    [sendTask, attach, newTaskMinutes, getComposeWindow, onTaskCreated, defaultSpaceId, refuse, revealWalk]
  );

  const submitBlock = useCallback(
    (current: MineAgendaComposerDraft, trimmed: string) => {
      // Belt and braces — see the `useEffect` above and `onChangeMode()`'s own
      // guard. `mode` should never be `'block'` while this is false, but a
      // write this consequential gets its own check rather than trusting a
      // upstream flip never races a press.
      if (!timeBlocks) {
        flash(t('save_failed'), 'danger');

        return;
      }

      const { day, start, minutes } = current;
      const attempt = mineTokenFor(heldBlock.current, quickCreateAttemptKey(trimmed, day, start, minutes));

      heldBlock.current = attempt;
      setDraft((was) => (was === null ? was : { ...was, busy: true }));

      const payload = mineAgendaBlockCreatePayload(trimmed, day, attempt.token, hhmm(start), minutes);

      void sendBlock(payload).then(
        (result) => {
          if (result.kind === 'refused') {
            // `agenda.js:4707-4710`'s own note: `TaskTimeBlockService`'s
            // refusals are already `__()` keys, so `result.error` is real
            // reader-facing text whenever the server actually answered.
            const said = result.error !== null && result.error !== '' ? result.error : t('save_failed');

            refuse(said, day, start);

            return;
          }

          const clientToken = attempt.token;
          const block = result.kind === 'ok' ? blockOf(result.body) : null;
          const blockId = block !== null && typeof block.id === 'number' ? block.id : null;
          const placed = mineAgendaBlockPlacement(block, start, minutes);

          heldBlock.current = null;

          onBlockCreated({ day, start: placed.start, minutes: placed.minutes, blockId, clientToken, title: trimmed });
          revealWalk(day, start, minutes);

          setDraft((was) => {
            if (was === null) {
              return was;
            }

            // Same unconditional clear, same position-gated walk-on — see
            // `submitTask()`'s own comment for why. Only the name clears: the
            // description and fields a block does not take stay for a task.
            const added = was.added + 1;
            const cleared = { title: '', busy: false, focusToken: was.focusToken + 1, notice: { kind: 'block' as const, text: trimmed, start: placed.start, count: added }, added };

            if (was.day !== day || was.start !== start) {
              return { ...was, ...cleared };
            }

            const { windowStart, windowEnd } = getComposeWindow();
            const next = nextComposeStart(start, windowStart, windowEnd, minutes);

            if (next === null) {
              return null;
            }

            return { ...was, ...cleared, start: next, minutes: clampLength(was.picked ? was.minutes : composeLength(newTaskMinutes), next) };
          });
        }
      );
    },
    [timeBlocks, sendBlock, newTaskMinutes, getComposeWindow, onBlockCreated, refuse, revealWalk]
  );

  const submit = useCallback(
    (title: string) => {
      if (draft === null || draft.busy) {
        return;
      }

      const trimmed = title.trim();

      // The view already refuses an empty title (it closes instead of
      // posting) — the same rule read from the one exported function both
      // sibling hooks already share, so nobody can disagree about what
      // "worth sending" means.
      if (!isMineComposerSubmittable(trimmed)) {
        closeComposer();

        return;
      }

      if (mode === 'block') {
        submitBlock(draft, trimmed);
      } else {
        submitTask(draft, trimmed);
      }
    },
    [draft, mode, submitTask, submitBlock, closeComposer]
  );

  const showGhost = useCallback(
    (input: { pointerType: string; day: string; start: number }) => {
      // `agenda.js:4168-4172`'s own gate: mouse-only, and suppressed while a
      // composer is already open (a second dashed box offering to create one
      // at that minute is two answers to the same pointer). Drag-in-progress
      // suppression is the caller's own to apply — that state belongs to
      // `agendaDrag.ts` (batch D), which this hook has no reach into; see this
      // file's own report for the seam.
      if (input.pointerType !== 'mouse' || draft !== null) {
        setGhost(null);

        return;
      }

      const minutes = clampLength(composeLength(newTaskMinutes), input.start);

      setGhost({ day: input.day, start: input.start, minutes });
    },
    [draft, newTaskMinutes]
  );

  const hideGhost = useCallback(() => setGhost(null), []);

  return { draft, mode, ghost, openComposer, closeComposer, onChangeTitle, onChangeMinutes, onChangePriority, onChangeSpace, onChangeDescription, onChangeExtras, onChangeMode, submit, showGhost, hideGhost };
}
