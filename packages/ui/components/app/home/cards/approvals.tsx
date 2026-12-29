/**
 * "Waiting for your approval" — the Tier A twin of
 * `home-card-approvals.blade.php`'s body. The fold itself is `FoldCard`'s
 * (batch 8b, drawn by `HomeView`); this file is only the row list and its
 * "show more" control.
 *
 * ⚠️ THIS FILE NEVER DECLINES TO DRAW — `HomeScreen::cardDeclines()` is what
 * turns an empty approvals list into a `{kind:'place'}` layout entry, and
 * `HomeView` (8b) reads `layout`, not `cards`, to decide whether to call this
 * component at all (§3 of this batch's brief: "layout is the authority ...
 * your card renders what it is handed"). `card.empty` therefore arrives
 * `null` on every real page load, matching `HomeScreen::approvalsCard()`'s
 * own comment ("NO EMPTY SENTENCE, and that is the point of this card") —
 * this file still guards `rows.length === 0` defensively rather than assume
 * the invariant.
 *
 * ⚠️ `reschedule: false` ON EVERY ROW — `HomeScreen::taskRows()` is called
 * with `false` for this card (`approvalsCard()`), so `due.kind` is never
 * `'edit'` here and `HomeTaskRow` needs no `renderDue`.
 *
 * ⚠️ TIER A.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { HomeTaskRow, type HomeTaskRowShape } from '../HomeTaskRow';
import { ShowMore, type ShowMoreShape } from '@piju/ui/components/app/home/ShowMore';
import type { HomeCard, HomeCardComponentProps } from '../../HomeView';

export interface TaskListCardShape extends HomeCard {
  rows: HomeTaskRowShape[];
  empty: string | null;
  showMore: ShowMoreShape | null;
}

function visibleRows(card: TaskListCardShape, revealed: boolean): HomeTaskRowShape[] {
  return revealed || card.showMore === null ? card.rows : card.rows.slice(0, card.showMore.from);
}

export default function ApprovalsCardBody(props: HomeCardComponentProps): React.ReactElement {
  const tokens = useTokens();
  const card = props.card as TaskListCardShape;
  const rows = visibleRows(card, props.revealed);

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
          {rows.map((task) => (
            <HomeTaskRow
              key={task.rowKey ?? task.id}
              task={task}
              menuLabel={props.rowMenuLabel}
              markCompleteLabel={props.markCompleteLabel}
              icon={props.icon}
              onOpen={props.onOpenTask}
              onOpenParent={props.onOpenParent}
              onRowMenu={props.onRowMenu}
              onComplete={props.onComplete}
              testID={props.testID}
            />
          ))}
        </View>
      ) : (
        card.empty !== null && <Text style={styles.none}>{card.empty}</Text>
      )}

      {card.showMore !== null && !props.revealed && (
        <ShowMore showMore={card.showMore} onPress={props.onReveal} testID={props.testID === undefined ? undefined : `${props.testID}-showmore`} />
      )}
    </View>
  );
}
