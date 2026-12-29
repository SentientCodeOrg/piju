/**
 * `Toolbar` — `/mine`'s toolbar row. First coverage this file has ever had;
 * kept proportionate to what this batch actually touched (the new
 * `viewTool` prop and its `data-mine-view-tool-slot` node, N13) rather than
 * re-testing every pre-existing pixel of the lens note and the view switch.
 *
 * ⚠️ `Link` IS MOCKED AS A PLAIN ANCHOR, the same shape `Mine.test.tsx` uses
 * — a real `<a>` carrying `data-inertia` and forwarding every other prop, so
 * `lensNote`'s own clear link stays inspectable without pulling in Inertia's
 * router.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@inertiajs/react', () => ({
  Link: ({
    href,
    className,
    children,
    preserveState: _preserveState,
    ...rest
  }: {
    href: string;
    className?: string;
    children: React.ReactNode;
    preserveState?: boolean;
  }) => (
    <a href={href} className={className} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

import type { ActivityTab } from '@piju/ui/components/app/index';
import {
  MinePickerGroupProvider,
  useMinePickerGroup,
  type MinePickerId,
} from '@piju/ui/components/app/mine/MinePickerGroup';
import { Toolbar, type MineLensNote, type ToolbarProps } from '../Toolbar';

function baseTabs(): { label: string; items: ActivityTab[] } {
  return {
    label: 'View',
    items: [
      { key: 'list', glyph: 'fas fa-list', label: 'List', href: '/mine?view=list', current: false, inertia: true },
      { key: 'board', glyph: 'fas fa-table-columns', label: 'Board', href: '/mine', current: true, inertia: true },
    ],
  };
}

function baseProps(overrides: Partial<ToolbarProps> = {}): ToolbarProps {
  return {
    tabs: baseTabs(),
    lensNote: null,
    ...overrides,
  };
}

describe('the row itself', () => {
  it('draws the view switch and the mandatory break', () => {
    const { container } = render(<Toolbar {...baseProps()} />);

    expect(screen.getByTestId('mine-toolbar')).toBeTruthy();
    // `getByTestId` — this suite is not re-testing `ViewSwitch` itself.
    expect(screen.getByTestId('view-switch')).toBeTruthy();
    expect(container.querySelector('.tasks-toolbar-break')).toBeTruthy();
  });

  it('draws no workspace lens note when lensNote is null', () => {
    render(<Toolbar {...baseProps({ lensNote: null })} />);

    expect(screen.queryByTestId('mine-workspace-lens')).toBeNull();
  });

  it('draws the lens note and its clear link when supplied', () => {
    const lensNote: MineLensNote = {
      text: 'Looking at Acme only.',
      clear: { label: 'Show every workspace', href: '/mine?workspace=all' },
    };

    render(<Toolbar {...baseProps({ lensNote })} />);

    expect(screen.getByText('Looking at Acme only.')).toBeTruthy();

    const clear = screen.getByTestId('mine-workspace-lens-clear');

    expect(clear.getAttribute('href')).toBe('/mine?workspace=all');
  });
});

// ── The view-tool slot — N13, grown in the stage 3 fix round ─────────────

describe('the view-tool slot (N13)', () => {
  it('is ALWAYS in the document, carrying data-mine-view-tool-slot, even when viewTool is not passed', () => {
    render(<Toolbar {...baseProps()} />);

    const slot = screen.getByTestId('mine-view-tool-slot');

    expect(slot).toBeTruthy();
    expect(slot.hasAttribute('data-mine-view-tool-slot')).toBe(true);
  });

  it('draws empty — no visible content — when viewTool is absent', () => {
    render(<Toolbar {...baseProps()} />);

    expect(screen.getByTestId('mine-view-tool-slot').textContent).toBe('');
  });

  it('draws viewTool inside the slot when supplied', () => {
    render(<Toolbar {...baseProps({ viewTool: <span data-testid="stand-in-view-tool">Card details</span> })} />);

    const slot = screen.getByTestId('mine-view-tool-slot');

    expect(slot.textContent).toBe('Card details');
    expect(screen.getByTestId('stand-in-view-tool')).toBeTruthy();
  });

  it('sits after the break, inside .tasks-toolbar — the break must still be what forces the second line', () => {
    const { container } = render(<Toolbar {...baseProps({ viewTool: <span>tool</span> })} />);

    const toolbar = container.querySelector('.tasks-toolbar');
    const children = toolbar === null ? [] : Array.from(toolbar.children);
    const breakIndex = children.findIndex((child) => child.className === 'tasks-toolbar-break');
    const slotIndex = children.findIndex((child) => child.hasAttribute('data-mine-view-tool-slot'));

    expect(breakIndex).toBeGreaterThanOrEqual(0);
    expect(slotIndex).toBeGreaterThan(breakIndex);
  });

  it('the slot node is the ONLY thing carrying the marker — one board, one slot', () => {
    const { container } = render(<Toolbar {...baseProps({ viewTool: <span>tool</span> })} />);

    expect(container.querySelectorAll('[data-mine-view-tool-slot]').length).toBe(1);
  });
});

// ── Stage 6 — the two new slots (§2.2): pickers between the break and the
// view-tool slot, search after it. Both are optional and draw nothing when
// absent, same as viewTool always has. ───────────────────────────────────

describe('pickers and search — the two new slots (stage 6)', () => {
  it('renders pickers between the break and the view-tool slot', () => {
    const { container } = render(
      <Toolbar {...baseProps({ pickers: <span data-testid="stand-in-pickers">pickers</span> })} />
    );

    const toolbar = container.querySelector('.tasks-toolbar');
    const children = toolbar === null ? [] : Array.from(toolbar.children);
    const breakIndex = children.findIndex((child) => child.className === 'tasks-toolbar-break');
    const pickersIndex = children.findIndex((child) => child.contains(screen.getByTestId('stand-in-pickers')));
    const slotIndex = children.findIndex((child) => child.hasAttribute('data-mine-view-tool-slot'));

    expect(breakIndex).toBeGreaterThanOrEqual(0);
    expect(pickersIndex).toBeGreaterThan(breakIndex);
    expect(slotIndex).toBeGreaterThan(pickersIndex);
  });

  it('renders search after the view-tool slot', () => {
    const { container } = render(
      <Toolbar {...baseProps({ search: <span data-testid="stand-in-search">search</span> })} />
    );

    const toolbar = container.querySelector('.tasks-toolbar');
    const children = toolbar === null ? [] : Array.from(toolbar.children);
    const slotIndex = children.findIndex((child) => child.hasAttribute('data-mine-view-tool-slot'));
    const searchIndex = children.findIndex((child) => child.contains(screen.getByTestId('stand-in-search')));

    expect(slotIndex).toBeGreaterThanOrEqual(0);
    expect(searchIndex).toBeGreaterThan(slotIndex);
  });

  it('draws neither slot when the props are absent, same as before this batch', () => {
    render(<Toolbar {...baseProps()} />);

    expect(screen.queryByTestId('stand-in-pickers')).toBeNull();
    expect(screen.queryByTestId('stand-in-search')).toBeNull();
  });
});

// ── Stage 6 — `useMinePickerEscape` is called from here, since `Toolbar` is
// the one component guaranteed to render inside `Mine.tsx`'s
// `<MinePickerGroupProvider>` for as long as the toolbar itself is on
// screen. A stand-in picker rendered through the new `pickers` prop proves
// the wiring reaches whatever B2–B5 put there, not just this file's own
// markup. ──────────────────────────────────────────────────────────────

function StandInPicker({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <div className="tasks-picker tasks-stand-in-menu">
      <button
        data-testid="stand-in-trigger"
        ref={(node) => group?.register(id, node)}
        onClick={() => group?.toggle(id)}
      >
        trigger
      </button>

      {group?.isOpen(id) === true && (
        <div data-picker-panel={id} data-testid="stand-in-panel">
          <button data-testid="stand-in-row">row</button>
        </div>
      )}
    </div>
  );
}

describe('the Escape coordinator (useMinePickerEscape) is wired up here', () => {
  it('Escape, pressed inside an open picker rendered through the pickers prop, closes it and refocuses its trigger', () => {
    render(
      <MinePickerGroupProvider>
        <Toolbar {...baseProps({ pickers: <StandInPicker id="tasks-filters-btn" /> })} />
      </MinePickerGroupProvider>
    );

    const trigger = screen.getByTestId('stand-in-trigger');

    fireEvent.click(trigger);

    const row = screen.getByTestId('stand-in-row');

    row.focus();
    fireEvent.keyDown(row, { key: 'Escape' });

    expect(screen.queryByTestId('stand-in-panel')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('without a provider, Toolbar renders exactly as before this batch — no throw, no listener needed', () => {
    expect(() => render(<Toolbar {...baseProps()} />)).not.toThrow();
  });
});
