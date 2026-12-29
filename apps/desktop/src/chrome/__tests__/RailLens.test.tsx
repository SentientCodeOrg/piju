import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { homeDb as localDb, TODAY } from '../../views/__tests__/fixture';
import { rowTitles } from '../../views/__tests__/mineListDom';
import { entries } from '@piju/core/store/queue';
import { workspaceImage } from '../workspaceImages';

/** The rail's Search row opens the quick box, as on the web; the page is its "Advanced search". */
async function openSearchPage(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  fireEvent.click(await screen.findByRole('button', { name: /Advanced search/ }));
}

/** The shared rail's own handle (`data-rail-lens-btn`), which the web's panel host measures against too. */
const lensButton = () => document.querySelector<HTMLElement>('[data-rail-lens-btn]');
const menu = () => document.querySelector<HTMLElement>('.app-rail-lens-menu');
const pinNames = () => [...document.querySelectorAll<HTMLElement>('[data-rail-pin-link]')].map(pin => pin.dataset.label);

function choose(name: string) {
  fireEvent.click(lensButton()!);
  fireEvent.click(within(menu()!).getByRole('link', { name }));
}

beforeEach(() => { try { localStorage.clear(); } catch { /* nothing to clear */ } });

describe('the rail\'s workspace lens (the web\'s Chrome::lens)', () => {
  it('lists All workspaces then each by name, narrows Home, says so, and the note clears it', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    expect(lensButton()?.textContent).toContain('Showing');
    expect(lensButton()?.textContent).toContain('All workspaces');
    // Its keys, on the open rail too (`buildChrome`'s `shortcut`).
    expect(document.querySelector('[data-nav-key="search"]')?.getAttribute('data-tip')).toBe('Search · Ctrl+K / S');

    fireEvent.click(lensButton()!);
    expect(within(menu()!).getAllByRole('link').map(link => link.textContent?.trim())).toEqual(['All workspaces', 'Gala', 'Studio']);
    expect(within(menu()!).getByRole('link', { name: 'All workspaces' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(within(menu()!).getByRole('link', { name: 'Studio' }));

    expect(menu()).toBeNull();
    await screen.findByText('Showing Studio only.');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign off the seating plan' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Gala twelve' })).toBeNull();
      expect(screen.queryByText('Floor plan.pdf')).toBeNull();
    });
    expect(lensButton()?.textContent).toContain('Studio');

    // Every card, the approvals too: Studio's one approval leaves under Gala.
    choose('Gala');
    await screen.findByText('Showing Gala only.');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Gala twelve' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Sign off the seating plan' })).toBeNull();
    });

    fireEvent.click(screen.getByRole('link', { name: 'Show every workspace' }));
    expect(await screen.findByRole('button', { name: 'Gala twelve' })).toBeTruthy();
    expect(screen.queryByText('Showing Gala only.')).toBeNull();
  });

  it('closes on Escape and hands the focus back to the row', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    fireEvent.click(lensButton()!);
    expect(menu()).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(lensButton());
  });

  it('narrows My Tasks and Spaces with the one remembered choice, per profile, and draws no workspace chips', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} profileId="p1" today={TODAY} online={false} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    choose('Studio');
    await screen.findByText('Showing Studio only.');

    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => {
      expect(rowTitles()).toContain('Sign off the seating plan');
      expect(rowTitles()).not.toContain('Draft the running order');
    });
    expect(screen.getByText('Showing Studio only.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Filter workspace/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Open space: Studio/ })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Open space: Gala/ })).toBeNull();
    });
    expect(localStorage.getItem('app.lens.p1')).toBe('2');

    cleanup();
    render(<DesktopWork db={db} profileId="p1" today={TODAY} online={false} />);
    expect(await screen.findByText('Showing Studio only.')).toBeTruthy();
    cleanup();
    render(<DesktopWork db={db} profileId="p2" today={TODAY} online={false} />);
    expect(await screen.findByRole('button', { name: 'Gala twelve' })).toBeTruthy();
    expect(screen.queryByText('Showing Studio only.')).toBeNull();
  });

  it('re-reads the saved choice when the profile and database change under a mounted screen, and forgets only its own', async () => {
    localStorage.setItem('app.lens.p1', '5');
    localStorage.setItem('app.lens.p2', '2');
    const one = await localDb();
    const two = await localDb();
    const view = render(<DesktopWork db={one} profileId="p1" today={TODAY} online={false} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    // Workspace 5 is not on this device any more: p1 forgets it.
    await waitFor(() => expect(localStorage.getItem('app.lens.p1')).toBeNull());
    expect(screen.queryByText(/^Showing .* only\.$/)).toBeNull();

    view.rerender(<DesktopWork db={two} profileId="p2" today={TODAY} online={false} />);
    expect(await screen.findByText('Showing Studio only.')).toBeTruthy();
    expect(localStorage.getItem('app.lens.p2')).toBe('2');

    view.rerender(<DesktopWork db={one} profileId="p1" today={TODAY} online={false} />);
    await waitFor(() => expect(screen.queryByText('Showing Studio only.')).toBeNull());
    expect(lensButton()?.textContent).toContain('All workspaces');
    expect(localStorage.getItem('app.lens.p2')).toBe('2');
  });

  it('is live only where the web\'s route wears it — fixed in place on Search, live on the calendar, which is My tasks\'', async () => {
    // ⚠️ FIXED, NOT GONE: a row that came and went moved every destination
    // under it by its own height, and a click landed on the wrong one.
    const fixed = () => lensButton()?.hasAttribute('data-rail-lens-fixed');
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    expect(fixed()).toBe(false);
    await openSearchPage();
    await waitFor(() => expect(fixed()).toBe(true));
    expect(lensButton()?.textContent).toContain('All workspaces');
    expect(lensButton()?.dataset.tip).toBe('Showing: All workspaces. The workspace can’t be changed on this page.');
    expect(lensButton()?.querySelector('i.fa-chevron-right')).toBeNull();
    fireEvent.click(lensButton()!);
    expect(menu()).toBeNull();
    // My tasks' calendar is `/mine?view=calendar`, and `/mine` wears the lens (3d).
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    fireEvent.click(await screen.findByTestId('view-switch-calendar'));
    await waitFor(() => expect(fixed()).toBe(false));
  });

  it('on a page that spans every workspace says so, fixed, never the remembered choice', async () => {
    // Search spans them all: naming the lens there claimed a filter the page does not apply.
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    choose('Studio');
    expect(await screen.findByText('Showing Studio only.')).toBeTruthy();
    await openSearchPage();
    await waitFor(() => expect(lensButton()?.hasAttribute('data-rail-lens-fixed')).toBe(true));
    expect(lensButton()?.querySelector('[data-rail-lens-name]')?.textContent).toBe('All workspaces');
  });

  it('inside a board names the board\'s own workspace, fixed, and narrows no pins', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Gala']));
    fireEvent.click(document.querySelectorAll<HTMLElement>('[data-rail-pin-link]')[1]!);
    await waitFor(() => expect(lensButton()?.hasAttribute('data-rail-lens-fixed')).toBe(true));
    expect(lensButton()?.querySelector('[data-rail-lens-name]')?.textContent).toBe('Gala');
    expect(pinNames()).toEqual(['Programme', 'Gala']);
  });

  it('shows the lens workspace\'s pins only; All workspaces shows every one', async () => {
    const db = await localDb();
    // Ranked between Gala's two: one rail in rank order, as `forRail()` sends it, not grouped by workspace.
    await db.run("insert into pins (tenant_id, space_id, rank) values (2, 20, 'ab')");
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Studio', 'Gala']));
    choose('Studio');
    await waitFor(() => expect(pinNames()).toEqual(['Studio']));
    choose('All workspaces');
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Studio', 'Gala']));
  });

  it('draws custom space glyphs and authenticated pictures in pinned rows', async () => {
    const db = await localDb();
    await db.run("update spaces set icon = 'fas fa-rocket', icon_emoji = null where id = 10");
    await db.run("update spaces set icon_url = 'https://piju.test/spaces/12/icon?v=abc' where id = 12");
    const workspaceImage = vi.fn(async () => 'data:image/jpeg;base64,U1BBQ0U=');
    render(<DesktopWork db={db} today={TODAY} online={false} attachments={{ upload: vi.fn(), open: vi.fn(), workspaceImage }} />);
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Gala']));
    const rows = document.querySelectorAll<HTMLElement>('[data-rail-pin-link]');
    expect(rows[1]?.querySelector('i.fa-rocket')).not.toBeNull();
    await waitFor(() => expect(rows[0]?.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,U1BBQ0U='));
    expect(workspaceImage).toHaveBeenCalledWith('https://web.piju.app/api/v1/spaces/12/icon?v=abc');
  });

  it('arranges the pins with Alt+↓ as the web does, queued as space.reorder_pins; a narrowed rail names its own', async () => {
    const db = await localDb();
    await db.run("insert into pins (tenant_id, space_id, rank) values (2, 20, 'c')");
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Gala', 'Studio']));
    expect(document.querySelector('[data-rail-pins-hint]')?.textContent).toBe('Drag, or Alt + ↑ ↓, to reorder');

    fireEvent.keyDown(document.querySelectorAll('[data-rail-pin-link]')[0]!, { key: 'ArrowDown', altKey: true });
    await waitFor(() => expect(pinNames()).toEqual(['Gala', 'Programme', 'Studio']));
    expect((await entries(db)).map(entry => [entry.type, entry.args])).toEqual([['space.reorder_pins', { space_ids: [10, 12, 20] }]]);

    // Narrowed to Gala, the rail names Gala's two; Studio keeps its slot.
    choose('Gala');
    await waitFor(() => expect(pinNames()).toEqual(['Gala', 'Programme']));
    fireEvent.keyDown(document.querySelectorAll('[data-rail-pin-link]')[1]!, { key: 'ArrowUp', altKey: true });
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Gala']));
    expect((await entries(db)).at(-1)?.args).toEqual({ space_ids: [12, 10] });
    choose('All workspaces');
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Gala', 'Studio']));
  });

  it('puts the rows back where they were saved when this device cannot keep the drop', async () => {
    const source = await localDb();
    let fail = false;
    const db = { ...source, tx: async <T,>(work: () => Promise<T>): Promise<T> => {
      if (fail) throw new Error('disk full');
      return source.tx(work);
    } };
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Gala']));
    fail = true;
    fireEvent.keyDown(document.querySelectorAll('[data-rail-pin-link]')[0]!, { key: 'ArrowDown', altKey: true });
    expect(pinNames()).toEqual(['Gala', 'Programme']);
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Gala']));
    expect(await entries(source)).toEqual([]);
  });

  it('offers no arranging while writes are locked', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} mutationsLocked />);
    await waitFor(() => expect(pinNames()).toEqual(['Programme', 'Gala']));
    fireEvent.keyDown(document.querySelectorAll('[data-rail-pin-link]')[0]!, { key: 'ArrowDown', altKey: true });
    expect(document.querySelector('[data-rail-pins-hint]')).toBeNull();
    expect(await entries(db)).toEqual([]);
  });

  it('says which workspace on hover once the rail is shut', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    expect(lensButton()?.getAttribute('data-tip')).toBe('');
    fireEvent.click(document.querySelector<HTMLElement>('[data-rail-toggle]')!);
    await waitFor(() => expect(lensButton()?.getAttribute('data-tip')).toBe('Showing: All workspaces'));
  });

  /**
   * `Chrome::lens()` dresses each option and the current choice with
   * `Workspaces::images()`; the desktop's comes off `workspaces.image` (the
   * bearer URL the list sent), fetched once through the session's token-holding
   * edge and kept in `marks`, so a later start draws it with no fetch at all.
   */
  it('wears each workspace\'s picture, fetched once and kept for the next start', async () => {
    const db = await localDb();
    const url = 'https://piju.test/api/v1/workspaces/2/image?v=abc';
    await db.run('update workspaces set image = ? where tenant_id = 2', [url]);
    const workspaceImage = vi.fn(async () => 'data:image/jpeg;base64,U1RVRElP');
    const attachments = { upload: vi.fn(), open: vi.fn(), workspaceImage };
    const view = render(<DesktopWork db={db} today={TODAY} online={false} attachments={attachments} />);
    await screen.findByRole('button', { name: 'Gala twelve' });

    fireEvent.click(lensButton()!);
    await waitFor(() => expect(within(menu()!).getByRole('link', { name: 'Studio' }).querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,U1RVRElP'));
    expect(within(menu()!).getByRole('link', { name: 'Gala' }).querySelector('img')).toBeNull();
    expect(workspaceImage).toHaveBeenCalledWith(url);
    fireEvent.click(within(menu()!).getByRole('link', { name: 'Studio' }));
    await waitFor(() => expect(lensButton()?.querySelector('img')).not.toBeNull());

    view.unmount();
    const offline = vi.fn(async () => null);
    render(<DesktopWork db={db} today={TODAY} online={false} attachments={{ ...attachments, workspaceImage: offline }} />);
    await waitFor(() => expect(lensButton()?.querySelector('img')).not.toBeNull());
    expect(offline).not.toHaveBeenCalled();
  });

  it('asks a failing picture\'s URL once a session, not on every re-read of the list', async () => {
    const db = await localDb();
    const url = 'https://piju.test/api/v1/workspaces/2/image?v=fails';
    const refused = vi.fn(async () => null);
    expect(await workspaceImage(db, 2, url, refused)).toBeNull();
    expect(await workspaceImage(db, 2, url, refused)).toBeNull();
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('asks again after a network failure, so the picture comes once the device is online', async () => {
    const db = await localDb();
    const url = 'https://piju.test/api/v1/workspaces/2/image?v=offline';
    const offline = vi.fn(async (): Promise<string | null> => { throw new TypeError('Load failed'); });
    expect(await workspaceImage(db, 2, url, offline)).toBeNull();
    expect(await workspaceImage(db, 2, url, async () => 'data:image/png;base64,AA==')).toBe('data:image/png;base64,AA==');
    expect(offline).toHaveBeenCalledTimes(1);
  });
});
