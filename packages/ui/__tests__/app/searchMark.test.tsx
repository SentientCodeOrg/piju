/**
 * The search mark (dev-docs/2026-09-30-notes-improvements.md D6): a list row
 * and a search result draw the first folded match of the query bold on a tint
 * — as text, never as markup.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NoteListRow, type NoteListRowShape } from '../../components/app/NoteListRow';
import { NoteRow, type ResultRow } from '../../components/app/NoteRow';

const icon = (glyph: string): React.ReactNode => <span data-testid={`icon:${glyph}`} aria-hidden />;

const listRow = (over: Partial<NoteListRowShape> = {}): NoteListRowShape => ({
  id: 7, title: 'Trip', snippet: '…we met at the Café at noon…', when: '05/09/2026', editedBy: null,
  pinned: false, shared: false, current: false, href: '/notes?note=7', openHref: '/notes/7/open',
  workspace: null, folderId: null, offers: null, draggable: false, labels: [], ...over,
});

const marks = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-search-mark]')).map((node) => node.textContent);

describe('NoteListRow', () => {
  it('marks the first folded match in the snippet and the title', () => {
    const { container } = render(
      <NoteListRow row={listRow({ title: 'Café notes' })} query="cafe" menuLabel={null} icon={icon} onRowMenu={vi.fn()} />,
    );

    expect(marks(container)).toEqual(['Café', 'Café']);
    expect(container.textContent).toContain('…we met at the Café at noon…');
  });

  it('draws no mark without a query or a match', () => {
    expect(marks(render(<NoteListRow row={listRow()} menuLabel={null} icon={icon} onRowMenu={vi.fn()} />).container)).toEqual([]);
    expect(marks(render(<NoteListRow row={listRow()} query="zzz" menuLabel={null} icon={icon} onRowMenu={vi.fn()} />).container)).toEqual([]);
  });

  it('draws markup in a note as text', () => {
    const { container } = render(
      <NoteListRow row={listRow({ snippet: '<img src=x onerror=alert(1)> café' })} query="cafe" menuLabel={null} icon={icon} onRowMenu={vi.fn()} />,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)> café');
    expect(marks(container)).toEqual(['café']);
  });
});

describe('NoteRow (a search result)', () => {
  it('marks a note result', () => {
    const result: ResultRow = {
      id: 3, kind: 'note', kindLabel: 'Note', kindGlyph: 'fas fa-note-sticky', title: 'Trip', pinned: false,
      second: { text: '…the crème brûlée…', glyph: null }, where: { name: 'Ops', workspace: null },
      href: '/notes/3/open', download: false, offers: 'pin postit',
    };
    const { container } = render(<NoteRow row={result} query="creme brulee" menuLabel={null} icon={icon} onRowMenu={vi.fn()} />);

    expect(marks(container)).toEqual(['crème brûlée']);
  });
});
