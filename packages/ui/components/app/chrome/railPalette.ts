/**
 * The rail's own inks, computed rather than read off a `var()`.
 *
 * ⚠️ `app-sidebar.css` DECLARES ELEVEN `--rail-*` TOKENS ON `.app-shell`, AND
 * NINE OF THEM ARE `color-mix()` OF TWO PALETTE TOKENS. A Tier A component
 * cannot read a custom property — `var(--rail-ink)` reaching a React Native
 * style silently does nothing, which is how a shadow colour was lost here once
 * already — so the same mixes are done in JavaScript from `useTokens()`. The
 * percentages below are the stylesheet's, line for line; change one and change
 * the other, or the rail the server paints for the first frame and the rail
 * React draws over it are two different colours.
 *
 * ⚠️ `color-mix(in srgb, A p%, B)` IS A PLAIN CHANNEL-WISE LERP, which is why
 * this is arithmetic and not an approximation: sRGB is the mix space the
 * stylesheet names, so `mix(a, b, p)` below is exactly what the browser does.
 */

import type { Tokens } from '../../../palette';

/** One `#rrggbb` as three channels. Anything else answers null and is passed through. */
function channels(hex: string): [number, number, number] | null {
  const said = hex.trim();

  if (!/^#[0-9a-fA-F]{6}$/.test(said)) return null;

  return [
    parseInt(said.slice(1, 3), 16),
    parseInt(said.slice(3, 5), 16),
    parseInt(said.slice(5, 7), 16),
  ];
}

function hex(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0');
}

/**
 * `color-mix(in srgb, a p%, b)`.
 *
 * ⚠️ A COLOUR THIS CANNOT READ IS HANDED BACK WHOLE rather than turned into
 * black. `Tokens` is generated from `config/theme.php` and every entry used
 * here is a literal `#rrggbb` today, but a theme that ever ships a named
 * colour should draw slightly wrong rather than not at all.
 */
export function mix(a: string, b: string, percent: number): string {
  const left = channels(a);
  const right = channels(b);

  if (left === null || right === null) return a;

  const weight = percent / 100;

  return `#${left.map((channel, index) => hex(channel * weight + right[index]! * (1 - weight))).join('')}`;
}

/** `color-mix(in srgb, hex p%, transparent)` — the one mix whose other side is nothing. */
function fade(colour: string, percent: number): string {
  const parts = channels(colour);

  if (parts === null) return colour;

  return `rgba(${parts[0]!}, ${parts[1]!}, ${parts[2]!}, ${percent / 100})`;
}

export interface RailPalette {
  /** The band itself. Drawn by the host on the web; here for a host that has no stylesheet. */
  bg: string;
  border: string;
  divider: string;
  /** What an active row is filled with. */
  surface: string;
  hover: string;
  ink: string;
  inkSoft: string;
  inkIdle: string;
  inkLabel: string;
  inkIcon: string;
  accent: string;
  /** The shadow under an active row — `0 1px 3px color-mix(in srgb, --shade 8%, transparent)`. */
  shade: string;
}

/** `app-sidebar.css:70-87`, in the order that file declares them. */
export function railPalette(tokens: Tokens): RailPalette {
  return {
    bg: mix(tokens.ink, tokens.paper, 7),
    border: mix(tokens.ink, tokens.paper, 13),
    divider: mix(tokens.ink, tokens.paper, 18),
    surface: tokens.surface,
    hover: fade(tokens['surface-2'], 70),
    ink: tokens.ink,
    inkSoft: tokens['ink-soft'],
    inkIdle: mix(tokens.ink, tokens.paper, 78),
    inkLabel: mix(tokens.ink, tokens.paper, 72),
    inkIcon: tokens.muted,
    accent: tokens.accent,
    shade: tokens.shade,
  };
}
