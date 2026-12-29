/**
 * `useMineCardDetails` — what a board card says besides its title. Every
 * write asserts the exact URL, body and headers, never merely that a call
 * happened — stage 3's own contract, §6, after a prior round of this
 * migration shipped 29 defects under a green suite that asserted clicks
 * rather than payloads.
 *
 * ⚠️ REAL `fetch`, REAL `post()` — not mocked, matching `useMineRowEdit
 * .test.ts`'s own convention: stubbing `global.fetch` and reading
 * `init.body` proves the WIRE FORMAT, not merely that a function named
 * `post` was called.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED PER THE CONTRACT; `../../seams` IS NOT —
 * `confirmThen`/`flash` run for real, reading off a mocked `chrome/confirmStore`
 * `askConfirm` / the real flash store through `captureFlashes()`
 * (`chrome/__tests__/flashes.ts`), a deliberate reversal of stage 2's own
 * `useMineSelection.test.ts` convention of mocking `seams.ts` outright.
 *
 * ⚠️ PHASE 8 SEAM #2 MOVED THIS OFF `window.TasksFlash` — `flash()` now
 * calls `chrome/flashStore.ts`'s `showFlash()` directly, never the global.
 * `captureFlashes()` reads the real store instead of standing in for it.
 *
 * ⚠️ FAKE TIMERS ARE SCOPED TO THE DEBOUNCE/FLUSH `describe` BLOCKS ONLY,
 * not the whole file. "Save for everyone" chains three real Promise ticks
 * (the confirm dialog's own answer, `fetch`, `response.json()`) that fake
 * timers do nothing to advance — mixing the two produced tests that hang.
 * `vi.waitFor()` under REAL timers is what those tests use instead.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@inertiajs/react', () => ({}));
vi.mock('../../../chrome/confirmStore', () => ({ askConfirm: vi.fn() }));

import { askConfirm } from '../../../chrome/confirmStore';
import { captureFlashes } from '../../../chrome/__tests__/flashes';
import { useMineCardDetails, useMineDetailsEveryone, type UseMineCardDetailsOptions } from '../useMineCardDetails';

function baseOptions(overrides: Partial<UseMineCardDetailsOptions> = {}): UseMineCardDetailsOptions {
  return {
    cardDetailChoices: ['due', 'labels', 'priority', 'fields'],
    cardDetails: ['due', 'labels', 'priority', 'fields'],
    canSetDefault: false,
    everyone: null,
    ...overrides,
  };
}

function answering(status: number, body: unknown = { success: true }): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

const STRINGS: Record<string, string> = {
  confirm_for_everyone: 'Make this the default for every admin who has not chosen their own?',
  confirm_for_everyone_go: 'Make it the default',
  save_failed: 'Could not save',
  saved_for_everyone: 'Saved. Anyone who has not chosen now gets this.',
};

function stubTranslator(): void {
  (window as unknown as { PijuT: (key: string) => string }).PijuT = (key) => STRINGS[key] ?? key;
}

function stubConfirm(agree: boolean): ReturnType<typeof vi.fn> {
  vi.mocked(askConfirm).mockReset();
  vi.mocked(askConfirm).mockResolvedValue(agree);

  return vi.mocked(askConfirm) as unknown as ReturnType<typeof vi.fn>;
}

function mountScope(initialDetails = 'due labels priority fields'): Element {
  document.body.innerHTML = `<div data-mine-board-scope="" data-details="${initialDetails}"></div>`;

  return document.querySelector('[data-mine-board-scope]') as Element;
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
  mountScope();
  stubTranslator();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.mocked(askConfirm).mockReset();
});

// ── isChecked / onToggle / the DOM scope ─────────────────────────────────

describe('isChecked', () => {
  it('starts checked for every key cardDetails names that cardDetailChoices also offers', () => {
    const { result } = renderHook(() => useMineCardDetails(baseOptions({ cardDetails: ['due', 'priority'] })));

    expect(result.current.isChecked('due')).toBe(true);
    expect(result.current.isChecked('priority')).toBe(true);
    expect(result.current.isChecked('labels')).toBe(false);
    expect(result.current.isChecked('fields')).toBe(false);
  });
});

describe('onToggle', () => {
  it('flips the switch and updates the scope element\'s data-details IMMEDIATELY — no round trip for the redraw itself', () => {
    answering(200);
    const scope = mountScope('due labels priority fields');
    const { result } = renderHook(() => useMineCardDetails(baseOptions()));

    act(() => result.current.onToggle('labels'));

    expect(result.current.isChecked('labels')).toBe(false);
    expect(scope.getAttribute('data-details')).toBe('due priority fields');
  });

  it('is a no-op for a key this screen does not offer', () => {
    answering(200);
    const { result } = renderHook(() => useMineCardDetails(baseOptions()));
    const before = result.current.isChecked('assignee');

    act(() => result.current.onToggle('assignee'));

    expect(result.current.isChecked('assignee')).toBe(before);
  });

  it('OTHER — a detail this screen cannot offer, already in cardDetails — is preserved verbatim and posted back untouched', async () => {
    const fetching = answering(200);
    const { result } = renderHook(() =>
      useMineCardDetails(baseOptions({ cardDetails: ['due', 'assignee'], cardDetailChoices: ['due', 'labels', 'priority', 'fields'] }))
    );

    act(() => result.current.onToggle('labels'));
    act(() => window.dispatchEvent(new Event('pagehide')));

    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];
    const details = JSON.parse(String(init.body)).details as string[];

    expect(details).toContain('assignee');
    expect(details).toContain('due');
    expect(details).toContain('labels');
  });
});

describe('isOn', () => {
  it('is true when something THIS SCREEN offers is unchecked', () => {
    const { result } = renderHook(() => useMineCardDetails(baseOptions({ cardDetails: ['due'] })));

    expect(result.current.isOn).toBe(true);
  });

  it('is false when this screen\'s whole catalogue is checked, even carrying an "other" detail it cannot offer', () => {
    const { result } = renderHook(() =>
      useMineCardDetails(baseOptions({ cardDetails: ['due', 'labels', 'priority', 'fields', 'assignee'] }))
    );

    // Compared against cardDetailChoices, never the catalogue — 'assignee'
    // is not one of this screen's own switches, so it cannot light the
    // button (`board-view.js:36-40`).
    expect(result.current.isOn).toBe(false);
  });

  it('flips live as onToggle runs', () => {
    const { result } = renderHook(() => useMineCardDetails(baseOptions()));

    expect(result.current.isOn).toBe(false);

    act(() => result.current.onToggle('due'));

    expect(result.current.isOn).toBe(true);
  });
});

// ── The debounced save ────────────────────────────────────────────────────

describe('the debounced save', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('posts once, 250ms after the LAST toggle, the whole current state — URL, headers, body', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineCardDetails(baseOptions()));

    act(() => result.current.onToggle('due'));
    act(() => vi.advanceTimersByTime(200));
    act(() => result.current.onToggle('labels')); // re-arms the debounce
    act(() => vi.advanceTimersByTime(200));

    expect(fetching).not.toHaveBeenCalled(); // 400ms since the FIRST toggle, but only 200 since the last

    act(() => vi.advanceTimersByTime(50));

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/board');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json', Accept: 'application/json' });
    expect(JSON.parse(String(init.body))).toEqual({ details: ['priority', 'fields'] });
    // ⚠️ NOT keepalive — only the pagehide/unmount FLUSH spends that budget
    // (see the pagehide/unmount describe blocks below). The debounced save
    // fires while the page is very much still here.
    expect(init.keepalive).not.toBe(true);
  });

  it('three toggles inside the window still post exactly once', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineCardDetails(baseOptions()));

    act(() => result.current.onToggle('due'));
    act(() => result.current.onToggle('labels'));
    act(() => result.current.onToggle('priority'));
    act(() => vi.advanceTimersByTime(250));

    expect(fetching).toHaveBeenCalledTimes(1);
  });
});

// ── pagehide / unmount flush ──────────────────────────────────────────────

describe('the pagehide flush', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('sends the pending save IMMEDIATELY on pagehide, without waiting for the debounce, WITH keepalive: true', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineCardDetails(baseOptions()));

    act(() => result.current.onToggle('due'));
    expect(fetching).not.toHaveBeenCalled();

    act(() => window.dispatchEvent(new Event('pagehide')));

    expect(fetching).toHaveBeenCalledTimes(1);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ details: ['labels', 'priority', 'fields'] });
    // C6 — the flush must carry `keepalive: true`, the fourth argument
    // `write.ts`'s `post()` gained 2026-09-10, or the request is an ordinary
    // one the browser is free to cancel as the document goes away
    // (`detail-picker.js:261-264`: "WITHOUT THIS THE DEBOUNCE EATS THE
    // CHOICE").
    expect(init.keepalive).toBe(true);
  });

  it('the flushed request is never sent twice — the debounce timer does not ALSO fire after pagehide has already flushed', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineCardDetails(baseOptions()));

    act(() => result.current.onToggle('due'));
    act(() => window.dispatchEvent(new Event('pagehide')));
    act(() => vi.advanceTimersByTime(1000));

    expect(fetching).toHaveBeenCalledTimes(1);
  });

  it('pagehide with nothing queued sends nothing', () => {
    const fetching = answering(200);
    renderHook(() => useMineCardDetails(baseOptions()));

    act(() => window.dispatchEvent(new Event('pagehide')));

    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('the unmount flush', () => {
  it('flushes a queued save on unmount too — an in-SPA navigation away from the board never fires pagehide, unlike every vanilla view — also WITH keepalive: true', () => {
    const fetching = answering(200);
    const { result, unmount } = renderHook(() => useMineCardDetails(baseOptions()));

    act(() => result.current.onToggle('due'));
    expect(fetching).not.toHaveBeenCalled();

    act(() => unmount());

    expect(fetching).toHaveBeenCalledTimes(1);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ details: ['labels', 'priority', 'fields'] });
    // C6 — both flushes share one `flushNow()`, so the unmount path carries
    // `keepalive: true` too, even though this path does not strictly need it
    // (see this hook's own top docblock on why that is fine).
    expect(init.keepalive).toBe(true);
  });

  it('unmount with nothing queued sends nothing', () => {
    const fetching = answering(200);
    const { unmount } = renderHook(() => useMineCardDetails(baseOptions()));

    act(() => unmount());

    expect(fetching).not.toHaveBeenCalled();
  });
});

// ── Save for everyone ─────────────────────────────────────────────────────
//
// ⚠️ `onSave()` RETURNS `void`, NOT A PROMISE — `confirmThen()` (and this
// hook's own `onSave`) never returns the promise it starts; every test below
// fires it inside `act()` and then `await vi.waitFor(...)`s the OBSERVABLE
// consequence (a `fetch` call, a flash, a sentence) rather than awaiting a
// return value that does not exist.

describe('everyone (unreachable on /mine today, built and gated for a real board)', () => {
  it('is null when canSetDefault is false, whatever `everyone` carries', () => {
    const { result } = renderHook(() =>
      useMineCardDetails(
        baseOptions({
          canSetDefault: false,
          everyone: { template: 'Everyone gets :what', sentence: 'Everyone gets nothing', none: 'nothing', names: {}, button: 'Save for everyone', spaceId: 7 },
        })
      )
    );

    expect(result.current.everyone).toBeNull();
  });

  it('is null when everyone is null, even with canSetDefault true', () => {
    const { result } = renderHook(() => useMineCardDetails(baseOptions({ canSetDefault: true, everyone: null })));

    expect(result.current.everyone).toBeNull();
  });

  it('posts CHOSEN ALONE, never wanted() — an "other" detail this screen cannot offer is never sent to /default', async () => {
    const fetching = answering(200);
    stubConfirm(true);
    const { result } = renderHook(() =>
      useMineCardDetails(
        baseOptions({
          cardDetails: ['due', 'assignee'],
          cardDetailChoices: ['due', 'labels', 'priority', 'fields'],
          canSetDefault: true,
          everyone: { template: 'Everyone gets :what', sentence: 'Everyone gets due', none: 'nothing', names: { due: 'due date' }, button: 'Save for everyone', spaceId: 7 },
        })
      )
    );

    expect(result.current.everyone).not.toBeNull();

    act(() => result.current.everyone?.onSave());

    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/board/default');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ details: ['due'], space_id: 7 }); // 'assignee' excluded
  });

  it('is captured BEFORE the confirm dialog resolves — a toggle while the dialog is open is not silently included', async () => {
    const fetching = answering(200);
    let resolveConfirm!: (value: boolean) => void;

    vi.mocked(askConfirm).mockReset();
    vi.mocked(askConfirm).mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolveConfirm = resolve;
        })
    );

    const { result } = renderHook(() =>
      useMineCardDetails(
        baseOptions({
          cardDetails: ['due'],
          canSetDefault: true,
          everyone: { template: 'Everyone gets :what', sentence: 'Everyone gets due', none: 'nothing', names: {}, button: 'Save for everyone', spaceId: 7 },
        })
      )
    );

    act(() => result.current.everyone?.onSave());

    // Flip a switch WHILE the confirm dialog is still open — must not reach the request below.
    act(() => result.current.onToggle('labels'));

    act(() => resolveConfirm(true));

    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    // 'labels' must NOT appear — it was toggled after the read, before the answer.
    expect(JSON.parse(String(init.body))).toEqual({ details: ['due'], space_id: 7 });
  });

  it('updates the LIVE sentence after a successful save, and flashes success', async () => {
    answering(200);
    stubConfirm(true);
    const said = captureFlashes();

    const { result } = renderHook(() =>
      useMineCardDetails(
        baseOptions({
          cardDetails: ['priority'],
          canSetDefault: true,
          everyone: {
            template: 'Everyone gets :what',
            sentence: 'Everyone gets nothing',
            none: 'nothing',
            names: { priority: 'priority' },
            button: 'Save for everyone',
            spaceId: 7,
          },
        })
      )
    );

    act(() => result.current.everyone?.onSave());

    await vi.waitFor(() => expect(said).toHaveLength(1));

    expect(result.current.everyone?.sentence).toBe('Everyone gets priority');
    expect(said[0]).toEqual({ message: 'Saved. Anyone who has not chosen now gets this.', status: 'success' });
  });

  it('does not save at all when the reader declines the confirm', async () => {
    const fetching = answering(200);
    const ask = stubConfirm(false);

    const { result } = renderHook(() =>
      useMineCardDetails(
        baseOptions({
          cardDetails: ['due'],
          canSetDefault: true,
          everyone: { template: 'Everyone gets :what', sentence: 'Everyone gets due', none: 'nothing', names: {}, button: 'Save for everyone', spaceId: 7 },
        })
      )
    );

    act(() => result.current.everyone?.onSave());

    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));

    expect(fetching).not.toHaveBeenCalled();
  });

  it('flashes the server\'s own error and leaves the sentence unchanged on refusal', async () => {
    answering(422, { success: false, error: 'Not allowed' });
    stubConfirm(true);
    const said = captureFlashes();

    const { result } = renderHook(() =>
      useMineCardDetails(
        baseOptions({
          cardDetails: ['due'],
          canSetDefault: true,
          everyone: { template: 'Everyone gets :what', sentence: 'Everyone gets nothing', none: 'nothing', names: {}, button: 'Save for everyone', spaceId: 7 },
        })
      )
    );

    act(() => result.current.everyone?.onSave());

    await vi.waitFor(() => expect(said).toHaveLength(1));

    expect(said[0]).toEqual({ message: 'Not allowed', status: 'danger' });
    expect(result.current.everyone?.sentence).toBe('Everyone gets nothing');
  });
});

// ── `useMineDetailsEveryone` — the extraction the calendar's toolbar-popovers
// step reuses (step 1, decision C). The block above already proves the
// board's own behaviour is unchanged now that it runs through this hook;
// these prove the hook is genuinely reusable with a DIFFERENT endpoint and a
// body shape carrying more than `details` — exactly what
// `mineCalendarDetailsPayload(mode, span, details)` sends. ───────────────────

describe('useMineDetailsEveryone (the extracted hook the calendar reuses)', () => {
  it('is null when everyone is null', () => {
    const { result } = renderHook(() =>
      useMineDetailsEveryone({ endpoint: '/preferences/calendar/default', buildBody: () => ({ details: [] }), everyone: null })
    );

    expect(result.current).toBeNull();
  });

  it('posts to the CALLER\'S OWN endpoint, with the CALLER\'S OWN body shape — mode and span survive alongside details', async () => {
    const fetching = answering(200);
    stubConfirm(true);

    const { result } = renderHook(() =>
      useMineDetailsEveryone({
        endpoint: '/preferences/calendar/default',
        buildBody: () => ({ mode: 'month', span: 7, details: ['due', 'labels'] }),
        everyone: { template: 'Everyone gets :what', sentence: 'Everyone gets nothing', none: 'nothing', names: { due: 'due date', labels: 'labels' }, button: 'Save for everyone', spaceId: 7 },
      })
    );

    act(() => result.current?.onSave());

    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/calendar/default');
    expect(JSON.parse(String(init.body))).toEqual({ mode: 'month', span: 7, details: ['due', 'labels'], space_id: 7 });
  });

  it('builds the body BEFORE the confirm dialog resolves, same "read before the question" ordering as the board\'s own', async () => {
    const fetching = answering(200);
    let resolveConfirm!: (value: boolean) => void;

    vi.mocked(askConfirm).mockReset();
    vi.mocked(askConfirm).mockImplementation(() => new Promise<boolean>((resolve) => { resolveConfirm = resolve; }));

    let live: string[] = ['due'];
    const { result } = renderHook(() =>
      useMineDetailsEveryone({
        endpoint: '/preferences/calendar/default',
        buildBody: () => ({ details: live.slice() }),
        everyone: { template: 'Everyone gets :what', sentence: 'Everyone gets due', none: 'nothing', names: {}, button: 'Save for everyone', spaceId: 7 },
      })
    );

    act(() => result.current?.onSave());
    live = ['due', 'labels']; // changes after the read; must not reach the request below

    act(() => resolveConfirm(true));

    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ details: ['due'], space_id: 7 });
  });

  it('retells the sentence from body.details on success', async () => {
    answering(200);
    stubConfirm(true);

    const { result } = renderHook(() =>
      useMineDetailsEveryone({
        endpoint: '/preferences/calendar/default',
        buildBody: () => ({ mode: 'week', span: 7, details: ['priority'] }),
        everyone: { template: 'Everyone gets :what', sentence: 'Everyone gets nothing', none: 'nothing', names: { priority: 'priority' }, button: 'Save for everyone', spaceId: 7 },
      })
    );

    act(() => result.current?.onSave());

    await vi.waitFor(() => expect(result.current?.sentence).toBe('Everyone gets priority'));
  });
});
