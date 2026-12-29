/**
 * `ReactionPicker` — the grid behind "Add reaction". Exercised in isolation
 * from `CommentThread`, which only decides WHEN to draw it.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ReactionPicker } from '../../../components/app/task/ReactionPicker';

describe('ReactionPicker', () => {
  it('draws one pressable per face, in order, including a repeat', () => {
    render(<ReactionPicker emoji={['👍', '👀', '👍']} onPick={vi.fn()} testID="picker" />);

    const buttons = screen.getByTestId('picker').querySelectorAll('[role="button"]');

    expect(buttons).toHaveLength(3);
    expect(buttons[0].textContent).toBe('👍');
    expect(buttons[1].textContent).toBe('👀');
    expect(buttons[2].textContent).toBe('👍');
  });

  it('draws an empty grid rather than refusing to render when handed no faces', () => {
    render(<ReactionPicker emoji={[]} onPick={vi.fn()} testID="picker" />);

    expect(screen.getByTestId('picker').querySelectorAll('[role="button"]')).toHaveLength(0);
  });

  // ⚠️ RED-MAKING EDIT: call `props.onPick` with anything other than the
  // pressed element's own `character` (a closed-over loop variable bug, a
  // hardcoded face) — this is the fixed-👍 defect, reproduced one file down.
  it('calls onPick with the EXACT face pressed', () => {
    const onPick = vi.fn();

    render(<ReactionPicker emoji={['👍', '🎉', '🔥']} onPick={onPick} testID="picker" />);
    fireEvent.click(screen.getByTestId('picker-1'));

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith('🎉');
  });

  it('names each button by its own face, for a reader with no pointer', () => {
    render(<ReactionPicker emoji={['🚀']} onPick={vi.fn()} testID="picker" />);

    expect(screen.getByTestId('picker-0').getAttribute('aria-label')).toBe('🚀');
  });
});
