/**
 * Right-click in the desktop window (`chrome/contextMenu.ts`): the WebView's
 * own menu only in a text field, a link out of the app offers the browser,
 * and every task row with a ⋯ opens that ⋯'s menu at the pointer — Home's
 * rows and the drawer's sub-task rows here; My Tasks' list answers its own
 * (`MineRowMenu.integration.test.tsx`).
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { RAIL_CUSTOMISE } from '../../../../../resources/js/web/contextMenu';
import { installDesktopContextMenu } from '../contextMenu';
import { DesktopWork } from '../../screens/DesktopWork';
import { drawerDb as homeDb, homeRowName, openHomeTask, ownEverything, TODAY } from '../../views/__tests__/fixture';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));

beforeAll(() => installDesktopContextMenu());
afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.mocked(openUrl).mockClear(); });

const rightClick = (node: Element, x = 40, y = 20) => fireEvent.contextMenu(node, { clientX: x, clientY: y });
const itemNames = (menu: HTMLElement) => within(menu).getAllByRole('menuitem').map(item => item.getAttribute('aria-label'));

describe('the window', () => {
  it('keeps the WebView\'s own menu in a text field and takes it away everywhere else', () => {
    document.body.innerHTML = '<input type="text"><textarea></textarea><div contenteditable="true">x</div><p>plain</p>';
    for (const field of document.querySelectorAll('input, textarea, [contenteditable]')) expect(rightClick(field)).toBe(true);
    expect(rightClick(document.querySelector('p')!)).toBe(false);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('offers a link out of the app to the browser — and an in-app link nothing', () => {
    document.body.innerHTML = '<a href="https://example.test/page">out</a><a href="/items/3/open">in</a>';
    rightClick(screen.getByText('in'));
    expect(screen.queryByRole('menu')).toBeNull();

    rightClick(screen.getByText('out'), 60, 30);
    // Placed by the web's own `float.ts` `place()`, which jsdom cannot measure.
    const menu = screen.getByRole('menu', { name: 'What you can do with this link' });
    expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Open in new tab']);
    fireEvent.click(within(menu).getByRole('menuitem'));
    expect(openUrl).toHaveBeenCalledWith('https://example.test/page');
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('the rail', () => {
  it('offers a destination and a pinned space their page on the web', () => {
    document.body.innerHTML = '<div data-nav-key="plan">Plan</div><div data-rail-pin="13"><span>Site</span></div>';
    rightClick(screen.getByText('Plan'));
    expect(within(screen.getByRole('menu')).getByRole('menuitem').textContent).toBe('Open in the web app');
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem'));
    expect(openUrl).toHaveBeenCalledWith('https://web.piju.app/plan');

    rightClick(screen.getByText('Site'));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem'));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/spaces/13');
  });

  it('adds Customise sidebar to a destination and the More group — not to a pin, and not while the rail cannot be arranged', () => {
    const raised: string[] = [];
    document.addEventListener(RAIL_CUSTOMISE, () => raised.push('customise'), { once: true });
    document.body.innerHTML = '<aside class="app-sidebar" data-rail-customisable><div data-nav-key="plan">Plan</div><button data-rail-group="more">More</button><div data-rail-pin="13"><span>Site</span></div></aside>';

    rightClick(screen.getByText('Plan'));
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Open in the web app', 'Customise sidebar…']);
    fireEvent.click(within(screen.getByRole('menu')).getByText('Customise sidebar…'));
    expect(raised).toEqual(['customise']);
    expect(screen.queryByRole('menu')).toBeNull();

    // The group has no page on the web: Customise alone.
    rightClick(screen.getByText('More'));
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Customise sidebar…']);

    rightClick(screen.getByText('Site'));
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Open in the web app']);

    document.body.innerHTML = '<aside class="app-sidebar"><button data-rail-group="more">More</button></aside>';
    rightClick(screen.getByText('More'));
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('a task row', () => {
  it('opens Home\'s row menu at the pointer — the ⋯\'s own menu', async () => {
    const db = await homeDb();
    await ownEverything(db);
    render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    const open = await screen.findByRole('button', { name: homeRowName('Gala twelve') });
    const row = open.closest('[data-task-row]')!;

    fireEvent.click(row.querySelector('[data-row-menu]')!);
    const fromDots = itemNames(await screen.findByTestId('row-menu-panel'));
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByTestId('row-menu-panel')).toBeNull());

    // On the title, which is not a link: the row still answers.
    expect(rightClick(open, 120, 90)).toBe(false);
    const panel = await screen.findByTestId('row-menu-panel');
    expect(itemNames(panel)).toEqual(fromDots);
    expect(fromDots.length).toBeGreaterThan(3);
    expect(panel.style.left).toBe('120px');
    expect(panel.style.top).toBe('90px');
  });

  it('opens the drawer sub-task\'s row menu', async () => {
    const db = await homeDb();
    await ownEverything(db);
    render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    await openHomeTask('Book the hall for the rehearsal');
    await screen.findByTestId('task-detail');
    const sub = document.querySelector('[data-subtask-row][data-task-id="8"]')!;
    rightClick(sub.querySelector('input')!);
    expect(within(await screen.findByTestId('task-detail-subtask-menu-panel')).getAllByRole('menuitem').length).toBeGreaterThan(0);
  });
});
