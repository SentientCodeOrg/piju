/**
 * The calendar chip's words and glyphs, shared by the Calendar screen and
 * Home's phone events (`MineCalendarChip` takes both as props: Tier A calls no
 * translator and draws no icon font).
 */

import React from 'react';
import { Text } from 'react-native';

import { mineLabels } from '@piju/ui/mine-labels';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { Glyph, ICON } from '../icons';
import { colour } from '../theme';
import type { MineCalendarChipVocabulary } from '@piju/ui/components/app/mine/MineCalendarChip';

/**
 * ⚠️ THE SAME FEW WORDS DESKTOP'S OWN `Calendar.tsx` HARDCODES — `google_event`/
 * `time_block`/`time_block_done`/`repeats` are not in any generated bundle yet
 * on either client (checked: `packages/ui/generated/*.ts`, all three
 * locales). English on every locale until they are, exactly desktop's own
 * disclosed gap. The priority and kind words below DO have real `js`-group
 * homes, already projected into `mine.ts` — read through `mineLabels()`,
 * same as the row menu (`app.row_menu`, "More actions") rather than the
 * legacy `strings.viewOptions` ("View options").
 */
export function chipWords(locale: string): MineCalendarChipVocabulary {
  const mine = mineLabels(locale).vocabulary;
  const t = planCloseT(locale);

  return {
    rowMenu: mine.rowMenu ?? '',
    typeMilestone: mine.milestone,
    typeApproval: mine.approval,
    googleEvent: 'Calendar',
    timeBlock: 'Time block',
    repeats: 'Repeat',
    timeBlockDone: 'Done',
    priorityUrgent: mine.priorityUrgent ?? '',
    priorityHigh: mine.priorityHigh ?? '',
    priorityMedium: mine.priorityMedium ?? '',
    priorityLow: mine.priorityLow ?? '',
    durationUnitHour: t('duration_unit_hour'),
    durationUnitMinute: t('duration_unit_minute'),
  };
}

const GLYPH: Record<string, string> = {
  'fas fa-plus': '+', 'fas fa-calendar-xmark': '✕', 'fas fa-flag': '⚑', 'fas fa-stamp': '☑',
  'fas fa-repeat': '↺', 'fas fa-ellipsis': '⋯', 'fas fa-clock': '◷',
  'fas fa-chevron-up': '⌃', 'fas fa-chevron-down': '⌄',
};
export const icon = (glyph: string): React.ReactNode => (glyph === 'fas fa-calendar'
  // An event's kind mark: no text character draws a calendar, so the phone's own glyph.
  ? <Glyph name="when" size={ICON.tiny} color={colour.faint} />
  : <Text>{GLYPH[glyph] ?? ''}</Text>);
