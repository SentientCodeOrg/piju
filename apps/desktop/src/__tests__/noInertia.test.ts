// @vitest-environment node
/**
 * The desktop has no Inertia: the web modules it mounts (`resources/js/web/…`,
 * `@piju/ui`, `resources/js/ui/…`) must not pull `@inertiajs/*` into the
 * bundle — or it carries the web's router for nothing, and a `<Link>` in it
 * would try to visit a server that is not there.
 *
 * ⚠️ A REAL BUILD, NOT AN IMPORT WALK. A regex walk missed aliases,
 * side-effect imports, re-exports and template dynamic imports; the bundler's
 * own module list misses none of them. It builds in memory in about a second.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Rolldown } from 'vite';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('the desktop bundle', () => {
  it('bundles no @inertiajs module', async () => {
    const ids: string[] = [];

    await build({
      root,
      configFile: resolve(root, 'vite.config.ts'),
      logLevel: 'silent',
      build: { write: false },
      plugins: [{
        name: 'piju-module-ids',
        generateBundle(_options: unknown, bundle: Rolldown.OutputBundle) {
          for (const out of Object.values(bundle)) if (out.type === 'chunk') ids.push(...out.moduleIds);
        },
      }],
    });

    // The whole app, not an empty build that proves nothing.
    expect(ids.some(id => id.includes('resources/js/web/'))).toBe(true);
    expect(ids.filter(id => id.includes('@inertiajs'))).toEqual([]);
  }, 60_000);
});
