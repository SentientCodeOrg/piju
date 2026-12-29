import { afterEach, expect, it } from 'vitest';
import { load } from '../../../../../resources/js/lang/store.js';
import itMap from '../../../../../resources/js/lang/it.js';
import enMap from '../../../../../resources/js/lang/en.js';
import { workLabels } from '../workLabels';

/**
 * B1: `workLabels()` reads whatever `store.js` currently has loaded, not a
 * value captured at import time. B2 is what actually switches the desktop's
 * locale at runtime — this only proves the seam it will switch through.
 *
 * ⚠️ NEITHER MAP IS TRUSTED TO HAVE LOADED ITSELF. Importing `it.js`/`en.js`
 * for their default-exported maps also runs their own `load(locale, …)` side
 * effect (`store.js`'s own rule — see `en.js`'s own tail), so which locale is
 * "current" the moment this file starts running would otherwise depend on
 * import order, not on anything this test says. Every assertion below calls
 * `load()` itself first — English at the start, and again in `afterEach`, so
 * a later test file never inherits Italian from this one.
 */
afterEach(() => {
  load('en', enMap);
});

it("follows the loaded map, not a snapshot taken at import time", () => {
  load('en', enMap);
  expect(workLabels().boards).toBe('Spaces');

  load('it', itMap);

  expect(workLabels().boards).toBe(itMap['boards']);
  expect(workLabels().boards).not.toBe('Spaces');
});
