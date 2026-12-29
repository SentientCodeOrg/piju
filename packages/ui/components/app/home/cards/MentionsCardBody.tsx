/**
 * "You were mentioned" — the Tier A twin of `home-card-mentions.blade.php`'s
 * body. The fold itself is `FoldCard`'s (web batch 8b, drawn by `HomeView`);
 * this file is only the row list, its empty sentence and its "show more"
 * control.
 *
 * ⚠️ THE SNIPPET IS THE ONE DIFFERENCE FROM `assigned.tsx`'s ROWS. Blade
 * passes `'snippet' => true` for this card alone (`home-card-mentions.
 * blade.php:53`), so `HomeEventRow.snippet` is non-null here where it is
 * always null on both of `assigned.tsx`'s lists — already decided
 * server-side (`HomeScreen::eventRows()`'s `$snippet` argument); this file
 * draws whatever `row.snippet` says without asking which card it is on.
 *
 * ⚠️ MOVED FROM `resources/js/ui/app/home/cards/mentions.tsx` (batch 1 of the
 * web-components-on-the-phone plan) AND DECOUPLED FROM `HomeView`'s wide
 * `HomeCardComponentProps` — see `FilesCardBody.tsx`'s own docblock on why
 * and on the registry's unchecked glob typing that makes this safe.
 *
 * ⚠️ THE PHONE'S OWN MENTIONS PROJECTION IS A DIFFERENT SOURCE, NOT A
 * DIFFERENT VOCABULARY. `HomeScreen::mentionsCard()` reads a server-side
 * notification log (`mentioned`/`note_mentioned` alerts) that never syncs to
 * this device; `packages/core/view/homeCards.ts`'s `homeMentions()` instead
 * scans locally-held comment bodies for the same `<@id>` token
 * `apps/mobile/src/ui/mentions.ts` already resolves for display — the
 * product's one mention vocabulary, read from the one table a phone actually
 * has. This file draws whatever `EventListCardShape` it is handed either way.
 *
 * ⚠️ TIER A.
 */

import React from 'react';
import { StyleSheet, Text, View } from '../../../../index';

import { useTokens } from '../../../../tokens';
import { HomeEventRow, type HomeEventRowShape } from '../HomeEventRow';
import { ShowMore, type ShowMoreShape } from '../ShowMore';

export interface EventListCardShape {
  rows: HomeEventRowShape[];
  empty: string;
  showMore: ShowMoreShape | null;
}

export interface MentionsCardBodyProps {
  card: EventListCardShape;
  revealed: boolean;
  onReveal: () => void;
  icon: (glyph: string) => React.ReactNode;
  workspaceMark?: { glyph: React.ReactNode; label: string };
  rowMenuLabel: string | null;
  /** The pressed row's task id AND its own `rowKey` — see `HomeEventRow.tsx`'s prop of the same name. The web's `HomeCardComponentProps.onOpenEvent` takes the id alone and ignores the second, as JavaScript does. */
  onOpenEvent: (taskId: number, rowKey: string) => void;
  onRowMenu: (id: number, rowKey: string) => void;
  testID?: string;
}

function visibleRows(card: EventListCardShape, revealed: boolean): HomeEventRowShape[] {
  return revealed || card.showMore === null ? card.rows : card.rows.slice(0, card.showMore.from);
}

export function MentionsCardBody(props: MentionsCardBodyProps): React.ReactElement {
  const tokens = useTokens();
  const rows = visibleRows(props.card, props.revealed);

  const styles = StyleSheet.create({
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
      {rows.length > 0 ? (
        <View style={styles.rows}>
          {rows.map((row) => (
            // ⚠️ `rowKey`, WHICH IS `row.taskId` UNTIL A CLIENT SAYS OTHERWISE
            // — never the array index; see `FilesCardBody.tsx`'s identical
            // note on why a re-projected list cannot be keyed by position.
            <HomeEventRow key={row.rowKey ?? row.taskId} row={row} menuLabel={props.rowMenuLabel} icon={props.icon} workspaceMark={props.workspaceMark} onOpen={props.onOpenEvent} onRowMenu={props.onRowMenu} testID={props.testID} />
          ))}
        </View>
      ) : (
        <Text style={styles.none} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
          {props.card.empty}
        </Text>
      )}

      {props.card.showMore !== null && !props.revealed && (
        <ShowMore showMore={props.card.showMore} onPress={props.onReveal} testID={props.testID === undefined ? undefined : `${props.testID}-showmore`} />
      )}
    </View>
  );
}
