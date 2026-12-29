/**
 * `AttachmentList` — the task drawer's attachment strip. Exercised with
 * props and callbacks only.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AttachmentList, type AttachmentItem, type AttachmentListProps } from '../AttachmentList';

function icon(glyph: string): React.ReactNode {
  return glyph;
}

function attachment(over: Partial<AttachmentItem> = {}): AttachmentItem {
  return {
    id: 1,
    original_name: 'contract.pdf',
    mime_type: 'application/pdf',
    size_bytes: 131072,
    size_label: '128 KB',
    when_label: '3 Sep',
    viewer_can_delete: true,
    preview_kind: 'pdf',
    ...over,
  };
}

function defaultProps(over: Partial<AttachmentListProps> = {}): AttachmentListProps {
  return {
    attachments: [attachment()],
    labels: { open: 'Open', delete: 'Delete', download: 'Download', empty: 'No attachments' },
    icon,
    onOpen: vi.fn(),
    onDelete: vi.fn(),
    testID: 'attachments',
    ...over,
  };
}

function draw(over: Partial<AttachmentListProps> = {}) {
  return render(<AttachmentList {...defaultProps()} {...over} />);
}

describe('empty', () => {
  it('draws the empty label when there is nothing to list', () => {
    draw({ attachments: [] });

    expect(screen.getByTestId('attachments-empty').textContent).toBe('No attachments');
  });

  it('renders nothing at all when the caller passes no empty label', () => {
    const { container } = draw({
      attachments: [],
      labels: { open: 'Open', delete: 'Delete', download: 'Download', empty: null },
    });

    expect(container.firstChild).toBeNull();
  });
});

describe('a row with a preview', () => {
  it('draws the name, size and date', () => {
    draw();

    const row = screen.getByTestId('attachments-1');

    expect(row.textContent).toContain('contract.pdf');
    expect(row.textContent).toContain('128 KB');
    expect(row.textContent).toContain('3 Sep');
  });

  it('draws a glyph tile naming the preview kind, from the container-supplied icon', () => {
    draw();

    const row = screen.getByTestId('attachments-1');

    // `icon` is mocked to echo its glyph class straight into the tree, so
    // the PDF kind's own class (`web/filePreview.ts`'s own `glyphFor('pdf')`)
    // shows up verbatim rather than one hard-coded paperclip for every row.
    expect(row.textContent).toContain('fas fa-file-pdf');
  });

  it('is a press target — the leading tile — that hands back the whole attachment', () => {
    const onOpen = vi.fn();

    draw({ onOpen });
    fireEvent.click(screen.getByTestId('attachments-1-tile'));

    expect(onOpen).toHaveBeenCalledWith(attachment());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws a separate Preview action that hands back the same attachment', () => {
    const onOpen = vi.fn();

    draw({ onOpen });
    fireEvent.click(screen.getByTestId('attachments-1-preview'));

    expect(onOpen).toHaveBeenCalledWith(attachment());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws a delete button when the viewer may delete it, and fires onDelete', () => {
    const onDelete = vi.fn();

    draw({ onDelete });
    fireEvent.click(screen.getByTestId('attachments-1-delete'));

    expect(onDelete).toHaveBeenCalledWith(attachment());
  });

  it('draws no delete button when the viewer may not', () => {
    draw({ attachments: [attachment({ viewer_can_delete: false })] });

    expect(screen.queryByTestId('attachments-1-delete')).toBeNull();
  });
});

describe('the leading tile', () => {
  it('draws a real image thumbnail off the preview route when preview_kind is image', () => {
    const { container } = draw({ attachments: [attachment({ id: 7, preview_kind: 'image' })] });

    const img = container.querySelector('img');

    expect(img).toBeTruthy();
    // The same URL the full-size preview uses — vanilla's own reason: a
    // second stored thumbnail size would be a cache to keep correct for no
    // gain, and the browser reuses the fetch when the lightbox opens.
    expect(img?.getAttribute('src')).toBe('/attachments/7/preview');
  });

  it('draws no <img> for a non-image preview kind — a glyph tile instead', () => {
    const { container } = draw({ attachments: [attachment({ preview_kind: 'archive' })] });

    expect(container.querySelector('img')).toBeNull();

    const row = screen.getByTestId('attachments-1');
    expect(row.textContent).toContain('fas fa-file-zipper');
  });

  it('falls back to the hard-coded fa-file glyph, matching filePreview.ts\'s own catch-all', () => {
    draw({ attachments: [attachment({ preview_kind: 'a-kind-nobody-mapped' })] });

    const row = screen.getByTestId('attachments-1');
    expect(row.textContent).toContain('fas fa-file');
  });
});

describe('a row with no preview', () => {
  it('draws the row but no tile press and no Preview action', () => {
    draw({ attachments: [attachment({ preview_kind: null })] });

    expect(screen.getByTestId('attachments-1')).toBeTruthy();
    expect(screen.queryByTestId('attachments-1-preview')).toBeNull();
  });

  it('draws a plain glyph tile that fires nothing when clicked', () => {
    const onOpen = vi.fn();

    draw({ attachments: [attachment({ preview_kind: null })], onOpen });
    fireEvent.click(screen.getByTestId('attachments-1-tile'));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it('still offers Download', () => {
    draw({ attachments: [attachment({ preview_kind: null })] });

    expect(screen.getByTestId('attachments-1-download')).toBeTruthy();
  });
});

describe('download', () => {
  it('is always offered, as a real link to the plain download route', () => {
    draw();

    const link = screen.getByTestId('attachments-1-download');

    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/attachments/1');
    expect(link.getAttribute('aria-label')).toBe('Download: contract.pdf');
  });

  it('carries no download attribute — the server\'s Content-Disposition does that job, matching vanilla', () => {
    draw();

    expect(screen.getByTestId('attachments-1-download').hasAttribute('download')).toBe(false);
  });

  it('never fires onOpen — a real navigation needs no press handler (pairing the two downloaded a file twice elsewhere in this codebase)', () => {
    const onOpen = vi.fn();

    draw({ onOpen });
    fireEvent.click(screen.getByTestId('attachments-1-download'));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it('is omitted when the caller supplies no download label — a stale fixture predating the field', () => {
    const { download: _download, ...rest } = defaultProps().labels;

    draw({ labels: rest });

    expect(screen.queryByTestId('attachments-1-download')).toBeNull();
  });
});

describe('the date, revision 2', () => {
  it('is never null on the wire, and is always drawn beside the size', () => {
    draw();

    const row = screen.getByTestId('attachments-1');

    expect(row.textContent).toContain('128 KB');
    expect(row.textContent).toContain('3 Sep');
  });
});
