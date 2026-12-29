/**
 * The native tab bar's own bottom clearance — for the Fab, drawn inside each
 * tab's own screen, and for Shell's undo banner, the one thing that clears
 * the bar from OUTSIDE the tab host (adversarial review, P3/D10; owner
 * confirmed the Fab still sat under the bar on both platforms with only
 * `useSafeAreaInsets().bottom`).
 *
 * ⚠️ THE HOME INDICATOR / GESTURE INSET IS NOT THE BAR'S OWN HEIGHT.
 * `useSafeAreaInsets().bottom` inside a native tab screen answers only the
 * device's own bottom inset (`SafeAreaProviderCompat`, in
 * `@react-navigation/elements`, reuses whatever ancestor `SafeAreaProvider`
 * already has — it does not feed the tab bar's real height into it).
 * `react-native-screens`' native `Tabs` publishes no bar height to JS at
 * all, so `BAR_HEIGHT` below is the platform's own standard content height
 * (a device check: it is a close, not a measured, number — iOS 26's glass
 * capsule and a taller Android density could both drift from it).
 */
import { createContext, useContext, useEffect } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RAIL_CLEARANCE } from './surface';

/** Standard tab-bar CONTENT height, excluding the safe-area inset below it. */
const BAR_HEIGHT = Platform.OS === 'android' ? 80 : 49;

/** The real bottom clearance for a tab screen's own floating chrome (the Fab). */
export function barClearance(insetBottom: number): number {
  return insetBottom + BAR_HEIGHT;
}

export interface TabBarInset {
  /** `RAIL_CLEARANCE` until the first tab root measures the real one. */
  bottom: number;
  publish: (value: number) => void;
}

export const TabBarInsetContext = createContext<TabBarInset>({
  bottom: RAIL_CLEARANCE,
  publish: () => {},
});

/** Shell's own reader, for the banner's clearance. */
export function useTabBarInset(): number {
  return useContext(TabBarInsetContext).bottom;
}

/**
 * ⚠️ CALLED ONCE PER TAB ROOT (`Shell.tsx`'s `stack()`), not per screen —
 * whichever tab is mounted publishes the real clearance up.
 */
export function usePublishTabBarInset(): void {
  const { bottom } = useSafeAreaInsets();
  const { publish } = useContext(TabBarInsetContext);
  const clearance = barClearance(bottom);

  useEffect(() => {
    publish(clearance);
  }, [clearance, publish]);
}
