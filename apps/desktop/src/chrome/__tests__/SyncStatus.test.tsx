import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SyncStatusChip } from '../SyncStatus';

describe('SyncStatusChip', () => {
  afterEach(cleanup);

  it('draws no band and no Sync now button while idle', () => {
    render(<SyncStatusChip state={{ kind: 'idle', mutationsLocked: false }} onRefresh={vi.fn()} />);

    expect(screen.queryByRole('button', { name: /sync now/i })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('shows a short offline label, with the long sentence as its title', () => {
    render(<SyncStatusChip state={{ kind: 'offline', mutationsLocked: false, retryInMs: null }} onRefresh={vi.fn()} />);

    const chip = screen.getByRole('button', { name: 'Offline' });
    expect(chip.getAttribute('title')).toBe("Offline — changes will sync when you're back online");
  });

  it('shows the last successful sync in the offline chip\'s tooltip, or that there is none', () => {
    const { rerender } = render(<SyncStatusChip state={{ kind: 'offline', mutationsLocked: false, retryInMs: null }} onRefresh={vi.fn()} lastSuccessfulSync="2026-09-30T09:01:00.000Z" />);
    expect(screen.getByRole('button').getAttribute('title')).toMatch(/^Last successful sync: .*\d/);
    rerender(<SyncStatusChip state={{ kind: 'offline', mutationsLocked: false, retryInMs: 4_000 }} onRefresh={vi.fn()} lastSuccessfulSync={null} />);
    expect(screen.getByRole('status').getAttribute('title')).toBe('Last successful sync: Not yet synced');
  });

  it('retries on press for a short offline chip with no live retry scheduled', () => {
    const onRefresh = vi.fn();
    render(<SyncStatusChip state={{ kind: 'offline', mutationsLocked: false, retryInMs: null }} onRefresh={onRefresh} />);

    fireEvent.click(screen.getByRole('button', { name: 'Offline' }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it('draws a plain status, not a button, once a retry is already scheduled', () => {
    render(<SyncStatusChip state={{ kind: 'offline', mutationsLocked: false, retryInMs: 4_000 }} onRefresh={vi.fn()} />);

    expect(screen.queryByRole('button', { name: 'Offline' })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Offline');
  });

  it('shows a "needs a look" chip for a refused write, which opens the review', () => {
    render(
      <SyncStatusChip
        state={{ kind: 'review', mutationsLocked: false, commands: [{ id: 1, type: 'task.update', reason: 'refused' }] }}
        onRefresh={vi.fn()}
      />,
    );

    const chip = screen.getByRole('button', { name: '1 change needs a look' });
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('heading', { name: 'Sync review' })).toBeNull();

    fireEvent.click(chip);
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(chip.getAttribute('aria-controls')).toBeTruthy();
    expect(document.getElementById(chip.getAttribute('aria-controls')!)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sync review' })).toBeTruthy();
    expect(screen.getByText('A change didn’t save — The server refused it.')).toBeTruthy();
  });

  it('shows a chip for a parked credential, which opens sign-in', () => {
    const onSignIn = vi.fn();
    render(<SyncStatusChip state={{ kind: 'parked', mutationsLocked: true }} onRefresh={vi.fn()} onSignIn={onSignIn} />);

    fireEvent.click(screen.getByText('Sign-in needed'));
    fireEvent.click(screen.getByRole('button', { name: 'Sign in in your browser' }));
    expect(onSignIn).toHaveBeenCalledWith();
  });

  it('keeps a normal, fast sync invisible', () => {
    render(<SyncStatusChip state={{ kind: 'syncing', mutationsLocked: false }} onRefresh={vi.fn()} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows a subtle indicator once a sync runs long', () => {
    vi.useFakeTimers();
    try {
      render(<SyncStatusChip state={{ kind: 'syncing', mutationsLocked: false }} onRefresh={vi.fn()} />);
      expect(screen.queryByRole('status')).toBeNull();
      act(() => { vi.advanceTimersByTime(2_000); });
      expect(screen.getByRole('status').textContent).toBe('Syncing…');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the indicator at once for a first sync', () => {
    render(<SyncStatusChip state={{ kind: 'syncing', mutationsLocked: false }} onRefresh={vi.fn()} firstSync />);
    expect(screen.getByRole('status').textContent).toBe('Syncing…');
  });

  it('keeps the review panel mounted while a sync it started runs, instead of losing it for up to 2s', () => {
    const { rerender } = render(
      <SyncStatusChip
        state={{ kind: 'review', mutationsLocked: false, commands: [{ id: 1, type: 'task.update', reason: 'refused' }] }}
        onRefresh={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '1 change needs a look' }));
    expect(screen.getByRole('heading', { name: 'Sync review' })).toBeTruthy();

    // The state the panel's own "Sync now" button would have produced.
    rerender(<SyncStatusChip state={{ kind: 'syncing', mutationsLocked: false }} onRefresh={vi.fn()} />);

    // Still there — not the plain "invisible until 2s" syncing chip, and not gone.
    expect(screen.getByRole('heading', { name: 'Syncing' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Syncing…' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('closes the panel on Escape, without reopening the plain offline chip underneath', () => {
    render(
      <SyncStatusChip
        state={{ kind: 'review', mutationsLocked: false, commands: [{ id: 1, type: 'task.update', reason: 'refused' }] }}
        onRefresh={vi.fn()}
      />,
    );

    const chip = screen.getByRole('button', { name: '1 change needs a look' });
    fireEvent.click(chip);
    expect(screen.getByRole('heading', { name: 'Sync review' })).toBeTruthy();

    const escape = fireEvent.keyDown(document, { key: 'Escape' });
    expect(escape).toBe(false); // preventDefault() was called
    expect(screen.queryByRole('heading', { name: 'Sync review' })).toBeNull();
    expect(chip.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the panel on an outside click', () => {
    render(
      <div>
        <SyncStatusChip
          state={{ kind: 'review', mutationsLocked: false, commands: [{ id: 1, type: 'task.update', reason: 'refused' }] }}
          onRefresh={vi.fn()}
        />
        <button type="button">elsewhere</button>
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: '1 change needs a look' }));
    expect(screen.getByRole('heading', { name: 'Sync review' })).toBeTruthy();

    fireEvent.click(screen.getByText('elsewhere'));
    expect(screen.queryByRole('heading', { name: 'Sync review' })).toBeNull();
  });

  it('opens on Enter (a real <button>, so the browser activates it for free) and closes on Escape', () => {
    render(
      <SyncStatusChip
        state={{ kind: 'review', mutationsLocked: false, commands: [{ id: 1, type: 'task.update', reason: 'refused' }] }}
        onRefresh={vi.fn()}
      />,
    );

    const chip = screen.getByRole('button', { name: '1 change needs a look' });
    // ⚠️ A REAL `<button type="button">`, NOT A `<div role="button">` — jsdom
    // does not synthesize the browser's own Enter/Space-activates-a-button
    // default action from a bare `keydown`, so the only honest way to prove
    // the keyboard opens it is to prove it needs no handler of its own.
    expect(chip.tagName).toBe('BUTTON');
    chip.focus();

    fireEvent.click(chip); // what Enter, pressed on a focused button, does natively
    expect(screen.getByRole('heading', { name: 'Sync review' })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('heading', { name: 'Sync review' })).toBeNull();
  });
});
