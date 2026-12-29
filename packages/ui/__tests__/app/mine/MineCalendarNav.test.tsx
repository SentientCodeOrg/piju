/**
 * `MineCalendarNav` — the calendar's own bar: prev / label / next, plus the
 * `days` window's span ± stepper. Every marker gets a test that renders the
 * REAL component and asserts the selector matches at least one node
 * (`stage4a-contract.md` §4).
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MineCalendarNav,
  type MineCalendarNavLinkOptions,
  type MineCalendarNavProps,
} from '../../../components/app/mine/MineCalendarNav';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** `dataSet`'s own `data-`+kebab-case rule — `packages/ui/primitives.tsx:104-105`'s rule, restated so this stand-in `renderLink` forwards `options.dataSet` onto the real anchor exactly as every shipped `renderLink` (`CalendarHost.tsx`'s own `attrsFromDataSet`, `AgendaHost.tsx`'s identical twin) already does. */
function attrsFromDataSet(dataSet: Record<string, string | number>): Record<string, string> {
  const out: Record<string, string> = {};

  for (const [key, value] of Object.entries(dataSet)) {
    out[`data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`] = String(value);
  }

  return out;
}

function renderLink(href: string, content: React.ReactNode, options?: MineCalendarNavLinkOptions): React.ReactNode {
  return (
    <a
      href={href}
      title={options?.title}
      aria-label={options?.accessibilityLabel}
      data-testid={options?.testID}
      {...(options?.dataSet !== undefined ? attrsFromDataSet(options.dataSet) : {})}
    >
      {content}
    </a>
  );
}

function baseProps(overrides: Partial<MineCalendarNavProps> = {}): MineCalendarNavProps {
  return {
    label: 'September 2026',
    previous: { href: '/mine?cal=month&month=2026-08', label: 'Previous month' },
    next: { href: '/mine?cal=month&month=2026-10', label: 'Next month' },
    current: { href: '/mine?cal=month&month=2026-09', label: 'Today' },
    here: false,
    span: null,
    renderLink,
    icon,
    testID: 'cal-nav',
    ...overrides,
  };
}

describe('markers', () => {
  it('data-mine-cal-nav sits on the root', () => {
    const { container } = render(<MineCalendarNav {...baseProps()} />);

    expect(container.querySelectorAll('[data-mine-cal-nav]').length).toBeGreaterThan(0);
  });
});

describe('prev / label / next', () => {
  it('draws the window\'s own label', () => {
    render(<MineCalendarNav {...baseProps()} />);

    expect(screen.getByTestId('cal-nav-label').textContent).toBe('September 2026');
  });

  it('prev is a real link, carrying the mode\'s own label as both href target and accessible name', () => {
    render(<MineCalendarNav {...baseProps()} />);

    const prev = screen.getByTestId('cal-nav-prev');

    expect(prev.tagName).toBe('A');
    expect(prev.getAttribute('href')).toBe('/mine?cal=month&month=2026-08');
    expect(prev.getAttribute('aria-label')).toBe('Previous month');
    expect(prev.getAttribute('title')).toBe('Previous month');
  });

  it('next is a real link, symmetric with prev', () => {
    render(<MineCalendarNav {...baseProps()} />);

    const next = screen.getByTestId('cal-nav-next');

    expect(next.tagName).toBe('A');
    expect(next.getAttribute('href')).toBe('/mine?cal=month&month=2026-10');
    expect(next.getAttribute('aria-label')).toBe('Next month');
  });

  it('draws the chevron-left/chevron-right glyphs — calendar-nav.blade.php\'s own, never chosen on meaning', () => {
    render(<MineCalendarNav {...baseProps()} />);

    expect(screen.getByTestId('icon:fas fa-chevron-left')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-chevron-right')).toBeTruthy();
  });
});

describe('DOM order — label, then the pills group, prev before today before next (§6 acceptance)', () => {
  it('places label before the pill group, and prev before today before next inside it', () => {
    const { container } = render(<MineCalendarNav {...baseProps()} />);

    const nodes = Array.from(container.querySelectorAll('[data-testid]')).map((node) => node.getAttribute('data-testid'));

    expect(nodes.indexOf('cal-nav-label')).toBeLessThan(nodes.indexOf('cal-nav-prev'));
    expect(nodes.indexOf('cal-nav-prev')).toBeLessThan(nodes.indexOf('cal-nav-today'));
    expect(nodes.indexOf('cal-nav-today')).toBeLessThan(nodes.indexOf('cal-nav-next'));
  });
});

describe('the "Today" pill — always drawn now (§7 T), inert when already there', () => {
  it('draws it as a real link when not here', () => {
    render(<MineCalendarNav {...baseProps()} />);

    const today = screen.getByTestId('cal-nav-today');

    expect(today.tagName).toBe('A');
    expect(today.getAttribute('href')).toBe('/mine?cal=month&month=2026-09');
    expect(today.textContent).toBe('Today');
  });

  it('is drawn — never absent — when here, but inert: no href, not a link at all', () => {
    render(<MineCalendarNav {...baseProps({ here: true })} />);

    const today = screen.getByTestId('cal-nav-today');

    expect(today).not.toBeNull();
    expect(today.tagName).not.toBe('A');
    expect(today.hasAttribute('href')).toBe(false);
    expect(today.textContent).toBe('Today');
  });
});

describe('the hint slot — placed between the flexible gap and the pills (decision D)', () => {
  it('renders whatever the caller passes, inside this component\'s own tree', () => {
    render(<MineCalendarNav {...baseProps({ hint: <span data-testid="a-hint">?</span> })} />);

    expect(screen.getByTestId('a-hint')).toBeTruthy();
  });

  it('renders nothing extra when absent', () => {
    const { container } = render(<MineCalendarNav {...baseProps()} />);

    expect(container.querySelector('[data-testid="a-hint"]')).toBeNull();
  });
});

describe('the days window\'s span ± stepper — only on that window', () => {
  it('is absent on every other window (span is null)', () => {
    const { container } = render(<MineCalendarNav {...baseProps({ span: null })} />);

    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(screen.queryByTestId('cal-nav-span')).toBeNull();
  });

  it('draws the group, the count, and both live steps when neither end is spent', () => {
    render(
      <MineCalendarNav
        {...baseProps({
          span: {
            count: 5,
            groupLabel: '5 days',
            fewer: { href: '/mine?cal=days&span=4', label: 'One day fewer' },
            more: { href: '/mine?cal=days&span=6', label: 'One more day' },
          },
        })}
      />
    );

    const group = screen.getByTestId('cal-nav-span');

    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe('5 days');
    expect(screen.getByTestId('cal-nav-span-count').textContent).toBe('5');

    const fewer = screen.getByTestId('cal-nav-span-fewer');

    expect(fewer.tagName).toBe('A');
    expect(fewer.getAttribute('href')).toBe('/mine?cal=days&span=4');
    expect(fewer.getAttribute('aria-label')).toBe('One day fewer');

    const more = screen.getByTestId('cal-nav-span-more');

    expect(more.tagName).toBe('A');
    expect(more.getAttribute('href')).toBe('/mine?cal=days&span=6');
    expect(more.getAttribute('aria-label')).toBe('One more day');

    expect(screen.getByTestId('icon:fas fa-minus')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-plus')).toBeTruthy();
  });

  it('draws the "fewer" end as an inert, aria-hidden span at MIN_SPAN — never a dead link', () => {
    render(
      <MineCalendarNav
        {...baseProps({
          span: {
            count: 2,
            groupLabel: '2 days',
            fewer: null,
            more: { href: '/mine?cal=days&span=3', label: 'One more day' },
          },
        })}
      />
    );

    expect(screen.queryByTestId('cal-nav-span-fewer')).toBeNull();

    const spent = screen.getByTestId('cal-nav-span-fewer-spent');

    expect(spent.tagName).not.toBe('A');
    expect(spent.getAttribute('aria-hidden')).toBe('true');
  });

  it('fix-of-the-fix — the fewer/more steps carry data-calendar-mode="days" and data-calendar-days, the width THAT LINK draws (calendar-nav.blade.php:127-128,144-145)', () => {
    render(
      <MineCalendarNav
        {...baseProps({
          span: {
            count: 5,
            groupLabel: '5 days',
            fewer: { href: '/mine?cal=days&span=4', label: 'One day fewer' },
            more: { href: '/mine?cal=days&span=6', label: 'One more day' },
          },
        })}
      />
    );

    const fewer = screen.getByTestId('cal-nav-span-fewer');

    expect(fewer.getAttribute('data-calendar-mode')).toBe('days');
    expect(fewer.getAttribute('data-calendar-days')).toBe('4');

    const more = screen.getByTestId('cal-nav-span-more');

    expect(more.getAttribute('data-calendar-mode')).toBe('days');
    expect(more.getAttribute('data-calendar-days')).toBe('6');
  });

  it('the spent (inert) end carries no data-calendar-* of its own — it is not a link at all', () => {
    render(
      <MineCalendarNav
        {...baseProps({
          span: {
            count: 2,
            groupLabel: '2 days',
            fewer: null,
            more: { href: '/mine?cal=days&span=3', label: 'One more day' },
          },
        })}
      />
    );

    expect(screen.getByTestId('cal-nav-span-fewer-spent').hasAttribute('data-calendar-mode')).toBe(false);
  });

  it('draws the "more" end as an inert, aria-hidden span at MAX_SPAN', () => {
    render(
      <MineCalendarNav
        {...baseProps({
          span: {
            count: 14,
            groupLabel: '14 days',
            fewer: { href: '/mine?cal=days&span=13', label: 'One day fewer' },
            more: null,
          },
        })}
      />
    );

    expect(screen.queryByTestId('cal-nav-span-more')).toBeNull();

    const spent = screen.getByTestId('cal-nav-span-more-spent');

    expect(spent.tagName).not.toBe('A');
    expect(spent.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('⌘-clickability — the whole reason renderLink exists, not a Pressable onPress', () => {
  it('every navigable control is drawn through renderLink, never a bare Pressable button', () => {
    const spy = vi.fn(renderLink);

    render(
      <MineCalendarNav
        {...baseProps({
          renderLink: spy,
          span: {
            count: 3,
            groupLabel: '3 days',
            fewer: { href: '/mine?cal=days&span=2', label: 'One day fewer' },
            more: { href: '/mine?cal=days&span=4', label: 'One more day' },
          },
        })}
      />
    );

    // prev, next, today, span-fewer, span-more — five real links.
    expect(spy).toHaveBeenCalledTimes(5);
  });
});
