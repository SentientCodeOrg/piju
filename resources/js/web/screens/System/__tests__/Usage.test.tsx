/**
 * The bits of the usage screen the server cannot decide: that the picker's
 * two selects and its Go button/Enter each reach `router.get` with
 * `workspace`/`tier`/`q` and nothing else, that typing in the search box
 * debounces a fetch to the picker endpoint and refills the workspace
 * `<select>` rather than navigating, that a sort and a "busiest workspaces"
 * row both re-query this same screen through `router.get`, and that the
 * flash prop prints exactly once.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Trash.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make the masthead assertions pass for the wrong
 * reason.
 *
 * ⚠️ `fetch` IS STUBBED PER TEST, NOT GLOBALLY MOCKED IN SETUP — the picker
 * lookup is the one thing on this screen that talks to the network directly
 * rather than through `@inertiajs/react`, and only the debounce test needs
 * it to answer anything.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Usage from '../Usage';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get } }));

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();
  get.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const LABELS = {
  dateline: 'Every space in one workspace, counted — superadmins only',
  workspaceLabel: 'Workspace',
  workspaceSearchPlaceholder: 'Name, address or id',
  workspaceGo: 'Show',
  tierLabel: 'Plan',
  productHeading: 'The whole product',
  productBiggestHeading: 'The 5 busiest workspaces',
  productColWorkspace: 'Workspace',
  productColPeople: 'People',
  productColSpaces: 'Spaces',
  productColTasks: 'Tasks',
  productColFiles: 'Files',
  productColDisk: 'On disk',
  spacesHeading: 'Spaces',
  workHeading: 'Work',
  filesHeading: 'Files',
  heaviestHeading: 'The ten heaviest',
  heaviestNote: 'Named so they can be found, and named only.',
  heaviestEmpty: 'Nothing has been attached to anything yet.',
  heaviestColFile: 'File',
  heaviestColSize: 'Size',
  heaviestColUploader: 'Uploaded by',
  heaviestColWhen: 'Uploaded',
  peopleHeading: 'People',
  membersNote: 'The space columns count private and team spaces.',
  empty: 'Nobody has access yet, and nothing has been made.',
  superadmin: 'superadmin',
};

function draw(over: Partial<React.ComponentProps<typeof Usage>> = {}) {
  return render(
    <Usage
      title="Usage"
      url="/system/usage"
      flash={null}
      workspace={9}
      workspaceName="Alpha Ltd"
      workspaceLine={{ kindChip: 'Workspace', planChip: 'Plan: Max', members: '3 people in it' }}
      workspaces={[
        { id: 9, label: 'Alpha Ltd — boss@example.test' },
        { id: 10, label: 'Beta Ltd — beta@example.test' },
      ]}
      tier="all"
      tiers={[
        { value: 'all', label: 'Every plan (2)' },
        { value: 'max', label: 'Max (1)' },
      ]}
      search=""
      listNote={null}
      privacyNote="Numbers, plus the names of the ten heaviest files."
      product={{
        totals: [{ label: 'Workspaces', value: '2' }],
        biggest: [
          {
            id: 9,
            name: 'Alpha Ltd',
            planChip: 'Max',
            href: '/system/usage?workspace=9&tier=all&q=',
            people: '10',
            spaces: '4',
            tasks: '120',
            files: '8',
            disk: '4.2 MB',
          },
        ],
      }}
      spaces={[{ label: 'Spaces', value: '4' }]}
      work={[{ label: 'Tasks', value: '120' }]}
      files={[{ label: 'Files', value: '8' }]}
      heaviest={[
        { name: 'Contract with the supplier.pdf', size: '1.4 MB', who: 'Staff', when: '20/08/2026', iconClass: 'fa-file-pdf' },
      ]}
      people={{
        totals: [
          { label: 'Have access', value: '5' },
          { label: 'Have used it', value: '4' },
        ],
        columns: [
          { key: 'name', label: 'Person', sortUrl: '/system/usage?workspace=9&tier=all&q=&sort=name&dir=asc', sort: null },
          {
            key: 'tasks_assigned_open',
            label: 'Assigned, open',
            sortUrl: '/system/usage?workspace=9&tier=all&q=&sort=tasks_assigned_open&dir=asc',
            sort: 'asc',
            align: 'right',
          },
        ],
        rows: [
          {
            key: 7,
            name: 'Alice Admin',
            initials: 'AA',
            avatarUrl: null,
            superadmin: false,
            chip: null,
            cells: [{ value: '3' }],
          },
        ],
      }}
      homeCards={{
        heading: 'Home cards, last 30 days',
        empty: 'No card activity yet.',
        columns: ['Card', 'Hidden', 'Opened'],
        rows: [{ card: 'Today', cells: ['3', '12'] }],
      }}
      labels={LABELS}
      {...over}
    />
  );
}

describe('the masthead', () => {
  it('draws the workspace name and the dateline through the app-bar portal', () => {
    draw();

    const masthead = within(document.getElementById('app-bar-page') as HTMLElement);

    expect(masthead.getByText('Alpha Ltd')).toBeTruthy();
    expect(masthead.getByText('Every space in one workspace, counted — superadmins only')).toBeTruthy();
  });
});

describe('the person disc', () => {
  it('is built with the same classes and structure as the Blade partial', () => {
    draw();

    const letters = screen.getByText('AA');

    expect(letters.className).toBe('tasks-person-letters');
    expect(letters.parentElement?.className).toBe('tasks-person tasks-person--sm is-assignee ');
  });

  it('marks the disc is-photo and draws the image when there is an avatar', () => {
    draw({
      people: {
        totals: [],
        columns: [{ key: 'name', label: 'Person', sortUrl: '/system/usage?sort=name&dir=asc', sort: null }],
        rows: [
          {
            key: 7,
            name: 'Alice Admin',
            initials: 'AA',
            avatarUrl: '/avatars/7.jpg',
            superadmin: false,
            chip: null,
            cells: [],
          },
        ],
      },
    });

    const img = screen.getByAltText('') as HTMLImageElement;

    expect(img.src).toContain('/avatars/7.jpg');
    expect(img.parentElement?.className).toContain('is-photo');
  });
});

describe('the home cards table', () => {
  it('draws the heading and a row per card', () => {
    draw();

    expect(screen.getByText('Home cards, last 30 days')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
  });

  it('draws nothing when an older page object has no homeCards', () => {
    draw({ homeCards: undefined });

    expect(screen.queryByText('Home cards, last 30 days')).toBeNull();
  });
});

describe('the workspace picker', () => {
  it('re-queries this screen when a different workspace is chosen', () => {
    draw();

    fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: '10' } });

    expect(get).toHaveBeenCalledWith('/system/usage?workspace=10&tier=all');
  });

  it('re-queries this screen when the plan filter changes, carrying the chosen workspace', () => {
    draw();

    fireEvent.change(screen.getByLabelText('Plan'), { target: { value: 'max' } });

    expect(get).toHaveBeenCalledWith('/system/usage?workspace=9&tier=max');
  });

  it('submits workspace, tier and q — and nothing else — on Go, resetting the sort', () => {
    draw({ search: 'alpha' });

    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/usage?workspace=9&tier=all&q=alpha');
  });

  it('sends no q at all when the search box is empty', () => {
    draw();

    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/usage?workspace=9&tier=all');
  });
});

describe('the live workspace search', () => {
  // ⚠️ REAL TIMERS, NOT FAKE ONES. `waitFor`'s own polling is built on
  // `setTimeout`, which fake timers freeze along with the 250ms debounce —
  // the two do not mix without hand-advancing both in lockstep. A real
  // 250ms wait is a small, honest cost for proving the debounce itself
  // fires, exactly once, and not before somebody stops typing.
  it('debounces 250ms then asks the picker endpoint and refills the select, keeping the chosen workspace selected even when the refill drops it', async () => {
    // ⚠️ THE REFILL DELIBERATELY OMITS WORKSPACE 9 — the one selected in
    // `draw()`'s own props — so this proves the merge itself, not the
    // trivial case where the server happened to send it back.
    const fetchMock = vi.fn().mockResolvedValue({
      json: () =>
        Promise.resolve({
          workspaces: [{ value: '11', text: 'Gamma Ltd', detail: '' }],
        }),
    });

    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.change(screen.getByPlaceholderText('Name, address or id'), { target: { value: 'a' } });

    expect(fetchMock).not.toHaveBeenCalled();

    await waitFor(
      () =>
        expect(fetchMock).toHaveBeenCalledWith(
          '/system/workspaces/picker?tier=all&q=a',
          expect.objectContaining({
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
            credentials: 'same-origin',
          })
        ),
      { timeout: 1000 }
    );

    await waitFor(() => expect(screen.getByText('Gamma Ltd')).toBeTruthy());

    const select = screen.getByLabelText('Workspace') as HTMLSelectElement;

    // Still selected, still under its own original label, and put back at
    // the head of the list — not left off it, and not drawn a second time.
    expect(select.value).toBe('9');
    expect(select.options).toHaveLength(2);
    expect(select.options[0].value).toBe('9');
    expect(select.options[0].text).toBe('Alpha Ltd — boss@example.test');

    // The round trip itself only happens on Enter, Go or an actual select change.
    expect(get).not.toHaveBeenCalled();
  });

  it('does not duplicate the chosen workspace when the refill already includes it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: () =>
        Promise.resolve({
          workspaces: [
            { value: '9', text: 'Alpha Ltd', detail: 'boss@example.test' },
            { value: '11', text: 'Gamma Ltd', detail: '' },
          ],
        }),
    });

    vi.stubGlobal('fetch', fetchMock);

    draw();

    fireEvent.change(screen.getByPlaceholderText('Name, address or id'), { target: { value: 'a' } });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('Gamma Ltd')).toBeTruthy());

    const select = screen.getByLabelText('Workspace') as HTMLSelectElement;

    expect(select.options).toHaveLength(2);
    expect(select.value).toBe('9');
  });
});

describe('sorting the people table', () => {
  it('re-queries the column\'s own sortUrl', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-usage-sort-tasks_assigned_open'));

    expect(get).toHaveBeenCalledWith('/system/usage?workspace=9&tier=all&q=&sort=tasks_assigned_open&dir=asc');
  });
});

describe('a busiest-workspaces row', () => {
  it('re-queries this same screen through router.get, not a full navigation', () => {
    draw();

    fireEvent.click(screen.getByRole('link', { name: 'Alpha Ltd' }));

    expect(get).toHaveBeenCalledWith('/system/usage?workspace=9&tier=all&q=');
  });
});

describe('the flash', () => {
  it('is printed through TasksFlash.say when the controller redirected with one', () => {
    draw({ flash: { message: 'Something happened.', type: 'success' } });

    expect(said).toEqual([{ message: 'Something happened.', status: 'success' }]);
  });

  it('says nothing on a plain load with no flash', () => {
    draw({ flash: null });

    expect(said).toHaveLength(0);
  });
});
