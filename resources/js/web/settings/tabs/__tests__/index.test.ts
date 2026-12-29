/**
 * `./index.ts`'s own registry, unmocked — every other test under
 * `tabs/__tests__/` and `../../__tests__/Dialog.test.tsx` stubs this module,
 * so this file is the one place the real nine `React.lazy()` entries are
 * asserted against: the key set matches `TasksNavigation::groups()['account']`
 * exactly, and none of the nine is an eagerly-imported component that would
 * ship its tab's code to every Blade page regardless of whether it opens.
 *
 * ⚠️ AND THAT `TAB_LOADERS` IS THE SAME NINE FUNCTIONS, NOT A SECOND COPY OF
 * THEM. `Dialog.tsx` starts a tab's chunk through the map while `lazy()`
 * renders it; two different `() => import('./X')` functions would still
 * resolve to one module, but the identity is what the file promises and the
 * cheapest thing to keep true. It is read through `_payload._result`, which
 * is where `React.lazy()` parks its factory until the first render — the one
 * React internal this suite touches, chosen over calling the loaders, which
 * would import all nine containers (and their views) into a test that exists
 * to prove they are NOT imported.
 */

import { describe, expect, it } from 'vitest';

import { TABS, TAB_LOADERS } from '../index';

/** `TasksNavigation::groups()['account']`'s own tab keys — `./index.ts`'s own docblock. */
const TAB_KEYS = [
  'account-profile',
  'account-security',
  'account-appearance',
  'account-notifications',
  'account-new-tasks',
  'account-goals',
  'account-focus',
  'account-habits',
  'account-calendar-feeds',
  'account-email',
];

describe('TABS', () => {
  it('has exactly the account tab keys — no more, no fewer, none renamed', () => {
    expect(Object.keys(TABS).sort()).toEqual([...TAB_KEYS].sort());
  });

  it('maps every key to a lazy component, never an eagerly-imported one', () => {
    for (const key of TAB_KEYS) {
      const Container = TABS[key] as unknown as { $$typeof?: symbol } | undefined;

      expect(Container, `TABS['${key}'] is missing`).toBeDefined();
      expect(Container?.$$typeof, `TABS['${key}'] is not a React.lazy() component`).toBe(Symbol.for('react.lazy'));
    }
  });
});

describe('TAB_LOADERS', () => {
  it('has the same keys, each a function', () => {
    expect(Object.keys(TAB_LOADERS).sort()).toEqual([...TAB_KEYS].sort());

    for (const key of TAB_KEYS) {
      expect(typeof TAB_LOADERS[key], `TAB_LOADERS['${key}'] is not a function`).toBe('function');
    }
  });

  it('hands `lazy()` the very same function, so the chunk is only ever asked for once', () => {
    for (const key of TAB_KEYS) {
      const parked = (TABS[key] as unknown as { _payload?: { _result?: unknown } })._payload?._result;

      expect(parked, `TABS['${key}'] has no lazy factory parked to compare`).toBeTypeOf('function');
      expect(parked, `TABS['${key}'] and TAB_LOADERS['${key}'] are different functions`).toBe(TAB_LOADERS[key]);
    }
  });
});
