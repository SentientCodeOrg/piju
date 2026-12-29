/**
 * react-native-web ships no TypeScript types of its own, and the community
 * `@types/react-native-web` package stalled at 0.19 — two minors behind what
 * this package installs. `primitives.tsx` and `web/direction.tsx` import from
 * here. The primitives re-export their own strict `ViewProps` / `TextProps` /
 * `PressableProps` / `ScrollViewProps` / `SwitchProps` / `ImageProps`, so the
 * untyped boundary stays inside this package and nothing downstream ever sees
 * `any`.
 *
 * ⚠️ `Switch` AND `Image`, ADDED FOR THE SETTINGS DIALOG (plan
 * `dev-docs/2026-09-05-react-settings-dialog.md` §4) — same untyped-boundary
 * reasoning as the original four; `packages/ui/primitives.tsx` narrows both
 * to a small allow-listed prop set before anything downstream sees them.
 */
declare module 'react-native-web' {
  import type { ComponentType, ReactNode, ReactElement } from 'react';

  export function unstable_createElement(component: ComponentType<{ children?: ReactNode }>, props: { dir: 'ltr' | 'rtl'; children: ReactNode }): ReactElement;
  export const View: ComponentType<any>;
  export const Text: ComponentType<any>;
  export const Pressable: ComponentType<any>;
  export const ScrollView: ComponentType<any>;
  export const TextInput: ComponentType<any>;
  export const Switch: ComponentType<any>;
  export const Image: ComponentType<any>;
}
