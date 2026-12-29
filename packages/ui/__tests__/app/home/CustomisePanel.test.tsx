/**
 * `CustomisePanel` — the panel behind "Customise". Rendered by the server
 * and merely shown: this file holds no state, only visibility.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { CustomisePanel, type CustomisePanelProps, type CustomisePanelShape } from '../../../components/app/home/CustomisePanel';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function customise(overrides: Partial<CustomisePanelShape> = {}): CustomisePanelShape {
  return {
    how: 'Drag to arrange.',
    cardsHeading: 'Add a card',
    cardsRemoved: [{ card: 'badges', label: 'Your streak' }],
    boardsAddable: [{ id: 9, label: 'Space overview: Marketing' }],
    cardsNone: 'Nothing to add',
    cardsReset: { label: 'Reset cards', hint: 'Puts the cards back.', confirm: { title: '', body: '', confirm: '' } },
    hideCard: 'Hide card',
    missing: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<CustomisePanelProps> = {}): CustomisePanelProps {
  return {
    customise: customise(),
    arranging: true,
    icon,
    onRestoreCard: vi.fn(),
    onAddBoardCard: vi.fn(),
    onResetCards: vi.fn(),
    testID: 'panel',
    ...overrides,
  };
}

function draw(overrides: Partial<CustomisePanelProps> = {}) {
  return render(<CustomisePanel {...defaultProps(overrides)} />);
}

describe('visibility', () => {
  it('draws nothing at all outside arrange mode', () => {
    const { container } = draw({ arranging: false });

    expect(container.firstChild).toBeNull();
  });

  it('draws while arranging', () => {
    draw({ arranging: true });

    expect(screen.getByText('Drag to arrange.')).toBeTruthy();
  });
});

describe('the cards section', () => {
  it('offers a removed card and fires onRestoreCard with its name', () => {
    const onRestoreCard = vi.fn();

    draw({ onRestoreCard });

    fireEvent.click(screen.getByText('Your streak'));
    expect(onRestoreCard).toHaveBeenCalledWith('badges');
  });

  it('offers an addable board and fires onAddBoardCard with its id', () => {
    const onAddBoardCard = vi.fn();

    draw({ onAddBoardCard });

    fireEvent.click(screen.getByText('Space overview: Marketing'));
    expect(onAddBoardCard).toHaveBeenCalledWith(9);
  });

  it('fires onResetCards on the cards reset button', () => {
    const onResetCards = vi.fn();

    draw({ onResetCards });

    fireEvent.click(screen.getByText('Reset cards'));
    expect(onResetCards).toHaveBeenCalledTimes(1);
  });
});

describe('the swipe switch', () => {
  it('is not drawn where the host passes none', () => {
    draw();

    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('shows its state and asks for the opposite on a press', () => {
    const onToggle = vi.fn();

    draw({ swipes: { label: 'Swipe rows on a phone', on: true, onToggle } });

    const box = screen.getByRole('checkbox');

    expect(box.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Swipe rows on a phone')).toBeTruthy();
    fireEvent.click(box);
    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it('turns it on from off', () => {
    const onToggle = vi.fn();

    draw({ swipes: { label: 'Swipe rows on a phone', on: false, onToggle } });

    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onToggle).toHaveBeenCalledWith(true);
  });
});
