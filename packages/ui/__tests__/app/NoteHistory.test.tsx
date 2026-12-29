/**
 * `NoteHistory` and `useNoteHistory` (D2): props and callbacks only — the
 * port is the host's transport, faked here.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NoteHistory, useNoteHistory, type NoteHistoryPort } from '../../components/app/NoteHistory';

const LABELS = { title: 'History', empty: 'No earlier versions yet.', restore: 'Restore this version', close: 'Close' };
const ROWS = [
  { id: 9, written_by_name: 'Ada', written_at: '01/10/2026 09:00', preview: 'Newer words' },
  { id: 8, written_by_name: null, written_at: '30/09/2026 18:00', preview: 'Older words' },
];

function Host({ port, canRestore = true }: { port: NoteHistoryPort<string>; canRestore?: boolean }) {
  const history = useNoteHistory(port);

  return (
    <>
      <button type="button" onClick={() => history.open(41)}>open</button>
      {history.noteId !== null && (
        <NoteHistory
          versions={history.versions}
          selectedId={history.selected?.id ?? null}
          selected={history.selected?.shown == null ? null : <p data-testid="shown">{history.selected.shown}</p>}
          canRestore={canRestore}
          busy={history.busy}
          labels={LABELS}
          onSelect={history.select}
          onRestore={history.restore}
          onClose={history.close}
        />
      )}
    </>
  );
}

async function flush(): Promise<void> {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

function port(over: Partial<NoteHistoryPort<string>> = {}): NoteHistoryPort<string> {
  return {
    list: vi.fn(async () => ROWS),
    show: vi.fn(async (_note: number, id: number) => `body of ${id}`),
    restore: vi.fn(async () => true),
    ...over,
  };
}

describe('NoteHistory', () => {
  it('lists newest first with the writer, shows a picked version, restores it and closes', async () => {
    const fake = port();
    render(<Host port={fake} />);

    fireEvent.click(screen.getByText('open'));
    await flush();
    expect(fake.list).toHaveBeenCalledWith(41);
    expect(screen.getByText('01/10/2026 09:00 · Ada')).toBeTruthy();
    expect(screen.getByText('30/09/2026 18:00')).toBeTruthy();
    expect(screen.queryByTestId('note-history-restore')).toBeNull();

    fireEvent.click(screen.getByTestId('note-history-row-8'));
    await flush();
    expect(fake.show).toHaveBeenCalledWith(41, 8);
    expect(screen.getByTestId('shown').textContent).toBe('body of 8');

    fireEvent.click(screen.getByTestId('note-history-restore'));
    await flush();
    expect(fake.restore).toHaveBeenCalledWith(41, 8);
    expect(screen.queryByTestId('note-history')).toBeNull();
  });

  it('says so when there is nothing yet', async () => {
    render(<Host port={port({ list: vi.fn(async () => []) })} />);
    fireEvent.click(screen.getByText('open'));
    await flush();
    expect(screen.getByText(LABELS.empty)).toBeTruthy();
  });

  it('a viewer reads a version but gets no Restore', async () => {
    render(<Host port={port()} canRestore={false} />);
    fireEvent.click(screen.getByText('open'));
    await flush();
    fireEvent.click(screen.getByTestId('note-history-row-9'));
    await flush();
    expect(screen.getByTestId('shown').textContent).toBe('body of 9');
    expect(screen.queryByTestId('note-history-restore')).toBeNull();
  });

  it('a refused restore keeps the panel open and the button live again', async () => {
    const fake = port({ restore: vi.fn(async () => false) });
    render(<Host port={fake} />);
    fireEvent.click(screen.getByText('open'));
    await flush();
    fireEvent.click(screen.getByTestId('note-history-row-9'));
    await flush();
    fireEvent.click(screen.getByTestId('note-history-restore'));
    await flush();
    expect(screen.getByTestId('note-history')).toBeTruthy();
    expect(screen.getByTestId('note-history-restore').getAttribute('aria-disabled')).not.toBe('true');
  });
});
