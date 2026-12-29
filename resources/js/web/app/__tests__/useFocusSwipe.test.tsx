import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useFocusSwipe } from '../useFocusSwipe';

function draw(enabled = true) {
  const next = vi.fn(), previous = vi.fn();
  function Card() {
    const swipe = useFocusSwipe({ enabled, onNext: next, onPrevious: previous });
    return <div {...swipe} ref={node => { if (node) node.setPointerCapture = vi.fn(); }}>
      <button data-testid="focus-next-preview" onClick={next}>Next preview</button>
      <div data-testid="focus-card"><h1 data-testid="focus-title">Task</h1>
        <button>Done</button><p data-testid="brief">Selectable brief</p></div>
    </div>;
  }
  render(<Card />);
  return { next, previous };
}
function pointer(target: Element, type: string, x: number, y = 0) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperties(event, { isPrimary: { value: true }, pointerId: { value: 1 }, pointerType: { value: 'mouse' } });
  fireEvent(target, event);
}

it('drags the card left or right and restores its transform on release', () => {
  const { next, previous } = draw();
  const title = screen.getByTestId('focus-title'), card = screen.getByTestId('focus-card');
  pointer(title, 'pointerdown', 200);
  pointer(title, 'pointermove', 90);
  expect(card.style.transform).toBe('translateX(-110px)');
  pointer(title, 'pointerup', 90);
  expect(next).toHaveBeenCalledTimes(1);
  expect(card.style.transform).toBe('');
  pointer(title, 'pointerdown', 90);
  pointer(title, 'pointerup', 200);
  expect(previous).toHaveBeenCalledTimes(1);
});

it('leaves brief selection, buttons, vertical scroll, short drags and cancelled drags alone', () => {
  const { next, previous } = draw();
  for (const target of [screen.getByText('Done'), screen.getByTestId('brief')]) {
    pointer(target, 'pointerdown', 200); pointer(target, 'pointerup', 0);
  }
  const title = screen.getByTestId('focus-title');
  pointer(title, 'pointerdown', 200); pointer(title, 'pointerup', 190);
  pointer(title, 'pointerdown', 200); pointer(title, 'pointermove', 190, 100); pointer(title, 'pointerup', 0, 100);
  pointer(title, 'pointerdown', 200); pointer(title, 'pointercancel', 100); pointer(title, 'pointerup', 0);
  expect(next).not.toHaveBeenCalled(); expect(previous).not.toHaveBeenCalled();
});

it('does not navigate while a run or an action has disabled dragging', () => {
  const { next } = draw(false);
  const title = screen.getByTestId('focus-title');
  pointer(title, 'pointerdown', 200); pointer(title, 'pointerup', 0);
  expect(next).not.toHaveBeenCalled();
});


it('drags the next preview into place and does not also activate its click or go backwards', () => {
  const { next, previous } = draw();
  const preview = screen.getByTestId('focus-next-preview');
  pointer(preview, 'pointerdown', 300);
  pointer(preview, 'pointermove', 180);
  expect(preview.style.transform).toContain('translateX(-120px)');
  expect(screen.getByTestId('focus-card').style.transform).toBe('translateX(-120px)');
  pointer(preview, 'pointerup', 180);
  fireEvent.click(preview, { detail: 1 });
  expect(next).toHaveBeenCalledTimes(1);
  expect(preview.style.transform).toBe('');
  pointer(preview, 'pointerdown', 180);
  pointer(preview, 'pointerup', 300);
  expect(previous).not.toHaveBeenCalled();
});

it('returns a cancelled preview drag without navigating', () => {
  const { next } = draw();
  const preview = screen.getByTestId('focus-next-preview');
  pointer(preview, 'pointerdown', 300);
  pointer(preview, 'pointermove', 190);
  pointer(preview, 'pointercancel', 190);
  expect(preview.style.transform).toBe('');
  expect(next).not.toHaveBeenCalled();
});

it('opens a tapped preview once and keeps keyboard activation available', () => {
  const { next } = draw();
  const preview = screen.getByTestId('focus-next-preview');
  pointer(preview, 'pointerdown', 300);
  pointer(preview, 'pointerup', 300);
  fireEvent.click(preview, { detail: 1 });
  expect(next).toHaveBeenCalledTimes(1);
  fireEvent.click(preview, { detail: 0 });
  expect(next).toHaveBeenCalledTimes(2);
});
