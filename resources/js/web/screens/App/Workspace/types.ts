/**
 * The four `RendersSectionScreen::sectionScreen()` props plus the four
 * every one of the seven `/workspace/*` screens carries beyond them — plan
 * p14 §1.0a/§1.0c.
 *
 * ⚠️ NOT `AppScreenProps` (`resources/js/web/app/types.ts`). That interface
 * is `RendersAppScreen::appScreen()`'s own shape and always carries
 * `appShell: true`; `sectionScreen()` sends exactly `title`, `url`,
 * `bodyClass`, `flash` — the same four `SystemScreenProps` carries, plus
 * `bodyClass` — and no `appShell` at all. `inertia.blade.php`/`chrome/
 * Shell.tsx` read `appShell` to draw the work-surface chrome (one viewport,
 * no footer); these seven pages keep their footer, so sending it would be
 * wrong, not merely unused.
 */

import type { Flash } from '../../../system/useFlash';

export interface WorkspaceScreenBase {
  title: string;
  url: string;
  bodyClass: string;
  flash: Flash | null;
  /** The workspace this page is ABOUT — never the session's. `0` on `/workspace/new`. */
  workspaceId: number;
  /** `'?workspace=7'`, or `''` when the page is about the session's own. */
  workspaceQuery: string;
  /** Presentation only — every write re-asks `assertAdminOf()` server-side. */
  canEdit: boolean;
}

export type WorkspaceScreenProps<T> = WorkspaceScreenBase & T;
