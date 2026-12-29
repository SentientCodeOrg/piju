/**
 * `MineSectionDuplicate` — the Tier A port of
 * `resources/views/app/partials/section-duplicate.blade.php`.
 *
 * ⚠️ THE FIRST DESCRIBE IS THE ONE THAT MATTERS MOST. The eight detail boxes
 * do NOT all start ticked, and the two that do not — assignee and followers —
 * are a privacy choice rather than an oversight. A port that tidied them into
 * a uniform default would look right and behave wrong, so both the constant
 * and the rendered grid are pinned here.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MINE_SECTION_DUPLICATE_DETAILS,
  MINE_SECTION_DUPLICATE_NEW,
  MineSectionDuplicate,
  mineOtherDuplicateSpace,
  type MineSectionDuplicateProps,
} from '../../../components/app/mine/MineSectionDuplicate';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const LABELS: MineSectionDuplicateProps['labels'] = {
  title: 'Duplicate section',
  close: 'Close',
  to: 'Duplicate to',
  newSpace: '➕ New space…',
  newSpaceName: 'New space name',
  newSpaceHint: 'The space is created private, with you as its owner.',
  name: 'Section name',
  of: 'Duplicate of :name',
  details: 'Task details',
  tasks: 'Copy the tasks in it',
  detail: {
    description: 'Description',
    subtasks: 'Sub-tasks',
    labels: 'Labels',
    fields: 'Custom fields',
    assignee: 'Assignee',
    followers: 'Followers',
    attachments: 'Attachments',
    dependencies: 'Dependencies between them',
  },
  dates: 'Dates',
  shiftTo: 'Start the copies on',
  shiftHint: 'Leave empty to keep the dates they have.',
  acrossBoards: 'Labels and fields the other space does not have are left out.',
  intoNewSpace: 'The new space is given the labels and custom fields this work uses.',
  never: 'Comments, history, logged time and repeats are never copied.',
  cancel: 'Cancel',
  go: 'Create new section',
};

function defaultProps(over: Partial<MineSectionDuplicateProps> = {}): MineSectionDuplicateProps {
  return {
    sectionName: 'Preparation',
    spaceId: 13,
    spaces: [
      { id: 13, name: 'Marketing site' },
      { id: 21, name: 'Roadmap' },
    ],
    where: 'here',
    labels: LABELS,
    icon,
    onCancel: vi.fn(),
    onSubmit: vi.fn(),
    testID: 'dup',
    ...over,
  };
}

function draw(over: Partial<MineSectionDuplicateProps> = {}) {
  const props = defaultProps(over);

  render(<MineSectionDuplicate {...props} />);

  return props;
}

/** The dialog's own `onSubmit` payload, after one press of Create. */
function submitted(props: MineSectionDuplicateProps) {
  fireEvent.click(screen.getByTestId('dup-go'));

  const mock = props.onSubmit as unknown as { mock: { calls: unknown[][] } };

  return mock.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
}

describe('the eight details, and the two that start OFF', () => {
  it('lists them in the Blade’s own reading order, not the service’s array order', () => {
    expect(MINE_SECTION_DUPLICATE_DETAILS.map((detail) => detail.key)).toEqual([
      'description',
      'subtasks',
      'labels',
      'fields',
      'assignee',
      'followers',
      'attachments',
      'dependencies',
    ]);
  });

  it('starts six ticked and ASSIGNEE and FOLLOWERS unticked — the privacy choice, stated as a constant', () => {
    const on = MINE_SECTION_DUPLICATE_DETAILS.filter((detail) => detail.on).map((detail) => detail.key);
    const off = MINE_SECTION_DUPLICATE_DETAILS.filter((detail) => !detail.on).map((detail) => detail.key);

    expect(on).toEqual(['description', 'subtasks', 'labels', 'fields', 'attachments', 'dependencies']);
    expect(off).toEqual(['assignee', 'followers']);
  });

  it('draws that same asymmetry — a copy does not quietly re-assign work or subscribe anybody to it', () => {
    draw();

    expect(screen.getByRole('checkbox', { name: 'Description' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('checkbox', { name: 'Sub-tasks' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('checkbox', { name: 'Labels' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('checkbox', { name: 'Custom fields' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('checkbox', { name: 'Attachments' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('checkbox', { name: 'Dependencies between them' }).getAttribute('aria-checked')).toBe('true');

    expect(screen.getByRole('checkbox', { name: 'Assignee' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('checkbox', { name: 'Followers' }).getAttribute('aria-checked')).toBe('false');
  });

  it('posts all eight keys, at those defaults, untouched', () => {
    const props = draw();

    expect(submitted(props)?.details).toEqual({
      description: true,
      subtasks: true,
      labels: true,
      fields: true,
      assignee: false,
      followers: false,
      attachments: true,
      dependencies: true,
    });
  });

  it('carries the glyph Blade draws beside each box, never one chosen on meaning', () => {
    draw();

    expect(screen.getByTestId('icon:fas fa-align-left')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-diagram-project')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-tag')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-sliders')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-user')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-users')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-paperclip')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-link')).toBeTruthy();
  });
});

describe('the master box', () => {
  it('starts ticked, and unticking it greys and DISABLES the eight below it', () => {
    draw();

    expect(screen.getByRole('checkbox', { name: 'Copy the tasks in it' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('dup-detail-labels').getAttribute('aria-disabled')).toBeNull();

    fireEvent.click(screen.getByTestId('dup-tasks'));

    // Inert, and out of the tab order with it — react-native-web's own
    // rendering of `disabled` on a Pressable.
    expect(screen.getByTestId('dup-detail-labels').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('dup-detail-labels').getAttribute('tabindex')).toBe('-1');

    // Greyed rather than gone — the reader can see what they just turned off,
    // and a press no longer changes it.
    expect(screen.getByTestId('dup-grid')).toBeTruthy();
    fireEvent.click(screen.getByTestId('dup-detail-labels'));
    expect(screen.getByRole('checkbox', { name: 'Labels' }).getAttribute('aria-checked')).toBe('true');
  });

  it('sends copy_tasks false and no day at all once it is off — there is nothing to re-date', () => {
    const props = draw();

    fireEvent.change(screen.getByTestId('dup-shift-field'), { target: { value: '2026-10-01' } });
    fireEvent.click(screen.getByTestId('dup-tasks'));

    const answers = submitted(props);

    expect(answers?.copyTasks).toBe(false);
    expect(answers?.shiftTo).toBe('');
  });
});

describe('the section’s new name', () => {
  it('is seeded "Duplicate of <section>"', () => {
    draw({ sectionName: 'Preparation' });

    expect((screen.getByTestId('dup-name') as HTMLInputElement).value).toBe('Duplicate of Preparation');
  });

  it('survives a name containing a replacement pattern — "Q3 $& Q4" is not a substitution', () => {
    draw({ sectionName: 'Q3 $& Q4' });

    expect((screen.getByTestId('dup-name') as HTMLInputElement).value).toBe('Duplicate of Q3 $& Q4');
  });

  it('refuses the press when it has been emptied, rather than posting a nameless section', () => {
    const props = draw();

    fireEvent.change(screen.getByTestId('dup-name'), { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('dup-go'));

    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('is trimmed on the way out', () => {
    const props = draw();

    fireEvent.change(screen.getByTestId('dup-name'), { target: { value: '  Second run  ' } });

    expect(submitted(props)?.name).toBe('Second run');
  });
});

describe('where the copy goes', () => {
  it('opens on the board being read when the row said "here"', () => {
    const props = draw({ where: 'here' });

    expect(submitted(props)?.target).toBe('13');
  });

  it('opens on the first OTHER board when the row said "space"', () => {
    const props = draw({ where: 'space' });

    expect(submitted(props)?.target).toBe('21');
  });

  it('opens on the "New space…" entry when the row said "new"', () => {
    draw({ where: 'new' });

    expect(screen.getByTestId('dup-new-name')).toBeTruthy();
  });

  it('falls back to "New space…" where the board being read is not in the list — an ARCHIVED board is missing from its own picker', () => {
    const props = draw({ where: 'here', spaces: [{ id: 21, name: 'Roadmap' }] });

    fireEvent.change(screen.getByTestId('dup-new-name'), { target: { value: 'Archive redo' } });

    expect(submitted(props)?.target).toBe(MINE_SECTION_DUPLICATE_NEW);
  });

  it('offers every destination and appends "New space…" after them', () => {
    draw();

    fireEvent.click(screen.getByTestId('dup-space-control'));

    expect(screen.getAllByRole('option').map((node) => node.textContent)).toEqual([
      'Marketing site',
      'Roadmap',
      '➕ New space…',
    ]);
  });

  it('names no other board where there is none — the answer the menu’s own row is gated on', () => {
    expect(mineOtherDuplicateSpace([{ id: 13, name: 'Marketing site' }], 13)).toBeNull();
    expect(mineOtherDuplicateSpace([{ id: 13, name: 'Marketing site' }, { id: 21, name: 'Roadmap' }], 13)?.id).toBe(21);
    expect(mineOtherDuplicateSpace([], 13)).toBeNull();
  });
});

describe('a board that does not exist yet', () => {
  it('reveals the name field only there, seeded from the SECTION rather than from the copy’s name', () => {
    draw({ where: 'here' });

    expect(screen.queryByTestId('dup-new-name')).toBeNull();

    cleanup();
    draw({ where: 'new', sectionName: 'Onboarding' });

    expect((screen.getByTestId('dup-new-name') as HTMLInputElement).value).toBe('Onboarding');
  });

  it('refuses the press with no name for it — the endpoint would read the empty one as "no new space" and copy onto THIS board', () => {
    const props = draw({ where: 'new' });

    fireEvent.change(screen.getByTestId('dup-new-name'), { target: { value: '  ' } });
    fireEvent.click(screen.getByTestId('dup-go'));

    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('reports the sentinel and the trimmed name together', () => {
    const props = draw({ where: 'new' });

    fireEvent.change(screen.getByTestId('dup-new-name'), { target: { value: '  Onboarding  ' } });

    const answers = submitted(props);

    expect(answers?.target).toBe(MINE_SECTION_DUPLICATE_NEW);
    expect(answers?.newSpaceName).toBe('Onboarding');
  });
});

describe('the three notes', () => {
  it('says nothing about crossing boards on the board being read', () => {
    draw({ where: 'here' });

    expect(screen.queryByTestId('dup-note-across')).toBeNull();
    expect(screen.queryByTestId('dup-note-new')).toBeNull();
    expect(screen.getByTestId('dup-note-never')).toBeTruthy();
  });

  it('warns about labels, fields and people only when leaving for a board that ALREADY exists', () => {
    draw({ where: 'space' });

    expect(screen.getByTestId('dup-note-across')).toBeTruthy();
    expect(screen.queryByTestId('dup-note-new')).toBeNull();
  });

  it('says the OPPOSITE for a board this copy will make — the vocabulary comes with it, the people do not', () => {
    draw({ where: 'new' });

    expect(screen.queryByTestId('dup-note-across')).toBeNull();
    expect(screen.getByTestId('dup-note-new')).toBeTruthy();
    expect(screen.getByTestId('dup-note-never')).toBeTruthy();
  });
});

describe('the date', () => {
  it('starts empty — keeping the dates they have is what a duplicate does', () => {
    const props = draw();

    expect(submitted(props)?.shiftTo).toBe('');
  });

  it('carries a day the reader named', () => {
    const props = draw();

    fireEvent.change(screen.getByTestId('dup-shift-field'), { target: { value: '2026-10-01' } });

    expect(submitted(props)?.shiftTo).toBe('2026-10-01');
  });

  it('takes a real day picker from the container, and tells it when the tasks are not coming', () => {
    const renderDateInput = vi.fn(
      (_field: { defaultValue: string; onChange: (value: string) => void; disabled: boolean; label: string }) => (
        <span data-testid="real-date" />
      )
    );

    draw({ renderDateInput });

    expect(screen.getByTestId('real-date')).toBeTruthy();
    expect(screen.queryByTestId('dup-shift-field')).toBeNull();
    expect(renderDateInput.mock.calls[0]?.[0]).toMatchObject({ disabled: false });

    fireEvent.click(screen.getByTestId('dup-tasks'));

    expect(renderDateInput.mock.calls[renderDateInput.mock.calls.length - 1]?.[0]).toMatchObject({ disabled: true });
  });
});

describe('the foot', () => {
  it('cancels without submitting, from the button and from the ✕ alike', () => {
    const props = draw();

    fireEvent.click(screen.getByTestId('dup-cancel'));
    fireEvent.click(screen.getByTestId('dup-close'));

    expect(props.onCancel).toHaveBeenCalledTimes(2);
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('goes inert while a copy is in flight — one press, one copy', () => {
    const props = draw({ submitting: true });

    fireEvent.click(screen.getByTestId('dup-go'));

    expect(props.onSubmit).not.toHaveBeenCalled();
  });
});
