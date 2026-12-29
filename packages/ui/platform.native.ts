import { Platform as NativePlatform, useWindowDimensions } from 'react-native';
export { useWindowDimensions };
export const Platform = {
  OS: NativePlatform.OS,
  select<T>(choices: { web?: T; native?: T; default?: T }): T | undefined {
    return choices.native !== undefined ? choices.native : choices.default;
  },
};
export type Breakpoint = 'compact' | 'regular' | 'wide';
export const BREAKPOINTS: Record<Breakpoint, number> = { compact: 0, regular: 768, wide: 1200 };
export function breakpointFor(width: number): Breakpoint {
  if (width >= BREAKPOINTS.wide) return 'wide';
  if (width >= BREAKPOINTS.regular) return 'regular';
  return 'compact';
}
export function useBreakpoint(): Breakpoint {
  return breakpointFor(useWindowDimensions().width);
}
