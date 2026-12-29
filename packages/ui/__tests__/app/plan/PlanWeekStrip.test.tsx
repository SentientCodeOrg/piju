/**
 * `PlanWeekStrip` — the seven day pills. `plan.blade.php:660-723`'s own
 * rule: all seven always render; `data-plan-past` is the FACT
 * (`pill.isPast`), `hidden` is the STATE the fold reads — two attributes on
 * purpose, and this suite pins that they are not the same thing.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { PlanWeekStrip, type PlanWeekStripLinkOptions, type PlanWeekStripPill, type PlanWeekStripProps } from '../../../components/app/plan/PlanWeekStrip';

// ⚠️ FORWARDS `stretch` AS A REAL `style`, `PlanHeadHost.tsx`'s own
// `renderLink`/`WEEK_PILL_STRETCH_STYLE` precedent, not this fixture's own
// invention — this file has no seam of its own to prove `stretch` reaches
// the DOM other than mirroring the one the real host uses.
function renderLink(href: string, content: React.ReactNode, options?: PlanWeekStripLinkOptions): React.ReactNode {
  return (
    <a
      href={href}
      title={options?.title}
      aria-label={options?.accessibilityLabel}
      aria-current={options?.ariaCurrent === true ? 'true' : undefined}
      hidden={options?.hidden === true ? true : undefined}
      data-testid={options?.testID}
      data-plan-pill={options?.dataSet?.planPill}
      data-plan-past={options?.dataSet?.planPast}
      style={options?.stretch === true ? { flexGrow: 1, flexBasis: 0, minWidth: 0, maxWidth: 352 } : undefined}
    >
      {content}
    </a>
  );
}

function pill(overrides: Partial<PlanWeekStripPill> = {}): PlanWeekStripPill {
  return {
    day: '2026-09-14',
    dow: 'Mon',
    dateNumber: '14',
    href: '/plan?day=2026-09-14',
    isShown: false,
    isToday: false,
    isPast: false,
    hidden: false,
    over: false,
    load: 40,
    totalText: '2h',
    saidText: 'Planned 1h · Meetings 1h',
    ...overrides,
  };
}

function baseProps(overrides: Partial<PlanWeekStripProps> = {}): PlanWeekStripProps {
  return {
    ariaLabel: 'Days of this week',
    pills: [pill()],
    renderLink,
    testID: 'plan-week',
    ...overrides,
  };
}

describe('PlanWeekStrip', () => {
  it('draws one link per pill, keyed by day', () => {
    render(
      <PlanWeekStrip
        {...baseProps({
          pills: [pill({ day: '2026-09-14' }), pill({ day: '2026-09-15' })],
        })}
      />
    );

    expect(screen.getByTestId('plan-week-pill-2026-09-14')).not.toBeNull();
    expect(screen.getByTestId('plan-week-pill-2026-09-15')).not.toBeNull();
  });

  it('draws data-plan-past from isPast alone, independent of hidden', () => {
    render(<PlanWeekStrip {...baseProps({ pills: [pill({ isPast: true, hidden: false })] })} />);

    const node = screen.getByTestId('plan-week-pill-2026-09-14');

    expect(node.getAttribute('data-plan-past')).toBe('');
    expect(node.hasAttribute('hidden')).toBe(false);
  });

  it('draws hidden only where the fold says so, even on a past day', () => {
    render(<PlanWeekStrip {...baseProps({ pills: [pill({ isPast: true, hidden: true })] })} />);

    expect(screen.getByTestId('plan-week-pill-2026-09-14').hasAttribute('hidden')).toBe(true);
  });

  it('draws neither data-plan-past nor hidden on a day ahead of us', () => {
    render(<PlanWeekStrip {...baseProps({ pills: [pill({ isPast: false, hidden: false })] })} />);

    const node = screen.getByTestId('plan-week-pill-2026-09-14');

    expect(node.hasAttribute('data-plan-past')).toBe(false);
    expect(node.hasAttribute('hidden')).toBe(false);
  });

  it('carries the day AND its figures in the accessible name, not just a date', () => {
    render(<PlanWeekStrip {...baseProps({ pills: [pill({ saidText: 'Planned 2h · Meetings 1h' })] })} />);

    expect(screen.getByTestId('plan-week-pill-2026-09-14').getAttribute('aria-label')).toBe('Planned 2h · Meetings 1h');
  });

  it('marks the shown day aria-current', () => {
    render(<PlanWeekStrip {...baseProps({ pills: [pill({ isShown: true })] })} />);

    expect(screen.getByTestId('plan-week-pill-2026-09-14').getAttribute('aria-current')).toBe('true');
  });

  it('draws the day total only when there is one — an empty total for a quiet day', () => {
    render(<PlanWeekStrip {...baseProps({ pills: [pill({ totalText: '' })] })} />);

    // The total node still renders (min-height holds the pill's height); it
    // is simply empty — a strip of seven zeroes would be noise.
    expect(screen.getByTestId('plan-week-pill-2026-09-14-total').textContent).toBe('');
  });

  it('draws the day total when there is one', () => {
    render(<PlanWeekStrip {...baseProps({ pills: [pill({ totalText: '2h' })] })} />);

    expect(screen.getByTestId('plan-week-pill-2026-09-14-total').textContent).toBe('2h');
  });

  // Defect A — measured on the running page at 1440px: the strip `<nav>`
  // was 1162px wide but every pill anchor sat at 27–43px, stopping around
  // x≈486. `styles.pill` (the `<View>` this file draws) is not the strip's
  // flex child — `renderLink`'s anchor is — so growth has to reach THAT
  // node via `PlanWeekStripLinkOptions.stretch`. See this file's own top
  // docblock's `stretch` paragraph.
  it('marks every pill anchor to stretch, so renderLink can grow it — the strip\'s real flex child', () => {
    render(
      <PlanWeekStrip
        {...baseProps({
          pills: [pill({ day: '2026-09-14' }), pill({ day: '2026-09-15' })],
        })}
      />
    );

    expect(screen.getByTestId('plan-week-pill-2026-09-14').style.flexGrow).toBe('1');
    expect(screen.getByTestId('plan-week-pill-2026-09-15').style.flexGrow).toBe('1');
  });

  // ⚠️ Hidden pills must keep taking no share of the row — `plan.blade.php`'s
  // own "THE PILLS ARE HIDDEN, NEVER DROPPED" rule (this file's own top
  // docblock). `stretch` still reaches a hidden pill's anchor (there is no
  // reason to special-case it), but `hidden` — a SEPARATE attribute —
  // already removes it from layout via `[hidden]{display:none!important}`;
  // this test pins that the two are independent, not that `stretch` is
  // gated on `!hidden`.
  it('still marks a hidden pill to stretch, but the anchor carries hidden regardless', () => {
    render(<PlanWeekStrip {...baseProps({ pills: [pill({ isPast: true, hidden: true })] })} />);

    const node = screen.getByTestId('plan-week-pill-2026-09-14');

    expect(node.style.flexGrow).toBe('1');
    expect(node.hasAttribute('hidden')).toBe(true);
  });
});
