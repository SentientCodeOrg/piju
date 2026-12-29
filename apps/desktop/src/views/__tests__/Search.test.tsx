import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { localDb, TODAY } from './fixture';
import { richBox, richValue } from '../../rich/__tests__/richTest';
import { t } from '../../../../../resources/js/lang/store.js';
import '../../../../../resources/js/lang/en.js';

/** The rail's Search row opens the quick box, as on the web; the page is its "Advanced search". */
async function openSearchPage(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  fireEvent.click(await screen.findByRole('button', { name: /Advanced search/ }));
}

/**
 * ⚠️ SCOPED TO THE PAGE'S OWN TABS — the rail carries its own "Notes" button
 * (`buildChrome.ts`'s fixed row) and both are on screen at once while this
 * page is open, so an unscoped query for the word matches two.
 */
async function findNotes(): Promise<void> {
  const tabs = await screen.findByTestId('search-find-tabs');
  fireEvent.click(within(tabs).getByRole('button', { name: 'Notes' }));
}

/** The drawer's title — a box now that unknown rights read as editable, a heading where a role says no. */
const titleIs = (name: string) => waitFor(() => {
  const node = screen.getByTestId('task-detail-title');
  expect(node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement ? node.value : node.textContent).toBe(name);
});

describe('local search', () => {
  it('does not replace a newer search with a slower previous SQLite read', async () => {
    const source = await localDb();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let started!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    // The first task read after "side room" is typed is held: since D6 the words are matched
    // in JS (folded), so no `%side room%` parameter reaches SQLite to key on.
    let armed = false;
    const db = { ...source, all: async <T,>(sql: string, params?: Parameters<typeof source.all>[1]): Promise<T[]> => {
      if (armed && /\bfrom tasks\b/.test(sql)) { armed = false; started(); await gate; }
      return source.all<T>(sql, params);
    } };
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openSearchPage();
    const input = await screen.findByRole('textbox', { name: 'Search local tasks' });
    armed = true;
    fireEvent.change(input, { target: { value: 'side room' } });
    await reading;
    fireEvent.change(input, { target: { value: 'seating' } });
    expect(await screen.findByText('Sign off the seating plan')).toBeTruthy();
    await act(async () => { release(); await gate; });
    expect(screen.queryByText('Book the hall for the rehearsal')).toBeNull();
    expect(screen.getByText('Sign off the seating plan')).toBeTruthy();
  });
  it('searches descriptions in SQLite and explains an empty result', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search local tasks' }), { target: { value: 'side room' } });
    expect(await screen.findByText('Book the hall for the rehearsal')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search local tasks' }), { target: { value: 'absent word' } });
    expect(await screen.findByText('No local tasks match your search.')).toBeTruthy();
  });
  it('searches notes in SQLite and opens one without a transport', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    await findNotes();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search notes' }), { target: { value: 'doors' } });
    fireEvent.click(await screen.findByRole('button', { name: /Running order/ }));
    // ⚠️ THE EDITOR IS REACHABLE FROM A SEARCH RESULT TOO, which is not the
    // same route as the board's notes list — this used to assert the
    // read-only notice that stood where these two boxes now are. The body is
    // read off the rich box's hidden field, which is what a save sends.
    expect((await screen.findByLabelText(t('note_title')) as HTMLInputElement).value).toBe('Running order');
    expect(richValue(await richBox('Note'))).toBe('Doors at seven.');
    // Autosave, matching the web — no Save button.
    expect(screen.queryByRole('button', { name: 'Save note' })).toBeNull();
  });

  /**
   * ⚠️ ON `/notes`, NOT BACK AT THE SEARCH — a search hit opens the note on
   * the SAME spanning screen a note opened from the list itself would (`Open
   * note` routes every caller through the one `openNote()` helper into
   * `{ kind: 'notes', noteId }`), matching the web: clicking a search result
   * already navigates to `/notes?note=…`, so deleting it never had a search
   * page to return TO — the pane simply clears back to "pick a note".
   */
  it('bins a note opened from a search result and clears the pane on /notes', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openSearchPage();
    await findNotes();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search notes' }), { target: { value: 'doors' } });
    fireEvent.click(await screen.findByRole('button', { name: /Running order/ }));
    fireEvent.click(await screen.findByTestId('notes-pane-more-toggle'));
    fireEvent.click(screen.getByTestId('notes-pane-delete'));
    fireEvent.click(await screen.findByRole('button', { name: workLabels().confirmDelete }));

    expect(await screen.findByText(t('note_pick'))).toBeTruthy();
    expect(screen.queryByLabelText(t('note_title'))).toBeNull();
    expect(await db.all('select id from notes where id = 700')).toEqual([]);
  });
  it('searches files in SQLite and opens the parent task', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Files' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search local files' }), { target: { value: 'floor' } });
    fireEvent.click(await screen.findByRole('button', { name: /Floor plan/ }));
    await titleIs('Book the hall for the rehearsal');
  });

  // ⚠️ A FILTER ON ITS OWN IS A SEARCH — `core/view/search.ts`'s own rule:
  // narrowing by a picker needs no typed word at all.
  it('narrows tasks by space, spanning workspaces, with no word typed', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    fireEvent.click(await screen.findByTestId('search-filter-space-control'));
    fireEvent.click(await screen.findByTestId('search-filter-space-option-20'));

    expect(await screen.findByText('Sign off the seating plan')).toBeTruthy();
    expect(await screen.findByText('Studio thirteen')).toBeTruthy();
    expect(screen.queryByText('Book the hall for the rehearsal')).toBeNull();
  });

  // ⚠️ M11 CHANGED THIS: the label filter used to be offered only once a
  // space was chosen; `facets()` now answers a `null` space with every
  // visible board's labels plus the workspace-wide ones, so the control is up
  // from the start (see the "offers every visible board's labels…" test
  // below). Choosing a space still narrows the picker and drops a label the
  // new space cannot use.
  it('narrows the label picker to one board once a space is chosen, and drops the pick when the space changes', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();

    fireEvent.click(await screen.findByTestId('search-filter-space-control'));
    fireEvent.click(await screen.findByTestId('search-filter-space-option-10'));
    fireEvent.click(await screen.findByTestId('search-filter-label-control'));
    fireEvent.click(await screen.findByTestId('search-filter-label-option-900'));

    expect(await screen.findByText('Send the caterer the final headcount')).toBeTruthy();
    expect(screen.queryByText('Chase the venue about the loading bay')).toBeNull();

    // Changing the space drops the label pick — `onFilter({ spaceId, labelId:
    // null })`, the same clause that already protects the space picker
    // itself. Back on "Any space" with the label gone, id 2 (unlabelled)
    // is narrowed by nothing at all — pick the OTHER board's label instead
    // to prove label 900 ("Gala") no longer applies once space 10 is left.
    fireEvent.click(await screen.findByTestId('search-filter-space-control'));
    fireEvent.click(await screen.findByTestId('search-filter-space-option-12'));
    fireEvent.click(await screen.findByTestId('search-filter-label-control'));
    expect(screen.queryByTestId('search-filter-label-option-900')).toBeNull();
    expect(screen.getByTestId('search-filter-label-option-901')).toBeTruthy();
  });

  it('narrows tasks by type', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    fireEvent.click(await screen.findByTestId('search-filter-type-control'));
    // M10 — real words (`task_kind`/`type_task`), never an invented literal.
    expect((await screen.findByTestId('search-filter-type-option-task')).textContent).toBe('Task');
    fireEvent.click(await screen.findByTestId('search-filter-type-option-milestone'));

    expect(await screen.findByText('Programmes at the printer')).toBeTruthy();
    expect(screen.queryByText('Confirm the AV hire')).toBeNull();
  });

  // L15 — Font Awesome throughout, matching the web overlay's own glyphs.
  it('draws the Hide completed switch with a Font Awesome glyph, not an emoji', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();

    const toggle = await screen.findByTestId('search-filter-done');
    expect(toggle.querySelector('i.fa-square')).toBeTruthy();
    expect(toggle.textContent).not.toMatch(/[☐☑]/);
  });

  // M11: "Hide completed" is a switch (on/off), the same semantics
  // `filters.blade.php:647-653` gives the web's own `done` control — not the
  // three-state Any/Open/Completed a `<select>` used to draw here.
  it('narrows tasks by completion with a Hide completed switch', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    const toggle = await screen.findByTestId('search-filter-done');
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    // A term that matches both an open task and a completed one, so the
    // switch — not the term — is what is under test.
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search local tasks' }), { target: { value: 'confirm' } });
    // "Confirm the piano is tuned" (id 8) is open; "Confirm the AV hire"
    // (id 5) is completed.
    expect(await screen.findByText('Confirm the piano is tuned')).toBeTruthy();
    expect(screen.getByText('Confirm the AV hire')).toBeTruthy();

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(await screen.findByText('Confirm the piano is tuned')).toBeTruthy();
    expect(screen.queryByText('Confirm the AV hire')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(await screen.findByText('Confirm the AV hire')).toBeTruthy();
  });

  // M11: local search can answer priority — `Card.priority` — the same as
  // the web's own `/search` filter.
  it('narrows tasks by priority', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    fireEvent.click(await screen.findByTestId('search-filter-priority-control'));
    fireEvent.click(await screen.findByTestId('search-filter-priority-option-high'));

    // Only "Book the hall for the rehearsal" (id 3) is `priority: 'high'`.
    expect(await screen.findByText('Book the hall for the rehearsal')).toBeTruthy();
    expect(screen.queryByText('Send the caterer the final headcount')).toBeNull();
  });

  // M11: local search can answer the same two deadline windows
  // `MineNarrow.due` already offers My tasks — overdue, and the next 7 days.
  it('narrows tasks by deadline window', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    fireEvent.click(await screen.findByTestId('search-filter-due-control'));
    fireEvent.click(await screen.findByTestId('search-filter-due-option-overdue'));

    // due 2026-09-03/2026-08-20, both before TODAY (2026-09-05).
    expect(await screen.findByText('Send the caterer the final headcount')).toBeTruthy();
    expect(screen.queryByText('Book the hall for the rehearsal')).toBeNull();
  });

  // M11: with no space chosen the label picker offers org-wide labels plus
  // every visible board's own, spanning both workspaces — never a flat merge
  // of two boards' same-named label (the fixture's own trap: two "Urgent"s).
  it('offers every visible board\'s labels, plus workspace-wide ones, with no space chosen', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    fireEvent.click(await screen.findByTestId('search-filter-label-control'));

    expect(await screen.findByTestId('search-filter-label-option-902')).toBeTruthy(); // Blocked, workspace-wide
    expect(screen.getByTestId('search-filter-label-option-900')).toBeTruthy(); // Urgent, Gala board
    expect(screen.getByTestId('search-filter-label-option-901')).toBeTruthy(); // Urgent, Programme board
  });

  it('narrows tasks by assignee, spanning workspaces', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    fireEvent.click(await screen.findByTestId('search-filter-assignee-control'));
    fireEvent.click(await screen.findByTestId('search-filter-assignee-option-501'));

    expect(await screen.findByText('Draft the running order')).toBeTruthy();
    expect(await screen.findByText('Sign off the seating plan')).toBeTruthy();
    expect(screen.queryByText('Chase the venue about the loading bay')).toBeNull();
  });

  it('hides every task filter under the Notes tab, which none of them can narrow', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    await openSearchPage();
    await findNotes();

    expect(screen.queryByTestId('search-filter-assignee-control')).toBeNull();
    expect(screen.queryByTestId('search-filter-type-control')).toBeNull();
    expect(screen.queryByTestId('search-filter-done')).toBeNull();
    expect(screen.queryByTestId('search-filter-priority-control')).toBeNull();
    expect(screen.queryByTestId('search-filter-due-control')).toBeNull();
    expect(await screen.findByTestId('search-filter-space-control')).toBeTruthy();
  });
});
