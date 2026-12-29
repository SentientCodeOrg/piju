// One file, as inertia-ssr is: the deploy hook's `npm ci` cannot pull modules from under it.
// `node collab/build.mjs` → collab/dist/collab.js and its .sha256 (what the hook compares).
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

/** @param {{write?: boolean}} [o] */
export async function bundle({ write = true } = {}) {
  return build({
    entryPoints: [here + 'src/main.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: here + 'dist/collab.js',
    // some CJS deps (ws, kleur) call require() on node builtins
    banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
    legalComments: 'none',
    metafile: true,
    write,
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { outputFiles } = await bundle({ write: false });
  const js = outputFiles.find((f) => f.path.endsWith('.js')).contents;
  const hash = createHash('sha256').update(js).digest('hex');

  mkdirSync(here + 'dist', { recursive: true });
  writeFileSync(here + 'dist/collab.js', js);
  writeFileSync(here + 'dist/collab.js.sha256', hash + '\n');
  console.log('collab/dist/collab.js', js.length, hash.slice(0, 12));
}
