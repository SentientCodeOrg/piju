/**
 * A two-abreast row — `.tasks-stats-row--pair` in the Blade original, used
 * three times: the day/week goal streaks, the two rituals' own streaks, and
 * the "Where the work was" / "On time" pair of cards. "Two abreast, never
 * three — these pairs are one comparison each", the stylesheet's own words
 * for it.
 *
 * ⚠️ IT MEASURES ITS OWN BOX, NOT THE WINDOW. `useBreakpoint()` used to
 * decide the stack here, but Blade's `.tasks-stats-row--pair` is a CSS grid
 * that stacks at ~576px of its own CONTAINER (`minmax(280px, 1fr)`), not the
 * viewport — on an 800px window with the rail open a pair still drew two
 * ~274px columns side by side, each one too narrow for its own content.
 *
 * ⚠️ `@piju/ui`'s `View` DOES NOT FORWARD `onLayout` YET, and `packages/ui`
 * is not this batch's to change — it destructures a fixed prop list and
 * never reaches react-native-web's own `useElementLayout`, so a real
 * `onLayout` prop is not available to ask for. What IS already there,
 * un-asked-for, is `.measure()`: react-native-web's `usePlatformMethods`
 * attaches it to the same instance the ref callback below receives
 * (`node.measure = callback => UIManager.measure(node, callback)`), which is
 * the exact shape a real React Native view ref exposes
 * (`ref.measure((x, y, width, height, pageX, pageY) => …)`) — so this
 * measures the same way a native screen would, rather than reaching past
 * `@piju/ui` for a DOM-only API.
 *
 * ⚠️ THE HANDLE IS NAMED STRUCTURALLY, NEVER AS `HTMLElement` — the same
 * fix `SettingsRail.tsx`'s own docblock explains for the settings search
 * field's `.clear()`: a DOM type is a DOM dependency too, and
 * `TierAStaysPortableTest` refuses the name outright. The ref below is
 * filled by a callback that hands the platform's own instance across
 * (`as unknown`, the same cast `SettingsRail.tsx` uses) rather than being
 * passed to `View` directly, which is what lets this file describe the
 * handle by the one method it calls rather than by which renderer drew it.
 *
 * ⚠️ MEASURED ONCE, ON MOUNT, NOT ON EVERY RESIZE — `window.addEventListener`
 * is exactly the DOM dependency `TierAStaysPortableTest` also refuses
 * outright, and reaching for it here would trade one banned name
 * (`HTMLElement`) for another (`window.`). A real `onLayout` prop would
 * close this the right way (react-native-web's own `ResizeObserver`, gated
 * behind the primitive rather than this file); until `View` forwards one,
 * a pair that stacks on load and does not re-flow if the rail opens or
 * closes afterwards is the honest cost of measuring without it — recorded
 * for whoever adds `onLayout`.
 */

import React, { useRef, useState } from 'react';
import { StyleSheet, View } from '@piju/ui';

export interface StatRowProps {
  /** Exactly two — a comparison never has a third term. */
  children: [React.ReactNode, React.ReactNode];
  testID?: string;
}

/** The width Blade's own `.tasks-stats-row--pair` grid stacks under. */
const STACK_BELOW = 576;

/** The handle react-native-web's `View` attaches `.measure()` to — named by the one method this file calls on it, never as a DOM type. */
interface MeasurableView {
  measure?: (
    callback: (x: number, y: number, width: number, height: number, pageX: number, pageY: number) => void
  ) => void;
}

export function StatRow(props: StatRowProps): React.ReactElement {
  const rootRef = useRef<MeasurableView | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const measured = useRef(false);

  // Unmeasured (server render, first paint) reads as side-by-side, the same
  // SSR-safe default `useBreakpoint()` itself starts from.
  const stacked = width !== null && width < STACK_BELOW;

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 12,
    },
    column: {
      flexDirection: 'column',
      gap: 12,
    },
    item: {
      flex: 1,
      minWidth: 0,
    },
  });

  return (
    <View
      ref={(instance) => {
        rootRef.current = instance as unknown as MeasurableView | null;

        // Once, the first time a real instance arrives — measuring again on
        // every render would fight the state update it causes.
        if (instance !== null && !measured.current) {
          measured.current = true;
          rootRef.current?.measure?.((_x, _y, measuredWidth) => setWidth(measuredWidth));
        }
      }}
      style={stacked ? styles.column : styles.row}
      testID={props.testID}
    >
      {props.children.map((child, index) => (
        <View key={index} style={styles.item}>
          {child}
        </View>
      ))}
    </View>
  );
}
