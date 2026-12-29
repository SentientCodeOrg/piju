/**
 * `HoistedPanel` with a `slot`: it flips rather than covering the slot, keeps clear of the phone's bottom bar,
 * hides while the slot is scrolled out of view, and re-places itself when its own content grows.
 */
import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HoistedPanel } from '../HoistedPanel';

type Box = { top: number; left: number; width: number; height: number };

const rect = ({ top, left, width, height }: Box): DOMRect =>
  ({ top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

let observed: (() => void) | null = null;

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) {
      observed = callback;
    }

    observe(): void {}

    disconnect(): void {}
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  observed = null;
  document.querySelectorAll('.app-bottom-bar').forEach((node) => node.remove());
});

/** Stubs every box the panel measures: the marker (where it would sit), the panel itself, and the slot. */
function mount(marker: Box, panel: Box, slot: Box | null, onAway?: (away: boolean) => void, scroller?: Box) {
  const slotRef = { current: null as HTMLDivElement | null };
  const Host = (): React.ReactElement => (
    <div data-testid="scroller" style={{ overflowY: 'auto' }}>
      <div ref={slotRef} data-testid="slot" />
      <HoistedPanel slot={slot === null ? undefined : () => slotRef.current} onAway={onAway}>
        <div data-testid="content" />
      </HoistedPanel>
    </div>
  );
  const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.getAttribute('data-testid') === 'task-hoisted-panel') return rect(panel);
    if (this.getAttribute('data-testid') === 'slot') return rect(slot ?? { top: 0, left: 0, width: 0, height: 0 });
    if (this.getAttribute('data-testid') === 'scroller') return rect(scroller ?? { top: 0, left: 0, width: 1000, height: 800 });
    if (this.classList.contains('app-bottom-bar')) return rect({ top: 736, left: 0, width: 1000, height: 64 });
    if (this.tagName === 'SPAN') return rect(marker);

    return rect({ top: 0, left: 0, width: 0, height: 0 });
  });
  const utils = render(<Host />);
  const panelNode = (): HTMLElement => screen.getByTestId('task-hoisted-panel');

  return { ...utils, spy, panelNode, setPanel: (next: Box) => { panel = next; }, setSlot: (next: Box) => { slot = next; } };
}

describe('HoistedPanel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('without a slot it clamps to the window as it always did', () => {
    const { panelNode } = mount({ top: 100, left: 900, width: 0, height: 0 }, { top: 0, left: 0, width: 380, height: 300 }, null);

    expect(panelNode().style.left).toBe(`${1000 - 8 - 380}px`);
    expect(panelNode().style.top).toBe('100px');
  });

  it('flips to the slot\'s left when the right has no room, never over the slot', () => {
    const { panelNode } = mount({ top: 100, left: 908, width: 0, height: 0 }, { top: 0, left: 0, width: 380, height: 300 }, { top: 100, left: 760, width: 140, height: 40 });

    expect(panelNode().style.left).toBe(`${760 - 8 - 380}px`);
  });

  it('with no room on either side, it goes under the slot — or over it when under does not fit', () => {
    const under = mount({ top: 100, left: 700, width: 0, height: 0 }, { top: 0, left: 0, width: 380, height: 300 }, { top: 100, left: 300, width: 392, height: 40 });

    expect(under.panelNode().style.top).toBe(`${140 + 8}px`);
    under.unmount();
    vi.restoreAllMocks();

    const over = mount({ top: 600, left: 700, width: 0, height: 0 }, { top: 0, left: 0, width: 380, height: 300 }, { top: 600, left: 300, width: 392, height: 40 });

    expect(over.panelNode().style.top).toBe(`${600 - 8 - 300}px`);
  });

  it('keeps clear of the phone\'s bottom bar', () => {
    const bar = document.createElement('nav');

    bar.className = 'app-bottom-bar';
    document.body.appendChild(bar);

    const { panelNode } = mount({ top: 600, left: 100, width: 0, height: 0 }, { top: 0, left: 0, width: 380, height: 300 }, { top: 600, left: 0, width: 92, height: 40 });

    expect(panelNode().style.top).toBe(`${736 - 8 - 300}px`);
  });

  it('hides while the slot is scrolled out of its box, and says so; shows again when it returns', () => {
    const onAway = vi.fn();
    const { panelNode, setSlot } = mount(
      { top: 100, left: 100, width: 0, height: 0 }, { top: 0, left: 0, width: 380, height: 300 }, { top: 100, left: 0, width: 92, height: 40 },
      onAway, { top: 60, left: 0, width: 1000, height: 700 }
    );

    expect(panelNode().style.visibility).not.toBe('hidden');

    setSlot({ top: 0, left: 0, width: 92, height: 40 });
    act(() => window.dispatchEvent(new Event('scroll')));
    expect(panelNode().style.visibility).toBe('hidden');
    expect(onAway).toHaveBeenLastCalledWith(true);

    setSlot({ top: 200, left: 0, width: 92, height: 40 });
    act(() => window.dispatchEvent(new Event('scroll')));
    expect(panelNode().style.visibility).not.toBe('hidden');
    expect(onAway).toHaveBeenLastCalledWith(false);
  });

  it('re-places itself when its own content grows, with no render of its own', () => {
    const { panelNode, setPanel } = mount({ top: 400, left: 100, width: 0, height: 0 }, { top: 0, left: 0, width: 380, height: 200 }, null);

    expect(panelNode().style.top).toBe('400px');

    setPanel({ top: 0, left: 0, width: 380, height: 500 });
    act(() => observed?.());
    expect(panelNode().style.top).toBe(`${800 - 8 - 500}px`);
  });
});
