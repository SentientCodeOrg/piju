/**
 * System › Jobs: the decisions this container makes over Inertia — retry
 * posts with no confirmation, forget posts once `JobsView`'s own
 * `ConfirmPanel` has been agreed to, the pager visits exactly the URL it was
 * given, and the flash prints through the seam.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND — see
 * `Trash.test.tsx`'s own docblock, the pattern this copies.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Jobs, { type JobsProps } from '../Jobs';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post } }));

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

const TASK = {
  name: 'tasks:digest',
  command: null,
  expression: '0 7 * * *',
  last: '04/09/2026 07:00:00',
  chips: [],
  outcome: 'Fine',
  lastError: null,
  took: '1.5s',
  runs: '42',
};

const FAILED = {
  uuid: 'abc-123',
  job: 'App\\Jobs\\SendTaskReminder',
  queue: 'default',
  failedAt: '04/09/2026 08:00:00',
  why: 'RuntimeException: the first line',
  forgetBody: 'App\\Jobs\\SendTaskReminder goes, and with it the only record that the work was ever attempted.',
  forgetNote: 'There is no undo. Put it back on the queue instead if there is any chance it should still run.',
};

function draw(over: Partial<JobsProps> = {}) {
  return render(
    <Jobs
      queue={{ pending: '0', reserved: '0', delayed: '0', oldest: 'Nothing waiting' }}
      queueHint={null}
      batchesHint={null}
      push={{
        platforms: [
          { label: 'Apple (APNs)', state: 'Logging only', devices: 'no handsets' },
          { label: 'Android (FCM)', state: 'Logging only', devices: 'no handsets' },
        ],
        hint: null,
      }}
      ssr={{ renderer: 'Answering', bundle: 'Built', hint: null }}
      scheduleNote="A task counts as late 30 minutes after it was due."
      tasks={[TASK]}
      failed={[FAILED]}
      pager={{ showing: 'Showing 1–1 of 1', hasPrevious: false, hasNext: false, previousUrl: null, nextUrl: null }}
      late={0}
      failedTotal={1}
      lateChip="nothing late"
      failedChip="one failed job"
      labels={{
        queueHeading: 'The queue',
        pending: 'Waiting',
        reserved: 'Being worked on',
        delayed: 'Not due yet',
        oldest: 'Oldest waiting job',
        pushHeading: 'Push transport',
        ssrHeading: 'Server rendering',
        ssrRenderer: 'Render process',
        ssrBundle: 'Server bundle',
        scheduleHeading: 'Scheduled commands',
        colTask: 'Task',
        colWhen: 'When',
        colLast: 'Last finished',
        colOutcome: 'How it went',
        colTook: 'Took',
        colRuns: 'Runs',
        noTasks: 'Nothing is scheduled.',
        failedHeading: 'Jobs the queue gave up on',
        colJob: 'Job',
        colQueue: 'Queue',
        colFailedAt: 'Failed',
        colWhy: 'Why',
        retry: 'Put it back',
        forget: 'Forget it',
        noFailures: 'Nothing has failed.',
        cancel: 'Cancel',
        pagerPrevious: 'Previous',
        pagerNext: 'Next',
      }}
      title="Jobs"
      url="/system/jobs"
      flash={null}
      {...over}
    />
  );
}

describe('the app bar', () => {
  it('draws the title and both count chips', () => {
    draw();

    expect(screen.getByText('Jobs')).toBeTruthy();
    expect(screen.getByText('nothing late')).toBeTruthy();
    expect(screen.getByText('one failed job')).toBeTruthy();
  });
});

describe('retrying a failed job', () => {
  it('posts the uuid with no confirmation', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-job-retry-abc-123'));

    expect(post).toHaveBeenCalledWith('/system/jobs/retry', { uuid: 'abc-123' }, { preserveScroll: true });
  });
});

/**
 * ⚠️ THE DESTRUCTIVE VERB. `JobsView`'s own tests prove the confirm gate;
 * this proves the request that gate unlocks carries exactly the uuid the
 * Blade `<form>`'s hidden input did.
 */
describe('forgetting a failed job', () => {
  it('does not post before the reader confirms', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-job-forget-open-abc-123'));

    expect(post).not.toHaveBeenCalled();
  });

  it('posts the uuid once confirmed', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-job-forget-open-abc-123'));

    const panel = within(screen.getByTestId('system-job-forget-panel-abc-123'));

    fireEvent.click(panel.getByRole('button', { name: 'Forget it' }));

    expect(post).toHaveBeenCalledWith('/system/jobs/forget', { uuid: 'abc-123' }, { preserveScroll: true });
  });
});

describe('the pager', () => {
  it('visits previousUrl exactly as given', () => {
    draw({
      pager: {
        showing: 'Showing 51–80 of 80',
        hasPrevious: true,
        hasNext: false,
        previousUrl: '/system/jobs?page=1',
        nextUrl: null,
      },
    });

    fireEvent.click(screen.getAllByText('Previous')[0] as HTMLElement);

    expect(get).toHaveBeenCalledWith('/system/jobs?page=1');
  });

  it('visits nextUrl exactly as given', () => {
    draw({
      pager: {
        showing: 'Showing 1–50 of 80',
        hasPrevious: false,
        hasNext: true,
        previousUrl: null,
        nextUrl: '/system/jobs?page=2',
      },
    });

    fireEvent.click(screen.getAllByText('Next')[0] as HTMLElement);

    expect(get).toHaveBeenCalledWith('/system/jobs?page=2');
  });
});

describe('the flash', () => {
  it('prints a fresh flash prop through the seam', () => {
    draw({ flash: { message: 'App\\Jobs\\SendTaskReminder is back on the queue.', type: 'success' } });

    expect(said).toEqual([{ message: 'App\\Jobs\\SendTaskReminder is back on the queue.', status: 'success' }]);
  });

  it('says nothing when there is no flash', () => {
    draw({ flash: null });

    expect(said).toEqual([]);
  });
});
