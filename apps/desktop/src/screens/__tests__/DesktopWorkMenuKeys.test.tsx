import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GALA } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../DesktopWork';
import { DEFAULT_LOOK } from '../../look';
import { localDb, TODAY } from '../../views/__tests__/fixture';
import { listenForClose } from '../../chrome/shortcuts';
import mainSource from '../../main.tsx?raw';

// The native menu's Settings ⌘,, Go ⌘[ ⌘] ⌘1… and Close Window ⌘W
// (`src-tauri/src/lib.rs`'s `install_menu`) arrive as bare events — this
// stands in for the menu, as `Shell.test.tsx` does for ⌘N/⌘F.
const { handlers, close } = vi.hoisted(() => ({ handlers: new Map<string, Set<(event: { payload: unknown }) => void>>(), close: vi.fn(async () => {}) }));
vi.mock('@tauri-apps/api/event', () => ({
  emitTo: async () => {},
  listen: async (name: string, callback: (event: { payload: unknown }) => void) => {
    const set = handlers.get(name) ?? new Set();
    set.add(callback);
    handlers.set(name, set);
    return () => { set.delete(callback); };
  },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ close }) }));

const menu = (name: string, payload?: unknown) => act(() => { handlers.get(`menu://${name}`)?.forEach(callback => callback({ payload })); });
/** The rail row lit for the screen on show. */
const lit = () => document.querySelector('[aria-current="page"]')?.textContent ?? null;
const drawer = () => document.querySelector('.piju-task-panel-box');

/** `main.tsx` listens once for ⌘W; `listening` says it already has. */
async function open(listening = false) {
  const db = await localDb();
  if (!listening) await listenForClose();
  render(<DesktopWork db={db} today={TODAY} online={false} look={DEFAULT_LOOK} onLook={() => undefined} />);
  await waitFor(() => expect(handlers.get('menu://close')?.size).toBe(1));
  await waitFor(() => expect(lit()).toBe('Home'));
}

afterEach(() => { cleanup(); handlers.clear(); close.mockClear(); });

describe('the menu keys', () => {
  it('⌘1… go to the rail\'s screens; a key the rail does not draw does nothing', async () => {
    await open();
    await menu('go', 'mine');
    await waitFor(() => expect(lit()).toBe('My tasks'));
    await menu('go', 'notes');
    await waitFor(() => expect(lit()).toBe('Notes'));
    await menu('go', 'nowhere');
    await menu('go', 'appearance');
    expect(lit()).toBe('Notes');
    expect(within(document.querySelector('.desktop-work-content') as HTMLElement).queryByRole('button', { name: 'Dark' })).toBeNull();
    await menu('go', 'home');
    await waitFor(() => expect(lit()).toBe('Home'));
  });

  it('⌘, opens Settings — the Appearance screen the account menu opens', async () => {
    await open();
    await menu('settings');
    const dialog = within(await screen.findByRole('dialog', { name: 'Appearance' }));
    expect(dialog.getByRole('button', { name: 'Dark' })).toBeTruthy();
  });

  it('Help opens Keyboard Shortcuts, including from another Desktop settings section', async () => {
    await open();
    await menu('shortcuts');
    await screen.findByTestId('shortcuts-section');
    fireEvent.click(screen.getByTestId('desktop-section-notifications'));
    await waitFor(() => expect(screen.queryByTestId('shortcuts-section')).toBeNull());
    await menu('shortcuts');
    await screen.findByTestId('shortcuts-section');
  });

  it('⌘[ and ⌘] walk the places visited; a new place drops what was ahead', async () => {
    await open();
    await menu('go', 'mine');
    await waitFor(() => expect(lit()).toBe('My tasks'));
    await menu('go', 'notes');
    await waitFor(() => expect(lit()).toBe('Notes'));

    await menu('back');
    await waitFor(() => expect(lit()).toBe('My tasks'));
    await menu('back');
    await waitFor(() => expect(lit()).toBe('Home'));
    // At the start: nothing further back.
    await menu('back');
    expect(lit()).toBe('Home');
    await menu('forward');
    await waitFor(() => expect(lit()).toBe('My tasks'));

    await menu('go', 'boards');
    await waitFor(() => expect(lit()).toBe('Spaces'));
    await menu('forward');
    expect(lit()).toBe('Spaces');
    await menu('back');
    await waitFor(() => expect(lit()).toBe('My tasks'));
  });

  it('⌘W closes a menu first, then the task drawer, and only then the window', async () => {
    await open();
    await menu('go', 'mine');
    const row = await waitFor(() => {
      const found = document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="6"]`);
      if (!found) throw new Error('rows not drawn');
      return found;
    });
    fireEvent.keyDown(row, { key: 'Enter' });
    await waitFor(() => expect(drawer()).toBeTruthy());
    fireEvent.contextMenu(row, { clientX: 40, clientY: 20 });
    await screen.findByRole('menu', { name: 'More actions' });

    // Under the menu the other keys stand down.
    await menu('go', 'notes');
    await menu('back');
    await menu('settings');
    expect(lit()).toBe('My tasks');
    expect(screen.queryByRole('menu', { name: 'More actions' })).toBeTruthy();

    await menu('close');
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'More actions' })).toBeNull());
    expect(drawer()).toBeTruthy();

    await menu('close');
    await waitFor(() => expect(drawer()).toBeNull());
    expect(close).not.toHaveBeenCalled();

    await menu('close');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('⌘W closes Settings before the window', async () => {
    await open();
    await menu('settings');
    await screen.findByRole('dialog', { name: 'Appearance' });
    await menu('close');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(close).not.toHaveBeenCalled();
    await menu('close');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('⌘W with no work screen mounted — loading, failed, signed out — closes main', async () => {
    await listenForClose();
    await menu('close');
    expect(close).toHaveBeenCalledTimes(1);

    // Mounted, the screen claims it; unmounted, the claim goes with it.
    await open(true);
    await menu('go', 'mine');
    const row = await waitFor(() => {
      const found = document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="6"]`);
      if (!found) throw new Error('rows not drawn');
      return found;
    });
    fireEvent.keyDown(row, { key: 'Enter' });
    await waitFor(() => expect(drawer()).toBeTruthy());
    await menu('close');
    await waitFor(() => expect(drawer()).toBeNull());
    expect(close).toHaveBeenCalledTimes(1);
    // Gone with a drawer open: its answer must not outlive it.
    fireEvent.keyDown(row, { key: 'Enter' });
    await waitFor(() => expect(drawer()).toBeTruthy());
    cleanup();
    await menu('close');
    expect(close).toHaveBeenCalledTimes(2);
    // `main.tsx` is what listens, before any screen is drawn.
    expect(mainSource).toContain('void listenForClose()');
  });

  it('keeps the last hundred places', async () => {
    await open();
    // Exercise the history boundary without rebuilding task/note editors 250 times.
    for (let i = 0; i < 51; i++) {
      await menu('go', 'boards');
      await menu('go', 'search');
    }
    for (let i = 0; i < 98; i++) await menu('back');
    expect(lit()).toBe('Search');
    await menu('back');
    expect(lit()).toBe('Spaces');
    await menu('back');
    expect(lit()).toBe('Spaces');
  });
});
