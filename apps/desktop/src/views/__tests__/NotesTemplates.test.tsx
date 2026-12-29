import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { GALA } from '@piju/core/view/__tests__/world';
import { readNote } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { richBox, typeRich } from '../../rich/__tests__/richTest';
import { Notes } from '../Notes';
import { appBar, localDb, ownEverything } from './fixture';

// The page bar's actions (New note, ⋯) portal into the shell's app bar.
beforeEach(appBar);
import '../../../../../resources/js/lang/en.js';
import { flash } from '../../chrome/FlashHost';
import { askPrompt } from '../../../../../resources/js/web/chrome/promptStore';

vi.mock('../../chrome/FlashHost', async importOriginal => ({
  ...await importOriginal<typeof import('../../chrome/FlashHost')>(),
  flash: vi.fn(),
}));
vi.mock('../../../../../resources/js/web/chrome/promptStore', async importOriginal => ({
  ...await importOriginal<typeof import('../../../../../resources/js/web/chrome/promptStore')>(),
  askPrompt: vi.fn(),
}));

/** T (D3): "From template" reads the synced table and creates offline; save, rename and delete are online. */
afterEach(cleanup);

type Request = { method: string; path: string; body?: unknown };

async function draw(extra: Record<string, unknown>, alone = false) {
  const db = await localDb();
  await ownEverything(db);
  await db.run("insert into note_templates (tenant_id, id, name, title, body, viewer_can_manage) values (?, 3, 'Standup', 'Standup', '## Done', 1)", [GALA]);
  const scope = { tenantId: GALA, spaceId: 10 };
  const selected = (await readNote(db, GALA, 10, 700))!;
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
  const prose = { people: [], wiki: new Map(), links: async () => [] };
  const sent: Request[] = [];
  const transport = vi.fn(async (request: Request) => { sent.push(request); return { status: 200, headers: {}, body: { success: true, id: 3 } }; });
  render(<Notes alone={alone} db={db} data={data} folders={folders} selectedId={alone ? 700 : undefined} selected={alone ? selected : null} transport={transport as never}
    labels={workLabels()} prose={prose as never} onCommand={vi.fn(async () => true)} onSelect={() => {}} {...extra} />);
  return { sent };
}

it('offline, a synced template creates the note through the ordinary create, with its body, and opens it', async () => {
  const onCreateNoteQuiet = vi.fn(async () => ({ ok: true, id: -5 }));
  const onSelect = vi.fn();
  await draw({ online: false, onCreateNoteQuiet, onSelect });

  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  fireEvent.click(screen.getByTestId('notes-templates-open'));
  fireEvent.click(await screen.findByText('Standup'));

  await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ tenantId: GALA, spaceId: expect.any(Number), id: -5 }));
  expect(onCreateNoteQuiet).toHaveBeenCalledWith({ type: 'note.create', tenantId: GALA, spaceId: expect.any(Number), note: { title: 'Standup', body: '## Done', folderId: null } });
});

it('renames a template it may manage, online', async () => {
  vi.mocked(askPrompt).mockResolvedValueOnce('Weekly');
  const onChanged = vi.fn();
  const { sent } = await draw({ online: true, onChanged, onCreateNoteQuiet: vi.fn() });

  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  fireEvent.click(screen.getByTestId('notes-templates-open'));
  fireEvent.click(await screen.findByTestId(`notes-templates-rename-${GALA}:3`));

  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(sent.at(-1)).toMatchObject({ method: 'POST', path: '/api/v1/notes/templates/3/update', body: { name: 'Weekly' } });
});

it('Manage templates… edits a template online: only the changed title goes out, and the list flashes', async () => {
  const onChanged = vi.fn();
  const { sent } = await draw({ online: true, onChanged, onCreateNoteQuiet: vi.fn() });

  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  fireEvent.click(await screen.findByTestId('notes-manage-templates'));
  fireEvent.click(await screen.findByTestId(`note-templates-edit-${GALA}:3`));
  fireEvent.change(screen.getByTestId('note-templates-title'), { target: { value: 'Weekly standup' } });
  fireEvent.click(screen.getByTestId('note-templates-save'));

  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(sent.at(-1)).toMatchObject({ method: 'POST', path: '/api/v1/notes/templates/3/update', body: { title: 'Weekly standup' } });
  expect(flash).toHaveBeenCalledWith('Template saved.', 'success');
  expect(screen.queryByTestId('note-templates-form')).toBeNull();
});

it('the From template list ends with Manage templates…, and offline the modal cannot write', async () => {
  await draw({ online: false, onCreateNoteQuiet: vi.fn(async () => ({ ok: true, id: -5 })) });

  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  fireEvent.click(screen.getByTestId('notes-templates-open'));
  fireEvent.click(await screen.findByTestId('notes-templates-manage'));

  expect((await screen.findByTestId(`note-templates-edit-${GALA}:3`) as HTMLButtonElement).disabled).toBe(true);
});

it('saves the open note as a template, online', async () => {
  vi.mocked(askPrompt).mockResolvedValueOnce('Daily');
  const { sent } = await draw({ online: true, onChanged: vi.fn() }, true);
  await richBox('Note');

  fireEvent.click(screen.getByTestId('notes-pane-more-toggle'));
  fireEvent.click(screen.getByLabelText('Save as template…'));

  await waitFor(() => expect(flash).toHaveBeenCalledWith('Saved as a template.', 'success'));
  expect(askPrompt).toHaveBeenCalledWith(expect.objectContaining({ body: 'Everyone in this workspace will be able to use it.' }));
  expect(sent.at(-1)).toMatchObject({ method: 'POST', path: '/api/v1/notes/templates', body: { note_id: 700, name: 'Daily' } });
});

it('offers no Save as template offline', async () => {
  await draw({ online: false }, true);
  await richBox('Note');
  fireEvent.click(screen.getByTestId('notes-pane-more-toggle'));
  expect(screen.getByTestId('notes-pane-more-menu')).toBeTruthy();
  expect(screen.queryByLabelText('Save as template…')).toBeNull();
});

it('on a board\'s Notes tab (no page bar) the page actions share the view tabs\' row', async () => {
  await draw({ online: false, embedded: true, onCreateNoteQuiet: vi.fn(async () => ({ ok: true, id: -5 })) });
  const actions = screen.getByTestId('notes-page-actions');
  expect(actions.closest('.tasks-toolbar')).not.toBeNull();
  expect(document.getElementById('app-bar-page-actions')!.childElementCount).toBe(0);
  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  fireEvent.click(screen.getByTestId('notes-templates-open'));
  expect(await screen.findByText('Standup')).toBeTruthy();
});

it('Manage templates… posts the body the real RichBox slot reports', async () => {
  const onChanged = vi.fn();
  const { sent } = await draw({ online: true, onChanged, onCreateNoteQuiet: vi.fn() });

  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  fireEvent.click(await screen.findByTestId('notes-manage-templates'));
  fireEvent.click(await screen.findByTestId(`note-templates-edit-${GALA}:3`));
  typeRich(await richBox('Note'), 'Fresh body');
  fireEvent.click(screen.getByTestId('note-templates-save'));

  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(sent.at(-1)).toMatchObject({ path: '/api/v1/notes/templates/3/update', body: { body: expect.stringContaining('Fresh body') } });
  expect((sent.at(-1)!.body as Record<string, unknown>).name).toBeUndefined();
});

it('Manage templates… orders by workspace then name, headings once, even for a workspace with no editable board', async () => {
  const db = await localDb();
  await ownEverything(db);
  await db.run("insert or replace into workspaces (tenant_id, name, is_default) values (?, 'Zed', 0), (999, 'Alpha', 0)", [GALA]);
  await db.run("insert into note_templates (tenant_id, id, name, title, body, viewer_can_manage) values (?, 3, 'Standup', 'S', 'a', 1), (999, 8, 'Zeta', 'Z', 'b', 1), (?, 5, 'Alpha tpl', 'A', 'c', 1), (999, 9, 'Beta', 'B', 'd', 1)", [GALA, GALA]);
  const scope = { tenantId: GALA, spaceId: 10 };
  const [data, folders] = [await allNotes(db, scope), await noteFoldersFor(db, scope)];
  render(<Notes db={db} data={data} folders={folders} selectedId={undefined} selected={null} transport={vi.fn(async () => ({ status: 200, headers: {}, body: { success: true } })) as never} online labels={workLabels()}
    prose={{ people: [], wiki: new Map(), links: async () => [] } as never} onCommand={vi.fn(async () => true)} onSelect={() => {}} />);

  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  fireEvent.click(await screen.findByTestId('notes-manage-templates'));
  await screen.findByTestId('note-templates-dialog');

  const text = (screen.getByTestId('note-templates-dialog').querySelector('[role=list]') as HTMLElement).textContent!;
  expect(text.indexOf('Alpha')).toBeLessThan(text.indexOf('Beta'));
  expect(text.indexOf('Beta')).toBeLessThan(text.indexOf('Zeta'));
  expect(text.indexOf('Zeta')).toBeLessThan(text.indexOf('Zed'));
  expect(text.indexOf('Zed')).toBeLessThan(text.indexOf('Alpha tpl'));
  expect(text.match(/Alpha(?! tpl)/g)).toHaveLength(1);
});
