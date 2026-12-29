/**
 * System › Overview — the container's own decisions: that the `overview`
 * prop reaches `OverviewView` unchanged, and that opening an alert is
 * `router.visit`, never a full page load. See `Workspaces.test.tsx`'s own
 * docblock for why `router` is stubbed and the bar's anchors are put in the
 * document by hand.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { get, post, visit } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post, visit } }));

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Overview, { type OverviewProps } from '../Overview';

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  get.mockClear();
  post.mockClear();
  visit.mockClear();
  said = captureFlashes();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function draw(over: Partial<OverviewProps> = {}) {
  return render(
    <Overview
      title="Overview"
      url="/system"
      flash={null}
      overview={{
        hint: 'Refreshed every few minutes.',
        healthLabel: 'Health',
        attentionLabel: 'Needs you',
        allClear: 'Nothing needs you right now.',
        cards: [
          { label: 'Workspaces', value: '128' },
          { label: 'People', value: '340' },
          { label: 'Spaces', value: '512' },
          { label: 'Storage used', value: '4.2 GB' },
          { label: 'Queue', value: '0 waiting' },
        ],
        alerts: [
          { text: '3 workspaces are due to be deleted', href: '/system/workspaces', tone: 'info' },
          { text: '2 jobs have failed', href: '/system/jobs', tone: 'warning' },
        ],
      }}
      {...over}
    />
  );
}

describe('the overview prop', () => {
  it('reaches OverviewView unchanged — every card and every alert draws', () => {
    draw();

    expect(screen.getByText('Health')).toBeTruthy();
    expect(screen.getByText('Workspaces')).toBeTruthy();
    expect(screen.getByText('128')).toBeTruthy();
    expect(screen.getByText('Needs you')).toBeTruthy();
    expect(screen.getByText('3 workspaces are due to be deleted')).toBeTruthy();
    expect(screen.getByText('2 jobs have failed')).toBeTruthy();
  });

  /**
   * ⚠️ THE ICON NODES `OverviewView` CANNOT BUILD ITSELF. `<i>` is DOM, the
   * same reason `Jobs.tsx` builds its own five heading icons rather than
   * `JobsView` — see this file's own docblock. This proves the two nodes
   * this container builds (`fa-heart-pulse` for Health, `fa-bell` for Needs
   * you) actually land in the document rather than silently staying
   * undefined.
   */
  it('gives each heading its own font-awesome icon node', () => {
    const { container } = draw();

    expect(container.querySelector('i.fas.fa-heart-pulse')).toBeTruthy();
    expect(container.querySelector('i.fas.fa-bell')).toBeTruthy();
  });

  it('draws the allClear sentence, and no rows, when there are no alerts', () => {
    draw({
      overview: {
        hint: 'Refreshed every few minutes.',
        healthLabel: 'Health',
        attentionLabel: 'Needs you',
        allClear: 'Nothing needs you right now.',
        cards: [
          { label: 'Workspaces', value: '128' },
          { label: 'People', value: '340' },
          { label: 'Spaces', value: '512' },
          { label: 'Storage used', value: '4.2 GB' },
          { label: 'Queue', value: '0 waiting' },
        ],
        alerts: [],
      },
    });

    expect(screen.getByText('Nothing needs you right now.')).toBeTruthy();
    expect(screen.queryByText('2 jobs have failed')).toBeNull();
  });
});

describe('opening an alert', () => {
  it('visits through router.visit, with that row s own href, not a full page load', () => {
    draw();

    fireEvent.click(screen.getByText('2 jobs have failed'));

    expect(visit).toHaveBeenCalledWith('/system/jobs');
    expect(visit).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('the flash', () => {
  it('is said once when a fresh flash prop arrives', () => {
    draw({ flash: { message: 'Grace period ended for Alpha Ltd.', type: 'success' } });

    expect(said).toEqual([{ message: 'Grace period ended for Alpha Ltd.', status: 'success' }]);
  });
});
