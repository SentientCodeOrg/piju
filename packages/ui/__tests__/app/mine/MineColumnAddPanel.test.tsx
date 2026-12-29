/**
 * `MineColumnAddPanel` — the `+` at the end of the heading row. Reads label
 * and icon off the SAME `columns` array `MineColumnHead` draws from; see the
 * component's own docblock on why there is no second vocabulary and no
 * DOM-diffing to port.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineColumnAddPanel } from '../../../components/app/mine/MineColumnAddPanel';
import type { MineColumn } from '../../../components/app/mine/MineColumnHead';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function column(overrides: Partial<MineColumn> = {}): MineColumn {
  return {
    key: 'due',
    label: 'Due',
    class: 'tasks-col-due',
    cellClass: 'tasks-col-due',
    hidden: false,
    locked: false,
    sortable: true,
    groupable: false,
    sort: null,
    ...overrides,
  };
}

describe('at rest', () => {
  it('draws only the trigger — no panel until pressed', () => {
    render(
      <MineColumnAddPanel columns={[column()]} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />
    );

    expect(screen.getByTestId('add-trigger')).toBeTruthy();
    expect(screen.queryByTestId('add-panel')).toBeNull();
  });

  it('the trigger carries the plus glyph and the add-column word as its accessible name', () => {
    render(
      <MineColumnAddPanel columns={[column()]} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />
    );

    expect(screen.getByTestId('icon:fas fa-plus')).toBeTruthy();
    expect(screen.getByTestId('add-trigger').getAttribute('aria-label')).toBe('Add column');
  });
});

describe('opening the panel', () => {
  it('lists only the HIDDEN columns, never a visible one', () => {
    const columns = [column({ key: 'due', label: 'Due', hidden: false }), column({ key: 'priority', label: 'Priority', hidden: true })];

    render(<MineColumnAddPanel columns={columns} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />);

    fireEvent.click(screen.getByTestId('add-trigger'));

    expect(screen.getByTestId('add-show-priority')).toBeTruthy();
    expect(screen.queryByTestId('add-show-due')).toBeNull();
  });

  it("draws a hidden column's own label, read off the array — no second vocabulary", () => {
    const columns = [column({ key: 'field.12', label: 'Budget', hidden: true })];

    render(<MineColumnAddPanel columns={columns} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />);

    fireEvent.click(screen.getByTestId('add-trigger'));

    expect(screen.getByTestId('add-show-field.12').textContent).toContain('Budget');
  });

  it("draws a fixed column's own icon (TaskSort::ICONS) and a field's fallback (FIELD_ICON)", () => {
    const columns = [column({ key: 'assignee', label: 'Assignee', hidden: true }), column({ key: 'field.3', label: 'Notes', hidden: true })];

    render(<MineColumnAddPanel columns={columns} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />);

    fireEvent.click(screen.getByTestId('add-trigger'));

    expect(screen.getByTestId('add-show-assignee').querySelector('[data-testid="icon:fas fa-user"]')).toBeTruthy();
    expect(screen.getByTestId('add-show-field.3').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeTruthy();
  });

  it('shows the empty sentence when nothing is hidden, and no rows', () => {
    const columns = [column({ key: 'due', hidden: false })];

    render(<MineColumnAddPanel columns={columns} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />);

    fireEvent.click(screen.getByTestId('add-trigger'));

    expect(screen.getByTestId('add-empty').textContent).toBe('Every column is on screen.');
  });

  it('draws no empty sentence once at least one column is hidden', () => {
    const columns = [column({ key: 'due', hidden: true })];

    render(<MineColumnAddPanel columns={columns} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />);

    fireEvent.click(screen.getByTestId('add-trigger'));

    expect(screen.queryByTestId('add-empty')).toBeNull();
  });
});

describe('bringing a column back', () => {
  it("calls onShow with the pressed column's own key", () => {
    const onShow = vi.fn();
    const columns = [column({ key: 'priority', label: 'Priority', hidden: true })];

    render(<MineColumnAddPanel columns={columns} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={onShow} testID="add" />);

    fireEvent.click(screen.getByTestId('add-trigger'));
    fireEvent.click(screen.getByTestId('add-show-priority'));

    expect(onShow).toHaveBeenCalledTimes(1);
    expect(onShow).toHaveBeenCalledWith('priority');
  });

  it('the panel stays open after a show — bringing back several in one visit', () => {
    const columns = [column({ key: 'priority', hidden: true }), column({ key: 'due', hidden: true })];

    render(<MineColumnAddPanel columns={columns} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />);

    fireEvent.click(screen.getByTestId('add-trigger'));
    fireEvent.click(screen.getByTestId('add-show-priority'));

    expect(screen.getByTestId('add-panel')).toBeTruthy();
  });
});

describe('the keyboard', () => {
  it('closes on Escape', () => {
    render(
      <MineColumnAddPanel columns={[column({ hidden: true })]} label="Add column" emptyLabel="Every column is on screen." icon={icon} onShow={vi.fn()} testID="add" />
    );

    fireEvent.click(screen.getByTestId('add-trigger'));
    expect(screen.getByTestId('add-panel')).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId('add-trigger'), { key: 'Escape' });

    expect(screen.queryByTestId('add-panel')).toBeNull();
  });
});

/**
 * "Manage custom fields" — `list.blade.php:781-793`, the one place a board
 * grows a NEW field rather than bringing an existing column back.
 *
 * ⚠️ THE ABSENT CASE IS TESTED FIRST AND SEPARATELY, because it is the case
 * that ships on `/mine` for ever: that view gates the footer on `$canManage`,
 * which `MyTasksController` never sets, so the wire answers `null` and this
 * component must draw nothing at all rather than an inert row.
 */
describe('the manage-fields footer', () => {
  const MANAGE = { href: '/spaces/13-x/settings#tasks-field-list', label: 'Manage custom fields', glyph: 'fas fa-sliders' };

  function draw(extra: Partial<React.ComponentProps<typeof MineColumnAddPanel>> = {}) {
    const view = render(
      <MineColumnAddPanel
        columns={[column({ hidden: true })]}
        label="Add column"
        emptyLabel="Every column is on screen."
        icon={icon}
        onShow={vi.fn()}
        testID="add"
        {...extra}
      />
    );

    fireEvent.click(screen.getByTestId('add-trigger'));

    return view;
  }

  it('draws nothing when the prop is absent', () => {
    draw();

    expect(screen.queryByTestId('add-manage')).toBeNull();
  });

  it('draws nothing when it is null — a reader who may not manage this board', () => {
    draw({ manageFields: null });

    expect(screen.queryByTestId('add-manage')).toBeNull();
  });

  /**
   * ⚠️ THE LABEL AND THE GLYPH ARE BOTH THE SERVER'S. `app.manage_fields` is
   * in the ROOT lang group, which the browser is never handed, so a `t()`
   * lookup would print the key; and the glyph is read off the view
   * (`fas fa-sliders`) rather than chosen on meaning.
   */
  it('draws the server\'s own word and glyph, and calls back on a press', () => {
    const onManageFields = vi.fn();

    draw({ manageFields: MANAGE, onManageFields });

    const row = screen.getByTestId('add-manage');

    expect(row.textContent).toContain('Manage custom fields');
    expect(screen.getByTestId('icon:fas fa-sliders')).toBeTruthy();

    fireEvent.click(row);

    expect(onManageFields).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ BELOW THE EMPTY LINE TOO. Blade puts this after BOTH
   * `.tasks-col-add-list` and `.tasks-col-add-empty`, so a reader with every
   * column already on screen still has the one door to a new field — "a column
   * is not a field".
   */
  it('is drawn even when no column is hidden, beside the empty line', () => {
    draw({ columns: [column({ hidden: false })], manageFields: MANAGE, onManageFields: vi.fn() });

    expect(screen.getByTestId('add-empty')).toBeTruthy();
    expect(screen.getByTestId('add-manage')).toBeTruthy();
  });

  /**
   * ⚠️ WHERE TIER B GIVES IT AN ANCHOR, THE ANCHOR IS WHAT IS DRAWN — and the
   * `Pressable` is not, because a nested pressable would eat the anchor's own
   * modified-click handling (`handbook/frontend/react.md`: "RNW's `Pressable`
   * STOPS EVERY CLICK"). The `href` goes back out untouched: this file neither
   * builds nor parses it.
   */
  it('hands the href to renderManageLink and draws what it returns instead of its own Pressable', () => {
    const renderManageLink = vi.fn((href: string, content: React.ReactNode) => (
      <a href={href} data-testid="add-manage">{content}</a>
    ));
    const onManageFields = vi.fn();

    draw({ manageFields: MANAGE, renderManageLink, onManageFields });

    const row = screen.getByTestId('add-manage');

    expect(row.tagName).toBe('A');
    expect(row.getAttribute('href')).toBe(MANAGE.href);
    expect(row.textContent).toContain('Manage custom fields');

    fireEvent.click(row);

    // The press belongs to the anchor the container drew; this component must
    // not also fire its own callback, or a plain click would act twice.
    expect(onManageFields).not.toHaveBeenCalled();
  });
});
