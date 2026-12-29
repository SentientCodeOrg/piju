/**
 * The file cabinet's grid/rows choice — the one piece of `localStorage` this
 * page reads, behind a hook so `Files.tsx` touches the browser's own storage
 * in exactly one place.
 *
 * ⚠️ THE ONE STRING THE BROWSER COMPOSES — `<SCRATCH>/files-props-contract.md`'s
 * own words. `localStorage['app.files.layout']`, values `'grid'` and `'list'`
 * and nothing else; the KEY NAME is kept exactly as `space-files.js` wrote it,
 * so a returning reader's stored choice is not forgotten by the port.
 * Normalising an unknown or absent value to `'grid'` is `@piju/core`'s own
 * `fileLayout()` (`packages/core/view/notes.ts`) — the port of
 * `space-files.js`'s `layoutOf()` — and this hook is the only caller that may
 * hand it the storage key's raw value; the storage key ITSELF stays out of
 * `@piju/core`, per that function's own docblock.
 *
 * ⚠️ EVERY READ AND WRITE IN TRY/CATCH — `FocusTimer.ts`'s own guard,
 * repeated here because it is exactly as true: a browser in private mode (or
 * one whose cookie policy blocks storage) can throw on the accessor itself,
 * not merely on a missing key.
 *
 * ⚠️ NOTHING TOUCHES `localStorage` OUTSIDE AN EFFECT, so the first paint is
 * always `'grid'` — what the markup ships — whether this runs on the server
 * or the client. The stored choice, if any, is read once on mount and applied
 * a frame later; a reader whose storage is refused simply keeps the grid the
 * markup shipped, exactly as `files.blade.php` did with no JavaScript at all.
 */

import { useEffect, useState } from 'react';

import { fileLayout } from '@piju/core/view';

const STORE_KEY = 'app.files.layout';

function readStore(): 'grid' | 'list' {
  try {
    return fileLayout(window.localStorage.getItem(STORE_KEY));
  } catch {
    return 'grid';
  }
}

function writeStore(value: 'grid' | 'list'): void {
  try {
    window.localStorage.setItem(STORE_KEY, value);
  } catch {
    // A choice that cannot be remembered still applies for the life of this
    // page — losing it on the next visit is the honest cost of a refused
    // store, not a reason to fail the press that made it.
  }
}

/**
 * `[layout, choose]` — the reader's own layout, and the setter that both
 * updates it and remembers it.
 */
export function useLayoutChoice(): [layout: 'grid' | 'list', choose: (next: 'grid' | 'list') => void] {
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    setLayout(readStore());
  }, []);

  const choose = (next: 'grid' | 'list'): void => {
    setLayout(next);
    writeStore(next);
  };

  return [layout, choose];
}
