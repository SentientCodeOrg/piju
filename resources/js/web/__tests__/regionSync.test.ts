/**
 * `installRegionSync` writes `data-week-start`/`data-clock` from the initial
 * `reader.region` and re-writes them on every Inertia `navigate` — the two
 * moments `resources/views/inertia.blade.php`'s own docblock names: the first
 * paint (Blade already wrote the attributes; this proves the same shape) and
 * every visit after it (Blade never renders again).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { on } = vi.hoisted(() => ({ on: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { on } }));

import { installRegionSync } from '../regionSync';

function navigateHandler(): (event: { detail: { page: { props: unknown } } }) => void {
  const call = on.mock.calls.find(([name]) => name === 'navigate');

  if (call === undefined) throw new Error('installRegionSync never registered a navigate listener.');

  return call[1] as (event: { detail: { page: { props: unknown } } }) => void;
}

beforeEach(() => {
  on.mockClear();
  document.documentElement.removeAttribute('data-week-start');
  document.documentElement.removeAttribute('data-clock');
});

afterEach(() => {
  document.documentElement.removeAttribute('data-week-start');
  document.documentElement.removeAttribute('data-clock');
});

describe('installRegionSync', () => {
  it('writes both attributes from the initial reader prop', () => {
    installRegionSync({ region: { weekStart: 7, clock: '12h' } });

    expect(document.documentElement.getAttribute('data-week-start')).toBe('7');
    expect(document.documentElement.getAttribute('data-clock')).toBe('12h');
  });

  it('does nothing for a guest — no reader, no region', () => {
    installRegionSync(null);

    expect(document.documentElement.hasAttribute('data-week-start')).toBe(false);
    expect(document.documentElement.hasAttribute('data-clock')).toBe(false);
  });

  it('re-writes both from the arriving page on every navigation', () => {
    installRegionSync({ region: { weekStart: 1, clock: '24h' } });

    navigateHandler()({ detail: { page: { props: { reader: { region: { weekStart: 6, clock: '12h' } } } } } });

    expect(document.documentElement.getAttribute('data-week-start')).toBe('6');
    expect(document.documentElement.getAttribute('data-clock')).toBe('12h');
  });

  it('leaves the attributes alone when an arriving page carries no region', () => {
    installRegionSync({ region: { weekStart: 1, clock: '24h' } });

    navigateHandler()({ detail: { page: { props: {} } } });

    expect(document.documentElement.getAttribute('data-week-start')).toBe('1');
    expect(document.documentElement.getAttribute('data-clock')).toBe('24h');
  });
});
