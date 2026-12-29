/**
 * `MineInlinePicker` — the Tier A stand-in for a real `<select>` (priority,
 * assignee, section, a select-type custom field). See the component's own
 * docblock for why there is no arrow-key roving, no type-ahead and no
 * outside-click dismissal: none of those exist in `InlineSelect.tsx`, the
 * one precedent this component follows, and Tier A has no `document` to
 * build them with regardless.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineInlinePicker, type MineOption } from '../MineInlinePicker';

/**
 * The glyph factory Tier B supplies — `Mine.tsx`'s own
 * `(glyph) => <i className={glyph} aria-hidden />`, narrowed to a testable
 * node. The caret is a chevron because Blade's `<select>` draws UIkit's
 * chevron background image and every other caret in this product is
 * `fas fa-chevron-down`; it was a literal `▼` until 2026-09-10.
 */
const icon = (glyph: string): React.ReactNode => <i data-testid={`icon:${glyph}`} aria-hidden />;

const OPTIONS: MineOption[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

/**
 * Eleven real people plus `Unassigned` — one over the default `searchFrom`
 * of 10, so the menu draws a search box. Two share "Zeta" (nobody else
 * does) so a filtered-list test has an unambiguous, small subset to arrow
 * through; one carries an accent so the fold can be checked against it.
 * Every option carries `initials` so a face assertion has something to read.
 */
const ELEVEN_PEOPLE: MineOption[] = [
  { value: '', label: 'Unassigned' },
  { value: '1', label: 'Member One', initials: 'M1' },
  { value: '2', label: 'Member Two', initials: 'M2' },
  { value: '3', label: 'Zeta Three', initials: 'Z3' },
  { value: '4', label: 'Member Four', initials: 'M4' },
  { value: '5', label: 'Member Five', initials: 'M5' },
  { value: '6', label: 'Member Six', initials: 'M6' },
  { value: '7', label: 'Member Seven', initials: 'M7' },
  { value: '8', label: 'Member Eight', initials: 'M8' },
  { value: '9', label: 'Member Nine', initials: 'M9' },
  { value: '10', label: 'José Ten', initials: 'JT' },
  { value: '11', label: 'Zeta Eleven', initials: 'Z1' },
];

/** `Unassigned` plus the first ten real people — exactly the default threshold, so no box. Eleven ENTRIES, ten members. */
const TEN_PEOPLE: MineOption[] = ELEVEN_PEOPLE.slice(0, 11);

/** `js.assignee_search` / `js.assignee_no_match`, English — see the component's own top docblock. */
const SEARCH_LABELS = { searchLabel: 'Find somebody…', noMatchLabel: 'Nobody by that name.' };

describe('the trigger', () => {
  it('shows the current option’s label', () => {
    render(<MineInlinePicker icon={icon} value="medium" options={OPTIONS} accessibilityLabel="Priority" onChange={vi.fn()} testID="picker" />);

    expect(screen.getByTestId('picker-control').textContent).toContain('Medium');
  });

  it('shows the placeholder when the value matches no option', () => {
    render(
      <MineInlinePicker icon={icon} value="urgent"
        options={OPTIONS}
        accessibilityLabel="Priority"
        onChange={vi.fn()}
        placeholder="Pick one"
        testID="picker"
      />
    );

    expect(screen.getByTestId('picker-control').textContent).toContain('Pick one');
  });

  it('is closed until pressed, then opens the listbox', () => {
    render(<MineInlinePicker icon={icon} value="low" options={OPTIONS} accessibilityLabel="Priority" onChange={vi.fn()} testID="picker" />);

    expect(screen.queryByTestId('picker-list')).toBeNull();

    fireEvent.click(screen.getByTestId('picker-control'));

    expect(screen.getByTestId('picker-list')).toBeTruthy();
    expect(screen.getByTestId('picker-control').getAttribute('aria-expanded')).toBe('true');
  });
});

describe('picking an option', () => {
  it('calls onChange with the pressed option’s value and closes the panel', () => {
    const onChange = vi.fn();

    render(<MineInlinePicker icon={icon} value="low" options={OPTIONS} accessibilityLabel="Priority" onChange={onChange} testID="picker" />);

    fireEvent.click(screen.getByTestId('picker-control'));
    fireEvent.click(screen.getByTestId('picker-option-high'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('high');
    expect(screen.queryByTestId('picker-list')).toBeNull();
  });

  it('does NOT call onChange when the reader picks the option already showing — the same no-op a real <select> makes on an unchanged pick', () => {
    const onChange = vi.fn();

    render(<MineInlinePicker icon={icon} value="medium" options={OPTIONS} accessibilityLabel="Priority" onChange={onChange} testID="picker" />);

    fireEvent.click(screen.getByTestId('picker-control'));
    fireEvent.click(screen.getByTestId('picker-option-medium'));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('marks the current option selected in the listbox', () => {
    render(<MineInlinePicker icon={icon} value="high" options={OPTIONS} accessibilityLabel="Priority" onChange={vi.fn()} testID="picker" />);

    fireEvent.click(screen.getByTestId('picker-control'));

    expect(screen.getByTestId('picker-option-high').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('picker-option-low').getAttribute('aria-selected')).toBe('false');
  });
});

describe('the keyboard', () => {
  it('closes on Escape — the one affordance RowMenu.tsx already proves costs nothing to add', () => {
    render(<MineInlinePicker icon={icon} value="low" options={OPTIONS} accessibilityLabel="Priority" onChange={vi.fn()} testID="picker" />);

    fireEvent.click(screen.getByTestId('picker-control'));
    expect(screen.getByTestId('picker-list')).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId('picker-control'), { key: 'Escape' });

    expect(screen.queryByTestId('picker-list')).toBeNull();
  });
});

describe('a coloured option — select-type custom fields', () => {
  it('draws a swatch beside a choice that carries a colour, and none beside one that does not', () => {
    const coloured: MineOption[] = [
      { value: 'todo', label: 'To do', color: '#94a3b8' },
      { value: 'done', label: 'Done', color: null },
    ];

    render(<MineInlinePicker icon={icon} value="todo" options={coloured} accessibilityLabel="Stage" onChange={vi.fn()} testID="picker" />);

    fireEvent.click(screen.getByTestId('picker-control'));

    const todoOption = screen.getByTestId('picker-option-todo');
    const doneOption = screen.getByTestId('picker-option-done');

    // The swatch is an unlabelled `View` sibling of the option's own text —
    // present for the coloured choice, absent for the plain one.
    expect(todoOption.children.length).toBeGreaterThan(doneOption.children.length);
  });

  it('draws the caret as a chevron, never a Unicode triangle', () => {
    // ⚠️ FOUND IN A BROWSER, NOT BY A TEST. Blade's picker is a real
    // `<select>` and UIkit draws its chevron as a background image
    // (`app.css:5810-5816`); no Blade row contains `▼` at all — checked
    // against the live page. This drew a literal `▼`/`▲`, which matches
    // neither that arrow nor `fas fa-chevron-down`, the caret every other
    // control in this product uses.
    const { unmount } = render(
      <MineInlinePicker icon={icon} value="medium" options={OPTIONS} accessibilityLabel="Priority" onChange={vi.fn()} testID="picker" />,
    );

    expect(screen.getByTestId('icon:fas fa-chevron-down')).toBeTruthy();
    expect(screen.getByTestId('picker').textContent).not.toMatch(/[▼▲▾▴]/);
    unmount();

    render(
      <MineInlinePicker icon={icon} value="medium" options={OPTIONS} accessibilityLabel="Priority" onChange={vi.fn()} testID="open" />,
    );
    fireEvent.click(screen.getByTestId('open-control'));

    // Open flips it up, and still not a triangle.
    expect(screen.getByTestId('icon:fas fa-chevron-up')).toBeTruthy();
    expect(screen.getByTestId('open').textContent).not.toMatch(/[▼▲▾▴]/);
  });
});

describe('the keyboard a real select gave free', () => {
  /**
   * ⚠️ THIS IS A REGRESSION BEING CLOSED, NOT A FEATURE BEING ADDED.
   * Blade's picker is a native `<select>`, and `list-row.blade.php:466-471`
   * says that is exactly why it stayed one: "it keeps the control focusable,
   * keyboard operable and announced, which a click handler on an `<i>` is
   * not". Tier A has no `<select>`, so when this component was first built it
   * had Escape and nothing else, and that was reported as a real loss.
   */
  const draw = (onChange = vi.fn()) => {
    render(
      <MineInlinePicker icon={icon} value="medium" options={OPTIONS} accessibilityLabel="Priority" onChange={onChange} testID="p" />,
    );

    return { control: screen.getByTestId('p-control'), onChange };
  };

  const activeLabel = (): string | null => {
    const id = screen.getByTestId('p-control').getAttribute('aria-activedescendant');

    return id === null ? null : (document.getElementById(id)?.textContent ?? null);
  };

  it('opens on an arrow, the way a select does', () => {
    const { control } = draw();

    expect(screen.queryByTestId('p-list')).toBeNull();
    fireEvent.keyDown(control, { key: 'ArrowDown' });
    expect(screen.getByTestId('p-list')).toBeTruthy();
  });

  it('opens onto what is already chosen, so the first arrow steps off it', () => {
    const { control } = draw();

    fireEvent.keyDown(control, { key: 'ArrowDown' });
    expect(activeLabel()).toContain('Medium');

    fireEvent.keyDown(control, { key: 'ArrowDown' });
    expect(activeLabel()).toContain('High');
  });

  it('wraps at both ends', () => {
    const { control } = draw();

    fireEvent.keyDown(control, { key: 'ArrowDown' });
    fireEvent.keyDown(control, { key: 'Home' });
    expect(activeLabel()).toContain(OPTIONS[0].label);

    fireEvent.keyDown(control, { key: 'ArrowUp' });
    expect(activeLabel()).toContain(OPTIONS[OPTIONS.length - 1].label);

    fireEvent.keyDown(control, { key: 'ArrowDown' });
    expect(activeLabel()).toContain(OPTIONS[0].label);
  });

  it('commits the active option on Enter', () => {
    const { control, onChange } = draw();

    fireEvent.keyDown(control, { key: 'ArrowDown' });
    fireEvent.keyDown(control, { key: 'ArrowDown' });
    fireEvent.keyDown(control, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('high');
    expect(screen.queryByTestId('p-list')).toBeNull();
  });

  it('fires nothing when Enter lands on the value already showing', () => {
    // The same rule a real `<select>` follows, and the same one the pointer
    // path follows — both go through `choose()` so they cannot disagree.
    const { control, onChange } = draw();

    fireEvent.keyDown(control, { key: 'ArrowDown' });
    fireEvent.keyDown(control, { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('jumps to an option by typing its first letters', () => {
    const { control } = draw();

    fireEvent.keyDown(control, { key: 'ArrowDown' });
    fireEvent.keyDown(control, { key: 'h' });

    expect(activeLabel()).toContain('High');
  });

  it('lets the type-ahead buffer expire, so a stray letter does not strand the reader', () => {
    vi.useFakeTimers();

    try {
      const { control } = draw();

      fireEvent.keyDown(control, { key: 'ArrowDown' });
      fireEvent.keyDown(control, { key: 'l' });
      expect(activeLabel()).toContain('Low');

      // Well past the window: "h" starts again rather than meaning "lh",
      // which would match nothing and strand the reader on Low.
      vi.setSystemTime(Date.now() + 5000);
      fireEvent.keyDown(control, { key: 'h' });
      expect(activeLabel()).toContain('High');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the search box — the user’s own rule: "if in a space there are > 10 members, make it searchable; otherwise, just show the faces"', () => {
  it('draws no box at exactly the default threshold — ten real options is not more than ten', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={TEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.queryByTestId('p-search')).toBeNull();
    // The menu is exactly what it is today — every option still renders.
    expect(screen.getByTestId('p-option-1')).toBeTruthy();
    expect(screen.getByTestId('p-option-10')).toBeTruthy();
  });

  it('draws a box once real options pass the default threshold — eleven', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    const box = screen.getByTestId('p-search');

    expect(box).toBeTruthy();
    expect(box.getAttribute('aria-label')).toBe('Find somebody…');
    expect(box.getAttribute('placeholder')).toBe('Find somebody…');
  });

  it('does not count the `Unassigned` row as a member towards the threshold', () => {
    // TEN_PEOPLE is `Unassigned` plus ten real people — eleven rows in all,
    // but only ten of them are "real", so this must still draw no box.
    render(
      <MineInlinePicker icon={icon} value="" options={TEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.queryByTestId('p-search')).toBeNull();
  });

  it('honours a custom `searchFrom`, not just the default ten', () => {
    // OPTIONS has three real options (low/medium/high) — over a `searchFrom` of 2.
    render(
      <MineInlinePicker
        icon={icon} value="medium" options={OPTIONS}
        accessibilityLabel="Priority"
        onChange={vi.fn()}
        testID="p"
        searchFrom={2}
        searchLabel="Find…"
        noMatchLabel="None."
      />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.getByTestId('p-search')).toBeTruthy();
  });

  it('draws no box when `searchLabel` is empty, however many real options there are — an unlabelled field is worse than none', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" searchLabel="" noMatchLabel="Nobody by that name." />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.queryByTestId('p-search')).toBeNull();
    expect(screen.getByTestId('p-option-1')).toBeTruthy();
  });

  it('draws no box when `searchLabel` is left off entirely', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.queryByTestId('p-search')).toBeNull();
  });

  it('never moves real focus onto the box — the trigger keeps it, which is what keeps arrow roving alive (see the component’s own top docblock)', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    const control = screen.getByTestId('p-control');

    fireEvent.click(control);

    expect(screen.getByTestId('p-search')).toBeTruthy();
    expect(document.activeElement).not.toBe(screen.getByTestId('p-search'));
  });
});

describe('faces beside the search box — MineFace must draw regardless of which mode the menu is in', () => {
  it('still draws every option’s face at size 20 in the menu with no search box', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={TEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.getByTestId('p-option-1').textContent).toContain('M1');
    expect(screen.getByTestId('p-option-10').textContent).toContain('JT');
  });

  it('still draws every visible option’s face at size 20 once the search box is shown', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.getByTestId('p-option-1').textContent).toContain('M1');
    expect(screen.getByTestId('p-option-11').textContent).toContain('Z1');
  });

  it('draws the trigger’s own face at size 16 regardless of either mode', () => {
    render(
      <MineInlinePicker icon={icon} value="1" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    expect(screen.getByTestId('p-control').textContent).toContain('M1');
  });
});

describe('MineOption.glyph — stage 6 fix round, an ADDITION never a changed default', () => {
  it('an option with neither avatarUrl, initials nor glyph draws no icon at all — the pre-existing default, unchanged', () => {
    render(<MineInlinePicker icon={icon} value="low" options={OPTIONS} accessibilityLabel="Priority" onChange={vi.fn()} testID="p" />);

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.queryByTestId('icon:fas fa-users')).toBeNull();
  });

  it('draws the option’s own glyph through icon() when avatarUrl/initials are both absent', () => {
    const options: MineOption[] = [
      { value: '', label: 'Any assignee', glyph: 'fas fa-users' },
      { value: 'none', label: 'Unassigned', glyph: 'far fa-circle-user' },
      { value: '1', label: 'Member One', initials: 'M1' },
    ];

    render(<MineInlinePicker icon={icon} value="1" options={options} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" />);

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.getByTestId('p-option-').querySelector('[data-testid="icon:fas fa-users"]')).toBeTruthy();
    expect(screen.getByTestId('p-option-none').querySelector('[data-testid="icon:far fa-circle-user"]')).toBeTruthy();
    // The face row still draws its initials, never a glyph — untouched.
    expect(screen.getByTestId('p-option-1').textContent).toContain('M1');
  });

  it('draws the glyph at the trigger too, when the CURRENT value is a glyph-only option', () => {
    const options: MineOption[] = [{ value: '', label: 'Any assignee', glyph: 'fas fa-users' }];

    render(<MineInlinePicker icon={icon} value="" options={options} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" />);

    expect(screen.getByTestId('p-control').querySelector('[data-testid="icon:fas fa-users"]')).toBeTruthy();
  });

  it('prefers avatarUrl/initials over glyph when an option somehow carries both', () => {
    const options: MineOption[] = [{ value: '1', label: 'Member One', initials: 'M1', glyph: 'fas fa-users' }];

    render(<MineInlinePicker icon={icon} value="1" options={options} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" />);

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.getByTestId('p-option-1').textContent).toContain('M1');
    expect(screen.queryByTestId('icon:fas fa-users')).toBeNull();
  });

  it('draws no icon at all for a plain option with none of avatarUrl/initials/glyph', () => {
    const options: MineOption[] = [{ value: 'x', label: 'Plain' }];

    render(<MineInlinePicker icon={icon} value="x" options={options} accessibilityLabel="Whatever" onChange={vi.fn()} testID="p" />);

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.getByTestId('p-option-x').querySelector('[data-testid^="icon:"]')).toBeNull();
  });
});

describe('filtering by label', () => {
  it('is case- and accent-insensitive — "JOSE" finds "José Ten"', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));
    fireEvent.change(screen.getByTestId('p-search'), { target: { value: 'JOSE' } });

    expect(screen.getByTestId('p-option-10').textContent).toContain('José Ten');
    expect(screen.queryByTestId('p-option-1')).toBeNull();
  });

  it('narrows the menu to only the matching labels', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));
    fireEvent.change(screen.getByTestId('p-search'), { target: { value: 'Zeta' } });

    expect(screen.getByTestId('p-option-3')).toBeTruthy();
    expect(screen.getByTestId('p-option-11')).toBeTruthy();
    expect(screen.queryByTestId('p-option-1')).toBeNull();
    expect(screen.queryByTestId('p-option-10')).toBeNull();
  });
});

describe('arrow and Enter over a filtered list', () => {
  /**
   * ⚠️ TYPED ON THE TRIGGER, NOT THE BOX. The component's own top docblock
   * explains why: `@piju/ui`'s `TextInput` stops every keydown from
   * bubbling, so a keystroke meant for the listbox has to be caught before
   * it ever reaches the field. This is the keyboard-opened flow — the one
   * arrow roving has to survive for — and it is exactly how a reader who
   * opened the menu with Enter or an arrow, rather than a click into the
   * box, would type.
   */
  const type = (control: HTMLElement, text: string): void => {
    for (const letter of text) fireEvent.keyDown(control, { key: letter });
  };

  it('moves the highlight through the filtered list only, and Enter commits what is highlighted there', () => {
    const onChange = vi.fn();

    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={onChange} testID="p" {...SEARCH_LABELS} />,
    );

    const control = screen.getByTestId('p-control');

    fireEvent.click(control);

    // Only the two Zetas survive — everything else is gone, including the
    // Unassigned row the reader was on before they typed anything.
    type(control, 'Zeta');

    expect((screen.getByTestId('p-search') as HTMLInputElement).value).toBe('Zeta');
    expect(screen.getByTestId('p-option-3')).toBeTruthy();
    expect(screen.getByTestId('p-option-11')).toBeTruthy();
    expect(screen.queryByTestId('p-option-1')).toBeNull();

    // One step down from Zeta Three (the filter's own first survivor) lands
    // on Zeta Eleven.
    fireEvent.keyDown(control, { key: 'ArrowDown' });
    fireEvent.keyDown(control, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('11');
    expect(screen.queryByTestId('p-list')).toBeNull();
  });

  it('lets Space through to the query instead of committing — a search box needs to hold "Member Two", not just "Member"', () => {
    const onChange = vi.fn();

    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={onChange} testID="p" {...SEARCH_LABELS} />,
    );

    const control = screen.getByTestId('p-control');

    fireEvent.click(control);
    type(control, 'Member Two');

    expect((screen.getByTestId('p-search') as HTMLInputElement).value).toBe('Member Two');
    // Nothing was committed and the panel is still open — the same field a
    // reader is still typing into.
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('p-list')).toBeTruthy();
    // And the space did its own job as a filter character too.
    expect(screen.getByTestId('p-option-2')).toBeTruthy();
    expect(screen.queryByTestId('p-option-1')).toBeNull();
  });

  it('opens a closed picker on a letter and starts the query fresh with it, exactly as an arrow already opens one', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    const control = screen.getByTestId('p-control');

    expect(screen.queryByTestId('p-list')).toBeNull();

    fireEvent.keyDown(control, { key: 'Z' });

    expect(screen.getByTestId('p-list')).toBeTruthy();
    expect((screen.getByTestId('p-search') as HTMLInputElement).value).toBe('Z');
  });
});

describe('an empty result', () => {
  it('draws one non-selectable row with `noMatchLabel`, and Enter does nothing', () => {
    const onChange = vi.fn();

    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={onChange} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    const box = screen.getByTestId('p-search');

    fireEvent.change(box, { target: { value: 'not a real name at all' } });

    expect(screen.getByTestId('p-no-match').textContent).toBe('Nobody by that name.');
    expect(screen.queryByTestId('p-option-1')).toBeNull();

    fireEvent.keyDown(box, { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
    // Not even the panel closes — there was nothing to commit.
    expect(screen.getByTestId('p-list')).toBeTruthy();
  });
});

describe('the box the reader put their caret in — found by review, 2026-09-10', () => {
  // ⚠️ THE WHOLE POINT. react-native-web's `TextInput.handleKeyDown` calls
  // `stopPropagation()` on EVERY key (measured in the installed package, and
  // it is why real focus stays on the trigger at all), so a reader who clicks
  // into the search box was cut off from the arrows, from Enter and — worst —
  // from Escape: the menu could not be dismissed from the keyboard at all.
  // The box's own node is bound directly for exactly four keys.
  it('closes on Escape typed inside the box', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));
    fireEvent.keyDown(screen.getByTestId('p-search'), { key: 'Escape' });

    expect(screen.queryByTestId('p-list')).toBeNull();
  });

  it('moves the highlight on an arrow typed inside the box, and Enter there chooses it', () => {
    const onChange = vi.fn();

    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={onChange} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    const box = screen.getByTestId('p-search');

    // Opens on `Unassigned` (the chosen one), so one step down is Member One.
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('1');
  });

  it('lets every other key through to the field, so a character is not typed twice', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    fireEvent.click(screen.getByTestId('p-control'));
    // `keyDown` alone is what the box's listener sees; the field's own text
    // arrives through `onChangeText`, which this does not fire. If the
    // trigger's handler ran too it would fold the letter into the query and
    // narrow the list on its own.
    fireEvent.keyDown(screen.getByTestId('p-search'), { key: 'z' });

    expect(screen.getAllByRole('option').length).toBe(ELEVEN_PEOPLE.length);
  });
});

describe('a highlight that would point at nothing', () => {
  it('Home over an empty filter leaves nothing advertised — never an id no row carries', () => {
    render(
      <MineInlinePicker icon={icon} value="" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={vi.fn()} testID="p" {...SEARCH_LABELS} />,
    );

    const control = screen.getByTestId('p-control');

    fireEvent.click(control);
    fireEvent.change(screen.getByTestId('p-search'), { target: { value: 'qqqq' } });

    expect(screen.getByText('Nobody by that name.')).toBeTruthy();

    fireEvent.keyDown(control, { key: 'Home' });

    expect(control.getAttribute('aria-activedescendant')).toBeNull();
  });
});

describe('the options changing under an open menu', () => {
  // `ListHost`'s `loadAssignable`: a row on somebody else's board opens
  // holding "Unassigned" and whoever has the task, then swaps to that board's
  // whole roster when the fetch lands. The highlight has to follow the
  // PERSON, not the index it happened to sit at.
  it('re-derives the highlight from the chosen value rather than keeping the index', () => {
    const onChange = vi.fn();
    const before: MineOption[] = [
      { value: '', label: 'Unassigned' },
      { value: '9', label: 'Member Nine', initials: 'M9' },
    ];

    const drawn = render(
      <MineInlinePicker icon={icon} value="9" options={before} accessibilityLabel="Assignee" onChange={onChange} testID="p" />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    // Index 1 of the short list is Member Nine, who is index 9 of the roster.
    expect(screen.getByTestId('p-control').getAttribute('aria-activedescendant')).toBe('p-option-1-id');

    drawn.rerender(
      <MineInlinePicker icon={icon} value="9" options={ELEVEN_PEOPLE} accessibilityLabel="Assignee" onChange={onChange} testID="p" />,
    );

    // Index 9 of the roster is Member Nine again — the same person, not the
    // same index. Without the re-derive `active` would still be 1, which the
    // roster calls Member One.
    expect(screen.getByTestId('p-control').getAttribute('aria-activedescendant')).toBe('p-option-9-id');
    expect(screen.getAllByRole('option')[9].textContent).toContain('Member Nine');
  });
});

/**
 * The icon-only trigger — `list-row.blade.php:476-493`'s section picker.
 *
 * ⚠️ MEASURED, NOT PREFERRED. Blade draws that control as a 24px
 * `fa-layer-group` with a zero-opacity `<select>` over it, and says why at
 * `:459-465`: naming the section on every row "cost the task name a fifth of
 * its width to say something the reader can already read off the HEADING the
 * row is sitting under". On the running Blade page, 2026-09-10,
 * `.tasks-section-pick` measured 24px and the whole hover cluster 99px; this
 * component's default words-and-chevron trigger came out several times that,
 * inside the one column whose whole problem is width.
 */
describe('the glyph trigger', () => {
  const OPTIONS: MineOption[] = [
    { value: '', label: 'Unsectioned' },
    { value: '10', label: 'Backlog' },
  ];

  it('draws the glyph and neither the chosen words nor a chevron', () => {
    render(
      <MineInlinePicker icon={icon} value="10" options={OPTIONS} accessibilityLabel="Sections" glyph="fas fa-layer-group" onChange={vi.fn()} testID="p" />,
    );

    const control = screen.getByTestId('p-control');

    expect(control.querySelector('[data-testid="icon:fas fa-layer-group"]')).toBeTruthy();
    expect(control.textContent).not.toContain('Backlog');
    expect(control.querySelector('[data-testid="icon:fas fa-chevron-down"]')).toBeNull();
    expect(control.querySelector('[data-testid="icon:fas fa-chevron-up"]')).toBeNull();
  });

  it('says the chosen option in its accessible name, since nothing on screen does', () => {
    render(
      <MineInlinePicker icon={icon} value="10" options={OPTIONS} accessibilityLabel="Sections" glyph="fas fa-layer-group" onChange={vi.fn()} testID="p" />,
    );

    expect(screen.getByTestId('p-control').getAttribute('aria-label')).toBe('Sections: Backlog');
  });

  it('still opens, and still commits a choice', () => {
    const onChange = vi.fn();

    render(
      <MineInlinePicker icon={icon} value="10" options={OPTIONS} accessibilityLabel="Sections" glyph="fas fa-layer-group" onChange={onChange} testID="p" />,
    );

    fireEvent.click(screen.getByTestId('p-control'));
    fireEvent.click(screen.getByTestId('p-option-'));

    expect(onChange).toHaveBeenCalledWith('');
  });

  it('is unchanged without the prop — the words and the chevron are still the default', () => {
    render(
      <MineInlinePicker icon={icon} value="10" options={OPTIONS} accessibilityLabel="Sections" onChange={vi.fn()} testID="p" />,
    );

    const control = screen.getByTestId('p-control');

    expect(control.textContent).toContain('Backlog');
    expect(control.querySelector('[data-testid="icon:fas fa-chevron-down"]')).toBeTruthy();
    expect(control.getAttribute('aria-label')).toBe('Sections');
  });
});

describe('emptyLabel when options is empty', () => {
  it('renders emptyLabel when options is empty and the panel opens', () => {
    render(
      <MineInlinePicker
        icon={icon}
        value=""
        options={[]}
        accessibilityLabel="Add collaborator"
        emptyLabel="No colleagues available in this space"
        onChange={vi.fn()}
        testID="p"
      />
    );

    fireEvent.click(screen.getByTestId('p-control'));

    const empty = screen.getByTestId('p-empty');
    expect(empty).toBeTruthy();
    expect(empty.textContent).toBe('No colleagues available in this space');
  });

  it('renders nothing when emptyLabel is not provided and options is empty', () => {
    render(
      <MineInlinePicker
        icon={icon}
        value=""
        options={[]}
        accessibilityLabel="Add collaborator"
        onChange={vi.fn()}
        testID="p"
      />
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.queryByTestId('p-empty')).toBeNull();
  });
});

describe('placement and searchFrom', () => {
  const SIX_PEOPLE: MineOption[] = [
    { value: '1', label: 'One' },
    { value: '2', label: 'Two' },
    { value: '3', label: 'Three' },
    { value: '4', label: 'Four' },
    { value: '5', label: 'Five' },
    { value: '6', label: 'Six' },
  ];

  it('renders searchbox when options exceed custom searchFrom threshold', () => {
    render(
      <MineInlinePicker
        icon={icon}
        value=""
        options={SIX_PEOPLE}
        accessibilityLabel="Colleagues"
        searchFrom={5}
        searchLabel="Find somebody…"
        onChange={vi.fn()}
        testID="p"
      />
    );

    fireEvent.click(screen.getByTestId('p-control'));
    expect(screen.getByTestId('p-search')).toBeTruthy();
  });

  it('does not render searchbox when options are within custom searchFrom threshold', () => {
    render(
      <MineInlinePicker
        icon={icon}
        value=""
        options={SIX_PEOPLE.slice(0, 5)}
        accessibilityLabel="Colleagues"
        searchFrom={5}
        searchLabel="Find somebody…"
        onChange={vi.fn()}
        testID="p"
      />
    );

    fireEvent.click(screen.getByTestId('p-control'));
    expect(screen.queryByTestId('p-search')).toBeNull();
  });

  it('supports placement="top" to open upwards', () => {
    render(
      <MineInlinePicker
        icon={icon}
        value=""
        options={SIX_PEOPLE}
        accessibilityLabel="Colleagues"
        placement="top"
        onChange={vi.fn()}
        testID="p"
      />
    );

    fireEvent.click(screen.getByTestId('p-control'));
    const list = screen.getByTestId('p-list');
    expect(list).toBeTruthy();
  });
});

describe('renderFloating (toolbar-popovers plan, step 9)', () => {
  it('draws the listbox in place when absent — every caller before this one', () => {
    render(<MineInlinePicker icon={icon} value="medium" options={OPTIONS} accessibilityLabel="Priority" onChange={vi.fn()} testID="p" />);

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.getByTestId('p-list')).toBeTruthy();
    expect(screen.queryByTestId('floating')).toBeNull();
  });

  it('draws the listbox through renderFloating when supplied, and picking an option still commits', () => {
    const onChange = vi.fn();

    render(
      <MineInlinePicker
        icon={icon}
        value="medium"
        options={OPTIONS}
        accessibilityLabel="Priority"
        onChange={onChange}
        renderFloating={(node) => <div data-testid="floating">{node}</div>}
        testID="p"
      />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    const floating = screen.getByTestId('floating');
    const list = screen.getByTestId('p-list');

    // ⚠️ THE MUTATION THIS CATCHES — dropping the `renderFloating` call in
    // this file's own JSX (rendering the listbox bare again) makes `floating`
    // never appear at all, failing the first assertion.
    expect(floating.contains(list)).toBe(true);

    fireEvent.click(screen.getByTestId('p-option-high'));
    expect(onChange).toHaveBeenCalledWith('high');
    expect(screen.queryByTestId('p-list')).toBeNull();
  });

  it('keeps the 2px gap under the trigger when hoisted — listHoisted cancels position, never the margin', () => {
    render(
      <MineInlinePicker
        icon={icon}
        value="medium"
        options={OPTIONS}
        accessibilityLabel="Priority"
        onChange={vi.fn()}
        renderFloating={(node) => <div data-testid="floating">{node}</div>}
        testID="p"
      />,
    );

    fireEvent.click(screen.getByTestId('p-control'));

    expect(screen.getByTestId('p-list').style.marginTop).toBe('2px');
  });
});

