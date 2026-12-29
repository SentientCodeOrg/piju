// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...await import('@piju/ui') }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../haptics', () => ({ knock: vi.fn() }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { inline: 14 } }));
vi.mock('../surface', () => ({ RAIL_CLEARANCE: 0, Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: (_t, key) => `colour.${String(key)}` }),
  radius: new Proxy({}, { get: () => 4 }),
  shadow: {},
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));

import { NOTICE_MS, NoticeBanner, NoticeContext, useNoticeHost } from '../parts';

afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Shell's wiring in miniature: the host and the banner, on one context. */
function Host(): React.ReactElement {
  const host = useNoticeHost();

  return (
    <NoticeContext.Provider value={host}>
      <Sayer />
      <NoticeBanner />
    </NoticeContext.Provider>
  );
}

function Sayer(): React.ReactElement {
  const { say } = React.useContext(NoticeContext);

  return (
    <>
      <button onClick={() => say('Removed')}>same</button>
      <button onClick={() => say('Added')}>different</button>
    </>
  );
}

it('draws nothing until said, then the message, then goes after NOTICE_MS', () => {
  vi.useFakeTimers();
  render(<Host />);

  expect(screen.queryByTestId('notice-banner')).toBeNull();
  fireEvent.click(screen.getByText('same'));
  expect(screen.getByTestId('notice-banner').textContent).toBe('Removed');

  act(() => { vi.advanceTimersByTime(NOTICE_MS); });
  expect(screen.queryByTestId('notice-banner')).toBeNull();
});

/**
 * Whole-round review, item 12: `say()` with the SAME string twice in a row
 * used to be a no-op the second time — `setState` handed an identical
 * value, so neither the clock nor the announce fired again. `nonce` fixes
 * both; this proves the clock half (the banner stays, past when the FIRST
 * call alone would have cleared it).
 */
it('a repeated identical message restarts the clock rather than being ignored', () => {
  vi.useFakeTimers();
  render(<Host />);

  fireEvent.click(screen.getByText('same'));
  act(() => { vi.advanceTimersByTime(NOTICE_MS - 500); });
  fireEvent.click(screen.getByText('same'));
  act(() => { vi.advanceTimersByTime(NOTICE_MS - 500); });

  // The first call's clock would have cleared it by now; the second restarted it.
  expect(screen.getByTestId('notice-banner').textContent).toBe('Removed');

  act(() => { vi.advanceTimersByTime(500); });
  expect(screen.queryByTestId('notice-banner')).toBeNull();
});

it('a different message while one is showing replaces it and restarts the clock', () => {
  vi.useFakeTimers();
  render(<Host />);

  fireEvent.click(screen.getByText('same'));
  act(() => { vi.advanceTimersByTime(NOTICE_MS - 500); });
  fireEvent.click(screen.getByText('different'));
  expect(screen.getByTestId('notice-banner').textContent).toBe('Added');

  act(() => { vi.advanceTimersByTime(NOTICE_MS - 500); });
  expect(screen.getByTestId('notice-banner').textContent).toBe('Added');
  act(() => { vi.advanceTimersByTime(500); });
  expect(screen.queryByTestId('notice-banner')).toBeNull();
});
