/**
 * The seams a React screen reaches into the vanilla world through.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE A SEAM WAS WRITTEN FROM THE CALL SITE INSTEAD OF
 * FROM THE MODULE. `confirmThen` passed `TasksConfirm.ask()` an `onConfirm`
 * callback and a `danger` flag. The real function reads neither: it resolves a
 * `Promise<boolean>` and takes `tone: 'danger'`. So the dialog opened, the
 * reader pressed "Delete permanently", the dialog closed, and nothing happened
 * — no request, no message, no error — for every destructive act on the bin,
 * from the day the screen crossed until somebody tried it.
 *
 * ⚠️ AND THE SCREEN'S OWN TESTS COULD NOT SEE IT, because they stubbed the seam
 * to the shape the seam had invented. A stub is an assertion that the other
 * side looks like this, and nothing was checking that assertion. The guard for
 * that is `TheSeamsMatchTheirModulesTest`, which reads the real module; these
 * tests hold the behaviour on top of it.
 */

// ⚠️ THE REAL MODULES, NOT STUBS, FOR THE FOUR PURE HALVES BELOW — mirrors
// `noteDrag.test.ts`'s own reasoning: a stub is an assertion that the module
// looks a certain way, and B4 is exactly a case where that assertion was
// wrong. These are bare side-effect imports because nothing here reads a
// binding out of them; each module writes `window.Tasks*` itself. jsdom's
// document has no `[data-schedule-pop]`/`[data-run-presence]`, so each bails
// at its own DOM guard and leaves only its pure half on `window` — exactly
// the shape `RawSchedulePicker`, `DueLabel` and `RunChip` are typed against.
//
// ⚠️ `agenda.js` STOOD BETWEEN THE FIRST TWO AND IS GONE. It was imported
// here because `web/schedule/picker.ts` captured `window.TasksAgenda` at load
// and `web/drawer.ts`'s own contract sequenced the two — an order this file
// already said it did not depend on for correctness, and could not depend on
// now anyway: the picker imports `ui/app/mine/agendaCalc.ts`, and the script
// it used to need is deleted.
import '../dueLabel';
import '../schedule/picker';
import '../runChip';
// The real `js` group, so `web/t.ts`'s `t` answers real strings — `:day` and
// all — rather than a stub that could not reproduce B4 even by accident.
import '../../lang/en.js';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { askConfirm } from '../chrome/confirmStore';
import {
  dismissFlash as dismissFlashRecord,
  queueFlashForNextLoad,
  setFlashActionBusy as setFlashActionBusyRecord,
  showFlash,
} from '../chrome/flashStore';
import { confirmThen, dismissFlash, dueLabel, flash, flashOnNextPage, flashSay, putCursorOn, runChip, schedulePicker, setFlashActionBusy } from '../seams';

vi.mock('../chrome/confirmStore', () => ({ askConfirm: vi.fn() }));
// ⚠️ THE STORE, NOT `window.TasksFlash` — Phase 8 seam #2's own move,
// mirroring `askConfirm` above: `flash`/`flashSay`/`flashOnNextPage`/
// `dismissFlash` call `chrome/flashStore.ts` directly now, so a test that
// still stubbed `window.TasksFlash` would agree with itself and nothing
// else, exactly the failure this file's own top docblock records for
// `confirmThen`.
vi.mock('../chrome/flashStore', () => ({
  showFlash: vi.fn(),
  queueFlashForNextLoad: vi.fn(),
  dismissFlash: vi.fn(),
  setFlashActionBusy: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(askConfirm).mockReset();
  vi.mocked(showFlash).mockReset();
  vi.mocked(queueFlashForNextLoad).mockReset();
  vi.mocked(dismissFlashRecord).mockReset();
  vi.mocked(setFlashActionBusyRecord).mockReset();
});

describe('confirmThen', () => {
  it('runs the act when the reader agrees', async () => {
    const act = vi.fn();

    vi.mocked(askConfirm).mockResolvedValue(true);
    confirmThen({ title: 'Delete this permanently?', onConfirm: act });

    await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(1));
  });

  /**
   * ⚠️ THE CASE THAT WAS BROKEN. Not "does it refuse a no" — it always did that,
   * by never running anything at all.
   */
  it('does not run the act when the reader declines', async () => {
    const act = vi.fn();

    vi.mocked(askConfirm).mockResolvedValue(false);
    confirmThen({ title: 'Delete this permanently?', onConfirm: act });

    await Promise.resolve();
    await Promise.resolve();

    expect(act).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE WAY BACK, FOR A CALLER THAT STAGED SOMETHING BEFORE IT ASKED.
   * `screens/App/SpaceSettings.tsx` restored its boxes UNCONDITIONALLY, before
   * the question, for want of this branch, and left a note saying so. Round 6
   * added it; these two are what stop it being dropped again, because a caller
   * that never gets its `onCancel` fails in exactly the silent way the
   * unconditional restore was written to avoid.
   */
  it('runs the way back when the reader declines', async () => {
    const back = vi.fn();

    vi.mocked(askConfirm).mockResolvedValue(false);
    confirmThen({ title: 'Lose these answers?', onConfirm: () => undefined, onCancel: back });

    await vi.waitFor(() => expect(back).toHaveBeenCalledTimes(1));
  });

  it('leaves the way back alone when the reader agrees', async () => {
    const act = vi.fn();
    const back = vi.fn();

    vi.mocked(askConfirm).mockResolvedValue(true);
    confirmThen({ title: 'Lose these answers?', onConfirm: act, onCancel: back });

    await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(1));

    expect(back).not.toHaveBeenCalled();
  });

  // ⚠️ "RUNS THE WAY BACK WHEN THE DIALOG REFUSED TO OPEN AT ALL" USED TO BE
  // HERE, AND IT WAS A DUPLICATE THAT COULD NOT PROVE WHAT IT CLAIMED. This
  // file mocks `chrome/confirmStore` wholesale (see the top of this file), so
  // it can only ever drive `confirmThen` with an `askConfirm` that has
  // already resolved `false` — it has no way to reach the real store's own
  // `pending !== null` guard (`chrome/confirmStore.ts:62-65`) that makes a
  // SECOND `askConfirm` resolve `false` without drawing anything while a
  // first one is still open. Asserting `mockResolvedValue(false)` -> `onCancel`
  // fires is byte-identical to "runs the way back when the reader declines"
  // above — same mock, same assertion, same branch of `confirmThen` — and
  // exercised nothing about a second question in particular. The real guard
  // is now pinned against the real store in
  // `chrome/__tests__/confirmStore.test.ts`, which does not mock it.

  it('asks with tone, which is what the dialog reads, and never with danger', () => {
    vi.mocked(askConfirm).mockResolvedValue(true);
    confirmThen({ title: 'Empty the trash?', danger: true, onConfirm: () => undefined });

    const options = vi.mocked(askConfirm).mock.calls[0]?.[0];

    expect(options?.tone).toBe('danger');
    expect(options).not.toHaveProperty('danger');
  });

  it('leaves the tone off an ordinary question', () => {
    vi.mocked(askConfirm).mockResolvedValue(true);
    confirmThen({ title: 'Are you sure?', onConfirm: () => undefined });

    expect(vi.mocked(askConfirm).mock.calls[0]?.[0]).not.toHaveProperty('tone');
  });

  it('never forwards its own callback to the dialog', () => {
    vi.mocked(askConfirm).mockResolvedValue(true);
    confirmThen({ title: 'Delete?', onConfirm: () => undefined });

    expect(vi.mocked(askConfirm).mock.calls[0]?.[0]).not.toHaveProperty('onConfirm');
  });

  it('carries the sentence that says what the act takes with it', () => {
    vi.mocked(askConfirm).mockResolvedValue(true);
    confirmThen({
      title: 'Delete this permanently?',
      costs: ['Its sub-tasks and attachments go with it.'],
      icon: 'fa-trash',
      confirm: 'Delete permanently',
      onConfirm: () => undefined,
    });

    const options = vi.mocked(askConfirm).mock.calls[0]?.[0];

    expect(options?.costs).toEqual(['Its sub-tasks and attachments go with it.']);
    expect(options?.icon).toBe('fa-trash');
    expect(options?.confirm).toBe('Delete permanently');
  });

  /**
   * ⚠️ NO DIALOG MODULE IS THE ONE CASE WHERE THE ACT DOES NOT HAPPEN. That is
   * the safe direction for a purge, and loud enough that somebody notices.
   *
   * ⚠️ REPOINTED, NOT LITERAL — `askConfirm` is a direct import now, never a
   * `window` global, so it cannot be literally "absent" the way `TasksConfirm`
   * could. What this asserted was always "nothing answers the question, so the
   * act never runs and nothing throws"; a never-resolving `askConfirm` is that
   * same case (and is exactly what the real, unmocked store does when nothing
   * has mounted a host to answer it).
   */
  it('does nothing at all when the dialog module is absent', () => {
    const act = vi.fn();

    vi.mocked(askConfirm).mockReturnValue(new Promise(() => {}));

    expect(() => confirmThen({ title: 'Delete?', onConfirm: act })).not.toThrow();
    expect(act).not.toHaveBeenCalled();
  });
});

describe('flash', () => {
  it('prints into the page on screen, through the store, rather than storing for a load that never comes', () => {
    flash('Task restored.', 'success');

    expect(showFlash).toHaveBeenCalledWith('Task restored.', 'success');
    expect(queueFlashForNextLoad).not.toHaveBeenCalled();
  });

  // ⚠️ NO FALLBACK LEFT TO TEST — `showFlash` is compiled into the same
  // bundle as this file now, not loaded from a separate `<script src>` a
  // deploy could serve stale, so there is no older version of it to fall
  // behind any more. See `flash()`'s own docblock in `seams.ts`.
});

describe('flashOnNextPage', () => {
  it('stores for the next document load, and never prints on this one', () => {
    flashOnNextPage('The board was made, but its picture was not saved.', 'warning');

    expect(queueFlashForNextLoad).toHaveBeenCalledWith('The board was made, but its picture was not saved.', 'warning');
    expect(showFlash).not.toHaveBeenCalled();
  });
});

describe('flashSay', () => {
  // ⚠️ THE ID, NOT A `boolean` — `showFlash` always succeeds, so the old
  // `true` this used to answer was never a real "was it drawn" answer; the
  // id is what a caller (`web/undo.ts`, `web/app/mine/childMoveUndo.ts`)
  // actually needs, to dismiss its own toast later with `dismissFlash` below.
  it('prints into the page on screen and answers the record’s own id', () => {
    vi.mocked(showFlash).mockReturnValue(7);

    expect(flashSay('4 updated.', 'success')).toBe(7);
    expect(showFlash).toHaveBeenCalledWith('4 updated.', 'success', undefined, undefined);
  });

  // ⚠️ THE THIRD ARGUMENT — `web/undo.ts`'s own reason for existing:
  // `showFlash` draws it as a real, pressable word inside the toast, not a
  // string this seam has to build markup for. `flashSay` only forwards it.
  it('passes an action straight through to showFlash, untouched', () => {
    const onPress = vi.fn();

    flashSay('Task completed.', 'primary', { label: 'Undo', onPress });

    expect(showFlash).toHaveBeenCalledWith('Task completed.', 'primary', { label: 'Undo', onPress }, undefined);
  });

  /**
   * ⚠️ THE FOURTH ARGUMENT, AND THIS FILE PINS THE FORWARDING ONLY. What
   * `showFlash` then DOES with a corner and a duration — the record it writes,
   * the wrapper `FlashHost` draws for it, the timer it arms — is pinned
   * against the REAL store in `chrome/__tests__/flashStore.test.ts` and the
   * real DOM in `chrome/__tests__/FlashHost.test.tsx`. This file mocks
   * `chrome/flashStore` wholesale (see its own note at the top), so an
   * assertion here can only ever say "the seam handed it on"; it must not be
   * read as saying the toast came out anywhere in particular.
   */
  it('passes a corner and a duration through to showFlash, untouched', () => {
    flashSay('Task deleted.', 'primary', undefined, { position: 'top-center', durationMs: 9000 });

    expect(showFlash).toHaveBeenCalledWith('Task deleted.', 'primary', undefined, {
      position: 'top-center',
      durationMs: 9000,
    });
  });

  it('passes an action and a corner together', () => {
    const onPress = vi.fn();

    flashSay('Task deleted.', 'primary', { label: 'Undo', onPress }, { position: 'bottom-right' });

    expect(showFlash).toHaveBeenCalledWith(
      'Task deleted.',
      'primary',
      { label: 'Undo', onPress },
      { position: 'bottom-right' }
    );
  });

  // ⚠️ IT INVENTS NO DEFAULTS OF ITS OWN. Both halves default inside
  // `showFlash` (`FlashOptions`), so a seam that filled either one in here
  // would be a second default table to keep in step with that one.
  it('hands on `undefined` rather than a default of its own when nothing is asked for', () => {
    flashSay('4 updated.', 'success');

    expect(vi.mocked(showFlash).mock.calls[0][3]).toBeUndefined();
  });
});

describe('dismissFlash', () => {
  it('forwards the id straight to the store', () => {
    dismissFlash(7);

    expect(dismissFlashRecord).toHaveBeenCalledWith(7);
  });
});

// The in-flight half of the same door: `web/app/mine/childMoveUndo.ts` greys
// its own "Undo" for the round trip its press started, by the id `flashSay`
// handed it. See that function's own docblock for why it is the one caller.
describe('setFlashActionBusy', () => {
  it('forwards the id and the flag straight to the store', () => {
    setFlashActionBusy(7, true);

    expect(setFlashActionBusyRecord).toHaveBeenCalledWith(7, true);
  });
});

describe('dueLabel', () => {
  it('is undefined when web/dueLabel.ts has not run', () => {
    const saved = (window as unknown as Record<string, unknown>).TasksDueLabel;

    delete (window as unknown as Record<string, unknown>).TasksDueLabel;

    expect(dueLabel()).toBeUndefined();

    (window as unknown as Record<string, unknown>).TasksDueLabel = saved;
  });

  /**
   * ⚠️ A REVISION OF THE PROPS CONTRACT ASKED FOR `lateBy()` ON THIS SEAM.
   * `web/dueLabel.ts:204-209`'s own object literal has four members —
   * `WEEKDAY_DAYS`, `parse`, `classify`, `label` — and never a fifth. `lateBy`
   * hangs off a different, retiring module, `window.TasksOverviewCounts`
   * (`overview-counts.js:102-128`). Pinned here so the mistake cannot come
   * back unnoticed the next time this seam is touched.
   */
  it('has no lateBy — that member was never on this module', () => {
    expect('lateBy' in (dueLabel() as unknown as object)).toBe(false);
  });

  it('parses and labels a real date through the real module', () => {
    const today = new Date(2026, 7, 18); // Tuesday 18 August 2026

    expect(dueLabel()?.parse('2026-08-18')?.getDate()).toBe(18);
    expect(dueLabel()?.label('2026-08-18', undefined, today)).toBe('Today');
    expect(dueLabel()?.label('2026-08-25', undefined, today)).toBe('25 Aug');
  });
});

describe('schedulePicker', () => {
  it('is undefined when web/schedule/picker.ts has not run', () => {
    const saved = (window as unknown as Record<string, unknown>).TasksSchedulePicker;

    delete (window as unknown as Record<string, unknown>).TasksSchedulePicker;

    expect(schedulePicker()).toBeUndefined();

    (window as unknown as Record<string, unknown>).TasksSchedulePicker = saved;
  });

  /**
   * ⚠️ THE SEVEN LIVE MEMBERS NEVER CROSS THIS SEAM. jsdom's document here
   * carries no `[data-schedule-pop]`, so the real module's own DOM guard
   * (`web/schedule/picker.ts`'s `wire()`) bails before `mount`, `render`, `open`,
   * `openAt`, `cancel`, `isOpen` and `closeInnerLayer` are ever assigned —
   * the exact shape `RawSchedulePicker` is typed against, verified against
   * the running module rather than assumed.
   */
  it('carries none of the seven live members', () => {
    const picker = schedulePicker() as unknown as Record<string, unknown>;

    for (const name of ['mount', 'render', 'open', 'openAt', 'cancel', 'isOpen', 'closeInnerLayer']) {
      expect(picker[name]).toBeUndefined();
    }
  });

  /**
   * ⚠️ B4 — THE ARITY TRAP, AND IT SHIPPED AS A REAL BUG THIS MORNING
   * (`4539c8c`). `repeatLabel`/`chipSummary` call their translator as
   * `(key, fallback, params)`; `web/t.ts`'s `t` is `(key, params?)` with no
   * fallback slot at all. Handing `t` over bare puts the fallback string where
   * `params` belongs, so `repeat_weekly_on`'s `:day` is never replaced and the
   * reader sees the literal "Every week (:day)". This is the assertion that
   * the seam's pre-bound adapter actually substitutes — against the REAL
   * module and the REAL `js` group, not a stub of either.
   */
  it('substitutes the weekday into repeatLabel, rather than printing the literal placeholder', () => {
    const picker = schedulePicker();
    const rule = picker?.repeatRuleFor('weekly', '2026-08-18'); // Tuesday

    const label = picker?.repeatLabel(rule ?? null, '2026-08-18');

    expect(label).not.toContain(':day');
    expect(label).toBe('Every week (Tue)');
  });

  it('substitutes the weekday into chipSummary too, for a draft that repeats', () => {
    const picker = schedulePicker();
    const rule = picker?.repeatRuleFor('weekly', '2026-08-18');
    const draft = {
      start_date: null,
      due_date: '2026-08-18',
      due_time: null,
      duration_minutes: null,
      reminder_offset_minutes: null,
      repeat: rule ?? null,
    };

    const summary = picker?.chipSummary(draft, new Date(2026, 7, 18));

    expect(summary).not.toContain(':day');
    expect(summary).toContain('Tue');
  });

  /**
   * ⚠️ NOT A REDUNDANT CHECK. `.length` is how many parameters a function
   * DECLARES, and it is what proves there is no third argument slot left for
   * a caller to hand `t` into by mistake — the pre-binding is not just
   * documentation, it removed the parameter.
   */
  it('leaves repeatLabel and chipSummary with no translator parameter to get wrong', () => {
    expect(schedulePicker()?.repeatLabel.length).toBe(2);
    expect(schedulePicker()?.chipSummary.length).toBe(2);
  });

  it('still exposes the pure arithmetic untouched', () => {
    expect(schedulePicker()?.REMINDER_OFFSETS).toEqual([0, 5, 30, 60, 1440, 2880, 10080]);
    expect(schedulePicker()?.SCHEDULE_KEYS).toEqual([
      'start_date',
      'due_date',
      'due_time',
      'duration_minutes',
    ]);
    expect(schedulePicker()?.ymd(new Date(2026, 7, 18))).toBe('2026-08-18');
  });
});

describe('runChip', () => {
  it('is undefined when web/runChip.ts has not run', () => {
    const saved = (window as unknown as Record<string, unknown>).TasksRunChip;

    delete (window as unknown as Record<string, unknown>).TasksRunChip;

    expect(runChip()).toBeUndefined();

    (window as unknown as Record<string, unknown>).TasksRunChip = saved;
  });

  /**
   * ⚠️ FIVE LIVE MEMBERS ARE ABSENT, NOT FOUR.
   * `home-props-contract-rev2.md` §10.4 says "the four members assigned past
   * the guard" and then names five of them: `stop`, `discard`, `sync`,
   * `rescan`, `renamed` (`web/runChip.ts:1232-1240`). Verified against the
   * source rather than trusted from the sentence around it — this seam omits
   * all five regardless of the miscount, and `web/runChip.ts` never binds its
   * live half on an Inertia Home at all, so none of them are ever on `window`
   * here either way.
   */
  it('carries none of the five live members', () => {
    const chip = runChip() as unknown as Record<string, unknown>;

    for (const name of ['stop', 'discard', 'sync', 'rescan', 'renamed']) {
      expect(chip[name]).toBeUndefined();
    }
  });

  it('derives elapsed time and the face from the real arithmetic, never accumulating', () => {
    const startedAtMs = Date.parse('2026-08-18T09:00:00Z');
    const run = runChip()?.runFrom({ task_id: 7, started_at: '2026-08-18T09:00:00Z', elapsed_seconds: 0 }, startedAtMs);

    expect(run?.taskId).toBe(7);
    expect(runChip()?.elapsedSeconds(run ?? null, startedAtMs + 5 * 60 * 1000)).toBe(300);
    expect(runChip()?.faceOf(300)).toBe('5:00');
  });

  it('reads RUNAWAY_SECONDS off the module rather than a retyped constant', () => {
    expect(runChip()?.RUNAWAY_SECONDS).toBe(6 * 3600);
  });
});

describe('putCursorOn', () => {
  it('calls putOn when row-cursor.js has grown the door', () => {
    const putOn = vi.fn();
    const row = document.createElement('div');

    (window as unknown as Record<string, unknown>).TasksRowCursor = { putOn };
    putCursorOn(row);

    expect(putOn).toHaveBeenCalledWith(row);

    delete (window as unknown as Record<string, unknown>).TasksRowCursor;
  });

  /**
   * ⚠️ THE DOOR DOES NOT EXIST YET. Batch 8i adds `putOn` to `row-cursor.js`;
   * until then `TasksRowCursor` may already be on the document (from
   * `web/rowCursor.ts`'s `loadRowCursor()`, for ↑/↓/Enter) with none of the
   * members this seam reads for. Silent, never a throw — ↑/↓ and Enter do not
   * depend on this door at all.
   */
  it('does nothing when TasksRowCursor is there but putOn is not', () => {
    (window as unknown as Record<string, unknown>).TasksRowCursor = {};

    expect(() => putCursorOn(document.createElement('div'))).not.toThrow();

    delete (window as unknown as Record<string, unknown>).TasksRowCursor;
  });

  it('does nothing when TasksRowCursor is not on the document at all', () => {
    delete (window as unknown as Record<string, unknown>).TasksRowCursor;

    expect(() => putCursorOn(document.createElement('div'))).not.toThrow();
  });
});
