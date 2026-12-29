import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { entries } from '@piju/core/store/queue';
import type { Db, SqlValue } from '@piju/core/store/db';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import type { NotePostItApi, PostItPort } from '../../../../../resources/js/web/notePostIt/index';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { flush, listenForQuit, quit } from '../../platform/quit';
import { ModalLayer } from '../shared';
import { richBox, typeRich } from '../../rich/__tests__/richTest';
import { localDb, showNotesOnHome, TODAY } from './fixture';
import { notePostItLabels } from '@piju/ui/generated/note-postit';
import { applyLocale } from '../../locale';

const exits = vi.hoisted(() => [] as unknown[][]);
let atExit: () => Promise<unknown> = async () => undefined;
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string) => { if (command === 'app_exit') exits.push(await atExit() as unknown[]); },
}));
const heard = vi.hoisted(() => new Map<string, () => void>());
let listening: Promise<unknown> = Promise.resolve();
vi.mock('@tauri-apps/api/event', () => ({
  // A sign-out closes the quick window (`quickRelay.ts`).
  emitTo: async () => {},
  // Main's `locale-changed` (B3, `locale.ts`).
  emit: async () => {},
  listen: async (event: string, handler: () => void) => { await listening; heard.set(event, handler); return () => {}; },
}));

const A = 'app.postits:account-1';

/** N1 of `dev-docs/2026-09-24-desktop-post-its.md`: the web's post-it, fed and saved by this device. */
async function home({ profile = 'account-1', prepare, locked = false, wrap = db => db }: {
  profile?: string; prepare?(db: Db): Promise<unknown>; locked?: boolean; wrap?(db: Db): Db;
} = {}) {
  const db = await localDb();
  await showNotesOnHome(db);
  await prepare?.(db);
  const view = render(<DesktopWork db={wrap(db)} profileId={profile} today={TODAY} online={false} mutationsLocked={locked} />);
  const notes = await screen.findByTestId('home-card-notes');
  await waitFor(() => expect(window.TasksNotePostIt).toBeDefined());
  return {
    db, press: (title: string) => fireEvent.click(within(notes).getByText(title)),
    again: (props: { db?: Db; profileId?: string; syncedAt?: string | null; mutationsLocked?: boolean }) => view.rerender(
      <DesktopWork db={wrap(db)} profileId={profile} today={TODAY} online={false} {...props} />),
    unmount: () => view.unmount(),
  };
}
const port = () => (window as unknown as { PijuPostItPort: PostItPort }).PijuPostItPort;

const box = (id: number) => document.querySelectorAll<HTMLElement>(`[data-postit="${id}"]`);
const opened = (id: number) => waitFor(() => { expect(box(id)).toHaveLength(1); return box(id)[0]; }, { timeout: 10_000 });
const updates = async (db: Db) => (await entries(db, GALA)).filter(one => one.type === 'note.update').map(one => one.args);
const desk = (key: string) => JSON.parse(localStorage.getItem(key) ?? '{}');

beforeEach(() => { localStorage.clear(); exits.length = 0; });

describe('in-app post-its', () => {
  it('opens from Home offline, and a pause queues one note.update', async () => {
    const { db, press } = await home();
    press('Running order');
    typeRich(await richBox('Note'), 'Doors at eight.');
    await waitFor(async () => expect(await updates(db)).toEqual([{ note_id: 700, body: 'Doors at eight.' }]), { timeout: 5000 });
    expect(desk(A)[700]).toMatchObject({ open: true });
  });

  it('⌘Q while typing loses nothing: the flush reaches the queue before the app exits', async () => {
    const { db, press } = await home();
    press('Running order');
    typeRich(await richBox('Note'), 'Doors at nine.');
    atExit = () => updates(db);

    await quit();

    expect(exits).toEqual([[{ note_id: 700, body: 'Doors at nine.' }]]);
  });

  it("main.tsx's wiring answers Rust's app:quit by flushing, then exiting", async () => {
    const { db, press } = await home();
    press('Running order');
    typeRich(await richBox('Note'), 'Doors at eleven.');
    atExit = () => updates(db);
    heard.clear();
    await listenForQuit();

    heard.get('app:quit')!();

    await waitFor(() => expect(exits).toEqual([[{ note_id: 700, body: 'Doors at eleven.' }]]));
  });

  it('says a Quit listener that could not be installed', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    listening = Promise.reject(new Error('no ipc'));
    await listenForQuit();
    listening = Promise.resolve();
    expect(said).toHaveBeenCalled();
    said.mockRestore();
  });

  it("a profile switch writes A's last pause into A's database before it can close", async () => {
    // A's database refuses everything once closed, as `runtime.ts`'s owned one does — and, from
    // the switch on, answers a turn later, as the native one does across IPC.
    let closed = false;
    let slow = false;
    const shut = <T,>(work: () => Promise<T>) => (slow ? new Promise(resolve => setTimeout(resolve, 5)) : Promise.resolve())
      .then(() => (closed ? Promise.reject(new Error('This profile is closed.')) : work()));
    let guarded: Db | null = null;
    const wrap = (db: Db): Db => (guarded ??= {
      run: (sql, params) => shut(() => db.run(sql, params)), all: (sql, params) => shut(() => db.all(sql, params)),
      get: (sql, params) => shut(() => db.get(sql, params)), exec: sql => shut(() => db.exec(sql)),
      tx: work => shut(() => db.tx(work)), alone: statements => shut(() => db.alone(statements)), close: () => db.close(),
    });
    const { db, press, unmount } = await home({ wrap });
    press('Running order');
    typeRich(await richBox('Note'), 'Doors at midnight.');
    slow = true;
    // A switch or a sign-out: `runtime.ts` says 'loading', so A's screen goes before B's comes.
    unmount();

    // `runtime.ts`'s closeActive(): the flushers, then the close.
    await flush();
    closed = true;
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(await updates(db)).toEqual([{ note_id: 700, body: 'Doors at midnight.' }]);
  });

  it('a read-only board gives prose and no rename', async () => {
    const { press } = await home({ prepare: db => db.run("insert into space_roles (tenant_id, space_id, role) values (?, 10, 'viewer')", [GALA]) });
    press('Running order');
    const paper = await opened(700);
    expect(paper.querySelector('[data-postit-rename]')).toBeNull();
    expect(paper.querySelector('[data-postit-title]')!.getAttribute('role')).toBeNull();
    expect(paper.querySelector('[data-rich]')).toBeNull();
    expect(paper.querySelector('.tasks-postit-readonly')).not.toBeNull();
  });

  it('a relaunch restores the desk, and a note a pull took away is forgotten', async () => {
    localStorage.setItem(A, JSON.stringify({
      700: { x: 120, y: 90, shaded: false, open: true },
      999: { x: 10, y: 10, shaded: false, open: true },
    }));
    await home();
    await opened(700);
    await waitFor(() => expect(Object.keys(desk(A))).toEqual(['700']));
  });

  it("a host replaced in place still puts A's pause into A's database, never B's", async () => {
    const { db, press, again } = await home();
    press('Running order');
    typeRich(await richBox('Note'), 'Doors at one.');
    const next = await localDb();
    act(() => { again({ db: next, profileId: 'account-2' }); });
    await flush();
    expect(await updates(db)).toEqual([{ note_id: 700, body: 'Doors at one.' }]);
    expect(await updates(next)).toEqual([]);
  });

  it('a restore before the first pull opens the desk once the pull lands', async () => {
    localStorage.setItem(A, JSON.stringify({ 700: { x: 120, y: 90, shaded: false, open: true } }));
    let row: Record<string, SqlValue> | null = null;
    const { db, again } = await home({ prepare: async db => {
      row = await db.get<Record<string, SqlValue>>('select * from notes where tenant_id = ? and id = 700', [GALA]);
      await db.run('delete from notes where tenant_id = ? and id = 700', [GALA]);
      await db.run('delete from cursors');
    } });
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(box(700)).toHaveLength(0);
    expect(desk(A)[700]).toMatchObject({ open: true });

    await db.run(`insert into notes (${Object.keys(row!).join(', ')}) values (${Object.keys(row!).map(() => '?').join(', ')})`, Object.values(row!));
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (?, 'c', 1)", [GALA]);
    again({ syncedAt: '2026-09-05T09:00:00Z' });

    await opened(700);
  });

  it('a note is gone only once every workspace it could be in has been pulled', async () => {
    localStorage.setItem(A, JSON.stringify({ 999: { x: 10, y: 10, shaded: false, open: true } }));
    await home({ prepare: db => db.run("insert into workspaces (tenant_id, name) values (99, 'Not pulled yet')") });
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(Object.keys(desk(A))).toEqual(['999']);
  });

  it('a card read under one profile never lands under the next, and a box keeps its own desk', async () => {
    const { press, again } = await home();
    press('Running order');
    await opened(700);
    const next = await localDb();
    const late = port().card(701);
    again({ db: next, profileId: 'account-2' });
    expect(await late).toBeNull();
    expect(port().storeKey!(700)).toBe(A);
    expect(port().storeKey!()).toBe('app.postits:account-2');
  });

  it('while writes are locked a post-it is read-only, and it is writable again once they are not', async () => {
    const { press, again } = await home({ locked: true });
    press('Running order');
    const paper = await opened(700);
    expect(paper.querySelector('[data-rich]')).toBeNull();
    again({ mutationsLocked: false });
    await waitFor(() => expect(box(700)[0]?.querySelector('[data-rich-wired="1"]')).toBeTruthy(), { timeout: 10_000 });
  });

  it("each box pastes with its own board's names and notes", async () => {
    const exec = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    await home({ prepare: db => db.run(
      "insert into notes (tenant_id, id, space_id, title, body, rank, updated_at) values (?, 710, 20, 'Studio note', '', 'z', '2026-09-10T09:00:00+00:00')", [STUDIO]) });
    const wired = (inside: string) => waitFor(() => {
      const found = [...document.querySelectorAll<HTMLElement>('[data-rich-wired="1"]')].find(one => (one.closest('[data-postit]')?.getAttribute('data-postit') ?? 'pane') === inside);
      if (!found) throw new Error(`${inside} not wired yet`);
      return found;
    }, { timeout: 10_000 });
    // The pane on a Gala note (its own RichBox), and a Studio note's post-it over it.
    act(() => window.TasksNotePostIt!.show(701));
    box((await opened(701), 701))[0].querySelector<HTMLElement>('a.tasks-postit-button')!.click();
    const pane = await wired('pane');
    act(() => window.TasksNotePostIt!.show(710));
    const studio = await wired('710');
    const paste = async (input: HTMLElement) => {
      fireEvent.focusIn(input);
      await new Promise(resolve => setTimeout(resolve, 0));
      exec.mockClear();
      fireEvent.paste(input, { clipboardData: { getData: (type: string) => (type === 'text/plain' ? '[[Ideas]]' : '') } });
      return String((exec.mock.calls[0] as unknown[] | undefined)?.[2]);
    };

    expect(await paste(studio)).not.toContain('702');
    expect(await paste(pane)).toContain('702');
    expect(await paste(studio)).not.toContain('702');
  });

  it('a second press raises the open one rather than drawing another', async () => {
    const { press } = await home();
    press('Running order');
    await opened(700);
    press('Committee, 2 Sep');
    await opened(701);
    press('Running order');
    await waitFor(() => expect(document.activeElement).toBe(box(700)[0]));
    expect(box(700)).toHaveLength(1);
    expect(Number(box(700)[0].style.zIndex)).toBeGreaterThan(Number(box(701)[0].style.zIndex));
  });

  it("profile B neither restores profile A's desk nor writes over it", async () => {
    localStorage.setItem(A, JSON.stringify({ 700: { x: 120, y: 90, shaded: false, open: true } }));
    const { press } = await home({ profile: 'account-2' });
    press('Committee, 2 Sep');
    await opened(701);
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(box(700)).toHaveLength(0);
    expect(Object.keys(desk('app.postits:account-2'))).toEqual(['701']);
    expect(desk(A)).toEqual({ 700: { x: 120, y: 90, shaded: false, open: true } });
  });

  it('a note still waiting for its id opens in the pane, never as a post-it', async () => {
    const { press } = await home({ prepare: db => db.run(
      "insert into notes (tenant_id, id, space_id, title, body, rank, updated_at) values (?, -5, 10, 'Written on a train', 'x', 'z', '2026-09-10T09:00:00+00:00')", [GALA]) });
    press('Written on a train');
    expect(await screen.findByTestId('notes-surface')).toBeTruthy();
    expect(document.querySelector('[data-postit]')).toBeNull();
  });

  it("a refused press flashes through the desktop's flash, never window.TasksFlash", async () => {
    const say = vi.fn();
    (window as unknown as { TasksFlash?: unknown }).TasksFlash = { say };
    const { db, press } = await home();
    await db.run('delete from notes where tenant_id = ? and id = 701', [GALA]);
    press('Committee, 2 Sep');
    expect(await within(await screen.findByTestId('desktop-flash-host')).findByText('That note could not be opened.')).toBeTruthy();
    expect(say).not.toHaveBeenCalled();
    delete (window as unknown as { TasksFlash?: unknown }).TasksFlash;
  });

  it("the row menu offers it, and the editor's link row opens one (window.TasksNotePostIt is published)", async () => {
    const { press } = await home({ prepare: db => db.run("update notes set body = '[the minutes](/notes/701/open) ![plan](/attachments/9/preview)' where tenant_id = ? and id = 700", [GALA]) });
    fireEvent.click(document.querySelector('[data-note-row="702"] [data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Open as post-it'));
    await opened(702);

    press('Running order');
    const input = await waitFor(() => {
      const wired = box(700)[0]?.querySelector<HTMLElement>('[data-rich-wired="1"]');
      if (!wired) throw new Error('not wired yet');
      return wired;
    }, { timeout: 10_000 });
    // The CSP loads no attachment: the editor draws the bundled stand-in, as `RichBox` does.
    expect(input.querySelector('img')!.getAttribute('srcset')).toBeTruthy();
    fireEvent.click(input.querySelector('a')!);
    const row = document.querySelector<HTMLElement>('[data-postit="700"] [data-rich-link-postit]')!;
    expect(row.hidden).toBe(false);
    fireEvent.click(row);
    await opened(701);
  });

  it("the post-it's Open note opens the pane, which takes the post-it down, flushed, and offers none for it", async () => {
    const { db, press } = await home();
    press('Running order');
    typeRich(await richBox('Note'), 'Doors at ten.');
    // Never two editors of one note, not even for one commit: the post-it is down before the pane is drawn.
    let both = false;
    const api = window.TasksNotePostIt as unknown as NotePostItApi;
    const shut = api.shut;
    api.shut = id => { both ||= box(700).length > 0 && document.querySelector('[data-note-live="700"]') !== null; shut(id); };
    const out = new MouseEvent('click', { bubbles: true, cancelable: true });
    box(700)[0].querySelector('a.tasks-postit-button')!.dispatchEvent(out);
    expect(out.defaultPrevented).toBe(true);
    expect(await screen.findByTestId('notes-surface')).toBeTruthy();
    await waitFor(() => expect(box(700)).toHaveLength(0));
    await waitFor(() => expect(document.querySelector('[data-note-live="700"]')).not.toBeNull());
    api.shut = shut;
    expect(both).toBe(false);
    expect(desk(A)[700]).toMatchObject({ open: false });
    // A card read while the pane opened on it refuses rather than racing it.
    expect(await port().card(700)).toBeNull();
    await waitFor(async () => expect(await updates(db)).toEqual([{ note_id: 700, body: 'Doors at ten.' }]));
    // Typed since the last autosave — not yet on the wire.
    typeRich(await richBox('Note'), 'Doors at ten. And more.');
    fireEvent.click(document.querySelector('[data-note-row="700"] [data-note-menu-open]')!);
    const menu = await screen.findByTestId('note-menu');
    expect(within(menu).getByLabelText('Open note')).toBeTruthy();
    // ⚠️ OWNER DECISION 2026-09-25: offered now, even for the row this pane is
    // writing — pressing it closes the pane first (flushed), so the pane and
    // the post-it never hold the note together, not even for a moment.
    const postit = within(menu).getByLabelText('Open as post-it');
    fireEvent.click(postit);
    // The latest typed text reaches the database before the post-it opens.
    await waitFor(async () => expect(await updates(db)).toEqual([
      { note_id: 700, body: 'Doors at ten.' },
      // Based on what the pane opened with (D3): the post-it's save.
      { note_id: 700, body: 'Doors at ten. And more.', title: 'Running order', base: { body: 'Doors at ten.' } },
    ]));
    await waitFor(() => expect(document.querySelector('[data-note-live="700"]')).toBeNull());
    const paper = await opened(700);
    expect(paper.textContent).toContain('And more.');
  });

  it('the layer sits below the row menus, the search and Quick add modals, and every confirm', () => {
    const css = readFileSync('../../resources/css/shared/postit.css', 'utf8');
    const menus = readFileSync('src/views/RowMenus.tsx', 'utf8');
    const desktop = readFileSync('src/styles.css', 'utf8');
    const layer = Number(/\.tasks-postits \{[^}]*z-index: (\d+)/.exec(css)![1]);
    const portal = Number(/createPortal\(<div style=\{\{ position: 'relative', zIndex: (\d+) \}\}/.exec(menus)![1]);
    const modal = Number(/\.app-modal-backdrop \{[^}]*z-index: (\d+)/.exec(desktop)![1]);
    expect(layer).toBeLessThan(portal);
    // Both are children of <body>'s own stacking context, and the layer comes later: a tie is the layer's.
    expect(layer).toBeLessThan(modal);
    // Every confirm is `ModalLayer`: on <body> itself, so no page's RNW stacking context holds it under the layer.
    render(<div style={{ position: 'relative', zIndex: 0 }}><ModalLayer labels={workLabels()} onCancel={() => {}}>x</ModalLayer></div>);
    const confirm = screen.getByTestId('desktop-delete-host');
    expect(confirm.parentElement).toBe(document.body);
    expect(Number(getComputedStyle(confirm).zIndex)).toBeGreaterThan(layer);
  });
});

describe('the post-it card and the locale (B2)', () => {
  it("a card's words follow the loaded locale, not the one at import", async () => {
    await home();
    try {
      await applyLocale('it');
      expect((await port().card(700))?.labels).toEqual(notePostItLabels.it);
      await applyLocale('en');
      expect((await port().card(700))?.labels).toEqual(notePostItLabels.en);
    } finally { await applyLocale('en'); }
  });
});

// Phase I: a post-it's box draws an attachment image from the board's prose, `srcset` only.
it("a post-it's editor draws an attachment image for real", async () => {
  const { mountEditor } = await import('../PostIts');
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  const body = '![hall](/attachments/5/preview)';
  const editor = mountEditor(panel, {
    id: 9, title: 'x', body, canWrite: true, openUrl: '/notes/9/open', spaceName: null, saveUrl: '',
    noteHtml: '<p><img src="/attachments/5/preview" alt="hall" /></p>', richLabels: {}, postitColour: null, defaultPostitColour: null,
  } as unknown as Parameters<typeof mountEditor>[1], {
    people: [], wiki: new Map(), links: async () => [], image: async id => `asset://localhost/${id}`,
  });
  const img = await waitFor(() => { const found = panel.querySelector('img'); if (!found) throw new Error('no image yet'); return found; });
  await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/5'));
  expect(img.getAttribute('src')).toBe('/attachments/5/preview');
  editor.unwire();
  panel.remove();
});
