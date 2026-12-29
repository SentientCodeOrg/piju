/**
 * Script entry for components/auth-modal.blade.php.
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

import '../transport-browser.js';
import authModal from '../auth-modal.js';

authModal.install(window);
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => authModal.listen(window));
} else {
    authModal.listen(window);
}
