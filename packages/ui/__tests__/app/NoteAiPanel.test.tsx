/**
 * `NoteAiPanel`, `useNoteAi` and `noteAiMenu` (D6): props and callbacks only —
 * the port is the host's transport, faked here.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NoteAiPanel, noteAiMenu, REPHRASE_MODES, useNoteAi, type NoteAiPort, type NoteAiState } from '../../components/app/NoteAiPanel';

async function flush(): Promise<void> {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

function Host({ port, save }: { port: NoteAiPort; save: (state: NoteAiState) => Promise<boolean> }) {
  const ai = useNoteAi(port);

  return (
    <>
      <button type="button" onClick={() => ai.start(41, 'summary')}>summarise</button>
      <button type="button" onClick={() => ai.start(41, 'rewrite', 'shorten')}>rewrite</button>
      {ai.state !== null && (
        <NoteAiPanel
          title="Summarise"
          state={ai.state}
          busy={ai.busy}
          working="Reading the note…"
          actions={[{ label: 'Insert at top', onPress: () => ai.act(save) }]}
          closeLabel="Close"
          onClose={ai.close}
        />
      )}
    </>
  );
}

describe('NoteAiPanel', () => {
  it('waits, shows the proposal, and only the reader\'s press writes — then closes', async () => {
    const port = { ask: vi.fn(async () => ({ text: 'Short.', base: 'Long body' })) };
    const save = vi.fn(async () => true);
    render(<Host port={port} save={save} />);

    fireEvent.click(screen.getByText('summarise'));
    expect(screen.getByTestId('note-ai-working')).toBeTruthy();
    expect(port.ask).toHaveBeenCalledWith(41, 'summary', undefined);
    await flush();

    expect(screen.getByTestId('note-ai-text').textContent).toBe('Short.');
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Insert at top'));
    await flush();

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ noteId: 41, answer: { text: 'Short.', base: 'Long body' } }));
    expect(screen.queryByTestId('note-ai')).toBeNull();
  });

  it('says the server\'s refusal and offers no action', async () => {
    const port = { ask: vi.fn(async () => { throw new Error('Rewriting would have changed a link.'); }) };
    render(<Host port={port} save={vi.fn(async () => true)} />);

    fireEvent.click(screen.getByText('rewrite'));
    await flush();

    expect(port.ask).toHaveBeenCalledWith(41, 'rewrite', 'shorten');
    expect(screen.getByTestId('note-ai-error').textContent).toBe('Rewriting would have changed a link.');
    expect(screen.queryByText('Insert at top')).toBeNull();
  });

  it('drops an answer to an ask that was replaced or closed', async () => {
    const answers: Array<(value: { text: string; base: string }) => void> = [];
    const port = { ask: vi.fn(() => new Promise<{ text: string; base: string }>(resolve => { answers.push(resolve); })) };
    render(<Host port={port} save={vi.fn(async () => true)} />);

    fireEvent.click(screen.getByText('summarise'));
    fireEvent.click(screen.getByText('rewrite'));
    answers[0]({ text: 'Stale.', base: '' });
    await flush();
    expect(screen.queryByTestId('note-ai-text')).toBeNull();
    expect(screen.getByTestId('note-ai-working')).toBeTruthy();

    fireEvent.click(screen.getByText('Close'));
    answers[1]({ text: 'Late.', base: '' });
    await flush();

    expect(screen.queryByTestId('note-ai')).toBeNull();
  });
});

describe('noteAiMenu', () => {
  const acts = { summarise: vi.fn(), rewrite: vi.fn(), makeTasks: vi.fn() };
  const words = (key: string) => key;

  it('offers nothing without the notes switch', () => {
    expect(noteAiMenu(undefined, true, words, acts)).toBeUndefined();
    expect(noteAiMenu({ notes: false, tasks: true }, true, words, acts)).toBeUndefined();
  });

  it('needs both switches for Make tasks and edit rights for Rewrite', () => {
    const viewer = noteAiMenu({ notes: true, tasks: false }, false, words, acts);
    expect(viewer?.summarise?.label).toBe('note_ai_summarise');
    expect(viewer?.rewrite).toBeUndefined();
    expect(viewer?.makeTasks).toBeUndefined();

    const editor = noteAiMenu({ notes: true, tasks: true }, true, words, acts);
    expect(editor?.makeTasks?.label).toBe('note_ai_make_tasks');
    expect(editor?.rewrite?.modes.map(mode => mode.key)).toEqual([...REPHRASE_MODES]);
    expect(editor?.rewrite?.modes[0].label).toBe('rephrase_improve');
  });
});
