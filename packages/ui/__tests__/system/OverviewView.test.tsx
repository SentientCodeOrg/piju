/**
 * System › Overview: the health cards and the "Needs you" list, exercised
 * the way the container actually drives it — props and callbacks in, no
 * transport, no translator. See the component's own docblock for why all
 * five cards draw unconditionally and why an alert row is a tone-carrying
 * `Notice` (wrapping a pressable `TextLink`) rather than a bare link or a
 * table.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { OverviewView, type OverviewAlert, type OverviewCard, type OverviewViewProps } from '../../components/system/OverviewView';

/** `getComputedStyle` normalises a hex colour to `rgb(...)` — copied from `Notice.test.tsx`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

function cards(): OverviewCard[] {
  return [
    { label: 'Workspaces', value: '128' },
    { label: 'People', value: '340' },
    { label: 'Spaces', value: '512' },
    { label: 'Storage used', value: '4.2 GB' },
    { label: 'Queue', value: '0 waiting' },
  ];
}

function alerts(): OverviewAlert[] {
  return [
    { text: '3 workspaces are due to be deleted', href: '/system/workspaces', tone: 'info' },
    { text: '2 jobs have failed', href: '/system/jobs', tone: 'warning' },
  ];
}

function defaultProps(over: Partial<OverviewViewProps> = {}): OverviewViewProps {
  return {
    hint: 'Refreshed every few minutes.',
    healthLabel: 'Health',
    attentionLabel: 'Needs you',
    allClear: 'Nothing needs you right now.',
    cards: cards(),
    alerts: alerts(),
    onOpen: vi.fn(),
    healthIcon: <i data-testid="health-icon" />,
    attentionIcon: <i data-testid="attention-icon" />,
    ...over,
  };
}

describe('the health section', () => {
  it('draws all five cards, in the order given, with their label and value', () => {
    render(<OverviewView {...defaultProps()} />);

    const drawn = screen.getAllByTestId(/^system-overview-card-\d+$/);

    expect(drawn).toHaveLength(5);

    cards().forEach((card, index) => {
      const cell = within(drawn[index] as HTMLElement);

      expect(cell.getByText(card.value)).toBeTruthy();
      expect(cell.getByText(card.label)).toBeTruthy();
    });
  });

  it('draws the heading and the hint beneath it', () => {
    render(<OverviewView {...defaultProps()} />);

    expect(screen.getByText('Health')).toBeTruthy();
    expect(screen.getByText('Refreshed every few minutes.')).toBeTruthy();
  });

  /**
   * ⚠️ THE DEFECT THIS FIXES: both headings used to pass no `icon` at all
   * and read as flat small-caps labels next to `/system/jobs`'s iconed
   * ones. The icon is a node the CONTAINER builds — Tier A cannot make a
   * DOM `<i>`, see `Heading`'s own `icon` prop — so this only proves the
   * node this component was handed actually reaches `Heading` and draws.
   */
  it('draws the health heading with the icon node the container gave it', () => {
    render(<OverviewView {...defaultProps()} />);

    expect(screen.getByTestId('health-icon')).toBeTruthy();
  });

  /**
   * ⚠️ THE CASE THIS COMPONENT'S OWN DOCBLOCK CALLS OUT: a quiet "Needs you"
   * section must never be mistaken for a reason to shrink the health section
   * too. The two are drawn independently.
   */
  it('still draws all five cards when there are no alerts', () => {
    render(<OverviewView {...defaultProps({ alerts: [] })} />);

    expect(screen.getAllByTestId(/^system-overview-card-\d+$/)).toHaveLength(5);
  });
});

describe('needs you', () => {
  it('draws the heading', () => {
    render(<OverviewView {...defaultProps()} />);

    expect(screen.getByText('Needs you')).toBeTruthy();
  });

  it('draws the heading with the icon node the container gave it', () => {
    render(<OverviewView {...defaultProps()} />);

    expect(screen.getByTestId('attention-icon')).toBeTruthy();
  });

  it('draws one row per alert, with its own text', () => {
    render(<OverviewView {...defaultProps()} />);

    expect(screen.getByText('3 workspaces are due to be deleted')).toBeTruthy();
    expect(screen.getByText('2 jobs have failed')).toBeTruthy();
  });

  /**
   * ⚠️ THE OTHER DEFECT THIS FIXES: a wall of identically-blue links gave a
   * reader no way to tell a fault (SSR down) from routine waiting work (a
   * waiver). Each row is now the `Notice` `tone` the CONTROLLER decided —
   * see `OverviewAlert.tone`'s own docblock — so the row's box carries the
   * same tint/border pair `Notice.test.tsx` proves for that tone, not a
   * colour this component invented.
   */
  it('draws each alert row as a Notice tinted for its own tone, not a bare link', () => {
    render(<OverviewView {...defaultProps()} />);

    const infoRow = screen.getByTestId('system-overview-alert-0');
    const warningRow = screen.getByTestId('system-overview-alert-1');

    expect(getComputedStyle(infoRow).backgroundColor).toBe(rgb(light['surface-2']));
    expect(getComputedStyle(infoRow).borderColor).toBe(rgb(light.line));

    expect(getComputedStyle(warningRow).backgroundColor).toBe(rgb(light['gold-tint']));
    expect(getComputedStyle(warningRow).borderColor).toBe(rgb(light['gold-tint']));
  });

  it('draws the rows with room between them, not line to line', () => {
    render(<OverviewView {...defaultProps()} />);

    expect(getComputedStyle(screen.getByTestId('system-overview-alerts')).gap).toBe('8px');
  });

  it('reaches onOpen with the pressed row s own href, and nothing else', () => {
    const onOpen = vi.fn();

    render(<OverviewView {...defaultProps({ onOpen })} />);

    fireEvent.click(screen.getByText('2 jobs have failed'));

    expect(onOpen).toHaveBeenCalledWith('/system/jobs');
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws allClear and no rows when there are no alerts', () => {
    render(<OverviewView {...defaultProps({ alerts: [] })} />);

    expect(screen.getByText('Nothing needs you right now.')).toBeTruthy();
    expect(screen.queryByTestId('system-overview-alerts')).toBeNull();
    expect(screen.queryByText('3 workspaces are due to be deleted')).toBeNull();
  });
});
