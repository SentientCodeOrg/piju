/**
 * System › Jobs: retry (no confirmation) and forget (asks first) — the two
 * decisions this component makes over a failed job — plus the schedule and
 * push panels' own conditional lines.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { JobsView, type JobsFailedRow, type JobsTaskRow, type JobsViewProps } from '../../components/system/JobsView';

const TASK: JobsTaskRow = {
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

const FAILED: JobsFailedRow = {
  uuid: 'abc-123',
  job: 'App\\Jobs\\SendTaskReminder',
  queue: 'default',
  failedAt: '04/09/2026 08:00:00',
  why: 'RuntimeException: the first line',
  forgetBody: 'App\\Jobs\\SendTaskReminder goes, and with it the only record that the work was ever attempted.',
  forgetNote: 'There is no undo. Put it back on the queue instead if there is any chance it should still run.',
};

function defaultProps(): JobsViewProps {
  return {
    queue: { pending: '0', reserved: '0', delayed: '0', oldest: 'Nothing waiting' },
    queueHint: null,
    batchesHint: null,
    push: {
      platforms: [
        { label: 'Apple (APNs)', state: 'Logging only', devices: 'no handsets' },
        { label: 'Android (FCM)', state: 'Logging only', devices: 'no handsets' },
      ],
      hint: null,
    },
    ssr: { renderer: 'Answering', bundle: 'Built', hint: null },
    scheduleNote: 'A task counts as late 30 minutes after it was due.',
    tasks: [TASK],
    failed: [FAILED],
    pager: { showing: 'Showing 1–1 of 1', hasPrevious: false, hasNext: false },
    labels: {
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
    },
    queueIcon: <i data-testid="queue-icon" />,
    pushIcon: <i data-testid="push-icon" />,
    ssrIcon: <i data-testid="ssr-icon" />,
    scheduleIcon: <i data-testid="schedule-icon" />,
    failedIcon: <i data-testid="failed-icon" />,
    onRetry: vi.fn(),
    onForget: vi.fn(),
    onPrevious: vi.fn(),
    onNext: vi.fn(),
  };
}

function draw(over: Partial<JobsViewProps> = {}) {
  return render(<JobsView {...defaultProps()} {...over} />);
}

describe('retrying a failed job', () => {
  it('calls onRetry immediately, with no confirmation', () => {
    const onRetry = vi.fn();

    draw({ onRetry });
    fireEvent.click(screen.getByTestId('system-job-retry-abc-123'));

    expect(onRetry).toHaveBeenCalledWith('abc-123');
    expect(screen.queryByTestId('system-job-forget-panel-abc-123')).toBeNull();
  });
});

/**
 * ⚠️ THE DESTRUCTIVE ONE. A failed job is the only record that the work was
 * ever attempted, so forgetting it asks first — a `ConfirmPanel` under its
 * own row, exactly as the spaces screen's trash button does.
 */
describe('forgetting a failed job', () => {
  it('asks first, and does not call onForget before the reader confirms', () => {
    const onForget = vi.fn();

    draw({ onForget });
    fireEvent.click(screen.getByTestId('system-job-forget-open-abc-123'));

    expect(
      within(screen.getByTestId('system-job-forget-panel-abc-123')).getByText(FAILED.forgetBody)
    ).toBeTruthy();
    expect(onForget).not.toHaveBeenCalled();
  });

  it('calls onForget with the uuid once confirmed', () => {
    const onForget = vi.fn();

    draw({ onForget });
    fireEvent.click(screen.getByTestId('system-job-forget-open-abc-123'));
    fireEvent.click(
      within(screen.getByTestId('system-job-forget-panel-abc-123')).getByRole('button', { name: 'Forget it' })
    );

    expect(onForget).toHaveBeenCalledWith('abc-123');
  });

  it('closes the panel on cancel without calling onForget', () => {
    const onForget = vi.fn();

    draw({ onForget });
    fireEvent.click(screen.getByTestId('system-job-forget-open-abc-123'));
    fireEvent.click(within(screen.getByTestId('system-job-forget-panel-abc-123')).getByText('Cancel'));

    expect(screen.queryByTestId('system-job-forget-panel-abc-123')).toBeNull();
    expect(onForget).not.toHaveBeenCalled();
  });
});

describe('the schedule table', () => {
  it('draws the command only when it differs from the name', () => {
    const { rerender } = draw({ tasks: [TASK] });

    expect(screen.queryByText('inspire')).toBeNull();

    rerender(<JobsView {...defaultProps()} tasks={[{ ...TASK, command: 'inspire' }]} />);

    expect(screen.getByText('inspire')).toBeTruthy();
  });

  it('draws the never-run chip', () => {
    draw({ tasks: [{ ...TASK, chips: ['Never run'], outcome: null }] });

    expect(screen.getByText('Never run')).toBeTruthy();
  });

  it('draws a late chip alongside a failing-since chip', () => {
    draw({ tasks: [{ ...TASK, chips: ['Late', 'failed 3 times in a row'], outcome: null }] });

    expect(screen.getByText('Late')).toBeTruthy();
    expect(screen.getByText('failed 3 times in a row')).toBeTruthy();
  });

  it('draws the last error as its own chip, never folded into the outcome text', () => {
    draw({ tasks: [{ ...TASK, outcome: 'Threw', lastError: 'RuntimeException' }] });

    expect(screen.getByText('Threw')).toBeTruthy();
    expect(screen.getByText('RuntimeException')).toBeTruthy();
  });

  it('draws the no-tasks message when nothing is scheduled', () => {
    draw({ tasks: [] });

    expect(screen.getByText('Nothing is scheduled.')).toBeTruthy();
  });
});

describe('the queue and push panels', () => {
  it('draws the queue hint only when there is one', () => {
    const { rerender } = draw({ queueHint: null });

    expect(screen.queryByText('Work has been waiting more than 15 minutes.')).toBeNull();

    rerender(<JobsView {...defaultProps()} queueHint="Work has been waiting more than 15 minutes." />);

    expect(screen.getByText('Work has been waiting more than 15 minutes.')).toBeTruthy();
  });

  it('draws every push platform card with its label, state and device count', () => {
    draw();

    expect(screen.getByText('Apple (APNs)')).toBeTruthy();
    expect(screen.getAllByText('Logging only')).toHaveLength(2);
    expect(screen.getAllByText('no handsets')).toHaveLength(2);
  });

  it('draws the push hint only when there is one', () => {
    const { rerender } = draw({ push: { ...defaultProps().push, hint: null } });

    expect(screen.queryByText('No push credentials are configured.')).toBeNull();

    rerender(
      <JobsView
        {...defaultProps()}
        push={{ ...defaultProps().push, hint: 'No push credentials are configured.' }}
      />
    );

    expect(screen.getByText('No push credentials are configured.')).toBeTruthy();
  });
});

describe('the failed-jobs pager', () => {
  it('is drawn above and below the table and reaches onNext', () => {
    const onNext = vi.fn();

    draw({
      pager: { showing: 'Showing 1–50 of 80', hasPrevious: false, hasNext: true },
      onNext,
    });

    expect(screen.getByTestId('system-jobs-pager')).toBeTruthy();
    expect(screen.getByTestId('system-jobs-pager-foot')).toBeTruthy();

    fireEvent.click(within(screen.getByTestId('system-jobs-pager')).getByText('Next'));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('draws the no-failures message when nothing has failed', () => {
    draw({ failed: [] });

    expect(screen.getByText('Nothing has failed.')).toBeTruthy();
  });
});
