import type { Db } from '@piju/core/store/db';
import { clearUnsentLook, holdUnsentLook, rememberAppearance, unsentLook } from '@piju/core/store/store';
import { chooseAppearance } from '@piju/core/wire/appearance';
import type { Transport } from '@piju/core/wire/types';
import { accents, defaultAccent, palette, type AccentName, type Tokens } from '@piju/ui/palette';
import { preview } from '../../../resources/js/web/settings/appearancePreview';

/** The reader's whole `/api/v1/appearance` row (`AppearancePreference`), as this client wears it. */
export interface DesktopLook {
  theme: 'system' | 'light' | 'dark';
  accent: AccentName;
  highContrast: boolean;
  density: 'comfortable' | 'compact';
  muteColours: boolean;
  reduceMotion: boolean;
  textSize: 'small' | 'default' | 'large' | 'larger';
  pureBlack: boolean;
  /** The reader's default post-it colour; a note's own wins. */
  postitColour: PostitColour;
}

/** `AppearancePreference::postitColours()`. */
export const POSTIT_COLOURS = ['yellow', 'pink', 'blue', 'green', 'orange', 'lilac'] as const;
export type PostitColour = (typeof POSTIT_COLOURS)[number];
const TEXT_SIZES = ['small', 'default', 'large', 'larger'] as const;

export const DEFAULT_LOOK: DesktopLook = {
  theme: 'system', accent: defaultAccent, highContrast: false, density: 'comfortable', muteColours: false,
  reduceMotion: false, textSize: 'default', pureBlack: false, postitColour: 'yellow',
};

/** Main's last look, for any window's first paint (same origin, same storage) — `locale.ts`'s mirror. Only main writes it. */
const MIRROR = 'desktop.look';

export function mirroredLook(): DesktopLook {
  try { return parseLook(JSON.parse(localStorage.getItem(MIRROR) ?? 'null')); } catch { return DEFAULT_LOOK; }
}

export function mirrorLook(look: DesktopLook): void {
  try { localStorage.setItem(MIRROR, JSON.stringify(look)); } catch { /* the next launch paints the default first */ }
}

let published = mirroredLook();
const listeners = new Set<() => void>();

export function publishedLook(): DesktopLook {
  return published;
}

export function onLookChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function publishLook(next: DesktopLook): void {
  published = next;
  listeners.forEach(listener => listener());
}

type Held = { [K in keyof DesktopLook]?: unknown } | null | undefined;

export function parseLook(held: Held): DesktopLook {
  const one = <T extends string>(value: unknown, of: readonly T[], fallback: T): T => (of as readonly unknown[]).includes(value) ? value as T : fallback;
  return {
    theme: one(held?.theme, ['system', 'light', 'dark'], 'system'),
    accent: typeof held?.accent === 'string' && held.accent in accents ? held.accent as AccentName : defaultAccent,
    highContrast: held?.highContrast === true,
    density: one(held?.density, ['comfortable', 'compact'], 'comfortable'),
    muteColours: held?.muteColours === true,
    reduceMotion: held?.reduceMotion === true,
    textSize: one(held?.textSize, TEXT_SIZES, 'default'),
    pureBlack: held?.pureBlack === true,
    postitColour: one(held?.postitColour, POSTIT_COLOURS, 'yellow'),
  };
}

const matches = (query: string) => typeof matchMedia === 'function' && matchMedia(query).matches;

export function osPrefersDark(): boolean {
  return matches('(prefers-color-scheme: dark)');
}

export function resolveScheme(theme: DesktopLook['theme'], osDark = osPrefersDark()): 'light' | 'dark' {
  return theme === 'dark' || (theme !== 'light' && osDark) ? 'dark' : 'light';
}

/** The OS answers that OR with the stored switches (the web's `prefers-*` media blocks), watched live. */
export const OS_QUERIES = ['(prefers-color-scheme: dark)', '(prefers-contrast: more)', '(prefers-reduced-motion: reduce)'];

/** Call `change` whenever one of {@link OS_QUERIES} flips; the stop function. */
export function watchOs(change: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => undefined;
  const media = OS_QUERIES.map(query => matchMedia(query));
  media.forEach(one => one.addEventListener('change', change));
  return () => media.forEach(one => one.removeEventListener('change', change));
}

/** High contrast when chosen OR `prefers-contrast: more` — `web/appearance.tsx`'s `contrastNow()`. */
export function highContrast(look: DesktopLook): boolean {
  return look.highContrast || matches('(prefers-contrast: more)');
}

/**
 * The palette a window paints inline. ⚠️ `contrast` AND `black` GO IN HERE:
 * inline tokens on `:root` beat tokens.css's `[data-contrast]`/`[data-black]`
 * blocks, so an attribute alone would change nothing — not even the OS's own.
 */
export function lookTokens(look: DesktopLook): { scheme: 'light' | 'dark'; tokens: Tokens } {
  const scheme = resolveScheme(look.theme);
  return { scheme, tokens: palette(scheme, look.accent, highContrast(look) ? 'high' : 'standard', look.pureBlack) };
}

/**
 * Wear the look on this window's document: the web's `<html>` attributes
 * (`appearancePreview.ts`'s own writer) and its three body classes
 * (`AppearancePreference::CLASSES`). Reduce motion is on when chosen OR the
 * OS asks — `body.tasks-page`'s media rule never reaches this app.
 */
export function wearLook(look: DesktopLook): void {
  preview(look.theme, look.accent, defaultAccent, highContrast(look), look.textSize, look.pureBlack);
  const body = document.body.classList;
  body.toggle('tasks-compact', look.density === 'compact');
  body.toggle('tasks-mute-colours', look.muteColours);
  body.toggle('tasks-reduce-motion', look.reduceMotion || matches('(prefers-reduced-motion: reduce)'));
}

const WIRE: Record<Exclude<keyof DesktopLook, 'theme' | 'accent'>, string> = {
  highContrast: 'high_contrast', density: 'density', muteColours: 'mute_colours', reduceMotion: 'reduce_motion',
  textSize: 'text_size', pureBlack: 'pure_black', postitColour: 'postit_colour',
};

/** A look (or part of one) as the PATCH names it. */
function wire(look: Partial<DesktopLook>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(look).map(([field, value]) => [WIRE[field as keyof typeof WIRE] ?? field, value]));
}

/** Paint first, then tell the server. A lost PATCH is held for the next sync. */
export async function saveLook(
  db: Db,
  transport: Transport | null,
  current: DesktopLook,
  wanted: Partial<DesktopLook>,
): Promise<DesktopLook> {
  const next = parseLook({ ...current, ...wanted });
  // Only what was picked, beside the two required columns: two quick picks each
  // read the stored look first, and a whole-row write would put the other back.
  const picked = { ...wanted, theme: next.theme, accent: next.accent };
  await rememberAppearance(db, picked);
  if (!transport) return next;
  const owed = await unsentLook(db);
  try {
    await chooseAppearance(transport, wire(owed ? next : wanted) as Parameters<typeof chooseAppearance>[1]);
    await clearUnsentLook(db);
  } catch (error) {
    if (error instanceof Error && error.name === 'TransportError') await holdUnsentLook(db, picked);
  }
  return next;
}
