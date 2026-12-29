/**
 * `web/planFor.ts` — the registry that replaced `window.TasksAgenda.planFor`,
 * and the press that reads it.
 *
 * ⚠️ THE READER IS THE REAL `web/menu/row.ts`, NOT A STAND-IN, and that is the
 * whole point of this file. The seam it replaces was correct on both sides for
 * as long as it existed and never fired on `/plan`: `ClockHost.tsx` declared
 * the `plan` token unconditionally, nothing anywhere installed a `planFor` for
 * that screen, and `planTime()`'s guard was false on every press — so every
 * reader was told "A time block cannot cross midnight", at any hour, on a clock
 * with the whole day free. A suite that mocked either half would have stayed
 * green through all of it. So this one imports both real modules, registers the
 * way a host does, presses the way the menu does, and reads what went on the
 * wire.
 *
 * ⚠️ AND IT IMPORTS THE READER FIRST, WHICH IS AN ASSERTION IN ITSELF. The
 * import below is evaluated before any test has registered anything, exactly as
 * `web/menu/row.ts` is evaluated on every document in this product long before
 * a React host mounts on some of them. A reader that captured the answer at
 * load — the shape of the seam this replaced — would answer `null` for ever
 * after, and every test past the first would fail.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  forgetAgendaPlanFor,
  readAgendaPlanFor,
  setAgendaPlanFor,
  type AgendaPlanFor,
  type AgendaPlanSlot,
} from '../planFor';

import '../menu/row';

interface Sent {
  url: string;
  body: Record<string, unknown>;
}

interface Warned {
  message: string;
  status: string;
}

/** `window.TasksMenu.act(action, state)` — the menu's own dispatcher. */
type Menu = { act(action: string, state: unknown): void };

const menu = (window as unknown as { TasksMenu: Menu }).TasksMenu;

const sent: Sent[] = [];
const warned: Warned[] = [];

/** The row the menu was opened on, and the id it carries. */
function pressed(): { id: number; on: Element; canEdit: boolean; planTime: boolean; type: string } {
  const row = document.createElement('div');

  row.setAttribute('data-task-row', '');
  row.setAttribute('data-task-id', '31');
  document.body.appendChild(row);

  return { id: 31, on: row, canEdit: true, planTime: true, type: 'task' };
}

beforeEach(() => {
  document.body.innerHTML = '';
  sent.length = 0;
  warned.length = 0;
  forgetAgendaPlanFor();

  // The keys, not the sentences — this file asserts WHICH key a refusal uses.
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;

  (window as unknown as { TasksFlash?: unknown }).TasksFlash = {
    say: (message: string, status: string) => warned.push({ message, status })
  };

  // ⚠️ NEVER RESOLVES, ON PURPOSE. `planTime()` hands its promise to
  // `thenReload()`, which on an answer asks the page to refresh itself; what
  // this file is about is what went out, so the answer never comes.
  vi.stubGlobal('fetch', (url: string, options: { body: string }) => {
    sent.push({ url, body: JSON.parse(options.body) as Record<string, unknown> });

    return new Promise(() => undefined);
  });
});

afterEach(() => {
  forgetAgendaPlanFor();
  delete (window as unknown as Record<string, unknown>).PijuT;
  delete (window as unknown as { TasksFlash?: unknown }).TasksFlash;
  vi.unstubAllGlobals();
});

const SLOT: AgendaPlanSlot = { block_date: '2026-09-20', start_time: '10:55', duration_minutes: 60 };

describe('the registry itself', () => {
  it('answers null until a host registers, and hands back exactly what was registered', () => {
    expect(readAgendaPlanFor()).toBeNull();

    const planFor: AgendaPlanFor = () => SLOT;

    setAgendaPlanFor(planFor);

    expect(readAgendaPlanFor()).toBe(planFor);
  });

  it('the unregister a host is handed clears its own registration', () => {
    const forget = setAgendaPlanFor(() => SLOT);

    forget();

    expect(readAgendaPlanFor()).toBeNull();
  });

  /**
   * ⚠️ THE CASE A `<StrictMode>` MOUNT PRODUCES ON EVERY SCREEN, and a
   * transition between two hosts produces in the product: the NEW host
   * registers before the OLD one's cleanup runs. An unregister that cleared
   * unconditionally would take the live function off and leave a mounted clock
   * whose "Plan time…" row answers nothing.
   */
  it('a late unregister from a REPLACED host is a no-op, not a clear', () => {
    const first: AgendaPlanFor = () => SLOT;
    const second: AgendaPlanFor = () => false;

    const forgetFirst = setAgendaPlanFor(first);

    setAgendaPlanFor(second);
    forgetFirst();

    expect(readAgendaPlanFor()).toBe(second);
  });
});

describe('the press — web/menu/row.ts reading the registry', () => {
  /**
   * ⚠️ REGISTERED AFTER THE MODULE WAS IMPORTED, WHICH IS THE ORDER THE PRODUCT
   * RUNS IN. `web/menu/row.ts` rides the layout bundle on every document; a
   * host mounts later on some of them and never on others.
   */
  it('posts the registered planner’s answer, with the pressed task’s id added', () => {
    setAgendaPlanFor(() => SLOT);

    menu.act('plan-time', pressed());

    expect(sent).toEqual([{
      url: '/blocks',
      body: { block_date: '2026-09-20', start_time: '10:55', duration_minutes: 60, task_id: 31 }
    }]);
    expect(warned).toEqual([]);
  });

  it('hands the planner the element the menu was opened on', () => {
    const seen: unknown[] = [];

    setAgendaPlanFor((on) => {
      seen.push(on);

      return SLOT;
    });

    const state = pressed();

    menu.act('plan-time', state);

    expect(seen).toEqual([state.on]);
  });

  /**
   * ⚠️ THE ANSWER IS COPIED, NOT WRITTEN ON. `planTime()` stamps `task_id` (and,
   * where there is one, `client_token`) onto the payload it posts; doing that to
   * the object the host handed back is harmless while every host builds a fresh
   * one per call, and stops being harmless the day one memoises.
   */
  it('never writes the task’s id onto the planner’s own object', () => {
    const answer: AgendaPlanSlot = { ...SLOT };

    setAgendaPlanFor(() => answer);

    menu.act('plan-time', pressed());

    expect(answer).toEqual(SLOT);
    expect(Object.prototype.hasOwnProperty.call(answer, 'task_id')).toBe(false);
  });

  /**
   * ⚠️ `false` IS THE ONE REFUSAL THAT SENTENCE IS TRUE OF. The planner looked
   * and found less than the shortest block left before midnight, which is
   * exactly what the service would answer — so it is said without the round
   * trip that would earn it.
   */
  it('says the midnight sentence, and posts nothing, when the planner answers false', () => {
    setAgendaPlanFor(() => false);

    menu.act('plan-time', pressed());

    expect(sent).toEqual([]);
    expect(warned).toEqual([{ message: 'time_block_err_midnight', status: 'danger' }]);
  });

  /**
   * ⚠️ AND NOBODY REGISTERED IS A DIFFERENT QUESTION, ANSWERED DIFFERENTLY —
   * the whole defect this seam replaced. `/plan` offered the row, nothing could
   * answer it, and the reader was told their block crossed midnight at ten in
   * the morning. Both hosts gate their own `plan` token on having registered, so
   * the row is not drawn in this state at all; if a press reaches here anyway
   * the bug is the OFFER, and inventing a diagnosis for it is what this is not
   * allowed to do again.
   */
  it('says nothing at all, and posts nothing, when no screen has registered', () => {
    menu.act('plan-time', pressed());

    expect(sent).toEqual([]);
    expect(warned).toEqual([]);
  });

  /**
   * ⚠️ THE READER MUST NOT CAPTURE AT LOAD, and the two presses below are how
   * that is said out loud: the same module, pressed twice, answered by two
   * different hosts — an unmount and a mount, which is every Inertia visit
   * between `/mine`'s agenda and `/plan`'s clock.
   */
  it('follows the registration from one screen to the next, press by press', () => {
    const forgetMine = setAgendaPlanFor(() => SLOT);

    menu.act('plan-time', pressed());

    forgetMine();
    setAgendaPlanFor(() => ({ block_date: '2026-09-21', start_time: '08:00', duration_minutes: 30 }));

    menu.act('plan-time', pressed());

    expect(sent.map((one) => one.body.start_time)).toEqual(['10:55', '08:00']);
  });
});
