/**
 * The bits of the Activity screen the server cannot decide: that the
 * masthead draws the window chip and the last-looked chip through the app-bar
 * portal (and only when the mark exists); that the container's two
 * transports go to the right destination — `router.visit` for every React
 * link (the lens note's clear, a filter change, an actor, a board chip) and
 * `window.location.assign` for a row's subject; that "Show more" asks for
 * exactly `bundles`/`cursor` with `preserveUrl: true`, never repeats itself
 * while a page is already loading, and flashes `labels.loadFailed` on either
 * of the two ways a reload can fail; and that the two Tier B leaves
 * (`ViewSwitch`, `ActivityFilters`) are wired to the container's own
 * callbacks rather than reinventing a transport of their own.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Stats.test.tsx`
 * and `Trash.test.tsx` do — `AppBarPage` portals into them and draws nothing
 * when they are absent, which would make the masthead assertions pass for the
 * wrong reason.
 *
 * ⚠️ `Link` IS MOCKED AS A PLAIN ANCHOR CARRYING `data-inertia` AND FORWARDING
 * EVERY OTHER PROP, the same shape `Stats.test.tsx` uses — so `ViewSwitch`'s
 * own `data-testid` per tab and its `onClick` (which closes the phone panel)
 * both survive the mock.
 *
 * ⚠️ `useChrome`'s KEYS ARE ASSERTED THROUGH `chrome/here.ts`'s OWN STORE
 * (`readHere()`), which is reachable and exported for exactly this — see that
 * module's own docblock on why it is module state rather than context.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit, reload, on } = vi.hoisted(() => ({ visit: vi.fn(), reload: vi.fn(), on: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  router: { visit, reload, on },
  // `visit` also carries every "Show more" call in this file's tests (defect
  // 1: paging is `router.visit`, never `router.reload` — see Activity.tsx's
  // own docblock for why). `reload` stays mocked and asserted un-called so a
  // regression back to the async stream fails loudly here first.
  Link: ({
    href,
    className,
    children,
    onClick,
    ...rest
  }: {
    href: string;
    className?: string;
    children: React.ReactNode;
    onClick?: () => void;
  }) => (
    <a href={href} className={className} data-inertia onClick={onClick} {...rest}>
      {children}
    </a>
  ),
}));

import Activity from '../Activity';
import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import { forgetHere, readHere } from '../../../chrome/here';
import type {
  ActivityBundle,
  ActivityFilters as ActivityFiltersShape,
  ActivityLabels,
  ActivityTab,
} from '@piju/ui/components/app/index';

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();
  visit.mockClear();
  reload.mockClear();
  on.mockClear();
  forgetHere();

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, assign: vi.fn() },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  forgetHere();
});

const LABELS: ActivityLabels = {
  more: 'Show more',
  loadFailed: 'That page could not load.',
  newAbove: 'New since you last looked',
};

const BUNDLE: ActivityBundle = {
  key: '2026-09-01 10:00|t42|7',
  day: { key: '2026-09-01', label: 'Today' },
  newAbove: false,
  type: 'completed',
  glyph: 'fas fa-check',
  actor: { name: 'Marta', href: '/activity?actor=7' },
  text: 'completed it',
  subject: { kind: 'task', title: 'Send Q3 receipts', href: '/t/42', gone: false, done: true },
  space: { name: 'Marketing', href: '/activity?space=2' },
  time: '10:00',
  at: '2026-09-01 10:00',
  more: null,
};

const FILTERS: ActivityFiltersShape = {
  board: {
    label: 'Board',
    value: '',
    all: { value: '', label: 'Every board', href: '/activity?kind=&days=30' },
    groups: [
      {
        label: null,
        options: [
          { value: '2', label: 'Marketing', href: '/activity?space=2&kind=&days=30' },
          { value: '3', label: 'Product', href: '/activity?space=3&kind=&days=30' },
        ],
      },
    ],
  },
  kind: {
    label: 'Kind',
    value: '',
    options: [
      { value: '', label: 'Everything', href: '/activity?kind=&days=30' },
      { value: 'done', label: 'Finished', href: '/activity?kind=done&days=30' },
    ],
  },
  window: {
    label: 'Window',
    value: '30',
    options: [
      { value: '7', label: 'Last 7 days', href: '/activity?kind=&days=7' },
      { value: '30', label: 'Last 30 days', href: '/activity?kind=&days=30' },
    ],
  },
};

const TABS: { label: string; items: ActivityTab[] } = {
  label: 'View',
  items: [
    { key: 'board', glyph: 'fas fa-table-columns', label: 'Board', href: '/spaces/1-marketing', current: false, inertia: false },
    { key: 'list', glyph: 'fas fa-list', label: 'List', href: '/spaces/1-marketing?view=list', current: false, inertia: false },
    {
      key: 'activity',
      glyph: 'fas fa-wave-square',
      label: 'Activity',
      href: '/spaces/1-marketing?view=activity',
      current: true,
      inertia: true,
    },
  ],
};

const LENS_NOTE = {
  text: 'You are looking at Marketing only.',
  clear: { label: 'Show every workspace', href: '/activity?workspace=all' },
};

/** The whole-record page, `/activity` — per batch 2a's contract, `space`/`lensNote` and `tabs` are mutually exclusive. */
function fixture(over: Partial<React.ComponentProps<typeof Activity>> = {}): React.ComponentProps<typeof Activity> {
  return {
    title: 'Activity',
    url: '/activity',
    flash: null,
    appShell: true,
    bodyClass: 'tasks-page',
    space: null,
    bundles: [BUNDLE],
    cursor: 'c1',
    chips: { window: 'Last 30 days', lastLooked: 'You last looked 1 Sep at 09:00' },
    narrowed: null,
    empty: null,
    filters: FILTERS,
    tabs: null,
    lensNote: LENS_NOTE,
    labels: LABELS,
    ...over,
  };
}

/** A board's own tab, `/spaces/{id}?view=activity` — `tabs` present, `lensNote`/`filters.board` null, no last-looked chip. */
function boardOverride(): Partial<React.ComponentProps<typeof Activity>> {
  return {
    space: { id: 1, name: 'Marketing', path: '/spaces/1-marketing' },
    tabs: TABS,
    lensNote: null,
    filters: { ...FILTERS, board: null },
    chips: { window: 'Last 30 days', lastLooked: null },
    url: '/spaces/1-marketing',
    title: 'Marketing · Activity',
  };
}

function draw(over: Partial<React.ComponentProps<typeof Activity>> = {}) {
  return render(<Activity {...fixture(over)} />);
}

describe('the masthead', () => {
  it('draws the title and the window chip through the app-bar portal', () => {
    draw();

    const masthead = within(document.getElementById('app-bar-page') as HTMLElement);

    expect(masthead.getByText('Activity', { selector: 'h1' })).toBeTruthy();
    expect(masthead.getByText('Last 30 days')).toBeTruthy();
  });

  it('draws the last-looked chip when the mark exists', () => {
    draw();

    const masthead = within(document.getElementById('app-bar-page') as HTMLElement);

    expect(masthead.getByText('You last looked 1 Sep at 09:00')).toBeTruthy();
  });

  it('omits the last-looked chip on a board tab, which never reads the mark', () => {
    draw(boardOverride());

    const masthead = within(document.getElementById('app-bar-page') as HTMLElement);

    expect(masthead.queryByText(/last looked/)).toBeNull();
  });
});

describe('useChrome', () => {
  it('names the activity rail key on the whole-record page', () => {
    draw();

    expect(readHere().keys).toEqual(['activity']);
    expect(readHere().url).toBe('/activity');
  });

  it('names no key on a board tab, so the shell lights the board by path instead', () => {
    draw(boardOverride());

    expect(readHere().keys).toBeNull();
    expect(readHere().url).toBe('/spaces/1-marketing');
  });
});

describe('a row', () => {
  it('visits the actor’s own href', () => {
    draw();

    fireEvent.click(screen.getByTestId(`activity-actor-${BUNDLE.key}`));

    expect(visit).toHaveBeenCalledWith(BUNDLE.actor.href);
  });

  it('opens the subject with a full navigation, never a visit', () => {
    draw();

    fireEvent.click(screen.getByTestId(`activity-subject-${BUNDLE.key}`));

    expect(window.location.assign).toHaveBeenCalledWith(BUNDLE.subject.href);
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('a filter change', () => {
  it('visits the chosen option’s own href', () => {
    draw();

    fireEvent.change(screen.getByTestId('activity-filter-kind'), { target: { value: 'done' } });

    expect(visit).toHaveBeenCalledWith('/activity?kind=done&days=30');
  });
});

describe('the lens note', () => {
  it('visits the clear link', () => {
    draw();

    fireEvent.click(screen.getByTestId('lens-note-clear'));

    expect(visit).toHaveBeenCalledWith(LENS_NOTE.clear.href);
  });

  it('is absent on a board tab', () => {
    draw(boardOverride());

    expect(screen.queryByTestId('lens-note')).toBeNull();
  });
});

describe('the view switch', () => {
  it('draws a plain anchor for a Blade tab and the Inertia Link for a React one, marking the current tab active', () => {
    draw(boardOverride());

    const board = screen.getByTestId('view-switch-board');

    expect(board.tagName).toBe('A');
    expect(board.hasAttribute('data-inertia')).toBe(false);
    expect(board.className).toBe('');

    const activityTab = screen.getByTestId('view-switch-activity');

    expect(activityTab.hasAttribute('data-inertia')).toBe(true);
    expect(activityTab.className).toBe('active');
  });

  it('is absent on the whole-record page, which has no board to switch away from', () => {
    draw();

    expect(screen.queryByTestId('view-switch')).toBeNull();
  });
});

describe('Show more', () => {
  it('visits this same page for exactly the two paged props, with the address bar, scroll and state preserved', () => {
    draw({ cursor: 'c1' });

    fireEvent.click(screen.getByTestId('activity-more'));

    // ⚠️ `visit`, NEVER `reload` — defect 1. `router.reload()` forces
    // `async: true` after spreading its options, which puts a page on the
    // async stream (`interruptible: false`) instead of the sync one, and a
    // filter change would then merge the stale page's rows under the new
    // filter's list rather than cancelling it. See Activity.tsx's own
    // docblock for the full chain.
    expect(reload).not.toHaveBeenCalled();
    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalledWith(
      window.location.href,
      expect.objectContaining({
        only: ['bundles', 'cursor'],
        data: { cursor: 'c1' },
        preserveUrl: true,
        preserveScroll: true,
        preserveState: true,
      })
    );
  });

  it('does not visit again while a page is already loading', () => {
    draw({ cursor: 'c1' });

    fireEvent.click(screen.getByTestId('activity-more'));
    expect(visit).toHaveBeenCalledTimes(1);

    const options = visit.mock.calls[0]?.[1] as { onStart: () => void; onFinish: () => void };

    act(() => options.onStart());

    fireEvent.click(screen.getByTestId('activity-more'));
    expect(visit).toHaveBeenCalledTimes(1);

    act(() => options.onFinish());

    fireEvent.click(screen.getByTestId('activity-more'));
    expect(visit).toHaveBeenCalledTimes(2);
  });

  it('is absent once the record ends', () => {
    draw({ cursor: null });

    expect(screen.queryByTestId('activity-more')).toBeNull();
  });

  it('flashes loadFailed when the server answers, badly', () => {
    draw({ cursor: 'c1' });

    fireEvent.click(screen.getByTestId('activity-more'));

    const options = visit.mock.calls[0]?.[1] as { onHttpException: () => void };

    act(() => options.onHttpException());

    expect(said).toEqual([{ message: LABELS.loadFailed, status: 'danger' }]);
  });

  it('flashes loadFailed when the request never comes back at all', () => {
    draw({ cursor: 'c1' });

    fireEvent.click(screen.getByTestId('activity-more'));

    const options = visit.mock.calls[0]?.[1] as { onNetworkError: () => void };

    act(() => options.onNetworkError());

    expect(said).toEqual([{ message: LABELS.loadFailed, status: 'danger' }]);
  });

  it('does not flash loadFailed when a filter change cancels an in-flight page — a cancelled visit fires onFinish, not onNetworkError', () => {
    draw({ cursor: 'c1' });

    fireEvent.click(screen.getByTestId('activity-more'));

    const options = visit.mock.calls[0]?.[1] as { onFinish: () => void };

    // `RequestStream.interruptInFlight()` cancels the stale request and its
    // `Request.cancel()` fires the per-visit `onFinish`, never `onNetworkError`
    // — so a filter change silently retires the interrupted page instead of
    // flashing an error the reader did not cause.
    act(() => options.onFinish());

    expect(said).toEqual([]);
  });
});

describe('the flash', () => {
  it('is printed through TasksFlash.say when the controller redirected with one', () => {
    draw({ flash: { message: 'Saved.', type: 'success' } });

    expect(said).toEqual([{ message: 'Saved.', status: 'success' }]);
  });

  it('says nothing on a plain load with no flash', () => {
    draw({ flash: null });

    expect(said).toHaveLength(0);
  });
});
