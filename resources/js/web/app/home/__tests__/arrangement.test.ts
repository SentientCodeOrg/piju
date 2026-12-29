/**
 * The rules (`hideCard`/`restoreCard`) that decide whether a reader keeps
 * where they put a card.
 *
 * ⚠️ THE TEST THAT MATTERS MOST IS THE `place` ONE. A card that drew nothing
 * today is written back WITHOUT the `-`; marked with it, approvals would be put
 * away for good the first time nobody was waiting on the reader, and dropped
 * from the string entirely it would come back at the front of the first stack.
 */

import { describe, expect, it } from 'vitest';

import type { HomeStackEntry } from '@piju/ui/components/app/HomeView';
import { hideCard, namesOf, restoreCard } from '../arrangement';

const STACKS: HomeStackEntry[][] = [
  [
    { kind: 'card', card: 'today_plan' },
    { kind: 'place', card: 'approvals' },
    { kind: 'slot', card: 'mentions' },
  ],
  [{ kind: 'card', card: 'notes' }],
];

describe('the arrangement on the wire', () => {
  it('marks a put-away card and leaves a card that drew nothing bare', () => {
    expect(namesOf(STACKS)).toEqual([['today_plan', 'approvals', '-mentions'], ['notes']]);
  });
});

describe('taking a card off and putting it back', () => {
  it('leaves a marker IN PLACE rather than dropping the entry', () => {
    // The marker is the position; drop it and the card comes back at the front
    // of a stack the moment anything else moves.
    expect(namesOf(hideCard(STACKS, 'today_plan'))[0]).toEqual(['-today_plan', 'approvals', '-mentions']);
  });

  it('hides a card that had nothing to say, in its own place', () => {
    expect(namesOf(hideCard(STACKS, 'approvals'))[0]).toEqual(['today_plan', '-approvals', '-mentions']);
  });

  it('brings one back as a card, at the position its marker held', () => {
    expect(namesOf(restoreCard(STACKS, 'mentions'))[0]).toEqual(['today_plan', 'approvals', 'mentions']);
  });

  it('leaves a card that is already drawn alone', () => {
    expect(namesOf(restoreCard(STACKS, 'notes'))).toEqual(namesOf(STACKS));
  });
});
