/**
 * `HomeFileRow` — the front page's files card.
 *
 * ⚠️ `data-file-row` IS THE WHOLE POINT OF THIS FILE'S FIRST DESCRIBE BLOCK.
 * B3 of the adversarial review found `web/menu/row.ts`'s `FILE_TARGETS` carries
 * no class-less entry at all — without this bare attribute the ⋯ opens
 * nothing, on every row this card ever draws.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { HomeFileRow, type HomeFileRowProps, type HomeFileRowShape } from '../components/app/home/HomeFileRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<HomeFileRowShape> = {}): HomeFileRowShape {
  return {
    id: 11,
    name: 'brief.pdf',
    sizeBytes: 204800,
    previewKind: 'pdf',
    openHref: '/attachments/11',
    taskHref: '/items/9/open',
    href: '/attachments/11/preview',
    taskTitle: 'Write the brief',
    by: 'Dana',
    when: 'yesterday',
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HomeFileRowProps> = {}): HomeFileRowProps {
  return {
    row: row(),
    menuLabel: 'Row menu',
    icon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'file',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeFileRowProps> = {}) {
  return render(<HomeFileRow {...defaultProps(overrides)} />);
}

describe('B3 — data-file-row, without which the ⋯ opens nothing', () => {
  it('the wrapper carries bare data-file-row alongside data-file-id', () => {
    const { container } = draw({ row: row({ id: 11 }) });

    const wrapper = container.querySelector('[data-file-id="11"]') as HTMLElement;

    expect(wrapper.hasAttribute('data-file-row')).toBe(true);
    expect(wrapper.matches('[data-file-row][data-file-id]')).toBe(true);
  });
});

describe('§10.2 — the rest of the attributes', () => {
  it('carries data-file-open, data-file-task, data-file-name, data-file-size', () => {
    const { container } = draw({ row: row({ id: 11, openHref: '/attachments/11', taskHref: '/items/9/open', name: 'brief.pdf', sizeBytes: 204800 }) });

    const wrapper = container.querySelector('[data-file-id="11"]') as HTMLElement;

    expect(wrapper.getAttribute('data-file-open')).toBe('/attachments/11');
    expect(wrapper.getAttribute('data-file-task')).toBe('/items/9/open');
    expect(wrapper.getAttribute('data-file-name')).toBe('brief.pdf');
    expect(wrapper.getAttribute('data-file-size')).toBe('204800');
  });

  it('carries data-file-kind when previewable, and omits it — not empty — when not', () => {
    const { container: previewable, unmount } = draw({ row: row({ previewKind: 'pdf' }) });

    expect((previewable.querySelector('[data-file-id]') as HTMLElement).getAttribute('data-file-kind')).toBe('pdf');
    unmount();

    const { container: unpreviewable } = draw({ row: row({ previewKind: null }) });

    expect((unpreviewable.querySelector('[data-file-id]') as HTMLElement).hasAttribute('data-file-kind')).toBe(false);
  });

  it('omits data-file-task when the file has no task, rather than an empty attribute', () => {
    const { container } = draw({ row: row({ taskHref: null }) });

    expect((container.querySelector('[data-file-id]') as HTMLElement).hasAttribute('data-file-task')).toBe(false);
  });

  it('the anchor carries data-file-preview (bare) only when previewable, and always data-menu-through', () => {
    const { container: previewable, unmount } = draw({ row: row({ previewKind: 'pdf', href: '/attachments/11/preview' }) });
    const previewAnchor = previewable.querySelector('a[href="/attachments/11/preview"]') as HTMLAnchorElement;

    expect(previewAnchor.hasAttribute('data-file-preview')).toBe(true);
    expect(previewAnchor.hasAttribute('data-menu-through')).toBe(true);
    unmount();

    const { container: unpreviewable } = draw({ row: row({ previewKind: null, href: '/items/9/open' }) });
    const taskAnchor = unpreviewable.querySelector('a[href="/items/9/open"]') as HTMLAnchorElement;

    expect(taskAnchor.hasAttribute('data-file-preview')).toBe(false);
    expect(taskAnchor.hasAttribute('data-menu-through')).toBe(true);
  });

  it('the ⋯ carries data-row-menu and fires onRowMenu with the id', () => {
    const onRowMenu = vi.fn();

    draw({ row: row({ id: 11 }), onRowMenu });

    fireEvent.click(document.querySelector('[data-row-menu]') as HTMLElement);
    expect(onRowMenu).toHaveBeenCalledWith(11);
  });
});

describe('the open press', () => {
  it('follows href (preview when previewable, the task otherwise) and calls onOpen', () => {
    const onOpen = vi.fn();

    draw({ row: row({ id: 11 }), onOpen });

    fireEvent.click(screen.getByText('brief.pdf'));
    expect(onOpen).toHaveBeenCalledWith(11, '11');
  });
});

describe('rowKey — the identity a multi-workspace client fills', () => {
  it('builds the testIDs from it, and hands it back with the press', () => {
    const onOpen = vi.fn();

    draw({ row: row({ id: 6, rowKey: '8:6' }), onOpen });

    expect(screen.getByTestId('file-row-8:6')).toBeTruthy();
    fireEvent.click(screen.getByText('brief.pdf'));
    expect(onOpen).toHaveBeenCalledWith(6, '8:6');
  });
});

describe('the workspace mark', () => {
  const workspaceMark = { glyph: <span data-testid="ws-glyph" />, label: 'Workspace' };

  it('draws the glyph and the name, spoken as the workspace, and never the text diamond', () => {
    draw({ row: row({ workspace: 'Gala' }), workspaceMark });

    expect(screen.getByTestId('ws-glyph')).toBeTruthy();
    expect(screen.getByLabelText('Workspace: Gala')).toBeTruthy();
    expect(screen.queryByText(/◇/)).toBeNull();
  });

  it('without a mark it draws the shared building icon and the bare name', () => {
    draw({ row: row({ workspace: 'Gala' }) });

    expect(screen.getByTestId('icon:fas fa-building')).toBeTruthy();
    expect(screen.getByText('Gala')).toBeTruthy();
    expect(screen.queryByText(/◇/)).toBeNull();
  });
});

