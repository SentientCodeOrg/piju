/**
 * "Waiting on somebody else" — the Tier A twin of
 * `home-card-blocked.blade.php`'s body. The fold itself is `FoldCard`'s
 * (batch 8b, drawn by `HomeView`); this file is only the row list, its empty
 * sentence and its "show more" control.
 *
 * ⚠️ `waitingFor` ARRIVES ALREADY ON THE ROW — `HomeScreen::blockedCard()`
 * builds a `[task_id => blocked_by_count]` map and folds it into each row's
 * own `waitingFor: {count, text} | null` before this file ever sees it
 * (§3.4/§5 of the props contract: the count, never the blocker's name, since
 * a blocker can sit on a board this reader cannot open). `HomeTaskRow`
 * (batch 8b) already draws it; this file does no extra work for it.
 *
 * ⚠️ `reschedule: false` ON EVERY ROW, same as `approvals.tsx` — `due.kind`
 * is never `'edit'` here.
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

export default function BlockedCardBody(props: HomeCardComponentProps): React.ReactElement {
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
        card.empty !== null && (
          <Text style={styles.none} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
            {card.empty}
          </Text>
        )
      )}

      {card.showMore !== null && !props.revealed && (
        <ShowMore showMore={card.showMore} onPress={props.onReveal} testID={props.testID === undefined ? undefined : `${props.testID}-showmore`} />
      )}
    </View>
  );
}
