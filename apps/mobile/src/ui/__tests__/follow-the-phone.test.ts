/**
 * ⚠️ THE TWO RULES THIS PINS PULL IN OPPOSITE DIRECTIONS, which is why they are
 * worth a file. A phone must be allowed to answer for its reader — that is the
 * reason "follow the product" is gone from the Profile screen — and it must
 * never answer OVER them, which is what `BrowserLocale` and `BrowserTimezone`
 * refuse to do on the web and for good reasons that do not stop being good here.
 */

import { describe, expect, it } from 'vitest';
import type { ProfileRow } from '@piju/core/wire/profile';
import { phoneEdits } from '../follow-the-phone';

const row = (over: Partial<ProfileRow> = {}): ProfileRow => ({
  id: 1, name: 'Ada', initials: 'A', email: 'ada@piju.test',
  timezone: null, timezoneAuto: false, quickAddSuggestions: true, username: 'ada',
  language: null, languages: ['en', 'it', 'es'],
  hasPhoto: false, hasPassword: true, since: null,
  weekStart: 'monday', timeFormat: 'auto', clock: '24h',
  ...over,
});

describe('what a handset offers to answer for its reader', () => {
  it('fills a zone and a language nobody ever chose, and switches following on', () => {
    expect(phoneEdits(row(), 'Europe/Rome', 'it')).toEqual({
      timezone: 'Europe/Rome', timezone_auto: true, language: 'it',
    });
  });

  it('keeps an adopted zone in step without touching the switch again', () => {
    const moved = row({ timezone: 'Europe/Rome', timezoneAuto: true, language: 'it' });

    expect(phoneEdits(moved, 'Europe/Lisbon', 'it')).toEqual({ timezone: 'Europe/Lisbon' });
  });

  it('never moves a zone somebody pinned', () => {
    // ⚠️ THE CASE THE WEB WROTE `BrowserTimezone::remember()` FOR: somebody who
    // keeps their office hours while travelling has decided something, and a
    // handset crossing a border is not an argument against it.
    const pinned = row({ timezone: 'Europe/Rome', timezoneAuto: false });

    expect(phoneEdits(pinned, 'Europe/Lisbon', null)).toBeNull();
  });

  it('never moves a language somebody chose, however the phone is set', () => {
    const chose = row({ timezone: 'Europe/Rome', timezoneAuto: true, language: 'en' });

    expect(phoneEdits(chose, 'Europe/Rome', 'it')).toBeNull();
  });

  it('leaves a language this server does not ship to the product', () => {
    expect(phoneEdits(row({ timezone: 'Europe/Rome' }), 'Europe/Rome', 'sv')).toBeNull();
  });

  it('asks for nothing at all when the handset cannot say', () => {
    expect(phoneEdits(row(), null, null)).toBeNull();
  });

  it('is silent when there is nothing to change', () => {
    const settled = row({ timezone: 'Europe/Rome', timezoneAuto: true, language: 'it' });

    expect(phoneEdits(settled, 'Europe/Rome', 'it')).toBeNull();
  });
});
