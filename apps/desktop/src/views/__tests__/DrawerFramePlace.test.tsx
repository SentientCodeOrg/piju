/**
 * The task drawer's place menu (split, side, centred, open as page) — the
 * desktop half of the web's own four-choice menu (`TaskPanelHost.tsx`),
 * ported onto `DrawerFrame.tsx`. Owner-reported parity gap: the desktop used
 * to open the panel as split only.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../../screens/DesktopWork';
import { DRAWER_PLACE_KEY } from '../DrawerFrame';
import { hide as hideLightbox, show as showLightbox } from '../../../../../resources/js/web/filePreview';
import { homeDb, homeRowName, localDb, ownEverything, TODAY } from './fixture';

beforeEach(() => { try { window.localStorage.clear(); } catch { /* none */ } });

const queryPanel = () => document.querySelector('[data-task-panel]');

/** A My Tasks row, opened the way the list opens one from the keyboard. */
function openMineRow(tenantId: number, taskId: number) {
  const row = document.querySelector<HTMLElement>(`[data-task-row][data-tenant-id="${tenantId}"][data-task-id="${taskId}"]`);
  if (!row) throw new Error(`row ${taskId} not drawn`);
  fireEvent.keyDown(row, { key: 'Enter' });
}

async function mine(own = false) {
  const db = await localDb();
  if (own) await ownEverything(db);
  const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await waitFor(() => { if (!document.querySelector('[data-task-row][data-task-id="6"]')) throw new Error('rows not drawn'); });
  return { db, view };
}

const openPlaceMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Where to show this' }));
const pick = (label: string) => fireEvent.click(screen.getByRole('menuitemradio', { name: label }));

describe('DrawerFrame — the place menu', () => {
  it('draws split by default, and side/centred once picked', async () => {
    await mine();
    openMineRow(GALA, 6);
    await screen.findByRole('region', { name: 'Draft the running order' });
    expect(queryPanel()?.getAttribute('data-task-panel')).toBe('split');

    openPlaceMenu();
    pick('Side panel');
    await waitFor(() => expect(queryPanel()?.getAttribute('data-task-panel')).toBe('side'));
    await screen.findByRole('dialog', { name: 'Draft the running order' });

    openPlaceMenu();
    pick('Window');
    await waitFor(() => expect(queryPanel()?.getAttribute('data-task-panel')).toBe('centre'));
    const box = (await screen.findByRole('dialog', { name: 'Draft the running order' })) as HTMLElement;
    expect(box.classList.contains('piju-task-panel-box--centre')).toBe(true);
    expect(queryPanel()!.classList.contains('piju-task-panel-backdrop--centre')).toBe(true);
  });

  it('remembers the choice across a remount, under its own device key', async () => {
    const { view } = await mine();
    openMineRow(GALA, 6);
    await screen.findByRole('region', { name: 'Draft the running order' });

    openPlaceMenu();
    pick('Window');
    await waitFor(() => expect(window.localStorage.getItem(DRAWER_PLACE_KEY)).toBe('centre'));

    view.unmount();
    await mine();
    openMineRow(GALA, 6);

    await screen.findByRole('dialog', { name: 'Draft the running order' });
    expect(queryPanel()?.getAttribute('data-task-panel')).toBe('centre');
  });

  it('closes the menu, and then the panel, on Escape — in that order', async () => {
    await mine();
    openMineRow(GALA, 6);
    await screen.findByRole('region', { name: 'Draft the running order' });
    openPlaceMenu();
    await screen.findByRole('menu');

    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(queryPanel()).toBeTruthy();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(queryPanel()).toBeNull());
  });

  it('ticks the stored place in the menu', async () => {
    window.localStorage.setItem(DRAWER_PLACE_KEY, 'side');
    await mine();
    openMineRow(GALA, 6);
    await screen.findByRole('dialog', { name: 'Draft the running order' });
    openPlaceMenu();
    expect(screen.getByRole('menuitemradio', { name: 'Side panel' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('menuitemradio', { name: 'Split view' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('menuitemradio', { name: 'Window' }).getAttribute('aria-checked')).toBe('false');
  });

  it('draws a stored split as side in a window too narrow to dock it', async () => {
    const was = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      await mine();
      openMineRow(GALA, 6);
      await screen.findByRole('dialog', { name: 'Draft the running order' });
      expect(queryPanel()?.getAttribute('data-task-panel')).toBe('side');
    } finally {
      window.matchMedia = was;
    }
  });

  it('has the resize grip in split only, and a backdrop press closes side', async () => {
    await mine();
    openMineRow(GALA, 6);
    await screen.findByRole('region', { name: 'Draft the running order' });
    expect(document.querySelector('.piju-task-panel-grip')).toBeTruthy();

    openPlaceMenu();
    pick('Side panel');
    await screen.findByRole('dialog', { name: 'Draft the running order' });
    expect(document.querySelector('.piju-task-panel-grip')).toBeNull();

    fireEvent.mouseDown(queryPanel()!);
    await waitFor(() => expect(queryPanel()).toBeNull());
  });
});

const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';
const pageInert = () => document.querySelector('.desktop-work')!.closest('[inert]') !== null;

describe('DrawerFrame — modal in side and centred, not in split', () => {
  it('inerts the page in side and centred, never in split, and lifts it on close', async () => {
    await mine();
    openMineRow(GALA, 6);
    await screen.findByRole('region', { name: 'Draft the running order' });
    expect(pageInert()).toBe(false);

    openPlaceMenu();
    pick('Side panel');
    await screen.findByRole('dialog', { name: 'Draft the running order' });
    await waitFor(() => expect(pageInert()).toBe(true));

    openPlaceMenu();
    pick('Window');
    await waitFor(() => expect(queryPanel()?.getAttribute('data-task-panel')).toBe('centre'));
    expect(pageInert()).toBe(true);

    openPlaceMenu();
    pick('Split view');
    await screen.findByRole('region', { name: 'Draft the running order' });
    await waitFor(() => expect(pageInert()).toBe(false));

    openPlaceMenu();
    pick('Window');
    await screen.findByRole('dialog', { name: 'Draft the running order' });
    await waitFor(() => expect(pageInert()).toBe(true));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(pageInert()).toBe(false);
  });

  it('wraps Tab inside the centred box, both ways', async () => {
    window.localStorage.setItem(DRAWER_PLACE_KEY, 'centre');
    await mine();
    openMineRow(GALA, 6);
    const box = await screen.findByRole('dialog', { name: 'Draft the running order' });
    const focusable = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    expect(first).not.toBe(last);

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    // Recounted: the box's own controls can change as focus moves inside it.
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe([...box.querySelectorAll<HTMLElement>(FOCUSABLE)].at(-1));
  });

  it('moves focus in on open and gives it back to the opener on Escape', async () => {
    window.localStorage.setItem(DRAWER_PLACE_KEY, 'centre');
    await mine();
    const opener = document.createElement('button');
    document.querySelector('.desktop-work')!.appendChild(opener);
    opener.focus();
    expect(document.activeElement).toBe(opener);

    openMineRow(GALA, 6);
    const box = await screen.findByRole('dialog', { name: 'Draft the running order' });
    expect(box.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

describe('DrawerFrame — the file lightbox over a centred drawer (M3, M4)', () => {
  const file = { id: 1, original_name: 'a.png', preview_kind: 'image', size_bytes: 0 };

  it('leaves the lightbox clickable, then lets Escape close the drawer once it is shut again', async () => {
    // Built and parked BEFORE the drawer opens, so the drawer's sweep meets it (`hidden`, unmarked) in `<body>`.
    showLightbox([file], 1, 'blob:x');
    hideLightbox();
    window.localStorage.setItem(DRAWER_PLACE_KEY, 'centre');
    await mine();
    openMineRow(GALA, 6);
    await screen.findByRole('dialog', { name: 'Draft the running order' });
    await waitFor(() => expect(pageInert()).toBe(true));

    showLightbox([file], 1, 'blob:x');
    const box = document.querySelector<HTMLElement>('.tasks-lightbox')!;
    expect(box.hidden).toBe(false);
    expect(box.closest('[inert]')).toBeNull();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(box.hidden).toBe(true);
    expect(queryPanel()).not.toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(queryPanel()).toBeNull());
  });
});

describe('DrawerFrame — the row cursor with the centred sheet open', () => {
  /** `row.ts` walks only drawn rows (`getClientRects()`), and jsdom draws nothing. */
  beforeAll(() => {
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
      return (this.matches('[data-task-row]') ? [{}] : []) as unknown as DOMRectList;
    });
  });
  afterAll(() => vi.restoreAllMocks());

  it('still moves the cursor row and swaps the panel\'s task', async () => {
    await mine();
    openMineRow(GALA, 6);
    await screen.findByRole('region', { name: 'Draft the running order' });
    openPlaceMenu();
    pick('Window');
    await screen.findByRole('dialog', { name: 'Draft the running order' });

    const rows = [...document.querySelectorAll('[data-task-row][data-task-id]')].filter(row => !row.hasAttribute('data-subtask-row'));
    const at = rows.findIndex(row => row.classList.contains('is-open'));
    expect(at).toBeGreaterThan(-1);
    const next = rows[at + 1];

    // ⚠️ THE OLD TASK HOLDS THE BOX WHILE THE NEXT IS READ — no "Loading"
    // line in its place, which is what collapsed the centred sheet per key.
    let loadingSeen = false;
    let swapSeen = false;
    const watch = new MutationObserver(() => {
      if (document.querySelector('.piju-task-panel-loading')) loadingSeen = true;
      if (document.querySelector('.piju-task-panel-box--swapping [inert] [data-testid="task-detail"]')) swapSeen = true;
    });
    watch.observe(document.body, { subtree: true, childList: true, attributes: true });

    fireEvent.keyDown(document.body, { key: 'ArrowDown' });

    await waitFor(() => expect(queryPanel()?.getAttribute('data-panel-task')).toBe(next.getAttribute('data-task-id')));
    await waitFor(() => expect(document.querySelector('.piju-task-panel-box--swapping')).toBeNull());
    watch.disconnect();
    expect(loadingSeen).toBe(false);
    expect(swapSeen).toBe(true);
    expect(queryPanel()?.getAttribute('data-task-panel')).toBe('centre');
  });
});

describe('DrawerFrame — the whole-drawer drop zone in centred', () => {
  it('still uploads a file dropped anywhere on the panel', async () => {
    const db = await homeDb();
    await ownEverything(db);
    const upload = vi.fn().mockResolvedValue({ id: 999, original_name: 'photo.png' });
    render(<DesktopWork db={db} today={TODAY} online={false} revision={0} attachments={{ upload, open: vi.fn() }} />);
    fireEvent.click(await screen.findByRole('button', { name: homeRowName('Gala twelve') }));
    await screen.findByTestId('task-detail');

    openPlaceMenu();
    pick('Window');
    const dialog = await screen.findByRole('dialog', { name: 'Gala twelve' });
    const box = dialog.closest('.piju-task-panel-box')!;
    expect(box.classList.contains('piju-task-panel-box--centre')).toBe(true);

    const title = within(dialog).getByRole('textbox', { name: 'Title' });
    const file = new File(['bytes'], 'photo.png', { type: 'image/png' });

    fireEvent.drop(title, { dataTransfer: { types: ['Files'], files: [file] } });

    await waitFor(() => expect(upload).toHaveBeenCalledWith(GALA, 12, expect.objectContaining({ name: 'photo.png' })));
  });
});
