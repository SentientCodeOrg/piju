/**
 * The props every crossed `/…` work-surface's container receives from
 * `App\Http\Controllers\Concerns\RendersAppScreen::appScreen()`, beyond
 * whatever data that screen adds of its own — the twin of
 * `resources/js/web/system/types.ts`'s own `SystemScreenProps` for
 * `RendersSystemScreen::systemScreen()`.
 *
 * ⚠️ `appShell` IS HERE, AND `SystemScreenProps` HAS NO SUCH FIELD — a
 * `/system` screen sends none at all. `resources/views/inertia.blade.php` and
 * `chrome/Shell.tsx` read it straight off the page's own props to draw the
 * work-surface's chrome (no footer, one viewport) rather than `/system`'s
 * fixed section chrome. No container reads it for itself — it rides through
 * the props object untouched, the way `bodyClass` does on both twins.
 *
 * ⚠️ AND IT IS `boolean`, NOT THE LITERAL `true` IT WAS TYPED AS. That literal
 * said "every screen on the app chrome is a work surface", which stopped being
 * so when `App/Join` crossed: `app/join.blade.php` passed no `moduleApp`, so it
 * drew the padded page frame and the footer, and `appScreen()` takes the flag
 * as an argument now. A literal type that contradicts the wire is worse than a
 * wide one — it reads as a guarantee while the server sends `false`.
 */

import type { Flash } from '../system/useFlash';

export interface AppScreenProps {
  title: string;
  url: string;
  flash: Flash | null;
  appShell: boolean;
  bodyClass: string;
}
