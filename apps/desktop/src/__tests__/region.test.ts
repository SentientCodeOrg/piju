import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyLocale } from '../locale';
import { DEFAULT_REGION, parseRegion, publishRegion, publishedRegion } from '../region';

afterEach(async () => { publishRegion(DEFAULT_REGION); await applyLocale('en'); });

describe('parseRegion', () => {
  it('accepts the three week starts and three time formats', () => {
    expect(parseRegion({ weekStart: 'sunday', timeFormat: '12h' })).toEqual({ weekStart: 'sunday', timeFormat: '12h' });
    expect(parseRegion({ weekStart: 'saturday', timeFormat: '24h' })).toEqual({ weekStart: 'saturday', timeFormat: '24h' });
  });

  it('falls back to monday/auto for anything else, the same leniency RegionPreference::normalize() gives a rubbish stored value', () => {
    expect(parseRegion(null)).toEqual({ weekStart: 'monday', timeFormat: 'auto' });
    expect(parseRegion({ weekStart: 'tuesday', timeFormat: 'nonsense' })).toEqual({ weekStart: 'monday', timeFormat: 'auto' });
    expect(parseRegion(undefined)).toEqual({ weekStart: 'monday', timeFormat: 'auto' });
  });
});

describe('publishedRegion', () => {
  it('maps weekStart to first — isoDayOf(monday|saturday|sunday) = 1|6|7', async () => {
    await applyLocale('en');
    publishRegion({ weekStart: 'monday', timeFormat: '24h' });
    expect(publishedRegion().first).toBe(1);
    publishRegion({ weekStart: 'saturday', timeFormat: '24h' });
    expect(publishedRegion().first).toBe(6);
    publishRegion({ weekStart: 'sunday', timeFormat: '24h' });
    expect(publishedRegion().first).toBe(7);
  });

  it('re-resolves an explicit clock straight through, whatever the locale', async () => {
    await applyLocale('it');
    publishRegion({ weekStart: 'monday', timeFormat: '12h' });
    expect(publishedRegion().clock).toBe('12h');
    publishRegion({ weekStart: 'monday', timeFormat: '24h' });
    expect(publishedRegion().clock).toBe('24h');
  });

  it('re-resolves "auto" against the CURRENT locale, even without a fresh publishRegion call — plan D3/D6', async () => {
    publishRegion({ weekStart: 'monday', timeFormat: 'auto' });
    await applyLocale('en');
    expect(publishedRegion().clock).toBe('12h');
    await applyLocale('it');
    expect(publishedRegion().clock).toBe('24h');
    await applyLocale('es');
    expect(publishedRegion().clock).toBe('24h');
  });

  it('is referentially stable when nothing has actually moved', () => {
    publishRegion({ weekStart: 'sunday', timeFormat: '12h' });
    const a = publishedRegion();
    const b = publishedRegion();
    expect(a).toBe(b);
  });
});

describe('another window (quick add, a post-it)', () => {
  it("starts in main's last region, read from the mirror, before main says a word", async () => {
    publishRegion({ weekStart: 'sunday', timeFormat: '12h' });
    vi.resetModules();
    const fresh = await import('../region');
    expect(fresh.publishedRegion()).toMatchObject({ first: 7, clock: '12h' });
  });

  it("follows a week-start/clock change made in main's own window — the native `storage` event, never a fresh module load", async () => {
    publishRegion({ weekStart: 'monday', timeFormat: 'auto' });
    vi.resetModules();
    const fresh = await import('../region');
    expect(fresh.publishedRegion()).toMatchObject({ first: 1 });
    // Main's write happens in ITS OWN document; the browser fires `storage` on every
    // OTHER same-origin one, never the writer's own — dispatched here to stand for that.
    const next = { weekStart: 'sunday', timeFormat: '12h' };
    localStorage.setItem('desktop.region', JSON.stringify(next));
    window.dispatchEvent(new StorageEvent('storage', { key: 'desktop.region', newValue: JSON.stringify(next) }));
    expect(fresh.publishedRegion()).toMatchObject({ first: 7, clock: '12h' });
  });

  it('a cleared mirror (key removed) falls back to the product defaults', async () => {
    publishRegion({ weekStart: 'sunday', timeFormat: '12h' });
    vi.resetModules();
    const fresh = await import('../region');
    localStorage.removeItem('desktop.region');
    window.dispatchEvent(new StorageEvent('storage', { key: 'desktop.region', newValue: null }));
    expect(fresh.publishedRegion()).toMatchObject({ weekStart: 'monday', timeFormat: 'auto' });
  });
});
