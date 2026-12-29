/**
 * The palette, and the rest of the visual vocabulary.
 *
 * ⚠️ THE COLOURS ARE RECORDED FROM THE PRODUCT, NOT CHOSEN HERE. `@piju/ui/palette`
 * is generated from `piju:config/theme.php`, which is the ONE place a colour is
 * decided — the same arrangement `php artisan theme:css` has for the web and
 * `lang:js` has for the browser's strings. A phone that picked its own indigo
 * would be a second palette to keep in step, and the day the accent stops being
 * indigo (which is what `--accent` was renamed from `--ember` for) only one of
 * the two would follow.
 *
 * Regenerate with `php scripts/build-shared-ui.php` at the workspace root.
 *
 * ⚠️ `colour` AND `text` ARE LIVE READERS NOW, NOT CONSTANTS, and that is what
 * made light/dark and eight accents possible without rewriting every screen.
 * Both are objects of GETTERS over one mutable palette: `colour.paper` resolves
 * when it is read, so every `colour.x` already written across 29 files — in a
 * stylesheet, in a JSX prop, in a helper — follows a theme change with no edit
 * at all. What could NOT follow is `StyleSheet.create({…})`, which snapshots
 * the strings at import time; that is what {@link themed} replaces, and why the
 * stylesheets are the only thing this change touched.
 *
 * ⚠️ AND A REPAINT IS A RE-RENDER, NEVER A REMOUNT. {@link onPalette} tells the
 * app root to render again, which recreates every element below it — nothing is
 * memoised, so the whole tree re-reads these getters. Keying the tree to force
 * a remount would have been one line and would throw away the sheet that is
 * open, the tab somebody is on and the field they are typing in — including,
 * every time, the Appearance screen they just tapped Dark on.
 *
 * ⚠️ FOUR TOKENS IN THAT FILE ARE CSS AND ARE NOT USED HERE. `--hover` and the
 * two shadows are `color-mix()` and box-shadow strings, which React Native
 * cannot read at all; the shadow below is the same intent expressed in the
 * platform's own units. Naming that here is cheaper than a `var()` that
 * silently renders as nothing.
 *
 * ⚠️ AND THE PRODUCT'S FACES ARE NOT SHIPPED IN THIS PHASE. Fraunces and Hanken
 * Grotesk are web fonts; bundling them means `expo-font`, the files, and a
 * build change. Until then the display face is the platform's own serif, which
 * is the same GESTURE — a serif against a sans — rather than the same face, and
 * is written down as a gap rather than left to be noticed.
 */

import { Platform, StyleSheet } from 'react-native';

import {
  light, dark, darkBlack, lightContrast, darkContrast, accents, defaultAccent, type ContrastName,
} from '@piju/ui/palette';
import { setTextScale } from '@piju/ui';

/** What the reader asked for. `system` is the absence of a choice, not a value. */
export type ThemeChoice = 'system' | 'light' | 'dark';

/** What that resolves to once the device has been asked. */
export type Scheme = 'light' | 'dark';

export type { ContrastName };

/** How much room a row takes. `AppearancePreference::DENSITIES`'s own two. */
export type Density = 'comfortable' | 'compact';

/** How big the words are. `AppearancePreference::TEXT_SIZES`'s own four. */
export type TextSize = 'small' | 'default' | 'large' | 'larger';

/**
 * ⚠️ ONE KNOB, THE RATIO MEASURED OFF `resources/css/app.css`'s OWN COMPACT
 * RULE (`.tasks-table td`'s `.65rem` → `.38rem`, `.tasks-card`'s `.6rem` →
 * `.4rem`) — not a guess. Applied to a row's vertical padding alone; TaskRow's
 * own `paddingVertical` is the whole of what "list rows" means on the phone.
 */
const DENSITY_FACTOR: Record<Density, number> = { comfortable: 1, compact: 0.65 };

/**
 * ⚠️ THE WEB'S OWN FOUR (`AppearancePreference::TEXT_SIZES`, and see the
 * server's own docblock: "multiplies 0.875/1/1.125/1.25"). Applied to every
 * role in {@link text} — font size and line height together, so a larger
 * size never tightens its own leading.
 */
const TEXT_SIZE_FACTOR: Record<TextSize, number> = { small: 0.875, default: 1, large: 1.125, larger: 1.25 };

type Tokens = Record<string, string>;

interface AccentTokens {
  accent: string;
  deep: string;
  tint: string;
  on: string;
}

const SCHEMES: Record<Scheme, Tokens> = {
  light: light as Tokens,
  dark: { ...light, ...dark } as Tokens,
};

/**
 * Every accent the product offers, in both schemes.
 *
 * ⚠️ THE NAMES ARE THE SERVER'S AND SO IS THE ORDER. `GET /api/v1/appearance`
 * sends the list it will accept; this file holds what each one LOOKS like. A
 * build that meets a server offering an accent it has never heard of draws the
 * name and no swatch rather than a wrong colour.
 */
export const ACCENTS = accents as Record<string, Record<Scheme, AccentTokens>>;

export const DEFAULT_ACCENT: string = defaultAccent;

export const ACCENT_NAMES: string[] = Object.keys(ACCENTS);

/**
 * The token name behind each field of {@link colour}.
 *
 * ⚠️ ONE MAP, SO A NEW COLOUR IS ONE LINE. It is also what makes the getters
 * below buildable at all: a palette is a plain `Record<string, string>` out of
 * JSON, and this is what turns it into the typed object every screen reads.
 */
const NAMES = {
  paper: 'paper',
  paperDeep: 'paper-deep',
  surface: 'surface',
  surface2: 'surface-2',
  ink: 'ink',
  inkSoft: 'ink-soft',
  muted: 'muted',
  faint: 'faint',
  onAccent: 'on-accent',
  onColour: 'on-colour',
  line: 'line',
  lineSoft: 'line-soft',
  lineStrong: 'line-strong',
  accent: 'accent',
  accentDeep: 'accent-deep',
  accentTint: 'accent-tint',
  forest: 'forest',
  forestTint: 'forest-tint',
  forestInk: 'forest-ink',
  brick: 'brick',
  brickTint: 'brick-tint',
  brickInk: 'brick-ink',
  gold: 'gold',
  goldTint: 'gold-tint',
  goldInk: 'gold-ink',
} as const;

export type Palette = { [K in keyof typeof NAMES]: string };

/**
 * ⚠️ BLACK MERGES BEFORE CONTRAST, LIKE `@piju/ui/palette`'s OWN `palette()` —
 * `dark-black` and the contrast maps are disjoint (grounds vs. text/border
 * tokens), so the order never matters in practice, but a fixed one is one
 * fewer thing to reason about. And it is the SAME `darkBlack` map the web
 * reads, imported rather than re-typed — never a second copy of its hexes.
 *
 * ⚠️ THE CONTRAST MAP MERGES BEFORE THE ACCENT PAIR, LIKE `@piju/ui/palette`'s
 * OWN `palette()` — `light-contrast`/`dark-contrast` touch text and border
 * tokens only, never `accent`, so the merge order does not matter for those,
 * but doing it in the same order keeps this projection reading the same as
 * the one the web computes from.
 */
function paletteFor(scheme: Scheme, accent: string, contrast: ContrastName = 'standard', black = false): Palette {
  const withBlack = scheme === 'dark' && black ? { ...SCHEMES[scheme], ...darkBlack } : SCHEMES[scheme];
  const base = contrast === 'high' ? { ...withBlack, ...(scheme === 'dark' ? darkContrast : lightContrast) } : withBlack;
  const chosen = ACCENTS[accent]?.[scheme] ?? ACCENTS[DEFAULT_ACCENT][scheme];

  const built = {} as Record<string, string>;

  for (const [field, token] of Object.entries(NAMES)) {
    built[field] = base[token];
  }

  // ⚠️ THE ACCENT IS FOUR TOKENS, NOT ONE, and `on-accent` is the one that gets
  // forgotten: amber's own text colour is near-black where indigo's is white,
  // so a send button that took only `accent` would put white on yellow.
  built.accent = chosen.accent;
  built.accentDeep = chosen.deep;
  built.accentTint = chosen.tint;
  built.onAccent = chosen.on;

  return built as Palette;
}

let currentScheme: Scheme = 'light';
let currentAccent: string = DEFAULT_ACCENT;
let currentContrast: ContrastName = 'standard';
let currentDensity: Density = 'comfortable';
let currentTextSize: TextSize = 'default';
let currentMuteColours = false;
let currentBlack = false;
let current: Palette = paletteFor(currentScheme, currentAccent, currentContrast);
let version = 0;

const listeners = new Set<() => void>();

/**
 * Put the app on one palette, and tell whoever is drawing.
 *
 * ⚠️ IT RETURNS EARLY WHEN NOTHING MOVED. This is called on every sync answer
 * and every system-scheme change; without the guard, a re-render of the whole
 * tree would follow a sync that said what the app already knew.
 *
 * @param theme What the reader chose, `system` included.
 * @param accent One of {@link ACCENT_NAMES}; anything else falls back.
 * @param system What the device says right now, for the `system` case.
 * @param contrast The stored setting OR'd with the OS read — the caller's job.
 * @param density The stored setting alone — there is no OS density to OR with.
 * @param textSize The stored setting alone, OS Dynamic Type applying on top of it.
 * @param muteColours The stored setting alone.
 * @param black Pure black (OLED), the stored setting alone — no OS signal. Only
 * takes visible effect while the effective scheme is dark; `paletteFor` is
 * where that gate lives.
 */
export function applyPalette(
  theme: ThemeChoice, accent: string, system: Scheme, contrast: ContrastName = 'standard',
  density: Density = 'comfortable', textSize: TextSize = 'default', muteColours = false, black = false
): void {
  const scheme: Scheme = theme === 'system' ? system : theme;
  const wanted = ACCENT_NAMES.includes(accent) ? accent : DEFAULT_ACCENT;

  if (
    scheme === currentScheme && wanted === currentAccent && contrast === currentContrast
    && density === currentDensity && textSize === currentTextSize && muteColours === currentMuteColours
    && black === currentBlack
  ) {
    return;
  }

  currentScheme = scheme;
  currentAccent = wanted;
  currentContrast = contrast;
  currentDensity = density;
  currentTextSize = textSize;
  currentMuteColours = muteColours;
  currentBlack = black;
  current = paletteFor(scheme, wanted, contrast, black);
  // ⚠️ EVERY `@piju/ui` SHARED COMPONENT, NOT ONLY `text` BELOW — `TaskRowContent`,
  // `BoardTile`, every settings view (Appearance itself included) hand-set a
  // numeric `fontSize`/`lineHeight` rather than reading this file's `text`
  // scale, so the knob has to live under `primitives.native.tsx`'s own funnel
  // (`setTextScale`) for those to follow at all.
  setTextScale(TEXT_SIZE_FACTOR[textSize]);
  version += 1;

  for (const listen of listeners) {
    listen();
  }
}

/** Which of the two the app is actually painted in — the status bar asks. */
export function activeScheme(): Scheme {
  return currentScheme;
}

/** The contrast level actually in force — {@link SharedTokens} passes it on to Tier A. */
export function activeContrast(): ContrastName {
  return currentContrast;
}

/** Whether pure black (OLED) is actually in force — {@link SharedTokens} passes it on to Tier A. */
export function activeBlack(): boolean {
  return currentBlack;
}

/** How much room a row takes, actually in force. */
export function activeDensity(): Density {
  return currentDensity;
}

/** {@link DENSITY_FACTOR} for the density actually in force — TaskRow's own knob. */
export function densityFactor(): number {
  return DENSITY_FACTOR[currentDensity];
}

/**
 * {@link TEXT_SIZE_FACTOR} for the text size actually in force — the same
 * number `text.*` above is built with, for the handful of styles that
 * hand-set a numeric `fontSize`/`lineHeight` outside it rather than reading a
 * `text.*` role. Multiply both together (`fontSize: 12 * textFactor()`)
 * inside a `themed()` builder so the style rebuilds on the same version bump.
 */
export function textFactor(): number {
  return TEXT_SIZE_FACTOR[currentTextSize];
}

/**
 * Grey out an identity colour when the reader asked for muted colours — a
 * space or a label chip, never an icon and never a colour picker (see
 * `AppearancePreference::bodyClasses`'s own `--label-color`/`--identity-color`
 * rule, which this mirrors). `null` in is `null` out: an already-uncoloured
 * chip has nothing to mute.
 *
 * ⚠️ THE MUTED ANSWER IS `colour.muted` ITSELF, NOT `null` (adversarial
 * review) — `BoardTile.tsx`'s own `board.accent ?? tokens.accent` treats a
 * missing colour as "draw in the ACCENT", the opposite of muted, so a caller
 * that fed it `null` here turned every muted board tile back to full colour.
 * `colour.muted` is a real answer no consumer's own "nothing set" fallback
 * can mistake for one.
 */
export function muteColour(hex: string | null): string | null {
  return currentMuteColours && hex !== null ? colour.muted : hex;
}

/** Subscribe to palette changes; returns the unsubscribe. */
export function onPalette(listen: () => void): () => void {
  listeners.add(listen);

  return () => {
    listeners.delete(listen);
  };
}

/**
 * A stylesheet that follows the palette.
 *
 * ⚠️ THE DROP-IN FOR `StyleSheet.create`, AND THE ONLY THING 25 FILES HAD TO
 * CHANGE. `create` reads `colour.paper` once, at import, and holds the string
 * for the life of the process — which is exactly right until a reader picks
 * dark. This builds on first read, hands back the same object until the palette
 * moves, and rebuilds after it. The factory closes over the live `colour`
 * getters, so the bodies inside are unchanged.
 *
 * ⚠️ AND THE KEYS ARE LEARNT EAGERLY, WHICH IS WHY THIS IS NOT A `Proxy`. The
 * set of style names never depends on the palette, so one build at import time
 * gives every key a getter — and getters are something every JavaScript engine
 * this app runs on has had for a decade, where `Proxy` is a bet on the engine's
 * mood.
 */
export function themed<T extends StyleSheet.NamedStyles<T>>(build: () => T): T {
  let held = StyleSheet.create(build());
  let at = version;
  const out = {} as Record<string, unknown>;

  for (const key of Object.keys(held)) {
    Object.defineProperty(out, key, {
      enumerable: true,
      get() {
        if (at !== version) {
          held = StyleSheet.create(build());
          at = version;
        }

        return held[key as keyof T];
      },
    });
  }

  return out as T;
}

function reading<T extends object>(build: () => T): T {
  let held = build();
  let at = version;
  const out = {} as Record<string, unknown>;

  for (const key of Object.keys(held)) {
    Object.defineProperty(out, key, {
      enumerable: true,
      get() {
        if (at !== version) {
          held = build();
          at = version;
        }

        return held[key as keyof T];
      },
    });
  }

  return out as T;
}

/**
 * The palette every screen reads.
 *
 * ⚠️ GETTERS, NOT VALUES. `colour.paper` is resolved at the moment it is read,
 * which is what lets a theme change reach a JSX prop with no edit anywhere.
 * Spreading it (`{...colour}`) copies the values as they are at that instant
 * and stops following — do not.
 */
export const colour: Palette = reading<Palette>(() => ({ ...current }));

/** A four-step scale. Everything on a screen is one of these apart. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 6, md: 10, lg: 14, pill: 999 } as const;

export const font = {
  display: Platform.select({ ios: 'Georgia', default: 'serif' }) as string,
  sans: Platform.select({ ios: 'System', default: 'sans-serif' }) as string,
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }) as string,
};

/**
 * The type scale. Live, like {@link colour} — every role carries a colour.
 *
 * ⚠️ FONT SIZE AND LINE HEIGHT SCALE TOGETHER, BY THE SAME FACTOR — a larger
 * size that kept the old line height would tighten its own leading. OS
 * Dynamic Type still multiplies on top of this (`allowFontScaling` stays on
 * wherever `<Text>` is drawn); this is the stored setting alone.
 */
export const text = reading(() => {
  const f = TEXT_SIZE_FACTOR[currentTextSize];

  return {
    // Serif only where the web is editorial: `display` is the sign-in family (AuthCard).
    display: { fontFamily: font.display, fontSize: 24 * f, lineHeight: 30 * f, color: current.ink },
    title: { fontFamily: font.sans, fontSize: 24 * f, lineHeight: 30 * f, fontWeight: '700' as const, color: current.ink },
    heading: { fontFamily: font.sans, fontSize: 19 * f, lineHeight: 25 * f, fontWeight: '600' as const, color: current.ink },
    body: { fontFamily: font.sans, fontSize: 15 * f, lineHeight: 21 * f, color: current.ink },
    card: { fontFamily: font.sans, fontSize: 15 * f, lineHeight: 20 * f, color: current.ink },
    small: { fontFamily: font.sans, fontSize: 12.5 * f, lineHeight: 17 * f, color: current.muted },
    chip: { fontFamily: font.sans, fontSize: 12.5 * f, lineHeight: 16 * f, color: current.inkSoft },
    label: {
      fontFamily: font.sans, fontSize: 11 * f, lineHeight: 14 * f, letterSpacing: 0.8,
      textTransform: 'uppercase' as const, color: current.muted,
    },
  };
});

/**
 * `--shadow-sm`, in the units React Native actually applies.
 *
 * ⚠️ IT DOES NOT MOVE WITH THE THEME, AND THAT IS ON PURPOSE. A shadow on a
 * dark ground is nearly invisible whatever colour it is; what separates a card
 * from the page there is the surface being lighter than the paper, which the
 * palette already does.
 */
export const shadow = {
  shadowColor: '#0f172a',
  shadowOpacity: 0.07,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 2 },
  elevation: 2,
} as const;

/**
 * ⚠️ ONLY `high` AND `urgent` GET A STRIPE. TickTick gives all four a coloured
 * flag and every list ends up shouting; a signal that is on most rows is not a
 * signal. `medium` is the column's default and nobody chose it.
 */
export function priorityStripe(priority: string): string | null {
  if (priority === 'urgent') {
    return colour.brick;
  }

  return priority === 'high' ? colour.gold : null;
}
