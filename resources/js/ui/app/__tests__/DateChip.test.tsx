/**
 * `DateChip` — three tones, one finished string, no date arithmetic. Every
 * fact (`text`, `title`, `tone`) already arrived decided; this file asserts
 * the chip draws exactly what it was given and never re-derives it.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { DateChip, type DateChipShape } from '../DateChip';

function chip(overrides: Partial<DateChipShape> = {}): DateChipShape {
  return {
    text: 'Tomorrow',
    title: '04/09/2026',
    tone: 'plain',
    ...overrides,
  };
}

describe('the three tones', () => {
  it('plain: the neutral chip', () => {
    render(<DateChip chip={chip({ tone: 'plain' })} testID="due" />);

    const el = screen.getByTestId('due');

    expect(el.style.backgroundColor).not.toBe('');
  });

  it('overdue: the brick chip', () => {
    const { container: plainContainer } = render(<DateChip chip={chip({ tone: 'plain' })} testID="plain-due" />);
    const { container: overdueContainer } = render(<DateChip chip={chip({ tone: 'overdue' })} testID="overdue-due" />);

    const plain = plainContainer.querySelector('[data-testid="plain-due"]') as HTMLElement;
    const overdue = overdueContainer.querySelector('[data-testid="overdue-due"]') as HTMLElement;

    expect(overdue.style.backgroundColor).not.toBe(plain.style.backgroundColor);
  });

  it('urgent: drawn the same as overdue today, and is its own tone rather than a boolean — `.tasks-chip--urgent` and `.tasks-chip--overdue` are the same declaration', () => {
    const { container: overdueContainer } = render(<DateChip chip={chip({ tone: 'overdue' })} testID="overdue-due" />);
    const { container: urgentContainer } = render(<DateChip chip={chip({ tone: 'urgent' })} testID="urgent-due" />);

    const overdue = overdueContainer.querySelector('[data-testid="overdue-due"]') as HTMLElement;
    const urgent = urgentContainer.querySelector('[data-testid="urgent-due"]') as HTMLElement;

    expect(urgent.style.backgroundColor).toBe(overdue.style.backgroundColor);
  });
});

describe('the text and title', () => {
  it('draws the finished text and carries the full date as a tooltip, never recomputing either', () => {
    render(<DateChip chip={chip({ text: '3 Oct', title: '03/10/2026' })} />);

    const text = screen.getByText('3 Oct');

    expect(text.getAttribute('title')).toBe('03/10/2026');
  });
});

describe('the optional glyph', () => {
  it('draws nothing extra when the chip carries no glyph, as on Search', () => {
    const icon = vi.fn();

    render(<DateChip chip={chip({ glyph: null })} icon={icon} />);

    expect(icon).not.toHaveBeenCalled();
  });

  it('asks the icon slot only when both the chip and the caller offer one', () => {
    const icon = vi.fn((glyph: string) => <span data-testid={`icon:${glyph}`} />);

    render(<DateChip chip={chip({ glyph: 'fas fa-calendar' })} icon={icon} />);

    expect(icon).toHaveBeenCalledWith('fas fa-calendar');
    expect(screen.getByTestId('icon:fas fa-calendar')).toBeTruthy();
  });

  it('draws no glyph when the chip has one but the caller offers no icon slot', () => {
    render(<DateChip chip={chip({ glyph: 'fas fa-calendar' })} />);

    expect(screen.queryByTestId(/^icon:/)).toBeNull();
  });
});
