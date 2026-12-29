/**
 * The bits of the audit screen the server cannot decide: that picking a
 * filter, walking to the newest page and walking to an older one are each an
 * Inertia visit to the right URL, that a subject link is an Inertia visit too
 * but through `router.visit` rather than `router.get`, and that the flash
 * prop prints exactly once.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Trash.test.tsx`
 * does — see that file's own docblock for why a missing anchor would make
 * these assertions pass for the wrong reason.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Audit from '../Audit';
import type { AuditEntry } from '@piju/ui/components/system/AuditView';

const { get, post, visit } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post, visit } }));

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();
  get.mockClear();
  post.mockClear();
  visit.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const ENTRY: AuditEntry = {
  id: 1,
  at: '05/09/2026 10:00:00',
  actor: 'root@audit.test',
  actionLabel: 'Suspended an account',
  subject: { label: 'leaver@audit.test', href: '/system/users/813', id: '#813', typeLabel: 'Account' },
  details: [],
};

const LABELS = {
  intro: 'Every act a superadmin has taken in this section, newest first.',
  filter: 'Act',
  filterAll: 'Everything',
  colWhen: 'When',
  colWho: 'Who',
  colAct: 'Act',
  colSubject: 'Subject',
  colDetails: 'Details',
  console: 'From the console',
  newest: 'Back to the newest',
  older: 'Show earlier entries',
  none: 'Nothing recorded.',
};

function draw(over: Partial<React.ComponentProps<typeof Audit>> = {}) {
  return render(
    <Audit
      title="Audit"
      url="/system/audit"
      flash={null}
      entries={[ENTRY]}
      actions={[{ value: 'user.suspend', label: 'Suspended an account' }]}
      action={null}
      topUrl={null}
      olderUrl={null}
      count={1}
      countChip="1 entry"
      labels={LABELS}
      {...over}
    />
  );
}

describe('the masthead', () => {
  it('draws the title and the count chip through the app-bar portal', () => {
    draw();

    expect(screen.getByText('Audit')).toBeTruthy();
    expect(screen.getByText('1 entry')).toBeTruthy();
  });
});

describe('the act filter', () => {
  it('visits the audit log with the chosen action', () => {
    draw();

    fireEvent.change(screen.getByLabelText('Act'), { target: { value: 'user.suspend' } });

    expect(get).toHaveBeenCalledWith('/system/audit?action=user.suspend');
  });

  it('drops the action query entirely for "Everything"', () => {
    draw({ action: 'user.suspend' });

    fireEvent.change(screen.getByLabelText('Act'), { target: { value: '' } });

    expect(get).toHaveBeenCalledWith('/system/audit');
  });
});

describe('walking the log', () => {
  it('visits topUrl when "back to the newest" is pressed', () => {
    draw({ topUrl: '/system/audit' });

    fireEvent.click(screen.getByText('Back to the newest'));

    expect(get).toHaveBeenCalledWith('/system/audit');
  });

  it('visits olderUrl when "show earlier entries" is pressed', () => {
    draw({ olderUrl: '/system/audit?before=100' });

    fireEvent.click(screen.getByText('Show earlier entries'));

    expect(get).toHaveBeenCalledWith('/system/audit?before=100');
  });
});

describe('opening a subject', () => {
  it('visits through router.visit, not router.get and not a full navigation', () => {
    draw();
    fireEvent.click(screen.getByText('leaver@audit.test'));

    expect(visit).toHaveBeenCalledWith('/system/users/813');
    expect(get).not.toHaveBeenCalled();
  });
});

describe('the flash', () => {
  it('is printed through TasksFlash.say when present', () => {
    draw({ flash: { message: 'Something happened.', type: 'danger' } });

    expect(said).toEqual([{ message: 'Something happened.', status: 'danger' }]);
  });
});
