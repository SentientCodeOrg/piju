/**
 * `browserTimezone()`: whatever the engine answers, verbatim, and never a
 * throw — an engine with no `Intl` support (or one that throws) leaves the
 * field empty, exactly as today's `auth-timezone.js` does.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { browserTimezone } from '../timezone';

describe('browserTimezone', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the engine's own resolved time zone", () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
      resolvedOptions: () => ({ timeZone: 'Europe/Rome' }),
    } as unknown as Intl.DateTimeFormat);

    expect(browserTimezone()).toBe('Europe/Rome');
  });

  it('returns an empty string rather than throwing when Intl fails', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('no Intl here');
    });

    expect(browserTimezone()).toBe('');
  });

  it('returns an empty string when the engine resolves no zone at all', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
      resolvedOptions: () => ({ timeZone: '' }),
    } as unknown as Intl.DateTimeFormat);

    expect(browserTimezone()).toBe('');
  });
});
