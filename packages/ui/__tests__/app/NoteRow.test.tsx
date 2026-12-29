/**
 * `NoteRow` — one component drawing two kinds of result. Most of this file is
 * §5.5's other markup contract: the note wrapper keeps `data-note-row`,
 * `data-note-open`, `data-note-offers`, and its ⋯ keeps `data-note-menu-open`
 * — `web/noteMenu.ts` binds all four by attribute — while a FILE row carries
 * none of them and no menu at all.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NoteRow, type NoteRowProps, type ResultRow } from '../../components/app/NoteRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function noteRow(overrides: Partial<ResultRow> = {}): ResultRow {
  return {
    id: 15,
    kind: 'note',
    kindLabel: 'Note',
    kindGlyph: 'fas fa-note-sticky',
    title: 'Kickoff notes',
    pinned: false,
    second: { text: 'Agreed to ship by Friday…', glyph: null },
    where: { name: 'Marketing', workspace: null },
    href: '/notes/15/open',
    download: false,
    offers: 'pin postit',
    ...overrides,
  };
}

function fileRow(overrides: Partial<ResultRow> = {}): ResultRow {
  return {
    id: 88,
    kind: 'file',
    kindLabel: 'File',
    kindGlyph: 'fas fa-paperclip',
    title: 'invoice.pdf',
    pinned: false,
    second: { text: 'Pay the printer', glyph: 'fas fa-list-check' },
    where: { name: 'Marketing', workspace: null },
    href: '/attachments/88',
    download: true,
    offers: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<NoteRowProps> = {}): NoteRowProps {
  return {
    row: noteRow(),
    menuLabel: 'Actions',
    icon,
    onRowMenu: vi.fn(),
    testID: 'search-row',
    ...overrides,
  };
}

function draw(overrides: Partial<NoteRowProps> = {}) {
  return render(<NoteRow {...defaultProps()} {...overrides} />);
}

describe('a note — the wrapper markup contract', () => {
  it('carries data-note-row, data-note-open and data-note-offers on the wrapper', () => {
    const { container } = draw({ row: noteRow({ id: 15, href: '/notes/15/open', offers: 'pin postit' }) });

    const wrapper = container.querySelector('[data-note-row]') as HTMLElement;

    expect(wrapper).toBeTruthy();
    expect(wrapper.getAttribute('data-note-row')).toBe('15');
    expect(wrapper.getAttribute('data-note-open')).toBe('/notes/15/open');
    expect(wrapper.getAttribute('data-note-offers')).toBe('pin postit');
  });

  it('carries data-pinned as the string "1"/"0" — web/noteMenu.ts read the thumbtack CLASS, which a Tier A row has not got', () => {
    const { container: loose, unmount } = draw({ row: noteRow({ pinned: false }) });

    expect((loose.querySelector('[data-note-row]') as HTMLElement).getAttribute('data-pinned')).toBe('0');
    unmount();

    const { container: pinned } = draw({ row: noteRow({ pinned: true }) });

    // Without this a pinned note was offered "Pin to the top", re-pinned, and
    // could not be unpinned from this page by any route.
    expect((pinned.querySelector('[data-note-row]') as HTMLElement).getAttribute('data-pinned')).toBe('1');
  });

  it('names the heading with [data-note-title], holding the words and nothing else', () => {
    const { container } = draw({ row: noteRow({ pinned: true, title: 'Kickoff notes' }) });

    const named = container.querySelector('[data-note-title]') as HTMLElement;

    expect(named).toBeTruthy();
    // ⚠️ THE WORDS ONLY, AND THE PIN OUTSIDE IT. `note-postit.js`'s `named()`
    // renames a row with `label.textContent = title`, which destroys every
    // child of what it is handed; Blade puts the thumbtack back BY CLASS and a
    // Tier A pin has none. A node whose only child is a text node survives
    // that rename with the pin — and React's own element children — intact.
    expect(named.textContent).toBe('Kickoff notes');
    expect(named.querySelector('[data-testid="icon:fas fa-thumbtack"]')).toBeNull();
    expect(container.querySelector('[data-testid="icon:fas fa-thumbtack"]')).toBeTruthy();
  });

  it('carries data-menu-through on the anchor, distinct from the wrapper', () => {
    const { container } = draw();

    expect(container.querySelector('[data-menu-through]')).toBeTruthy();
  });

  it('carries data-note-menu-open on the ⋯, and only the ⋯', () => {
    const { container } = draw();

    const menuButtons = container.querySelectorAll('[data-note-menu-open]');

    expect(menuButtons.length).toBe(1);
    expect(menuButtons[0].hasAttribute('data-note-row')).toBe(false);
  });

  it('draws no menu at all when menuLabel is null, even though offers is not', () => {
    const { container } = draw({ menuLabel: null });

    expect(container.querySelector('[data-note-menu-open]')).toBeNull();
  });
});

describe('a file — no note-menu attributes anywhere, and no menu button', () => {
  it('carries none of data-note-row / data-note-open / data-note-offers / data-note-menu-open / data-pinned', () => {
    const { container } = draw({ row: fileRow() });

    expect(container.querySelector('[data-note-row]')).toBeNull();
    expect(container.querySelector('[data-note-open]')).toBeNull();
    expect(container.querySelector('[data-note-offers]')).toBeNull();
    expect(container.querySelector('[data-note-menu-open]')).toBeNull();
    expect(container.querySelector('[data-pinned]')).toBeNull();
  });

  it('carries no data-menu-through either — only a note wraps its own anchor for the right-click menu', () => {
    const { container } = draw({ row: fileRow() });

    expect(container.querySelector('[data-menu-through]')).toBeNull();
  });

  it('draws its second line unconditionally — attachments.task_id is NOT NULL, so there is no "no task" state', () => {
    draw({ row: fileRow({ second: { text: 'Pay the printer', glyph: 'fas fa-list-check' } }) });

    expect(screen.getByText('Pay the printer')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-list-check')).toBeTruthy();
  });
});

describe('the download flag', () => {
  it('carries hrefAttrs.download only on a file', () => {
    const { container: notes } = draw({ row: noteRow() });
    const { container: files } = draw({ row: fileRow() });

    const noteAnchor = notes.querySelector('a[href="/notes/15/open"]') as HTMLAnchorElement;
    const fileAnchor = files.querySelector('a[href="/attachments/88"]') as HTMLAnchorElement;

    expect(noteAnchor.hasAttribute('download')).toBe(false);
    expect(fileAnchor.hasAttribute('download')).toBe(true);
  });
});

describe('the press', () => {
  /**
   * ⚠️ THE ANCHOR IS THE WHOLE ACT, AND `onOpen` IS NOT WIRED TO IT. Pairing
   * `href` with an `onPress` to the same place ran BOTH — react-native-web
   * never `preventDefault()`s the anchor — so a file row downloaded twice
   * (`invoice.pdf` and `invoice (1).pdf`) and a ⌘-click opened the new tab AND
   * navigated the tab it was leaving. Measured in a browser.
   */
  it('navigates by the href alone, calling nothing, on a note and on a file', () => {
    const onOpen = vi.fn();

    const { container: notes, unmount } = draw({ row: noteRow(), onOpen });

    expect((notes.querySelector('a[href="/notes/15/open"]') as HTMLAnchorElement)).toBeTruthy();
    fireEvent.click(screen.getByTestId('search-row-title-note-15'));
    expect(onOpen).not.toHaveBeenCalled();
    unmount();

    const { container: files } = draw({ row: fileRow(), onOpen });

    expect((files.querySelector('a[href="/attachments/88"]') as HTMLAnchorElement)).toBeTruthy();
    fireEvent.click(screen.getByTestId('search-row-title-file-88'));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('the ⋯ presses to onRowMenu with the notes id — the vanilla listener cannot hear a click inside a Pressable', () => {
    const onRowMenu = vi.fn();

    draw({ row: noteRow({ id: 15 }), onRowMenu });

    fireEvent.click(screen.getByTestId('search-row-menu-15'));
    expect(onRowMenu).toHaveBeenCalledWith(15);
  });
});

describe('the pin glyph', () => {
  it('draws the pin only when pinned', () => {
    const { unmount } = draw({ row: noteRow({ pinned: false }) });

    expect(screen.queryByTestId('icon:fas fa-thumbtack')).toBeNull();
    unmount();

    draw({ row: noteRow({ pinned: true }) });
    expect(screen.getByTestId('icon:fas fa-thumbtack')).toBeTruthy();
  });
});

describe('hover', () => {
  // `.tasks-search-note:hover { background: var(--surface-2); }`
  // (`app.css:17016`) tints the WHOLE padded wrapper — the element carrying
  // `data-note-row` and this row's own padding, not the inner anchor (which
  // carries none). Firing the pointer event on the wrapper itself is what
  // catches a regression back to an inner-element listener: that listener
  // would not hear an event dispatched at an ancestor, so this assertion
  // fails the moment the tint moves back off `root`.
  it('tints the wrapper itself, not an inset inner box', () => {
    draw({ row: noteRow({ id: 15 }) });

    const wrapper = screen.getByTestId('search-row-note-15');
    const resting = getComputedStyle(wrapper).backgroundColor;

    fireEvent.pointerEnter(wrapper);
    expect(getComputedStyle(wrapper).backgroundColor).not.toBe(resting);

    fireEvent.pointerLeave(wrapper);
    expect(getComputedStyle(wrapper).backgroundColor).toBe(resting);
  });
});

describe('testID prefixing', () => {
  it('produces the §4.7 ids from one prefix, the kind and the id', () => {
    const { container } = draw({ testID: 'search-row', row: noteRow({ id: 15 }) });

    expect(container.querySelector('[data-testid="search-row-note-15"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-row-title-note-15"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-row-menu-15"]')).toBeTruthy();
  });

  it('the file variant carries the kind in the row/title id and nothing extra in the menu id (there is no menu id at all — files draw no menu)', () => {
    const { container } = draw({ testID: 'search-row', row: fileRow({ id: 88 }) });

    expect(container.querySelector('[data-testid="search-row-file-88"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-row-title-file-88"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="search-row-menu-88"]')).toBeNull();
  });
});
