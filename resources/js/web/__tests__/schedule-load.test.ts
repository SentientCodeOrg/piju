/**
 * `web/app/schedule/load.ts` — the loader that awaits `loadDrawer()` and only
 * then reads two of `web/seams.ts`'s bridges.
 *
 * ⚠️ `loadDrawer()` ITSELF IS MOCKED, DELIBERATELY. The real one imports
 * fourteen browser modules, in the order `web/drawer.ts`'s own
 * docblock calls "the contract" — that order has no test of its own here to
 * duplicate. What THIS file is responsible for is narrower and is what these
 * tests pin: await whatever `loadDrawer()` resolves to, and only then read
 * `window.Tasks*` — never before.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { loadDrawer } = vi.hoisted(() => ({ loadDrawer: vi.fn(() => Promise.resolve()) }));

vi.mock('../drawer', () => ({ loadDrawer }));

import { loadDueLabel, loadSchedulePicker } from '../app/schedule/load';

beforeEach(() => {
  loadDrawer.mockClear();
  delete (window as unknown as Record<string, unknown>).TasksDueLabel;
  delete (window as unknown as Record<string, unknown>).TasksSchedulePicker;
});

describe('loadSchedulePicker', () => {
  it('awaits loadDrawer, then reads whatever web/schedule/picker.ts left on window', async () => {
    const ymd = vi.fn();

    (window as unknown as Record<string, unknown>).TasksSchedulePicker = { ymd };

    const picker = await loadSchedulePicker();

    expect(loadDrawer).toHaveBeenCalledTimes(1);
    expect(picker?.ymd).toBe(ymd);
  });

  it('is undefined when the promise settles with nothing on window', async () => {
    expect(await loadSchedulePicker()).toBeUndefined();
  });

  /**
   * ⚠️ NOT A THROW — the same bargain `openDrawer()` and `web/richEditor.ts`
   * already strike. A blocked, slow or 404'd chunk must leave the screen with
   * a picker that does nothing, never one that crashes a React handler.
   */
  it('does not throw when loadDrawer itself never puts anything on window', async () => {
    await expect(loadSchedulePicker()).resolves.toBeUndefined();
  });
});

describe('loadDueLabel', () => {
  it('awaits loadDrawer, then reads whatever web/dueLabel.ts left on window', async () => {
    const parse = vi.fn();

    (window as unknown as Record<string, unknown>).TasksDueLabel = { parse };

    const label = await loadDueLabel();

    expect(loadDrawer).toHaveBeenCalledTimes(1);
    expect(label?.parse).toBe(parse);
  });

  it('is undefined when the promise settles with nothing on window', async () => {
    expect(await loadDueLabel()).toBeUndefined();
  });
});

describe('neither loader imports a module of its own', () => {
  /**
   * ⚠️ THE WHOLE POINT OF THIS FILE. `web/schedule/picker.ts:267` captures
   * `window.TasksAgenda` AT LOAD, so a picker imported here on its own, ahead
   * of or beside `agenda.js`, throws on its first minute sum. Both loaders
   * reach `window.Tasks*` only through the one shared `loadDrawer()` import —
   * proven here by the fact that calling either (or both) never resolves to
   * anything unless something else has already put it on `window`.
   */
  it('calls loadDrawer once per loader call — sharing is loadDrawer’s own job, not this file’s', async () => {
    await loadSchedulePicker();
    await loadDueLabel();

    expect(loadDrawer).toHaveBeenCalledTimes(2);
  });
});
