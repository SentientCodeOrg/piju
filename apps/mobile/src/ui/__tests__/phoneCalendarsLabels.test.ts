/** The phone calendars' words: every key in all three locales, each language its own (P1). */
import { expect, it } from 'vitest';

import { surfaceStrings } from '@piju/ui/generated/surface';
import { surfaceLabels } from '@piju/ui/surface-labels';

const KEYS = [
  'phone_calendars_title', 'phone_calendars_dateline', 'phone_calendars_offer', 'phone_calendars_show',
  'phone_calendars_dismiss', 'phone_calendars_off', 'phone_calendars_allow', 'phone_calendars_open_settings',
  'phone_calendars_switch', 'phone_calendars_home', 'phone_calendars_privacy', 'phone_calendars_all_hidden', 'phone_calendars_error',
  'calendar_day_items', 'sub_event_untitled',
];

it.each(['en', 'it', 'es', 'fr', 'de'])('has every key in %s', (locale) => {
  for (const key of KEYS) expect(surfaceStrings[locale]?.[key], `${locale}.${key}`).toMatch(/\S/);
});

it.each(['it', 'es', 'fr', 'de'])('says each in %s, not in English', (locale) => {
  for (const key of KEYS) expect(surfaceStrings[locale]![key], `${locale}.${key}`).not.toBe(surfaceStrings.en![key]);
});

it('counts a Month day in items, not tasks', () => {
  expect([0, 1, 3].map(surfaceLabels('en').phoneCalendars.dayItems)).toEqual(['No items', '1 item', '3 items']);
  expect(surfaceLabels('it').phoneCalendars.dayItems(3)).toBe('3 elementi');
});

it('names the product through :app, never by hand', () => {
  for (const locale of ['en', 'it', 'es', 'fr', 'de']) expect(surfaceStrings[locale]!.phone_calendars_privacy).toContain(':app');
  expect(surfaceLabels('en').phoneCalendars.privacy).toBe('Events stay on this phone. PiJu never sends or changes them.');
  expect(surfaceLabels('en', 'Acme').phoneCalendars.privacy).toContain('Acme never');
});

it.each(['pl', 'ro', 'nl', 'da', 'el', 'bg'])('localizes every calendar label in %s', (locale) => {
  for (const key of KEYS) {
    expect(surfaceStrings[locale]?.[key], `${locale}.${key}`).toMatch(/\S/);
    expect(surfaceStrings[locale]![key], `${locale}.${key}`).not.toBe(surfaceStrings.en![key]);
  }
  expect(surfaceStrings[locale]!.phone_calendars_privacy).toContain(':app');
});

it.each(['sv', 'nb', 'fi', 'cs', 'sk', 'hu', 'uk', 'tr', 'id', 'ja', 'ko', 'zh-Hans', 'pt-BR', 'pt-PT'])('has new language calendar labels in %s', (locale) => {
  for (const key of KEYS) {
    expect(surfaceStrings[locale]?.[key], `${locale}.${key}`).toMatch(/\S/);
    expect(surfaceStrings[locale]![key], `${locale}.${key}`).not.toBe(surfaceStrings.en![key]);
  }
  expect(surfaceStrings[locale]!.phone_calendars_privacy).toContain(':app');
});
