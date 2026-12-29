import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { entries } from '@piju/core/store/queue';
import { GALA, ME, MARTA } from '@piju/core/view/__tests__/world';
import { createTask } from '@piju/core/actions/write';
import { uploadAttachment, type Pickable } from '@piju/core/wire/attachments';
import type { AttachmentRow } from '@piju/core/wire/types';
import { flash } from '../../chrome/FlashHost';
import { DesktopWork } from '../../screens/DesktopWork';
import { readLocal } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { DesktopTaskPanel } from '../DesktopTaskPanel';
import { DEFAULT_REGION, publishRegion } from '../../region';
import { hide as hideLightbox } from '../../../../../resources/js/web/filePreview';
import { openHomeTask, openSpaceTask, drawerDb as localDb, MY_BOARD, ownEverything, TODAY } from './fixture';
import { PROSE, richBox, richValue, typeRich } from '../../rich/__tests__/richTest';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));
beforeEach(() => vi.mocked(flash).mockClear());

const RETAINED = { retainCompletedSince: '2026-01-01', calendarFrom: '2026-01-01', calendarTo: '2027-01-01' };
type Db = Awaited<ReturnType<typeof localDb>>;

async function editableDb() {
  const db = await localDb();
  await ownEverything(db);
  return db;
}

async function open(db: Db, title: string, openTask = openHomeTask) {
  const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
  await openTask(title);
  await screen.findByTestId('task-detail');
  return view;
}

/** `open()`, with a native `attachments.upload` this device can drop files onto. */
async function openWithUpload(db: Db, title: string, upload: (tenantId: number, taskId: number, file: Pickable) => Promise<AttachmentRow> = vi.fn().mockResolvedValue({ id: 999, original_name: 'x' })) {
  const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0}
    attachments={{ upload, open: vi.fn() }} />);
  await openHomeTask(title);
  await screen.findByTestId('task-detail');
  return { view, upload };
}

/** The queue's newest command, args parsed. */
const last = async (db: Db) => (await entries(db, 1)).at(-1);

describe('the web drawer on the desktop', () => {
  // Decision A: unknown rights read as editable, My Tasks' `mayEdit` — the server's refusal is the backstop.
  it('offers the edits when the server never said whether the reader may edit', async () => {
    const db = await localDb();
    await open(db, 'Book the hall for the rehearsal');
    expect(((await screen.findByRole('textbox', { name: 'Title' })) as HTMLTextAreaElement).value).toBe('Book the hall for the rehearsal');
    expect(await screen.findByText('Ask for the side room too.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open task: Confirm the piano is tuned' })).toBeTruthy();
    // Scoped: Home's own files card, still beside the panel, names them too.
    expect(within(screen.getByTestId('task-detail')).getByText('Floor plan.pdf')).toBeTruthy();
    expect(within(screen.getByTestId('task-detail')).getByText('hall.jpg')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Add a sub-task…' })).toBeTruthy();
  });

  it('draws the web drawer read-only when a role says the reader may only read', async () => {
    const db = await localDb();
    await db.run("insert into space_roles (tenant_id, space_id, role) select tenant_id, id, 'viewer' from spaces");
    await db.run('update tasks set assigned_to = null where tenant_id = 1 and id = 3');
    await open(db, 'Book the hall for the rehearsal', openSpaceTask);
    expect(await screen.findByRole('heading', { name: 'Book the hall for the rehearsal' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Add a sub-task…' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark complete' })).toBeNull();
  });

  it('draws the sections in the web drawer\'s own order', async () => {
    const db = await editableDb();
    await open(db, 'Book the hall for the rehearsal');
    await richBox('Description');
    const order = ['task-detail-title', 'task-detail-assignee-row', 'task-detail-boards-row', 'task-detail-schedule-trigger', 'task-detail-priority',
      'task-detail-labels', 'task-detail-custom-fields', 'task-detail-dependencies', 'task-detail-subtasks', 'task-detail-attachments', 'task-detail-history']
      .map(id => document.querySelector(`[data-testid^="${id}"]`));
    expect(order.every(node => node !== null)).toBe(true);
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('shows synced attachment metadata without browser download controls', async () => {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task') throw new Error('wrong projection');
    render(<DesktopTaskPanel data={task.data} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()} onOpenTask={() => {}} />);
    expect(screen.getByText('Floor plan.pdf')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Floor plan/ })).toBeNull();
    expect(screen.queryByTestId('task-detail-attachments-list-900-delete')).toBeNull();
  });

  it('shows an unsent comment without a syncing label', async () => {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    task.data.comments = [{ id: -1, who: null, initials: null, body: 'Offline reply', edited: true, pending: true, when: { day: TODAY, time: '09:37' } }];
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={null} labels={workLabels()} onOpenTask={() => {}} />);
    expect(screen.getByText('Offline reply')).toBeTruthy();
    expect(screen.queryByText('Sending…')).toBeNull();
  });
});

it("the full task page's own `when` chip is on the reader's clock", async () => {
  const db = await localDb();
  const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED, null, { clock: '12h' });
  if (task.kind !== 'task' || !task.data) throw new Error('missing task');
  expect(task.data.when).toContain('9:00 AM');
  const default24h = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
  if (default24h.kind !== 'task' || !default24h.data) throw new Error('missing task');
  expect(default24h.data.when).toContain('09:00');
});

it("a comment's time is on the reader's clock", async () => {
  const db = await localDb();
  const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
  if (task.kind !== 'task' || !task.data) throw new Error('missing task');
  task.data.comments = [{ id: 5, who: 'Marta', initials: 'M', body: 'Doors at nine.', edited: false, pending: false, when: { day: TODAY, time: '21:37' } }];
  publishRegion({ weekStart: 'monday', timeFormat: '12h' });
  try {
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={null} labels={workLabels()} onOpenTask={() => {}} />);
    expect(screen.getByText(/9:37 PM/)).toBeTruthy();
    expect(screen.queryByText(/21:37/)).toBeNull();
    // The day is a word, not the raw ISO date.
    expect(screen.getByText(/Today · 9:37 PM/)).toBeTruthy();
  } finally {
    publishRegion(DEFAULT_REGION);
  }
});

describe('comments', () => {
  /**
   * ⚠️ `DesktopWork` BUMPS `revision` ON EVERY COORDINATOR STATE CHANGE —
   * offline, a 1/2/4/8/16/30 s retry ladder — and an unsent reply held only in
   * the composer's own state went with the re-read.
   */
  it('keeps an unsent comment across a background sync tick', async () => {
    const db = await localDb();
    const view = await open(db, 'Book the hall for the rehearsal');
    typeRich(await richBox('Comments'), 'Half written reply');

    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    expect(richValue(await richBox('Comments'))).toBe('Half written reply');
    expect(await db.all('select id from comments where tenant_id = 1 and task_id = 3')).toEqual([]);
  });

  it('admits a comment from the composer without a syncing label', async () => {
    const db = await localDb();
    await open(db, 'Book the hall for the rehearsal');
    typeRich(await richBox('Comments'), 'Doors at seven.');
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('Doors at seven.', { selector: PROSE })).toBeTruthy();
    expect(screen.queryByText('Sending…')).toBeNull();
    expect(await db.get('select body from comments where tenant_id = 1 and task_id = 3 order by id desc')).toMatchObject({ body: 'Doors at seven.' });
    expect((await entries(db, 1)).map(entry => entry.type)).toEqual(['comment.create']);
  });

  it('posts a personal note when the switch is on, draws its badge, and the switch resets', async () => {
    const db = await localDb();
    await open(db, 'Book the hall for the rehearsal');
    const personal = () => screen.getByRole('switch', { name: /Personal note/ }) as HTMLInputElement;
    const tinted = async () => (await richBox('Comments')).closest('[data-personal="true"]') !== null;
    expect(await tinted()).toBe(false);
    fireEvent.click(personal());
    expect(personal().checked).toBe(true);
    expect(await tinted()).toBe(true);
    typeRich(await richBox('Comments'), 'Ask about the side room.');
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('Ask about the side room.', { selector: PROSE })).toBeTruthy();
    expect((await last(db))?.args).toMatchObject({ body: 'Ask about the side room.', personal: true });
    expect(await db.get('select personal from comments where tenant_id = 1 and task_id = 3 order by id desc')).toMatchObject({ personal: 1 });
    expect(screen.getAllByTestId(/-personal$/).length).toBeGreaterThan(0);
    expect(personal().checked).toBe(false);
    // The next comment is an ordinary one again: no `personal` key on the wire.
    typeRich(await richBox('Comments'), 'Doors at seven.');
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await screen.findByText('Doors at seven.', { selector: PROSE });
    expect((await last(db))?.args).not.toHaveProperty('personal');
  });

  it('keeps the personal switch with the unsent words when the task is left and reopened', async () => {
    const db = await localDb();
    await open(db, 'Book the hall for the rehearsal');
    fireEvent.click(await screen.findByRole('switch', { name: /Personal note/ }));
    typeRich(await richBox('Comments'), 'Keep this to myself');

    // Leave the task for another screen, and come back to it.
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(screen.queryByTestId('task-detail')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    await openHomeTask('Book the hall for the rehearsal');
    await screen.findByTestId('task-detail');

    expect(richValue(await richBox('Comments'))).toBe('Keep this to myself');
    expect((screen.getByRole('switch', { name: /Personal note/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await screen.findByText('Keep this to myself', { selector: PROSE });
    expect((await last(db))?.args).toMatchObject({ body: 'Keep this to myself', personal: true });
  });

  it('switches the comment box\'s file routes off while the switch is on, and back after', async () => {
    const db = await editableDb();
    await openWithUpload(db, 'Book the hall for the rehearsal');
    const box = (await richBox('Comments')).closest('[data-rich-uploads]') ?? document.querySelector('[id$="-comment-box"]');
    expect(box?.hasAttribute('data-rich-uploads')).toBe(true);
    fireEvent.click(await screen.findByRole('switch', { name: /Personal note/ }));
    expect(box?.hasAttribute('data-rich-uploads')).toBe(false);
    fireEvent.click(await screen.findByRole('switch', { name: /Personal note/ }));
    expect(box?.hasAttribute('data-rich-uploads')).toBe(true);
  });

  async function posted(db: Db) {
    const view = await open(db, 'Book the hall for the rehearsal');
    typeRich(await richBox('Comments'), 'Doors at seven.');
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await screen.findByText('Doors at seven.', { selector: PROSE });
    return view;
  }

  it('edits a comment through the row editor, seeded from its own body', async () => {
    const db = await localDb();
    await posted(db);

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const box = await richBox('Edit comment');
    expect(richValue(box)).toBe('Doors at seven.');
    typeRich(box, 'Doors at half seven.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Doors at half seven.', { selector: PROSE })).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText('Edit comment')).toBeNull());
    await waitFor(async () => {
      expect(await db.get('select body from comments where tenant_id = 1 and task_id = 3 order by id desc'))
        .toMatchObject({ body: 'Doors at half seven.' });
    });
  });

  it('keeps an in-progress comment edit across a background sync tick', async () => {
    const db = await localDb();
    const view = await posted(db);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    typeRich(await richBox('Edit comment'), 'Doors at half seven, and');

    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    expect(richValue(await richBox('Edit comment'))).toBe('Doors at half seven, and');
    expect(await db.get('select body from comments where tenant_id = 1 and task_id = 3 order by id desc'))
      .toMatchObject({ body: 'Doors at seven.' });
  });

  it('deletes a comment behind the shared confirmation', async () => {
    const db = await localDb();
    await posted(db);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this comment?')).toBeTruthy();
    fireEvent.click(within(await screen.findByTestId('desktop-delete-host')).getByRole('button', { name: 'Delete' }));

    await waitFor(async () => {
      expect(await db.all('select id from comments where tenant_id = 1 and task_id = 3')).toEqual([]);
    });
    await waitFor(() => expect(screen.queryByText('Doors at seven.', { selector: PROSE })).toBeNull());
  });

  /**
   * ⚠️ EDIT IS AUTHORSHIP, AND DELETE DELIBERATELY IS NOT: the server admits
   * the author OR a board owner to delete, and the owner half is on neither
   * the wire nor this store, so the server's refusal is the answer there.
   */
  it('offers Edit only on the reader’s own comment, and Delete on both', async () => {
    const db = await localDb();
    await db.run(
      `insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at)
       values (1, 900, 3, ?, 'Hers, not mine.', '2026-09-05T08:00:00+00:00', null)`,
      [MARTA]
    );
    await posted(db);
    expect(screen.getByText('Hers, not mine.')).toBeTruthy();

    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(richValue(await richBox('Edit comment'))).toBe('Doors at seven.');
  });

  it('reacts to a comment as one queued comment.react with the wanted state', async () => {
    const db = await localDb();
    await db.run(
      `insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at, reactions)
       values (1, 900, 3, ?, 'Hers, not mine.', '2026-09-05T08:00:00+00:00', null, '[]')`,
      [MARTA]
    );
    await open(db, 'Book the hall for the rehearsal');
    fireEvent.click(await screen.findByTestId('task-detail-history-section-comment-thread-900-quick-👍'));
    await waitFor(async () => expect(await last(db)).toMatchObject({ type: 'comment.react', args: { comment_id: 900, emoji: '👍', on: true } }));
    expect(await entries(db, 1)).toHaveLength(1);
  });
});

describe('files', () => {
  /**
   * The world's two attachments carry no `viewer_can_delete`, which stays a
   * hidden control; this one says yes. `attachment.delete` is queued, never
   * applied to the row — only the synced view hides it.
   */
  it('deletes an attachment behind the shared confirmation without touching the row', async () => {
    const db = await localDb();
    await db.run('update attachments set viewer_can_delete = 1 where tenant_id = 1 and id = 900');
    await open(db, 'Book the hall for the rehearsal');

    fireEvent.click(await screen.findByTestId('task-detail-attachments-list-900-delete'));
    // The web's own words: "Delete" over "Delete this file?".
    expect(await screen.findByText('Delete this file?')).toBeTruthy();
    fireEvent.click(within(await screen.findByTestId('desktop-delete-host')).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(within(screen.getByTestId('task-detail')).queryByText('Floor plan.pdf')).toBeNull();
      expect(within(screen.getByTestId('task-detail')).getByText('hall.jpg')).toBeTruthy();
    });
    expect(await db.all('select type, args from queue where tenant_id = 1')).toEqual([
      { type: 'attachment.delete', args: JSON.stringify({ attachment_id: 900 }) },
    ]);
    expect(await db.get('select id from attachments where tenant_id = 1 and id = 900')).not.toBeNull();
  });

  it('attaches a picked file through the desktop’s own port', async () => {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    const onAttachFile = vi.fn().mockResolvedValue(true);
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} onCommand={() => Promise.resolve(true)} onDraftChange={() => {}} onAttachFile={onAttachFile} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add files' }));

    await waitFor(() => expect(onAttachFile).toHaveBeenCalledWith(task.data!.card.id));
  });

  it('opens an attachment through the desktop’s own port, not a browser link', async () => {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    const onOpenAttachment = vi.fn().mockResolvedValue(undefined);
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} onOpenAttachment={onOpenAttachment} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Preview: Floor plan.pdf' }));

    await waitFor(() => expect(onOpenAttachment).toHaveBeenCalledWith(
      1, { id: 900, name: 'Floor plan.pdf' }, expect.objectContaining({ failed: expect.any(String) })
    ));
  });

  it('previews a PDF attachment in the same in-page lightbox Home\'s file card uses, not the native open', async () => {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    const onOpenAttachment = vi.fn().mockResolvedValue(undefined);
    const onPreviewAttachment = vi.fn().mockResolvedValue(new Blob(['%PDF-fake'], { type: 'application/pdf' }));
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} onOpenAttachment={onOpenAttachment} onPreviewAttachment={onPreviewAttachment} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Preview: Floor plan.pdf' }));

    await waitFor(() => expect(onPreviewAttachment).toHaveBeenCalledWith(
      1, { id: 900, name: 'Floor plan.pdf' }, expect.objectContaining({ failed: expect.any(String) })
    ));
    const box = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.tasks-lightbox');
      expect(found).not.toBeNull();
      expect(found!.hidden).toBe(false);
      return found!;
    });
    expect(box.querySelector('.tasks-lightbox-pdf')).toBeTruthy();
    expect(onOpenAttachment).not.toHaveBeenCalled();
  });

  it('keeps the fallback for a kind the lightbox does not preview — a Word file still opens natively even with onPreviewAttachment wired', async () => {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    // hall.jpg (901) is the only other fixture attachment and IS previewable;
    // swap the name so this exercises the non-previewable branch instead.
    const attachments = (task.attachments ?? []).map(file =>
      file.id === 901 ? { ...file, name: 'notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' } : file);
    const onOpenAttachment = vi.fn().mockResolvedValue(undefined);
    const onPreviewAttachment = vi.fn().mockResolvedValue(new Blob(['x']));
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={attachments} labels={workLabels()}
      onOpenTask={() => {}} onOpenAttachment={onOpenAttachment} onPreviewAttachment={onPreviewAttachment} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Preview: notes.docx' }));

    await waitFor(() => expect(onOpenAttachment).toHaveBeenCalledWith(
      1, { id: 901, name: 'notes.docx' }, expect.objectContaining({ failed: expect.any(String) })
    ));
    expect(onPreviewAttachment).not.toHaveBeenCalled();
  });

  // `AttachmentList`'s own default `previewUri` is the web's session-cookie
  // route; this webview has no cookie, so an image tile's bytes come through
  // `onLoadAttachmentThumbnail` (`loadAttachmentThumbnail` in
  // `DesktopWork.tsx`) instead — the drawer's own image, `hall.jpg` (901).
  it('loads an image attachment\'s thumbnail through the bearer seam and draws it as a blob: src', async () => {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:desktop-thumb-901');
    const onLoadAttachmentThumbnail = vi.fn().mockResolvedValue(new Blob(['fake-bytes'], { type: 'image/jpeg' }));
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} onLoadAttachmentThumbnail={onLoadAttachmentThumbnail} />);

    await waitFor(() => expect(onLoadAttachmentThumbnail).toHaveBeenCalledWith(1, { id: 901, name: 'hall.jpg' }));
    await waitFor(() => expect(
      screen.getByTestId('task-detail-attachments-list-901-tile').querySelector('img')?.getAttribute('src'),
    ).toBe('blob:desktop-thumb-901'));
    // The pdf, 900, is not an image — never fetched for a thumbnail.
    expect(onLoadAttachmentThumbnail).not.toHaveBeenCalledWith(1, expect.objectContaining({ id: 900 }), expect.anything());
    created.mockRestore();
  });

  it('never fetches a thumbnail without onLoadAttachmentThumbnail wired', async () => {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} />);

    await screen.findByText('hall.jpg');
    expect(screen.getByTestId('task-detail-attachments-list-901-tile').querySelector('img')).toBeNull();
  });
});

describe('files — review fixes (H1, L3, M2, L2)', () => {
  beforeEach(() => hideLightbox()); // One lightbox per document — an earlier test's may still be up.
  async function drawer() {
    const db = await localDb();
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    return task as typeof task & { data: NonNullable<typeof task.data> };
  }

  it('never caches or draws a .pdf whose bytes are a page; it opens natively instead (H1)', async () => {
    const task = await drawer();
    const onOpenAttachment = vi.fn().mockResolvedValue(undefined);
    const onPreviewAttachment = vi.fn().mockResolvedValue(new Blob(['<html><script>alert(1)</script>'], { type: 'application/pdf' }));
    const onCachePreviewAsset = vi.fn().mockResolvedValue('asset://localhost/x.pdf');
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={task.attachments} labels={workLabels()} onOpenTask={() => {}}
      onOpenAttachment={onOpenAttachment} onPreviewAttachment={onPreviewAttachment} onCachePreviewAsset={onCachePreviewAsset} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Preview: Floor plan.pdf' }));
    await waitFor(() => expect(onOpenAttachment).toHaveBeenCalledWith(1, { id: 900, name: 'Floor plan.pdf' }, expect.anything()));
    expect(onCachePreviewAsset).not.toHaveBeenCalled();
    expect(document.querySelector('.tasks-lightbox:not([hidden])')).toBeNull();
  });

  it('caches a real %PDF- file and draws it (H1)', async () => {
    const task = await drawer();
    const onPreviewAttachment = vi.fn().mockResolvedValue(new Blob(['%PDF-1.7'], { type: 'application/pdf' }));
    const onCachePreviewAsset = vi.fn().mockResolvedValue('asset://localhost/x.pdf');
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={task.attachments} labels={workLabels()} onOpenTask={() => {}}
      onOpenAttachment={vi.fn()} onPreviewAttachment={onPreviewAttachment} onCachePreviewAsset={onCachePreviewAsset} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Preview: Floor plan.pdf' }));
    await waitFor(() => expect(document.querySelector<HTMLIFrameElement>('.tasks-lightbox .tasks-lightbox-pdf')?.src).toBe('asset://localhost/x.pdf'));
    expect(onCachePreviewAsset).toHaveBeenCalledWith(900, 'Floor plan.pdf', expect.any(Blob));
  });

  it('opens a file over the preview cap natively, never fetching it for the page (L3)', async () => {
    const task = await drawer();
    const attachments = (task.attachments ?? []).map(file => (file.id === 900 ? { ...file, sizeBytes: 26 * 1024 * 1024 } : file));
    const onOpenAttachment = vi.fn().mockResolvedValue(undefined);
    const onPreviewAttachment = vi.fn();
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={attachments} labels={workLabels()} onOpenTask={() => {}}
      onOpenAttachment={onOpenAttachment} onPreviewAttachment={onPreviewAttachment} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Preview: Floor plan.pdf' }));
    await waitFor(() => expect(onOpenAttachment).toHaveBeenCalledWith(1, { id: 900, name: 'Floor plan.pdf' }, expect.anything()));
    expect(onPreviewAttachment).not.toHaveBeenCalled();
  });

  it('leaves an image over the thumbnail cap on its icon rather than downloading the whole file (M2)', async () => {
    const task = await drawer();
    const attachments = (task.attachments ?? []).map(file => (file.id === 901 ? { ...file, sizeBytes: 3 * 1024 * 1024 } : file));
    const onLoadAttachmentThumbnail = vi.fn().mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    render(<DesktopTaskPanel data={task.data} today={TODAY} attachments={attachments} labels={workLabels()} onOpenTask={() => {}}
      onLoadAttachmentThumbnail={onLoadAttachmentThumbnail} />);
    await screen.findByText('hall.jpg');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(onLoadAttachmentThumbnail).not.toHaveBeenCalled();
  });

  it('still draws a thumbnail under StrictMode\'s dev remount (L2)', async () => {
    const task = await drawer();
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:strict-901');
    const onLoadAttachmentThumbnail = vi.fn().mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    render(<StrictMode><DesktopTaskPanel data={task.data} today={TODAY} attachments={task.attachments} labels={workLabels()} onOpenTask={() => {}}
      onLoadAttachmentThumbnail={onLoadAttachmentThumbnail} /></StrictMode>);
    await waitFor(() => expect(
      screen.getByTestId('task-detail-attachments-list-901-tile').querySelector('img')?.getAttribute('src'),
    ).toBe('blob:strict-901'));
    created.mockRestore();
  });
});

describe('the whole-drawer drop zone', () => {
  it('shows the web\'s own hint under Add files, from the same key', async () => {
    const db = await editableDb();
    const { view } = await openWithUpload(db, 'Book the hall for the rehearsal');
    expect(within(view.getByTestId('task-detail')).getByTestId('task-attachment-hint').textContent)
      .toBe('or drop them anywhere in this panel — up to 25 MB each');
  });

  it('uploads a file dropped anywhere on the panel, well outside the attachments section', async () => {
    const db = await editableDb();
    const { view, upload } = await openWithUpload(db, 'Book the hall for the rehearsal');
    const panel = view.getByTestId('task-detail');
    // The title textbox — nowhere near the attachments list — proves the
    // WHOLE drawer is the drop zone, the way the web's own panel is.
    const title = within(panel).getByRole('textbox', { name: 'Title' });
    const file = new File(['bytes'], 'photo.png', { type: 'image/png' });

    fireEvent.drop(title, { dataTransfer: { types: ['Files'], files: [file] } });

    await waitFor(() => expect(upload).toHaveBeenCalledWith(1, 3, expect.objectContaining({ name: 'photo.png', size: file.size })));
  });

  it('flashes the count on a clean batch, the web host\'s own key', async () => {
    const db = await editableDb();
    const { view, upload } = await openWithUpload(db, 'Book the hall for the rehearsal');
    const panel = view.getByTestId('task-detail');
    const file = new File(['bytes'], 'photo.png', { type: 'image/png' });

    fireEvent.drop(within(panel).getByRole('textbox', { name: 'Title' }), { dataTransfer: { types: ['Files'], files: [file] } });

    await waitFor(() => expect(upload).toHaveBeenCalled());
    await waitFor(() => expect(flash).toHaveBeenCalledWith('File attached', 'success'));
  });

  it('checks the 25 MB ceiling before reading the file\'s bytes, refuses with the shared message and the name, and never calls the fetcher', async () => {
    // The real `uploadAttachment()` — the ceiling this asserts is core's own
    // (`packages/core/wire/attachments.ts`'s `MAX_BYTES`), checked BEFORE any
    // request; a bare mock of `attachments.upload` would skip right over it.
    const fetcher = vi.fn();
    const db = await editableDb();
    const { view } = await openWithUpload(db, 'Book the hall for the rehearsal',
      (tenantId, taskId, file) => uploadAttachment(fetcher, { baseUrl: '', token: '', tenantId, taskId, file, idempotencyKey: 'x' }));
    const panel = view.getByTestId('task-detail');
    const huge = new File([new Uint8Array(26 * 1024 * 1024)], 'huge.png', { type: 'image/png' });

    fireEvent.drop(within(panel).getByRole('textbox', { name: 'Title' }), { dataTransfer: { types: ['Files'], files: [huge] } });

    await waitFor(() => expect(flash).toHaveBeenCalledWith('huge.png: That file is larger than 25 MB.', 'danger'));
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('ignores a drop with no Files type — a task dragged across the board must not upload', async () => {
    const db = await editableDb();
    const { view, upload } = await openWithUpload(db, 'Book the hall for the rehearsal');
    const panel = view.getByTestId('task-detail');
    // A REAL File present, but the drag's own types say it is not one being
    // offered as a file — a card drag carries its own id, never `Files`.
    const file = new File(['bytes'], 'card.png', { type: 'image/png' });

    fireEvent.drop(within(panel).getByRole('textbox', { name: 'Title' }), { dataTransfer: { types: ['text/plain'], files: [file] } });

    await new Promise(resolve => setTimeout(resolve, 0));
    expect(upload).not.toHaveBeenCalled();
  });

  it('marks the panel dropping and prevents the default on dragenter/dragover, painting the ring', async () => {
    const db = await editableDb();
    const { view } = await openWithUpload(db, 'Book the hall for the rehearsal');
    const panel = view.getByTestId('task-detail');
    const title = within(panel).getByRole('textbox', { name: 'Title' });
    const box = panel.closest<HTMLElement>('.piju-task-panel-box')!;
    const file = new File(['bytes'], 'photo.png', { type: 'image/png' });

    const enter = fireEvent.dragEnter(title, { dataTransfer: { types: ['Files'], files: [file] } });
    expect(enter).toBe(false); // fireEvent returns !defaultPrevented
    expect(box.classList.contains('is-dropping')).toBe(true);
    expect(await screen.findByTestId('task-drop-ring')).toBeTruthy();

    const over = fireEvent.dragOver(title, { dataTransfer: { types: ['Files'], files: [file] } });
    expect(over).toBe(false);

    fireEvent.dragLeave(title, { dataTransfer: { types: ['Files'], files: [file] } });
    expect(box.classList.contains('is-dropping')).toBe(false);
    expect(screen.queryByTestId('task-drop-ring')).toBeNull();
  });

  it('uploads every file in order, continues past a mid-list failure, and flashes once for the whole batch', async () => {
    const good1 = new File(['a'], 'a.png', { type: 'image/png' });
    const bad = new File([new Uint8Array(26 * 1024 * 1024)], 'b.png', { type: 'image/png' });
    const good2 = new File(['c'], 'c.png', { type: 'image/png' });
    const upload = vi.fn().mockResolvedValue({ id: 1, original_name: 'x' });
    const db = await editableDb();
    const { view } = await openWithUpload(db, 'Book the hall for the rehearsal', upload);
    const panel = view.getByTestId('task-detail');

    fireEvent.drop(within(panel).getByRole('textbox', { name: 'Title' }),
      { dataTransfer: { types: ['Files'], files: [good1, bad, good2] } });

    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    expect(upload.mock.calls[0][2]).toEqual(expect.objectContaining({ name: 'a.png' }));
    expect(upload.mock.calls[1][2]).toEqual(expect.objectContaining({ name: 'c.png' }));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('1 of 3 could not be added. b.png: That file is larger than 25 MB.', 'danger'));
    expect(flash).toHaveBeenCalledTimes(1);
  });

  it('does not upload after the panel has unmounted — its own listeners came off with it', async () => {
    const db = await editableDb();
    const { view, upload } = await openWithUpload(db, 'Book the hall for the rehearsal');
    const panel = view.getByTestId('task-detail');
    const box = panel.closest<HTMLElement>('.piju-task-panel-box')!;
    const file = new File(['bytes'], 'photo.png', { type: 'image/png' });

    view.unmount();

    // The node is detached from the document, but still exists — a stray
    // reference to it (a closure that outlived the listener's own cleanup)
    // would still fire if `removeEventListener` had not run.
    fireEvent.drop(box, { dataTransfer: { types: ['Files'], files: [file] } });
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(upload).not.toHaveBeenCalled();
  });
});

describe('the full-page task view\'s own dropzone (HIGH-2)', () => {
  async function openPage(db: Db, upload = vi.fn().mockResolvedValue({ id: 999, original_name: 'x' })) {
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0}
      attachments={{ upload, open: vi.fn() }} />);
    await openHomeTask('Book the hall for the rehearsal');
    // Behind the place menu's trigger now — see `DrawerFramePlace.test.tsx`.
    fireEvent.click(await screen.findByRole('button', { name: 'Where to show this' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open as page' }));
    await screen.findByTestId('task-detail');
    return { view, upload };
  }

  it('draws the web\'s own dashed zone — class, glyph and both lines — instead of the panel\'s button', async () => {
    const db = await editableDb();
    const { view } = await openPage(db);
    const panel = view.getByTestId('task-detail');
    const zone = within(panel).getByTestId('task-attachment-dropzone');

    expect(zone.className).toContain('tasks-drawer-dropzone');
    expect(zone.querySelector('.tasks-drawer-dropzone-glyph')).toBeTruthy();
    expect(zone.querySelector('.tasks-drawer-dropzone-lead')?.textContent).toBe('Drop files here to attach them');
    expect(zone.querySelector('.tasks-drawer-dropzone-sub')?.textContent).toBe('or click to choose — up to 25 MB each');
    expect(within(panel).queryByRole('button', { name: 'Add files' })).toBeNull();
  });

  it('uploads a file dropped on the page\'s own zone', async () => {
    const db = await editableDb();
    const { view, upload } = await openPage(db);
    const panel = view.getByTestId('task-detail');
    const zone = within(panel).getByTestId('task-attachment-dropzone');
    const file = new File(['bytes'], 'photo.png', { type: 'image/png' });

    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [file] } });

    await waitFor(() => expect(upload).toHaveBeenCalledWith(1, 3, expect.objectContaining({ name: 'photo.png' })));
  });
});

describe('deleting', () => {
  it('asks about the sub-tasks before deleting a parent, and queues the answer', async () => {
    const db = await editableDb();
    await open(db, 'Book the hall for the rehearsal');

    fireEvent.click(await screen.findByTestId('task-detail-more-trigger'));
    fireEvent.click(await screen.findByText('Delete task'));
    expect(await screen.findByText(/What about the 2 sub-tasks under it\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep them' }));

    await waitFor(async () => expect(await db.get("select args from queue where type = 'task.delete' order by seq desc"))
      .toEqual({ args: JSON.stringify({ task_id: 3, subtasks: 'promote' }) }));
  });

  it('files no typed sub-task line under the task it deletes', async () => {
    const db = await editableDb();
    const view = await open(db, 'Sign off the seating plan');

    fireEvent.change(screen.getByRole('textbox', { name: 'Add a sub-task…' }), { target: { value: 'Ring the caterer' } });
    fireEvent.click(await screen.findByTestId('task-detail-more-trigger'));
    fireEvent.click(await screen.findByText('Delete task'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await db.all("select type from queue where type = 'task.delete'")).toHaveLength(1));
    view.unmount();
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(await db.all("select type from queue where type = 'task.create'")).toHaveLength(0);
  });

  it('queues exactly one delete on a rapid double confirm', async () => {
    const db = await editableDb();
    await open(db, 'Sign off the seating plan');

    fireEvent.click(await screen.findByTestId('task-detail-more-trigger'));
    fireEvent.click(await screen.findByText('Delete task'));
    const confirm = await screen.findByRole('button', { name: 'Delete' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    await waitFor(async () => expect(await db.all<{ type: string }>("select type from queue where type = 'task.delete'")).toHaveLength(1));
  });

  // Defect 3: `TaskDetailView`'s own scrim is `position: absolute` over its
  // OWN root, which inside the drawer is the scroller's content — invisible
  // to a reader scrolled down. `hoistDialog` (`DesktopTaskPanel.tsx`) must
  // take the confirm out to `document.body`, `position: fixed`, so it is on
  // screen whatever the scroll.
  it('opens the delete confirmation fixed to the viewport, a direct child of body', async () => {
    const db = await editableDb();
    await open(db, 'Sign off the seating plan');

    fireEvent.click(await screen.findByTestId('task-detail-more-trigger'));
    fireEvent.click(await screen.findByText('Delete task'));
    const backdrop = await screen.findByTestId('task-dialog-backdrop');

    expect(backdrop.parentElement).toBe(document.body);
    expect(backdrop.style.position).toBe('fixed');
  });
});

/**
 * Every write the drawer offers is ONE queued command — the same verbs the
 * web posts, named as the registry names them — and nothing else is queued
 * beside it.
 */
describe('queued writes', () => {
  async function one(db: Db, type: string, args: Record<string, unknown>) {
    await waitFor(async () => expect(await last(db)).toMatchObject({ type, args }));
    expect((await entries(db, 1)).filter(entry => entry.type === type)).toHaveLength(1);
  }

  it('queues follow and follower changes without a task detail notice', async () => {
    const db = await editableDb();
    await open(db, 'Gala twelve');

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(await screen.findByText('Follow'));
    await one(db, 'task.follow', { task_id: 12, on: true });
    expect(within(screen.getByRole('region', { name: 'Gala twelve' })).queryByText('Waiting to sync')).toBeNull();

    fireEvent.click(screen.getByTestId('task-detail-head-people-add'));
    fireEvent.click(await screen.findByRole('button', { name: /Marta Rossi/ }));
    await one(db, 'task.followers', { task_id: 12, admin_id: MARTA, on: true });
  });

  it('changes priority and kind, and saves the title when the reader leaves it', async () => {
    const db = await editableDb();
    await open(db, 'Gala twelve');

    fireEvent.click(screen.getByTestId('task-detail-priority-open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Low' }));
    await one(db, 'task.update', { task_id: 12, priority: 'low' });

    const title = screen.getByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'Gala twelve, renamed' } });
    fireEvent.blur(title);
    await waitFor(async () => expect(await last(db)).toMatchObject({ type: 'task.update', args: { task_id: 12, title: 'Gala twelve, renamed' } }));
  });

  it('sets the home board, moves the section and takes the task off a board', async () => {
    const db = await editableDb();
    await open(db, 'Book the hall for the rehearsal');

    fireEvent.click(screen.getByRole('button', { name: 'Make this the home space Programme' }));
    await one(db, 'task.set_home_space', { task_id: 3, space_id: 12 });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from this space Gala' }));
    await one(db, 'task.unlink_space', { task_id: 3, space_id: 10 });
  });

  it('adds and removes dependencies in both directions', async () => {
    const db = await editableDb();
    await open(db, 'Gala twelve');

    fireEvent.click(screen.getByTestId('task-detail-dependencies-list-blocked_by-add'));
    fireEvent.click(await screen.findByRole('button', { name: /^Find a spare projector/ }));
    await one(db, 'task.depend', { task_id: 12, blocker_task_id: 7, on: true });

    fireEvent.click(await screen.findByTestId('task-detail-dependencies-list-blocking-add'));
    fireEvent.click(await within(screen.getByTestId('task-detail')).findByRole('button', { name: /^Book the hall for the rehearsal/ }));
    await waitFor(async () => expect(await last(db)).toMatchObject({ type: 'task.depend', args: { task_id: 3, blocker_task_id: 12, on: true } }));
  });

  it('adds, completes, renames, dates and assigns sub-tasks', async () => {
    const db = await editableDb();
    await open(db, 'Book the hall for the rehearsal');

    const composer = screen.getByRole('textbox', { name: 'Add a sub-task…' });
    fireEvent.change(composer, { target: { value: 'Call the venue tomorrow' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    // `parsed`: "tomorrow" is a word in a title the composer's own pickers did not date.
    await waitFor(async () => expect(await last(db)).toMatchObject({ type: 'task.create', args: { title: 'Call the venue tomorrow', parent_task_id: 3 } }));
    expect((await last(db))?.args.due_date ?? null).toBeNull();

    fireEvent.click(await screen.findByTestId('task-detail-subtasks-list-8-assignee-open'));
    fireEvent.click(await screen.findByRole('button', { name: /Marta Rossi/ }));
    await one(db, 'task.assign', { task_id: 8, assigned_to: MARTA });

    const rename = screen.getByTestId('task-detail-subtasks-list-8-title');
    fireEvent.change(rename, { target: { value: 'Tune the piano' } });
    fireEvent.blur(rename);
    await waitFor(async () => expect(await last(db)).toMatchObject({ type: 'task.update', args: { task_id: 8, title: 'Tune the piano' } }));
  });

  it('creates a typed sub-task line when the panel goes away without Enter', async () => {
    const db = await editableDb();
    const view = await open(db, 'Book the hall for the rehearsal');

    fireEvent.change(screen.getByRole('textbox', { name: 'Add a sub-task…' }), { target: { value: 'Ring the caterer' } });
    // The label comes through `taskDetailStrings`' curated list, not the global store: a key
    // missing there draws as `subtask_add`.
    expect(screen.getByTestId('task-detail-subtasks-list-composer-add').textContent).toBe('Add');
    view.unmount();

    await waitFor(async () => expect(await last(db)).toMatchObject({ type: 'task.create', args: { title: 'Ring the caterer', parent_task_id: 3 } }));
  });

  it('creates a typed sub-task line when the task window goes away (pagehide)', async () => {
    const db = await editableDb();
    await open(db, 'Book the hall for the rehearsal');

    fireEvent.change(screen.getByRole('textbox', { name: 'Add a sub-task…' }), { target: { value: 'Ring the caterer' } });
    act(() => { window.dispatchEvent(new Event('pagehide')); });

    await waitFor(async () => expect(await last(db)).toMatchObject({ type: 'task.create', args: { title: 'Ring the caterer', parent_task_id: 3 } }));
  });

  it('converts the kind, links a board, and completes and dates a sub-task', async () => {
    const db = await editableDb();
    await db.run("insert into spaces (tenant_id, id, name, color, icon, icon_emoji, icon_url, visibility, is_personal_mine, archived_at, updated_at) values (1, 14, 'Venue', null, null, null, null, 'team', 0, null, null)");
    await db.run("insert into space_roles (tenant_id, space_id, role) values (1, 14, 'editor')");
    await open(db, 'Book the hall for the rehearsal');

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(await screen.findByTestId('task-detail-more-convert-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Milestone/ }));
    await one(db, 'task.type', { task_id: 3, type: 'milestone' });

    fireEvent.click(await screen.findByTestId('task-detail-subtasks-list-8-complete'));
    await one(db, 'task.complete', { task_id: 8 });

    // The row's own full schedule panel (decision E): a day, then OK.
    fireEvent.click(await screen.findByTestId('task-detail-subtasks-list-8-due-open'));
    fireEvent.click(await screen.findByRole('gridcell', { name: '2026-09-10' }));
    fireEvent.click(await screen.findByRole('button', { name: 'OK' }));
    await one(db, 'task.schedule', { task_id: 8, due_date: '2026-09-10' });

    fireEvent.click(await screen.findByTestId('task-detail-boards-row-add'));
    fireEvent.click(await screen.findByRole('button', { name: 'Venue' }));
    await one(db, 'task.link_space', { task_id: 3, space_id: 14, include_subtasks: true });
  });

  it('answers a custom field on the task’s board', async () => {
    const db = await editableDb();
    await db.run("insert into field_definitions (tenant_id, id, space_id, name, type, template_key, options, rank) values (1, 70, 10, 'Budget', 'text', 'budget', null, 'a')");
    await open(db, 'Gala twelve');

    const box = await screen.findByRole('textbox', { name: 'Budget' });
    fireEvent.change(box, { target: { value: '1200' } });
    fireEvent.blur(box);
    await one(db, 'task.field', { task_id: 12, field_id: 70, value: '1200' });
  });

  it('refuses a title the queue will not take with one toast, and puts the stored one back', async () => {
    const db = await editableDb();
    await open(db, 'Gala twelve');

    const title = screen.getByRole('textbox', { name: 'Title' }) as HTMLInputElement;
    fireEvent.change(title, { target: { value: 'x'.repeat(300) } });
    fireEvent.blur(title);

    await waitFor(() => expect(title.value).toBe('Gala twelve'));
    expect(flash).toHaveBeenCalledTimes(1);
    expect(await entries(db, 1)).toHaveLength(0);
  });
});

describe('a personal-only task hides the follow controls (owner-approved change)', () => {
  const plain = { due_date: null, due_time: null, duration_minutes: null, priority: 'medium' as const };

  // Fix round: rendered WITH `onCommand`/`onDraftChange` — without them
  // `writes` is false, `canEdit` is false, and the add-person button never
  // draws for ANY task, only-mine or not, which made the assertion below
  // pass for free. `writes` (not just `canEdit`) is what these two now pin.
  const writable = { onCommand: () => Promise.resolve(true), onDraftChange: () => {} };

  it('shows no bell, Following row or add-person control when every board it is on is the reader\'s own — but keeps the assignee chip', async () => {
    const db = await editableDb();
    const made = await createTask(db, GALA, { ...plain, spaceId: MY_BOARD, title: 'Personal only', assigned_to: ME });
    const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId: made.mintedLocalId as number }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    expect(task.data.onlyMine).toBe(true);
    render(<DesktopTaskPanel data={task.data} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()} onOpenTask={() => {}} {...writable} />);

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    expect(screen.queryByTestId('task-detail-more-follow')).toBeNull();
    expect(screen.queryByTestId('task-detail-head-people-add')).toBeNull();
    // The assignee is a different feature and stays even on a personal-only
    // task — a mutation that filtered them out too would show "Unassigned".
    expect(within(screen.getByTestId('task-detail-assignee-row')).getByText('Owner')).toBeTruthy();
  });

  it('shows them again once the same task is also linked to a shared board', async () => {
    const db = await editableDb();
    const made = await createTask(db, GALA, { ...plain, spaceId: MY_BOARD, title: 'Personal then shared' });
    // Board 10 ("Gala") is `visibility: 'team'` — shared, not the reader's own.
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home) values (?,?,?,?,?,?)',
      [GALA, made.mintedLocalId, 10, null, 'z', 0]
    );
    const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId: made.mintedLocalId as number }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    expect(task.data.onlyMine).toBe(false);
    render(<DesktopTaskPanel data={task.data} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()} onOpenTask={() => {}} {...writable} />);

    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    expect(screen.getByTestId('task-detail-more-follow')).toBeTruthy();
    expect(screen.getByTestId('task-detail-head-people-add')).toBeTruthy();
  });

  // Item 2's hardening: this device holds no OTHER follower and no other
  // assignee in its store, but the task carries one on the server, and this
  // device just cannot see it — `onlyMine` must not be fooled by that.
  it('is false once a follower this device does not name is on the task, even with every known link personal', async () => {
    const db = await editableDb();
    const made = await createTask(db, GALA, { ...plain, spaceId: MY_BOARD, title: 'Personal, but somebody follows it' });
    await db.run(
      "insert into followers (tenant_id, task_id, user_id) values (?,?,?)",
      [GALA, made.mintedLocalId, 999]
    );
    const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId: made.mintedLocalId as number }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    expect(task.data.onlyMine).toBe(false);
  });
});

/** R2 of dev-docs/2026-09-25-multiple-task-reminders.md — the Reminders cell beside Due, through core's queue. */
describe('the reader\'s own reminders on the desktop', () => {
  it('queues task.reminders, the whole set, through the command it hands its host', async () => {
    const db = await editableDb();
    // A due date still to come, so no offset has gone by (the old picker's greying).
    await db.run('update tasks set due_date = ? where tenant_id = 1 and id = 3', ['2027-03-01']);
    const task = await readLocal(db, { kind: 'task', tenantId: 1, taskId: 3 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    const onCommand = vi.fn(async () => true);
    render(<DesktopTaskPanel data={task.data} panel={task.panel} today={TODAY} attachments={null} labels={workLabels()} onOpenTask={() => {}}
      onCommand={onCommand} onDraftChange={() => {}} />);

    fireEvent.click(screen.getByTestId('task-detail-reminders-add'));
    fireEvent.click(screen.getByTestId('task-detail-reminders-panel-offset-30'));

    expect(onCommand).toHaveBeenCalledWith({ tenantId: 1, taskId: 3, type: 'task.reminders', reminders: [{ offset: 30 }] });
  });
});
