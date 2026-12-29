/**
 * The appearance tab's live preview: `preview()` writes `<html>`'s
 * `data-theme`/`data-accent` by the same rules the server writes them,
 * `commit()` records a baseline, and `restore()` puts that baseline back —
 * the port of `resources/js/app/appearance-preview.js:96-130`'s own `wear()`.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { commit, forgetAppearancePreview, preview, restore, toAttributes } from '../appearancePreview';

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-accent');
  document.documentElement.removeAttribute('data-contrast');
  document.documentElement.removeAttribute('data-text-size');
  document.documentElement.removeAttribute('data-black');
  forgetAppearancePreview();
});

describe('toAttributes', () => {
  it('reads "system" as the absence of data-theme', () => {
    expect(toAttributes('system', 'indigo', 'indigo').theme).toBeNull();
  });

  it('reads light/dark as themselves', () => {
    expect(toAttributes('light', 'indigo', 'indigo').theme).toBe('light');
    expect(toAttributes('dark', 'indigo', 'indigo').theme).toBe('dark');
  });

  it('reads the default accent as the absence of data-accent', () => {
    expect(toAttributes('system', 'indigo', 'indigo').accent).toBeNull();
  });

  it('reads a non-default accent as itself', () => {
    expect(toAttributes('system', 'teal', 'indigo').accent).toBe('teal');
  });

  it('reads high contrast off as the absence of data-contrast', () => {
    expect(toAttributes('system', 'indigo', 'indigo', false).contrast).toBeNull();
    expect(toAttributes('system', 'indigo', 'indigo').contrast).toBeNull();
  });

  it('reads high contrast on as "high"', () => {
    expect(toAttributes('system', 'indigo', 'indigo', true).contrast).toBe('high');
  });

  it('reads "default" text size as the absence of data-text-size', () => {
    expect(toAttributes('system', 'indigo', 'indigo', false, 'default').textSize).toBeNull();
    expect(toAttributes('system', 'indigo', 'indigo').textSize).toBeNull();
  });

  it('reads a non-default text size as itself', () => {
    expect(toAttributes('system', 'indigo', 'indigo', false, 'large').textSize).toBe('large');
  });

  it('reads pure black off by default and on when asked', () => {
    expect(toAttributes('dark', 'indigo', 'indigo').black).toBe(false);
    expect(toAttributes('dark', 'indigo', 'indigo', false, 'default', true).black).toBe(true);
  });
});

describe('preview', () => {
  it('writes data-theme for an explicit choice', () => {
    preview('dark', 'indigo', 'indigo');

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('removes data-theme for "system"', () => {
    document.documentElement.setAttribute('data-theme', 'dark');

    preview('system', 'indigo', 'indigo');

    expect(document.documentElement.getAttribute('data-theme')).toBeNull();
  });

  it('writes data-accent for a non-default accent', () => {
    preview('system', 'teal', 'indigo');

    expect(document.documentElement.getAttribute('data-accent')).toBe('teal');
  });

  it('removes data-accent for the default accent', () => {
    document.documentElement.setAttribute('data-accent', 'teal');

    preview('system', 'indigo', 'indigo');

    expect(document.documentElement.getAttribute('data-accent')).toBeNull();
  });

  it('writes data-contrast="high" when the reader turns it on', () => {
    preview('system', 'indigo', 'indigo', true);

    expect(document.documentElement.getAttribute('data-contrast')).toBe('high');
  });

  it('removes data-contrast when the reader turns it off', () => {
    document.documentElement.setAttribute('data-contrast', 'high');

    preview('system', 'indigo', 'indigo', false);

    expect(document.documentElement.getAttribute('data-contrast')).toBeNull();
  });

  it('writes data-text-size for a non-default size', () => {
    preview('system', 'indigo', 'indigo', false, 'large');

    expect(document.documentElement.getAttribute('data-text-size')).toBe('large');
  });

  it('removes data-text-size for "default"', () => {
    document.documentElement.setAttribute('data-text-size', 'large');

    preview('system', 'indigo', 'indigo', false, 'default');

    expect(document.documentElement.getAttribute('data-text-size')).toBeNull();
  });

  it('writes data-black with no value when the reader turns it on', () => {
    preview('dark', 'indigo', 'indigo', false, 'default', true);

    expect(document.documentElement.getAttribute('data-black')).toBe('');
  });

  it('removes data-black when the reader turns it off', () => {
    document.documentElement.setAttribute('data-black', '');

    preview('dark', 'indigo', 'indigo', false, 'default', false);

    expect(document.documentElement.getAttribute('data-black')).toBeNull();
  });
});

describe('restore', () => {
  it('does nothing before the first commit', () => {
    document.documentElement.setAttribute('data-theme', 'dark');

    restore();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('puts the committed attributes back over an unsaved preview', () => {
    commit({ theme: null, accent: null });

    preview('dark', 'teal', 'indigo');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    restore();

    expect(document.documentElement.getAttribute('data-theme')).toBeNull();
    expect(document.documentElement.getAttribute('data-accent')).toBeNull();
  });

  it('restores whatever the last commit recorded, straight from a save answer', () => {
    commit({ theme: 'dark', accent: 'teal' });

    preview('system', 'indigo', 'indigo');
    restore();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-accent')).toBe('teal');
  });
});
