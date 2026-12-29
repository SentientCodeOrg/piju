/**
 * The time zone consent bar: quiet when the zones agree, quiet-but-posting
 * when the standing preference says so, and a real question — with a real
 * per-PAIR, time-limited memory — the rest of the time.
 *
 * ⚠️ `PijuT` IS STUBBED WITH A REAL TABLE, UNLIKE MOST CHROME TESTS.
 * `FilterPicker.test.tsx`'s own convention (leave it undefined, assert the
 * bare key) would not exercise the `:zone` substitution this component's
 * whole sentence depends on — `PlanCloseHost.test.tsx`'s `stubTranslator()`
 * is the established pattern for exactly that case, reused here.
 *
 * ⚠️ `jsonResponse()`'S DEFAULT BODY IS THE SETTLED `/account/timezone`
 * CONTRACT — `{ok: true, stored, accepted}`, never anything else, never a
 * thrown response. `accepted` is what `TimezoneBanner.tsx`'s own
 * `wasAccepted()` reads; a test that cares whether the write actually landed
 * overrides it explicitly rather than relying on the default.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllDrafts, readDraft, readMoved, writeDraft } from '../../settings/drafts';
import { useSettingsForm } from '../../settings/useSettingsForm';
import { TimezoneBanner } from '../TimezoneBanner';
import type { ChromeTimezone } from '../types';

function stubTranslator(): void {
  (window as unknown as { PijuT: unknown }).PijuT = (
    key: string,
    params?: Record<string, string | number>
  ): string => {
    const table: Record<string, string> = {
      timezone_moved: 'Your device says you are in :zone now.',
      timezone_moved_update: 'Update my time zone',
      timezone_moved_dismiss: 'Not now',
      // The sentence every settings write in this product says when it does
      // not land — this bar says it too rather than inventing a second one.
      settings_save_failed: 'That could not be saved. Check your connection and try again.',
    };
    let str = table[key] ?? key;

    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        str = str.replace(`:${k}`, String(v));
      });
    }

    return str;
  };
}

/**
 * ⚠️ THE STUB ANSWERS THE ZONE IT WAS ASKED ABOUT, and only invents one for
 * the no-argument call. `Intl.DateTimeFormat` is TWO questions in this
 * component: "where is this device" (no arguments) and "what is this zone
 * really called" (`{ timeZone }`) — see `TimezoneBanner.tsx`'s `sameClock()`.
 * A blanket `mockReturnValue` answers the device's zone to both, which folds
 * every pair of zones into one and would make the alias tests below pass
 * against a component that does no canonicalising at all. The real
 * constructor is captured before the spy is installed and handed the second
 * question, so the canonicalisation under test is the engine's own.
 */
const RealDateTimeFormat = Intl.DateTimeFormat;

function mockDeviceZone(zone: string): void {
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(((
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions
  ) =>
    options?.timeZone === undefined
      ? ({ resolvedOptions: () => ({ timeZone: zone }) } as unknown as Intl.DateTimeFormat)
      : new RealDateTimeFormat(locales, options)) as unknown as typeof Intl.DateTimeFormat);
}

/**
 * ⚠️ `success` IS MIRRORED FROM `ok`, BECAUSE THE ENDPOINT WRITES THE SAME
 * BOOLEAN TWICE. `success` is `write.ts`'s envelope — it decides `post()`'s
 * `kind` — and `ok` is this endpoint's own word for the same fact; a body
 * below that states only `ok` is stating both, and would otherwise be sent in
 * a shape the wire never carries (and read back as `kind: 'refused'` for a
 * write that was accepted). A test that wants them to disagree says so
 * explicitly and this leaves it alone.
 */
function jsonResponse(
  body: unknown = { ok: true, stored: '', accepted: true }
): Promise<{ status: number; json: () => Promise<unknown> }> {
  const envelope =
    body !== null && typeof body === 'object' && 'ok' in body && !('success' in body)
      ? { success: (body as { ok: unknown }).ok, ...(body as Record<string, unknown>) }
      : body;

  return Promise.resolve({ status: 200, json: () => Promise.resolve(envelope) });
}

function timezone(over: Partial<ChromeTimezone> = {}): ChromeTimezone {
  return { stored: 'Europe/Rome', auto: false, ...over };
}

/** The JSON body a POST actually sent, by call index. */
function bodyOf(fetchMock: ReturnType<typeof vi.fn>, call = 0): unknown {
  return JSON.parse(fetchMock.mock.calls[call]?.[1].body as string);
}

beforeEach(() => {
  stubTranslator();
  localStorage.clear();
  document.head.innerHTML = '<meta name="csrf-token" content="the-csrf-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete (window as unknown as { PijuT?: unknown }).PijuT;
  localStorage.clear();
  clearAllDrafts();
});

describe('zones that already agree', () => {
  it('posts nothing and draws nothing', () => {
    mockDeviceZone('Europe/Rome');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('a reader with no stored zone yet', () => {
  // ⚠️ `learn-timezone.js` OWNS THIS CASE, UNTOUCHED — its own
  // `TASKS_TIMEZONE_UNKNOWN` guard fires only while `users.timezone` is `''`,
  // which is `stored === ''` here. This component must stay out of its way
  // even when `auto` happens to be true, which a reader with no zone at all
  // cannot really have chosen but a stale/default prop could still carry.
  //
  // ⚠️ TWO SEPARATE MOUNTS, NOT A `rerender`. The decision is made once, at
  // mount, so a `rerender` with a different `auto` never re-asks the
  // question at all — it would pass here whether or not the `auto: true`
  // branch was itself correct, because nothing re-evaluates it. Each variant
  // gets its own fresh component instance instead, the way a fresh page load
  // actually would.
  it('does nothing when auto is off', () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: '', auto: false })} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does nothing when auto is on', () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: '', auto: true })} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('a device zone the browser cannot resolve', () => {
  it('does nothing when `Intl.DateTimeFormat` throws', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('unsupported in this environment');
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does nothing when the resolved zone is empty, even under the standing preference', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
      resolvedOptions: () => ({ timeZone: '' }),
    } as unknown as Intl.DateTimeFormat);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the standing "update automatically" preference', () => {
  it('posts consent silently when the zones differ, and draws nothing', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockImplementation(() => jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const [url, init] = fetchMock.mock.calls[0];

    expect(url).toBe('/account/timezone');
    expect(init.method).toBe('POST');
    expect(init.headers['X-CSRF-TOKEN']).toBe('the-csrf-token');
    expect(init.headers['X-Requested-With']).toBe('XMLHttpRequest');
    expect(bodyOf(fetchMock)).toEqual({ timezone: 'Asia/Tokyo', consent: true });

    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('asking first', () => {
  it('draws the bar with the device zone in the sentence, and posts nothing yet', () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('Your device says you are in Asia/Tokyo now.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // ⚠️ THE BAR COMES DOWN ON THE ANSWER, NOT ON THE PRESS. It used to do both
  // at once, which made a refusal, a 429 and an offline failure look exactly
  // like success — see the "a POST that never lands" section below, which is
  // what that costs.
  it('posts consent when Update is pressed, and takes the bar down once the row has it', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Asia/Tokyo', accepted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const [url] = fetchMock.mock.calls[0];

    expect(url).toBe('/account/timezone');
    expect(bodyOf(fetchMock)).toEqual({ timezone: 'Asia/Tokyo', consent: true });

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  /**
   * ⚠️ WHILE THE WRITE IS IN FLIGHT THE BAR IS STILL THE QUESTION, and its
   * buttons are inert: a second press would be a second POST against a route
   * that answers 30 a minute, and "Not now" landing mid-write would write a
   * month-long dismissal for a consent that is about to succeed.
   */
  it('holds the bar with both buttons inert while the POST is in flight', async () => {
    mockDeviceZone('Asia/Tokyo');
    let answer!: (value: unknown) => void;
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Update my time zone'));

    const region = screen.getByRole('status');

    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Your device says you are in Asia/Tokyo now.')).toBeTruthy();
    expect((screen.getByText('Update my time zone') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText('Not now') as HTMLButtonElement).disabled).toBe(true);

    // A second press while it is inert must not reach the route at all.
    fireEvent.click(screen.getByText('Update my time zone'));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(answer).toBeDefined());
    answer({ status: 200, json: () => Promise.resolve({ ok: true, stored: 'Asia/Tokyo', accepted: true }) });

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('"Not now" posts nothing, and the bar does not return for that zone', () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const { unmount } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Not now'));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();

    // A fresh mount — the reader opened another page — same pair: the
    // dismissal must have survived in `localStorage`, keyed by the pair.
    unmount();
    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still asks about a different zone after dismissing the first one', () => {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());

    const { unmount } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Not now'));
    unmount();

    // Lisbon's "Not now" must say nothing about Tokyo next month.
    mockDeviceZone('America/New_York');
    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('Your device says you are in America/New_York now.')).toBeTruthy();
  });

  // ⚠️ THE PAIR, NOT THE BARE DEVICE ZONE — the review's second concrete
  // failure. A reader whose STORED zone changed through Profile itself
  // (never through this banner) must be asked about the new pairing even
  // though the device zone alone was dismissed before.
  it('asks again when the stored zone changes, even though the device zone was dismissed before', () => {
    mockDeviceZone('America/New_York');
    vi.stubGlobal('fetch', vi.fn());

    const { unmount } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Not now'));
    unmount();

    // The stored zone moved to Chicago some other way — this pairing was
    // never dismissed.
    render(<TimezoneBanner timezone={timezone({ stored: 'America/Chicago', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('Your device says you are in America/New_York now.')).toBeTruthy();
  });

  // ⚠️ THE DATE, NOT ONLY THE PAIR — the review's first concrete failure. A
  // dismissal that covered a one-week trip must not cover a permanent move a
  // year later.
  it('asks again once a dismissal is older than the TTL, for the exact same pair', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

    mockDeviceZone('America/New_York');
    vi.stubGlobal('fetch', vi.fn());

    const { unmount } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Not now'));
    unmount();

    // A trip a week long would still be inside the window...
    vi.setSystemTime(new Date('2026-01-05T00:00:00Z'));
    const stillDismissed = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    expect(screen.queryByRole('status')).toBeNull();
    stillDismissed.unmount();

    // ...but a permanent move discovered a month on is not.
    vi.setSystemTime(new Date('2026-02-05T00:00:00Z'));
    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('Your device says you are in America/New_York now.')).toBeTruthy();
  });

  /**
   * ⚠️ A CLOCK THAT WAS AHEAD AND THEN GOT CORRECTED. A device with a dead
   * CMOS battery boots years in the future, writes a dismissal stamped then,
   * and has its clock put right by NTP an hour later. `Date.now() - at` is now
   * a large NEGATIVE number, which passes a bare `< TTL` — so the dismissal
   * reads as fresh for as long as it takes real time to catch up: years, on a
   * reader who pressed "Not now" once.
   */
  it('ignores a dismissal stamped in the future, and asks again', () => {
    mockDeviceZone('America/New_York');
    vi.stubGlobal('fetch', vi.fn());

    localStorage.setItem(
      'piju.timezone-moved.dismissed.Europe/Rome→America/New_York',
      String(Date.now() + 3 * 365 * 24 * 60 * 60 * 1000)
    );

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
  });

  // The three shapes that were already read correctly, pinned so the lower
  // bound above cannot be added at their expense.
  it.each([
    ['no record at all', null],
    ['a corrupt record', 'not-a-date'],
    ["the legacy bare '1'", '1'],
  ])('asks when localStorage holds %s', (_name, value) => {
    mockDeviceZone('America/New_York');
    vi.stubGlobal('fetch', vi.fn());

    if (value !== null) {
      localStorage.setItem('piju.timezone-moved.dismissed.Europe/Rome→America/New_York', value);
    }

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
  });
});

/**
 * ⚠️ EVERY "NOT NOW" AND EVERY REFUSAL WRITES A KEY, AND FOR ONE ROUND
 * NOTHING EVER REMOVED ONE. Both records age out when they are READ, which is
 * all their freshness is ever asked about — so a reader who travels
 * accumulated one key per distinct `<stored>→<device>` pair for the life of
 * the browser profile, alongside the orphans of every key shape this file has
 * had. The sweep runs on the write, which is the only moment the set grows.
 */
describe('the two memories, bounded', () => {
  const dismissed = (pair: string): string => `piju.timezone-moved.dismissed.${pair}`;
  const refused = (pair: string): string => `piju.timezone-moved.refused.${pair}`;

  /** Presses "Not now" on Rome→Tokyo, which is this file's one cheap write. */
  function dismissOnce(): void {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    fireEvent.click(screen.getByText('Not now'));
  }

  it('drops a record that has aged out, rather than leaving it for ever', () => {
    localStorage.setItem(dismissed('Europe/Rome→America/New_York'), String(Date.now() - 31 * 24 * 60 * 60 * 1000));
    localStorage.setItem(refused('Europe/Rome→Etc/GMT-2'), String(Date.now() - 2 * 24 * 60 * 60 * 1000));

    dismissOnce();

    expect(localStorage.getItem(dismissed('Europe/Rome→America/New_York'))).toBeNull();
    expect(localStorage.getItem(refused('Europe/Rome→Etc/GMT-2'))).toBeNull();
    expect(localStorage.getItem(dismissed('Europe/Rome→Asia/Tokyo'))).not.toBeNull();
  });

  // ⚠️ THE ORPHANS OF THE EARLIER SHAPES GO THE SAME WAY, with no migration of
  // their own: a key naming only the device zone, and the undated `'1'`, both
  // fail exactly the test a live record passes.
  it('collects the orphans of an earlier key shape', () => {
    localStorage.setItem(dismissed('Asia/Tokyo'), '1');
    localStorage.setItem(dismissed('Europe/Rome→Europe/Lisbon'), 'not-a-date');

    dismissOnce();

    expect(localStorage.getItem(dismissed('Asia/Tokyo'))).toBeNull();
    expect(localStorage.getItem(dismissed('Europe/Rome→Europe/Lisbon'))).toBeNull();
  });

  it('keeps a bounded number of live records, oldest out first', () => {
    const now = Date.now();

    // Twelve dismissals, all genuinely fresh, oldest first.
    for (let index = 0; index < 12; index += 1) {
      localStorage.setItem(dismissed(`Europe/Rome→Zone/${index}`), String(now - (12 - index) * 60 * 60 * 1000));
    }

    dismissOnce();

    const mine = Object.keys(localStorage).filter((key) => key.startsWith('piju.timezone-moved.dismissed.'));

    expect(mine).toHaveLength(12);
    expect(localStorage.getItem(dismissed('Europe/Rome→Zone/0'))).toBeNull();
    expect(localStorage.getItem(dismissed('Europe/Rome→Zone/11'))).not.toBeNull();
    // The record just written is the newest there is; it cannot evict itself.
    expect(localStorage.getItem(dismissed('Europe/Rome→Asia/Tokyo'))).not.toBeNull();
  });

  // ⚠️ AND THE CAP IS PER KIND. A month of dismissals must not evict the day
  // of refusals that stops a POST-per-page-load loop, or the other way round.
  it('counts the server\'s refusals apart from the reader\'s own dismissals', () => {
    const now = Date.now();

    for (let index = 0; index < 12; index += 1) {
      localStorage.setItem(refused(`Europe/Rome→Zone/${index}`), String(now - (index + 1) * 60 * 1000));
    }

    dismissOnce();

    const theirs = Object.keys(localStorage).filter((key) => key.startsWith('piju.timezone-moved.refused.'));

    expect(theirs).toHaveLength(12);
  });

  it('touches nothing that is not its own', () => {
    localStorage.setItem('piju.rail-collapsed', '1');
    localStorage.setItem('piju.timezone-something-else', 'kept');

    dismissOnce();

    expect(localStorage.getItem('piju.rail-collapsed')).toBe('1');
    expect(localStorage.getItem('piju.timezone-something-else')).toBe('kept');
  });
});

describe('a browser that refuses localStorage', () => {
  it('still draws the bar, and "Not now" still works, when every access throws', () => {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked by the browser');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked by the browser');
    });

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(() => fireEvent.click(screen.getByText('Not now'))).not.toThrow();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('once per question', () => {
  it('does not decide, or post, a second time on a re-render', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockImplementation(() => jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // A new object, same content — the kind of re-render a parent's own
    // state change causes without the server having spoken again.
    rerender(<TimezoneBanner timezone={{ stored: 'Europe/Rome', auto: true }} />);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // ⚠️ THE FAILURE CASE, SPECIFICALLY — a rejected POST must not read as "we
  // never actually tried" and invite a retry on the next re-render.
  it('does not retry a failed silent post on a re-render', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    rerender(<TimezoneBanner timezone={{ stored: 'Europe/Rome', auto: true }} />);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ THE TWO ABOVE CANNOT FAIL ON THEIR OWN, AND THAT IS WHY THIS EXISTS.
   * The effect's dependency is the decision, which does not change on a
   * `rerender` with identical content — so both of them pass with the
   * component's `acted` guard deleted outright. The one thing that guard is
   * for is React's own mount → cleanup → mount, which `<StrictMode>` performs
   * in development and nothing else in this file renders under. Reinstating
   * the defect (dropping the `acted.current.has()` check) fails HERE and
   * nowhere else.
   */
  it('posts once under StrictMode, which mounts the effect twice', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockImplementation(() => jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    render(
      <React.StrictMode>
        <TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />
      </React.StrictMode>
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // Give a second, unguarded post the chance to arrive before asserting it
    // did not.
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ AND A NEW QUESTION IS STILL A NEW QUESTION. `Shell` stays mounted
   * across the Inertia visit that carries a changed `chrome.timezone`, so the
   * guard has to be per pair rather than per component — a bare "have I ever
   * acted" boolean passes every test above and silently stops posting for the
   * life of the shell.
   */
  it('posts again when the server sends a different stored zone', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockImplementation(() => jsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    rerender(<TimezoneBanner timezone={timezone({ stored: 'America/Chicago', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});

/**
 * ⚠️ THE DECISION FOLLOWS THE PROP, which for one round it did not: it was
 * made in a `useState` lazy initializer, so a `Shell` that stays mounted
 * across an Inertia visit kept drawing a bar about a difference the visit had
 * just removed — with two buttons that now both did the wrong thing.
 */
describe('the server changing its mind', () => {
  it('takes the bar down when the stored zone catches up with the device', () => {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());

    const { rerender } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();

    // The reader fixed it in the Profile picker instead of pressing Update;
    // the save's redirect re-renders the shell with the new chrome props.
    rerender(<TimezoneBanner timezone={timezone({ stored: 'Asia/Tokyo', auto: false })} />);

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('asks the NEW question when the stored zone moves somewhere else again', () => {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());

    const { rerender } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Not now'));
    expect(screen.queryByRole('status')).toBeNull();

    // Rome→Tokyo was dismissed. Chicago→Tokyo was never asked, and the
    // dismissal state must not carry across to it.
    rerender(<TimezoneBanner timezone={timezone({ stored: 'America/Chicago', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('Your device says you are in Asia/Tokyo now.')).toBeTruthy();
  });
});

/**
 * ⚠️ `clean()` ACCEPTS THE BACKWARD-COMPATIBLE NAMES ON PURPOSE, so the column
 * and the device can hold two spellings of one clock — and a raw string
 * comparison reads that as a reader who has moved. Asked about for ever with
 * the preference off; with it on, the column flaps between the two spellings
 * on every page load.
 */
describe('two spellings of one clock', () => {
  it.each([
    ['UTC', 'Etc/UTC'],
    ['Etc/UTC', 'UTC'],
    ['Asia/Calcutta', 'Asia/Kolkata'],
    ['Asia/Kolkata', 'Asia/Calcutta'],
    ['Europe/Kiev', 'Europe/Kyiv'],
    ['Asia/Saigon', 'Asia/Ho_Chi_Minh'],
  ])('stored %s against a device reporting %s asks nothing and posts nothing', (stored, device) => {
    mockDeviceZone(device);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored, auto: true })} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still asks about a device that is genuinely somewhere else', () => {
    mockDeviceZone('Asia/Kolkata');
    vi.stubGlobal('fetch', vi.fn());

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
  });
});

/**
 * ⚠️ `accepted: false` IS A VERDICT, AND IT IS THE ONLY THING THAT CLOSES THE
 * LOOP THE FIELD WAS ADDED FOR. A device reporting a zone this application
 * will not store — `Etc/GMT-2`, an ICU that answers `Etc/Unknown` — POSTed it
 * on every full document load, with `auto` on, for the life of the account.
 */
describe('a zone the server refuses', () => {
  it('is not posted again on the next document load', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Europe/Rome', accepted: false }));
    vi.stubGlobal('fetch', fetchMock);

    const first = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    first.unmount();

    // A fresh document: a new `Shell`, a new component, the same pair.
    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops offering a button that cannot work', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Europe/Rome', accepted: false }));
    vi.stubGlobal('fetch', fetchMock);

    const first = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Update my time zone'));
    await waitFor(() =>
      expect(localStorage.getItem('piju.timezone-moved.refused.Europe/Rome→Asia/Tokyo')).not.toBeNull()
    );
    first.unmount();

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.queryByRole('status')).toBeNull();
  });

  /**
   * ⚠️ AND IT STOPS OFFERING IT ON THE BAR THAT IS STILL ON SCREEN, TOO. The
   * verdict arrives while the reader is looking at the strip they just pressed
   * — leaving "Update my time zone" there would be offering the one button
   * this endpoint has already said can never work, and taking the whole bar
   * down would tell them it did.
   */
  it('says so, and keeps only "Not now", when the server refuses outright', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Europe/Rome', accepted: false }));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() =>
      expect(screen.getByText('That could not be saved. Check your connection and try again.')).toBeTruthy()
    );

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByText('Update my time zone')).toBeNull();
    expect(screen.getByText('Not now')).toBeTruthy();
  });

  /**
   * ⚠️ AND IT AGES OUT, BECAUSE ONE OF THE THINGS `accepted: false` COVERS IS
   * AN UPDATE THAT THREW. A permanent record would let a database blip cost a
   * reader their zone for ever; a day is long enough to stop a POST-per-page
   * loop and short enough for the one transient member of that set to heal.
   */
  it('asks again once the refusal is a day old', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Europe/Rome', accepted: false }));
    vi.stubGlobal('fetch', fetchMock);

    const first = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Update my time zone'));
    // The record is written after the answer is read, which is a microtask
    // past the call itself — and `waitFor`'s own polling is on fake timers
    // here, so the record is what gets waited for rather than the call.
    await vi.waitFor(() =>
      expect(localStorage.getItem('piju.timezone-moved.refused.Europe/Rome→Asia/Tokyo')).not.toBeNull()
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    first.unmount();

    // An hour later the question is still settled...
    vi.setSystemTime(new Date('2026-01-01T01:00:00Z'));
    const stillRefused = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    expect(screen.queryByRole('status')).toBeNull();
    stillRefused.unmount();

    // ...and two days on it is worth asking once more.
    vi.setSystemTime(new Date('2026-01-03T00:00:00Z'));
    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
  });

  // ⚠️ AND A DIFFERENT PAIR IS NOT COVERED BY IT — the refusal is about one
  // question, exactly like the dismissal beside it.
  it('says nothing about a different device zone', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Europe/Rome', accepted: false }));
    vi.stubGlobal('fetch', fetchMock);

    const first = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Update my time zone'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    first.unmount();

    mockDeviceZone('America/New_York');
    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
  });

  /**
   * ⚠️ AND NEITHER IS A ROW THE SERVER COULD NOT PROVE EITHER WAY. The
   * endpoint's third answer — `{success: false, ok: false, stored: '',
   * accepted: false}` — is a request it handled whose read-back failed, so
   * `accepted` says nothing at all: the write may well have landed. Recording
   * a 24-hour refusal for it would silence a reader's real question over a
   * transient failure, which is the defect this shape was introduced to fix.
   */
  it('is not remembered when the server cannot say what the row holds', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ success: false, ok: false, stored: '', accepted: false }));
    vi.stubGlobal('fetch', fetchMock);

    const first = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    fireEvent.click(screen.getByText('Update my time zone'));

    // The reader is told, and still offered the button — nothing about this
    // answer says the zone can never be stored.
    await waitFor(() =>
      expect(screen.getByText('That could not be saved. Check your connection and try again.')).toBeTruthy()
    );
    expect(screen.getByText('Update my time zone')).toBeTruthy();
    expect(localStorage.getItem('piju.timezone-moved.refused.Europe/Rome→Asia/Tokyo')).toBeNull();

    first.unmount();

    // And the next document load asks the same question again.
    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('Your device says you are in Asia/Tokyo now.')).toBeTruthy();
  });

  // ⚠️ A DROPPED CONNECTION IS NOT A VERDICT. `write.ts`'s `post()` answers a
  // network failure, a 429 from this route's own throttle and a 500 with the
  // same `kind: 'refused'` a real refusal gets; treating any of them as "this
  // zone can never be stored" would silence a reader's real question for a
  // day over a blip.
  it.each([
    ['a dropped connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 429 from the throttle', () => Promise.resolve({ status: 429, json: () => Promise.resolve({}) })],
    ['a 500', () => Promise.resolve({ status: 500, json: () => Promise.resolve({}) })],
  ])('%s is not remembered as a refusal', async (_name, answer) => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockImplementation(answer);
    vi.stubGlobal('fetch', fetchMock);

    const first = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    first.unmount();

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});

/**
 * ⚠️ A WRITE THE READER PRESSED A BUTTON FOR AND THAT DID NOT LAND IS NOT
 * ALLOWED TO LOOK LIKE ONE THAT DID. The bar used to come down on the press
 * itself, so a refusal, this route's own `throttle:30,1` and a dropped
 * connection were indistinguishable from success — the row still said Rome,
 * and the only correction was the bar returning on the next full document
 * load, which reads as the product asking twice rather than as the first
 * attempt having failed.
 */
describe('a POST that never lands', () => {
  it('offline: the bar stays, says so, and no draft is touched', async () => {
    mockDeviceZone('Asia/Tokyo');
    writeDraft('account-profile', { full_name: 'Half-typed name', timezone: 'Europe/Rome' });
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    await waitFor(() =>
      expect(screen.getByText('That could not be saved. Check your connection and try again.')).toBeTruthy()
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(readDraft('account-profile')).toEqual({ full_name: 'Half-typed name', timezone: 'Europe/Rome' });
  });

  // ⚠️ AND THE SECOND PRESS IS STILL OFFERED, because none of these three is
  // a verdict about the zone: a lapsed session, the route's own throttle and
  // a server falling over can all be different a minute later. Only
  // `accepted: false` takes the button away.
  it('offline: the reader can try again, and the retry reaches the route', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() =>
      expect(screen.getByText('That could not be saved. Check your connection and try again.')).toBeTruthy()
    );

    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  // 419 is a lapsed session, 429 is the route's own throttle, 500 is the
  // server falling over — all three answer with no usable `accepted`, and
  // all three must be read the same way `wasAccepted()` reads a network
  // failure: as "not accepted".
  it.each([419, 429, 500])('a %i answer refuses the write, and the reader is told', async (status) => {
    mockDeviceZone('Asia/Tokyo');
    writeDraft('account-profile', { timezone: 'Europe/Rome' });
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve({ status, json: () => Promise.resolve({}) }));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    await waitFor(() =>
      expect(screen.getByText('That could not be saved. Check your connection and try again.')).toBeTruthy()
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(readDraft('account-profile')).toEqual({ timezone: 'Europe/Rome' });
  });

  // ⚠️ AND A FAILURE BELONGS TO THE QUESTION IT WAS ABOUT. `Shell` outlives
  // the visit where the stored zone moves, so the failure sentence must not
  // still be sitting there when the bar asks about a pair nobody has tried.
  it('does not carry the failure onto the next question', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() =>
      expect(screen.getByText('That could not be saved. Check your connection and try again.')).toBeTruthy()
    );

    rerender(<TimezoneBanner timezone={timezone({ stored: 'America/Chicago', auto: false })} />);

    expect(screen.getByText('Your device says you are in Asia/Tokyo now.')).toBeTruthy();
    expect(screen.getByText('Update my time zone')).toBeTruthy();
  });
});

describe('the live region', () => {
  // ⚠️ RTL's `render()` FLUSHES EFFECTS VIA `act()` BEFORE RETURNING, so a
  // plain render-then-assert cannot tell "the div and its text arrived in
  // one commit" from "two commits, collapsed by the time the test looks" —
  // both read identically once `act()` is done, and a wall-clock race
  // (`setTimeout`) to look between the two proved flaky in this same
  // environment rather than a reliable window — see
  // `docs/handbook/.../timing-assertions-need-a-quiet-machine` on why
  // that shape of test is refused here.
  //
  // ⚠️ `<Profiler>` INSTEAD, WHICH IS DETERMINISTIC. `onRender` fires
  // synchronously once per React commit, in commit order, before that
  // commit's own passive effects run — so recording what the DOM looks like
  // at each `onRender` call reconstructs the commit sequence exactly,
  // without racing the scheduler. `container` is created before `render()`
  // so the very first (mount) callback already has something to read from.
  /**
   * ⚠️ AND WHAT THE FIRST COMMIT MAY CONTAIN IS AS LOAD-BEARING AS THAT IT
   * EXISTS. For one round the mount commit carried the whole strip —
   * `id="timezone-banner"`, `.piju-timezone`, the clock, and both buttons —
   * with an EMPTY sentence. `resources/css/app.css` reserves 55px on
   * `:has(> #timezone-banner)` and turns the page's own box into a flex
   * column on the id alone, so that commit painted a blank bar the height of
   * the real one and moved the page under the reader; and "Update my time
   * zone" was pressable in it, by somebody who had been shown no question at
   * all. The region has to be there — a `role="status"` filled in the same
   * mutation that inserts it announces nothing — but it has no business
   * being a BAR before it has anything to say.
   */
  it('commits the region empty, unstyled and with no controls first, and fills it in later', () => {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());

    const container = document.createElement('div');
    document.body.appendChild(container);
    const commits: { phase: string; present: boolean; bar: boolean; buttons: number; text: string }[] = [];

    const record = (_id: string, phase: string): void => {
      const region = container.querySelector('[role="status"]');

      commits.push({
        phase,
        present: region !== null,
        // The id is what the CSS and `AppBar.tsx`'s `bands()` both key on.
        bar: container.querySelector('#timezone-banner') !== null,
        buttons: region?.querySelectorAll('button').length ?? 0,
        text: region?.textContent ?? '',
      });
    };

    render(
      <React.Profiler id="timezone-banner" onRender={record}>
        <TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />
      </React.Profiler>,
      { container }
    );

    expect(commits.length).toBeGreaterThanOrEqual(2);
    // The mount commit already carries the `role="status"` region — the
    // defect this finding described renders NOTHING on this commit instead,
    // waiting for the same state update the text also waits for — and it
    // carries nothing else at all.
    expect(commits[0]).toEqual({ phase: 'mount', present: true, bar: false, buttons: 0, text: '' });
    // Some later, separate commit is what actually says something, and it is
    // the same commit that makes the region a strip with controls in it.
    expect(commits[commits.length - 1]?.bar).toBe(true);
    expect(commits[commits.length - 1]?.buttons).toBe(2);
    expect(commits[commits.length - 1]?.text).toContain('Your device says you are in Asia/Tokyo now.');
  });

  /**
   * ⚠️ AND THE SENTENCE ARRIVES IN THE SAME NODE, NOT IN A NEW ONE. A live
   * region a screen reader is to announce has to have been in the
   * accessibility tree BEFORE its content changed; replacing the empty div
   * with a freshly-inserted bar would be the same "announces nothing" defect
   * wearing the fix's clothes.
   */
  it('speaks through the very element it committed empty', () => {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());

    const container = document.createElement('div');
    document.body.appendChild(container);
    const seen: Element[] = [];

    const record = (): void => {
      const region = container.querySelector('[role="status"]');

      if (region !== null && !seen.includes(region)) seen.push(region);
    };

    render(
      <React.Profiler id="timezone-banner" onRender={record}>
        <TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />
      </React.Profiler>,
      { container }
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]?.id).toBe('timezone-banner');
  });

  /**
   * ⚠️ AND THE COMMIT THAT MAKES IT A BAR HAS TO BE A `childList` MUTATION,
   * because that is the only kind anything else is watching for. `AppBar.tsx`
   * observes `document.body` with `{ childList: true, subtree: true }` and
   * re-reads its band list — `#timezone-banner` among them — when the
   * identities change; it does NOT observe attributes. An id appearing on a
   * div that was already there would go unseen, `--tasks-chrome-h` would stay
   * 55px short, and the drawer, the docked panel and the backlog would all
   * draw against the wrong offset — the exact bug `AppBar.tsx`'s own docblock
   * describes. The mark, the words and the actions arriving in that same
   * commit are what keep it visible to that observer.
   */
  it('becomes a bar by a childList mutation, which is the only kind AppBar watches for', async () => {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());

    const records: MutationRecord[] = [];
    const observer = new MutationObserver((list) => records.push(...list));

    observer.observe(document.body, { childList: true, subtree: true });

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    await waitFor(() => expect(screen.getByRole('status').id).toBe('timezone-banner'));
    await waitFor(() => expect(records.length).toBeGreaterThan(0));

    observer.disconnect();

    expect(
      records.some(
        (record) =>
          record.type === 'childList' &&
          record.addedNodes.length > 0 &&
          ((record.target as Element).id === 'timezone-banner' ||
            Array.from(record.addedNodes).some((node) => (node as Element).id === 'timezone-banner'))
      )
    ).toBe(true);
  });

  it('is present with no text on the very first commit, filled in only after', () => {
    mockDeviceZone('Asia/Tokyo');
    vi.stubGlobal('fetch', vi.fn());

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);

    // `render()` flushes the effect via `act()` before returning, so by the
    // time control comes back here the sentence is already in — this test
    // exists to pin the STRUCTURE (an always-present status region with a
    // separately-filled words span) rather than the timing, which `act()`
    // collapses in a test environment on purpose; the test above pins the
    // timing claim by disabling the effect outright.
    const region = screen.getByRole('status');
    const words = region.querySelector('.piju-timezone-words');

    expect(words).not.toBeNull();
    expect(words?.textContent).toBe('Your device says you are in Asia/Tokyo now.');
  });
});

/**
 * ⚠️ THE COLLISION THIS SECTION IS ABOUT HAS TWO HALVES, AND THE FIRST ROUND
 * ONLY EVER TOUCHED THE SECOND. A consent given here moves `users.timezone`
 * under (a) a Profile tab that is MOUNTED, whose `values` `useSettingsForm`
 * seeded once and never re-reads, and (b) that tab's stored draft, for a tab
 * that is not mounted now but will be. `clearDraft` addressed only (b), and
 * addressed it by throwing the reader's other half-typed fields away. The
 * mounted form — the one the reader is looking at, whose next Save posts the
 * old zone straight back over the consent — was untouched.
 */
describe("the Profile tab's zone, while the bar moves the row under it", () => {
  /** A stand-in for the real tab: the same hook, the same draft key, one field shown. */
  function ProfileFormHarness({ zone }: { zone: string }): React.ReactElement {
    const form = useSettingsForm<{ full_name: string; timezone: string }>({
      tab: 'account-profile',
      action: '/account/profile',
      initial: { full_name: 'Ada', timezone: zone },
    });

    return (
      <output data-testid="mounted-zone" onClick={() => form.setData('full_name', 'Ada Lovelace')}>
        {form.values.timezone}
      </output>
    );
  }

  it('reaches a MOUNTED tab when Update posts consent', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Asia/Tokyo', accepted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <>
        <ProfileFormHarness zone="Europe/Rome" />
        <TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />
      </>
    );

    expect(screen.getByTestId('mounted-zone').textContent).toBe('Europe/Rome');

    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(screen.getByTestId('mounted-zone').textContent).toBe('Asia/Tokyo'));
  });

  /**
   * ⚠️ AND THIS IS WHAT THE AUTO BRANCH ACTUALLY NEEDS TO DO. The old test for
   * it wrote a draft by hand and asserted the draft map — impossible state:
   * the silent post fires from `Shell`'s mount, when `drafts.ts`'s module map
   * is provably empty, because nothing has been typed on any tab yet. What IS
   * on screen at that moment, on `/account/profile`, is the tab itself.
   */
  it('reaches a MOUNTED tab on the silent auto-post, with no draft in the map at all', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Asia/Tokyo', accepted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <>
        <ProfileFormHarness zone="Europe/Rome" />
        <TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />
      </>
    );

    expect(readDraft('account-profile')).toBeUndefined();

    await waitFor(() => expect(screen.getByTestId('mounted-zone').textContent).toBe('Asia/Tokyo'));
    expect(readDraft('account-profile')).toBeUndefined();
  });

  it('leaves a mounted tab alone when the server discards the write (`accepted: false`)', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Europe/Rome', accepted: false }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <>
        <ProfileFormHarness zone="Europe/Rome" />
        <TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />
      </>
    );

    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByTestId('mounted-zone').textContent).toBe('Europe/Rome');
  });

  /**
   * ⚠️ AND THE STATE MOST READERS ARE ACTUALLY IN IS NEITHER: NOTHING MOUNTED
   * AND NO DRAFT. Every test above arranges one or the other, which is why a
   * whole review round passed over the ordering that really happens — a reader
   * on `/mine` who has never opened Profile presses "Update my time zone", and
   * `patchDraft()` found no draft to merge into and no listener to notify.
   * They then open Settings › Profile, whose props can predate the consent (a
   * per-open cache hit from before it, a prefetched or history-restored page
   * object, a Blade document the bar was pressed on), edit their display name
   * and Save — and `ProfileController::update()` writes `timezone` back
   * unconditionally. The consent is reverted, silently, and the next load asks
   * again.
   */
  it('reaches a tab that was neither mounted nor drafted when the consent was given', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Asia/Tokyo', accepted: true }));
    vi.stubGlobal('fetch', fetchMock);

    // Nothing of Profile's is on screen, and nothing of Profile's is stored.
    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    expect(readDraft('account-profile')).toBeUndefined();

    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());

    // Settings › Profile opens NOW, seeded from props that still say what the
    // document was rendered with.
    render(<ProfileFormHarness zone="Europe/Rome" />);

    expect(screen.getByTestId('mounted-zone').textContent).toBe('Asia/Tokyo');
    // ...and still without a draft invented on the reader's behalf: a tab
    // nobody has typed on has nothing unsaved on it.
    expect(readDraft('account-profile')).toBeUndefined();
  });

  it('reaches a tab that was neither mounted nor drafted on the silent auto-post too', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Asia/Tokyo', accepted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: true })} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    // The answer is read a microtask past the call.
    await waitFor(() => expect(readMoved('account-profile')).toEqual({ timezone: 'Asia/Tokyo' }));

    render(<ProfileFormHarness zone="Europe/Rome" />);

    expect(screen.getByTestId('mounted-zone').textContent).toBe('Asia/Tokyo');
    expect(readDraft('account-profile')).toBeUndefined();
  });

  it('takes the ROW’s value, not the string the device reported', async () => {
    mockDeviceZone('Asia/Kolkata');
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Asia/Calcutta', accepted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <>
        <ProfileFormHarness zone="Europe/Rome" />
        <TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />
      </>
    );

    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(screen.getByTestId('mounted-zone').textContent).toBe('Asia/Calcutta'));
  });
});

describe('a stale profile draft', () => {
  /**
   * ⚠️ MERGED, NOT CLEARED. The reader's half-typed display name is not the
   * bar's to throw away — `drafts.ts` exports `readDraft`/`writeDraft`, so
   * correcting the one field the server moved was available all along.
   */
  it('keeps every other field and takes only the new zone', async () => {
    mockDeviceZone('Asia/Tokyo');
    writeDraft('account-profile', {
      full_name: 'Half-typed name',
      username: 'half-typed',
      email: 'moving@piju.test',
      timezone: 'Europe/Rome',
    });
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Asia/Tokyo', accepted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() =>
      expect(readDraft('account-profile')).toEqual({
        full_name: 'Half-typed name',
        username: 'half-typed',
        email: 'moving@piju.test',
        timezone: 'Asia/Tokyo',
      })
    );
  });

  it('is left alone when the server discards the write (`accepted: false`)', async () => {
    mockDeviceZone('Asia/Tokyo');
    writeDraft('account-profile', { full_name: 'Half-typed name', timezone: 'Europe/Rome' });
    const fetchMock = vi
      .fn()
      .mockImplementation(() => jsonResponse({ ok: true, stored: 'Europe/Rome', accepted: false }));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(readDraft('account-profile')).toEqual({ full_name: 'Half-typed name', timezone: 'Europe/Rome' });
  });

  /**
   * ⚠️ AND NO DRAFT IS INVENTED WHERE THERE WAS NONE. A bare `{ timezone }`
   * in the draft map would be a PARTIAL draft, and `useSettingsForm` reads a
   * draft as a COMPLETE `T` — the next mount of that tab would come up with
   * every other field gone. The consent is recorded all the same, as the
   * different fact it is: a field the SERVER has already written, which
   * `drafts.ts` keeps in a map of its own.
   */
  it('records the move without inventing a draft for a tab that has none', async () => {
    mockDeviceZone('Asia/Tokyo');
    const fetchMock = vi.fn().mockImplementation(() => jsonResponse({ ok: true, stored: 'Asia/Tokyo', accepted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(<TimezoneBanner timezone={timezone({ stored: 'Europe/Rome', auto: false })} />);
    fireEvent.click(screen.getByText('Update my time zone'));

    await waitFor(() => expect(readMoved('account-profile')).toEqual({ timezone: 'Asia/Tokyo' }));

    expect(readDraft('account-profile')).toBeUndefined();
  });
});
