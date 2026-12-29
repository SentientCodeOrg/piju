/**
 * System › Orphaned workspaces — the container's own decisions: which
 * transport each act uses, and what it sends.
 *
 * ⚠️ `router` IS STUBBED because there is no Inertia page for it to visit —
 * see `Trash.test.tsx`'s own docblock for why, and for the shape this copies.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, exactly as Trash's own
 * container test does — `AppBarPage` portals into them and draws nothing when
 * they are absent, which would make every assertion below vacuously pass.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { get, post, visit } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post, visit } }));

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Workspaces from '../Workspaces';

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  get.mockClear();
  post.mockClear();
  visit.mockClear();
  said = captureFlashes();

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { assign: vi.fn(), href: '' },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const labels = {
  colWorkspace: 'Workspace',
  colPlan: 'Plan',
  colMembers: 'People',
  colSpaces: 'Spaces',
  colTasks: 'Tasks',
  colReason: 'Why',
  colCreated: 'Created',
  searchLabel: 'Workspace name',
  searchPlaceholder: 'Workspace name',
  go: 'Show',
  cancel: 'Stop the clock',
  schedule: 'Start the clock',
  dialogCancel: 'Cancel',
  none: 'Every workspace has somebody in it.',
  pagerPrevious: 'Previous',
  pagerNext: 'Next',
};

const workspace = {
  id: 1,
  name: 'Alpha Ltd',
  href: '/system/workspaces/1',
  dueChip: null as string | null,
  plan: 'Individual',
  members: '0',
  spaces: '3',
  tasks: '11',
  reasonLabel: 'Everybody in it was deleted or removed',
  reasonHint: null as string | null,
  suspended: false,
  created: '01/02/2026',
  verb: 'schedule' as const,
  confirmBody: 'In 7 days Alpha Ltd is deleted outright, with its 3 spaces and its 11 tasks.',
  confirmTyped: 'Type Alpha Ltd to confirm',
};

function draw(over: Partial<React.ComponentProps<typeof Workspaces>> = {}) {
  return render(
    <Workspaces
      title="Orphaned workspaces"
      url="/system/workspaces"
      flash={null}
      workspaces={[workspace]}
      matched={1}
      matchedChip="1 workspace"
      search=""
      lead="Workspaces nobody is in."
      scheduleNote="Until then it is untouched, and the clock can be stopped from this page."
      pager={{
        page: 1,
        first: 1,
        last: 1,
        matched: 1,
        needed: false,
        hasPrevious: false,
        hasNext: false,
        previousUrl: null,
        nextUrl: null,
        showing: 'Showing 1–1 of 1',
      }}
      labels={labels}
      {...over}
    />
  );
}

describe('the app bar', () => {
  it('draws the matched-count chip', () => {
    draw();

    expect(screen.getByText('1 workspace')).toBeTruthy();
  });
});

describe('opening a workspace', () => {
  it('visits through router.visit, not a full page load', () => {
    draw();

    fireEvent.click(screen.getByText('Alpha Ltd'));

    expect(visit).toHaveBeenCalledWith('/system/workspaces/1');
    expect(get).not.toHaveBeenCalled();
    expect(window.location.assign).not.toHaveBeenCalled();
  });
});

describe('searching', () => {
  it('visits the list with q set, and with none when the field is cleared', () => {
    draw();

    fireEvent.change(screen.getByPlaceholderText('Workspace name'), { target: { value: 'Marketing' } });
    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/workspaces?q=Marketing');
  });

  it('builds no query at all for an empty search', () => {
    draw();

    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/workspaces');
  });
});

describe('the pager', () => {
  it('visits previousUrl/nextUrl exactly as given', () => {
    draw({
      pager: {
        page: 2,
        first: 51,
        last: 100,
        matched: 340,
        needed: true,
        hasPrevious: true,
        hasNext: true,
        previousUrl: '/system/workspaces?page=1',
        nextUrl: '/system/workspaces?page=3',
        showing: 'Showing 51–100 of 340',
      },
    });

    fireEvent.click(screen.getAllByText('Next')[0] as HTMLElement);
    expect(get).toHaveBeenCalledWith('/system/workspaces?page=3');

    fireEvent.click(screen.getAllByText('Previous')[0] as HTMLElement);
    expect(get).toHaveBeenCalledWith('/system/workspaces?page=1');
  });
});

/**
 * ⚠️ THE DESTRUCTIVE PATHS. Scheduling a deletion and stopping one are the
 * only writes on this screen, and both have to carry the body the Blade form
 * posted — the hidden `q`, and for schedule, the typed name.
 */
describe('scheduling and cancelling', () => {
  it('posts the typed name and the current search to the schedule endpoint', () => {
    draw({ search: 'Alpha' });

    fireEvent.click(screen.getByText('Start the clock'));
    fireEvent.change(screen.getByLabelText('Type Alpha Ltd to confirm'), { target: { value: 'Alpha Ltd' } });

    // Scoped to the panel, which sits below the table rather than in the row,
    // and to its button: the panel's own title repeats the same "Start the
    // clock" text the confirm button does.
    const panel = within(screen.getByTestId('system-workspace-schedule-1'));

    fireEvent.click(panel.getByRole('button', { name: 'Start the clock' }));

    expect(post).toHaveBeenCalledWith(
      '/system/workspaces/1/schedule',
      { name: 'Alpha Ltd', q: 'Alpha' },
      { preserveScroll: true }
    );
  });

  it('posts the current search, and nothing else, to the cancel endpoint', () => {
    draw({ workspaces: [{ ...workspace, verb: 'cancel', dueChip: 'Deleting 12/09/2026' }], search: 'Alpha' });

    fireEvent.click(screen.getByText('Stop the clock'));

    expect(post).toHaveBeenCalledWith('/system/workspaces/1/cancel', { q: 'Alpha' }, { preserveScroll: true });
  });
});

describe('the flash', () => {
  it('is said once when a fresh flash prop arrives', () => {
    draw({ flash: { message: 'Alpha Ltd is due to be deleted on 12/09/2026.', type: 'success' } });

    expect(said).toEqual([{ message: 'Alpha Ltd is due to be deleted on 12/09/2026.', status: 'success' }]);
  });
});

describe('the table', () => {
  it('draws the row from the workspaces prop', () => {
    draw();

    expect(within(screen.getByTestId('system-workspaces-table')).getByText('Alpha Ltd')).toBeTruthy();
  });
});
