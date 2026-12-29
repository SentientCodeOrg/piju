/**
 * `RenderedProse`'s own measurement, its toggle, and the tick it serialises.
 *
 * ⚠️ `scrollHeight`/`clientHeight` ARE STUBBED ON THE PROTOTYPE, because jsdom
 * lays out nothing — every element answers 0 for both otherwise, which would
 * make "clipped" untestable in either direction. `heights` is set before each
 * render that cares, and left at 0/0 (never clipped) everywhere else.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RenderedProse, type RenderedProseProps, type TickAnswer } from '../RenderedProse';

let heights = { scroll: 0, client: 0 };

beforeEach(() => {
  heights = { scroll: 0, client: 0 };

  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(): number {
      return heights.scroll;
    },
  });

  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(): number {
      return heights.client;
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const HTML = '<ul>' +
  '<li><input type="checkbox" disabled> First</li>' +
  '<li><input type="checkbox" checked disabled> Second</li>' +
  '</ul>';

function fixture(over: Partial<RenderedProseProps> = {}): RenderedProseProps {
  return {
    html: HTML,
    canTick: false,
    moreLabel: 'Read the rest',
    lessLabel: 'Show less',
    onTick: vi.fn(async (): Promise<TickAnswer> => ({ ok: true })),
    ...over,
  };
}

function checkboxes(): HTMLInputElement[] {
  return Array.from(screen.getByTestId('focus-description-body').querySelectorAll('input[type="checkbox"]'));
}

describe('the clip', () => {
  it('shows the toggle and marks the root clipped once the prose overflows', () => {
    heights = { scroll: 200, client: 100 };

    render(<RenderedProse {...fixture()} />);

    expect(screen.getByTestId('focus-description-root').className).toContain('is-clipped');
    expect(screen.getByTestId('focus-description-toggle').hidden).toBe(false);
  });

  it('hides the toggle and marks nothing clipped when the prose already fits', () => {
    heights = { scroll: 100, client: 100 };

    render(<RenderedProse {...fixture()} />);

    expect(screen.getByTestId('focus-description-root').className).not.toContain('is-clipped');
    expect(screen.getByTestId('focus-description-toggle').hidden).toBe(true);
  });
});

describe('the toggle', () => {
  it('opens the prose, swaps its own label and announces aria-expanded', () => {
    heights = { scroll: 200, client: 100 };

    render(<RenderedProse {...fixture()} />);

    const toggle = screen.getByTestId('focus-description-toggle');

    expect(toggle.textContent).toBe('Read the rest');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);

    expect(screen.getByTestId('focus-description-root').className).toContain('is-open');
    expect(toggle.textContent).toBe('Show less');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('the boxes', () => {
  it('stay disabled when the reader may not tick them', () => {
    render(<RenderedProse {...fixture({ canTick: false })} />);

    checkboxes().forEach((box) => expect(box.disabled).toBe(true));
  });

  it('are freed the moment the reader may tick them', () => {
    render(<RenderedProse {...fixture({ canTick: true })} />);

    checkboxes().forEach((box) => expect(box.disabled).toBe(false));
  });

  // ⚠️ THE SHAPE THAT CAUGHT G1 — see RenderedProse.tsx's own docblock on
  // `dangerouslySetInnerHTML`. Every other case in this file leaves `heights`
  // at 0/0 (never clipped), which never triggers `measure()`'s `setClipped`
  // and so never triggers the synchronous same-commit re-render the real bug
  // needed. This one deliberately clips, exactly like a real overflowing
  // description does, so the boxes must survive a redraw they never asked
  // for — first the one React makes on its own mid-mount, then a genuine
  // stale-refusal one.
  it('stay freed through a same-tick redraw the clip triggers, and again after a stale redraw', async () => {
    heights = { scroll: 200, client: 100 };

    const onTick = vi.fn(
      async (): Promise<TickAnswer> => ({
        ok: false,
        stale: true,
        html: '<p>fresh</p><input type="checkbox" disabled>',
      })
    );

    render(<RenderedProse {...fixture({ canTick: true, onTick })} />);

    checkboxes().forEach((box) => expect(box.disabled).toBe(false));

    fireEvent.click(checkboxes()[0]);

    await waitFor(() => expect(screen.getByTestId('focus-description-body').textContent).toContain('fresh'));

    checkboxes().forEach((box) => expect(box.disabled).toBe(false));
  });
});

describe('a tick', () => {
  it('calls onTick with the index among the body’s own boxes and the pressed state', async () => {
    const onTick = vi.fn(async (): Promise<TickAnswer> => ({ ok: true }));

    render(<RenderedProse {...fixture({ canTick: true, onTick })} />);

    fireEvent.click(checkboxes()[0]);

    await waitFor(() => expect(onTick).toHaveBeenCalledWith(0, true));

    fireEvent.click(checkboxes()[1]);

    await waitFor(() => expect(onTick).toHaveBeenCalledWith(1, false));
  });

  it('serialises two quick ticks — the second write waits for the first to settle', async () => {
    let resolveFirst: ((answer: TickAnswer) => void) | null = null;
    const first = new Promise<TickAnswer>((resolve) => {
      resolveFirst = resolve;
    });

    const onTick = vi.fn(() => first);

    render(<RenderedProse {...fixture({ canTick: true, onTick })} />);

    fireEvent.click(checkboxes()[0]);
    fireEvent.click(checkboxes()[1]);

    // Only the first write has actually reached `onTick` — the second is
    // queued behind the still-pending promise.
    await waitFor(() => expect(onTick).toHaveBeenCalledTimes(1));
    expect(onTick).toHaveBeenCalledWith(0, true);

    await act(async () => {
      resolveFirst?.({ ok: true });
      await Promise.resolve();
    });

    await waitFor(() => expect(onTick).toHaveBeenCalledTimes(2));
    expect(onTick).toHaveBeenCalledWith(1, false);
  });

  it('puts the box back on an ordinary refusal', async () => {
    const onTick = vi.fn(async (): Promise<TickAnswer> => ({ ok: false, stale: false, html: null }));

    render(<RenderedProse {...fixture({ canTick: true, onTick })} />);

    const box = checkboxes()[0];

    fireEvent.click(box);
    expect(box.checked).toBe(true);

    await waitFor(() => expect(box.checked).toBe(false));
    expect(box.hasAttribute('checked')).toBe(false);
  });

  it('redraws the whole body from the server’s own html on a stale refusal', async () => {
    const onTick = vi.fn(
      async (): Promise<TickAnswer> => ({ ok: false, stale: true, html: '<p data-testid="fresh">fresh prose</p>' })
    );

    render(<RenderedProse {...fixture({ canTick: true, onTick })} />);

    fireEvent.click(checkboxes()[0]);

    await waitFor(() => expect(screen.queryByTestId('fresh')).not.toBeNull());
  });
});


it('shows the whole brief without a disclosure when the card owns scrolling', () => {
  heights = { scroll: 500, client: 100 };
  render(<RenderedProse {...fixture({ expanded: true, canTick: true })} />);
  expect(screen.getByTestId('focus-description-root').classList.contains('is-open')).toBe(true);
  expect(screen.queryByTestId('focus-description-toggle')).toBeNull();
  expect(checkboxes().every(box => !box.disabled)).toBe(true);
});
