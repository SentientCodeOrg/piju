/**
 * `MineSectionHead` — one heading over a run of rows, in both its shapes: a
 * real/derived/unsectioned bucket (`foldable: true`) and the "Assigned to
 * me" heading (`foldable: false`, `list.blade.php:1088-1090`'s own narrower
 * markup).
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { MineSectionHead, type MineSectionHeadProps, type MineSectionHeadShape } from '../../../components/app/mine/MineSectionHead';

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `Toggle.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function section(overrides: Partial<MineSectionHeadShape> = {}): MineSectionHeadShape {
  return {
    name: 'In progress',
    foldable: true,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineSectionHeadProps> = {}): MineSectionHeadProps {
  return {
    section: section(),
    count: 3,
    revealCount: true,
    descriptionLabel: 'section_description',
    doneSectionTooltip: 'done_section',
    icon,
    testID: 'group-head',
    ...overrides,
  };
}

function draw(overrides: Partial<MineSectionHeadProps> = {}) {
  return render(<MineSectionHead {...defaultProps(overrides)} />);
}

describe('a foldable heading (a real section, the unsectioned bucket, or a derived bucket)', () => {
  it('draws the grip gutter and the chevron', () => {
    draw({ section: section({ foldable: true }) });

    expect(screen.getByTestId('group-head-grip-gap')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-chevron-down')).toBeTruthy();
  });

  it('draws a bare count when there is no WIP limit', () => {
    draw({ section: section({ wipLimit: undefined }), count: 5 });

    expect(screen.getByTestId('group-head-count').textContent).toBe('5');
  });

  it('draws N/limit once a WIP limit is set — wip-count.blade.phps own badge shape', () => {
    draw({ section: section({ wipLimit: 8 }), count: 5 });

    expect(screen.getByTestId('group-head-count').textContent).toBe('5/8');
  });

  it('paints the badge gold when the count is over the limit, never brick', () => {
    // ⚠️ `app.css:20988-21008` states the rule in its own words, and this file
    // drew brick until 2026-09-09: "Brick is what this product paints an
    // overdue task and a destructive act — a verdict. Being over a limit is
    // neither… A column head that went red would teach the reader to avoid the
    // column rather than to finish what is in it."
    draw({ section: section({ wipLimit: 5 }), count: 12 });

    const style = getComputedStyle(screen.getByTestId('group-head-count'));

    expect(style.color).toBe(rgb(light.gold));
    expect(style.color).not.toBe(rgb(light.brick));
  });

  it('leaves the badge muted while the count is within its limit', () => {
    draw({ section: section({ wipLimit: 5 }), count: 5 });

    // Equal is within — `wip-count.blade.php:28`'s own `$wipCount > $wipLimit`.
    expect(getComputedStyle(screen.getByTestId('group-head-count')).color).toBe(rgb(light.muted));
  });

  it('draws the limit quieter than the count, as its own node', () => {
    // ⚠️ `.tasks-wip-limit` (`app.css:20999-21002`): "A '/5' as loud as the
    // number in front of it would read as a fraction rather than as a target."
    // The badge was one flat string until 2026-09-09, so it read as one.
    draw({ section: section({ wipLimit: 8 }), count: 5 });

    const badge = screen.getByTestId('group-head-count');
    const limit = [...badge.children].find((node) => node.textContent === '/8');

    expect(limit).toBeTruthy();
    expect(Number(getComputedStyle(limit as Element).opacity)).toBeLessThan(1);
    // And still no space between the two halves — `wip-count.blade.php:44-46`.
    expect(badge.textContent).toBe('5/8');
  });

  it('draws the colour dot only when the section carries one', () => {
    const { unmount } = draw({ section: section({ color: null }) });

    expect(screen.queryByTestId('group-head-dot')).toBeNull();
    unmount();

    draw({ section: section({ color: '#4477aa' }) });
    expect(screen.getByTestId('group-head-dot')).toBeTruthy();
  });

  it('draws the done flag only when the section is the done column', () => {
    const { unmount } = draw({ section: section({ isDone: false }) });

    expect(screen.queryByTestId('icon:fas fa-circle-check')).toBeNull();
    unmount();

    draw({ section: section({ isDone: true }) });
    expect(screen.getByTestId('icon:fas fa-circle-check')).toBeTruthy();
  });

  it('gives the done flag list.blade.php:909s own tooltip — finding 16', () => {
    draw({ section: section({ isDone: true }), doneSectionTooltip: 'Completes tasks dropped here' });

    const flag = screen.getByTestId('icon:fas fa-circle-check').parentElement as HTMLElement;

    expect(flag.getAttribute('aria-label')).toBe('Completes tasks dropped here');
    expect(flag.getAttribute('title')).toBe('Completes tasks dropped here');
  });

  it('draws the description glyph only where a description is set, as a fact rather than a button', () => {
    const { unmount } = draw({ section: section({ description: null }) });

    expect(screen.queryByTestId('group-head-description')).toBeNull();
    unmount();

    draw({ section: section({ description: 'Anything blocking a launch' }) });
    const glyph = screen.getByTestId('group-head-description');

    expect(glyph.getAttribute('aria-label')).toBe('section_description: Anything blocking a launch');
  });
});

describe('count: null — a paged responses own rule', () => {
  it('draws no count badge at all when count is null, on a foldable heading', () => {
    draw({ section: section({ wipLimit: undefined }), count: null });

    expect(screen.queryByTestId('group-head-count')).toBeNull();
    // The rest of the heading still draws — only the count is withheld.
    expect(screen.getByText('In progress')).toBeTruthy();
  });

  it('draws no count badge at all when count is null, even with a WIP limit set — never "null/8" or "0/8"', () => {
    draw({ section: section({ wipLimit: 8 }), count: null });

    expect(screen.queryByTestId('group-head-count')).toBeNull();
  });

  it('never reads count as over its WIP limit when count is null', () => {
    draw({ section: section({ wipLimit: 1 }), count: null });

    // No count text at all to have been coloured brick for being over limit.
    expect(screen.queryByTestId('group-head-count')).toBeNull();
  });
});

describe('the "Assigned to me" heading (foldable: false)', () => {
  it('draws neither the grip gutter nor the chevron — list.blade.php:1088-1090 draws neither', () => {
    draw({ section: section({ name: 'Assigned to me', foldable: false }), count: 4 });

    expect(screen.queryByTestId('group-head-grip-gap')).toBeNull();
    expect(screen.queryByTestId('icon:fas fa-chevron-down')).toBeNull();
    expect(screen.getByText('Assigned to me')).toBeTruthy();
    expect(screen.getByTestId('group-head-count').textContent).toBe('4');
  });
});

describe('the name — finding 15: app.css:7141-7154s .tasks-section-name, uppercase and grey, not title case and near-black', () => {
  it('draws uppercase, letter-spaced and muted — never tokens.ink at body weight', () => {
    draw({ section: section({ name: 'Overdue' }) });

    const name = screen.getByText('Overdue');
    const style = getComputedStyle(name);

    expect(style.textTransform).toBe('uppercase');
    expect(style.fontWeight).toBe('800');
    expect(style.color).toBe(rgb(light.muted));
    expect(style.color).not.toBe(rgb(light.ink));
  });
});

describe("the count badge's opacity prop — finding 15, isolated from MineListViews own hover wiring (see MineListView.test.tsx for that)", () => {
  it('is opaque when revealCount is true', () => {
    draw({ revealCount: true });

    expect(getComputedStyle(screen.getByTestId('group-head-count')).opacity).toBe('1');
  });

  it('is hidden — opacity, never absent from the DOM — when revealCount is false, so the strip does not shift width when it appears', () => {
    draw({ revealCount: false });

    const count = screen.getByTestId('group-head-count');

    expect(getComputedStyle(count).opacity).toBe('0');
    expect(count.textContent).toBe('3');
  });
});

// ============================================================ stage 2 ====

const MENU_LABELS = {
  menu: 'Section actions',
  rename: 'Rename section',
  addSection: 'Add section',
  addBefore: 'Before this one',
  addAfter: 'After this one',
  duplicateSection: 'Duplicate section',
  duplicateHere: 'In this space',
  duplicateToSpace: 'In another space…',
  duplicateToNew: 'In a new space…',
  wip: 'Cards at once',
  subtasks: 'Expand or collapse sub-tasks',
  sections: 'Expand or collapse sections',
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  hideEmptySections: 'Hide all empty sections',
  showEmptySections: 'Show all empty sections',
  deleteSection: 'Delete section',
  back: 'Back',
};

describe('fold — list-sections.js:322-335s own "everything above is ungated"', () => {
  it('draws the open chevron by default and the closed one when collapsed', () => {
    const { unmount } = draw({ collapsed: false });

    expect(screen.getByTestId('icon:fas fa-chevron-down')).toBeTruthy();
    unmount();

    draw({ collapsed: true });
    expect(screen.getByTestId('icon:fas fa-chevron-right')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-chevron-down')).toBeNull();
  });

  it('aria-expanded is the negation of collapsed', () => {
    const { unmount } = draw({ collapsed: false });

    expect(screen.getByTestId('group-head-toggle').getAttribute('aria-expanded')).toBe('true');
    unmount();

    draw({ collapsed: true });
    expect(screen.getByTestId('group-head-toggle').getAttribute('aria-expanded')).toBe('false');
  });

  it('carries collapseToggleLabel as both the accessible name and the tooltip', () => {
    draw({ collapseToggleLabel: 'Collapse or expand this section' });

    const toggle = screen.getByTestId('group-head-toggle');

    expect(toggle.getAttribute('aria-label')).toBe('Collapse or expand this section');
    expect(toggle.getAttribute('title')).toBe('Collapse or expand this section');
  });

  it('pressing the toggle calls onToggleCollapse even when canArrange is false — folding is not a permission', () => {
    const onToggleCollapse = vi.fn();

    draw({ canArrange: false, onToggleCollapse });

    fireEvent.click(screen.getByTestId('group-head-toggle'));

    expect(onToggleCollapse).toHaveBeenCalledTimes(1);
  });

  it('does not throw when onToggleCollapse is not yet wired — MineListView.tsx has not been updated for this batch', () => {
    draw({ onToggleCollapse: undefined });

    expect(() => fireEvent.click(screen.getByTestId('group-head-toggle'))).not.toThrow();
  });
});

describe('the rename field — canArrange && section.isReal only', () => {
  function renameProps(overrides: Partial<MineSectionHeadProps> = {}): Partial<MineSectionHeadProps> {
    return {
      canArrange: true,
      section: section({ isReal: true, name: 'To do' }),
      renameFieldLabel: 'Section name',
      ...overrides,
    };
  }

  it('draws an editable field when canArrange and section.isReal are both true', () => {
    draw(renameProps());

    const field = screen.getByTestId('group-head-name-field') as HTMLInputElement;

    expect(field).toBeTruthy();
    expect(field.value).toBe('To do');
    expect(field.getAttribute('aria-label')).toBe('Section name');
  });

  it('draws the static label instead when canArrange is false', () => {
    draw(renameProps({ canArrange: false }));

    expect(screen.queryByTestId('group-head-name-field')).toBeNull();
    expect(screen.getByText('To do')).toBeTruthy();
  });

  it('draws the static label instead when the bucket is not a real section', () => {
    draw({ canArrange: true, section: section({ isReal: false, name: 'To do' }) });

    expect(screen.queryByTestId('group-head-name-field')).toBeNull();
    expect(screen.getByText('To do')).toBeTruthy();
  });

  it('draws the static label when isReal is simply absent (the unsectioned bucket, a derived bucket)', () => {
    draw({ canArrange: true, section: section({ name: 'No section' }) });

    expect(screen.queryByTestId('group-head-name-field')).toBeNull();
    expect(screen.getByText('No section')).toBeTruthy();
  });

  it('commits the TRIMMED name on blur', () => {
    const onRenameCommit = vi.fn().mockResolvedValue({ ok: true });

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('group-head-name-field');

    fireEvent.change(field, { target: { value: '  Doing now  ' } });
    fireEvent.blur(field);

    expect(onRenameCommit).toHaveBeenCalledTimes(1);
    expect(onRenameCommit).toHaveBeenCalledWith('Doing now');
  });

  it('also commits on Enter, through onSubmitEditing (react-native-web reads it off keydown, never a form submit)', () => {
    const onRenameCommit = vi.fn().mockResolvedValue({ ok: true });

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('group-head-name-field');

    fireEvent.change(field, { target: { value: 'Doing now' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onRenameCommit).toHaveBeenCalledWith('Doing now');
  });

  it('an empty (or whitespace-only) name reverts without sending any request', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('group-head-name-field');

    fireEvent.change(field, { target: { value: '   ' } });
    fireEvent.blur(field);

    expect(onRenameCommit).not.toHaveBeenCalled();
    expect((screen.getByTestId('group-head-name-field') as HTMLInputElement).value).toBe('To do');
  });

  it('blurring with no change sends no request at all', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    fireEvent.blur(screen.getByTestId('group-head-name-field'));

    expect(onRenameCommit).not.toHaveBeenCalled();
  });

  it('reverts to the original name when the write is refused — forced back via a remount, MineListRow.tsxs own MineEditableText technique', async () => {
    const onRenameCommit = vi.fn().mockResolvedValue({ ok: false });

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('group-head-name-field');

    fireEvent.change(field, { target: { value: 'Renamed' } });
    fireEvent.blur(field);

    await waitFor(() => {
      const restored = screen.getByTestId('group-head-name-field') as HTMLInputElement;

      expect(restored.value).toBe('To do');
    });
  });

  it('caps the field at 120 characters — list.blade.php:903s own maxlength', () => {
    draw(renameProps());

    expect((screen.getByTestId('group-head-name-field') as HTMLInputElement).maxLength).toBe(120);
  });
});

describe('the ⋯ menu trigger — gated on section.isReal, independently of canArrange', () => {
  function menuProps(overrides: Partial<MineSectionHeadProps> = {}): Partial<MineSectionHeadProps> {
    return {
      canArrange: true,
      section: section({ isReal: true }),
      menuButtonLabel: 'Section actions',
      menuLabels: MENU_LABELS,
      wipChoices: [{ value: null, label: 'No limit' }],
      ...overrides,
    };
  }

  it('is drawn only when section.isReal is true', () => {
    const { unmount } = draw({ section: section({ isReal: true }) });

    expect(screen.getByTestId('group-head-menu-button')).toBeTruthy();
    unmount();

    draw({ section: section({ isReal: false }) });
    expect(screen.queryByTestId('group-head-menu-button')).toBeNull();
  });

  it('is drawn even when canArrange is false, as long as section.isReal is true — hide/show empty must stay reachable', () => {
    draw(menuProps({ canArrange: false }));

    expect(screen.getByTestId('group-head-menu-button')).toBeTruthy();
  });

  it('opens the panel on press and reports it through onMenuOpenChange', () => {
    const onMenuOpenChange = vi.fn();

    draw(menuProps({ onMenuOpenChange }));

    fireEvent.click(screen.getByTestId('group-head-menu-button'));

    expect(screen.getByTestId('group-head-menu')).toBeTruthy();
    expect(onMenuOpenChange).toHaveBeenCalledWith(true);
  });

  it('a second press on the same button closes it again', () => {
    const onMenuOpenChange = vi.fn();

    draw(menuProps({ onMenuOpenChange }));

    const button = screen.getByTestId('group-head-menu-button');

    fireEvent.click(button);
    fireEvent.click(button);

    expect(screen.queryByTestId('group-head-menu')).toBeNull();
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('Escape inside the panel closes it and returns focus to the trigger button', () => {
    draw(menuProps());

    fireEvent.click(screen.getByTestId('group-head-menu-button'));

    const firstItem = screen.getAllByRole('menuitem')[0];

    fireEvent.keyDown(firstItem, { key: 'Escape' });

    expect(screen.queryByTestId('group-head-menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('group-head-menu-button'));
  });

  it('"Rename" from the menu focuses the rename field', () => {
    draw({
      ...menuProps(),
      section: section({ isReal: true, name: 'To do' }),
    });

    fireEvent.click(screen.getByTestId('group-head-menu-button'));
    fireEvent.click(screen.getByRole('menuitem', { name: MENU_LABELS.rename }));

    expect(document.activeElement).toBe(screen.getByTestId('group-head-name-field'));
  });

  it('the panel reflects hideEmpty — Show, not Hide, once the list is already hiding empty sections', () => {
    draw(menuProps({ hideEmpty: true }));

    fireEvent.click(screen.getByTestId('group-head-menu-button'));

    expect(screen.getByRole('menuitem', { name: MENU_LABELS.showEmptySections })).toBeTruthy();
  });

  it('does not throw when the menu callbacks are not yet wired', () => {
    draw({ section: section({ isReal: true }) });

    fireEvent.click(screen.getByTestId('group-head-menu-button'));

    // canArrange defaults to false and menuLabels is unset, so the only row
    // drawn is hide/show empty, unlabelled — found by its own testID rather
    // than by an accessible name this test deliberately left blank.
    expect(() => fireEvent.click(screen.getByTestId('group-head-menu-item-hide-empty'))).not.toThrow();
  });
});

describe('the tools cluster reveal — reuses revealCount, plus this controls own focus or the menu being open', () => {
  it('is opaque when revealCount is true', () => {
    draw({ section: section({ isReal: true }), revealCount: true });

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).opacity).toBe('1');
  });

  it('is hidden when revealCount is false and nothing else is keeping it open', () => {
    draw({ section: section({ isReal: true }), revealCount: false });

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).opacity).toBe('0');
  });

  it('reveals when the ⋯ button itself takes focus, even with revealCount false — a keyboard user tabbing onto it must see it', () => {
    draw({ section: section({ isReal: true }), revealCount: false });

    fireEvent.focus(screen.getByTestId('group-head-menu-button'));

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).opacity).toBe('1');
  });

  it('hides again once that focus leaves, if nothing else is keeping it open', () => {
    draw({ section: section({ isReal: true }), revealCount: false });

    const button = screen.getByTestId('group-head-menu-button');

    fireEvent.focus(button);
    fireEvent.blur(button);

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).opacity).toBe('0');
  });

  it('reveals while the menu is open, even with revealCount false', () => {
    draw({ section: section({ isReal: true }), revealCount: false, menuLabels: MENU_LABELS, wipChoices: [] });

    fireEvent.click(screen.getByTestId('group-head-menu-button'));

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).opacity).toBe('1');
  });
});

/**
 * The grip — a FINGER's only way into a section reorder
 * (`list-sections.js:2284-2294`). The strip's own drag is Tier B's and is
 * tested in `web/app/mine/__tests__/MineSectionDrag.test.tsx`.
 */
describe('the reorder grip', () => {
  it('draws the gutter, not a handle, when the heading cannot be dragged', () => {
    draw({ section: section({ isReal: true }), canDrag: false });

    expect(screen.getByTestId('group-head-grip-gap')).toBeTruthy();
    expect(screen.queryByTestId('group-head-grip')).toBeNull();
    expect(screen.queryByTestId('icon:fas fa-grip-vertical')).toBeNull();
  });

  it('replaces the gutter with the handle when it can', () => {
    draw({ section: section({ isReal: true }), canDrag: true });

    expect(screen.queryByTestId('group-head-grip-gap')).toBeNull();
    expect(screen.getByTestId('group-head-grip')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-grip-vertical')).toBeTruthy();
  });

  it('wears the attribute the drag engine is given as its handleSelector — never a class', () => {
    draw({ section: section({ isReal: true }), canDrag: true });

    const grip = screen.getByTestId('group-head-grip');

    expect(grip.hasAttribute('data-mine-section-grip')).toBe(true);
    expect(grip.className).not.toContain('tasks-section-grip');
  });

  it('is hidden from a screen reader — it is not a control anybody is offered', () => {
    draw({ section: section({ isReal: true }), canDrag: true });

    expect(screen.getByTestId('group-head-grip').getAttribute('aria-hidden')).toBe('true');
  });

  it('carries the drag hint on the glyph, where TextProps has a title and ViewProps has none', () => {
    draw({ section: section({ isReal: true }), canDrag: true, dragHint: 'Drag to reorder' });

    expect(screen.getByTestId('group-head-grip').querySelector('[title="Drag to reorder"]')).toBeTruthy();
  });

  // ⚠️ OPACITY, NEVER `display` — a finger arrives without ever having
  // hovered, so the box has to stay hit-testable while it is invisible.
  it('rests invisible on a fine pointer and appears with the section hover', () => {
    const { rerender } = render(<MineSectionHead {...defaultProps({ section: section({ isReal: true }), canDrag: true, revealCount: false })} />);

    const style = getComputedStyle(screen.getByTestId('group-head-grip'));

    expect(style.opacity).toBe('0');
    expect(style.display).not.toBe('none');

    rerender(<MineSectionHead {...defaultProps({ section: section({ isReal: true }), canDrag: true, revealCount: true })} />);

    expect(getComputedStyle(screen.getByTestId('group-head-grip')).opacity).toBe('1');
  });

  // `app.css:7124-7135` — "There is no hover on a touch screen, and there the
  // grip is the ONLY way to reorder a section. Permanently shown, at a size a
  // thumb can hit."
  it('stays shown and thumb-sized on a coarse pointer, hover or no hover', () => {
    draw({ section: section({ isReal: true }), canDrag: true, pointerIsCoarse: true, revealCount: false });

    const style = getComputedStyle(screen.getByTestId('group-head-grip'));

    expect(style.opacity).not.toBe('0');
    expect(style.minWidth).toBe('32px');
    expect(style.minHeight).toBe('32px');
  });
});

/**
 * The heading's `+` — `list.blade.php:936-943`'s `data-section-add`.
 *
 * ⚠️ ITS GATE IS NOT THE ⋯'s. Blade draws the `+` under `$canEdit &&
 * $isSectionHeading` — `$grouping->isSection()`, a fact about the WHOLE LIST —
 * and the ⋯ under `$canEdit && $isRealSection`, a fact about THIS group. The
 * unsectioned bucket gets one and not the other; a list grouped by deadline
 * gets neither. This component cannot see the list-wide fact, so the caller
 * answers it by supplying `onAddTask` or withholding it.
 */
describe('the add-a-task "+"', () => {
  it('is drawn on a REAL section, beside the ⋯ and before it', () => {
    draw({ section: section({ isReal: true }), onAddTask: vi.fn(), addTaskLabel: 'Add a task to this section' });

    const tools = screen.getByTestId('group-head-tools');
    const add = screen.getByTestId('group-head-add-button');
    const menu = screen.getByTestId('group-head-menu-button');

    expect(tools.contains(add)).toBe(true);
    // `Node.DOCUMENT_POSITION_FOLLOWING` — the ⋯ comes after the `+`.
    expect(add.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is drawn on a heading that is NOT a real section — the unsectioned bucket, which has no ⋯ at all', () => {
    draw({ section: section({ isReal: false }), onAddTask: vi.fn(), addTaskLabel: 'Add a task to this section' });

    expect(screen.getByTestId('group-head-add-button')).toBeTruthy();
    expect(screen.queryByTestId('group-head-menu-button')).toBeNull();
  });

  it('is absent when the caller supplies no onAddTask — a list grouped by deadline or assignee', () => {
    draw({ section: section({ isReal: false }) });

    expect(screen.queryByTestId('group-head-tools')).toBeNull();
    expect(screen.queryByTestId('group-head-add-button')).toBeNull();
  });

  it('a real section with no onAddTask still draws its ⋯ — the two gates are independent', () => {
    draw({ section: section({ isReal: true }) });

    expect(screen.getByTestId('group-head-menu-button')).toBeTruthy();
    expect(screen.queryByTestId('group-head-add-button')).toBeNull();
  });

  it('carries js.section_add_task as both the accessible name and the tooltip, exactly as Blade draws both', () => {
    draw({ section: section({ isReal: true }), onAddTask: vi.fn(), addTaskLabel: 'Add a task to this section' });

    const add = screen.getByTestId('group-head-add-button');

    expect(add.getAttribute('aria-label')).toBe('Add a task to this section');
    expect(add.getAttribute('title')).toBe('Add a task to this section');
  });

  it('presses through to the caller', () => {
    const onAddTask = vi.fn();

    draw({ section: section({ isReal: true }), onAddTask, addTaskLabel: 'Add' });
    fireEvent.click(screen.getByTestId('group-head-add-button'));

    expect(onAddTask).toHaveBeenCalledTimes(1);
  });

  // ⚠️ `task-create.js:2262-2288` — "A folded section's body is `display: none`,
  // so the draft row would be typed into something nobody can see — and the
  // reader pressed '+' precisely to put something there."
  it('unfolds a COLLAPSED heading first, then adds', () => {
    const onAddTask = vi.fn();
    const onToggleCollapse = vi.fn();

    draw({ section: section({ isReal: true }), onAddTask, onToggleCollapse, collapsed: true, addTaskLabel: 'Add' });
    fireEvent.click(screen.getByTestId('group-head-add-button'));

    expect(onToggleCollapse).toHaveBeenCalledTimes(1);
    expect(onAddTask).toHaveBeenCalledTimes(1);
  });

  // ⚠️ AND ONLY WHEN IT IS SHUT. That branch tests `is-collapsed` before
  // clicking the toggle; toggling unconditionally would FOLD an open section
  // and hide the draft it was about to open.
  it('leaves an OPEN heading alone', () => {
    const onAddTask = vi.fn();
    const onToggleCollapse = vi.fn();

    draw({ section: section({ isReal: true }), onAddTask, onToggleCollapse, collapsed: false, addTaskLabel: 'Add' });
    fireEvent.click(screen.getByTestId('group-head-add-button'));

    expect(onToggleCollapse).not.toHaveBeenCalled();
    expect(onAddTask).toHaveBeenCalledTimes(1);
  });

  it('reveals the tools when the "+" itself takes focus, with revealCount false — same rule the ⋯ already answers to', () => {
    draw({ section: section({ isReal: false }), onAddTask: vi.fn(), addTaskLabel: 'Add', revealCount: false });

    fireEvent.focus(screen.getByTestId('group-head-add-button'));

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).opacity).toBe('1');
  });
});

describe('a finger cannot hover — measured against Blade at 375px, 2026-09-10', () => {
  // The grip already made this exception; the tools and the count did not, so
  // on a phone the `+`, the ⋯ and the count were drawn and invisible while
  // Blade drew all three permanently at that width.
  it('draws the tools and the count opaque on a coarse pointer, with nothing hovered', () => {
    draw({
      revealCount: false,
      pointerIsCoarse: true,
      canArrange: true,
      onAddTask: vi.fn(),
      addTaskLabel: 'Add a task to this section',
    });

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).opacity).not.toBe('0');
    expect(getComputedStyle(screen.getByTestId('group-head-count')).opacity).not.toBe('0');
  });

  it('keeps them hidden at rest on a fine pointer, which is the hover rule Blade has', () => {
    draw({
      revealCount: false,
      canArrange: true,
      onAddTask: vi.fn(),
      addTaskLabel: 'Add a task to this section',
    });

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).opacity).toBe('0');
    expect(getComputedStyle(screen.getByTestId('group-head-count')).opacity).toBe('0');
  });
});

// ========================================================== stage 2b ====
// batch C — the count pill pushed right and given Blade's own face, the
// description glyph moved after the tools, the rename field sized to its
// own content, and two further findings from walking
// `list.blade.php:836-995` against this file property by property (findings
// 5 and 6 below).

describe('the count pill pushed right — the user asked for this by name', () => {
  it('carries marginLeft: auto — the whole push, app.css:7497s own rule', () => {
    draw({ count: 5 });

    expect(getComputedStyle(screen.getByTestId('group-head-count')).marginLeft).toBe('auto');
  });

  it('nothing upstream of it grows — the name stays content-sized, not stretched, with the push in place', () => {
    // A static (non-editable) name: content-sized `Text` has no width to
    // measure directly in jsdom, so this checks the property that WOULD
    // stretch it if present — `flexGrow` is never set on `styles.name`.
    draw({ section: section({ name: 'Overdue' }), count: 5 });

    const name = screen.getByText('Overdue');

    expect(getComputedStyle(name).flexGrow).not.toBe('1');
  });
});

describe("the count pill's own face — Blade's fill, border and tabular numerals, not surface-2 and borderless", () => {
  it('fills with --surface and takes a 1px --line border, matching app.css:7465-7466', () => {
    draw({ count: 5 });

    const style = getComputedStyle(screen.getByTestId('group-head-count'));

    expect(style.backgroundColor).toBe(rgb(light.surface));
    expect(style.backgroundColor).not.toBe(rgb(light['surface-2']));
    expect(style.borderWidth).toBe('1px');
    expect(style.borderStyle).toBe('solid');
    expect(style.borderColor).toBe(rgb(light.line));
  });

  it('is weight 800, matching app.css:7460, not 700', () => {
    draw({ count: 5 });

    expect(getComputedStyle(screen.getByTestId('group-head-count')).fontWeight).toBe('800');
  });

  it('carries the STRING form of fontVariant: tabular-nums — the array form fails npx tsc against @piju/uis Style type', () => {
    // `RunChip.test.tsx`'s own check for the identical property: `Style`
    // admits a string, react-native-web's preprocessor passes it through
    // unchanged, and it becomes the CSS `font-variant` shorthand.
    draw({ count: 5 });

    const badge = screen.getByTestId('group-head-count');

    expect((badge.style as unknown as Record<string, string>).fontVariant).toBe('tabular-nums');
  });
});

describe('the description glyph — after the tools, not before (list.blade.php:934-956 then :984)', () => {
  it('sits after the tools cluster in source order, which is what actually places it there — list.blade.php:961-969s own "order in app.css" comment is stale', () => {
    draw({
      section: section({ isReal: true, description: 'Anything blocking a launch' }),
      onAddTask: vi.fn(),
      addTaskLabel: 'Add',
    });

    const tools = screen.getByTestId('group-head-tools');
    const glyph = screen.getByTestId('group-head-description');

    // `Node.DOCUMENT_POSITION_FOLLOWING` — the glyph comes after the tools.
    expect(tools.compareDocumentPosition(glyph) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('still draws with no tools at all — its own gate (a description being set) is independent of onAddTask/isReal', () => {
    draw({ section: section({ isReal: false, description: 'Set once, read everywhere' }) });

    expect(screen.queryByTestId('group-head-tools')).toBeNull();
    expect(screen.getByTestId('group-head-description')).toBeTruthy();
  });
});

describe('the rename field sized to its own content — the user asked for this by name', () => {
  function renameProps(overrides: Partial<MineSectionHeadProps> = {}): Partial<MineSectionHeadProps> {
    return {
      canArrange: true,
      section: section({ isReal: true, name: 'To do' }),
      renameFieldLabel: 'Section name',
      ...overrides,
    };
  }

  it('is given sizesToContent, which reaches the DOM as field-sizing: content', () => {
    draw(renameProps());

    const field = screen.getByTestId('group-head-name-field');

    expect(field.getAttribute('style')).toContain('field-sizing');
  });

  it('keeps a 48px floor — Blades own 3rem — and a 260px cap so a long name cannot strand the tools', () => {
    draw(renameProps());

    const style = getComputedStyle(screen.getByTestId('group-head-name-field'));

    expect(style.minWidth).toBe('48px');
    expect(style.maxWidth).toBe('260px');
  });

  it('does not grow to fill the strip — flexGrow: 0, matching Blades flex: 0 1 auto', () => {
    draw(renameProps());

    expect(getComputedStyle(screen.getByTestId('group-head-name-field')).flexGrow).toBe('0');
  });
});

describe('finding 5 — the tools clusters own gap and inset, missing and short (app.css:7551-7569)', () => {
  it('gives the + and the ⋯ a 1.6px gap between them, where before this pass they sat touching', () => {
    draw({ section: section({ isReal: true }), onAddTask: vi.fn(), addTaskLabel: 'Add' });

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).gap).toBe('1.6px');
  });

  it('insets the whole cluster 5.6px off the name/done-flag before it, not 3', () => {
    draw({ section: section({ isReal: true }) });

    expect(getComputedStyle(screen.getByTestId('group-head-tools')).marginLeft).toBe('5.6px');
  });

  it('sizes each button 21.6px square, matching app.css:7568-7569, not 19', () => {
    draw({ section: section({ isReal: true }) });

    const style = getComputedStyle(screen.getByTestId('group-head-menu-button'));

    expect(style.width).toBe('21.6px');
    expect(style.height).toBe('21.6px');
  });
});

describe('finding 6 — the tools own coarse-pointer tap target, absent until this pass (app.css:7592-7598)', () => {
  it('grows the + and the ⋯ to a 40x40 minimum on a coarse pointer, the same rule the grip already gets', () => {
    draw({
      section: section({ isReal: true }),
      onAddTask: vi.fn(),
      addTaskLabel: 'Add',
      pointerIsCoarse: true,
    });

    const add = getComputedStyle(screen.getByTestId('group-head-add-button'));
    const menu = getComputedStyle(screen.getByTestId('group-head-menu-button'));

    expect(add.minWidth).toBe('40px');
    expect(add.minHeight).toBe('40px');
    expect(menu.minWidth).toBe('40px');
    expect(menu.minHeight).toBe('40px');
  });

  it('leaves them at their fine-pointer size when pointerIsCoarse is not set', () => {
    draw({ section: section({ isReal: true }), onAddTask: vi.fn(), addTaskLabel: 'Add' });

    const add = getComputedStyle(screen.getByTestId('group-head-add-button'));

    expect(add.minWidth).not.toBe('40px');
  });
});

/**
 * The duplicate seam — this file draws the ⋯ trigger and hands its three new
 * answers straight to `MineSectionMenu`. It decides none of them: which board
 * can be written to, and whether there is another one, are the container's
 * facts off the wire.
 */
describe('the duplicate row, forwarded rather than decided', () => {
  function withMenu(over: Partial<MineSectionHeadProps> = {}): Partial<MineSectionHeadProps> {
    return {
      canArrange: true,
      section: section({ isReal: true }),
      menuButtonLabel: 'Section actions',
      menuLabels: MENU_LABELS,
      wipChoices: [{ value: null, label: 'No limit' }],
      ...over,
    };
  }

  it('offers no duplicate row by default — a caller written before this prop existed is /mine', () => {
    draw(withMenu());

    fireEvent.click(screen.getByTestId('group-head-menu-button'));

    expect(screen.queryByRole('menuitem', { name: 'Duplicate section' })).toBeNull();
  });

  it('passes canDuplicate and hasOtherSpace through to the panel', () => {
    draw(withMenu({ canDuplicate: true, hasOtherSpace: true }));

    fireEvent.click(screen.getByTestId('group-head-menu-button'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate section' }));

    expect(screen.getByRole('menuitem', { name: 'In another space…' })).toBeTruthy();
  });

  it('reports the pressed destination to its own caller', () => {
    const onDuplicate = vi.fn();

    draw(withMenu({ canDuplicate: true, hasOtherSpace: false, onDuplicate }));

    fireEvent.click(screen.getByTestId('group-head-menu-button'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'In a new space…' }));

    expect(onDuplicate).toHaveBeenCalledWith('new');
  });
});
