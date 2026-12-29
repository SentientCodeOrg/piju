// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ modal: {} as { visible?: boolean; onDismiss?: () => void } }));

vi.mock('react-native', async () => ({
  ...await import('@piju/ui'), Platform: { OS: 'ios' }, useWindowDimensions: () => ({ width: 400, height: 800 }),
  Modal: (props: { visible?: boolean; onDismiss?: () => void; children: React.ReactNode }) => { host.modal = props; return <div>{props.children}</div>; },
}));
vi.mock('../parts', () => ({ Chip: () => null }));
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { inline: 14 } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../theme', () => ({
  colour: {}, radius: {}, shadow: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
}));

import { ChoiceMenu } from '../sheets/ContextMenu';

afterEach(cleanup);

it('with afterDismiss, hides itself and runs the choice only once iOS says the menu is gone', () => {
  const choose = vi.fn();
  const close = vi.fn();
  render(<ChoiceMenu afterDismiss at={{ x: 0, y: 0 }} closeLabel="Cancel" onClose={close} onChoose={choose}
    choices={[{ value: 'file', label: 'File' }]} />);

  fireEvent.click(screen.getByTestId('context-menu-file'));
  expect(host.modal.visible).toBe(false);
  expect(choose).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();

  act(() => host.modal.onDismiss!());
  expect(close).toHaveBeenCalledOnce();
  expect(choose).toHaveBeenCalledExactlyOnceWith('file');
});

it('without it, stays synchronous', () => {
  const choose = vi.fn();
  render(<ChoiceMenu at={{ x: 0, y: 0 }} closeLabel="Cancel" onClose={vi.fn()} onChoose={choose}
    choices={[{ value: 'file', label: 'File' }]} />);

  fireEvent.click(screen.getByTestId('context-menu-file'));
  expect(choose).toHaveBeenCalledOnce();
});

it('runs the choice once by itself when iOS never says the menu is gone, and never twice', () => {
  vi.useFakeTimers();
  try {
    const choose = vi.fn();
    const close = vi.fn();
    const view = render(<ChoiceMenu afterDismiss at={{ x: 0, y: 0 }} closeLabel="Cancel" onClose={close} onChoose={choose}
      choices={[{ value: 'file', label: 'File' }]} />);

    fireEvent.click(screen.getByTestId('context-menu-file'));
    fireEvent.click(screen.getByTestId('context-menu-file'));
    const dismiss = host.modal.onDismiss!;
    view.unmount();
    act(() => { vi.advanceTimersByTime(599); });
    expect(choose).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(choose).toHaveBeenCalledExactlyOnceWith('file');
    expect(close).toHaveBeenCalledOnce();

    // A late dismissal after the fallback does not run it again.
    act(() => dismiss());
    expect(choose).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('a dismissal clears the fallback, so the choice runs once', () => {
  vi.useFakeTimers();
  try {
    const choose = vi.fn();
    render(<ChoiceMenu afterDismiss at={{ x: 0, y: 0 }} closeLabel="Cancel" onClose={vi.fn()} onChoose={choose}
      choices={[{ value: 'file', label: 'File' }]} />);
    fireEvent.click(screen.getByTestId('context-menu-file'));
    act(() => host.modal.onDismiss!());
    act(() => { vi.advanceTimersByTime(1000); });
    expect(choose).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
