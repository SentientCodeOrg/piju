/**
 * `CustomFieldList` — the task drawer's custom-field wall, now a two-column
 * grid of real, editable controls (`CustomFieldList.tsx`'s own top
 * docblock records the scope cut this batch closes). Exercised with props
 * and callbacks alone, the same discipline every other section family in
 * this directory already follows.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TODAY, fakeCalc } from '../../../../../resources/js/ui/app/schedule/__tests__/calc';
import { CustomFieldList, type CustomFieldDatePicker, type CustomFieldItem, type CustomFieldListProps } from '../../../components/app/task/CustomFieldList';

function field(over: Partial<CustomFieldItem> = {}): CustomFieldItem {
  return {
    id: 1,
    name: 'Priority tier',
    type: 'select',
    choices: ['gold', 'silver'],
    choice_colors: { gold: '#caa53d' },
    value: 'gold',
    display: 'Gold',
    color: '#caa53d',
    ...over,
  };
}

function datePicker(): CustomFieldDatePicker {
  return {
    calc: fakeCalc(),
    today: TODAY,
    labels: { previousMonth: 'Previous month', thisMonth: 'This month', nextMonth: 'Next month' },
    glyphs: { previousMonth: '<', thisMonth: 'o', nextMonth: '>' },
  };
}

function defaultProps(over: Partial<CustomFieldListProps> = {}): CustomFieldListProps {
  return {
    fields: [field()],
    empty: 'No custom fields.',
    viewerCanEdit: true,
    onSetField: vi.fn(),
    datePicker: datePicker(),
    fieldSearchPlaceholder: 'Search fields…',
    fieldNoMatchLabel: 'No field by that name.',
    choiceSearchPlaceholder: 'Search',
    clearDateLabel: 'Clear the date',
    icon: (glyph) => glyph,
    testID: 'fields',
    ...over,
  };
}

function draw(over: Partial<CustomFieldListProps> = {}) {
  return render(<CustomFieldList {...defaultProps()} {...over} />);
}

describe('empty', () => {
  it('draws the empty label when there are no fields', () => {
    draw({ fields: [] });

    expect(screen.getByTestId('fields-empty').textContent).toBe('No custom fields.');
  });

  it('renders nothing at all when the caller passes no empty label', () => {
    const { container } = draw({ fields: [], empty: null });

    expect(container.firstChild).toBeNull();
  });
});

describe('a select field', () => {
  it('draws the current choice, coloured from choice_colors — never from `color`', () => {
    // `color` disagrees with `choice_colors` on purpose — proves the
    // trigger reads the live map, never the carried, load-time field.
    draw({ fields: [field({ color: '#000000' })] });

    const trigger = screen.getByTestId('fields-1-control-open');

    // `.toContain`, not `.toBe` — the trigger also draws a chevron glyph
    // (this suite's own `icon` stub renders it as literal text) alongside
    // the value.
    expect(trigger.textContent).toContain('gold');
    expect(trigger.style.color).not.toBe('rgb(0, 0, 0)');
  });

  it('shows the em dash, not a blank box, when unanswered', () => {
    draw({ fields: [field({ value: null, color: null })] });

    expect(screen.getByTestId('fields-1-control-open').textContent).toContain('—');
  });

  it('opens a popover of choices, the blank one first, and picks a choice', () => {
    const onSetField = vi.fn();

    draw({ fields: [field()], onSetField });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));

    const options = screen.getByTestId('fields-1-control-options');

    // The blank choice is option zero — `controlFor()`'s own rule.
    expect(within(options).getByText('—')).toBeTruthy();

    fireEvent.click(screen.getByTestId('fields-1-control-options-silver'));

    expect(onSetField).toHaveBeenCalledWith(1, 'silver');
    // Picking closes the popover — the same "fetch/close on pick" every
    // other inline picker on this page follows.
    expect(screen.queryByTestId('fields-1-control-options')).toBeNull();
  });

  it('clears the answer through the same blank choice', () => {
    const onSetField = vi.fn();

    draw({ fields: [field()], onSetField });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));
    fireEvent.click(within(screen.getByTestId('fields-1-control-options')).getByText('—'));

    expect(onSetField).toHaveBeenCalledWith(1, '');
  });

  it('is disabled, never hidden, for a reader who may not edit', () => {
    const onSetField = vi.fn();

    draw({ fields: [field()], onSetField, viewerCanEdit: false });

    const trigger = screen.getByTestId('fields-1-control-open');

    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(trigger);
    expect(onSetField).not.toHaveBeenCalled();
    expect(screen.queryByTestId('fields-1-control-options')).toBeNull();
  });
});

describe('a checkbox field', () => {
  it('draws checked from value === "1"', () => {
    draw({ fields: [field({ type: 'checkbox', value: '1' })] });

    expect(screen.getByTestId('fields-1-control').getAttribute('aria-checked')).toBe('true');
  });

  it('draws unchecked for anything else, including null', () => {
    draw({ fields: [field({ type: 'checkbox', value: null })] });

    expect(screen.getByTestId('fields-1-control').getAttribute('aria-checked')).toBe('false');
  });

  it('saves the instant it is pressed — "1" toggling to "", and back', () => {
    const onSetField = vi.fn();

    draw({ fields: [field({ type: 'checkbox', value: '' })], onSetField });

    fireEvent.click(screen.getByTestId('fields-1-control'));
    expect(onSetField).toHaveBeenCalledWith(1, '1');
  });

  it('is disabled, never hidden, for a reader who may not edit', () => {
    const onSetField = vi.fn();

    draw({ fields: [field({ type: 'checkbox', value: '' })], onSetField, viewerCanEdit: false });

    const box = screen.getByTestId('fields-1-control');

    expect(box.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(box);
    expect(onSetField).not.toHaveBeenCalled();
  });
});

describe('a date field', () => {
  it('shows the em dash when unanswered — a deliberate departure from the native input, recorded in this file’s own docblock', () => {
    draw({ fields: [field({ type: 'date', value: null, display: '' })] });

    expect(screen.getByTestId('fields-1-control-open').textContent).toBe('—');
  });

  it("shows `display`, never the raw ISO `value`, once answered", () => {
    draw({ fields: [field({ type: 'date', value: '2026-09-15', display: 'Tomorrow' })] });

    const trigger = screen.getByTestId('fields-1-control-open');

    expect(trigger.textContent).toBe('Tomorrow');
    expect(trigger.textContent).not.toContain('2026-09-15');
  });

  it('opens a real calendar, never a hand-typed date box, and picking a day saves it', () => {
    const onSetField = vi.fn();

    draw({ fields: [field({ type: 'date', value: null, display: '' })], onSetField });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));
    expect(screen.getByTestId('fields-1-control-calendar-grid')).toBeTruthy();

    fireEvent.click(screen.getByTestId('fields-1-control-calendar-day-2026-09-15'));

    expect(onSetField).toHaveBeenCalledWith(1, '2026-09-15');
    expect(screen.queryByTestId('fields-1-control-calendar-grid')).toBeNull();
  });

  it('draws no calendar at all when the container supplies no datePicker chrome', () => {
    draw({ fields: [field({ type: 'date', value: null, display: '' })], datePicker: undefined });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));

    expect(screen.queryByTestId('fields-1-control-calendar-grid')).toBeNull();
  });

  it('clears through its own button — a calendar grid has no blank cell to press for "no date"', () => {
    const onSetField = vi.fn();

    draw({ fields: [field({ type: 'date', value: '2026-09-15', display: 'Tomorrow' })], onSetField });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));
    fireEvent.click(screen.getByTestId('fields-1-control-clear'));

    expect(onSetField).toHaveBeenCalledWith(1, '');
  });

  it('draws no clear button while unanswered', () => {
    draw({ fields: [field({ type: 'date', value: null, display: '' })] });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));

    expect(screen.queryByTestId('fields-1-control-clear')).toBeNull();
  });
});

describe('a text field', () => {
  it('draws the raw value, never `display`', () => {
    draw({ fields: [field({ type: 'text', value: 'Acme Corp', display: 'Acme Corp (client)' })] });

    expect((screen.getByTestId('fields-1-control') as HTMLInputElement).value).toBe('Acme Corp');
  });

  it('placeholders the em dash when empty', () => {
    draw({ fields: [field({ type: 'text', value: null, display: '' })] });

    expect(screen.getByTestId('fields-1-control').getAttribute('placeholder')).toBe('—');
  });

  it('saves on blur when the value actually changed', () => {
    const onSetField = vi.fn();

    draw({ fields: [field({ type: 'text', value: 'Acme Corp' })], onSetField });

    const input = screen.getByTestId('fields-1-control');

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Globex Corp' } });
    fireEvent.blur(input);

    expect(onSetField).toHaveBeenCalledWith(1, 'Globex Corp');
  });

  it('saves nothing on a focus/blur that never changed the text — the native `change` event’s own rule', () => {
    const onSetField = vi.fn();

    draw({ fields: [field({ type: 'text', value: 'Acme Corp' })], onSetField });

    const input = screen.getByTestId('fields-1-control');

    fireEvent.focus(input);
    fireEvent.blur(input);

    expect(onSetField).not.toHaveBeenCalled();
  });

  it('is read-only, never dropped from the tab order, for a reader who may not edit', () => {
    draw({ fields: [field({ type: 'text' })], viewerCanEdit: false });

    expect((screen.getByTestId('fields-1-control') as HTMLInputElement).readOnly).toBe(true);
  });
});

describe('a number field', () => {
  it('is a text box with a decimal keyboard, deliberately never type="number"', () => {
    draw({ fields: [field({ id: 2, type: 'number', value: '1.5' })] });

    const input = screen.getByTestId('fields-2-control') as HTMLInputElement;

    expect(input.type).toBe('text');
    expect(input.inputMode).toBe('decimal');
  });

  it('accepts a comma the same way the service does', () => {
    const onSetField = vi.fn();

    draw({ fields: [field({ id: 2, type: 'number', value: '1' })], onSetField });

    const input = screen.getByTestId('fields-2-control');

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '1,5' } });
    fireEvent.blur(input);

    expect(onSetField).toHaveBeenCalledWith(2, '1,5');
  });
});

describe('an unrecognised type', () => {
  it('falls back to the plain text control, matching `controlFor()`’s own final branch', () => {
    draw({ fields: [field({ type: 'currency', value: '42' })] });

    expect((screen.getByTestId('fields-1-control') as HTMLInputElement).value).toBe('42');
  });
});

describe('search', () => {
  function eightFields(): CustomFieldItem[] {
    return [
      field({ id: 1, type: 'text', name: 'Budget', value: 'x' }),
      field({ id: 2, type: 'text', name: 'Client', value: 'x' }),
      field({ id: 3, type: 'text', name: 'Region', value: 'x' }),
      field({ id: 4, type: 'text', name: 'Stage', value: 'x' }),
      field({ id: 5, type: 'text', name: 'Owner', value: 'x' }),
      field({ id: 6, type: 'text', name: 'Priority', value: 'x' }),
      field({ id: 7, type: 'text', name: 'Notes', value: 'x' }),
      field({ id: 8, type: 'text', name: 'Status', value: 'x' }),
    ];
  }

  it('draws no search box under FIELD_SEARCH_FROM fields', () => {
    draw({ fields: eightFields().slice(0, 7) });

    expect(screen.queryByTestId('fields-search')).toBeNull();
  });

  it('draws the search box from FIELD_SEARCH_FROM fields up, and filters by name', () => {
    draw({ fields: eightFields() });

    fireEvent.change(screen.getByTestId('fields-search'), { target: { value: 'bud' } });

    expect(screen.getByTestId('fields-1').style.display).not.toBe('none'); // Budget
    expect(screen.getByTestId('fields-2').style.display).toBe('none'); // Client
  });

  it('hides a non-matching row rather than unmounting it — several controls may be mid-edit', () => {
    draw({ fields: eightFields() });

    fireEvent.change(screen.getByTestId('fields-search'), { target: { value: 'bud' } });

    // Still in the document, merely hidden — the row's own control survives.
    expect(screen.getByTestId('fields-2-control')).toBeTruthy();
  });

  it('says so when the search narrows the list to nothing', () => {
    draw({ fields: eightFields() });

    fireEvent.change(screen.getByTestId('fields-search'), { target: { value: 'zzz' } });

    expect(screen.getByTestId('fields-none').textContent).toBe('No field by that name.');
  });

  it('draws no "no match" text with an empty query', () => {
    draw({ fields: eightFields() });

    expect(screen.queryByTestId('fields-none')).toBeNull();
  });
});

describe('the grid', () => {
  it('pairs two fields into one row when wide', () => {
    draw({ fields: [field({ id: 1, name: 'A' }), field({ id: 2, name: 'B' })], narrow: false });

    const cellA = screen.getByTestId('fields-1');
    const cellB = screen.getByTestId('fields-2');

    expect(cellA.parentElement).toBe(cellB.parentElement);
  });

  it('gives every field its own row when narrow', () => {
    draw({ fields: [field({ id: 1, name: 'A' }), field({ id: 2, name: 'B' })], narrow: true });

    const cellA = screen.getByTestId('fields-1');
    const cellB = screen.getByTestId('fields-2');

    expect(cellA.parentElement).not.toBe(cellB.parentElement);
  });
});

describe('the popover relay', () => {
  it('reports open/closed as a field’s own popover opens and closes, without saying which field', () => {
    const onPopoverOpenChange = vi.fn();

    draw({ fields: [field({ id: 1 }), field({ id: 2, type: 'checkbox' })], onPopoverOpenChange });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));
    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByTestId('fields-1-control-open'));
    expect(onPopoverOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('only one field’s popover is open at once', () => {
    draw({
      fields: [
        field({ id: 1, name: 'A' }),
        field({ id: 2, name: 'B', choices: ['x'], value: null, choice_colors: {} }),
      ],
    });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));
    expect(screen.getByTestId('fields-1-control-options')).toBeTruthy();

    fireEvent.click(screen.getByTestId('fields-2-control-open'));
    expect(screen.queryByTestId('fields-1-control-options')).toBeNull();
    expect(screen.getByTestId('fields-2-control-options')).toBeTruthy();
  });
});

/**
 * `dismissRef` — the door `TaskDetailView` calls in through so Escape and an
 * outside click reach a field's `select`/`date` popover, the identical
 * contract `SubtasksList`'s own `dismissRef` already carries (proved against
 * the real container in `TaskDetailView.test.tsx`'s own "popover dismissal"
 * suite). This suite proves the CALLBACK itself, in isolation, the same way
 * `onPopoverOpenChange` above is proved without a container in the room.
 */
describe('dismissRef — the door a container calls in through', () => {
  function dismissHandle(): { current: (() => boolean) | null } {
    return { current: null };
  }

  it('closes the open field’s popover when called, and says it shut something', () => {
    const dismissRef = dismissHandle();

    draw({ dismissRef });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));
    expect(screen.getByTestId('fields-1-control-options')).toBeTruthy();

    let answered: boolean | undefined;

    act(() => {
      answered = dismissRef.current?.();
    });

    expect(answered).toBe(true);
    expect(screen.queryByTestId('fields-1-control-options')).toBeNull();
  });

  it('answers false with nothing open', () => {
    const dismissRef = dismissHandle();

    draw({ dismissRef });

    let answered: boolean | undefined;

    act(() => {
      answered = dismissRef.current?.();
    });

    expect(answered).toBe(false);
  });

  // ⚠️ THE RENDER-TIME `openFieldId` FIX, PROVED DIRECTLY — see
  // `CustomFieldList.tsx`'s own `onToggle` docblock. A counter-based
  // dismissal (acted on in a later effect) would let this trigger's own
  // toggle run against the state from BEFORE the dismissal and reopen what
  // the reader just shut; reading render-time state makes the press and the
  // dismissal land in the same batch, and the press wins exactly once.
  it('toggles exactly ONCE when its own trigger is pressed after a dismissal in the same tick — never dismiss-then-reopen', () => {
    const dismissRef = dismissHandle();

    draw({ dismissRef });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));
    expect(screen.getByTestId('fields-1-control-options')).toBeTruthy();

    // What a real click on the open trigger looks like when the container's
    // capture-phase listener runs first: dismiss, then the toggle.
    act(() => {
      dismissRef.current?.();
      fireEvent.click(screen.getByTestId('fields-1-control-open'));
    });

    expect(screen.queryByTestId('fields-1-control-options')).toBeNull();
  });

  it('opens the pressed field’s popover when a dismissal and a DIFFERENT trigger land together', () => {
    const dismissRef = dismissHandle();

    draw({
      dismissRef,
      fields: [
        field({ id: 1, name: 'A' }),
        field({ id: 2, name: 'B', choices: ['x'], value: null, choice_colors: {} }),
      ],
    });

    fireEvent.click(screen.getByTestId('fields-1-control-open'));

    act(() => {
      dismissRef.current?.();
      fireEvent.click(screen.getByTestId('fields-2-control-open'));
    });

    expect(screen.queryByTestId('fields-1-control-options')).toBeNull();
    expect(screen.getByTestId('fields-2-control-options')).toBeTruthy();
  });

  it('leaves the ref cleared on unmount, so a container never calls into a dead component', () => {
    const dismissRef = dismissHandle();

    const { unmount } = draw({ dismissRef });

    expect(dismissRef.current).not.toBeNull();

    unmount();

    expect(dismissRef.current).toBeNull();
  });
});
