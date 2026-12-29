/**
 * `TaskPanelHost.tsx` — the overlay (portal, ESC, backdrop click, the focus
 * trap, the scroll lock, the published `window.TaskDrawer`/`TasksDrawer`
 * API) and the one `GET /items/{id}` fetch it makes. `TaskSurface` is
 * stubbed, the same shape `Task.test.tsx` keeps for `TaskDetailView`: its own
 * contract is that file's suite to prove, not this one's — what is proved
 * here is the host's own wiring, on the wire and on the DOM, not merely that
 * nothing threw.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `node:fs`, NOT `?raw` — `HabitsView.test.tsx`'s own measured note: under
// THIS runner (Vitest + jsdom) a `.css` import is stubbed to an empty string
// regardless of query, confirmed empirically elsewhere in this codebase
// (`app.css?raw`'s `.length === 0` here). The two live CSS rules the grip
// depends on (`resources/css/task-panel.css`'s `touch-action` and its
// resizing-class `transition`/`user-select`) are read off disk instead. This
// program's tsconfig types only `vite/client`, so `node:fs` has no module
// declaration — suppressed on the one line that needs it; vite-node still
// runs this file in real Node regardless.
// @ts-expect-error - no Node types in this program's tsconfig.
import { readFileSync } from 'node:fs';

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
/** Every `refresh` a surface was handed, by the task it drew — a late fork answer calls an old one (collab P8 review S2). */
const refreshes = vi.hoisted(() => new Map<number, (only: string[]) => void>());
vi.mock('../../../write', () => ({ read }));

const seams = vi.hoisted(() => ({ flash: vi.fn() }));
vi.mock('../../../seams', () => seams);

const { t } = vi.hoisted(() => ({ t: vi.fn((key: string) => key) }));
vi.mock('../../../t', () => ({ t }));

// The "open as page" menu item's own navigation — never a real Inertia
// visit under jsdom.
//
// ⚠️ `usePage` IS MOCKED BESIDE IT, NOT INERTIA — the same shape
// `Shell.test.tsx` keeps. The host reads exactly two page props (`view` and
// `calendar.mode`, `asksForPrime()`) to answer whether THIS screen is the
// single-day agenda, and `pageProps` below is what every test in this file
// hands it. It is reset to `{}` — a screen that asks for nothing — in
// `beforeEach`, so only the tests that name the agenda ever get a primed
// column.
//
// ⚠️ `url` IS ON THE MOCKED PAGE TOO, AND IT IS NOT DECORATION — it is the
// string the host's `?task=` reader parses and the ONE dependency its effect
// is keyed on, so a mock without it would make every deep-link assertion
// below a test of the `window.location.search` fallback instead. Inertia's
// own page `url` is `fullUrl()` minus the host, query string and all
// (`inertia-laravel/src/Response.php:262`); `pageUrl` below is that, and
// changing it between renders is what an Inertia VISIT looks like from
// inside this host, which never unmounts across one.
const { routerVisit, pageProps, pageUrl } = vi.hoisted(() => ({
  routerVisit: vi.fn(),
  pageProps: { value: {} as Record<string, unknown> },
  pageUrl: { value: '/spaces/1-marketing' },
}));
vi.mock('@inertiajs/react', () => ({
  router: { visit: routerVisit },
  usePage: () => ({ props: pageProps.value, url: pageUrl.value }),
}));

/** The props `/mine?view=calendar&cal=day` actually ships — `MineCalendarProps`. */
function agendaPageProps(mode = 'day'): Record<string, unknown> {
  return { view: 'calendar', calendar: { mode, anchor: '2026-09-11T00:00:00+02:00', span: 3 } };
}

// ⚠️ THE SAME STUBBING SHAPE `Task.test.tsx` KEEPS FOR `TaskDetailView` —
// this file's job is the host around the surface, not the surface itself.
vi.mock('../TaskSurface', () => ({
  __esModule: true,
  default: (props: {
    data: { task: { id: number; title: string } };
    onOpenTask: (id: number) => void;
    onLeave: () => void;
    refresh: (only: string[]) => void;
    boardsRequest?: object;
  }) => (
    refreshes.set(props.data.task.id, props.refresh),
    <div data-testid="task-surface" data-open-boards={props.boardsRequest ? "yes" : "no"}>
      <h1>{props.data.task.title}</h1>
      <button type="button" onClick={() => props.refresh(['task'])}>
        refresh
      </button>
      <button type="button" onClick={() => props.onOpenTask(99)}>
        open-other
      </button>
      <button type="button" onClick={() => props.onLeave()}>
        leave
      </button>
    </div>
  ),
}));

import { closeTaskPanel, forgetTaskPanel, openTaskPanel } from '../panel';
import { DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH, PHONE_QUERY, WIDTH_STEP } from '../place';
import { TaskPanelHost } from '../TaskPanelHost';

// ⚠️ THE VARIABLE, NOT THE INLINE EXPRESSION — `HabitsView.test.tsx`'s own
// measured note: Vite's dev/SSR transform of `import.meta.url` resolves
// correctly when it is read into a variable first; inlined directly as the
// second argument to `new URL(...)` it silently resolves against jsdom's
// default document origin instead. Assigning it here, once, is what makes
// the paths below land on the real files.
const testModuleUrl = import.meta.url;
const taskPanelCss = readFileSync(new URL('../../../../../css/task-panel.css', testModuleUrl), 'utf8') as string;
const appShellCss = readFileSync(new URL('../../../../../css/app-shell.css', testModuleUrl), 'utf8') as string;

/** Casts `window` onto the two globals this host publishes — see its own docblock. */
interface DrawerGlobalsForTest {
  TaskDrawer?: {
    open?: (id: number | string) => void;
    openBoards?: (id: number | string) => void;
    dismissIf?: (id: number | string) => boolean;
    reload?: (options?: { quiet?: boolean }) => void;
  };
  TasksDrawer?: {
    open?: (id: number | string) => void;
    close?: () => void;
    currentTask?: () => {
      id: number;
      space_id: number | null;
      title: string;
      description: string | null;
      viewer_can_edit: boolean;
    } | null;
  };
}

function drawerGlobals(): DrawerGlobalsForTest {
  return window as unknown as DrawerGlobalsForTest;
}

interface TaskFixtureOverrides {
  id?: number;
  title?: string;
  description?: string | null;
  completed_at?: string | null;
  due_date?: string | null;
  viewer_can_edit?: boolean;
  space?: { id: number; name: string; personal: boolean } | null;
}

function taskData(overrides: TaskFixtureOverrides = {}): Record<string, unknown> {
  return {
    task: {
      id: 7,
      title: 'Book the venue',
      description: 'Some plain text',
      completed_at: null,
      due_date: '2026-09-10',
      viewer_can_edit: true,
      space: { id: 3, name: 'Marketing', personal: false },
      ...overrides,
    },
    available_labels: [],
    timeline: [],
    timeline_limit: 0,
    timeline_more: false,
    schedule: {},
  };
}

// ⚠️ DEFECT 2's OWN TEST NEEDS TO TELL A RELOAD FROM A CLOSE, AND jsdom HAS NO
// REAL NAVIGATION TO OBSERVE — `window.location.reload`/`.assign` are
// replaced with spies (the same shape `SpaceSettings.test.tsx` uses for
// `.assign`) rather than left to jsdom's own "not implemented" stub.
const locationReload = vi.fn();
const locationAssign = vi.fn();

// ⚠️ FORCED TO 'side' HERE, NOT LEFT AT ITS OWN 'split' DEFAULT — every test
// below this line that does not itself care about placement was written
// (batch S2c) against the panel's ONLY shape at the time: the 480px
// right-edge overlay, which is what 'side' draws. Batch S2e-1's own default
// is 'split' (`place.ts`'s `readStoredPlace()`, matching the vanilla's own
// "commonest of the three" seed) — forcing 'side' here keeps every
// pre-existing assertion about the backdrop, `inert`, the scroll lock and
// the focus trap testing the placement it was actually written for, rather
// than silently starting to exercise `split` (which none of them expect,
// and whose own behaviour has its own describe blocks below).
beforeEach(() => {
  forgetTaskPanel();
  read.mockReset();
  seams.flash.mockReset();
  t.mockClear();
  routerVisit.mockReset();
  pageProps.value = {};
  // A board, with nothing asked for on it — see the `?task=` describe block below.
  pageUrl.value = '/spaces/1-marketing';
  document.body.innerHTML = '';
  document.body.className = '';
  document.body.style.cssText = '';
  delete drawerGlobals().TaskDrawer;
  delete drawerGlobals().TasksDrawer;

  window.localStorage.clear();
  window.localStorage.setItem('app.drawer.place', 'side');

  locationReload.mockReset();
  locationAssign.mockReset();
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    // A path that is never `/t/…`, so the place menu renders by default —
    // the one test file below that cares about `/t/{task}` overrides this
    // itself.
    value: { ...window.location, reload: locationReload, assign: locationAssign, pathname: '/spaces/1-marketing' },
  });
});

afterEach(() => {
  forgetTaskPanel();
  window.localStorage.clear();
  document.body.className = '';
  document.body.style.cssText = '';
  vi.unstubAllGlobals();
});

/**
 * `window.matchMedia` is not implemented at all in this project's jsdom
 * (`typeof window.matchMedia === 'undefined'`, confirmed directly rather
 * than assumed) — `place.ts`'s own `isWideNow()` therefore answers `true`
 * (wide) in every test that does not call this helper, exactly like its own
 * "assume docking is possible" fallback for a real browser missing the API.
 * Tests that need a NARROW window, or that need to flip live, stub it
 * through here instead.
 */
/**
 * ⚠️ ANSWERED PER QUERY, NOT ONE `mql` FOR ALL OF THEM. The host asks
 * `matchMedia` twice now — `WIDE_QUERY` for whether `split` fits, and
 * `PHONE_QUERY` for whether there is any choice to offer at all — and a mock
 * that answered `matches: true` to both would put every `stubWideQuery(true)`
 * test on a phone, where the panel is forced full-bleed and the menu is not
 * drawn. The query string decides which one is being asked.
 */
function stubWideQuery(initial: boolean, phone = false): { setWide: (next: boolean) => void } {
  let current = initial;
  let onChange: ((event: { matches: boolean }) => void) | null = null;

  const mql = {
    get matches(): boolean {
      return current;
    },
    addEventListener: (_type: string, handler: (event: { matches: boolean }) => void): void => {
      onChange = handler;
    },
    removeEventListener: (): void => {
      onChange = null;
    },
  };

  const phoneMql = {
    matches: phone,
    addEventListener: (): void => {},
    removeEventListener: (): void => {},
  };

  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => (query === PHONE_QUERY ? phoneMql : mql))
  );

  return {
    setWide(next: boolean): void {
      current = next;
      onChange?.({ matches: next });
    },
  };
}

describe('while closed', () => {
  it('renders nothing', () => {
    render(<TaskPanelHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('opening', () => {
  it('fetches the exact URL for the opened id', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });

    await waitFor(() => expect(read).toHaveBeenCalledWith('/items/7?prose=1'));
  });

  it('draws a quiet loading state before the fetch lands, then the real surface once it does', async () => {
    let resolveRead!: (value: unknown) => void;
    read.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        })
    );

    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });

    // The box is up immediately — not nothing while the fetch is in flight.
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByTestId('task-surface')).toBeNull();

    await act(async () => {
      resolveRead({ kind: 'ok', body: taskData() });
      await Promise.resolve();
    });

    expect(await screen.findByTestId('task-surface')).toBeTruthy();
  });

  it('the fetched payload reaches TaskSurface', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ title: 'Chase the printer' }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });

    expect(await screen.findByText('Chase the printer')).toBeTruthy();
  });

  it('opening the same id again re-fetches, even though the id itself did not change', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));

    act(() => {
      openTaskPanel(7);
    });
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));

    expect(read).toHaveBeenNthCalledWith(1, '/items/7?prose=1');
    expect(read).toHaveBeenNthCalledWith(2, '/items/7?prose=1');
  });
});

describe('the portal root', () => {
  it('carries data-task-panel and data-panel-task', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    const root = document.querySelector('[data-task-panel]');

    expect(root).toBeTruthy();
    expect(root?.getAttribute('data-panel-task')).toBe('7');
  });
});

describe('closing', () => {
  it('Escape closes the panel', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a backdrop click closes the panel; a click inside the box never does', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    const box = screen.getByRole('dialog');

    fireEvent.mouseDown(box);
    expect(screen.queryByRole('dialog')).toBeTruthy();

    fireEvent.mouseDown(box.parentElement as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a failed read closes the panel rather than leaving an empty box', async () => {
    read.mockResolvedValue({ kind: 'refused', error: 'Not found', body: {} });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(seams.flash).toHaveBeenCalledWith('Not found', 'danger');
  });

  // The comment being typed lives in that box: one dropped refresh must not throw it away.
  it.each([
    ['the network', { kind: 'refused', error: null, body: {}, unreachable: true }, true],
    ['the server', { kind: 'refused', error: 'Server Error', body: {}, status: 500 }, true],
    ['a task that is gone', { kind: 'refused', error: 'Not found', body: {}, status: 404 }, false],
  ])('a refresh refused by %s: the open task stays = %#', async (_what, refusal, stays) => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });
    render(<TaskPanelHost />);
    act(() => { openTaskPanel(7); });
    await screen.findByText('Book the venue');

    read.mockResolvedValue(refusal);
    await act(async () => { drawerGlobals().TaskDrawer?.reload?.({ quiet: true }); });

    await waitFor(() => expect(seams.flash).toHaveBeenCalled());
    expect(screen.queryByRole('dialog') !== null).toBe(stays);
    expect(screen.queryByText('Book the venue') !== null).toBe(stays);
  });
});

describe('the published drawer API', () => {
  it('window.TaskDrawer.{open,dismissIf,reload} and window.TasksDrawer.{open,close,currentTask} exist after mount, and are gone after unmount', () => {
    const { unmount } = render(<TaskPanelHost />);

    expect(typeof drawerGlobals().TaskDrawer?.open).toBe('function');
    expect(typeof drawerGlobals().TaskDrawer?.dismissIf).toBe('function');
    expect(typeof drawerGlobals().TaskDrawer?.reload).toBe('function');
    expect(typeof drawerGlobals().TasksDrawer?.open).toBe('function');
    expect(typeof drawerGlobals().TasksDrawer?.close).toBe('function');
    expect(typeof drawerGlobals().TasksDrawer?.currentTask).toBe('function');

    unmount();

    expect(drawerGlobals().TaskDrawer?.open).toBeUndefined();
    expect(drawerGlobals().TaskDrawer?.dismissIf).toBeUndefined();
    expect(drawerGlobals().TaskDrawer?.reload).toBeUndefined();
    expect(drawerGlobals().TasksDrawer?.open).toBeUndefined();
    expect(drawerGlobals().TasksDrawer?.close).toBeUndefined();
    expect(drawerGlobals().TasksDrawer?.currentTask).toBeUndefined();
  });

  it('window.TaskDrawer.open and window.TasksDrawer.open both open the panel on the given id', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ title: 'Opened via TaskDrawer' }) });
    render(<TaskPanelHost />);

    act(() => {
      drawerGlobals().TaskDrawer?.open?.(7);
    });

    expect(await screen.findByText('Opened via TaskDrawer')).toBeTruthy();

    act(() => {
      drawerGlobals().TasksDrawer?.close?.();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('currentTask() returns null when shut and the five-field copy when open; mutating the copy does not touch the panel\'s own state', async () => {
    read.mockResolvedValue({
      kind: 'ok',
      body: taskData({
        id: 7,
        title: 'Book the venue',
        description: 'Some plain text',
        viewer_can_edit: true,
        space: { id: 3, name: 'Marketing', personal: false },
      }),
    });

    render(<TaskPanelHost />);

    expect(drawerGlobals().TasksDrawer?.currentTask?.()).toBeNull();

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    const copy = drawerGlobals().TasksDrawer?.currentTask?.();

    expect(copy).toEqual({
      id: 7,
      space_id: 3,
      title: 'Book the venue',
      description: 'Some plain text',
      viewer_can_edit: true,
    });

    if (copy) copy.title = 'MUTATED';

    expect(drawerGlobals().TasksDrawer?.currentTask?.()?.title).toBe('Book the venue');
  });

  it('currentTask() reads space_id as null for a task with no space, rather than throwing', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ space: null }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    expect(drawerGlobals().TasksDrawer?.currentTask?.()?.space_id).toBeNull();
  });
});

/**
 * `window.TaskDrawer.dismissIf` / `.reload` — the two halves of the seam
 * `web/menu/row.ts` has been asking for behind its own
 * `window.TaskDrawer && window.TaskDrawer.X` guard and getting no answer to.
 *
 * ⚠️ THE SHUT-PANEL CASE IS THE POINT OF THIS BLOCK, NOT AN EDGE. `loaded`
 * outlives a close on purpose (`currentTask()` reads it), so a `dismissIf`
 * that asked "which task did I last draw" instead of "am I open" would answer
 * `true` about a panel that is not on screen — the bug the vanilla drawer's
 * own docblock records twice, once for `dismissIf` and once for
 * `openBoards`. The first test below is written so that it can only pass if
 * the gate is the store: it asserts `currentTask()` still names task 7
 * immediately before asking.
 */
describe('dismissIf() and reload()', () => {
  it('returns false and closes nothing when the panel is SHUT, even about the task it last drew', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7 }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    act(() => {
      closeTaskPanel();
    });

    // The trap, stated: the panel is gone and `loaded` still names 7.
    expect(screen.queryByTestId('task-surface')).toBeNull();
    expect(drawerGlobals().TasksDrawer?.currentTask?.()?.id).toBe(7);

    let answered: boolean | undefined;

    act(() => {
      answered = drawerGlobals().TaskDrawer?.dismissIf?.(7);
    });

    expect(answered).toBe(false);
    expect(screen.queryByTestId('task-surface')).toBeNull();
  });

  it('closes the panel and answers true when it is showing that very task', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7 }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    let answered: boolean | undefined;

    act(() => {
      answered = drawerGlobals().TaskDrawer?.dismissIf?.(7);
    });

    expect(answered).toBe(true);
    expect(screen.queryByTestId('task-surface')).toBeNull();
    expect(document.querySelector('[data-task-panel]')).toBeNull();
  });

  it('leaves a panel showing a DIFFERENT task exactly where it was', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    let answered: boolean | undefined;

    act(() => {
      answered = drawerGlobals().TaskDrawer?.dismissIf?.(8);
    });

    expect(answered).toBe(false);
    expect(screen.getByText('Book the venue')).toBeTruthy();
    expect(document.querySelector('[data-panel-task]')?.getAttribute('data-panel-task')).toBe('7');
  });

  // ⚠️ THE MENU'S `id` IS WHATEVER `data-task-id` SAID, WHICH IS A STRING —
  // `web/menu/row.ts`'s `stateOf()` reads the attribute and hands it on unparsed,
  // while the store holds whatever the opener passed. Compared as strings at
  // both ends, the way the vanilla's own `String(current.id) !== String(taskId)`
  // does, so neither end has to know what the other used.
  it.each([
    { opened: 7 as number | string, asked: '7' as number | string },
    { opened: '7' as number | string, asked: 7 as number | string },
  ])('matches $opened against $asked as strings', async ({ opened, asked }) => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7 }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(opened);
    });
    await screen.findByTestId('task-surface');

    let answered: boolean | undefined;

    act(() => {
      answered = drawerGlobals().TaskDrawer?.dismissIf?.(asked);
    });

    expect(answered).toBe(true);
    expect(screen.queryByTestId('task-surface')).toBeNull();
  });

  it('reload({quiet: true}) re-asks the same task and leaves the panel on it', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByText('Book the venue');
    expect(read).toHaveBeenCalledTimes(1);

    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the other venue' }) });

    await act(async () => {
      drawerGlobals().TaskDrawer?.reload?.({ quiet: true });
      await Promise.resolve();
    });

    expect(await screen.findByText('Book the other venue')).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith('/items/7?prose=1');
    expect(document.querySelector('[data-panel-task]')?.getAttribute('data-panel-task')).toBe('7');
  });

  // ⚠️ THE `quiet` HALF, ASSERTED ON THE ONE THING THAT COULD CONTRADICT IT.
  // `SWAPPING_CLASS` is what dims the box and draws the sweep line, and it is
  // the port's single class for the vanilla's `SWAP_CLASS`/`DIM_CLASS` pair —
  // so "this re-ask never blanks, dims or unmounts anything" is exactly "that
  // class is never on the box while the second answer is in flight."
  it('never dims or swaps the box for a re-ask, which is why quiet: false has nothing left to mean', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByText('Book the venue');

    let pending: ((answer: unknown) => void) | null = null;

    read.mockImplementation(
      () =>
        new Promise((resolve) => {
          pending = resolve;
        })
    );

    act(() => {
      drawerGlobals().TaskDrawer?.reload?.();
    });

    expect(document.querySelector('.piju-task-panel-box')?.className).not.toContain('--swapping');
    expect(screen.getByText('Book the venue')).toBeTruthy();

    await act(async () => {
      pending?.({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });
      await Promise.resolve();
    });
  });

  it('reload() on a shut panel asks the server for nothing', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7 }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    act(() => {
      closeTaskPanel();
    });

    read.mockClear();

    act(() => {
      drawerGlobals().TaskDrawer?.reload?.({ quiet: true });
    });

    expect(read).not.toHaveBeenCalled();
  });
});

describe('syncing the list behind the panel', () => {
  it('a landed refresh dispatches tasks:task-updated with the changed detail', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, completed_at: null, due_date: '2026-09-10' }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    const handler = vi.fn();
    document.addEventListener('tasks:task-updated', handler);

    read.mockResolvedValue({
      kind: 'ok',
      body: taskData({ id: 7, completed_at: '2026-09-08T10:00:00Z', due_date: '2026-09-11' }),
    });

    await act(async () => {
      fireEvent.click(screen.getByText('refresh'));
      await Promise.resolve();
    });

    expect(handler).toHaveBeenCalledTimes(1);

    const event = handler.mock.calls[0][0] as CustomEvent<{ id: number; done: boolean; dueDate: string }>;

    expect(event.detail).toEqual({ id: 7, done: true, dueDate: '2026-09-11' });

    document.removeEventListener('tasks:task-updated', handler);
  });

  it('refresh() ignores the Inertia partial-reload key list and re-fetches the whole task anyway', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    read.mockClear();

    await act(async () => {
      fireEvent.click(screen.getByText('refresh'));
      await Promise.resolve();
    });

    expect(read).toHaveBeenCalledWith('/items/7?prose=1');
  });
});

describe('a stale surface\'s refresh (collab P8 review S2)', () => {
  it('the old task\'s late re-ask, after the panel moved on, fetches nothing and leaves the new task drawn', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });
    render(<TaskPanelHost />);
    act(() => {
      openTaskPanel(7);
    });
    await screen.findByText('Book the venue');

    const stale = refreshes.get(7)!;

    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 8, title: 'Print the menus' }) });
    act(() => {
      openTaskPanel(8);
    });
    await screen.findByText('Print the menus');
    read.mockClear();

    // Task 7's fork answer lands: its surface is gone, its `refresh` closes over 7.
    await act(async () => {
      stale(['task']);
      await Promise.resolve();
    });

    expect(read).not.toHaveBeenCalled();
    expect(screen.getByText('Print the menus')).toBeTruthy();
  });
});

// ── The two behaviours the stub's own buttons prove nothing about today ─────
// (the review's own finding: `open-other` and `leave` are clicked by nothing
// below this line otherwise, so deleting either handler in `TaskPanelHost.tsx`
// leaves this whole file green).

describe('open-other swaps the panel to a different task', () => {
  it('fetches the new id and shows its data, in place, without touching window.location', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 99, title: 'Chase the printer' }) });

    await act(async () => {
      fireEvent.click(screen.getByText('open-other'));
      await Promise.resolve();
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: emptying `onOpenTask`'s body in
    // `TaskPanelHost.tsx` (`const onOpenTask = (id: number): void => {};`) —
    // `read` is never asked for `/items/99` and the title below never changes,
    // so both assertions fail.
    expect(read).toHaveBeenCalledWith('/items/99?prose=1');
    expect(await screen.findByText('Chase the printer')).toBeTruthy();

    // "Without ever leaving the board it was opened over" — this file's own
    // docblock. A swap is not a navigation.
    expect(locationAssign).not.toHaveBeenCalled();
    expect(locationReload).not.toHaveBeenCalled();

    // The portal's own data attribute — read by `web/cursor/row.ts`'s `overlaid()`
    // — must track the NEW id, not the one the panel opened on.
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-panel-task')).toBe('99');
  });
});

/**
 * `task-drawer.js:1200-1224` — *"a panel that is already showing a task does
 * not blank at all… Nothing collapses, the open animation does not replay,
 * and there is no spinner to flash for the forty milliseconds this normally
 * takes."* Reported by a reader walking Home with the arrow keys with the
 * panel set to the centred modal, which is the one placement sized by its
 * content: it collapsed to the loading notice and sprang back, once per
 * keystroke.
 */
describe('a swap holds the panel still instead of blanking it', () => {
  it('keeps the task on screen — and marks the box — until the next one lands', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    let land: (answer: unknown) => void = () => {};

    read.mockImplementation(
      () =>
        new Promise((resolve) => {
          land = resolve;
        })
    );

    act(() => {
      openTaskPanel(99);
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: putting `loaded.taskId === taskId ?
    // loaded.data : null` back in `shownData` — the surface unmounts, the
    // loading notice takes its place, and all three of these fail.
    expect(screen.getByText('Book the venue')).toBeTruthy();
    expect(document.querySelector('.piju-task-panel-loading')).toBeNull();
    expect(document.querySelector('.piju-task-panel-box--swapping')).not.toBeNull();

    await act(async () => {
      land({ kind: 'ok', body: taskData({ id: 99, title: 'Chase the printer' }) });
      await Promise.resolve();
    });

    expect(await screen.findByText('Chase the printer')).toBeTruthy();
    expect(document.querySelector('.piju-task-panel-box--swapping')).toBeNull();
  });

  it('the FIRST open still draws the loading notice — there is nothing on screen to hold still', () => {
    read.mockImplementation(() => new Promise(() => {}));
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });

    expect(document.querySelector('.piju-task-panel-loading')).not.toBeNull();
    expect(document.querySelector('.piju-task-panel-box--swapping')).toBeNull();
  });
});

describe('leave closes the panel and reloads (DEFECT 2 — the Undo offer)', () => {
  it('leave() closes the box and reloads the document', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    fireEvent.click(screen.getByText('leave'));

    expect(screen.queryByRole('dialog')).toBeNull();

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping `window.location.reload()`
    // from `onLeave` in `TaskPanelHost.tsx` back to a bare `closeTaskPanel()`
    // — `web/taskUndo.ts`'s `remember()` only ever pops its toast "for the next
    // document load", and nothing else in this file asks for one.
    expect(locationReload).toHaveBeenCalledTimes(1);
  });
});

// ── DEFECT 1 — the panel must never inert an overlay that legitimately ──────
// draws above it (the confirm dialog, the prompt dialog, quick add, …).

describe('marking the rest of the document inert (DEFECT 1)', () => {
  it('inerts an ordinary sibling but never one carrying uk-modal, and lifts the ordinary one again on close', async () => {
    const page = document.createElement('div');
    document.body.appendChild(page);

    // Stands in for the question this panel raises — a direct `<body>` child
    // carrying this exact attribute. (The confirm, prompt, block-repeat,
    // event-detail and quick-search windows have all crossed to React; each
    // wears either `[data-piju-confirm]` or `overlayInert.ts`'s own
    // `OVERLAY_ATTR`, which `isOverlayExempt()` treats the same way.)
    // ⚠️ `[data-piju-confirm]`, NOT `uk-modal`, SINCE ROUND 5 (2026-09-18).
    // The defect is unchanged and so is its subject — a question raised from a
    // control on THIS panel is a `<body>` child too — but `isOverlayExempt()`
    // stopped keying on the bare `uk-modal` attribute once its last subject,
    // `#tasks-merge-modal`, went with the vanilla task drawer's Blade partial.
    // `confirmThen()` has raised `ConfirmDialogHost.tsx`'s own portalled node
    // since round 4a, so this is the mark the real dialog wears.
    const dialog = document.createElement('div');
    dialog.setAttribute('data-piju-confirm', '');
    document.body.appendChild(dialog);

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    expect(page.hasAttribute('inert')).toBe(true);
    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the
    // `child.hasAttribute('data-piju-confirm')` clause from `isOverlayExempt()`
    // — the confirm dialog would be exactly as unfocusable as the page behind
    // it, which is the whole of defect 1.
    expect(dialog.hasAttribute('inert')).toBe(false);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(page.hasAttribute('inert')).toBe(false);

    document.body.removeChild(page);
    document.body.removeChild(dialog);
  });
});

describe('the body scroll lock', () => {
  it('locks scroll on open and restores the previous value on close', async () => {
    document.body.style.overflow = 'auto';

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.keyDown(document, { key: 'Escape' });

    // ⚠️ THE EDIT THAT MAKES THIS RED: deleting
    // `document.body.style.overflow = previousOverflow;` from the scroll-lock
    // effect's cleanup — the lock would outlive the panel on every page in
    // the product.
    expect(document.body.style.overflow).toBe('auto');
  });
});

// ── DEFECT 5 — focus must return to the opener AFTER inert is lifted, not ───
// before. jsdom (this repo's `jsdom@30`) does not itself enforce `inert`'s
// focus-blocking behaviour — `focusing.js`'s `isFocusableAreaElement` never
// consults the attribute — so a test that only checked
// `document.activeElement === opener` after closing would pass on the BROKEN
// code too, and would be exactly the kind of test that cannot fail. This one
// instead spies on the opener's own `focus()` and records whether its subtree
// was still `inert` at the moment it was called — the actual ordering bug.
describe('restoring focus to the opener (DEFECT 5)', () => {
  it('focuses the opener only after its subtree is no longer inert', async () => {
    const page = document.createElement('div');
    const opener = document.createElement('button');
    opener.textContent = 'Row 7';
    page.appendChild(opener);
    document.body.appendChild(page);

    opener.focus();
    expect(document.activeElement).toBe(opener);

    let inertWhenFocused: boolean | null = null;
    const realFocus = opener.focus.bind(opener);
    opener.focus = (): void => {
      inertWhenFocused = page.hasAttribute('inert');
      realFocus();
    };

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    expect(page.hasAttribute('inert')).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });

    // ⚠️ THE EDIT THAT MAKES THIS RED: moving the `openerRef.current.focus()`
    // call back into the scroll-lock effect's cleanup (the first one to run,
    // exactly where it lived before this fix) — `page` (the opener's whole
    // subtree) is still `inert` at that point, so this records `true`.
    expect(inertWhenFocused).toBe(false);

    document.body.removeChild(page);
  });
});

// ── DEFECT 6 — a fetch that lands after the panel has moved on must not ─────
// still write or announce.

describe('a request that lands after the panel has moved on (DEFECT 6)', () => {
  it('a success answer landing after the panel closed never dispatches tasks:task-updated', async () => {
    let resolveRead!: (value: unknown) => void;
    read.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        })
    );

    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    expect(screen.getByRole('dialog')).toBeTruthy();

    const handler = vi.fn();
    document.addEventListener('tasks:task-updated', handler);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => {
      resolveRead({ kind: 'ok', body: taskData() });
      await Promise.resolve();
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: deleting the
    // `return () => { requestSeq.current += 1; };` cleanup from the
    // load-triggering effect — the stale answer would still pass
    // `requestId === requestSeq.current` and dispatch for a panel nobody is
    // looking at (`Search.tsx:229`'s own unwanted re-ask).
    expect(handler).not.toHaveBeenCalled();

    document.removeEventListener('tasks:task-updated', handler);
  });

  it('a refusal landing after the panel closed never reaches flash()', async () => {
    let resolveRead!: (value: unknown) => void;
    read.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        })
    );

    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });

    fireEvent.keyDown(document, { key: 'Escape' });

    await act(async () => {
      resolveRead({ kind: 'refused', error: 'Not found', body: {} });
      await Promise.resolve();
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: the same deletion as above — the
    // refusal would still reach `flash()` for a panel the reader already
    // dismissed, exactly the reproduction defect 6 describes.
    expect(seams.flash).not.toHaveBeenCalled();
  });

  it('opening a second task supersedes the first — its stale answer is dropped the same way', async () => {
    let resolveFirst!: (value: unknown) => void;
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    );

    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });

    read.mockResolvedValueOnce({ kind: 'ok', body: taskData({ id: 99, title: 'Second task' }) });

    act(() => {
      openTaskPanel(99);
    });
    await screen.findByText('Second task');

    const handler = vi.fn();
    document.addEventListener('tasks:task-updated', handler);

    await act(async () => {
      resolveFirst({ kind: 'ok', body: taskData({ id: 7, title: 'First task (stale)' }) });
      await Promise.resolve();
    });

    // ⚠️ THIS ONE GUARDS `load()`'s OWN PRE-EXISTING COUNTER, NOT THE
    // CLEANUP ADDED FOR DEFECT 6 — a new open already bumps `requestSeq`
    // itself (`const requestId = ++requestSeq.current;`), independently of
    // whether the panel later closes. THE EDIT THAT MAKES THIS RED: dropping
    // the `++` (`const requestId = requestSeq.current;`) — both requests
    // would then carry the same id, and task 7's late, stale answer would
    // pass the guard and stomp the task 99 the reader is actually looking at.
    expect(screen.queryByText('First task (stale)')).toBeNull();
    expect(handler).not.toHaveBeenCalled();
    expect(await screen.findByText('Second task')).toBeTruthy();

    document.removeEventListener('tasks:task-updated', handler);
  });
});

// ═════════════════════════════════════════════════════════════════════════
// Batch S2e-1 — full placement parity: split, side, centre, the reader's
// stored choice, and the drag-to-resize grip. Every test below states the
// single source edit that would make it red, per this batch's own brief.
// ═════════════════════════════════════════════════════════════════════════

describe('placement — the stored preference', () => {
  it('honours a stored centre preference on open', async () => {
    window.localStorage.setItem('app.drawer.place', 'centre');
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: place.ts's readStoredPlace()
    // ignoring the stored value (e.g. always returning 'split').
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('centre');
  });

  it('falls back to split for an absent stored value', async () => {
    window.localStorage.clear();
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: readStoredPlace() returning anything
    // other than 'split' (or throwing) when localStorage holds nothing under
    // app.drawer.place.
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('split');
  });

  it('falls back to split for a garbage stored value', async () => {
    window.localStorage.setItem('app.drawer.place', 'upside-down');
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping place.ts's `isPlace()` guard,
    // so the garbage string is drawn straight through as though it were a
    // real placement — `data-task-panel="upside-down"`, matched by neither
    // this file's own CSS nor S2e-2's `web/cursor/row.ts` contract.
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('split');
  });

  it('a throwing localStorage does not break the panel', async () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    read.mockResolvedValue({ kind: 'ok', body: taskData() });

    expect(() => render(<TaskPanelHost />)).not.toThrow();

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: removing place.ts's try/catch around
    // `localStorage.getItem` — the throw would escape straight out of this
    // component's very first render (its `useState(readStoredPlace)`
    // initializer), and the whole panel would fail to mount.
    expect(document.querySelector('[data-task-panel]')).toBeTruthy();

    spy.mockRestore();
  });
});

describe('placement — the WIDE fallback', () => {
  it('below WIDE, a stored split renders as an overlay, and the stored preference itself stays split', async () => {
    stubWideQuery(false);
    window.localStorage.setItem('app.drawer.place', 'split');
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: place.ts's effectivePlace() failing to
    // fold a narrow-window 'split' down to 'side' — the panel would try to
    // dock with nowhere to put it.
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('side');

    // ⚠️ THE EDIT THAT MAKES THIS RED: the component writing the FOLDED
    // value back to storage instead of leaving the reader's own preference
    // alone — a laptop docked to a monitor must get its split back, not the
    // 'side' its narrow window chose for it while it was small.
    expect(window.localStorage.getItem('app.drawer.place')).toBe('split');
  });

  it('crossing WIDE live re-settles the panel, both ways, without a reload', async () => {
    const wideQuery = stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('split');

    act(() => {
      wideQuery.setWide(false);
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the `mql.addEventListener
    // ('change', …)` watcher in TaskPanelHost.tsx — the panel would stay
    // docked, invisible behind app-shell.css's own `@media (min-width:
    // 1100px)` gate, exactly the "task the reader can neither see nor shut"
    // bug `task-place.js`'s own `reconcile()` docblock describes.
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('side');

    act(() => {
      wideQuery.setWide(true);
    });

    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('split');
  });
});

describe('placement — split and the body class', () => {
  it('sets tasks-split-open on body while docked and removes it on close', async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the
    // `document.body.classList.add(SPLIT_BODY_CLASS)` line — app-shell.css's
    // `body.app.tasks-split-open .tasks-pane` rule never fires, and the pane
    // never narrows to make room for the docked panel.
    expect(document.body.classList.contains('tasks-split-open')).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping that same effect's own
    // cleanup — the pane would stay narrowed forever after the panel closes.
    expect(document.body.classList.contains('tasks-split-open')).toBe(false);
  });
});

// ── The three regressions this batch exists to catch — split is NOT an ─────
// overlay, and each of these was a real defect in the brief that shipped it.

describe('placement — split is not an overlay', () => {
  it('does not mark the rest of the document inert in split', async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');

    const page = document.createElement('div');
    document.body.appendChild(page);

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the `!isOverlay` guard from
    // the inert-marking effect (or gating it on `isOpen` alone) — the list
    // beside a DOCKED panel would become unclickable and unreachable by Tab,
    // exactly the regression `task-place.js`'s own central paragraph warns
    // against: "fatal for one laid BESIDE it".
    expect(page.hasAttribute('inert')).toBe(false);

    document.body.removeChild(page);
  });

  it('does not lock body scroll in split', async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    document.body.style.overflow = 'auto';

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the `!isOverlay` guard from
    // the scroll-lock effect — every list behind a docked panel would stop
    // scrolling, on every screen split is now the default placement for.
    expect(document.body.style.overflow).toBe('auto');

    document.body.style.overflow = '';
  });

  it("a click on the docked panel's own root never closes it (no backdrop click-to-close in split)", async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    const root = document.querySelector('[data-task-panel="split"]') as HTMLElement;

    expect(root).toBeTruthy();

    // ⚠️ THE EDIT THAT MAKES THIS RED: attaching the overlay's
    // `onMouseDown` backdrop-click-to-close handler to the split root too,
    // instead of only `isOverlay ? … : undefined` — a stray click on the
    // docked panel's own padding, nowhere near any control, would silently
    // shut a panel the reader never asked to close.
    fireEvent.mouseDown(root);
    expect(document.querySelector('[data-task-panel]')).toBeTruthy();
    expect(screen.queryByTestId('task-surface')).toBeTruthy();
  });
});

describe('placement — centre is also an overlay (side is the pre-existing suite\'s own default, above)', () => {
  it('marks the rest of the document inert, locks body scroll, and closes on a backdrop click, in centre', async () => {
    window.localStorage.setItem('app.drawer.place', 'centre');
    document.body.style.overflow = 'auto';

    const page = document.createElement('div');
    document.body.appendChild(page);

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: gating any of these three behaviours
    // on `effective === 'side'` specifically instead of the broader
    // `isOverlay` (`effective !== 'split'`) — centre would silently lose
    // whichever one is checked here.
    expect(page.hasAttribute('inert')).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');

    const box = screen.getByRole('dialog');

    fireEvent.mouseDown(box.parentElement as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();

    document.body.removeChild(page);
  });
});

describe('placement — the grip clamps width', () => {
  function stubRoom(px: number): void {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: px });
  }

  afterEach(() => {
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });

  it('clamps at MIN_WIDTH when the reader asks for something narrower', async () => {
    stubWideQuery(true);
    stubRoom(2000); // Plenty of room — the ceiling is MAX_WIDTH (900), not the floor.
    window.localStorage.setItem('app.drawer.place', 'split');
    window.localStorage.setItem('app.drawer.split-width', '100');

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping place.ts's `clampWidth()`'s
    // own `Math.max(MIN_WIDTH, …)` term.
    expect(screen.getByRole('separator').getAttribute('aria-valuenow')).toBe('360');
  });

  it('clamps at MAX_WIDTH on a very roomy window', async () => {
    stubWideQuery(true);
    stubRoom(3000);
    window.localStorage.setItem('app.drawer.place', 'split');
    window.localStorage.setItem('app.drawer.split-width', '5000');

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping `widthCeiling()`'s own
    // `Math.min(MAX_WIDTH, …)` term (or `clampWidth()`'s `Math.min(width,
    // ceiling)`).
    expect(screen.getByRole('separator').getAttribute('aria-valuenow')).toBe('900');
  });

  it('the ceiling itself never lets the pane drop below MIN_PANE', async () => {
    stubWideQuery(true);
    stubRoom(700); // 700 - MIN_PANE(320) = 380, below the reader's stored 480.
    window.localStorage.setItem('app.drawer.place', 'split');
    window.localStorage.setItem('app.drawer.split-width', '480');

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the `- MIN_PANE` term from
    // `widthCeiling()` — the panel would keep the reader's stored 480px and
    // leave the pane only 220px wide instead of the 320px it must keep.
    expect(screen.getByRole('separator').getAttribute('aria-valuenow')).toBe('380');
  });
});

describe('placement — the menu', () => {
  async function openWithMenu(): Promise<void> {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    fireEvent.click(screen.getByLabelText('place_where'));
    screen.getByRole('menu');
  }

  it('picking Split writes the preference and updates data-task-panel', async () => {
    await openWithMenu();
    fireEvent.click(screen.getByText('place_split'));

    // ⚠️ THE EDIT THAT MAKES THIS RED: the menu item's onClick calling
    // something other than `writeStoredPlace('split')` + `setStoredPlace`.
    expect(window.localStorage.getItem('app.drawer.place')).toBe('split');
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('split');
  });

  it('picking Side writes the preference and updates data-task-panel', async () => {
    window.localStorage.setItem('app.drawer.place', 'centre');
    await openWithMenu();
    fireEvent.click(screen.getByText('place_side'));

    expect(window.localStorage.getItem('app.drawer.place')).toBe('side');
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('side');
  });

  it('picking Centre writes the preference and updates data-task-panel', async () => {
    await openWithMenu();
    fireEvent.click(screen.getByText('place_centre'));

    expect(window.localStorage.getItem('app.drawer.place')).toBe('centre');
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('centre');
  });

  it('"Open as page" navigates instead of writing a placement, and closes the panel', async () => {
    await openWithMenu();
    fireEvent.click(screen.getByText('place_page'));

    // ⚠️ THE EDIT THAT MAKES THIS RED: the "page" item calling
    // `writeStoredPlace()`/`pickPlace()` like the other three instead of
    // `router.visit()` — task-place.js's own first ⚠️ is exactly this: "open
    // as page" is an ACT, not a preference, and turning it into one is the
    // mistake this batch's own brief calls out by name.
    //
    // ⚠️ AND IT IS OFFERED ON EVERY WINDOW THAT GETS THE MENU AT ALL. The row
    // was taken out for part of 2026-09-09 and put back the same afternoon —
    // *"it never had to go, on desktop we need to retain all possibilities"*.
    // What that first reading was about is the phone, where the whole menu is
    // no longer drawn (see the phone describe below).
    expect(routerVisit).toHaveBeenCalledWith('/t/7');
    // Unchanged from the beforeEach seed — "page" never writes a placement.
    expect(window.localStorage.getItem('app.drawer.place')).toBe('side');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  /**
   * ⚠️ THE QUESTION `tests/js/tasks-place.test.mjs` RETIRED ONTO THIS FILE,
   * WHICH DID NOT ANSWER IT. Three Escape cases were dropped there on the
   * claim that `TaskPanelHost.test.tsx` covers them; it did not. The
   * behaviour is real and is written down at `TaskPanelHost.tsx:1311-1321` —
   * Escape closes the MENU first when `placeMenuOpenRef.current` is set,
   * leaving the panel open, exactly as the vanilla drawer answered Escape for
   * a docked panel (`task-place.js:547-553`) — but no test in this file ever
   * opened the menu and then pressed Escape. `openWithMenu()` above is used
   * by four cases and none of them fires a key.
   *
   * ⚠️ AND THE SECOND PRESS IS HALF THE QUESTION. "Escape closes the menu"
   * is only right if Escape still closes the PANEL once the menu is gone; a
   * guard that latched would leave the reader pressing Escape at a panel
   * that never closes, which is a worse bug than the one it fixed.
   */
  it('Escape closes the MENU first and leaves the panel open — and the next Escape closes the panel', async () => {
    await openWithMenu();

    fireEvent.keyDown(document, { key: 'Escape' });

    // ⚠️ WATCHED RED, BOTH WAYS. Dropping the `placeMenuOpenRef.current`
    // branch from `TaskPanelHost.tsx`'s own `onKeyDown` fails the SECOND
    // line below — Escape closes the panel, which takes the menu with it, so
    // the reader loses the whole panel for wanting to shut a menu. Keeping
    // the branch but dropping its `setPlaceMenuOpen(false)` fails the FIRST
    // line instead: Escape is swallowed and the menu never closes, and the
    // last line goes with it because the latched guard eats the next press
    // too.
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

/**
 * The user's own call, 2026-09-09, looking at the three options on a phone:
 * *"on mobile, the drawer should always open fullscreen and the options to
 * open in other ways should not appear… opening 100% wide feels like opening
 * in a new page, same experience. and there is no point in opening centred
 * with lateral padding and the other 3 (side panel and split view) are not
 * possible."*
 */
describe('placement — a phone has one place and no menu', () => {
  it('draws the stored placement as `side` and offers no trigger', async () => {
    window.localStorage.setItem('app.drawer.place', 'centre');
    stubWideQuery(false, true);

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping `phone` from
    // `effectivePlace(storedPlace, wide, phone)` — the box goes back to the
    // centred modal, which on a phone is a sheet with lateral padding and
    // nothing to be centred against.
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('side');
    expect(screen.queryByLabelText('place_where')).toBeNull();

    // The preference itself is untouched, exactly as the WIDE fold leaves it —
    // a reader who set `centre` on a laptop still has it there.
    expect(window.localStorage.getItem('app.drawer.place')).toBe('centre');
  });
});

describe('placement — the menu is not offered on the task\'s own page', () => {
  it('does not render the place-menu trigger when window.location.pathname is /t/{task}', async () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...window.location, reload: locationReload, assign: locationAssign, pathname: '/t/42' },
    });

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the `!onTaskPage` guard
    // around the place-menu's own JSX in TaskPanelHost.tsx.
    expect(screen.queryByLabelText('place_where')).toBeNull();
    // Only the PLACE menu is withheld — the close button must still be there.
    expect(screen.getByLabelText('close')).toBeTruthy();
  });

  it('a stored split still folds to an overlay there, since there is no screen behind the panel to dock beside', async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...window.location, reload: locationReload, assign: locationAssign, pathname: '/t/42' },
    });

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the `onTaskPage && effective
    // === 'split'` fold in TaskPanelHost.tsx.
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('side');
  });
});

// ── The primed column — `resources/js/app/drawer-prime.js`, ported ─────────
//
// ⚠️ EVERY TEST HERE KEEPS `stubWideQuery(true)` AND A STORED `split`
// EXPLICITLY, even though jsdom's missing `matchMedia` already answers "wide"
// and `split` is `readStoredPlace()`'s own default. The file-wide `beforeEach`
// forces `side`, and a reader's placement is exactly half of what priming is
// allowed to ask — leaving either implicit would be a test that passes for a
// reason it never states.

describe('priming — the agenda draws the column before the first press', () => {
  it('draws a docked, empty column with the sentence in it on the single-day agenda', () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();

    render(<TaskPanelHost />);

    // ⚠️ THE EDIT THAT MAKES THIS RED: putting `if (taskId === null) return
    // null` back in TaskPanelHost.tsx — the agenda paints at its full width
    // and the column appears only under the reader's first click, shoving
    // the clock sideways, which is the whole finding this batch answers.
    const root = document.querySelector('[data-task-panel]');

    expect(root).not.toBeNull();
    expect(root?.getAttribute('data-task-panel')).toBe('split');
    expect(document.querySelector('.piju-task-panel-split')).not.toBeNull();
    expect(screen.getByText('drawer_pick_a_task')).toBeTruthy();
    expect(document.querySelector('.piju-task-panel-empty i.fa-hand-pointer')).not.toBeNull();
  });

  it('narrows the pane and sets the split width from the first paint, with no task open', () => {
    stubWideQuery(true);
    // Room enough that the reader's own 520 is inside the ceiling — see
    // `placement — the grip clamps width` for what happens when it is not.
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 2000 });
    window.localStorage.setItem('app.drawer.place', 'split');
    window.localStorage.setItem('app.drawer.split-width', '520');
    pageProps.value = agendaPageProps();

    render(<TaskPanelHost />);

    // ⚠️ THE EDIT THAT MAKES THIS RED: keying the body-class and width
    // effects on `isOpen && isSplit` again instead of `docked` — the column
    // would be drawn over the pane rather than beside it, at no width at all.
    expect(document.body.classList.contains('tasks-split-open')).toBe(true);
    expect(document.body.style.getPropertyValue('--tasks-split-w')).toBe('520px');

    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });

  it('carries no data-panel-task while it is empty, and no chrome to press', () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();

    render(<TaskPanelHost />);

    // ⚠️ THE EDIT THAT MAKES THIS RED: stamping `data-panel-task` regardless
    // — `web/cursor/row.ts:529` reads it off this node and would light the row
    // of whatever task the reader last looked at, under a sentence that says
    // nothing is open.
    expect(document.querySelector('[data-task-panel]')?.hasAttribute('data-panel-task')).toBe(false);

    // ⚠️ AND THE EDIT THAT MAKES THE REST RED: rendering `chrome`
    // unconditionally. ✕ on a preview pane puts the pane straight back, and
    // "where do you want this drawn" over a sentence is a menu about an
    // empty box — `drawer-prime.js`'s own `showEmpty()` hides both.
    expect(screen.queryByLabelText('close')).toBeNull();
    expect(screen.queryByLabelText('place_where')).toBeNull();
    // The grip is the one control an idle column CAN answer — it is what
    // makes the width the reader's, and the vanilla draws it on any docked
    // panel whether or not a task is in it.
    expect(document.querySelector('.piju-task-panel-grip')).not.toBeNull();
  });

  it('pressing a task fills the same column, and ✕ puts the sentence back — the same node throughout', async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();
    read.mockResolvedValue({ kind: 'ok', body: taskData() });

    render(<TaskPanelHost />);

    const primedRoot = document.querySelector('[data-task-panel]');
    const primedBox = document.querySelector('.piju-task-panel-box');
    const width = document.body.style.getPropertyValue('--tasks-split-w');

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    // ⚠️ THE EDIT THAT MAKES THIS RED: anything that unmounts and remounts
    // the docked root between the three states. `drawer-prime.js`: *"the
    // clock is the same width before a task, during it and after it, and the
    // reader never pays for a second look."* Identity of the DOM node is how
    // a test says "the grid did not reflow" without a layout engine.
    expect(document.querySelector('[data-task-panel]')).toBe(primedRoot);
    expect(document.querySelector('.piju-task-panel-box')).toBe(primedBox);
    expect(document.body.classList.contains('tasks-split-open')).toBe(true);
    expect(document.body.style.getPropertyValue('--tasks-split-w')).toBe(width);
    expect(screen.queryByText('drawer_pick_a_task')).toBeNull();
    expect(primedRoot?.getAttribute('data-panel-task')).toBe('7');

    fireEvent.click(screen.getByLabelText('close'));

    // ⚠️ AND THE EDIT THAT MAKES THE SECOND HALF RED: leaving the early
    // return keyed on `taskId === null` alone. ✕ ends the TASK, not the
    // column.
    expect(screen.getByText('drawer_pick_a_task')).toBeTruthy();
    expect(document.querySelector('[data-task-panel]')).toBe(primedRoot);
    expect(document.querySelector('.piju-task-panel-box')).toBe(primedBox);
    expect(document.body.classList.contains('tasks-split-open')).toBe(true);
    expect(document.body.style.getPropertyValue('--tasks-split-w')).toBe(width);
    expect(primedRoot?.hasAttribute('data-panel-task')).toBe(false);
  });

  it('opening a task from the empty column draws the loading notice, never the task that was closed', async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });

    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    fireEvent.click(screen.getByLabelText('close'));

    read.mockImplementation(() => new Promise(() => {}));

    act(() => {
      openTaskPanel(99);
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping `wasShowingRef` from
    // `swapping`/`shownData` in TaskPanelHost.tsx. `loaded` outlives a close,
    // so a shut-then-reopened panel looked exactly like a 7 → 99 SWAP and
    // faded task 7 back in, dimmed under a sweep line, for the length of the
    // round trip — a task the reader had already closed, drawn instead of the
    // one they just pressed.
    expect(screen.queryByText('Book the venue')).toBeNull();
    expect(document.querySelector('.piju-task-panel-loading')).not.toBeNull();
    expect(document.querySelector('.piju-task-panel-box--swapping')).toBeNull();
  });

  it('a genuine swap between two tasks still holds the old one on screen', async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();
    read.mockResolvedValue({ kind: 'ok', body: taskData({ id: 7, title: 'Book the venue' }) });

    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    read.mockImplementation(() => new Promise(() => {}));

    act(() => {
      openTaskPanel(99);
    });

    // The other side of the fix above: `wasShowingRef` must not cost the
    // swap its own behaviour, which is what `a swap holds the panel still`
    // further up this file proves off the agenda.
    expect(screen.getByText('Book the venue')).toBeTruthy();
    expect(document.querySelector('.piju-task-panel-box--swapping')).not.toBeNull();
  });
});

describe('priming — every screen it must leave alone', () => {
  it.each([
    ['days', agendaPageProps('days')],
    ['month', agendaPageProps('month')],
    ['week', agendaPageProps('week')],
    ['year', agendaPageProps('year')],
    ['the board', { view: 'board' }],
    ['the list', { view: 'list' }],
    ['the timeline', { view: 'timeline' }],
    ['a screen with no view at all (Home, Trash, /search)', {}],
    ['a calendar prop that is null', { view: 'calendar', calendar: null }],
  ])('draws nothing at all on %s', (_name, props) => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = props as Record<string, unknown>;

    render(<TaskPanelHost />);

    // ⚠️ THE EDIT THAT MAKES THESE RED: widening `asksForPrime()` past
    // `view === 'calendar' && calendar.mode === 'day'` —
    // `my-tasks.blade.php:505-510`'s own condition. `cal=days` is the one
    // that reads closest and is still not it: it draws its own multi-day
    // agenda and asks for nothing. This panel is on EVERY Inertia page, so
    // a prime that leaked would be a 480px column on Home.
    expect(document.querySelector('[data-task-panel]')).toBeNull();
    expect(document.body.classList.contains('tasks-split-open')).toBe(false);
  });
});

describe('priming — it asks place.ts rather than deciding', () => {
  it.each([
    ['side', 'side'],
    ['centre', 'centre'],
  ])('does not prime for a reader whose placement is %s, and opens no overlay', (_name, place) => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', place);
    pageProps.value = agendaPageProps();

    render(<TaskPanelHost />);

    // ⚠️ THE EDIT THAT MAKES THIS RED: priming on `pageAsksForPrime` alone,
    // without `isSplit`. `drawer-prime.js`: *"Priming a screen it says no to
    // would put a modal over a page nobody asked to leave."*
    expect(document.querySelector('[data-task-panel]')).toBeNull();
    expect(document.querySelector('.piju-task-panel-backdrop')).toBeNull();
    expect(document.body.classList.contains('tasks-split-open')).toBe(false);
  });

  it('does not prime on a phone, where every placement is the screen', () => {
    stubWideQuery(false, true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();

    render(<TaskPanelHost />);

    expect(document.querySelector('[data-task-panel]')).toBeNull();
  });

  it('does not prime on the task\'s own page, which has no screen to dock beside', () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...window.location, reload: locationReload, assign: locationAssign, pathname: '/t/42' },
    });

    render(<TaskPanelHost />);

    expect(document.querySelector('[data-task-panel]')).toBeNull();
  });

  it('a window too narrow for a column takes it away, and the room coming back brings it back', () => {
    const wide = stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();

    render(<TaskPanelHost />);

    expect(document.querySelector('[data-task-panel]')).not.toBeNull();

    act(() => {
      wide.setWide(false);
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: reading the STORED place instead of
    // `effectivePlace()`'s fold. `drawer-prime.js`: *"The only thing that
    // takes the column off screen is the window getting too narrow to hold
    // it, and it comes back when the room does."* Below 1100px a docked
    // panel and a usable pane cannot both fit — and priming an OVERLAY there
    // would be a modal over the agenda the reader asked for.
    expect(document.querySelector('[data-task-panel]')).toBeNull();
    expect(document.body.classList.contains('tasks-split-open')).toBe(false);

    act(() => {
      wide.setWide(true);
    });

    expect(document.querySelector('[data-task-panel]')).not.toBeNull();
    expect(screen.getByText('drawer_pick_a_task')).toBeTruthy();
    expect(document.body.classList.contains('tasks-split-open')).toBe(true);
  });

  it('narrowing under an OPEN task still hands it to an overlay, and the column does not linger', async () => {
    const wide = stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'split');
    pageProps.value = agendaPageProps();
    read.mockResolvedValue({ kind: 'ok', body: taskData() });

    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    act(() => {
      wide.setWide(false);
    });

    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('side');
    expect(document.querySelector('.piju-task-panel-split')).toBeNull();
    expect(document.body.classList.contains('tasks-split-open')).toBe(false);
  });
});

it('opens Add to space in the drawer and forwards the picker request after loading', async () => {
  read.mockResolvedValue({ kind: 'ok', body: taskData({ title: 'Place this task' }) });
  const { unmount } = render(<TaskPanelHost />);
  act(() => drawerGlobals().TaskDrawer?.openBoards?.(7));
  await screen.findByText('Place this task');
  expect(screen.getByTestId('task-surface').getAttribute('data-open-boards')).toBe('yes');
  unmount();
  expect(drawerGlobals().TaskDrawer?.openBoards).toBeUndefined();
});

/**
 * ⚠️ THE BODY SCROLLS UNDER A FIXED HEAD — vanilla's `.tasks-drawer-bar` /
 * `.tasks-drawer-scroll` split (`app-drawer.css:17-24`). The place/close
 * chrome stays a sibling of the scroller (absolute against the box), and the
 * action row sticks inside the scroller via `task-panel.css`. Without the
 * wrapper the whole sheet scrolled, including Mark complete.
 */
describe('the body scroller under a fixed chrome', () => {
  it('wraps the surface in .piju-task-panel-scroll and keeps the chrome outside it', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);
    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    const box = document.querySelector('.piju-task-panel-box');
    const scroll = document.querySelector('.piju-task-panel-scroll');
    const chrome = document.querySelector('.piju-task-panel-header');
    const surface = screen.getByTestId('task-surface');

    expect(box).not.toBeNull();
    expect(scroll).not.toBeNull();
    expect(chrome).not.toBeNull();
    expect(box?.contains(scroll as Node)).toBe(true);
    expect(scroll?.contains(surface)).toBe(true);
    expect(scroll?.contains(chrome as Node)).toBe(false);
    expect(box?.contains(chrome as Node)).toBe(true);
  });
});

/**
 * `GET /spaces/{space}?task={id}` — the product's in-app deep link, and a
 * PARITY REGRESSION of the board's Blade → Inertia flip rather than a new
 * feature. The vanilla reader is `resources/js/app/task-drawer.js:15259`,
 * unreachable on an Inertia document because that file returns at its own
 * `if (!drawer) return` (`:868`) and `inertia.blade.php` ships no
 * `#tasks-drawer`. What is asserted below is the ported reader's four
 * decisions, each against the vanilla's own behaviour:
 *
 *   - the `/^\d+$/` guard, kept exactly;
 *   - the address is LEFT ALONE, so a copy of the URL still carries the task
 *     and a real reload opens the panel again;
 *   - a close does not spring back open, and neither does a partial reload
 *     that re-renders under the same address;
 *   - an Inertia visit, in both directions, and only over the panel this
 *     reader itself opened.
 */
describe('the ?task= deep link', () => {
  it('keeps Focus history on the card and opens a drawer only on an explicit request', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/focus?skip=7&back=7';
    const view = render(<TaskPanelHost />);
    pageUrl.value = '/focus?task=7';
    view.rerender(<TaskPanelHost />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(read).not.toHaveBeenCalled();
    act(() => openTaskPanel('7'));
    expect(await screen.findByTestId('task-surface')).toBeTruthy();
    expect(read).toHaveBeenCalledWith('/items/7?prose=1');
  });

  it('opens the panel on the task the address asks for, and fetches exactly that id', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7';

    render(<TaskPanelHost />);

    await waitFor(() => expect(read).toHaveBeenCalledWith('/items/7?prose=1'));
    expect(await screen.findByTestId('task-surface')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('reads the parameter off a board path carrying other query keys too', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?view=timeline&task=88&cursor=abc';

    render(<TaskPanelHost />);

    await waitFor(() => expect(read).toHaveBeenCalledWith('/items/88?prose=1'));
  });

  // ⚠️ THE HASH ARM IS NOT DECORATION. `window.location.search` never carries
  // a fragment, but Inertia's page `url` is the whole address after the host
  // and can — so without the cut this parses as the id `7#comments`, the
  // guard refuses it, and a link that opens the drawer on a Blade board
  // silently does nothing on a flipped one.
  it('cuts a fragment off before reading the query', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7#comments';

    render(<TaskPanelHost />);

    await waitFor(() => expect(read).toHaveBeenCalledWith('/items/7?prose=1'));
  });

  it.each([
    ['/spaces/1-marketing', 'no query at all'],
    ['/spaces/1-marketing?view=board', 'a query naming something else'],
    ['/spaces/1-marketing?task=', 'an empty value'],
    ['/spaces/1-marketing?task=abc', 'a name'],
    ['/spaces/1-marketing?task=7a', 'a number with something after it'],
    ['/spaces/1-marketing?task=-3', 'a negative'],
    ['/spaces/1-marketing?task=1.5', 'a decimal'],
  ])('opens nothing for %s (%s) — the vanilla’s own /^\\d+$/ guard', async (url) => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = url;

    render(<TaskPanelHost />);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(read).not.toHaveBeenCalled();
  });

  // ⚠️ THE VANILLA HAS NO NAVIGATION AWARENESS AT ALL — `popstate`,
  // `pushState` and `history.` appear nowhere in its 32,818 lines, which
  // `task-drawer.js:908` counts itself. The parameter stays in the bar: a
  // copy of the URL still carries the task and a real reload opens the panel
  // again. This fails the moment somebody "tidies" the address with a
  // `replaceState` after the open.
  it('leaves the address exactly as it arrived', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const pushState = vi.spyOn(window.history, 'pushState');

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7';

    render(<TaskPanelHost />);
    await screen.findByTestId('task-surface');

    expect(replaceState).not.toHaveBeenCalled();
    expect(pushState).not.toHaveBeenCalled();
    expect(routerVisit).not.toHaveBeenCalled();

    replaceState.mockRestore();
    pushState.mockRestore();
  });

  // The reader shuts the panel with the parameter still on the address. A
  // re-render — a partial reload under an open panel is exactly this, because
  // `Mine.tsx` pages with `preserveUrl` — must not put it back up.
  it('does not spring back open after a close, nor on a re-render under the same address', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7';

    const { rerender } = render(<TaskPanelHost />);
    await screen.findByTestId('task-surface');

    act(() => {
      closeTaskPanel();
    });

    expect(screen.queryByRole('dialog')).toBeNull();

    rerender(<TaskPanelHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  // Before the flip this was free: a navigation was a document load, which
  // took the drawer with it. This host outlives an Inertia visit, so the
  // detail of a task from the board the reader has LEFT would otherwise go on
  // floating over the board they are on.
  it('shuts the panel on a visit to an address without ?task=', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7';

    const { rerender } = render(<TaskPanelHost />);
    await screen.findByTestId('task-surface');

    pageUrl.value = '/spaces/2-sales';
    rerender(<TaskPanelHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('swaps the panel on a visit from one ?task= to another', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7';

    const { rerender } = render(<TaskPanelHost />);
    await waitFor(() => expect(read).toHaveBeenCalledWith('/items/7?prose=1'));

    pageUrl.value = '/spaces/2-sales?task=9';
    rerender(<TaskPanelHost />);

    await waitFor(() => expect(read).toHaveBeenCalledWith('/items/9?prose=1'));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  // ⚠️ OWNERSHIP, AND IT IS THE WHOLE REASON THE HOST KEEPS A REF RATHER THAN
  // SHUTTING THE PANEL ON EVERY ADDRESS CHANGE. A view switch drops `?task=`
  // from the address; a panel the reader opened by pressing a row is not the
  // link's to shut, and the board is the same one.
  it('leaves a panel the reader opened by hand alone across a view switch', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?view=list';

    const { rerender } = render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    pageUrl.value = '/spaces/1-marketing?view=board';
    rerender(<TaskPanelHost />);

    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  // The deep-linked panel the reader has since walked on from is THEIRS, not
  // the link's — `deepLinkRef` holds 7 and the panel is showing 99, so the
  // parameter falling off the address takes nothing with it.
  it('leaves a deep-linked panel alone once the reader has swapped it on to another task', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7';

    const { rerender } = render(<TaskPanelHost />);
    await screen.findByTestId('task-surface');

    // The surface stub's own "open-other" button — `onOpenTask(99)`, a swap
    // inside the panel, never a navigation.
    fireEvent.click(screen.getByText('open-other'));
    await waitFor(() => expect(read).toHaveBeenCalledWith('/items/99?prose=1'));

    pageUrl.value = '/spaces/1-marketing?view=board';
    rerender(<TaskPanelHost />);

    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

/**
 * A PANEL DOES NOT OUTLIVE THE BOARD IT WAS OPENED OVER — the user's call of
 * 2026-09-15, settling the finding the `?task=` work handed back: *close on
 * leaving the board, keep across view switches*.
 *
 * ⚠️ EVERY ONE OF THESE IS A TEST THAT `Mine.tsx` COULD NOT HAVE PASSED.
 * A view tab is a plain `<Link>` with no `preserveState`, so the screen
 * REMOUNTS on a view switch (`ViewSwitch.tsx`'s own measured note;
 * `@inertiajs/react` keys the page `preserveState ? current.key : Date.now()`)
 * — an unmount-scoped close inside the screen fires on a view switch and a
 * board switch alike. The host is the one tree that outlives both.
 */
describe('a panel and the board it belongs to', () => {
  /** Opens the panel by hand — the row press, never the address. */
  async function openByPressing(id: number): Promise<void> {
    act(() => {
      openTaskPanel(id);
    });

    await screen.findByTestId('task-surface');
  }

  it.each([
    ['/spaces/1-marketing?view=list', '/spaces/1-marketing?view=board', 'a board’s view switch'],
    ['/mine?view=list', '/mine?view=calendar', '/mine’s own view switch'],
    ['/spaces/1-marketing', '/spaces/1-marketing?search=printer', 'a filter'],
    ['/spaces/1-marketing?view=board', '/spaces/1-marketing?view=activity', 'the activity tab, a ?view= on the same board'],
  ])('keeps the panel across %s → %s (%s)', async (from, to) => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = from;

    const { rerender } = render(<TaskPanelHost />);
    await openByPressing(7);

    pageUrl.value = to;
    rerender(<TaskPanelHost />);

    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it.each([
    ['/spaces/2-sales', 'another board'],
    ['/mine', '/mine'],
    ['/', 'Home'],
    ['/search?q=printer', 'Search'],
    ['/notes', 'the rail’s own Notes, which is not a ?view= tab'],
    ['/t/7', 'the task’s own page'],
  ])('shuts the panel on leaving the board for %s (%s)', async (to) => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?view=board';

    const { rerender } = render(<TaskPanelHost />);
    await openByPressing(7);

    pageUrl.value = to;
    rerender(<TaskPanelHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // ⚠️ THE ORDERING TEST, AND ITS END STATE IS THE WHOLE ASSERTION. The close
  // is a LAYOUT effect and the `?task=` reader is a PASSIVE one; every layout
  // effect in a commit runs before any passive one, so this must close task 5
  // and then open task 9. Were the two the other way round — the reader
  // passive-opening 9 and a passive close running after it, or the close
  // reading a stale `deepLinkRef` — the panel would end CLOSED, which is
  // exactly what this asserts it does not.
  it('closes the board it is leaving and THEN opens the task the new address asks for', async () => {
    read.mockImplementation((path: string) =>
      Promise.resolve({
        kind: 'ok',
        body: taskData(path === '/items/9?prose=1' ? { id: 9, title: 'Chase the printer' } : { id: 5, title: 'Book the venue' }),
      })
    );
    pageUrl.value = '/spaces/1-marketing?view=board';

    const { rerender } = render(<TaskPanelHost />);
    await openByPressing(5);
    expect(screen.getByText('Book the venue')).toBeTruthy();

    pageUrl.value = '/spaces/2-sales?task=9';
    rerender(<TaskPanelHost />);

    await waitFor(() => expect(read).toHaveBeenCalledWith('/items/9?prose=1'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(await screen.findByText('Chase the printer')).toBeTruthy();
    expect(screen.queryByText('Book the venue')).toBeNull();
  });

  // The same commit, one board along: the close must not eat the panel the
  // address on the SAME board is still asking for.
  it('does not shut a deep-linked panel when the address that asks for it has not changed board', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7';

    const { rerender } = render(<TaskPanelHost />);
    await screen.findByTestId('task-surface');

    // A cursor page under the open panel — `preserveUrl: true`, so the same
    // address arrives again.
    rerender(<TaskPanelHost />);

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(1);
  });

  // A view switch drops `?task=` from the address, and the deep-linked panel
  // goes with the parameter that asked for it — which is what Blade did here
  // too, by throwing the whole document away. The rule the user kept is about
  // a panel the READER opened; this one the link owns.
  it('shuts a deep-linked panel on a view switch, because the parameter that asked for it is gone', async () => {
    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    pageUrl.value = '/spaces/1-marketing?task=7';

    const { rerender } = render(<TaskPanelHost />);
    await screen.findByTestId('task-surface');

    pageUrl.value = '/spaces/1-marketing?view=board';
    rerender(<TaskPanelHost />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Round 5, Batch B — the grip's interactive gesture layer, retiring
// `tests/js/tasks-drawer-resize.test.mjs`. The pure arithmetic (`place.ts`)
// is already fully guarded by `place.test.ts` and the three
// `placement — the grip clamps width` suites above; every test below drives
// the GESTURE — pointer, keyboard, and the two live CSS rules it leans on —
// none of which `grep -n "pointerdown|pointermove" TaskPanelHost.test.tsx`
// found anything above this line for.
// ═══════════════════════════════════════════════════════════════════════

describe('the grip — the drag/keyboard gesture layer', () => {
  function stubRoom(px: number): void {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: px });
  }

  afterEach(() => {
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });

  /** A docked, roomy split panel with a task open — the grip's own `role="separator"`. */
  async function openGrip(storedWidth = 480, room = 2000): Promise<HTMLElement> {
    stubWideQuery(true);
    stubRoom(room);
    window.localStorage.setItem('app.drawer.place', 'split');
    window.localStorage.setItem('app.drawer.split-width', String(storedWidth));

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    return screen.getByRole('separator');
  }

  // ⚠️ `window.dispatchEvent`, NOT `fireEvent` ON THE GRIP — `onMove`/
  // `settle` are wired with plain `window.addEventListener`
  // (`TaskPanelHost.tsx`'s own docblock: the same shape `chrome/Rail.tsx`'s
  // drag already uses), not a React handler on the grip itself. `MouseEvent`
  // + `Object.assign` for `pointerId` is `chrome/Rail.test.tsx`'s own proven
  // shape for driving a window-level pointer listener under this runner.
  function pointerMoveOnWindow(clientX: number): void {
    window.dispatchEvent(Object.assign(new MouseEvent('pointermove', { bubbles: true, clientX }), { pointerId: 1 }));
  }

  function pointerUpOnWindow(): void {
    window.dispatchEvent(Object.assign(new MouseEvent('pointerup', { bubbles: true }), { pointerId: 1 }));
  }

  function pointerCancelOnWindow(): void {
    window.dispatchEvent(Object.assign(new MouseEvent('pointercancel', { bubbles: true }), { pointerId: 1 }));
  }

  // vanilla test 238 — "resizing the window re-clamps and does not rewrite what is stored"
  it('resizing the window re-clamps the panel, and does not rewrite what is stored', async () => {
    const grip = await openGrip(480, 2000); // starts at 480, ceiling 900.

    stubRoom(700); // ceiling drops to 380 (700 - MIN_PANE).

    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: `onResize` writing to storage as well
    // as re-clamping — a reader's stored preference must survive a window
    // that is briefly too narrow to honour it, the same "re-clamp from
    // `wanted`, never from the width on screen" contract `place.ts`'s own
    // `widthCeiling()` docblock states.
    expect(grip.getAttribute('aria-valuenow')).toBe('380');
    expect(window.localStorage.getItem('app.drawer.split-width')).toBe('480');
  });

  // vanilla test 274 — "a page loaded in a small window widens again when the window does"
  it('a page loaded in a small window widens again when the window does — the ratchet-prevention half', async () => {
    const grip = await openGrip(480, 700); // opens already narrow: clamped to 380.

    expect(grip.getAttribute('aria-valuenow')).toBe('380');

    stubRoom(2000); // the window (or a sidebar collapsing) gives the room back.

    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: `onResize` re-clamping from the width
    // ON SCREEN instead of from `wantedWidthRef.current` — the panel would
    // stay stuck at 380 forever once narrowed, even after the window goes
    // back to full size, which is the exact ratchet this test exists to
    // catch.
    expect(grip.getAttribute('aria-valuenow')).toBe('480');
  });

  // vanilla test 327 — "dragging left widens the panel"
  it('dragging left (the pointer moving to a smaller clientX) widens the panel', async () => {
    const grip = await openGrip(480);

    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 500 });

    act(() => {
      pointerMoveOnWindow(460); // 40px left.
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: `onMove` computing
    // `drag.startWidth + (event.clientX - drag.from)` instead of `-` — the
    // panel would narrow on a leftward drag instead of widening.
    expect(grip.getAttribute('aria-valuenow')).toBe('520');

    act(() => {
      pointerUpOnWindow();
    });
  });

  // vanilla test 303 — "the drag stores on release, not on every move"
  it('the drag stores width on release, not on every intermediate move', async () => {
    const grip = await openGrip(480);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    setItem.mockClear();
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 500 });

    act(() => {
      pointerMoveOnWindow(460);
      pointerMoveOnWindow(440);
      pointerMoveOnWindow(420);
    });

    // The seam has moved on screen…
    expect(grip.getAttribute('aria-valuenow')).toBe('560');
    // …but nothing has been written to storage yet.
    // ⚠️ THE EDIT THAT MAKES THIS RED: calling `writeStoredWidth` from
    // `onMove` instead of only from `settle()` — a drag is dozens of writes a
    // second, `drawer-resize.js:300`'s own reason this stays true here too.
    expect(setItem).not.toHaveBeenCalledWith('app.drawer.split-width', expect.anything());

    act(() => {
      pointerUpOnWindow();
    });

    expect(window.localStorage.getItem('app.drawer.split-width')).toBe('560');
    setItem.mockRestore();
  });

  // vanilla test 341 — "a cancelled drag still lets go of the page"
  it('a cancelled drag still lets go of the page', async () => {
    const grip = await openGrip(480);

    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 500 });

    act(() => {
      pointerMoveOnWindow(460);
    });

    expect(document.body.classList.contains('piju-task-panel-resizing')).toBe(true);

    act(() => {
      pointerCancelOnWindow();
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: wiring `settle()` to `pointerup` alone
    // — the resizing class and the window listeners would survive a cancel,
    // and the very next unrelated pointer move anywhere on the page would
    // keep resizing the panel.
    expect(document.body.classList.contains('piju-task-panel-resizing')).toBe(false);
    expect(window.localStorage.getItem('app.drawer.split-width')).toBe('520');
  });

  // vanilla test 359 — "a release that never reaches the grip still ends the drag"
  it('a release that never reaches the grip still ends the drag', async () => {
    const grip = await openGrip(480);

    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 500 });

    act(() => {
      pointerMoveOnWindow(460);
    });

    expect(document.body.classList.contains('piju-task-panel-resizing')).toBe(true);

    // The release lands on the window, never on the grip itself — the same
    // "the pointer left the element before it came up" case a real drag off
    // a 9px seam produces constantly.
    act(() => {
      pointerUpOnWindow();
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: listening for `pointerup` on the grip
    // element instead of `window` — a release anywhere else would leave
    // `dragging` (and the resizing class) stuck on.
    expect(document.body.classList.contains('piju-task-panel-resizing')).toBe(false);
  });

  // vanilla test 376 — "the ceiling is taken once, at the press"
  it('the ceiling is taken once, at the press — a mid-drag shrink does not re-tighten it', async () => {
    const grip = await openGrip(480, 2000); // ceiling 900 at press.

    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 500 });

    // The window shrinks mid-drag — `paneRoom()` would answer a much smaller
    // ceiling (700 - MIN_PANE(320) = 380) if it were asked again.
    stubRoom(700);

    act(() => {
      // A big leftward drag that would be clamped to 380 under the NEW room,
      // but should still be allowed up toward the OLD ceiling of 900.
      pointerMoveOnWindow(200); // 300px left of the 500 press.
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: `onMove` calling
    // `widthCeiling(paneRoom())` itself instead of reading `drag.ceiling` —
    // the drag would suddenly clamp to 380 mid-gesture the moment the window
    // shrinks, rather than staying at the ceiling the press captured.
    expect(grip.getAttribute('aria-valuenow')).toBe('780'); // 480 + 300, well past 380.

    act(() => {
      pointerUpOnWindow();
    });
  });

  // vanilla test 477 — "only the primary button starts a drag"
  it('only the primary button starts a drag', async () => {
    const grip = await openGrip(480);

    fireEvent.pointerDown(grip, { button: 1, pointerId: 1, clientX: 500 }); // middle button.

    act(() => {
      pointerMoveOnWindow(300);
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping the `event.button !== 0`
    // guard — a middle- or right-button press would start dragging the seam.
    expect(grip.getAttribute('aria-valuenow')).toBe('480');
    expect(document.body.classList.contains('piju-task-panel-resizing')).toBe(false);

    act(() => {
      pointerUpOnWindow();
    });
  });

  // vanilla test 431 — "the press does not cancel the event the reset rides on"
  it('the press does not cancel the event a native double-click reset rides on', async () => {
    const grip = await openGrip(480);

    const event = new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
      clientX: 500,
    });

    act(() => {
      grip.dispatchEvent(event);
    });

    // ⚠️ THE EDIT THAT MAKES THIS RED: `onGripPointerDown` calling
    // `event.preventDefault()` — a browser suppresses the compatibility
    // click/dblclick sequence a prevented pointerdown would otherwise still
    // produce, and the reset in the next test rides on exactly that sequence.
    expect(event.defaultPrevented).toBe(false);

    act(() => {
      pointerUpOnWindow();
    });
  });

  // vanilla test 403 — "a double-click puts the panel back to the seed"
  it('a double-click puts the panel back to the seed, and writes it immediately', async () => {
    const grip = await openGrip(600);

    fireEvent.doubleClick(grip);

    // ⚠️ THE EDIT THAT MAKES THIS RED: `onGripDoubleClick` resetting `width`
    // without also resetting `wantedWidthRef`/storage — see the next test for
    // the (deliberately different) debounced write the keyboard path takes.
    expect(grip.getAttribute('aria-valuenow')).toBe(String(DEFAULT_WIDTH));
    expect(window.localStorage.getItem('app.drawer.split-width')).toBe(String(DEFAULT_WIDTH));
  });

  // vanilla test 415 — "and so does Enter, for the reader who is not holding a mouse"
  it('Enter on the grip resets to the seed too', async () => {
    const grip = await openGrip(600);

    fireEvent.keyDown(grip, { key: 'Enter' });

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping (or mistyping) the `'Enter'`
    // branch in `onGripKeyDown`.
    expect(grip.getAttribute('aria-valuenow')).toBe(String(DEFAULT_WIDTH));
  });

  // vanilla test 491 — "arrows move the seam, Home and End reach its limits"
  it('the arrow keys nudge the seam by WIDTH_STEP, and Home/End reach its limits', async () => {
    const grip = await openGrip(480);

    fireEvent.keyDown(grip, { key: 'ArrowLeft' });
    expect(grip.getAttribute('aria-valuenow')).toBe(String(480 + WIDTH_STEP));

    fireEvent.keyDown(grip, { key: 'ArrowRight' });
    fireEvent.keyDown(grip, { key: 'ArrowRight' });
    expect(grip.getAttribute('aria-valuenow')).toBe(String(480 - WIDTH_STEP));

    fireEvent.keyDown(grip, { key: 'Home' });
    // ⚠️ THE EDIT THAT MAKES THIS RED: swapping the Home/End branches, or
    // dropping either one.
    expect(grip.getAttribute('aria-valuenow')).toBe(String(MAX_WIDTH));

    fireEvent.keyDown(grip, { key: 'End' });
    expect(grip.getAttribute('aria-valuenow')).toBe(String(MIN_WIDTH));
  });

  // vanilla test 458 — "a held arrow writes storage once, when it stops"
  it('a held arrow writes storage once, when it stops — not once per keystroke', async () => {
    const grip = await openGrip(480);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    vi.useFakeTimers();
    try {
      setItem.mockClear();

      fireEvent.keyDown(grip, { key: 'ArrowLeft' });
      vi.advanceTimersByTime(100);
      fireEvent.keyDown(grip, { key: 'ArrowLeft' });
      vi.advanceTimersByTime(100);
      fireEvent.keyDown(grip, { key: 'ArrowLeft' });

      // Still inside the 250ms window since the LAST press — nothing written yet.
      expect(setItem).not.toHaveBeenCalledWith('app.drawer.split-width', expect.anything());

      vi.advanceTimersByTime(250);

      // ⚠️ THE EDIT THAT MAKES THIS RED: `scheduleRememberWidth` not clearing
      // the previous timer before scheduling a new one — three presses 100ms
      // apart would write three times instead of once, at three different
      // widths.
      const widthWrites = setItem.mock.calls.filter((call) => call[0] === 'app.drawer.split-width');

      expect(widthWrites).toHaveLength(1);
      expect(widthWrites[0]?.[1]).toBe(String(480 + WIDTH_STEP * 3));
    } finally {
      vi.useRealTimers();
      setItem.mockRestore();
    }
  });

  // vanilla test 509 — "the grip says where it is, for anything that cannot see it"
  it('the grip reports its floor and ceiling, not only its current position', async () => {
    const grip = await openGrip(480, 700); // ceiling 380 (700 - MIN_PANE).

    // ⚠️ THE EDIT THAT MAKES THIS RED: dropping `aria-valuemin`/`aria-valuemax`
    // from the grip's JSX — `aria-valuenow` alone (already covered above)
    // leaves anything that cannot see the panel with no way to know how far
    // it can go.
    expect(grip.getAttribute('aria-valuemin')).toBe(String(MIN_WIDTH));
    expect(grip.getAttribute('aria-valuemax')).toBe('380');
  });

  // vanilla test 540 — "the grip is drawn in split and nowhere else"
  it('the grip is drawn in split and nowhere else', async () => {
    stubWideQuery(true);
    window.localStorage.setItem('app.drawer.place', 'side');

    read.mockResolvedValue({ kind: 'ok', body: taskData() });
    render(<TaskPanelHost />);

    act(() => {
      openTaskPanel(7);
    });
    await screen.findByTestId('task-surface');

    expect(screen.queryByRole('separator')).toBeNull();
    expect(document.querySelector('.piju-task-panel-grip')).toBeNull();

    fireEvent.click(screen.getByLabelText('place_where'));
    fireEvent.click(screen.getByText('place_split'));

    // ⚠️ THE EDIT THAT MAKES THIS RED: rendering the grip unconditionally (or
    // keying it on `isOpen`/`docked` instead of `isSplit`) — it would already
    // have been present in `side`, above.
    expect(screen.queryByRole('separator')).not.toBeNull();
    expect(document.querySelector('.piju-task-panel-grip')).not.toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The two live CSS rules the grip depends on, plus the one cross-file
// literal nothing checks. `app-shell.css`'s OWN `.tasks-drawer-grip` rule is
// vestigial — nothing renders `#tasks-drawer` for it to apply to — so these
// three read `resources/css/task-panel.css`/`app-shell.css` as text rather
// than asserting against a stylesheet the live grip never uses.
//
// ⚠️ NOT MUTATION-TESTED AGAINST THE CSS ITSELF. This file's own brief
// authorizes a temporary edit-and-restore only against `TaskPanelHost.tsx`;
// these three targets live in `resources/css/*.css` and `place.ts`, neither
// of which this suite may touch, even transiently. Each regex below is
// anchored to the SPECIFIC named rule (not "does this text appear anywhere
// in the file"), so a plausible regression — the `touch-action` line
// dropped, the transition rule losing a selector, the two 480s drifting
// apart — flips the match; that was checked by inspection against the
// current file content, not by an executed mutation.
// ─────────────────────────────────────────────────────────────────────────

describe('the grip — the CSS it depends on, read off disk', () => {
  // vanilla test 552 — "the grip claims the touch gesture"
  it('the grip rule sets touch-action: none, so a drag does not scroll the page on a touch screen', () => {
    const gripRule = taskPanelCss.match(/\.piju-task-panel-grip\s*\{([^}]*)\}/);

    expect(gripRule).not.toBeNull();
    expect(gripRule?.[1]).toMatch(/touch-action:\s*none/);
  });

  // vanilla test 563 — "nothing tweens while the seam is being dragged"
  it('the resizing body class kills user-select, and the panel/pane transitions, while dragging', () => {
    const resizingRule = taskPanelCss.match(/body\.piju-task-panel-resizing\s*\{([^}]*)\}/);
    const transitionRule = taskPanelCss.match(
      /body\.piju-task-panel-resizing \.piju-task-panel-split,[\s\S]{0,80}?\{([^}]*)\}/
    );

    expect(resizingRule).not.toBeNull();
    expect(resizingRule?.[1]).toMatch(/user-select:\s*none/);

    expect(transitionRule).not.toBeNull();
    expect(transitionRule?.[1]).toMatch(/transition:\s*none/);
  });

  // vanilla test 597 — "the seed in the file is the seed in the stylesheet"
  it('DEFAULT_WIDTH (place.ts) is the same 480 app-shell.css seeds --tasks-split-w with', () => {
    const seedRule = appShellCss.match(/--tasks-split-w:\s*(\d+)px/);

    expect(seedRule).not.toBeNull();
    expect(Number(seedRule?.[1])).toBe(DEFAULT_WIDTH);

    // The panel's own stylesheet carries the same number as its `var()`
    // fallback — the width this file draws before `document.body`'s own
    // custom property (written by `applyWidth()`) ever lands.
    const fallbackRule = taskPanelCss.match(/width:\s*var\(--tasks-split-w,\s*(\d+)px\)/);

    expect(fallbackRule).not.toBeNull();
    expect(Number(fallbackRule?.[1])).toBe(DEFAULT_WIDTH);
  });
});
