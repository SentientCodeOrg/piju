/**
 * The primitives every Tier A component draws with.
 *
 * ⚠️ A TIER A COMPONENT IMPORTS FROM HERE AND FROM NOWHERE ELSE THAT TOUCHES A
 * RENDERER. No `react-dom`, no `document`, no stylesheet import, no HTML
 * element in JSX. That is enforced by `no-restricted-imports` on
 * `resources/js/ui/**` rather than by anybody remembering it — see
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §13.
 *
 * ⚠️ `primitives.tsx` NOW WRAPS REAL `react-native-web`, not a hand-rolled DOM
 * stand-in — see its own header for what the wrapper is still for. That
 * sentence used to be a someday promise; §18 of the doc above is the measured
 * record of the day it stopped being one.
 */

export { View, Text, Pressable, ScrollView, TextInput, Switch, Image, setTextScale } from './primitives';
export type { ViewProps, TextProps, PressableProps, ScrollViewProps, TextInputProps, SwitchProps, ImageProps, LayoutEvent } from './primitives';
export { StyleSheet, flatten, assertStyle, StyleError } from './style';
export type { Style, StyleProp } from './style';
export { Platform, useBreakpoint, breakpointFor, BREAKPOINTS, useWindowDimensions } from './platform';
export type { Breakpoint } from './platform';
