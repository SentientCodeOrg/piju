/**
 * `useMineRowEdit` — the one Tier B module in stage 2b that calls `fetch`.
 * Every test here asserts the exact URL, body and headers a write sends,
 * never merely that a call happened — the lead's own instruction, after a
 * prior round of this migration shipped 29 defects under a green suite that
 * asserted clicks rather than payloads.
 */

import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useMineRowEdit } from '../useMineRowEdit';
import type { MinePlacement } from '../minePlacement';

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

function editFor(taskId: number, mineLabels: { id: number }[] = [], placement?: MinePlacement) {
  const { result } = renderHook(() => useMineRowEdit(mineLabels, placement));

  return result.current(taskId);
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('onUpdate — title, priority, due_date, all through /update', () => {
  it('posts {field: value, base: {field: base}} plus X-Offline-Queue: 1, the ONE call site that carries it', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42);

    const result = await edit.onUpdate('title', 'A new title', 'The old title');

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/42/update');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ title: 'A new title', base: { title: 'The old title' } });
    expect(init.headers).toMatchObject({ 'X-Offline-Queue': '1', 'Content-Type': 'application/json' });
    expect(result).toEqual({ ok: true });
  });

  it('sends the field name as the base key too, for priority', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42);

    await edit.onUpdate('priority', 'urgent', 'medium');

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ priority: 'urgent', base: { priority: 'medium' } });
  });

  it('sends due_date under its own wire name, matching data-inline="due_date"', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42);

    await edit.onUpdate('due_date', '2026-09-20', '');

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ due_date: '2026-09-20', base: { due_date: '' } });
  });

  it('reads a refusal’s own error message', async () => {
    answering(409, { success: false, conflict: true, error: 'Somebody else changed this.' });
    const edit = editFor(42);

    const result = await edit.onUpdate('title', 'New', 'Old');

    expect(result).toEqual({ ok: false, error: 'Somebody else changed this.' });
  });

  it('reads a queued (offline) response as a success that SAYS SO — "held", not "saved", and the row is told so it can draw the marker', async () => {
    answering(202, { success: true, queued: true });
    const edit = editFor(42);

    const result = await edit.onUpdate('title', 'New', 'Old');

    expect(result).toEqual({ ok: true, queued: true });
  });

  it('durably admits an unreachable title edit as task.update instead of duplicating the legacy outbox row', async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal('PijuCommandQueue', { enqueue });
    const fetching = vi.fn().mockRejectedValue(new TypeError('offline'));
    vi.stubGlobal('fetch', fetching);

    await expect(editFor(42).onUpdate('title', 'New', 'Old')).resolves.toEqual({ ok: true, queued: true });
    expect(enqueue).toHaveBeenCalledWith({ type: 'task.update', args: { task_id: 42, title: 'New', base: { title: 'Old' } } });
    expect((fetching.mock.calls[0]?.[1] as RequestInit).headers).not.toMatchObject({ 'X-Offline-Queue': '1' });
  });

  it('REGRESSION — a queued write marks every element on the document drawing this task: window.TasksOffline.markPendingTask, list-inline.js:920-924’s own second half', async () => {
    const markPendingTask = vi.fn();

    vi.stubGlobal('TasksOffline', { markPendingTask });
    answering(202, { success: true, queued: true });

    await editFor(42).onUpdate('title', 'New', 'Old');

    expect(markPendingTask).toHaveBeenCalledTimes(1);
    expect(markPendingTask).toHaveBeenCalledWith(42);
  });

  it('marks nothing when the write really landed — the marker is the difference between saved and held', async () => {
    const markPendingTask = vi.fn();

    vi.stubGlobal('TasksOffline', { markPendingTask });
    answering(200, { success: true });

    const result = await editFor(42).onUpdate('title', 'New', 'Old');

    expect(result).toEqual({ ok: true });
    expect(markPendingTask).not.toHaveBeenCalled();
  });

  it('a page with no offline module at all is not a thrown call — every seam here is optional-chained', async () => {
    answering(202, { success: true, queued: true });

    await expect(editFor(42).onUpdate('title', 'New', 'Old')).resolves.toEqual({ ok: true, queued: true });
  });
});

describe('onPasteLink — the SECOND /update call, and the one that is not held', () => {
  it('posts {title, source_url} with NO base and NO X-Offline-Queue, list-inline.js:967-980’s own deliberate asymmetry', async () => {
    const fetching = answering(200, { success: true, source_url: 'https://example.org/stored' });

    const result = await editFor(42).onPasteLink('A page name', 'https://example.org/pasted');

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/42/update');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ title: 'A page name', source_url: 'https://example.org/pasted' });
    expect(init.headers).not.toHaveProperty('X-Offline-Queue');
    // The STORED column, read back — "so a normalisation on the way in cannot
    // leave the glyph pointing somewhere the row does not".
    expect(result).toEqual({ ok: true, title: 'A page name', sourceUrl: 'https://example.org/stored' });
  });

  it('falls back to the address it sent when the answer carries no source_url of its own', async () => {
    answering(200, { success: true });

    const result = await editFor(42).onPasteLink('A page name', 'https://example.org/pasted');

    expect(result).toEqual({ ok: true, title: 'A page name', sourceUrl: 'https://example.org/pasted' });
  });

  it('reads a refusal’s own message and files no address', async () => {
    answering(422, { success: false, error: 'That title is too long.' });

    const result = await editFor(42).onPasteLink('A page name', 'https://example.org/pasted');

    expect(result).toEqual({ ok: false, title: 'A page name', sourceUrl: null, error: 'That title is too long.' });
  });
});

describe('onAssign', () => {
  it('posts {assigned_to} with NO base and NO X-Offline-Queue header', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42);

    await edit.onAssign(5);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/42/assign');
    expect(JSON.parse(String(init.body))).toEqual({ assigned_to: 5 });
    expect(init.headers).not.toHaveProperty('X-Offline-Queue');
  });

  it('posts null for Unassigned', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42);

    await edit.onAssign(null);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ assigned_to: null });
  });
});

describe('onMove', () => {
  // ⚠️ `/mine/items/{id}/place`, NOT `/items/{id}/move`. The picker offers
  // the READER'S sections and the row may be a task on anybody's board, which
  // is the one thing `space_links` cannot hold — see `useMineRowEdit.ts`'s own
  // docblock. No `space_id` either: a person-scoped place names no board.
  it('posts {section_id, at: "end"} to the person-scoped place endpoint, naming no space', async () => {
    const fetching = answering(200, { success: true, completed: false });
    const edit = editFor(42);

    await edit.onMove(10);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/mine/items/42/place');
    expect(JSON.parse(String(init.body))).toEqual({ section_id: 10, at: 'end' });
    expect(init.body).not.toMatch(/space_id/);
    expect(init.headers).not.toHaveProperty('X-Offline-Queue');
  });

  it('posts section_id: null for the unsectioned bucket', async () => {
    const fetching = answering(200, { success: true, completed: false });
    const edit = editFor(42);

    await edit.onMove(null);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ section_id: null, at: 'end' });
  });

  // Dropping into a done section still completes the task — `MineVocabulary`
  // reads the PERSONAL board's own `is_done_section` for it.
  it('DEFECT GUARD — reads body.completed, which list-inline.js:760 used to throw away entirely', async () => {
    answering(200, { success: true, completed: true });
    const edit = editFor(42);

    const result = await edit.onMove(11);

    expect(result).toEqual({ ok: true, completed: true });
  });

  it('reports completed: false on a refusal', async () => {
    answering(422, { success: false, error: 'That section belongs to another board.' });
    const edit = editFor(42);

    const result = await edit.onMove(999);

    expect(result).toEqual({ ok: false, error: 'That section belongs to another board.', completed: false });
  });

  it('reports completed: false on a queued response, which carries no body to read it from', async () => {
    answering(202, { success: true, queued: true });
    const edit = editFor(42);

    const result = await edit.onMove(10);

    expect(result).toEqual({ ok: true, completed: false });
  });

  // ── The surface's own fork — `minePlacement.ts`. ─────────────────────────

  it('on a BOARD posts /items/{id}/move with the board named — the whole body', async () => {
    // ⚠️ THE PICKER'S SECTIONS ARE THE BOARD'S THERE, and
    // `MineVocabulary::place()` validates `section_id` against the reader's
    // PERSONAL board — so every real section 422s, and the unsectioned bucket
    // (`section_id: null`) SUCCEEDS while writing a personal row nobody else on
    // the board can see. `space_id` is asserted too: without it the server
    // reorders the task's HOME board and answers 200 (`board-dnd.js:76-85`).
    const fetching = answering(200, { success: true, completed: false });
    const edit = editFor(42, [], { surface: 'board', spaceId: 13 });

    await edit.onMove(10);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/42/move');
    expect(JSON.parse(String(init.body))).toEqual({ section_id: 10, at: 'end', space_id: 13 });
    expect(init.headers).not.toHaveProperty('X-Offline-Queue');
  });

  it('on a board the unsectioned bucket takes the board endpoint too — the SILENT case', async () => {
    const fetching = answering(200, { success: true, completed: false });
    const edit = editFor(42, [], { surface: 'board', spaceId: 13 });

    await edit.onMove(null);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/42/move');
    expect(JSON.parse(String(init.body))).toEqual({ section_id: null, at: 'end', space_id: 13 });
  });

  it('reads completed back off the board endpoint the same way — one read-back serves the fork', async () => {
    answering(200, { success: true, completed: true });
    const edit = editFor(42, [], { surface: 'board', spaceId: 13 });

    expect(await edit.onMove(11)).toEqual({ ok: true, completed: true });
  });
});

describe('onField', () => {
  it('posts {field_id, value} with no base and no offline header', async () => {
    const fetching = answering(200, { success: true, custom_fields: [] });
    const edit = editFor(42);

    await edit.onField(9, '1,5');

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/42/fields');
    expect(JSON.parse(String(init.body))).toEqual({ field_id: 9, value: '1,5' });
    expect(init.headers).not.toHaveProperty('X-Offline-Queue');
  });

  it('reads the endpoint’s own normalised answer for THIS field out of the custom_fields list — "1,5" stored as "1.5"', async () => {
    answering(200, { success: true, custom_fields: [{ id: 9, value: '1.5' }, { id: 3, value: 'unrelated' }] });
    const edit = editFor(42);

    const result = await edit.onField(9, '1,5');

    expect(result).toEqual({ ok: true, value: '1.5' });
  });

  it('answers value: undefined when the field is missing from the reply — the caller keeps the value it sent', async () => {
    answering(200, { success: true, custom_fields: [] });
    const edit = editFor(42);

    const result = await edit.onField(9, 'typed');

    expect(result).toEqual({ ok: true, value: undefined });
  });

  it('reads a refusal', async () => {
    answering(422, { success: false, error: 'That field no longer exists.' });
    const edit = editFor(42);

    const result = await edit.onField(9, 'x');

    expect(result).toEqual({ ok: false, error: 'That field no longer exists.' });
  });
});

describe('onLabels', () => {
  it('posts {label_ids}, the WHOLE set, no base, no offline header', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42);

    await edit.onLabels([1, 2, 3]);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/42/labels');
    expect(JSON.parse(String(init.body))).toEqual({ label_ids: [1, 2, 3] });
    expect(init.headers).not.toHaveProperty('X-Offline-Queue');
  });

  it('posts an empty array to clear every label', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42);

    await edit.onLabels([]);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ label_ids: [] });
  });

  // ⚠️ ONE MENU PRESS, TWO WHOLE-SET REPLACES. `MineLabelMenu` hands back the
  // UNION — a Tier A component has no transport and must not learn there are
  // two endpoints behind it — so the split by vocabulary happens here.
  it('splits the union: the reader’s own ids to /mine/items/{id}/labels, the rest to the board endpoint', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42, [{ id: 90 }, { id: 91 }]);

    const result = await edit.onLabels([1, 90, 2]);

    expect(fetching).toHaveBeenCalledTimes(2);

    const bodies = new Map(
      (fetching.mock.calls as unknown as [string, RequestInit][]).map(([url, init]) => [url, JSON.parse(String(init.body))])
    );

    expect(bodies.get('/items/42/labels')).toEqual({ label_ids: [1, 2] });
    expect(bodies.get('/mine/items/42/labels')).toEqual({ mine_label_ids: [90] });
    expect(result).toEqual({ ok: true });
  });

  // Each endpoint REPLACES a whole set, so an unchanged one is a no-op —
  // cheaper than keeping a shadow copy of what was last sent to work out
  // which half moved.
  it('still sends both when only a board label moved, so a cleared personal set is really cleared', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42, [{ id: 90 }]);

    await edit.onLabels([1]);

    const urls = (fetching.mock.calls as unknown as [string, RequestInit][]).map(([url]) => url).sort();

    expect(urls).toEqual(['/items/42/labels', '/mine/items/42/labels']);
    expect(JSON.parse(String((fetching.mock.calls as unknown as [string, RequestInit][]).find(([url]) => url.startsWith('/mine'))![1].body))).toEqual({ mine_label_ids: [] });
  });

  // ⚠️ AND THIS IS WHY `onLabels` NEEDS NO SURFACE BRANCH. `mineLabels` ships
  // `[]` on a board (`MineWire`'s own board props), so the personal write is
  // already dropped by the vocabulary guard below — a second guard on the
  // surface would state the same rule twice and let the two drift. Asserted as
  // a board placement rather than argued for in a comment.
  it('on a board writes ONLY the board endpoint, because the server ships no personal vocabulary there', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42, [], { surface: 'board', spaceId: 13 });

    await edit.onLabels([1, 2]);

    expect(fetching).toHaveBeenCalledTimes(1);
    expect((fetching.mock.calls as unknown as [string, RequestInit][])[0][0]).toBe('/items/42/labels');
  });

  // Most readers, most days: no personal vocabulary at all, and the hook
  // behaves exactly as it did before personal labels existed.
  it('sends one write when the reader has no personal labels', async () => {
    const fetching = answering(200, { success: true });

    await editFor(42).onLabels([1, 2]);

    expect(fetching).toHaveBeenCalledTimes(1);
    expect((fetching.mock.calls[0] as unknown as [string, RequestInit])[0]).toBe('/items/42/labels');
  });

  it('reports the first refusal, so a half-landed press does not read as saved', async () => {
    answering(422, { success: false, error: 'That label is gone.' });
    const edit = editFor(42, [{ id: 90 }]);

    expect(await edit.onLabels([90])).toEqual({ ok: false, error: 'That label is gone.' });
  });
});

describe('every write shares the CSRF/content-type headers write.ts already proves', () => {
  it('sends the CSRF token read from the page’s own meta tag', async () => {
    const fetching = answering(200, { success: true });
    const edit = editFor(42);

    await edit.onAssign(5);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(init.headers).toMatchObject({ 'X-CSRF-TOKEN': 'test-token', Accept: 'application/json' });
  });
});
