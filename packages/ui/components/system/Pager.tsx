/**
 * One page of a `/system` list, and the two links either side.
 *
 * ⚠️ TIER A, AND A THIN ONE ON PURPOSE. Every number here — the page, the
 * first/last row, the total — is decided server-side by
 * `App\Services\System\Pager::props()`, in exactly the words
 * `resources/views/app/system/partials/pager.blade.php` used to build by hand.
 * This component draws the sentence it is handed and fires two callbacks; it
 * does not compute a page number or format a count.
 *
 * ⚠️ RENDERS NOTHING WHEN THERE IS NOTHING TO PAGE THROUGH, matching the
 * Blade partial's own `@if ($pager->needed())`. A control under a list that
 * holds everything is furniture that says nothing, and a batch screen that
 * always mounts this component gets that behaviour for free.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface PagerProps {
  showing: string;
  hasPrevious: boolean;
  hasNext: boolean;
  previousLabel: string;
  nextLabel: string;
  onPrevious: () => void;
  onNext: () => void;
  testID?: string;
}

export function Pager(props: PagerProps): React.ReactElement | null {
  const tokens = useTokens();
  const [previousHovered, setPreviousHovered] = useState(false);
  const [nextHovered, setNextHovered] = useState(false);

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 12,
      paddingBlock: 2,
    },
    showing: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    link: {
      paddingBlock: 2,
    },
    linkText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens.accent,
      textDecorationLine: 'underline',
    },
    // ⚠️ HOVER — see `TextLink.tsx`'s identical note: `pager.blade.php`'s own
    // previous/next anchors carry no class and no rule of this product's own,
    // only UIkit's unthemed default; restated as the same `accent-deep` this
    // codebase already uses for every other inline link hover.
    linkTextHovered: {
      color: tokens['accent-deep'],
    },
  });

  if (!props.hasPrevious && !props.hasNext) return null;

  return (
    <View style={styles.row} testID={props.testID}>
      <Text style={styles.showing}>{props.showing}</Text>

      {props.hasPrevious && (
        <Pressable
          role="link"
          onPress={props.onPrevious}
          onHoverIn={() => setPreviousHovered(true)}
          onHoverOut={() => setPreviousHovered(false)}
          style={styles.link}
          accessibilityLabel={props.previousLabel}
        >
          <Text style={[styles.linkText, previousHovered && styles.linkTextHovered]}>{props.previousLabel}</Text>
        </Pressable>
      )}

      {props.hasNext && (
        <Pressable
          role="link"
          onPress={props.onNext}
          onHoverIn={() => setNextHovered(true)}
          onHoverOut={() => setNextHovered(false)}
          style={styles.link}
          accessibilityLabel={props.nextLabel}
        >
          <Text style={[styles.linkText, nextHovered && styles.linkTextHovered]}>{props.nextLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}
