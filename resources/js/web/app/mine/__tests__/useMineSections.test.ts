/**
 * `useMineSections` — the Tier B half of `/mine`'s section-heading port
 * (stage 2). Every write asserts the exact URL and body it sends, never
 * merely that a call happened — the lead's own instruction, after a prior
 * round of this migration shipped 29 defects under a green suite that
 * asserted clicks rather than payloads.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

const { confirmThen, flash, enableDrag } = vi.hoisted(() => ({ confirmThen: vi.fn(), flash: vi.fn(), enableDrag: vi.fn() }));

// ⚠️ `enableDrag` TOO, THOUGH NOTHING HERE DRAGS. This hook now imports its
// order arithmetic from `sectionDrag.ts`, which reaches the engine through the
// same seam — a mock without it fails the import, not a test.
vi.mock('../../../seams', () => ({ confirmThen, flash, enableDrag }));

// ⚠️ `askPrompt` MOCKED HERE TOO — `useMineSections.ts` now imports it
// straight from `chrome/promptStore.ts` (the `window.TasksPrompt` seam this
// hook used to read has landed onto this module import), so a suite that
// wants to drive `addSection`'s ask has to control THIS, not `window`.
const { askPrompt } = vi.hoisted(() => ({ askPrompt: vi.fn() }));

vi.mock('../../../chrome/promptStore', () => ({ askPrompt }));

import { useMineSections } from '../useMineSections';

function ok(body: Record<string, unknown> = { success: true }): { kind: 'ok'; body: Record<string, unknown> } {
  return { kind: 'ok', body };
}

function refused(error: string | null = 'Could not save'): { kind: 'refused'; error: string | null; body: Record<string, unknown> } {
  return { kind: 'refused', error, body: {} };
}

function setUp(spaceId: number | string = 7) {
  const onNeedsRedraw = vi.fn();
  const { result } = renderHook(() => useMineSections({ spaceId, onNeedsRedraw }));

  return { result, onNeedsRedraw };
}

beforeEach(() => {
  window.localStorage.clear();
  post.mockReset();
  confirmThen.mockReset();
  flash.mockReset();

  askPrompt.mockReset();
  // The default every addSection test that omits `name` relies on — the
  // module's own answer, not the native `prompt()` this file no longer calls.
  askPrompt.mockResolvedValue('New section');

  delete (window as unknown as { TasksPrompt?: unknown }).TasksPrompt;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('collapsed — localStorage, defensive parsing, per space', () => {
  it('reads no folds when storage is empty', () => {
    const { result } = setUp();

    expect(result.current.isCollapsed('12')).toBe(false);
  });

  it('a non-JSON stored value is read as no folds, never throws', () => {
    window.localStorage.setItem('app.collapsed.7', 'not json{{{');

    const { result } = setUp();

    expect(result.current.isCollapsed('12')).toBe(false);
  });

  it('a non-array JSON value is read as no folds', () => {
    window.localStorage.setItem('app.collapsed.7', JSON.stringify({ not: 'an array' }));

    const { result } = setUp();

    expect(result.current.isCollapsed('12')).toBe(false);
  });

  it('toggling a section folds it, persists as a JSON array of strings, and is keyed by space', () => {
    const { result } = setUp(7);

    act(() => {
      result.current.onToggleCollapse('12');
    });

    expect(result.current.isCollapsed('12')).toBe(true);
    expect(JSON.parse(window.localStorage.getItem('app.collapsed.7') ?? '[]')).toEqual(['12']);
  });

  it('toggling again unfolds it and removes it from storage', () => {
    const { result } = setUp(7);

    act(() => {
      result.current.onToggleCollapse('12');
    });
    act(() => {
      result.current.onToggleCollapse('12');
    });

    expect(result.current.isCollapsed('12')).toBe(false);
    expect(JSON.parse(window.localStorage.getItem('app.collapsed.7') ?? '[]')).toEqual([]);
  });

  it('a fold made under one space id does not leak into another', () => {
    const a = setUp('a-space');

    act(() => {
      a.result.current.onToggleCollapse('12');
    });

    const b = setUp('b-space');

    expect(b.result.current.isCollapsed('12')).toBe(false);
    expect(window.localStorage.getItem('app.collapsed.a-space')).not.toBeNull();
    expect(window.localStorage.getItem('app.collapsed.b-space')).toBeNull();
  });

  it('setAllCollapsed(ids, true) folds every id given, including the unsectioned bucket\'s empty string', () => {
    const { result } = setUp(7);

    act(() => {
      result.current.setAllCollapsed(['1', '2', ''], true);
    });

    expect(result.current.isCollapsed('1')).toBe(true);
    expect(result.current.isCollapsed('2')).toBe(true);
    expect(result.current.isCollapsed('')).toBe(true);
    expect(JSON.parse(window.localStorage.getItem('app.collapsed.7') ?? '[]').sort()).toEqual(['', '1', '2']);
  });

  it('setAllCollapsed(ids, false) clears every fold', () => {
    const { result } = setUp(7);

    act(() => {
      result.current.setAllCollapsed(['1', '2'], true);
    });
    act(() => {
      result.current.setAllCollapsed(['1', '2'], false);
    });

    expect(result.current.isCollapsed('1')).toBe(false);
    expect(JSON.parse(window.localStorage.getItem('app.collapsed.7') ?? '[]')).toEqual([]);
  });
});

describe('hideEmpty — localStorage \'1\'/\'0\', per space', () => {
  it('defaults to false with nothing stored', () => {
    const { result } = setUp(7);

    expect(result.current.hideEmpty).toBe(false);
  });

  it('reads a stored "1" as true', () => {
    window.localStorage.setItem('app.hideEmpty.7', '1');

    const { result } = setUp(7);

    expect(result.current.hideEmpty).toBe(true);
  });

  it('toggling flips the flag and writes "1"/"0"', () => {
    const { result } = setUp(7);

    act(() => {
      result.current.onToggleHideEmpty();
    });

    expect(result.current.hideEmpty).toBe(true);
    expect(window.localStorage.getItem('app.hideEmpty.7')).toBe('1');

    act(() => {
      result.current.onToggleHideEmpty();
    });

    expect(result.current.hideEmpty).toBe(false);
    expect(window.localStorage.getItem('app.hideEmpty.7')).toBe('0');
  });
});

describe('renameSection — POST /sections/{id}/update {name}', () => {
  it('sends the exact url and body', async () => {
    post.mockResolvedValueOnce(ok());

    const { result } = setUp();

    await act(async () => {
      await result.current.renameSection('12', 'Renamed');
    });

    expect(post).toHaveBeenCalledWith('/sections/12/update', { name: 'Renamed' });
  });

  it('resolves {ok:true} on success', async () => {
    post.mockResolvedValueOnce(ok());

    const { result } = setUp();
    const outcome = await result.current.renameSection('12', 'Renamed');

    expect(outcome).toEqual({ ok: true });
    expect(flash).not.toHaveBeenCalled();
  });

  it('resolves {ok:false} and flashes the server error on refusal', async () => {
    post.mockResolvedValueOnce(refused('Name taken'));

    const { result } = setUp();
    const outcome = await result.current.renameSection('12', 'Renamed');

    expect(outcome).toEqual({ ok: false });
    expect(flash).toHaveBeenCalledWith('Name taken', 'danger');
  });

  it('falls back to save_failed when the server sends no message', async () => {
    post.mockResolvedValueOnce(refused(null));

    const { result } = setUp();

    await result.current.renameSection('12', 'Renamed');

    expect(flash).toHaveBeenCalledWith('save_failed', 'danger');
  });
});

describe('setWipLimit — POST /sections/{id}/limit {limit}, reads body.limit back', () => {
  it('sends the numeric ask', async () => {
    post.mockResolvedValueOnce(ok({ success: true, limit: 5 }));

    const { result } = setUp();

    await result.current.setWipLimit('12', 5);

    expect(post).toHaveBeenCalledWith('/sections/12/limit', { limit: 5 });
  });

  it('sends null for "No limit"', async () => {
    post.mockResolvedValueOnce(ok({ success: true, limit: null }));

    const { result } = setUp();

    await result.current.setWipLimit('12', null);

    expect(post).toHaveBeenCalledWith('/sections/12/limit', { limit: null });
  });

  it('paints the CLAMPED answer, not the ask — the server may have lowered it', async () => {
    post.mockResolvedValueOnce(ok({ success: true, limit: 3 }));

    const { result } = setUp();
    const outcome = await result.current.setWipLimit('12', 999);

    expect(outcome).toEqual({ ok: true, limit: 3 });
  });

  it('falls back to the ask only when the body carries no limit field at all', async () => {
    post.mockResolvedValueOnce(ok({ success: true }));

    const { result } = setUp();
    const outcome = await result.current.setWipLimit('12', 8);

    expect(outcome).toEqual({ ok: true, limit: 8 });
  });

  it('flashes and resolves {ok:false} on refusal', async () => {
    post.mockResolvedValueOnce(refused('Nope'));

    const { result } = setUp();
    const outcome = await result.current.setWipLimit('12', 5);

    expect(outcome).toEqual({ ok: false });
    expect(flash).toHaveBeenCalledWith('Nope', 'danger');
  });
});

describe('addSection — prompt, POST /spaces/{id}/sections, then POST /spaces/{id}/sections/reorder', () => {
  it('cancelling the prompt (the module resolves null) sends no request at all', async () => {
    askPrompt.mockResolvedValue(null);

    const { result, onNeedsRedraw } = setUp();
    const outcome = await result.current.addSection({ anchorSectionId: '2', before: false, orderedSectionIds: ['1', '2', '3'] });

    expect(outcome).toEqual({ ok: false, cancelled: true });
    expect(post).not.toHaveBeenCalled();
    expect(onNeedsRedraw).not.toHaveBeenCalled();
  });

  it('a blank typed name also cancels', async () => {
    askPrompt.mockResolvedValue('   ');

    const { result } = setUp();
    const outcome = await result.current.addSection({ anchorSectionId: '2', before: false, orderedSectionIds: ['1', '2', '3'] });

    expect(outcome).toEqual({ ok: false, cancelled: true });
    expect(post).not.toHaveBeenCalled();
  });

  // ⚠️ THIS IS THE MODULE-NOT-A-GLOBAL GUARD. `window.TasksPrompt` is set
  // here too, with its own `ask` that resolves a DIFFERENT string, precisely
  // so a regression that reads the global again (instead of the imported
  // `askPrompt`) is caught by the wrong name reaching `post`, not merely by
  // an unasserted mock going uncalled.
  it('asks the section name through the imported module, never through window.TasksPrompt', async () => {
    const globalAsk = vi.fn().mockResolvedValue('From the global');

    (window as unknown as { TasksPrompt: unknown }).TasksPrompt = { ask: globalAsk };
    askPrompt.mockResolvedValue('From the module');
    post.mockResolvedValueOnce(ok({ success: true, section_id: 9 })).mockResolvedValueOnce(ok());

    const { result } = setUp(7);

    await result.current.addSection({ anchorSectionId: '2', before: false, orderedSectionIds: ['1', '2', '3'] });

    expect(askPrompt).toHaveBeenCalledWith({
      title: 'section_name_ask',
      label: 'section_name_label',
      value: 'new_section',
      confirm: 'prompt_add',
      icon: 'fa-plus',
    });
    expect(globalAsk).not.toHaveBeenCalled();
    expect(post).toHaveBeenNthCalledWith(1, '/spaces/7/sections', { name: 'From the module', is_done_section: false });
  });

  // ⚠️ AND THIS IS THE NO-NATIVE-BRANCH GUARD — a different mutation than the
  // one above. `window.TasksPrompt` is left ABSENT here (as `beforeEach`
  // leaves it), which is exactly the shape that used to fall through to a
  // `window.prompt(...)` call in this file. That fallback now lives inside
  // `promptStore.ts` itself (see that module's own docblock on why the
  // behaviour is unchanged even with no host mounted); this file calls
  // `askPrompt` unconditionally and never touches `window.prompt` at all.
  it('never falls back to window.prompt() itself — that fallback moved into promptStore', async () => {
    const promptSpy = vi.spyOn(window, 'prompt');

    askPrompt.mockResolvedValue('From the module');
    post.mockResolvedValueOnce(ok({ success: true, section_id: 9 })).mockResolvedValueOnce(ok());

    const { result } = setUp(7);

    await result.current.addSection({ anchorSectionId: '2', before: false, orderedSectionIds: ['1', '2', '3'] });

    expect(promptSpy).not.toHaveBeenCalled();
    expect(post).toHaveBeenNthCalledWith(1, '/spaces/7/sections', { name: 'From the module', is_done_section: false });
  });

  it('creates the section, then reorders it AFTER the anchor', async () => {
    post.mockResolvedValueOnce(ok({ success: true, section_id: 9 })).mockResolvedValueOnce(ok());

    const { result, onNeedsRedraw } = setUp(7);
    const outcome = await result.current.addSection({ anchorSectionId: '2', before: false, orderedSectionIds: ['1', '2', '3'] });

    expect(post).toHaveBeenNthCalledWith(1, '/spaces/7/sections', { name: 'New section', is_done_section: false });
    expect(post).toHaveBeenNthCalledWith(2, '/spaces/7/sections/reorder', { section_ids: [1, 2, 9, 3] });
    expect(outcome).toEqual({ ok: true, sectionId: 9, name: 'New section' });
    expect(onNeedsRedraw).toHaveBeenCalledTimes(1);
  });

  it('reorders it BEFORE the anchor when asked', async () => {
    post.mockResolvedValueOnce(ok({ success: true, section_id: 9 })).mockResolvedValueOnce(ok());

    const { result } = setUp(7);

    await result.current.addSection({ anchorSectionId: '2', before: true, orderedSectionIds: ['1', '2', '3'] });

    expect(post).toHaveBeenNthCalledWith(2, '/spaces/7/sections/reorder', { section_ids: [1, 9, 2, 3] });
  });

  it('drops a non-numeric id (the unsectioned bucket) from the order sent', async () => {
    post.mockResolvedValueOnce(ok({ success: true, section_id: 9 })).mockResolvedValueOnce(ok());

    const { result } = setUp(7);

    await result.current.addSection({ anchorSectionId: '2', before: false, orderedSectionIds: ['', '1', '2', '3'] });

    expect(post).toHaveBeenNthCalledWith(2, '/spaces/7/sections/reorder', { section_ids: [1, 2, 9, 3] });
  });

  it('still redraws when the create succeeds but the reorder is refused — the DOM and the database disagree', async () => {
    post.mockResolvedValueOnce(ok({ success: true, section_id: 9 })).mockResolvedValueOnce(refused('Could not reorder'));

    const { result, onNeedsRedraw } = setUp(7);
    const outcome = await result.current.addSection({ anchorSectionId: '2', before: false, orderedSectionIds: ['1', '2', '3'] });

    expect(outcome).toEqual({ ok: true, sectionId: 9, name: 'New section' });
    expect(flash).toHaveBeenCalledWith('Could not reorder', 'danger');
    expect(onNeedsRedraw).toHaveBeenCalledTimes(1);
  });

  it('never reorders and flashes instead when the create itself is refused', async () => {
    post.mockResolvedValueOnce(refused('Space is full'));

    const { result, onNeedsRedraw } = setUp(7);
    const outcome = await result.current.addSection({ anchorSectionId: '2', before: false, orderedSectionIds: ['1', '2', '3'] });

    expect(post).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ ok: false, cancelled: false, error: 'Space is full' });
    expect(onNeedsRedraw).not.toHaveBeenCalled();
  });
});

describe('deleteSection — confirms first, then POST /sections/{id}/delete {}', () => {
  it('asks the product\'s own confirm, with the danger tone and no request yet', () => {
    const { result } = setUp();

    result.current.deleteSection('12');

    expect(confirmThen).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'delete_section_confirm',
        costs: ['delete_section_cost'],
        confirm: 'delete_go',
        danger: true,
        icon: 'fa-trash',
      })
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('posts only once the reader agrees, and redraws on success', async () => {
    post.mockResolvedValueOnce(ok());

    const { result, onNeedsRedraw } = setUp();

    result.current.deleteSection('12');

    const call = confirmThen.mock.calls[0][0] as { onConfirm: () => void };

    await act(async () => {
      call.onConfirm();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/sections/12/delete', {});
    expect(onNeedsRedraw).toHaveBeenCalledTimes(1);
  });

  it('never posts when the reader does not confirm — this test only proves confirmThen was asked, matching the row above', () => {
    const { result } = setUp();

    result.current.deleteSection('12');

    // confirmThen is mocked, so nothing calls onConfirm on its own.
    expect(post).not.toHaveBeenCalled();
  });

  it('flashes the server error and does not redraw on refusal', async () => {
    post.mockResolvedValueOnce(refused('Cannot delete the last section'));

    const { result, onNeedsRedraw } = setUp();

    result.current.deleteSection('12');

    const call = confirmThen.mock.calls[0][0] as { onConfirm: () => void };

    await act(async () => {
      call.onConfirm();
      await Promise.resolve();
    });

    expect(flash).toHaveBeenCalledWith('Cannot delete the last section', 'danger');
    expect(onNeedsRedraw).not.toHaveBeenCalled();
  });
});

/**
 * The reorder — `list-sections.js:2309-2315`'s own post, and the optimistic
 * order React needs in place of the DOM move vanilla gets for free.
 */
describe('reorderSections — the drop', () => {
  const groups = [
    { key: 'unsectioned', sectionId: null },
    { key: 'section-11', sectionId: '11' },
    { key: 'section-12', sectionId: '12' },
    { key: 'section-13', sectionId: '13' },
  ];

  /** What the list is about to draw, in whatever order the hook is holding. */
  function drawn(result: { current: { orderGroups: <T extends { key: string }>(g: readonly T[]) => T[] } }): string[] {
    return result.current.orderGroups(groups).map((group) => group.key);
  }

  it('posts the real section ids in their new order, bucket dropped', async () => {
    post.mockResolvedValue(ok());

    const { result } = setUp(7);

    await act(async () => {
      result.current.reorderSections({ groups, groupKey: 'section-13', toIndex: 1 });
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledWith('/spaces/7/sections/reorder', { section_ids: [13, 11, 12] });
  });

  it('sends no offline header — this hook is not that call site', async () => {
    post.mockResolvedValue(ok());

    const { result } = setUp();

    await act(async () => {
      result.current.reorderSections({ groups, groupKey: 'section-11', toIndex: 3 });
      await Promise.resolve();
    });

    expect(post.mock.calls[0]).toHaveLength(2);
  });

  it('takes the order before the server answers, and keeps it once it does', async () => {
    let settle: (value: unknown) => void = () => undefined;

    post.mockReturnValue(new Promise((resolve) => { settle = resolve; }));

    const { result, onNeedsRedraw } = setUp();

    act(() => {
      result.current.reorderSections({ groups, groupKey: 'section-13', toIndex: 1 });
    });

    expect(drawn(result)).toEqual(['unsectioned', 'section-13', 'section-11', 'section-12']);

    await act(async () => {
      settle(ok());
      await Promise.resolve();
    });

    // ⚠️ STILL OURS. Clearing it on success would snap the list back to the
    // server's previous order until something reloaded the page.
    expect(drawn(result)).toEqual(['unsectioned', 'section-13', 'section-11', 'section-12']);
    expect(onNeedsRedraw).not.toHaveBeenCalled();
  });

  it('puts the previous order back and says move_failed when the server refuses', async () => {
    post.mockResolvedValue(refused(null));

    const { result } = setUp();

    await act(async () => {
      result.current.reorderSections({ groups, groupKey: 'section-13', toIndex: 1 });
      await Promise.resolve();
    });

    expect(flash).toHaveBeenCalledWith('move_failed', 'danger');
    expect(drawn(result)).toEqual(['unsectioned', 'section-11', 'section-12', 'section-13']);
  });

  it('prefers the servers own words for the refusal', async () => {
    post.mockResolvedValue(refused('That section is gone'));

    const { result } = setUp();

    await act(async () => {
      result.current.reorderSections({ groups, groupKey: 'section-11', toIndex: 3 });
      await Promise.resolve();
    });

    expect(flash).toHaveBeenCalledWith('That section is gone', 'danger');
  });

  // ⚠️ THE REFUSAL LANDS A ROUND TRIP LATE. By then the reader may have moved
  // something else, and putting the old order back would undo a move the
  // server never refused.
  it('does not roll back over a later drop that has already landed', async () => {
    let refuseFirst: (value: unknown) => void = () => undefined;

    post.mockReturnValueOnce(new Promise((resolve) => { refuseFirst = resolve; }));
    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => {
      result.current.reorderSections({ groups, groupKey: 'section-13', toIndex: 1 });
    });

    await act(async () => {
      result.current.reorderSections(
        { groups: result.current.orderGroups(groups), groupKey: 'section-11', toIndex: 0 }
      );
      await Promise.resolve();
    });

    const after = drawn(result);

    await act(async () => {
      refuseFirst(refused());
      await Promise.resolve();
    });

    expect(drawn(result)).toEqual(after);
  });

  it('posts nothing at all for a drop onto a sections own place', async () => {
    const { result } = setUp();

    act(() => {
      result.current.reorderSections({ groups, groupKey: 'section-12', toIndex: 2 });
    });

    expect(post).not.toHaveBeenCalled();
  });

  it('posts nothing when the new order names no real section', async () => {
    const { result } = setUp();

    act(() => {
      result.current.reorderSections({
        groups: [{ key: 'unsectioned', sectionId: null }, { key: 'labels:red', sectionId: null }],
        groupKey: 'labels:red',
        toIndex: 0,
      });
    });

    expect(post).not.toHaveBeenCalled();
  });
});

describe('orderGroups — what the list draws', () => {
  const groups = [
    { key: 'section-11', sectionId: '11' },
    { key: 'section-12', sectionId: '12' },
  ];

  it('is the identity while no drop is standing', () => {
    const { result } = setUp();

    expect(result.current.orderGroups(groups).map((group) => group.key)).toEqual(['section-11', 'section-12']);
  });

  it('never hands back the array it was given, so a caller cannot sort ours', () => {
    const { result } = setUp();

    expect(result.current.orderGroups(groups)).not.toBe(groups);
  });

  // ⚠️ THE SET, NOT THE ORDER. A redraw that brings the same groups back is
  // the server not yet knowing about a move this reader has already made.
  it('ignores a standing order once a redraw brings a different set of groups', async () => {
    post.mockResolvedValue(ok());

    const { result } = setUp();

    await act(async () => {
      result.current.reorderSections({ groups, groupKey: 'section-12', toIndex: 0 });
      await Promise.resolve();
    });

    expect(result.current.orderGroups(groups).map((group) => group.key)).toEqual(['section-12', 'section-11']);

    const redrawn = [...groups, { key: 'section-14', sectionId: '14' }];

    expect(result.current.orderGroups(redrawn).map((group) => group.key)).toEqual([
      'section-11',
      'section-12',
      'section-14',
    ]);
  });
});
