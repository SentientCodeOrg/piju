/**
 * System › Orphaned spaces: the decisions this container makes over
 * Inertia — the search URL, the trash POST body, the pager links and the
 * flash — none of which `SpacesView`'s own tests can reach, since that
 * component knows no transport at all.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND. `<x-app-bar>` emits
 * them on a real page; `AppBarPage` portals into them and draws nothing when
 * they are absent, which would make every assertion below vacuously pass —
 * see `Trash.test.tsx`'s own docblock, the pattern this copies.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Spaces, { type SpacesProps } from '../Spaces';

/** ⚠️ HOISTED, so the mock exists before `Spaces` imports `@inertiajs/react`. */
const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post } }));

/** What the product's flash was told, in order — see `Trash.test.tsx`. */
let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();
  get.mockClear();
  post.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const BOARD = {
  id: 1,
  name: 'Marketing site',
  archived: false,
  archivedChip: null,
  workspace: 'Alpha Ltd',
  tasks: '16',
  reason: 'nobody',
  reasonLabel: 'Everyone who could open it was deleted',
  reasonHint: null,
  created: '04/09/2026',
  suspended: false,
  canTrash: true,
  confirmBody: 'Everything on Marketing site goes to the bin — 16 tasks in Alpha Ltd.',
  confirmTyped: 'Type Marketing site to confirm',
};

function draw(over: Partial<SpacesProps> = {}) {
  return render(
    <Spaces
      boards={[BOARD]}
      matched={1}
      matchedChip="one space"
      search=""
      lead="Spaces nobody can open."
      retentionNote="It is hard-deleted 30 days later."
      pager={{ showing: 'Showing 1–1 of 1', hasPrevious: false, hasNext: false, previousUrl: null, nextUrl: null }}
      labels={{
        colSpace: 'Space',
        colWorkspace: 'Workspace',
        colTasks: 'Tasks',
        colReason: 'Why',
        colCreated: 'Created',
        searchLabel: 'Space or workspace name',
        searchPlaceholder: 'Space or workspace name',
        go: 'Show',
        trash: 'Move to bin',
        cancel: 'Cancel',
        none: 'Every space has somebody who can open it.',
        pagerPrevious: 'Previous',
        pagerNext: 'Next',
      }}
      title="Orphaned spaces"
      url="/system/spaces"
      flash={null}
      {...over}
    />
  );
}

describe('the app bar', () => {
  it('draws the title and the matched chip through the portal anchors', () => {
    draw();

    expect(screen.getByText('Orphaned spaces')).toBeTruthy();
    expect(screen.getByText('one space')).toBeTruthy();
  });
});

describe('search', () => {
  it('visits /system/spaces with the typed term as q', () => {
    draw();

    fireEvent.change(screen.getByPlaceholderText('Space or workspace name'), { target: { value: 'product' } });
    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/spaces?q=product');
  });

  it('drops q entirely when the search is cleared, not send q=', () => {
    draw({ search: 'old term' });

    fireEvent.change(screen.getByPlaceholderText('Space or workspace name'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/spaces');
  });
});

/**
 * ⚠️ THE IRREVERSIBLE VERB. `SpacesView`'s own tests prove the confirm gate;
 * this proves the request that gate unlocks carries exactly what the Blade
 * `<form>` posted — the typed name and the search the list is reading.
 */
describe('trashing a board', () => {
  it('posts the typed name and the current search to the trash endpoint', () => {
    draw({ search: 'market' });

    fireEvent.click(screen.getByTestId('system-space-trash-open-1'));

    const panel = within(screen.getByTestId('system-space-trash-panel-1'));

    fireEvent.change(panel.getByLabelText('Type Marketing site to confirm'), {
      target: { value: 'Marketing site' },
    });
    fireEvent.click(panel.getByRole('button', { name: 'Move to bin' }));

    expect(post).toHaveBeenCalledWith(
      '/system/spaces/1/trash',
      { name: 'Marketing site', q: 'market' },
      { preserveScroll: true }
    );
  });

  it('does not post before the reader types anything and confirms', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-space-trash-open-1'));

    expect(post).not.toHaveBeenCalled();
  });
});

describe('the pager', () => {
  it('visits previousUrl exactly as given', () => {
    draw({
      pager: {
        showing: 'Showing 51–80 of 80',
        hasPrevious: true,
        hasNext: false,
        previousUrl: '/system/spaces?page=1',
        nextUrl: null,
      },
    });

    fireEvent.click(screen.getAllByText('Previous')[0] as HTMLElement);

    expect(get).toHaveBeenCalledWith('/system/spaces?page=1');
  });

  it('visits nextUrl exactly as given', () => {
    draw({
      pager: {
        showing: 'Showing 1–50 of 80',
        hasPrevious: false,
        hasNext: true,
        previousUrl: null,
        nextUrl: '/system/spaces?page=2',
      },
    });

    fireEvent.click(screen.getAllByText('Next')[0] as HTMLElement);

    expect(get).toHaveBeenCalledWith('/system/spaces?page=2');
  });
});

describe('the flash', () => {
  it('prints a fresh flash prop through the seam', () => {
    draw({ flash: { message: 'Marketing site is in the bin.', type: 'success' } });

    expect(said).toEqual([{ message: 'Marketing site is in the bin.', status: 'success' }]);
  });

  it('says nothing when there is no flash', () => {
    draw({ flash: null });

    expect(said).toEqual([]);
  });
});
