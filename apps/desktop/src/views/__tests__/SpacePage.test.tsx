/**
 * 3a of `dev-docs/2026-09-23-desktop-board-views.md`: the space page is My
 * Tasks' list scoped to the board — the web's `App/Mine` on `/spaces/{space}`.
 * Every placement on it is the BOARD's (`task.move` with its `space_id`),
 * never the reader's `task.place`.
 *
 * The drag engine is stood in for as `MineRowDrag.test.tsx` does: jsdom has
 * no layout. Everything from the engine's `onDrop` in is real.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { enableDrag } = vi.hoisted(() => ({ enableDrag: vi.fn() }));
vi.mock('../../../../../resources/js/web/seams', () => ({ enableDrag }));
vi.mock('../../../../../resources/js/web/drag/engine', () => ({}));

import { DesktopWork } from '../../screens/DesktopWork';
import { entries as queueEntries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import { GALA, ME } from '@piju/core/view/__tests__/world';
import { localDb, TODAY } from './fixture';
import { listGroups, rowTitles, taskRow } from './mineListDom';

/** A space page records its visit as `space.visit`; these tests count only the commands their gestures queue. */
const entries = async (...args: Parameters<typeof queueEntries>) => (await queueEntries(...args)).filter((entry) => entry.type !== 'space.visit');

afterEach(() => { enableDrag.mockClear(); });

const writes = async (db: Db) => (await entries(db)).map(entry => [entry.type, entry.args]);
const item = (id: number): HTMLElement => document.querySelector(`[data-mine-row-for="${id}"]`) as HTMLElement;

/**
 * The Gala board's own page: its mast, and its sections as the list's groups.
 * The list hides completed tasks by default (owner, 2026-10-12, the web's
 * `SpaceFilters::$hideDoneByDefault` on a space's list too), so Done draws
 * empty; `showDone` presses the filter panel's lit chip to bring them back.
 */
async function onGalaPage(showDone = false): Promise<void> {
  await waitFor(() => expect(screen.getByTestId('mast-name').textContent).toBe('Gala'));
  await waitFor(() => expect(listGroups().map(group => [group.name, group.titles])).toEqual([
    ['No section', ['Draft the running order']],
    ['To do', ['Send the caterer the final headcount', 'Chase the venue about the loading bay', 'Book the hall for the rehearsal', 'Find a spare projector', 'Gala twelve']],
    ['Doing', ['Programmes at the printer']],
    ['Done', showDone ? ['Confirm the AV hire'] : []],
  ]));
}

async function showCompleted(): Promise<void> {
  fireEvent.click(screen.getByTestId('mine-filters-trigger'));
  fireEvent.click(screen.getByTestId('mine-filters-quick-incomplete'));
  await onGalaPage(true);
}

/** The Gala board's own control inside `root` — its tile or pin wears its 🎪. */
function galaIn(root: HTMLElement, rail: boolean): HTMLElement {
  const controls = [...root.querySelectorAll<HTMLElement>('a, button, [role="button"], [role="link"]')].filter(node => (node.closest('nav') !== null) === rail);
  const found = controls.find(node => (node.textContent ?? '').includes('🎪') && (node.textContent ?? '').includes('Gala'));
  if (!found) throw new Error('no Gala control here');
  return found;
}

async function openGala(prepare?: (db: Db) => Promise<unknown>): Promise<Db> {
  const db = await localDb();
  await prepare?.(db);
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
  await onGalaPage();
  return db;
}

describe('the space page', () => {
  it('opens as the board\'s list from Spaces, Home and the rail\'s pins', async () => {
    await openGala();
    // Home's spaces strip.
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    await screen.findByTestId('home-card-today_plan');
    fireEvent.click(galaIn(document.body, false));
    await onGalaPage();
    // The rail's pin.
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    await screen.findByTestId('home-card-today_plan');
    fireEvent.click(galaIn(document.body, true));
    await onGalaPage();
    // Three page loads: past the 5s default when the machine is busy.
  }, 20_000);

  it('a row drag queues one task.move on the board with the row it landed after', async () => {
    const db = await openGala();
    await waitFor(() => expect(enableDrag).toHaveBeenCalled());
    const options = enableDrag.mock.calls.at(-1)![0] as { onDrop(dropped: Element, zone: Element, index: number, neighbours: null): void };

    // Send the caterer… to the end of To do: after Gala twelve.
    const node = item(1);
    const zone = screen.getByTestId(`mine-list-group-section:${GALA}:100`);
    fireEvent.pointerDown(node);
    zone.insertBefore(node, null);
    act(() => options.onDrop(node, zone, 0, null));

    await waitFor(async () => expect(await writes(db)).toEqual([['task.move', { task_id: 1, space_id: 10, section_id: 100, after_id: 12 }]]));
  });

  it('a section pick on a row moves it on the board and never writes task.place', async () => {
    const db = await openGala();

    fireEvent.click(screen.getByTestId('mine-row-section-pick-7-control'));
    fireEvent.click(await screen.findByTestId('mine-row-section-pick-7-option-101'));

    await waitFor(async () => expect(await writes(db)).toEqual([['task.move', { task_id: 7, space_id: 10, section_id: 101, at: 'end' }]]));
    // The bulk bar's section act is the board's too.
    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));
    fireEvent.click(within(taskRow(4)).getByRole('checkbox', { name: 'Select this task' }));
    fireEvent.click(screen.getByTestId('mine-bulk-bar-section-control'));
    fireEvent.click(await screen.findByTestId('mine-bulk-bar-section-option-100'));
    await waitFor(async () => expect((await writes(db)).at(-1)).toEqual(['task.move', { task_id: 4, space_id: 10, section_id: 100, at: 'end' }]));
    expect((await writes(db)).some(([type]) => type === 'task.place')).toBe(false);
  });

  it('a section pick into and out of a done section agrees with the store — TaskService::move()', async () => {
    const db = await openGala();
    const done = async (id: number) => (await db.get<{ c: string | null }>('select completed_at as c from tasks where tenant_id = ? and id = ?', [GALA, id]))?.c != null;
    const ticked = (id: number) => screen.getByTestId(`mine-row-checkbox-${id}`).getAttribute('aria-checked') === 'true';
    await showCompleted();

    fireEvent.click(screen.getByTestId('mine-row-section-pick-7-control'));
    fireEvent.click(await screen.findByTestId('mine-row-section-pick-7-option-102'));
    await waitFor(() => expect(listGroups().find(group => group.name === 'Done')?.titles).toContain('Find a spare projector'));
    await waitFor(async () => expect([ticked(7), await done(7)]).toEqual([true, true]));

    fireEvent.click(screen.getByTestId('mine-row-section-pick-5-control'));
    fireEvent.click(await screen.findByTestId('mine-row-section-pick-5-option-101'));
    await waitFor(() => expect(listGroups().find(group => group.name === 'Doing')?.titles).toContain('Confirm the AV hire'));
    await waitFor(async () => expect([ticked(5), await done(5)]).toEqual([false, false]));
  });

  it('a viewer gets no bulk toggle and no inline edits', async () => {
    await openGala(db => db.run("insert into space_roles (tenant_id, space_id, role) values (?, 10, 'viewer')", [GALA]));
    expect(screen.queryByTestId('mine-bulk-toggle')).toBeNull();
    expect(screen.queryByTestId('mine-row-section-pick-7-control')).toBeNull();
  });

  it('leaving a list ends its bulk mode', async () => {
    await openGala();
    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));
    expect(await screen.findByTestId('mine-bulk-bar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(screen.queryByTestId('mast-name')).toBeNull());
    await waitFor(() => expect(document.querySelector('[data-testid="mine-toolbar"]')).not.toBeNull());
    expect(screen.queryByTestId('mine-bulk-bar')).toBeNull();
  });

  it('edits a row inline only when it is homed on this space', async () => {
    // Find a spare projector lives on Programme and is only listed here.
    await openGala(db => db.run('update tasks set space_id = 12 where tenant_id = ? and id = 7', [GALA]));
    expect(screen.queryByTestId('mine-row-section-pick-7-control')).toBeNull();
    expect(screen.getByTestId('mine-row-section-pick-1-control')).toBeTruthy();
  });

  it('opens editable for a board this device holds no role for', async () => {
    await openGala(db => db.run("insert into space_roles (tenant_id, space_id, role) values (?, 12, 'owner')", [GALA]));
    expect(screen.getByTestId('mine-bulk-toggle')).toBeTruthy();
    expect(screen.getByTestId('mine-row-section-pick-7-control')).toBeTruthy();
  });

  it('names the assignee order in words, and its mast and chip words come from the shared tables', async () => {
    await openGala();
    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.click(screen.getByTestId('mine-sort-add-assignee'));
    await waitFor(() => expect(screen.getByTestId('mine-sort-row-assignee').textContent).toContain('Assignee'));
    expect(screen.getByTestId('mine-sort-row-assignee').textContent).toContain('A to Z');
    expect(screen.getByTestId('mast-identity-icon').getAttribute('aria-label')).toBe('Icon and colour');
    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    expect(screen.getByText('Just my tasks')).toBeTruthy();
  });

  it('filters by assignee as the web space does — Any, Assigned to me, Unassigned, in that order', async () => {
    await openGala();
    const pick = async (value: string) => {
      if (!screen.queryByTestId('mine-filters-panel')) fireEvent.click(screen.getByTestId('mine-filters-trigger'));
      if (!screen.queryByTestId('mine-filters-select-assignee-control')) {
        fireEvent.click(screen.getByTestId('mine-filters-add'));
        fireEvent.click(await screen.findByTestId('mine-filters-add-assignee'));
      }
      fireEvent.click(await screen.findByTestId('mine-filters-select-assignee-control'));
      fireEvent.click(await screen.findByTestId(`mine-filters-select-assignee-option-${value}`));
    };
    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    fireEvent.click(await screen.findByTestId('mine-filters-add-assignee'));
    fireEvent.click(await screen.findByTestId('mine-filters-select-assignee-control'));
    const options = [...document.querySelectorAll('[data-testid^="mine-filters-select-assignee-option-"]')].map(node => node.getAttribute('data-testid'));
    expect(options).toEqual(['', String(ME), 'none'].map(value => `mine-filters-select-assignee-option-${value}`));
    fireEvent.click(await screen.findByTestId(`mine-filters-select-assignee-option-${ME}`));
    await waitFor(() => expect(rowTitles()).toEqual(['Draft the running order']));
    await pick(String(ME));
    await waitFor(() => expect(rowTitles()).toEqual(['Draft the running order']));
    await pick('none');
    await waitFor(() => expect(rowTitles()).toContain('Find a spare projector'));
    expect(rowTitles()).not.toContain('Draft the running order');
    expect(rowTitles()).not.toContain('Chase the venue about the loading bay');
  });

  it('the lit "Just my tasks" chip narrows as the field does and stands for it', async () => {
    await openGala();
    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByText('Just my tasks'));
    await waitFor(() => expect(rowTitles()).toEqual(['Draft the running order']));
    if (!screen.queryByTestId('mine-filters-panel')) fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    expect(screen.queryByTestId('mine-filters-select-assignee-control')).toBeNull();
    expect(screen.getByTestId('mine-filters-trigger').textContent).toBe('1 filter');
  });
});
