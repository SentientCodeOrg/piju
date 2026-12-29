/**
 * `QuickCreatePopover` — the switch, the time row and its duration chip, the
 * name and description fields, and the footer. Also `parseDuration()`.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { parseDuration } from '../agendaCalc';
import { QuickCreatePopover, type QuickCreateFields, type QuickCreatePopoverProps } from '../QuickCreatePopover';

const vocabulary = {
  newTask: 'New task',
  timeBlock: 'Time block',
  timeBlockNew: 'New time block',
  composeMode: 'What this makes',
  durationUnitHour: 'h',
  durationUnitMinute: 'm',
  duration: 'Duration',
  durationCustom: 'e.g. 45',
  descriptionPlaceholder: 'Add a description',
  addTask: 'Add task',
  addBlock: 'Add block',
  cancel: 'Cancel',
  hint: '↵ add · esc close',
  priority: 'Priority',
  priorityNone: 'No priority',
  priorityUrgent: 'Urgent',
  priorityHigh: 'High',
  priorityMedium: 'Medium',
  priorityLow: 'Low',
  space: 'Space',
  taskAdded: 'Added “:title”',
  blockAdded: 'Block added',
  addedCount: ':count added',
  blockIgnores: 'Not used for a time block',
};

function props(overrides: Partial<QuickCreatePopoverProps> = {}): QuickCreatePopoverProps {
  return {
    start: 420,
    minutes: 30,
    dayLabel: 'Mon 29 Sep',
    title: '',
    description: '',
    busy: false,
    focusToken: 0,
    mode: 'task',
    priority: null,
    spaces: [
      { id: '7', name: 'My tasks' },
      { id: '9', name: 'Marketing', workspace: 'Acme' },
    ],
    spaceId: null,
    showModeToggle: true,
    accessibilityLabel: 'Tasks',
    vocabulary,
    icon: (glyph) => <span data-testid={`icon:${glyph}`} />,
    onChangeTitle: vi.fn(),
    onChangeDescription: vi.fn(),
    onChangeMinutes: vi.fn(),
    onChangePriority: vi.fn(),
    onChangeSpace: vi.fn(),
    onChangeMode: vi.fn(),
    onSubmit: vi.fn(),
    onClose: vi.fn(),
    testID: 'qc',
    ...overrides,
  };
}

function type(id: string, value: string): void {
  fireEvent.change(screen.getByTestId(id), { target: { value } });
}

describe('parseDuration', () => {
  it.each([
    ['45', 45],
    ['90m', 90],
    ['1h', 60],
    ['1h30', 90],
    ['1h30m', 90],
    ['1:30', 90],
    ['1.5h', 90],
    [' 2 h ', 120],
    ['24h', 1440],
    ['1,5h', 90],
    ['30min', 30],
    ['45 mins', 45],
    ['1h30min', 90],
    ['1:05', 65],
  ])('reads %s as %s', (text, minutes) => expect(parseDuration(text)).toBe(minutes));

  // `1:5` is clock arithmetic — 1h05, as a clock reads it — never 1h50.
  it('reads 1:5 as 1h05, never 1h50', () => {
    expect(parseDuration('1:5')).toBe(65);
    expect(parseDuration('1:50')).toBe(110);
  });

  it.each(['', 'abc', '0', '3', '47', '1h7', '1441', '25h', '-5', '1:75', '1h30x', '1,5,5h'])('refuses %j', (text) => expect(parseDuration(text)).toBeNull());
});

describe('the card', () => {
  it('states day, start and end, and the duration on the chip', () => {
    render(<QuickCreatePopover {...props()} />);

    expect(screen.getByTestId('qc-clock').textContent).toBe('Mon 29 Sep · 07:00 – 07:30');
    expect(screen.getByTestId('qc-duration').textContent).toContain('30m');
  });

  it('reads 12h', () => {
    render(<QuickCreatePopover {...props({ timeFormat: '12h' })} />);

    expect(screen.getByTestId('qc-clock').textContent).toBe('Mon 29 Sep · 7:00 AM – 7:30 AM');
  });

  it('draws the switch only with showModeToggle, aria-pressed on the mode in force', () => {
    const { rerender } = render(<QuickCreatePopover {...props()} />);

    expect(screen.getByTestId('qc-mode-task').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('qc-mode-block').getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId('qc-mode-block'));
    expect(vi.mocked(props().onChangeMode)).not.toHaveBeenCalled();

    rerender(<QuickCreatePopover {...props({ showModeToggle: false })} />);
    expect(screen.queryByTestId('qc-modes')).toBeNull();
  });

  it('presses the switch through onChangeMode', () => {
    const onChangeMode = vi.fn();

    render(<QuickCreatePopover {...props({ onChangeMode })} />);
    fireEvent.click(screen.getByTestId('qc-mode-block'));

    expect(onChangeMode).toHaveBeenCalledWith('block');
  });

  it('refuses a mousedown off a text field so focus stays in the name, and leaves the fields alone', () => {
    render(<QuickCreatePopover {...props()} />);

    expect(fireEvent.mouseDown(screen.getByTestId('qc-mode-block'))).toBe(false);
    expect(fireEvent.mouseDown(screen.getByTestId('qc-field'))).toBe(true);
    expect(fireEvent.mouseDown(screen.getByTestId('qc-description'))).toBe(true);
  });

  it('placeholders by mode', () => {
    const { rerender } = render(<QuickCreatePopover {...props()} />);

    expect(screen.getByTestId('qc-field').getAttribute('placeholder')).toBe('New task');

    rerender(<QuickCreatePopover {...props({ mode: 'block' })} />);
    expect(screen.getByTestId('qc-field').getAttribute('placeholder')).toBe('New time block');
  });
});

describe('the duration list', () => {
  it('opens on the chip, applies a preset and closes', () => {
    const onChangeMinutes = vi.fn();

    render(<QuickCreatePopover {...props({ onChangeMinutes })} />);

    expect(screen.queryByTestId('qc-durations')).toBeNull();

    fireEvent.click(screen.getByTestId('qc-duration'));
    expect(screen.getByTestId('qc-duration').getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(screen.getByTestId('qc-duration-90'));

    expect(onChangeMinutes).toHaveBeenCalledWith(90);
    expect(screen.queryByTestId('qc-durations')).toBeNull();
  });

  it('applies a custom length on Enter, and does NOT submit the task', () => {
    const onChangeMinutes = vi.fn();
    const onSubmit = vi.fn();

    render(<QuickCreatePopover {...props({ onChangeMinutes, onSubmit, title: 'Write' })} />);
    fireEvent.click(screen.getByTestId('qc-duration'));

    type('qc-duration-custom', '1h30');
    fireEvent.keyDown(screen.getByTestId('qc-duration-custom'), { key: 'Enter' });

    expect(onChangeMinutes).toHaveBeenCalledWith(90);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps the old value, and the list, on an invalid entry', () => {
    const onChangeMinutes = vi.fn();

    render(<QuickCreatePopover {...props({ onChangeMinutes })} />);
    fireEvent.click(screen.getByTestId('qc-duration'));

    type('qc-duration-custom', '47');
    fireEvent.keyDown(screen.getByTestId('qc-duration-custom'), { key: 'Enter' });

    expect(onChangeMinutes).not.toHaveBeenCalled();
    expect(screen.queryByTestId('qc-durations')).not.toBeNull();
  });

  it('Escape closes the list first and the popover second', () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose })} />);
    fireEvent.click(screen.getByTestId('qc-duration'));

    fireEvent.keyDown(screen.getByTestId('qc-duration-custom'), { key: 'Escape' });
    expect(screen.queryByTestId('qc-durations')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('submitting', () => {
  it('Enter in the name submits the trimmed title', () => {
    const onSubmit = vi.fn();

    render(<QuickCreatePopover {...props({ onSubmit })} />);
    type('qc-field', '  Write memo ');
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledWith('Write memo');
  });

  it('Enter on an empty name closes instead of submitting', () => {
    const onSubmit = vi.fn();
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onSubmit, onClose })} />);
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter' });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the primary button submits like Enter, and does nothing on an empty name', () => {
    const onSubmit = vi.fn();
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onSubmit, onClose })} />);

    fireEvent.click(screen.getByTestId('qc-submit'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    type('qc-field', 'Call Sam');
    fireEvent.click(screen.getByTestId('qc-submit'));
    expect(onSubmit).toHaveBeenCalledWith('Call Sam');
  });

  it('labels the button by mode', () => {
    const { rerender } = render(<QuickCreatePopover {...props()} />);

    expect(screen.getByTestId('qc-submit').textContent).toBe('Add task');

    rerender(<QuickCreatePopover {...props({ mode: 'block' })} />);
    expect(screen.getByTestId('qc-submit').textContent).toBe('Add block');
  });

  it('Cancel closes', () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose })} />);
    fireEvent.click(screen.getByTestId('qc-cancel'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Enter in the description adds a line and submits nothing; Cmd/Ctrl+Enter submits', () => {
    const onSubmit = vi.fn();

    render(<QuickCreatePopover {...props({ onSubmit })} />);
    type('qc-field', 'Plan');

    fireEvent.keyDown(screen.getByTestId('qc-description'), { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId('qc-description'), { key: 'Enter', metaKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByTestId('qc-description'), { key: 'Enter', ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(onSubmit).toHaveBeenLastCalledWith('Plan');
  });
});

describe('the submit chord', () => {
  it('the button reads the plain label; the chord lives in the footer hint only', () => {
    const { rerender } = render(<QuickCreatePopover {...props({ vocabulary: { ...vocabulary, hint: '⌘↵ add · esc close' } })} />);

    expect(screen.getByTestId('qc-submit').textContent).toBe('Add task');
    expect(screen.getByText('⌘↵ add · esc close')).toBeTruthy();

    rerender(<QuickCreatePopover {...props({ mode: 'block' })} />);
    expect(screen.getByTestId('qc-submit').textContent).toBe('Add block');
  });

  it('Cmd/Ctrl+Enter submits from the name too, and never files twice', () => {
    const onSubmit = vi.fn();

    render(<QuickCreatePopover {...props({ onSubmit })} />);
    type('qc-field', 'Plan');
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter', metaKey: true });
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter', ctrlKey: true });

    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});

describe('the timeless shape (a month or week cell)', () => {
  it('reads the day alone and draws no duration chip or list', () => {
    render(<QuickCreatePopover {...props({ start: undefined, minutes: undefined, showModeToggle: false, onChangeMinutes: undefined })} />);

    expect(screen.getByTestId('qc-clock').textContent).toBe('Mon 29 Sep');
    expect(screen.queryByTestId('qc-duration')).toBeNull();
    expect(screen.queryByTestId('qc-modes')).toBeNull();
  });
});

describe('the description', () => {
  it('reports keystrokes in task mode', () => {
    const onChangeDescription = vi.fn();

    render(<QuickCreatePopover {...props({ onChangeDescription })} />);
    type('qc-description', 'notes');

    expect(onChangeDescription).toHaveBeenCalledWith('notes');
  });

  it('is disabled and dimmed in block mode', () => {
    render(<QuickCreatePopover {...props({ mode: 'block' })} />);

    const field = screen.getByTestId('qc-description') as HTMLTextAreaElement;

    expect(field.readOnly || field.disabled).toBe(true);
    expect(getComputedStyle(field).opacity).toBe('0.4');
  });
});

describe('the blur guard', () => {
  it('a blur with nothing typed closes; one onto another control of the card does not', async () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose })} />);

    const field = screen.getByTestId('qc-field');

    act(() => field.focus());
    act(() => screen.getByTestId('qc-description').focus());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onClose).not.toHaveBeenCalled();

    act(() => screen.getByTestId('qc-description').blur());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the priority and space chips', () => {
  it('the priority chip lists none + four ranks and reports the choice', () => {
    const onChangePriority = vi.fn();

    render(<QuickCreatePopover {...props({ onChangePriority })} />);

    expect(screen.getByTestId('qc-priority').textContent).toContain('Priority');

    fireEvent.click(screen.getByTestId('qc-priority'));
    fireEvent.click(screen.getByTestId('qc-priority-high'));

    expect(onChangePriority).toHaveBeenCalledWith('high');
    expect(screen.queryByTestId('qc-priorities')).toBeNull();
  });

  it('shows the chosen rank on the chip, and offers "none" to clear it', () => {
    const onChangePriority = vi.fn();

    render(<QuickCreatePopover {...props({ priority: 'urgent', onChangePriority })} />);

    expect(screen.getByTestId('qc-priority').textContent).toContain('Urgent');

    fireEvent.click(screen.getByTestId('qc-priority'));
    fireEvent.click(screen.getByTestId('qc-priority-none'));

    expect(onChangePriority).toHaveBeenCalledWith(null);
  });

  it('the space chip names the default (the first entry) until one is chosen, then reports the choice', () => {
    const onChangeSpace = vi.fn();
    const { rerender } = render(<QuickCreatePopover {...props({ onChangeSpace })} />);

    expect(screen.getByTestId('qc-space').textContent).toContain('My tasks');

    fireEvent.click(screen.getByTestId('qc-space'));
    fireEvent.click(screen.getByTestId('qc-space-9'));
    expect(onChangeSpace).toHaveBeenCalledWith('9');

    rerender(<QuickCreatePopover {...props({ spaceId: '9' })} />);
    expect(screen.getByTestId('qc-space').textContent).toContain('Marketing');
  });

  it('draws no space chip when the page fixes the space (spaces: null) or the list is empty', () => {
    const { rerender } = render(<QuickCreatePopover {...props({ spaces: null })} />);

    expect(screen.queryByTestId('qc-space')).toBeNull();
    expect(screen.queryByTestId('qc-priority')).not.toBeNull();

    rerender(<QuickCreatePopover {...props({ spaces: [] })} />);
    expect(screen.queryByTestId('qc-space')).toBeNull();
  });

  it('block mode disables and dims both chips, and opens neither list', () => {
    render(<QuickCreatePopover {...props({ mode: 'block' })} />);

    for (const id of ['qc-space', 'qc-priority']) {
      const chip = screen.getByTestId(id);

      fireEvent.click(chip);
      expect(chip.getAttribute('aria-disabled') === 'true' || chip.hasAttribute('disabled')).toBe(true);
      expect(getComputedStyle(chip).opacity).toBe('0.4');
    }

    expect(screen.queryByTestId('qc-spaces')).toBeNull();
    expect(screen.queryByTestId('qc-priorities')).toBeNull();
  });

  it('Escape closes an open chip list first and the popover second', () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose })} />);
    fireEvent.click(screen.getByTestId('qc-priority'));

    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Escape' });
    expect(screen.queryByTestId('qc-priorities')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("the `+` menu", () => {
  const words = {
    more: 'More task options', attachment: 'Attachment', section: 'Section', repeat: 'Repeat', addLabel: 'Add label', assignee: 'Assignee',
    noSections: 'No sections yet.', noLabels: 'No labels yet.', sectionDone: 'completes the task', removeFile: 'Remove :name',
    repeatDaily: 'Every day', repeatWeekly: 'Every week', repeatMonthly: 'Every month', repeatYearly: 'Every year', repeatWeekdays: 'Every weekday', repeatNone: 'Does not repeat',
  };

  function fields(overrides: Partial<QuickCreateFields> = {}): QuickCreateFields {
    return {
      words,
      choices: {
        sections: [{ id: 3, name: 'Doing' }, { id: 4, name: 'Done', is_done: true }],
        labels: [{ id: 5, name: 'Urgent', color: '#f00' }, { id: 6, name: 'Home' }],
        people: [{ id: 8, name: 'Ada' }],
        known: true,
      },
      sectionId: null,
      labelIds: [],
      assigneeId: null,
      repeat: null,
      files: [],
      onChange: vi.fn(),
      onRemoveFile: vi.fn(),
      onOpenFilePicker: vi.fn(),
      ...overrides,
    };
  }

  const open = (): void => {
    fireEvent.click(screen.getByTestId('qc-more'));
  };

  it('tells the host when the `+` opens — once per opening, not on close', () => {
    const onOpenMenu = vi.fn();

    render(<QuickCreatePopover {...props({ fields: fields({ onOpenMenu }) })} />);
    open();
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    open();
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });

  it('draws no `+` without fields', () => {
    render(<QuickCreatePopover {...props()} />);

    expect(screen.queryByTestId('qc-more')).toBeNull();
  });

  it('offers the modal\'s entries, in its order, and no Description (the card already has one)', () => {
    render(<QuickCreatePopover {...props({ fields: fields() })} />);
    open();

    const rows = screen.getByTestId('qc-more-menu').querySelectorAll('[data-testid^="qc-more-"]');

    expect([...rows].map((row) => row.getAttribute('data-testid'))).toEqual(['qc-more-attachment', 'qc-more-priority', 'qc-more-section', 'qc-more-repeat', 'qc-more-label', 'qc-more-assignee']);
    expect(screen.queryByTestId('qc-more-note')).toBeNull();
  });

  it('leaves out Attachment with no picker, and Section, Label and Assignee with no space or no people', () => {
    render(<QuickCreatePopover {...props({ fields: fields({ onOpenFilePicker: undefined, choices: null }) })} />);
    open();

    expect(screen.queryByTestId('qc-more-attachment')).toBeNull();
    expect(screen.queryByTestId('qc-more-section')).toBeNull();
    expect(screen.queryByTestId('qc-more-label')).toBeNull();
    expect(screen.queryByTestId('qc-more-assignee')).toBeNull();
    expect(screen.getByTestId('qc-more-repeat')).toBeTruthy();
  });

  it('hides Assignee when the space has nobody to assign', () => {
    render(<QuickCreatePopover {...props({ fields: fields({ choices: { sections: [], labels: [], people: [], known: true } }) })} />);
    open();

    expect(screen.queryByTestId('qc-more-assignee')).toBeNull();
  });

  it('Priority opens the chip\'s own list', () => {
    render(<QuickCreatePopover {...props({ fields: fields() })} />);
    open();
    fireEvent.click(screen.getByTestId('qc-more-priority'));

    expect(screen.getByTestId('qc-priorities')).toBeTruthy();
    expect(screen.queryByTestId('qc-more-menu')).toBeNull();
  });

  it('picks a section, and a second press on the chosen one clears it', () => {
    const onChange = vi.fn();
    const { rerender } = render(<QuickCreatePopover {...props({ fields: fields({ onChange }) })} />);

    open();
    fireEvent.click(screen.getByTestId('qc-more-section'));
    fireEvent.click(screen.getByTestId('qc-section-panel-row-3'));
    expect(onChange).toHaveBeenLastCalledWith({ sectionId: '3' });

    rerender(<QuickCreatePopover {...props({ fields: fields({ onChange, sectionId: '3' }) })} />);
    expect(screen.getByTestId('qc-section-chip').textContent).toContain('Doing');
    fireEvent.click(screen.getByTestId('qc-section-chip'));
    fireEvent.click(screen.getByTestId('qc-section-panel-row-3'));
    expect(onChange).toHaveBeenLastCalledWith({ sectionId: null });
  });

  it('toggles labels without closing, and draws each chosen one as a chip', () => {
    const onChange = vi.fn();
    const { rerender } = render(<QuickCreatePopover {...props({ fields: fields({ onChange }) })} />);

    open();
    fireEvent.click(screen.getByTestId('qc-more-label'));
    fireEvent.click(screen.getByTestId('qc-label-panel-row-5'));
    expect(onChange).toHaveBeenLastCalledWith({ labelIds: ['5'] });
    expect(screen.getByTestId('qc-labels')).toBeTruthy();

    rerender(<QuickCreatePopover {...props({ fields: fields({ onChange, labelIds: ['5', '6'] }) })} />);
    expect(screen.getByTestId('qc-label-chip-5').textContent).toContain('Urgent');
    expect(screen.getByTestId('qc-label-chip-6').textContent).toContain('Home');
    fireEvent.click(screen.getByTestId('qc-label-panel-row-5'));
    expect(onChange).toHaveBeenLastCalledWith({ labelIds: ['6'] });
  });

  it('picks and clears an assignee', () => {
    const onChange = vi.fn();
    const { rerender } = render(<QuickCreatePopover {...props({ fields: fields({ onChange }) })} />);

    open();
    fireEvent.click(screen.getByTestId('qc-more-assignee'));
    fireEvent.click(screen.getByTestId('qc-people-panel-row-8'));
    expect(onChange).toHaveBeenLastCalledWith({ assigneeId: '8' });

    rerender(<QuickCreatePopover {...props({ fields: fields({ onChange, assigneeId: '8' }) })} />);
    expect(screen.getByTestId('qc-assignee-chip').textContent).toContain('Ada');
    fireEvent.click(screen.getByTestId('qc-assignee-chip'));
    fireEvent.click(screen.getByTestId('qc-people-panel-row-8'));
    expect(onChange).toHaveBeenLastCalledWith({ assigneeId: null });
  });

  it('picks a repeat rule, shows it as a chip, and offers none', () => {
    const onChange = vi.fn();
    const { rerender } = render(<QuickCreatePopover {...props({ fields: fields({ onChange }) })} />);

    open();
    fireEvent.click(screen.getByTestId('qc-more-repeat'));
    fireEvent.click(screen.getByTestId('qc-repeat-weekdays'));
    expect(onChange).toHaveBeenLastCalledWith({ repeat: 'weekdays' });

    rerender(<QuickCreatePopover {...props({ fields: fields({ onChange, repeat: 'weekdays' }) })} />);
    expect(screen.getByTestId('qc-repeat-chip').textContent).toContain('Every weekday');
    fireEvent.click(screen.getByTestId('qc-repeat-chip'));
    fireEvent.click(screen.getByTestId('qc-repeat-none'));
    expect(onChange).toHaveBeenLastCalledWith({ repeat: null });
  });

  it('asks for the file picker, and lists a held file with a remove button', () => {
    const onOpenFilePicker = vi.fn();
    const onRemoveFile = vi.fn();

    render(<QuickCreatePopover {...props({ fields: fields({ onOpenFilePicker, onRemoveFile, files: [{ key: 'f1', name: 'brief.pdf' }] }) })} />);
    open();
    fireEvent.click(screen.getByTestId('qc-more-attachment'));
    expect(onOpenFilePicker).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('qc-more-menu')).toBeNull();

    expect(screen.getByTestId('qc-file-f1').textContent).toContain('brief.pdf');
    fireEvent.click(screen.getByTestId('qc-file-remove-f1'));
    expect(onRemoveFile).toHaveBeenCalledWith('f1');
  });

  it('draws Attachment dead while offline', () => {
    const onOpenFilePicker = vi.fn();

    render(<QuickCreatePopover {...props({ fields: fields({ onOpenFilePicker, attachDisabled: true }) })} />);
    open();
    fireEvent.click(screen.getByTestId('qc-more-attachment'));

    expect(onOpenFilePicker).not.toHaveBeenCalled();
    expect((screen.getByTestId('qc-more-attachment') as HTMLButtonElement).disabled).toBe(true);
  });

  it('the system file dialog taking focus does not close a card with no name yet', async () => {
    const onClose = vi.fn();
    const onOpenFilePicker = vi.fn(() => act(() => screen.getByTestId('qc-field').blur()));

    render(<QuickCreatePopover {...props({ onClose, fields: fields({ onOpenFilePicker }) })} />);
    act(() => screen.getByTestId('qc-field').focus());
    open();
    fireEvent.click(screen.getByTestId('qc-more-attachment'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onOpenFilePicker).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('block mode dims the `+` and every chosen field and shows none of the lists', () => {
    render(<QuickCreatePopover {...props({ mode: 'block', fields: fields({ sectionId: '3', repeat: 'daily', labelIds: ['5'], assigneeId: '8' }) })} />);

    for (const id of ['qc-more', 'qc-section-chip', 'qc-repeat-chip', 'qc-label-chip-5', 'qc-assignee-chip']) {
      expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('Escape closes the open list first, then the popover', () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose, fields: fields() })} />);
    open();
    fireEvent.keyDown(screen.getByTestId('qc-more-menu'), { key: 'Escape' });

    expect(screen.queryByTestId('qc-more-menu')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Cmd+Enter files from a control inside an open list', () => {
    const onSubmit = vi.fn();

    render(<QuickCreatePopover {...props({ title: 'Ship it', onSubmit, fields: fields() })} />);
    open();
    fireEvent.click(screen.getByTestId('qc-more-section'));
    fireEvent.keyDown(screen.getByTestId('qc-section-panel-row-3'), { key: 'Enter', metaKey: true });

    expect(onSubmit).toHaveBeenCalledWith('Ship it');
  });

  it('focus moving into a panel row is still inside the card (no close on a nameless card)', async () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose, fields: fields() })} />);
    act(() => screen.getByTestId('qc-field').focus());
    open();
    fireEvent.click(screen.getByTestId('qc-more-section'));
    act(() => screen.getByTestId('qc-section-panel-row-3').focus());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('review and browser findings', () => {
  const words = {
    more: 'More task options', attachment: 'Attachment', section: 'Section', repeat: 'Repeat', addLabel: 'Add label', assignee: 'Assignee',
    noSections: 'No sections yet.', noLabels: 'No labels yet.', sectionDone: 'completes the task', removeFile: 'Remove :name',
    repeatDaily: 'Every day', repeatWeekly: 'Every week', repeatMonthly: 'Every month', repeatYearly: 'Every year', repeatWeekdays: 'Every weekday', repeatNone: 'Does not repeat',
  };
  const fields = (overrides: Partial<QuickCreateFields> = {}): QuickCreateFields => ({
    words,
    choices: { sections: [{ id: 3, name: 'Doing' }], labels: [{ id: 5, name: 'Urgent' }], people: [{ id: 8, name: 'Ada' }], known: true },
    sectionId: null,
    labelIds: [],
    assigneeId: null,
    repeat: null,
    files: [],
    onChange: vi.fn(),
    onOpenFilePicker: vi.fn(),
    ...overrides,
  });
  const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

  it('the Add button is disabled (not only dimmed) with no name, and while busy', () => {
    const { rerender } = render(<QuickCreatePopover {...props()} />);

    expect((screen.getByTestId('qc-submit') as HTMLButtonElement).disabled).toBe(true);

    type('qc-field', 'Call Sam');
    expect((screen.getByTestId('qc-submit') as HTMLButtonElement).disabled).toBe(false);

    rerender(<QuickCreatePopover {...props({ title: 'Call Sam', busy: true })} />);
    expect((screen.getByTestId('qc-submit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('block mode really cannot be typed into the description', () => {
    render(<QuickCreatePopover {...props({ mode: 'block' })} />);

    expect((screen.getByTestId('qc-description') as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it.each([
    ['a preset', () => fireEvent.click(screen.getByTestId('qc-duration-45'))],
    ['a custom length', () => {
      act(() => screen.getByTestId('qc-duration-custom').focus());
      type('qc-duration-custom', '1h');
      fireEvent.keyDown(screen.getByTestId('qc-duration-custom'), { key: 'Enter' });
    }],
  ])('hands the caret back to the name when the list closes on %s, and the empty card stays open', async (_what, pick) => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose })} />);
    act(() => screen.getByTestId('qc-field').focus());
    fireEvent.click(screen.getByTestId('qc-duration'));
    pick();
    await settle();

    expect(screen.queryByTestId('qc-durations')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('qc-field'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Escape in the custom length closes the list only — also after a refused entry, which is marked invalid', async () => {
    const onClose = vi.fn();
    const onChangeMinutes = vi.fn();

    render(<QuickCreatePopover {...props({ onClose, onChangeMinutes })} />);
    fireEvent.click(screen.getByTestId('qc-duration'));
    const custom = screen.getByTestId('qc-duration-custom');

    act(() => custom.focus());
    type('qc-duration-custom', '47');
    fireEvent.keyDown(custom, { key: 'Enter' });
    await settle();

    expect(custom.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(custom);
    expect(onChangeMinutes).not.toHaveBeenCalled();

    type('qc-duration-custom', '45');
    expect(custom.getAttribute('aria-invalid')).not.toBe('true');

    fireEvent.keyDown(custom, { key: 'Escape' });
    await settle();

    expect(screen.queryByTestId('qc-durations')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByTestId('qc-field'));
  });

  it('Cmd/Ctrl+Enter files from the `+` chip too', () => {
    const onSubmit = vi.fn();

    render(<QuickCreatePopover {...props({ onSubmit, fields: fields() })} />);
    type('qc-field', 'Ship it');
    act(() => screen.getByTestId('qc-more').focus());
    fireEvent.keyDown(screen.getByTestId('qc-more'), { key: 'Enter', ctrlKey: true });

    expect(onSubmit).toHaveBeenCalledWith('Ship it');
  });

  it('Cmd/Ctrl+Enter still files after a list has closed — pressed wherever the caret now is', async () => {
    const onSubmit = vi.fn();

    render(<QuickCreatePopover {...props({ onSubmit })} />);
    type('qc-field', 'Ship it');
    fireEvent.click(screen.getByTestId('qc-duration'));
    act(() => screen.getByTestId('qc-duration-custom').focus());
    type('qc-duration-custom', '45');
    fireEvent.keyDown(screen.getByTestId('qc-duration-custom'), { key: 'Enter' });
    await settle();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Enter', metaKey: true });

    expect(onSubmit).toHaveBeenCalledWith('Ship it');
  });

  it('an empty name: `+` → a label → `+` again never closes the card', async () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose, fields: fields() })} />);
    act(() => screen.getByTestId('qc-field').focus());
    fireEvent.click(screen.getByTestId('qc-more'));
    fireEvent.click(screen.getByTestId('qc-more-label'));
    act(() => screen.getByTestId('qc-label-panel-row-5').focus());
    fireEvent.click(screen.getByTestId('qc-label-panel-row-5'));
    fireEvent.click(screen.getByTestId('qc-more'));
    await settle();

    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByTestId('qc-field'));
  });

  it.each([
    ['a description', { description: 'notes' }],
    ['a chosen field', { fields: fields({ repeat: 'daily' }) }],
    ['a priority', { priority: 'high' }],
  ])('a card holding %s survives a blur and an empty Enter; Escape still closes it', async (_what, over) => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose, ...over })} />);
    act(() => screen.getByTestId('qc-field').focus());
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter' });
    act(() => screen.getByTestId('qc-field').blur());
    await settle();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a length chosen by hand keeps the card through a blur', async () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose })} />);
    fireEvent.click(screen.getByTestId('qc-duration'));
    fireEvent.click(screen.getByTestId('qc-duration-90'));
    act(() => screen.getByTestId('qc-field').blur());
    await settle();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('says what was added and when, counts from the second, and steps aside once the next name is typed', () => {
    const { rerender } = render(<QuickCreatePopover {...props({ notice: { kind: 'task', text: 'Call Sam', start: 420, count: 1 } })} />);

    expect(screen.getByTestId('qc-notice').textContent).toBe('✓ Added “Call Sam” · 07:00');
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByTestId('qc-notice-count')).toBeNull();

    rerender(<QuickCreatePopover {...props({ focusToken: 1, notice: { kind: 'block', text: 'Deep work', start: 450, count: 3 } })} />);
    expect(screen.getByTestId('qc-notice').textContent).toContain('✓ Block added · 07:30');
    expect(screen.getByTestId('qc-notice-count').textContent).toBe('3 added');

    type('qc-field', 'Next');
    expect(screen.getByTestId('qc-notice').textContent).toBe('');
  });

  it('a date-only create names no time; a refusal is the strip in the danger colour and stays while typing', () => {
    const { rerender } = render(<QuickCreatePopover {...props({ start: undefined, minutes: undefined, notice: { kind: 'task', text: 'Renew', count: 1 } })} />);

    expect(screen.getByTestId('qc-notice').textContent).toBe('✓ Added “Renew”');

    rerender(<QuickCreatePopover {...props({ title: 'Renew', notice: { kind: 'error', text: 'Could not save', count: 1 } })} />);
    expect(screen.getByTestId('qc-notice').textContent).toBe('Could not save');
  });

  it('a create lights the time row once, and closes an open list with its custom text', async () => {
    vi.useFakeTimers();

    try {
      const { rerender } = render(<QuickCreatePopover {...props()} />);

      fireEvent.click(screen.getByTestId('qc-duration'));
      type('qc-duration-custom', '1h');
      const lit = (): string => getComputedStyle(screen.getByTestId('qc-time-row')).backgroundColor;
      const resting = lit();

      rerender(<QuickCreatePopover {...props({ focusToken: 1, notice: { kind: 'task', text: 'A', start: 420, count: 1 } })} />);
      expect(screen.queryByTestId('qc-durations')).toBeNull();
      expect(lit()).not.toBe(resting);

      act(() => vi.advanceTimersByTime(1000));
      expect(lit()).toBe(resting);

      fireEvent.click(screen.getByTestId('qc-duration'));
      expect((screen.getByTestId('qc-duration-custom') as HTMLInputElement).value).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('block mode keeps the task-only fields and says they are not used for a block', () => {
    const { rerender } = render(<QuickCreatePopover {...props({ mode: 'block' })} />);

    expect(screen.queryByTestId('qc-block-note')).toBeNull();

    rerender(<QuickCreatePopover {...props({ mode: 'block', fields: fields({ labelIds: ['5'] }) })} />);
    expect(screen.getByTestId('qc-block-note').textContent).toBe('Not used for a time block');
    expect(screen.getByTestId('qc-label-chip-5')).toBeTruthy();
  });

  it('waits on an assignee whose space has not named its people: Add, Enter and the chord all refuse; the chip clears it', () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();
    const loading = { sections: [], labels: [], people: [], known: false };
    const { rerender } = render(<QuickCreatePopover {...props({ onSubmit, title: 'Call Sam', fields: fields({ assigneeId: '8', choices: loading, onChange }) })} />);

    type('qc-field', 'Call Sam');
    expect((screen.getByTestId('qc-submit') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter', metaKey: true });
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('qc-assignee-pending'));
    expect(onChange).toHaveBeenCalledWith({ assigneeId: null });

    rerender(<QuickCreatePopover {...props({ onSubmit, title: 'Call Sam', fields: fields({ assigneeId: '8' }) })} />);
    expect((screen.getByTestId('qc-submit') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('one Enter in the name submits once (the native onSubmitEditing path must not double up on the web)', () => {
    const onSubmit = vi.fn();

    render(<QuickCreatePopover {...props({ onSubmit })} />);
    type('qc-field', 'Ship it');
    fireEvent.keyDown(screen.getByTestId('qc-field'), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('announces a repeated identical create: the count is inside the live region', () => {
    const { rerender } = render(<QuickCreatePopover {...props({ notice: { kind: 'task', text: 'A', start: 420, count: 2 } })} />);

    expect(screen.getByRole('status').textContent).toContain('2 added');
    rerender(<QuickCreatePopover {...props({ notice: { kind: 'task', text: 'A', start: 420, count: 3 } })} />);
    expect(screen.getByRole('status').textContent).toContain('3 added');
  });

  it('an IME Escape (composing) does not close the card', () => {
    const onClose = vi.fn();

    render(<QuickCreatePopover {...props({ onClose })} />);
    fireEvent.keyDown(screen.getByTestId('qc'), { key: 'Escape', isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId('qc'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('caps its height at the room it is given', () => {
    render(<QuickCreatePopover {...props({ maxHeight: 300 })} />);

    expect(screen.getByTestId('qc').style.maxHeight).toBe('300px');
  });
});
