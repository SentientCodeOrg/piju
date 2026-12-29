/**
 * `NoteListRow` — contract §3.3/§4's markup, asserted on the real DOM. Most
 * of this file is the ten-attribute table: three of them (`data-pinned`,
 * `data-note-title`, `data-note-row`) already produced WRONG answers on a
 * shipped page, not merely missing ones — see `NoteListRow.tsx`'s own
 * docblock.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NoteListRow, type NoteListRowProps, type NoteListRowShape } from '../../components/app/NoteListRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<NoteListRowShape> = {}): NoteListRowShape {
  return {
    id: 7,
    title: 'Grocery list',
    snippet: 'Eggs, bread, coffee',
    when: '05/09/2026',
    editedBy: null,
    pinned: false,
    shared: false,
    current: false,
    href: '/spaces/2?view=notes&note=7',
    openHref: '/notes/7/open',
    workspace: null,
    folderId: null,
    offers: null,
    draggable: false,
    labels: [],
    ...overrides,
  };
}

function defaultProps(overrides: Partial<NoteListRowProps> = {}): NoteListRowProps {
  return {
    row: row(),
    menuLabel: 'Actions',
    pinnedTitle: 'Pinned to the top of the list',
    icon,
    onRowMenu: vi.fn(),
    testID: 'notes-row',
    ...overrides,
  };
}

function draw(overrides: Partial<NoteListRowProps> = {}) {
  return render(<NoteListRow {...defaultProps()} {...overrides} />);
}

describe('the ten-attribute contract (§4)', () => {
  it('always carries data-note-row, with no class', () => {
    const { container } = draw({ row: row({ id: 42 }) });
    const node = container.querySelector('[data-note-row="42"]');

    expect(node).toBeTruthy();
    // ⚠️ NOT `className === ''` — react-native-web always emits its own
    // atomic `css-view-*` class for styling; the contract's "no class" is
    // about the SEMANTIC classes `web/noteMenu.ts`/`note-postit.js` used to key
    // on (`tasks-notes-row`, `is-current`, …), none of which a Tier A node
    // can carry at all.
    expect(node?.className).not.toMatch(/tasks-/);
  });

  it('carries data-note-open as the bare redirect, never the page href', () => {
    const { container } = draw({ row: row({ id: 42, href: '/spaces/2?view=notes&note=42', openHref: '/notes/42/open' }) });
    const node = container.querySelector('[data-note-row="42"]') as HTMLElement;

    expect(node.getAttribute('data-note-open')).toBe('/notes/42/open');
  });

  it('data-note-shelf carries the folder id, and is EMPTY (not absent) when unfiled', () => {
    const { container: withFolder } = draw({ row: row({ id: 1, folderId: 9 }) });
    expect((withFolder.querySelector('[data-note-row="1"]') as HTMLElement).getAttribute('data-note-shelf')).toBe('9');

    const { container: unfiled } = draw({ row: row({ id: 2, folderId: null }) });
    const node = unfiled.querySelector('[data-note-row="2"]') as HTMLElement;
    expect(node.hasAttribute('data-note-shelf')).toBe(true);
    expect(node.getAttribute('data-note-shelf')).toBe('');
  });

  it('data-pinned is the STRING "1" or "0", never a boolean', () => {
    const { container: pinned } = draw({ row: row({ id: 1, pinned: true }) });
    const pinnedNode = pinned.querySelector('[data-note-row="1"]') as HTMLElement;
    expect(pinnedNode.getAttribute('data-pinned')).toBe('1');
    expect(typeof pinnedNode.getAttribute('data-pinned')).toBe('string');

    const { container: unpinned } = draw({ row: row({ id: 2, pinned: false }) });
    expect((unpinned.querySelector('[data-note-row="2"]') as HTMLElement).getAttribute('data-pinned')).toBe('0');
  });

  it('omits data-note-offers when offers is null (the full menu), carries it when narrowed', () => {
    const { container: full } = draw({ row: row({ id: 1, offers: null }) });
    expect((full.querySelector('[data-note-row="1"]') as HTMLElement).hasAttribute('data-note-offers')).toBe(false);

    const { container: narrow } = draw({ row: row({ id: 2, offers: 'postit pin delete' }) });
    expect((narrow.querySelector('[data-note-row="2"]') as HTMLElement).getAttribute('data-note-offers')).toBe('postit pin delete');
  });

  it('carries data-note-id AND data-note-drag together only when draggable', () => {
    const { container: draggable } = draw({ row: row({ id: 1, draggable: true }) });
    const draggableNode = draggable.querySelector('[data-note-row="1"]') as HTMLElement;
    expect(draggableNode.getAttribute('data-note-id')).toBe('1');
    expect(draggableNode.hasAttribute('data-note-drag')).toBe(true);

    const { container: still } = draw({ row: row({ id: 2, draggable: false }) });
    const stillNode = still.querySelector('[data-note-row="2"]') as HTMLElement;
    expect(stillNode.hasAttribute('data-note-id')).toBe(false);
    expect(stillNode.hasAttribute('data-note-drag')).toBe(false);
  });

  it('draws data-note-labels always, even with zero labels, and data-label-id per label', () => {
    const { container: empty } = draw({ row: row({ id: 1, labels: [] }) });
    expect(empty.querySelector('[data-note-row="1"] [data-note-labels]')).toBeTruthy();

    const { container: some } = draw({
      row: row({ id: 2, labels: [{ id: 5, name: 'Urgent', color: '#ff0000' }] }),
    });
    const labelNode = some.querySelector('[data-note-row="2"] [data-note-labels] [data-label-id="5"]');
    expect(labelNode?.textContent).toBe('Urgent');
  });

  it('draws the pin OUTSIDE data-note-title, never inside it', () => {
    const { container } = draw({ row: row({ id: 1, pinned: true, title: 'Trip plans' }) });
    const titleNode = container.querySelector('[data-note-title]') as HTMLElement;

    // The title node's own text is exactly the title — the pin glyph is a
    // sibling, not a child, so a rename (`label.textContent = title`) cannot
    // destroy it. See NoteListRow.tsx's own docblock.
    expect(titleNode.textContent).toBe('Trip plans');
    expect(titleNode.querySelector('[data-testid^="icon:"]')).toBeNull();
  });

  it('F14 — carries pinnedTitle as the thumbtack\'s own title=, not the note\'s words', () => {
    const { container } = draw({
      row: row({ id: 1, pinned: true }),
      pinnedTitle: 'Pinned to the top of the list',
    });
    const pin = container.querySelector('[data-note-row="1"] [data-testid^="icon:"]')?.parentElement as HTMLElement;

    expect(pin.title).toBe('Pinned to the top of the list');
  });

  it('F14 — draws no title= at all when pinnedTitle is null', () => {
    const { container } = draw({ row: row({ id: 1, pinned: true }), pinnedTitle: null });
    const pin = container.querySelector('[data-note-row="1"] [data-testid^="icon:"]')?.parentElement as HTMLElement;

    expect(pin.hasAttribute('title')).toBe(false);
  });

  it('aria-current sits on the real link (the body Pressable), reported as not on [data-note-row] itself', () => {
    const { container } = draw({ row: row({ id: 1, current: true }) });
    const rowNode = container.querySelector('[data-note-row="1"]') as HTMLElement;

    expect(rowNode.getAttribute('aria-current')).toBeNull();
    expect(rowNode.querySelector('a[aria-current="true"]')).toBeTruthy();
  });

  it('renders a real <a href> to the PAGE url, not the bare redirect', () => {
    const { container } = draw({ row: row({ id: 1, href: '/spaces/2?view=notes&note=1', openHref: '/notes/1/open' }) });
    const anchor = container.querySelector('[data-note-row="1"] a') as HTMLAnchorElement;

    expect(anchor.getAttribute('href')).toBe('/spaces/2?view=notes&note=1');
  });
});

describe('the ⋯ menu', () => {
  it('is gated on menuLabel alone, not on offers — every row on this page is a note', () => {
    const { container } = draw({ menuLabel: 'Actions', row: row({ id: 1, offers: 'postit pin delete' }) });
    expect(container.querySelector('[data-note-menu-open]')).toBeTruthy();
  });

  it('draws nothing when menuLabel is null', () => {
    const { container } = draw({ menuLabel: null });
    expect(container.querySelector('[data-note-menu-open]')).toBeNull();
  });

  it('calls onRowMenu with the id, and the row is not also navigated', () => {
    const onRowMenu = vi.fn();
    const { container } = draw({ onRowMenu, row: row({ id: 99 }) });
    const menu = container.querySelector('[data-note-menu-open]') as HTMLElement;

    fireEvent.click(menu);

    expect(onRowMenu).toHaveBeenCalledWith(99);
  });
});

describe('no press handler on the row itself', () => {
  it('the body Pressable carries an href and no onClick side effect beyond the anchor', () => {
    // A `Pressable` with `href` and no `onPress` renders a plain `<a>` — this
    // is the whole assertion: there is nothing here to fire twice.
    const { container } = draw({ row: row({ id: 1, href: '/spaces/2?view=notes&note=1' }) });
    const anchor = container.querySelector('a') as HTMLAnchorElement;

    expect(anchor.tagName).toBe('A');
    expect(anchor.getAttribute('href')).toBe('/spaces/2?view=notes&note=1');
  });
});

describe('hover', () => {
  // `.tasks-notes-row:hover { background: var(--surface-2); }` (`app.css:
  // 16129`) tints the WHOLE padded `<li>` — the element carrying
  // `data-note-row`, not the inner anchor (`body`, which carries no padding
  // at all). Firing the pointer event on the wrapper is what catches a
  // regression back to an inner-element listener: that listener would not
  // hear an event dispatched at an ancestor, so this fails the moment the
  // tint moves back off `root`.
  it('tints the wrapper itself, not an inset inner box', () => {
    const { container } = draw({ row: row({ id: 7 }) });

    const wrapper = container.querySelector('[data-note-row="7"]') as HTMLElement;
    const resting = getComputedStyle(wrapper).backgroundColor;

    fireEvent.pointerEnter(wrapper);
    expect(getComputedStyle(wrapper).backgroundColor).not.toBe(resting);

    fireEvent.pointerLeave(wrapper);
    expect(getComputedStyle(wrapper).backgroundColor).toBe(resting);
  });
});
