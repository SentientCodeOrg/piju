import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach } from 'vitest';
import { world, GALA, ME, STUDIO, TODAY } from '@piju/core/view/__tests__/world';
import type { Db } from '@piju/core/store/db';
import { rememberHomeFold, writeMark } from '@piju/core/store/store';
import { MINE_VIEW_KEY } from '../../screens/DesktopWork';
import '../../__tests__/wholeScreen';
export { TODAY };
const opened: Db[] = [];
afterEach(async () => {
  cleanup();
  document.querySelectorAll('[data-app-bar-page], [data-app-bar-page-actions]').forEach(node => node.remove());
  await Promise.all(opened.splice(0).map(db => db.close()));
});

/** The shell's app bar anchors (`chrome/AppBar.tsx`): a screen's `AppBarPage` portals its title and actions into them. */
export function appBar(): void {
  if (document.getElementById('app-bar-page-actions')) return;
  document.body.insertAdjacentHTML('beforeend', '<span id="app-bar-page" data-app-bar-page></span><div id="app-bar-page-actions" data-app-bar-page-actions></div>');
}

/** The reader's own board in Gala — a board of its own, not a team one relabelled. */
export const MY_BOARD = 13;

/**
 * ⚠️ THE WORLD'S ONE APPROVAL IS ASSIGNED TO NOBODY, AND HOME NOW FILTERS.
 * The approvals list is `homeApprovals()` rather than `home()`'s `waiting`,
 * which selected every open approval whoever it was for — so an unassigned one
 * no longer appears under a heading that says it is the reader's. Several
 * screens below use that row as their route into a task, so it is given to the
 * reader here rather than each of them finding another way in.
 */
export async function localDb() {
  const db = await world();
  await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 12', [ME, STUDIO]);
  // ⚠️ A PRIVATE BOARD OF THE READER'S OWN, NOT THE GALA BOARD MARKED AS ONE.
  // `core/view/mine.ts` answers `MyTaskQuery`'s question now — the reader's own
  // listed top-level rows, plus what is assigned to them — so this client needs
  // a personal board to have a personal half at all, and a task captured in a
  // test lands in no scope without one. It may not be board 10: a personal
  // space MAY NOT BE SHARED (`App\Models\Space` and every refusal around it),
  // board 10 is `visibility: 'team'`, and `TaskSyncFeed` can never emit that
  // pair — a fixture in a state the server cannot produce proves nothing. The
  // shared world cannot carry the board itself without moving every board,
  // search and notes expectation that reads it, so the desktop's own fixture
  // adds it here.
  await db.run(
    `insert into spaces (tenant_id, id, name, color, icon, icon_emoji, icon_url, visibility,
                         is_personal_mine, archived_at, updated_at)
     values (?,?,?,?,?,?,?,?,?,?,?)`,
    [GALA, MY_BOARD, 'My tasks', null, null, null, null, 'private', 1, null, null]
  );
  await listFirst(db);
  opened.push(db);
  return db;
}

/**
 * Every list opens as its list — My tasks and each space this database holds
 * now. The web, and the desktop since 3b, open a list as its board; the suites
 * that cover the list say so here, and a board test presses Board.
 */
export async function listFirst(db: Db): Promise<void> {
  const spaces = await db.all<{ tenant_id: number; id: number }>('select tenant_id, id from spaces');
  await writeMark(db, MINE_VIEW_KEY, JSON.stringify(Object.fromEntries([
    ['mine', 'list'], ...spaces.map(space => [`${space.tenant_id}:${space.id}`, 'list']),
  ])));
}

/** A saved Home layout that draws Notes: a reader with no saved layout does not get the Notes (or Latest files, or streak) card. */
export async function showNotesOnHome(db: Db): Promise<void> {
  await db.run('insert into home_cards (tenant_id, stacks, stock) values (?,?,?)', [GALA, JSON.stringify([['today_plan'], ['approvals', 'assigned', 'mentions', 'blocked'], ['notes', 'files'], []]), '[]']);
}

/**
 * ⚠️ HOME'S LISTS ARE THE READER'S OWN — "Needs you now" reads `home(…,
 * { mineOnly: true })`, as the web's `OverviewDigest` does — and the shared
 * world assigns the reader almost nothing. 'Gala twelve' (late since 20 Aug)
 * is given to them here, so it stands in "Needs you now" as the row screens
 * enter a task from Home by (its button is its title, `HomeTaskRow`'s own).
 */
export async function homeDb(): Promise<Db> {
  const db = await localDb();
  await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 12', [ME, GALA]);
  // The day sheet folds late rows into a bar that starts shut; this reader has pressed Show, so the row is on the page.
  await rememberHomeFold(db, 'late', true);
  return db;
}

/** A task's open button on Home: the Today card's "Open task: …", or a web `HomeTaskRow`'s own title. */
export function homeRowName(title: string): RegExp {
  return new RegExp(`^(Open task: )?${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
}

/**
 * The reader edits every board — `space_roles` as a current server sends it.
 * The world sends none, which the drawer reads as "cannot say": read-only.
 */
export async function ownEverything(db: Db) {
  await db.run("insert into space_roles (tenant_id, space_id, role) select tenant_id, id, 'owner' from spaces");
}

/** Drawer tests enter through Home with an explicitly assigned, due task. */
export async function drawerDb(): Promise<Db> {
  const db = await homeDb();
  await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 3', [ME, GALA]);
  return db;
}

export async function openHomeTask(title: string): Promise<void> {
  const target = await waitFor(() => {
    const row = [...document.querySelectorAll<HTMLElement>('[data-open-task]')].find(node => node.textContent === title);
    if (!row) throw new Error(`Home task not drawn: ${title}`);
    return row;
  });
  fireEvent.click(target);
}

/** Tasks outside Home's selection are still available on their space's list. */
/** `showDone`: a completed task, which the list hides by default — the filter panel's lit chip brings it back. */
export async function openSpaceTask(title: string, showDone = false): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
  if (showDone) {
    fireEvent.click(await screen.findByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-quick-incomplete'));
  }
  const label = await waitFor(() => screen.queryByDisplayValue(title) ?? screen.getByText(title));
  const row = label.closest<HTMLElement>('[data-task-row]')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Open task details' }));
}
