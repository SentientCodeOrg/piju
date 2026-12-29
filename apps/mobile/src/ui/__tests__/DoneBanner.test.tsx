// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...await import('@piju/ui') }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../haptics', () => ({ knock: vi.fn() }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { inline: 14 } }));
const completeTask = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@piju/core/actions/write', () => ({ completeTask }));
const openChildIds = vi.hoisted(() => vi.fn(async () => [] as number[]));
vi.mock('@piju/core/view/cards', () => ({ openChildIds }));
/**
 * ⚠️ `Chrome` STANDS IN, RECORDING WHAT IT WAS ASKED FOR — the material
 * ladder itself is `surface.test.tsx`'s; this only checks the banner hands
 * `Chrome` the right `shape`, `tint` and `isInteractive` (P4, D13).
 */
const seen = vi.hoisted(() => ({
  shape: undefined as string | undefined,
  tint: undefined as string | undefined,
  isInteractive: undefined as boolean | undefined,
}));
vi.mock('../surface', () => ({
  RAIL_CLEARANCE: 0,
  Chrome: ({ children, shape, tint, isInteractive }: {
    children: React.ReactNode; shape?: string; tint?: string; isInteractive?: boolean;
  }) => {
    seen.shape = shape;
    seen.tint = tint;
    seen.isInteractive = isInteractive;
    return <>{children}</>;
  },
}));
// ⚠️ A NAMED PROXY, NOT ONE FLAT `'#000'` — every colour resolving to the same
// value would let the banner pass `colour.accent` instead of `colour.ink` and
// this test would never notice (Fab.test.tsx's own `colour.${key}` pattern).
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: (_t, key) => `colour.${String(key)}` }),
  radius: new Proxy({}, { get: () => 4 }),
  shadow: {},
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));

import { completedTaskNews, DoneBanner, DoneContext, UNDO_MS, useDone, useDoneHost } from '../parts';

afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Shell's wiring in miniature: the host, a completer, and the banner. */
function Host({ reopen }: { reopen: (news: { tenantId: number; id: number }) => void }): React.ReactElement {
  const host = useDoneHost(reopen);

  return <DoneContext.Provider value={host}><Completer /><DoneBanner label="Task completed." undoLabel="Undo" /></DoneContext.Provider>;
}

function Completer(): React.ReactElement {
  const say = useDone();

  return <>
    <button onClick={() => say({ tenantId: 7, id: 12 })}>one</button>
    <button onClick={() => say({ tenantId: 7, id: 13 })}>two</button>
  </>;
}

// D-subtask-tick: "N sub-tasks still open · Complete them" replaces the fixed
// done note and Undo when `note`/`action` are set — existing callers (above)
// are untouched.
it('shows a supplied note and action instead of the fixed done note and Undo, and runs it on press', () => {
  const run = vi.fn();
  function ActionCompleter(): React.ReactElement {
    const say = useDone();

    return <button onClick={() => say({ tenantId: 7, id: 12, note: '3 sub-tasks still open', action: { label: 'Complete them', run } })}>go</button>;
  }
  function ActionHost(): React.ReactElement {
    const host = useDoneHost(vi.fn());

    return <DoneContext.Provider value={host}><ActionCompleter /><DoneBanner label="Task completed." undoLabel="Undo" /></DoneContext.Provider>;
  }

  render(<ActionHost />);
  fireEvent.click(screen.getByText('go'));

  const banner = screen.getByTestId('done-banner');
  expect(banner.textContent).toContain('3 sub-tasks still open');
  expect(banner.textContent).not.toContain('Task completed.');
  expect(screen.queryByText('Undo')).toBeNull();

  fireEvent.click(screen.getByText('Complete them'));
  expect(run).toHaveBeenCalledOnce();
});

it('draws nothing until a task is completed, and Undo reopens that one task', () => {
  const reopen = vi.fn();
  render(<Host reopen={reopen} />);

  expect(screen.queryByTestId('done-banner')).toBeNull();
  fireEvent.click(screen.getByText('one'));
  expect(screen.getByTestId('done-banner').textContent).toContain('Task completed.');

  fireEvent.click(screen.getByTestId('done-banner-undo'));
  expect(reopen).toHaveBeenCalledWith({ tenantId: 7, id: 12, clientToken: null });
  expect(screen.queryByTestId('done-banner')).toBeNull();
});

it('is a rounded, non-interactive piece tinted with ink — never the accent (P4)', () => {
  render(<Host reopen={vi.fn()} />);
  fireEvent.click(screen.getByText('one'));

  expect(seen.shape).toBe('rounded');
  expect(seen.tint).toBe('colour.ink');
  // ⚠️ NOBODY PRESSES THE CARD — only the Undo text inside it — so the glass
  // press bloom is not the banner's to ask for.
  expect(seen.isInteractive).toBe(false);
});

it('a newer completion replaces the standing one and restarts its clock; then it goes', () => {
  vi.useFakeTimers();
  const reopen = vi.fn();
  render(<Host reopen={reopen} />);

  fireEvent.click(screen.getByText('one'));
  act(() => { vi.advanceTimersByTime(UNDO_MS - 1000); });
  fireEvent.click(screen.getByText('two'));
  act(() => { vi.advanceTimersByTime(UNDO_MS - 1000); });
  expect(screen.getByTestId('done-banner')).toBeTruthy();

  fireEvent.click(screen.getByTestId('done-banner-undo'));
  expect(reopen).toHaveBeenCalledWith({ tenantId: 7, id: 13, clientToken: null });

  fireEvent.click(screen.getByText('one'));
  act(() => { vi.advanceTimersByTime(UNDO_MS); });
  expect(screen.queryByTestId('done-banner')).toBeNull();
});

// D-subtask-tick: `completedTaskNews` is what every screen's `sayDone(card)`
// now awaits — the plain news for a task with no open children (or none this
// actor can edit — core's `openChildIds` already filters those out),
// otherwise a note+action whose `run` completes the ids it was handed.
it('completedTaskNews answers the plain news with no open children, or none editable', async () => {
  const touch = vi.fn();

  expect(await completedTaskNews({ db: {} as any, locale: 'en', touch }, { tenantId: 7, id: 10, clientToken: 'x' }))
    .toEqual({ tenantId: 7, id: 10, clientToken: 'x' });
  expect(openChildIds).not.toHaveBeenCalled();

  openChildIds.mockResolvedValueOnce([]);
  const db = {} as any;
  const readOnly = await completedTaskNews({ db, locale: 'en', touch }, { tenantId: 7, id: 10, openSubtasks: 1 });
  expect(readOnly).toEqual({ tenantId: 7, id: 10, clientToken: null });
  expect(openChildIds).toHaveBeenCalledWith(db, 7, 10);
});

it('completedTaskNews offers "Complete them", and pressing it completes every id core\'s openChildIds returned', async () => {
  completeTask.mockClear();
  openChildIds.mockResolvedValueOnce([21]);
  const touch = vi.fn();
  const db = {} as any;

  // core's `openChildIds` already filters to editable children — this reads
  // whatever it returns, singular here, straight through.
  const news = await completedTaskNews({ db, locale: 'en', touch }, { tenantId: 7, id: 10, openSubtasks: 2 });
  expect(news.note).toBe('1 sub-task still open');
  expect(news.action?.label).toBe('Complete them');

  news.action!.run();
  await vi.waitFor(() => expect(touch).toHaveBeenCalledOnce());
  expect(completeTask).toHaveBeenCalledExactlyOnceWith(db, 7, 21);
});

// D-subtask-tick round G2: a second press before the banner clears must not
// repeat the writes — `useDoneHost`'s `act` once-guards on the news object,
// and clears it so the banner is gone after the first press. Two presses
// landing on the SAME render (before React processes the first's state
// update) is exactly what a double-tap produces — `host.act()` called twice
// off one captured `host`, rather than two `fireEvent.click`s (which would
// hit a detached button once the first press unmounts the banner).
it('a second press of "Complete them" before the banner re-renders runs the action once', () => {
  const run = vi.fn();
  function GuardHost(): React.ReactElement {
    const host = useDoneHost(vi.fn());

    return <DoneContext.Provider value={host}>
      <button onClick={() => host.say({ tenantId: 7, id: 12, note: '2 sub-tasks still open', action: { label: 'Complete them', run } })}>go</button>
      <button onClick={() => { host.act(); host.act(); }}>fire-twice</button>
      <DoneBanner label="Task completed." undoLabel="Undo" />
    </DoneContext.Provider>;
  }

  render(<GuardHost />);
  fireEvent.click(screen.getByText('go'));
  expect(screen.getByTestId('done-banner')).toBeTruthy();

  fireEvent.click(screen.getByText('fire-twice'));

  expect(run).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('done-banner')).toBeNull();
});
