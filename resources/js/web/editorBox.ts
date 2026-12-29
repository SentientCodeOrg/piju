/**
 * The dispatcher every editor host calls (collaborative-editing plan §4.2):
 * `mountEditorBox` mounts a box on whichever engine this document runs, and
 * `loadEditorModule` answers that engine's module (`renderPastesWith`, `EMOJI`).
 *
 * ⚠️ THE ENGINE IS READ ONCE PER DOCUMENT. Web: `<meta name="piju-editor"
 * content="{engine} {collab}">`, which the layout writes for this reader
 * (`App\Services\EditorEngine`); `collab` is `on` whenever a ticket may be
 * granted, so a prose box asks for one, and `off` when none can be. Desktop: the `editor` field of `/v1/live`,
 * which P3 caches in `localStorage` under {@link CACHE_KEY}. Neither: `rich`.
 *
 * ⚠️ NOT IN `rich/host.ts`. The phone page imports that file; a dynamic
 * `import('../proseEditor/mount')` there would put ProseMirror into the phone's
 * single-file page (`apps/mobile/src/ui/__tests__/editor-bundle.test.ts`).
 *
 * ⚠️ SINGLE-QUOTED `import('…')` SPECIFIERS: `EveryViteEntryExistsTest` follows
 * them, and each engine stays its own lazy chunk.
 */
import { drawChrome } from './rich/chrome';
import { CACHE_KEY, editorSwitches, type Collab, type Engine } from './editorSwitches';
import type { ProseBoxIsland, ProseBoxPorts } from './proseEditor/types';

// ⚠️ THE SWITCHES LIVE IN `editorSwitches.ts`, WHICH IMPORTS NOTHING: the phone's prose page reads them without
// pulling this file, whose `import('./rich/editor')` an IIFE build would inline.
export { CACHE_KEY, editorSwitches };
export type { Collab, Engine };

/** What either engine's module exposes to hosts that are not mounting a box. */
export interface EditorModule {
  renderPastesWith(fn: ((markdown: string) => string | Promise<string>) | null): void;
  EMOJI: readonly string[];
}

type Mount = (host: HTMLElement, island: ProseBoxIsland, ports?: ProseBoxPorts) => () => void;

let pending: Promise<{ mount: Mount; module: EditorModule }> | null = null;

/**
 * Load this document's engine once, sharing the promise.
 *
 * ⚠️ A FAILED LOAD IS FORGOTTEN, NOT MEMOISED (§3.1 C9), as `loadRichEditor()`
 * and `rich/host.ts` do: a deploy renames the hashed chunk, a tab left open
 * 404s on the old one, and the next box must try again rather than inherit a
 * settled rejection. Only if the failed attempt is still ours.
 */
function load(): Promise<{ mount: Mount; module: EditorModule }> {
  if (pending !== null) {
    return pending;
  }

  const attempt: Promise<{ mount: Mount; module: EditorModule }> = (editorSwitches().engine === 'prose'
    ? import('./proseEditor/mount').then((mod) => ({ mount: mod.mountProseBox as Mount, module: mod as EditorModule }))
    : Promise.all([import('./rich/host'), import('./rich/editor')])
      .then(([host, editor]) => ({ mount: host.mountRichBox as Mount, module: editor as EditorModule })))
    .catch((error: unknown) => {
      if (pending === attempt) {
        pending = null;
      }

      if (typeof console !== 'undefined') {
        console.warn('The editor did not load; the next box will try again.', error);
      }

      throw error;
    });

  pending = attempt;

  return attempt;
}

/** The engine's module: `renderPastesWith` and `EMOJI` under either engine. */
export function loadEditorModule(): Promise<EditorModule> {
  return load().then((loaded) => loaded.module);
}

/**
 * Mount one box on this document's engine. Same contract as `mountRichBox`:
 * synchronous cleanup, safe to call before the chunk has arrived.
 *
 * ⚠️ THE CHROME IS DRAWN HERE, NOW, NOT WHEN THE CHUNK ARRIVES. `mountRichBox`
 * drew it synchronously and hosts rely on it (`Notes.tsx` binds `input` on the
 * box in the very next effect); the engine's mount adopts it (`drawChrome`).
 */
export function mountEditorBox(host: HTMLElement, island: ProseBoxIsland, ports: ProseBoxPorts = {}): () => void {
  let gone = false;
  let unmount: (() => void) | null = null;

  drawChrome(host, island.chrome, island.labels);

  const drawn = host.querySelector('[data-rich]');

  // The old engine's module-load sweep may bind this box before its own mount runs; `drawChrome` must still adopt it.
  drawn?.setAttribute('data-rich-adopt', '');

  // ⚠️ BOUND NOW, NOT WHEN THE CHUNK ARRIVES (P8 review S6): the host wires its own unload save right after
  // this call, and the box must tell it to keep unsynced room edits first. The engine's mount hears it on the box.
  const unload = (): void => void drawn?.dispatchEvent(new Event('prose:unload'));

  window.addEventListener('beforeunload', unload);

  void load().then((loaded) => {
    if (!gone) {
      unmount = loaded.mount(host, island, ports);
    }

    drawn?.removeAttribute('data-rich-adopt');
  }, () => {});

  return (): void => {
    gone = true;
    window.removeEventListener('beforeunload', unload);

    if (unmount === null) {
      // The chunk never arrived: nothing bound this chrome, so just take it back.
      host.innerHTML = '';
    } else {
      unmount();
    }
  };
}
