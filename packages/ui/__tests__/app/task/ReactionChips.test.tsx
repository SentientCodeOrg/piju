/**
 * `ReactionChips` — the chip tray split out of `CommentThread.tsx`. Exercised
 * with props and callbacks only; see `CommentThread.test.tsx`'s own
 * "reaction chips" describe block for the equivalent behaviour asserted
 * through the full comment row.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ReactionChips, type ReactionChipItem } from '../../../components/app/task/ReactionChips';

function chip(over: Partial<ReactionChipItem> = {}): ReactionChipItem {
  return { emoji: '👍', count: 3, mine: true, title: 'Alice and 1 more reacted with 👍', ...over };
}

describe('reactive pills', () => {
  it('draws the emoji and the count, and toggles with the ON-SCREEN `mine`', () => {
    const onToggle = vi.fn();

    render(<ReactionChips reactions={[chip()]} canReact onToggle={onToggle} testID="row" />);

    const pill = screen.getByTestId('row-reaction-👍');

    expect(pill.textContent).toBe('👍 3');
    fireEvent.click(pill);
    expect(onToggle).toHaveBeenCalledWith('👍', true);
  });

  it('uses the pre-composed `title` as the accessible name', () => {
    render(<ReactionChips reactions={[chip()]} canReact onToggle={vi.fn()} testID="row" />);

    expect(screen.getByTestId('row-reaction-👍').getAttribute('aria-label')).toBe('Alice and 1 more reacted with 👍');
  });

  it('falls back to a bare "emoji count" accessible name when `title` is null', () => {
    render(<ReactionChips reactions={[chip({ emoji: '🎉', title: null })]} canReact onToggle={vi.fn()} testID="row" />);

    expect(screen.getByTestId('row-reaction-🎉').getAttribute('aria-label')).toBe('🎉 3');
  });

  it('draws a plain, non-interactive pill when the viewer may not react', () => {
    const onToggle = vi.fn();

    render(<ReactionChips reactions={[chip()]} canReact={false} onToggle={onToggle} testID="row" />);

    const pill = screen.getByTestId('row-reaction-👍');

    expect(pill.getAttribute('role')).not.toBe('button');
    fireEvent.click(pill);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('draws nothing for an empty list', () => {
    const { container } = render(<ReactionChips reactions={[]} canReact onToggle={vi.fn()} testID="row" />);

    expect(container.textContent).toBe('');
  });
});
