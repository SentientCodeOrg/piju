// @vitest-environment node
/**
 * The bundle Node runs (plan §5.4): one file, and ONE copy each of `yjs` and
 * `prosemirror-model` — a second copy breaks Yjs type checks and PM node identity silently.
 */
import { describe, expect, it } from 'vitest';

// @ts-expect-error a plain .mjs build script, no declarations
import { bundle } from '../build.mjs';

describe('collab/dist/collab.js', () => {
  it('holds one copy of yjs and of prosemirror-model', async () => {
    const { metafile } = await bundle({ write: false });
    const copies = (pkg: string): string[] => [...new Set(Object.keys(metafile.inputs)
      .map((path) => new RegExp(`^(.*node_modules/${pkg})/`).exec(path)?.[1])
      .filter((root): root is string => root !== undefined))];

    expect(copies('yjs')).toEqual(['node_modules/yjs']);
    expect(copies('prosemirror-model')).toEqual(['node_modules/prosemirror-model']);
    expect(Object.keys(metafile.inputs)).toContain('resources/js/web/proseEditor/schema.ts');
  }, 30_000);
});
