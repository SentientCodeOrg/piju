import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readMark, rememberAppearance, writeMark } from '@piju/core/store/store';
import { DEFAULT_LOOK, mirroredLook, onLookChange, publishedLook, publishLook, type DesktopLook } from './look';
import { App } from './App';
import { MINE_BOARD_PREFS_KEY } from './screens/DesktopWork';
import { homeDb, localDb, TODAY } from './views/__tests__/fixture';

const signedOut = {
  kind: 'signed-out' as const,
  beginBrowserSignIn: async () => undefined,
  listen: async () => () => undefined,
};

describe('App', () => {
  afterEach(() => { cleanup(); act(() => publishLook(DEFAULT_LOOK)); });

  it('renders the locked desktop shell before a credential exists', () => {
    render(<App session={signedOut} />);

    expect(screen.getByRole('heading', { name: 'PiJu' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in in your browser' })).toBeTruthy();
  });

  it('surfaces a generic deep-link sign-in failure without credential detail', async () => {
    const listen = vi.fn(async (_signedIn: () => void, failed: () => void) => {
      failed();

      return () => undefined;
    });

    render(<App session={{ ...signedOut, listen }} />);

    expect((await screen.findByRole('alert')).textContent).toContain('The sign-in could not be completed.');
  });

  it('surfaces a listener setup failure without its native detail', async () => {
    const listen = vi.fn().mockRejectedValue(new Error('native deep-link error'));

    render(<App session={{ ...signedOut, listen }} />);

    expect((await screen.findByRole('alert')).textContent).toContain('The sign-in could not be completed.');
  });

  it('renders the coordinator recovery state for a signed-in desktop', () => {
    // Dropping this bridge would leave a parked/reviewing coordinator running
    // invisibly, with no way for the reader to recover or understand why task
    // mutations are locked.
    const coordinator = {
      state: { kind: 'offline' as const, mutationsLocked: false, retryInMs: null },
      subscribe: () => () => undefined,
      start: async () => undefined,
      stop: () => undefined,
      refresh: async () => undefined,
      signOut: async () => undefined,
    };

    render(<App session={{
      kind: 'signed-in',
      coordinator,
      beginBrowserSignIn: async () => undefined,
      listen: async () => () => undefined,
    } as never} />);

    expect(screen.getByRole('heading', { name: 'Working offline' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try sync' })).toBeTruthy();
  });

  it('starts sync on its own, and draws no band or Sync now button while all is well', async () => {
    const db = await localDb();
    const start = vi.fn(async () => undefined);
    const coordinator = {
      state: { kind: 'idle' as const, mutationsLocked: false },
      subscribe: () => () => undefined, start, stop: () => undefined,
      refresh: async () => undefined, signOut: async () => undefined, lastSuccessfulSync: '2026-09-24T00:00:00Z',
    };

    render(<App session={{
      kind: 'signed-in', coordinator, db, today: TODAY,
      beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
    } as never} />);

    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /sync now/i })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'PiJu' })).toBeNull();
  });

  it('rolls its today over at midnight while open and online: Home reads the new day without any other event', async () => {
    const db = await homeDb();
    await db.run('insert into day_priorities (day, title, task_id, task_tenant_id) values (?,?,?,?), (?,?,?,?)',
      ['2026-10-19', 'Yesterday sentence', null, null, '2026-10-20', 'Today sentence', null, null]);
    const coordinator = {
      state: { kind: 'idle' as const, mutationsLocked: false },
      subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
      refresh: async () => undefined, signOut: async () => undefined, lastSuccessfulSync: '2026-10-19T20:00:00Z',
    };
    // Only the clock is faked; the interval is captured so the minute tick can be fired without waiting on real timers.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 19, 23, 59, 30));
    const ticks: Array<() => void> = [];
    const real = globalThis.setInterval;
    const spy = vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms === 60_000) ticks.push(fn);
      return (real as (...args: unknown[]) => ReturnType<typeof real>)(fn, ms, ...rest);
    }) as never);
    try {
      render(<App session={{
        kind: 'signed-in', coordinator, db, beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
      } as never} />);
      await waitFor(() => expect(screen.getByTestId('home-intentions-priority').textContent).toContain('Yesterday sentence'));
      expect(ticks.length).toBeGreaterThan(0);

      vi.setSystemTime(new Date(2026, 9, 20, 0, 0, 30));
      act(() => { for (const tick of ticks) tick(); });

      await waitFor(() => expect(screen.getByTestId('home-intentions-priority').textContent).toContain('Today sentence'));
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("paints the account's stored look, and mirrors it for the next launch's first frame", async () => {
    const db = await localDb();
    await rememberAppearance(db, { theme: 'dark', accent: 'teal', density: 'compact', postitColour: 'pink' });
    const coordinator = {
      state: { kind: 'idle' as const, mutationsLocked: false },
      subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
      refresh: async () => undefined, signOut: async () => undefined, lastSuccessfulSync: '2026-09-24T00:00:00Z',
    };
    render(<App session={{
      kind: 'signed-in', coordinator, db, today: TODAY,
      beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
    } as never} />);
    await waitFor(() => expect(publishedLook()).toMatchObject({ theme: 'dark', accent: 'teal', density: 'compact', postitColour: 'pink' }));
    expect(mirroredLook()).toEqual(publishedLook());
  });

  it('publishes the real look once — never the default first, which would flash every open post-it twice', async () => {
    const db = await localDb();
    await rememberAppearance(db, { theme: 'dark', accent: 'teal', density: 'compact', postitColour: 'pink' });
    const coordinator = {
      state: { kind: 'idle' as const, mutationsLocked: false },
      subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
      refresh: async () => undefined, signOut: async () => undefined, lastSuccessfulSync: '2026-09-24T00:00:00Z',
    };
    // A known non-default baseline: the mount's first paint legitimately republishes
    // whatever was already published (D5, before storedAppearance answers), so a DEFAULT_LOOK
    // publish can only mean the old, now-removed cleanup fired.
    act(() => publishLook({ ...DEFAULT_LOOK, theme: 'light', accent: 'green' }));
    const published: DesktopLook[] = [];
    const off = onLookChange(() => published.push(publishedLook()));
    try {
      render(<App session={{
        kind: 'signed-in', coordinator, db, today: TODAY,
        beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
      } as never} />);
      await waitFor(() => expect(published.some(look => look.theme === 'dark' && look.accent === 'teal')).toBe(true));
      expect(published.some(look => look.theme === DEFAULT_LOOK.theme && look.accent === DEFAULT_LOOK.accent)).toBe(false);
    } finally {
      off();
    }
  });

  it('shows the offline chip in the app bar once a profile has a Shell to sit in', async () => {
    const db = await localDb();
    const coordinator = {
      state: { kind: 'offline' as const, mutationsLocked: false, retryInMs: null },
      subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
      refresh: async () => undefined, signOut: async () => undefined,
    };

    render(<App session={{
      kind: 'signed-in', coordinator, db, today: TODAY,
      beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
    } as never} />);

    const chip = await screen.findByRole('button', { name: 'Offline' });
    expect(chip.getAttribute('title')).toBe("Offline — changes will sync when you're back online");
    expect(screen.queryByRole('heading', { name: 'Working offline' })).toBeNull();
  });

  it('shows a "needs a look" chip for a refused write, which opens the existing review', async () => {
    const db = await localDb();
    // With a db the review reads the buried row itself (`ReviewItems`), as a real refusal leaves one.
    await db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
       values (?,?,?,?,?,?,?,?,?,?,?)`,
      [1, 1, 'task.update', '{"task_id":999}', null, 'refused', 'rule_violation', null, 422, null, 1],
    );
    const coordinator = {
      state: { kind: 'review' as const, mutationsLocked: false, commands: [{ id: 1, type: 'task.update', reason: 'refused' }] },
      subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
      refresh: async () => undefined, signOut: async () => undefined,
    };

    render(<App session={{
      kind: 'signed-in', coordinator, db, today: TODAY,
      beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
    } as never} />);

    const chip = await screen.findByText('1 change needs a look');
    expect(screen.queryByRole('heading', { name: 'Sync review' })).toBeNull();
    fireEvent.click(chip);
    expect(screen.getByRole('heading', { name: 'Sync review' })).toBeTruthy();
    expect(await screen.findByText('A change didn’t save')).toBeTruthy();
    expect(screen.getByText('The server refused it.')).toBeTruthy();
  });

  it('signing out clears the board\'s folds, hidden sections and lanes — the next account inherits none', async () => {
    const db = await localDb();
    await writeMark(db, MINE_BOARD_PREFS_KEY, JSON.stringify({ mine: { collapsed: ['section:1:2'], hideEmpty: true, lanes: { section: ['section:1:3'] } } }));
    const coordinator = {
      state: { kind: 'idle' as const, mutationsLocked: false, retryInMs: null },
      subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
      refresh: async () => undefined, signOut: vi.fn(async () => undefined),
    };

    render(<App session={{
      kind: 'signed-in', coordinator, db, today: TODAY,
      beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
    } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    await waitFor(async () => expect(await readMark(db, MINE_BOARD_PREFS_KEY)).toBe(''));
    await waitFor(() => expect(coordinator.signOut).toHaveBeenCalled());
  });

  it.each([
    ['not sent', "insert into queue (tenant_id, type, args, at) values (1, 'task.update', '{}', 0)"],
    ['refused', "insert into dead (tenant_id, seq, type, args, reason, at) values (1, 1, 'task.update', '{}', 'refused', 0)"],
  ])('signing out with a change %s asks first; Cancel stays signed in', async (_what, row) => {
    const db = await localDb();
    await db.run(row);
    const coordinator = {
      state: { kind: 'offline' as const, mutationsLocked: false, retryInMs: null },
      subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
      refresh: vi.fn(async () => undefined), signOut: vi.fn(async () => undefined),
    };

    render(<App session={{
      kind: 'signed-in', coordinator, db, today: TODAY,
      beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
    } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByText('Sign out without sending your changes?');
    expect(coordinator.refresh).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('desktop-delete-confirm-cancel'));
    await waitFor(() => expect(screen.queryByText('Sign out without sending your changes?')).toBeNull());
    expect(coordinator.signOut).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    fireEvent.click(await screen.findByTestId('desktop-delete-confirm-confirm'));
    await waitFor(() => expect(coordinator.signOut).toHaveBeenCalled());
  });
});

