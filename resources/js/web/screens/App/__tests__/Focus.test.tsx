/**
 * The bits of the Focus screen the server cannot decide: that the masthead
 * draws the title and the lead chip through the app-bar portal; that every
 * write goes through `post()` from `../../write`, never `fetch` or
 * `router.post`; that the timer is settled before the write or the visit,
 * kept on Done and discarded on Not now / Show me another; that a refusal
 * flashes and releases; and that the container's two Inertia destinations —
 * "Show me another" and the lens note's clear — go through `router.visit`
 * while "Open as a page" is a full navigation.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Activity.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make the masthead assertions pass for the wrong reason.
 *
 * ⚠️ `../../../write`, `../../../seams` AND `../../../app/FocusTimer` ARE ALL
 * MOCKED, RESOLVED FROM THIS FILE'S OWN PATH — one directory deeper than
 * `Focus.tsx` itself, so the relative specifier differs but the resolved
 * module is the very one the container imports. The real `useFocusTimer` has
 * its own test file; here it is a stand-in this file drives directly, so a
 * test can assert `settle`/`start`/`stop` were called without recreating
 * `localStorage` and fake timers a second time.
 *
 * ⚠️ `RenderedProse` IS **NOT** MOCKED. The box-tick test goes through the
 * real component so the wiring between it and the container's own `onTick` is
 * what is actually proved, not a stand-in's idea of it.
 *
 * ⚠️ "THE ARRIVAL ON THE NEXT MOUNT" TESTS LEAN ON `arriving` BEING A REAL
 * MODULE-LEVEL VARIABLE IN `Focus.tsx`, NOT A MOCK. There is nothing to stub:
 * a press sets it synchronously, `first.unmount()` then `draw()` again mounts
 * a SECOND `Focus`, and its own effect is what reads and clears it — exactly
 * the sequence one Inertia visit produces on the real page (§13's own review:
 * "Inertia remounts the page per visit"). `document.querySelector` inside it
 * always finds whatever is CURRENTLY mounted, so it is immune to which of the
 * two mounts' effects happens to win the race to read `arriving` first.
 *
 * ⚠️ AND WHERE `cheer()` ANSWERS A STUB, THE ARRIVAL IS SYNCHRONOUS — no
 * `waitFor` needed, and none used. `Focus.tsx` plays it from a
 * `useLayoutEffect` and only falls back to the dynamic import when the module
 * is genuinely absent (see that file's own docblock: the snap IS `arrive()`'s
 * first keyframe, so it has to run before the paint). A test that stubs the
 * seam therefore asserts straight after `draw()`; the one test that removes
 * the stub is the only one that awaits anything.
 *
 * ⚠️ `router.flush` IS PART OF THE MOCKED ROUTER, NOT AN AFTERTHOUGHT. Every
 * swap's `onFinish` calls it — a prefetched entry that outlives its swap is
 * a completed task drawn back as open — so a mock without it fails the visit
 * callback rather than the assertion, which reads as an unrelated crash.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { readTaskPanel, closeTaskPanel } from '../../../app/task/taskPanelStore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit, prefetch, flushCache, page } = vi.hoisted(() => ({
  page: { url: '/focus' },
  visit: vi.fn(),
  prefetch: vi.fn(),
  flushCache: vi.fn(),
}));

vi.mock('@inertiajs/react', () => ({ router: { visit, prefetch, flush: flushCache }, usePage: () => page }));

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

/** A partial stand-in for `web/cheer/`'s module — only the members a given test needs. */
interface CheerStub {
  step?: (element: Element) => void;
  done?: (element: Element) => number;
  finish?: (card: Element | null, lips: ReadonlyArray<Element | null>, more: boolean) => number;
  leave?: (card: Element | null, lips: ReadonlyArray<Element | null>) => number;
  arrive?: (card: Element | null, lips: ReadonlyArray<Element | null>) => void;
  restore?: (card: Element | null, lips: ReadonlyArray<Element | null>) => void;
}

/**
 * The options every visit this screen starts now carries.
 *
 * ⚠️ THE TWO ERROR HOOKS ARE PART OF THE CALL, NOT AN EXTRA. A visit that is
 * refused or never answered leaves `finish`/`leave`'s `fill: 'forwards'`
 * holding the card at `opacity: 0` for ever, so a test that let a bare
 * `{ replace: true }` pass would be asserting the frozen page back in.
 */
const RELOAD = {
  replace: true,
  onHttpException: expect.any(Function),
  onNetworkError: expect.any(Function),
};

const SWAP = {
  onFinish: expect.any(Function),
  onHttpException: expect.any(Function),
  onNetworkError: expect.any(Function),
};

const { flash, cheer, loadCheer } = vi.hoisted(() => ({
  flash: vi.fn(),
  cheer: vi.fn<() => CheerStub | undefined>(() => undefined),
  loadCheer: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../../seams', () => ({ flash }));
vi.mock('../../../cheer/load', () => ({ cheer, loadCheer }));

const { useFocusTimer, timerControls } = vi.hoisted(() => ({
  useFocusTimer: vi.fn(),
  timerControls: { running: null as { clock: string; phase: string } | null, start: vi.fn(), stop: vi.fn(), settle: vi.fn() },
}));

vi.mock('../../../app/FocusTimer', () => ({ useFocusTimer }));

import Focus from '../Focus';
import { forgetHere, readHere } from '../../../chrome/here';
import type { FocusDeferChoice, FocusLabels, FocusStep, FocusTask } from '@piju/ui/components/app/index';

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  visit.mockClear();
  prefetch.mockClear();
  flushCache.mockClear();
  post.mockReset();
  post.mockResolvedValue({ kind: 'ok', body: { success: true } });
  flash.mockClear();
  cheer.mockClear();
  cheer.mockReturnValue(undefined);

  timerControls.running = null;
  timerControls.start = vi.fn();
  timerControls.stop = vi.fn();
  timerControls.settle = vi.fn();
  useFocusTimer.mockReset();
  useFocusTimer.mockImplementation(() => timerControls);

  forgetHere();

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, assign: vi.fn(), href: '/focus' },
  });

  // ⚠️ DRAIN THE ARRIVAL THE PREVIOUS TEST LEFT QUEUED. `arriving` is a
  // module-level variable in `Focus.tsx` on purpose — it has to survive the
  // remount an Inertia visit causes — so a test that presses Done or "Show me
  // another" and then ENDS leaves one queued for whoever mounts next. On the
  // real page the visit that press started is what spends it; here nothing
  // does, and the leak lands in a later test as an `arrive` it never asked for
  // (or, on a stub that names no `arrive`, as a TypeError inside a mount that
  // was testing something else entirely). One throwaway mount spends it.
  cheer.mockReturnValue({
    step: vi.fn(),
    done: vi.fn(() => 0),
    finish: vi.fn(() => 0),
    leave: vi.fn(() => 0),
    arrive: vi.fn(),
    restore: vi.fn(),
  });

  render(<Focus {...fixture()} />).unmount();

  cheer.mockClear();
  cheer.mockReturnValue(undefined);
  flash.mockClear();
  visit.mockClear();
  forgetHere();
});

afterEach(() => {
  vi.restoreAllMocks();
  forgetHere();
});

const LABELS: FocusLabels & { boxStale: string } = {
  done: 'Done',
  notNow: 'Not now',
  notNowHint: 'Push it to:',
  another: 'Show me another',
  openInPage: 'Open in page',
  steps: 'Steps',
  descriptionMore: 'Read the rest',
  descriptionLess: 'Show less',
  wrapped: 'Back to the top.',
  askedDone: 'That one is done. Here is another.',
  timerStop: 'Stop',
  timerFocusPhase: 'Focus',
  timerBreakPhase: 'Break',
  timerDone: 'Run finished.',
  timerBreakOver: 'Break over.',
  timerNote: 'Focus timer',
  timerLogFailed: 'That run was not written down.',
  failed: 'That could not be done.',
  boxStale: 'That list has changed since this page was drawn. Nothing was ticked.',
};

const TASK: FocusTask = {
  id: 42,
  title: 'Write the annual report',
  space: 'Marketing',
  due: { label: 'Today', late: false },
  openHref: '/t/42',
  writes: {
    complete: '/items/42/complete',
    schedule: '/items/42/schedule',
    update: '/items/42/update',
    time: '/items/42/time',
  },
};

const STEP: FocusStep = {
  id: 7,
  title: 'Pull last year’s figures',
  writes: { complete: '/items/7/complete', reopen: '/items/7/reopen' },
};

const DEFER_CHOICES: FocusDeferChoice[] = [
  { key: 'today', label: 'Today', date: '2026-09-06' },
  { key: 'tomorrow', label: 'Tomorrow', date: '2026-09-07' },
  { key: 'next_week', label: 'Next week', date: '2026-09-13' },
];

function fixture(over: Partial<React.ComponentProps<typeof Focus>> = {}): React.ComponentProps<typeof Focus> {
  return {
    title: 'Focus',
    url: '/focus',
    flash: null,
    appShell: true,
    bodyClass: 'tasks-page',
    chips: { lead: 'One thing at a time.' },
    task: TASK,
    steps: [],
    description: null,
    prose: { people: {}, wiki: null, unknown: 'Unknown' },
    descriptionCanTick: false,
    wrapped: false,
    more: true,
    askedIsDone: false,
    skipHref: '/focus?skip=42',
    deferChoices: DEFER_CHOICES,
    timer: { minutes: 25, breakMinutes: 5, logTime: true, today: '2026-09-06', startLabel: 'Start 25 min' },
    empty: null,
    lensNote: null,
    labels: LABELS,
    ...over,
  };
}

function draw(over: Partial<React.ComponentProps<typeof Focus>> = {}) {
  page.url = over.url ?? '/focus';
  return render(<Focus {...fixture(over)} url="/focus" />);
}

async function flush(): Promise<void> {
  await waitFor(() => Promise.resolve());
}

describe('the masthead', () => {
  it('draws the title and the lead chip through the app-bar portal', () => {
    draw();

    const masthead = within(document.getElementById('app-bar-page') as HTMLElement);

    expect(masthead.getByText('Focus', { selector: 'h1' })).toBeTruthy();
    expect(masthead.getByText('One thing at a time.')).toBeTruthy();
  });
});

describe('useChrome', () => {
  it('names the focus rail key', () => {
    draw();

    expect(readHere().keys).toEqual(['focus']);
    expect(readHere().url).toBe('/focus');
  });
});

describe('Done', () => {
  it('settles the timer keeping the minutes, posts complete, and reloads this same page when there is no cheer module', async () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-done'));

    expect(timerControls.settle).toHaveBeenCalledWith(true);
    expect(post).toHaveBeenCalledWith('/items/42/complete', {});

    await flush();

    expect(visit).toHaveBeenCalledWith('/focus', RELOAD);
  });

  it('calls finish with the card, the lips and more, then reloads at once when finish answers no hold', async () => {
    const finish = vi.fn(() => 0);
    cheer.mockReturnValue({ finish });

    draw({ more: true });

    fireEvent.click(screen.getByTestId('focus-done'));
    await flush();

    expect(finish).toHaveBeenCalledWith(
      screen.getByTestId('focus-card'),
      [screen.queryByTestId('focus-lip-1'), screen.queryByTestId('focus-lip-2')],
      true,
    );
    expect(visit).toHaveBeenCalledWith('/focus', RELOAD);
  });

  it('passes null lips when there is no deck under the card', async () => {
    const finish = vi.fn(() => 0);
    cheer.mockReturnValue({ finish });

    draw({ more: false });

    fireEvent.click(screen.getByTestId('focus-done'));
    await flush();

    expect(finish).toHaveBeenCalledWith(screen.getByTestId('focus-card'), [null, null], false);
  });

  it('waits the hold finish answers before reloading', async () => {
    const finish = vi.fn(() => 30);
    cheer.mockReturnValue({ finish });

    draw();

    fireEvent.click(screen.getByTestId('focus-done'));
    await flush();

    expect(visit).not.toHaveBeenCalled();

    await new Promise((resolve) => {
      setTimeout(resolve, 60);
    });

    expect(visit).toHaveBeenCalledWith('/focus', RELOAD);
  });

  it('is disabled while a write is in flight', async () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-done'));
    fireEvent.click(screen.getByTestId('focus-done'));

    await flush();

    expect(post).toHaveBeenCalledTimes(1);
  });

  it('flashes labels.failed and releases on a refusal with no sentence of its own', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });

    draw();

    fireEvent.click(screen.getByTestId('focus-done'));
    await flush();

    expect(flash).toHaveBeenCalledWith('That could not be done.', 'danger');

    // Released: a second press now reaches `post` again.
    fireEvent.click(screen.getByTestId('focus-done'));
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('flashes the server’s own sentence when it has one', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'This task has live sub-tasks.', body: {} });

    draw();
    fireEvent.click(screen.getByTestId('focus-done'));
    await flush();

    expect(flash).toHaveBeenCalledWith('This task has live sub-tasks.', 'danger');
  });
});

describe('Not now', () => {
  it('settles the timer discarding it and posts schedule with the chosen date', async () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-not-now'));
    fireEvent.click(screen.getByTestId('focus-defer-tomorrow'));

    expect(timerControls.settle).toHaveBeenCalledWith(false);
    expect(post).toHaveBeenCalledWith('/items/42/schedule', { due_date: '2026-09-07' });

    await flush();

    expect(visit).toHaveBeenCalledWith('/focus', RELOAD);
  });
});

describe('a step', () => {
  it('posts complete on the first press and reopen on the second', async () => {
    draw({ steps: [STEP] });

    fireEvent.click(screen.getByTestId('focus-step-7'));
    await flush();

    expect(post).toHaveBeenNthCalledWith(1, '/items/7/complete', {});

    fireEvent.click(screen.getByTestId('focus-step-7'));
    await flush();

    expect(post).toHaveBeenNthCalledWith(2, '/items/7/reopen', {});
  });

  it('flashes and does not toggle on a refusal', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Gone.', body: {} });

    draw({ steps: [STEP] });
    fireEvent.click(screen.getByTestId('focus-step-7'));
    await flush();

    expect(flash).toHaveBeenCalledWith('Gone.', 'danger');
  });
});

describe('Show me another', () => {
  it('settles the timer discarding it and visits at once — with no prefetch — when there is no cheer module', () => {
    // ⚠️ NO PREFETCH ON A ZERO HOLD. There is nothing for the request to
    // travel under, and a prefetch registered behind a visit that has already
    // gone out is simply the page asked for twice. See the prefetch's own
    // describe below.
    draw();

    fireEvent.click(screen.getByTestId('focus-another'));

    expect(timerControls.settle).toHaveBeenCalledWith(false);
    expect(prefetch).not.toHaveBeenCalled();
    expect(visit).toHaveBeenCalledWith('/focus?skip=42&back=42', SWAP);
  });

  it('calls leave with the card and the lips, and waits the hold before visiting', async () => {
    const leave = vi.fn(() => 30);
    cheer.mockReturnValue({ leave });

    draw({ more: true });

    fireEvent.click(screen.getByTestId('focus-another'));

    expect(leave).toHaveBeenCalledWith(screen.getByTestId('focus-card'), [
      screen.queryByTestId('focus-lip-1'),
      screen.queryByTestId('focus-lip-2'),
    ]);
    expect(visit).not.toHaveBeenCalled();

    await new Promise((resolve) => {
      setTimeout(resolve, 60);
    });

    expect(visit).toHaveBeenCalledWith('/focus?skip=42&back=42', SWAP);
  });

  it('releases leaving once the visit finishes, re-enabling the button', () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-another'));

    const [, options] = visit.mock.calls[visit.mock.calls.length - 1] as [string, { onFinish: () => void }];

    // Still leaving: a press while the earlier visit is in flight does nothing.
    visit.mockClear();
    fireEvent.click(screen.getByTestId('focus-another'));
    expect(visit).not.toHaveBeenCalled();

    // ⚠️ `act()`, NOT A BARE CALL — `onFinish` runs outside any React event
    // handler here, so `setLeaving(false)` is a React 18 update with nobody
    // flushing it; the next `fireEvent.click` would otherwise still see the
    // stale, disabled button.
    act(() => {
      options.onFinish();
    });

    fireEvent.click(screen.getByTestId('focus-another'));
    expect(visit).toHaveBeenCalledWith('/focus?skip=42&back=42', SWAP);
  });
});

describe('Open task', () => {
  it('opens the drawer without leaving Focus', () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-open'));

    expect(readTaskPanel().taskId).toBe(42);
    closeTaskPanel();
    expect(window.location.assign).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('the lens note', () => {
  it('visits the clear link', () => {
    draw({
      lensNote: { text: 'You are looking at Marketing only.', clear: { label: 'Show every workspace', href: '/focus?workspace=all' } },
    });

    fireEvent.click(screen.getByTestId('lens-note-clear'));

    expect(visit).toHaveBeenCalledWith('/focus?workspace=all');
  });

  it('is absent when there is none', () => {
    draw({ lensNote: null });

    expect(screen.queryByTestId('lens-note')).toBeNull();
  });
});

describe('the brief', () => {
  const boxes = (): HTMLInputElement[] =>
    Array.from(screen.getByTestId('focus-description-body').querySelectorAll('input[type="checkbox"]'));

  it('is drawn only when the description draws something', () => {
    draw({ description: '   ' });

    expect(screen.queryByTestId('focus-description-root')).toBeNull();
  });

  it('posts /items/42/update with the toggled description and its base', async () => {
    draw({ description: '- [ ] First\n- [ ] Second', descriptionCanTick: true });

    fireEvent.click(boxes()[1]);
    await flush();

    expect(post).toHaveBeenCalledWith('/items/42/update', {
      description: '- [ ] First\n- [x] Second',
      base: { description: '- [ ] First\n- [ ] Second' },
    });
  });

  it('chains two quick ticks: the second base is the first reply’s stored description', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true, description: '- [x] First\n- [ ] Second' } });
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true, description: '- [x] First\n- [x] Second' } });
    // Held with a trailing newline; the server stores what it sent trimmed.
    draw({ description: '- [ ] First\n- [ ] Second\n', descriptionCanTick: true });

    fireEvent.click(boxes()[0]);
    fireEvent.click(boxes()[1]);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));

    expect(post).toHaveBeenNthCalledWith(2, '/items/42/update', {
      description: '- [x] First\n- [x] Second',
      base: { description: '- [x] First\n- [ ] Second' },
    });
    expect(flash).not.toHaveBeenCalled();
  });

  it('redraws from theirs on a 409, puts the box back and says boxStale', async () => {
    post.mockResolvedValueOnce({
      kind: 'refused',
      error: 'Everything else was saved.',
      body: { success: false, conflict: true, conflicts: [{ field: 'description', theirs: '- [ ] Moved\n- [ ] First' }] },
    });
    draw({ description: '- [ ] First', descriptionCanTick: true });

    fireEvent.click(boxes()[0]);
    await waitFor(() => expect(screen.getByTestId('focus-description-body').textContent).toContain('Moved'));

    expect(flash).toHaveBeenCalledWith(LABELS.boxStale, 'danger');
    expect(boxes().map((box) => box.checked)).toEqual([false, false]);

    // The next tick's base is what the server holds now.
    fireEvent.click(boxes()[1]);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenLastCalledWith('/items/42/update', {
      description: '- [ ] Moved\n- [x] First',
      base: { description: '- [ ] Moved\n- [ ] First' },
    });
  });

  it('says boxStale and sends nothing when toggleTaskItem refuses', async () => {
    draw({ description: '- [ ] First', descriptionCanTick: true });

    const box = boxes()[0];
    // A box the parse does not have: the drawn copy and the held one disagree.
    box.insertAdjacentHTML('afterend', '<input type="checkbox">');
    fireEvent.click(boxes()[1]);
    await flush();

    expect(post).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith(LABELS.boxStale, 'danger');
    expect(boxes()[1].checked).toBe(false);
  });

  it('ticks the box pressed when an HTML block holds a list (`- - [ ] a`)', async () => {
    const source = '<div>\n- - [ ] a\n</div>\n\n- [ ] b';
    draw({ description: source, descriptionCanTick: true });

    expect(boxes()).toHaveLength(2);

    fireEvent.click(boxes()[0]);
    await flush();

    expect(post).toHaveBeenCalledWith('/items/42/update', {
      description: '<div>\n- - [x] a\n</div>\n\n- [ ] b',
      base: { description: source },
    });
  });
});

describe('the timer’s file(), from the container side', () => {
  it('never posts a time entry when logTime is off — the container’s own seatbelt', () => {
    // ⚠️ `useFocusTimer` IS MOCKED (see the file's own docblock), so the real
    // gate in `FocusTimer.ts` is not exercised here — that hook has its own
    // test file. This drives the CONTAINER's own `file` callback directly,
    // the way `useFocusTimer` would call it, to prove the belt-and-braces
    // check in `Focus.tsx` actually refuses to post on its own.
    let captured: { file: (seconds: number) => void } | undefined;

    useFocusTimer.mockImplementation((options: { file: (seconds: number) => void }) => {
      captured = options;
      return timerControls;
    });

    draw({ timer: { minutes: 25, breakMinutes: 5, logTime: false, today: '2026-09-06', startLabel: 'Start 25 min' } });

    captured?.file(90);

    expect(post).not.toHaveBeenCalledWith('/items/42/time', expect.anything());
  });
});

describe('the "Not now" panel', () => {
  it('closes on a pointerdown outside it', () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-not-now'));
    expect(screen.getByTestId('focus-defer-panel')).toBeTruthy();

    fireEvent.pointerDown(document.body);

    expect(screen.queryByTestId('focus-defer-panel')).toBeNull();
  });

  it('stays open on a pointerdown inside it', () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-not-now'));
    fireEvent.pointerDown(screen.getByTestId('focus-defer-hint'));

    expect(screen.getByTestId('focus-defer-panel')).toBeTruthy();
  });

  it('closes on Escape', () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-not-now'));
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByTestId('focus-defer-panel')).toBeNull();
  });

  it('closes the moment a write puts the page into busy', () => {
    draw();

    fireEvent.click(screen.getByTestId('focus-not-now'));
    expect(screen.getByTestId('focus-defer-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('focus-done'));

    expect(screen.queryByTestId('focus-defer-panel')).toBeNull();
  });
});

describe('the arrival on the next mount', () => {
  it('calls arrive with the card and the lips once an earlier mount set up a finish or a swap', () => {
    const arrive = vi.fn();
    cheer.mockReturnValue({ leave: vi.fn(() => 0), arrive });

    const first = draw({ more: true });

    fireEvent.click(screen.getByTestId('focus-another'));

    first.unmount();

    draw({ task: { ...TASK, id: 43 }, more: false });

    // ⚠️ NOT AWAITED, AND THAT IS THE ASSERTION. The arrival runs from a
    // `useLayoutEffect` — the snap is `arrive()`'s own first keyframe, so it
    // has to be in before the browser paints this mount — and `cheer()` is
    // already answering here, exactly as it does on every visit after the
    // first. A version that waited for the dynamic import would pass this
    // `await`-free and fail the reader.
    expect(arrive).toHaveBeenCalledWith(screen.getByTestId('focus-card'), [null, null]);
  });

  it('animates the empty state instead, when a finish leaves nothing on the plate', async () => {
    const arrive = vi.fn();
    cheer.mockReturnValue({ finish: vi.fn(() => 0), arrive });

    const first = draw({ more: false });

    await flush();

    fireEvent.click(screen.getByTestId('focus-done'));
    await flush();

    first.unmount();

    draw({
      task: null,
      steps: [],
      empty: { title: 'Nothing left today.', hint: 'Come back tomorrow.' },
    });

    expect(arrive).toHaveBeenCalledWith(screen.getByTestId('focus-empty'), []);
  });
});

describe('the prefetch, and the poison it would be if it outlived its swap', () => {
  it('warms the cache only when there is a hold to hide the request under, and always before the visit', async () => {
    // ⚠️ ORDER IS THE POINT. `router.prefetch` registers in a microtask, so a
    // prefetch fired after a synchronous `router.visit` never covers it — it
    // just asks for the page a second time.
    cheer.mockReturnValue({ leave: vi.fn(() => 30) });

    draw({ more: true });

    fireEvent.click(screen.getByTestId('focus-another'));

    expect(prefetch).toHaveBeenCalledWith(
      '/focus?skip=42&back=42',
      expect.objectContaining({ onHttpException: expect.any(Function), onNetworkError: expect.any(Function) }),
      { cacheFor: 5000 },
    );
    expect(visit).not.toHaveBeenCalled();

    await new Promise((resolve) => {
      setTimeout(resolve, 60);
    });

    expect(visit).toHaveBeenCalledTimes(1);
    expect(prefetch.mock.invocationCallOrder[0]).toBeLessThan(visit.mock.invocationCallOrder[0]);
    // ⚠️ THE SAME OBJECT, BY IDENTITY. `paramsAreEqual` ignores the ordinary
    // callbacks but not `onHttpException`/`onNetworkError`; a visit carrying
    // them against a prefetch made with `{}` is a cache miss and a second GET
    // — the browser saw exactly that before this line existed.
    expect(visit.mock.calls[0]?.[1]).toBe(prefetch.mock.calls[0]?.[1]);
  });

  it('makes exactly one request, and no prefetch at all, when the leave answers no hold', () => {
    // ⚠️ THE REDUCED-MOTION READER'S OWN PATH, and the double GET it used to
    // pay for: a prefetch registered in a microtask behind a visit that had
    // already gone out synchronously.
    cheer.mockReturnValue({ leave: vi.fn(() => 0) });

    draw();

    fireEvent.click(screen.getByTestId('focus-another'));

    expect(prefetch).not.toHaveBeenCalled();
    expect(visit).toHaveBeenCalledTimes(1);
  });

  it('flushes the entry in the visit’s own onFinish, so a later Done cannot be served the old page', () => {
    // ⚠️ THE SEVERE ONE. `paramsAreEqual` ignores `replace` and every
    // callback, so Done's `router.visit(window.location.href, { replace: true
    // })` matches a live prefetch of the same url — and `process()` skips its
    // own `router.flush` for a prefetched response, so consuming it does not
    // clear it. A task finished inside the entry's lifetime came back open.
    cheer.mockReturnValue({ leave: vi.fn(() => 0) });

    draw();

    fireEvent.click(screen.getByTestId('focus-another'));

    const [, options] = visit.mock.calls[0] as [string, { onFinish: () => void }];

    expect(flushCache).not.toHaveBeenCalled();

    act(() => {
      options.onFinish();
    });

    expect(flushCache).toHaveBeenCalledWith('/focus?skip=42&back=42', options);
  });
});

describe('a visit that never lands', () => {
  it('restores the deck and releases both flags on a network error, and says nothing', () => {
    const restore = vi.fn();

    cheer.mockReturnValue({ leave: vi.fn(() => 0), restore });

    draw({ more: true });

    const card = screen.getByTestId('focus-card');
    const lips = [screen.queryByTestId('focus-lip-1'), screen.queryByTestId('focus-lip-2')];

    fireEvent.click(screen.getByTestId('focus-another'));

    const [, options] = visit.mock.calls[0] as [string, { onNetworkError: (error: Error) => void }];

    act(() => {
      options.onNetworkError(new Error('offline'));
    });

    expect(restore).toHaveBeenCalledWith(card, lips);

    // ⚠️ NOTHING IS SAID. `labels.failed`'s "nothing has changed" is false
    // after a Done whose POST landed, and a failed swap has nothing to report
    // at all — the card is back and the button is live, which is the message.
    expect(flash).not.toHaveBeenCalled();

    // Both flags released: the next press reaches Inertia again.
    visit.mockClear();
    fireEvent.click(screen.getByTestId('focus-another'));
    expect(visit).toHaveBeenCalledTimes(1);
  });

  it('restores the deck on a 500 answering the reload after Done', async () => {
    const restore = vi.fn();

    cheer.mockReturnValue({ finish: vi.fn(() => 0), restore });

    draw();

    fireEvent.click(screen.getByTestId('focus-done'));
    await flush();

    const [, options] = visit.mock.calls[0] as [string, { onHttpException: (response: unknown) => void }];

    act(() => {
      options.onHttpException({ status: 500 });
    });

    expect(restore).toHaveBeenCalled();
    expect(flash).not.toHaveBeenCalled();

    // ⚠️ AND THE BUTTON IS LIVE AGAIN, which is the whole apology: pressing
    // Done a second time re-asks the server, and the server has its own
    // sentence for a task that is already closed.
    expect(screen.getByTestId('focus-done').getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('the two flags, which are not the same flag', () => {
  it('disables Done while a swap is leaving', () => {
    cheer.mockReturnValue({ leave: vi.fn(() => 30) });

    draw();

    fireEvent.click(screen.getByTestId('focus-another'));

    expect(screen.getByTestId('focus-done').getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByTestId('focus-done'));
    expect(post).not.toHaveBeenCalled();
  });

  it('disables "Show me another" while a finish is playing', async () => {
    cheer.mockReturnValue({ finish: vi.fn(() => 400) });

    draw();

    fireEvent.click(screen.getByTestId('focus-done'));
    await flush();

    // ⚠️ WITHOUT `leaving` ON A FINISH THIS BUTTON STAYS LIVE, and `pointer-
    // events: none` on the surface does not stop it: Return on a focused
    // `Pressable` never hit-tests.
    expect(screen.getByTestId('focus-another').getAttribute('aria-disabled')).toBe('true');

    visit.mockClear();
    fireEvent.click(screen.getByTestId('focus-another'));
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('a hold that outlives its screen', () => {
  it('is cleared on unmount, and takes the queued arrival with it', async () => {
    // ⚠️ PRESSING DONE AND THEN A RAIL LINK. The hold must not fire a visit
    // back to Focus over the page the reader actually asked for, and must not
    // leave a finish queued for whenever they next come here.
    const arrive = vi.fn();

    vi.useFakeTimers();

    try {
      cheer.mockReturnValue({ finish: vi.fn(() => 400), arrive });

      const view = draw();

      fireEvent.click(screen.getByTestId('focus-done'));

      await act(async () => {});

      expect(visit).not.toHaveBeenCalled();

      view.unmount();

      act(() => {
        vi.advanceTimersByTime(2000);
      });

      expect(visit).not.toHaveBeenCalled();

      draw();

      expect(arrive).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the arrival, and what does not get one', () => {
  it('animates the empty plate after a SWAP, not only after a finish', () => {
    // ⚠️ THE LAST TASK, SKIPPED PAST. A swap lands on the empty state as
    // readily as a finish does, and the effect asks what is on screen rather
    // than which act queued it.
    const arrive = vi.fn();

    cheer.mockReturnValue({ leave: vi.fn(() => 0), arrive });

    const first = draw({ more: true });

    fireEvent.click(screen.getByTestId('focus-another'));

    first.unmount();

    draw({ task: null, steps: [], empty: { title: 'Nothing left today.', hint: 'Come back tomorrow.' } });

    expect(arrive).toHaveBeenCalledWith(screen.getByTestId('focus-empty'), []);
  });

  it('is consumed once: a third mount with no act behind it draws nothing', () => {
    const arrive = vi.fn();

    cheer.mockReturnValue({ leave: vi.fn(() => 0), arrive });

    const first = draw();

    fireEvent.click(screen.getByTestId('focus-another'));
    first.unmount();

    const second = draw({ task: { ...TASK, id: 43 } });

    expect(arrive).toHaveBeenCalledTimes(1);

    second.unmount();
    draw({ task: { ...TASK, id: 44 } });

    expect(arrive).toHaveBeenCalledTimes(1);
  });

  it('does not throw on the mount that has no cheer module at all', async () => {
    // The hard-load path: `cheer()` is undefined, so the layout effect falls
    // to `loadCheer()` — and `arriving` is null there anyway.
    cheer.mockReturnValue({ leave: vi.fn(() => 0) });

    const first = draw();

    fireEvent.click(screen.getByTestId('focus-another'));
    first.unmount();

    cheer.mockReturnValue(undefined);

    expect(() => draw({ task: { ...TASK, id: 43 } })).not.toThrow();

    await flush();

    expect(screen.getByTestId('focus-card')).toBeTruthy();
  });
});


it('returns to the previous card without changing a deadline', () => {
  draw({ url: '/focus?skip=7,42&back=7', task: TASK });
  fireEvent.click(screen.getByTestId('focus-previous'));
  expect(visit).toHaveBeenCalledWith('/focus?skip=42&task=7', expect.any(Object));
  expect(timerControls.settle).toHaveBeenCalledWith(false);
  expect(post).not.toHaveBeenCalled();
});

it('starts the shared duration choice and disables forward navigation for one card', () => {
  draw({ more: false });
  expect(screen.getByTestId('focus-another').getAttribute('aria-disabled')).toBe('true');
  fireEvent.change(screen.getByTestId('focus-run-duration'), { target: { value: '45' } });
  fireEvent.click(screen.getByTestId('focus-timer-start'));
  expect(timerControls.start).toHaveBeenCalledWith(45);
});
