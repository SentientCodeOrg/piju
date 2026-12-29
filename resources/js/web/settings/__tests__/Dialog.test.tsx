/**
 * `Dialog.tsx` — the transport between `App\Services\SettingsDialog::props()`
 * and the Tier A `SettingsDialog`. `fetch` is stubbed per test, the way
 * `useSettingsForm.test.ts` stubs it.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React, { lazy } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SettingsAnswer } from '../answers';
import { TABS, type SettingsTabContainerProps, type SettingsTabRegistry } from '../tabs/index';

/**
 * ⚠️ THE REGISTRY IS STUBBED, AND HAS TO BE. `../tabs/index` holds the nine
 * real containers since the flip, and each of them narrows `props` with a
 * typed cast against the shape ITS controller builds — handed the `{}` these
 * transport tests stub `fetch` with, they read fields of `undefined` and
 * throw. This file is about the transport (what is fetched, when, and what
 * reaches the container), so the container is one node that records the
 * props it was given; `Profile.test.tsx` and its eight siblings are where
 * the real ones are exercised.
 *
 * `account-security` is deliberately LEFT OUT of the stub, so the
 * unknown-tab `Notice` still has a tab to be unknown for.
 */
const seen: { props: unknown; highlight?: string }[] = [];

/**
 * The `onAnswer` the container was mounted with most recently — captured,
 * not `vi.hoisted`, the same way `seen` above is not: nothing reads it until
 * a test calls it from inside an `it()`, by which point this whole module
 * has long finished evaluating, so the ordinary TDZ concern `profileLoader`
 * below needs `vi.hoisted` for does not apply here. Lets the cache tests
 * simulate a tab's own write answering `ok: true` without needing a real
 * form in the stubbed container.
 */
let lastOnAnswer: ((answer: SettingsAnswer) => void) | undefined;

/**
 * ⚠️ `TAB_LOADERS` IS STUBBED TOO, AND IT IS NOT DECORATION. `Dialog.tsx`
 * starts the tab's chunk beside its JSON fetch through this map — a mock of
 * `../tabs/index` that omitted it would make `load()` read a property of
 * `undefined` on every fetch in this file. It is a `vi.fn` rather than a bare
 * function so the "beside, not after" rule can be asserted below.
 */
const { profileLoader } = vi.hoisted(() => ({ profileLoader: vi.fn(() => Promise.resolve({})) }));

vi.mock('../tabs/index', () => ({
  TABS: {
    'account-profile': ({ props, highlight, onAnswer }: SettingsTabContainerProps): React.ReactElement => {
      seen.push({ props, highlight });
      lastOnAnswer = onAnswer;

      return <p data-testid="profile-tab">{highlight ?? 'no highlight'}</p>;
    },
  },
  TAB_LOADERS: { 'account-profile': profileLoader },
}));

// `@inertiajs/react`'s `router` is stubbed the way `answers.test.ts` stubs
// it — `handleOpenInPage`'s Inertia-host branch (finding 6) calls
// `router.visit`, never a bare import of the real thing.
const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit } }));

import { clearAllDrafts, readDraft, writeDraft } from '../drafts';
import { forgetSettingsOpen, openSettings, readSettingsOpen } from '../open';
import { Dialog, closeAndRestore, type SettingsDialogBlob } from '../Dialog';

function jsonResponse(body: unknown, init: { status?: number } = {}): { ok: boolean; status: number; json: () => Promise<unknown> } {
  const status = init.status ?? 200;

  return { ok: status < 400, status, json: () => Promise.resolve(body) };
}

/**
 * Lets a manually-resolved/rejected `fetch` promise's own `.then`/`.catch`
 * chain (response → `.json()` → payload, each its own microtask hop) run to
 * completion before the next assertion — a macrotask boundary always comes
 * after every microtask already queued. Used by the stale-response-guard
 * tests below (B1), which hold a fetch open and settle it by hand.
 */
async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const LABELS = {
  searchLabel: 'Search settings',
  searchPlaceholder: 'Search settings',
  noHits: 'No settings found.',
  close: 'Close',
  openInPage: 'Open in page',
  loading: 'Loading…',
  failed: 'Could not load this tab.',
  retry: 'Retry',
  back: 'Back',
  unavailable: 'Not available yet.',
};

function blob(overrides: Partial<SettingsDialogBlob> = {}): SettingsDialogBlob {
  return {
    sections: [{ key: 'account', label: 'Account' }],
    tabs: [
      {
        key: 'account-profile',
        section: 'account',
        label: 'Profile',
        icon: 'fas fa-user',
        title: 'Profile',
        dateline: 'Member since 2024',
        path: '/account/profile',
      },
      {
        key: 'account-security',
        section: 'account',
        label: 'Security',
        icon: 'fas fa-lock',
        title: 'Security',
        dateline: '',
        path: '/account/security',
      },
    ],
    index: [],
    labels: LABELS,
    ...overrides,
  };
}

beforeEach(() => {
  forgetSettingsOpen();
  clearAllDrafts();
  seen.length = 0;
  lastOnAnswer = undefined;
  visit.mockClear();
  profileLoader.mockClear();
  profileLoader.mockImplementation(() => Promise.resolve({}));
});

afterEach(() => {
  forgetSettingsOpen();
  clearAllDrafts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loading the open tab', () => {
  it('fetches it on mount, with the panel headers and Accept: json', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ hello: 'world' }));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/account/profile');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toEqual({
      'X-Tasks-Panel': '1',
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'application/json',
    });

    // And the fetched payload is what the container is mounted with.
    expect(await screen.findByTestId('profile-tab')).toBeTruthy();
    expect(seen.at(-1)?.props).toEqual({ hello: 'world' });
  });

  it('sends an expired session to /login rather than drawing a failure', async () => {
    openSettings('account-profile');

    const assign = vi.fn();
    Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign } });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ status: 401, ok: false, json: () => Promise.reject(new Error('no body')) })
    );

    render(<Dialog settings={blob()} host="blade" />);

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'));
    expect(screen.queryByText('Could not load this tab.')).toBeNull();
  });

  it('draws the failed state and retries the same request on Retry', async () => {
    openSettings('account-profile');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ status: 500, ok: false, json: () => Promise.reject(new Error('x')) })
      .mockResolvedValueOnce(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);

    expect(await screen.findByText('Could not load this tab.')).toBeTruthy();

    fireEvent.click(screen.getByText('Retry'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/account/profile');
  });

  it('renders the not-available notice for a tab with no container, and never mounts one', async () => {
    openSettings('account-security');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);

    expect(await screen.findByText('Not available yet.')).toBeTruthy();
    expect(seen).toEqual([]);
  });

  it('renders it for a tab this reader has not got either, with no fetch at all', async () => {
    openSettings('account-nonexistent');

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);

    expect(await screen.findByText('Not available yet.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('selecting a tab', () => {
  it('re-fetches for the tab already open when the query differs — the calendar-tab case', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    const withHit = blob({
      index: [
        {
          kind: 'tab',
          tab: 'account-profile',
          query: 'section=photo',
          anchor: 'profile-photo',
          label: 'Photo',
          hint: 'Upload a picture.',
          where: 'Account',
        },
      ],
    });

    render(<Dialog settings={withHit} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByPlaceholderText('Search settings'), { target: { value: 'photo' } });
    fireEvent.click(screen.getByText('Photo'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    expect(fetchMock.mock.calls[1]?.[0]).toBe('/account/profile?section=photo');
    expect(readSettingsOpen()).toEqual({ tab: 'account-profile', anchor: 'profile-photo' });

    // ⚠️ AND THE ANCHOR REACHES THE CONTAINER, which is the whole point of
    // carrying it: the hit said "Photo", so the photo block is the one toned.
    await waitFor(() => expect(screen.getByTestId('profile-tab').textContent).toBe('profile-photo'));
    expect(seen.at(-1)?.highlight).toBe('profile-photo');
  });

  it('hands the container no highlight when the tab was opened without one', async () => {
    openSettings('account-profile');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    render(<Dialog settings={blob()} host="blade" />);

    expect(await screen.findByTestId('profile-tab')).toBeTruthy();
    expect(seen.at(-1)?.highlight).toBeUndefined();
  });

  it('drops the last hit\'s anchor on a plain rail click, so it cannot tone the next tab', async () => {
    openSettings('account-profile', 'profile-photo');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    render(<Dialog settings={blob()} host="blade" />);

    await waitFor(() => expect(screen.getByTestId('profile-tab').textContent).toBe('profile-photo'));

    // Away — the head now says Security, so 'Profile' below is the rail row
    // and nothing else on screen.
    fireEvent.click(screen.getByText('Security'));
    expect(readSettingsOpen()).toEqual({ tab: 'account-security' });

    // And back, by the rail rather than by a search hit: no anchor this time.
    fireEvent.click(screen.getByText('Profile'));

    await waitFor(() => expect(screen.getByTestId('profile-tab').textContent).toBe('no highlight'));
    expect(seen.at(-1)?.highlight).toBeUndefined();
  });

  it('a plain rail click opens and fetches the other tab', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByText('Security'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/account/security');
    expect(readSettingsOpen()).toEqual({ tab: 'account-security' });
  });
});

describe('leaving the dialog', () => {
  it('a page hit in search closes/restores and navigates there', async () => {
    openSettings('account-profile');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    const assign = vi.fn();
    Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign } });

    const withPage = blob({
      index: [{ kind: 'page', href: '/workspace#plan', label: 'Plan', hint: 'Seats and limits.', where: 'Collaboration › Plan' }],
    });

    render(<Dialog settings={withPage} host="blade" />);
    await waitFor(() => expect(screen.getByPlaceholderText('Search settings')).toBeTruthy());

    fireEvent.change(screen.getByPlaceholderText('Search settings'), { target: { value: 'plan' } });
    fireEvent.click(screen.getByText('Plan'));

    expect(assign).toHaveBeenCalledWith('/workspace#plan');
    expect(readSettingsOpen()).toEqual({ tab: null });
  });

  // Work surfaces page 14 fix batch, Half 2 of "search finds Plan but does
  // not scroll": `/workspace` and its six siblings are Inertia screens now
  // (`Chrome::REACT`'s own note), so a page hit takes the same `router.visit`
  // branch `handleOpenInPage` already does, never a bare `location.assign` —
  // and the anchor `href` still carries (Half 1) is scrolled to by hand once
  // the visit's `onSuccess` fires, through `scrollToAnchor`.
  it('a page hit in search on the Inertia host uses router.visit, never a bare location.assign, and scrolls to the anchor once it is already there', async () => {
    openSettings('account-profile');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    const assign = vi.fn();
    Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign } });

    const withPage = blob({
      index: [
        { kind: 'page', href: '/workspace#workspace-plan', label: 'Plan', hint: 'Seats and limits.', where: 'Collaboration › Plan' },
      ],
    });

    render(<Dialog settings={withPage} host="inertia" />);
    await waitFor(() => expect(screen.getByPlaceholderText('Search settings')).toBeTruthy());

    // The destination heading, already in the document — the common case:
    // by the time `onSuccess` fires, `GeneralView`'s own tree has already
    // committed.
    const heading = document.createElement('h2');
    heading.id = 'workspace-plan';
    const scrollIntoView = vi.fn();
    heading.scrollIntoView = scrollIntoView;
    document.body.appendChild(heading);

    fireEvent.change(screen.getByPlaceholderText('Search settings'), { target: { value: 'plan' } });
    fireEvent.click(screen.getByText('Plan'));

    expect(assign).not.toHaveBeenCalled();
    expect(visit).toHaveBeenCalledWith('/workspace', expect.objectContaining({ onSuccess: expect.any(Function) }));
    expect(readSettingsOpen()).toEqual({ tab: null });
    expect(scrollIntoView).not.toHaveBeenCalled();

    // `router.visit` is stubbed — nothing calls `onSuccess` on its own here,
    // the same way `answers.test.ts` fires a stubbed `router.visit`'s own
    // callback by hand.
    const onSuccess = visit.mock.calls[0]?.[1]?.onSuccess as (() => void) | undefined;
    onSuccess?.();

    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    document.body.removeChild(heading);
  });

  it('...and scrolls to the anchor once it renders, when it is not there the moment onSuccess fires', async () => {
    openSettings('account-profile');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, assign: vi.fn() },
    });

    const withPage = blob({
      index: [
        { kind: 'page', href: '/workspace#workspace-plan', label: 'Plan', hint: 'Seats and limits.', where: 'Collaboration › Plan' },
      ],
    });

    render(<Dialog settings={withPage} host="inertia" />);
    await waitFor(() => expect(screen.getByPlaceholderText('Search settings')).toBeTruthy());

    fireEvent.change(screen.getByPlaceholderText('Search settings'), { target: { value: 'plan' } });
    fireEvent.click(screen.getByText('Plan'));

    const onSuccess = visit.mock.calls[0]?.[1]?.onSuccess as (() => void) | undefined;

    // The screen `router.visit` swapped in is still rendering — a lazy
    // route chunk, say — so the id is not in the document the moment
    // `onSuccess` fires.
    onSuccess?.();
    expect(document.getElementById('workspace-plan')).toBeNull();

    const heading = document.createElement('h2');
    heading.id = 'workspace-plan';
    const scrollIntoView = vi.fn();
    heading.scrollIntoView = scrollIntoView;
    document.body.appendChild(heading);

    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));

    document.body.removeChild(heading);
  });

  it('"open in page" on the Blade host full-loads the current tab\'s own path and closes/restores', async () => {
    openSettings('account-profile');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    const assign = vi.fn();
    Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign } });

    render(<Dialog settings={blob()} host="blade" />);
    await waitFor(() => expect(screen.getByText('Open in page')).toBeTruthy());

    fireEvent.click(screen.getByText('Open in page'));

    expect(assign).toHaveBeenCalledWith('/account/profile');
    expect(visit).not.toHaveBeenCalled();
    expect(readSettingsOpen()).toEqual({ tab: null });
  });

  // Finding 6: all nine tab paths are Inertia screens (`Chrome::REACT`), so
  // the Inertia host swaps the screen in place rather than tearing the
  // persistent shell down for a full load.
  it('"open in page" on the Inertia host uses router.visit, and never a bare location.assign', async () => {
    openSettings('account-profile');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    const assign = vi.fn();
    Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign } });

    render(<Dialog settings={blob()} host="inertia" />);
    await waitFor(() => expect(screen.getByText('Open in page')).toBeTruthy());

    fireEvent.click(screen.getByText('Open in page'));

    expect(visit).toHaveBeenCalledWith('/account/profile');
    expect(assign).not.toHaveBeenCalled();
    expect(readSettingsOpen()).toEqual({ tab: null });
  });

  it('the close button closes the store and clears only Appearance\'s own drafts — another tab\'s survives', async () => {
    writeDraft('account-security', { note: 'half typed' });
    writeDraft('account-appearance', { theme: 'dark' });
    writeDraft('account-appearance-reset', {});
    openSettings('account-profile');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    render(<Dialog settings={blob()} host="blade" />);
    // Icon-only now: the label is the control's accessible name, not its text.
    await waitFor(() => expect(screen.getByLabelText('Close')).toBeTruthy());

    fireEvent.click(screen.getByLabelText('Close'));

    expect(readSettingsOpen()).toEqual({ tab: null });
    expect(readDraft('account-security')).toEqual({ note: 'half typed' });
    expect(readDraft('account-appearance')).toBeUndefined();
    expect(readDraft('account-appearance-reset')).toBeUndefined();
  });
});

describe('closeAndRestore', () => {
  it('closes the store and clears only Appearance\'s own drafts, with no dialog mounted — a non-appearance draft survives', () => {
    writeDraft('account-profile', { a: 1 });
    writeDraft('account-appearance', { theme: 'dark' });
    writeDraft('account-appearance-reset', {});
    openSettings('account-profile');

    closeAndRestore();

    expect(readSettingsOpen()).toEqual({ tab: null });
    expect(readDraft('account-profile')).toEqual({ a: 1 });
    expect(readDraft('account-appearance')).toBeUndefined();
    expect(readDraft('account-appearance-reset')).toBeUndefined();
  });
});

describe('the icon mapping', () => {
  it('turns each tab\'s Font Awesome class string into an <i> element', async () => {
    openSettings('account-profile');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    const { container } = render(<Dialog settings={blob()} host="blade" />);

    await waitFor(() => expect(container.querySelector('i.fas.fa-user')).toBeTruthy());
    expect(container.querySelector('i.fas.fa-lock')).toBeTruthy();
  });
});

describe('the narrow layout', () => {
  it('wide (the default): never shows a back control', async () => {
    openSettings('account-profile');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    render(<Dialog settings={blob()} host="blade" />);

    await screen.findByTestId('profile-tab');
    expect(screen.queryByText('Back')).toBeNull();
  });

  it('narrow: the pane shows with a back control once the open tab has loaded', async () => {
    openSettings('account-profile');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

    render(<Dialog settings={blob()} host="blade" narrow />);

    expect(await screen.findByText('Back')).toBeTruthy();
    expect(screen.getByTestId('profile-tab')).toBeTruthy();
  });

  it('onBack hides the pane; selecting a tab shows it again', async () => {
    openSettings('account-profile');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" narrow />);
    await screen.findByText('Back');

    fireEvent.click(screen.getByText('Back'));

    // The pane (its body and the back control) is gone; the rail's tab list is what remains.
    expect(screen.queryByText('Back')).toBeNull();
    expect(screen.queryByTestId('profile-tab')).toBeNull();
    expect(screen.getByText('Security')).toBeTruthy();

    fireEvent.click(screen.getByText('Security'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Back')).toBeTruthy();
  });

  it('a search hit into the tab already current still shows the pane (B6)', async () => {
    openSettings('account-profile');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    const withHit = blob({
      index: [
        {
          kind: 'tab',
          tab: 'account-profile',
          query: 'section=photo',
          anchor: 'profile-photo',
          label: 'Photo',
          hint: 'Upload a picture.',
          where: 'Account',
        },
      ],
    });

    render(<Dialog settings={withHit} host="blade" narrow />);
    await screen.findByText('Back');

    fireEvent.click(screen.getByText('Back'));
    expect(screen.queryByText('Back')).toBeNull();

    // The hit names the tab that is already `current` — `current` never
    // moves, so an effect keyed on it (the mount-time one, above) would
    // never fire; only `handleSelect` setting `paneShown` itself brings the
    // pane back.
    fireEvent.change(screen.getByPlaceholderText('Search settings'), { target: { value: 'photo' } });
    fireEvent.click(screen.getByText('Photo'));

    expect(await screen.findByText('Back')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('profile-tab').textContent).toBe('profile-photo'));
  });
});

describe('a real lazy tab (the Suspense boundary around `./tabs/index.ts`)', () => {
  /**
   * ⚠️ THIS TEST INJECTS A REAL `lazy()` COMPONENT INTO THE MOCKED REGISTRY,
   * RATHER THAN REPLACING THE MOCK. `TABS` above resolves to the same plain
   * object the file-level `vi.mock('../tabs/index', ...)` returns — the one
   * `Dialog.tsx` itself reads from — so adding a key to it here reaches the
   * component under test with no change to how every other test in this file
   * stubs `account-profile`. Without `Dialog.tsx`'s `<Suspense>` around the
   * container, this lazy value would suspend past `Dialog` with nothing to
   * catch it and the render would throw rather than show a fallback.
   */
  it('shows the loading fallback before the chunk resolves, then the real container', async () => {
    function Stub(): React.ReactElement {
      return <p data-testid="lazy-tab-ready">lazy container ready</p>;
    }

    let resolveChunk!: (mod: { default: typeof Stub }) => void;
    const chunk = new Promise<{ default: typeof Stub }>((resolve) => {
      resolveChunk = resolve;
    });

    (TABS as SettingsTabRegistry)['account-suspense-probe'] = lazy(() => chunk);

    try {
      openSettings('account-suspense-probe');
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

      const withProbe = blob({
        tabs: [
          ...blob().tabs,
          {
            key: 'account-suspense-probe',
            section: 'account',
            label: 'Probe',
            icon: 'fas fa-flask',
            title: 'Probe',
            dateline: '',
            path: '/account/suspense-probe',
          },
        ],
      });

      render(<Dialog settings={withProbe} host="blade" />);

      // The fallback — `labels.loading`, the same text the pane's own
      // `state === 'loading'` view shows — is what's on screen the whole
      // time the chunk is pending, whether or not the fetch above has
      // resolved yet; the container itself is not.
      expect(await screen.findByText('Loading…')).toBeTruthy();
      expect(screen.queryByTestId('lazy-tab-ready')).toBeNull();

      resolveChunk({ default: Stub });

      expect(await screen.findByTestId('lazy-tab-ready')).toBeTruthy();
    } finally {
      delete (TABS as Record<string, unknown>)['account-suspense-probe'];
    }
  });
});

describe('the tab chunk, beside the JSON rather than behind it', () => {
  it('starts the loader as the fetch goes out — a fetch that never answers does not hold it back', async () => {
    openSettings('account-profile');

    // Never resolves: if the chunk waited on the JSON, as it did before
    // `TAB_LOADERS` existed, nothing would ever ask for it here.
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));

    render(<Dialog settings={blob()} host="blade" />);

    await waitFor(() => expect(profileLoader).toHaveBeenCalledTimes(1));
  });

  it('does not start it again on a rail click back to a tab already cached this open', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);
    await waitFor(() => expect(profileLoader).toHaveBeenCalledTimes(1));

    // `account-security` has no loader in the stub above — an absent key is
    // simply not preloaded, never a thrown error.
    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByText('Profile'));
    await screen.findByTestId('profile-tab');

    // ⚠️ THIS USED TO BE 2. `Dialog.tsx`'s per-open cache (below) now serves
    // this reselect straight back out, with no `load()` call at all, so
    // neither the JSON nor the chunk loader is asked for a second time — see
    // "the per-open tab cache" describe block for the cache's own coverage.
    expect(profileLoader).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('swallows a rejected preload — the JSON alone still decides what the pane shows', async () => {
    openSettings('account-profile');

    // Unhandled, this rejection fails the run; handled, it changes nothing on
    // screen, because `lazy()` re-reports the same failure when the container
    // is actually rendered (the boundary below).
    profileLoader.mockImplementation(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ hello: 'world' })));

    render(<Dialog settings={blob()} host="blade" />);

    expect(await screen.findByTestId('profile-tab')).toBeTruthy();
    expect(screen.queryByText('Could not load this tab.')).toBeNull();
  });
});

describe('the stale-response guard (B1)', () => {
  /**
   * Both tests below share one shape: Profile is cached first (from mount),
   * a select of a second tab is left in flight (its own `fetch` never
   * resolves until the test says so), and then Profile is re-selected —
   * a cache hit, served synchronously while the first fetch is still
   * pending. `account-other` never gets a container of its own in the
   * mocked registry above; it does not need one — `<SettingsDialog>` only
   * renders `children` (and so ever asks `TABS` for a component) once
   * `state === 'ready'`, and this tab's fetch is deliberately never let
   * resolve, so `state` stays `'loading'` the whole time it is `current`.
   */
  function withOther(): SettingsDialogBlob {
    return blob({
      tabs: [
        ...blob().tabs,
        {
          key: 'account-other',
          section: 'account',
          label: 'Other',
          icon: 'fas fa-flask',
          title: 'Other',
          dateline: '',
          path: '/account/other',
        },
      ],
    });
  }

  it('a late resolve for an abandoned tab does not overwrite a cache hit shown in the meantime', async () => {
    openSettings('account-profile');

    let resolveOther!: (value: unknown) => void;
    const otherPending = new Promise<unknown>((resolve) => {
      resolveOther = resolve;
    });
    const fetchMock = vi.fn((url: string) =>
      url === '/account/other' ? otherPending : Promise.resolve(jsonResponse({ hello: 'profile' }))
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={withOther()} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await screen.findByTestId('profile-tab');
    seen.length = 0;

    // A miss — starts (and holds) a fetch for Other.
    fireEvent.click(screen.getByText('Other'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    // Back to Profile, cached from mount — served instantly, no fetch of
    // its own, and `lastLoad` now names Profile again.
    fireEvent.click(screen.getByText('Profile'));
    await screen.findByTestId('profile-tab');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seen.at(-1)?.props).toEqual({ hello: 'profile' });
    seen.length = 0;

    // Other's fetch finally answers. Unguarded, this used to call
    // `setTabProps`/`setState` unconditionally and repaint whatever
    // container is mounted now — Profile's — with Other's payload.
    await act(async () => {
      resolveOther(jsonResponse({ hello: 'other' }));
      await flushMicrotasks();
    });

    expect(seen).toHaveLength(0); // no re-render of the mounted container at all
    expect(screen.getByTestId('profile-tab')).toBeTruthy();
  });

  it('a late reject for an abandoned tab does not flip a cache hit shown in the meantime to failed', async () => {
    openSettings('account-profile');

    let rejectOther!: (reason?: unknown) => void;
    const otherPending = new Promise<unknown>((_resolve, reject) => {
      rejectOther = reject;
    });
    const fetchMock = vi.fn((url: string) =>
      url === '/account/other' ? otherPending : Promise.resolve(jsonResponse({ hello: 'profile' }))
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={withOther()} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await screen.findByTestId('profile-tab');

    fireEvent.click(screen.getByText('Other'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByText('Profile'));
    await screen.findByTestId('profile-tab');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      rejectOther(new Error('account-other: HTTP 500'));
      await flushMicrotasks();
    });

    // Still ready, still Profile — never flipped to the pane's own failed
    // state over a tab that is not even showing any more.
    expect(screen.getByTestId('profile-tab')).toBeTruthy();
    expect(screen.queryByText('Could not load this tab.')).toBeNull();
  });
});

describe('the per-open tab cache — "for each page change the modal reloads"', () => {
  it('serves a second select of the same tab from the cache, with no re-fetch', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ hello: 'world' }));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await screen.findByTestId('profile-tab');

    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    seen.length = 0;

    fireEvent.click(screen.getByText('Profile'));

    // Rendered at once, from the cache — not a third fetch, and the props
    // handed to the container are exactly what the first fetch answered.
    expect(await screen.findByTestId('profile-tab')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seen.at(-1)?.props).toEqual({ hello: 'world' });
  });

  it('re-fetches on the next select once a write on that tab answers ok — the cache must not serve stale optimistic state', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ revision: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await screen.findByTestId('profile-tab');

    // Confirm the tab really is cached before the write — leave and come
    // straight back with no extra fetch.
    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Profile'));
    await screen.findByTestId('profile-tab');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // A successful write — the same call the container's own `onAnswer`
    // makes through `useSettingsForm.ts`'s `submit()`.
    expect(lastOnAnswer).toBeDefined();
    lastOnAnswer?.({ ok: true, message: null });

    // Away — Security is still its own, untouched cache entry from above, so
    // this click alone fetches nothing — and back: the write dropped ONLY
    // Profile's entry, so this select is a miss again.
    fireEvent.click(screen.getByText('Security'));
    fireEvent.click(screen.getByText('Profile'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it('re-fetches on the next select after an ok: false answer too — that is not proof nothing changed (B2)', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ revision: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await screen.findByTestId('profile-tab');

    // Confirm it really is cached before the write.
    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Profile'));
    await screen.findByTestId('profile-tab');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // An `ok: false` answer — `useSettingsForm.ts` gives this for a rejected
    // `fetch` too, where the write may have reached the server and
    // committed and only the response was lost. The old rule kept the cache
    // entry for any `ok: false`, on the theory that a failed write changed
    // nothing; this one is the counter-example.
    expect(lastOnAnswer).toBeDefined();
    lastOnAnswer?.({ ok: false, message: 'boom' });

    fireEvent.click(screen.getByText('Security'));
    fireEvent.click(screen.getByText('Profile'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it('clears the cache on close, so the same tab fetches fresh on the next select', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    render(<Dialog settings={blob()} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await screen.findByLabelText('Close');

    fireEvent.click(screen.getByLabelText('Close'));
    expect(readSettingsOpen()).toEqual({ tab: null });

    // This file never mounts `Host.tsx` — the component that actually
    // unmounts `Dialog` on a real close — so the rail is still on screen
    // even though the store just closed; clicking it is what exercises the
    // cache-clearing this test is about, the same as it would after `Host`
    // remounted a fresh `Dialog` on the next real open.
    fireEvent.click(screen.getByText('Profile'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('caches a query-qualified hit apart from the bare tab, but a write on either drops both entries (B3)', async () => {
    openSettings('account-profile');

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    const withHit = blob({
      index: [
        {
          kind: 'tab',
          tab: 'account-profile',
          query: 'section=photo',
          anchor: 'profile-photo',
          label: 'Photo',
          hint: 'Upload a picture.',
          where: 'Account',
        },
      ],
    });

    render(<Dialog settings={withHit} host="blade" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1)); // the bare tab, on mount
    await screen.findByTestId('profile-tab');

    // Away and back — the bare tab's own cache entry (from mount), so
    // `screen.getByText('Profile')` below is unambiguous: the pane head
    // shows 'Security' at that moment, not 'Profile' too.
    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Profile'));
    await screen.findByTestId('profile-tab');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // The query-qualified hit: a fresh key, not the bare tab's own entry.
    fireEvent.change(screen.getByPlaceholderText('Search settings'), { target: { value: 'photo' } });
    fireEvent.click(screen.getByText('Photo'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/account/profile?section=photo');

    // Both entries — the bare tab and `?section=photo` — are cached now.
    // `lastLoad` names the query-qualified one; a write here must still
    // drop BOTH, because they can render the identical underlying view
    // (`CalendarFeedController::section()` defaulting an absent/unknown
    // `?section=` to the same payload the bare path answers is the real
    // case this pins) and leaving the other entry behind would serve it
    // back stale.
    expect(lastOnAnswer).toBeDefined();
    lastOnAnswer?.({ ok: true, message: null });

    // Away, and back by the bare path — a miss now, not the untouched hit
    // the pre-fix behaviour would have served.
    fireEvent.click(screen.getByText('Security'));
    fireEvent.click(screen.getByText('Profile'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(fetchMock.mock.calls[3]?.[0]).toBe('/account/profile');

    // And the query-qualified hit again — also a miss, not its own
    // surviving entry.
    fireEvent.change(screen.getByPlaceholderText('Search settings'), { target: { value: 'photo' } });
    fireEvent.click(screen.getByText('Photo'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    expect(fetchMock.mock.calls[4]?.[0]).toBe('/account/profile?section=photo');
  });
});

describe('a lazy tab whose chunk never arrives (the error boundary)', () => {
  const PROBE = 'account-boundary-probe';

  function withProbe(): SettingsDialogBlob {
    return blob({
      tabs: [
        ...blob().tabs,
        {
          key: PROBE,
          section: 'account',
          label: 'Probe',
          icon: 'fas fa-flask',
          title: 'Probe',
          dateline: '',
          path: '/account/boundary-probe',
        },
      ],
    });
  }

  function Stub(): React.ReactElement {
    return <p data-testid="boundary-tab-ready">the chunk arrived</p>;
  }

  /**
   * React prints a caught error to the console itself, which is noise rather
   * than information here — the assertion below is what says the failure was
   * handled. `vi.restoreAllMocks()` in this file's `afterEach` puts it back.
   */
  function hushReactsOwnReport(): void {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  }

  it('draws the pane\'s own failed state with a Retry, instead of throwing past the dialog', async () => {
    hushReactsOwnReport();

    (TABS as SettingsTabRegistry)[PROBE] = lazy(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));

    try {
      openSettings(PROBE);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

      // Without a boundary this render throws — `<Suspense>` catches the
      // suspension, never the rejection — and on the Inertia host that throw
      // unmounts the whole app rather than one pane.
      render(<Dialog settings={withProbe()} host="blade" />);

      expect(await screen.findByText('Could not load this tab.')).toBeTruthy();
      expect(screen.getByText('Retry')).toBeTruthy();
      expect(screen.queryByTestId('boundary-tab-ready')).toBeNull();

      // The rail is still there: the dialog survived, only the pane failed.
      expect(screen.getByText('Profile')).toBeTruthy();
    } finally {
      delete (TABS as Record<string, unknown>)[PROBE];
    }
  });

  it('Retry starts the container clean, and renders it once the chunk is there', async () => {
    hushReactsOwnReport();

    const registry = TABS as SettingsTabRegistry;

    registry[PROBE] = lazy(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));

    try {
      openSettings(PROBE);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));

      render(<Dialog settings={withProbe()} host="blade" />);

      expect(await screen.findByText('Could not load this tab.')).toBeTruthy();

      // React caches a rejected `lazy()` for the life of the module, so what
      // a real recovery looks like is a factory that can resolve — here, a
      // fresh entry in the registry.
      registry[PROBE] = lazy(() => Promise.resolve({ default: Stub }));

      fireEvent.click(screen.getByText('Retry'));

      expect(await screen.findByTestId('boundary-tab-ready')).toBeTruthy();
      expect(screen.queryByText('Could not load this tab.')).toBeNull();
    } finally {
      delete (TABS as Record<string, unknown>)[PROBE];
    }
  });
});
