/**
 * `useSettingsForm` — the transport every settings tab and both hosts share.
 * `fetch` is stubbed per test, the way `Usage.test.tsx` stubs the picker
 * lookup, because this hook is the one thing under test that talks to the
 * network at all.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts, patchDraft, readDraft, readMoved } from '../drafts';
import { useSettingsForm, type SettingsAnswer } from '../useSettingsForm';

function jsonResponse(body: unknown, init: { status?: number; statusText?: string } = {}) {
  return {
    status: init.status ?? 200,
    statusText: init.statusText ?? 'OK',
    json: () => Promise.resolve(body),
  };
}

function textResponse(init: { status: number; statusText: string }) {
  return {
    status: init.status,
    statusText: init.statusText,
    json: () => Promise.reject(new Error('not json')),
  };
}

beforeEach(() => {
  clearAllDrafts();
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a successful save', () => {
  it('posts the CSRF token, the panel header and a Laravel-shaped body, and clears the draft', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({
        tab: 'account-goals',
        initial: { daily_goal: 3, notify: true, archived: false, tags: ['red', 'blue'], note: null },
        action: '/account/goals',
      })
    );

    act(() => {
      result.current.setData('daily_goal', 9);
    });

    let answer: SettingsAnswer | undefined;

    await act(async () => {
      answer = await result.current.submit();
    });

    expect(answer).toEqual({ ok: true, message: 'Saved.' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];

    expect(url).toBe('/account/goals');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toEqual({
      'X-Tasks-Panel': '1',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-TOKEN': 'the-csrf-token',
    });

    const body = init.body as FormData;

    expect(body.get('daily_goal')).toBe('9');
    expect(body.get('notify')).toBe('1');
    expect(body.get('archived')).toBe('0');
    expect(body.getAll('tags[]')).toEqual(['red', 'blue']);
    // null is skipped entirely, not sent as the string "null".
    expect(body.has('note')).toBe(false);

    // A successful `ok` answer clears the tab's own draft.
    expect(readDraft('account-goals')).toBeUndefined();
    expect(result.current.errors).toEqual({});
  });

  it('appends a multipart extra on top of the values', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-profile', initial: { name: 'Alice' }, action: '/account/profile' })
    );

    const extra = new FormData();
    extra.append('avatar', 'a-file-stand-in');

    await act(async () => {
      await result.current.submit(extra);
    });

    const body = fetchMock.mock.calls[0][1].body as FormData;

    expect(body.get('name')).toBe('Alice');
    expect(body.get('avatar')).toBe('a-file-stand-in');
  });

  it('spoofs a DELETE with Laravel\'s own _method field, still as a POST', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: null }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-security', initial: {}, action: '/account/devices/9', method: 'delete' })
    );

    await act(async () => {
      await result.current.submit();
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = init.body as FormData;

    expect(init.method).toBe('POST');
    expect(body.get('_method')).toBe('DELETE');
  });
});

describe('a 422 refusal', () => {
  it('flattens errors to one message per field and answers ok:false, without touching the draft', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          error: 'The daily goal field is required.',
          message: 'The daily goal field is required.',
          errors: { daily_goal: ['The daily goal field is required.', 'A second message nobody sees.'] },
        },
        { status: 422, statusText: 'Unprocessable Content' }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-goals', initial: { daily_goal: null }, action: '/account/goals' })
    );

    act(() => {
      result.current.setData('daily_goal', null);
    });

    let answer: SettingsAnswer | undefined;

    await act(async () => {
      answer = await result.current.submit();
    });

    expect(answer?.ok).toBe(false);
    expect(result.current.errors).toEqual({ daily_goal: 'The daily goal field is required.' });
    // A refused save keeps the half-typed draft rather than dropping it.
    expect(readDraft('account-goals')).toEqual({ daily_goal: null });
  });
});

describe('a lapsed session', () => {
  it.each([401, 419])('sends a %i to /login rather than answering a failed save', async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(textResponse({ status, statusText: 'Unauthorized' }));
    vi.stubGlobal('fetch', fetchMock);

    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { assign }, writable: true });

    const onAnswer = vi.fn();
    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-profile', initial: { name: 'Alice' }, action: '/account/profile', onAnswer })
    );

    await act(async () => {
      await result.current.submit();
    });

    expect(assign).toHaveBeenCalledWith('/login');
    // Not painted as a failure: onAnswer is not told about this one.
    expect(onAnswer).not.toHaveBeenCalled();
  });
});

describe('a 403', () => {
  it('answers with the status text alone, discarding whatever JSON body came with it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ok: true, message: 'not really' }, { status: 403, statusText: 'Forbidden' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-security', initial: {}, action: '/account/security' })
    );

    let answer: SettingsAnswer | undefined;

    await act(async () => {
      answer = await result.current.submit();
    });

    expect(answer).toEqual({ ok: false, message: 'Forbidden' });
  });
});

describe('a non-JSON body', () => {
  it('answers with the status text, the same as a 403', async () => {
    const fetchMock = vi.fn().mockResolvedValue(textResponse({ status: 500, statusText: 'Internal Server Error' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-security', initial: {}, action: '/account/security' })
    );

    let answer: SettingsAnswer | undefined;

    await act(async () => {
      answer = await result.current.submit();
    });

    expect(answer).toEqual({ ok: false, message: 'Internal Server Error' });
  });
});

describe('a network failure', () => {
  it('answers ok:false rather than letting the rejection escape, and resets processing', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const onAnswer = vi.fn();
    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-profile', initial: { name: 'Alice' }, action: '/account/profile', onAnswer })
    );

    let answer: SettingsAnswer | undefined;

    await act(async () => {
      answer = await result.current.submit();
    });

    expect(answer).toEqual({ ok: false, message: expect.any(String), status: 'danger' });
    expect(result.current.processing).toBe(false);
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(answer);
  });

  it('uses the given failed label over the English fallback', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { name: 'Alice' },
        action: '/account/profile',
        labels: { failed: 'That tab could not be loaded.' },
      })
    );

    let answer: SettingsAnswer | undefined;

    await act(async () => {
      answer = await result.current.submit();
    });

    expect(answer).toEqual({ ok: false, message: 'That tab could not be loaded.', status: 'danger' });
  });
});

describe('processing', () => {
  it('is true only while the request is in flight', async () => {
    let resolveFetch!: (value: unknown) => void;
    const fetchMock = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-profile', initial: { name: 'Alice' }, action: '/account/profile' })
    );

    expect(result.current.processing).toBe(false);

    let submitted!: Promise<unknown>;

    act(() => {
      submitted = result.current.submit();
    });

    await waitFor(() => expect(result.current.processing).toBe(true));

    await act(async () => {
      resolveFetch(jsonResponse({ ok: true, message: null }));
      await submitted;
    });

    expect(result.current.processing).toBe(false);
  });
});

describe('the draft', () => {
  it('seeds a new mount of the same tab from what an earlier one left behind', () => {
    const first = renderHook(() =>
      useSettingsForm({ tab: 'account-appearance', initial: { theme: 'system' }, action: '/account/appearance' })
    );

    act(() => {
      first.result.current.setData('theme', 'dark');
    });

    first.unmount();

    const second = renderHook(() =>
      useSettingsForm({ tab: 'account-appearance', initial: { theme: 'system' }, action: '/account/appearance' })
    );

    expect(second.result.current.values).toEqual({ theme: 'dark' });
  });

  it('does not leak across two different tabs', () => {
    const a = renderHook(() =>
      useSettingsForm({ tab: 'account-profile', initial: { name: 'a' }, action: '/account/profile' })
    );

    act(() => {
      a.result.current.setData('name', 'Alice');
    });

    const b = renderHook(() =>
      useSettingsForm({ tab: 'account-security', initial: { two_factor: false }, action: '/account/security' })
    );

    expect(b.result.current.values).toEqual({ two_factor: false });
  });
});

/**
 * ⚠️ THE COLD CASE: NOTHING MOUNTED, NO DRAFT. `patchDraft()` reaches a
 * mounted form through its listener and a stored draft through the map; a tab
 * the reader has never opened has neither, and that is the state most readers
 * are in when the time-zone bar's consent moves `users.timezone`. The props
 * this hook is then handed can predate the consent — a dialog cache hit from
 * before it, a prefetched or history-restored page object, a Blade document
 * the bar was pressed on — and seeding from them alone had the reader's next
 * Save post the old zone straight back over the consent, silently.
 */
describe('a field the server moved while this tab was not mounted', () => {
  it('seeds a first mount from the ORIGINAL props plus what the server moved', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    const { result } = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { full_name: 'Ada', timezone: 'Europe/Rome' },
        action: '/account/profile',
      })
    );

    expect(result.current.values).toEqual({ full_name: 'Ada', timezone: 'Asia/Tokyo' });
  });

  // ⚠️ IT LAYS OVER, IT DOES NOT REPLACE. The record holds one field; every
  // other value still comes from the props this mount was handed, so nothing
  // stale can be resurrected through it.
  it('takes every other field from the props it was handed', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    const { result } = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { full_name: 'Ada Lovelace', email: 'ada@piju.test', timezone: 'Europe/Rome' },
        action: '/account/profile',
      })
    );

    expect(result.current.values).toEqual({
      full_name: 'Ada Lovelace',
      email: 'ada@piju.test',
      timezone: 'Asia/Tokyo',
    });
  });

  it('ignores a field this form does not have, rather than smuggling it into the body', () => {
    patchDraft('account-goals', { timezone: 'Asia/Tokyo' });

    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-goals', initial: { daily_goal: 3 }, action: '/account/goals' })
    );

    expect(result.current.values).toEqual({ daily_goal: 3 });
  });

  it('is already in a draft, so a draft still wins as the whole form', () => {
    const first = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { full_name: 'Ada', timezone: 'Europe/Rome' },
        action: '/account/profile',
      })
    );

    act(() => {
      first.result.current.setData('full_name', 'Half-typed name');
    });

    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });
    first.unmount();

    const second = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { full_name: 'Ada', timezone: 'Europe/Rome' },
        action: '/account/profile',
      })
    );

    expect(second.result.current.values).toEqual({ full_name: 'Half-typed name', timezone: 'Asia/Tokyo' });
  });

  // ⚠️ RESET IS ABOUT THE READER'S TYPING, AND THE ROW IS NOT THAT. A Reset
  // that put the rendered zone back would hand the next Save the very revert
  // this exists to stop.
  it('survives a reset', () => {
    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    const { result } = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { full_name: 'Ada', timezone: 'Europe/Rome' },
        action: '/account/profile',
      })
    );

    act(() => {
      result.current.setData('full_name', 'Half-typed name');
    });

    act(() => {
      result.current.reset();
    });

    expect(result.current.values).toEqual({ full_name: 'Ada', timezone: 'Asia/Tokyo' });
  });

  // ⚠️ AND A SUCCESSFUL SAVE IS WHAT ENDS IT. That write posted the field
  // itself, from values at least as new; keeping the record past it would let
  // it override a FRESHER value the next mount is seeded with.
  it('is dropped by a save that landed, so a later mount reads the fresh props', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    const { result, unmount } = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { full_name: 'Ada', timezone: 'Europe/Rome' },
        action: '/account/profile',
      })
    );

    await act(async () => {
      await result.current.submit();
    });

    expect(readMoved('account-profile')).toBeUndefined();

    unmount();

    const later = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { full_name: 'Ada', timezone: 'Europe/Paris' },
        action: '/account/profile',
      })
    );

    expect(later.result.current.values).toEqual({ full_name: 'Ada', timezone: 'Europe/Paris' });
  });

  it('is left alone by a save the server answered `ok: false` for', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: false, message: 'That did not save.' }));
    vi.stubGlobal('fetch', fetchMock);

    patchDraft('account-profile', { timezone: 'Asia/Tokyo' });

    const { result } = renderHook(() =>
      useSettingsForm({
        tab: 'account-profile',
        initial: { full_name: 'Ada', timezone: 'Europe/Rome' },
        action: '/account/profile',
      })
    );

    await act(async () => {
      await result.current.submit();
    });

    expect(readMoved('account-profile')).toEqual({ timezone: 'Asia/Tokyo' });
  });
});

describe('reset', () => {
  it('restores the initial values and clears the draft', () => {
    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-goals', initial: { daily_goal: 3 }, action: '/account/goals' })
    );

    act(() => {
      result.current.setData('daily_goal', 9);
    });

    expect(readDraft('account-goals')).toEqual({ daily_goal: 9 });

    act(() => {
      result.current.reset();
    });

    expect(result.current.values).toEqual({ daily_goal: 3 });
    expect(result.current.errors).toEqual({});
    expect(readDraft('account-goals')).toBeUndefined();
  });
});

describe('onAnswer', () => {
  it('is called with every answer that is not the lapsed-session redirect', async () => {
    const onAnswer = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, message: 'Saved.' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useSettingsForm({ tab: 'account-profile', initial: { name: 'Alice' }, action: '/account/profile', onAnswer })
    );

    await act(async () => {
      await result.current.submit();
    });

    expect(onAnswer).toHaveBeenCalledWith({ ok: true, message: 'Saved.' });
  });
});
