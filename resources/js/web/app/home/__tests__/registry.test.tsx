/**
 * The card registry: a name resolves to one component, `space{N}` to the one
 * shared file, an unknown name to `null` — and `today_plan` to a host that
 * folds in the wider prop bag `HomeCardComponentProps` cannot carry.
 *
 * ⚠️ THE STABLE-IDENTITY TEST IS NOT A MICRO-OPTIMISATION. `cardFor` is passed
 * straight to `HomeView`, which calls it during render: a resolver that
 * answered a fresh function would unmount and remount every card's subtree on
 * every render of the page — losing the tab a reader chose inside the notes and
 * assigned cards, and restarting every fold.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import type { HomeCard, HomeCardComponentProps } from '@piju/ui/components/app/HomeView';
import { TodayExtrasContext, cardFor, type TodayExtras } from '../registry';

function propsFor(card: HomeCard): HomeCardComponentProps {
  return {
    card,
    open: true,
    arranging: false,
    revealed: false,
    onReveal: () => undefined,
    icon: (glyph: string) => <i className={glyph} />,
    rowMenuLabel: 'Menu',
    markCompleteLabel: 'Mark complete',
    onOpenTask: () => undefined,
    onOpenParent: () => undefined,
    onRowMenu: () => undefined,
    onComplete: () => undefined,
    onOpenEvent: () => undefined,
    onOpenNote: () => undefined,
    onOpenFile: () => undefined,
    testID: 'card',
  };
}

describe('resolving a card', () => {
  it('finds each of the nine files by its registry name', () => {
    for (const name of ['today_plan', 'badges', 'approvals', 'blocked', 'assigned', 'mentions', 'notes', 'files', 'space']) {
      expect(cardFor(name), name).not.toBeNull();
    }
  });

  it('resolves every space slot to the one shared file', () => {
    // `home-stack.blade.php:33-35` asked `HomeSpaceCards::slotOf()` and
    // included one partial with a slot number; `LIMIT` is 3.
    expect(cardFor('space1')).toBe(cardFor('space'));
    expect(cardFor('space2')).toBe(cardFor('space'));
    expect(cardFor('space3')).toBe(cardFor('space'));
  });

  it('draws nothing for a name nothing answers to', () => {
    // `HomeCardPreference` is the allow-list on the server and drops an unknown
    // name before the layout is built; this is the belt to those braces, and it
    // must not be a visible artefact.
    expect(cardFor('space0')).toBeNull();
    expect(cardFor('spaceX')).toBeNull();
    expect(cardFor('nonsense')).toBeNull();
    expect(cardFor('')).toBeNull();
  });

  it('answers the SAME component every time', () => {
    expect(cardFor('notes')).toBe(cardFor('notes'));
    expect(cardFor('today_plan')).toBe(cardFor('today_plan'));
  });
});

describe('the Today card', () => {
  const card = {
    card: 'today_plan',
    name: 'Today',
    glyph: 'fas fa-clock',
    count: null,
    rows: [],
    nowLineIndex: null,
    overflow: null,
    empty: 'Nothing planned',
    run: null,
    unclosed: null,
    lastWeek: null,
    cta: { href: '/plan', label: 'Open the plan' },
  } as unknown as HomeCard;

  it('renders with the run cluster idle and no provider at all', () => {
    // Batch 8c made every extra optional precisely so an unwidened registry
    // draws the card correctly rather than breaking.
    const Card = cardFor('today_plan');

    expect(Card).not.toBeNull();

    render(React.createElement(Card as NonNullable<typeof Card>, propsFor(card)));

    expect(screen.getByText('Nothing planned')).toBeTruthy();
  });

  it('folds the container extras in when a provider is above it', () => {
    const extras: TodayExtras = { runPresenceLabel: 'Running', runStopLabel: 'Stop', runDiscardLabel: 'Discard' };
    const Card = cardFor('today_plan') as NonNullable<ReturnType<typeof cardFor>>;
    const running = {
      ...(card as unknown as Record<string, unknown>),
      run: {
        taskId: 7,
        startedAt: '2026-09-07T09:00:00+00:00',
        elapsedSeconds: 60,
        title: 'Write the report',
        elapsedSaid: '0:01',
        canStop: true,
        canDiscard: true,
        unattended: false,
        proposedMinutes: 1,
      },
    } as unknown as HomeCard;

    render(
      <TodayExtrasContext.Provider value={extras}>
        <Card {...propsFor(running)} />
      </TodayExtrasContext.Provider>
    );

    // The presence line is drawn from `card.run` and takes its words from the
    // extras — which is the whole of what the widening buys.
    expect(screen.getByText('Write the report')).toBeTruthy();
  });
});
