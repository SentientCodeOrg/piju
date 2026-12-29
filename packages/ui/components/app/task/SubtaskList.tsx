import React from 'react';
import { Text, View, type ViewProps, type StyleProp } from '../../../index';
import { useTokens } from '../../../tokens';
/** Hosts keep row controls/gestures and composers; empty and filtered-empty are distinct. */
export function SubtaskList<T>({ items, total = items.length, emptyLabel, filteredEmptyLabel, itemKey, renderItem, emptyStyle, emptyTestID, ...list }: ViewProps & {
  items: readonly T[]; total?: number; emptyLabel: string; filteredEmptyLabel?: string;
  itemKey(item: T): React.Key; renderItem(item: T, index: number): React.ReactNode;
  emptyStyle?: StyleProp; emptyTestID?: string;
}) {
  const tokens = useTokens();
  return <>
    {items.length === 0 ? <Text testID={emptyTestID} style={[{ fontFamily: tokens['font-sans'], fontSize: 12.48, lineHeight: 18.72, color: tokens.muted }, emptyStyle]}>{total > 0 ? filteredEmptyLabel : emptyLabel}</Text> : null}
    <View {...list} role="list">{items.map((item, index) => <React.Fragment key={itemKey(item)}>{renderItem(item, index)}</React.Fragment>)}</View>
  </>;
}
