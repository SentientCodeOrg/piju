/** Focus and Habits sit under one collapsible "More" row in the rail, shut until opened — and the rail is the reader's to arrange. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { saveProfilePreferences, type ProfilePreferenceEdits } from '@piju/core/actions/write';
import { queuedProfilePreferences } from '@piju/core/store/queue';
import { learnRailLayout, railLayoutOf, rememberRailLayout } from '@piju/core/view/railLayout';
import { DesktopWork } from '../../screens/DesktopWork';
import { homeDb as localDb, TODAY } from '../../views/__tests__/fixture';
import { installDesktopContextMenu } from '../contextMenu';
import { buildChrome } from '../buildChrome';
import { workLabels } from '../../screens/workLabels';

beforeEach(() => localStorage.clear());

const group = () => document.querySelector<HTMLElement>('[data-rail-group="more"]');
/** The rail's rows in order, the group's children after the group. */
const railKeys = () => [...document.querySelectorAll('[data-rail-link], [data-rail-group]')].map(row => row.getAttribute('data-nav-key') ?? `group:${row.getAttribute('data-rail-group')}`);
const dialog = () => screen.findByTestId('rail-layout-dialog');

it('folds Focus and Habits under a More button that opens on a press', async () => {
  render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
  await screen.findByRole('button', { name: 'Gala twelve' });
  const more = group();
  expect(more).not.toBeNull();
  expect(more?.getAttribute('aria-expanded')).toBe('false');
  expect(document.querySelector('[data-nav-key="focus"]')).toBeNull();
  fireEvent.click(more!);
  expect(more?.getAttribute('aria-expanded')).toBe('true');
  expect(document.querySelector('[data-nav-key="focus"]')).not.toBeNull();
  expect(document.querySelector('[data-nav-key="habits"]')).not.toBeNull();
  expect(localStorage.getItem('app.rail.more')).toBe('1');
});

describe('Customise sidebar', () => {
  /** The session's own `savePreferences`, to the letter: a queued `profile.preferences` row, answered at once. */
  const queued = (db: Awaited<ReturnType<typeof localDb>>) => async (edits: ProfilePreferenceEdits) => { await saveProfilePreferences(db, edits); return 'switched' as const; };

  it('is the last row of the open More group, and opens the dialog', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    expect(screen.queryByRole('button', { name: 'Customise sidebar…' })).toBeNull();
    fireEvent.click(group()!);
    fireEvent.click(screen.getByRole('button', { name: 'Customise sidebar…' }));
    expect(within(await dialog()).getByText('Customise sidebar')).not.toBeNull();
  });

  it('saves offline as a queued row and redraws the rail at once', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    fireEvent.click(group()!);
    expect(railKeys()).toEqual(['search', 'home', 'mine', 'notes', 'boards', 'plan', 'group:more', 'focus', 'habits', 'trash', 'customise']);
    fireEvent.click(screen.getByRole('button', { name: 'Customise sidebar…' }));
    const box = within(await dialog());
    // Plan my day goes into More (the switch), Notes moves below Spaces (the arrow).
    fireEvent.click(box.getByRole('switch', { name: /Plan my day/ }));
    fireEvent.click(box.getByRole('button', { name: `Move ${workLabels().notes} down` }));
    fireEvent.click(box.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByTestId('rail-layout-dialog')).toBeNull());

    expect(await queuedProfilePreferences(db)).toEqual({ rail_layout: { order: ['spaces', 'notes', 'plan', 'focus', 'habits', 'trash'], more: ['plan', 'focus', 'habits', 'trash'] } });
    expect((await railLayoutOf(db))?.more).toEqual(['plan', 'focus', 'habits', 'trash']);
    await waitFor(() => expect(railKeys().slice(0, 6)).toEqual(['search', 'home', 'mine', 'boards', 'notes', 'group:more']));
    expect(railKeys()).toContain('plan');
  });

  it('is not offered while writes are locked, nor by the right-click menu', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} mutationsLocked />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    fireEvent.click(group()!);
    expect(screen.queryByRole('button', { name: 'Customise sidebar…' })).toBeNull();
    expect(document.querySelector('.app-sidebar[data-rail-customisable]')).toBeNull();
  });

  it('stands alone after the rows when More is empty, so the dialog is still a press away', async () => {
    const db = await localDb();
    await rememberRailLayout(db, { order: ['notes', 'spaces', 'plan', 'focus', 'habits', 'trash'], more: [] });
    render(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    await waitFor(() => expect(group()).toBeNull());
    expect(railKeys()).toEqual(['search', 'home', 'mine', 'notes', 'boards', 'plan', 'focus', 'habits', 'trash', 'customise']);
    fireEvent.click(screen.getByRole('button', { name: 'Customise sidebar…' }));
    expect(await dialog()).not.toBeNull();
  });

  it('shuts when writes lock under it, and does not pop back when they unlock', async () => {
    const db = await localDb();
    const { rerender } = render(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    fireEvent.click(group()!);
    fireEvent.click(screen.getByRole('button', { name: 'Customise sidebar…' }));
    await dialog();
    rerender(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} mutationsLocked />);
    await waitFor(() => expect(screen.queryByTestId('rail-layout-dialog')).toBeNull());
    rerender(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} />);
    await screen.findByRole('button', { name: 'Customise sidebar…' });
    expect(screen.queryByTestId('rail-layout-dialog')).toBeNull();
  });

  it('redraws a layout learned from another device, with no revision bump behind it', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    expect(group()).not.toBeNull();
    await learnRailLayout(db, { order: ['plan', 'notes', 'spaces', 'focus', 'habits', 'trash'], more: [] });
    await waitFor(() => expect(railKeys().slice(0, 4)).toEqual(['search', 'home', 'mine', 'plan']));
    expect(group()).toBeNull();
  });

  it('is offered by a right-click on a rail row, and opens the dialog', async () => {
    installDesktopContextMenu();
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} onPreferences={queued(db)} />);
    await screen.findByRole('button', { name: 'Gala twelve' });
    // The group row has no page on the web: Customise is its only item.
    fireEvent.contextMenu(group()!, { clientX: 20, clientY: 20 });
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map(item => item.textContent)).toEqual(['Customise sidebar…']);
    fireEvent.click(items[0]!);
    expect(await dialog()).not.toBeNull();
  });
});

describe('buildChrome\'s arrangement', () => {
  const input = (over: Partial<Parameters<typeof buildChrome>[0]> = {}): Parameters<typeof buildChrome>[0] => ({
    labels: workLabels(), brandWide: '', accountLabel: 'Me', route: { kind: 'home' }, title: '', pins: [], workspaces: [], lens: null,
    onLens: () => undefined, onNavigate: () => undefined, onOpenBoard: () => undefined, onSignOut: () => undefined, onHome: () => undefined, habitsEnabled: true, photo: null, ...over,
  });
  const shape = (rows: ReturnType<typeof buildChrome>['destinations']): unknown[] => rows.map(row => row.children ? [row.key, row.children.map(child => child.key)] : row.key);

  it('keeps today\'s rail with no saved layout: More holds Focus, Habits and Trash', () => {
    expect(shape(buildChrome(input()).destinations)).toEqual(['search', 'home', 'mine', 'notes', 'boards', 'plan', ['more', ['focus', 'habits', 'trash']]]);
  });

  it('keeps Focus and Trash in More when Habits is off, and a saved single row in More stays a group', () => {
    expect(shape(buildChrome(input({ habitsEnabled: false })).destinations).slice(-2)).toEqual(['plan', ['more', ['focus', 'trash']]]);
    const saved = { order: ['notes', 'spaces', 'plan', 'trash', 'focus'], more: ['focus'] };
    expect(shape(buildChrome(input({ habitsEnabled: false, railLayout: saved })).destinations).slice(-2)).toEqual(['trash', ['more', ['focus']]]);
  });

  it('applies a saved order, empties More into nothing, and names the web\'s keys in the dialog\'s rows', () => {
    const saved = { order: ['plan', 'focus', 'spaces', 'notes', 'habits', 'trash'], more: [] };
    const chrome = buildChrome(input({ railLayout: saved, onRailLayout: async () => undefined }));
    expect(shape(chrome.destinations)).toEqual(['search', 'home', 'mine', 'plan', 'focus', 'boards', 'notes', 'habits', 'trash']);
    expect(chrome.customise?.rows.map(row => row.key)).toEqual(['notes', 'spaces', 'plan', 'focus', 'habits', 'trash']);
    expect(chrome.customise?.layout).toEqual(saved);
    expect(chrome.customise?.defaults).toEqual({ order: ['notes', 'spaces', 'plan', 'focus', 'habits', 'trash'], more: ['focus', 'habits', 'trash'] });
  });

  it('draws no Customise sidebar without a way to save', () => {
    expect(buildChrome(input()).customise).toBeUndefined();
  });
});
