import { describe, expect, it } from 'vitest';

import { offlineAgeBand, offlineShouldSwallow } from '../view';

describe('offline view', () => {
  it('keeps a listed control live only for its admitted event on a work surface', () => {
    const closest = (selector: string): Element | null =>
      selector === '[data-mine-list-scope]' || selector === '[data-complete]' ? document.body : null;

    expect(offlineShouldSwallow(closest, [{ selector: '[data-complete]' }], 'click')).toBe(false);
    expect(offlineShouldSwallow(closest, [{ selector: '[data-complete]', types: ['pointerdown'] }], 'click')).toBe(true);
  });

  it('uses the same coarse cache-age bands as the banner', () => {
    expect(offlineAgeBand(1)).toBe('now');
    expect(offlineAgeBand(120000)).toBe('minutes');
    expect(offlineAgeBand(3600000)).toBe('hours');
    expect(offlineAgeBand(86400000)).toBe('days');
  });
});
