// The differential harness's fixture page, built by real Vite (plan §7 P0):
// `npx vite build --config tools/editor-diff/vite.config.mjs`, which `run.mjs`
// does for you. Output: public/_preview/editor-diff (gitignored), with a
// manifest, which is also where P0 measures the PM chunk.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: here,
  base: './',
  logLevel: 'warn',
  resolve: { dedupe: ['react', 'react-dom'] },
  build: {
    outDir: fileURLToPath(new URL('../../public/_preview/editor-diff', import.meta.url)),
    emptyOutDir: true,
    manifest: true,
    rollupOptions: { input: fileURLToPath(new URL('./fixture.html', import.meta.url)) },
  },
});
