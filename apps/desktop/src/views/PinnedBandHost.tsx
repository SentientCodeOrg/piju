import React from 'react';
import { PinnedBand } from '@piju/ui/components/app/home/PinnedBand';
import { homeStrings } from '@piju/ui/generated/home';
import { daysLeft } from '@piju/core/view/flags';
import type { Card } from '@piju/core/view/cards';
import { t, tChoice } from '../../../../resources/js/web/t';
import { homeTaskRowModel, type HomeRowFacts } from './homeCardModels';

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

/**
 * The reader's "Pinned" band on Home and on My tasks' list (D5, D6): core's
 * `pinnedOf()` cards, drawn by the shared Tier A band with the countdown in
 * place of the date chip. Every press goes up as a card; the host owns the menu and the writes.
 */
export function PinnedBandHost({ cards, facts, locale, limit, onSeeAll, menuLabel, markCompleteLabel, onOpen, onMenu, onComplete, testID = 'pinned-band' }: {
  cards: readonly Card[]; facts: HomeRowFacts; locale: string;
  /** Home draws five and then "See all"; My tasks draws every pin. */
  limit?: number;
  onSeeAll?(): void;
  menuLabel: string | null; markCompleteLabel: string;
  onOpen(ref: { tenantId: number; taskId: number }): void; onMenu(card: Card): void; onComplete(card: Card): void;
  testID?: string;
}): React.ReactElement | null {
  if (cards.length === 0) return null;
  const find = (id: number): Card | undefined => cards.find(card => card.id === id);
  const seeAll = homeStrings[locale]?.home_pinned_all ?? homeStrings.en.home_pinned_all;
  return <PinnedBand
    heading={t('pinned_heading')}
    rows={(limit === undefined ? cards : cards.slice(0, limit)).map(card => {
      const due = card.dueDate === null ? null : card.dueDate.slice(0, 10);
      return { task: homeTaskRowModel(card, facts), days: due === null ? null : daysLeft(due, facts.today), dueTitle: due ?? undefined };
    })}
    countdown={{ left: days => tChoice('days_left', days), today: t('due_today_left'), late: days => tChoice('days_late_left', days) }}
    more={limit !== undefined && cards.length > limit && onSeeAll !== undefined ? { label: seeAll, onPress: onSeeAll } : undefined}
    menuLabel={menuLabel} markCompleteLabel={markCompleteLabel} icon={icon}
    onOpenTask={id => { const card = find(id); if (card) onOpen({ tenantId: card.tenantId, taskId: card.id }); }}
    onOpenParent={id => { const child = cards.find(card => card.parentTaskId === id); if (child) onOpen({ tenantId: child.tenantId, taskId: id }); }}
    onRowMenu={id => { const card = find(id); if (card) onMenu(card); }}
    onComplete={id => { const card = find(id); if (card) onComplete(card); }}
    testID={testID}
  />;
}
