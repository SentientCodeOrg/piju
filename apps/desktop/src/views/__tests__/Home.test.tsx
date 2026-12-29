import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { homeDb, localDb, MY_BOARD, showNotesOnHome, TODAY } from './fixture';
import { GALA, MARTA, ME, STUDIO } from '@piju/core/view/__tests__/world';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { desktopLocale } from '../../screens/workLabels';
import { App } from '../../App';
import { readMark, storedHomeCards, storedHomeFolds, writeMark } from '@piju/core/store/store';
import { MINE_CALENDAR_KEY, MINE_TOOLBAR_KEY } from '../../screens/DesktopWork';
import { entries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import type { Transport, WireRequest } from '@piju/core/wire/types';
import { DEFAULT_REGION, publishRegion } from '../../region';
import { rowTitles } from './mineListDom';
import { openUrl } from '@tauri-apps/plugin-opener';
import { rememberSpaceVisit } from '@piju/core/view/spaceNavigation';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));
describe('local Home and My Tasks', () => {
  it('redacts database errors and lets the reader retry the local read', async () => {
    const source = await homeDb();
    let fail = true;
    const db = { ...source, all: async <T,>(sql: string, params?: Parameters<typeof source.all>[1]): Promise<T[]> => {
      if (fail) throw new Error('credential-adjacent native detail');
      return source.all<T>(sql, params);
    } };
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Your saved tasks could not be read');
    expect(screen.queryByText('credential-adjacent native detail')).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Gala twelve')).toBeTruthy();
  });
  it('keeps task work visible alongside signed-in recovery controls', async () => {
    render(<App session={{ kind: 'signed-in', db: await homeDb(), today: TODAY,
      beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
      coordinator: { state: { kind: 'offline', mutationsLocked: false, retryInMs: null },
        lastSuccessfulSync: null, installUpdate: async work => work(),
        subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
        refresh: async () => undefined, signOut: async () => undefined },
    }} />);
    expect(await screen.findByRole('button', { name: 'Gala twelve' })).toBeTruthy();
    // A Shell exists here, so recovery is the app-bar's quiet chip, not the
    // old full-page "Try sync" screen — retry-on-press is still the chip's.
    expect(screen.getByRole('button', { name: 'Offline' })).toBeTruthy();
  });
  it('renders SQLite work offline and narrows the cross-workspace list', async () => {
    render(<DesktopWork db={await homeDb()} today={TODAY} online={false} />);
    expect(await screen.findByRole('button', { name: 'Gala twelve' })).toBeTruthy();
    expect(screen.getByTestId('home-card-today_plan')).toBeTruthy();
    // "Plan my day" is the masthead's, and is not said twice in the Today card's footer.
    expect(within(screen.getByTestId('home-day-head')).getByRole('button', { name: 'Plan my day' })).toBeTruthy();
    expect(within(screen.getByTestId('home-card-today_plan')).queryByRole('link', { name: 'Plan my day' })).toBeNull();
    expect(screen.getByTestId('home-day-head-headline').textContent).toBe('1 late.');
    expect(screen.getByRole('button', { name: 'Sign off the seating plan' })).toBeTruthy();
    // A reader with no saved layout does not get Latest files (or Notes, or the streak) until Customise brings them back.
    expect(screen.queryByTestId('home-card-files')).toBeNull();
    // Nothing mentions the reader, and nothing has told this device about new assignments: no card, no claim of quiet.
    expect(screen.queryByTestId('home-card-mentions')).toBeNull();
    expect(screen.queryByTestId('home-quiet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(rowTitles()).toContain('Draft the running order'));
    fireEvent.click(document.querySelector<HTMLElement>('[data-rail-lens-btn]')!);
    fireEvent.click(within(document.querySelector<HTMLElement>('.app-rail-lens-menu')!).getByRole('link', { name: 'Studio' }));
    // ⚠️ A GALA ROW THAT IS ON THIS LIST: the Studio lens must drop it.
    await waitFor(() => {
      expect(rowTitles()).toContain('Sign off the seating plan');
      expect(rowTitles()).not.toContain('Draft the running order');
    });
  });
  /**
   * ⚠️ TWO CLIENTS MAY NOT ANSWER ONE HEADING DIFFERENTLY. This list was
   * `home()`'s `waiting`, which selects every open approval with no assignee
   * filter at all — so "Waiting on you" stood over a colleague's approval as
   * readily as the reader's. It is `homeApprovals()` now, the same projection
   * the phone's own card draws.
   */
  it('heads the approvals it draws with the reader\'s own name for them, and draws nobody else\'s', async () => {
    const mine = await localDb();
    render(<DesktopWork db={mine} today={TODAY} online={false} />);
    expect(await screen.findByRole('button', { name: 'Waiting on your approval' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign off the seating plan' })).toBeTruthy();
    cleanup();

    const hers = await localDb();
    await hers.run('update tasks set assigned_to = ? where tenant_id = ? and id = 12', [MARTA, STUDIO]);
    render(<DesktopWork db={hers} today={TODAY} online={false} />);
    await screen.findByTestId('home-card-today_plan');
    // Empty card may still sit after a full pull — the row itself must not.
    expect(screen.queryByRole('button', { name: 'Sign off the seating plan' })).toBeNull();
  });

  it('remembers a folded home card across a re-read', async () => {
    const db = await homeDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    await screen.findByTestId('home-card-today_plan');
    fireEvent.click(screen.getByRole('button', { name: 'Today', expanded: true }));
    expect(screen.queryByTestId('home-today-timeline')).toBeNull();
    await vi.waitFor(async () => {
      expect((await storedHomeFolds(db)).today_plan).toBe(false);
    });
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    await screen.findByTestId('home-card-today_plan');
    expect(screen.queryByTestId('home-today-timeline')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Today', expanded: false }));
    expect(await screen.findByTestId('home-today-timeline')).toBeTruthy();
  });
  /**
   * ⚠️ ONE STATE, ONE SENTENCE. The two lines say opposite things: "this
   * device has not been told which board is yours" explains a short list, and
   * "No tasks are saved in this workspace yet" asserts there is nothing to
   * show. Drawn together, the second one takes the first one back.
   */
  it('explains an unanswerable list instead of also calling it empty', async () => {
    const db = await localDb();
    // Neither half can be put: no board is marked as the reader's own, and
    // nothing has named the reader.
    await db.run('update spaces set is_personal_mine = null');
    await db.run('delete from identity');
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'My tasks' }));
    expect(await screen.findByText(surfaceLabels(desktopLocale()).mineUnknown.personal)).toBeTruthy();
    expect(screen.getByText(surfaceLabels(desktopLocale()).mineUnknown.assigned)).toBeTruthy();
    expect(screen.queryByText('No tasks are saved in this workspace yet.')).toBeNull();
  });

  it('re-reads committed local changes when the host revision changes', async () => {
    const db = await homeDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    await screen.findByText('Gala twelve');
    await db.run('update tasks set title = ? where tenant_id = ? and id = ?', ['Updated locally', 1, 12]);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    expect(await screen.findByText('Updated locally')).toBeTruthy();
  });
});

/**
 * The day sheet's Customise: hide and restore the sections that can be put away, on top of the same `home_cards` row the web's
 * `home.arrange`/`home.reset` write. The sections have a fixed order, so there are no arrows and no drag.
 *
 * ⚠️ NO LIVE `onLayout` HERE, DELIBERATELY: react-native-web implements it with a `ResizeObserver`, which jsdom does not provide, so
 * the page stays stacked and these tests say nothing about columns (`ListsRow`'s own arithmetic is in `StackGrid.test.tsx`).
 */
async function withHomeCards(db: Db, stacks: string[][], tenantId = GALA, stock: string[][] = stacks): Promise<void> {
  await db.run('insert into home_cards (tenant_id, stacks, stock) values (?,?,?)', [tenantId, JSON.stringify(stacks), JSON.stringify(stock)]);
}

/** Every card the desktop can draw, in the order a reader with a saved row would have them. */
const ALL_CARDS = [['today_plan', 'badges'], ['approvals', 'assigned', 'mentions', 'blocked'], ['notes', 'files'], []];

describe('the Home sheet and Customise', () => {
  it('draws Your spaces after Coming up', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const boards = await screen.findByTestId('home-boards');
    expect(within(boards).getByText('Spaces you open will appear here.')).toBeTruthy();
    // eslint-disable-next-line no-bitwise
    expect(screen.getByTestId('home-coming-up').compareDocumentPosition(boards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('disables Customise and draws the default sections when this device has never pulled the row', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-card-today_plan');
    const customise = document.querySelector<HTMLElement>('[data-home-arrange]')!;
    expect(customise.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(customise);
    expect(screen.queryByTestId('home-customise')).toBeNull();
    // Approvals sit in the Needs-you column, Today beside it; Latest files, Notes and the streak start put away.
    // eslint-disable-next-line no-bitwise
    expect(screen.getByTestId('home-card-approvals').compareDocumentPosition(screen.getByTestId('home-card-today_plan')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const off of ['files', 'notes', 'badges']) expect(screen.queryByTestId(`home-card-${off}`)).toBeNull();
  });

  it('sends home.arrange naming every card — including ones this screen cannot draw — when a card is hidden', async () => {
    const db = await localDb();
    await withHomeCards(db, ALL_CARDS);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    const today = await screen.findByTestId('home-card-today_plan');
    fireEvent.click(within(today).getByRole('button', { name: 'Take this card off the page' }));
    await waitFor(async () => expect((await entries(db, GALA)).at(-1)?.type).toBe('home.arrange'));
    const stacks = ((await entries(db, GALA)).at(-1)?.args as { stacks: string[][] }).stacks;
    expect(stacks).toEqual([['-today_plan', 'badges'], ['approvals', 'assigned', 'mentions', 'blocked'], ['notes', 'files'], []]);
  });

  it('draws no arrows while customising: a section has one place', async () => {
    const db = await localDb();
    await withHomeCards(db, ALL_CARDS);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    await screen.findByTestId('home-customise');
    expect(screen.queryByRole('button', { name: /^Move .* (up|down|left|right)$/ })).toBeNull();
    expect(screen.queryByTestId('home-card-today_plan-move')).toBeNull();
  });

  it('restores a hidden card at the position its slot was holding', async () => {
    const db = await localDb();
    await withHomeCards(db, [['today_plan'], ['approvals', 'mentions'], ['-files'], []]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    fireEvent.click(await screen.findByRole('button', { name: content().homeFilesHeading }));
    await waitFor(async () => expect((await entries(db, GALA)).at(-1)?.type).toBe('home.arrange'));
    const stacks = ((await entries(db, GALA)).at(-1)?.args as { stacks: string[][] }).stacks;
    expect(stacks[2]).toEqual(['files']);
  });

  it('brings the streak back from Customise once the server has sent it', async () => {
    const db = await localDb();
    await withHomeCards(db, [['today_plan', '-badges'], ['approvals'], ['notes', 'files'], []]);
    const badges = { card: 'badges', name: 'Your streak', glyph: 'fas fa-fire', count: null, face: null, state: 'idle', more: { href: '/stats', label: 'More' } };
    const transport: Transport = async request => (request.path.startsWith('/api/v1/home/extras')
      ? { status: 200, headers: {}, body: { customise: { how: '' }, badges } }
      : { status: 404, headers: {}, body: {} });
    render(<DesktopWork db={db} today={TODAY} online transport={transport} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Your streak' }));
    await waitFor(async () => expect((await entries(db, GALA)).at(-1)?.type).toBe('home.arrange'));
    expect(((await entries(db, GALA)).at(-1)?.args as { stacks: string[][] }).stacks[0]).toEqual(['today_plan', 'badges']);
  });

  it('resets only after the confirm dialog is accepted', async () => {
    const db = await localDb();
    // ⚠️ `stacks` AND `stock` MUST DIFFER, or a no-op reset would still pass
    // this assertion — `stacks` starts equal to what `stock` is about to
    // become, so a reset that silently did nothing would leave `stacks`
    // looking identical to `stock` for the wrong reason.
    const stock = [['today_plan'], ['approvals', 'mentions'], ['files'], []];
    const rearranged = [['approvals', 'mentions'], ['today_plan'], ['files'], []];
    await withHomeCards(db, rearranged, GALA, stock);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset the widgets' }));
    fireEvent.click(await screen.findByTestId('home-reset-confirm-cancel'));
    expect(screen.queryByTestId('home-reset-host')).toBeNull();
    expect(await entries(db, GALA)).toHaveLength(0);
    expect((await storedHomeCards(db))?.stacks).toEqual(rearranged);
    fireEvent.click(screen.getByRole('button', { name: 'Reset the widgets' }));
    fireEvent.click(await screen.findByTestId('home-reset-confirm-confirm'));
    await waitFor(async () => expect((await entries(db, GALA)).at(-1)?.type).toBe('home.reset'));
    expect((await storedHomeCards(db))?.stacks).toEqual(stock);
  });

  it('leaves an undrawable hidden card off the restore list, and drops the "some widgets are hidden" hint when it was the only one', async () => {
    const db = await localDb();
    // No approval left assigned to the reader — homeApprovals() answers
    // empty, so 'approvals' is one of DESKTOP_CARDS but not in `drawable`.
    await db.run('update tasks set assigned_to = null where tenant_id = ? and id = 12', [STUDIO]);
    await withHomeCards(db, [['today_plan'], ['-approvals', 'mentions'], ['files'], []]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    await screen.findByTestId('home-customise');
    expect(screen.queryByRole('button', { name: 'Waiting on your approval' })).toBeNull();
    expect(screen.queryByText('Some widgets are hidden. Click on Customise to add them.')).toBeNull();
  });

  it('offers a drawable hidden card back, with the hint shown, unlike the undrawable one above', async () => {
    const db = await localDb();
    await withHomeCards(db, [['today_plan'], ['approvals', 'mentions'], ['-files'], []]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    expect(await screen.findByRole('button', { name: content().homeFilesHeading })).toBeTruthy();
    expect(screen.getByText('Some widgets are hidden. Click on Customise to add them.')).toBeTruthy();
  });

  /**
   * `HomeScreen::cardDeclines()`: approvals is a `place` whenever it is empty,
   * full stop — never drawn, whatever `readEverything` says. The previous
   * desktop Home OR'd in `readEverything` here too and had the same bug.
   */
  it('never draws an empty approvals card, even on a device that has pulled every workspace', async () => {
    const db = await localDb();
    await db.run('update tasks set assigned_to = null where tenant_id = ? and id = 12', [STUDIO]);
    await withHomeCards(db, [['today_plan'], ['approvals'], ['files'], []]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-card-today_plan');
    expect(screen.queryByTestId('home-card-approvals')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Waiting on your approval' })).toBeNull();
    // Unaffected: `filesKnown` still OR's in `readEverything`, so an empty
    // files card still draws — this fix is scoped to approvals alone.
    expect(screen.getByTestId('home-card-files')).toBeTruthy();
  });
});

function content() {
  return surfaceLabels(desktopLocale());
}

/**
 * The top section — `HomeScreen::masthead()`, `needsYou()`, `dueSoon()` and
 * `shift()` — and the cards the desktop now draws with the web's own bodies.
 * `mineDb()`'s reader holds 'Gala twelve' (late since 20 Aug), 'Book the
 * hall for the rehearsal' (today) and, from the world, 'Draft the running
 * order' (8 Sep, three days out).
 */
describe('the Home top section and the web card bodies', () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* nothing remembered */ } });
  const mineDb = async () => {
    const db = await homeDb();
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 3', [ME, GALA]);
    return db;
  };
  const block = (db: Db, blocked: number, blocker = 7) =>
    db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,1)', [GALA, blocker, blocked]);

  it('draws Needs you from the reader\'s own rows — today\'s, then the late ones behind Show — and the week ahead as Coming up', async () => {
    const db = await mineDb();
    // On the reader's own board but assigned to nobody: My tasks' row, not the web Home's ("mine" is assigned).
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (?, 60, ?, 'Unnamed on my board', 'task', 'medium', ?)", [GALA, MY_BOARD, TODAY]);
    await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (?, 60, ?, 'a', 1, 1)", [GALA, MY_BOARD]);
    // The fixture's reader has pressed Show; this one has not.
    await db.run('delete from home_folds');
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const needs = await screen.findByTestId('home-needs-you');
    expect(screen.getByTestId('home-day-head-headline').textContent).toBe('1 late and 1 due today.');
    expect(screen.getByRole('heading', { name: 'Needs you now' })).toBeTruthy();
    // Today's rows are on the page; the late one is folded into the bar.
    expect(Array.from(needs.querySelectorAll('[data-open-task]')).map(node => node.textContent)).toEqual(['Book the hall for the rehearsal']);
    expect(screen.getByTestId('home-needs-you-group-today').textContent).toBe('Today');
    const bar = screen.getByTestId('home-late');
    expect(bar.textContent).toContain('1 task is late');
    expect(bar.textContent).toContain('Oldest from');
    expect(screen.queryByTestId('home-late-rows')).toBeNull();
    fireEvent.click(screen.getByTestId('home-late-toggle'));
    const late = await screen.findByTestId('home-late-rows');
    expect(Array.from(late.querySelectorAll('[data-open-task]')).map(node => node.textContent)).toEqual(['Gala twelve']);
    // The date is already red, so "16 days late" rides in its tooltip and name instead of a second pill.
    expect(late.querySelector('[data-late-badge]')).toBeNull();
    expect(within(late).getAllByText(/16 days late/).length).toBeGreaterThan(0);
    // Nobody else's work: 'Send the caterer the final headcount' is late and unassigned.
    expect(screen.queryByText('Send the caterer the final headcount')).toBeNull();
    // Coming up: the week as seven cells, the first task of 8 Sep named in its cell; its rows are behind Show.
    expect(screen.getByTestId('home-coming-up').querySelectorAll('[data-coming-day]')).toHaveLength(7);
    expect(within(screen.getByTestId('home-coming-up-day-2026-09-08')).getByText('Draft the running order')).toBeTruthy();
    expect(screen.queryByTestId('home-due-soon')).toBeNull();
    fireEvent.click(screen.getByTestId('home-coming-up-toggle'));
    expect(within(await screen.findByTestId('home-due-soon')).getByRole('button', { name: 'Draft the running order' })).toBeTruthy();
  });

  it('says the due time, not "Today" again, on a row under the Today subheading', async () => {
    const db = await mineDb();
    await db.run("update tasks set due_time = '14:30' where title = 'Book the hall for the rehearsal'");
    publishRegion({ weekStart: 'monday', timeFormat: '24h' });
    try {
      render(<DesktopWork db={db} today={TODAY} online={false} />);
      const needs = await screen.findByTestId('home-needs-you');
      expect(within(needs).getByText('14:30')).toBeTruthy();
      expect(within(needs).getAllByText('Today')).toHaveLength(1); // the subheading, not a row's date
    } finally {
      publishRegion(DEFAULT_REGION);
    }
  });

  it('says the due time in a 12h clock', async () => {
    const db = await mineDb();
    await db.run("update tasks set due_time = '14:30' where title = 'Book the hall for the rehearsal'");
    publishRegion({ weekStart: 'monday', timeFormat: '12h' });
    try {
      render(<DesktopWork db={db} today={TODAY} online={false} />);
      const needs = await screen.findByTestId('home-needs-you');
      expect(within(needs).getByText('2:30 PM')).toBeTruthy();
    } finally {
      publishRegion(DEFAULT_REGION);
    }
  });

  it('draws Today beside Needs you, and keeps the old "nothing due this week" phrase off the quiet line', async () => {
    render(<DesktopWork db={await mineDb()} today={TODAY} online={false} />);
    const lists = await screen.findByTestId('home-lists');
    const today = within(lists).getByTestId('home-card-today_plan');
    // eslint-disable-next-line no-bitwise
    expect(within(lists).getByTestId('home-needs-you').compareDocumentPosition(today) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId('home-quiet')).toBeNull();
  });

  it('says so when nothing is due, in the web\'s words', async () => {
    const db = await localDb();
    await db.run('update tasks set assigned_to = null');
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    // The headline says it once; the panel says what that means.
    expect(await screen.findByText('Nothing late, nothing due today.')).toBeTruthy();
    expect(screen.getByTestId('home-day-head-headline').textContent).toBe('Clear for today');
    expect(screen.queryByRole('button', { name: /^Reschedule \d+ late…$/ })).toBeNull();
    expect(screen.queryByTestId('home-late')).toBeNull();
  });

  it('counts the headline over every overdue and due-today task, blocked ones included, and offers See all where the list falls short', async () => {
    const db = await mineDb();
    await block(db, 3);
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 5', [ME, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-late');
    // The blocked row leaves the list …
    expect(screen.queryByTestId('home-needs-you')).toBeNull();
    // … and stays in the counts, which the headline states.
    await waitFor(() => expect(screen.getByTestId('home-day-head-headline').textContent).toBe('1 late and 1 due today.'));
    // The date line rides in the bar beside "Home" now, after the rail toggle (`chrome/AppBar.tsx`).
    expect(screen.queryByTestId('home-day-head-date')).toBeNull();
    expect(document.querySelector('.app-bar-lead .app-bar-chips')?.textContent).toContain('1 done this week');
    expect(document.querySelectorAll('[data-rail-toggle]')).toHaveLength(1);
    expect(document.querySelector('.app-bar-lead [data-rail-toggle]')?.getAttribute('aria-expanded')).toBe('true');
    const seeAll = await screen.findByRole('link', { name: /See all$/ });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    seeAll.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    await waitFor(() => expect(rowTitles().length).toBeGreaterThan(0));
  });

  it('says nothing under a headline whose every counted task is blocked, instead of "nothing due"', async () => {
    const db = await mineDb();
    // Nothing late; the one task due today is the reader's and blocked: counted, listed nowhere.
    await db.run('update tasks set due_date = null where tenant_id = ? and id in (3, 12)', [GALA]);
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 4', [ME, GALA]);
    await block(db, 4);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await waitFor(() => expect(screen.getByTestId('home-day-head-headline').textContent).toBe('1 due today.'));
    expect(screen.queryByTestId('home-clear')).toBeNull();
    expect(screen.queryByTestId('home-needs-you')).toBeNull();
    expect(screen.queryByText('Nothing late, nothing due today.')).toBeNull();
  });

  it('moves the whole late backlog from the shift dialog, by the plan it previewed', async () => {
    const db = await mineDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    // The late bar's header, shown or hidden.
    fireEvent.click(await screen.findByRole('button', { name: /^Reschedule \d+ late…$/ }));
    const dialog = await screen.findByTestId('home-shift-dialog');
    expect(within(dialog).getByTestId('home-shift-choice-0').textContent).toContain('1 task moves');
    expect(within(dialog).getByTestId('home-shift-choice-0').textContent).toContain('through Today');
    expect(within(dialog).getByTestId('home-shift-choice-1').textContent).toContain('through Tomorrow');
    expect(within(dialog).getByTestId('home-shift-choice-2').textContent).toContain('Next Monday');
    fireEvent.click(within(dialog).getByTestId('home-shift-choice-1'));
    fireEvent.click(within(dialog).getByTestId('home-shift-go'));
    await waitFor(async () => expect((await entries(db, GALA)).map(one => one.type)).toEqual(['task.schedule']));
    expect((await entries(db, GALA))[0].args).toMatchObject({ task_id: 12, due_date: '2026-09-06' });
  });

  it('ticks and moves only what the reader may edit — a viewer\'s board keeps its rows unticked and out of the shift', async () => {
    const db = await mineDb();
    await db.run("insert into space_roles (tenant_id, space_id, role) values (?, 10, 'viewer')", [GALA]);
    await db.run("update tasks set assigned_to = ?, due_date = '2026-09-01' where tenant_id = ? and id = 13", [ME, STUDIO]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const late = await screen.findByTestId('home-late-rows');
    expect(within(late).getByRole('button', { name: 'Gala twelve' })).toBeTruthy();
    expect(screen.queryByTestId('home-late-rows-complete-12')).toBeNull();
    expect(screen.getByTestId('home-late-rows-complete-13')).toBeTruthy();
    // Two late, one of them the reader's to move.
    expect(screen.getByTestId('home-day-head-headline').textContent).toMatch(/^2 late/);
    fireEvent.click(screen.getByRole('button', { name: /^Reschedule \d+ late…$/ }));
    expect((await screen.findByTestId('home-shift-choice-0')).textContent).toContain('1 task moves');
    fireEvent.click(screen.getByTestId('home-shift-go'));
    await waitFor(async () => expect((await entries(db, STUDIO)).map(one => one.args)).toEqual([expect.objectContaining({ task_id: 13, due_date: TODAY })]));
    expect(await entries(db, GALA)).toEqual([]);
  });

  it('keys and opens rows by workspace: a same-numbered note elsewhere neither collides nor answers the press', async () => {
    const db = await mineDb();
    await db.run("insert into notes (tenant_id, id, space_id, title, rank, pinned_at, updated_at) values (?, 700, 20, 'Studio runbook', '', null, '2026-09-05T09:00:00+00:00')", [STUDIO]);
    // Task 3 in both workspaces, both due today and the reader's: two "Needs you now" rows, one id.
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date, assigned_to) values (?, 3, 20, 'Studio three', 'task', 'medium', ?, ?)", [STUDIO, TODAY, ME]);
    await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (?, 3, 20, 'z', 1, 1)", [STUDIO]);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await showNotesOnHome(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const notes = await screen.findByTestId('home-card-notes');
    expect(within(notes).getByText('Studio runbook')).toBeTruthy();
    expect(within(notes).getByText('Running order')).toBeTruthy();
    expect(within(screen.getByTestId('home-needs-you')).getByText('Studio three')).toBeTruthy();
    // Two workspaces: rows name theirs with the building icon, never the text diamond.
    expect(document.querySelector('.fa-building')).not.toBeNull();
    expect(document.body.textContent).not.toContain('◇');
    expect(errors.mock.calls.some(call => String(call[0]).includes('same key'))).toBe(false);
    errors.mockRestore();
    fireEvent.click(within(notes).getByRole('tab', { name: 'Pinned' }));
    fireEvent.click(within(notes).getByText('Running order'));
    expect(await screen.findByText('Doors at seven.', { selector: 'p' })).toBeTruthy();
  });

  it('offers Pin and Unpin from the Home note menu', async () => {
    const db = await mineDb();
    await db.run("insert into notes (tenant_id, id, space_id, title, rank, pinned_at, updated_at) values (?, 799, 10, 'Loose note', '', null, '2026-09-05T09:00:00+00:00')", [GALA]);
    await showNotesOnHome(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const notes = await screen.findByTestId('home-card-notes');
    fireEvent.click(within(notes).getByTestId('home-card-notes-body-menu-799'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin to the top' }));
    await waitFor(async () => expect((await entries(db, GALA)).some(one => one.type === 'note.pin' && one.args.pinned === true)).toBe(true));
    fireEvent.click(within(notes).getByRole('tab', { name: 'Pinned' }));
    fireEvent.click(within(notes).getByTestId('home-card-notes-body-menu-700'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Unpin' }));
    await waitFor(async () => expect((await entries(db, GALA)).some(one => one.type === 'note.pin' && one.args.pinned === false)).toBe(true));
  });

  it('"See all" lands on the reader\'s own My tasks toolbar, due-ordered and open only, rather than over it — and ignores a leftover scope, exactly as a bare `/mine` visit does', async () => {
    const db = await mineDb();
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 3', [ME, GALA]);
    await block(db, 3);
    // On the reader's own board but assigned to nobody — visible only through
    // the `all`/`personal` scopes' PERSONAL half, never `assigned`'s.
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority, due_date) values (?, 60, ?, 'Unnamed on my board', 'task', 'medium', ?)", [GALA, MY_BOARD, TODAY]);
    await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (?, 60, ?, 'a', 1, 1)", [GALA, MY_BOARD]);
    // A leftover from before scope stopped being remembered — `sanitizedMineToolbar`
    // must not restore it, on "See all" any more than on the rail's My Tasks entry.
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ scope: 'assigned' }));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-late');
    await waitFor(async () => expect(await readMark(db, MINE_TOOLBAR_KEY)).not.toBeNull());
    fireEvent.click(await screen.findByRole('link', { name: /See all$/ }));
    await waitFor(() => expect(rowTitles()).toContain('Unnamed on my board'));
  });

  it('offers the date strip, Priority and Plan time… on a Needs-you row, and Plan time… queues a block in the next free slot', async () => {
    // The next free slot starts from the wall clock (`minuteNow`): after the
    // working day there is none, so the run pins the morning.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T09:00:00`));
    try {
      const db = await mineDb();
      render(<DesktopWork db={db} today={TODAY} online={false} />);
      const needs = await screen.findByTestId('home-needs-you');
      fireEvent.click(needs.querySelector<HTMLElement>('[data-row-menu]')!);
      for (const name of ['Today', 'Tomorrow', 'This weekend', 'Next Monday', 'In 7 days', 'Remove the date', 'Priority', 'Plan time…']) {
        expect(await screen.findByRole('menuitem', { name })).toBeTruthy();
      }
      fireEvent.click(screen.getByRole('menuitem', { name: 'Plan time…' }));
      await waitFor(async () => expect((await entries(db, GALA)).some(one => one.type === 'block.create')).toBe(true));
    } finally {
      vi.useRealTimers();
    }
  });

  describe('the subline and the getting-started strip', () => {
    const CUSTOMISE = { how: '', cardsHeading: '', cardsRemoved: [], boardsAddable: [], cardsNone: '',
      cardsReset: { label: '', hint: '', confirm: { title: '', body: '', confirm: '' } }, hideCard: '', missing: null };
    const CHECKLIST = { title: 'Getting started', steps: [{ key: 'space', label: 'Create a space', done: false, href: 'https://piju.test/spaces' }], dismiss: 'Dismiss', doneCount: '0 of 5 done', line: 'Getting set up: 0 of 5 done.' };
    const wire = (extras: Record<string, unknown>) => {
      const asked: WireRequest[] = [];
      const transport: Transport = async request => {
        asked.push(request);
        return request.path.startsWith('/api/v1/home/extras')
          ? { status: 200, headers: {}, body: { customise: CUSTOMISE, badges: null, ...extras } }
          : { status: request.method === 'POST' ? 200 : 404, headers: {}, body: { success: true } };
      };
      return { transport, asked };
    };
    const subline = () => document.querySelector('[data-testid="home-day-head-subline"]')?.textContent ?? null;

    it('draws no server count under the headline: the subline never repeats what the headline states', async () => {
      const { transport } = wire({ summary: '2 due today · 1 late', agenda: '2 meetings left, next at 14:00', gettingStarted: null });
      render(<DesktopWork db={await mineDb()} today={TODAY} online transport={transport} />);
      await screen.findByTestId('home-day-head-headline');
      await waitFor(() => expect(document.querySelector('[data-getting-started]')).toBeNull());
      expect(document.body.textContent).not.toContain('2 due today · 1 late');
      expect(subline() ?? '').not.toMatch(/due today|late\b/);
    });

    it('falls back to the meetings left while Today is put away, and to nothing offline', async () => {
      const db = await mineDb();
      await withHomeCards(db, [['-today_plan'], ['approvals'], [], []]);
      const { transport } = wire({ agenda: '2 meetings left, next at 14:00', gettingStarted: null });
      render(<DesktopWork db={db} today={TODAY} online transport={transport} />);
      await waitFor(() => expect(subline()).toBe('2 meetings left, next at 14:00'));
      cleanup();
      render(<DesktopWork db={db} today={TODAY} online={false} />);
      await screen.findByTestId('home-day-head-headline');
      expect(subline()).toBeNull();
    });

    it('opens the guide line on the public site, not through the web-host rewrite', async () => {
      const { transport } = wire({ gettingStarted: { ...CHECKLIST, guide: { label: 'Read the guide', href: 'https://piju.app/guide/' } } });
      render(<DesktopWork db={await mineDb()} today={TODAY} online transport={transport} />);
      fireEvent.click(await screen.findByText('Read the guide'));
      expect(openUrl).toHaveBeenCalledWith('https://piju.app/guide/');
    });

    it('draws the one-line strip, and dismissing hides it and posts to the device twin of the web route', async () => {
      const { transport, asked } = wire({ gettingStarted: CHECKLIST });
      render(<DesktopWork db={await mineDb()} today={TODAY} online transport={transport} />);
      await waitFor(() => expect(document.querySelector('[data-getting-started]')).not.toBeNull());
      expect(screen.getByText('Getting set up: 0 of 5 done.')).toBeTruthy();
      fireEvent.click(document.querySelector<HTMLElement>('[data-getting-started-dismiss]')!);
      expect(document.querySelector('[data-getting-started]')).toBeNull();
      await waitFor(() => expect(asked.some(request => request.method === 'POST' && request.path === '/api/v1/home/checklist')).toBe(true));
    });
  });

  it('remembers Show on the late bar across a remount, and Hide the same', async () => {
    const db = await mineDb();
    await db.run('delete from home_folds');
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    await screen.findByTestId('home-late');
    expect(screen.queryByTestId('home-late-rows')).toBeNull();
    fireEvent.click(screen.getByTestId('home-late-toggle'));
    await screen.findByTestId('home-late-rows');
    await vi.waitFor(async () => { expect((await storedHomeFolds(db)).late).toBe(true); });
    view.unmount();
    render(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    expect(await screen.findByTestId('home-late-rows')).toBeTruthy();
    fireEvent.click(screen.getByTestId('home-late-toggle'));
    expect(screen.queryByTestId('home-late-rows')).toBeNull();
    await vi.waitFor(async () => { expect((await storedHomeFolds(db)).late).toBe(false); });
    cleanup();
    render(<DesktopWork db={db} today={TODAY} online={false} revision={2} />);
    await screen.findByTestId('home-late');
    expect(screen.queryByTestId('home-late-rows')).toBeNull();
  });

  it('pulls the soonest task into today, and Undo puts back the day and time it held', async () => {
    const db = await mineDb();
    // Nothing late, nothing due today: the clear panel is where Pull one lives.
    await db.run("update tasks set due_date = null where tenant_id = ? and id in (3, 12)", [GALA]);
    await db.run("update tasks set due_time = '16:30' where tenant_id = ? and id = 6", [GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Pull one into today' }));
    await waitFor(async () => expect((await entries(db, GALA)).at(-1)?.args).toMatchObject({ task_id: 6, due_date: TODAY }));
    const flash = await screen.findByTestId('desktop-flash');
    fireEvent.click(within(flash).getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect((await entries(db, GALA)).at(-1)?.args).toMatchObject({ task_id: 6, due_date: '2026-09-08', due_time: '16:30' }));
  });

  it('opens the calendar on a Coming-up day, and by the week from Week view', async () => {
    const db = await mineDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const mode = async () => (JSON.parse(await readMark(db, MINE_CALENDAR_KEY) ?? '{}') as { calendar?: { mode?: string } }).calendar?.mode;
    fireEvent.click(await screen.findByTestId('home-coming-up-day-2026-09-08'));
    // The calendar, by the day.
    await screen.findByTestId('mine-calendar-modes-trigger');
    await waitFor(async () => expect(await mode()).toBe('day'));
    // … on THAT day, not on today.
    const label = () => screen.getByTestId('mine-calendar-nav-label').textContent;
    await waitFor(() => expect(label()).toBe('Tuesday 8 September 2026'));
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    fireEvent.click(await screen.findByTestId('home-coming-up-head-link'));
    await screen.findByTestId('mine-calendar-modes-trigger');
    await waitFor(async () => expect(await mode()).toBe('week'));
    await waitFor(() => expect(label()).toBe('31 Aug – 6 Sep 2026'));
  });

  it('offers no shift on a device that may not write', async () => {
    render(<DesktopWork db={await mineDb()} today={TODAY} online={false} mutationsLocked />);
    await screen.findByTestId('home-needs-you');
    expect(screen.queryByRole('button', { name: /^Reschedule \d+ late…$/ })).toBeNull();
  });

  it('draws Waiting on others with how many each row waits on, and the notes card with both lists and both doors', async () => {
    const db = await mineDb();
    await block(db, 12);
    await showNotesOnHome(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const blocked = await screen.findByTestId('home-card-blocked');
    expect(within(blocked).getByRole('button', { name: 'Gala twelve' })).toBeTruthy();
    expect(within(blocked).getByText('Waiting on 1')).toBeTruthy();
    const notes = screen.getByTestId('home-card-notes');
    expect(within(notes).getByText('Committee, 2 Sep')).toBeTruthy();
    fireEvent.click(within(notes).getByRole('tab', { name: 'Pinned' }));
    expect(within(notes).queryByText('Committee, 2 Sep')).toBeNull();
    fireEvent.click(within(notes).getByText('Running order'));
    expect(await screen.findByText('Doors at seven.', { selector: 'p' })).toBeTruthy();
  });

  it('leads "All notes" to the spanning /notes screen, not one board', async () => {
    const db = await mineDb();
    await showNotesOnHome(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const notes = await screen.findByTestId('home-card-notes');
    const mine = within(notes).getByRole('link', { name: /All notes/ });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    mine.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    await waitFor(() => expect(screen.queryByTestId('home-card-notes')).toBeNull());
    expect(await screen.findByTestId('notes-surface')).toBeTruthy();
  });
});

/**
 * "Latest tasks" and the space cards — the web's `assigned.tsx`/`space.tsx`
 * bodies over `homeAssigned()`/`homeCreated()`/`homeSpaceCards()`. Which
 * tasks were assigned and which boards fill the slots is the server's
 * (`home_latest`); everything else is this device's rows.
 */
describe('the Latest tasks and space cards', () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* nothing remembered */ } });
  const latest = (db: Db, over: Record<string, unknown>) =>
    writeMark(db, 'home_latest', JSON.stringify({ assigned: [], demo_spaces: [], space_cards: {}, ...over }));
  const latestDb = async () => {
    const db = await homeDb();
    await withHomeCards(db, [['today_plan'], ['assigned', 'space1'], ['space2'], []]);
    await latest(db, {
      assigned: [
        { tenant_id: STUDIO, task_id: 13, space_name: 'Studio', at: '2026-09-04T10:00:00Z' },
        { tenant_id: GALA, task_id: 7, space_name: 'Gala', at: '2026-09-03T10:00:00Z' },
      ],
      space_cards: { 1: 20, 2: 10 },
    });
    await db.run("update tasks set created_by = ?, created_at = '2026-09-01T10:00:00Z' where tenant_id = ? and id = 9", [ME, GALA]);
    return db;
  };

  it('opens on "For you" with its count, switches to "Added by you", and remembers the tab', async () => {
    render(<DesktopWork db={await latestDb()} today={TODAY} online={false} />);
    const card = await screen.findByTestId('home-card-assigned');
    expect(screen.getByRole('button', { name: 'New for you', expanded: true }).textContent).toContain('2');
    expect(within(card).getByText('Studio thirteen')).toBeTruthy();
    expect(within(card).getByText('Find a spare projector')).toBeTruthy();
    expect(within(card).queryByText('Ring the caretaker about keys')).toBeNull();

    fireEvent.click(within(card).getByRole('tab', { name: 'Added by you' }));
    expect(within(card).getByText('Ring the caretaker about keys')).toBeTruthy();
    expect(within(card).queryByText('Studio thirteen')).toBeNull();
    expect(localStorage.getItem('app.home.boards.assigned')).toBe('added');
    cleanup();

    render(<DesktopWork db={await latestDb()} today={TODAY} online={false} />);
    expect(within(await screen.findByTestId('home-card-assigned')).getByText('Ring the caretaker about keys')).toBeTruthy();
  });

  it('opens a New for you row in the task panel, in its own workspace, and its ⋯ opens the row menu', async () => {
    render(<DesktopWork db={await latestDb()} today={TODAY} online={false} />);
    const card = await screen.findByTestId('home-card-assigned');
    fireEvent.click(document.querySelector('[data-event-row][data-task-id="13"] [data-row-menu]')!);
    expect(await screen.findByTestId('row-menu-panel')).toBeTruthy();
    fireEvent.pointerDown(document.body);
    fireEvent.click(within(card).getByText('Studio thirteen'));
    expect(within(await screen.findByTestId('task-detail')).getAllByText('Studio thirteen').length).toBeGreaterThan(0);
  });

  it('keeps two workspaces\' task 12 apart: each row\'s ⋯ acts on its own task, assigned or mentioned', async () => {
    const db = await latestDb();
    // Gala's twelve is handed over; Studio's twelve is only mentioned. One section, one id, two workspaces.
    await latest(db, { assigned: [{ tenant_id: GALA, task_id: 12, space_name: 'Gala', at: '2026-09-04T10:00:00Z' }], space_cards: { 1: 20, 2: 10 } });
    await db.run('delete from home_cards');
    await withHomeCards(db, [['today_plan'], ['assigned', 'mentions'], [], []]);
    await db.run('insert into comments (tenant_id, id, task_id, user_id, body, created_at) values (?, ?, ?, ?, ?, ?)',
      [STUDIO, 1, 12, MARTA, `Hey <@${ME}>, look.`, '2026-09-04T12:00:00Z']);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const card = await screen.findByTestId('home-card-assigned');
    await waitFor(() => expect(card.querySelectorAll('[data-event-row]').length).toBe(2));

    for (const title of ['Sign off the seating plan', 'Gala twelve']) {
      const row = within(card).getByText(title).closest<HTMLElement>('[data-event-row]')!;
      fireEvent.click(row.querySelector('[data-row-menu]')!);
      fireEvent.click(await screen.findByText('Open task details'));
      await waitFor(() => expect(within(screen.getByTestId('task-detail')).getAllByText(title).length).toBeGreaterThan(0));
      fireEvent.pointerDown(document.body);
    }
  });

  it('draws each slot\'s board as a tile with its figures, and pressing it opens the board', async () => {
    const db = await latestDb();
    await db.run("update tasks set due_date = '2026-09-08' where tenant_id = ? and id = 13", [STUDIO]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const boards = await screen.findByTestId('home-boards');
    // Open, late, done this week — the slot cards' own numbers; "who is carrying it" went with the card.
    await waitFor(() => expect(within(boards).getByText('Studio')).toBeTruthy());
    expect(boards.textContent).toMatch(/2\s*Open/);
    expect(boards.textContent).toMatch(/0\s*Late/);
    expect(boards.textContent).toMatch(/0\s*Done this week/);
    expect(screen.queryByText('Who is carrying it')).toBeNull();
    expect(screen.queryByTestId('home-card-space1')).toBeNull();

    fireEvent.click(within(boards).getByText('Studio'));
    await waitFor(() => expect(screen.queryByTestId('home-boards')).toBeNull());
    // The Studio board's own page: its mast counts its two tasks.
    expect(await screen.findByText('2 tasks')).toBeTruthy();
  });

  it('counts the recent tiles too, from this device\'s own rows', async () => {
    const db = await localDb();
    await rememberSpaceVisit(db, STUDIO, 20);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const boards = await screen.findByTestId('home-boards');
    await waitFor(() => expect(within(boards).getByText('Studio')).toBeTruthy());
    // The Studio space holds two open tasks (the approval and Studio thirteen), none late, none done.
    expect(boards.textContent).toMatch(/2\s*Open/);
    expect(boards.textContent).toMatch(/0\s*Late/);
  });

  it('offers New for you back from Customise as ONE chip, but never a space card — the web re-adds a board through its picker', async () => {
    const db = await latestDb();
    await db.run('delete from home_cards');
    await withHomeCards(db, [['today_plan'], ['-assigned', '-mentions', '-space1'], ['space2'], []]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    const panel = await screen.findByTestId('home-customise');
    expect(within(panel).getAllByRole('button', { name: 'New for you' })).toHaveLength(1);
    expect(within(panel).queryByRole('button', { name: 'Studio' })).toBeNull();
    // Either name restores both: a hide writes the pair too.
    fireEvent.click(within(panel).getByRole('button', { name: 'New for you' }));
    await waitFor(async () => expect((await entries(db, GALA)).at(-1)?.type).toBe('home.arrange'));
    expect(((await entries(db, GALA)).at(-1)?.args as { stacks: string[][] }).stacks[1]).toEqual(['assigned', 'mentions', '-space1']);
  });

  it('hides New for you as a pair, and gives a space tile no hide control — `-spaceN` would drop the board', async () => {
    const db = await latestDb();
    await db.run('delete from home_cards');
    await withHomeCards(db, [['today_plan'], ['assigned', 'mentions', 'space1'], ['space2'], []]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Customise' }));
    const hide = 'Take this card off the page';
    expect(within(await screen.findByTestId('home-card-assigned')).getByRole('button', { name: hide })).toBeTruthy();
    expect(within(screen.getByTestId('home-card-today_plan')).getByRole('button', { name: hide })).toBeTruthy();
    expect(within(screen.getByTestId('home-boards')).queryByRole('button', { name: hide })).toBeNull();
    fireEvent.click(within(screen.getByTestId('home-card-assigned')).getByRole('button', { name: hide }));
    await waitFor(async () => expect((await entries(db, GALA)).at(-1)?.type).toBe('home.arrange'));
    expect(((await entries(db, GALA)).at(-1)?.args as { stacks: string[][] }).stacks[1]).toEqual(['-assigned', '-mentions', 'space1']);
  });

  it('draws no New for you until a pull has sent `home_latest`', async () => {
    const db = await homeDb();
    await withHomeCards(db, [['today_plan'], ['assigned', 'mentions'], [], []]);
    await db.run("update tasks set created_by = ? where tenant_id = ? and id = 9", [ME, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-card-today_plan');
    expect(screen.queryByTestId('home-card-assigned')).toBeNull();
    expect(screen.queryByText('Ring the caretaker about keys')).toBeNull();
  });

  it('names the declined section on the "All quiet" line, once, when nothing is assigned, added or mentioned', async () => {
    const db = await homeDb();
    await withHomeCards(db, [['today_plan'], ['approvals', 'assigned', 'mentions'], [], []]);
    await latest(db, {});
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-card-today_plan');
    expect(screen.queryByTestId('home-card-assigned')).toBeNull();
    expect((await screen.findByTestId('home-quiet')).textContent).toBe('All quiet: no new assignments');
  });

  it('draws a mention as a For-you row with its snippet, opens it, and anchors its ⋯ in the section\'s own fold', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1000 });
    const db = await latestDb();
    // A task nobody handed over, named in a comment: it is a row of the same section.
    await db.run('insert into comments (tenant_id, id, task_id, user_id, body, created_at) values (?, ?, ?, ?, ?, ?)',
      [GALA, 1, 6, MARTA, `Hey <@${ME}>, look.`, '2026-09-04T12:00:00Z']);
    await db.run('delete from home_cards');
    await withHomeCards(db, [['today_plan'], ['assigned', 'mentions'], [], []]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const card = await screen.findByTestId('home-card-assigned');
    const row = await waitFor(() => {
      const found = within(card).getByText('Draft the running order').closest<HTMLElement>('[data-event-row]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(row.textContent).toContain('look');
    const dots = row.querySelector<HTMLElement>('[data-row-menu]')!;
    dots.getBoundingClientRect = () => ({ left: 500, right: 528, top: 100, bottom: 120, width: 28, height: 20, x: 500, y: 100, toJSON: () => ({}) });
    fireEvent.click(dots);
    expect((await screen.findByTestId('row-menu-panel')).style.top).toBe('120px');
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByTestId('row-menu-panel')).toBeNull());
    fireEvent.click(within(card).getByText('Draft the running order'));
    expect(within(await screen.findByTestId('task-detail')).getAllByText('Draft the running order').length).toBeGreaterThan(0);
  });
});
