import { expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/locale-direction.json';
import { localeDirection } from '../locale';

it.each(fixture)('resolves UI direction for %s', (locale, expected) => {
  expect(localeDirection(locale)).toBe(expected);
});
