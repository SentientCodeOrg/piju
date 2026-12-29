/**
 * `HomeNoteRow` — the front page's notes card. Most of this file pins the
 * attributes `web/noteMenu.ts`/`note-postit.js` need, per this row's own
 * docblock — `data-pinned` shipped wrong once already on a different page.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { HomeNoteRow, type HomeNoteRowProps, type HomeNoteRowShape } from '../../../components/app/home/HomeNoteRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<HomeNoteRowShape> = {}): HomeNoteRowShape {
  return {
    id: 5,
    title: 'Kickoff notes',
    pinned: false,
    href: '/notes/5/open',
    openHref: '/notes/5/open',
    offers: 'pin postit',
    where: 'Marketing',
    by: 'Dana',
    when: 'yesterday',
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HomeNoteRowProps> = {}): HomeNoteRowProps {
  return {
    row: row(),
    menuLabel: 'Row menu',
    icon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'note',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeNoteRowProps> = {}) {
  return render(<HomeNoteRow {...defaultProps(overrides)} />);
}

describe('§10.2 — the attributes', () => {
  it('carries data-note-row="{id}" (the value, not bare), data-note-open, data-note-offers="pin postit"', () => {
    const { container } = draw({ row: row({ id: 5, openHref: '/notes/5/open' }) });

    const wrapper = container.querySelector('[data-note-row="5"]') as HTMLElement;

    expect(wrapper).toBeTruthy();
    expect(wrapper.getAttribute('data-note-open')).toBe('/notes/5/open');
    expect(wrapper.getAttribute('data-note-offers')).toBe('pin postit');
  });

  it('carries data-pinned="1" when pinned and "0" when not — the string, not a class', () => {
    const { container: pinned, unmount } = draw({ row: row({ pinned: true }) });

    expect((pinned.querySelector('[data-note-row]') as HTMLElement).getAttribute('data-pinned')).toBe('1');
    unmount();

    const { container: unpinned } = draw({ row: row({ pinned: false }) });

    expect((unpinned.querySelector('[data-note-row]') as HTMLElement).getAttribute('data-pinned')).toBe('0');
  });

  it('the title carries data-note-title, bare, so note-postit.js can rename it live', () => {
    const { container } = draw();

    const title = container.querySelector('[data-note-title]') as HTMLElement;

    expect(title).toBeTruthy();
    expect(title.textContent).toBe('Kickoff notes');
  });

  it('the anchor carries data-postit-note="{id}" and bare data-menu-through', () => {
    const { container } = draw({ row: row({ id: 5, href: '/notes/5/open' }) });

    const anchor = container.querySelector('a[href="/notes/5/open"]') as HTMLAnchorElement;

    expect(anchor.getAttribute('data-postit-note')).toBe('5');
    expect(anchor.hasAttribute('data-menu-through')).toBe(true);
  });

  it('the ⋯ carries data-note-menu-open and fires onRowMenu with the id', () => {
    const onRowMenu = vi.fn();

    draw({ row: row({ id: 5 }), onRowMenu });

    const menu = document.querySelector('[data-note-menu-open]') as HTMLElement;

    expect(menu).toBeTruthy();
    fireEvent.click(menu);
    expect(onRowMenu).toHaveBeenCalledWith(5);
  });
});

describe('the pin glyph', () => {
  it('is drawn only when pinned', () => {
    const { unmount } = draw({ row: row({ pinned: false }) });

    expect(screen.queryByTestId('icon:fas fa-thumbtack')).toBeNull();
    unmount();

    draw({ row: row({ pinned: true }) });
    expect(screen.getByTestId('icon:fas fa-thumbtack')).toBeTruthy();
  });
});

describe('the open press', () => {
  it('calls onOpen with the id', () => {
    const onOpen = vi.fn();

    draw({ row: row({ id: 5 }), onOpen });

    fireEvent.click(screen.getByText('Kickoff notes'));
    expect(onOpen).toHaveBeenCalledWith(5);
  });
});
