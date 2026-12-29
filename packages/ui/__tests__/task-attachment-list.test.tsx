import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AttachmentList, type AttachmentItem } from '../components/app/task/AttachmentList';
import { TokensProvider } from '../tokens';
import { nativePalette } from '../palette';

const item: AttachmentItem = {
  id: 7, original_name: 'brief.pdf', mime_type: 'application/pdf', size_bytes: 1200,
  size_label: '1.2 kB', when_label: '20 Sep', viewer_can_delete: true, preview_kind: 'pdf',
};

function draw(extra: Partial<React.ComponentProps<typeof AttachmentList>> = {}) {
  return render(<TokensProvider tokens={nativePalette('light', 'indigo', 'ios')}>
    <AttachmentList attachments={[item]} labels={{ open: 'Open', delete: 'Delete', download: 'Download', empty: 'Empty' }} icon={(glyph) => glyph} testID="files" {...extra} />
  </TokensProvider>);
}

describe('AttachmentList platform capabilities', () => {
  it('renders native read-only rows without inert browser actions', () => {
    draw({ previewUri: () => null, downloadHref: () => null });
    expect(screen.getByText('brief.pdf')).toBeTruthy();
    expect(screen.queryByTestId('files-7-preview')).toBeNull();
    expect(screen.queryByTestId('files-7-download')).toBeNull();
    expect(screen.queryByTestId('files-7-delete')).toBeNull();
  });

  it('preserves the web action hover underline', () => {
    draw({ onOpen: vi.fn() });
    const preview = screen.getByTestId('files-7-preview');
    const label = screen.getByText('Open');
    fireEvent.pointerEnter(preview, { pointerType: 'mouse' });
    expect(getComputedStyle(label).textDecorationLine).toBe('underline');
    fireEvent.pointerLeave(preview, { pointerType: 'mouse' });
    expect(getComputedStyle(label).textDecorationLine).toBe('none');
  });

  /**
   * ⚠️ A ROW THAT IS ITS OWN OPEN DRAWS NO SECOND AFFORDANCE. The phone makes the
   * whole row pressable, so the text action beside the size would be a second way
   * to say the same thing — and it is 14 points tall, which is the wrong target
   * for a thumb. Leaving `open` out is how a host says the row speaks for itself.
   */
  it('draws no open action when the host does not name one', () => {
    const onOpen = vi.fn();

    draw({ onOpen, labels: { delete: 'Delete', empty: 'Empty' } });

    expect(screen.queryByTestId('files-7-preview')).toBeNull();
    // The tile still opens it — the row is not left with no way in.
    fireEvent.click(screen.getByTestId('files-7-tile'));
    expect(onOpen).toHaveBeenCalledWith(item);
  });

  // The host wraps each row in whatever it likes — on a phone a swipe gesture.
  it('lets the host wrap each row, keeping the row itself intact', () => {
    draw({ renderRow: (row, attachment) => <div data-wrapped={attachment.id}>{row}</div> });

    const wrapper = document.querySelector('[data-wrapped="7"]');

    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector('[data-testid="files-7"]')).not.toBeNull();
    expect(screen.getByText('brief.pdf')).toBeTruthy();
  });

  it('forwards enabled preview and delete callbacks', () => {
    const onOpen = vi.fn();
    const onDelete = vi.fn();
    draw({ onOpen, onDelete });
    fireEvent.click(screen.getByTestId('files-7-preview'));
    fireEvent.click(screen.getByTestId('files-7-delete'));
    expect(onOpen).toHaveBeenCalledWith(item);
    expect(onDelete).toHaveBeenCalledWith(item);
  });
});
