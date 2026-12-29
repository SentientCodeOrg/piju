/**
 * "Landed on your plate" — the Tier A twin of `home-card-assigned.blade.
 * php`'s body: two answers behind a tab pair, "Assigned to you" leading. The
 * fold itself is `FoldCard`'s (batch 8b, drawn by `HomeView`); this file is
 * only the tabs, the two row lists and their "show more" controls.
 *
 * ⚠️ WHICH TAB IS SHOWING IS THIS COMPONENT'S OWN STATE, not the container's
 * — `BoardsStrip.tsx`'s own precedent (batch 8b), restated here: both lists
 * already arrived correct on the wire, swapping between them is not a fact
 * that needs to survive a re-render, and Blade's own `home-boards.js` twin
 * never persisted the choice server-side either. Reset to `'assigned'` on
 * every mount, matching Blade's own default (`is-on` on the first chip,
 * `home-card-assigned.blade.php:79`).
 *
 * ⚠️ NO SNIPPET ON EITHER LIST — `HomeScreen::assignedCard()` calls
 * `eventRows($assigned, false)`/`eventRows($created, false)`, so `row.
 * snippet` is always `null` here; `mentions.tsx`'s card is the only one that
 * ever sees a snippet.
 *
 * ⚠️ THE BADGE'S LIVE RECOUNT IS NOT REPRODUCIBLE FROM INSIDE THIS FILE, AND
 * THAT IS A REPORTED LOSS. Blade's `data-filter-count` (`home-card-assigned.
 * blade.php:44`) has `home-boards.js` rewrite the fold's own count badge to
 * whichever list is showing, so "Added by you" with 2 rows reads "2" rather
 * than "Assigned to you"'s count. The badge here is `CardChrome`'s, drawn by
 * `FoldCard` from the page-level `card.count` (fixed server-side to
 * the For-you feed's rows, or `count($assigned)` where the phone sends none; `HomeScreen::assignedCard()`) — a sibling this file has
 * no route to update from inside its own body. Needs either
 * `HomeCardComponentProps` widened with an `onBadgeCount`-style callback, or
 * the loss accepted and written down; not fixed silently here.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { HomeEventRow, type HomeEventRowShape } from '@piju/ui/components/app/home/HomeEventRow';
import { ShowMore, type ShowMoreShape } from '@piju/ui/components/app/home/ShowMore';
import { TabStrip } from '../TabStrip';
import type { HomeCard, HomeCardComponentProps } from '../../HomeView';

interface EventListPanel {
  rows: HomeEventRowShape[];
  empty: string;
  showMore: ShowMoreShape | null;
}

export interface AssignedCardShape extends HomeCard {
  card: 'assigned';
  tabs: { assigned: string; added: string; label: string; forYou?: string };
  assigned: EventListPanel;
  added: EventListPanel;
  /** Assigned and mentions as one feed, newest first. Present, it takes the "Assigned" tab's place under `tabs.forYou`; the phone's card never sends it. */
  forYou?: EventListPanel;
}

function visibleRows(panel: EventListPanel, revealed: boolean): HomeEventRowShape[] {
  return revealed || panel.showMore === null ? panel.rows : panel.rows.slice(0, panel.showMore.from);
}

const TAB_PREFIX = 'tasks-home-assigned';

export default function AssignedCardBody(props: HomeCardComponentProps): React.ReactElement {
  const tokens = useTokens();
  const card = props.card as AssignedCardShape;
  // ⚠️ SEEDED FROM THE CONTAINER, which is the only half that may read
  // `localStorage` — `web/app/home/tabs.ts` keeps this card's answer under
  // `app.home.boards.<card>`, exactly as `home-boards.js` keyed it. Absent
  // means open on 'assigned' and remember nothing.
  const forYou = card.forYou !== undefined && card.tabs.forYou !== undefined ? { panel: card.forYou, label: card.tabs.forYou } : null;
  const first = forYou === null ? 'assigned' : 'forYou';
  const [tab, setTab] = useState<'assigned' | 'forYou' | 'added'>(props.initialTab === 'added' ? 'added' : first);
  const panel = tab === 'added' ? card.added : tab === 'forYou' && forYou !== null ? forYou.panel : card.assigned;
  const rows = visibleRows(panel, props.revealed);

  const styles = StyleSheet.create({
    tabs: {
      marginBottom: 8,
    },
    rows: { gap: 0 },
    none: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.faint,
    },
  });

  return (
    <View testID={props.testID}>
      <View style={styles.tabs}>
        <TabStrip
          items={[
            forYou === null
              ? { key: 'assigned', label: card.tabs.assigned, id: `${TAB_PREFIX}-tab-assigned`, controls: `${TAB_PREFIX}-assigned` }
              : { key: 'forYou', label: forYou.label, id: `${TAB_PREFIX}-tab-forYou`, controls: `${TAB_PREFIX}-forYou` },
            { key: 'added', label: card.tabs.added, id: `${TAB_PREFIX}-tab-added`, controls: `${TAB_PREFIX}-added` },
          ]}
          active={tab}
          onSelect={(key) => {
              setTab(key as 'assigned' | 'forYou' | 'added');
              props.onTabChange?.(key);
            }}
          ariaLabel={card.tabs.label}
          testID={props.testID === undefined ? undefined : `${props.testID}-tabs`}
        />
      </View>

      <View id={`${TAB_PREFIX}-${tab}`} role="tabpanel" aria-labelledby={`${TAB_PREFIX}-tab-${tab}`} testID={props.testID === undefined ? undefined : `${props.testID}-panel`}>
        {rows.length > 0 ? (
          <View style={styles.rows}>
            {rows.map((row) => (
              <HomeEventRow key={row.rowKey ?? row.taskId} row={row} menuLabel={props.rowMenuLabel} icon={props.icon} onOpen={props.onOpenEvent} onRowMenu={props.onRowMenu} testID={props.testID} />
            ))}
          </View>
        ) : (
          <Text style={styles.none} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
            {panel.empty}
          </Text>
        )}

        {panel.showMore !== null && !props.revealed && (
          <ShowMore showMore={panel.showMore} onPress={props.onReveal} testID={props.testID === undefined ? undefined : `${props.testID}-showmore`} />
        )}
      </View>
    </View>
  );
}
