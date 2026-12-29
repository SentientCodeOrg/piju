import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { GALA } from '@piju/core/view/__tests__/world';
import { follow } from '../rich/links';
import { readNote } from '../screens/localProjection';
import { localDb, ownEverything } from '../views/__tests__/fixture';

/** A note link's "Open": `note.html`'s side of the relay, with main played by the test. */
const calls = vi.hoisted(() => [] as { event: string; method?: string; args?: unknown[]; title?: unknown }[]);
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
const main = vi.hoisted(() => ({ content: null as null | Record<string, unknown>, presence: null as null | Record<string, unknown> }));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, { event, payload }: { event: string; payload: { method?: string; args?: unknown[]; nonce?: number; title?: unknown } }) => {
    // Everything to main goes through Rust's `note_emit`; main answers as `chrome/noteWindows.ts` does.
    expect(command).toBe('note_emit');
    calls.push({ event, method: payload.method, args: payload.args, title: payload.title });
    if (event === 'note:ask') setTimeout(() => heard.get('note:content')!({ payload: main.content }));
    // "Open as post-it" is answered only once the window has closed (main closes it first).
    // The presence ping (D5) is answered by `main.presence`, once a test sets it.
    const presence = payload.method === 'transport' && (payload.args?.[0] as { path?: string } | undefined)?.path?.endsWith('/presence') && main.presence;
    if (event === 'note:call' && payload.method !== 'postit') setTimeout(() => heard.get('note:reply')!({ payload: { nonce: payload.nonce, value: presence ? { status: 200, body: main.presence } : payload.method === 'image' ? `asset://localhost/${payload.args?.[0]}` : null } }));
  },
}));
const win = vi.hoisted(() => ({
  label: 'note-0-701',
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }));
const said = (event: string) => calls.filter(one => one.event === event);
const asked = (method: string) => calls.filter(one => one.method === method).map(one => one.args);

beforeAll(async () => {
  win.label = `note-${GALA}-701`;
  const db = await localDb();
  await ownEverything(db);
  const scope = { tenantId: GALA, spaceId: 10 };
  const selected = (await readNote(db, GALA, 10, 701))!;
  selected.body = `${selected.body}\n\n![hall](/attachments/5/preview)`;
  selected.backlinks = [{ kind: 'note', title: 'Ideas', url: '/notes/702/open', id: 702, tenantId: GALA, spaceId: 10 } as typeof selected.backlinks[number]];
  main.content = {
    selected, data: await allNotes(db, scope), folders: await noteFoldersFor(db, scope),
    people: [], wiki: [], online: true, locked: false, look: { theme: 'light', accent: 'indigo' },
  };
  document.body.innerHTML = '<div id="root"></div>';
  await (await import('../noteWindow')).started;
});

describe('a note in its own window', () => {
  it("draws main's Notes pane for the note main pushed, alone, and is titled with it", async () => {
    const title = await screen.findByTestId('notes-pane-title-input');
    expect((title as HTMLInputElement).value).toBe('Committee, 2 Sep');
    expect(document.querySelector('[data-testid="notes-list"]')).toBeNull();
    expect(said('note:ask')).toHaveLength(1);
    await waitFor(() => expect(said('note:title').at(-1)?.title).toBe('Committee, 2 Sep'));
  });

  it('an attachment image in the prose is asked of main and drawn from its answer (phase I)', async () => {
    const img = await waitFor(() => { const found = document.querySelector<HTMLImageElement>('img[src="/attachments/5/preview"]'); if (!found) throw new Error('no image yet'); return found; });
    await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/5'));
    expect(asked('image')).toContainEqual([5]);
  });

  it("an edit goes to main as main's own command", async () => {
    const title = screen.getByTestId('notes-pane-title-input');
    fireEvent.change(title, { target: { value: 'Committee' } });
    fireEvent.blur(title);
    await waitFor(() => expect(asked('command')).toEqual([[{ type: 'note.update', tenantId: GALA, noteId: 701, edits: { title: 'Committee' } }]]));
  });

  it("an in-app link, and the editor's Open link and Open as post-it, all go to main", async () => {
    follow('/notes/702/open');
    window.open('/t/6');
    window.TasksNotePostIt!.show(702);
    await waitFor(() => expect(asked('link')).toEqual([['note', 702], ['task', 6]]));
    expect(asked('postit')).toEqual([[702]]);
  });

  it("a fork main reports is said in the window, in the reader's words (notes D3)", async () => {
    heard.get('note:forked')!({ payload: {} });
    expect(await screen.findByText('Someone else changed this note. Your version was saved as a copy.')).toBeTruthy();
  });

  it('"Linked from" opens that note where any note link goes: its own window', async () => {
    const before = asked('link').length;
    fireEvent.click(await screen.findByRole('link', { name: /Ideas/ }));
    await waitFor(() => expect(asked('link').slice(before)).toEqual([['note', 702]]));
  });

  it("the box's Attach asks main to pick and upload into this note (A1)", async () => {
    const box = screen.getByTestId(/-note-rich$/).querySelector('[data-rich]') as HTMLElement;
    expect(box.getAttribute('data-rich-uploads')).toBe('inline');
    await waitFor(() => expect(box.parentElement!.querySelector('[data-rich-wired="1"]')).not.toBeNull());
    fireEvent.click(box.querySelector('[data-insert-pick="attach"]')!);
    await waitFor(() => expect(asked('pickUpload')).toEqual([[false]]));
  });

  it("somebody else's newer text goes to main as the one row to write (notes D5)", async () => {
    main.presence = { success: true, editors: [], updated_at: '2026-10-02T10:00:00+00:00', updated_by: 2, updated_by_name: 'Ana', title: 'Committee v2', body: 'Their words.' };
    (document.activeElement as HTMLElement | null)?.blur?.();
    const front = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(asked('fresh')).toContainEqual([{ tenantId: GALA, id: 701, title: 'Committee v2', body: 'Their words.', updatedAt: '2026-10-02T10:00:00+00:00', updatedBy: 2 }]));
    main.presence = null;
    front.mockRestore();
  });

  it('a close lets the last writes land, then says so — never waiting on an "Open as post-it" main answers after it', async () => {
    window.TasksNotePostIt!.show(701);
    const started = Date.now();
    await heard.get('tauri://close-requested')!({ payload: null });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(said('note:closed')).toHaveLength(1);
    expect(document.querySelector('[data-testid="notes-pane-title-input"]')).toBeNull();
  });

  it('collab P8 review S3: a close waits (3 s at most) while a live box has edits Node has not acknowledged', async () => {
    const box = document.createElement('div');
    box.setAttribute('data-rich-room', '');
    box.setAttribute('data-rich-unsynced', '');
    document.body.append(box);
    const before = said('note:closed').length;
    const started = Date.now();
    await heard.get('tauri://close-requested')!({ payload: null });
    expect(Date.now() - started).toBeGreaterThanOrEqual(2900);
    expect(said('note:closed')).toHaveLength(before + 1);
    box.remove();
  });
});
