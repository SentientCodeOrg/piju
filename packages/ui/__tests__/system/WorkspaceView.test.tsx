/**
 * System › one workspace — exercised the way the container actually drives
 * it: props and callbacks in, no transport, no translator. See the
 * component's own docblock for why `verb` is four-way rather than two.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WorkspaceView, type WorkspacePerson, type WorkspaceViewProps } from '../../components/system/WorkspaceView';

function labels(): WorkspaceViewProps['labels'] {
  return {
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
}

function person(over: Partial<WorkspacePerson> = {}): WorkspacePerson {
  return {
    id: 1,
    href: '/system/users/1',
    name: 'Bo Ss',
    email: 'boss@detail.test',
    role: 'Admin',
    lastLogin: 'Never',
    state: { label: 'Allowed', chip: false },
    ...over,
  };
}

function defaultProps(over: Partial<WorkspaceViewProps> = {}): WorkspaceViewProps {
  return {
    facts: [{ label: 'Tier', value: 'Individual' }],
    waiver: null,
    people: [person()],
    peopleCapped: null,
    nobody: 'Nobody is in it. Nobody can wind it up either.',
    teams: [],
    noTeams: 'No teams. Nobody in it can reach a board through one.',
    teamsCapped: null,
    counts: [{ label: 'Boards', value: '3' }],
    ai: [{ label: 'AI this month', value: '$ 0.00' }],
    verb: 'occupied',
    verbHint: 'Somebody is in that workspace now. Nothing was scheduled.',
    confirmBody: 'In 7 days Beta Ltd is deleted outright, with its 0 spaces and its 0 tasks.',
    confirmTyped: 'Type Beta Ltd to confirm',
    labels: labels(),
    onBack: vi.fn(),
    onSeeUsage: vi.fn(),
    onOpenPerson: vi.fn(),
    onCancel: vi.fn(),
    onSchedule: vi.fn(),
    ...over,
  };
}

describe('the verb, which the page reaches every workspace to compute', () => {
  it('offers Stop the clock when a deletion is scheduled, and reaches onCancel', () => {
    const onCancel = vi.fn();

    render(<WorkspaceView {...defaultProps({ verb: 'cancel', verbHint: null, onCancel })} />);

    expect(screen.queryByText('Start the clock')).toBeNull();
    fireEvent.click(screen.getByText('Stop the clock'));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('says why nothing can be scheduled when somebody can still reach it, and draws no button', () => {
    render(
      <WorkspaceView
        {...defaultProps({ verb: 'occupied', verbHint: 'Somebody is in that workspace now. Nothing was scheduled.' })}
      />
    );

    expect(screen.getByText('Somebody is in that workspace now. Nothing was scheduled.')).toBeTruthy();
    expect(screen.queryByText('Start the clock')).toBeNull();
    expect(screen.queryByText('Stop the clock')).toBeNull();
  });

  it('says a suspension is recoverable rather than offering the clock', () => {
    render(
      <WorkspaceView
        {...defaultProps({
          verb: 'suspended',
          verbHint: 'Everybody in that workspace is suspended, not deleted. Lift the suspension instead.',
        })}
      />
    );

    expect(
      screen.getByText('Everybody in that workspace is suspended, not deleted. Lift the suspension instead.')
    ).toBeTruthy();
    expect(screen.queryByText('Start the clock')).toBeNull();
  });

  /**
   * ⚠️ THE DESTRUCTIVE PATH. A workspace nobody is in is the one case this
   * page actually offers the clock for, and the typed name has to reach
   * `onSchedule` unchanged — a dialog that opened but dropped what was typed
   * would post an empty name the controller refuses, failing the one act this
   * screen exists to allow.
   */
  it('opens the dialog for a workspace nobody is in, and reaches onSchedule with what was typed', () => {
    const onSchedule = vi.fn();

    render(<WorkspaceView {...defaultProps({ verb: 'schedule', verbHint: null, onSchedule })} />);

    expect(screen.queryByText('Type Beta Ltd to confirm')).toBeNull();

    fireEvent.click(screen.getByText('Start the clock'));

    expect(
      screen.getByText('In 7 days Beta Ltd is deleted outright, with its 0 spaces and its 0 tasks.')
    ).toBeTruthy();
    expect(
      screen.getByText('Until then it is untouched, and the clock can be stopped from this page.')
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Type Beta Ltd to confirm'), { target: { value: 'Beta Ltd' } });

    // Scoped to the dialog itself, and the LAST match within it: its own
    // title repeats the same "Start the clock" text the confirm button does.
    const dialog = within(screen.getByTestId('system-workspace-schedule'));
    const buttons = dialog.getAllByText('Start the clock');

    fireEvent.click(buttons[buttons.length - 1] as HTMLElement);

    expect(onSchedule).toHaveBeenCalledWith('Beta Ltd');
  });

  it('calls nothing when the schedule dialog is cancelled', () => {
    const onSchedule = vi.fn();

    render(<WorkspaceView {...defaultProps({ verb: 'schedule', verbHint: null, onSchedule })} />);

    fireEvent.click(screen.getByText('Start the clock'));
    fireEvent.click(screen.getByText('Cancel'));

    expect(onSchedule).not.toHaveBeenCalled();
    expect(screen.queryByText('Type Beta Ltd to confirm')).toBeNull();
  });
});

describe('who is in it', () => {
  it('draws the nobody sentence in place of the table when it is empty', () => {
    render(<WorkspaceView {...defaultProps({ people: [] })} />);

    expect(screen.getByText('Nobody is in it. Nobody can wind it up either.')).toBeTruthy();
    expect(screen.queryByText('Address')).toBeNull();
  });

  it('draws a chip for a suspension and quiet text for an active person', () => {
    render(
      <WorkspaceView
        {...defaultProps({
          people: [
            person({ id: 1, name: 'Suspended One', state: { label: 'Suspended here', chip: true } }),
            person({ id: 2, name: 'Active One', state: { label: 'Allowed', chip: false } }),
          ],
        })}
      />
    );

    expect(screen.getByText('Suspended here')).toBeTruthy();
    expect(screen.getByText('Allowed')).toBeTruthy();
  });

  it('reaches onOpenPerson with the row s own href, a full page load', () => {
    const onOpenPerson = vi.fn();

    render(
      <WorkspaceView
        {...defaultProps({ people: [person({ href: '/system/users/903', name: 'Work Er' })], onOpenPerson })}
      />
    );

    fireEvent.click(screen.getByText('Work Er'));

    expect(onOpenPerson).toHaveBeenCalledWith('/system/users/903');
  });

  it('shows the capped sentence only when the page said the list was cut short', () => {
    const { rerender } = render(<WorkspaceView {...defaultProps({ peopleCapped: null })} />);

    expect(screen.queryByText('Only the first 50 are shown.')).toBeNull();

    rerender(<WorkspaceView {...defaultProps({ peopleCapped: 'Only the first 50 are shown.' })} />);

    expect(screen.getByText('Only the first 50 are shown.')).toBeTruthy();
  });
});

describe('teams', () => {
  it('draws the no-teams sentence when there are none', () => {
    render(<WorkspaceView {...defaultProps({ teams: [] })} />);

    expect(screen.getByText('No teams. Nobody in it can reach a board through one.')).toBeTruthy();
  });

  it('draws one chip per finished team sentence', () => {
    render(<WorkspaceView {...defaultProps({ teams: ['Ops · 3', 'Marketing · 1 · archived'] })} />);

    expect(screen.getByText('Ops · 3')).toBeTruthy();
    expect(screen.getByText('Marketing · 1 · archived')).toBeTruthy();
  });
});

describe('the waiver', () => {
  it('draws no non-profits section at all when there is none', () => {
    render(<WorkspaceView {...defaultProps({ waiver: null })} />);

    expect(screen.queryByText('Non-profits')).toBeNull();
  });

  it('draws the raw status and the until chip, and the note when given', () => {
    render(
      <WorkspaceView
        {...defaultProps({ waiver: { status: 'granted', until: '01/09/2028', note: 'Renewed by hand.' } })}
      />
    );

    expect(screen.getByText('Non-profits')).toBeTruthy();
    expect(screen.getByText('granted')).toBeTruthy();
    expect(screen.getByText('01/09/2028')).toBeTruthy();
    expect(screen.getByText('Renewed by hand.')).toBeTruthy();
  });
});

describe('the two links out', () => {
  it('reaches onBack and onSeeUsage, not a URL of its own', () => {
    const onBack = vi.fn();
    const onSeeUsage = vi.fn();

    render(<WorkspaceView {...defaultProps({ onBack, onSeeUsage })} />);

    fireEvent.click(screen.getByText('All workspaces'));
    fireEvent.click(screen.getByText('See what is in it'));

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onSeeUsage).toHaveBeenCalledTimes(1);
  });
});
