/** The same accessible card arrows on the full page and menu window. */
import React from 'react';
import { View } from '../../../index';
import { Button } from '../../system/Button';

export interface FocusNavigationProps {
  previousLabel: string; nextLabel: string;
  hasPrevious: boolean; hasNext: boolean; disabled?: boolean;
  icon(glyph: string): React.ReactNode;
  onPrevious(): void; onNext(): void;
}
export function FocusNavigation(props: FocusNavigationProps) {
  return <View style={{ flexDirection: 'row', gap: 8 }}>
    <Button label="" accessibilityLabel={props.previousLabel} icon={props.icon('fas fa-arrow-left')}
      tone="ghost" size="md" disabled={props.disabled || !props.hasPrevious}
      onPress={props.onPrevious} testID="focus-previous" />
    <Button label="" accessibilityLabel={props.nextLabel} icon={props.icon('fas fa-arrow-right')}
      tone="ghost" size="md" disabled={props.disabled || !props.hasNext}
      onPress={props.onNext} testID="focus-another" />
  </View>;
}
