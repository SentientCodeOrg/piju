// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

/**
 * ⚠️ THE MODULE PICKS ITS RENDERER AT IMPORT, so each platform needs its own
 * import. `resetModules` before `doMock` is what makes the second one honest.
 */
async function load(os: 'ios' | 'android') {
  vi.resetModules();
  vi.doMock('react-native', async () => ({
    ...await import('@piju/ui'),
    Platform: { OS: os },
  }));
  vi.doMock('react-native-webview', () => ({
    WebView: ({ source }: { source: { uri: string } }) =>
      <div data-testid="file-preview-pdf">{source.uri}</div>,
  }));

  return (await import('../sheets/PdfPage')).PdfPage;
}

afterEach(() => {
  cleanup();
  vi.doUnmock('react-native');
  vi.doUnmock('react-native-webview');
});

it('draws a PDF in the web view on iOS, from the file on this device', async () => {
  const PdfPage = await load('ios');
  const onFailed = vi.fn();

  render(<PdfPage uri="file:///cache/brief.pdf" onFailed={onFailed} />);

  expect(screen.getByTestId('file-preview-pdf').textContent).toBe('file:///cache/brief.pdf');
  expect(onFailed).not.toHaveBeenCalled();
});

/**
 * ⚠️ THE REGRESSION THIS EXISTS FOR. Android's WebView draws a PDF as a blank
 * white page and reports success, so falling back to it there would look like
 * a working preview of an empty document. With no native renderer in the build
 * the only honest answer is to say so and let the sheet offer the OS.
 */
it('says it cannot draw one on Android when the build has no renderer', async () => {
  const PdfPage = await load('android');
  const onFailed = vi.fn();

  render(<PdfPage uri="file:///cache/brief.pdf" onFailed={onFailed} />);

  expect(onFailed).toHaveBeenCalled();
  expect(screen.queryByTestId('file-preview-pdf')).toBeNull();
});

/**
 * ⚠️ ONCE PER FILE, NOT ONCE PER MOUNT. The drawer reuses this component for
 * whichever file was pressed, and `unbuilt` never changes — so an effect keyed
 * on it alone reports the first file and stays quiet for the second, leaving
 * the sheet with no verdict against the new URI: nothing drawn, nothing said.
 */
it('refuses each file it is given, not just the first', async () => {
  const PdfPage = await load('android');
  const onFailed = vi.fn();

  const view = render(<PdfPage uri="file:///cache/one.pdf" onFailed={onFailed} />);

  expect(onFailed).toHaveBeenCalledTimes(1);

  view.rerender(<PdfPage uri="file:///cache/two.pdf" onFailed={onFailed} />);

  expect(onFailed).toHaveBeenCalledTimes(2);
});
