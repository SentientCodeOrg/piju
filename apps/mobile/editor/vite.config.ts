/**
 * The phone editor pages' build — one classic script and one stylesheet each,
 * every asset inlined, for `pack.mjs` to fold into `src/ui/editor/generated.ts`
 * (the old editor, `page.ts`) or `generated-prose.ts` (`--mode prose`:
 * `prose.ts`, plan M2 of `dev-docs/2026-10-06-phone-live-editing-plan.md`).
 * `npm run mobile:editor` runs both. Output goes under `node_modules/.cache`,
 * which nothing commits.
 */
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('../../../', import.meta.url));

export default defineConfig(({ mode }) => {
  const prose = mode === 'prose';

  return {
    root: fileURLToPath(new URL('.', import.meta.url)),
    publicDir: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      outDir: `${root}node_modules/.cache/mobile-editor${prose ? '-prose' : ''}`,
      emptyOutDir: true,
      // ⚠️ EVERYTHING INLINE: the page CSP is `font-src data:`/`img-src data:`, and it loads nothing.
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      cssCodeSplit: false,
      // Ported markdown-it/league code keeps its `/*! */` licence notice (Vite strips it when minifying).
      rolldownOptions: { output: { comments: { legal: true, annotation: false, jsdoc: false } } },
      lib: {
        entry: fileURLToPath(new URL(prose ? './prose.ts' : './page.ts', import.meta.url)),
        formats: ['iife'],
        name: 'PijuEditor',
        fileName: () => 'page.js',
        cssFileName: 'page',
      },
    },
    plugins: [{
      // What the bundle was built from, for `EDITOR_INPUTS` and the staleness test.
      name: 'piju-editor-inputs',
      generateBundle() {
        const inputs = [...this.getModuleIds()]
          .filter((id) => !id.startsWith('\0') && !id.includes('/node_modules/'))
          .map((id) => relative(root, id.split('?')[0]))
          .filter((path) => !path.startsWith('..'));

        this.emitFile({ type: 'asset', fileName: 'inputs.json', source: JSON.stringify([...new Set(inputs)].sort()) });

        // ⚠️ THE PACKAGES THE BUNDLE HOLDS, `dir@version`: the prose page bundles yjs, y-prosemirror,
        // ProseMirror and Hocuspocus, so a root `npm update` moves Node and the web and leaves this page stale.
        const packages = new Set<string>();

        for (const id of this.getModuleIds()) {
          const path = id.split('?')[0];
          const at = path.lastIndexOf('/node_modules/');

          if (path.startsWith('\0') || at === -1) continue;
          const [first, second] = path.slice(at + '/node_modules/'.length).split('/');
          const dir = path.slice(0, at + '/node_modules/'.length) + (first.startsWith('@') ? `${first}/${second}` : first);

          packages.add(`${relative(root, dir)}@${JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')).version}`);
        }

        this.emitFile({ type: 'asset', fileName: 'packages.json', source: JSON.stringify([...packages].sort()) });
      },
    }],
  };
});
