/**
 * `SectionsPane` — the DOM half of "a viewer is offered nothing to press",
 * the coloured static dot for a viewer, genuinely `disabled` order arrows at
 * either end (N10), the done chip vs. the done toggle, an emptied name
 * reverting with no request, the name field's cap, the add form, its
 * `resetKey` remount (a fix batch's own defect 3) and the "done section"
 * switch's accent colouring (defect 4).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { CoarsePointerProvider } from '../../../components/app/spaceSettings/pointer';
import { SectionsPane, type SectionsPaneProps } from '../../../components/app/spaceSettings/SectionsPane';
import type { PaletteSwatch, SectionRow } from '../../../components/app/spaceSettings/types';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `Toggle.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const PALETTE: PaletteSwatch[] = [{ hex: '#667eea', label: 'Indigo' }];

const TEXT = {
  heading: 'Sections',
  hint: 'Group the board into named columns.',
  moveUp: 'Move up',
  moveDown: 'Move down',
  colour: 'Colour',
  nameLabel: 'Section name',
  doneChip: 'Done',
  toggleDone: 'Toggle done',
  deleteHint: 'Tasks move to Unsectioned',
  delete: 'Delete',
  empty: 'No sections yet.',
  newPlaceholder: 'New section',
  add: 'Add',
  note: { open: 'Section description', add: 'Add a description', placeholder: 'What is this for?' },
};

const COLOUR_TEXT = { dialog: 'Colour', custom: 'Custom colour' };

const CAPS = {
  sectionName: 120,
  labelName: 60,
  fieldName: 60,
  choiceLabel: 60,
  publishTitle: 160,
  description: 1000,
};

function row(overrides: Partial<SectionRow> = {}): SectionRow {
  return {
    id: 1,
    name: 'To do',
    colour: { hex: '#667eea', colored: true },
    isDone: false,
    description: '',
    ...overrides,
  };
}

function props(overrides: Partial<SectionsPaneProps> = {}): SectionsPaneProps {
  return {
    rows: [row({ id: 1, name: 'To do' }), row({ id: 2, name: 'Doing' }), row({ id: 3, name: 'Done', isDone: true })],
    canEdit: true,
    text: TEXT,
    colourText: COLOUR_TEXT,
    palette: PALETTE,
    defaultColour: '#667eea',
    caps: CAPS,
    openColour: null,
    editingNote: null,
    draft: { name: '', isDone: false },
    icon,
    onMove: vi.fn(),
    onRename: vi.fn(),
    onColour: vi.fn(),
    onToggleDone: vi.fn(),
    onDelete: vi.fn(),
    onNoteOpen: vi.fn(),
    onNoteSave: vi.fn(),
    onNoteCancel: vi.fn(),
    onDraft: vi.fn(),
    onAdd: vi.fn(),
    onColourOpen: vi.fn(),
    onColourClose: vi.fn(),
    testID: 'sections',
    ...overrides,
  };
}

// ⚠️ FIX BATCH — `.tasks-icon-button--danger:hover` (`app.css:4861`) sets
// only colour and background; the plain `.tasks-icon-button:hover`
// (`app.css:4855`) still matches the same button and still sets
// `border-color: var(--line)`. A prior pass read the cascade backwards and
// left the delete button's hover border transparent.
describe('the delete button’s hover borders it in --line, same as every other icon button', () => {
  it('tints it --brick-tint AND borders it --line on hover, not background alone', () => {
    render(<SectionsPane {...props()} />);

    const del = screen.getByTestId('sections-delete-1');

    // ⚠️ `borderTopColor`, NOT THE `borderColor` SHORTHAND — react-native-web
    // expands a uniform `borderColor` into the four per-side longhands, and
    // this suite's own `.tasks-settings-list` test (above) reads the same
    // one back for the same reason.
    expect(del.style.borderTopColor).not.toBe(rgb(light.line));

    fireEvent.pointerEnter(del);

    expect(del.style.backgroundColor).toBe(rgb(light['brick-tint']));
    expect(del.style.borderTopColor).toBe(rgb(light.line));

    fireEvent.pointerLeave(del);

    expect(del.style.borderTopColor).not.toBe(rgb(light.line));
  });
});

describe('a viewer (canEdit: false)', () => {
  it('renders no Pressable and no editable Field', () => {
    render(<SectionsPane {...props({ canEdit: false })} />);

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });

  it('draws the static coloured dot for a coloured section, and none for an uncoloured one', () => {
    render(
      <SectionsPane
        {...props({
          canEdit: false,
          rows: [
            row({ id: 1, colour: { hex: '#3b82f6', colored: true } }),
            row({ id: 2, colour: { hex: '#3b82f6', colored: false } }),
          ],
        })}
      />
    );

    expect(screen.getByTestId('sections-static-colour-1')).toBeTruthy();
    expect(screen.queryByTestId('sections-static-colour-2')).toBeNull();
  });

  it('shows the done chip, not a toggle, for a viewer', () => {
    render(<SectionsPane {...props({ canEdit: false })} />);

    expect(screen.getAllByText('Done').length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('Toggle done')).toBeNull();
  });
});

describe('order arrows (N10)', () => {
  it('the first row’s up arrow is genuinely disabled', () => {
    render(<SectionsPane {...props()} />);

    const up = screen.getByTestId('sections-up-1');

    expect(up.hasAttribute('disabled')).toBe(true);
  });

  it('the last row’s down arrow is genuinely disabled', () => {
    render(<SectionsPane {...props()} />);

    const down = screen.getByTestId('sections-down-3');

    expect(down.hasAttribute('disabled')).toBe(true);
  });

  it('a middle row’s arrows are both enabled and call onMove', () => {
    const onMove = vi.fn();

    render(<SectionsPane {...props({ onMove })} />);

    fireEvent.click(screen.getByTestId('sections-up-2'));
    fireEvent.click(screen.getByTestId('sections-down-2'));

    expect(onMove).toHaveBeenCalledWith(2, -1);
    expect(onMove).toHaveBeenCalledWith(2, 1);
  });

  it('a disabled arrow does not call onMove when clicked', () => {
    const onMove = vi.fn();

    render(<SectionsPane {...props({ onMove })} />);
    fireEvent.click(screen.getByTestId('sections-up-1'));

    expect(onMove).not.toHaveBeenCalled();
  });
});

describe('the done control, for an editor', () => {
  it('an editor gets the is-on toggle, not the chip', () => {
    render(<SectionsPane {...props({ canEdit: true })} />);

    expect(screen.getAllByLabelText('Toggle done').length).toBeGreaterThan(0);
  });

  it('pressing it calls onToggleDone', () => {
    const onToggleDone = vi.fn();

    render(<SectionsPane {...props({ onToggleDone })} />);
    fireEvent.click(screen.getByTestId('sections-done-1'));

    expect(onToggleDone).toHaveBeenCalledWith(1);
  });
});

describe('renaming', () => {
  it('a blur with an empty name calls onRename never', () => {
    const onRename = vi.fn();

    render(<SectionsPane {...props({ onRename })} />);

    const field = screen.getByTestId('sections-name-1') as HTMLInputElement;

    fireEvent.change(field, { target: { value: '   ' } });
    fireEvent.blur(field);

    expect(onRename).not.toHaveBeenCalled();
  });

  it('reverts the field to the row’s own name on an emptied blur', () => {
    render(<SectionsPane {...props()} />);

    const field = screen.getByTestId('sections-name-1') as HTMLInputElement;

    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);

    expect((screen.getByTestId('sections-name-1') as HTMLInputElement).value).toBe('To do');
  });

  it('a changed name calls onRename with the trimmed value', () => {
    const onRename = vi.fn();

    render(<SectionsPane {...props({ onRename })} />);

    const field = screen.getByTestId('sections-name-1') as HTMLInputElement;

    fireEvent.change(field, { target: { value: '  Backlog  ' } });
    fireEvent.blur(field);

    expect(onRename).toHaveBeenCalledWith(1, 'Backlog');
  });

  it('the name input carries maxLength 120', () => {
    render(<SectionsPane {...props()} />);

    const field = screen.getByTestId('sections-name-1') as HTMLInputElement;

    expect(field.maxLength).toBe(120);
  });
});

describe('the add form', () => {
  it('typing into the draft name calls onDraft', () => {
    const onDraft = vi.fn();

    render(<SectionsPane {...props({ onDraft })} />);
    fireEvent.change(screen.getByTestId('sections-draft-name'), { target: { value: 'Backlog' } });

    expect(onDraft).toHaveBeenCalledWith({ name: 'Backlog' });
  });

  it('pressing Add calls onAdd', () => {
    const onAdd = vi.fn();

    render(<SectionsPane {...props({ onAdd })} />);
    fireEvent.click(screen.getByTestId('sections-add'));

    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('is absent for a viewer', () => {
    render(<SectionsPane {...props({ canEdit: false })} />);

    expect(screen.queryByTestId('sections-draft-name')).toBeNull();
  });

  it('remounts the draft name field empty when resetKey changes, even though the field is uncontrolled (defect 3)', () => {
    const { rerender } = render(<SectionsPane {...props({ resetKey: 1 })} />);

    const field = screen.getByTestId('sections-draft-name') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Backlog' } });
    expect(field.value).toBe('Backlog');

    rerender(<SectionsPane {...props({ resetKey: 2 })} />);

    expect((screen.getByTestId('sections-draft-name') as HTMLInputElement).value).toBe('');
  });

  it('does not remount the draft name field when resetKey is left unset across a rerender', () => {
    const { rerender } = render(<SectionsPane {...props()} />);

    const field = screen.getByTestId('sections-draft-name') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Backlog' } });
    rerender(<SectionsPane {...props()} />);

    expect((screen.getByTestId('sections-draft-name') as HTMLInputElement).value).toBe('Backlog');
  });
});

describe('the empty state', () => {
  it('shows the empty hint when there are no sections', () => {
    render(<SectionsPane {...props({ rows: [] })} />);

    expect(screen.getByText('No sections yet.')).toBeTruthy();
  });
});

describe('the pane heading (defect 1)', () => {
  it('carries display: none — app.css:18202 hides it once is-tabbed is set, and this page has no no-script state (checklist item 21)', () => {
    render(<SectionsPane {...props()} />);

    // `{ hidden: true }` — testing-library's role queries exclude
    // `display: none` elements from the accessibility tree by default, which
    // is exactly what this test is confirming is true; without it, the
    // query that proves the fix finds nothing at all.
    expect(screen.getByRole('heading', { level: 2, hidden: true }).style.display).toBe('none');
  });
});

describe('the "done section" switch in the add form (defect 4)', () => {
  it('is coloured with the product accent, not react-native-web’s own default blue', () => {
    render(<SectionsPane {...props({ draft: { name: '', isDone: true } })} />);

    const wrapper = screen.getByTestId('sections-draft-done') as HTMLElement;
    const track = wrapper.children[0] as HTMLElement;
    const thumb = wrapper.children[1] as HTMLElement;

    expect(track.style.backgroundColor).toBe(rgb(light.accent));
    expect(thumb.style.backgroundColor).toBe(rgb(light.surface));
  });

  it('falls back to the off-track colour when unchecked, still not RNW’s default', () => {
    render(<SectionsPane {...props({ draft: { name: '', isDone: false } })} />);

    const wrapper = screen.getByTestId('sections-draft-done') as HTMLElement;
    const track = wrapper.children[0] as HTMLElement;

    expect(track.style.backgroundColor).toBe(rgb(light['line-strong']));
  });
});

describe('the list is a card (BLOCKING 3)', () => {
  it('reproduces .tasks-settings-list numerically — border, radius, surface', () => {
    const { container } = render(<SectionsPane {...props()} />);
    const list = container.querySelector('[data-section-id="1"]')?.parentElement as HTMLElement;

    // react-native-web writes the four longhands, never the shorthand.
    expect(list.style.borderTopWidth).toBe('1px');
    expect(list.style.borderTopColor).toBe(rgb(light.line));
    expect(list.style.borderTopLeftRadius).toBe('12px');
    expect(list.style.backgroundColor).toBe(rgb(light.surface));
  });

  it('rules every row but the last, and pads it .55rem/.8rem', () => {
    const { container } = render(<SectionsPane {...props()} />);
    const rows = [...container.querySelectorAll('[data-section-id]')] as HTMLElement[];

    expect(rows).toHaveLength(3);
    expect(rows[0].style.paddingTop).toBe('8.8px');
    expect(rows[0].style.paddingLeft).toBe('12.8px');
    expect(rows[0].style.borderBottomWidth).toBe('1px');
    expect(rows[1].style.borderBottomWidth).toBe('1px');
    // `.tasks-settings-row:last-child { border-bottom: 0 }`.
    expect(rows[2].style.borderBottomWidth).toBe('0px');
  });

  it('rounds the first and last rows, which is all the list’s overflow:hidden was doing', () => {
    const { container } = render(<SectionsPane {...props()} />);
    const rows = [...container.querySelectorAll('[data-section-id]')] as HTMLElement[];

    expect(rows[0].style.borderTopLeftRadius).toBe('12px');
    expect(rows[2].style.borderBottomLeftRadius).toBe('12px');
  });
});

describe('the colour popover’s stacking', () => {
  it('raises the row holding the open palette above the rows after it', () => {
    const { container } = render(<SectionsPane {...props({ openColour: 'section-1' })} />);
    const rows = [...container.querySelectorAll('[data-section-id]')] as HTMLElement[];

    // ⚠️ WITHOUT THIS THE PALETTE IS UNCLICKABLE, not merely half-drawn:
    // react-native-web gives every `View` `position: relative; z-index: 0`, so
    // the next row is a later stacking context and wins the hit test.
    expect(rows[0].style.zIndex).toBe('30');
    // The others carry no inline z-index at all, so react-native-web's own
    // `z-index: 0` base class stands — which is the value being beaten.
    expect(rows[1].style.zIndex).toBe('');
  });

  it('raises the list above the add form, so the last row’s palette is reachable too', () => {
    const { container } = render(<SectionsPane {...props({ openColour: 'section-3' })} />);
    const list = container.querySelector('[data-section-id="1"]')?.parentElement as HTMLElement;

    expect(list.style.zIndex).toBe('30');
  });

  it('leaves everything at 0 while no palette is open', () => {
    const { container } = render(<SectionsPane {...props()} />);
    const list = container.querySelector('[data-section-id="1"]')?.parentElement as HTMLElement;

    expect(list.style.zIndex).toBe('0');
  });
});

describe('reordering (Amendment 3’s focus rule)', () => {
  it('keeps focus on the arrow that was pressed when it is still worth pressing', () => {
    const rows = [row({ id: 1, name: 'A' }), row({ id: 2, name: 'B' }), row({ id: 3, name: 'C' })];
    const { rerender } = render(<SectionsPane {...props({ rows })} />);

    fireEvent.click(screen.getByTestId('sections-up-3'));

    // C moves to the middle: its ▲ is still live.
    rerender(<SectionsPane {...props({ rows: [rows[0], rows[2], rows[1]] })} />);

    expect(document.activeElement).toBe(screen.getByTestId('sections-up-3'));
  });

  it('hands focus to the opposite arrow when the pressed one disables itself', () => {
    const rows = [row({ id: 1, name: 'A' }), row({ id: 2, name: 'B' }), row({ id: 3, name: 'C' })];
    const { rerender } = render(<SectionsPane {...props({ rows })} />);

    fireEvent.click(screen.getByTestId('sections-down-2'));

    // B is last now, so its ▼ is disabled — the browser blurs a disabled
    // control, and `space-settings.js:322-336` moves focus to the ▲ beside it.
    rerender(<SectionsPane {...props({ rows: [rows[0], rows[2], rows[1]] })} />);

    expect(document.activeElement).toBe(screen.getByTestId('sections-up-2'));
  });
});

describe('the "done section" label', () => {
  it('is pressable, exactly as Blade’s <label> makes the words a second way in', () => {
    const onDraft = vi.fn();

    render(<SectionsPane {...props({ draft: { name: '', isDone: false }, onDraft })} />);
    fireEvent.click(screen.getByTestId('sections-draft-done-label'));

    expect(onDraft).toHaveBeenCalledWith({ isDone: true });
  });
});

describe('the fine-pointer density (N1)', () => {
  it('draws .tasks-icon-button at its own 26px with no coarse-pointer provider', () => {
    render(<SectionsPane {...props()} />);

    const done = screen.getByTestId('sections-done-1');

    expect(done.style.minWidth).toBe('26px');
    expect(done.style.minHeight).toBe('26px');
  });

  it('draws the order arrows as .tasks-order-buttons’ 22x15 half-height pair', () => {
    render(<SectionsPane {...props()} />);

    const up = screen.getByTestId('sections-up-2');

    expect(up.style.width).toBe('22px');
    expect(up.style.height).toBe('15px');
    expect(up.style.minHeight).toBe('');
  });

  it('gives the name field no invented height — no coarse rule names it', () => {
    render(<SectionsPane {...props()} />);

    expect((screen.getByTestId('sections-name-1') as HTMLElement).style.minHeight).toBe('');
  });

  it('grows every one of them to 40 inside a CoarsePointerProvider', () => {
    render(
      <CoarsePointerProvider coarse>
        <SectionsPane {...props()} />
      </CoarsePointerProvider>
    );

    expect(screen.getByTestId('sections-done-1').style.minHeight).toBe('40px');
    expect(screen.getByTestId('sections-up-2').style.minHeight).toBe('40px');
    expect(screen.getByTestId('sections-draft-name').style.minHeight).toBe('40px');
  });
});
