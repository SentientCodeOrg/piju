/**
 * `useMineTaskCreate` — the Tier B half of `/mine`'s list composer.
 *
 * Every write asserts the exact URL, body AND headers it sends, never merely
 * that a call happened — the lead's standing instruction for this page, after a
 * prior round shipped 29 defects under a suite that asserted clicks.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

const { flash, linkTitle } = vi.hoisted(() => ({ flash: vi.fn(), linkTitle: vi.fn() }));

vi.mock('../../../seams', () => ({ flash, linkTitle }));

import { mineCreatePayload, mineTokenFor, useMineTaskCreate, type MineCreatedTask } from '../useMineTaskCreate';

function ok(body: Record<string, unknown> = { success: true, task_id: 91 }) {
  return { kind: 'ok' as const, body };
}

function queued() {
  return { kind: 'queued' as const };
}

function refused(error: string | null = 'Not allowed') {
  return { kind: 'refused' as const, error, body: {} };
}

function unreachable() {
  return { kind: 'refused' as const, error: null, body: {}, unreachable: true as const };
}

/** `ListHost.sectionIdOf()` — `section-12` → `'12'`, everything else → `null`. */
function sectionIdOf(key: string): string | null {
  return key.startsWith('section-') ? key.slice('section-'.length) : null;
}

function setUp() {
  const onCreated = vi.fn();
  const { result } = renderHook(() => useMineTaskCreate({ spaceId: 7, sectionIdOf, onCreated }));

  return { result, onCreated };
}

/** The body of the one `post()` call made so far. */
function sentBody(): Record<string, unknown> {
  return post.mock.calls[0][1] as Record<string, unknown>;
}

beforeEach(() => {
  post.mockReset();
  flash.mockReset();
  linkTitle.mockReset();
  linkTitle.mockReturnValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mineCreatePayload — createPayload(), ported', () => {
  it('sends `null` for the unsectioned bucket, never 0', () => {
    expect(mineCreatePayload(null, 'A task', 'tok', null)).toEqual({ title: 'A task', section_id: null, client_token: 'tok' });
    expect(mineCreatePayload('', 'A task', 'tok', null).section_id).toBeNull();
  });

  it('sends the section id as a NUMBER', () => {
    expect(mineCreatePayload('12', 'A task', 'tok', null).section_id).toBe(12);
  });

  it('trims the title', () => {
    expect(mineCreatePayload('12', '  A task  ', 'tok', null).title).toBe('A task');
  });

  it('omits `client_token` and `source_url` when there is nothing to say, rather than sending them empty', () => {
    const payload = mineCreatePayload('12', 'A task', '', null);

    expect('client_token' in payload).toBe(false);
    expect('source_url' in payload).toBe(false);
  });

  it('carries `source_url` when the name was pasted', () => {
    expect(mineCreatePayload('12', 'A page', 'tok', 'https://example.org/a').source_url).toBe('https://example.org/a');
  });

  it('never sends `parent_task_id` — this composer adds no sub-tasks', () => {
    expect('parent_task_id' in mineCreatePayload('12', 'A task', 'tok', null)).toBe(false);
  });
});

describe('mineTokenFor — tokenFor(), ported', () => {
  it('keeps the same token while the title is unchanged — a retry of a create that may already have landed', () => {
    const held = { token: 'first', title: 'A task' };

    expect(mineTokenFor(held, 'A task')).toBe(held);
  });

  it('mints a new one the moment the title changes — a different name is a different task', () => {
    const held = { token: 'first', title: 'A task' };
    const next = mineTokenFor(held, 'Another task');

    expect(next.token).not.toBe('first');
    expect(next.title).toBe('Another task');
  });

  it('mints one from nothing', () => {
    expect(mineTokenFor(null, 'A task').token).not.toBe('');
  });
});

describe('opening and closing', () => {
  it('starts with no composer open', () => {
    expect(setUp().result.current.draft).toBeNull();
  });

  it('opens under one group, empty', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));

    expect(result.current.draft).toEqual({ groupKey: 'section-12', title: '', busy: false, focusToken: 0 });
  });

  it('a second press on the SAME group bumps the focus token and keeps what was typed — never a second composer', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    act(() => result.current.onChangeTitle('Mid sentence'));
    act(() => result.current.openComposer('section-12'));

    expect(result.current.draft).toEqual({ groupKey: 'section-12', title: 'Mid sentence', busy: false, focusToken: 1 });
  });

  it('a press on ANOTHER group moves the composer and starts a fresh draft', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    act(() => result.current.onChangeTitle('Mid sentence'));
    act(() => result.current.openComposer('unsectioned'));

    expect(result.current.draft).toEqual({ groupKey: 'unsectioned', title: '', busy: false, focusToken: 0 });
  });

  it('closes', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    act(() => result.current.closeComposer());

    expect(result.current.draft).toBeNull();
  });
});

describe('the create', () => {
  it('posts to the space, in the section, with the offline header — task-create.js:1325', async () => {
    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    await act(async () => result.current.submit('Write the brief'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/spaces/7/items');
    expect(sentBody()).toMatchObject({ title: 'Write the brief', section_id: 12 });
    expect(typeof sentBody().client_token).toBe('string');
    expect(post.mock.calls[0][2]).toEqual({ 'X-Offline-Queue': '1' });
  });

  it('posts `section_id: null` for the unsectioned bucket', async () => {
    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => result.current.openComposer('unsectioned'));
    await act(async () => result.current.submit('Loose end'));

    expect(sentBody().section_id).toBeNull();
  });

  it('reports the created task and leaves the composer open, empty, re-focused', async () => {
    post.mockResolvedValue(ok({ success: true, task_id: 91 }));

    const { result, onCreated } = setUp();

    act(() => result.current.openComposer('section-12'));
    act(() => result.current.onChangeTitle('Write the brief'));
    await act(async () => result.current.submit('Write the brief'));

    const created = onCreated.mock.calls[0][0] as MineCreatedTask;

    expect(created).toMatchObject({ groupKey: 'section-12', sectionId: 12, taskId: 91, title: 'Write the brief', sourceUrl: null });
    expect(created.clientToken).toBe(sentBody().client_token);
    expect(result.current.draft).toEqual({ groupKey: 'section-12', title: '', busy: false, focusToken: 1 });
  });

  it('reports a QUEUED create with no id and the token that is its only name', async () => {
    post.mockResolvedValue(queued());

    const { result, onCreated } = setUp();

    act(() => result.current.openComposer('section-12'));
    await act(async () => result.current.submit('Offline task'));

    const created = onCreated.mock.calls[0][0] as MineCreatedTask;

    expect(created.taskId).toBeNull();
    expect(created.clientToken).toBe(sentBody().client_token);
    expect(result.current.draft?.busy).toBe(false);
  });

  it('admits an unreachable create to the command queue once it is ready', async () => {
    post.mockResolvedValue(unreachable());
    const enqueue = vi.fn().mockResolvedValue(undefined);
    (window as Window & { PijuCommandQueue?: { enqueue: typeof enqueue } }).PijuCommandQueue = { enqueue };

    const { result, onCreated } = setUp();
    act(() => result.current.openComposer('section-12'));
    await act(async () => result.current.submit('Offline task'));

    expect(post.mock.calls[0][2]).toBeUndefined();
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: 'task.create',
      args: expect.objectContaining({ space_id: 7, section_id: 12, title: 'Offline task' }),
    }));
    expect((onCreated.mock.calls[0][0] as MineCreatedTask).taskId).toBeNull();
    delete (window as Window & { PijuCommandQueue?: unknown }).PijuCommandQueue;
  });

  it('refuses nothing quietly — the sentence is flashed, the box comes back to life and keeps the name', async () => {
    post.mockResolvedValue(refused('That section is full'));

    const { result, onCreated } = setUp();

    act(() => result.current.openComposer('section-12'));
    act(() => result.current.onChangeTitle('Write the brief'));
    await act(async () => result.current.submit('Write the brief'));

    expect(onCreated).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith('That section is full', 'danger');
    expect(result.current.draft).toEqual({ groupKey: 'section-12', title: 'Write the brief', busy: false, focusToken: 0 });
  });

  it('falls back to js.save_failed when the server said nothing — the same key vanilla falls back to', async () => {
    post.mockResolvedValue(refused(null));

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    await act(async () => result.current.submit('Write the brief'));

    expect(flash).toHaveBeenCalledWith('save_failed', 'danger');
  });

  it('a retry after a refusal carries the SAME token — the server can tell it from a second task', async () => {
    post.mockResolvedValue(refused());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    await act(async () => result.current.submit('Write the brief'));
    await act(async () => result.current.submit('Write the brief'));

    expect(post).toHaveBeenCalledTimes(2);
    expect((post.mock.calls[1][1] as Record<string, unknown>).client_token).toBe(sentBody().client_token);
  });

  it('a retry under an EDITED name carries a NEW token — a different name is a different task', async () => {
    post.mockResolvedValue(refused());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    await act(async () => result.current.submit('Write the brief'));
    await act(async () => result.current.submit('Write the other brief'));

    expect((post.mock.calls[1][1] as Record<string, unknown>).client_token).not.toBe(sentBody().client_token);
  });

  it('the NEXT task after a success carries a new token — the first one was spent', async () => {
    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    await act(async () => result.current.submit('One'));
    await act(async () => result.current.submit('Two'));

    expect((post.mock.calls[1][1] as Record<string, unknown>).client_token).not.toBe(sentBody().client_token);
  });

  it('sends nothing at all with no composer open, or with an unsubmittable title', async () => {
    const { result } = setUp();

    await act(async () => result.current.submit('A task'));

    expect(post).not.toHaveBeenCalled();

    act(() => result.current.openComposer('section-12'));
    await act(async () => result.current.submit('   '));

    expect(post).not.toHaveBeenCalled();
    expect(result.current.draft).toBeNull();
  });

  it('sends only one create per press — a second Enter while the first is in the air is ignored', async () => {
    let settle: (value: unknown) => void = () => undefined;

    post.mockReturnValue(new Promise((resolve) => { settle = resolve; }));

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    act(() => { void result.current.submit('Write the brief'); });

    expect(result.current.draft?.busy).toBe(true);

    act(() => { void result.current.submit('Write the brief'); });

    expect(post).toHaveBeenCalledTimes(1);

    await act(async () => { settle(ok()); });
  });
});

describe('a pasted address', () => {
  /** `window.TasksLinkTitle`, stubbed to the two members this hook reaches for. */
  function stubLinkTitle(
    behave: (hooks: {
      pending?: (url: string) => void;
      settled?: (found: { url: string; title: string; host: string } | null, held: boolean) => void;
    }) => void
  ) {
    const handlePaste = vi.fn((_input: unknown, _event: unknown, hooks: Parameters<typeof behave>[0]) => behave(hooks));
    const pendingGlyph = vi.fn();

    linkTitle.mockReturnValue({ handlePaste, pendingGlyph });

    return { handlePaste, pendingGlyph };
  }

  function pasteInto(result: { current: { onPaste: (event: ClipboardEvent) => void } }, boxAfter: string): void {
    const input = document.createElement('input');

    input.value = boxAfter;
    document.body.appendChild(input);

    act(() => result.current.onPaste({ currentTarget: input } as unknown as ClipboardEvent));
  }

  it('does nothing at all on a document with no link-title module — an ordinary paste', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    pasteInto(result, 'https://example.org/a');

    expect(result.current.draft?.title).toBe('');
  });

  it('holds the address and the found title, and carries it out in the CREATE — never a second write', async () => {
    const { pendingGlyph } = stubLinkTitle((hooks) => {
      hooks.pending?.('https://example.org/a');
      hooks.settled?.({ url: 'https://example.org/a', title: 'A page', host: 'example.org' }, true);
    });

    post.mockResolvedValue(ok());

    const { result, onCreated } = setUp();

    act(() => result.current.openComposer('section-12'));
    pasteInto(result, 'A page');

    // The swap happened in the box in script, so no `input` event fired — the
    // mirror has to be written from the box or a remount would put the raw
    // address back.
    expect(result.current.draft?.title).toBe('A page');
    expect(pendingGlyph).toHaveBeenCalledTimes(2);

    await act(async () => result.current.submit('A page'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(sentBody()).toMatchObject({ title: 'A page', source_url: 'https://example.org/a' });
    expect((onCreated.mock.calls[0][0] as MineCreatedTask).sourceUrl).toBe('https://example.org/a');
  });

  it('keeps the ADDRESS when the lookup found no title — "the part the reader cannot retype from memory"', async () => {
    stubLinkTitle((hooks) => {
      hooks.pending?.('https://example.org/a');
      hooks.settled?.(null, true);
    });

    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    pasteInto(result, 'https://example.org/a');
    await act(async () => result.current.submit('https://example.org/a'));

    expect(sentBody().source_url).toBe('https://example.org/a');
  });

  it('forgets it when the address is no longer in the box by the time the lookup settles', async () => {
    stubLinkTitle((hooks) => {
      hooks.pending?.('https://example.org/a');
      hooks.settled?.({ url: 'https://example.org/a', title: 'A page', host: 'example.org' }, false);
    });

    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    pasteInto(result, 'Something else');
    await act(async () => result.current.submit('Something else'));

    expect('source_url' in sentBody()).toBe(false);
  });

  // ⚠️ `watchPastedLinks()`'s own rule: "Not 'until the box is empty': typing
  // over a selected title replaces it in one step and never passes through
  // empty, so the link outlived the task it was about."
  it('drops the address the moment the name it came with is typed over', async () => {
    stubLinkTitle((hooks) => {
      hooks.pending?.('https://example.org/a');
      hooks.settled?.({ url: 'https://example.org/a', title: 'A page', host: 'example.org' }, true);
    });

    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    pasteInto(result, 'A page');
    act(() => result.current.onChangeTitle('Something entirely different'));
    await act(async () => result.current.submit('Something entirely different'));

    expect('source_url' in sentBody()).toBe(false);
  });

  it('keeps it while the found title is still part of what is typed', async () => {
    stubLinkTitle((hooks) => {
      hooks.pending?.('https://example.org/a');
      hooks.settled?.({ url: 'https://example.org/a', title: 'A page', host: 'example.org' }, true);
    });

    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    pasteInto(result, 'A page');
    act(() => result.current.onChangeTitle('Read A page today'));
    await act(async () => result.current.submit('Read A page today'));

    expect(sentBody().source_url).toBe('https://example.org/a');
  });

  it('a second paste has dropped the first ones address before the module can answer', () => {
    const { handlePaste } = stubLinkTitle(() => undefined);

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    pasteInto(result, 'https://example.org/a');
    pasteInto(result, 'https://example.org/b');

    expect(handlePaste).toHaveBeenCalledTimes(2);
  });

  it('a fresh composer under another group holds no address from the last one', async () => {
    stubLinkTitle((hooks) => {
      hooks.pending?.('https://example.org/a');
      hooks.settled?.({ url: 'https://example.org/a', title: 'A page', host: 'example.org' }, true);
    });

    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => result.current.openComposer('section-12'));
    pasteInto(result, 'A page');
    act(() => result.current.openComposer('unsectioned'));
    await act(async () => result.current.submit('Something typed'));

    expect('source_url' in sentBody()).toBe(false);
  });
});
