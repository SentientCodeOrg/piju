import { afterEach, describe, expect, it, vi } from 'vitest';

import { parsePlace, restorePlaceTo, screenOf } from '../keepPlace';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('keepPlace helpers', () => {
  it('restores only a positive same-screen place during a reload', () => {
    expect(screenOf({ pathname: '/mine', search: '?view=list' })).toBe('/mine?view=list');
    expect(parsePlace('{"at":"/mine?view=list","y":240}')).toEqual({ at: '/mine?view=list', y: 240 });
    expect(restorePlaceTo({ at: '/mine?view=list', y: 240 }, '/mine?view=list', 'reload')).toBe(240);
    expect(restorePlaceTo({ at: '/mine?view=list', y: 240 }, '/mine?view=board', 'reload')).toBeNull();
    expect(restorePlaceTo({ at: '/mine?view=list', y: 240 }, '/mine?view=list', 'navigate')).toBeNull();
  });

  it('rejects malformed, negative, and non-finite stored positions', () => {
    expect(parsePlace('not json')).toBeNull();
    expect(parsePlace('{"at":"/mine","y":-1}')).toBeNull();
    expect(parsePlace('{"at":"/mine","y":"10"}')).toBeNull();
  });
});
