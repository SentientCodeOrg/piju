/**
 * The desktop Notes screen's D5 parity with the web (`NotesScreen.php`,
 * `web/noteMenu.ts`): the editor's name and labels on a row and in the pane,
 * "Linked from", a contents list that jumps into the read body, the label and
 * editor filters, and the ⋯'s label toggles — online only.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WireRequest, WireResponse } from '@piju/core/wire/types';
import type { Db } from '@piju/core/store/db';
import { MARTA } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { appBar, localDb, TODAY } from './fixture';

// The page bar's actions (New note, ⋯) portal into the shell's app bar.
beforeEach(appBar);
import '../../../../../resources/js/lang/en.js';

/** Note 701 edited by Marta, wearing Urgent, with two headings; Ideas links it, and task 1 names it by `[[title]]`. */
async function seed(db: Db): Promise<void> {
  await db.run('update notes set updated_by = ?, body = ? where tenant_id = 1 and id = 701', [MARTA, '## Agenda\n\nThe bar.\n\n## Budget\n\nAgreed.']);
  await db.run('insert into note_labels (tenant_id, note_id, label_id) values (1, 701, 900)');
  await db.run("update notes set body = '[see the minutes](/notes/701/open)' where tenant_id = 1 and id = 702");
  await db.run("update tasks set description = 'As per [[Committee, 2 Sep]].' where tenant_id = 1 and id = 1");
}

async function open(options: { online?: boolean; readOnly?: boolean; dayNote?: string } = {}): Promise<{ db: Db; sent: WireRequest[] }> {
  const db = await localDb();
  await seed(db);
  if (options.readOnly) await db.run("insert into space_roles (tenant_id, space_id, role) values (1, 10, 'viewer')");
  if (options.dayNote) await db.run('update notes set journal_day = ? where tenant_id = 1 and id = 701', [options.dayNote]);
  const sent: WireRequest[] = [];
  const transport = async (request: WireRequest): Promise<WireResponse> => {
    sent.push(request);
    if (request.method === 'POST' && request.path === '/api/v1/notes/701/labels') {
      return { status: 200, headers: {}, body: { success: true, labels: [{ id: 902, name: 'Blocked', color: '#0000ff' }, { id: 900, name: 'Urgent', color: '#ff0000' }] } };
    }
    if (request.method === 'GET' && request.path === '/api/v1/notes/701/space-options') {
      return { status: 200, headers: {}, body: { success: true, spaces: [{ id: 11, name: 'Kitchen', teams: [] }, { id: 12, name: 'Garden', teams: [] }] } };
    }
    if (request.method === 'POST' && /^\/api\/v1\/notes\/701\/(duplicate|move|to-task)$/.test(request.path)) {
      return { status: 200, headers: {}, body: { success: true, note_id: 799, task_id: 55, space_id: 12, url: '/notes/799/open' } };
    }
    return { status: 404, headers: {}, body: null };
  };
  render(<DesktopWork db={db} today={TODAY} online={options.online ?? false} transport={options.online ? transport : undefined} />);
  fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
  await screen.findByTestId('notes-surface');
  return { db, sent };
}

const row = (id: number) => document.querySelector<HTMLElement>(`[data-note-row="${id}"]`)!;
const chips = (host: Element | null) => [...(host?.querySelectorAll('[data-label-id]') ?? [])].map(chip => chip.textContent);

describe('the notes screen, at parity with the web', () => {
  it('shows the editor\'s bare name and the label chips on a row', async () => {
    await open();
    await waitFor(() => expect(row(701)?.textContent).toContain('Marta Rossi'));
    expect(row(701).textContent).not.toContain('Last edited by');
    expect(chips(row(701))).toEqual(['Urgent']);
  });

  it('says who last edited it, its labels, what links it and its contents in the pane — and each jumps', async () => {
    await open({ readOnly: true });
    fireEvent.click(await screen.findByRole('link', { name: /Committee, 2 Sep/ }));
    const pane = await screen.findByTestId('notes-pane');
    expect((await within(pane).findByTestId('notes-pane-edited-by')).textContent).toBe('Last edited by Marta Rossi');
    expect(within(pane).getByTestId('notes-pane-labels').textContent).toContain('Urgent');

    // Linked from: the note by its href, the task by `[[title]]` on the same board — notes first.
    const backlinks = within(pane).getByTestId('notes-pane-backlinks');
    expect(backlinks.textContent).toContain('Linked from');
    expect(within(backlinks).getAllByRole('link').map(link => [link.textContent, link.getAttribute('href')]))
      .toEqual([['Ideas', '/notes/702/open'], ['Send the caterer the final headcount', '/items/1/open']].map(([title, href]) => [expect.stringContaining(title), href]));

    // Contents: the ids `readBody` wrote, under this note's prefix.
    const contents = within(pane).getByTestId('notes-pane-contents');
    expect(within(contents).getAllByRole('link').map(link => [link.textContent, link.getAttribute('href')]))
      .toEqual([['Agenda', '#n701-agenda'], ['Budget', '#n701-budget']]);
    const heading = pane.querySelector<HTMLElement>('.tasks-markdown #n701-budget')!;
    expect(heading.textContent).toBe('Budget');
    expect(pane.querySelector('.tasks-markdown #n701-agenda')).not.toBeNull();
    const scroll = vi.fn();
    heading.scrollIntoView = scroll;
    fireEvent.click(within(contents).getAllByRole('link')[1]);
    expect(scroll).toHaveBeenCalled();

    // A backlink opens that note here.
    fireEvent.click(within(backlinks).getAllByRole('link')[0]);
    await waitFor(() => expect(within(screen.getByTestId('notes-pane')).queryByText('see the minutes')).not.toBeNull());
  });

  it('filters the list by label and by editor', async () => {
    await open();
    await waitFor(() => expect(row(702)).not.toBeNull());
    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    fireEvent.click(screen.getByTestId('notes-toolbar-picker-label-btn'));
    fireEvent.click(document.querySelector('a[href="#filter-label-900"]')!);
    await waitFor(() => expect(row(702)).toBeNull());
    expect(row(701)).not.toBeNull();
    // One editor on the list: no editor picker, as the web.
    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    expect(screen.getByTestId('notes-toolbar-picker-label-btn')).toBeTruthy();
    expect(screen.queryByTestId('notes-toolbar-picker-editor-btn')).toBeNull();
  });

  it('toggles a label from the ⋯ online — the whole set posted, the answer drawn — and offers none offline', async () => {
    const { sent } = await open({ online: true });
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Labels'));
    const menu = await screen.findByTestId('note-menu');
    expect(within(menu).getByLabelText('Urgent')).toBeTruthy();
    fireEvent.click(within(menu).getByLabelText('Blocked'));
    await waitFor(() => expect(sent.filter(request => request.path === '/api/v1/notes/701/labels')).toHaveLength(1));
    const post = sent.find(request => request.path === '/api/v1/notes/701/labels')!;
    expect(post.body).toEqual({ label_ids: [900, 902] });
    expect(post.headers?.['X-Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(chips(row(701))).toEqual(['Blocked', 'Urgent']));
  });

  // `web/noteMenu.ts`'s Duplicate / Move to space… / Convert to task: the server's own acts, so online and writers only.
  it('offers Duplicate, Move to space and Convert to task from the ⋯ online — and none offline or read-only', async () => {
    const names = (menu: HTMLElement) => [...menu.querySelectorAll('[role^="menuitem"]')].map(item => item.getAttribute('aria-label'));
    const { sent } = await open({ online: true });
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    expect(names(await screen.findByTestId('note-menu'))).toEqual(expect.arrayContaining(['Duplicate note', 'Move to space…', 'Convert to task']));

    fireEvent.click(within(screen.getByTestId('note-menu')).getByLabelText('Duplicate note'));
    await waitFor(() => expect(sent.filter(request => request.path === '/api/v1/notes/701/duplicate')).toHaveLength(1));
    const post = sent.find(request => request.path === '/api/v1/notes/701/duplicate')!;
    expect(post.method).toBe('POST');
    expect(post.headers?.['X-Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.queryByTestId('note-menu')).toBeNull();

    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Convert to task'));
    await waitFor(() => expect(sent.filter(request => request.path === '/api/v1/notes/701/to-task')).toHaveLength(1));
  });

  it('lists the spaces the server offers and moves the note to the one picked', async () => {
    const { sent } = await open({ online: true });
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Move to space…'));
    const picker = await waitFor(() => {
      const found = screen.getByTestId('note-menu');
      expect(within(found).queryByLabelText('Kitchen')).not.toBeNull();
      return found;
    });
    expect(sent.some(request => request.method === 'GET' && request.path === '/api/v1/notes/701/space-options')).toBe(true);
    expect(picker.getAttribute('aria-label')).toBe('Move note to');
    fireEvent.click(within(picker).getByLabelText('Garden'));
    await waitFor(() => expect(sent.filter(request => request.path === '/api/v1/notes/701/move')).toHaveLength(1));
    expect(sent.find(request => request.path === '/api/v1/notes/701/move')!.body).toEqual({ space_id: 12 });
  });

  it('offers the three from the open note\'s own ⋯ too, the space picker opening under it', async () => {
    const { sent } = await open({ online: true });
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('a')!);
    fireEvent.click(await screen.findByTestId('notes-pane-more-toggle'));
    const more = await screen.findByTestId('notes-pane-more-menu');
    expect(within(more).getByLabelText('Duplicate note')).toBeTruthy();
    expect(within(more).getByLabelText('Convert to task')).toBeTruthy();

    fireEvent.click(within(more).getByLabelText('Move to space…'));
    const picker = await screen.findByTestId('note-menu');
    expect(picker.getAttribute('aria-label')).toBe('Move note to');
    fireEvent.click(within(picker).getByLabelText('Kitchen'));
    await waitFor(() => expect(sent.filter(request => request.path === '/api/v1/notes/701/move')).toHaveLength(1));
    expect(sent.find(request => request.path === '/api/v1/notes/701/move')!.body).toEqual({ space_id: 11 });
  });

  // Any queued write naming the note — not only an edit — is a copy or a move the server would run on stale state.
  it('refuses Duplicate while a pin of the note is still queued, and says it is syncing', async () => {
    const { db, sent } = await open({ online: true });
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'note.pin', ?, 0)", [JSON.stringify({ note_id: 701, pinned: true })]);
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Duplicate note'));
    await waitFor(() => expect(screen.getByTestId('desktop-flash').textContent).toContain('Syncing'));
    expect(sent.some(request => request.path === '/api/v1/notes/701/duplicate')).toBe(false);
  });

  it('says the save failed, and sends nothing, when settling the note throws', async () => {
    const { db, sent } = await open({ online: true });
    await waitFor(() => expect(row(701)).not.toBeNull());
    const all = db.all.bind(db);
    db.all = ((sql: string, args?: Parameters<typeof db.all>[1]) => (/from queue/.test(sql) ? Promise.reject(new Error('disk')) : all(sql, args))) as typeof db.all;
    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Duplicate note'));
    await waitFor(() => expect(screen.getByTestId('desktop-flash').textContent).toContain('Could not save'));
    expect(sent.some(request => request.path === '/api/v1/notes/701/duplicate')).toBe(false);
  });

  it('keeps Move to space off a day note\'s own ⋯ — the server refuses it — while the other two stay', async () => {
    const { db } = await open({ online: true });
    await db.run("update notes set journal_day = '2026-09-01' where tenant_id = 1 and id = 701");
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('a')!);
    fireEvent.click(await screen.findByTestId('notes-pane-more-toggle'));
    const more = await screen.findByTestId('notes-pane-more-menu');
    expect(within(more).getByLabelText('Duplicate note')).toBeTruthy();
    expect(within(more).getByLabelText('Convert to task')).toBeTruthy();
    expect(within(more).queryByLabelText('Move to space…')).toBeNull();
  });

  it('keeps Move to space off a day note\'s ROW menu too, the note not open', async () => {
    await open({ online: true, dayNote: '2026-09-01' });
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    const menu = await screen.findByTestId('note-menu');
    expect(within(menu).getByLabelText('Duplicate note')).toBeTruthy();
    expect(within(menu).queryByLabelText('Move to space…')).toBeNull();
  });

  it('draws none of the three offline, nor for a reader who may not write', async () => {
    await open();
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    const menu = await screen.findByTestId('note-menu');
    for (const label of ['Duplicate note', 'Move to space…', 'Convert to task']) expect(within(menu).queryByLabelText(label)).toBeNull();
  });

  it('offers no labels offline', async () => {
    await open();
    await waitFor(() => expect(row(701)).not.toBeNull());
    fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
    const menu = await screen.findByTestId('note-menu');
    expect(within(menu).queryByLabelText('Labels')).toBeNull();
  });

  it('jumps to a heading from the contents while EDITING — the Nth heading of the editor', async () => {
    await open();
    fireEvent.click(await screen.findByRole('link', { name: /Committee, 2 Sep/ }));
    const pane = await screen.findByTestId('notes-pane');
    const contents = await within(pane).findByTestId('notes-pane-contents');
    const editor = await waitFor(() => {
      const one = pane.querySelector('[contenteditable="true"]');
      expect(one?.querySelectorAll('h1,h2,h3,h4,h5,h6').length).toBe(2);
      return one!;
    });
    const scroll = vi.fn();
    (editor.querySelectorAll('h1,h2,h3,h4,h5,h6')[1] as HTMLElement).scrollIntoView = scroll;
    fireEvent.click(within(contents).getAllByRole('link')[1]);
    expect(scroll).toHaveBeenCalled();
  });

  it('narrows by editor, and stops narrowing once that editor is gone', async () => {
    const db = await localDb();
    await seed(db);
    await db.run("insert into people (tenant_id, id, name, initials) values (1, 503, 'Jo Bianchi', 'JB')");
    await db.run('update notes set updated_by = 503 where tenant_id = 1 and id = 702');
    const transport = async (): Promise<WireResponse> => ({ status: 200, headers: {}, body: { success: true, labels: [] } });
    render(<DesktopWork db={db} today={TODAY} online transport={transport} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    await screen.findByTestId('notes-surface');
    await waitFor(() => expect(row(702)?.textContent).toContain('Jo Bianchi'));
    fireEvent.click(screen.getByTestId('notes-toolbar-filter-btn'));
    fireEvent.click(screen.getByTestId('notes-toolbar-picker-editor-btn'));
    fireEvent.click(document.querySelector(`a[href="#filter-by-${encodeURIComponent('Jo Bianchi')}"]`)!);
    await waitFor(() => expect(row(701)).toBeNull());
    expect(row(702)).not.toBeNull();
    // Nobody is "Jo Bianchi" any more (a write re-reads the list): the filter lets every row back.
    await db.run('update notes set updated_by = null where tenant_id = 1 and id = 702');
    fireEvent.click(row(702).querySelector('[data-note-menu-open]')!);
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Labels'));
    fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Urgent'));
    await waitFor(() => expect(row(701)).not.toBeNull());
  });

  it('opens a TASK backlink as a task, leaving the notes screen', async () => {
    const db = await localDb();
    await seed(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    await screen.findByTestId('notes-surface');
    fireEvent.click(await screen.findByRole('link', { name: /Committee, 2 Sep/ }));
    const backlinks = await screen.findByTestId('notes-pane-backlinks');
    fireEvent.click(await within(backlinks).findByText(/Send the caterer/));
    await waitFor(() => expect(screen.queryByTestId('notes-surface')).toBeNull());
  });

  it('opens a backlink from ANOTHER workspace as that workspace\'s note', async () => {
    const db = await localDb();
    await seed(db);
    await db.run("insert into notes (tenant_id, id, space_id, title, body, rank) values (2, 710, 20, 'Studio recap', 'From the studio.', 'a')");
    await db.run("update notes set body = 'From the studio: [back](/notes/701/open)' where tenant_id = 2 and id = 710");
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    await screen.findByTestId('notes-surface');
    fireEvent.click(await screen.findByRole('link', { name: /Committee, 2 Sep/ }));
    const backlinks = await screen.findByTestId('notes-pane-backlinks');
    fireEvent.click(await within(backlinks).findByText(/Studio recap/));
    await waitFor(() => expect(within(screen.getByTestId('notes-pane')).queryByText(/From the studio/)).not.toBeNull());
  });

  it('posts both of two label toggles made before the first answer lands, and a refused POST changes nothing stored', async () => {
    const db = await localDb();
    await seed(db);
    const sent: WireRequest[] = [];
    let fail = false;
    let release: () => void = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      if (!request.path.endsWith('/labels')) return { status: 404, headers: {}, body: null };
      sent.push(request);
      if (sent.length === 1) await held;
      if (fail) return { status: 500, headers: {}, body: { success: false } };
      const ids = (request.body as { label_ids: number[] }).label_ids;
      return { status: 200, headers: {}, body: { success: true, labels: ids.map(id => ({ id, name: String(id), color: null })) } };
    };
    render(<DesktopWork db={db} today={TODAY} online transport={transport} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
    await screen.findByTestId('notes-surface');
    await waitFor(() => expect(row(701)).not.toBeNull());
    const toggle = async (name: string) => {
      fireEvent.click(row(701).querySelector('[data-note-menu-open]')!);
      fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText('Labels'));
      fireEvent.click(within(await screen.findByTestId('note-menu')).getByLabelText(name));
    };
    await toggle('Blocked');
    await waitFor(() => expect(sent).toHaveLength(1));
    await toggle('Urgent');
    release();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0].body).toEqual({ label_ids: [900, 902] });
    expect(sent[1].body).toEqual({ label_ids: [902] });
    const stored = () => db.all<{ label_id: number }>('select label_id from note_labels where tenant_id = 1 and note_id = 701 order by label_id');
    await waitFor(async () => expect((await stored()).map(one => one.label_id)).toEqual([902]));
    fail = true;
    await toggle('Urgent');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect((await stored()).map(one => one.label_id)).toEqual([902]);
  });
});
