/**
 * `react-native-svg` ships untranspiled Flow/TS that the test runner cannot
 * load, so every suite reaching `SpaceIcon` failed to import. Aliased in
 * `vitest.config.ts`: an `<svg>` with its `<path>`s, enough to assert on.
 */
import React from 'react';

export default function Svg({ children }: { children?: React.ReactNode }): React.ReactElement {
  return <svg>{children}</svg>;
}

export function Path({ d }: { d: string }): React.ReactElement {
  return <path d={d} />;
}
