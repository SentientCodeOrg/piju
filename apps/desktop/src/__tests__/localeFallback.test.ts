import { expect, it, vi } from 'vitest';
import { t } from '../../../../resources/js/lang/store.js';
import { applyLocale, desktopLocale } from '../locale';

// B2: a locale chunk that will not load (a broken bundle) falls back to English, never to bare keys.
vi.mock('../../../../resources/js/lang/it.js', () => { throw new Error('chunk failed'); });

it('loads English when a locale chunk fails', async () => {
  expect(await applyLocale('it')).toBe('en');
  expect(desktopLocale()).toBe('en');
  expect(document.documentElement.lang).toBe('en');
  expect(t('mobile_my_tasks')).toBe('My tasks');
});
