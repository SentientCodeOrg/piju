import { afterEach, describe, expect, it, vi } from 'vitest';

import { heldOf } from '../heldRow';
import * as write from '../../../write';
import * as seams from '../../../seams';

afterEach(() => vi.restoreAllMocks());

describe('heldOf', () => {
  it('is nothing for a row that is not held', () => {
    expect(heldOf({ id: 5 }, '2026-10-12', vi.fn())).toBeUndefined();
  });

  it('says someday for a parked task and a dated chip for a snoozed one', () => {
    expect(heldOf({ id: 5, held: { until: null } }, '2026-10-12', vi.fn())?.chip).toBe('someday_chip');
    expect(heldOf({ id: 5, held: { until: '2026-10-16' } }, '2026-10-12', vi.fn())?.chip).toBe('snoozed_until');
  });

  it('clears both flags, then redraws only when the write landed', async () => {
    const redraw = vi.fn();
    const post = vi.spyOn(write, 'post').mockResolvedValueOnce({ kind: 'ok', body: {} }).mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });
    const held = heldOf({ id: 5, held: { until: null } }, undefined, redraw)!;

    held.onBack();
    await vi.waitFor(() => expect(redraw).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/mine/items/5/flags', { snoozed_until: null, parked: false });

    held.onBack();
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it('says a refusal out loud, as the row menu does, and stays quiet when queued', async () => {
    const say = vi.spyOn(seams, 'flash').mockImplementation(() => undefined);
    vi.spyOn(write, 'post')
      .mockResolvedValueOnce({ kind: 'refused', error: 'No access to this task.', body: {} })
      .mockResolvedValueOnce({ kind: 'refused', error: null, body: {} })
      .mockResolvedValueOnce({ kind: 'queued' });
    const held = heldOf({ id: 5, held: { until: null } }, undefined, vi.fn())!;

    held.onBack();
    await vi.waitFor(() => expect(say).toHaveBeenCalledWith('No access to this task.', 'danger'));
    held.onBack();
    await vi.waitFor(() => expect(say).toHaveBeenLastCalledWith('save_failed', 'danger'));
    held.onBack();
    await Promise.resolve();
    expect(say).toHaveBeenCalledTimes(2);
  });
});
