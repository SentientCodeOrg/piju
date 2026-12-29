import { afterEach, describe, expect, it, vi } from 'vitest';
import { rememberAppearance, storedAppearance, unsentLook } from '@piju/core/store/store';
import { TransportError } from '@piju/core/wire/transport';
import { palette } from '@piju/ui/palette';
import { localDb } from './views/__tests__/fixture';
import {
  DEFAULT_LOOK, lookTokens, mirrorLook, mirroredLook, parseLook, publishLook, publishedLook, saveLook, wearLook, type DesktopLook,
} from './look';

/** `matchMedia` answering `true` for the queries named. */
function os(...on: string[]) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: on.includes(query), media: query, addEventListener() {}, removeEventListener() {},
  }));
}

afterEach(() => {
  publishLook(DEFAULT_LOOK);
  vi.unstubAllGlobals();
  localStorage.clear();
});

const look = (more: Partial<DesktopLook>): DesktopLook => ({ ...DEFAULT_LOOK, ...more });
const answer = { status: 200, headers: {}, body: { appearance: { theme: 'dark', accent: 'amber', themes: [], accents: [] } } };

describe('desktop look', () => {
  it('reads the whole appearance row, and anything unknown as the product default', () => {
    expect(parseLook({ theme: 'dim', accent: 'chartreuse', density: 'tiny', textSize: 'huge', postitColour: 'plaid', muteColours: 'yes' })).toEqual(DEFAULT_LOOK);
    const full = {
      theme: 'dark', accent: 'amber', highContrast: true, density: 'compact', muteColours: true, reduceMotion: true,
      textSize: 'larger', pureBlack: true, postitColour: 'lilac',
    } as const;
    expect(parseLook(full)).toEqual(full);
    publishLook(parseLook(full));
    expect(publishedLook()).toEqual(full);
  });

  it('mirrors main\'s look for every window\'s first paint, and survives a missing or broken mirror', () => {
    expect(mirroredLook()).toEqual(DEFAULT_LOOK);
    mirrorLook(look({ theme: 'dark', density: 'compact' }));
    expect(mirroredLook()).toEqual(look({ theme: 'dark', density: 'compact' }));
    localStorage.setItem('desktop.look', '{');
    expect(mirroredLook()).toEqual(DEFAULT_LOOK);
  });

  it('writes the chosen look locally, then PATCHes only what changed, in the wire\'s names', async () => {
    const db = await localDb();
    const transport = vi.fn(async () => answer);
    await expect(saveLook(db, transport, DEFAULT_LOOK, { theme: 'dark' })).resolves.toEqual(look({ theme: 'dark' }));
    expect(await storedAppearance(db)).toEqual(look({ theme: 'dark' }));
    expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'PATCH', body: { theme: 'dark' } }));

    await saveLook(db, transport, look({ theme: 'dark' }), { density: 'compact', muteColours: true, reduceMotion: true, highContrast: true, textSize: 'large', pureBlack: true, postitColour: 'blue' });
    expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({
      body: { density: 'compact', mute_colours: true, reduce_motion: true, high_contrast: true, text_size: 'large', pure_black: true, postit_colour: 'blue' },
    }));
    expect(await storedAppearance(db)).toEqual(look({
      theme: 'dark', density: 'compact', muteColours: true, reduceMotion: true, highContrast: true, textSize: 'large', pureBlack: true, postitColour: 'blue',
    }));
    expect(await unsentLook(db)).toBeNull();
  });

  it('holds an unanswered PATCH — what was picked, nothing it never said — so the next sync can send it', async () => {
    const db = await localDb();
    await rememberAppearance(db, { theme: 'light', accent: 'teal' });
    const transport = vi.fn(async () => { throw new TransportError('offline'); });
    await saveLook(db, transport, look({ theme: 'light', accent: 'teal' }), { accent: 'red', postitColour: 'pink' });
    expect(await storedAppearance(db)).toEqual(look({ theme: 'light', accent: 'red', postitColour: 'pink' }));
    expect(await unsentLook(db)).toEqual({
      theme: 'light', accent: 'red', postitColour: 'pink',
      highContrast: undefined, density: undefined, muteColours: undefined, reduceMotion: undefined, textSize: undefined, pureBlack: undefined,
    });
  });

  it('a write keeps every other answer the reader holds', async () => {
    const db = await localDb();
    const held = look({ theme: 'light', accent: 'teal', density: 'compact', muteColours: true, reduceMotion: true, textSize: 'large', pureBlack: true, postitColour: 'green' });
    await rememberAppearance(db, held);
    await saveLook(db, vi.fn(async () => answer), parseLook(await storedAppearance(db)), { theme: 'dark', accent: 'red' });
    expect(await storedAppearance(db)).toEqual({ ...held, theme: 'dark', accent: 'red' });
  });
});

describe('wearing the look', () => {
  const body = () => [...document.body.classList].filter(name => name.startsWith('tasks-')).sort();
  const root = document.documentElement;

  it('sets the web\'s body classes and <html> attributes, and takes them off again', () => {
    os();
    wearLook(look({ theme: 'dark', accent: 'teal', density: 'compact', muteColours: true, reduceMotion: true, highContrast: true, textSize: 'large', pureBlack: true }));
    expect(body()).toEqual(['tasks-compact', 'tasks-mute-colours', 'tasks-reduce-motion']);
    expect([root.dataset.theme, root.dataset.accent, root.dataset.contrast, root.dataset.textSize, root.hasAttribute('data-black')])
      .toEqual(['dark', 'teal', 'high', 'large', true]);

    wearLook(DEFAULT_LOOK);
    expect(body()).toEqual([]);
    expect(['data-theme', 'data-accent', 'data-contrast', 'data-text-size', 'data-black'].filter(name => root.hasAttribute(name))).toEqual([]);
  });

  it('reduce motion and high contrast are on when the OS asks, even with the switches off', () => {
    os('(prefers-reduced-motion: reduce)', '(prefers-contrast: more)');
    wearLook(DEFAULT_LOOK);
    expect(body()).toEqual(['tasks-reduce-motion']);
    expect(root.dataset.contrast).toBe('high');
    expect(lookTokens(DEFAULT_LOOK).tokens).toEqual(palette('light', 'indigo', 'high'));
  });

  it('paints contrast and pure black into the inline palette, which beats the CSS blocks', () => {
    os('(prefers-color-scheme: dark)');
    expect(lookTokens(look({ highContrast: true, pureBlack: true }))).toEqual({ scheme: 'dark', tokens: palette('dark', 'indigo', 'high', true) });
    expect(lookTokens(look({ pureBlack: true })).tokens.paper).not.toBe(palette('dark').paper);
  });
});
