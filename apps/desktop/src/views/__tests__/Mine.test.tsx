import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork, MINE_TOOLBAR_KEY } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberPeople, rememberWorkspaces, readMark, writeMark } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { LabelLinkRow, LabelRow, LinkRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { entries } from '@piju/core/store/queue';
import { findGroup, groupNames, listGroups, rowTitles, taskRow } from './mineListDom';
import { sortsFromParam } from '../MineToolbar';
import { hex } from '../mineList';
import { openQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { listFirst } from './fixture';

const sheet = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const desktopCss = sheet('../../styles.css');
/** My tasks' rules, the web's and this window's alike — `app.css` and `styles.css` both import it. */
const mineCss = sheet('../../../../../resources/css/shared/mine.css');

/** Every selector of every rule in a sheet, one per list member, whitespace collapsed. */
function selectors(css: string): string[] {
  const out: string[] = [];
  for (const [, prelude] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)) {
    // A rule right after an `@import …;` shares its prelude; keep the rule's half.
    const text = prelude.split(';').pop()!.trim();
    if (text === '' || text.startsWith('@')) continue;
    let depth = 0;
    let current = '';
    for (const char of text) {
      depth += char === '(' ? 1 : char === ')' ? -1 : 0;
      if (char === ',' && depth === 0) { out.push(current); current = ''; } else current += char;
    }
    out.push(current);
  }
  // Spacing around a combinator and the quote style do not make a new selector.
  return out.map(selector => selector.replace(/\s+/g, ' ').replace(/\s*([>+~])\s*/g, '$1').replace(/'/g, '"').trim()).filter(Boolean);
}

/** The partial's selectors a sheet states again — a re-copy, which drifts the first time one side is edited. */
const repeatedIn = (css: string): string[] => {
  const own = new Set(selectors(mineCss));
  return [...new Set(selectors(css).filter(selector => own.has(selector)))].sort();
};

// The header's `+ Add task` opens the shell's quick add — its engine is not wired in a bare `DesktopWork`.
vi.mock('@piju/ui/components/app/quickAdd/quickAddState', async (original) => ({
  ...(await original<object>()),
  openQuickAdd: vi.fn(() => true),
}));

/**
 * A fixture built for the toolbar, not the shared `world()` one — every task
 * sits on the reader's OWN board, so `mineWhere`'s `PERSONAL` clause carries
 * all four regardless of who they are assigned to. That is what gives the
 * priority, assignee and label pickers something to answer with, which the
 * `all`-scope-but-only-ME's-own-assignments shape of `fixture.ts`'s world
 * does not.
 */
const TODAY = '2026-09-05';
const WS = 1;
const ME = 501;
const ADA = 502;
const BOARD = 11;
/** A team board task 2 is also listed on — its row's shared-board badge. */
const TEAM = 12;

const space = (over: Partial<SpaceRow> & { id: number; name: string }): SpaceRow => ({
  color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
  ...over,
});

const task = (over: Partial<TaskRow> & { id: number; space_id: number; title: string }): TaskRow => ({
  parent_task_id: null, description: null, client_token: null, type: 'task',
  assigned_to: null, start_date: null, due_date: null, due_time: null,
  duration_minutes: null, priority: 'medium',
  completed_at: null, updated_at: '2026-09-01T09:00:00+00:00',
  ...over,
});

const link = (over: Partial<LinkRow> & { task_id: number; space_id: number }): LinkRow => ({
  section_id: null, rank: 'a', is_home: true, is_listed: true, ...over,
});

const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] },
  ...over,
});

async function mineDb(): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);

  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberPeople(db, WS, [{ id: ME, name: 'Reader', initials: 'R' }, { id: ADA, name: 'Ada', initials: 'A' }]);

  const labels: LabelRow[] = [{ id: 900, space_id: BOARD, name: 'Bug', color: '#ff0000' }];
  const labelLinks: LabelLinkRow[] = [{ task_id: 1, label_id: 900 }];

  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space({ id: BOARD, name: 'My board' }), space({ id: TEAM, name: 'Team board', visibility: 'team' })],
    tasks: [
      task({ id: 1, space_id: BOARD, title: 'Alpha urgent', priority: 'urgent', due_date: TODAY }),
      task({ id: 2, space_id: BOARD, title: 'Beta low', priority: 'low', due_date: '2026-09-10', assigned_to: ADA }),
      task({ id: 3, space_id: BOARD, title: 'Gamma done', priority: 'medium', due_date: TODAY, completed_at: `${TODAY}T08:00:00+00:00` }),
      task({ id: 4, space_id: BOARD, title: 'Delta mine', priority: 'medium', due_date: null, assigned_to: ME }),
    ],
    links: [
      link({ task_id: 1, space_id: BOARD }),
      link({ task_id: 2, space_id: BOARD }),
      link({ task_id: 2, space_id: TEAM, is_home: false }),
      link({ task_id: 3, space_id: BOARD }),
      link({ task_id: 4, space_id: BOARD }),
    ],
    labels,
    labelLinks,
  }));

  return db;
}

/**
 * `mineDb()` plus one done card NOT due today — overdue, so it lands under a
 * heading neither of the shared fixture's other cards already proves. Item
 * 1's own fix (`packages/core/view/mine.ts`'s `shapeMyTasks`) is that a done
 * card draws unless `hideDone`, whatever its due date; a fixture whose only
 * done card happens to be due today cannot tell that apart from the old,
 * narrower "only if due today" rule.
 *
 * ⚠️ ONE `applyPull`, NOT A SECOND ADDITIVE ONE. A `reset: false` pull with
 * only the new task listed reads as a genuine sync delta and drops every
 * row this pull did not mention — the fixture helpers here are whole-set,
 * same as the real feed — so a second call left only the new and the
 * undated card standing. One pull, five tasks, keeps `mineDb()`'s own four
 * untouched and every other test that calls it alone unaffected.
 */
async function mineDbWithLateDone(): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);

  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberPeople(db, WS, [{ id: ME, name: 'Reader', initials: 'R' }, { id: ADA, name: 'Ada', initials: 'A' }]);

  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space({ id: BOARD, name: 'My board' })],
    tasks: [
      task({ id: 1, space_id: BOARD, title: 'Alpha urgent', priority: 'urgent', due_date: TODAY }),
      task({ id: 2, space_id: BOARD, title: 'Beta low', priority: 'low', due_date: '2026-09-10', assigned_to: ADA }),
      task({ id: 3, space_id: BOARD, title: 'Gamma done', priority: 'medium', due_date: TODAY, completed_at: `${TODAY}T08:00:00+00:00` }),
      task({ id: 4, space_id: BOARD, title: 'Delta mine', priority: 'medium', due_date: null, assigned_to: ME }),
      task({ id: 5, space_id: BOARD, title: 'Epsilon overdue done', priority: 'medium', due_date: '2026-08-20', completed_at: '2026-08-20T08:00:00+00:00' }),
    ],
    links: [
      link({ task_id: 1, space_id: BOARD }),
      link({ task_id: 2, space_id: BOARD }),
      link({ task_id: 3, space_id: BOARD }),
      link({ task_id: 4, space_id: BOARD }),
      link({ task_id: 5, space_id: BOARD }),
    ],
  }));

  return db;
}

const opened: Db[] = [];
afterEach(async () => {
  cleanup();
  document.querySelectorAll('[data-app-bar-page], [data-app-bar-page-actions]').forEach(node => node.remove());
  await Promise.all(opened.splice(0).map(db => db.close()));
});

/** The shell's app bar anchors (`chrome/AppBar.tsx`) — the masthead portals into them. */
function appBar(): { lead: HTMLElement; actions: HTMLElement } {
  document.body.insertAdjacentHTML('beforeend', '<span id="app-bar-page" data-app-bar-page></span><div id="app-bar-page-actions" data-app-bar-page-actions></div>');
  return { lead: document.getElementById('app-bar-page')!, actions: document.getElementById('app-bar-page-actions')! };
}

async function openMine(db: Db, showDone = true) {
  if (!document.getElementById('app-bar-page')) appBar();
  // The list hides completed tasks by default; most of these fixtures draw their done cards, so they ask for them.
  if (showDone && !(await readMark(db, MINE_TOOLBAR_KEY))) await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ narrow: { hideDone: false } }));
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup('No section');
}

const titles = () => rowTitles();

/** Opens the filter panel, reveals the field if it is not drawn yet, and picks one of its options. */
async function narrowBy(dimension: string, value: string): Promise<void> {
  if (!screen.queryByTestId('mine-filters-panel')) fireEvent.click(screen.getByTestId('mine-filters-trigger'));
  if (!screen.queryByTestId(`mine-filters-select-${dimension}-control`)) {
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    fireEvent.click(await screen.findByTestId(`mine-filters-add-${dimension}`));
  }
  fireEvent.click(await screen.findByTestId(`mine-filters-select-${dimension}-control`));
  fireEvent.click(await screen.findByTestId(`mine-filters-select-${dimension}-option-${value}`));
}

/** The opened drawer's title — a box when the reader may edit it, a heading when not. */
async function drawerTitle(): Promise<string> {
  const title = await screen.findByTestId('task-detail-title');
  return title instanceof HTMLTextAreaElement || title instanceof HTMLInputElement ? title.value : title.textContent ?? '';
}

describe('the My tasks toolbar', () => {
  it('shows every card on the reader\'s own board by default, grouped by section in manual order', async () => {
    const db = await mineDbWithLateDone();
    opened.push(db);
    await openMine(db);

    expect(await screen.findByDisplayValue('Alpha urgent')).toBeTruthy();
    expect(screen.getByDisplayValue('Beta low')).toBeTruthy();
    expect(screen.getByDisplayValue('Gamma done')).toBeTruthy();
    expect(screen.getByDisplayValue('Delta mine')).toBeTruthy();
    // ⚠️ A DONE CARD NOT DUE TODAY, drawn by default — item 1's own fix.
    expect(screen.getByDisplayValue('Epsilon overdue done')).toBeTruthy();
    // The web's defaults: sections (every row here is unsectioned), and
    // manual order — equal ranks, so the id decides.
    expect(listGroups()).toEqual([
      { name: 'No section', count: '5', titles: ['Alpha urgent', 'Beta low', 'Gamma done', 'Delta mine', 'Epsilon overdue done'] },
    ]);
    expect(screen.getByTestId('mine-group-trigger').textContent).toContain('Group');
    expect(screen.queryByTestId('mine-group-off')).toBeNull();
    // Nothing sorted: the trigger says "Sort", no ✕, and the panel is the web's empty "Manual" state.
    expect(screen.getByTestId('mine-sort-trigger').textContent).toBe('Sort');
    expect(screen.queryByTestId('mine-sort-off')).toBeNull();
    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    expect(screen.getByTestId('mine-sort-empty').textContent).toContain('Manual');
    expect(screen.queryByTestId('mine-sort-rows')).toBeNull();
  });

  it('orders manually by the reader\'s placement, then the board\'s rank, unplaced last', async () => {
    const db = await mineDb();
    opened.push(db);
    // Board ranks put Delta first; the reader's own placement moves Gamma above everything.
    await db.run(`update links set rank = case task_id when 4 then 'a' when 1 then 'b' when 2 then 'c' else 'd' end where space_id = ?`, [BOARD]);
    await db.run(`insert into mine_links (tenant_id, task_id, section_id, rank) values (?, 3, null, '0')`, [WS]);
    await openMine(db);

    expect(titles()).toEqual(['Gamma done', 'Delta mine', 'Alpha urgent', 'Beta low']);
  });

  it('draws a row\'s chips, avatar and date words', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    const alpha = taskRow(1);
    expect(within(alpha).getByText('Bug')).toBeTruthy();
    expect(within(alpha).getByText('Urgent')).toBeTruthy();
    expect(within(alpha).getByText('Today')).toBeTruthy();
    expect(within(alpha).queryByText('Only me')).toBeNull();
    // The assignee column starts hidden on My tasks (the web's `-assignee`).
    expect(within(alpha).queryByText('Unassigned')).toBeNull();

    const beta = taskRow(2);
    expect(within(beta).queryByText('Ada')).toBeNull();
    expect(within(beta).getByText('Thursday')).toBeTruthy();
    expect(within(beta).getByTitle('2026-09-10')).toBeTruthy();
    expect(within(beta).getByText('Low')).toBeTruthy();
    // An editable row's priority is its picker, and it names Medium too; a
    // viewer row's "Medium draws no chip" is `MineEdit.test.tsx`'s.
    expect(within(screen.getByTestId('mine-row-cell-priority-4')).getByText('Medium')).toBeTruthy();
  });

  it('carries the shared-board badge\'s words in `data-tip`, for the shared tooltip driver', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    const badge = screen.getByTestId('mine-row-shared-2');
    expect(badge.getAttribute('data-tip')).toBe('On 2 spaces');
    // One board only: no badge at all.
    expect(screen.queryByTestId('mine-row-shared-1')).toBeNull();
  });

  it('○ queues task.complete for the row\'s own workspace, and Enter on the focused row opens it', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-row-checkbox-1'));
    await waitFor(async () => expect((await entries(db)).map(entry => [entry.tenantId, entry.type, entry.args])).toEqual([[WS, 'task.complete', { task_id: 1 }]]));

    // ↓ walks the rows (the web's `cursor/row.ts`, which walks only what is drawn); Enter opens the one with the focus.
    const drawn = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    fireEvent.click(taskRow(1));
    taskRow(1).focus();
    fireEvent.keyDown(taskRow(1), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(taskRow(2));
    drawn.mockRestore();
    fireEvent.keyDown(taskRow(2), { key: 'Enter' });
    expect(await drawerTitle()).toBe('Beta low');
  });

  /**
   * ⚠️ FINDING 8(a). The previous test's own final assertion — the panel
   * shows the row's title — passes whether Mine's own `onKeyDown` opened it
   * OR `stopPropagation()` never ran and the web's `cursor/row.ts` (bound on
   * `document`, above this list) opened the SAME task a second time: either
   * path lands on the same title, so deleting the call there stayed green.
   * `selecting` mode is where the two disagree — Mine's own handler must
   * open nothing while ticking, and only `stopPropagation()` stops
   * `row.ts`'s document-level Enter from opening it anyway.
   */
  it('Enter on a row while ticking opens nothing — stopPropagation keeps row.ts from opening it too', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    const drawn = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    // A click sets `row.ts`'s own cursor onto row 1 (its document `click`
    // listener), the same way the test above relies on for its ArrowDown.
    fireEvent.click(taskRow(1));
    taskRow(1).focus();

    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));
    taskRow(1).focus();
    fireEvent.keyDown(taskRow(1), { key: 'Enter' });
    drawn.mockRestore();

    // `TaskDrawer.open()` (rowCursor.ts) resolves through a real db query —
    // give a wrongly-opened panel every chance to land before asserting none did.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(document.querySelector('[data-task-panel]')).toBeNull();
    expect(screen.queryByTestId('task-detail')).toBeNull();
  });

  it('narrows by priority', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    await narrowBy('priority', 'urgent');

    await waitFor(() => expect(titles()).toEqual(['Alpha urgent']));
  });

  it('filters by kind: a kind no task has empties the list', async () => {
    const db = await mineDb();
    await openMine(db);
    expect(titles().length).toBeGreaterThan(0);

    await narrowBy('kind', 'approval');

    await waitFor(() => expect(titles()).toEqual([]));
  });

  it('offers creator and creation date filters from the synced task facts', async () => {
    const db = await mineDb();
    opened.push(db);
    await db.run('update tasks set created_by = ?, created_at = ? where id = 1', [ME, `${TODAY}T09:00:00+00:00`]);
    await db.run('update tasks set created_by = ?, created_at = ? where id = 2', [ADA, '2026-08-01T09:00:00+00:00']);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    const offered = [...document.querySelectorAll('[role="menuitem"][data-testid^="mine-filters-add-"]')].map(node => node.getAttribute('data-testid'));
    expect(offered).toEqual(['creator', 'priority', 'kind', 'label', 'done', 'due', 'created', 'modified', 'completed', 'space'].map(one => `mine-filters-add-${one}`));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    await narrowBy('creator', String(ME));
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent']));
    fireEvent.click(screen.getByTestId('mine-filters-drop-creator'));
    await narrowBy('created', 'today');
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent']));
  });

  it('narrows to one workspace\'s board when two workspaces each hold a board with the same id', async () => {
    const db = await mineDb();
    opened.push(db);
    await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
    await applyPull(db, 2, page({
      spaces: [space({ id: TEAM, name: 'Studio team', visibility: 'team' })],
      tasks: [task({ id: 20, space_id: TEAM, title: 'Zulu studio', assigned_to: ME })],
      links: [link({ task_id: 20, space_id: TEAM })],
    }));
    await openMine(db);

    await narrowBy('space', `${WS}:${TEAM}`);
    await waitFor(() => expect(titles()).toEqual(['Beta low']));
    await narrowBy('space', `2:${TEAM}`);
    await waitFor(() => expect(titles()).toEqual(['Zulu studio']));
  });

  it('narrows by every deadline window the web offers', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    await narrowBy('due', 'week');
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Gamma done']));
    await narrowBy('due', 'today');
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Gamma done']));
    await narrowBy('due', 'none');
    await waitFor(() => expect(titles()).toEqual(['Delta mine']));
    await narrowBy('due', 'set');
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Gamma done']));
    await narrowBy('due', 'month');
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Gamma done']));
  });

  it('narrows by when a task was finished and when it last changed', async () => {
    const db = await mineDbWithLateDone();
    opened.push(db);
    await db.run(`update tasks set updated_at = ? where id = 4`, [`${TODAY}T10:00:00+00:00`]);
    await openMine(db);

    await narrowBy('completed', 'today');
    await waitFor(() => expect(titles()).toEqual(['Gamma done']));
    await narrowBy('completed', 'month');
    await waitFor(() => expect(titles()).toEqual(['Gamma done', 'Epsilon overdue done']));
    await narrowBy('completed', 'none');
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Delta mine']));
    fireEvent.click(screen.getByTestId('mine-filters-drop-completed'));
    await narrowBy('modified', 'today');
    await waitFor(() => expect(titles()).toEqual(['Delta mine']));
  });

  it('offers every label without a board first, "Unlabelled" too, and narrows by either', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    await narrowBy('label', '900');
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent']));
    await narrowBy('label', 'none');
    await waitFor(() => expect(titles()).toEqual(['Beta low', 'Gamma done', 'Delta mine']));
  });

  it('a group row regroups, and the address never moves', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);
    const before = location.href;

    fireEvent.click(screen.getByTestId('mine-group-trigger'));
    fireEvent.click(screen.getByTestId('mine-group-option-priority'));

    await findGroup('Urgent');
    expect(groupNames()).toEqual(['Urgent', 'Medium', 'Low']);
    expect(location.href).toBe(before);

    // The panel stays open over the new list; the next row regroups again.
    fireEvent.click(screen.getByTestId('mine-group-option-space'));
    await findGroup('My board');
    expect(groupNames()).toEqual(['My board']);
  });

  it('adds, flips, moves and removes sort rows, and the rows follow', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    // Manual order, the default: equal ranks, so the id.
    expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Gamma done', 'Delta mine']);

    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.click(screen.getByTestId('mine-sort-add-due'));
    // Deadline: undated last.
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Gamma done', 'Beta low', 'Delta mine']));
    expect(screen.getByTestId('mine-sort-trigger').textContent).toBe('1 sort');
    // Priority under deadline: only the Today tie (urgent Alpha, medium Gamma) could move, and it is already urgent-first.
    fireEvent.click(screen.getByTestId('mine-sort-add-priority'));
    await waitFor(() => expect(screen.getByTestId('mine-sort-rows').textContent).toContain('Priority'));
    expect(screen.getByTestId('mine-sort-trigger').textContent).toBe('2 sorts');
    // Up: priority first — urgent, the two mediums by deadline, then low.
    fireEvent.click(screen.getByTestId('mine-sort-up-priority'));
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Gamma done', 'Delta mine', 'Beta low']));
    // Flip deadline: the medium tie runs latest first — and undated stays last.
    fireEvent.click(screen.getByTestId('mine-sort-dir-due'));
    await waitFor(() => expect(screen.getByTestId('mine-sort-row-due').textContent).toContain('Latest first'));
    expect(titles()).toEqual(['Alpha urgent', 'Gamma done', 'Delta mine', 'Beta low']);
    // Flip priority: low first.
    fireEvent.click(screen.getByTestId('mine-sort-dir-priority'));
    await waitFor(() => expect(titles()).toEqual(['Beta low', 'Gamma done', 'Delta mine', 'Alpha urgent']));
    // Drop priority: deadline, latest first, undated still last.
    fireEvent.click(screen.getByTestId('mine-sort-drop-priority'));
    await waitFor(() => expect(titles()).toEqual(['Beta low', 'Alpha urgent', 'Gamma done', 'Delta mine']));
    // Clear: back to manual order, and the ✕ goes with it.
    fireEvent.click(screen.getByTestId('mine-sort-clear'));
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Gamma done', 'Delta mine']));
    expect(screen.queryByTestId('mine-sort-off')).toBeNull();
    expect(screen.getByTestId('mine-sort-empty')).toBeTruthy();
    expect(location.hash).toBe('');
  });

  /**
   * `modified` — the web's `TaskSort::MODIFIED`, added alongside the fix that
   * makes local edits keep `tasks.updated_at` current (`packages/core/store/
   * apply.ts`). Newest edited first under `asc`, `completed`'s own inversion.
   */
  it('adds a modified sort, newest edit first', async () => {
    const db = await mineDb();
    opened.push(db);

    await db.run('update tasks set updated_at = ? where id = ?', ['2026-08-01T00:00:00+00:00', 1]);
    await db.run('update tasks set updated_at = ? where id = ?', ['2026-09-05T00:00:00+00:00', 2]);
    await db.run('update tasks set updated_at = ? where id = ?', ['2026-08-20T00:00:00+00:00', 3]);
    await db.run('update tasks set updated_at = ? where id = ?', ['2026-09-01T00:00:00+00:00', 4]);

    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.click(screen.getByTestId('mine-sort-add-modified'));

    await waitFor(() => expect(titles()).toEqual(['Beta low', 'Delta mine', 'Gamma done', 'Alpha urgent']));
    expect(screen.getByTestId('mine-sort-trigger').textContent).toBe('1 sort');
  });

  it('hides done work by default, and shows it once asked', async () => {
    const db = await mineDbWithLateDone();
    opened.push(db);
    await openMine(db, false);

    // ⚠️ THE LIST'S DEFAULT (web: `done` absent), not a filter: the count stays empty and the chip is lit.
    expect(await screen.findByDisplayValue('Alpha urgent')).toBeTruthy();
    expect(screen.queryByDisplayValue('Gamma done')).toBeNull();
    expect(screen.queryByDisplayValue('Epsilon overdue done')).toBeNull();
    expect(screen.getByTestId('mine-filters-trigger').textContent).not.toMatch(/\d/);

    // Pressing the lit chip shows them (a done card not due today too), and pressing again hides them.
    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    expect(screen.getByTestId('mine-filters-quick-incomplete-state')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mine-filters-quick-incomplete'));
    expect(await screen.findByDisplayValue('Gamma done')).toBeTruthy();
    expect(screen.getByDisplayValue('Epsilon overdue done')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mine-filters-quick-incomplete'));
    await waitFor(() => expect(screen.queryByDisplayValue('Gamma done')).toBeNull());
  });

  it('each quick chip narrows, and a lit one clears itself', async () => {
    const db = await mineDbWithLateDone();
    opened.push(db);
    await openMine(db);
    fireEvent.click(screen.getByTestId('mine-filters-trigger'));

    fireEvent.click(screen.getByTestId('mine-filters-quick-completed'));
    await waitFor(() => expect(titles()).toEqual(['Gamma done', 'Epsilon overdue done']));
    fireEvent.click(screen.getByTestId('mine-filters-quick-completed'));
    // Off again, the list's default hides finished tasks; the lit "Incomplete" chip asks to see them.
    fireEvent.click(screen.getByTestId('mine-filters-quick-incomplete'));

    fireEvent.click(screen.getByTestId('mine-filters-quick-overdue'));
    await waitFor(() => expect(titles()).toEqual(['Epsilon overdue done']));
    // Overdue and next 7 days share one field: pressing the other switches.
    fireEvent.click(screen.getByTestId('mine-filters-quick-due-week'));
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Gamma done']));
    fireEvent.click(screen.getByTestId('mine-filters-quick-due-week'));
    await waitFor(() => expect(titles()).toHaveLength(5));
  });

  it('a second press on a chip reads the choice the first one made, not the list still being re-read', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);
    fireEvent.click(screen.getByTestId('mine-filters-trigger'));

    // Two presses before any re-read lands: on, then off again.
    fireEvent.click(screen.getByTestId('mine-filters-quick-incomplete'));
    fireEvent.click(screen.getByTestId('mine-filters-quick-incomplete'));

    await new Promise(resolve => setTimeout(resolve, 50));
    await waitFor(() => expect(titles()).toHaveLength(4));
    expect(screen.queryByTestId('mine-filters-quick-incomplete-state')).toBeNull();
    expect(screen.queryByTestId('mine-filters-clear')).toBeNull();
  });

  it('puts the caret in a field just added, and hands it to "+ Add filter" when the field\'s ✕ removes it', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    fireEvent.click(await screen.findByTestId('mine-filters-add-priority'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('mine-filters-select-priority-control')));

    fireEvent.click(screen.getByTestId('mine-filters-drop-priority'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('mine-filters-add')));
  });

  it('Escape closes the nearest thing: the "+ Add filter" menu, then an open select, then the panel', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    fireEvent.keyDown(await screen.findByTestId('mine-filters-add-priority'), { key: 'Escape' });
    expect(screen.queryByTestId('mine-filters-add-panel')).toBeNull();
    expect(screen.getByTestId('mine-filters-panel')).toBeTruthy();

    await narrowBy('priority', 'urgent');
    const control = screen.getByTestId('mine-filters-select-priority-control');
    fireEvent.click(control);
    await screen.findByTestId('mine-filters-select-priority-list');
    fireEvent.keyDown(control, { key: 'Escape' });
    expect(screen.queryByTestId('mine-filters-select-priority-list')).toBeNull();
    expect(screen.getByTestId('mine-filters-panel')).toBeTruthy();

    // Focus inside the panel: it closes and the caret goes back to the trigger.
    control.focus();
    fireEvent.keyDown(control, { key: 'Escape' });
    expect(screen.queryByTestId('mine-filters-panel')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('mine-filters-trigger'));
  });

  it('Escape with the focus outside an open panel closes it and leaves the focus where it was', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    taskRow(1).focus();
    fireEvent.keyDown(taskRow(1), { key: 'Escape' });

    expect(screen.queryByTestId('mine-sort-panel')).toBeNull();
    expect(document.activeElement).toBe(taskRow(1));
  });

  it('a press outside the open panel closes it — toolbar-popovers plan step 8b, the web\'s useMinePickerOutsidePress reused as-is', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    expect(screen.getByTestId('mine-sort-panel')).toBeTruthy();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('mine-sort-panel')).toBeNull();
  });

  it('a press inside the open panel leaves it open', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.pointerDown(screen.getByTestId('mine-sort-panel'));

    expect(screen.getByTestId('mine-sort-panel')).toBeTruthy();
  });

  it('hoists the Filter "+ Add filter" menu out of the scrolling panel — a press inside it leaves the panel open', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    const addPanel = await screen.findByTestId('mine-filters-add-panel');

    // Portaled to `document.body` — not a descendant of the scrolling panel.
    expect(screen.getByTestId('mine-filters-panel').contains(addPanel)).toBe(false);
    // But still inside the `data-mine-floating` marker `FilterPicker.tsx` reads.
    expect(addPanel.closest('[data-mine-floating]')).not.toBeNull();

    fireEvent.pointerDown(addPanel);
    expect(screen.getByTestId('mine-filters-panel')).toBeTruthy();
  });

  it('drags sort rows with the web\'s own grip code — ↓ on the grip moves the row, and the drop\'s address reads back as a stack', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    // `sortDrag.ts`'s `armSortDrag()` ran on the toolbar (it marks its container).
    await waitFor(() => expect(screen.getByTestId('mine-toolbar').hasAttribute('data-sort-drag-ready')).toBe(true));

    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.click(screen.getByTestId('mine-sort-add-title'));
    fireEvent.click(await screen.findByTestId('mine-sort-add-priority'));
    await screen.findByTestId('mine-sort-row-priority');
    fireEvent.keyDown(screen.getByTestId('mine-sort-grip-title'), { key: 'ArrowDown' });
    // Priority above title now: urgent, the two mediums A→Z, then low.
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Delta mine', 'Gamma done', 'Beta low']));

    expect(sortsFromParam('priority:desc,due,nonsense')).toEqual([{ key: 'priority', direction: 'desc' }, { key: 'when', direction: 'asc' }]);
  });

  it('draws no scope picker — parity with the web, which has none on `/mine`', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    expect(screen.queryByRole('button', { name: 'All tasks' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Assigned to me' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Personal tasks' })).toBeNull();
  });

  it('counts every drawn row in the masthead chip, done included', async () => {
    const db = await mineDbWithLateDone();
    opened.push(db);
    await openMine(db);

    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('5 tasks');
    await narrowBy('priority', 'urgent');
    await waitFor(() => expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('1 task'));
  });

  it('a list the default emptied of finished work offers "Show completed", not "Add a task"', async () => {
    const db = await mineDb();
    opened.push(db);
    await db.run("update tasks set completed_at = '2026-09-01T09:00:00+00:00'");
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));

    const empty = await screen.findByTestId('mine-empty');
    expect(empty.textContent).toContain('Everything here is done');
    fireEvent.click(within(empty).getByRole('button', { name: 'Show completed' }));
    expect(await screen.findByDisplayValue('Alpha urgent')).toBeTruthy();
  });

  it('says "N+ tasks" only while a workspace has never been pulled — off disk, not this launch\'s sync', async () => {
    const db = await mineDbWithLateDone();
    opened.push(db);
    await db.run('delete from cursors');
    await openMine(db);

    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('5+ tasks');
  });

  it('Clear resets the filters only — the workspace, sort and group stay', async () => {
    const db = await mineDb();
    await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
    opened.push(db);
    await openMine(db);

    // The rail's lens (`chrome/Rail.tsx`) — the chip row it replaced is gone.
    fireEvent.click(document.querySelector<HTMLElement>('[data-rail-lens-btn]')!);
    fireEvent.click(within(document.querySelector<HTMLElement>('.app-rail-lens-menu')!).getByRole('link', { name: 'Gala' }));
    fireEvent.click(screen.getByTestId('mine-group-trigger'));
    fireEvent.click(screen.getByTestId('mine-group-option-space'));
    await findGroup('My board');
    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.click(screen.getByTestId('mine-sort-add-title'));
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Delta mine', 'Gamma done']));

    expect(screen.queryByTestId('mine-filters-clear')).toBeNull();
    await narrowBy('priority', 'medium');
    await waitFor(() => expect(titles()).toEqual(['Delta mine', 'Gamma done']));

    fireEvent.click(await screen.findByTestId('mine-filters-clear'));

    // Back to the list's default, which hides the finished task.
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Delta mine']));
    expect(screen.queryByTestId('mine-filters-clear')).toBeNull();
    expect(groupNames()).toEqual(['My board']);
    expect(screen.getByText('Showing Gala only.')).toBeTruthy();
  });

  it('remembers the sort stack, group and filters on this device across a restart', async () => {
    const db = await mineDb();
    opened.push(db);
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ narrow: { hideDone: false } }));
    const first = render(<DesktopWork db={db} today={TODAY} online={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await findGroup('No section');

    fireEvent.click(screen.getByTestId('mine-group-trigger'));
    fireEvent.click(screen.getByTestId('mine-group-option-space'));
    await findGroup('My board');
    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.click(screen.getByTestId('mine-sort-add-title'));
    fireEvent.click(await screen.findByTestId('mine-sort-dir-title'));
    await waitFor(() => expect(titles()).toEqual(['Gamma done', 'Delta mine', 'Beta low', 'Alpha urgent']));
    await narrowBy('priority', 'medium');
    await waitFor(() => expect(titles()).toEqual(['Gamma done', 'Delta mine']));

    // The write is fire-and-forget; give it a tick to land before "restarting".
    await new Promise(resolve => setTimeout(resolve, 0));
    first.unmount();

    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));

    await findGroup('My board');
    await waitFor(() => expect(titles()).toEqual(['Gamma done', 'Delta mine']));
  });

  it('reads a remembered toolbar back, and a value this build does not offer falls back to the default', async () => {
    const db = await mineDb();
    opened.push(db);
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({
      scope: 'everything', group: 'mood', narrow: { priority: 'bogus', due: 'someday', hideDone: 'yes' },
      sorts: [{ key: 'title', direction: 'sideways' }, { key: 'nonsense', direction: 'asc' }],
    }));
    await openMine(db);

    // Every field fell back: sections, manual order, nothing narrowed.
    expect(listGroups().map(group => group.name)).toEqual(['No section']);
    // ...and the list's own default: finished tasks hidden.
    expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Delta mine']);
    expect(screen.queryByTestId('mine-filters-clear')).toBeNull();
    expect(screen.queryByTestId('mine-sort-off')).toBeNull();
    expect(screen.getByTestId('mine-group-trigger').textContent).toContain('Group');
  });

  it('reads a toolbar remembered before the sort stack as a one-entry stack', async () => {
    const db = await mineDb();
    opened.push(db);
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ sort: 'title', direction: 'desc', group: 'space', narrow: { hideDone: false } }));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));

    await findGroup('My board');
    expect(titles()).toEqual(['Gamma done', 'Delta mine', 'Beta low', 'Alpha urgent']);
  });

  it('reads an old "latest first" saved with no key as the old default key, deadline, descending', async () => {
    const db = await mineDb();
    opened.push(db);
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ direction: 'desc', group: 'space', narrow: { onlyCompleted: true, assigneeId: ADA } }));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));

    await findGroup('My board');
    // The old "Completed" chip is `completed: set` now; the retired assignee filter is dropped.
    expect(titles()).toEqual(['Gamma done']);
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ direction: 'desc', group: 'space', narrow: { hideDone: false } }));
    cleanup();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await findGroup('My board');
    await waitFor(() => expect(titles()).toEqual(['Beta low', 'Alpha urgent', 'Gamma done', 'Delta mine']));
    expect(screen.getByTestId('mine-sort-trigger').textContent).toBe('1 sort');
  });

  /** Types into the web's own search box and presses Enter. */
  const searchFor = (words: string): void => {
    fireEvent.click(screen.getByTestId('mine-search-open'));
    fireEvent.change(screen.getByTestId('mine-search-field'), { target: { value: words } });
    fireEvent.submit(screen.getByTestId('mine-search-form'));
  };

  it("searches with the web's own box, as the server matches: a substring of the title, case folded", async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    expect(screen.getByTestId('mine-search').classList.contains('tasks-search-box')).toBe(true);
    searchFor('  TA ');
    await waitFor(() => expect(titles()).toEqual(['Beta low', 'Delta mine']));
    // A search is on: the box stays open and says so.
    expect(screen.getByTestId('mine-search-open').classList.contains('is-on')).toBe(true);
    expect((screen.getByTestId('mine-search-field') as HTMLInputElement).value).toBe('TA');

    // Clear filters leaves the search — `MineScreen`'s `$clearKeeps` carries `q`.
    await narrowBy('priority', 'low');
    await waitFor(() => expect(titles()).toEqual(['Beta low']));
    fireEvent.click(screen.getByTestId('mine-filters-clear'));
    await waitFor(() => expect(titles()).toEqual(['Beta low', 'Delta mine']));

    // Its own ✕ ends it.
    fireEvent.click(screen.getByTestId('mine-search-clear'));
    // Clear filters went back to the list's default, which hides the finished task.
    await waitFor(() => expect(titles()).toEqual(['Alpha urgent', 'Beta low', 'Delta mine']));
    expect(screen.queryByTestId('mine-search-clear')).toBeNull();
  });

  it('remembers the search with the rest of the toolbar', async () => {
    const db = await mineDb();
    opened.push(db);
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ narrow: { q: '  gamma ', hideDone: false } }));
    await openMine(db);

    await waitFor(() => expect(titles()).toEqual(['Gamma done']));
    expect((screen.getByTestId('mine-search-field') as HTMLInputElement).value).toBe('gamma');
  });
});

describe('the collaborators column', () => {
  it("draws each row's other people as discs, once a drawn task is off the reader's own board", async () => {
    const db = await mineDb();
    opened.push(db);
    await applyPull(db, WS, page({
      personalSpaceId: BOARD,
      spaces: [space({ id: BOARD, name: 'My board' }), space({ id: TEAM, name: 'Team board', visibility: 'team' })],
      tasks: [
        task({ id: 1, space_id: BOARD, title: 'Alpha urgent' }),
        task({ id: 5, space_id: TEAM, title: 'Team work', assigned_to: ME }),
      ],
      links: [link({ task_id: 1, space_id: BOARD }), link({ task_id: 5, space_id: TEAM })],
      // The reader and Ada on the team task: the reader is left out on My tasks.
      followers: [{ task_id: 5, user_id: ME }, { task_id: 5, user_id: ADA }, { task_id: 1, user_id: ADA }],
    }));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(titles()).toEqual(expect.arrayContaining(['Team work', 'Alpha urgent'])));

    // The web's order: name, due, collaborators, assignee, …
    const heads = [...new Set([...document.querySelectorAll('[data-mine-list-column]')].map(node => node.getAttribute('data-mine-list-column')))];
    expect(heads.indexOf('collaborators')).toBe(heads.indexOf('due') + 1);
    // Assignee and Task visibility start hidden on My tasks, as on the web.
    expect(heads).not.toContain('assignee');
    expect(heads).not.toContain('space');
    expect(screen.getByTestId('mine-row-cell-collaborators-5').textContent).toBe('A');
    expect(screen.getByTestId('mine-row-cell-collaborators-1').textContent).toBe('A');
    // Team work is off the reader's own board — editable, like the web.
    // Alpha urgent is home-only — the "personal-only" notice, no add.
    expect(screen.getByTestId('mine-row-cell-collaborators-5-picker-control')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-collaborators-1-picker-control')).toBeNull();
    expect(screen.getByTestId('mine-row-cell-collaborators-1-info')).toBeTruthy();
  });

  it("is hidden while every drawn task is on the reader's own board", async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    expect(document.querySelector('[data-mine-list-column="collaborators"]')).toBeNull();
    expect(document.querySelector('[data-mine-list-column="assignee"]')).toBeNull();
  });
});

describe('the shared row on the desktop', () => {
  it('a task ticked here stays drawn, struck through, until the reader leaves — though the list hides completed', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db, false);

    fireEvent.click(screen.getByTestId('mine-row-checkbox-1'));
    await waitFor(async () => expect((await entries(db)).map(entry => entry.type)).toEqual(['task.complete']));
    // The re-read after the write has landed: the row is still there, ticked.
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(screen.getByDisplayValue('Alpha urgent')).toBeTruthy();
    expect(screen.getByTestId('mine-row-checkbox-1').getAttribute('aria-checked')).toBe('true');

    // Away and back: the default hides it again.
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    await waitFor(() => expect(screen.queryByDisplayValue('Alpha urgent')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    expect(await screen.findByDisplayValue('Beta low')).toBeTruthy();
    expect(screen.queryByDisplayValue('Alpha urgent')).toBeNull();
  });

  it('opens the task from a click on the name cell — a local create\'s negative id included — but not from its controls', async () => {
    const db = await mineDb();
    opened.push(db);
    // A task made here and not yet synced: a negative id, as `schema.ts` mints one.
    await db.run(`insert into tasks (tenant_id, id, space_id, title, client_token, type, priority, due_date)
      values (?, -9, ?, 'Local draft', 'tok-9', 'task', 'medium', ?)`, [WS, BOARD, TODAY]);
    await db.run(`insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, -9, ?, null, 'z', 1, 1)`, [WS, BOARD]);
    await openMine(db);

    // The tick is a control: it completes, and opens nothing.
    fireEvent.click(screen.getByTestId('mine-row-checkbox-1'));
    expect(screen.queryByTestId('task-detail')).toBeNull();

    // An editable row's title is a control too: a click there edits it.
    const draft = await screen.findByTestId('mine-row-row--9');
    fireEvent.click(within(draft).getByDisplayValue('Local draft'));
    expect(screen.queryByTestId('task-detail')).toBeNull();

    // The name cell's own background opens it.
    fireEvent.click(draft.querySelector('[data-mine-task-name-cell]') as Element);
    expect(await drawerTitle()).toBe('Local draft');
  });

  it('names the shared board a task is also on, not "Only me" — the web\'s visibilitySpace()', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    // Task visibility starts hidden on My tasks (the web's `ColumnPreference::forMine`): no "Only me" on every row.
    expect(document.querySelector('[data-mine-list-column="space"]')).toBeNull();
    expect(within(taskRow(1)).queryByText('Only me')).toBeNull();
  });

  it('keeps a queued row free of a redundant sync marker', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    expect(within(taskRow(4)).queryByText('Waiting to sync')).toBeNull();
    fireEvent.click(screen.getByTestId('mine-row-checkbox-4'));
    await screen.findByTestId('mine-row-row-4');
    expect(within(taskRow(4)).queryByText('Waiting to sync')).toBeNull();
  });

  it("draws the web's Font Awesome glyphs — an empty due cell is the calendar, not a square", async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    // Delta has no due date: the web's `far fa-calendar` (`schedule/glyphs.tsx`'s DATE_EMPTY).
    expect(taskRow(4).querySelector('i.far.fa-calendar')).not.toBeNull();
    // Every glyph the row, the panels and the masthead ask for is the icon font itself, never a stand-in character.
    const glyphs = [...document.querySelectorAll('i[class*="fa-"]')].map(node => node.className);
    expect(glyphs).toEqual(expect.arrayContaining(['far fa-calendar', 'fas fa-filter', 'fas fa-user', 'fas fa-circle-plus']));
    expect(taskRow(4).textContent).not.toContain('▦');
  });

  it("sizes the columns by the web's own caps, on the web's own wrapper", async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    expect(screen.getByRole('grid').closest('.tasks-mine-list')).not.toBeNull();
    // The cap block lives in the shared partial this sheet imports.
    expect(mineCss).toMatch(/@media \(min-width: 1280px\) \{\n {4}\.tasks-mine-list \[data-mine-list-column\]/);
  });

  it("takes the web's My tasks rules from the one shared partial, and repeats none of its selectors", () => {
    expect(desktopCss).toMatch(/^@import '\.\.\/\.\.\/\.\.\/resources\/css\/shared\/mine\.css';$/m);
    expect(repeatedIn(desktopCss)).toEqual([]);
    // The guard looks: a rule copied back, reformatted and inside a list, is caught.
    expect(repeatedIn(`${desktopCss}\n.desktop-work,\n.tasks-toolbar{gap:0}`)).toEqual(['.tasks-toolbar']);
    expect(repeatedIn(`@import 'x.css';\n.tasks-toolbar>.tasks-picker>[data-picker-panel]{gap:0}`)).toEqual(['.tasks-toolbar>.tasks-picker>[data-picker-panel]']);
  });

  // Item 2, A5 — the gear now opens the personal board's own Settings dialog
  // (`DesktopWork.tsx`'s `onOpenSettings`), a stale comment's worth of gap;
  // `SettingsA5.test.tsx`'s own "the My tasks gear" covers what it opens.
  it("puts the web's masthead in the app bar: the count, + Add task opening quick add, and the gear", async () => {
    const db = await mineDb();
    opened.push(db);
    const bar = appBar();
    await openMine(db);

    expect(within(bar.lead).getByTestId('mine-mast-count-chip').textContent).toBe('4 tasks');
    expect(screen.queryByRole('heading', { name: 'My tasks' })).toBeNull();
    const add = within(bar.actions).getByTestId('mine-mast-quick-add');
    expect(add.textContent).toContain('Add task');
    expect(within(bar.actions).queryByTestId('mine-mast-settings')).not.toBeNull();
    fireEvent.click(add);
    expect(openQuickAdd).toHaveBeenCalled();
  });

  it("draws the web's toolbar row: the Board and List tabs, then the pickers as icons and the bulk toggle in the view-tool slot", async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    const toolbar = screen.getByTestId('mine-toolbar');
    expect(toolbar.classList.contains('tasks-toolbar')).toBe(true);
    // Board and List (3b), Calendar (3d) and Timeline (3f): every view the web switches between.
    expect(within(toolbar).getByTestId('view-switch-list').classList.contains('active')).toBe(true);
    expect(within(toolbar).getByTestId('view-switch-board').classList.contains('active')).toBe(false);
    expect(within(toolbar).getByTestId('view-switch-calendar').classList.contains('active')).toBe(false);
    expect(within(toolbar).getByTestId('view-switch-timeline').classList.contains('active')).toBe(false);
    // Each panel inside its `.tasks-picker` wrapper, which the shared rules clip to an icon.
    expect(screen.getByTestId('mine-filters-trigger').closest('.tasks-picker.tasks-filter-menu')).not.toBeNull();
    expect(screen.getByTestId('mine-sort-trigger').closest('.tasks-picker.tasks-sort-menu')).not.toBeNull();
    expect(screen.getByTestId('mine-group-trigger').closest('.tasks-picker.tasks-group-menu')).not.toBeNull();
    // Toolbar-popovers plan, step 8b: the three wrappers anchor their panels now.
    expect(screen.getByTestId('mine-filters-trigger').closest('[data-picker-anchor="tasks-filters-btn"]')).not.toBeNull();
    expect(screen.getByTestId('mine-sort-trigger').closest('[data-picker-anchor="tasks-sort-btn"]')).not.toBeNull();
    expect(screen.getByTestId('mine-group-trigger').closest('[data-picker-anchor="tasks-group-btn"]')).not.toBeNull();
    expect(mineCss).toContain('.tasks-toolbar [data-picker-toggle="tasks-filters-btn"] [data-picker-label],');
    expect(within(screen.getByTestId('mine-view-tool-slot')).getByTestId('mine-bulk-toggle').textContent).toContain('Bulk select');
    // Pressing the List tab goes nowhere.
    const before = location.href;
    fireEvent.click(within(toolbar).getByTestId('view-switch-list'));
    expect(location.href).toBe(before);
  });

  it("wraps the toolbar and the list in the web's own `.tasks-shell tasks-shell--page` / `.tasks-pane`, the ancestors `body.app .tasks-toolbar`'s full-bleed band and `body.app .tasks-pane`'s own scroll (app-shell.css) both require — desktop already carries `body.app` (`chrome/Rail.tsx`'s `useAppBodyClass`), so the wrapper was the only piece missing", async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    const toolbar = screen.getByTestId('mine-toolbar');
    const surface = screen.getByTestId('mine-surface');
    expect(surface.classList.contains('tasks-shell')).toBe(true);
    expect(surface.classList.contains('tasks-shell--page')).toBe(true);
    expect(surface.contains(toolbar)).toBe(true);
    // The toolbar band is a SIBLING of the pane, not nested inside its scroll
    // container — the same shape `screens/App/Mine.tsx:740,879` draws.
    const pane = surface.querySelector(':scope > .tasks-pane');
    expect(pane).not.toBeNull();
    expect(pane!.contains(toolbar)).toBe(false);
    expect(pane!.contains(screen.getByRole('grid'))).toBe(true);
    // ⚠️ THE PANE IS THE SCROLLER ONLY IF EVERY BOX ABOVE IT IS BOUNDED —
    // `.desktop-work` stops scrolling for a `.tasks-pane` page. Mine's root
    // View takes the height left, as `DesktopWork`'s `<section>` does
    // (`styles.css`); measured in Chrome, not here (jsdom lays nothing out).
    expect(getComputedStyle(surface.parentElement!).flexGrow).toBe('1');
    expect(desktopCss).toContain('.desktop-work-content:has(.tasks-pane) > section {\n  display: flex;\n  flex-direction: column;\n  flex: 1 1 auto;\n  min-height: 0;\n}');
    // `app-shell.css`'s `body.app .tasks-pane--board` hands scrolling to a
    // web-only `.tasks-board-scroll` `MineBoard.tsx` never renders: the pane
    // scrolls the board, at a specificity that beats the web's (0,2,1).
    expect(desktopCss).toContain('body.app .desktop-work .tasks-pane--board {\n  overflow: auto;');
  });

  it("adds a task under a section from the web's own + Add task row, queued on the personal board", async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-list-add-task-nosection:1-button'));
    const box = await screen.findByPlaceholderText('New task');
    fireEvent.change(box, { target: { value: 'Epsilon new' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(async () => {
      const queued = (await entries(db)).find(entry => entry.type === 'task.create');
      // The unsectioned bucket: no `section_id` at all (core omits a null one).
      expect(queued?.args).toMatchObject({ space_id: BOARD, title: 'Epsilon new' });
      expect(queued?.args).not.toHaveProperty('section_id');
    });
    // The box stays open, empty, for the next one — `openListComposer()`'s own rule.
    await waitFor(() => expect((screen.getByPlaceholderText('New task') as HTMLInputElement).value).toBe(''));
  });

  it('paints a label colour of 3, 6 or 8 hex digits, and nothing else', () => {
    expect(['#f00', '#ff0000', '#ff000080'].map(hex)).toEqual(['#f00', '#ff0000', '#ff000080']);
    expect(['#ff00', 'red', '#ff0000800', null].map(hex)).toEqual([null, null, null, null]);
  });
});

describe('the empty state', () => {
  it('says nothing matches under a filter, and Clear filters brings the list back', async () => {
    const db = await mineDb();
    opened.push(db);
    await openMine(db);

    await narrowBy('kind', 'approval');

    expect((await screen.findByTestId('mine-empty')).textContent).toContain('Nothing matches these filters');
    expect(screen.queryByText('Add a task')).toBeNull();
    fireEvent.click(screen.getByText('Clear filters', { selector: '[data-testid="mine-empty-action"] *' }));

    await waitFor(() => expect(titles().length).toBeGreaterThan(0));
    expect(screen.queryByTestId('mine-empty')).toBeNull();
  });

  it('offers Add a task when nothing is there yet, and the press opens quick add', async () => {
    const db = await freshDb();
    opened.push(db);
    await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
    await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
    await applyPull(db, WS, page({ personalSpaceId: BOARD, spaces: [space({ id: BOARD, name: 'My board' })] }));
    appBar();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));

    expect((await screen.findByTestId('mine-empty')).textContent).toContain('Nothing here yet');
    fireEvent.click(screen.getByTestId('mine-empty-action'));

    expect(openQuickAdd).toHaveBeenCalled();
  });
});
