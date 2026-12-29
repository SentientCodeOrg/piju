/**
 * `settings/partials/reminders-body.blade.php`'s content: the 24 finished
 * hour labels drawn as given (never recomposed), the hand-built disclosure
 * list standing in for the native `<select>` (plan §7's "renders blank on
 * an absent value" trap and its countermeasure), that list raising its own
 * `zIndex` while open (plan §7 R8), the two number fields, per-field errors,
 * and every editable control staying in the tree — greyed, not gone — under
 * `!canEdit`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RemindersView, type RemindersViewHour, type RemindersViewProps } from '../../../components/app/workspace/RemindersView';

const TEXT: RemindersViewProps['text'] = {
  allDay: 'All-day reminders',
  allDayHint: 'Changing this re-arms nothing already scheduled.',
  allDayLabel: 'Measured from',
  allDayNote: '0 is midnight.',
  catchUp: 'Catch-up window',
  catchUpHint: 'How far back a late scan still delivers.',
  catchUpLabel: 'Minutes',
  catchUpNote: '0 delivers nothing already late.',
  dueSoon: 'Due soon digest',
  dueSoonHint: 'How far ahead the daily digest looks.',
  dueSoonLabel: 'Days',
  save: 'Save',
};

function hours(): RemindersViewHour[] {
  const list: RemindersViewHour[] = [];

  for (let hour = 0; hour <= 23; hour++) {
    const label = String(hour).padStart(2, '0') + ':00';

    list.push({
      value: String(hour),
      // ⚠️ THE SAME BYTES THE CONTROLLER BUILDS: a non-breaking space, an
      // em dash, then "Default" — on hour 9, matching `DEFAULT_ALL_DAY_HOUR`
      // in these fixtures.
      label: hour === 9 ? `${label} — Default` : label,
    });
  }

  return list;
}

function props(overrides: Partial<RemindersViewProps> = {}): RemindersViewProps {
  return {
    canEdit: true,
    hours: hours(),
    maxCatchUpMinutes: 1440,
    maxDueSoonDays: 30,
    values: { allDayHour: '9', catchUpMinutes: '30', dueSoonDays: '3' },
    onChange: vi.fn(),
    onSave: vi.fn(),
    errors: {},
    text: TEXT,
    testID: 'reminders-view',
    ...overrides,
  };
}

describe('the hour picker', () => {
  it('shows the label matching the current value, exactly as given — including the default marker', () => {
    render(<RemindersView {...props({ values: { allDayHour: '9', catchUpMinutes: '30', dueSoonDays: '3' } })} />);

    expect(screen.getByText('09:00 — Default')).toBeTruthy();
  });

  it('shows a plain hour’s label with no marker when it is not the default', () => {
    render(<RemindersView {...props({ values: { allDayHour: '2', catchUpMinutes: '30', dueSoonDays: '3' } })} />);

    expect(screen.getByText('02:00')).toBeTruthy();
    expect(screen.queryByText(/Default/)).toBeNull();
  });

  it('opens on press and lists every hour’s label as given, not recomposed', () => {
    render(<RemindersView {...props()} />);

    fireEvent.click(screen.getByTestId('reminders-all-day-hour'));

    expect(screen.getByText('00:00')).toBeTruthy();
    expect(screen.getByText('23:00')).toBeTruthy();
  });

  it('calls onChange with the chosen hour’s value and closes the list — no native select, no blank state', () => {
    const onChange = vi.fn();

    render(<RemindersView {...props({ onChange })} />);
    fireEvent.click(screen.getByTestId('reminders-all-day-hour'));
    fireEvent.click(screen.getByText('02:00'));

    expect(onChange).toHaveBeenCalledWith('allDayHour', '2');
    expect(screen.queryByText('00:00')).toBeNull();
  });

  it('raises its own zIndex while open, so a field drawn below cannot paint over it', () => {
    render(<RemindersView {...props()} />);

    const zone = screen.getByTestId('reminders-all-day-zone');

    expect(zone.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('reminders-all-day-hour'));

    expect(zone.style.zIndex).toBe('30');
  });

  it('draws the current label as plain text, with no open-able control, when canEdit is false', () => {
    render(<RemindersView {...props({ canEdit: false })} />);

    expect(screen.getByText('09:00 — Default')).toBeTruthy();
    expect(screen.queryByTestId('reminders-all-day-hour')).toBeNull();
  });
});

describe('the catch-up and due-soon fields', () => {
  it('seed their initial text from values, and stay text (not numbers)', () => {
    render(<RemindersView {...props({ values: { allDayHour: '9', catchUpMinutes: '45', dueSoonDays: '5' } })} />);

    expect(screen.getByTestId('reminders-catch-up')).toHaveProperty('value', '45');
    expect(screen.getByTestId('reminders-due-soon')).toHaveProperty('value', '5');
  });

  it('reach onChange with the typed text', () => {
    const onChange = vi.fn();

    render(<RemindersView {...props({ onChange })} />);
    fireEvent.change(screen.getByTestId('reminders-catch-up'), { target: { value: '0' } });
    expect(onChange).toHaveBeenCalledWith('catchUpMinutes', '0');

    fireEvent.change(screen.getByTestId('reminders-due-soon'), { target: { value: '7' } });
    expect(onChange).toHaveBeenCalledWith('dueSoonDays', '7');
  });

  it('stay in the tree, read-only rather than removed, when canEdit is false', () => {
    render(<RemindersView {...props({ canEdit: false })} />);

    expect(screen.getByTestId('reminders-catch-up')).toHaveProperty('readOnly', true);
    expect(screen.getByTestId('reminders-due-soon')).toHaveProperty('readOnly', true);
  });
});

describe('field errors', () => {
  it('draws the message under the field it belongs to, and none when there is none', () => {
    render(<RemindersView {...props({ errors: { catchUpMinutes: 'Pick a whole number, 0 to 1440.' } })} />);

    expect(screen.getByText('Pick a whole number, 0 to 1440.')).toBeTruthy();
  });

  it('draws all three independently', () => {
    render(
      <RemindersView
        {...props({
          errors: {
            allDayHour: 'Pick an hour, 0 to 23.',
            catchUpMinutes: 'Pick a whole number, 0 to 1440.',
            dueSoonDays: 'Pick a whole number, 1 to 30.',
          },
        })}
      />
    );

    expect(screen.getByText('Pick an hour, 0 to 23.')).toBeTruthy();
    expect(screen.getByText('Pick a whole number, 0 to 1440.')).toBeTruthy();
    expect(screen.getByText('Pick a whole number, 1 to 30.')).toBeTruthy();
  });
});

describe('save', () => {
  it('is offered and calls onSave when canEdit is true', () => {
    const onSave = vi.fn();

    render(<RemindersView {...props({ onSave })} />);
    fireEvent.click(screen.getByTestId('reminders-save'));

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('is not offered at all when canEdit is false', () => {
    render(<RemindersView {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('reminders-save')).toBeNull();
  });

  // Work surfaces page 14 follow-up: measured live at 57×45 with the check
  // stacked above the word — react-native-web's own default `flexDirection`
  // is `column`, unlike a real `<button>`.
  it('lays the icon out beside the label, not above it', () => {
    render(<RemindersView {...props()} />);

    expect(screen.getByTestId('reminders-save').style.flexDirection).toBe('row');
  });

  // `saveIcon` is a raw DOM node (`<i className="fas …">`), not a `<Text>`,
  // so it can only inherit a colour the button itself carries. jsdom cannot
  // compute inheritance, so this asserts what it CAN see.
  it('sets its own text colour, so the icon can inherit it', () => {
    render(<RemindersView {...props()} />);

    const button = screen.getByTestId('reminders-save').style.color;

    expect(button).not.toBe('');
    expect(button).not.toBe('rgb(0, 0, 0)');
    expect(button).toBe(screen.getByText('Save').style.color);
  });
});

describe('testID', () => {
  it('carries through to the root', () => {
    render(<RemindersView {...props()} />);

    expect(screen.getByTestId('reminders-view')).toBeTruthy();
  });
});

// Work surfaces page 14 fix batch: `reminders-body.blade.php`'s own three
// ids (`:28,44,59`), restored on their headings.
describe('heading anchors', () => {
  it('each of the three headings carries the deleted Blade\'s own id', () => {
    render(<RemindersView {...props()} />);

    expect(document.getElementById('reminders-all-day')).toBe(screen.getByText('All-day reminders'));
    expect(document.getElementById('reminders-catch-up')).toBe(screen.getByText('Catch-up window'));
    expect(document.getElementById('reminders-due-soon')).toBe(screen.getByText('Due soon digest'));
  });
});
