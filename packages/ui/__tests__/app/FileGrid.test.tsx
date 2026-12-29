/**
 * `FileGrid` — the list, in either layout, and the one real problem this
 * page poses: react-native-web has no CSS Grid, so a partial last row must
 * not stretch to fill the width the way a wrapped flex row's `flexGrow`
 * would. `gridMetrics()` is that arithmetic, tested directly at several
 * widths rather than through a simulated `.measure()` — see the component's
 * own docblock for why `@piju/ui`'s `View` cannot be asked for a live
 * `onLayout` yet.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FileGrid, gridMetrics, type FileGridProps } from '../../components/app/FileGrid';
import type { FilesLabels, FilesRow } from '../../components/app/FilesView';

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

function defaultProps(): FileGridProps {
  return {
    files: [file({ id: 1 }), file({ id: 2 }), file({ id: 3 })],
    layout: 'grid',
    labels: labels(),
    icon,
    onOpen: vi.fn(),
    onNavigate: vi.fn(),
  };
}

function draw(over: Partial<FileGridProps> = {}) {
  return render(<FileGrid {...defaultProps()} {...over} />);
}

describe('gridMetrics', () => {
  it('one column, the full width, at exactly the floor', () => {
    expect(gridMetrics(190)).toEqual({ columns: 1, tile: 190 });
  });

  it('stays one column, the full width, narrower than the floor', () => {
    expect(gridMetrics(100)).toEqual({ columns: 1, tile: 100 });
  });

  it('two columns once two floors and the gap between them fit', () => {
    expect(gridMetrics(402.8)).toEqual({ columns: 2, tile: 195 });
  });

  it('four columns at 1000px, with the gaps subtracted before dividing', () => {
    const { columns, tile } = gridMetrics(1000);

    expect(columns).toBe(4);
    expect(tile).toBeCloseTo(240.4, 5);
  });
});

describe('the list', () => {
  it('carries testID files-list', () => {
    draw();

    expect(screen.getByTestId('files-list')).toBeTruthy();
  });

  it('draws one FileRow per file, by testID', () => {
    draw();

    expect(screen.getByTestId('files-file-1')).toBeTruthy();
    expect(screen.getByTestId('files-file-2')).toBeTruthy();
    expect(screen.getByTestId('files-file-3')).toBeTruthy();
  });

  it('draws nothing when files is empty, but still carries the list container', () => {
    draw({ files: [] });

    expect(screen.getByTestId('files-list')).toBeTruthy();
    expect(screen.queryByTestId('files-file-1')).toBeNull();
  });

  it('marks only the LAST file as the rows layout\'s last row', () => {
    draw({ layout: 'list' });

    expect(screen.getByTestId('files-file-1').style.borderBottomWidth).toBe('1px');
    expect(screen.getByTestId('files-file-2').style.borderBottomWidth).toBe('1px');
    expect(screen.getByTestId('files-file-3').style.borderBottomWidth).toBe('0px');
  });

  it('threads labels down — the save button\'s tooltip is labels.download', () => {
    draw({ labels: { ...labels(), download: 'Save a copy' } });

    expect(screen.getByTestId('files-file-save-1').getAttribute('title')).toBe('Save a copy');
  });
});

describe('the breakpoint is read once, here — never per row', () => {
  it('registers exactly one resize listener regardless of row count', () => {
    // ⚠️ `useBreakpoint()` (`packages/ui/platform.ts`) is a `window.resize`
    // listener and a `useState`. `FileRow` used to call it itself — one per
    // row, which is 2,000 listeners and 2,000 state writes per resize tick
    // at `SpaceFileLister::CEILING`. `FileGrid` now calls it once and hands
    // every row the same boolean; this is the regression test for that,
    // proved by counting the actual listeners registered rather than by
    // reading the source.
    const addSpy = vi.spyOn(window, 'addEventListener');

    const manyFiles = Array.from({ length: 50 }, (_, index) => file({ id: index + 1 }));
    draw({ files: manyFiles });

    const resizeListeners = addSpy.mock.calls.filter(([type]) => type === 'resize');
    expect(resizeListeners).toHaveLength(1);

    addSpy.mockRestore();
  });
});
