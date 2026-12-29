import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ NO `@testing-library/jest-dom` HERE — see `PlanAtHost.test.tsx`'s own
// note; `vitest.setup.ts` registers only Testing Library's cleanup.

const { flash, cheer, loadCheer } = vi.hoisted(() => ({
  flash: vi.fn(),
  cheer: vi.fn(() => undefined),
  loadCheer: vi.fn(() => Promise.resolve()),
}));

// Two modules replaced, `Focus.test.tsx`'s own precedent — and `cheer/load`
// is what keeps the confetti's chunk from ever being fetched for real in a
// jsdom test: the host's mount effect calls this `loadCheer()`, which resolves
// at once and loads nothing, and `cheer()` always answers `undefined`, so the
// day-close press never reaches an animation. Nothing in this suite awaits or
// depends on that load settling.
vi.mock('../../../seams', () => ({ flash }));
vi.mock('../../../cheer/load', () => ({ cheer, loadCheer }));

import { PlanCloseHost, type PlanCloseWords } from '../PlanCloseHost';
import type { RunHostParts } from '../../run/RunHost';
import { _resetForTests, openPlanClose } from '../planCloseStore';

/**
 * ⚠️ THE RUN COMES FROM THE PAGE, NOT FROM THIS DRAWER — fix batch E.
 * `screens/App/Plan.tsx` mounts the ONE `RunHost` for the whole page and
 * hands every consumer the SAME `parts`; this drawer no longer mounts its
 * own. A stub stands in for that shared object here — `RunHost.test.tsx`'s
 * own suite already covers the real thing.
 */
function runPartsStub(over: Partial<RunHostParts> = {}): RunHostParts {
  return {
    run: null,
    face: '',
    presence: null,
    start: vi.fn(),
    stop: vi.fn(),
    discard: vi.fn(),
    togglePause: vi.fn(),
    ...over,
  };
}

const WORDS: PlanCloseWords = {
  title: 'Close the day',
  lead: 'What today was for.',
  doneTitle: 'Finished today',
  groupPlanned: 'With time set aside',
  groupOffPlan: 'Off plan',
  unfinishedTitle: 'Planned, still open',
  unreachedTitle: 'Due today, no time set aside',
  noteLabel: 'A line about today',
  notePlaceholder: 'Anything worth remembering.',
  confirm: 'Close the day',
  empty: 'Nothing to settle. The day is yours to close.',
};

function stubTranslator(): void {
  (window as unknown as { PijuT: unknown }).PijuT = (key: string, params?: Record<string, string | number>) => {
    const table: Record<string, string> = {
      day_close_streak_none: 'No run yet.',
      day_close_streak_one: 'One day closed in a row.',
      day_close_streak_many: ':count days closed in a row.',
      day_close_closed_at: 'Closed at :time',
      close: 'Close',
      run_stop: 'Stop the clock',
      run_discard: 'Throw the clock away',
      day_close_verb_done: 'Done',
      day_close_verb_tomorrow: 'Tomorrow',
      day_close_verb_letgo: 'Let go',
      day_close_save: 'Save',
      day_close_said_letgo: 'Let go.',
      day_close_said_done: 'Done.',
      day_close_said_tomorrow: 'Tomorrow, :when.',
      day_close_failed: 'Could not read today.',
      save_failed: 'Could not save.',
    };
    let str = table[key] ?? key;

    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        str = str.replace(`:${k}`, String(v));
      });
    }

    return str;
  };
}

const BASE_FACTS = {
  success: true,
  day: '2026-09-15',
  closed: null,
  streak: 0,
  can_complete: true,
  totals: { planned_said: 'Planned 4h30', meetings_said: 'Meetings 2h', logged_said: 'Logged 0h' },
  run: null,
  done: { on_plan: [], off_plan: [] },
  unfinished: [{ task_id: 3, title: 'Draft the memo', said: '1h planned', tomorrow_open: true }],
  unreached: [],
};

describe('PlanCloseHost', () => {
  beforeEach(() => {
    _resetForTests();
    stubTranslator();
    flash.mockClear();
    cheer.mockClear();
    cheer.mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    _resetForTests();
  });

  it('renders nothing when closed', () => {
    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub()} />);

    expect(screen.queryByTestId('plan-close')).toBeNull();
  });

  it('asks GET /plan/close/facts?day= on open and draws the unfinished row', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(BASE_FACTS) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub()} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    await waitFor(() => {
      expect(screen.queryByTestId('plan-close-row-3')).not.toBeNull();
    });

    const factsCall = fetchMock.mock.calls.find((call) => String(call[0]).includes('/plan/close/facts'));

    expect(String(factsCall?.[0])).toBe('/plan/close/facts?day=2026-09-15');

    // The chrome comes from `words`, never from a `t()` call this host has
    // no server-side channel for.
    expect(screen.getAllByText(WORDS.title).length).toBeGreaterThan(0);
    expect(screen.getByText(WORDS.unfinishedTitle)).not.toBeNull();
  });

  it('closes the day with the exact POST /plan/close body', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(BASE_FACTS) });
      }

      if (url === '/plan/close') {
        const body = JSON.parse(String(init?.body));

        expect(body).toEqual({ day: '2026-09-15', note: 'Good day.' });

        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, close: { closed_at: '2026-09-15 18:42:00', note: 'Good day.' }, streak: 1 }),
        });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub()} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    await screen.findByTestId('plan-close-note');

    fireEvent.change(screen.getByTestId('plan-close-note'), { target: { value: 'Good day.' } });
    fireEvent.click(screen.getByTestId('plan-close-go'));

    await waitFor(() => {
      const closeCall = fetchMock.mock.calls.find((call) => call[0] === '/plan/close');

      expect(closeCall).toBeDefined();
    });

    await waitFor(() => {
      expect(screen.getByTestId('plan-close-go').textContent).toContain('Save');
    });
  });

  /**
   * ⚠️ A1 — THREE KEYSTROKES, NOT ONE `fireEvent.change`. See
   * `PlanAtHost.test.tsx`'s own copy of this note: a single change event
   * does not depend on the input staying focused between keystrokes, which
   * is why this shipped green before. This test fails on the un-fixed code
   * (`key={`note-${props.noteValue}`}`) — the first keystroke remounts the
   * `<textarea>` with a fresh key, `document.activeElement` reverts to
   * `document.body`, and the second/third keystrokes (fired on the now-
   * detached captured reference) never reach React at all.
   */
  it('keeps focus across three keystrokes in the note field, and all three land', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(BASE_FACTS) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub()} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    await screen.findByTestId('plan-close-note');

    const input = screen.getByTestId('plan-close-note') as HTMLTextAreaElement;

    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'G' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Go' } });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Goo' } });
    expect(document.activeElement).toBe(input);

    expect((screen.getByTestId('plan-close-note') as HTMLTextAreaElement).value).toBe('Goo');
  });

  /**
   * ⚠️ A4 — A REAL `<a href>`, NOT A DEAD `<Text>`. `PlanCloseHost.tsx`
   * already carried `row.url` into the view-model; nothing rendered it.
   * `plan-close.js:433-443` builds a real anchor for every row, and
   * `ReadsDayCloseFacts::row()` always populates the url — this asserts the
   * anchor exists and points at it.
   */
  it('renders each row title as a real link to its own url', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              ...BASE_FACTS,
              unfinished: [{ task_id: 3, title: 'Draft the memo', url: '/items/3', said: '1h planned', tomorrow_open: true }],
            }),
        });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub()} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    const link = await screen.findByTestId('plan-close-row-3-title');

    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/items/3');
  });

  /**
   * ⚠️ MEDIUM — "LET GO" CLEARS A PRIOR REFUSAL TOO. `plan-close.js`'s
   * `settle()` funnels every verb through `refuse(node, null)` first; this
   * refuses "Tomorrow" (a network failure), then answers the same row with
   * "Let go", and asserts the stale refusal sentence is gone.
   */
  it('"Let go" clears a refusal left by an earlier failed verb on the same row', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(BASE_FACTS) });
      }

      if (url === '/plan/close/tomorrow') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: false, error: 'No, thanks.' }) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub()} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    await screen.findByTestId('plan-close-row-3-tomorrow');

    fireEvent.click(screen.getByTestId('plan-close-row-3-tomorrow'));

    await waitFor(() => {
      expect(screen.getByTestId('plan-close-row-3').textContent).toContain('No, thanks.');
    });

    fireEvent.click(screen.getByTestId('plan-close-row-3-letgo'));

    await waitFor(() => {
      expect(screen.getByTestId('plan-close-row-3').textContent).not.toContain('No, thanks.');
    });
  });

  it('answers "Tomorrow" with the exact POST /plan/close/tomorrow body', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(BASE_FACTS) });
      }

      if (url === '/plan/close/tomorrow') {
        const body = JSON.parse(String(init?.body));

        expect(body).toMatchObject({ task_id: 3, day: '2026-09-15' });
        expect(typeof body.client_token).toBe('string');

        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, said: '09:00 · 1h' }) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub()} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    await screen.findByTestId('plan-close-row-3-tomorrow');

    fireEvent.click(screen.getByTestId('plan-close-row-3-tomorrow'));

    await waitFor(() => {
      const tomorrowCall = fetchMock.mock.calls.find((call) => call[0] === '/plan/close/tomorrow');

      expect(tomorrowCall).toBeDefined();
    });
  });

  it('answers "Let go" without any write at all', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(BASE_FACTS) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub()} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    await screen.findByTestId('plan-close-row-3-letgo');

    const callsBefore = fetchMock.mock.calls.length;

    fireEvent.click(screen.getByTestId('plan-close-row-3-letgo'));

    await waitFor(() => {
      expect(screen.queryByTestId('plan-close-row-3-letgo')).toBeNull();
    });

    // Only the one GET this drawer already made — "Let go" posted nothing.
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  /**
   * ⚠️ FIX BATCH E — the drawer's ⏹ reaches the SHARED `runParts.stop`, no
   * block id (`RunHost.tsx`'s own rule: the presence stands inside no
   * planned hour, and neither does this drawer's own row). Before this
   * batch, this drawer held its OWN `RunHost` seeded from
   * `/plan/close/facts`'s own `run` field — a second copy of the page's one
   * fact; this test would have passed against that copy too, which is
   * exactly the trap: it proves the WIRING reaches whatever `RunHost` this
   * host was handed, not that it is the SAME one every other consumer holds
   * — `PlanRunSync.test.tsx`'s own job.
   */
  it('a press on the drawer\'s own ⏹ reaches the shared runParts.stop, with no block id', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(BASE_FACTS) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    const stop = vi.fn();
    const runParts = runPartsStub({
      run: {
        taskId: 3,
        startedAt: '2026-09-15T09:00:00Z',
        elapsedSeconds: 120,
        title: 'Draft the memo',
        elapsedSaid: '2m',
        canStop: true,
        canDiscard: true,
        unattended: false,
        proposedMinutes: 2,
        paused: false,
      },
      stop,
    });

    render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runParts} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    await screen.findByTestId('plan-close-run-stop');
    fireEvent.click(screen.getByTestId('plan-close-run-stop'));

    expect(stop).toHaveBeenCalledWith(null);
  });

  /**
   * ⚠️ FIX BATCH E — THE FALSIFICATION FOR THIS FILE'S OWN `RunWatcher`.
   * `RunWatcher` re-asks the whole reckoning when the run it watches goes
   * from running to null; it used to watch this drawer's OWN `RunHost`
   * copy, so a stop pressed ANYWHERE ELSE on the page (the head's presence
   * line, a block chip's ⏹) never touched it — this drawer's totals stayed
   * stale until the next open. `runParts` is now the page's one shared
   * object, so a prop update alone (exactly what `Plan.tsx`'s single
   * `RunHost` produces) is enough.
   */
  it('reloads facts when the shared run goes from running to null — a stop pressed through another consumer', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/plan/close/facts')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(BASE_FACTS) });
      }

      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    vi.stubGlobal('fetch', fetchMock);

    const runningParts = runPartsStub({
      run: {
        taskId: 3,
        startedAt: '2026-09-15T09:00:00Z',
        elapsedSeconds: 120,
        title: 'Draft the memo',
        elapsedSaid: '2m',
        canStop: true,
        canDiscard: true,
        unattended: false,
        proposedMinutes: 2,
        paused: false,
      },
    });

    const { rerender } = render(<PlanCloseHost words={WORDS} noteMax={500} runParts={runningParts} />);

    act(() => {
      openPlanClose('2026-09-15');
    });

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter((call) => String(call[0]).includes('/plan/close/facts')).length).toBe(1);
    });

    // The clock stops from somewhere else on the page — this drawer's own
    // `runParts` prop updates to match, exactly as `Plan.tsx`'s single
    // `RunHost` would hand down to every consumer at once.
    rerender(<PlanCloseHost words={WORDS} noteMax={500} runParts={runPartsStub({ run: null })} />);

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter((call) => String(call[0]).includes('/plan/close/facts')).length).toBe(2);
    });
  });
});
