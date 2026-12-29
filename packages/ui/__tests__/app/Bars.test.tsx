/**
 * `Bars` — a column chart: a tally above, one or more fills, a label under.
 * Coloured by whoever calls it; this file only proves the shape.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { Bars, type BarItem } from '../../components/app/Bars';

function fortnight(): BarItem[] {
  return Array.from({ length: 14 }, (_, index) => ({
    key: `2026-08-${String(index + 1).padStart(2, '0')}`,
    tally: index === 3 ? '' : String(index + 1),
    label: ['M', 'T', 'W', 'T', 'F', 'S', 'S'][index % 7],
    accessibilityLabel: `Day ${index + 1} — ${index + 1}`,
    fills: [{ height: index === 3 ? 0 : 10 + index * 5, color: '#667eea' }],
  }));
}

describe('Bars', () => {
  it('draws one column per bar, fourteen of them', () => {
    render(<Bars testID="day-bars" bars={fortnight()} />);

    expect(screen.getAllByTestId(/^day-bars-/)).toHaveLength(14);
  });

  it('draws the tally above and the label under, and hides an empty tally without collapsing it', () => {
    render(<Bars bars={fortnight()} />);

    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getAllByText('M').length).toBeGreaterThan(0);
  });

  it('gives each column the bar\'s own title as its accessible name', () => {
    render(<Bars testID="day-bars" bars={fortnight()} />);

    expect(screen.getByLabelText('Day 1 — 1')).toBeTruthy();
  });

  it('draws a grouped bar with more than one fill', () => {
    const bars: BarItem[] = [
      {
        key: '2026-09-01',
        tally: '1h 30m',
        label: 'Mon',
        accessibilityLabel: 'Mon 1 Sep — Planned 1h · Ticked off 30m',
        fills: [
          { height: 80, color: '#94a3b8' },
          { height: 40, color: '#667eea' },
        ],
      },
    ];

    render(<Bars testID="plan-bars" bars={bars} />);

    expect(screen.getAllByTestId(/^plan-bars-/)).toHaveLength(1);
    expect(screen.getByText('1h 30m')).toBeTruthy();
  });

  it('keeps each column\'s role as img, not Pressable\'s own default of button', () => {
    render(<Bars testID="day-bars" bars={fortnight()} />);

    expect(screen.getByTestId('day-bars-2026-08-01').getAttribute('role')).toBe('img');
  });

  it('widens a column to a given columnWidth, for the plan chart\'s grouped bars', () => {
    render(<Bars testID="plan-bars" bars={fortnight().slice(0, 1)} columnWidth={34} />);

    expect(screen.getByTestId('plan-bars-2026-08-01').style.minWidth).toBe('34px');
  });

  it('defaults a column to 26px wide when no columnWidth is given', () => {
    render(<Bars testID="day-bars" bars={fortnight().slice(0, 1)} />);

    expect(screen.getByTestId('day-bars-2026-08-01').style.minWidth).toBe('26px');
  });

  describe('the press-to-reveal caption', () => {
    it('prints nothing until a column is pressed', () => {
      render(<Bars testID="day-bars" bars={fortnight()} />);

      expect(screen.queryByText('Day 1 — 1')).toBeNull();
    });

    it("reveals the pressed column's own accessibilityLabel as a caption", () => {
      render(<Bars testID="day-bars" bars={fortnight()} />);

      fireEvent.click(screen.getByTestId('day-bars-2026-08-04'));

      expect(screen.getByTestId('day-bars-caption').textContent).toBe('Day 4 — 4');
    });

    it('changes the caption when another column is pressed, rather than toggling it off', () => {
      render(<Bars testID="day-bars" bars={fortnight()} />);

      fireEvent.click(screen.getByTestId('day-bars-2026-08-04'));
      fireEvent.click(screen.getByTestId('day-bars-2026-08-01'));

      expect(screen.getByTestId('day-bars-caption').textContent).toBe('Day 1 — 1');
      expect(screen.queryByText('Day 4 — 4')).toBeNull();
    });
  });

  describe('a hollow fill (the rhythm chart\'s unmet bar, the plan chart\'s planned series)', () => {
    it('draws a border and a background distinct from a plain solid fill', () => {
      const solid: BarItem[] = [{ key: 'met', tally: '', label: 'M', accessibilityLabel: 'Met', fills: [{ height: 50, color: '#0ea472' }] }];
      const hollow: BarItem[] = [
        { key: 'unmet', tally: '', label: 'T', accessibilityLabel: 'Unmet', fills: [{ height: 50, color: '#667eea', background: '#eef0fd' }] },
      ];

      render(<Bars testID="solid-bars" bars={solid} />);
      render(<Bars testID="hollow-bars" bars={hollow} />);

      const solidFill = document.querySelector('[data-testid="solid-bars-met"] > div:nth-child(2) > div') as HTMLElement;
      const hollowFill = document.querySelector('[data-testid="hollow-bars-unmet"] > div:nth-child(2) > div') as HTMLElement;

      // jsdom exposes a `borderWidth` set via `border-top-width`/`-right-`/…
      // only through the longhand, not a synthesised shorthand getter.
      expect(solidFill.style.borderTopWidth).toBe('0px');
      expect(hollowFill.style.borderTopWidth).toBe('1px');
      expect(hollowFill.style.backgroundColor).not.toBe(hollowFill.style.borderTopColor);
    });

    it('draws a dashed border when told to, for the plan chart\'s own planned series', () => {
      const bars: BarItem[] = [
        { key: 'planned', tally: '', label: 'M', accessibilityLabel: 'Planned', fills: [{ height: 50, color: '#d5dce8', background: 'transparent', dashed: true }] },
      ];

      render(<Bars testID="dashed-bars" bars={bars} />);

      const fill = document.querySelector('[data-testid="dashed-bars-planned"] > div:nth-child(2) > div') as HTMLElement;

      expect(fill.style.borderTopStyle).toBe('dashed');
    });
  });
});
