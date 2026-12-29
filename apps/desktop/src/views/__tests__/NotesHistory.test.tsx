import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { GALA } from '@piju/core/view/__tests__/world';
import { readNote } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { richBox } from '../../rich/__tests__/richTest';
import { append } from '@piju/core/store/queue';
import { Notes } from '../Notes';
import { localDb, ownEverything } from './fixture';
import '../../../../../resources/js/lang/en.js';
import { flash } from '../../chrome/FlashHost';

vi.mock('../../chrome/FlashHost', async importOriginal => ({
  ...await importOriginal<typeof import('../../chrome/FlashHost')>(),
  flash: vi.fn(),
}));

/** H (D2): History is online-only, reads through the API and restores, then asks for a pull. */
afterEach(cleanup);

type Request = { method: string; path: string; body?: unknown };

async function draw(extra: Record<string, unknown>, queued = false) {
  const db = await localDb();
  await ownEverything(db);
  if (queued) await append(db, { tenantId: GALA, type: 'note.update', args: { note_id: 700, body: 'Typed.' } });
  const scope = { tenantId: GALA, spaceId: 10 };
  const selected = (await readNote(db, GALA, 10, 700))!;
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
  const prose = { people: [], wiki: new Map(), links: async () => [] };
  const sent: Request[] = [];
  const transport = vi.fn(async (request: Request) => {
    sent.push(request);
    if (request.path.endsWith('/versions')) return { status: 200, headers: {}, body: { success: true, versions: [{ id: 5, written_by_name: 'Ada', written_at: 'yesterday', preview: 'Older words' }] } };
    if (request.path.endsWith('/versions/5')) return { status: 200, headers: {}, body: { success: true, title: 'Running order', body: '**Older words**', html: '' } };
    return { status: 200, headers: {}, body: { success: true, body: '**Older words**' } };
  });
  render(<Notes alone db={db} data={data} folders={folders} selectedId={700} selected={selected} transport={transport as never}
    labels={workLabels()} prose={prose as never} onCommand={vi.fn(async () => true)} onSelect={() => {}} {...extra} />);
  await richBox('Note');
  return { sent };
}

it('reads the versions, draws the picked one as prose, restores it and asks for a pull', async () => {
  const onChanged = vi.fn();
  const { sent } = await draw({ online: true, onChanged });

  fireEvent.click(screen.getByTestId('notes-pane-more-toggle'));
  fireEvent.click(screen.getByLabelText('History'));
  fireEvent.click(await screen.findByTestId('notes-history-row-5'));
  await waitFor(() => expect(screen.getByTestId('notes-history-selected').querySelector('strong')?.textContent).toBe('Older words'));
  expect(sent.filter(one => one.path.includes('versions')).map(one => `${one.method} ${one.path}`)).toEqual(['GET /api/v1/notes/700/versions', 'GET /api/v1/notes/700/versions/5']);
  // The note's own editor is still mounted beside the panel.
  expect(document.querySelector('[data-rich]')).not.toBeNull();

  fireEvent.click(screen.getByTestId('notes-history-restore'));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(sent.at(-1)).toMatchObject({ method: 'POST', path: '/api/v1/notes/700/versions/5/restore' });
  await waitFor(() => expect(screen.queryByTestId('notes-history')).toBeNull());
});

it('draws no History offline', async () => {
  await draw({ online: false });
  expect(screen.queryByLabelText('History')).toBeNull();
});

it("refuses to restore while this note's own edit is still queued", async () => {
  const onChanged = vi.fn();
  const { sent } = await draw({ online: true, onChanged }, true);

  fireEvent.click(screen.getByTestId('notes-pane-more-toggle'));
  fireEvent.click(screen.getByLabelText('History'));
  fireEvent.click(await screen.findByTestId('notes-history-row-5'));
  await waitFor(() => expect(screen.getByTestId('notes-history-restore').getAttribute('aria-disabled')).not.toBe('true'));
  fireEvent.click(screen.getByTestId('notes-history-restore'));

  // The push is woken, then (≤ 5 s) the restore is refused — never sent.
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByTestId('notes-history-restore').getAttribute('aria-disabled')).not.toBe('true'), { timeout: 7000 });
  expect(sent.some(one => one.path.endsWith('/restore'))).toBe(false);
  expect(flash).toHaveBeenCalledWith('Syncing…', 'warning');
}, 10000);
