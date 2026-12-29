/**
 * `piju://note|task/{tenant}/{id}` — and a Spotlight result, which arrives as
 * the same link — opens the item in main (`DesktopWork`'s listener), or says
 * it is not here. The parsing itself is `chrome/__tests__/spotlight.test.ts`'s.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { FlashHost } from '../../chrome/FlashHost';
import { localDb, TODAY } from './fixture';
import { GALA } from '@piju/core/view/__tests__/world';
import { setNotesInWindow } from '../../platform/notesInWindow';
import { t } from '../../../../../resources/js/lang/store.js';
import '../../../../../resources/js/lang/en.js';

const links = vi.hoisted(() => ({ heard: null as ((urls: string[]) => void) | null }));
const native = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => null));
const opened = vi.hoisted(() => vi.fn(async (_note: unknown) => undefined));
vi.mock('@tauri-apps/plugin-deep-link', () => ({
  getCurrent: async () => null,
  onOpenUrl: async (handler: (urls: string[]) => void) => { links.heard = handler; return () => { links.heard = null; }; },
}));
vi.mock('../../chrome/noteWindows', async importOriginal => ({
  ...await importOriginal<typeof import('../../chrome/noteWindows')>(),
  openNoteWindow: opened,
}));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  isTauri: () => true,
  invoke: native,
}));
vi.mock('@tauri-apps/api/event', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/event')>(),
  listen: async () => () => undefined,
  emitTo: async () => undefined,
}));
// Every window call a no-op: main is brought forward here, and that is all this suite needs of it.
vi.mock('@tauri-apps/api/window', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/window')>(),
  getCurrentWindow: () => new Proxy({}, { get: () => async () => () => undefined }),
}));

afterEach(() => { opened.mockClear(); setNotesInWindow(false); });

async function work() {
  render(<><DesktopWork db={await localDb()} today={TODAY} online={false} /><FlashHost /></>);
  await waitFor(() => expect(links.heard).not.toBeNull());
}
const follow = (url: string) => act(() => { links.heard!([url]); });

describe('item links', () => {
  it('a note link opens the note in the Notes pane', async () => {
    await work();
    await follow(`piju://note/${GALA}/700?p=account-1`);
    const pane = await screen.findByTestId('notes-pane');
    await waitFor(() => expect(pane.innerHTML).toContain('Running order'));
  });

  it('a note link honours "Open notes in a new window"', async () => {
    setNotesInWindow(true);
    await work();
    await follow(`piju://note/${GALA}/700`);
    await waitFor(() => expect(opened).toHaveBeenCalledWith(expect.objectContaining({ tenantId: GALA, id: 700 })));
  });

  it('a task link opens the task', async () => {
    await work();
    await follow(`piju://task/${GALA}/12`);
    expect(await within(await screen.findByTestId('task-detail')).findByDisplayValue('Gala twelve')).toBeTruthy();
  });

  it('an item this profile does not hold flashes, and opens nothing', async () => {
    await work();
    await follow(`piju://task/${GALA}/999999`);
    expect((await screen.findAllByText(t('desktop_link_missing'))).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('task-detail')).toBeNull();
  });

  it('on a Mac, main feeds Spotlight what it holds', async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    try {
      await work();
      await waitFor(() => expect(native).toHaveBeenCalledWith('spotlight_update', expect.objectContaining({
        domain: 'profile:default', reset: true, items: expect.arrayContaining([expect.objectContaining({ id: `piju://note/${GALA}/700?p=default` })]),
      })), { timeout: 4000 });
    } finally { vi.restoreAllMocks(); }
  });
});
