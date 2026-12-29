/** Shared source tokens plus explicit platform projections for native renderers. */
import { palette, defaultAccent, type AccentName, type ContrastName, type ThemeName, type Tokens } from './generated/palette';
export * from './generated/palette';

/**
 * CSS stacks and color-mix shadows cannot be passed through to React Native.
 *
 * ⚠️ `contrast` AND `black` ARE PASSED THROUGH TO `palette()`, WHICH DOES THE
 * MERGE. This projection adds nothing of its own — the caller (`SharedTokens.
 * tsx` on the phone) is the one that ORs the stored setting with the OS's own
 * read and hands the answer in as `'high' | 'standard'` / `true | false`.
 */
export function nativePalette(
  theme: ThemeName,
  accent: AccentName = defaultAccent,
  platform: string = 'ios',
  contrast: ContrastName = 'standard',
  black: boolean = false
): Tokens {
  const tokens = palette(theme, accent, contrast, black);
  const alpha = (hex: string, opacity: number): string => {
    const value = hex.replace('#', '');
    return `rgba(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)}, ${opacity})`;
  };
  return {
    ...tokens,
    'font-sans': platform === 'ios' ? 'System' : 'sans-serif',
    'font-display': platform === 'ios' ? 'Georgia' : 'serif',
    'font-mono': platform === 'ios' ? 'Menlo' : 'monospace',
    hover: alpha(tokens.ink, 0.06),
    // RN's boxShadow supports concrete colours, not CSS custom properties.
    'shadow-sm': `0px 1px 2px ${alpha(tokens['shade-deep'], 0.05)}, 0px 4px 14px ${alpha(tokens['shade-deep'], 0.06)}`,
    'shadow-md': `0px 2px 6px ${alpha(tokens['shade-deep'], 0.07)}, 0px 18px 40px -14px ${alpha(tokens['shade-deep'], 0.22)}`,
  };
}
