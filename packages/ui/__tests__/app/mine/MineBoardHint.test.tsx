/**
 * `MineBoardHint` — the board's "a card can be dragged" disclosure. See the
 * component's own top docblock for why gating is entirely the CALLER's
 * (mounting this component already answers `board-hint.blade.php:35-38`'s
 * four-part condition) and why open/closed is local state, never a prop.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { MineBoardHint, type MineBoardHintProps } from '../../../components/app/mine/MineBoardHint';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(overrides: Partial<MineBoardHintProps> = {}): MineBoardHintProps {
  return {
    text: 'Drag a card to reorder it or move it to another column. Click to open it.',
    show: 'Show the hint',
    hide: 'Hide the hint',
    icon,
    testID: 'hint',
    ...overrides,
  };
}

function draw(overrides: Partial<MineBoardHintProps> = {}) {
  return render(<MineBoardHint {...defaultProps(overrides)} />);
}

describe('the toggle button — data-hint-toggle="board", both labels riding on it', () => {
  it('carries data-hint-toggle="board" and both data-hint-show/data-hint-hide, whatever state it is in', () => {
    draw();

    const toggle = screen.getByTestId('hint-toggle');

    expect(toggle.getAttribute('data-hint-toggle')).toBe('board');
    expect(toggle.getAttribute('data-hint-show')).toBe('Show the hint');
    expect(toggle.getAttribute('data-hint-hide')).toBe('Hide the hint');
  });

  it('draws the circle-question glyph', () => {
    draw();
    expect(screen.getByTestId('icon:fas fa-circle-question')).toBeTruthy();
  });

  it('aria-controls points at the text node\'s own id, tasks-hint-board', () => {
    draw();

    expect(screen.getByTestId('hint-toggle').getAttribute('aria-controls')).toBe('tasks-hint-board');
    expect(screen.getByTestId('hint-text').getAttribute('id')).toBe('tasks-hint-board');
  });
});

describe('every load starts folded — hint.blade.php\'s own rule', () => {
  it('the text is hidden, aria-expanded is false, and the button reads Show', () => {
    draw();

    const toggle = screen.getByTestId('hint-toggle');

    expect(getComputedStyle(screen.getByTestId('hint-text')).display).toBe('none');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Show the hint');
    expect(toggle.getAttribute('title')).toBe('Show the hint');
  });

  it('draws the drag-arrows glyph and the sentence inside the (folded) text node regardless', () => {
    draw();

    expect(screen.getByTestId('icon:fas fa-up-down-left-right')).toBeTruthy();
    expect(screen.getByTestId('hint-text').textContent).toContain('Drag a card to reorder it or move it to another column. Click to open it.');
  });
});

describe('pressing the toggle opens and closes it, with no server round trip', () => {
  it('reveals the text, flips aria-expanded, and swaps the label to Hide', () => {
    draw();

    fireEvent.click(screen.getByTestId('hint-toggle'));

    const toggle = screen.getByTestId('hint-toggle');

    expect(getComputedStyle(screen.getByTestId('hint-text')).display).not.toBe('none');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Hide the hint');
    expect(toggle.getAttribute('title')).toBe('Hide the hint');
  });

  it('folds back on a second press, restoring Show', () => {
    draw();

    const toggle = screen.getByTestId('hint-toggle');

    fireEvent.click(toggle);
    fireEvent.click(toggle);

    expect(getComputedStyle(screen.getByTestId('hint-text')).display).toBe('none');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Show the hint');
  });
});
