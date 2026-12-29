/**
 * `MineSectionDrag` — the DOM node a heading is dragged by.
 *
 * ⚠️ THE MARKS ARE ALL-OR-NOTHING. `sectionDrag.ts` reads the id and the group
 * key off the element it matched `mouseHandleSelector` against, and its
 * `accepts()` asks whether that element exists at all — so a heading nobody may
 * reorder must wear none of them rather than an empty id, or a mouse would
 * pick up the unsectioned bucket and be refused a landing.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { armMineSectionDrag } = vi.hoisted(() => ({
  armMineSectionDrag: vi.fn<(container: HTMLElement, handlers: { onSectionDropped: (drop: unknown) => void }) => Promise<void>>(
    async () => undefined
  ),
}));

vi.mock('../sectionDrag', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sectionDrag')>()),
  armMineSectionDrag,
}));

import { MineSectionDrag, type MineSectionDragProps } from '../MineSectionDrag';

function props(overrides: Partial<MineSectionDragProps> = {}): MineSectionDragProps {
  return {
    groupKey: 'section-11',
    sectionId: '11',
    name: 'To do',
    canArrange: true,
    onSectionDropped: vi.fn(),
    children: <span data-testid="head">To do</span>,
    ...overrides,
  };
}

/** The heading, inside the grid `MineListView` draws around it. */
function draw(overrides: Partial<MineSectionDragProps> = {}) {
  return render(
    <div role="grid" data-testid="grid">
      <div role="rowgroup">
        <div role="row">
          <MineSectionDrag {...props(overrides)} />
        </div>
      </div>
    </div>
  );
}

function wrapper(): HTMLElement {
  return screen.getByTestId('head').parentElement as HTMLElement;
}

beforeEach(() => {
  armMineSectionDrag.mockClear();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the marks', () => {
  it('names the section, its group and its own words for the ghost', () => {
    draw();

    const box = wrapper();

    expect(box.hasAttribute('data-mine-section-head')).toBe(true);
    expect(box.getAttribute('data-mine-section-id')).toBe('11');
    expect(box.getAttribute('data-mine-section-group')).toBe('section-11');
    expect(box.getAttribute('data-mine-section-name')).toBe('To do');
  });

  it('wears none of them for the unsectioned bucket — list.blade.php:836s own $isRealSection', () => {
    draw({ sectionId: null, groupKey: 'unsectioned', name: 'No section' });

    const box = wrapper();

    expect(box.hasAttribute('data-mine-section-head')).toBe(false);
    expect(box.hasAttribute('data-mine-section-id')).toBe(false);
  });

  it('wears none of them for a reader who may not arrange', () => {
    draw({ canArrange: false });

    expect(wrapper().hasAttribute('data-mine-section-head')).toBe(false);
  });

  it('reads an empty section id as no section at all', () => {
    draw({ sectionId: '' });

    expect(wrapper().hasAttribute('data-mine-section-head')).toBe(false);
  });
});

describe('the cursor — app.css:7111-7117, which Tier A refuses by name', () => {
  it('promises a move on a heading that moves', () => {
    draw();

    expect(wrapper().style.cursor).toBe('grab');
  });

  it('promises nothing on one that does not', () => {
    draw({ canArrange: false });

    expect(wrapper().style.cursor).toBe('');
  });
});

describe('arming', () => {
  it('arms the engine on the grid above it, which no tier can put a ref on', () => {
    draw();

    expect(armMineSectionDrag).toHaveBeenCalledTimes(1);
    expect(armMineSectionDrag.mock.calls[0][0]).toBe(screen.getByTestId('grid'));
  });

  it('asks once per mounted heading and never again on a re-render', () => {
    const { rerender } = draw();

    rerender(
      <div role="grid" data-testid="grid">
        <div role="rowgroup">
          <div role="row">
            <MineSectionDrag {...props({ name: 'Doing' })} />
          </div>
        </div>
      </div>
    );

    expect(armMineSectionDrag).toHaveBeenCalledTimes(1);
  });

  it('arms nothing where there is no grid — a fixture, a story, a test', () => {
    render(<MineSectionDrag {...props()} />);

    expect(armMineSectionDrag).not.toHaveBeenCalled();
  });

  // ⚠️ The engine is armed ONCE, for the life of the list, and never re-armed
  // — so the callback it holds has to be a door onto the CURRENT render's.
  it('calls the latest onSectionDropped, not the one the engine was armed with', () => {
    const first = vi.fn();
    const second = vi.fn();

    const { rerender } = draw({ onSectionDropped: first });

    rerender(
      <div role="grid" data-testid="grid">
        <div role="rowgroup">
          <div role="row">
            <MineSectionDrag {...props({ onSectionDropped: second })} />
          </div>
        </div>
      </div>
    );

    const handlers = armMineSectionDrag.mock.calls[0][1];

    handlers.onSectionDropped({ sectionId: '11', groupKey: 'section-11', toIndex: 2 });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ sectionId: '11', groupKey: 'section-11', toIndex: 2 });
  });
});

describe('what it draws', () => {
  it('is a wrapper and nothing else — the strip below it draws the whole box', () => {
    draw();

    expect(wrapper().textContent).toBe('To do');
    expect(wrapper().className).toBe('');
  });
});
