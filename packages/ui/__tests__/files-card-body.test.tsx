/**
 * `FilesCardBody` — "Latest files". Rows carry the server's own preview/task
 * hrefs unchanged. Props are `FilesCardBodyProps` — the narrow subset of the
 * web's `HomeCardComponentProps` this card actually reads; see
 * `FilesCardBody.tsx`'s own docblock on why it no longer imports the wide,
 * web-only type.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FilesCardBody, type FilesCardBodyProps, type FilesCardShape } from '../components/app/home/cards/FilesCardBody';
import type { HomeFileRowShape } from '../components/app/home/HomeFileRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<HomeFileRowShape> = {}): HomeFileRowShape {
  return {
    id: 5,
    name: 'contract.pdf',
    sizeBytes: 20480,
    previewKind: 'pdf',
    openHref: '/attachments/5',
    taskHref: '/items/9/open',
    href: '/attachments/5/preview',
    taskTitle: 'Sign the contract',
    by: 'Alex',
    when: '2 days ago',
    ...overrides,
  };
}

function card(overrides: Partial<FilesCardShape> = {}): FilesCardShape {
  return {
    rows: [row()],
    empty: 'No files',
    showMore: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<FilesCardBodyProps> = {}): FilesCardBodyProps {
  return {
    card: card(),
    revealed: false,
    onReveal: vi.fn(),
    icon,
    rowMenuLabel: 'Row menu',
    onOpenFile: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'files',
    ...overrides,
  };
}

function draw(overrides: Partial<FilesCardBodyProps> = {}) {
  return render(<FilesCardBody {...defaultProps(overrides)} />);
}

describe('the rows', () => {
  it('draws the name and the task title from the row unchanged', () => {
    draw();

    expect(screen.getByText('contract.pdf')).toBeTruthy();
    expect(screen.getByText('Sign the contract')).toBeTruthy();
  });

  it('onOpenFile fires with the file id on a plain click', () => {
    const onOpenFile = vi.fn();

    draw({ onOpenFile });

    fireEvent.click(screen.getByText('contract.pdf'));
    expect(onOpenFile).toHaveBeenCalledWith(5, '5');
  });

  it('the href is the preview route when previewKind is set', () => {
    const { container } = draw({ card: card({ rows: [row({ href: '/attachments/5/preview', previewKind: 'pdf' })] }) });

    expect(container.querySelector('a[href="/attachments/5/preview"]')).toBeTruthy();
  });

  it('the href falls back to the task when previewKind is null', () => {
    const { container } = draw({ card: card({ rows: [row({ href: '/items/9/open', previewKind: null })] }) });

    expect(container.querySelector('a[href="/items/9/open"]')).toBeTruthy();
  });
});

describe('the empty state', () => {
  it('draws the sentence with no rows', () => {
    draw({ card: card({ rows: [], empty: 'No files' }) });

    expect(screen.getByText('No files')).toBeTruthy();
  });
});

describe('show more', () => {
  it('reveals on press', () => {
    const rows = [row({ id: 1, name: 'One' }), row({ id: 2, name: 'Two' }), row({ id: 3, name: 'Three' }), row({ id: 4, name: 'Four' })];
    const onReveal = vi.fn();

    draw({ card: card({ rows, showMore: { text: 'Show 1 more', from: 3 } }), revealed: false, onReveal });

    expect(screen.queryByText('Four')).toBeNull();
    fireEvent.click(screen.getByText('Show 1 more'));
    expect(onReveal).toHaveBeenCalledTimes(1);
  });
});

/**
 * ⚠️ TWO ROWS, ONE NUMERIC id — the phone's own case, which the web's
 * single-tenant page could never produce. `homeFiles()` aggregates every
 * workspace this device holds, so two attachments can share an id; `rowKey`
 * is what a client fills to tell them apart, and the web (whose ids are
 * already unique on the page) leaves it out.
 */
describe('two workspaces, one numeric id', () => {
  const gala = () => row({ id: 6, rowKey: '7:6', name: 'Gala brief.pdf' });
  const studio = () => row({ id: 6, rowKey: '8:6', name: 'Studio brief.pdf' });

  it('gives each row its own testID rather than one shared identifier', () => {
    draw({ card: card({ rows: [gala(), studio()] }) });

    expect(screen.getByTestId('files-row-7:6')).toBeTruthy();
    expect(screen.getByTestId('files-row-8:6')).toBeTruthy();
  });

  it('tells the container WHICH row was pressed, not merely its id', () => {
    const onOpenFile = vi.fn();

    draw({ card: card({ rows: [gala(), studio()] }), onOpenFile });

    fireEvent.click(screen.getByText('Studio brief.pdf'));
    expect(onOpenFile).toHaveBeenCalledWith(6, '8:6');
  });

  it('keeps a row on its own node when a newer row arrives at the top', () => {
    const rows = [gala(), studio()];
    const { rerender } = draw({ card: card({ rows }) });
    const before = screen.getByText('Gala brief.pdf').closest('[data-file-row]');

    rerender(<FilesCardBody {...defaultProps({ card: card({ rows: [row({ id: 9, rowKey: '7:9', name: 'Fresh.pdf' }), ...rows] }) })} />);

    expect(screen.getByText('Gala brief.pdf').closest('[data-file-row]')).toBe(before);
  });
});

describe('the workspace a row belongs to', () => {
  it('draws it as its own meta part where the client supplies one', () => {
    draw({ card: card({ rows: [row({ workspace: 'Gala' })] }) });

    expect(screen.getByText('Gala')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-building')).toBeTruthy();
    expect(screen.queryByText(/◇/)).toBeNull();
  });

  it('hands the client\'s workspace mark to its rows, glyph and name in place of the diamond', () => {
    draw({ card: card({ rows: [row({ workspace: 'Gala' })] }), workspaceMark: { glyph: <span data-testid="ws-glyph" />, label: 'Workspace' } });

    expect(screen.getByTestId('ws-glyph')).toBeTruthy();
    expect(screen.getByLabelText('Workspace: Gala')).toBeTruthy();
    expect(screen.queryByText(/◇/)).toBeNull();
  });

  it('draws none where there is none — the web sends no workspace at all', () => {
    draw({ card: card({ rows: [row()] }) });

    expect(screen.queryByText(/◇/)).toBeNull();
  });
});
