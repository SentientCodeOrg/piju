/**
 * Script entry for tasks/layouts/admin.blade.php (block 2 of 6).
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

// ⚠️ ON EVERY PAGE IN THE PRODUCT, and the reason outlived the file that used
// to stand above this line. `../web/searchModal` was block 2's first import
// until round 4b-i deleted it — the quick-search overlay is React now
// (`web/chrome/SearchOverlayHost.tsx`, mounted by `Shell.tsx`) — and its rows
// are still menu targets, so a page that draws no task of its own still needs
// the panel behind their ⋯. Five views load this file themselves, in the order
// their own comments state; it guards on `window.TasksMenu` and returns on a
// second run, which is not padding — every listener in it is bound to
// `document`, so two runs would open two panels per right-click and post every
// write twice.
import '../web/menu/row';
