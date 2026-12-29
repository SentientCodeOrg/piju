/**
 * `MineBoardColumn` — one kanban column, in all three of Blade's shapes: a
 * real section, the unsectioned bucket (`id === ''`), and a `?group=`-derived
 * bucket (`id === null`). See the component's own top docblock for why one
 * shape draws all three, and for the `⋯`/Hide-are-unconditional rule these
 * tests hold it to.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import type { MineBoardChrome } from '../../../../../resources/js/web/app/mine/props';
import { MineBoardColumn, type MineBoardColumnProps, type MineBoardColumnShape } from '../../../components/app/mine/MineBoardColumn';
import type { MineCardTask, MineCardVocabulary } from '../../../components/app/mine/MineCard';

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

/** `MineScreen::boardChrome()`, real source strings — `lang/en/app.php`/`app.js`, per the stage 3 contract's own §6 test rule. */
const chrome: MineBoardChrome = {
  unsectioned: 'No section',
  addSection: 'Add section',
  addTask: 'Add task',
  sectionAddTask: 'Add a task to this section',
  columnActions: 'Column actions',
  dragHint: 'Drag to move',
  sectionName: 'Section name',
  doneSection: 'Completes tasks dropped here',
  moveColumn: 'Move column',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  hideLane: 'Hide this column',
  hideLaneLast: 'The last column cannot be hidden',
  hiddenLanes: 'Hidden columns',
  details: { label: 'Board details', title: 'Card details', choices: [], everyone: null },
  hint: null,
};

const cardVocabulary: MineCardVocabulary = {
  markComplete: 'Mark complete',
  markIncomplete: 'Mark incomplete',
  rowMenu: 'More actions',
  priorityUrgent: 'Urgent',
  repeats: 'Repeat',
  subtasks: 'Sub-tasks',
};

function task(overrides: Partial<MineCardTask> = {}): MineCardTask {
  return {
    id: 1,
    title: 'A task',
    kind: 'task',
    kindLabel: null,
    done: false,
    canEdit: true,
    priority: 'medium',
    rank: '',
    dueValue: '',
    due: null,
    assignee: null,
    labels: [],
    fields: [],
    fieldsOwned: true,
    approval: null,
    repeats: false,
    blockedCount: 0,
    blockedTooltip: '',
    subtasksCount: 0,
    completedSubtasksCount: 0,
    boardCount: 1,
    context: null,
    ...overrides,
  };
}

function column(overrides: Partial<MineBoardColumnShape> = {}): MineBoardColumnShape {
  return {
    id: '4',
    name: 'In progress',
    hideKey: '4',
    isDone: false,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineBoardColumnProps> = {}): MineBoardColumnProps {
  return {
    column: column(),
    tasks: [],
    index: 0,
    putAway: false,
    canEdit: true,
    mayMoveColumns: true,
    chrome,
    descriptionLabel: 'Section description',
    wipTooltip: null,
    cardVocabulary,
    icon,
    hideDisabled: false,
    onHide: vi.fn(),
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    onToggleDone: vi.fn(),
    testID: 'col',
    ...overrides,
  };
}

function draw(overrides: Partial<MineBoardColumnProps> = {}) {
  return render(<MineBoardColumn {...defaultProps(overrides)} />);
}

function openMenu(testID = 'col'): void {
  fireEvent.click(screen.getByTestId(`${testID}-menu-button`));
}

describe('a real section — the full shape', () => {
  it('draws the grip, the rename field, the head +, the foot, and the ⋯', () => {
    draw({ column: column({ id: '4' }), canEdit: true, mayMoveColumns: true });

    expect(screen.getByTestId('col-grip')).toBeTruthy();
    expect(screen.getByTestId('col-name-field')).toBeTruthy();
    expect(screen.getByTestId('col-add-button')).toBeTruthy();
    expect(screen.getByTestId('col-foot-add')).toBeTruthy();
    expect(screen.getByTestId('col-menu-button')).toBeTruthy();
  });

  it('carries data-mine-board-column, data-lane-key, data-lane-name and data-section-id on the outer node', () => {
    draw({ column: column({ id: '4', hideKey: '4', name: 'In progress' }) });

    const outer = screen.getByTestId('col');

    expect(outer.matches('[data-mine-board-column]')).toBe(true);
    expect(outer.getAttribute('data-lane-key')).toBe('4');
    expect(outer.getAttribute('data-lane-name')).toBe('In progress');
    expect(outer.getAttribute('data-section-id')).toBe('4');
  });

  it('the head carries data-mine-column-head always, and data-mine-column-draggable only while columnMoves', () => {
    draw({ column: column({ id: '4' }), canEdit: true, mayMoveColumns: true });

    const head = screen.getByTestId('col-head');

    expect(head.matches('[data-mine-column-head]')).toBe(true);
    expect(head.matches('[data-mine-column-draggable]')).toBe(true);
  });

  it('data-mine-column-draggable is ABSENT once columnMoves is false, even though data-mine-column-head stays', () => {
    draw({ column: column({ id: '4' }), canEdit: false, mayMoveColumns: false });

    const head = screen.getByTestId('col-head');

    expect(head.matches('[data-mine-column-head]')).toBe(true);
    expect(head.matches('[data-mine-column-draggable]')).toBe(false);
  });

  it('the dropzone carries the drop-target marker, never the fixed one — on the zone View, NOT the ScrollView (C1)', () => {
    draw({ column: column({ id: '4' }) });

    // ⚠️ NOT `col-cards` (the `ScrollView`). C1: react-native-web renders a
    // `ScrollView` as an outer node wrapping a SEPARATE content-container,
    // so a marker on the outer node is not on the cards' real parent —
    // `resources/js/web/drag/engine.ts`'s `zone.insertBefore(item, before)` needs the plain `View`
    // wrapping the cards, one level further in, matching the real fix.
    const zone = screen.getByTestId('col-zone');

    expect(zone.matches('[data-tasks-dropzone]')).toBe(true);
    expect(zone.matches('[data-tasks-column-fixed]')).toBe(false);
    // The ScrollView itself carries neither — the marker moved, not duplicated.
    expect(screen.getByTestId('col-cards').matches('[data-tasks-dropzone]')).toBe(false);
    // And the zone really is INSIDE the ScrollView, directly parenting the cards.
    expect(screen.getByTestId('col-cards').contains(zone)).toBe(true);
  });
});

describe('the unsectioned bucket — id === "", a real key, never conflated with null', () => {
  it('draws no grip and no rename field, even though canEdit && mayMoveColumns are both true', () => {
    draw({ column: column({ id: '', hideKey: '', name: 'No section' }), canEdit: true, mayMoveColumns: true });

    expect(screen.queryByTestId('col-grip')).toBeNull();
    expect(screen.queryByTestId('col-name-field')).toBeNull();
    expect(screen.getByTestId('col-name').textContent).toBe('No section');
  });

  it('STILL draws the head + and the foot — it is a section column (id !== null), just not a movable/renameable one', () => {
    draw({ column: column({ id: '', hideKey: '' }), canEdit: true });

    expect(screen.getByTestId('col-add-button')).toBeTruthy();
    expect(screen.getByTestId('col-foot-add')).toBeTruthy();
  });

  it('carries data-section-id="" — an empty attribute, not an absent one', () => {
    draw({ column: column({ id: '', hideKey: '' }) });

    const outer = screen.getByTestId('col');

    expect(outer.hasAttribute('data-section-id')).toBe(true);
    expect(outer.getAttribute('data-section-id')).toBe('');
  });

  it('data-lane-hide on the Hide button is also the empty string', () => {
    draw({ column: column({ id: '', hideKey: '' }) });
    openMenu();

    expect(screen.getByTestId('col-menu-hide').getAttribute('data-lane-hide')).toBe('');
  });
});

describe('a derived bucket — id === null, the assigned column\'s own inert shape', () => {
  it('draws no grip, no rename field (a static name instead), no head +, and no foot', () => {
    draw({ column: column({ id: null, hideKey: 'urgent', name: 'Urgent' }), canEdit: true, mayMoveColumns: true });

    expect(screen.queryByTestId('col-grip')).toBeNull();
    expect(screen.queryByTestId('col-name-field')).toBeNull();
    expect(screen.getByTestId('col-name').textContent).toBe('Urgent');
    expect(screen.queryByTestId('col-add-button')).toBeNull();
    expect(screen.queryByTestId('col-foot-add')).toBeNull();
  });

  it('carries NO data-section-id attribute at all — not even an empty one', () => {
    draw({ column: column({ id: null, hideKey: 'urgent' }) });

    expect(screen.getByTestId('col').hasAttribute('data-section-id')).toBe(false);
  });

  it('the cards area carries the fixed marker, never the dropzone one — on the zone View (C1)', () => {
    draw({ column: column({ id: null, hideKey: 'urgent' }) });

    const zone = screen.getByTestId('col-zone');

    expect(zone.matches('[data-tasks-column-fixed]')).toBe(true);
    expect(zone.matches('[data-tasks-dropzone]')).toBe(false);
  });

  it('the ⋯ is still there, and its menu draws no Move group — mayMoveColumns is irrelevant once id is null', () => {
    draw({ column: column({ id: null, hideKey: 'urgent' }), mayMoveColumns: true });

    expect(screen.getByTestId('col-menu-button')).toBeTruthy();
    openMenu();
    expect(screen.queryByTestId('col-menu-move-group')).toBeNull();
    expect(screen.getByTestId('col-menu-hide')).toBeTruthy();
  });
});

describe('the restrictive fixture — a viewer, the non-negotiable §6 gate test', () => {
  function viewerProps(overrides: Partial<MineBoardColumnProps> = {}): Partial<MineBoardColumnProps> {
    return { canEdit: false, mayMoveColumns: false, ...overrides };
  }

  it('sees no grip, no +, no foot, no rename input', () => {
    draw(viewerProps({ column: column({ id: '4' }) }));

    expect(screen.queryByTestId('col-grip')).toBeNull();
    expect(screen.queryByTestId('col-add-button')).toBeNull();
    expect(screen.queryByTestId('col-foot-add')).toBeNull();
    expect(screen.queryByTestId('col-name-field')).toBeNull();
    expect(screen.getByTestId('col-name')).toBeTruthy();
  });

  it('STILL sees the ⋯ and the Hide item', () => {
    draw(viewerProps({ column: column({ id: '4' }) }));

    expect(screen.getByTestId('col-menu-button')).toBeTruthy();
    openMenu();
    expect(screen.getByTestId('col-menu-hide')).toBeTruthy();
    // And no Move group — `mayMoveColumns` is false for this reader.
    expect(screen.queryByTestId('col-menu-move-group')).toBeNull();
  });
});

describe('the ⋯ trigger id — the loop\'s position, never a slug of the key', () => {
  it('is built from `index`, so two columns whose keys would slug identically still get distinct ids', () => {
    // "In Review" and "in-review" both slug to "in-review" — `board.blade.php:
    // 479-487`'s own shipped-then-reverted bug. Distinguished here by `index`
    // alone, never by `hideKey`/`id`.
    draw({ column: column({ id: '10', hideKey: '10', name: 'In Review' }), index: 0, testID: 'a' });
    draw({ column: column({ id: '11', hideKey: '11', name: 'in-review' }), index: 1, testID: 'b' });

    expect(screen.getByTestId('a-menu-button').getAttribute('id')).toBe('tasks-lane-btn-0');
    expect(screen.getByTestId('b-menu-button').getAttribute('id')).toBe('tasks-lane-btn-1');
  });
});

describe('put away — a style, never an omission', () => {
  it('stays mounted and takes display: none', () => {
    draw({ putAway: true });

    const outer = screen.getByTestId('col');

    expect(outer).toBeTruthy();
    expect(getComputedStyle(outer).display).toBe('none');
  });

  it('a visible column is not display: none', () => {
    draw({ putAway: false });
    expect(getComputedStyle(screen.getByTestId('col')).display).not.toBe('none');
  });
});

describe('the WIP badge', () => {
  it('draws a bare count with no limit', () => {
    draw({ tasks: [task({ id: 1 }), task({ id: 2 })], column: column({ wipLimit: null }) });
    expect(screen.getByTestId('col-count').textContent).toBe('2');
  });

  it('draws N/limit once a limit is set, and carries the pre-formatted tooltip', () => {
    draw({ tasks: [task({ id: 1 })], column: column({ wipLimit: 5 }), wipTooltip: '1 of 5 this column means to hold at once.' });

    const count = screen.getByTestId('col-count');

    expect(count.textContent).toBe('1/5');
    expect(count.getAttribute('title')).toBe('1 of 5 this column means to hold at once.');
  });

  it('paints the count gold, never brick, once over the limit — over is information, not a verdict', () => {
    draw({ tasks: [task({ id: 1 }), task({ id: 2 }), task({ id: 3 })], column: column({ wipLimit: 2 }) });

    const style = getComputedStyle(screen.getByTestId('col-count'));

    expect(style.color).toBe(rgb(light.gold));
    expect(style.color).not.toBe(rgb(light.brick));
  });

  it('goes LIGHTER (700), never heavier, once over the limit — app.css:21034-21038, the base is 800', () => {
    draw({ tasks: [task({ id: 1 }), task({ id: 2 })], column: column({ wipLimit: 5 }) });
    expect(getComputedStyle(screen.getByTestId('col-count')).fontWeight).toBe('800');

    draw({ tasks: [task({ id: 1 }), task({ id: 2 }), task({ id: 3 })], column: column({ wipLimit: 2 }), testID: 'col2' });
    expect(getComputedStyle(screen.getByTestId('col2-count')).fontWeight).toBe('700');
  });

  // C8 — [data-count] is "A CONTRACT" (wip-count.blade.php:12-16): board-dnd.js
  // rewrites the number after a drop and needs somewhere narrower to write to
  // than the whole badge (which also carries the "/5" and the tooltip).
  it('carries data-count on the number alone, and data-wip-limit (the limit itself) on the wrapper only while a limit is set', () => {
    draw({ tasks: [task({ id: 1 }), task({ id: 2 })], column: column({ wipLimit: null }) });

    const bare = screen.getByTestId('col-count');

    expect(bare.hasAttribute('data-wip-limit')).toBe(false);
    expect(bare.querySelector('[data-count]')?.textContent).toBe('2');

    draw({ tasks: [task({ id: 1 })], column: column({ wipLimit: 5 }), testID: 'col2' });

    const limited = screen.getByTestId('col2-count');

    expect(limited.getAttribute('data-wip-limit')).toBe('5');
    expect(limited.querySelector('[data-count]')?.textContent).toBe('1');
  });
});

describe('rename — Enter commits, an empty box reverts locally, unchanged writes nothing', () => {
  function renameProps(overrides: Partial<MineBoardColumnProps> = {}): Partial<MineBoardColumnProps> {
    return { column: column({ id: '4', name: 'To do' }), canEdit: true, ...overrides };
  }

  it('commits a changed, non-empty name on blur', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('col-name-field');

    fireEvent.change(field, { target: { value: 'Doing now' } });
    fireEvent.blur(field);

    expect(onRenameCommit).toHaveBeenCalledTimes(1);
    expect(onRenameCommit).toHaveBeenCalledWith('Doing now');
  });

  it('commits on Enter too, through onSubmitEditing', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('col-name-field');

    fireEvent.change(field, { target: { value: 'Doing now' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onRenameCommit).toHaveBeenCalledWith('Doing now');
  });

  it('trims before comparing and committing', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('col-name-field');

    fireEvent.change(field, { target: { value: '  Doing now  ' } });
    fireEvent.blur(field);

    expect(onRenameCommit).toHaveBeenCalledWith('Doing now');
  });

  it('an unchanged value writes nothing and cancels nothing', () => {
    const onRenameCommit = vi.fn();
    const onRenameCancel = vi.fn();

    draw(renameProps({ onRenameCommit, onRenameCancel }));

    fireEvent.blur(screen.getByTestId('col-name-field'));

    expect(onRenameCommit).not.toHaveBeenCalled();
    expect(onRenameCancel).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ REWRITTEN — R3, stage 3's second fix round. The old version of this
   * test emptied the box with NO prior rename, so `committed` and
   * `column.name` had never diverged and the assertion could not tell the
   * two apart — it PASSED with the old, buggy `setTyped(column.name)` for
   * the same reason it passes with the fix: both named the same string.
   * This version renames the column FIRST, so `column.name` (the page-load
   * prop, which this file's own top docblock explains `BoardHost` never
   * updates after a successful commit) and `committed` (the last SAVED
   * name) genuinely disagree — exactly the shape the reported bug needed.
   */
  it('an emptied box reverts to the LAST SAVED name, never the page-load one', () => {
    const onRenameCommit = vi.fn();
    const onRenameCancel = vi.fn();

    draw(renameProps({ onRenameCommit, onRenameCancel }));

    // A successful rename first, so `committed` ("Doing now") diverges from
    // `column.name` ("To do", unchanged — this test never re-renders with a
    // new prop, matching what `BoardHost` actually does today).
    fireEvent.change(screen.getByTestId('col-name-field'), { target: { value: 'Doing now' } });
    fireEvent.blur(screen.getByTestId('col-name-field'));

    expect(onRenameCommit).toHaveBeenCalledTimes(1);
    expect(onRenameCommit).toHaveBeenCalledWith('Doing now');

    // Then an emptied box on the same (still-mounted) field.
    fireEvent.change(screen.getByTestId('col-name-field'), { target: { value: '   ' } });
    fireEvent.blur(screen.getByTestId('col-name-field'));

    expect(onRenameCommit).toHaveBeenCalledTimes(1); // no second commit for the empty box
    expect(onRenameCancel).toHaveBeenCalledTimes(1);
    // ⚠️ 'Doing now', NOT 'To do' — the OLD code restored `column.name`
    // (the page-load prop), which would have offered to undo to a name the
    // server no longer holds. `board-rename.js:147-150`'s own words for
    // `defaultValue`: "what an Escape puts back and what the next save
    // compares against" — that is `committed` here, never the prop.
    expect((screen.getByTestId('col-name-field') as HTMLInputElement).value).toBe('Doing now');
  });

  /**
   * ⚠️ REWRITTEN — R1, stage 3's second fix round. The old version of this
   * test was titled as if `BoardHost` reflects an optimistic rename and
   * then a server refusal back into `column.name`; measured, it does not —
   * `useMineSections.renameSection()` only posts and reports `{ok}`, and
   * `BoardHost.tsx`'s own `onRenameCommit` keeps no optimistic name and
   * asks for no redraw (see this component's own top docblock). What this
   * version still proves, honestly: IF some caller ever does change this
   * prop — a different caller, or a future one — the field resyncs to it
   * rather than staying stuck on whatever it last believed. That is the
   * mechanism `lastPropName` exists for, not a claim about what THIS
   * caller currently does.
   */
  it('a genuine external prop change still resyncs the field, immediately — not something BoardHost does today, but a real capability', () => {
    const { rerender } = draw(renameProps({ column: column({ id: '4', name: 'To do' }) }));

    fireEvent.change(screen.getByTestId('col-name-field'), { target: { value: 'Ignore me' } });

    rerender(<MineBoardColumn {...defaultProps(renameProps({ column: column({ id: '4', name: 'Renamed elsewhere' }) }))} />);
    expect((screen.getByTestId('col-name-field') as HTMLInputElement).value).toBe('Renamed elsewhere');

    // And a second move lands too — `lastPropName` tracks every change, not
    // only the first.
    rerender(<MineBoardColumn {...defaultProps(renameProps({ column: column({ id: '4', name: 'Renamed again' }) }))} />);
    expect((screen.getByTestId('col-name-field') as HTMLInputElement).value).toBe('Renamed again');
  });
});

describe('rename — Escape restores and does NOT save (R2, stage 3\'s second fix round)', () => {
  function renameProps(overrides: Partial<MineBoardColumnProps> = {}): Partial<MineBoardColumnProps> {
    return { column: column({ id: '4', name: 'To do' }), canEdit: true, ...overrides };
  }

  /**
   * ⚠️ THE EXACT BUG, REPRODUCED THEN FIXED. R2's own measurement, on the
   * unfixed component: type `SCRATCH`, press Escape → the value stayed,
   * the field stayed focused, and the NEXT blur (anywhere) posted
   * `{"name":"SCRATCH"}` — Escape, the universal "undo this edit" key,
   * committed the edit instead. This asserts all three: the box's own
   * value, that focus actually left it (`field.focus()`, not
   * `fireEvent.focus` — a synthetic focus event never moves jsdom's
   * `document.activeElement`, the same gotcha `packages/ui`'s own
   * `selectTextOnFocus` test names), and that a blur immediately afterward
   * raises no commit at all.
   */
  it('restores the last saved name and blurs, and the blur it triggers commits nothing', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('col-name-field') as HTMLInputElement;

    field.focus();
    fireEvent.change(field, { target: { value: 'SCRATCH' } });

    expect(document.activeElement).toBe(field);

    fireEvent.keyDown(field, { key: 'Escape' });

    expect(field.value).toBe('To do');
    expect(document.activeElement).not.toBe(field);
    expect(onRenameCommit).not.toHaveBeenCalled();
  });

  it('a later, unrelated blur does not resurrect the abandoned edit either', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('col-name-field') as HTMLInputElement;

    field.focus();
    fireEvent.change(field, { target: { value: 'SCRATCH' } });
    fireEvent.keyDown(field, { key: 'Escape' });

    // The field already blurred itself; firing blur again (a click
    // elsewhere, in a real page) must not find a stale `typed` still
    // holding "SCRATCH" — R2's own fix keeps `typed` in step too.
    fireEvent.blur(field);

    expect(onRenameCommit).not.toHaveBeenCalled();
  });

  it('reverts to the LAST SAVED name after a prior rename, never the page-load one — the same R1+R3 source of truth Escape shares', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('col-name-field') as HTMLInputElement;

    fireEvent.change(field, { target: { value: 'Doing now' } });
    fireEvent.blur(field);
    expect(onRenameCommit).toHaveBeenCalledWith('Doing now');

    const refocused = screen.getByTestId('col-name-field') as HTMLInputElement;

    refocused.focus();
    fireEvent.change(refocused, { target: { value: 'SCRATCH' } });
    fireEvent.keyDown(refocused, { key: 'Escape' });

    expect((screen.getByTestId('col-name-field') as HTMLInputElement).value).toBe('Doing now');
    expect(onRenameCommit).toHaveBeenCalledTimes(1);
  });

  it('a plain keystroke is not treated as Escape', () => {
    const onRenameCommit = vi.fn();

    draw(renameProps({ onRenameCommit }));

    const field = screen.getByTestId('col-name-field') as HTMLInputElement;

    field.focus();
    fireEvent.change(field, { target: { value: 'Doing now' } });
    fireEvent.keyDown(field, { key: 'a' });

    expect(field.value).toBe('Doing now');
    expect(document.activeElement).toBe(field);

    fireEvent.blur(field);
    expect(onRenameCommit).toHaveBeenCalledWith('Doing now');
  });
});

describe('the ⋯ menu — Move gated, Hide unconditional (see MineColumnMenu.test.tsx for the panel\'s own tests)', () => {
  it('pressing Move left / Move right calls the column-bound callbacks and closes the menu', () => {
    const onMoveLeft = vi.fn();
    const onMoveRight = vi.fn();

    draw({ column: column({ id: '4' }), mayMoveColumns: true, onMoveLeft, onMoveRight });
    openMenu();
    fireEvent.click(screen.getByTestId('col-menu-move-left'));

    expect(onMoveLeft).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('col-menu-hide')).toBeNull();

    openMenu();
    fireEvent.click(screen.getByTestId('col-menu-move-right'));
    expect(onMoveRight).toHaveBeenCalledTimes(1);
  });

  it('pressing Hide calls onHide and closes the menu', () => {
    const onHide = vi.fn();

    draw({ onHide });
    openMenu();
    fireEvent.click(screen.getByTestId('col-menu-hide'));

    expect(onHide).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('col-menu-hide')).toBeNull();
  });

  it('disables Hide and carries the "last column" title while hideDisabled is true', () => {
    draw({ hideDisabled: true });
    openMenu();

    expect(screen.getByTestId('col-menu-hide').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('col-menu-hide').getAttribute('title')).toBe('The last column cannot be hidden');
  });

  it('Escape inside the panel closes it and refocuses the ⋯ trigger — same path Move/Hide already use', () => {
    draw();
    openMenu();

    fireEvent.keyDown(screen.getByTestId('col-menu-move-left'), { key: 'Escape' });

    expect(screen.queryByTestId('col-menu-hide')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('col-menu-button'));
  });

  it('reports open/close through onMenuOpenChange as the panel opens and closes', () => {
    const onMenuOpenChange = vi.fn();

    draw({ onMenuOpenChange });
    openMenu();
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByTestId('col-menu-hide'));
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(false);
  });

  // N5 — see this file's own top docblock: two SEPARATE z-index raises, one
  // for the column against its siblings (the `raised` prop, the caller's to
  // set) and one for the head against this column's own cards (`menuOpen`,
  // local, self-contained).
  it('the column root raises to 9999 only while the caller\'s `raised` prop says this is the open one', () => {
    draw({ raised: false });
    expect(getComputedStyle(screen.getByTestId('col')).zIndex).not.toBe('9999');

    draw({ raised: true, testID: 'col2' });
    expect(getComputedStyle(screen.getByTestId('col2')).zIndex).toBe('9999');
  });

  it('the head raises above the cards area, self-contained, the moment ITS OWN menu opens — no `raised` prop needed for this half', () => {
    draw({ raised: false });
    expect(getComputedStyle(screen.getByTestId('col-head')).zIndex).not.toBe('1');

    openMenu();
    expect(getComputedStyle(screen.getByTestId('col-head')).zIndex).toBe('1');
  });
});

describe('the section note — read-only on the board, always', () => {
  it('draws nothing when the description is blank', () => {
    draw({ column: column({ description: '' }) });
    expect(screen.queryByTestId('col-description')).toBeNull();
  });

  it('draws the glyph, with the description in its tooltip (`data-tip`), when there is one — never a button', () => {
    draw({ column: column({ description: 'Ship by Friday' }), descriptionLabel: 'Section description' });

    const note = screen.getByTestId('col-description');

    expect(note.getAttribute('role')).toBe('img');
    expect(note.getAttribute('data-tip')).toBe('Ship by Friday');
    expect(note.getAttribute('title')).toBeNull();
    expect(note.getAttribute('aria-label')).toBe('Section description: Ship by Friday');
    expect(note.tagName).not.toBe('BUTTON');
  });
});

describe('cards', () => {
  it('draws one MineCard per task, in order', () => {
    draw({ tasks: [task({ id: 1, title: 'First' }), task({ id: 2, title: 'Second' })] });

    expect(screen.getByTestId('col-cards').querySelectorAll('[data-task-id]').length).toBe(2);
    expect(screen.getByText('First')).toBeTruthy();
    expect(screen.getByText('Second')).toBeTruthy();
  });

  it('opening a card and its row menu reach the column\'s own callbacks', () => {
    const onOpenTask = vi.fn();
    const onRowMenu = vi.fn();

    draw({ tasks: [task({ id: 9 })], onOpenTask, onRowMenu });

    fireEvent.click(screen.getByTestId('col-card-9-open'));
    expect(onOpenTask).toHaveBeenCalledWith(9);

    fireEvent.click(screen.getByTestId('col-card-9-menu'));
    expect(onRowMenu).toHaveBeenCalledWith(9);
  });

  it('ticking a card\'s own checkbox reaches the column\'s onToggleDone — N15', () => {
    const onToggleDone = vi.fn();

    draw({ tasks: [task({ id: 9, canEdit: true, kind: 'task' })], onToggleDone });
    fireEvent.click(screen.getByTestId('col-card-9-checkbox'));

    expect(onToggleDone).toHaveBeenCalledWith(9);
  });
});
