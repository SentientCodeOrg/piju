import { describe, expect, it } from 'vitest';

import type { Card } from '@piju/core/view/cards';
import type { ComingUpDay } from '@piju/core/view/home';
import type { HomeLatestRow, HomeMention } from '@piju/core/view/homeCards';
import { comingUpShape, forYouCard, forYouRow, latestCard, type LatestCardFacts } from '../../../../components/app/home/cards/shapes';
import { dayLabel } from '@piju/core/when/format';
import { homeLabels } from '../../../../home-labels';

const words = homeLabels('en');

const card = (id: number, extra: Record<string, unknown> = {}) =>
  ({ tenantId: 1, id, title: `Task ${id}`, done: false, type: 'task', priority: '', workspaceName: 'Gala', spaceName: 'Events', dueTime: null, ...extra }) as unknown as Card;
const latest = (id: number, at: string | null): HomeLatestRow => ({ card: card(id), spaceName: 'Events', at });
const mention = (id: number, commentedAt: string | null, snippet = 'ping @you'): HomeMention => ({ card: card(id), snippet, commentedAt });

const facts: LatestCardFacts = { today: '2026-10-15', words, canEdit: () => true };
const showMore = (count: number) => `Show ${count} more`;

describe('comingUpShape', () => {
  it('draws an empty week as seven empty days and no pull', () => {
    const days: ComingUpDay[] = ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22']
      .map((day) => ({ day, count: 0, first: null }));
    const shape = comingUpShape(days, words, 'en');

    expect(shape.days).toHaveLength(7);
    expect(shape.days[0]).toMatchObject({ day: '2026-10-16', first: null, firstId: null, more: null });
    expect(shape.pull).toBeNull();
    expect(shape.heading).toBe(words.comingUp);
    expect(shape.week.label).toBe(words.weekView);
  });

  it('names the first of two tasks on a day and counts the other as "more"', () => {
    const shape = comingUpShape([{ day: '2026-10-16', count: 2, first: card(9) }], words, 'en');

    expect(shape.days[0]).toMatchObject({ first: 'Task 9', firstId: 9, more: words.dayMore(1) });
  });

  it('draws no "more" for a day with a single task', () => {
    const shape = comingUpShape([{ day: '2026-10-16', count: 1, first: card(9) }], words, 'en');

    expect(shape.days[0].more).toBeNull();
  });

  it('pulls the first non-empty day\'s first task, with its day and time', () => {
    const shape = comingUpShape([
      { day: '2026-10-16', count: 0, first: null },
      { day: '2026-10-17', count: 1, first: card(4, { dueTime: '09:30' }) },
      { day: '2026-10-18', count: 1, first: card(5) },
    ], words, 'en');

    expect(shape.pull).toEqual({ label: words.pullOne, taskId: 4, day: '2026-10-17', time: '09:30' });
  });

  it('derives the weekday and the date from the day string, and links nowhere', () => {
    const shape = comingUpShape([{ day: '2026-10-16', count: 0, first: null }, { day: '2026-10-17', count: 0, first: null }], words, 'en');

    expect(shape.days.map(({ name, date }) => [name, date])).toEqual([['Fri', '16'], ['Sat', '17']]);
    expect(shape.days.every((day) => day.href === '')).toBe(true);
    expect(shape.week.href).toBe('');
  });
});

describe('forYouCard', () => {
  const assigned = [latest(1, '2026-10-14T10:00:00Z'), latest(2, '2026-10-12T10:00:00Z')];
  const mentions = [mention(3, '2026-10-13T10:00:00Z', 'can you look?')];

  it('merges assigned and mentions newest first, a mention keeping its snippet', () => {
    const shape = forYouCard(assigned, [], mentions, facts, false, showMore);

    expect(shape.forYou?.rows.map((row) => row.title)).toEqual(['Task 1', 'Task 3', 'Task 2']);
    expect(shape.forYou?.rows.map((row) => row.snippet)).toEqual([null, 'can you look?', null]);
    expect(shape.forYou?.empty).toBe(words.noneAssigned);
  });

  it('names the first tab "For you" and leaves the added panel as latestCard draws it', () => {
    const added = [latest(7, '2026-10-11T10:00:00Z')];
    const shape = forYouCard(assigned, added, mentions, facts, false, showMore);
    const base = latestCard(assigned, added, facts, false, showMore);

    expect(shape.tabs.forYou).toBe(words.forYou);
    expect(shape.added).toEqual(base.added);
    expect(shape.assigned).toEqual(base.assigned);
  });

  it('is the only one to carry forYou: latestCard has none', () => {
    expect(forYouCard(assigned, [], mentions, facts, false, showMore).forYou).toBeDefined();
    expect(latestCard(assigned, [], facts, false, showMore).forYou).toBeUndefined();
    expect(latestCard(assigned, [], facts, false, showMore).tabs.forYou).toBeUndefined();
  });
});

describe('forYouRow', () => {
  it('draws a mention read-only, with the workspace only across several', () => {
    const entry = { kind: 'mention', mention: mention(3, '2026-10-14T10:00:00Z', 'hi') } as const;

    expect(forYouRow(entry, '2026-10-15', true, () => true)).toMatchObject({ taskId: 3, canEdit: false, snippet: 'hi', workspace: 'Gala', where: 'Events', when: 'Yesterday' });
    expect(forYouRow(entry, '2026-10-15', false, () => true).workspace).toBeNull();
  });

  it('says a row\'s day in the reader\'s language, for a mention and a hand-over alike', () => {
    const mentioned = { kind: 'mention', mention: mention(3, '2026-10-14T10:00:00Z') } as const;
    const handed = { kind: 'assigned', row: latest(1, '2026-10-14T10:00:00Z') } as const;

    expect(forYouRow(mentioned, '2026-10-15', false, () => true, 'it').when).toBe(dayLabel('2026-10-14', '2026-10-15', 'it'));
    expect(forYouRow(handed, '2026-10-15', false, () => true, 'it').when).toBe(dayLabel('2026-10-14', '2026-10-15', 'it'));
    expect(dayLabel('2026-10-14', '2026-10-15', 'it')).not.toBe('Yesterday');
  });

  it('draws a hand-over as latestRow does, with the reader\'s permission', () => {
    const entry = { kind: 'assigned', row: latest(1, '2026-10-15T08:00:00Z') } as const;

    expect(forYouRow(entry, '2026-10-15', false, () => false)).toMatchObject({ taskId: 1, canEdit: false, snippet: null, where: 'Events' });
    expect(forYouRow(entry, '2026-10-15', false, () => true).canEdit).toBe(true);
  });
});
