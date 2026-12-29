/**
 * The notes pane's autosave through the REAL `web/liveSave.ts` `wire()` —
 * notes D2: a stale base forks, and the pane follows the copy; a 404 stops.
 *
 * ⚠️ ONLY THE TRANSPORT IS FAKED (`fetch`), so the screen's own call site is
 * what is under test: its `baseOf`, its `gone` word, its `url()` and its
 * `onSaved`. Every Tier A view is a stub that draws the three controls the
 * effect binds — the heading, the hidden Markdown field, the shelf slot.
 */

import { renderWithHeadings } from '@piju/core/prose/html';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '../../../liveSave';

const { visit, flash, routerOn } = vi.hoisted(() => ({ visit: vi.fn(), flash: vi.fn(), routerOn: new Map<string, (event: unknown) => void>() }));

vi.mock('../../../app/notes/TemplateBodyBox', () => ({
  TemplateBodyBox: (p: { markdown: string; onChange: (markdown: string) => void }) => (
    <textarea data-testid="template-body-stub" defaultValue={p.markdown} onChange={(event) => p.onChange(event.target.value)} />
  ),
}));

vi.mock('@inertiajs/react', () => ({
  router: {
    visit,
    on: (type: string, callback: (event: unknown) => void) => {
      routerOn.set(type, callback);
      return () => { if (routerOn.get(type) === callback) routerOn.delete(type); };
    },
  },
}));

/** Inertia's global `before` for a visit with these options. */
function before(visit: Record<string, unknown>): void {
  routerOn.get('before')?.({ detail: { visit } });
}

vi.mock('../../../seams', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../seams')>()),
  flash,
  confirmThen: vi.fn(),
  openNoteMenu: vi.fn(),
  noteAct: vi.fn(),
}));

vi.mock('@piju/ui/components/app/index', () => ({
  LensNote: () => null,
  NotesToolbar: (props: { openPicker: string | null; onTogglePicker: (key: string) => void; onSearch: (value: string) => void }) => (
    <div data-testid="notes-pickers">
      <input data-testid="notes-pickers-search" onChange={(event) => props.onSearch(event.currentTarget.value)} />
      <button type="button" onClick={() => props.onSearch((document.querySelector('[data-testid="notes-pickers-search"]') as HTMLInputElement).value)}>search-submit</button>
      <button type="button" onClick={() => props.onTogglePicker('filter')}>toggle-filter</button>
      <p data-testid="open-picker">{props.openPicker ?? 'none'}</p>
    </div>
  ),
  NotesView: (props: {
    pane: React.ReactNode;
    toolbar?: React.ReactNode;
    downloadFolder?: { onPress: (id: number) => void };
    folderTree?: unknown[];
    treeLabels?: { moveTo: string } | null;
    onMoveFolder?: (folderId: number, parentId: number | null, action: string, intoShared: boolean) => void;
    onCreateSubfolder?: (parentId: number, name: string, action: string) => void;
    list?: { pinned: { rows: Array<{ id: number }> } | null; groups: Array<{ key?: string; rows: Array<{ id: number }>; more?: { label: string; href: string | null } | null }> };
    select?: { picked: (row: never) => boolean | null; onPick: (row: never) => void };
    menuLabel?: string | null;
  }) => (
    <div>
      <p data-testid="row-menu">{props.menuLabel === null ? 'off' : 'on'}</p>
      {props.select && [props.list?.pinned, ...(props.list?.groups ?? [])].flatMap((group) => group?.rows ?? []).map((row) => {
        const on = props.select!.picked(row as never);
        return on === null ? null : <button key={row.id} type="button" onClick={() => props.select!.onPick(row as never)}>{`pick-${row.id}:${String(on)}`}</button>;
      })}
      {props.toolbar}
      {(props.list?.groups ?? []).filter((group) => group.more?.href).map((group) => (
        <div key={group.key}>
          <div data-testid={`notes-group-${group.key}-body`}>
            {group.rows.map((row) => <div key={row.id} data-testid={`notes-group-row-${row.id}`}><a href={`/spaces/3-ops/notes?note=${row.id}`}>{`row-${row.id}`}</a></div>)}
          </div>
          <a href={group.more!.href!} data-testid={`notes-group-${group.key}-more`}>{group.more!.label}</a>
        </div>
      ))}
      {props.pane}
      <button type="button" onClick={() => props.downloadFolder?.onPress(9)}>folder-download</button>
      <div data-notes-list="" />
      <p data-testid="tree">{`${props.folderTree?.length ?? 'none'}:${props.treeLabels?.moveTo ?? 'none'}:${(props.treeLabels as { topLevel?: string } | null | undefined)?.topLevel ?? 'none'}`}</p>
      <button type="button" onClick={() => props.onMoveFolder?.(9, 4, '/notes/folders/9/update', true)}>move-shared</button>
      <button type="button" onClick={() => props.onMoveFolder?.(9, null, '/notes/folders/9/update', false)}>move-top</button>
      <button type="button" onClick={() => props.onCreateSubfolder?.(9, 'Receipts', '/spaces/3-ops/notes/folders')}>new-sub</button>
    </div>
  ),
  NotePane: (props: {
    pane: {
      kind: string;
      live: string | null;
      note: { title: string; html: string; contents: unknown[] } | null;
      editor: { valueId: string; markdown: string; filing?: unknown } | null;
      viewer?: unknown;
    };
    compose?: unknown;
    journal?: { longDate: string; past: boolean; clock: string; prev: { label: string; href?: string }; next: { label: string; href?: string }; labels: { kept: string; missed: string; skipped: string } } | null;
    titleDefault?: string;
    stateLine: { text: string; bad: boolean };
    editor: React.ReactNode;
    folderSelect: React.ReactNode;
    onDownload?: () => void;
    onDownloadRtf?: () => void;
    rtfLosesImages?: () => boolean;
    onPrint?: () => void;
    onHistory?: () => void;
    onSaveTemplate?: () => void;
    onDuplicate?: () => void;
    onMoveToSpace?: () => void;
    onToTask?: () => void;
    ai?: { summarise?: { onPress: () => void }; rewrite?: { onPick: (mode: string) => void }; makeTasks?: { onPress: () => void } };
  }) => (
    <div data-note-live={props.pane.live ?? undefined}>
      {props.ai?.summarise && <button type="button" onClick={props.ai.summarise.onPress}>ai-summarise</button>}
      {props.ai?.rewrite && <button type="button" onClick={() => props.ai?.rewrite?.onPick('shorten')}>ai-shorten</button>}
      {props.ai?.makeTasks && <button type="button" onClick={props.ai.makeTasks.onPress}>ai-make-tasks</button>}
      {props.onHistory && <button type="button" onClick={props.onHistory}>history</button>}
      {props.onSaveTemplate && <button type="button" onClick={props.onSaveTemplate}>save-template</button>}
      {props.onDuplicate && <button type="button" onClick={props.onDuplicate}>note-duplicate</button>}
      {props.onMoveToSpace && <button type="button" onClick={props.onMoveToSpace}>note-move-space</button>}
      {props.onToTask && <button type="button" onClick={props.onToTask}>note-to-task</button>}
      <button type="button" onClick={props.onDownload}>download</button>
      <button type="button" onClick={props.onDownloadRtf}>download-rtf</button>
      <button type="button" onClick={() => document.body.setAttribute('data-rtf-loses', String(props.rtfLosesImages?.()))}>rtf-loses</button>
      <button type="button" onClick={props.onPrint}>print</button>
      {props.journal && (
        <div data-testid="journal" data-past={String(props.journal.past)} data-clock={props.journal.clock}>
          <p data-testid="journal-date">{props.journal.longDate}</p>
          <a data-testid="journal-prev" href={props.journal.prev.href}>{props.journal.prev.label}</a>
          <a data-testid="journal-next" href={props.journal.next.href}>{props.journal.next.label}</a>
          <p data-testid="journal-states">{`${props.journal.labels.kept}|${props.journal.labels.missed}|${props.journal.labels.skipped}`}</p>
        </div>
      )}
      {props.pane.kind === 'edit' || props.pane.kind === 'compose' ? (
        <>
          <input data-note-title="" defaultValue={props.pane.kind === 'compose' ? props.titleDefault ?? '' : props.pane.note?.title ?? ''} />
          <textarea id={props.pane.editor?.valueId} defaultValue={props.pane.editor?.markdown} />
          {props.editor}
          {props.folderSelect}
          {props.compose != null && <p data-testid="stub-board-picker" />}
          {props.pane.editor?.filing != null && <p data-testid="stub-filing" />}
        </>
      ) : (
        <>
          {props.pane.viewer ? props.editor : <p data-testid="read-body">{props.pane.note?.html}</p>}
          <p data-testid="contents">{JSON.stringify(props.pane.note?.contents)}</p>
        </>
      )}
      <p data-testid="state-line">{props.stateLine.text}</p>
      <p data-testid="editors">{(props as { editors?: string[] }).editors?.join('|')}</p>
    </div>
  ),
}));

vi.mock('../../../chrome/AppBarPage', () => ({ AppBarPage: (props: { actions?: React.ReactNode }) => <div>{props.actions}</div> }));
vi.mock('../../../chrome/useChrome', () => ({ useChrome: vi.fn() }));
vi.mock('../../../system/useFlash', () => ({ useFlash: vi.fn() }));
vi.mock('../../../app/board/MastHost', () => ({ MastHost: () => null }));
// Draws its children in place (the templates modal's frame); the folder-share panel is not under test here.
vi.mock('../../../app/notes/FolderShareDialogHost', () => ({ FolderShareDialogHost: (props: { children?: React.ReactNode }) => <>{props.children}</> }));
vi.mock('../../../app/ViewSwitch', () => ({ ViewSwitch: () => null }));
vi.mock('../../../noteDrag', () => ({ armNoteDrag: vi.fn(() => () => {}) }));
vi.mock('../../../noteCursor', () => ({ loadNoteCursor: vi.fn(() => Promise.resolve()) }));
vi.mock('../../../richEditor', () => ({ mountNoteEditor: vi.fn(() => () => {}) }));
vi.mock('../../../write', () => ({ post: vi.fn(), read: vi.fn(), upload: vi.fn() }));
vi.mock('../../../chrome/promptStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../chrome/promptStore')>()),
  askPrompt: vi.fn(),
}));
vi.mock('@piju/ui/components/app/NoteHistory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@piju/ui/components/app/NoteHistory')>()),
  NoteHistory: (props: { versions: { id: number }[] | null; selected: React.ReactNode; canRestore: boolean; onSelect: (id: number) => void; onRestore: (id: number) => void }) => (
    <div data-testid="history">
      {props.versions?.map(one => <button key={one.id} type="button" onClick={() => props.onSelect(one.id)}>{`version-${one.id}`}</button>)}
      <div data-testid="history-selected">{props.selected}</div>
      {props.canRestore && props.versions?.[0] && <button type="button" onClick={() => props.onRestore(props.versions![0].id)}>restore</button>}
    </div>
  ),
}));

import { mountNoteEditor } from '../../../richEditor';
import { post as postMock, read as readMock } from '../../../write';
import { askPrompt } from '../../../chrome/promptStore';
import { confirmThen, noteAct } from '../../../seams';
import Notes, { applyFolderDrop, PRESENCE_EVERY } from '../Notes';
import { _resetForTests as resetPlanWithAi, readPlanWithAiOpen } from '../../../app/plan/openStore';
import { armNoteDrag } from '../../../noteDrag';

const SEED = 'What the server held.';
const PROSE = { people: {}, wiki: {}, unknown: 'unknown' };

function props(): Record<string, unknown> {
  return {
    title: 'Notes',
    url: '/spaces/3-ops/notes?note=41',
    flash: null,
    appShell: null,
    bodyClass: '',
    mast: { kind: 'notes', title: 'Notes' },
    countChip: '1 note',
    totalChip: null,
    tabs: null,
    lensNote: null,
    list: { pinned: null, groups: [], empty: null, hint: null },
    pane: {
      kind: 'edit',
      note: {
        id: 41,
        title: 'Runbook',
        body: SEED,
        prose: PROSE,
        when: '',
        updatedAt: '2026-10-02T09:00:00+00:00',
        editedBy: null,
        folderName: null,
        fromTask: null,
        workspace: null,
        pinned: false,
        canWrite: true,
        labels: [],
        deleteForm: { action: '/notes/41/delete', confirm: '' },
        pinForm: { action: '/notes/41/pin', label: '' },
        backlinks: [],
        backlinksLabel: '',
        contentsLabel: '',
        canShare: false,
        share: null,
        shareLabels: null,
      },
      editor: {
        chrome: {},
        labels: {},
        prose: null,
        markdown: SEED,
        filing: null,
        boxId: 'tasks-note-box',
        valueId: 'tasks-note-body',
        saveUrl: '/notes/41/update',
        createUrl: null,
        peopleUrl: '',
        linksUrl: '',
        noteUrlTemplate: '/spaces/3-ops/notes?note=__NOTE__',
        deleteUrlTemplate: '/notes/__NOTE__/delete',
      },
      live: '41',
      pick: null,
      compose: null,
    },
    toolbar: { pickers: [], search: { action: '', value: '', hidden: [] }, pinnedOnly: null, sharedOnly: null, clearHref: null, labels: {} },
    compose: null,
    folderForm: null,
    drag: { on: false, notice: null, reorderUrl: '', folderReorderUrl: '', importUrl: '', pinUrlTemplate: '', pinLabel: null },
    globals: { spaceId: 3, labels: [], folders: [], labelFilter: false },
    canWrite: true,
    spansWorkspaces: false,
    labels: { refused: 'save_failed', folderTopLevel: 'Top level', folderMoveConfirm: 'Moving it publishes it' },
    folderShareLabels: null,
    newNoteHref: null,
    backHref: '/spaces/3-ops/notes',
    refusal: null,
  };
}

interface Sent {
  url: string;
  body: Record<string, unknown>;
}

let sent: Sent[];
/** Each request's `keepalive`, in `sent`'s order. */
let alive: boolean[];
let answers: Array<{ status: number; body: unknown }>;

beforeEach(() => {
  sent = [];
  alive = [];
  answers = [];
  visit.mockClear();
  flash.mockClear();
  window.history.replaceState(null, '', '/spaces/3-ops/notes?note=41');
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    alive.push(init.keepalive === true);

    const next = answers.shift() ?? { status: 200, body: { success: true, note_id: 41, title: 'Runbook' } };

    return Promise.resolve({ status: next.status, ok: next.status < 300, json: () => Promise.resolve(next.body) });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Type into the hidden Markdown field and leave it — the pane's `change` flush. */
async function typeAndLeave(text: string): Promise<void> {
  const field = document.getElementById('tasks-note-body') as HTMLTextAreaElement;

  await act(async () => {
    field.value = text;
    field.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

it('a forked answer moves the URL and the save target, and the next save writes the copy', async () => {
  const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);

  answers.push({
    status: 200,
    body: { success: true, note_id: 77, title: 'Runbook (B’s version)', forked_from: 41, notice: 'Kept as a copy.' },
  });

  // ⚠️ THE CARET IN THE HEADING: the fork renames it anyway (G1).
  const heading = document.querySelector<HTMLInputElement>('[data-note-title]')!;
  heading.focus();

  await typeAndLeave('Mine.');

  expect(heading.value).toBe('Runbook (B’s version)');
  expect(document.querySelector('[data-note-live]')?.getAttribute('data-note-live')).toBe('77');

  expect(sent[0]).toEqual({ url: '/notes/41/update', body: { body: 'Mine.', base: { body: SEED } } });
  expect(window.location.pathname + window.location.search).toBe('/spaces/3-ops/notes?note=77');
  expect(flash).toHaveBeenCalledWith('Kept as a copy.', 'warning');
  expect(visit).toHaveBeenCalledTimes(1);
  expect(visit.mock.calls[0][1].only).toEqual(expect.arrayContaining(['list', 'pane.note']));

  await typeAndLeave('Mine, more.');

  expect(sent[1]).toEqual({ url: '/notes/77/update', body: { body: 'Mine, more.', base: { body: 'Mine.' } } });

  unmount();
});

it('a 404 stops the retries and says the text is kept', async () => {
  const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);

  answers.push({ status: 404, body: { message: 'Not Found' } });

  await typeAndLeave('Mine.');

  expect(screen.getByTestId('state-line').textContent).toBe('note_gone_kept');

  await typeAndLeave('Mine, more.');

  expect(sent).toHaveLength(1);
  expect((document.getElementById('tasks-note-body') as HTMLTextAreaElement).value).toBe('Mine, more.');

  unmount();
});

/** Let the flush's promise chain and a frame or two run. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

it('Download saves what is typed first, then navigates to the export routes (D7, G3)', async () => {
  const original = Object.getOwnPropertyDescriptor(window, 'location')!;
  const savesAtAssign: number[] = [];
  const assign = vi.fn(() => savesAtAssign.push(sent.length));
  Object.defineProperty(window, 'location', { configurable: true, writable: true, value: { ...window.location, assign } });

  try {
    render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
    (document.getElementById('tasks-note-body') as HTMLTextAreaElement).value = 'Typed, never left.';
    fireEvent.click(screen.getByText('download'));
    await settle();
    fireEvent.click(screen.getByText('folder-download'));

    expect(sent[0]?.body.body).toBe('Typed, never left.');
    expect(assign).toHaveBeenNthCalledWith(1, '/notes/41/download');
    expect(savesAtAssign[0]).toBe(1);
    expect(assign).toHaveBeenNthCalledWith(2, '/notes/folders/9/download');
  } finally {
    Object.defineProperty(window, 'location', original);
  }
});

it('asks the live editor body, not the seed, whether RTF would lose an image', () => {
  render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
  const asked = (): string | null => { fireEvent.click(screen.getByText('rtf-loses')); return document.body.getAttribute('data-rtf-loses'); };

  expect(asked()).toBe('false');
  (document.getElementById('tasks-note-body') as HTMLTextAreaElement).value = 'Now ![pic](/attachments/9/preview)';
  expect(asked()).toBe('true');
  document.body.removeAttribute('data-rtf-loses');
});

it('Download as RTF saves what is typed first, then asks the same route for RTF', async () => {
  const original = Object.getOwnPropertyDescriptor(window, 'location')!;
  const savesAtAssign: number[] = [];
  const assign = vi.fn(() => savesAtAssign.push(sent.length));
  Object.defineProperty(window, 'location', { configurable: true, writable: true, value: { ...window.location, assign } });

  try {
    render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
    (document.getElementById('tasks-note-body') as HTMLTextAreaElement).value = 'Typed, never left.';
    fireEvent.click(screen.getByText('download-rtf'));
    await settle();

    expect(sent[0]?.body.body).toBe('Typed, never left.');
    expect(assign).toHaveBeenCalledExactlyOnceWith('/notes/41/download?format=rtf');
    expect(savesAtAssign[0]).toBe(1);
  } finally {
    Object.defineProperty(window, 'location', original);
  }
});

it('Print from the editor saves, re-asks the page, prints the READ view, then brings the editor back (D7)', async () => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  const drawnAtPrint: string[] = [];
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    drawnAtPrint.push(screen.queryByTestId('read-body') === null ? 'edit' : 'read');
  });

  try {
    render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
    (document.getElementById('tasks-note-body') as HTMLTextAreaElement).value = 'Typed, never left.';
    fireEvent.click(screen.getByText('print'));
    await settle();

    expect(sent[0]?.body.body).toBe('Typed, never left.');
    expect(print).not.toHaveBeenCalled();

    // The re-ask is the last visit; its success draws the read view.
    const reask = visit.mock.calls[visit.mock.calls.length - 1]!;
    expect(reask[1].only).toBeUndefined();
    const mounts = vi.mocked(mountNoteEditor).mock.calls.length;

    await act(async () => reask[1].onSuccess());
    await settle();

    expect(drawnAtPrint).toEqual(['read']);
    expect(screen.queryByTestId('read-body')).toBeNull();
    expect(vi.mocked(mountNoteEditor).mock.calls.length).toBe(mounts + 1);
  } finally {
    print.mockRestore();
  }
});

it('Print from the read view prints at once', () => {
  const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  const p = props() as { pane: Record<string, unknown> };
  p.pane = { ...p.pane, kind: 'read', editor: null };

  try {
    render(<Notes {...(p as unknown as React.ComponentProps<typeof Notes>)} />);
    fireEvent.click(screen.getByText('print'));

    expect(print).toHaveBeenCalledTimes(1);
    expect(visit).not.toHaveBeenCalled();
  } finally {
    print.mockRestore();
  }
});

it('A1: a note that exists hands its editor an upload port posting to the note', async () => {
  const { upload } = await import('../../../write');
  vi.mocked(upload).mockResolvedValue({ kind: 'ok', body: { success: true, attachment_id: 9, original_name: 'brief.pdf' } } as never);
  const p = props() as { pane: { editor: Record<string, unknown> } };
  p.pane.editor.uploadsUrl = '/notes/41/attachments';

  render(<Notes {...(p as unknown as React.ComponentProps<typeof Notes>)} />);
  const island = vi.mocked(mountNoteEditor).mock.calls.at(-1)![1] as { upload?: (file: File, image: boolean) => Promise<unknown> };

  expect(await island.upload!(new File(['x'], 'brief.pdf'), false)).toEqual({ id: 9, name: 'brief.pdf', url: expect.stringContaining('/attachments/9') });
  expect(vi.mocked(upload).mock.calls.at(-1)![0]).toBe('/notes/41/attachments');
});

it('A1: a note being written has no upload port', () => {
  render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);

  expect((vi.mocked(mountNoteEditor).mock.calls.at(-1)![1] as { upload?: unknown }).upload).toBeUndefined();
});

it('R: the read pane draws the body itself — heading ids under the note\'s prefix, contents at two headings, a wiki link from `prose`', () => {
  const base = props() as unknown as { pane: { kind: string; note: Record<string, unknown> } };
  base.pane.kind = 'read';
  base.pane.note = { ...base.pane.note, body: '# Rota\n\n## Rota\n\nSee [[Cashing up]] and [[Hidden]].', prose: { people: {}, wiki: { 'cashing up': 9 }, unknown: 'unknown' } };
  render(<Notes {...(base as unknown as React.ComponentProps<typeof Notes>)} />);

  const html = screen.getByTestId('read-body').textContent ?? '';
  const expected = renderWithHeadings(String(base.pane.note.body), { mention: () => null, unknown: '', anchorPrefix: 'n41-' });

  expect(JSON.parse(screen.getByTestId('contents').textContent ?? '')).toEqual(expected.headings);
  expect(expected.headings.map((one) => one.id)).toEqual(['n41-rota', 'n41-rota-2']);
  expect(html).toContain('id="n41-rota-2"');
  // Resolved from the wire's map; a title the reader cannot open stays the brackets typed.
  expect(html).toMatch(/<a [^>]*>Cashing up<\/a>/);
  expect(html).not.toMatch(/<a [^>]*>Hidden<\/a>/);
});

it('E: the editor is seeded with the contents list\'s ids, so its links jump in edit mode', () => {
  const base = props() as unknown as { pane: { editor: Record<string, unknown> } };
  base.pane.editor = { ...base.pane.editor, markdown: '# Rota\n\n## Rota', prose: { people: {}, wiki: {}, unknown: 'unknown' } };
  render(<Notes {...(base as unknown as React.ComponentProps<typeof Notes>)} />);

  const seeded = (vi.mocked(mountNoteEditor).mock.calls.at(-1)![1] as { seededHtml: string }).seededHtml;

  expect(seeded).toContain('id="n41-rota"');
  expect(seeded).toContain('id="n41-rota-2"');
});

/** D9: a read pane for a reader who cannot write, on a document that runs a live room. */
function viewerProps(): React.ComponentProps<typeof Notes> {
  const base = props() as unknown as { pane: { kind: string; editor: unknown; live: unknown; viewer?: unknown; note: Record<string, unknown> } };
  base.pane.kind = 'read';
  base.pane.editor = null;
  base.pane.live = null;
  base.pane.note = { ...base.pane.note, canWrite: false };
  base.pane.viewer = { chrome: { box: 'tasks-note-box' }, labels: {}, boxId: 'tasks-note-box', valueId: 'tasks-note-body' };

  return base as unknown as React.ComponentProps<typeof Notes>;
}

it('D9: a viewer on the room\'s document gets a read-only box on the note\'s room, not the read body', () => {
  const mounts = vi.mocked(mountNoteEditor).mock.calls.length;
  const { unmount } = render(<Notes {...viewerProps()} />);

  expect(vi.mocked(mountNoteEditor).mock.calls.length).toBe(mounts + 1);
  expect(vi.mocked(mountNoteEditor).mock.calls.at(-1)![1]).toMatchObject({ editable: false, noteId: 41, boxId: 'tasks-note-box', markdown: SEED });
  expect(vi.mocked(mountNoteEditor).mock.calls.at(-1)![1]).not.toHaveProperty('peopleUrl');
  expect(vi.mocked(mountNoteEditor).mock.calls.at(-1)![1]).not.toHaveProperty('upload');
  expect(screen.queryByTestId('read-body')).toBeNull();

  unmount();
});

it('D9: with no `pane.viewer` (collab off, or the old editor) the read pane is exactly today\'s', () => {
  const base = viewerProps() as unknown as { pane: { viewer: unknown } };
  base.pane.viewer = null;
  const mounts = vi.mocked(mountNoteEditor).mock.calls.length;
  render(<Notes {...(base as unknown as React.ComponentProps<typeof Notes>)} />);

  expect(vi.mocked(mountNoteEditor).mock.calls.length).toBe(mounts);
  expect(screen.getByTestId('read-body').textContent).toContain(SEED);
});

it('D9: a watching box that is not in a room takes the refreshed text through `fill`, read-only', () => {
  const fill = vi.fn();
  (window as unknown as { TasksRichEditor?: unknown }).TasksRichEditor = { fill };

  try {
    const first = viewerProps();
    const { rerender } = render(<Notes {...first} />);
    const next = viewerProps() as unknown as { pane: { note: Record<string, unknown> } };
    next.pane.note = { ...next.pane.note, body: 'A peer\'s words.' };
    fill.mockClear();
    rerender(<Notes {...(next as unknown as React.ComponentProps<typeof Notes>)} />);

    expect(fill).toHaveBeenCalledWith('tasks-note-box', expect.stringContaining('A peer'), 'A peer\'s words.', false);
  } finally {
    delete (window as unknown as { TasksRichEditor?: unknown }).TasksRichEditor;
  }
});

it('R: one heading is no contents list', () => {
  const base = props() as unknown as { pane: { kind: string; note: Record<string, unknown> } };
  base.pane.kind = 'read';
  base.pane.note = { ...base.pane.note, body: '# Only' };
  render(<Notes {...(base as unknown as React.ComponentProps<typeof Notes>)} />);

  expect(screen.getByTestId('contents').textContent).toBe('[]');
});

it('H: History reads the versions, shows one as the server rendered it, and restores after the live save', async () => {
  vi.mocked(readMock).mockReset();
  vi.mocked(postMock).mockReset();
  vi.mocked(readMock)
    .mockResolvedValueOnce({ kind: 'ok', body: { success: true, versions: [{ id: 5, written_by_name: 'B', written_at: 'x', preview: 'Old' }] } })
    .mockResolvedValueOnce({ kind: 'ok', body: { success: true, title: 'Runbook', body: 'Old', prose: PROSE } });
  let savesAtPost = -1;
  vi.mocked(postMock).mockImplementationOnce(async () => { savesAtPost = sent.length; return { kind: 'ok', body: { success: true, body: 'Old' } }; });
  const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);

  // Typed and not yet saved: the restore must land it first.
  const field = document.getElementById('tasks-note-body') as HTMLTextAreaElement;
  field.value = 'Typed.';
  field.dispatchEvent(new Event('input'));
  fireEvent.click(screen.getByText('history'));
  await settle();
  expect(readMock).toHaveBeenCalledWith('/notes/41/versions');

  fireEvent.click(screen.getByText('version-5'));
  await settle();
  expect(readMock).toHaveBeenLastCalledWith('/notes/41/versions/5?prose=1');
  expect(screen.getByTestId('history-selected').innerHTML).toContain('<p>Old</p>');
  // The editor island is still there beside the panel.
  expect(document.getElementById('tasks-note-body')).not.toBeNull();

  fireEvent.click(screen.getByText('restore'));
  await settle();
  expect(postMock).toHaveBeenCalledWith('/notes/41/versions/5/restore', {});
  expect(sent[0]).toEqual({ url: '/notes/41/update', body: { body: 'Typed.', base: { body: SEED } } });
  expect(savesAtPost).toBe(1);
  expect(flash).toHaveBeenCalledWith('note_version_restored', 'success');
  expect(visit).toHaveBeenCalledWith(window.location.href, { preserveScroll: true });
  expect(screen.queryByTestId('history')).toBeNull();

  unmount();
});

it('H: after a fork moves the pane, History opens for the copy', async () => {
  vi.mocked(readMock).mockReset();
  vi.mocked(readMock).mockResolvedValue({ kind: 'ok', body: { success: true, versions: [] } });
  const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);

  answers.push({ status: 200, body: { success: true, note_id: 77, title: 'Runbook (B’s version)', forked_from: 41, notice: 'Kept.' } });
  await typeAndLeave('Mine.');

  fireEvent.click(screen.getByText('history'));
  await settle();
  expect(readMock).toHaveBeenCalledWith('/notes/77/versions');
  expect(screen.queryByTestId('history')).not.toBeNull();

  unmount();
});

it('T: Save as template asks a name, lands the live save first, then posts the note', async () => {
  vi.mocked(postMock).mockReset();
  vi.mocked(askPrompt).mockResolvedValueOnce('Daily');
  let savesAtPost = -1;
  vi.mocked(postMock).mockImplementationOnce(async () => { savesAtPost = sent.length; return { kind: 'ok', body: { success: true, id: 3 } }; });
  vi.mocked(readMock).mockReset();
  vi.mocked(readMock).mockResolvedValue({ kind: 'ok', body: { success: true, templates: [] } });
  const { unmount } = render(<Notes {...({ ...props(), noteTemplates: [{ tenantId: 1, createUrl: '/spaces/3-ops/notes' }] } as unknown as React.ComponentProps<typeof Notes>)} />);

  const field = document.getElementById('tasks-note-body') as HTMLTextAreaElement;
  field.value = 'Typed.';
  field.dispatchEvent(new Event('input'));
  fireEvent.click(screen.getByText('save-template'));
  await settle();

  expect(askPrompt).toHaveBeenCalledWith(expect.objectContaining({ title: 'note_save_as_template', body: 'note_template_visible_hint', value: 'Runbook' }));
  expect(sent[0]).toEqual({ url: '/notes/41/update', body: { body: 'Typed.', base: { body: SEED } } });
  expect(savesAtPost).toBe(1);
  expect(postMock).toHaveBeenCalledWith('/notes/templates', { note_id: 41, name: 'Daily' });
  expect(flash).toHaveBeenCalledWith('note_template_saved', 'success');
  // The list is re-read, so the new one is there when the picker opens.
  expect(readMock).toHaveBeenCalledWith('/notes/templates?tenant_id=1');

  unmount();
});

it('T: the editor\'s Duplicate, Move to space and Convert to task go through noteMenu\'s own acts, after the live save', async () => {
  vi.mocked(noteAct).mockReset();
  const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);

  const field = document.getElementById('tasks-note-body') as HTMLTextAreaElement;
  field.value = 'Typed.';
  field.dispatchEvent(new Event('input'));
  fireEvent.click(screen.getByText('note-duplicate'));
  await settle();
  // The save lands first, so the server copies what is on screen.
  expect(sent[0]).toEqual({ url: '/notes/41/update', body: { body: 'Typed.', base: { body: SEED } } });
  expect(noteAct).toHaveBeenLastCalledWith('duplicate', 41, expect.any(Number), expect.any(Number));

  fireEvent.click(screen.getByText('note-move-space'));
  await settle();
  expect(noteAct).toHaveBeenLastCalledWith('space', 41, expect.any(Number), expect.any(Number));

  fireEvent.click(screen.getByText('note-to-task'));
  await settle();
  expect(noteAct).toHaveBeenLastCalledWith('task', 41, expect.any(Number), expect.any(Number));

  unmount();
});

it('T: a live save that rejects says save_failed and the act does not run', async () => {
  vi.mocked(noteAct).mockReset();
  const live = window.TasksLiveSave as unknown as { wire: (options: unknown) => Record<string, unknown> | undefined };
  const wire = live.wire;
  let failing = false;
  live.wire = (options) => {
    const wired = wire(options) as { flush(...args: unknown[]): Promise<void> } | undefined;
    return wired && { ...wired, flush: (...args: unknown[]) => (failing ? Promise.reject(new Error('disk')) : wired.flush(...args)) };
  };
  try {
    const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);

    failing = true;
    fireEvent.click(screen.getByText('note-duplicate'));
    await settle();
    failing = false;

    expect(flash).toHaveBeenCalledWith('save_failed', 'danger');
    expect(noteAct).not.toHaveBeenCalled();
    unmount();
  } finally {
    live.wire = wire;
  }
});

it('T: Save as template on a live save that rejects says save_failed and posts no template', async () => {
  vi.mocked(postMock).mockClear();
  vi.mocked(askPrompt).mockResolvedValueOnce('Daily');
  const live = window.TasksLiveSave as unknown as { wire: (options: unknown) => Record<string, unknown> | undefined };
  const wire = live.wire;
  let failing = false;
  live.wire = (options) => {
    const wired = wire(options) as { flush(...args: unknown[]): Promise<void> } | undefined;
    return wired && { ...wired, flush: (...args: unknown[]) => (failing ? Promise.reject(new Error('disk')) : wired.flush(...args)) };
  };
  try {
    const { unmount } = render(<Notes {...({ ...props(), noteTemplates: [{ tenantId: 1, createUrl: '/spaces/3-ops/notes' }] } as unknown as React.ComponentProps<typeof Notes>)} />);

    failing = true;
    fireEvent.click(screen.getByText('save-template'));
    await settle();
    failing = false;

    expect(askPrompt).toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith('save_failed', 'danger');
    expect(postMock).not.toHaveBeenCalledWith('/notes/templates', expect.anything());
    unmount();
  } finally {
    live.wire = wire;
  }
});

it('T: a day note\'s ⋯ offers no Move to space — the server refuses it — but still Duplicate and Convert', async () => {
  const day = '2026-10-29';
  const journal = {
    day, longDate: 'Thursday 29 October', prev: '/notes/day/2026-10-28', next: '/notes/day/2026-10-30',
    labels: { prevDay: 'Previous day', nextDay: 'Next day', priority: '', due: '', done: '', habits: '', dayPlan: '', emptyPast: '', emptyFuture: '', kept: '', missed: '', skipped: '' },
    facts: { day, priority: null, due: [], done: [], habits: [], blocks: [], meetings: [] },
  };
  const { unmount } = render(<Notes {...({ ...props(), journal } as unknown as React.ComponentProps<typeof Notes>)} />);

  expect(screen.queryByText('note-duplicate')).not.toBeNull();
  expect(screen.queryByText('note-to-task')).not.toBeNull();
  expect(screen.queryByText('note-move-space')).toBeNull();
  unmount();
});

it('T: From template lists every writable workspace\'s, creates on that workspace\'s board, and opens the note', async () => {
  vi.mocked(readMock).mockReset();
  vi.mocked(postMock).mockReset();
  vi.mocked(readMock).mockImplementation(async (url: string) => ({ kind: 'ok', body: { success: true, templates: url.endsWith('=1')
    ? [{ id: 3, name: 'Standup', title: 'Standup', body: '## Done', viewer_can_manage: false }]
    : [{ id: 3, name: 'Retro', title: 'Retro', body: '## Went well', viewer_can_manage: false }] } }));
  vi.mocked(postMock).mockResolvedValueOnce({ kind: 'ok', body: { success: true, note_id: 88 } });
  const targets = [{ tenantId: 1, createUrl: '/spaces/3-ops/notes' }, { tenantId: 2, createUrl: '/spaces/9-beta/notes' }];
  const { unmount } = render(<Notes {...({ ...props(), newNoteHref: '/spaces/3-ops/notes?new=1', noteTemplates: targets } as unknown as React.ComponentProps<typeof Notes>)} />);

  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  fireEvent.click(screen.getByText('note_from_template_menu'));
  await settle();
  expect(readMock).toHaveBeenCalledWith('/notes/templates?tenant_id=1');
  expect(readMock).toHaveBeenCalledWith('/notes/templates?tenant_id=2');
  expect(screen.getByText('Standup')).toBeTruthy();

  fireEvent.click(screen.getByText('Retro'));
  await settle();
  expect(postMock).toHaveBeenCalledWith('/spaces/9-beta/notes', { title: 'Retro', body: '## Went well', client_token: expect.any(String) });
  expect(visit).toHaveBeenCalledWith('/spaces/3-ops/notes?note=88', expect.anything());

  unmount();
});

it('T: ⋯ > Manage templates opens the modal, and Edit > Save posts only what changed, then re-reads the list', async () => {
  vi.mocked(readMock).mockReset();
  vi.mocked(postMock).mockReset();
  vi.mocked(readMock).mockResolvedValue({ kind: 'ok', body: { success: true, rich: { labels: { bold: 'Bold' } }, templates: [
    { id: 3, name: 'Standup', title: 'Standup', body: '## Done', html: '<h2>Done</h2>', viewer_can_manage: true },
    { id: 4, name: 'Theirs', title: 'T', body: 'b', html: '<p>b</p>', viewer_can_manage: false },
  ] } });
  vi.mocked(postMock).mockResolvedValue({ kind: 'ok', body: { success: true } });
  const { unmount } = render(<Notes {...({ ...props(), noteTemplates: [{ tenantId: 1, createUrl: '/spaces/3-ops/notes', name: 'Ops' }] } as unknown as React.ComponentProps<typeof Notes>)} />);

  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  fireEvent.click(screen.getByTestId('notes-manage-templates'));
  await settle();
  expect(readMock).toHaveBeenCalledWith('/notes/templates?tenant_id=1&rich=1');
  expect(screen.getByTestId('note-templates-dialog')).toBeTruthy();
  expect(screen.queryByTestId('note-templates-edit-1:4')).toBeNull();

  fireEvent.click(screen.getByTestId('note-templates-edit-1:3'));
  fireEvent.change(screen.getByTestId('note-templates-title'), { target: { value: 'Weekly standup' } });
  fireEvent.change(screen.getByTestId('template-body-stub'), { target: { value: '## New body' } });
  fireEvent.click(screen.getByTestId('note-templates-save'));
  await settle();

  expect(postMock).toHaveBeenCalledWith('/notes/templates/3/update', { title: 'Weekly standup', body: '## New body' });
  expect(flash).toHaveBeenCalledWith('note_template_updated', 'success');
  expect(screen.queryByTestId('note-templates-form')).toBeNull();
  expect(vi.mocked(readMock).mock.calls.filter(([url]) => url === '/notes/templates?tenant_id=1&rich=1')).toHaveLength(2);

  unmount();
});

it('T: a row without html (the rich reload still in flight) draws no body box, and Save posts no body', async () => {
  vi.mocked(readMock).mockReset();
  vi.mocked(postMock).mockReset();
  vi.mocked(readMock).mockResolvedValue({ kind: 'ok', body: { success: true, rich: { labels: { bold: 'Bold' } }, templates: [
    { id: 3, name: 'Standup', title: 'Standup', body: '## Done', viewer_can_manage: true },
  ] } });
  vi.mocked(postMock).mockResolvedValue({ kind: 'ok', body: { success: true } });
  const { unmount } = render(<Notes {...({ ...props(), noteTemplates: [{ tenantId: 1, createUrl: '/spaces/3-ops/notes', name: 'Ops' }] } as unknown as React.ComponentProps<typeof Notes>)} />);

  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  fireEvent.click(screen.getByTestId('notes-manage-templates'));
  await settle();
  fireEvent.click(screen.getByTestId('note-templates-edit-1:3'));
  expect(screen.queryByTestId('template-body-stub')).toBeNull();
  fireEvent.change(screen.getByTestId('note-templates-name'), { target: { value: 'Daily' } });
  fireEvent.click(screen.getByTestId('note-templates-save'));
  await settle();

  expect(postMock).toHaveBeenCalledWith('/notes/templates/3/update', { name: 'Daily' });
  expect(screen.queryByTestId('note-templates-form')).toBeNull();

  unmount();
});

it('T: From template > Manage templates… closes the menu and opens the same modal', async () => {
  vi.mocked(readMock).mockReset();
  vi.mocked(readMock).mockResolvedValue({ kind: 'ok', body: { success: true, templates: [] } });
  const { unmount } = render(<Notes {...({ ...props(), newNoteHref: '/spaces/3-ops/notes?new=1', noteTemplates: [{ tenantId: 1, createUrl: '/spaces/3-ops/notes' }] } as unknown as React.ComponentProps<typeof Notes>)} />);

  fireEvent.click(screen.getByTestId('notes-new-toggle'));
  fireEvent.click(screen.getByText('note_from_template_menu'));
  fireEvent.click(screen.getByTestId('notes-templates-manage'));
  await settle();

  expect(screen.queryByTestId('notes-new-menu')).toBeNull();
  expect(screen.getByTestId('note-templates-empty')).toBeTruthy();

  unmount();
});

it('S: the search is live but debounced, Enter sends at once, and replaces the history entry', async () => {
  const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
  const field = screen.getByTestId('notes-pickers-search');
  vi.useFakeTimers();

  try {
    fireEvent.change(field, { target: { value: 'a' } });
    fireEvent.change(field, { target: { value: 'ab' } });
    expect(visit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenLastCalledWith('', expect.objectContaining({ data: expect.objectContaining({ nq: 'ab' }), replace: true, preserveState: true }));

    fireEvent.change(field, { target: { value: 'abc' } });
    fireEvent.click(screen.getByText('search-submit'));
    expect(visit).toHaveBeenCalledTimes(2);
    expect(visit).toHaveBeenLastCalledWith('', expect.objectContaining({ data: expect.objectContaining({ nq: 'abc' }) }));
    vi.advanceTimersByTime(1000);
    expect(visit).toHaveBeenCalledTimes(2);

    // A re-ask keeps the address, so a search still waiting survives it...
    fireEvent.change(field, { target: { value: 'abx' } });
    before({ preserveUrl: true });
    vi.advanceTimersByTime(300);
    expect(visit).toHaveBeenCalledTimes(3);
    expect(visit).toHaveBeenLastCalledWith('', expect.objectContaining({ data: expect.objectContaining({ nq: 'abx' }) }));

    // ...and a navigation elsewhere drops it.
    fireEvent.change(field, { target: { value: 'aby' } });
    before({ preserveUrl: false });
    vi.advanceTimersByTime(1000);
    expect(visit).toHaveBeenCalledTimes(3);

    // Leaving drops a search still waiting.
    fireEvent.change(field, { target: { value: 'abcd' } });
    unmount();
    vi.advanceTimersByTime(1000);
    expect(visit).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it('S: `/` focuses the search unless typing; a press outside the toolbar closes its panel', () => {
  const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
  const field = screen.getByTestId('notes-pickers-search');

  fireEvent.keyDown(document.body, { key: '/' });
  expect(document.activeElement).toBe(field);

  field.blur();
  fireEvent.keyDown(document.body, { key: '/', metaKey: true });
  expect(document.activeElement).not.toBe(field);

  const other = document.createElement('input');
  document.body.appendChild(other);
  other.focus();
  fireEvent.keyDown(other, { key: '/' });
  expect(document.activeElement).toBe(other);
  other.remove();

  fireEvent.click(screen.getByText('toggle-filter'));
  expect(screen.getByTestId('open-picker').textContent).toBe('filter');
  fireEvent.pointerDown(screen.getByTestId('open-picker'));
  expect(screen.getByTestId('open-picker').textContent).toBe('filter');
  fireEvent.pointerDown(document.body);
  expect(screen.getByTestId('open-picker').textContent).toBe('none');

  // Escape on <body> (WebKit leaves focus there after a press) shuts it too.
  fireEvent.click(screen.getByText('toggle-filter'));
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.getByTestId('open-picker').textContent).toBe('none');

  // Under a dialog `/` is the dialog's: no focus, and the key is not swallowed.
  const dialog = document.createElement('div');
  dialog.setAttribute('data-piju-overlay', '');
  document.body.appendChild(dialog);
  field.blur();
  expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(true);
  expect(document.activeElement).not.toBe(field);
  dialog.remove();

  unmount();
});

it('F: a folder moved under a shared one asks first, a private move and a new subfolder post at once', async () => {
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockResolvedValue({ kind: 'ok', body: { success: true } });
  vi.mocked(confirmThen).mockReset();
  const p = props();
  const list = p.list as Record<string, unknown>;
  const { unmount } = render(<Notes {...({ ...p, list: { ...list, folderTree: [{ id: 9 }, { id: 4 }] } } as unknown as React.ComponentProps<typeof Notes>)} />);

  expect(screen.getByTestId('tree').textContent).toBe('2:folder_move_to:Top level');

  fireEvent.click(screen.getByText('move-shared'));
  expect(postMock).not.toHaveBeenCalled();
  expect(confirmThen).toHaveBeenCalledWith(expect.objectContaining({ title: 'Moving it publishes it' }));
  vi.mocked(confirmThen).mock.calls[0][0].onConfirm?.();
  await settle();
  expect(postMock).toHaveBeenCalledWith('/notes/folders/9/update', { parent_id: 4 });

  fireEvent.click(screen.getByText('move-top'));
  await settle();
  expect(postMock).toHaveBeenLastCalledWith('/notes/folders/9/update', { parent_id: null });
  expect(confirmThen).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByText('new-sub'));
  await settle();
  expect(postMock).toHaveBeenLastCalledWith('/spaces/3-ops/notes/folders', { name: 'Receipts', parent_id: 9 });

  unmount();
});

it('F: a dropped heading stays under its own parent — the optimistic order re-walks the tree in the dropped sibling order', () => {
  const g = (folderId: number | null, parentId: number | null = null) => ({ key: folderId === null ? 'unfiled' : `folder-${folderId}`, folderId, parentId }) as never;
  const out = applyFolderDrop([g(null), g(1), g(2, 1), g(3)], { folderIds: [2, 3, 1] });

  expect(out.map((one: { folderId: number | null; depth?: number }) => [one.folderId, one.depth ?? null])).toEqual([[null, null], [3, 0], [1, 0], [2, 1]]);
});

it('F: the shelf select indents nested shelves, and a heading drop re-asks the server for the sibling order', async () => {
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockResolvedValue({ kind: 'ok', body: { success: true } });
  visit.mockClear();
  const p = props() as Record<string, any>;
  p.pane.editor.filing = { folders: [{ id: 1, name: 'A', depth: 0 }, { id: 2, name: 'A1', depth: 1 }], value: null, newLabel: '', selectLabel: 'Folder', unfiledLabel: 'Unfiled', sharedNote: 'Shared', sharedConfirm: '' };
  p.drag = { ...p.drag, on: true, folderReorderUrl: '/spaces/3-ops/notes/folders/reorder' };
  const { unmount } = render(<Notes {...(p as unknown as React.ComponentProps<typeof Notes>)} />);

  const select = document.querySelector<HTMLSelectElement>('select[data-note-folder]')!;
  expect([...select.options].map((option) => option.textContent)).toEqual(['Unfiled', 'A', '\u00a0\u00a0\u00a0A1']);

  await settle();
  const handlers = vi.mocked(armNoteDrag).mock.calls.at(-1)?.[1] as { onFolderDropped: (drop: { folderIds: number[] }) => void } | undefined;
  expect(handlers).toBeDefined();
  handlers!.onFolderDropped({ folderIds: [2, 1] });
  await settle();
  expect(postMock).toHaveBeenCalledWith('/spaces/3-ops/notes/folders/reorder', { folder_ids: [2, 1] });
  expect(visit).toHaveBeenCalled();

  unmount();
});

it('S: a re-ask waits for a search in flight and goes after it; one with a search still waiting is the search\'s', async () => {
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockResolvedValue({ kind: 'ok', body: { success: true } });
  visit.mockClear();
  const p = props() as Record<string, any>;
  p.drag = { ...p.drag, on: true, folderReorderUrl: '/spaces/3-ops/notes/folders/reorder' };
  const { unmount } = render(<Notes {...(p as unknown as React.ComponentProps<typeof Notes>)} />);
  await settle();
  const handlers = vi.mocked(armNoteDrag).mock.calls.at(-1)?.[1] as { onFolderDropped: (drop: { folderIds: number[] }) => void };
  const field = screen.getByTestId('notes-pickers-search');

  // In flight: the re-ask is owed, and paid once the search lands.
  fireEvent.change(field, { target: { value: 'q' } });
  fireEvent.click(screen.getByText('search-submit'));
  expect(visit).toHaveBeenCalledTimes(1);
  handlers.onFolderDropped({ folderIds: [2, 1] });
  await settle();
  expect(visit).toHaveBeenCalledTimes(1);
  act(() => visit.mock.calls[0][1].onFinish({ cancelled: false, interrupted: false }));
  expect(visit).toHaveBeenCalledTimes(2);
  expect(visit).toHaveBeenLastCalledWith(window.location.href, expect.objectContaining({ preserveUrl: true }));

  // Waiting: the search, when it goes, fetches the whole page — no re-ask.
  fireEvent.change(field, { target: { value: 'qq' } });
  handlers.onFolderDropped({ folderIds: [1, 2] });
  await settle();
  expect(visit).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText('search-submit'));
  expect(visit).toHaveBeenCalledTimes(3);
  expect(visit).toHaveBeenLastCalledWith('', expect.objectContaining({ data: expect.objectContaining({ nq: 'qq' }) }));

  // A search cut short owes nothing.
  handlers.onFolderDropped({ folderIds: [2, 1] });
  await settle();
  act(() => visit.mock.calls[2][1].onFinish({ cancelled: true, interrupted: false }));
  expect(visit).toHaveBeenCalledTimes(3);

  unmount();
});

/* --------------------------------------------- D5: presence and fresh text */

const THEIRS = {
  editors: [{ id: 2, name: 'Ana', client: 'web' }],
  updated_at: '2026-10-02T10:00:00+00:00',
  updated_by: 2,
  updated_by_name: 'Ana',
  title: 'Runbook v2',
  body: 'Their words.',
  prose: PROSE,
};

/** Mount, answer every presence ping with `answer`, and run one 10 s beat. */
async function presence(answer: Record<string, unknown>, before?: () => void): Promise<{ fill: ReturnType<typeof vi.fn>; pings: unknown[][] }> {
  const fill = vi.fn();
  (window as unknown as { TasksRichEditor?: unknown }).TasksRichEditor = { fill };
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockImplementation(async (url: string) =>
    (url.includes('/presence') ? { kind: 'ok', body: { success: true, ...answer } } : { kind: 'ok', body: { success: true } }) as never);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
  before?.();
  visit.mockClear();
  await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
  await settle();

  return { fill, pings: vi.mocked(postMock).mock.calls.filter((call) => String(call[0]).includes('/presence')) };
}

afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { TasksRichEditor?: unknown }).TasksRichEditor;
});

it('D5: a clean, unfocused box takes the other person\'s text in place and the chip names them', async () => {
  const { fill, pings } = await presence(THEIRS);

  expect(pings[0]).toEqual(['/notes/41/presence?prose=1', { editing: false, since: '2026-10-02T09:00:00+00:00' }]);
  expect(fill).toHaveBeenCalledWith('tasks-note-box', '<p>Their words.</p>\n', 'Their words.', true);
  expect(document.querySelector<HTMLInputElement>('[data-note-title]')!.value).toBe('Runbook v2');
  expect(visit).toHaveBeenCalledTimes(1);
  expect(visit.mock.calls[0][1].only).toEqual(['list', 'pane.note']);
  expect(screen.getByTestId('editors').textContent).not.toBe('');

  // Settled as the server's: the next save is based on THEIR words, never a fork of them.
  await typeAndLeave('Mine on top.');
  expect(sent[0]).toEqual({ url: '/notes/41/update', body: { body: 'Mine on top.', base: { body: 'Their words.' } } });

  // And adopted: the next ping asks from their `updated_at`.
  await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
  await settle();
  expect(vi.mocked(postMock).mock.calls.filter((call) => String(call[0]).includes('/presence')).at(-1)?.[1]).toMatchObject({ since: THEIRS.updated_at });
});

it('D5: a focused box keeps its text, says so neutrally, and asks from what it was told while held', async () => {
  const { fill, pings } = await presence(THEIRS, () => document.querySelector<HTMLInputElement>('[data-note-title]')!.focus());

  expect(pings.at(-1)?.[1]).toMatchObject({ editing: true });
  expect(fill).not.toHaveBeenCalled();
  expect(document.querySelector<HTMLInputElement>('[data-note-title]')!.value).toBe('Runbook');
  expect(visit).not.toHaveBeenCalled();
  expect(screen.getByTestId('state-line').textContent).toBe('note_changed_idle');

  // Still held: the next beat names what it was told, so the text is not sent again.
  await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
  await settle();
  expect(vi.mocked(postMock).mock.calls.at(-1)?.[1]).toMatchObject({ since: THEIRS.updated_at });

  // Left: the next beat asks from what it holds, and takes the text once.
  (document.activeElement as HTMLElement).blur();
  await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
  await settle();
  expect(vi.mocked(postMock).mock.calls.at(-1)?.[1]).toMatchObject({ editing: false, since: '2026-10-02T09:00:00+00:00' });
  expect(fill).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('state-line').textContent).toBe('');
});

it('D5: a box focused while the ping was in the air is not filled', async () => {
  let answer!: (value: unknown) => void;
  const fill = vi.fn();
  (window as unknown as { TasksRichEditor?: unknown }).TasksRichEditor = { fill };
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockImplementation(() => new Promise((resolve) => { answer = resolve; }) as never);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
  await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
  document.querySelector<HTMLInputElement>('[data-note-title]')!.focus();
  await act(async () => { answer({ kind: 'ok', body: { success: true, ...THEIRS } }); });
  await settle();

  expect(fill).not.toHaveBeenCalled();
  expect(screen.getByTestId('state-line').textContent).toBe('note_changed_idle');
});

it('D5: a dirty box keeps its text and shows the line, nameless when the saver is gone', async () => {
  const { fill } = await presence({ ...THEIRS, updated_by: null, updated_by_name: null }, () => {
    (document.getElementById('tasks-note-body') as HTMLTextAreaElement).value = 'Typed, not yet saved.';
  });

  expect(fill).not.toHaveBeenCalled();
  expect((document.getElementById('tasks-note-body') as HTMLTextAreaElement).value).toBe('Typed, not yet saved.');
  expect(visit).not.toHaveBeenCalled();
  expect(screen.getByTestId('state-line').textContent).toBe('note_changed_elsewhere_anon');
});

it('D5: text the box already holds (its own save) is adopted: nothing reloads', async () => {
  const own = { editors: [], updated_at: '2026-10-02T11:00:00+00:00', updated_by: 1, updated_by_name: 'Me', title: 'Runbook', body: SEED, prose: PROSE };
  const { fill } = await presence(own);

  expect(fill).not.toHaveBeenCalled();
  expect(visit).not.toHaveBeenCalled();
  expect(screen.getByTestId('state-line').textContent).toBe('');

  await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
  await settle();
  expect(vi.mocked(postMock).mock.calls.at(-1)?.[1]).toMatchObject({ since: own.updated_at });
});

it('D5: the same person saving on another device refreshes this clean box', async () => {
  const { fill } = await presence({ ...THEIRS, editors: [], updated_by: 1, updated_by_name: 'Me', body: 'Typed on my phone.' });

  expect(fill).toHaveBeenCalledWith('tasks-note-box', '<p>Typed on my phone.</p>\n', 'Typed on my phone.', true);
  expect(visit).toHaveBeenCalledTimes(1);
});


/** A props() whose note's workspace has AI on (D6), as `NotesScreen` sends it. */
function aiProps(ai: { notes: boolean; tasks: boolean; spaceId?: number } | undefined, over: Record<string, unknown> = {}): React.ComponentProps<typeof Notes> {
  const base = props() as { pane: { note: Record<string, unknown> } };
  base.pane.note = { ...base.pane.note, ai, body: 'Call **Ana** about the hall.', ...over };

  return base as unknown as React.ComponentProps<typeof Notes>;
}

it('AI: no menu unless the note\'s workspace has the notes switch on', () => {
  const { unmount } = render(<Notes {...aiProps(undefined)} />);
  expect(screen.queryByText('ai-summarise')).toBeNull();
  unmount();

  render(<Notes {...aiProps({ notes: false, tasks: true })} />);
  expect(screen.queryByText('ai-summarise')).toBeNull();
  expect(screen.queryByText('ai-make-tasks')).toBeNull();
});

it('AI: Summarise lands the live save, proposes, and Insert at top is an ordinary save with the answer\'s base', async () => {
  vi.mocked(postMock).mockReset();
  let savesAtAsk = -1;
  vi.mocked(postMock)
    .mockImplementationOnce(async () => { savesAtAsk = sent.length; return { kind: 'ok', body: { success: true, text: 'The gist.', base: 'Typed.' } }; })
    .mockResolvedValueOnce({ kind: 'ok', body: { success: true, note_id: 41 } });
  const { unmount } = render(<Notes {...aiProps({ notes: true, tasks: false })} />);

  const field = document.getElementById('tasks-note-body') as HTMLTextAreaElement;
  field.value = 'Typed.';
  field.dispatchEvent(new Event('input'));
  fireEvent.click(screen.getByText('ai-summarise'));
  await settle();

  expect(postMock).toHaveBeenCalledWith('/notes/41/ai/summary', {});
  expect(savesAtAsk).toBe(1);
  expect(screen.getByTestId('note-ai-text').textContent).toBe('The gist.');
  expect(postMock).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByText('note_ai_insert_top'));
  await settle();
  expect(postMock).toHaveBeenLastCalledWith('/notes/41/update', { body: 'The gist.\n\nTyped.', base: { body: 'Typed.' } });
  expect(visit).toHaveBeenCalledWith(window.location.href, { preserveScroll: true });
  expect(screen.queryByTestId('note-ai')).toBeNull();

  unmount();
});

it('AI: Rewrite sends the mode; a refusal is said and nothing can be replaced', async () => {
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockResolvedValueOnce({ kind: 'refused', error: 'changed_links', body: { success: false, error: 'changed_links', message: 'Rewriting would have changed a link.' } } as never);
  const { unmount } = render(<Notes {...aiProps({ notes: true, tasks: false })} />);

  fireEvent.click(screen.getByText('ai-shorten'));
  await settle();

  expect(postMock).toHaveBeenCalledWith('/notes/41/ai/rewrite', { mode: 'shorten' });
  expect(screen.getByTestId('note-ai-error').textContent).toBe('Rewriting would have changed a link.');
  expect(screen.queryByText('note_ai_replace')).toBeNull();

  unmount();
});

it('AI: a reader who may not write can summarise and copy, but not insert or rewrite', async () => {
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockResolvedValueOnce({ kind: 'ok', body: { success: true, text: 'The gist.', base: 'x' } });
  const { unmount } = render(<Notes {...aiProps({ notes: true, tasks: false }, { canWrite: false })} />);

  expect(screen.queryByText('ai-shorten')).toBeNull();
  fireEvent.click(screen.getByText('ai-summarise'));
  await settle();
  expect(screen.queryByText('note_ai_insert_top')).toBeNull();
  expect(screen.getByText('note_ai_copy')).toBeTruthy();

  unmount();
});

it('AI: Make tasks needs both switches and opens Plan with AI seeded with the note and its board', async () => {
  resetPlanWithAi();
  const { unmount } = render(<Notes {...aiProps({ notes: true, tasks: false, spaceId: 3 })} />);
  expect(screen.queryByText('ai-make-tasks')).toBeNull();
  unmount();

  render(<Notes {...aiProps({ notes: true, tasks: true, spaceId: 3 })} />);
  // Typed after the last visit: the stale `html` must not be what is sent.
  const field = document.getElementById('tasks-note-body') as HTMLTextAreaElement;
  field.value = 'Call **Ana** about the hall, and the caterer.';
  field.dispatchEvent(new Event('input'));
  fireEvent.click(screen.getByText('ai-make-tasks'));
  await settle();

  expect(readPlanWithAiOpen()).toEqual({ open: true, initialBoardId: 3, seed: { text: 'Call **Ana** about the hall, and the caterer.', spaceId: 3 } });
  expect(sent[0]).toEqual({ url: '/notes/41/update', body: { body: 'Call **Ana** about the hall, and the caterer.', base: { body: SEED } } });
  resetPlanWithAi();
});

it('B: bulk select — ⋯ › Select, two picks, Pin posts each once, Delete asks once, one re-ask each, Escape leaves', async () => {
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockResolvedValue({ kind: 'ok', body: { success: true } });
  vi.mocked(confirmThen).mockReset();
  const row = (id: number, offers: string | null = null) => ({ id, title: `n${id}`, pinned: false, folderId: null, offers, draggable: true, labels: [] });
  const group = { key: 'unfiled', folderId: null, folded: false, draggable: false, rows: [row(1), row(2), row(3, 'postit')] };
  const p = props();
  const { unmount } = render(<Notes {...({ ...p, list: { ...(p.list as object), groups: [group] } } as unknown as React.ComponentProps<typeof Notes>)} />);

  expect(screen.queryByText('pick-1:false')).toBeNull();
  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  fireEvent.click(screen.getByTestId('notes-select'));

  expect(screen.getByTestId('notes-bulk-bar')).toBeTruthy();
  // A read-only row offers no box.
  expect(screen.queryByText(/^pick-3/)).toBeNull();
  fireEvent.click(screen.getByText('pick-1:false'));
  fireEvent.click(screen.getByText('pick-2:false'));
  expect(screen.getByTestId('notes-bulk-bar-count').textContent).toContain('2');

  visit.mockClear();
  fireEvent.click(screen.getByTestId('notes-bulk-bar-pin'));
  await settle();
  expect(vi.mocked(postMock).mock.calls).toEqual([['/notes/1/pin', { pinned: '1' }], ['/notes/2/pin', { pinned: '1' }]]);
  expect(visit).toHaveBeenCalledTimes(1);
  expect(screen.getByText('pick-1:false')).toBeTruthy();

  fireEvent.click(screen.getByText('pick-1:false'));
  fireEvent.click(screen.getByText('pick-2:false'));
  vi.mocked(postMock).mockClear();
  visit.mockClear();
  vi.mocked(postMock).mockResolvedValueOnce({ kind: 'refused', error: null } as never);
  fireEvent.click(screen.getByTestId('notes-bulk-bar-delete'));
  expect(confirmThen).toHaveBeenCalledTimes(1);
  expect(confirmThen).toHaveBeenCalledWith(expect.objectContaining({ title: 'notes_bulk_delete_confirm', danger: true }));
  expect(postMock).not.toHaveBeenCalled();
  vi.mocked(confirmThen).mock.calls[0][0].onConfirm?.();
  await settle();
  expect(vi.mocked(postMock).mock.calls.map((call) => call[0])).toEqual(['/notes/1/delete', '/notes/2/delete']);
  expect(visit).toHaveBeenCalledTimes(1);
  expect(flash).toHaveBeenLastCalledWith('bulk_deleted_partial', 'warning');

  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByTestId('notes-bulk-bar')).toBeNull();
  expect(screen.queryByText(/^pick-/)).toBeNull();

  unmount();
});

/** The bulk-select tests' screen: one unfiled group of these rows, over `props()` with `extra` laid on top. */
function renderBulk(rows: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) {
  const p = props();
  const group = { key: 'unfiled', folderId: null, folded: false, draggable: false, rows };
  return render(<Notes {...({ ...p, list: { ...(p.list as object), groups: [group] }, ...extra } as unknown as React.ComponentProps<typeof Notes>)} />);
}
const bulkRow = (id: number, offers: string | null = null, folderId: number | null = null) => ({ id, title: `n${id}`, pinned: false, folderId, offers, draggable: true, labels: [] });
function enterSelect(): void {
  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  fireEvent.click(screen.getByTestId('notes-select'));
}

it('B: bulk Move — Unfiled posts folder_id null, a folder posts its id, and a public shelf the list does not draw asks first', async () => {
  vi.mocked(postMock).mockReset();
  vi.mocked(postMock).mockResolvedValue({ kind: 'ok', body: { success: true } });
  const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  const p = props();
  const { unmount } = renderBulk([bulkRow(1, null, 5), bulkRow(2, null, 5)], {
    globals: { spaceId: 3, labels: [], folders: [{ id: 5, name: 'Plans', shared: false }, { id: 6, name: 'Public', shared: true }], labelFilter: false },
    labels: { ...(p.labels as object), sharedConfirm: 'Publish?' },
  });
  enterSelect();
  const pickAndMove = async (value: string): Promise<void> => {
    fireEvent.click(screen.getByText('pick-1:false'));
    fireEvent.click(screen.getByText('pick-2:false'));
    fireEvent.click(screen.getByTestId('notes-bulk-bar-move-control'));
    fireEvent.click(screen.getByTestId(`notes-bulk-bar-move-option-${value}`));
    await settle();
  };

  await pickAndMove('none');
  expect(vi.mocked(postMock).mock.calls).toEqual([['/notes/1/update', { folder_id: null }], ['/notes/2/update', { folder_id: null }]]);

  // Folder 6 is public and no group on this page draws it: the question is asked, and a No writes nothing.
  vi.mocked(postMock).mockClear();
  await pickAndMove('6');
  expect(ask).toHaveBeenCalledWith('Publish?');
  expect(postMock).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('notes-bulk-bar-move-control'));
  fireEvent.click(screen.getByTestId('notes-bulk-bar-move-option-6'));
  await settle();
  expect(vi.mocked(postMock).mock.calls).toEqual([['/notes/1/update', { folder_id: 6 }], ['/notes/2/update', { folder_id: 6 }]]);
  ask.mockRestore();
  unmount();
});

it('B: bulk-deleting the open note lands its pending save first, then leaves ?note= behind', async () => {
  vi.mocked(postMock).mockReset();
  let savesAtDelete = -1;
  vi.mocked(postMock).mockImplementation(async () => { savesAtDelete = sent.length; return { kind: 'ok', body: { success: true } }; });
  vi.mocked(confirmThen).mockReset();
  const { unmount } = renderBulk([bulkRow(41)]);
  const field = document.getElementById('tasks-note-body') as HTMLTextAreaElement;
  field.value = 'Typed.';
  field.dispatchEvent(new Event('input'));
  enterSelect();
  fireEvent.click(screen.getByText('pick-41:false'));
  visit.mockClear();
  fireEvent.click(screen.getByTestId('notes-bulk-bar-delete'));
  vi.mocked(confirmThen).mock.calls[0][0].onConfirm?.();
  await settle();

  expect(sent.some((one) => one.url === '/notes/41/update')).toBe(true);
  expect(savesAtDelete).toBe(sent.length);
  expect(vi.mocked(postMock).mock.calls.map((call) => call[0])).toEqual(['/notes/41/delete']);
  // The flushed save re-asks on its own; the bulk's one visit is the last, and it drops `?note=`.
  expect(new URL(String(visit.mock.calls.at(-1)![0])).search).toBe('');
  expect(visit.mock.calls.at(-1)![1]).not.toHaveProperty('preserveUrl');
  unmount();
});

it('B: who may pick — a read-only reader is offered no Select; offers: null on a read-only board is no box; Move needs every pick on the write board', () => {
  const { unmount } = renderBulk([bulkRow(1)], { canWrite: false });
  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  expect(screen.queryByTestId('notes-select')).toBeNull();
  unmount();

  const second = renderBulk([bulkRow(1), bulkRow(2, 'pin delete'), bulkRow(3, 'pin delete move')], { canWrite: false });
  enterSelect();
  expect(screen.queryByText(/^pick-1/)).toBeNull();
  fireEvent.click(screen.getByText('pick-3:false'));
  expect(screen.getByTestId('notes-bulk-bar-move-control')).toBeTruthy();
  fireEvent.click(screen.getByText('pick-2:false'));
  expect(screen.queryByTestId('notes-bulk-bar-move-control')).toBeNull();
  second.unmount();
});

it('B: Escape does one thing — a menu shuts first, a field keeps the mode, then the mode ends and focus is back on ⋯', () => {
  const { unmount } = renderBulk([bulkRow(1)]);
  enterSelect();

  fireEvent.click(screen.getByTestId('notes-more-toggle'));
  expect(screen.getByTestId('notes-more-menu')).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByTestId('notes-more-menu')).toBeNull();
  expect(screen.getByTestId('notes-bulk-bar')).toBeTruthy();

  fireEvent.keyDown(document.getElementById('tasks-note-body')!, { key: 'Escape' });
  expect(screen.getByTestId('notes-bulk-bar')).toBeTruthy();

  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByTestId('notes-bulk-bar')).toBeNull();
  expect(document.activeElement).toBe(screen.getByTestId('notes-more-toggle'));
  unmount();
});

it('B: the row ⋯ stands down while selecting, and the row menu\'s Select enters the mode with that note picked', () => {
  const { unmount } = renderBulk([bulkRow(1), bulkRow(2)]);
  expect(screen.getByTestId('row-menu').textContent).toBe('on');
  act(() => window.TasksNotesPane?.select?.(2));
  expect(screen.getByText('pick-2:true')).toBeTruthy();
  expect(screen.getByText('pick-1:false')).toBeTruthy();
  expect(screen.getByTestId('row-menu').textContent).toBe('off');
  unmount();
});

describe('a shelf\'s "Show N more"', () => {
  const deeper = '/spaces/3-ops/notes?view=notes&nshow%5Bunfiled%5D=100';
  const shelf = (count: number) => ({
    key: 'unfiled',
    rows: Array.from({ length: count }, (_, i) => ({ id: i + 1 })),
    more: { label: 'Show 50 more', href: deeper },
  });
  const withShelf = (count: number) => {
    const p = props() as Record<string, any>;
    p.list = { ...p.list, groups: [shelf(count)] };
    p.drag = { ...p.drag, on: true, folderReorderUrl: '/spaces/3-ops/notes/folders/reorder' };
    return p as unknown as React.ComponentProps<typeof Notes>;
  };

  it('soft-visits its href, keeps the depth on a re-ask, and focuses the first new row', async () => {
    vi.mocked(postMock).mockReset();
    vi.mocked(postMock).mockResolvedValue({ kind: 'ok', body: { success: true } });
    visit.mockClear();
    const { rerender, unmount } = render(<Notes {...withShelf(2)} />);
    await settle();

    fireEvent.click(screen.getByText('Show 50 more'));
    expect(visit).toHaveBeenLastCalledWith(deeper, expect.objectContaining({ preserveState: true, preserveScroll: true }));

    // Inertia pushed the deeper URL; any later re-ask asks for the same depth.
    window.history.pushState(null, '', deeper);
    const handlers = vi.mocked(armNoteDrag).mock.calls.at(-1)?.[1] as { onFolderDropped: (drop: { folderIds: number[] }) => void };
    handlers.onFolderDropped({ folderIds: [2, 1] });
    await settle();
    expect(String(visit.mock.calls.at(-1)?.[0])).toContain('nshow%5Bunfiled%5D=100');

    rerender(<Notes {...withShelf(4)} />);
    await settle();
    expect(document.activeElement?.textContent).toBe('row-3');

    unmount();
  });

  it('drops the focus request once its visit finishes, so a later answer cannot take the focus', async () => {
    visit.mockClear();
    const { rerender, unmount } = render(<Notes {...withShelf(2)} />);
    await settle();

    fireEvent.click(screen.getByText('Show 50 more'));
    // The answer drew nothing new, then the visit finished.
    rerender(<Notes {...withShelf(2)} />);
    await settle();
    act(() => (visit.mock.calls.at(-1)?.[1] as { onFinish: (answer: { completed: boolean }) => void }).onFinish({ completed: true }));

    // A later answer (Back, a search) with a longer shelf leaves the focus alone.
    const before = document.activeElement;
    rerender(<Notes {...withShelf(4)} />);
    await settle();
    expect(document.activeElement).toBe(before);

    unmount();
  });
});

/* --------------------------------------------- P5: the box in a live room */

describe('P5: a live room (collaborative-editing plan §4.5, §5.5, §5.6)', () => {
  /** The pane with a box the editor would draw, so the pane can hear its `prose:*` events. */
  function mountWithBox(over?: (base: Record<string, unknown>) => void): { box: HTMLElement; unmount: () => void } {
    vi.mocked(mountNoteEditor).mockImplementationOnce((host: HTMLElement) => {
      host.innerHTML = '<div id="tasks-note-box" data-rich=""></div>';

      return () => {};
    });

    const base = props();

    over?.(base);

    const { unmount } = render(<Notes {...(base as unknown as React.ComponentProps<typeof Notes>)} />);

    return { box: document.getElementById('tasks-note-box')!, unmount };
  }

  const room = (box: HTMLElement, detail: Record<string, unknown>): void => {
    act(() => {
      if (detail.bound === true) {
        box.setAttribute('data-rich-room', '');
      } else {
        box.removeAttribute('data-rich-room');
      }

      box.dispatchEvent(new CustomEvent('prose:room', { detail }));
    });
  };

  it('the box of a stored note is offered its room; a composer\'s is not', () => {
    mountWithBox().unmount();
    expect((vi.mocked(mountNoteEditor).mock.calls.at(-1)![1] as { noteId?: number }).noteId).toBe(41);

    render(<Notes {...({ ...props(), pane: { ...(props().pane as object), live: null } } as unknown as React.ComponentProps<typeof Notes>)} />);
    expect((vi.mocked(mountNoteEditor).mock.calls.at(-1)![1] as { noteId?: number }).noteId).toBeUndefined();
  });

  it('bound, a save carries the title and no body; left with text the server never had, it is a fork on the stored word', async () => {
    const { box, unmount } = mountWithBox();
    const heading = document.querySelector<HTMLInputElement>('[data-note-title]')!;

    room(box, { bound: true });
    heading.value = 'Renamed';
    await typeAndLeave('Typed in the room.');
    expect(sent).toEqual([{ url: '/notes/41/update', body: { title: 'Renamed' } }]);

    // A store landed: the column says what the room typed.
    act(() => { box.dispatchEvent(new CustomEvent('prose:stored', { detail: { markdown: 'Stored by the room.', sha: 'x' } })); });

    // Node closed the room with text it never stored: kept as a copy, based on its last word.
    room(box, { bound: false, stored: 'Stored by the room.', keep: true });
    await settle();
    expect(sent[1]).toEqual({ url: '/notes/41/update', body: { body: 'Typed in the room.', base: { body: 'Stored by the room.' }, fork: true } });

    // The copy was kept: later saves are ordinary again.
    await typeAndLeave('Typed after.');
    expect(sent[2].body).not.toHaveProperty('fork');
    unmount();
  });

  it('left with nothing to keep, no body is sent, though the field is ahead of the last store (P5 review 2)', async () => {
    const { box, unmount } = mountWithBox();

    room(box, { bound: true });
    // Node stores on a debounce: the room's text is past what it last stored.
    (document.getElementById('tasks-note-body') as HTMLTextAreaElement).value = 'Stored by the room. And more.';
    room(box, { bound: false, stored: 'Stored by the room.', keep: false });
    await settle();
    expect(sent).toEqual([]);
    unmount();
    await settle();
    expect(sent).toEqual([]);
  });

  it('a copy kept at unload goes as the unload write: keepalive, the base dropped where it alone breaks the ceiling', async () => {
    const { box, unmount } = mountWithBox();
    const stored = 'S'.repeat(30_000);
    const typed = 'T'.repeat(35_000);

    room(box, { bound: true });
    (document.getElementById('tasks-note-body') as HTMLTextAreaElement).value = typed;
    room(box, { bound: false, stored, keep: true, unloading: true });
    await settle();
    expect(sent.map((one) => [one.body.fork, one.body.body === typed, 'base' in one.body])).toEqual([[true, true, false]]);
    expect(alive).toEqual([true]);
    unmount();
  });

  it('the editor leaving its room on unmount (switching notes) sends no body from the autosave\'s last flush', async () => {
    vi.mocked(mountNoteEditor).mockImplementationOnce((host: HTMLElement) => {
      host.innerHTML = '<div id="tasks-note-box" data-rich=""></div>';
      const box = host.firstElementChild as HTMLElement;

      // What the box does on its way out of a connected room: it says it left, keeping nothing.
      return () => {
        box.removeAttribute('data-rich-room');
        box.dispatchEvent(new CustomEvent('prose:room', { detail: { bound: false, stored: 'Stored by the room.', keep: false } }));
      };
    });

    const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);
    const box = document.getElementById('tasks-note-box')!;

    room(box, { bound: true });
    (document.getElementById('tasks-note-body') as HTMLTextAreaElement).value = 'Stored by the room. And more.';
    unmount();
    await settle();
    expect(sent.filter((one) => 'body' in (one.body as object))).toEqual([]);
  });

  it('bound, the presence ping still names the editors but fills nothing', async () => {
    const fill = vi.fn();
    (window as unknown as { TasksRichEditor?: unknown }).TasksRichEditor = { fill };
    vi.mocked(postMock).mockReset();
    vi.mocked(postMock).mockImplementation(async (url: string) =>
      (url.includes('/presence') ? { kind: 'ok', body: { success: true, ...THEIRS } } : { kind: 'ok', body: { success: true } }) as never);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    const { box, unmount } = mountWithBox();

    room(box, { bound: true });
    await act(async () => { vi.advanceTimersByTime(PRESENCE_EVERY); });
    await settle();

    expect(fill).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();
    expect(screen.getByTestId('editors').textContent).not.toBe('');
    expect(screen.getByTestId('state-line').textContent).toBe('');
    unmount();
  });

  it('AI in a room writes into the doc as one transaction: no save, no visit', async () => {
    vi.mocked(postMock).mockReset();
    vi.mocked(postMock).mockResolvedValueOnce({ kind: 'ok', body: { success: true, text: 'The gist.', base: 'Typed.' } });

    const { box, unmount } = mountWithBox((base) => {
      (base.pane as { note: Record<string, unknown> }).note.ai = { notes: true, tasks: false };
    });
    const writes: unknown[] = [];

    box.addEventListener('prose:write', (event) => writes.push((event as CustomEvent).detail));
    room(box, { bound: true });
    fireEvent.click(screen.getByText('ai-summarise'));
    await settle();
    fireEvent.click(screen.getByText('note_ai_insert_top'));
    await settle();

    expect(writes).toEqual([{ markdown: 'The gist.', at: 'top' }]);
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(visit).not.toHaveBeenCalled();
    unmount();
  });
});

describe('a day note (daily-note plan D1)', () => {
  const DAY = '2026-10-29';
  const TEMPLATE = '## Plan\n\n';
  const FACTS = { day: DAY, priority: null, due: [], done: [], habits: [], blocks: [], meetings: [] };

  /** `JournalFacts::header()` as the server sends it. */
  const header = (day = DAY) => ({
    day,
    longDate: 'Thursday 29 October',
    prev: '/notes/day/2026-10-28',
    next: '/notes/day/2026-10-30',
    labels: { prevDay: 'Previous day', nextDay: 'Next day', priority: 'Top priority', due: 'Due', done: 'Done', habits: 'Habits', dayPlan: 'Day', emptyPast: 'Nothing recorded', emptyFuture: 'Nothing planned', kept: 'Kept', missed: 'Missed', skipped: 'Skipped' },
    facts: { ...FACTS, day },
  });

  /** What `forSpace()` sends for `?new=1&nday=…` on the reader's own personal board: no board list, no filing row, the template as the seed. */
  function composer(over: Record<string, unknown> = {}): Record<string, unknown> {
    const base = props() as { pane: Record<string, unknown> };

    return {
      ...base,
      url: `/spaces/5-mine/notes?view=notes&new=1&nday=${DAY}`,
      compose: null,
      journal: header(),
      pane: {
        ...base.pane,
        kind: 'compose',
        note: null,
        live: null,
        compose: { locked: false, journal: { day: DAY } },
        titleDefault: DAY,
        editor: {
          ...(base.pane.editor as Record<string, unknown>),
          markdown: TEMPLATE,
          prose: null,
          filing: null,
          saveUrl: null,
          createUrl: '/spaces/5-mine/notes',
          noteUrlTemplate: '/spaces/5-mine/notes?view=notes&note=__NOTE__',
        },
      },
      ...over,
    };
  }

  const draw = (over: Record<string, unknown> = {}) => render(<Notes {...(composer(over) as unknown as React.ComponentProps<typeof Notes>)} />);

  beforeEach(() => {
    window.history.replaceState(null, '', `/spaces/5-mine/notes?view=notes&new=1&nday=${DAY}`);
    vi.mocked(mountNoteEditor).mockClear();
  });

  /** The page going away, as a reader leaving: the unload listener, then the screen's own cleanup. */
  async function leave(unmount: () => void): Promise<void> {
    await act(async () => {
      window.dispatchEvent(new Event('beforeunload'));
      unmount();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('opened and left alone writes nothing: the seeded body and the date title are the baseline', async () => {
    const { unmount } = draw();

    expect((document.querySelector('[data-note-title]') as HTMLInputElement).value).toBe(DAY);
    expect((document.getElementById('tasks-note-body') as HTMLTextAreaElement).value).toBe(TEMPLATE);

    await leave(unmount);

    expect(sent).toEqual([]);
  });

  it('pressing Previous day goes to its door and writes nothing', async () => {
    const { unmount } = draw();

    fireEvent.click(screen.getByTestId('journal-prev'));

    expect(screen.getByTestId('journal-prev').getAttribute('href')).toBe('/notes/day/2026-10-28');
    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit.mock.calls[0][0]).toBe('/notes/day/2026-10-28');
    expect(visit.mock.calls[0][1]).not.toHaveProperty('prefetch');

    await leave(unmount);

    expect(sent).toEqual([]);
  });

  it('one keystroke creates the note once, carrying the day and no shelf', async () => {
    const { unmount } = draw();

    answers.push({ status: 200, body: { success: true, note_id: 77, existing: false, title: DAY } });

    await typeAndLeave(`${TEMPLATE}Met the printer.`);

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('/spaces/5-mine/notes');
    // The title did not move, so it is not sent and the server names the note for its day. `base` is the body
    // the composer began with; a create does not read it.
    expect(sent[0].body).toEqual({ body: `${TEMPLATE}Met the printer.`, base: { body: TEMPLATE }, client_token: expect.any(String), journal_day: DAY });
    expect(sent[0].body).not.toHaveProperty('folder_id');
    expect(sent[0].body).not.toHaveProperty('folder_new');
    // The composer is that note's editor now: the address moved, and the next save updates it.
    expect(window.location.pathname + window.location.search).toBe('/spaces/5-mine/notes?view=notes&note=77');

    await typeAndLeave(`${TEMPLATE}Met the printer, twice.`);

    expect(sent[1].url).toBe('/notes/77/update');
    expect(sent[1].body).not.toHaveProperty('journal_day');

    unmount();
  });

  it('becomes the live note\'s editor when the day already had one (existing: true)', async () => {
    const { unmount } = draw();

    answers.push({ status: 200, body: { success: true, note_id: 12, existing: true, title: DAY } });

    await typeAndLeave(`${TEMPLATE}x`);

    expect(document.querySelector('[data-note-live]')?.getAttribute('data-note-live')).toBe('12');
    expect(window.location.pathname + window.location.search).toBe('/spaces/5-mine/notes?view=notes&note=12');

    unmount();
  });

  it('re-sends the typed text as a based update when the create answered the live note (existing: true)', async () => {
    const { unmount } = draw();

    // The create answers the live note and writes none of what was posted; the second answer is the update's.
    answers.push({ status: 200, body: { success: true, note_id: 12, existing: true, title: DAY } });
    answers.push({ status: 200, body: { success: true, note_id: 12, title: DAY } });

    await typeAndLeave(`${TEMPLATE}Met the printer.`);

    expect(sent).toHaveLength(2);
    expect(sent[0].url).toBe('/spaces/5-mine/notes');
    expect(sent[1]).toEqual({ url: '/notes/12/update', body: { body: `${TEMPLATE}Met the printer.`, base: { body: TEMPLATE } } });

    unmount();
  });

  it('a save still in the air when a day arrow is pressed does not take over the next day\'s composer', async () => {
    const { rerender, unmount } = draw();
    const release: Array<() => void> = [];

    // The first request (the create for the 29th) hangs until `release`; later ones answer at once.
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      alive.push(init.keepalive === true);

      const answer = (body: unknown) => ({ status: 200, ok: true, json: () => Promise.resolve(body) });

      return sent.length === 1
        ? new Promise((resolve) => release.push(() => resolve(answer({ success: true, note_id: 77, existing: false, title: DAY }))))
        : Promise.resolve(answer({ success: true, note_id: 78, existing: false, title: '2026-10-28' }));
    });

    await typeAndLeave(`${TEMPLATE}Met the printer.`);
    expect(sent).toHaveLength(1);

    // Previous day: a soft visit; the server answers with the 28th's composer.
    fireEvent.click(screen.getByTestId('journal-prev'));
    window.history.replaceState(null, '', '/spaces/5-mine/notes?view=notes&new=1&nday=2026-10-28');

    const before = composer();
    const other = composer({
      url: '/spaces/5-mine/notes?view=notes&new=1&nday=2026-10-28',
      journal: header('2026-10-28'),
      pane: {
        ...(before.pane as Record<string, unknown>),
        compose: { locked: false, journal: { day: '2026-10-28' } },
        titleDefault: '2026-10-28',
        editor: { ...((before.pane as { editor: Record<string, unknown> }).editor) },
      },
    });

    rerender(<Notes {...(other as unknown as React.ComponentProps<typeof Notes>)} />);

    // The first create answers late.
    await act(async () => {
      release.forEach((one) => one());
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(window.location.pathname + window.location.search).toBe('/spaces/5-mine/notes?view=notes&new=1&nday=2026-10-28');
    expect(document.querySelector('[data-note-live]')).toBeNull();
    // Only the arrow's own visit: no re-ask of a page about note 77.
    expect(visit).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(1);

    // A later keystroke in the new composer creates the new day's note, not an update of the old one.
    await typeAndLeave(`${TEMPLATE}Another day.`);

    expect(sent).toHaveLength(2);
    expect(sent[1].url).toBe('/spaces/5-mine/notes');
    expect(sent[1].body).toMatchObject({ journal_day: '2026-10-28' });

    unmount();
  });

  it('draws no board picker and no filing row, where an ordinary composer draws both', () => {
    const { unmount } = draw();

    expect(screen.queryByTestId('stub-board-picker')).toBeNull();
    expect(screen.queryByTestId('stub-filing')).toBeNull();
    expect(document.querySelector('[data-note-folder]')).toBeNull();
    expect(document.querySelector('[data-note-folder-new]')).toBeNull();
    unmount();

    // The control: the same stub, given what an ordinary composer under a span is given.
    const ordinary = composer({ compose: { boards: [{ id: 3, name: 'Ops', url: '/spaces/3-ops/notes', workspace: null, tenantId: null, personal: false }], folders: [] } });

    (ordinary.pane as { compose: unknown; titleDefault: string; editor: { filing: unknown } }).compose = { locked: false };
    (ordinary.pane as { titleDefault: string }).titleDefault = '';
    (ordinary.pane as { editor: { filing: unknown } }).editor.filing = { folders: [], value: null };
    ordinary.journal = null;
    render(<Notes {...(ordinary as unknown as React.ComponentProps<typeof Notes>)} />);

    expect(screen.getByTestId('stub-board-picker')).toBeTruthy();
    expect(screen.getByTestId('stub-filing')).toBeTruthy();
  });

  it('hands the editor the template as a document too, so the box shows it and the first keystroke keeps it', () => {
    const { unmount } = draw();

    const island = vi.mocked(mountNoteEditor).mock.calls[0][1];

    expect(island.markdown).toBe(TEMPLATE);
    expect(island.seededHtml).toContain('<h2');
    expect(island.seededHtml).toContain('Plan');
    unmount();
  });

  it('draws a mention in the template as the product\'s word for an unnamed person, not a bare @', () => {
    const base = composer();

    (base.pane as { editor: { markdown: string } }).editor.markdown = '## Plan\n\nWith <@12>\n';
    render(<Notes {...(base as unknown as React.ComponentProps<typeof Notes>)} />);

    const island = vi.mocked(mountNoteEditor).mock.calls[0][1];

    expect(island.seededHtml).toContain('data-mention-id="12"');
    expect(island.seededHtml).toContain('>@mention_unknown</span>');
  });

  it('puts the caret in the body, not the title, once the editor has drawn', async () => {
    vi.mocked(mountNoteEditor).mockImplementationOnce((host: HTMLElement) => {
      host.innerHTML = '<div id="tasks-note-box" data-rich=""><div id="stub-editable" contenteditable="true" tabindex="0"></div></div>';

      return () => {};
    });
    const { unmount } = draw();

    expect(document.activeElement).toBe(document.getElementById('stub-editable'));
    unmount();
  });

  it('waits for an editor that draws late, and leaves an ordinary composer\'s caret alone', async () => {
    vi.mocked(mountNoteEditor).mockImplementationOnce((host: HTMLElement) => {
      host.innerHTML = '<div id="tasks-note-box" data-rich=""></div>';

      return () => {};
    });
    const { unmount } = draw();
    const late = document.createElement('div');

    late.setAttribute('contenteditable', 'true');
    late.tabIndex = 0;

    await act(async () => {
      document.getElementById('tasks-note-box')!.appendChild(late);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(document.activeElement).toBe(late);
    unmount();

    vi.mocked(mountNoteEditor).mockImplementationOnce((host: HTMLElement) => {
      host.innerHTML = '<div id="tasks-note-box" data-rich=""><div id="stub-editable" contenteditable="true" tabindex="0"></div></div>';

      return () => {};
    });
    const plain = composer({ journal: null });

    (plain.pane as { titleDefault: string }).titleDefault = '';
    render(<Notes {...(plain as unknown as React.ComponentProps<typeof Notes>)} />);

    expect(document.activeElement).not.toBe(document.getElementById('stub-editable'));
  });

  describe('the header over an open note', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('is handed to the pane with the arrows as links, and knows a past day from a future one by this device\'s today', () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 29, 12) });

      const open = (day: string) => {
        const base = props() as Record<string, unknown>;

        return render(<Notes {...({ ...base, journal: header(day) } as unknown as React.ComponentProps<typeof Notes>)} />);
      };

      let view = open('2026-10-28');

      expect(screen.getByTestId('journal-date').textContent).toBe('Thursday 29 October');
      expect(screen.getByTestId('journal-prev').getAttribute('href')).toBe('/notes/day/2026-10-28');
      expect(screen.getByTestId('journal-prev').textContent).toBe('Previous day');
      expect(screen.getByTestId('journal-next').getAttribute('href')).toBe('/notes/day/2026-10-30');
      expect(screen.getByTestId('journal').getAttribute('data-past')).toBe('true');
      view.unmount();

      view = open('2026-10-29');
      expect(screen.getByTestId('journal').getAttribute('data-past')).toBe('false');
      view.unmount();

      view = open('2026-10-30');
      expect(screen.getByTestId('journal').getAttribute('data-past')).toBe('false');
      view.unmount();
    });

    it('hands the pane the reader\'s resolved clock from the shared `reader` prop, 24h when the page has none', () => {
      const open = (reader?: unknown) => render(<Notes {...({ ...(props() as Record<string, unknown>), journal: header('2026-10-29'), reader } as unknown as React.ComponentProps<typeof Notes>)} />);

      let view = open({ region: { clock: '12h' } });
      expect(screen.getByTestId('journal').getAttribute('data-clock')).toBe('12h');
      view.unmount();

      view = open();
      expect(screen.getByTestId('journal').getAttribute('data-clock')).toBe('24h');
      view.unmount();
    });

    it('measures a day against the account\'s `today` when the server sends one, the device\'s only when it does not', () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 29, 12) });

      const open = (day: string, today?: string) => {
        const base = props() as Record<string, unknown>;

        return render(<Notes {...({ ...base, journal: { ...header(day), ...(today === undefined ? {} : { today }) } } as unknown as React.ComponentProps<typeof Notes>)} />);
      };

      // The device says the 29th is today; the account is already on the 30th.
      let view = open('2026-10-29', '2026-10-30');
      expect(screen.getByTestId('journal').getAttribute('data-past')).toBe('true');
      view.unmount();

      // And the other way: the device says the 28th is gone, the account is still on it.
      view = open('2026-10-28', '2026-10-28');
      expect(screen.getByTestId('journal').getAttribute('data-past')).toBe('false');
      view.unmount();

      // No `today` (an older server): the device's.
      view = open('2026-10-28');
      expect(screen.getByTestId('journal').getAttribute('data-past')).toBe('true');
      view.unmount();
    });

    it('hands the pane the habit state words, and empty ones for a server that sends none', () => {
      const base = props() as Record<string, unknown>;
      const old = header();

      delete (old.labels as Record<string, unknown>).kept;
      delete (old.labels as Record<string, unknown>).missed;
      delete (old.labels as Record<string, unknown>).skipped;

      let view = render(<Notes {...({ ...base, journal: header() } as unknown as React.ComponentProps<typeof Notes>)} />);
      expect(screen.getByTestId('journal-states').textContent).toBe('Kept|Missed|Skipped');
      view.unmount();

      view = render(<Notes {...({ ...base, journal: old } as unknown as React.ComponentProps<typeof Notes>)} />);
      expect(screen.getByTestId('journal-states').textContent).toBe('||');
      view.unmount();
    });

    it('is not drawn for an ordinary note', () => {
      const { unmount } = render(<Notes {...(props() as unknown as React.ComponentProps<typeof Notes>)} />);

      expect(screen.queryByTestId('journal')).toBeNull();
      unmount();
    });
  });
});
