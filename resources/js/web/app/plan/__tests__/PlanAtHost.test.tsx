import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlanAtHost, type PlanAtWords } from '../PlanAtHost';
import { _resetForTests, openPlanAt } from '../planAtStore';

// ⚠️ NO `@testing-library/jest-dom` HERE — `vitest.setup.ts` registers only
// Testing Library's own cleanup, not jest-dom's matchers, and the package is
// not a dependency of this tree (`TimeField.test.tsx`'s own note). Every
// assertion below reads the DOM node's own properties instead of
// `toHaveValue`/`toBeInTheDocument`.

const WORDS: PlanAtWords = { go: 'Set this time aside', cancel: 'Cancel' };

function stubTranslator(): void {
  (window as unknown as { PijuT: unknown }).PijuT = (key: string, params?: Record<string, string | number>) => {
    let str = key;

    if (key === 'plan_at_day') str = 'Planning :day';
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        str = str.replace(`:${k}`, String(v));
      });
    }

    return str;
  };
}

describe('PlanAtHost', () => {
  beforeEach(() => {
    _resetForTests();
    stubTranslator();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    _resetForTests();
  });

  it('renders nothing when closed', () => {
    render(<PlanAtHost words={WORDS} />);

    expect(screen.queryByTestId('plan-at')).toBeNull();
  });

  it('asks /plan/slot on open and prefills the two fields from its answer', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/slot')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, day: '2026-09-15', start: 540, minutes: 90 }),
        });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanAtHost words={WORDS} />);

    act(() => {
      openPlanAt({ taskId: 42, title: 'Draft the memo', day: '2026-09-15', dayLabel: 'Tuesday 15 September 2026', wantedMinutes: 90 });
    });

    await waitFor(() => {
      expect((screen.getByTestId('plan-at-start') as HTMLInputElement).value).toBe('09:00');
    });
    expect((screen.getByTestId('plan-at-minutes') as HTMLInputElement).value).toBe('90');

    const slotCall = fetchMock.mock.calls.find((call) => String(call[0]).includes('/plan/slot'));

    expect(slotCall).toBeDefined();
    expect(String(slotCall?.[0])).toContain('day=2026-09-15');
    expect(String(slotCall?.[0])).toContain('minutes=90');
  });

  /**
   * ⚠️ A1 — THREE KEYSTROKES, NOT ONE `fireEvent.change`. A single change
   * event does not depend on the input staying focused/attached between
   * keystrokes, which is exactly why the bug (`Field`'s `key` derived from
   * `startValue`/`minutesValue`, unmounting the focused `<input>` on every
   * keystroke) shipped green under the tests that existed before this one.
   * This test fails on the un-fixed code: after the first keystroke React
   * remounts the field (new key, since the value changed), the captured
   * `input` reference is detached from the document, and
   * `document.activeElement` reverts to `document.body` — so the second and
   * third `fireEvent.change` calls below never reach React at all, and the
   * final value is `'0'` rather than `'090'`.
   */
  it('keeps focus across three keystrokes in the minutes field, and all three land', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/slot')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, day: '2026-09-15', start: 540, minutes: 60 }),
        });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanAtHost words={WORDS} />);

    act(() => {
      openPlanAt({ taskId: 42, title: 'Draft the memo', day: '2026-09-15', dayLabel: 'Tuesday', wantedMinutes: 60 });
    });

    // Wait for the async /plan/slot answer to land first — this is the ONE
    // legitimate programmatic remount (A1's `settled` prop), not the bug.
    await waitFor(() => {
      expect((screen.getByTestId('plan-at-minutes') as HTMLInputElement).value).toBe('60');
    });

    const input = screen.getByTestId('plan-at-minutes') as HTMLInputElement;

    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: '0' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: '09' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: '090' } });
    expect(document.activeElement).toBe(input);

    expect((screen.getByTestId('plan-at-minutes') as HTMLInputElement).value).toBe('090');
  });

  it('books the block with the exact /blocks request body and closes on success', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/plan/slot')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, day: '2026-09-15', start: 540, minutes: 60 }),
        });
      }

      if (typeof url === 'string' && url === '/blocks') {
        expect(init?.method).toBe('POST');

        const body = JSON.parse(String(init?.body));

        expect(body).toEqual({
          task_id: 42,
          block_date: '2026-09-15',
          start_time: '09:00',
          duration_minutes: 60,
          client_token: expect.any(String),
        });

        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, block: { id: 777 } }) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    const eventListener = vi.fn();

    document.addEventListener('tasks:block-created', eventListener);

    render(<PlanAtHost words={WORDS} />);

    act(() => {
      openPlanAt({ taskId: 42, title: 'Draft the memo', day: '2026-09-15', dayLabel: 'Tuesday', wantedMinutes: 60 });
    });

    await waitFor(() => {
      expect((screen.getByTestId('plan-at-start') as HTMLInputElement).value).toBe('09:00');
    });

    fireEvent.click(screen.getByTestId('plan-at-go'));

    await waitFor(() => {
      expect(screen.queryByTestId('plan-at')).toBeNull();
      expect(eventListener).toHaveBeenCalledTimes(1);
    });

    const detail = (eventListener.mock.calls[0][0] as CustomEvent).detail;

    expect(detail).toEqual({ taskId: 42, blockId: 777, day: '2026-09-15', start: 540, minutes: 60 });

    document.removeEventListener('tasks:block-created', eventListener);
  });

  it('refuses an off-grid start without ever calling /blocks', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/slot')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, day: '2026-09-15', start: 540, minutes: 60 }),
        });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanAtHost words={WORDS} />);

    act(() => {
      openPlanAt({ taskId: 42, title: 'Draft the memo', day: '2026-09-15', dayLabel: 'Tuesday', wantedMinutes: 60 });
    });

    await waitFor(() => {
      expect((screen.getByTestId('plan-at-start') as HTMLInputElement).value).toBe('09:00');
    });

    fireEvent.change(screen.getByTestId('plan-at-start'), { target: { value: '09:02' } });
    fireEvent.click(screen.getByTestId('plan-at-go'));

    await waitFor(() => {
      expect(screen.getByTestId('plan-at-said').textContent).not.toBe('');
    });

    expect(fetchMock.mock.calls.some((call) => call[0] === '/blocks')).toBe(false);
  });

  it('closes on Cancel without writing anything', async () => {
    render(<PlanAtHost words={WORDS} />);

    act(() => {
      openPlanAt({ taskId: 42, title: 'Draft the memo', day: '2026-09-15', dayLabel: 'Tuesday', wantedMinutes: 60 });
    });

    await screen.findByTestId('plan-at');

    fireEvent.click(screen.getByTestId('plan-at-cancel'));

    expect(screen.queryByTestId('plan-at')).toBeNull();
  });

  /**
   * ⚠️ THE SEAM IS NOT WRITTEN, AND THAT IS THE ASSERTION. This file used to
   * prove `window.TasksPlanAt.open` existed after mount. It did — and
   * `web/menu/row.ts`, its only caller in the product, invokes it as
   * `open(state.on)` with the row ELEMENT, while `openPlanAt()` takes a
   * request object. So the menu's `at:` gate (`web/menu/row.ts`) saw a
   * function, drew "Plan at…", and the row opened a window with every field
   * `undefined`. `web/seams.ts` also opens with "READ, NEVER WRITE".
   *
   * The host now writes nothing, the gate is false, and the row is not drawn —
   * `plan-at.js:26`'s own bargain, "a menu one row shorter rather than a row
   * that throws".
   */
  it('writes no window.TasksPlanAt seam, so the row menu feature-detects honestly', () => {
    delete (window as { TasksPlanAt?: unknown }).TasksPlanAt;

    render(<PlanAtHost words={WORDS} />);

    expect((window as { TasksPlanAt?: unknown }).TasksPlanAt).toBeUndefined();
  });
});
