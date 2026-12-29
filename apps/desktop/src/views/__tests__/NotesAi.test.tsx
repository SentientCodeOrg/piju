import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { GALA } from '@piju/core/view/__tests__/world';
import { readNote } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { richBox } from '../../rich/__tests__/richTest';
import { Notes } from '../Notes';
import { localDb, ownEverything } from './fixture';
import '../../../../../resources/js/lang/en.js';

/** D6: AI on the open note — online only, drawn from the note workspace's switches, every answer a proposal. */
afterEach(cleanup);

type Request = { method: string; path: string; body?: unknown };

async function draw(extra: Record<string, unknown>, switches = { notes: true, tasks: true }, reply: { status: number; body: unknown } = { status: 200, body: { success: true, text: 'The gist.', base: 'Stored.' } }) {
  const db = await localDb();
  await ownEverything(db);
  const scope = { tenantId: GALA, spaceId: 10 };
  const selected = (await readNote(db, GALA, 10, 700))!;
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
  const prose = { people: [], wiki: new Map(), links: async () => [] };
  const sent: Request[] = [];
  const transport = vi.fn(async (request: Request) => {
    sent.push(request);
    if (request.path.endsWith('/ai')) return { status: 200, headers: {}, body: { success: true, ...switches } };
    if (request.path.includes('/ai/')) return { ...reply, headers: {} };
    return { status: 200, headers: {}, body: { success: true } };
  });
  const onCommand = vi.fn(async () => true);
  const element = (more: Record<string, unknown>) => <Notes alone db={db} data={data} folders={folders} selectedId={700} selected={selected} transport={transport as never}
    labels={workLabels()} prose={prose as never} onCommand={onCommand} onSelect={() => {}} {...extra} {...more} />;
  const view = render(element({}));
  await richBox('Note');
  return { sent, onCommand, selected, redraw: (more: Record<string, unknown>) => view.rerender(element(more)) };
}

it('summarises on a press, writes nothing until Insert, then saves above the text with the answer\'s base', async () => {
  const onChanged = vi.fn();
  const { sent, onCommand } = await draw({ online: true, onChanged });

  fireEvent.click(await screen.findByLabelText('AI'));
  fireEvent.click(screen.getByText('Summarise'));
  await waitFor(() => expect(screen.getByTestId('notes-ai-text').textContent).toBe('The gist.'));
  expect(sent.find(one => one.path.includes('/ai/'))).toMatchObject({ method: 'POST', path: '/api/v1/notes/700/ai/summary' });
  expect(onCommand).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText('Insert at top'));
  await waitFor(() => expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({
    type: 'note.update', tenantId: GALA, noteId: 700, edits: { body: 'The gist.\n\nStored.' }, from: { body: 'Stored.' },
  })));
  await waitFor(() => expect(screen.queryByTestId('notes-ai')).toBeNull());
  expect(onChanged).toHaveBeenCalled();
});

it('rewrites with the chosen mode and says a refusal in the server\'s words', async () => {
  const { sent } = await draw({ online: true }, { notes: true, tasks: false },
    { status: 422, body: { success: false, error: 'changed_links', message: 'Rewriting would have changed a link.' } });

  fireEvent.click(await screen.findByLabelText('AI'));
  fireEvent.click(screen.getByText('Rewrite'));
  fireEvent.click(screen.getByText('Shorten'));
  await waitFor(() => expect(screen.getByTestId('notes-ai-error').textContent).toBe('Rewriting would have changed a link.'));
  expect(sent.find(one => one.path.includes('/ai/'))).toMatchObject({ path: '/api/v1/notes/700/ai/rewrite', body: { mode: 'shorten' } });
  expect(screen.queryByText('Replace')).toBeNull();
});

it('Make tasks needs both switches, and seeds Plan with AI with the body and the note\'s board', async () => {
  const onMakeTasks = vi.fn();
  const { selected } = await draw({ online: true, onMakeTasks });

  fireEvent.click(await screen.findByLabelText('AI'));
  fireEvent.click(screen.getByText('Make tasks from this note'));
  await waitFor(() => expect(onMakeTasks).toHaveBeenCalledWith({ text: selected.body ?? '', spaceId: 10, tenantId: GALA }));
  cleanup();

  await draw({ online: true, onMakeTasks }, { notes: true, tasks: false });
  fireEvent.click(await screen.findByLabelText('AI'));
  expect(screen.queryByText('Make tasks from this note')).toBeNull();
});

it('draws no AI offline, or with the notes switch off', async () => {
  const online = await draw({ online: true });
  await screen.findByLabelText('AI');
  online.redraw({ online: false });
  expect(screen.queryByLabelText('AI')).toBeNull();
  cleanup();

  const { sent } = await draw({ online: false });
  expect(sent.some(one => one.path.endsWith('/ai'))).toBe(false);
  expect(screen.queryByLabelText('AI')).toBeNull();
  cleanup();

  const second = await draw({ online: true }, { notes: false, tasks: true });
  await waitFor(() => expect(second.sent.some(one => one.path.endsWith('/ai'))).toBe(true));
  expect(screen.queryByLabelText('AI')).toBeNull();
});
