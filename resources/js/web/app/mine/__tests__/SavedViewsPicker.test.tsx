/**
 * `SavedViewsPicker` — the Tier B host wiring `useSavedViews.ts`'s five
 * writes and `usePickerLinks.ts`'s anchor delegation into
 * `MineSavedViews.tsx`. Every write below asserts the exact URL and BODY,
 * never merely that `fetch` was called — stage 5's own closing rule, quoted
 * in this batch's contract ("a test asserting `width === '0px'` pinned the
 * defect it was meant to catch").
 *
 * ⚠️ REAL `fetch`, REAL `post()` — matching `useMineCardDetails.test.ts`'s
 * own convention: stubbing `global.fetch` and reading `init.body` proves
 * the WIRE FORMAT, not merely that a function named `post` ran.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED for `router.visit` only — `usePickerLinks`
 * calls it for a plain left press on any row's own anchor; `chrome
 * /confirmStore`'s `askConfirm` is mocked for real (not the `seams` module),
 * matching `useMineCardDetails.test.ts`'s own reversal of the `useMineSelection
 * .test.ts` convention.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const visit = vi.fn();

vi.mock('@inertiajs/react', () => ({
  router: { visit: (...args: unknown[]) => visit(...args) },
}));

vi.mock('../../../chrome/confirmStore', () => ({ askConfirm: vi.fn() }));

import { askConfirm } from '../../../chrome/confirmStore';
import { SavedViewsPicker, type SavedViewsPickerProps } from '../SavedViewsPicker';
import type { MineSavedView, MineSavedViewChrome } from '../props';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function chrome(overrides: Partial<MineSavedViewChrome> = {}): MineSavedViewChrome {
  return {
    presets: [
      { key: 'overdue', icon: 'fas fa-triangle-exclamation', name: 'Overdue', state: 'due=overdue', href: '/mine?due=overdue', isOn: false },
      { key: 'today', icon: 'fas fa-calendar-day', name: 'Today', state: 'due=today', href: '/mine?due=today', isOn: false },
    ],
    rows: [],
    nameMax: 120,
    kinds: {
      board: { icon: 'fas fa-table-columns', label: 'Board' },
      list: { icon: 'fas fa-list', label: 'List' },
      calendar: { icon: 'fas fa-calendar-days', label: 'Calendar' },
      timeline: { icon: 'fas fa-chart-gantt', label: 'Timeline' },
    },
    title: 'Saved views',
    saveThis: 'Save this as',
    nameHint: 'Name this view',
    how: 'Change a filter, then save it.',
    stockHow: 'This already matches a stock view.',
    rename: 'Rename',
    update: 'Update',
    delete: 'Delete',
    setDefault: 'Make default',
    unsetDefault: 'Unset default',
    unavailable: 'That screen is off for this board',
    save: 'Save',
    failed: 'Could not save',
    deleteTitle: 'Delete ":name"?',
    deleteBody: 'This cannot be undone.',
    deleteConfirm: 'Delete',
    overwriteTitle: 'Overwrite ":name"?',
    overwriteBody: 'This replaces what the view held.',
    overwriteConfirm: 'Overwrite',
    ...overrides,
  };
}

function savedView(overrides: Partial<MineSavedView> = {}): MineSavedView {
  return {
    id: 1,
    tenant_id: 1,
    space_id: 1,
    user_id: 1,
    created_by: 1,
    visibility: 'private',
    name: 'My week',
    view: 'list',
    scope: 'all',
    state: 'assignee=me',
    is_default: false,
    created_at: null,
    updated_at: null,
    ...overrides,
  };
}

function baseProps(overrides: Partial<SavedViewsPickerProps> = {}): SavedViewsPickerProps {
  return {
    view: 'list',
    scope: 'all',
    savedViews: [],
    savedViewCurrent: null,
    savedViewState: 'assignee=me',
    calendarMode: null,
    chrome: chrome(),
    icon,
    ...overrides,
  };
}

function answering(status: number, body: unknown = { success: true }): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

function stubConfirm(agree: boolean): ReturnType<typeof vi.fn> {
  vi.mocked(askConfirm).mockReset();
  vi.mocked(askConfirm).mockResolvedValue(agree);

  return vi.mocked(askConfirm) as unknown as ReturnType<typeof vi.fn>;
}

const locationReload = vi.fn();

function open(): void {
  fireEvent.click(screen.getByTestId('mine-picker-saved-trigger'));
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
  visit.mockReset();
  locationReload.mockReset();

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, reload: locationReload },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(askConfirm).mockReset();
});

describe('the wrapper', () => {
  it('carries the picker/saved-menu classes and data-picker-anchor="tasks-saved-btn" — toolbar-popovers plan, decision A, step 2', () => {
    const { container } = render(<SavedViewsPicker {...baseProps()} />);

    const wrapper = container.querySelector('.tasks-picker.tasks-saved-menu');

    expect(wrapper).toBeTruthy();
    expect(wrapper?.getAttribute('data-picker-anchor')).toBe('tasks-saved-btn');
  });
});

describe('create', () => {
  it('POSTs exactly {name, view, state, scope} to /mine/views, and RELOADS on success', async () => {
    const fetching = answering(200, { success: true });

    render(
      <SavedViewsPicker
        {...baseProps({
          view: 'board',
          scope: 'assigned',
          savedViewState: 'assignee=me',
          chrome: chrome({ presets: [] }),
        })}
      />
    );
    open();

    fireEvent.change(screen.getByTestId('mine-picker-saved-add-name'), { target: { value: 'My board view' } });
    fireEvent.click(screen.getByTestId('mine-picker-saved-add-go'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/mine/views');
    expect(JSON.parse(String(init.body))).toEqual({
      name: 'My board view',
      view: 'board',
      state: 'assignee=me',
      scope: 'assigned',
    });

    await waitFor(() => expect(locationReload).toHaveBeenCalledTimes(1));
  });

  it('does NOT reload on refusal, and shows the server\'s own error', async () => {
    answering(422, { success: false, error: 'A view already has that name' });

    render(<SavedViewsPicker {...baseProps({ chrome: chrome({ presets: [] }) })} />);
    open();

    fireEvent.change(screen.getByTestId('mine-picker-saved-add-name'), { target: { value: 'Taken' } });
    fireEvent.click(screen.getByTestId('mine-picker-saved-add-go'));

    await waitFor(() => {
      expect(screen.getByText('A view already has that name')).toBeTruthy();
    });

    expect(locationReload).not.toHaveBeenCalled();
  });

  it('adds `mode` on a calendar view, and leaves it out off calendar even with a mode in hand', async () => {
    const fetching = answering(200, { success: true });

    render(
      <SavedViewsPicker
        {...baseProps({
          view: 'calendar',
          scope: 'assigned',
          savedViewState: 'assignee=me',
          calendarMode: 'week',
          chrome: chrome({ presets: [] }),
        })}
      />
    );
    open();

    fireEvent.change(screen.getByTestId('mine-picker-saved-add-name'), { target: { value: 'My week' } });
    fireEvent.click(screen.getByTestId('mine-picker-saved-add-go'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({
      name: 'My week',
      view: 'calendar',
      state: 'assignee=me',
      scope: 'assigned',
      mode: 'week',
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ THE ENDPOINT IS THE SURFACE'S, AND THE SERVER STATES IT — the React twin
// of `saved-views.blade.php:160`'s `data-saved-endpoint`, whose own comment is
// the rule: "the page states which one it posts to, and the script never
// infers it." `/mine/views` and `/spaces/{id}/views` are separate route
// families (`routes/app.php:2029-2058`), so a board posting to the first would
// save a view against the reader's personal board instead of the one they are
// looking at. All five writes are checked, not just create.
// ─────────────────────────────────────────────────────────────────────────

describe('the endpoint comes from the server', () => {
  it('creates against toolbarChrome.savedViews.endpoint when the response names one', async () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ chrome: chrome({ presets: [], endpoint: '/spaces/13/views' }) })} />);
    open();

    fireEvent.change(screen.getByTestId('mine-picker-saved-add-name'), { target: { value: 'Board view' } });
    fireEvent.click(screen.getByTestId('mine-picker-saved-add-go'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect((fetching.mock.calls[0] as [string, RequestInit])[0]).toBe('/spaces/13/views');
  });

  it('renames against it', async () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ chrome: chrome({ endpoint: '/spaces/13/views' }), savedViews: [savedView({ id: 12, name: 'Old name' })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-rename-12'));

    const box = screen.getByDisplayValue('Old name');

    fireEvent.change(box, { target: { value: 'New name' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect((fetching.mock.calls[0] as [string, RequestInit])[0]).toBe('/spaces/13/views/12');
  });

  it('stars against it', async () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ chrome: chrome({ endpoint: '/spaces/13/views' }), savedViews: [savedView({ id: 12 })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-star-12'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect((fetching.mock.calls[0] as [string, RequestInit])[0]).toBe('/spaces/13/views/12');
  });

  it('overwrites against it', async () => {
    stubConfirm(true);

    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ chrome: chrome({ endpoint: '/spaces/13/views' }), savedViews: [savedView({ id: 12 })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-update-12'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect((fetching.mock.calls[0] as [string, RequestInit])[0]).toBe('/spaces/13/views/12');
  });

  it('deletes against it', async () => {
    stubConfirm(true);

    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ chrome: chrome({ endpoint: '/spaces/13/views' }), savedViews: [savedView({ id: 12 })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-delete-12'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect((fetching.mock.calls[0] as [string, RequestInit])[0]).toBe('/spaces/13/views/12/delete');
  });

  it('falls back to /mine/views when the response carries no endpoint — the two halves may land in either order', async () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ chrome: chrome({ presets: [] }) })} />);
    open();

    fireEvent.change(screen.getByTestId('mine-picker-saved-add-name'), { target: { value: 'Mine view' } });
    fireEvent.click(screen.getByTestId('mine-picker-saved-add-go'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect((fetching.mock.calls[0] as [string, RequestInit])[0]).toBe('/mine/views');
  });

  it('treats an empty endpoint as absent rather than posting to the page itself', async () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ chrome: chrome({ presets: [], endpoint: '' }) })} />);
    open();

    fireEvent.change(screen.getByTestId('mine-picker-saved-add-name'), { target: { value: 'Mine view' } });
    fireEvent.click(screen.getByTestId('mine-picker-saved-add-go'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect((fetching.mock.calls[0] as [string, RequestInit])[0]).toBe('/mine/views');
  });
});

describe('rename', () => {
  it('POSTs exactly {name} to /mine/views/{id}, and does NOT reload', async () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ savedViews: [savedView({ id: 12, name: 'Old name' })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-rename-12'));

    const box = screen.getByDisplayValue('Old name');

    fireEvent.change(box, { target: { value: 'New name' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/mine/views/12');
    expect(JSON.parse(String(init.body))).toEqual({ name: 'New name' });

    expect(locationReload).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText('New name')).toBeTruthy());
  });
});

describe('star (set/unset default)', () => {
  it('turning ON POSTs {is_default: 1} and does NOT reload', async () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ savedViews: [savedView({ id: 4, is_default: false })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-star-4'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/mine/views/4');
    expect(JSON.parse(String(init.body))).toEqual({ is_default: 1 });
    expect(locationReload).not.toHaveBeenCalled();
  });

  it('turning OFF POSTs {is_default: 0}', async () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ savedViews: [savedView({ id: 4, is_default: true })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-star-4'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ is_default: 0 });
  });
});

describe('overwrite', () => {
  it('asks first, then POSTs exactly {view, state} to /mine/views/{id}, and RELOADS on success', async () => {
    const ask = stubConfirm(true);
    const fetching = answering(200, { success: true });

    render(
      <SavedViewsPicker
        {...baseProps({
          view: 'calendar',
          scope: 'personal',
          savedViewState: 'label=urgent',
          savedViews: [savedView({ id: 8, name: 'Urgent', is_default: false })],
        })}
      />
    );
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-update-8'));

    expect(ask).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/mine/views/8');
    expect(JSON.parse(String(init.body))).toEqual({ view: 'calendar', state: 'label=urgent' });

    await waitFor(() => expect(locationReload).toHaveBeenCalledTimes(1));
  });

  it('adds `mode` when overwriting a calendar view', async () => {
    stubConfirm(true);
    const fetching = answering(200, { success: true });

    render(
      <SavedViewsPicker
        {...baseProps({
          view: 'calendar',
          scope: 'personal',
          savedViewState: 'label=urgent',
          calendarMode: 'day',
          savedViews: [savedView({ id: 8, name: 'Urgent', is_default: false })],
        })}
      />
    );
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-update-8'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ view: 'calendar', state: 'label=urgent', mode: 'day' });
  });

  it('declining the confirm sends no request at all', () => {
    const fetching = answering(200, { success: true });

    stubConfirm(false);

    render(<SavedViewsPicker {...baseProps({ savedViews: [savedView({ id: 8 })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-update-8'));

    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('delete', () => {
  it('asks first, then POSTs an EMPTY body to /mine/views/{id}/delete, and does NOT reload', async () => {
    const ask = stubConfirm(true);
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps({ savedViews: [savedView({ id: 21, name: 'Gone soon' })] })} />);
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-delete-21'));

    expect(ask).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/mine/views/21/delete');
    expect(JSON.parse(String(init.body))).toEqual({});
    expect(locationReload).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.queryByText('Gone soon')).toBeNull());
  });
});

// ⚠️ THE RELIGHT FROM A DELETE MUST NOT OUTLIVE THE SCREEN IT WAS COMPUTED
// FOR — `useSavedViews.ts`'s own `relight` state. Vanilla's `forget()` never
// faces this: every row in `saved-views.blade.php` is a full navigation, so
// the DOM is rebuilt from scratch the moment the reader goes anywhere else.
// Here `usePickerLinks` visits with `preserveState: true` (§2.0a), so the
// SAME component instance answers the next screen — `rerender` below is
// exactly that: new props, same instance, nothing remounted.
describe('the relight after deleting the current row does not survive a later navigation', () => {
  it.each([false, true])('honours a new saved view with identical filters (delete response delayed: %s)', async (delayed) => {
    stubConfirm(true);
    let finishDelete!: () => void;
    const fetching = vi.fn(() => new Promise<Response>((resolve) => {
      finishDelete = () => resolve(new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }));
    }));
    vi.stubGlobal('fetch', fetching);

    const first = savedView({ id: 30, name: 'First overdue', state: 'due=overdue' });
    const second = savedView({ id: 31, name: 'Second overdue', state: 'due=overdue' });
    const { rerender } = render(<SavedViewsPicker {...baseProps({
      savedViewState: 'due=overdue', savedViewCurrent: first, savedViews: [first, second],
    })} />);
    open();
    const preset = () => screen.getByTestId('mine-picker-saved-preset-overdue');
    const unlit = preset().style.backgroundColor;
    fireEvent.click(screen.getByTestId('mine-picker-saved-delete-30'));
    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    if (!delayed) {
      finishDelete();
      await waitFor(() => expect(preset().style.backgroundColor).not.toBe(unlit));
    }

    // Inertia preserves the component; the new response names another saved
    // view while keeping precisely the same filters and workload.
    rerender(<SavedViewsPicker {...baseProps({
      savedViewState: 'due=overdue', savedViewCurrent: second,
      savedViews: delayed ? [first, second] : [second],
    })} />);

    if (delayed) {
      finishDelete();
      await waitFor(() => expect(screen.queryByTestId('mine-picker-saved-delete-30')).toBeNull());
    }

    expect(screen.getByTestId('mine-picker-saved-trigger').textContent).toContain('Second overdue');
    expect(preset().style.backgroundColor).toBe(unlit);
  });

  it('drops the stale relight once props say the reader has moved to a different arrangement', async () => {
    const ask = stubConfirm(true);
    const fetching = answering(200, { success: true });

    const { rerender } = render(
      <SavedViewsPicker
        {...baseProps({
          savedViewState: 'due=overdue',
          savedViewCurrent: savedView({ id: 30, name: 'My overdue twin', state: 'due=overdue' }),
          savedViews: [savedView({ id: 30, name: 'My overdue twin', state: 'due=overdue' })],
        })}
      />
    );
    open();
    fireEvent.click(screen.getByTestId('mine-picker-saved-delete-30'));

    expect(ask).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    // Baseline the rest of this test depends on: the delete relit "Overdue"
    // locally, matching vanilla's own `forget()`. With nothing lit here there
    // would be nothing to go stale, and the assertions below would pass for
    // the wrong reason.
    let overdueLit = '';

    await waitFor(() => {
      overdueLit = screen.getByTestId('mine-picker-saved-preset-overdue').style.backgroundColor;
      expect(overdueLit).not.toBe('');
    });

    // A later interaction: the reader followed a different link. The server
    // now answers a "Today" screen — its own preset lit, "Overdue"'s not —
    // and the deleted row is gone from what the page holds.
    rerender(
      <SavedViewsPicker
        {...baseProps({
          savedViewState: 'due=today',
          savedViewCurrent: null,
          savedViews: [],
          chrome: chrome({
            presets: [
              { key: 'overdue', icon: 'fas fa-triangle-exclamation', name: 'Overdue', state: 'due=overdue', href: '/mine?due=overdue', isOn: false },
              { key: 'today', icon: 'fas fa-calendar-day', name: 'Today', state: 'due=today', href: '/mine?due=today', isOn: true },
            ],
          }),
        })}
      />
    );

    expect(screen.getByTestId('mine-picker-saved-preset-today').style.backgroundColor).toBe(overdueLit);
    expect(screen.getByTestId('mine-picker-saved-preset-overdue').style.backgroundColor).not.toBe(overdueLit);
  });
});

describe('opening a row or a preset — no writes at all', () => {
  it('a plain left click on a stock preset is an Inertia visit with preserveState/preserveScroll, and no fetch', () => {
    const fetching = answering(200, { success: true });

    render(<SavedViewsPicker {...baseProps()} />);
    open();

    fireEvent.click(screen.getByText('Overdue'));

    expect(visit).toHaveBeenCalledWith('/mine?due=overdue', { preserveState: true, preserveScroll: true });
    expect(fetching).not.toHaveBeenCalled();
  });

  it('a plain left click on the reader\'s own row visits its href the same way', () => {
    render(
      <SavedViewsPicker
        {...baseProps({
          savedViews: [savedView({ id: 55, name: 'My week' })],
          chrome: chrome({ rows: [{ id: 55, href: '/mine?view=list&reset=1', unavailable: false }] }),
        })}
      />
    );
    open();

    fireEvent.click(screen.getByText('My week'));

    expect(visit).toHaveBeenCalledWith('/mine?view=list&reset=1', { preserveState: true, preserveScroll: true });
  });

  it('a ctrl-click is left to the browser, not turned into a visit', () => {
    render(<SavedViewsPicker {...baseProps()} />);
    open();

    fireEvent.click(screen.getByText('Overdue'), { ctrlKey: true });

    expect(visit).not.toHaveBeenCalled();
  });
});
