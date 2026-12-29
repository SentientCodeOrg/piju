/**
 * The `+` menu's data on the web: the modal's own `GET /{space}/quick-add` (which space, and when), the
 * offline refusal of Attachment, files added and removed, and the sequential upload after a create.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { upload } = vi.hoisted(() => ({ upload: vi.fn() }));

vi.mock('../../../write', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../write')>()), upload }));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../seams', () => ({ flash }));

import { extrasPayload, NO_EXTRAS, quickCreateChoicesFrom, type QuickCreateExtras } from '../quickCreateExtras';
import { attachHeldFiles, useQuickCreateFields } from '../useQuickCreateFields';

const answer = {
  success: true,
  sections: [{ id: 3, name: 'Doing', is_done: false }, { id: 4, name: 'Done', is_done: true }],
  labels: [{ id: 5, name: 'Urgent', color: '#f00' }],
  users: [{ id: 8, name: 'Ada', username: 'ada' }],
};

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ json: () => Promise.resolve(answer) });
  vi.stubGlobal('fetch', fetchMock);
  upload.mockReset();
  flash.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function setUp(input: Partial<Parameters<typeof useQuickCreateFields>[0]> = {}) {
  const onChange = vi.fn();
  const view = renderHook((props: Partial<Parameters<typeof useQuickCreateFields>[0]>) =>
    useQuickCreateFields({ open: true, picked: null, spaces: [{ id: '7', name: 'My tasks' }, { id: '9', name: 'Marketing' }], pageSpaceId: 4, extras: NO_EXTRAS, onChange, ...props }), { initialProps: input });

  return { ...view, onChange };
}

describe('quickCreateChoicesFrom', () => {
  it('reads the modal\'s answer, calling the wire\'s `users` people, and tolerates rubbish', () => {
    expect(quickCreateChoicesFrom(answer)).toEqual({
      sections: [{ id: 3, name: 'Doing', is_done: false }, { id: 4, name: 'Done', is_done: true }],
      labels: [{ id: 5, name: 'Urgent', color: '#f00' }],
      people: [{ id: 8, name: 'Ada', username: 'ada' }],
      known: true,
    });
    // Nothing to read is a failed read, not an empty space: it must not clear a valid assignee.
    expect(quickCreateChoicesFrom(null)).toEqual({ sections: [], labels: [], people: [], known: false });
    expect(quickCreateChoicesFrom({ message: 'Forbidden' }).known).toBe(false);
    expect(quickCreateChoicesFrom({ sections: 'x', labels: [null, 4] })).toEqual({ sections: [], labels: [], people: [], known: true });
  });
});

describe('extrasPayload', () => {
  it('names the keys quick add\'s payloadFor() writes, and nothing for an empty draft', () => {
    expect(extrasPayload(undefined)).toEqual({});
    expect(extrasPayload(NO_EXTRAS)).toEqual({});
    expect(extrasPayload({ ...NO_EXTRAS, sectionId: '3', labelIds: ['5', '6'], assigneeId: '8', repeat: 'yearly' })).toEqual({
      section_id: 3, label_ids: [5, 6], assigned_to: 8, repeat: { frequency: 'yearly', interval: 1 },
    });
  });
});

describe('useQuickCreateFields', () => {
  it('is absent while the popover is closed or has no draft', () => {
    expect(setUp({ open: false }).result.current).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setUp({ extras: undefined }).result.current).toBeUndefined();
  });

  it('reads nothing until the `+` is opened, then the default space\'s vocabulary — the chip list\'s first row', async () => {
    const { result } = setUp({ picked: null });

    expect(fetchMock).not.toHaveBeenCalled();
    act(() => result.current?.onOpenMenu?.());

    expect(result.current?.choices).toEqual({ sections: [], labels: [], people: [], known: false });
    await waitFor(() => expect(result.current?.choices?.known).toBe(true));

    expect(fetchMock).toHaveBeenCalledWith('/7/quick-add', expect.objectContaining({ method: 'GET' }));
    expect(result.current?.choices?.sections).toHaveLength(2);
    expect(result.current?.choices?.people[0]).toMatchObject({ id: 8, name: 'Ada' });
  });

  it('follows the chip: another space is another request, and its own answer', async () => {
    const { result, rerender } = setUp({ picked: null });

    act(() => result.current?.onOpenMenu?.());
    await waitFor(() => expect(result.current?.choices?.known).toBe(true));
    rerender({ picked: '9' });

    expect(result.current?.choices?.known).toBe(false);
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/9/quick-add', expect.anything()));
  });

  it('a refused or dead read stays unknown (never "known and empty"), keeps the assignee, and the next `+` press asks again', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: () => Promise.resolve({ message: 'Server Error' }) });
    const assignee = { ...NO_EXTRAS, assigneeId: '99' };
    const { result, onChange } = setUp({ extras: assignee });

    act(() => result.current?.onOpenMenu?.());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(result.current?.choices?.known).toBe(false);
    expect(onChange).not.toHaveBeenCalled();

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    act(() => result.current?.onOpenMenu?.());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    expect(result.current?.choices?.known).toBe(false);
    expect(onChange).not.toHaveBeenCalled();

    act(() => result.current?.onOpenMenu?.());
    await waitFor(() => expect(result.current?.choices?.known).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // Known now, and 99 is nobody in it: only now is it cleared.
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ assigneeId: null }));
  });

  it('uses the page\'s own space where there is no chip', async () => {
    const { result } = setUp({ spaces: null });

    act(() => result.current?.onOpenMenu?.());
    await waitFor(() => expect(result.current?.choices?.known).toBe(true));
    expect(fetchMock).toHaveBeenCalledWith('/4/quick-add', expect.anything());
  });

  it('names no vocabulary for a My tasks that does not exist yet, and asks for nothing', () => {
    const { result } = setUp({ spaces: [{ id: 'personal', name: 'My tasks' }] });

    expect(result.current?.choices).toEqual({ sections: [], labels: [], people: [], known: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offers no vocabulary when no space can be named at all', () => {
    expect(setUp({ spaces: null, pageSpaceId: null }).result.current?.choices).toBeNull();
  });

  it('a failed read is an empty list that is NOT known — the box goes on working, and asks again on the next press', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    const { result } = setUp();

    act(() => result.current?.onOpenMenu?.());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(result.current?.choices).toEqual({ sections: [], labels: [], people: [], known: false });
  });

  it('adds files to the draft with keys, and removes one by key', () => {
    const { result, onChange } = setUp();
    const file = new File(['x'], 'brief.pdf');

    act(() => result.current?.onAddFiles([file]));

    const added = (onChange.mock.calls[0][0] as (was: QuickCreateExtras) => Partial<QuickCreateExtras>)(NO_EXTRAS);

    expect(added.files).toEqual([{ key: expect.any(String), name: 'brief.pdf', file }]);

    act(() => result.current?.onRemoveFile?.('k1'));

    const kept = (onChange.mock.calls[1][0] as (was: QuickCreateExtras) => Partial<QuickCreateExtras>)({ ...NO_EXTRAS, files: [{ key: 'k1', name: 'a' }, { key: 'k2', name: 'b' }] });

    expect(kept.files).toEqual([{ key: 'k2', name: 'b' }]);
  });

  it('keeps an assignee who belongs to the space\'s people, clears one who does not, and never while they load', async () => {
    const { result, onChange, rerender } = setUp({ extras: { ...NO_EXTRAS, assigneeId: '8' } });

    act(() => result.current?.onOpenMenu?.());
    // Still loading: nothing is decided.
    expect(onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current?.choices?.known).toBe(true));
    expect(onChange).not.toHaveBeenCalled();

    // Another space, whose people do not include 8: the list reloads (empty, not the old one) and the assignee goes.
    fetchMock.mockResolvedValue({ json: () => Promise.resolve({ ...answer, users: [{ id: 9, name: 'Bob' }] }) });
    rerender({ picked: '9', extras: { ...NO_EXTRAS, assigneeId: '8' } });
    expect(result.current?.choices?.people).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current?.choices?.people).toEqual([{ id: 9, name: 'Bob', username: undefined }]));
    expect(onChange).toHaveBeenCalledWith({ assigneeId: null });
  });

  it('lists only the page\'s space\'s people on a space page (no chip)', async () => {
    fetchMock.mockResolvedValue({ json: () => Promise.resolve({ ...answer, users: [{ id: 3, name: 'Cy' }] }) });
    const { result } = setUp({ spaces: null, extras: { ...NO_EXTRAS, assigneeId: '3' } });

    act(() => result.current?.onOpenMenu?.());
    await waitFor(() => expect(result.current?.choices?.known).toBe(true));
    expect(fetchMock).toHaveBeenCalledWith('/4/quick-add', expect.anything());
    expect(result.current?.choices?.people.map((one) => one.id)).toEqual([3]);
    expect(result.current?.assigneeId).toBe('3');
  });

  it('disables Attachment offline and enables it again on reconnect', () => {
    const { result } = setUp();

    expect(result.current?.attachDisabled).toBe(false);

    act(() => window.dispatchEvent(new Event('offline')));
    expect(result.current?.attachDisabled).toBe(true);

    act(() => window.dispatchEvent(new Event('online')));
    expect(result.current?.attachDisabled).toBe(false);
  });
});

describe('attachHeldFiles', () => {
  const held = (name: string) => ({ key: name, name, file: new File(['x'], name) });

  it('posts each file to the new task in turn, and reports a refusal by file name', async () => {
    upload.mockResolvedValueOnce({ kind: 'ok', body: {} }).mockResolvedValueOnce({ kind: 'refused', error: 'Too big', body: {} });

    attachHeldFiles(91, [held('a.txt'), held('b.txt')]);
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));

    expect(upload.mock.calls[0][0]).toBe('/items/91/attachments');
    expect((upload.mock.calls[0][1] as FormData).get('file')).toBeInstanceOf(File);
    await waitFor(() => expect(flash).toHaveBeenCalledWith('b.txt: Too big', 'danger'));
    expect(flash).toHaveBeenCalledTimes(1);
  });

  it('with no task id (a queued create) says no file could go, and posts nothing', () => {
    attachHeldFiles(null, [held('a.txt')]);

    expect(upload).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith('quick_add_files_none', 'danger');
  });

  it('is silent with no files', () => {
    attachHeldFiles(null, []);

    expect(flash).not.toHaveBeenCalled();
  });
});
