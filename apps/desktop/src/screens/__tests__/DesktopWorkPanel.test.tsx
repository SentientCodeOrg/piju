import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../DesktopWork';
import { DRAWER_WIDTH_KEY } from '../../views/DrawerFrame';
import { homeDb, localDb, ownEverything, TODAY } from '../../views/__tests__/fixture';
import { richBox, richValue, typeRich } from '../../rich/__tests__/richTest';

/** The rail's Search row opens the quick box, as on the web; the page is its "Advanced search". */
async function openSearchPage(): Promise<void> {
  // The rail's row — a space page's toolbar draws a search of its own.
  fireEvent.click(screen.getAllByRole('button', { name: 'Search' }).find(button => button.dataset.label === 'Search')!);
  fireEvent.click(await screen.findByRole('button', { name: /Advanced search/ }));
}

// 2c of `dev-docs/2026-09-23-desktop-screens-parity.md`: a task opened from a
// list is drawn BESIDE it — the web's split panel — and the list stays.
beforeEach(() => { try { window.localStorage.clear(); } catch { /* none */ } });

/** The drawer's title — a box now that unknown rights read as editable, a heading where a role says no. */
const titleIs = (name: string) => waitFor(() => {
  const node = screen.getByTestId('task-detail-title');
  expect(node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement ? node.value : node.textContent).toBe(name);
});
const panel = (name: string | RegExp) => screen.findByRole('region', { name });
const queryPanel = () => document.querySelector('[data-task-panel]');

// The page-mode masthead's own board link (`app-bar-title-link`) — scoped to
// the app bar, because `TaskDetailView` draws its OWN "on {board}" link in
// the panel body too, and both wear the plain role of "link" with the same name.
const appBarBoardLink = (name: string) => {
  const bar = document.querySelector('[data-app-bar-page]');
  if (!bar) throw new Error('app bar not drawn');
  return within(bar as HTMLElement).getByRole('link', { name });
};

/** The place menu's own "Open as page" row — behind the "Where to show this" trigger, as on the web. */
function clickOpenAsPage(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Where to show this' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open as page' }));
}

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
  const toolbar = await waitFor(() => {
    const node = document.querySelector('[data-testid="mine-toolbar"]');
    if (!node) throw new Error('toolbar not yet rendered');
    return node;
  });
  await waitFor(() => { if (!document.querySelector('[data-task-row][data-task-id="6"]')) throw new Error('rows not drawn'); });
  return { db, view, toolbar };
}

describe('DesktopWork — the task panel beside a list', () => {
  it('opens beside My Tasks, keeps the list mounted and clickable, and swaps on another row', async () => {
    const { toolbar } = await mine();

    openMineRow(GALA, 6);
    await panel('Draft the running order');
    await titleIs('Draft the running order');
    expect(document.querySelector('[data-testid="mine-toolbar"]')).toBe(toolbar);

    openMineRow(STUDIO, 12);
    expect(await panel('Sign off the seating plan')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Draft the running order' })).toBeNull();
    expect(document.querySelector('[data-testid="mine-toolbar"]')).toBe(toolbar);
    expect(screen.queryByRole('button', { name: 'Back to tasks' })).toBeNull();
  });

  it('opens beside Home, a board and a search, each still on screen', async () => {
    const db = await homeDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);

    const row = await screen.findByRole('button', { name: 'Gala twelve' });
    fireEvent.click(row);
    await panel('Gala twelve');
    // The same node: opening the panel re-read nothing of the list.
    expect(screen.getByRole('button', { name: 'Gala twelve' })).toBe(row);

    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
    // The space page is the list scoped to the board (3a).
    await waitFor(() => { if (!document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="3"]`)) throw new Error('board rows not drawn'); });
    const toolbar = document.querySelector('[data-testid="mine-toolbar"]');
    openMineRow(GALA, 3);
    await panel('Book the hall for the rehearsal');
    expect(document.querySelector('[data-testid="mine-toolbar"]')).toBe(toolbar);

    await openSearchPage();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search local tasks' }), { target: { value: 'seating' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Open task: Sign off the seating plan' }));
    await panel('Sign off the seating plan');
    expect(screen.getByRole('textbox', { name: 'Search local tasks' })).toBeTruthy();
    // Three screens mounted in one test: 1.8 s alone, past `wholeScreen.ts`'s 20 s under a loaded host.
  }, 40_000);

  it('opens Plan tasks and linked blocks in the drawer while keeping the day clock mounted', async () => {
    const db = await homeDb();
    await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (1,71,6,?,?,60)', [TODAY, '09:00']);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="plan"]') as HTMLElement);
    const clock = await screen.findByRole('region', { name: 'Day clock' });
    await waitFor(() => expect(clock.querySelector('[data-block-id="71"]')).toBeTruthy());
    fireEvent.click(clock.querySelector('[data-block-id="71"]')!);
    await panel('Draft the running order');
    expect(screen.getByRole('region', { name: 'Day clock' })).toBe(clock);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(queryPanel()).toBeNull());
    fireEvent.click(await screen.findByRole('link', { name: 'Gala twelve' }));
    await panel('Gala twelve');
    expect(screen.getByRole('region', { name: 'Day clock' })).toBe(clock);
  });

  it('shuts on the ✕ and on Escape, and the list stays', async () => {
    const { toolbar } = await mine();
    openMineRow(GALA, 6);
    await panel('Draft the running order');

    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(document.querySelector('[data-testid="mine-toolbar"]')).toBe(toolbar);

    openMineRow(GALA, 6);
    const again = await panel('Draft the running order');
    fireEvent.click(within(again).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(queryPanel()).toBeNull());
  });

  it('B3: a keyed remount (a language switch) keeps the screen, the open drawer and its unsent words — the web\'s redirect()->back()', async () => {
    const { db, view } = await mine(true);
    openMineRow(STUDIO, 12);
    await panel('Sign off the seating plan');
    // A comment is never sent by an unmount: only the draft map can carry it across.
    typeRich(await richBox('Comments'), 'Half written reply');
    const toolbar = document.querySelector('[data-testid="mine-toolbar"]');

    view.rerender(<DesktopWork key="it" db={db} today={TODAY} online={false} revision={0} />);
    await panel('Sign off the seating plan');
    // A fresh My tasks under it, not the old one kept.
    await waitFor(() => { const now = document.querySelector('[data-testid="mine-toolbar"]'); expect(now).toBeTruthy(); expect(now).not.toBe(toolbar); });
    expect(richValue(await richBox('Comments'))).toBe('Half written reply');
    expect(await db.all('select id from comments where tenant_id = ? and task_id = 12', [STUDIO])).toEqual([]);

    // Another profile's tree never inherits it.
    view.rerender(<DesktopWork key="other" db={await localDb()} today={TODAY} online={false} revision={0} />);
    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(document.querySelector('[data-testid="mine-toolbar"]')).toBeNull();
  });

  // Parity with the web's `Task.tsx`: the masthead names the BOARD (a link,
  // icon and all — `.app-bar-title-link`), never "Task title", and there is
  // no "Back to tasks" button — the web draws none, and the link itself is
  // "the only route off it" (`app-chrome.css`'s own comment). Reopening the
  // same task through the board it leaves on is what proves the draft
  // outlives the trip, since there is no Back press to carry it any more.
  it('keeps unsent words across "Open as page" and leaving through the board link', async () => {
    await mine(true);
    openMineRow(STUDIO, 12);
    const box = await richBox('Description');
    typeRich(box, 'Half a thought');
    // A title typed and never left is a draft only — nothing saves it on the way.
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Half a title' } });

    clickOpenAsPage();
    await waitFor(() => appBarBoardLink('Studio'));
    expect(screen.queryByRole('button', { name: 'Back to tasks' })).toBeNull();
    expect(queryPanel()).toBeNull();
    expect(richValue(await richBox('Description'))).toBe('Half a thought');
    expect((screen.getByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Half a title');

    fireEvent.click(appBarBoardLink('Studio'));
    await waitFor(() => { if (!document.querySelector(`[data-task-row][data-tenant-id="${STUDIO}"][data-task-id="12"]`)) throw new Error('board rows not drawn'); });

    openMineRow(STUDIO, 12);
    await panel('Sign off the seating plan');
    expect(richValue(await richBox('Description'))).toBe('Half a thought');
    expect((screen.getByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Half a title');
  });

  // Layout parity with the web: `/t/{task}` wraps `TaskSurface` in
  // `.tasks-pane--task` (`app-shell.css:129`'s reading measure); the desktop's
  // page frame (kind: 'task', reached via "Open as page") must wear the same
  // class, or the CSS rule this styles.css copied has nothing to apply to.
  it('wraps the task page in .tasks-pane--task, the web\'s reading-measure class', async () => {
    await mine(true);
    openMineRow(STUDIO, 12);
    await panel('Sign off the seating plan');

    clickOpenAsPage();
    await waitFor(() => appBarBoardLink('Studio'));
    expect(document.querySelector('.tasks-pane--task')).toBeTruthy();
    expect(document.querySelector('.tasks-pane--task [data-testid="task-detail"]')).toBeTruthy();
  });

  it('shuts once the task in it is deleted', async () => {
    const { toolbar } = await mine(true);
    openMineRow(STUDIO, 12);
    await panel('Sign off the seating plan');

    fireEvent.click(await screen.findByTestId('task-detail-more-trigger'));
    fireEvent.click(await screen.findByText('Delete task'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(queryPanel()).toBeNull());
    expect(document.querySelector('[data-testid="mine-toolbar"]')).toBe(toolbar);
  });

  it('remembers the width it was dragged to', async () => {
    await mine();
    openMineRow(GALA, 6);
    await panel('Draft the running order');
    const grip = screen.getByRole('separator', { name: 'Drag to resize the panel' });

    fireEvent.keyDown(grip, { key: 'Home' });

    // jsdom lays nothing out, so the ceiling is the floor: the grip still says so, and stores it.
    await waitFor(() => expect(window.localStorage.getItem(DRAWER_WIDTH_KEY)).toBe(grip.getAttribute('aria-valuenow')));
  });
});

// D3 of `dev-docs/2026-09-23-rich-editor-on-every-client.md`, in the panel: a
// revision re-reads it UNDER the mounted editor, never over a new one.
describe('DesktopWork — the panel survives a revision', () => {
  async function opened() {
    const { db, view, toolbar } = await mine();
    await db.run('update tasks set description = ? where tenant_id = ? and id = 12', ['First words', STUDIO]);
    openMineRow(STUDIO, 12);
    const box = await richBox('Description');
    expect(richValue(box)).toBe('First words');
    let revision = 0;
    async function pull(description: string) {
      revision += 1;
      await db.run('update tasks set description = ?, title = ? where tenant_id = ? and id = 12', [description, `Pulled ${revision}`, STUDIO]);
      view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={revision} />);
      await titleIs(`Pulled ${revision}`);
    }
    return { db, box, toolbar, pull };
  }

  it('keeps the same box node, and fills it while it is clean and unfocused', async () => {
    const { box, toolbar, pull } = await opened();

    await pull('Second words');

    expect(screen.getByRole('textbox', { name: 'Description' })).toBe(box);
    expect(richValue(box)).toBe('Second words');
    expect(document.querySelector('[data-testid="mine-toolbar"]')).toBe(toolbar);
  });

  it('leaves a dirty box alone', async () => {
    const { box, pull } = await opened();
    typeRich(box, 'Mine, not yet saved');

    await pull('Second words');

    expect(screen.getByRole('textbox', { name: 'Description' })).toBe(box);
    expect(richValue(box)).toBe('Mine, not yet saved');
  });

  it('saves against the text the reader edited from', async () => {
    const { db, box, pull } = await opened();
    box.focus();
    typeRich(box, 'Mine');
    await pull('Theirs');

    act(() => box.blur());

    await waitFor(async () => {
      const row = await db.get<{ args: string }>("select args from queue where type = 'task.update' order by seq desc");
      expect(JSON.parse(row!.args)).toEqual({ task_id: 12, description: 'Mine', base: { description: 'First words' } });
    });
  });
});

