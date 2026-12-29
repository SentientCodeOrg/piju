import { afterEach, describe, expect, it, vi } from 'vitest';

import { quickCreateVocabulary } from '../../app/mine/QuickCreateAnchor';
import { submitChord } from '../submitChord';

function platform(name: string): void {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(name);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(name);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('submitChord', () => {
  it('is the Mac glyph on a Mac and Ctrl elsewhere', () => {
    platform('MacIntel');
    expect(submitChord()).toBe('⌘↵');

    platform('Win32');
    expect(submitChord()).toBe('Ctrl ↵');
  });

  it('feeds the popover\'s hint, per platform — never its button, which reads the plain label', () => {
    const t = (key: string): string => (key === 'quick_hint' ? ':keys add · esc close' : key);

    platform('MacIntel');
    expect(quickCreateVocabulary(t)).toMatchObject({ hint: '⌘↵ add · esc close' });
    expect(quickCreateVocabulary(t)).not.toHaveProperty('submitKeys');

    platform('Linux x86_64');
    expect(quickCreateVocabulary(t)).toMatchObject({ hint: 'Ctrl ↵ add · esc close' });
  });
});
