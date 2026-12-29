/**
 * Script entry for tasks/layouts/admin.blade.php (block 3 of 6).
 *
 * ⚠️ ORDER IS THE CONTRACT. These files were <script src> tags in the view,
 * executed top to bottom, and they talk to each other through `window.Tasks*`
 * seams written at load. Rollup runs side-effect imports in statement order,
 * so this list IS that order -- reordering it is a behaviour change, not a
 * tidy-up. The notes that were beside the tags came with them.
 *
 * ⚠️ ONE BLOCK OF THE VIEW, NOT THE WHOLE VIEW. The generator never crossed a
 * Blade directive, so whatever @if guarded these tags still guards this entry.
 */

import '../web/float';
import '../web/liveSave';
// ⚠️ TYPESCRIPT SINCE THE POST-IT PORT, AND ITS PLACE IN THIS LIST IS STILL
// THE CONTRACT. It imports `web/float` and `web/liveSave` by name now rather
// than reading their globals, so the two lines above are no longer what hands
// it anything — but `web/noteMenu` below still reads `window.TasksNotePostIt`,
// which this file publishes as it evaluates. Rollup runs side-effect imports
// in statement order exactly as the view ran the script tags.
// ⚠️ AND IT STILL LEAVES THE EDITOR OUT OF THIS ENTRY. `web/rich/editor` is a
// dynamic `import()` inside it, taken on the first post-it that actually draws
// one — a static import here would put ~169KB back on every page in the
// product, including the ones with no box to edit.
// ⚠️ `/index` SPELLED OUT, NOT AS STYLE — `web/settings/Dialog.tsx`'s own
// note. Bundlers resolve an extensionless directory import either way, but
// only ONE test-time walker ever had a problem with that: `realpath()`
// resolves the bare specifier to the DIRECTORY, and
// `tests/Support/ResolvingVite.php` used to try to read that directory as a
// file. `found()` in `tests/js/helpers/vite-entries.mjs` — the OTHER
// walker — already fell through to the extension and the directory's index,
// so it was never at risk. `ResolvingVite.php` now resolves a specifier the
// same way `found()` does, so spelling `/index` out is no longer load-bearing
// for either walker; it stays because it is still what the file does. (It IS
// load-bearing for this walker's OUTPUT, though: every import in this file was
// extensionless, so before that fix `ResolvingVite.php` named this entry ZERO
// modules — silently, since nothing asserts on it — where it now names five.)
import '../web/notePostIt/index';
// ⚠️ AND THE NOTE'S OWN MENU, ON EVERY PAGE, for exactly the reason
// web/menu/row.ts above is: the search modal is in this layout and its NOTE rows
// are menu targets now, so a page that draws no note of its own still needs
// the panel behind their ⋯. TYPESCRIPT SINCE THE `openNoteMenu` PORT, and one
// evaluation per document is now what `window.TasksNoteMenu`'s own guard used
// to be — every listener in it is bound to `document`.
// ⚠️ AFTER web/notePostIt, whose `beingEdited()` and `tooNarrow()` it asks
// before offering "Open as post-it". Both are read when a menu is BUILT
// rather than at load, so the order is for the reader rather than the
// machine. ⚠️ AND AFTER `web/liveSave`, whose `readAnswer` it borrows.
import '../web/noteMenu';
