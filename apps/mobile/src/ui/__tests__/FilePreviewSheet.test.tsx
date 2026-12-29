// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({
  ...await import('@piju/ui'),
  Platform: { OS: 'ios', select: (options: Record<string, unknown>) => options['ios'] ?? options.default },
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
// Untranspiled RN source, and a real PDF renderer is a device's job anyway.
vi.mock('react-native-webview', () => ({ WebView: ({ source }: { source: { uri: string } }) => <div data-testid="file-preview-pdf">{source.uri}</div> }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { rail: 20, inline: 16 } }));
vi.mock('../parts', () => ({ Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button> }));
vi.mock('../theme', () => ({ colour: {}, radius: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory() }));
// `GlassButton`'s `Chrome` reaches `expo-blur`, which wants a bare `__DEV__`.
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { FilePreviewSheet, type PreviewBody } from '../sheets/FilePreviewSheet';

const LABELS = {
  share: 'Share',
  remove: 'Remove this file',
  noPreview: 'This kind of file cannot be shown here.',
  close: 'Close',
};

afterEach(cleanup);

function draw(over: Partial<React.ComponentProps<typeof FilePreviewSheet>> = {}) {
  const props = {
    name: 'brief.pdf',
    detail: '1.2 kB',
    body: { kind: 'none' } as PreviewBody,
    labels: LABELS,
    canRemove: false,
    onShare: vi.fn(),
    onRemove: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };

  render(<FilePreviewSheet {...props} />);

  return props;
}

it('draws an image as a picture', () => {
  draw({ body: { kind: 'image', uri: 'file:///cache/hall.jpg' }, name: 'hall.jpg' });

  expect(screen.getByTestId('file-preview-image')).toBeTruthy();
  expect(screen.queryByTestId('file-preview-none')).toBeNull();
});

it('draws a PDF in the page view, from the file on this device', () => {
  draw({ body: { kind: 'pdf', uri: 'file:///cache/brief.pdf' } });

  expect(screen.getByTestId('file-preview-pdf').textContent).toBe('file:///cache/brief.pdf');
});

it('draws text as its characters', () => {
  draw({ body: { kind: 'text', body: 'first line\nsecond line' }, name: 'notes.txt' });

  expect(screen.getByTestId('file-preview-text').textContent).toContain('second line');
});

// ⚠️ THE HONEST BRANCH. A `.zip`, a video, a document this build cannot render:
// an empty sheet reads as a broken app, so it says so and offers the OS.
it('says so for a kind it cannot draw, and still offers to share it', () => {
  const props = draw({ body: { kind: 'none' } });

  expect(screen.getByTestId('file-preview-none').textContent).toContain(LABELS.noPreview);

  fireEvent.click(screen.getByText(LABELS.share));

  expect(props.onShare).toHaveBeenCalledOnce();
});

it('names the file and its size at the top', () => {
  draw({ name: 'Floor plan.pdf', detail: '1.5 MB' });

  expect(screen.getByText('Floor plan.pdf')).toBeTruthy();
  expect(screen.getByText('1.5 MB')).toBeTruthy();
});

it('offers no removal to a reader the server did not grant it to', () => {
  draw({ canRemove: false });

  expect(screen.queryByTestId('file-preview-remove')).toBeNull();
});

// ⚠️ TWICE, IN PLACE — `ActionSheet`'s own bargain. The file is destroyed
// rather than trashed and a phone has no undo, so the row states what it is
// about to do rather than throwing an alert somebody dismisses.
/**
 * ⚠️ IT ASKS NOWHERE NEAR SHARE, AND IT NO LONGER ASKS HERE AT ALL. The control
 * used to be a red row under the Share button that confirmed itself in place —
 * the thing you press most and the thing you cannot undo, a thumb's width
 * apart. It is a bin in the header now, and the question is the drawer's, asked
 * once this sheet has stood down.
 */
it('hands the removal straight to its host, from the header', () => {
  const props = draw({ canRemove: true });

  fireEvent.click(screen.getByTestId('file-preview-remove'));

  expect(props.onRemove).toHaveBeenCalledOnce();
  // Nothing confirms in here, so no second press is waiting to be found.
  expect(screen.queryByText(LABELS.remove)).toBeNull();
});

it('closes without removing or sharing', () => {
  const props = draw({ canRemove: true });

  fireEvent.click(screen.getByTestId('file-preview-close'));

  expect(props.onClose).toHaveBeenCalledOnce();
  expect(props.onRemove).not.toHaveBeenCalled();
  expect(props.onShare).not.toHaveBeenCalled();
});

/**
 * ⚠️ THE REAL WIRING, NOT A MOCKED SEAM. A jsdom runtime has no native PDF
 * renderer for exactly the reason a phone that has not been rebuilt has none,
 * so this drives `PdfPage`'s own answer through the sheet rather than standing
 * in for it: platform says no, sheet says so, Share still offers the OS.
 */
it('falls back to the honest branch when this platform cannot draw the PDF', async () => {
  vi.resetModules();
  vi.doMock('react-native', async () => ({
    ...await import('@piju/ui'),
    Platform: { OS: 'android', select: (options: Record<string, unknown>) => options['android'] ?? options.default },
    Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  }));

  const { FilePreviewSheet: Sheet } = await import('../sheets/FilePreviewSheet');
  const onShare = vi.fn();

  render(<Sheet
    name="brief.pdf"
    detail="1.2 kB"
    body={{ kind: 'pdf', uri: 'file:///cache/brief.pdf' }}
    labels={LABELS}
    canRemove={false}
    onShare={onShare}
    onRemove={vi.fn()}
    onClose={vi.fn()}
  />);

  expect(screen.queryByTestId('file-preview-pdf')).toBeNull();
  expect(screen.getByTestId('file-preview-none').textContent).toContain(LABELS.noPreview);

  fireEvent.click(screen.getByText(LABELS.share));

  expect(onShare).toHaveBeenCalledOnce();
});

/**
 * ⚠️ THE VERDICT BELONGS TO THE FILE, NOT THE SHEET. One unreadable PDF must
 * not make the next one unreadable too — the drawer reuses this sheet for
 * whichever file was pressed, so a plain "it failed" flag would leave a reader
 * who met one broken upload unable to see any PDF until they closed the task.
 */
it('judges each file on its own, not on the last one it could not draw', async () => {
  vi.resetModules();
  vi.doMock('react-native', async () => ({
    ...await import('@piju/ui'),
    Platform: { OS: 'ios', select: (options: Record<string, unknown>) => options['ios'] ?? options.default },
    Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  }));
  vi.doMock('../sheets/PdfPage', async () => {
    const react = await import('react');

    return {
      PdfPage: ({ uri, onFailed }: { uri: string; onFailed: () => void }) => {
        react.useEffect(() => {
          if (uri.includes('broken')) {
            onFailed();
          }
        }, [uri, onFailed]);

        return uri.includes('broken')
          ? null
          : react.createElement('div', { 'data-testid': 'file-preview-pdf' }, uri);
      },
    };
  });

  const { FilePreviewSheet: Sheet } = await import('../sheets/FilePreviewSheet');
  const rest = {
    name: 'brief.pdf',
    detail: '1.2 kB',
    labels: LABELS,
    canRemove: false,
    onShare: vi.fn(),
    onRemove: vi.fn(),
    onClose: vi.fn(),
  };

  const view = render(<Sheet {...rest} body={{ kind: 'pdf', uri: 'file:///cache/broken.pdf' }} />);

  expect(screen.getByTestId('file-preview-none')).toBeTruthy();

  view.rerender(<Sheet {...rest} body={{ kind: 'pdf', uri: 'file:///cache/fine.pdf' }} />);

  expect(screen.getByTestId('file-preview-pdf').textContent).toBe('file:///cache/fine.pdf');
});
