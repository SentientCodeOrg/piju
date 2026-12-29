/**
 * Every row menu the one host (`RowMenus.tsx`) opens, surface by surface —
 * each by right-click at the pointer (`chrome/contextMenu.ts`) and, where the
 * web has one, by its ⋯: Home's task list, notes, files and mentions rows, the
 * notes tab, the search page and the search modal.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { entries as queueEntries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import { installDesktopContextMenu } from '../../chrome/contextMenu';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { drawerDb as homeDb, ownEverything, showNotesOnHome, TODAY } from './fixture';
import { hide as hideLightbox } from '../../../../../resources/js/web/filePreview';

// Round G2, finding 1/4: `flash` only, so the toast is observable — `Flash`'s
// own visual box lives in `Shell.tsx`, never `DesktopWork`'s (`MineOpenSubtasksToast.test.tsx`'s own note).
vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));
import { flash } from '../../chrome/FlashHost';

/** A space page records its visit as `space.visit`; these tests count only the commands their gestures queue. */
const entries = async (...args: Parameters<typeof queueEntries>) => (await queueEntries(...args)).filter((entry) => entry.type !== 'space.visit');

beforeAll(() => installDesktopContextMenu());

const names = (menu: HTMLElement) => [...menu.querySelectorAll('[role^="menuitem"]')].map(item => item.getAttribute('aria-label'));
const rightClick = (node: Element, x = 120, y = 90) => fireEvent.contextMenu(node, { clientX: x, clientY: y });
const atPointer = (panel: HTMLElement) => { expect(panel.style.left).toBe('120px'); expect(panel.style.top).toBe('90px'); };
const row = (selector: string) => waitFor(() => { const found = document.querySelector(selector); expect(found).not.toBeNull(); return found!; });

interface AttachmentMocks {
  open?(tenantId: number, attachment: { id: number; name: string }, labels: unknown): Promise<void>;
  previewBlob?(tenantId: number, attachment: { id: number; name: string }, labels: unknown): Promise<Blob>;
  cachePreviewAsset?(attachmentId: number, name: string, blob: Blob): Promise<string>;
}

async function home(prepare?: (db: Db) => Promise<unknown>, online = false, attachments?: AttachmentMocks) {
  const db = await homeDb();
  await ownEverything(db);
  // A reader with no saved layout gets neither Notes nor Latest files on Home; this one has both.
  await showNotesOnHome(db);
  await prepare?.(db);
  render(<DesktopWork db={db} today={TODAY} online={online} revision={0}
    attachments={attachments ? { upload: vi.fn(), open: vi.fn(), ...attachments } : undefined} />);
  await screen.findByTestId('home-card-today_plan');
  return db;
}

/** The lightbox `resources/js/web/filePreview.ts` appends to `document.body` — visible once `show()` has run. */
const lightbox = () => waitFor(() => {
  const box = document.querySelector<HTMLElement>('.tasks-lightbox');
  expect(box).not.toBeNull();
  expect(box!.hidden).toBe(false);
  return box!;
});

describe('Home', () => {
  it('opens a Needs you row\'s task menu at the pointer, and from its ⋯', async () => {
    await home();
    rightClick(await row('[data-task-row][data-task-id="3"]'));
    const panel = await screen.findByTestId('row-menu-panel');
    atPointer(panel);
    const byRight = names(panel);
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByTestId('row-menu-panel')).toBeNull());
    fireEvent.click(document.querySelector('[data-task-row][data-task-id="3"] [data-row-menu]')!);
    expect(names(await screen.findByTestId('row-menu-panel'))).toEqual(byRight);
  });

  // Round G2, finding 1: `RowMenuHost` renders `MineRowMenu` without
  // `openChildren`, so Home's own "Mark complete" (task 3, whose sub-task 8
  // is still open — `fixture.ts`'s `world()`) never toasted.
  it('offers "Complete them" off Home\'s row menu Done, for a task with an open sub-task', async () => {
    await home();
    vi.mocked(flash).mockClear();
    fireEvent.click(document.querySelector('[data-task-row][data-task-id="3"] [data-row-menu]')!);
    const panel = await screen.findByTestId('row-menu-panel');
    fireEvent.click(within(panel).getByLabelText('Mark complete'));

    await waitFor(() => expect(flash).toHaveBeenCalled());
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('sub-task'), 'primary', undefined, expect.objectContaining({ label: 'Complete them' }));
  });

  it('opens the note menu on a notes-card row, offering what the web offers off the board — Open and the post-it here', async () => {
    await home();
    // The post-it row waits for the web's module, which the host loads on mount.
    await waitFor(() => expect(window.TasksNotePostIt).toBeDefined());
    rightClick(await row('[data-note-row="701"]'));
    const panel = await screen.findByTestId('note-menu');
    atPointer(panel);
    expect(names(panel)).toEqual(['Open note', 'Copy note link', 'Open as post-it', 'Pin to the top']);
  });

  it('offers "Open as post-it" from the MAIN window even with no window.TasksNotePostIt global — that module only ever loads inside the native post-it window\'s own process (RowMenuHost wires it through DesktopWork\'s openPostIt, not a window global)', async () => {
    await home();
    await waitFor(() => expect(window.TasksNotePostIt).toBeDefined());
    const real = window.TasksNotePostIt;
    // Simulating the main window, where this global never loads.
    window.TasksNotePostIt = undefined;
    try {
      rightClick(await row('[data-note-row="701"]'));
      const panel = await screen.findByTestId('note-menu');
      expect(names(panel)).toEqual(['Open note', 'Copy note link', 'Open as post-it', 'Pin to the top']);
    } finally {
      window.TasksNotePostIt = real;
    }
  });

  it('offers no "Open as post-it" in a window too narrow to float one — `noteMenu.ts`\'s `tooNarrow()` gate (L1)', async () => {
    await home();
    await waitFor(() => expect(window.TasksNotePostIt).toBeDefined());
    const wide = window.innerWidth;
    window.innerWidth = 500;
    try {
      rightClick(await row('[data-note-row="701"]'));
      expect(names(await screen.findByTestId('note-menu'))).toEqual(['Open note', 'Copy note link', 'Pin to the top']);
    } finally {
      window.innerWidth = wide;
    }
  });

  it('opens the file menu on a files-card row: Preview and Download need a connection offline, Open task opens it', async () => {
    await home();
    rightClick(await row('[data-file-row][data-file-id="900"]'));
    const panel = await screen.findByTestId('file-menu');
    atPointer(panel);
    expect(names(panel)).toEqual(['Preview file', 'Download file', 'Open task']);
    expect(within(panel).getByLabelText('Preview file').getAttribute('aria-disabled')).toBe('true');
    expect(within(panel).getByLabelText('Download file').getAttribute('aria-disabled')).toBe('true');
    expect(within(panel).getAllByText('Needs a connection')).toHaveLength(2);
    fireEvent.click(within(panel).getByLabelText('Open task'));
    await screen.findByTestId('task-detail');
  });

  it('previews a PDF in the page from the ⋯ menu\'s Preview, with bytes this device fetched itself', async () => {
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['%PDF-fake'], { type: 'application/pdf' }));
    await home(undefined, true, { previewBlob });
    rightClick(await row('[data-file-row][data-file-id="900"]'));
    const panel = await screen.findByTestId('file-menu');
    fireEvent.click(within(panel).getByLabelText('Preview file'));
    await waitFor(() => expect(previewBlob).toHaveBeenCalledWith(1, { id: 900, name: 'Floor plan.pdf' }, expect.objectContaining({ failed: expect.any(String) })));
    const box = await lightbox();
    expect(box.querySelector('.tasks-lightbox-pdf')).toBeTruthy();
    // It stayed on Home — a preview is not a navigation to the task.
    expect(screen.queryByTestId('task-detail')).toBeNull();
  });

  it('caches a previewed PDF to disk and draws it through asset://, not blob: — WKWebView does not render a blob PDF iframe', async () => {
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['%PDF-fake'], { type: 'application/pdf' }));
    const cachePreviewAsset = vi.fn().mockResolvedValue('asset://localhost/cache/attachments/900-Floor%20plan.pdf');
    await home(undefined, true, { previewBlob, cachePreviewAsset });
    rightClick(await row('[data-file-row][data-file-id="900"]'));
    const panel = await screen.findByTestId('file-menu');
    fireEvent.click(within(panel).getByLabelText('Preview file'));
    await waitFor(() => expect(cachePreviewAsset).toHaveBeenCalledWith(900, 'Floor plan.pdf', expect.any(Blob)));
    const box = await lightbox();
    const frame = box.querySelector<HTMLIFrameElement>('.tasks-lightbox-pdf');
    expect(frame?.src).toBe('asset://localhost/cache/attachments/900-Floor%20plan.pdf');
  });

  it('never caches or draws a .pdf whose bytes are a page — asset:// sniffs bytes (H1); it downloads instead', async () => {
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['<html><script>alert(1)</script>'], { type: 'application/pdf' }));
    const cachePreviewAsset = vi.fn().mockResolvedValue('asset://localhost/cache/attachments/900-Floor%20plan.pdf');
    const open = vi.fn().mockResolvedValue(undefined);
    hideLightbox(); // One lightbox per document — an earlier test's may still be up.
    await home(undefined, true, { previewBlob, cachePreviewAsset, open });
    rightClick(await row('[data-file-row][data-file-id="900"]'));
    fireEvent.click(within(await screen.findByTestId('file-menu')).getByLabelText('Preview file'));
    await waitFor(() => expect(open).toHaveBeenCalledWith(1, { id: 900, name: 'Floor plan.pdf' }, expect.anything()));
    expect(cachePreviewAsset).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>('.tasks-lightbox:not([hidden])')).toBeNull();
  });

  it('previews a .md in the page, rendered as the web renders it, from bytes forced to text/plain', async () => {
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['# Minutes\n'], { type: 'text/html' }));
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:desktop-md');
    const fetched = vi.fn(async () => new Response('# Minutes\n'));
    vi.stubGlobal('fetch', fetched);
    try {
      await home(db => db.run("update attachments set original_name = 'Minutes.md' where id = 900"), true, { previewBlob });
      rightClick(await row('[data-file-row][data-file-id="900"]'));
      fireEvent.click(within(await screen.findByTestId('file-menu')).getByLabelText('Preview file'));
      const box = await lightbox();
      await waitFor(() => expect(box.querySelector('.tasks-lightbox-md h1')?.textContent).toBe('Minutes'));
      expect((created.mock.calls[0][0] as Blob).type).toBe('text/plain;charset=utf-8');
      expect(fetched).toHaveBeenCalledWith('blob:desktop-md');
    } finally {
      created.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('previews an image in the page from the row\'s own press — no menu in between', async () => {
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['fake-jpeg'], { type: 'image/jpeg' }));
    await home(undefined, true, { previewBlob });
    await row('[data-file-row][data-file-id="901"]');
    fireEvent.click(screen.getByTestId('home-card-files-body-title-1:901'));
    await waitFor(() => expect(previewBlob).toHaveBeenCalledWith(1, { id: 901, name: 'hall.jpg' }, expect.objectContaining({ failed: expect.any(String) })));
    const box = await lightbox();
    expect(box.querySelector('.tasks-lightbox-image')).toBeTruthy();
    expect(screen.queryByTestId('task-detail')).toBeNull();
  });

  it('caches a previewed file\'s bytes: a second open offline needs no connection', async () => {
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['%PDF-fake'], { type: 'application/pdf' }));
    await home(undefined, true, { previewBlob });
    fireEvent.click(await screen.findByTestId('home-card-files-body-title-1:900'));
    await lightbox();
    previewBlob.mockClear();

    // A second press, now offline, draws the same bytes with no fetch at all.
    rightClick(await row('[data-file-row][data-file-id="900"]'));
    const panel = await screen.findByTestId('file-menu');
    expect(within(panel).getByLabelText('Preview file').getAttribute('aria-disabled')).toBeNull();
  });

  it('still downloads through the native open, unchanged — Download and Preview are different acts', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['%PDF-fake'], { type: 'application/pdf' }));
    await home(undefined, true, { open, previewBlob });
    rightClick(await row('[data-file-row][data-file-id="900"]'));
    const panel = await screen.findByTestId('file-menu');
    fireEvent.click(within(panel).getByLabelText('Download file'));
    await waitFor(() => expect(open).toHaveBeenCalledWith(1, { id: 900, name: 'Floor plan.pdf' }, expect.objectContaining({ failed: expect.any(String) })));
    // Download never fetches the in-page preview's own bytes.
    expect(previewBlob).not.toHaveBeenCalled();
  });

  it('revokes every blob: URL it created when the host unmounts (M1) — nothing outlives the tab that fetched it', async () => {
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:desktop-fixed-url');
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['%PDF-fake'], { type: 'application/pdf' }));
    const db = await homeDb();
    await ownEverything(db);
    await showNotesOnHome(db);
    const view = render(<DesktopWork db={db} today={TODAY} online revision={0}
      attachments={{ upload: vi.fn(), open: vi.fn(), previewBlob }} />);
    await screen.findByTestId('home-card-today_plan');

    fireEvent.click(await screen.findByTestId('home-card-files-body-title-1:900'));
    await lightbox();
    expect(created).toHaveBeenCalled();
    expect(revoked).not.toHaveBeenCalled();

    view.unmount();

    expect(revoked).toHaveBeenCalledWith('blob:desktop-fixed-url');
    created.mockRestore();
    revoked.mockRestore();
  });

  it('falls back to the task, not silence, on an offline row press with nothing cached (M2)', async () => {
    // No `attachments` at all: offline AND no fetcher — the row's own press
    // used to do nothing here before the fix.
    await home();
    fireEvent.click(await screen.findByTestId('home-card-files-body-title-1:900'));
    await screen.findByTestId('task-detail');
  });

  it('falls back to the task on an offline row press even with a fetcher present, when nothing is cached (M2)', async () => {
    const previewBlob = vi.fn().mockResolvedValue(new Blob(['%PDF-fake'], { type: 'application/pdf' }));
    // `online` defaults to false in `home()` — the fetcher exists but this device has no connection to use it.
    await home(undefined, false, { previewBlob });
    fireEvent.click(await screen.findByTestId('home-card-files-body-title-1:900'));
    await screen.findByTestId('task-detail');
    expect(previewBlob).not.toHaveBeenCalled();
  });

  it('opens a mention\'s task menu', async () => {
    await home(db => db.run("insert into comments (tenant_id, id, task_id, user_id, body, created_at) values (1, 77, 6, 502, 'Over to <@501>', '2026-09-03T09:00:00Z')"));
    rightClick(await row('[data-event-row][data-task-id="6"]'));
    atPointer(await screen.findByTestId('row-menu-panel'));
  });
});

async function notesTab() {
  const db = await homeDb();
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: workLabels().boards }));
  fireEvent.click(await screen.findByRole('button', { name: workLabels().openBoard('Gala', 'Gala') }));
  fireEvent.click(await screen.findByRole('link', { name: workLabels().notes }));
  return { db, filed: await row('[data-note-row="701"]') };
}
const queued = async (db: Db) => (await entries(db, 1)).map(entry => [entry.type, 'folder_id' in entry.args ? entry.args.folder_id : entry.args.note_id]);

describe('the notes tab', () => {
  it('opens the note menu from the ⋯ — a second press shuts it — and from a right-click on the row\'s link', async () => {
    const { filed } = await notesTab();
    await waitFor(() => expect(window.TasksNotePostIt).toBeDefined());
    const dots = filed.querySelector('[data-note-menu-open]')!;
    fireEvent.pointerDown(dots);
    fireEvent.click(dots);
    // ⚠️ "Move to" IS BACK — item 7 of the adversarial review. This board's
    // own Notes tab passes the row menu ITS OWN board's shelves
    // (`Notes.tsx`'s own `menu()`: `canAct ? folders.filter(one board) :
    // undefined`), unlike the spanning `/notes` list's read-only rows.
    expect(names(await screen.findByTestId('note-menu'))).toEqual(['Open note', 'Copy note link', 'Open as post-it', 'Pin to the top', 'Move to', 'Select', 'Delete note']);

    fireEvent.click(within(screen.getByTestId('note-menu')).getByLabelText('Move to'));
    const shelf = await screen.findByLabelText('Minutes');
    // Note 701 already sits in Minutes (`world.ts`) — the radio marks it.
    expect(shelf.getAttribute('aria-checked')).toBe('true');
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByTestId('note-menu')).toBeNull());

    const link = filed.querySelector('a')!;
    expect(rightClick(link)).toBe(false);
    atPointer(await screen.findByTestId('note-menu'));
  });

  it('bins a note behind the web\'s confirm', async () => {
    const { db, filed } = await notesTab();
    rightClick(filed);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Delete note'));
    expect(await screen.findByText('Delete this note?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await queued(db)).toEqual([['note.delete', 701]]));
  });

  it('opens a note on a middle click rather than letting the link take the window', async () => {
    const { filed } = await notesTab();
    const link = filed.querySelector('a')!;
    expect(fireEvent(link, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))).toBe(false);
    // Autosave, no Save button — the pane opened is what `notes-pane-title-input` proves.
    expect(await screen.findByTestId('notes-pane-title-input')).toBeTruthy();
  });
});

describe('search', () => {
  it('opens the task and note menus on the modal\'s rows, then on the page\'s', async () => {
    const db = await homeDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.change(await screen.findByTestId('search-slot-overlay-term'), { target: { value: 'running order' } });
    const note = await row('[data-testid="search-slot-overlay"] [data-note-row]');
    rightClick(note);
    atPointer(await screen.findByTestId('note-menu'));
    fireEvent.pointerDown(document.body);
    const task = await row('[data-testid="search-slot-overlay"] [data-task-row][data-task-id="6"]');
    fireEvent.click(task.querySelector('[data-row-menu]')!);
    await screen.findByTestId('row-menu-panel');
    fireEvent.pointerDown(document.body);

    fireEvent.click(screen.getByRole('button', { name: /Advanced search/ }));
    rightClick(await row('[data-task-row][data-task-id="6"]'));
    atPointer(await screen.findByTestId('row-menu-panel'));
    fireEvent.pointerDown(document.body);
    // ⚠️ SCOPED — the rail carries its own "Notes" button now too
    // (`buildChrome.ts`'s fixed row), on screen at the same time as this
    // page's own find tabs.
    fireEvent.click(within(await screen.findByTestId('search-find-tabs')).getByRole('button', { name: workLabels().notes }));
    rightClick(await row('[data-note-row="700"]'));
    atPointer(await screen.findByTestId('note-menu'));
  });
});

describe('the search modal', () => {
  const openModal = async (locked = false, prepare?: (db: Db) => Promise<unknown>) => {
    const db = await homeDb();
    await prepare?.(db);
    render(<DesktopWork db={db} today={TODAY} online={false} mutationsLocked={locked} />);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.change(await screen.findByTestId('search-slot-overlay-term'), { target: { value: 'running order' } });
    return within(await screen.findByTestId('search-slot')).findByText('Draft the running order');
  };

  it('closes behind Open task and Open note, as a row\'s own press does', async () => {
    await openModal();
    fireEvent.click((await row('[data-testid="search-slot-overlay"] [data-task-row][data-task-id="6"] [data-row-menu]')));
    fireEvent.click(within(await screen.findByTestId('row-menu-panel')).getByLabelText(workLabels().mineRowOpenDetails));
    await waitFor(() => expect(screen.queryByTestId('search-slot')).toBeNull());
    await screen.findByTestId('task-detail');

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    rightClick(await row('[data-testid="search-slot-overlay"] [data-note-row]'));
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Open note'));
    await waitFor(() => expect(screen.queryByTestId('search-slot')).toBeNull());
  });

  it('anchors under the ⋯ that was pressed, when a task and a note share an id', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1000 });
    await openModal(false, db => db.run("insert into notes (tenant_id, id, space_id, title, body) select tenant_id, 6, space_id, 'Running order, take two', null from notes where tenant_id = 1 and id = 700"));
    const dots = await row('[data-testid="search-slot-overlay"] [data-note-row="6"] [data-note-menu-open]');
    dots.getBoundingClientRect = () => ({ left: 500, right: 528, top: 40, bottom: 60, width: 28, height: 20, x: 500, y: 40, toJSON: () => ({}) });
    fireEvent.click(dots);
    const panel = await screen.findByTestId('note-menu');
    expect(panel.style.right).toBe('472px');
    expect(panel.style.top).toBe('60px');
  });

  it('draws no task ⋯ while writes are locked, in the modal or on the page', async () => {
    await openModal(true);
    expect(screen.getByTestId('search-slot').querySelector('[data-row-menu]')).toBeNull();
    expect(screen.getByTestId('search-slot').querySelector('[data-note-menu-open]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Advanced search/ }));
    await screen.findByText('Draft the running order');
    expect(document.querySelector('[data-row-menu]')).toBeNull();
  });
});
