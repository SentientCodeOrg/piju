/**
 * `bare` on the three review modals: a native host's own head carries the
 * title and ✕, so the modal draws neither, no "Close" ghost, and keeps Go.
 * Without it every one still draws them (web and desktop never pass it).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PlanCloseModal, type PlanCloseModalProps } from '../../../components/app/plan/PlanCloseModal';
import { PlanWeekCloseModal, type PlanWeekCloseModalProps, type PlanWeekCloseReview } from '../../../components/app/plan/PlanWeekCloseModal';
import { PlanWeekOpenModal, type PlanWeekOpenModalProps } from '../../../components/app/plan/PlanWeekOpenModal';

const icon = (glyph: string): React.ReactNode => <span data-testid={`icon:${glyph}`} aria-hidden />;

const close: PlanCloseModalProps = {
  noteMax: 500,
  streakText: '',
  stateText: '',
  totalsText: '',
  run: { said: 'A clock is running.', canStop: true, busy: false },
  doneOnPlan: [],
  doneOffPlan: [],
  unfinished: [
    { taskId: 5, title: 'Unfinished', url: '/t/5', said: '', verbs: ['done', 'tomorrow', 'letgo'], settled: null, refusal: null, busy: false },
  ],
  unreached: [],
  empty: false,
  noteValue: '',
  factsReady: true,
  goLabel: 'Close the day',
  busy: false,
  labels: {
    title: 'Close the day', lead: 'Lead', doneTitle: 'Done', groupPlanned: 'Planned', groupOffplan: 'Off plan',
    unfinishedTitle: 'Unfinished', unreachedTitle: 'Unreached', empty: 'Empty', noteLabel: 'Note', notePlaceholder: '…',
    dismiss: 'Close', runStop: 'Stop', runDiscard: 'Discard', verbDone: 'Done', verbTomorrow: 'Tomorrow', verbLetgo: 'Let go', close: 'Close',
  },
  onChangeNote: vi.fn(), onClose: vi.fn(), onGo: vi.fn(), onVerb: vi.fn(), onRunStop: vi.fn(), onRunDiscard: vi.fn(),
  icon,
  testID: 'm',
};

const weekOpen: PlanWeekOpenModalProps = {
  titleMax: 100,
  values: ['one', 'two'],
  busy: false,
  factsReady: true,
  fieldVersion: 0,
  movedSaid: '',
  labels: {
    title: 'This week', lead: 'Lead', placeholder: '…', lineLabel: (n) => `Line ${n}`, moveUp: (n) => `Up ${n}`,
    moveDown: (n) => `Down ${n}`, save: 'Save', close: 'Close',
  },
  onChangeLine: vi.fn(), onMove: vi.fn(), onClose: vi.fn(), onSave: vi.fn(),
  icon,
  testID: 'm',
};

const weekClose: PlanWeekCloseModalProps = {
  noteMax: 500,
  streakText: '', stateText: '', totalsText: '', goalText: '',
  intentions: [{ position: 1, title: 'Intent', held: false, refusal: null, busy: false }],
  days: [],
  empty: false,
  noteValue: '',
  factsReady: true,
  goLabel: 'Close the week',
  busy: false,
  labels: {
    title: 'Close the week', lead: 'Lead', intentionsTitle: 'Intentions', daysTitle: 'Days', empty: 'Empty',
    noteLabel: 'Note', notePlaceholder: '…', dismiss: 'Close', held: 'Held', dayClosed: 'Closed', close: 'Close',
  },
  onChangeNote: vi.fn(), onToggleHeld: vi.fn(), onClose: vi.fn(), onGo: vi.fn(),
  icon,
  testID: 'm',
} as PlanWeekCloseModalProps;

const gone = ['m-close', 'm-dismiss'];

describe.each([
  ['PlanCloseModal', (bare: boolean) => <PlanCloseModal {...close} bare={bare} />],
  ['PlanWeekOpenModal', (bare: boolean) => <PlanWeekOpenModal {...weekOpen} bare={bare} />],
  ['PlanWeekCloseModal', (bare: boolean) => <PlanWeekCloseModal {...weekClose} bare={bare} />],
])('%s', (_name, draw) => {
  it('bare draws no ✕ and no Close ghost, and keeps Go', () => {
    render(draw(true));

    gone.forEach((id) => expect(screen.queryByTestId(id)).toBeNull());
    expect(screen.getByTestId('m-go')).toBeTruthy();
  });

  it('not bare still draws the ✕ and the ghost', () => {
    render(draw(false));

    gone.forEach((id) => expect(screen.getByTestId(id)).toBeTruthy());
  });
});

describe('bare touch targets', () => {
  it('Close the day: verbs reach 44 high', () => {
    render(<PlanCloseModal {...close} bare />);

    expect((screen.getByTestId('m-row-5-done') as HTMLElement).style.minHeight).toBe('44px');
  });

  it('Close the day: verbs keep their height when not bare', () => {
    render(<PlanCloseModal {...close} />);

    expect((screen.getByTestId('m-row-5-done') as HTMLElement).style.minHeight).not.toBe('44px');
  });
});

describe('PlanWeekCloseModal review step', () => {
  const onVerb = vi.fn();
  const review: PlanWeekCloseReview = {
    sections: [{ key: 'overdue', title: 'Overdue', rows: [
      { taskId: 7, tenantId: 3, title: 'Send the invoice', url: '', said: '3 days late', verbs: ['done', 'snooze', 'someday', 'letgo'], settled: null, refusal: null, busy: false },
    ] }],
    footnote: '2 tasks parked for someday',
    verbLabels: { done: 'Done', snooze: 'Snooze a week', someday: 'Someday', letgo: 'Let go' },
    onVerb,
  };

  it('draws each list with the verbs the row carries and presses them by task and workspace', () => {
    render(<PlanWeekCloseModal {...weekClose} review={review} />);

    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText('2 tasks parked for someday')).toBeTruthy();
    fireEvent.click(screen.getByTestId('m-review-row-7-someday'));
    expect(onVerb).toHaveBeenCalledWith(7, 'someday', 3);
  });

  it('draws nothing for a null review', () => {
    render(<PlanWeekCloseModal {...weekClose} review={null} />);

    expect(screen.queryByText('Overdue')).toBeNull();
  });
});
