import { describe, expect, it } from 'vitest';

import { offlineCacheSettings, offlineWorkerScriptFor, workerAlreadyRunning } from '../cache';

describe('offline cache settings', () => {
  it('requires both the cache switch and a nonzero owner id', () => {
    const doc = { querySelector: (selector: string): { getAttribute: () => string } | null => {
      if (selector.includes('tasks-offline-cache')) return { getAttribute: () => '1' };
      if (selector.includes('current-admin-id')) return { getAttribute: () => '17' };
      return null;
    } } as unknown as Document;

    expect(offlineCacheSettings(doc)).toEqual({ enabled: true, admin: '17' });
    expect(offlineWorkerScriptFor('a b')).toBe('/sw.js?admin=a%20b');
  });

  it('does not mistake a different worker for the owner-scoped cache worker', () => {
    expect(workerAlreadyRunning({ active: { scriptURL: 'https://piju.test/sw.js?admin=17' } }, '/sw.js?admin=17')).toBe(true);
    expect(workerAlreadyRunning({ active: { scriptURL: 'https://piju.test/sw.js?admin=18' } }, '/sw.js?admin=17')).toBe(false);
  });
});
