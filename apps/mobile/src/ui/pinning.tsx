/**
 * Pins, snooze and Someday on the phone (dev-docs/2026-10-12-simpler-surface-features.md D1–D7).
 *
 * ⚠️ THE BAND IS PHONE-NATIVE, NOT TIER A's `PinnedBand`. That one draws the web's `HomeTaskRow`;
 * Home and My tasks here draw `TaskRowContent` rows with the phone's swipe and hold, and a second
 * row style on one screen reads as two products (HomeScreen's own note). The countdown is the
 * same, though: {@link counted} swaps a row's date chip for `daysLeft()`'s sentence, nowhere else.
 */

import React from 'react';
import { Text, View } from 'react-native';

import { homeStrings } from '@piju/ui/generated/home';
import { mineStrings } from '@piju/ui/generated/mine';
import { surfaceStrings } from '@piju/ui/generated/surface';
import { choice } from '@piju/ui/mine-labels';
import { pendingKeys, type Card } from '@piju/core/view/cards';
import { PIN_LIMIT, daysLeft, heldDays, pinnedCards as corePinnedCards } from '@piju/core/view/flags';
import { presetsFor, type PresetScope } from '@piju/core/view/presets';
import type { Db } from '@piju/core/store/db';
import { datedDay } from '@piju/core/when/format';

import { Card as Panel } from './parts';
import { space, text, themed } from './theme';

export const keyOf = (card: { tenantId: number; id: number }): string => `${card.tenantId}:${card.id}`;

/** The words the row menu, the band and the held chips need — `app.*` keys, read off the generated projections. */
export function pinWords(locale: string) {
  const t = (key: string): string => mineStrings[locale]?.[key] ?? mineStrings.en?.[key] ?? key;
  const h = (key: string): string => homeStrings[locale]?.[key] ?? homeStrings.en?.[key] ?? key;

  return {
    pin: t('pin_task'), unpin: t('unpin_task'), snooze: t('snooze'), unsnooze: t('unsnooze'),
    tomorrow: t('snooze_tomorrow'), weekend: t('snooze_weekend'), nextWeek: t('snooze_next_week'), pick: t('snooze_pick'),
    priority: t('home_priority_make'), someday: t('someday_move'), somedayChip: t('someday_chip'), heading: t('pinned_heading'),
    homeHeading: h('home_pinned_heading'), seeAll: h('home_pinned_all'),
    until: (date: string): string => t('snoozed_until').replaceAll(':date', date),
    left: (days: number): string => choice(t('days_left'), days),
    late: (days: number): string => choice(t('days_late_left'), days),
    dueToday: t('due_today_left'),
    // The server's own sentence for a thirteenth pin; absent from a projection that predates it.
    limit: t('pin_limit_reached').replaceAll(':count', String(PIN_LIMIT)),
  };
}

/** The smart lists one screen offers, exactly `presetsFor()` (core's one list), named in the reader's language. */
export function presetItems(kind: PresetScope, locale: string): { key: string; label: string; state: string }[] {
  // `quick_mine` lives in the surface projection, the rest in mine's.
  const word = (key: string): string => mineStrings[locale]?.[key] ?? surfaceStrings[locale]?.[key] ?? mineStrings.en?.[key] ?? surfaceStrings.en?.[key] ?? key;

  return presetsFor(kind).map((one) => ({ key: one.key, label: word(one.nameKey.replace(/^app\./, '')), state: one.state }));
}

/** The card with its date chip swapped for the countdown (D6); an undated one is left alone. */
export function counted(card: Card, today: string, locale: string): Card {
  if (card.dueDate === null) return card;

  const words = pinWords(locale);
  const days = daysLeft(card.dueDate, today);

  return { ...card, when: days < 0 ? words.late(-days) : days === 0 ? words.dueToday : words.left(days), late: days < 0 };
}

/** Core's `pinnedCards()` with this device's pending rows: the band on Home and on the My tasks list. */
export async function pinnedCards(db: Db, today: string, clock: '24h' | '12h', lens: number | null = null): Promise<Card[]> {
  return corePinnedCards(db, today, await pendingKeys(db), clock, lens);
}

/** "Until Fri 17" / "Someday" for every held task, keyed `tenant:task` — the held preset's chip, over core's `heldDays()`. */
export async function heldChips(db: Db, today: string, locale: string, wanted = true): Promise<Map<string, string>> {
  if (!wanted) return new Map();

  const words = pinWords(locale);

  return new Map([...await heldDays(db, today)].map(([key, until]) => [key, until === null ? words.somedayChip : words.until(datedDay(until, today))]));
}

/** The "Pinned" card: a heading over the screen's own rows, and an optional "See all" below them. */
export function PinnedBand({ heading, children, footer }: {
  heading: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}): React.ReactElement {
  return (
    <Panel style={styles.band}>
      <View testID="pinned-band">
        <Text style={[text.heading, styles.heading]} accessibilityRole="header">{heading}</Text>
        {children}
        {footer}
      </View>
    </Panel>
  );
}

const styles = themed(() => ({
  band: { marginHorizontal: space.lg, marginTop: space.lg },
  heading: { marginBottom: space.sm },
}));
