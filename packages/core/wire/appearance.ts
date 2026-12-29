/**
 * How this account likes to look — `GET|PATCH /api/v1/appearance`.
 *
 * ⚠️ IT IS THE WEB'S OWN PREFERENCE ROW, WHICH IS THE WHOLE POINT. The server
 * stores theme and accent in `task_preferences` under one key, so dark chosen
 * on this phone is dark on the laptop and an accent chosen at a desk is the
 * accent in somebody's pocket. A client that kept its own answer would be a
 * settings screen that lies about the product it belongs to.
 *
 * ⚠️ AND THE CHOICES COME WITH THE CHOICE. `themes` and `accents` are what the
 * server will accept; this app knows what each accent LOOKS like (see
 * `ui/theme.ts`, generated from the same config), so a build that meets a
 * server offering a colour it has never heard of draws the name and no swatch
 * rather than a wrong one.
 */

import type { Transport } from './types';

export interface Appearance {
  theme: string;
  accent: string;
  themes: string[];
  accents: string[];
  /** ⚠️ TOLERATE ABSENCE: a server before 67e41748 sends no such field, and that reads as off. */
  highContrast: boolean;
  /** ⚠️ TOLERATE ABSENCE, THE SAME REASON — a server before bc63a4e9 sends none of the four below. */
  density: string;
  muteColours: boolean;
  reduceMotion: boolean;
  textSize: string;
  densities: string[];
  textSizes: string[];
  /** ⚠️ TOLERATE ABSENCE, THE SAME REASON — a server before f24f8430 sends none. */
  pureBlack: boolean;
  /** ⚠️ TOLERATE ABSENCE — a server before b517ae34 sends none; `yellow` is its default. */
  postitColour: string;
}

export class AppearanceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppearanceError';
  }
}

function read(body: unknown): Appearance {
  const held = (body as { appearance?: Record<string, unknown> } | null)?.appearance;

  if (!held || typeof held.theme !== 'string' || typeof held.accent !== 'string') {
    throw new AppearanceError('The appearance answer carried no theme.');
  }

  return {
    theme: held.theme,
    accent: held.accent,
    themes: Array.isArray(held.themes) ? held.themes.map(String) : [],
    accents: Array.isArray(held.accents) ? held.accents.map(String) : [],
    highContrast: held.high_contrast === true,
    density: typeof held.density === 'string' ? held.density : 'comfortable',
    muteColours: held.mute_colours === true,
    reduceMotion: held.reduce_motion === true,
    textSize: typeof held.text_size === 'string' ? held.text_size : 'default',
    densities: Array.isArray(held.densities) ? held.densities.map(String) : [],
    textSizes: Array.isArray(held.text_sizes) ? held.text_sizes.map(String) : [],
    pureBlack: held.pure_black === true,
    postitColour: typeof held.postit_colour === 'string' ? held.postit_colour : 'yellow',
  };
}

export async function appearance(transport: Transport): Promise<Appearance> {
  const response = await transport({
    method: 'GET',
    path: '/api/v1/appearance',
    headers: { Accept: 'application/json' },
  });

  if (response.status !== 200) {
    throw new AppearanceError(`The appearance answered ${response.status}.`);
  }

  return read(response.body);
}

/**
 * ⚠️ ANY FIELD ALONE, BECAUSE THE SERVER KEEPS THE REST. That row holds six
 * answers, and a PATCH that sent every field would put a desk's settings back
 * to this client's idea of them.
 */
export async function chooseAppearance(
  transport: Transport,
  wanted: {
    theme?: string; accent?: string; high_contrast?: boolean;
    density?: string; mute_colours?: boolean; reduce_motion?: boolean; text_size?: string;
    pure_black?: boolean; postit_colour?: string;
  }
): Promise<Appearance> {
  const response = await transport({
    method: 'PATCH',
    path: '/api/v1/appearance',
    headers: { Accept: 'application/json' },
    body: wanted as Record<string, unknown>,
  });

  if (response.status === 403) {
    // Gated on `tasks:write`; a device paired read-only reaches here, and
    // re-pairing is the only way out. The screen says so rather than retrying.
    throw new AppearanceError('This phone was paired to read only, so it cannot change your account.');
  }

  if (response.status !== 200) {
    throw new AppearanceError(`That look was refused (${response.status}).`);
  }

  return read(response.body);
}
