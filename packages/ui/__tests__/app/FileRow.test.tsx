/**
 * `FileRow` — one file, drawn either as a grid tile or a list row. Exercised
 * with props and callbacks only, the way `FileGrid` actually drives it.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FileRow, type FileRowProps } from '../../components/app/FileRow';
import { rem } from '../rem';
import { openLabelFor, saveLabelFor, type FilesLabels, type FilesRow } from '../../components/app/FilesView';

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
    id: 41,
    name: 'Invoice — August 2026.pdf',
    glyph: 'fas fa-file-pdf',
    preview: 'pdf',
    thumb: false,
    thumbHref: null,
    downloadHref: '/attachments/41',
    taskHref: '/items/9/open',
    taskTitle: 'Pay the printer',
    taskDone: false,
    uploader: 'Marta Reyes',
    when: '14/08/2026',
    whenFull: '2026-08-14 09:12',
    size: '1.2 MB',
    sizeBytes: 1_200_000,
    taskLabel: 'Open task: Pay the printer',
    ...overrides,
  };
}

function defaultProps(): FileRowProps {
  return {
    file: file(),
    layout: 'grid',
    last: false,
    compact: false,
    labels: labels(),
    icon,
    onOpen: vi.fn(),
    onNavigate: vi.fn(),
  };
}

function draw(over: Partial<FileRowProps> = {}) {
  return render(<FileRow {...defaultProps()} {...over} />);
}

describe('the opener', () => {
  it('is a button that reaches onOpen with the whole row, when the file can be shown', () => {
    const onOpen = vi.fn();
    const aFile = file({ preview: 'pdf' });

    draw({ file: aFile, onOpen });

    const opener = screen.getByTestId('files-file-open-41');
    expect(opener.getAttribute('role')).toBe('button');
    // ⚠️ COMPOSED HERE NOW, NOT ON THE WIRE — the fixer round that dropped
    // `openLabel`/`saveLabel` from `FilesRow` (§2 of the brief). The join is
    // the SAME literal `': '` the server used to do, over the same two
    // strings (`labels.preview`, `file.name`), so the accessible name is
    // byte for byte what the server sent before the trim.
    expect(opener.getAttribute('aria-label')).toBe(openLabelFor(aFile, labels()));
    expect(opener.getAttribute('aria-label')).toBe('Preview: Invoice — August 2026.pdf');

    fireEvent.click(opener);
    expect(onOpen).toHaveBeenCalledWith(aFile);
  });

  it('is a link, not a button, when the file cannot be shown — never a lightbox that would 404', () => {
    const onOpen = vi.fn();
    const aFile = file({ preview: null });

    draw({ file: aFile, onOpen });

    const opener = screen.getByTestId('files-file-open-41');
    expect(opener.getAttribute('role')).toBe('link');
    // A file with no preview is announced as the download it has always
    // been, never as the preview it cannot show.
    expect(opener.getAttribute('aria-label')).toBe('Download: Invoice — August 2026.pdf');

    // ⚠️ THE VIEW NEVER DECIDES WHICH THING A PRESS DOES — both roles call
    // the same onOpen(file); it is the container's job to branch on
    // `preview` and assign `downloadHref` instead of opening a lightbox.
    fireEvent.click(opener);
    expect(onOpen).toHaveBeenCalledWith(aFile);
  });

  it('draws the glyph, never a thumbnail, when thumb is omitted or the file has none', () => {
    draw({ file: file({ thumb: true }) });

    expect(screen.getByTestId('icon:fas fa-file-pdf')).toBeTruthy();
  });

  it('asks the thumb slot only for a thumbnailed, previewable file', () => {
    const thumb = vi.fn((f: FilesRow) => <span data-testid={`thumb:${f.id}`} />);

    draw({ file: file({ preview: 'pdf', thumb: true }), thumb });

    expect(thumb).toHaveBeenCalledWith(expect.objectContaining({ id: 41 }));
    expect(screen.getByTestId('thumb:41')).toBeTruthy();
  });

  it('does not ask the thumb slot for a file with no preview, even if thumb is true', () => {
    const thumb = vi.fn();

    draw({ file: file({ preview: null, thumb: true }), thumb });

    expect(thumb).not.toHaveBeenCalled();
    expect(screen.getByTestId('icon:fas fa-file-pdf')).toBeTruthy();
  });
});

describe('the task link', () => {
  it('reaches onNavigate with taskHref — a Blade destination', () => {
    const onNavigate = vi.fn();

    draw({ onNavigate });

    fireEvent.click(screen.getByTestId('files-file-task-41'));
    expect(onNavigate).toHaveBeenCalledWith('/items/9/open');
  });

  it('is struck through once the task is done, and not before', () => {
    draw({ file: file({ taskDone: false }) });
    const openTask = screen.getByTestId('files-file-task-41').textContent;
    expect(openTask).toContain('Pay the printer');

    draw({ file: file({ taskDone: true }) });
    const rows = screen.getAllByText('Pay the printer');
    const done = rows[rows.length - 1];
    expect(done.style.textDecorationLine).toBe('line-through');
  });
});

describe('the save anchor', () => {
  it('reaches onNavigate with downloadHref, and is announced by the composed save label', () => {
    const onNavigate = vi.fn();

    draw({ onNavigate });

    const save = screen.getByTestId('files-file-save-41');
    expect(save.getAttribute('aria-label')).toBe(saveLabelFor(file(), labels()));
    expect(save.getAttribute('aria-label')).toBe('Download: Invoice — August 2026.pdf');

    fireEvent.click(save);
    expect(onNavigate).toHaveBeenCalledWith('/attachments/41');
  });
});

describe('the facts', () => {
  it('draws uploader, date and size in order, separated by a dot, in the grid', () => {
    draw({ layout: 'grid' });

    const facts = screen.getByTestId('files-file-facts-41').textContent ?? '';
    expect(facts).toBe('Marta Reyes·14/08/2026·1.2 MB');
  });

  it('the date carries the full stamp as its title', () => {
    draw();

    expect(screen.getByText('14/08/2026').getAttribute('title')).toBe('2026-08-14 09:12');
  });
});

describe('the rows layout', () => {
  it('draws no bottom border on the last row', () => {
    draw({ layout: 'list', last: true });

    expect(screen.getByTestId('files-file-41').style.borderBottomWidth).toBe('0px');
  });

  it('draws a bottom border on every row but the last', () => {
    draw({ layout: 'list', last: false });

    expect(screen.getByTestId('files-file-41').style.borderBottomWidth).toBe('1px');
  });

  it('drops the uploader (and its leading dot) under compact, in rows only', () => {
    // ⚠️ `compact` IS A PROP NOW, NOT A HOOK CALL — the fixer round that
    // moved `useBreakpoint()` up into `FileGrid` (§3 of the brief) also made
    // this directly testable: no more driving a real resize to exercise it.
    draw({ layout: 'list', compact: true });

    const facts = screen.getByTestId('files-file-facts-41').textContent ?? '';
    expect(facts).toBe('14/08/2026·1.2 MB');
  });

  it('keeps the uploader under compact when the layout is the grid', () => {
    draw({ layout: 'grid', compact: true });

    const facts = screen.getByTestId('files-file-facts-41').textContent ?? '';
    expect(facts).toContain('Marta Reyes');
  });

  it('keeps the uploader in rows when not compact', () => {
    draw({ layout: 'list', compact: false });

    const facts = screen.getByTestId('files-file-facts-41').textContent ?? '';
    expect(facts).toContain('Marta Reyes');
  });
});

describe('every Text names the font token', () => {
  it('the name carries tokens[\'font-sans\']', () => {
    draw();

    expect(screen.getByTestId('files-file-name-41').style.fontFamily).toContain('Hanken Grotesk');
  });

  it('a fact carries tokens[\'font-sans\'] too', () => {
    draw();

    expect(screen.getByText('1.2 MB').style.fontFamily).toContain('Hanken Grotesk');
  });

  /**
   * ⚠️ `lineHeight`, NOT JUST `fontFamily` — changing an icon-only glyph's
   * family without pinning its line box shifts the glyph inside its row
   * (this file's own `glyph`/`taskGlyph`/`saveGlyph`, and 42 others in the
   * same commit, all had gained the family alone). The grid glyph is the
   * 30.4px one findings called "the visible one".
   */
  it('the grid glyph carries a lineHeight equal to its fontSize', () => {
    draw({ layout: 'grid' });

    const glyphText = screen.getByTestId('icon:fas fa-file-pdf').parentElement as HTMLElement;

    expect(glyphText.style.fontFamily).toContain('Hanken Grotesk');
    expect(glyphText.style.fontSize).toBe(rem(30.4));
    expect(glyphText.style.lineHeight).toBe(rem(30.4));
  });

  it('the task-link glyph carries the same lineHeight fix, matching its own fontSize', () => {
    draw();

    const taskGlyphText = screen.getByTestId('icon:fas fa-circle-dot').parentElement as HTMLElement;

    expect(taskGlyphText.style.fontFamily).toContain('Hanken Grotesk');
    expect(taskGlyphText.style.fontSize).toBe(rem(11.84));
    expect(taskGlyphText.style.lineHeight).toBe(rem(11.84));
  });

  it('the save glyph carries the same lineHeight fix too', () => {
    draw();

    const saveGlyphText = screen.getByTestId('icon:fas fa-download').parentElement as HTMLElement;

    expect(saveGlyphText.style.fontFamily).toContain('Hanken Grotesk');
    expect(saveGlyphText.style.fontSize).toBe(rem(11.84));
    expect(saveGlyphText.style.lineHeight).toBe(rem(11.84));
  });
});
