/**
 * System › one workspace — the container's own decisions: which transport
 * each act uses, what it sends, and that `returnToken` (not a hard-coded
 * string) rides on every one of them.
 *
 * ⚠️ `router` IS STUBBED and the bar's anchors are put in the document by
 * hand — see `Workspaces.test.tsx`'s own docblock, which this copies.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { get, post, visit } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post, visit } }));

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Workspace from '../Workspace';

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
  back: 'All workspaces',
  seeUsage: 'See what is in it',
  factsHeading: 'The workspace',
  nonprofitsHeading: 'Non-profits',
  peopleHeading: 'Who is in it',
  teamsHeading: 'Teams',
  workHeading: 'What is in it',
  aiHeading: 'AI spend',
  verbsHeading: 'What can be done here',
  scheduleNote: 'Until then it is untouched, and the clock can be stopped from this page.',
  colPerson: 'Person',
  colEmail: 'Address',
  colRole: 'Role',
  colLastLogin: 'Last sign-in',
  colState: 'Access',
  cancel: 'Stop the clock',
  schedule: 'Start the clock',
  dialogCancel: 'Cancel',
};

function baseWorkspace(over: Partial<React.ComponentProps<typeof Workspace>['workspace']> = {}) {
  return {
    id: 5,
    name: 'Beta Ltd',
    chips: ['Individual', 'Workspace'],
    links: { back: '/system/workspaces', usage: '/system/usage?workspace=5' },
    facts: [{ label: 'Tier', value: 'Individual' }],
    waiver: null,
    people: [],
    peopleCapped: null,
    nobody: 'Nobody is in it. Nobody can wind it up either.',
    teams: [],
    noTeams: 'No teams. Nobody in it can reach a board through one.',
    teamsCapped: null,
    counts: [{ label: 'Boards', value: '0' }],
    ai: [{ label: 'AI this month', value: '$ 0.00' }],
    verb: 'schedule' as const,
    verbHint: null,
    confirmBody: 'In 7 days Beta Ltd is deleted outright, with its 0 spaces and its 0 tasks.',
    confirmTyped: 'Type Beta Ltd to confirm',
    ...over,
  };
}

function draw(over: Partial<React.ComponentProps<typeof Workspace>> = {}) {
  return render(
    <Workspace
      title="Beta Ltd"
      url="/system/workspaces/5"
      flash={null}
      workspace={baseWorkspace()}
      returnToken="workspace"
      labels={labels}
      {...over}
    />
  );
}

describe('the app bar', () => {
  it('draws one bare span per chip, with no separator between them', () => {
    draw();

    // Scoped to the chips row itself — "Individual" also appears as a fact's
    // value further down the page.
    const chips = within(document.querySelector('.app-bar-chips') as HTMLElement);

    expect(chips.getByText('Individual')).toBeTruthy();
    expect(chips.getByText('Workspace')).toBeTruthy();
    expect(document.querySelector('.dot')).toBeNull();
  });
});

describe('the two links out', () => {
  it('visits back through router.visit, and See usage as a full page load', () => {
    draw();

    fireEvent.click(screen.getByText('All workspaces'));
    expect(visit).toHaveBeenCalledWith('/system/workspaces');

    fireEvent.click(screen.getByText('See what is in it'));
    expect(window.location.assign).toHaveBeenCalledWith('/system/usage?workspace=5');

    expect(get).not.toHaveBeenCalled();
  });
});

describe('a person s row', () => {
  it('visits that person s own href through router.visit', () => {
    draw({
      workspace: baseWorkspace({
        people: [
          {
            id: 903,
            href: '/system/users/903',
            name: 'Work Er',
            email: 'worker@detail.test',
            role: 'Member',
            lastLogin: 'Never',
            state: { label: 'Allowed', chip: false },
          },
        ],
      }),
    });

    fireEvent.click(screen.getByText('Work Er'));

    expect(visit).toHaveBeenCalledWith('/system/users/903');
  });
});

/**
 * ⚠️ THE DESTRUCTIVE PATHS, AND `returnToken` HAS TO RIDE ON BOTH. The
 * controller's `answer()` reads it to decide whether to redirect back to this
 * workspace or to the list — a screen that hard-coded `'workspace'` instead of
 * reading the prop would still pass every test here while silently drifting
 * from `SystemWorkspacesController::RETURN_WORKSPACE` the day that changed.
 */
describe('scheduling and cancelling', () => {
  it('posts the typed name and the return token to the schedule endpoint', () => {
    draw({ returnToken: 'workspace' });

    fireEvent.click(screen.getByText('Start the clock'));
    fireEvent.change(screen.getByLabelText('Type Beta Ltd to confirm'), { target: { value: 'Beta Ltd' } });

    // Scoped to the dialog itself, and the LAST match within it: its own
    // title repeats the same "Start the clock" text the confirm button does.
    const dialog = within(screen.getByTestId('system-workspace-schedule'));
    const buttons = dialog.getAllByText('Start the clock');

    fireEvent.click(buttons[buttons.length - 1] as HTMLElement);

    expect(post).toHaveBeenCalledWith(
      '/system/workspaces/5/schedule',
      { name: 'Beta Ltd', return: 'workspace' },
      { preserveScroll: true }
    );
  });

  it('posts only the return token to the cancel endpoint', () => {
    draw({ workspace: baseWorkspace({ verb: 'cancel' }), returnToken: 'workspace' });

    fireEvent.click(screen.getByText('Stop the clock'));

    expect(post).toHaveBeenCalledWith(
      '/system/workspaces/5/cancel',
      { return: 'workspace' },
      { preserveScroll: true }
    );
  });

  it('sends whatever returnToken the controller actually gave it, not a fixed string', () => {
    draw({ workspace: baseWorkspace({ verb: 'cancel' }), returnToken: 'something-else' });

    fireEvent.click(screen.getByText('Stop the clock'));

    expect(post).toHaveBeenCalledWith(
      '/system/workspaces/5/cancel',
      { return: 'something-else' },
      { preserveScroll: true }
    );
  });
});

describe('the flash', () => {
  it('is said once when a fresh flash prop arrives', () => {
    draw({ flash: { message: 'Beta Ltd is no longer due to be deleted.', type: 'success' } });

    expect(said).toEqual([{ message: 'Beta Ltd is no longer due to be deleted.', status: 'success' }]);
  });
});
