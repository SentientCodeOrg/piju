import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { GALA } from '@piju/core/view/__tests__/world';
import { append } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import { readNote } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { richBox, richValue } from '../../rich/__tests__/richTest';
import { Notes, PRESENCE_EVERY, writeFreshNote, type DesktopNote, type NoteDraft } from '../Notes';
import { localDb, ownEverything } from './fixture';
import '../../../../../resources/js/lang/en.js';

/** C (D5): presence and fresh text — the one row, never a sync. */
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
// `alone` is a note window, which pings only while it is the window in front; jsdom never is.
beforeEach(() => { vi.spyOn(document, 'hasFocus').mockReturnValue(true); });

type Request = { method: string; path: string; body?: { editing: boolean; since: string | null } };

const THEIRS = {
  success: true, editors: [{ id: 2, name: 'Ana', client: 'web' }],
  updated_at: '2026-10-02T10:00:00+00:00', updated_by: 2, updated_by_name: 'Ana',
  title: 'Running order v2', body: 'Doors at eight.',
};

async function draw(answer: Record<string, unknown>, options: { queued?: boolean; draft?: NoteDraft; gate?: Promise<void> } = {}) {
  const db = await localDb();
  await ownEverything(db);
  if (options.queued) await append(db, { tenantId: GALA, type: 'note.update', args: { note_id: 700, body: 'Typed.' } });
  const scope = { tenantId: GALA, spaceId: 10 };
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
  const prose = { people: [], wiki: new Map(), links: async () => [] };
  const pings: Request[] = [];
  const transport = vi.fn(async (request: Request) => {
    if (request.path.endsWith('/presence')) { pings.push(request); await options.gate; }
    return { status: 200, headers: {}, body: request.path.endsWith('/presence') ? answer : { success: true } };
  });
  const taken = vi.fn();
  const first = (await readNote(db, GALA, 10, 700))!;

  // The host's own part: write the one row, re-read the note (DesktopWork's revision bump).
  function Host() {
    const [selected, setSelected] = useState<DesktopNote>(first);
    return <Notes alone db={db} data={data} folders={folders} selectedId={700} selected={selected} transport={transport as never}
      online labels={workLabels()} prose={prose as never} onCommand={vi.fn(async () => true)} onSelect={() => {}} draft={options.draft}
      takeFresh={async fresh => {
        taken(fresh);
        const took = await writeFreshNote(db, fresh);
        if (took) setSelected((await readNote(db as Db, GALA, 10, 700))!);
        return took;
      }} />;
  }

  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  render(<Host />);
  const box = await richBox('Note');
  return { db, box, pings, taken };
}

async function beat(): Promise<void> {
  await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
}

const stored = async (db: Db) => db.get<{ title: string; body: string; updated_at: string }>('select title, body, updated_at from notes where tenant_id = ? and id = 700', [GALA]);

it('a clean, unfocused box takes their text from the one row, and the chip names them', async () => {
  const { db, box, pings, taken } = await draw(THEIRS);
  await beat();

  await waitFor(() => expect(richValue(box)).toBe('Doors at eight.'));
  expect(pings[0].body).toEqual({ editing: false, since: '2026-09-04T09:00:00+00:00' });
  expect(taken).toHaveBeenCalledTimes(1);
  expect(await stored(db)).toEqual({ title: 'Running order v2', body: 'Doors at eight.', updated_at: THEIRS.updated_at });
  expect(screen.getByTestId<HTMLInputElement>('notes-pane-title-input').value).toBe('Running order v2');
  expect(screen.getByTestId('notes-pane-editor-0').textContent).toContain('Ana is editing');

  // Adopted: the next ping asks from their `updated_at`.
  await beat();
  await waitFor(() => expect(pings.at(-1)?.body?.since).toBe(THEIRS.updated_at));
});

it('a focused note keeps its text, says so neutrally, and asks from what it was told while held', async () => {
  const { db, box, pings, taken } = await draw(THEIRS);
  // jsdom focuses no contenteditable; the heading is the same "editing" (the box is asked first).
  const heading = screen.getByTestId<HTMLInputElement>('notes-pane-title-input');
  heading.focus();
  await beat();

  await waitFor(() => expect(screen.getByTestId('notes-pane-state').textContent).toBe('This note was changed elsewhere — it updates when you leave it.'));
  expect(pings.at(-1)?.body?.editing).toBe(true);
  expect(taken).not.toHaveBeenCalled();
  expect(richValue(box)).toBe('Doors at seven.');
  expect((await stored(db))?.body).toBe('Doors at seven.');

  await beat();
  await waitFor(() => expect(pings.at(-1)?.body?.since).toBe(THEIRS.updated_at));

  heading.blur();
  await beat();
  await waitFor(() => expect(richValue(box)).toBe('Doors at eight.'));
  expect(pings.at(-1)?.body).toEqual({ editing: false, since: '2026-09-04T09:00:00+00:00' });
  expect(screen.getByTestId('notes-pane-state').textContent).toBe('');
});

it('a dirty box (a held draft) keeps its text and shows the line', async () => {
  const { box, taken } = await draw({ ...THEIRS, updated_by: null, updated_by_name: null }, { draft: { body: 'Doors at nine.', base: 'Doors at seven.' } });
  await beat();

  await waitFor(() => expect(screen.getByTestId('notes-pane-state').textContent).toBe('Somebody saved changes — yours will be kept as a copy.'));
  expect(taken).not.toHaveBeenCalled();
  expect(richValue(box)).toBe('Doors at nine.');
});

it("this note's edit still queued: the row is not written and the line shows", async () => {
  const { db, taken } = await draw(THEIRS, { queued: true });
  const before = await stored(db);
  await beat();

  await waitFor(() => expect(screen.getByTestId('notes-pane-state').textContent).toContain('Ana saved changes'));
  expect(taken).toHaveBeenCalledTimes(1);
  expect(await stored(db)).toEqual(before);
});

it('text the pane already holds (its own save) is adopted: nothing is written', async () => {
  const own = { success: true, editors: [], updated_at: '2026-10-02T11:00:00+00:00', updated_by: 1, updated_by_name: 'Me', title: 'Running order', body: 'Doors at seven.' };
  const { db, box, pings, taken } = await draw(own);
  const before = await stored(db);
  await beat();
  await waitFor(() => expect(pings).toHaveLength(1));
  await beat();

  await waitFor(() => expect(pings.at(-1)?.body?.since).toBe(own.updated_at));
  expect(taken).not.toHaveBeenCalled();
  expect(richValue(box)).toBe('Doors at seven.');
  expect(await stored(db)).toEqual(before);
  expect(screen.queryByTestId('notes-pane-editor-0')).toBeNull();
});

it('the same person saving on another device refreshes this clean pane', async () => {
  const { box } = await draw({ ...THEIRS, editors: [], updated_by: 1, updated_by_name: 'Me', body: 'Typed on my phone.' });
  await beat();
  await waitFor(() => expect(richValue(box)).toBe('Typed on my phone.'));
});

it('writeFreshNote is one guarded statement: never over a newer row, never while an edit is queued', async () => {
  const db = await localDb();
  const fresh = { tenantId: GALA, id: 700, title: 'T', body: 'B', updatedAt: '2026-10-02T10:00:00+00:00', updatedBy: 2 };
  expect(await writeFreshNote(db, { ...fresh, updatedAt: '2026-09-01T00:00:00+00:00' })).toBe(false);
  await append(db, { tenantId: GALA, type: 'note.update', args: { note_id: 700, body: 'Typed.' } });
  expect(await writeFreshNote(db, fresh)).toBe(false);
  expect(await writeFreshNote(db, { ...fresh, id: 701 })).toBe(true);
  expect(await db.get('select body, updated_at from notes where tenant_id = ? and id = 701', [GALA])).toEqual({ body: 'B', updated_at: fresh.updatedAt });
});

it('a note window not in front sends nothing; coming to the front pings', async () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  const { pings } = await draw(THEIRS);
  await beat();
  expect(pings).toHaveLength(0);

  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  act(() => { window.dispatchEvent(new Event('focus')); });
  await waitFor(() => expect(pings).toHaveLength(1));
});

it('a pane focused while the ping was in the air is not written', async () => {
  let open!: () => void;
  const { db, taken } = await draw(THEIRS, { gate: new Promise<void>(resolve => { open = resolve; }) });
  await beat();
  screen.getByTestId<HTMLInputElement>('notes-pane-title-input').focus();
  await act(async () => { open(); });

  await waitFor(() => expect(screen.getByTestId('notes-pane-state').textContent).not.toBe(''));
  expect(taken).not.toHaveBeenCalled();
  expect((await stored(db))?.body).toBe('Doors at seven.');
});

it('a focus inside the note body says "editing" too, not only the heading', async () => {
  const { box, pings } = await draw({ ...THEIRS, title: undefined, body: undefined });
  const inside = document.createElement('button');
  box.appendChild(inside);
  inside.focus();
  await beat();

  await waitFor(() => expect(pings.at(-1)?.body?.editing).toBe(true));
});
