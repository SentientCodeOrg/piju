/**
 * `FilesView` — the cabinet: the truncation note, the empty state, and the
 * list. Exercised with props and callbacks only, the way
 * `web/screens/App/Files.tsx` will actually drive it.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FilesView, type FilesLabels, type FilesRow, type FilesViewProps } from '../../components/app/FilesView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function labels(): FilesLabels {
  return {
    layoutGrid: 'Grid',
    layoutList: 'List',
    clear: 'Clear',
  closePanel: 'Close',
    search: 'Search files',
    download: 'Download',
    preview: 'Preview',
  };
}

function file(overrides: Partial<FilesRow> = {}): FilesRow {
  return {
    id: 1,
    name: 'Notes.txt',
    glyph: 'fas fa-file-lines',
    preview: null,
    thumb: false,
    thumbHref: null,
    downloadHref: '/attachments/1',
    taskHref: '/items/1/open',
    taskTitle: 'Write the notes',
    taskDone: false,
    uploader: 'Marta Reyes',
    when: '01/08/2026',
    whenFull: '2026-08-01 09:00',
    size: '4 kB',
    sizeBytes: 4000,
    taskLabel: 'Open task: Write the notes',
    ...overrides,
  };
}

function defaultProps(): FilesViewProps {
  return {
    files: [file()],
    truncated: false,
    truncatedNote: null,
    empty: null,
    labels: labels(),
    layout: 'grid',
    icon,
    onOpen: vi.fn(),
    onNavigate: vi.fn(),
  };
}

function draw(over: Partial<FilesViewProps> = {}) {
  return render(<FilesView {...defaultProps()} {...over} />);
}

describe('the truncation note', () => {
  it('is not drawn when the list did not have to stop', () => {
    draw({ truncated: false, truncatedNote: null });

    expect(screen.queryByTestId('files-truncated')).toBeNull();
  });

  it('prints the finished sentence when it did', () => {
    draw({ truncated: true, truncatedNote: 'Showing the first 2,000 files.' });

    expect(screen.getByTestId('files-truncated').textContent).toContain('Showing the first 2,000 files.');
  });

  it('is drawn ABOVE the list, alongside it — not instead of it', () => {
    draw({ truncated: true, truncatedNote: 'Showing the first 2,000 files.', files: [file()] });

    expect(screen.getByTestId('files-truncated')).toBeTruthy();
    expect(screen.getByTestId('files-list')).toBeTruthy();
  });

  it('THE CONTRADICTION CASE — never drawn over the empty state, even when truncated is true', () => {
    // ⚠️ `SpaceFileLister::truncated()` counts the board's RAW rows, before
    // the filters — a board over the ceiling with a filter matching nothing
    // used to draw "Showing the 2000 most recent files…" directly above "No
    // file matches what you asked for", two sentences that contradict each
    // other. `files.blade.php` drew the note only inside its own non-empty
    // branch; this is that fix, ported.
    draw({
      truncated: true,
      truncatedNote: 'Showing the first 2,000 files.',
      files: [],
      empty: { title: 'No file matches what you asked for.', hint: null },
    });

    expect(screen.queryByTestId('files-truncated')).toBeNull();
    expect(screen.getByTestId('files-empty')).toBeTruthy();
    expect(screen.getByTestId('files-empty-title').textContent).toBe('No file matches what you asked for.');
  });
});

describe('the empty state', () => {
  it('is not drawn when there are files', () => {
    draw({ files: [file()], empty: null });

    expect(screen.queryByTestId('files-empty')).toBeNull();
    expect(screen.getByTestId('files-list')).toBeTruthy();
  });

  it('draws the CONTROLLER\'S chosen title — files_empty, unfiltered', () => {
    draw({ files: [], empty: { title: 'This board has no files yet.', hint: 'Attach one from a task to see it here.' } });

    expect(screen.getByTestId('files-empty-title').textContent).toBe('This board has no files yet.');
    expect(screen.getByTestId('files-empty-hint').textContent).toBe('Attach one from a task to see it here.');
  });

  it('draws files_empty_filtered\'s title with NO hint, when narrowed', () => {
    draw({ files: [], empty: { title: 'No files match this filter.', hint: null } });

    expect(screen.getByTestId('files-empty-title').textContent).toBe('No files match this filter.');
    expect(screen.queryByTestId('files-empty-hint')).toBeNull();
  });

  it('draws files_personal_empty\'s title just the same way — the controller already chose it', () => {
    draw({ files: [], empty: { title: 'You have no files of your own yet.', hint: 'Attach one from a task to see it here.' } });

    expect(screen.getByTestId('files-empty-title').textContent).toBe('You have no files of your own yet.');
  });

  it('THE LIST WINS if both facts are somehow set at once', () => {
    draw({ files: [file()], empty: { title: 'This board has no files yet.', hint: null } });

    expect(screen.queryByTestId('files-empty')).toBeNull();
    expect(screen.getByTestId('files-list')).toBeTruthy();
  });
});

describe('the root', () => {
  it('carries testID files-surface by default', () => {
    draw();

    expect(screen.getByTestId('files-surface')).toBeTruthy();
  });

  it('takes an override, same as every other view here', () => {
    draw({ testID: 'files-surface-2' });

    expect(screen.getByTestId('files-surface-2')).toBeTruthy();
  });
});
