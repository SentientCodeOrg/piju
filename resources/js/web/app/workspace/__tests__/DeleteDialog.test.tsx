/**
 * `DeleteDialog`: the one-gate replacement for `general.blade.php`'s UIkit
 * modal — pressing the trigger reveals ONE panel carrying the three cost
 * lines AND the typed-name field together, exactly as the Blade modal drew
 * them, and only then the `write.ts::saved()` POST. No `confirmThen()` on
 * this verb — an earlier version of this component fired it first and only
 * then revealed the typed-name panel, which was two confirmations where
 * Blade drew one; that regression is what this file now pins against.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeleteDialog, type DeleteDialogProps } from '../DeleteDialog';

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

function props(overrides: Partial<DeleteDialogProps> = {}): DeleteDialogProps {
  return {
    workspaceName: 'Alpha Org',
    deleteUrl: '/workspace/7/delete',
    text: {
      delete: 'Delete workspace',
      deleteFor: 'Delete Alpha Org?',
      deleteTakesTeams: '3 teams',
      deleteTakesPeople: '9 people',
      deleteTakesWork: 'Every board, task and comment in it.',
      deleteConfirmLabel: 'Type the workspace name to confirm',
      deleteDo: 'Delete permanently',
      cancel: 'Cancel',
    },
    onScheduled: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
  // No TasksConfirm at all — this component must not reach for it any more.
  delete (window as unknown as Record<string, unknown>).TasksConfirm;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the trigger', () => {
  it('draws only the button, id and label, before anything is pressed', () => {
    render(<DeleteDialog {...props()} />);

    expect(screen.getByText('Delete workspace')).toBeTruthy();
    expect(document.querySelector('#workspace-delete-open')).not.toBeNull();
    expect(document.querySelector('[data-testid="workspace-delete-panel"]')).toBeNull();
  });

  it('reveals the ONE panel directly, with no confirmThen step in between', () => {
    render(<DeleteDialog {...props()} />);

    fireEvent.click(screen.getByText('Delete workspace'));

    // No TasksConfirm was ever installed; a component still reaching for it
    // would throw or no-op here rather than opening the panel synchronously.
    expect(document.querySelector('[data-testid="workspace-delete-panel"]')).not.toBeNull();
    expect(document.querySelector('#workspace-delete-open')).toBeNull();
  });

  it('the one panel carries the cost lines AND the typed-name field together', () => {
    render(<DeleteDialog {...props()} />);

    fireEvent.click(screen.getByText('Delete workspace'));

    expect(screen.getByText('3 teams')).toBeTruthy();
    expect(screen.getByText('9 people')).toBeTruthy();
    expect(screen.getByText('Every board, task and comment in it.')).toBeTruthy();
    expect(document.querySelector('#workspace-delete-confirm')).not.toBeNull();
  });
});

describe('the panel', () => {
  function opened(overrides: Partial<DeleteDialogProps> = {}): void {
    render(<DeleteDialog {...props(overrides)} />);
    fireEvent.click(screen.getByText('Delete workspace'));
  }

  // Work surfaces page 14 fix batch, finding 10 — `general.blade.php:593`'s
  // own `<button type="submit">` carried no client-side match gate; an
  // earlier version of this file disabled the button on a mismatch with
  // nothing on screen saying why. The server is the only check now, exactly
  // as Blade left it — see the two tests below.
  it('never disables Delete on a mismatch — only `busy` disables it, matching Blade', () => {
    opened();

    const field = document.querySelector('#workspace-delete-confirm') as HTMLInputElement;
    const button = document.querySelector('#tasks-workspace-delete') as HTMLButtonElement;

    expect(button.disabled).toBe(false);

    fireEvent.change(field, { target: { value: 'Alpha' } });
    expect(button.disabled).toBe(false);

    fireEvent.change(field, { target: { value: 'Alpha Org' } });
    expect(button.disabled).toBe(false);
  });

  it('prints the exact, copyable workspace name in a <code> element, matching general.blade.php:593', () => {
    opened();

    const code = document.querySelector('[data-testid="workspace-delete-panel"] code');

    expect(code?.textContent).toBe('Alpha Org');
  });

  it('a mistyped name is refused by the server, not silently blocked on the client', async () => {
    answering(200, { ok: false, message: 'That is not the name of this workspace, so nothing was done.', status: 'danger' });

    const onError = vi.fn();

    opened({ onError });

    fireEvent.change(document.querySelector('#workspace-delete-confirm') as HTMLInputElement, {
      target: { value: 'Alpha' },
    });
    fireEvent.click(document.querySelector('#tasks-workspace-delete') as HTMLButtonElement);

    await vi.waitFor(() =>
      expect(onError).toHaveBeenCalledWith('That is not the name of this workspace, so nothing was done.')
    );
  });

  it('Cancel closes the panel and forgets what was typed', () => {
    opened();

    const field = document.querySelector('#workspace-delete-confirm') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Alpha Org' } });
    fireEvent.click(screen.getByText('Cancel'));

    expect(document.querySelector('[data-testid="workspace-delete-panel"]')).toBeNull();
    expect(document.querySelector('#workspace-delete-open')).not.toBeNull();
  });

  it('posts confirm_name alone — no tenant_id, a path-segment write', async () => {
    const fetching = answering(200, { ok: true, message: 'Deletion scheduled.' });
    const onScheduled = vi.fn();

    opened({ onScheduled });

    fireEvent.change(document.querySelector('#workspace-delete-confirm') as HTMLInputElement, {
      target: { value: 'Alpha Org' },
    });
    fireEvent.click(document.querySelector('#tasks-workspace-delete') as HTMLButtonElement);

    await vi.waitFor(() => expect(onScheduled).toHaveBeenCalledWith('Deletion scheduled.'));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/workspace/7/delete');
    expect(JSON.parse(init.body as string)).toEqual({ confirm_name: 'Alpha Org' });
  });

  it('on a name-mismatch refusal, reports the server message and stays open for another try', async () => {
    answering(200, { ok: false, message: 'That name does not match.', status: 'danger' });

    const onError = vi.fn();

    opened({ onError });

    // The client-side match only ever compares to `workspaceName`; the server
    // is asked with whatever was typed, so a stale/second admin's mismatch
    // still round-trips exactly as `WorkspaceDangerController::schedule()`
    // answers it.
    fireEvent.change(document.querySelector('#workspace-delete-confirm') as HTMLInputElement, {
      target: { value: 'Alpha Org' },
    });
    fireEvent.click(document.querySelector('#tasks-workspace-delete') as HTMLButtonElement);

    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('That name does not match.'));

    expect(document.querySelector('[data-testid="workspace-delete-panel"]')).not.toBeNull();
  });

  it('closes the panel once the deletion is scheduled', async () => {
    answering(200, { ok: true, message: null });

    opened();

    fireEvent.change(document.querySelector('#workspace-delete-confirm') as HTMLInputElement, {
      target: { value: 'Alpha Org' },
    });
    fireEvent.click(document.querySelector('#tasks-workspace-delete') as HTMLButtonElement);

    await vi.waitFor(() => expect(document.querySelector('[data-testid="workspace-delete-panel"]')).toBeNull());
  });
});

describe('controlled mode', () => {
  it('draws no trigger of its own when open is false — the caller draws the only one', () => {
    const { container } = render(<DeleteDialog {...props()} open={false} onOpenChange={vi.fn()} />);

    expect(container.firstChild).toBeNull();
    expect(document.querySelector('#workspace-delete-open')).toBeNull();
  });

  it('draws the panel directly when open is true, with no trigger of its own', () => {
    render(<DeleteDialog {...props()} open onOpenChange={vi.fn()} />);

    expect(document.querySelector('[data-testid="workspace-delete-panel"]')).not.toBeNull();
    expect(document.querySelector('#workspace-delete-open')).toBeNull();
  });

  it('Cancel reports false through onOpenChange rather than managing its own state', () => {
    const onOpenChange = vi.fn();

    render(<DeleteDialog {...props()} open onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByText('Cancel'));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a successful schedule reports false through onOpenChange', async () => {
    answering(200, { ok: true, message: 'Deletion scheduled.' });

    const onOpenChange = vi.fn();
    const onScheduled = vi.fn();

    render(<DeleteDialog {...props({ onScheduled })} open onOpenChange={onOpenChange} />);

    fireEvent.change(document.querySelector('#workspace-delete-confirm') as HTMLInputElement, {
      target: { value: 'Alpha Org' },
    });
    fireEvent.click(document.querySelector('#tasks-workspace-delete') as HTMLButtonElement);

    await vi.waitFor(() => expect(onScheduled).toHaveBeenCalledWith('Deletion scheduled.'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
