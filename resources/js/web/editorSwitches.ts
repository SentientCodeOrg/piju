/**
 * This document's editor switches (collaborative-editing plan §4.2), apart from `editorBox.ts` so a page that
 * only reads them does not pull the dispatcher's lazy `import()` of the old engine.
 */

export type Engine = 'rich' | 'prose';
export type Collab = 'off' | 'on';

/** Where the desktop keeps the last `/v1/live` answer, as `"{engine} {collab}"`. */
export const CACHE_KEY = 'piju.editor';

/** This document's switches: the meta, else the desktop's cache, else `rich off`. */
export function editorSwitches(): { engine: Engine; collab: Collab } {
  let said = document.querySelector('meta[name="piju-editor"]')?.getAttribute('content') ?? null;

  if (said === null) {
    try {
      said = window.localStorage.getItem(CACHE_KEY);
    } catch {
      said = null;
    }
  }

  const [engine, collab] = (said ?? '').trim().split(/\s+/);

  return { engine: engine === 'prose' ? 'prose' : 'rich', collab: collab === 'on' ? 'on' : 'off' };
}
