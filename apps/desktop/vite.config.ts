import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    // Native CSP allows bundled files, not data: images.
    assetsInlineLimit: 0,
    emptyOutDir: true,
    // `postit.html` is a native post-it's window (N2) — ⌃⌥N's new note too — `quick.html` ⌃⌥T's (Q1), `task.html` a Centred task's, and `note.html` a note link's "Open".
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        postit: fileURLToPath(new URL('postit.html', import.meta.url)),
        quick: fileURLToPath(new URL('quick.html', import.meta.url)),
        task: fileURLToPath(new URL('task.html', import.meta.url)),
        note: fileURLToPath(new URL('note.html', import.meta.url)),
        tray: fileURLToPath(new URL('tray.html', import.meta.url)),
        about: fileURLToPath(new URL('about.html', import.meta.url)),
      },
      // Ported markdown-it/league code keeps its `/*! */` licence notice (Vite strips it when minifying).
      output: { comments: { legal: true, annotation: false, jsdoc: false } },
    },
  },
});
