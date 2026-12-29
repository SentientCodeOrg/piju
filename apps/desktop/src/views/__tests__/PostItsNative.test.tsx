import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claim, entries, HELD, waiting } from '@piju/core/store/queue';
import { createNote } from '@piju/core/actions/write';
import type { Db, SqlValue } from '@piju/core/store/db';
import { GALA } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../../screens/DesktopWork';
import { flush, quit } from '../../platform/quit';
import { createTaskActions } from '../../actions/commands';
import { adoptNoteWithin, forkNoteWithin } from '@piju/core/store/apply';
import { openNewNote } from '../PostIts';
import { closeNoteWindows, openNoteWindow } from '../../chrome/noteWindows';
import { publishLook, publishedLook } from '../../look';
import { setImageSource } from '../../rich/images';
import { localDb, showNotesOnHome, TODAY } from './fixture';

/** N2 of `dev-docs/2026-09-24-desktop-post-its.md`: main's side of D4 — it owns the database, windows ask. */
(globalThis as { isTauri?: boolean }).isTauri = true;
const opens = vi.hoisted(() => [] as Record<string, unknown>[]);
/** `postit_open` held (a test releases it), or refused. */
const opening = vi.hoisted(() => ({ gate: null as null | Promise<void>, refuse: false }));
const exits = vi.hoisted(() => [] as unknown[]);
/** What happened when, across post-its and note windows. */
const order = vi.hoisted(() => [] as string[]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: Record<string, unknown>) => {
    if (command === 'postit_open') {
      opens.push(args);
      order.push(`postit_open:${args.id}`);
      await opening.gate;
      if (opening.refuse) throw new Error('No window for you.');
    }
    if (command === 'app_exit') exits.push(await snapshot.db?.());
    if (command === 'note_open') order.push(`note_open:${args.id}`);
  },
}));
const sent = vi.hoisted(() => [] as { target: string; event: string; payload: Record<string, unknown>; queued?: Promise<unknown> }[]);
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
/** What main's queue held the moment a reply left: the ack must come after the commit. */
const snapshot = vi.hoisted(() => ({ db: null as null | (() => Promise<unknown>) }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
  emitTo: async (target: string, event: string, payload: Record<string, unknown>) => {
    sent.push({ target, event, payload, queued: event === 'postit:reply' ? snapshot.db?.() : undefined });
    order.push(`${event}:${target}`);
    // A note window (`noteWindow.tsx`): told to close, it closes and says so.
    if (event === 'note:close') { const [, tenant, id] = target.split('-'); setTimeout(() => heard.get('note:closed')?.({ payload: { tenant: Number(tenant), id: Number(id) } })); }
    // The window as `postit.ts` is: a flush writes its last pause — a save that
    // arrives only after the flush — and it closes once that save is acked.
    if (event === 'postit:flush') {
      setTimeout(() => heard.get('postit:save')!({ payload: { tenant: payload.tenant, id: payload.id, nonce: 99, edits: { body: 'Last words.' } } }), 30);
    }
    if (event === 'postit:reply' && payload.nonce === 99) setTimeout(() => heard.get('postit:closed')!({ payload: { tenant: payload.tenant, id: payload.id } }));
  },
}));
const shown = vi.hoisted(() => [] as string[]);
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({
  show: async () => { shown.push('show'); },
  setFocus: async () => { shown.push('focus'); },
}) }));

const LABEL = `postit-${GALA}-702`;
const updates = async (db: Db) => (await entries(db, GALA)).filter(one => one.type === 'note.update').map(one => one.args);
const to = (event: string) => sent.filter(one => one.event === event);
const window_ = (event: string, payload: Record<string, unknown>) => heard.get(event)!({ payload: { tenant: GALA, id: 702, ...payload } });

async function home(prepare?: (db: Db) => Promise<unknown>, profile = 'account-1', wrap: (db: Db) => Db = db => db) {
  const db = await localDb();
  await showNotesOnHome(db);
  await prepare?.(db);
  snapshot.db = () => updates(db);
  const view = render(<DesktopWork db={wrap(db)} profileId={profile} today={TODAY} online={false} />);
  await screen.findByTestId('home-card-notes');
  await waitFor(() => expect(window.TasksNotePostIt).toBeDefined());
  await waitFor(() => expect(heard.has('postit:save')).toBe(true));
  return {
    db, unmount: () => view.unmount(),
    again: (props: { syncedAt?: string; db?: Db; profileId?: string; mutationsLocked?: boolean }) => view.rerender(<DesktopWork db={wrap(db)} profileId={profile} today={TODAY} online={false} {...props} />),
    /** `DesktopRoot`'s keyed remount (a language switch): a fresh tree over the same profile. */
    remount: (key: string) => view.rerender(<DesktopWork key={key} db={wrap(db)} profileId={profile} today={TODAY} online={false} />),
  };
}

async function popOut() {
  fireEvent.click(document.querySelector('[data-note-row="702"] [data-note-menu-open]')!);
  fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Open as post-it'));
  await waitFor(() => expect(opens.length).toBeGreaterThan(0));
}

beforeEach(() => { localStorage.clear(); order.length = 0; opens.length = 0; sent.length = 0; opening.gate = null; opening.refuse = false; });
// Every window closed, as a profile closing closes them: the next test's host starts with none.
afterEach(() => Promise.all([flush(), closeNoteWindows()]));

describe('native post-its, main side', () => {
  it("a note's window and its post-it never hold it together: each opening takes the other down first", async () => {
    await home();
    await popOut();
    order.length = 0;
    await openNoteWindow({ tenantId: GALA, id: 702 });
    expect(order.indexOf(`postit:flush:${LABEL}`)).toBeGreaterThan(-1);
    expect(order.indexOf(`postit:flush:${LABEL}`)).toBeLessThan(order.indexOf('note_open:702'));

    order.length = 0;
    opens.length = 0;
    await popOut();
    expect(order.indexOf(`note:close:note-${GALA}-702`)).toBeGreaterThan(-1);
    expect(order.indexOf(`note:close:note-${GALA}-702`)).toBeLessThan(order.indexOf('postit_open:702'));
  });

  it('a window asked for while a post-it of the note is still on its way wins: the post-it never opens', async () => {
    await home();
    window.TasksNotePostIt!.show(702);
    await openNoteWindow({ tenantId: GALA, id: 702 });
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(order).toContain('note_open:702');
    expect(opens).toEqual([]);
  });

  it('the note menu pops one out; the window is answered its card, and nothing unasked-for is', async () => {
    const { db } = await home();
    // Not popped out yet: a window naming this pair is dropped.
    await window_('postit:save', { nonce: 1, edits: { body: 'Sneaked in.' } });
    await window_('postit:ask', {});
    expect(sent.filter(one => one.event.startsWith('postit:'))).toEqual([]);

    await popOut();
    expect(opens).toEqual([{ tenant: GALA, id: 702, x: null, y: null, w: 320, h: 240, onTop: false, focused: true }]);
    await window_('postit:ask', {});
    await waitFor(() => expect(to('postit:content')).toHaveLength(1));
    const [answer] = to('postit:content');
    expect(answer.target).toBe(LABEL);
    expect(answer.payload).toMatchObject({ tenant: GALA, id: 702, shaded: false, onTop: false, card: { spec: { id: 702, canWrite: true } } });
    expect(await updates(db)).toEqual([]);
    // No in-app box beside it.
    expect(document.querySelector('[data-postit="702"]')).toBeNull();
  });

  it("a window's attachment images are resolved by main and re-sent once drawable (phase I)", async () => {
    setImageSource(async (tenantId, id) => (id === 5 ? `asset://localhost/${tenantId}/5` : null));
    try {
      const { again } = await home(db => db.run('update notes set body = ? where id = 702', ['![a](/attachments/5/preview) ![b](/attachments/6/preview)']));
      await popOut();
      await window_('postit:ask', {});
      await waitFor(() => expect(to('postit:content').at(-1)?.payload.images).toEqual({ 5: `asset://localhost/${GALA}/5`, 6: '' }));
      // Read-only (writes held): the card's own HTML keeps the attachment an image for the window to draw.
      again({ mutationsLocked: true });
      await waitFor(() => expect((to('postit:content').at(-1)?.payload.card as { spec: { canWrite: boolean } }).spec.canWrite).toBe(false));
      expect((to('postit:content').at(-1)?.payload.card as { spec: { noteHtml: string } }).spec.noteHtml).toContain('<img src="/attachments/5/preview"');
    } finally {
      setImageSource(null);
    }
  });

  it("a window's edit is queued in main, and acked only once it is in", async () => {
    await home();
    await popOut();
    await window_('postit:save', { nonce: 7, edits: { body: 'Doors at eight.', canWrite: true } });
    await waitFor(() => expect(to('postit:reply')).toHaveLength(1));
    const [reply] = to('postit:reply');
    expect(reply).toMatchObject({ target: LABEL, payload: { tenant: GALA, id: 702, nonce: 7, refused: null } });
    expect(await reply.queued).toEqual([{ note_id: 702, body: 'Doors at eight.' }]);
  });

  it("a window's save carries the body it was edited from; a fork moves the window onto the copy, never the original's later opens (notes D3)", async () => {
    const { db } = await home();
    await popOut();
    await window_('postit:save', { nonce: 7, edits: { body: 'Doors at eight.' }, base: 'Doors at seven.' });
    await waitFor(() => expect(to('postit:reply')).toHaveLength(1));
    expect(await to('postit:reply')[0].queued).toEqual([{ note_id: 702, body: 'Doors at eight.', base: { body: 'Doors at seven.' } }]);

    await db.run('delete from queue');
    await db.tx(() => forkNoteWithin(db, GALA, 702, { note_id: 9002, title: 'Copy', folder_id: null }, 'Doors at eight.', { title: 'Theirs', body: 'Doors at nine.' }));
    await window_('postit:save', { nonce: 8, edits: { body: 'Doors at eight, sharp.' }, base: 'Doors at eight.' });
    await waitFor(async () => expect(await updates(db)).toEqual([{ note_id: 9002, body: 'Doors at eight, sharp.', base: { body: 'Doors at eight.' } }]));

    // The original is a note of its own again: opening it opens IT — the copy's window, which holds
    // its label, comes down first with its last words — and that window's saves are the original's.
    await popOut();
    await waitFor(() => expect(to('postit:flush')).toHaveLength(1));
    await waitFor(() => expect(opens).toHaveLength(2));
    await db.run('delete from queue');
    await window_('postit:save', { nonce: 9, edits: { body: 'On the original.' } });
    await waitFor(async () => expect(await updates(db)).toEqual([{ note_id: 702, body: 'On the original.' }]));
  });

  it("the card wears the note's own colour and the reader's default; a pick, and a clear, are queued as the note's", async () => {
    const was = publishedLook();
    publishLook({ ...was, postitColour: 'green' });
    try {
      const { db } = await home(db => db.run('update notes set postit_colour = ? where tenant_id = ? and id = 702', ['pink', GALA]));
      await popOut();
      await window_('postit:ask', {});
      await waitFor(() => expect(to('postit:content')).toHaveLength(1));
      const { card } = to('postit:content')[0].payload as { card: { spec: object; labels: { colourDefault: string } } };
      expect(card.spec).toMatchObject({ postitColour: 'pink', defaultPostitColour: 'green' });
      // `NotePostItChrome::labels()`'s own sentence: the default named as this reader's.
      expect(card.labels.colourDefault).toBe('Default (Green)');

      await window_('postit:save', { nonce: 8, edits: { postit_colour: 'blue' } });
      await waitFor(() => expect(to('postit:reply')).toHaveLength(1));
      expect(await to('postit:reply')[0].queued).toEqual([{ note_id: 702, postit_colour: 'blue' }]);
      expect(await db.get('select postit_colour from notes where tenant_id = ? and id = 702', [GALA])).toEqual({ postit_colour: 'blue' });
      // Null is "the reader's default"; a name the server would refuse never leaves.
      await window_('postit:save', { nonce: 9, edits: { postit_colour: null } });
      await window_('postit:save', { nonce: 10, edits: { postit_colour: 'plaid', body: 'Kept.' } });
      await waitFor(() => expect(to('postit:reply')).toHaveLength(3));
      expect((await updates(db)).slice(1)).toEqual([{ note_id: 702, postit_colour: null }, { note_id: 702, body: 'Kept.' }]);
    } finally {
      publishLook(was);
    }
  });

  it('a pull re-sends what changed; a note the pull took away closes its window and forgets its spot', async () => {
    const { db, again } = await home();
    await popOut();
    await window_('postit:ask', {});
    await waitFor(() => expect(to('postit:content')).toHaveLength(1));

    again({ syncedAt: '2026-09-05T09:00:00Z' });
    await new Promise(resolve => setTimeout(resolve, 200));
    // Nothing changed: nothing re-sent.
    expect(to('postit:content')).toHaveLength(1);

    await db.run("update notes set body = 'Pulled.' where tenant_id = ? and id = 702", [GALA]);
    again({ syncedAt: '2026-09-05T09:01:00Z' });
    await waitFor(() => expect(to('postit:content')).toHaveLength(2));
    expect(to('postit:content')[1].payload).toMatchObject({ card: { spec: { body: 'Pulled.' } } });

    window_('postit:geometry', { x: 10, y: 20, w: 300, h: 200, shaded: false, onTop: true });
    await db.run('delete from notes where tenant_id = ? and id = 702', [GALA]);
    again({ syncedAt: '2026-09-05T09:02:00Z' });
    await waitFor(() => expect(to('postit:flush')).toEqual([expect.objectContaining({ target: LABEL, payload: { tenant: GALA, id: 702 } })]));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('desktop.postits.native:account-1') ?? '{}')).toEqual({}));
    await waitFor(() => expect(to('postit:reply')).toHaveLength(1));
    // Closed: its pair is no longer answered.
    sent.length = 0;
    await window_('postit:ask', {});
    expect(sent.filter(one => one.event.startsWith('postit:'))).toEqual([]);
  });

  it('Float on top and the spot are kept per note, and a reopen hands them back', async () => {
    await home();
    await popOut();
    window_('postit:geometry', { x: 10, y: 20, w: 300, h: 200, shaded: true, onTop: true });
    expect(JSON.parse(localStorage.getItem('desktop.postits.native:account-1')!)).toEqual({ [`${GALA}:702`]: { x: 10, y: 20, w: 300, h: 200, shaded: true, onTop: true, open: true } });
    opens.length = 0;
    await popOut();
    expect(opens).toEqual([{ tenant: GALA, id: 702, x: 10, y: 20, w: 300, h: 200, onTop: true, focused: true }]);
    await window_('postit:ask', {});
    await waitFor(() => expect(to('postit:content').at(-1)!.payload).toMatchObject({ shaded: true, onTop: true }));
  });

  it("a quit (or a profile closing) waits for each window's LAST save — one sent after the flush — and its close", async () => {
    const { db } = await home();
    await popOut();
    await flush();
    expect(to('postit:flush')).toEqual([expect.objectContaining({ target: LABEL, payload: { tenant: GALA, id: 702 } })]);
    expect(await updates(db)).toEqual([{ note_id: 702, body: 'Last words.' }]);
    sent.length = 0;
    await window_('postit:save', { nonce: 2, edits: { body: 'Too late.' } });
    expect(sent.filter(one => one.event.startsWith('postit:'))).toEqual([]);
  });

  it('"Open note" from a window shows main, which may be hidden in the tray, before focusing it', async () => {
    await home();
    await popOut();
    shown.length = 0;
    await window_('postit:follow', { href: '/notes/702/open' });
    await waitFor(() => expect(shown).toEqual(['show', 'focus']));
  });

  it("Quit goes through the same flush: its windows' last saves land, then the app exits", async () => {
    await home();
    await popOut();
    await quit();
    expect(exits).toEqual([[{ note_id: 702, body: 'Last words.' }]]);
    exits.length = 0;
  });

  it("a roll-up or a pin is the window's own: a pull with no change to the note re-sends nothing", async () => {
    const { again } = await home();
    await popOut();
    await window_('postit:ask', {});
    await waitFor(() => expect(to('postit:content')).toHaveLength(1));
    window_('postit:geometry', { x: 10, y: 20, w: 300, h: 200, shaded: true, onTop: true });
    again({ syncedAt: '2026-09-05T09:00:00Z' });
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(to('postit:content')).toHaveLength(1);
  });

  it("the window follows main's look, and every change of it", async () => {
    await home();
    await popOut();
    await window_('postit:ask', {});
    await waitFor(() => expect(to('postit:content')[0]?.payload).toMatchObject({ look: publishedLook() }));
    const was = publishedLook();
    publishLook({ ...was, theme: 'dark' });
    expect(to('postit:look')).toEqual([expect.objectContaining({ target: LABEL, payload: { tenant: GALA, id: 702, look: { ...was, theme: 'dark' } } })]);
    publishLook(was);
  });

  it('a note deleted here, offline, takes its window down and forgets its spot', async () => {
    const { db } = await home();
    await popOut();
    window_('postit:geometry', { x: 10, y: 20, w: 300, h: 200, shaded: false, onTop: false });
    await createTaskActions({ db, locked: () => false, today: TODAY }).execute({ type: 'note.delete', tenantId: GALA, noteId: 702 });
    await waitFor(() => expect(to('postit:flush')).toEqual([expect.objectContaining({ target: LABEL })]));
    expect(JSON.parse(localStorage.getItem('desktop.postits.native:account-1')!)).toEqual({});
  });

  it('"Open as post-it" on another note inside a window opens that note\'s own window', async () => {
    await home();
    await popOut();
    opens.length = 0;
    window_('postit:open', { other: 701 });
    await waitFor(() => expect(opens).toEqual([expect.objectContaining({ tenant: GALA, id: 701 })]));
    expect(document.querySelector('[data-note-live]')).toBeNull();
  });

  it('every opener goes to the native window, however narrow main is: the press, the menu and the editor\'s link row share one route', async () => {
    const wide = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 600, configurable: true });
    try {
      await home();
      // The press on Home.
      fireEvent.click(within(screen.getByTestId('home-card-notes')).getByText('Running order'));
      await waitFor(() => expect(opens).toEqual([expect.objectContaining({ tenant: GALA, id: 700 })]));
      // The menu (its gate is not the width here either).
      await popOut();
      // The editor's link row calls `TasksNotePostIt.show`: the same route. A second show raises, never doubles.
      window.TasksNotePostIt!.show(702);
      await waitFor(() => expect(opens.map(one => one.id)).toEqual([700, 702, 702]));
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(document.querySelector('[data-postit]')).toBeNull();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: wide, configurable: true });
    }
  });

  it("an earlier build's in-app desk is popped out once — never again beside its window — and a gone note forgotten", async () => {
    localStorage.setItem('app.postits:account-1', JSON.stringify({
      702: { x: 10, y: 10, shaded: false, open: true },
      999: { x: 10, y: 10, shaded: false, open: true },
    }));
    const { again } = await home();
    await waitFor(() => expect(opens).toEqual([expect.objectContaining({ tenant: GALA, id: 702 })]));
    const desk = () => JSON.parse(localStorage.getItem('app.postits:account-1')!);
    await waitFor(() => expect(desk()[702]).toMatchObject({ open: false }));
    // 999 is in no row of a pulled workspace: gone, forgotten.
    await waitFor(() => expect(desk()[999]).toBeUndefined());
    again({ syncedAt: '2026-09-05T09:00:00Z' });
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(opens.map(one => one.id)).toEqual([702]);
    expect(document.querySelector('[data-postit]')).toBeNull();
  });

  it('B3: a language switch puts the windows away and its remount reopens exactly the open ones, where they were, taking no focus', async () => {
    const { remount } = await home();
    await popOut();
    window_('postit:geometry', { x: 10, y: 20, w: 300, h: 200, shaded: false, onTop: true });
    window.TasksNotePostIt!.show(701);
    await waitFor(() => expect(opens.map(one => one.id)).toEqual([702, 701]));
    heard.get('postit:closed')!({ payload: { tenant: GALA, id: 701 } });
    // The switch's flush (`runtime.ts`'s `switchLocale`), then the keyed remount.
    await flush();
    opens.length = 0;
    remount('it');
    await waitFor(() => expect(opens).toEqual([{ tenant: GALA, id: 702, x: 10, y: 20, w: 300, h: 200, onTop: true, focused: false }]));
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(opens.map(one => one.id)).toEqual([702]);
  });

  describe('N4: restore on relaunch', () => {
    const desk = (profile = 'account-1') => JSON.parse(localStorage.getItem(`desktop.postits.native:${profile}`) ?? '{}');
    const closedByReader = (id: number) => heard.get('postit:closed')!({ payload: { tenant: GALA, id } });

    it('a quit then a relaunch reopens exactly the windows that were up — not one the reader closed — and takes no focus', async () => {
      const first = await home();
      await popOut();
      window.TasksNotePostIt!.show(700);
      window.TasksNotePostIt!.show(701);
      await waitFor(() => expect(opens.map(one => one.id)).toEqual([702, 700, 701]));
      closedByReader(701);
      expect(desk()[`${GALA}:701`]).toEqual({ open: false });
      // ⌘Q: every window put away, still marked up.
      await flush();
      expect(desk()[`${GALA}:702`]).toMatchObject({ open: true });
      expect(desk()[`${GALA}:700`]).toMatchObject({ open: true });
      first.unmount();

      opens.length = 0;
      await home();
      await waitFor(() => expect(opens.map(one => one.id).sort()).toEqual([700, 702]));
      expect(opens.every(one => one.focused === false)).toBe(true);
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(opens).toHaveLength(2);
    });

    it('a note deleted — a tombstone pulled while the app was shut — is forgotten, never reopened', async () => {
      localStorage.setItem('desktop.postits.native:account-1', JSON.stringify({
        [`${GALA}:999`]: { x: 1, y: 1, w: 300, h: 200, open: true },
        [`${GALA}:702`]: { x: 1, y: 1, w: 300, h: 200, open: true },
      }));
      await home();
      await waitFor(() => expect(opens.map(one => one.id)).toEqual([702]));
      await waitFor(() => expect(Object.keys(desk())).toEqual([`${GALA}:702`]));
    });

    it("a note not synced yet waits for the pull, then opens", async () => {
      localStorage.setItem('desktop.postits.native:account-1', JSON.stringify({ [`${GALA}:702`]: { open: true } }));
      let row: Record<string, SqlValue> | null = null;
      const { db, again } = await home(async db => {
        row = await db.get<Record<string, SqlValue>>('select * from notes where tenant_id = ? and id = 702', [GALA]);
        await db.run('delete from notes where tenant_id = ? and id = 702', [GALA]);
        await db.run('delete from cursors');
      });
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(opens).toEqual([]);
      // Kept: not gone, just not here yet.
      expect(desk()[`${GALA}:702`]).toEqual({ open: true });
      await db.run(`insert into notes (${Object.keys(row!).join(', ')}) values (${Object.keys(row!).map(() => '?').join(', ')})`, Object.values(row!));
      await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (?, 'c', 1)", [GALA]);
      again({ syncedAt: '2026-09-05T09:00:00Z' });
      await waitFor(() => expect(opens.map(one => one.id)).toEqual([702]));
    });

    it("a profile switch puts A's windows away (still up for A) and opens B's", async () => {
      localStorage.setItem('desktop.postits.native:account-2', JSON.stringify({ [`${GALA}:701`]: { open: true } }));
      const a = await home();
      await popOut();
      // `runtime.ts`'s closeActive(): the flushers, then the next profile's screen.
      await flush();
      expect(to('postit:flush')).toEqual([expect.objectContaining({ target: LABEL })]);
      a.unmount();
      opens.length = 0;
      await home(undefined, 'account-2');
      await waitFor(() => expect(opens.map(one => one.id)).toEqual([701]));
      expect(desk('account-1')[`${GALA}:702`]).toMatchObject({ open: true });
    });
  });

  describe("⌃⌥N's new note", () => {
    const made = async (db: Db) => {
      const note = await createTaskActions({ db, locked: () => false, today: TODAY })
        .execute({ type: 'note.create', tenantId: GALA, spaceId: 10, note: { title: 'Untitled note', body: '', folderId: null, hold: true } }) as { seq: number };
      await openNewNote({ tenantId: GALA, id: -note.seq });
      return -note.seq;
    };
    const deletes = async (db: Db) => (await entries(db, GALA)).filter(one => one.type === 'note.delete' || one.type === 'note.create');

    it('opens as a post-it on its local id, told to take the caret; closed empty by the reader, it is deleted — no note left behind', async () => {
      const { db } = await home();
      const local = await made(db);
      expect(local).toBeLessThan(0);
      await waitFor(() => expect(opens).toEqual([expect.objectContaining({ tenant: GALA, id: local, focused: true })]));
      await heard.get('postit:ask')!({ payload: { tenant: GALA, id: local } });
      await waitFor(() => expect(to('postit:content')[0]?.payload).toMatchObject({ tenant: GALA, id: local, made: true }));
      await heard.get('postit:closed')!({ payload: { tenant: GALA, id: local } });
      // The create and the delete of a note never sent: nothing reaches the server.
      await waitFor(async () => expect(await db.get('select 1 as n from notes where tenant_id = ? and id = ?', [GALA, local])).toBeNull());
      expect(await entries(db)).toEqual([]);
      expect(JSON.parse(localStorage.getItem('desktop.postits.native:account-1') ?? '{}')).toEqual({});
    });

    it('closed with something typed, it stays — and keeps its spot, losing only `made`', async () => {
      const { db } = await home();
      const local = await made(db);
      await waitFor(() => expect(opens).toHaveLength(1));
      await heard.get('postit:save')!({ payload: { tenant: GALA, id: local, nonce: 5, edits: { body: 'Call the caterer.' } } });
      await waitFor(() => expect(to('postit:reply')).toHaveLength(1));
      await heard.get('postit:closed')!({ payload: { tenant: GALA, id: local } });
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(await db.get('select body from notes where tenant_id = ? and id = ?', [GALA, local])).toEqual({ body: 'Call the caterer.' });
      expect((await deletes(db)).map(one => one.type)).toEqual(['note.create']);
      // Written in: released, and sent — the create first, at its own seq.
      expect(await waiting(db)).toEqual([GALA]);
      expect((await claim(db, { tenantId: GALA }))?.commands.map(one => one.type)).toEqual(['note.create']);
      const spot = JSON.parse(localStorage.getItem('desktop.postits.native:account-1')!)[`${GALA}:${local}`];
      expect(spot).toMatchObject({ open: false });
      expect(spot).not.toHaveProperty('made');
    });

    it('held while empty: nothing of it is sent, and the workspace\'s other writes still are', async () => {
      const { db } = await home();
      const local = await made(db);
      await waitFor(() => expect(opens).toHaveLength(1));
      expect(await waiting(db)).toEqual([]);
      await createTaskActions({ db, locked: () => false, today: TODAY }).execute({ type: 'note.update', tenantId: GALA, noteId: 702, edits: { body: 'Elsewhere.' } });
      expect((await claim(db, { tenantId: GALA }))?.commands.map(one => one.args)).toEqual([{ note_id: 702, body: 'Elsewhere.' }]);
      // Still on the notes list, still held.
      expect(await db.get('select title from notes where tenant_id = ? and id = ?', [GALA, local])).toEqual({ title: 'Untitled note' });
      expect((await entries(db, GALA)).find(one => one.seq === -local)?.nextAt).toBe(HELD);
    });

    it('left held by a crash with no window coming back, it is cancelled at the next start; one whose window is up is kept for its restore', async () => {
      let gone = 0;
      let kept = 0;
      const { db } = await home(async db => {
        const hold = { spaceId: 10, title: 'Untitled note', body: '', folderId: null, hold: true };
        // Before this run: the module's own load.
        gone = -(await createNote(db, GALA, hold, 1)).seq;
        kept = -(await createNote(db, GALA, hold, 1)).seq;
        localStorage.setItem('desktop.postits.native:account-1', JSON.stringify({ [`${GALA}:${kept}`]: { open: true, made: { title: 'Untitled note', updatedAt: null } } }));
      });
      await waitFor(async () => expect(await db.get('select 1 as n from notes where tenant_id = ? and id = ?', [GALA, gone])).toBeNull());
      expect((await entries(db)).map(one => [-one.seq, one.nextAt])).toEqual([[kept, HELD]]);
      await waitFor(() => expect(opens.map(one => one.id)).toEqual([kept]));
    });

    it('made this run, with no window, a remount (a language switch) leaves it held — the pane may have it open', async () => {
      const { db, remount } = await home();
      const local = -(await createNote(db, GALA, { spaceId: 10, title: 'Untitled note', body: '', folderId: null, hold: true })).seq;
      remount('de');
      await screen.findByTestId('home-card-notes');
      await new Promise(resolve => setTimeout(resolve, 200));
      expect((await entries(db)).map(one => [-one.seq, one.nextAt])).toEqual([[local, HELD]]);
    });

    it('sent, then pulled back with a newer stamp, closed empty, it still goes — judged on what it holds', async () => {
      const { db } = await home();
      const local = await made(db);
      await waitFor(() => expect(opens).toHaveLength(1));
      await db.tx(() => adoptNoteWithin(db, GALA, local, 9001));
      // The pull after the push: the server's copy, same title, empty, newer stamp.
      await db.run("update notes set updated_at = '2026-09-24T10:00:00+00:00' where tenant_id = ? and id = 9001", [GALA]);
      await heard.get('postit:closed')!({ payload: { tenant: GALA, id: local } });
      await waitFor(async () => expect((await entries(db, GALA)).filter(one => one.type === 'note.delete').map(one => one.args)).toEqual([{ note_id: 9001 }]));
    });

    it('sent, then filled on another device, it stays', async () => {
      const { db } = await home();
      const local = await made(db);
      await waitFor(() => expect(opens).toHaveLength(1));
      await db.tx(() => adoptNoteWithin(db, GALA, local, 9001));
      await db.run("update notes set body = 'From the phone', updated_at = '2026-09-24T10:00:00+00:00' where tenant_id = ? and id = 9001", [GALA]);
      await heard.get('postit:closed')!({ payload: { tenant: GALA, id: local } });
      await new Promise(resolve => setTimeout(resolve, 200));
      expect((await entries(db, GALA)).filter(one => one.type === 'note.delete')).toEqual([]);
    });

    it('renamed by the reader and closed with no body, it stays: a name is something written', async () => {
      const { db } = await home();
      const local = await made(db);
      await waitFor(() => expect(opens).toHaveLength(1));
      await heard.get('postit:save')!({ payload: { tenant: GALA, id: local, nonce: 9, edits: { title: 'Agenda' } } });
      await waitFor(() => expect(to('postit:reply')).toHaveLength(1));
      await heard.get('postit:closed')!({ payload: { tenant: GALA, id: local } });
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(await db.get('select title from notes where tenant_id = ? and id = ?', [GALA, local])).toEqual({ title: 'Agenda' });
    });

    it('sent and untouched since it was made, closed empty, it goes', async () => {
      const { db } = await home();
      const local = await made(db);
      await waitFor(() => expect(opens).toHaveLength(1));
      await db.tx(() => adoptNoteWithin(db, GALA, local, 9001));
      await heard.get('postit:closed')!({ payload: { tenant: GALA, id: local } });
      await waitFor(async () => expect((await entries(db, GALA)).filter(one => one.type === 'note.delete').map(one => one.args)).toEqual([{ note_id: 9001 }]));
    });

    it('a note ⌃⌥N did not make is never deleted for being empty', async () => {
      const { db } = await home();
      await db.run("update notes set title = 'Untitled note', body = '' where tenant_id = ? and id = 702", [GALA]);
      await popOut();
      await heard.get('postit:closed')!({ payload: { tenant: GALA, id: 702 } });
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(await db.get('select 1 as n from notes where tenant_id = ? and id = 702', [GALA])).toEqual({ n: 1 });
    });

    it('takes its server id while its window is open: the window keeps its pair, main writes to the real note', async () => {
      const { db, again } = await home();
      const local = await made(db);
      await waitFor(() => expect(opens).toHaveLength(1));
      window_('postit:geometry', { tenant: GALA, id: local, x: 10, y: 20, w: 300, h: 200 });
      await db.tx(() => adoptNoteWithin(db, GALA, local, 9001));
      expect(JSON.parse(localStorage.getItem('desktop.postits.native:account-1')!)).toHaveProperty(`${GALA}:9001`);
      await heard.get('postit:save')!({ payload: { tenant: GALA, id: local, nonce: 6, edits: { body: 'After the push.' } } });
      await waitFor(() => expect(to('postit:reply')).toHaveLength(1));
      expect(await db.get('select body from notes where tenant_id = ? and id = 9001', [GALA])).toEqual({ body: 'After the push.' });
      // A pull re-sends it as the window's pair, now opening the real note.
      again({ syncedAt: '2026-09-05T09:00:00Z' });
      await waitFor(() => expect(to('postit:content').at(-1)?.payload).toMatchObject({
        tenant: GALA, id: local, card: { spec: { id: local, openUrl: '/notes/9001/open', body: 'After the push.' } },
      }));
      // Every opener of the real note — a restore, the editor's link row, another post-it — raises THIS window.
      opens.splice(1);
      window.TasksNotePostIt!.show(9001);
      await heard.get('postit:open')!({ payload: { tenant: GALA, id: local, other: 9001 } });
      await new Promise(resolve => setTimeout(resolve, 300));
      // The first open, then two raises of the same window.
      expect(opens.map(one => [one.tenant, one.id])).toEqual([[GALA, local], [GALA, local], [GALA, local]]);
      expect(opens.slice(1).every(one => one.focused === true)).toBe(true);
      // A restore finds it up (as the real note, marked open) and asks for nothing at all.
      expect(JSON.parse(localStorage.getItem('desktop.postits.native:account-1')!)[`${GALA}:9001`]).toMatchObject({ open: true });
      opens.length = 0;
      again({ syncedAt: '2026-09-05T09:05:00Z' });
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(opens).toEqual([]);
    });

    it('put away (a quit) before its server id came, it restores as the real note', async () => {
      const first = await home();
      const local = await made(first.db);
      await waitFor(() => expect(opens).toHaveLength(1));
      await flush();
      await first.db.tx(() => adoptNoteWithin(first.db, GALA, local, 9001));
      expect(JSON.parse(localStorage.getItem('desktop.postits.native:account-1')!)).toHaveProperty(`${GALA}:9001.open`, true);
      first.unmount();
      opens.length = 0;
      // The relaunch, on the same database.
      render(<DesktopWork db={first.db} profileId="account-1" today={TODAY} online={false} />);
      await waitFor(() => expect(opens.map(one => one.id)).toEqual([9001]));
    });

    it('named by the server while its card was being read: the window is the real note\'s, never an orphan', async () => {
      let hold: (() => void) | null = null;
      let held: Promise<void> | null = null;
      const wrap = (db: Db): Db => new Proxy(db, { get: (target, key) => {
        if (key !== 'get') { const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value; }
        return async (sql: string, params?: unknown[]) => {
          const row = await target.get(sql, params as never);
          // The row is read; the server's id lands before the rest of the card is.
          if (held && /from notes where id = \?/.test(sql)) { const wait = held; held = null; hold!(); await wait; }
          return row;
        };
      } });
      const { db } = await home(undefined, 'account-1', wrap);
      const note = await createTaskActions({ db, locked: () => false, today: TODAY })
        .execute({ type: 'note.create', tenantId: GALA, spaceId: 10, note: { title: 'Untitled note', body: '', folderId: null } }) as { seq: number };
      let release!: () => void;
      held = new Promise(resolve => { release = resolve; });
      const reading = new Promise<void>(resolve => { hold = resolve; });
      const opened = openNewNote({ tenantId: GALA, id: -note.seq });
      await reading;
      await db.tx(() => adoptNoteWithin(db, GALA, -note.seq, 9001));
      release();
      expect(await opened).toBe(true);
      expect(opens).toEqual([expect.objectContaining({ tenant: GALA, id: 9001 })]);
      await heard.get('postit:save')!({ payload: { tenant: GALA, id: 9001, nonce: 8, edits: { body: 'Kept.' } } });
      await waitFor(async () => expect(await db.get('select body from notes where tenant_id = ? and id = 9001', [GALA])).toEqual({ body: 'Kept.' }));
    });
  });

  describe('N4 review', () => {
    it('signed out while a restore opened a window: it closes, and the forgotten desk is not written back', async () => {
      localStorage.setItem('desktop.postits.native:account-1', JSON.stringify({ [`${GALA}:702`]: { open: true } }));
      let release!: () => void;
      opening.gate = new Promise(resolve => { release = resolve; });
      const view = await home();
      await waitFor(() => expect(opens).toHaveLength(1));
      // `runtime.ts`'s sign-out: the screen goes, the desk is forgotten.
      view.unmount();
      localStorage.removeItem('desktop.postits.native:account-1');
      release();
      await waitFor(() => expect(to('postit:flush')).toEqual([expect.objectContaining({ target: LABEL })]));
      expect(localStorage.getItem('desktop.postits.native:account-1')).toBeNull();
    });

    it('a window that will not open is said once, not at every pull', async () => {
      localStorage.setItem('desktop.postits.native:account-1', JSON.stringify({ [`${GALA}:702`]: { open: true } }));
      opening.refuse = true;
      const { again } = await home();
      await waitFor(() => expect(opens).toHaveLength(1));
      again({ syncedAt: '2026-09-05T09:00:00Z' });
      await waitFor(() => expect(opens).toHaveLength(2));
      again({ syncedAt: '2026-09-05T09:01:00Z' });
      await waitFor(() => expect(opens).toHaveLength(3));
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(screen.getAllByText('No window for you.')).toHaveLength(1);
    });
  });
});

describe('native post-its in a live room (collaborative-editing plan §4.5, §5.6, P5)', () => {
  it("a window's room text the server never stored is queued as a fork, never folded", async () => {
    await home();
    await popOut();
    await window_('postit:save', { nonce: 7, edits: { body: 'Typed in the room.', fork: true }, base: 'Stored by the room.' });
    await waitFor(() => expect(to('postit:reply')).toHaveLength(1));
    expect(await to('postit:reply')[0].queued).toEqual([{ note_id: 702, body: 'Typed in the room.', base: { body: 'Stored by the room.' }, fork: true }]);
  });

  it("a window's ticket is asked through main, and offline main answers none", async () => {
    await home();
    await popOut();
    await window_('postit:ticket', { nonce: 3 });
    await waitFor(() => expect(to('postit:ticket-reply')).toHaveLength(1));
    expect(to('postit:ticket-reply')[0]).toMatchObject({ target: LABEL, payload: { tenant: GALA, id: 702, nonce: 3, answer: null } });
  });

  it("a room's store, told by the window, is written into main's row", async () => {
    const { db } = await home();
    await popOut();
    const title = (await db.get<{ title: string }>('select title from notes where tenant_id = ? and id = 702', [GALA]))!.title;
    await window_('postit:stored', { markdown: 'Stored by the room.', title: 'Not the window\'s to say' });
    await waitFor(async () => expect(await db.get('select title, body from notes where tenant_id = ? and id = 702', [GALA])).toEqual({ title, body: 'Stored by the room.' }));
  });
});
