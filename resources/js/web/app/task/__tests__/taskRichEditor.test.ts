/**
 * `mountTaskRichBox()` — fix batch V1's own suite, narrowed by phase 2 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md` (design D2): the
 * mounting logic this file used to exercise directly (the retry ladder, the
 * debounce, the cleanup order, `wire()`'s own box-not-host argument) moved
 * to `web/rich/host.ts` and is `host.test.ts`'s job now. What is proved
 * here is this file's OWN remaining job — the URL adapter: `mountTaskRichBox`
 * hands `host.ts`'s `mountRichBox()` the right island fields, and the four
 * ports it builds (`people`, `links`, `upload`, `subtask`) read and write
 * exactly what their URLs used to.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ⚠️ `read()`/`upload()` FROM `web/write.ts`, NOT A BARE `fetch` — the ports
// this file builds still go through them, for the same reason
// `WorkSurfacesWriteWithFetchTest` always required it: a GET or a POST
// under `resources/js/web/app/**` goes through `write.ts`.
const { read, upload, post } = vi.hoisted(() => ({ read: vi.fn(), upload: vi.fn(), post: vi.fn() }));

vi.mock('../../../write', () => ({ read, upload, post }));

// ⚠️ `mountRichBox` IS MOCKED, NOT EXERCISED — the wiring it does is
// `host.test.ts`'s job now. What this file asserts is the ARGUMENTS this
// adapter hands it: the island fields untouched, and ports built from
// `island`'s URLs.
// ⚠️ TYPED EXPLICITLY, not inferred from `() => vi.fn()` — an untyped mock's
// `.mock.calls` element type is `[]`, not this call's real arguments, and
// `lastCall()` below casts into that empty tuple silently (root `tsc`'s own
// TS2352 over this file, phase-2 review finding 14).
const { mountRichBox } = vi.hoisted(() => ({
  mountRichBox: vi.fn(
    (
      _host: HTMLElement,
      _island: import('../../../rich/host').RichBoxIsland,
      _ports?: import('../../../rich/host').RichBoxPorts
    ) => vi.fn()
  ),
}));

// ⚠️ THE DISPATCHER'S `mountEditorBox` (what the adapter calls now), kept under its old local name.
vi.mock('../../../editorBox', () => ({
  mountEditorBox: mountRichBox,
  loadEditorModule: () => Promise.resolve({ renderPastesWith: vi.fn(), EMOJI: [] }),
}));

import { richLabels } from '../../../../ui/app/__tests__/richLabels';
import type { LinkGroup, Person, RichBoxIsland, RichBoxPorts } from '../../../rich/host';
import { mountTaskRichBox, type TaskRichBoxIsland } from '../taskRichEditor';

function island(overrides: Partial<TaskRichBoxIsland> = {}): TaskRichBoxIsland {
  return {
    chrome: {
      box: 'box-1',
      value: 'value-1',
      placeholder: 'Write it',
      label: 'Description',
      mentions: true,
      taskLinks: true,
    },
    labels: richLabels(),
    seededHtml: '<p>Seed</p>',
    markdown: 'Seed',
    boxId: 'box-1',
    valueId: 'value-1',
    editable: true,
    ...overrides,
  };
}

/** The `(island, ports)` pair `mountTaskRichBox` last handed `mountRichBox()`. */
function lastCall(): [HTMLElement, RichBoxIsland, RichBoxPorts] {
  const call = mountRichBox.mock.calls[mountRichBox.mock.calls.length - 1];

  return call as [HTMLElement, RichBoxIsland, RichBoxPorts];
}

beforeEach(() => {
  mountRichBox.mockClear();
  mountRichBox.mockReturnValue(vi.fn());
  read.mockReset();
  read.mockResolvedValue({ kind: 'ok', body: {} });
  upload.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mountTaskRichBox', () => {
  it('a description box (taskId) is offered its live room, its ticket asked of the task\'s own door; a comment box is not', async () => {
    mountTaskRichBox(document.createElement('div'), island());
    expect((lastCall()[1] as { collab?: unknown }).collab).toBeUndefined();

    const onKept = vi.fn();

    mountTaskRichBox(document.createElement('div'), island({ taskId: 9, onKept }));

    const room = (lastCall()[1] as unknown as { collab: { doc: string; id: number; ticket(): Promise<unknown>; kept?: unknown } }).collab;

    expect([room.doc, room.id]).toEqual(['task', 9]);
    // P6 review D-B: the late keep reaches the island's own callback.
    expect(room.kept).toBe(onKept);

    post.mockResolvedValueOnce({ kind: 'ok', body: { collab: false, reason: 'cohort' } });
    await expect(room.ticket()).resolves.toEqual({ collab: false, reason: 'cohort' });
    expect(post).toHaveBeenCalledWith('/items/9/collab-ticket', {});
  });

  it('hands host.ts the same host and the chrome/box fields untouched', () => {
    const host = document.createElement('div');
    const onCommit = vi.fn();
    const onInput = vi.fn();

    mountTaskRichBox(host, island({ onCommit, onInput }));

    expect(mountRichBox).toHaveBeenCalledTimes(1);

    const [calledHost, calledIsland] = lastCall();

    expect(calledHost).toBe(host);
    expect(calledIsland).toMatchObject({
      seededHtml: '<p>Seed</p>',
      markdown: 'Seed',
      boxId: 'box-1',
      valueId: 'value-1',
      editable: true,
      onCommit,
      onInput,
    });
    expect(calledIsland.chrome).toEqual(island().chrome);
    expect(calledIsland.labels).toEqual(richLabels());
  });

  it('returns whatever host.ts\'s mountRichBox answers, unchanged', () => {
    const off = vi.fn();

    mountRichBox.mockReturnValue(off);

    const result = mountTaskRichBox(document.createElement('div'), island());

    expect(result).toBe(off);
  });

  it('omits every port whose URL is absent', () => {
    mountTaskRichBox(document.createElement('div'), island());

    const [, , ports] = lastCall();

    expect(ports.people).toBeUndefined();
    expect(ports.links).toBeUndefined();
    expect(ports.upload).toBeUndefined();
  });

  it('forwards onSubtask as the subtask port directly', () => {
    const onSubtask = vi.fn();

    mountTaskRichBox(document.createElement('div'), island({ onSubtask }));

    const [, , ports] = lastCall();

    expect(ports.subtask).toBe(onSubtask);
  });

  it('leaves the subtask port undefined when the island carries no onSubtask', () => {
    mountTaskRichBox(document.createElement('div'), island());

    const [, , ports] = lastCall();

    expect(ports.subtask).toBeUndefined();
  });

  describe('people port', () => {
    it('reads peopleUrl and answers with the users it found', async () => {
      read.mockResolvedValue({ kind: 'ok', body: { users: [{ id: 1, name: 'Marco' }] } });

      mountTaskRichBox(document.createElement('div'), island({ peopleUrl: '/spaces/5/assignable' }));

      const [, , ports] = lastCall();
      const people = (await ports.people?.()) as Person[];

      expect(people).toEqual([{ id: 1, name: 'Marco' }]);
      // ⚠️ ONE ARGUMENT — `read()` owns the Accept and X-Requested-With
      // headers; asserting them here would pin `write.ts`'s own internals
      // from a file that does not own them.
      expect(read).toHaveBeenCalledWith('/spaces/5/assignable');
    });

    it('answers with an empty list, never a rejection, on a refusal', async () => {
      read.mockResolvedValue({ kind: 'refused', error: 'no', body: {} });

      mountTaskRichBox(document.createElement('div'), island({ peopleUrl: '/spaces/5/assignable' }));

      const [, , ports] = lastCall();

      await expect(ports.people?.()).resolves.toEqual([]);
    });
  });

  describe('links port', () => {
    it('asks linksUrl() with the query string appended, and answers with the groups it found', async () => {
      read.mockResolvedValue({
        kind: 'ok',
        body: { groups: [{ key: 'tasks', label: 'Tasks', items: [] }] },
      });

      mountTaskRichBox(document.createElement('div'), island({ linksUrl: () => '/spaces/5/notes/link-options' }));

      const [, , ports] = lastCall();
      const groups = (await ports.links?.('boo')) as LinkGroup[];

      expect(groups).toEqual([{ key: 'tasks', label: 'Tasks', items: [] }]);
      expect(read).toHaveBeenCalledWith('/spaces/5/notes/link-options?q=boo');
    });

    it('joins an already-querystringed linksUrl with &, not a second ?', async () => {
      read.mockResolvedValue({ kind: 'ok', body: { groups: [] } });

      mountTaskRichBox(document.createElement('div'), island({ linksUrl: () => '/x?not=9' }));

      const [, , ports] = lastCall();

      await ports.links?.('boo');

      expect(read).toHaveBeenCalledWith('/x?not=9&q=boo');
    });

    it('answers with an empty list, never a thrown rejection, on a refusal', async () => {
      read.mockResolvedValue({ kind: 'refused', error: 'no', body: {} });

      mountTaskRichBox(document.createElement('div'), island({ linksUrl: () => '/x' }));

      const [, , ports] = lastCall();

      await expect(ports.links?.('boo')).resolves.toEqual([]);
    });

    it('answers with an empty list, and asks nothing, when linksUrl() itself answers null', async () => {
      mountTaskRichBox(document.createElement('div'), island({ linksUrl: () => null }));

      const [, , ports] = lastCall();

      await expect(ports.links?.('boo')).resolves.toEqual([]);
      expect(read).not.toHaveBeenCalled();
    });
  });

  describe('upload port', () => {
    it('posts the real file to uploadsUrl and answers with the stored attachment', async () => {
      upload.mockResolvedValue({
        kind: 'ok',
        body: { success: true, attachment_id: 42, original_name: 'plan.pdf' },
      });

      mountTaskRichBox(document.createElement('div'), island({ uploadsUrl: '/items/9/attachments' }));

      const [, , ports] = lastCall();
      const file = new File(['%PDF-1.4'], 'plan.pdf', { type: 'application/pdf' });

      await expect(ports.upload?.(file, false)).resolves.toEqual({
        id: 42,
        name: 'plan.pdf',
        url: '/attachments/42/preview',
      });

      const [url, form] = upload.mock.calls[0] as [string, FormData];

      expect(url).toBe('/items/9/attachments');
      // The exact File instance, under the SAME field name `write.ts`'s own
      // `upload()` sends it under.
      expect(form.get('file')).toBe(file);
    });

    it('falls back to the file\'s own name when the server answers with none', async () => {
      upload.mockResolvedValue({ kind: 'ok', body: { success: true, attachment_id: 7 } });

      mountTaskRichBox(document.createElement('div'), island({ uploadsUrl: '/items/9/attachments' }));

      const [, , ports] = lastCall();

      await expect(ports.upload?.(new File(['x'], 'receipt.png'), false)).resolves.toEqual({
        id: 7,
        name: 'receipt.png',
        url: '/attachments/7/preview',
      });
    });

    it('answers null and reports the server\'s own refusal message, never a spy-only assertion', async () => {
      upload.mockResolvedValue({
        kind: 'refused',
        error: 'Attachments of type .exe are not allowed.',
        body: {},
      });

      const onUploadError = vi.fn();

      mountTaskRichBox(document.createElement('div'), island({ uploadsUrl: '/items/9/attachments', onUploadError }));

      const [, , ports] = lastCall();

      await expect(ports.upload?.(new File(['x'], 'x.exe'), false)).resolves.toBeNull();
      expect(onUploadError).toHaveBeenCalledWith('Attachments of type .exe are not allowed.');
    });

    it('falls back to a generic message when the server refuses with none at all', async () => {
      upload.mockResolvedValue({ kind: 'refused', error: null, body: {} });

      const onUploadError = vi.fn();

      mountTaskRichBox(document.createElement('div'), island({ uploadsUrl: '/items/9/attachments', onUploadError }));

      const [, , ports] = lastCall();

      await expect(ports.upload?.(new File(['x'], 'x'), false)).resolves.toBeNull();
      // No `PijuT` on `window` in this test environment — `t()` answers the
      // key itself, exactly as it does in production for a genuinely
      // missing translation.
      expect(onUploadError).toHaveBeenCalledWith('save_failed');
    });

    it('treats a 200 with no attachment id as a failure rather than answering a broken chip', async () => {
      upload.mockResolvedValue({ kind: 'ok', body: { success: true } });

      const onUploadError = vi.fn();

      mountTaskRichBox(document.createElement('div'), island({ uploadsUrl: '/items/9/attachments', onUploadError }));

      const [, , ports] = lastCall();

      await expect(ports.upload?.(new File(['x'], 'x'), false)).resolves.toBeNull();
      expect(onUploadError).toHaveBeenCalledWith('save_failed');
    });
  });
});
