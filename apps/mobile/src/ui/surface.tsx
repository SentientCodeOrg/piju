/**
 * The material the floating chrome is made of — the menu, the Fab and the
 * undo banner (P4, D12–D13). The tab bar is the system's own since P2
 * (`Shell.tsx`).
 *
 * ⚠️ THREE MATERIALS, BEST FIRST, AND THE FALLBACK IS NEVER A CRASH. On iOS 26
 * this is Apple's own Liquid Glass — `expo-glass-effect`'s `GlassView`, which
 * wraps `UIGlassEffect` and therefore refracts and reacts exactly as a system
 * tab bar does, because it IS the system's. Below iOS 26 there is no such
 * effect to ask for, so it is a `UIVisualEffectView` through `expo-blur`, which
 * is what a translucent bar has been on this platform for a decade. Anywhere
 * else it is an opaque surface, which is honest rather than a smeared
 * approximation of a material the platform does not have.
 *
 * ⚠️ GLASS NEEDS ALL THREE GATES (D12): the component exists
 * (`hasLiquidGlass`), the runtime API actually matches what the OS claims to
 * support (`matchesSystem` — some iOS 26 betas advertise the component and
 * then crash on it, expo/expo#40911), and the reader has not turned
 * translucency off (`!reduceTransparency`, listened for live). Any one of the
 * three failing drops to blur or opaque, never to a broken glass view.
 *
 * ⚠️ THE GLASS MODULE IS REQUIRED LAZILY, INSIDE A `try`. A native view whose
 * module is not in the runtime — a client that has not rebuilt, an Expo Go
 * without it — throws at import time and takes the whole app down before
 * anything has rendered. A bar that is merely blurred is a smaller failure than
 * an app that will not open, and this is the one place that trade has to be
 * made explicitly.
 *
 * ⚠️ AND THE MATERIALS FOLLOW THE APP'S THEME, NOT THE PHONE'S. `state.tsx` puts
 * the window in the chosen scheme (`Appearance.setColorScheme`, D8), and Liquid
 * Glass and the chrome blur draw in the window's appearance — so a dark app on
 * a light phone gets dark glass, and nothing here has to ask which is which.
 *
 * ⚠️ A TINTED PIECE (`tint`, the Fab's accent, the banner's ink) SKIPS BLUR.
 * `expo-blur` carries no colour of its own, and a translucent grey smeared
 * over an accent-coloured icon or white-on-dark text is exactly the "smeared
 * approximation" the paragraph above refuses to ship — so a tinted piece with
 * no real glass goes straight to the same solid colour it drew before this
 * phase. Only the untinted menu (and later the More popover) blurs.
 */

import React, { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';

import { activeScheme, colour, radius, themed } from './theme';

/**
 * What a screen must leave clear at the bottom: the tab bar and the home
 * indicator. P3 replaces it with the tab host's own inset (D10).
 */
export const RAIL_CLEARANCE = 108;

interface Glass {
  GlassView: React.ComponentType<{
    style?: StyleProp<ViewStyle>;
    glassEffectStyle?: string;
    isInteractive?: boolean;
    tintColor?: string;
    children?: React.ReactNode;
  }>;
  isLiquidGlassAvailable: () => boolean;
  isGlassEffectAPIAvailable: () => boolean;
}

const glass: Glass | null = (() => {
  if (Platform.OS !== 'ios') {
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-glass-effect') as Glass;
  } catch {
    return null;
  }
})();

/** Whether the real thing is available here, for anything that wants to say so. */
export function hasLiquidGlass(): boolean {
  try {
    return glass !== null && glass.isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

/** The runtime check expo/expo#40911 exists for — see the file header. */
function matchesSystem(): boolean {
  try {
    return glass !== null && glass.isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}

export type Material = 'glass' | 'blur' | 'opaque';

/**
 * The three-way choice, on its own — no `Platform`, no native module, no
 * hook, so it is the one part of this file a test can drive directly without
 * fighting `require`'s lazy load (`.ios`/`.android` suffixes do not resolve
 * in vitest, D12's own citation). `Chrome` is the only caller, fed the live
 * values; deleting any one of the four conditions here changes what a test
 * calling this function sees, with no native module involved.
 */
export function materialFor({ ios, hasGlass, apiMatches, reduceTransparency, tinted }: {
  ios: boolean;
  hasGlass: boolean;
  apiMatches: boolean;
  reduceTransparency: boolean;
  /** A tinted piece skips blur — see the file header. */
  tinted: boolean;
}): Material {
  if (ios && hasGlass && apiMatches && !reduceTransparency) return 'glass';
  if (ios && !tinted && !reduceTransparency) return 'blur';
  return 'opaque';
}

/**
 * ⚠️ MODULE-LEVEL, READ ONCE — NOT ONE ASYNC READ PER `Chrome` MOUNT. The
 * banner mounts fresh on every completion; a per-component `useState(false)`
 * then async fetch drew it opaque for a frame on each one, and raced the
 * very first `Chrome` of a session the same way. One read at import time,
 * one live listener, every component subscribes to the same value.
 */
let reduceTransparencyValue = false;
const transparencyListeners = new Set<() => void>();

function setReduceTransparency(value: boolean): void {
  if (value === reduceTransparencyValue) return;
  reduceTransparencyValue = value;
  transparencyListeners.forEach((listener) => listener());
}

// `isReduceTransparencyEnabled` is async and iOS-only in the RN types, so a
// platform or a test double missing it just never turns this on.
const readReduceTransparency = AccessibilityInfo?.isReduceTransparencyEnabled;
if (typeof readReduceTransparency === 'function') {
  readReduceTransparency().then(setReduceTransparency).catch(() => {});
  AccessibilityInfo.addEventListener?.('reduceTransparencyChanged', setReduceTransparency);
}

function subscribeReduceTransparency(listener: () => void): () => void {
  transparencyListeners.add(listener);
  return () => { transparencyListeners.delete(listener); };
}

function getReduceTransparency(): boolean {
  return reduceTransparencyValue;
}

function useReduceTransparency(): boolean {
  return useSyncExternalStore(subscribeReduceTransparency, getReduceTransparency, getReduceTransparency);
}

/**
 * The material decision, live — shared by `Chrome` and by anything drawn
 * beside it that needs to know (the Fab's pressed-opacity, D13: dimming a
 * glass ancestor with `opacity` breaks the glass, so it has to ask).
 */
export function useMaterial(tinted: boolean): Material {
  const reduceTransparency = useReduceTransparency();

  return materialFor({
    ios: Platform.OS === 'ios',
    hasGlass: hasLiquidGlass(),
    apiMatches: matchesSystem(),
    reduceTransparency,
    tinted,
  });
}

export function Chrome({ style, shape, tint, isInteractive = true, children }: {
  style?: StyleProp<ViewStyle>;
  /**
   * The two floating shapes with no corner radius of their own: a full circle
   * for the Fab, a rounded rectangle for the banner. Absent for a piece that
   * sets its own radius in `style` — the menu, and later the More popover.
   */
  shape?: 'circle' | 'rounded';
  /** See the file header's note on tint and blur. */
  tint?: string;
  /**
   * The glass press bloom — wanted for a piece somebody taps (the Fab, the
   * menu, default true so `ContextMenu` keeps today's behaviour unedited),
   * wrong for a card nobody presses (the undo banner's own card; its Undo
   * text is a plain `Pressable` inside, not the banner itself).
   */
  isInteractive?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const dark = activeScheme() === 'dark';
  const shapeStyle = shape === 'circle' ? styles.circle : shape === 'rounded' ? styles.rounded : null;
  const material = useMaterial(tint !== undefined);

  if (material === 'glass' && glass !== null) {
    const { GlassView } = glass;

    return (
      // ⚠️ `regular` AND NOT `clear`. Clear glass is for something drawn over a
      // photograph; a tab bar sits over text, and the regular material is the
      // one Apple's own bars use precisely because it keeps a label legible
      // whatever scrolls beneath it. ⚠️ NO DROP SHADOW: glass has its own look,
      // and a caller's `shadow` (the Fab's, the banner's) is for the opaque and
      // blur fallbacks only.
      <GlassView
        style={[shapeStyle, style, styles.noGlassShadow]}
        glassEffectStyle="regular"
        isInteractive={isInteractive}
        tintColor={tint}
      >
        {children}
      </GlassView>
    );
  }

  if (material === 'blur') {
    return (
      // `systemChromeMaterial` is the tint UIKit gives a tab bar, so this
      // matches the platform rather than guessing at a grey.
      <BlurView
        tint={dark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
        intensity={80}
        style={[shapeStyle, style]}
      >
        {children}
      </BlurView>
    );
  }

  return (
    <View style={[shapeStyle, style, tint === undefined ? styles.opaque : { backgroundColor: tint }]}>
      {children}
    </View>
  );
}

const styles = themed(() => ({
  opaque: { backgroundColor: colour.surface },
  // ⚠️ NO `overflow: 'hidden'` — it clipped the banner's own shadow on iOS
  // and, on interactive glass, the system's own press bloom past the corner.
  // The background still follows `borderRadius` with no clip needed for that.
  circle: { borderRadius: radius.pill },
  rounded: { borderRadius: radius.lg },
  noGlassShadow: { shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
}));
