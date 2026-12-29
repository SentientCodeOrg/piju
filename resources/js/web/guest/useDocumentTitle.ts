/**
 * Keeps the browser tab in step with the screen Inertia is showing, on the
 * sign-in host.
 *
 * ⚠️ THERE IS NO `<Head>` COMPONENT ANYWHERE ON THIS HOST. `inertia-auth.
 * blade.php` writes `<title>` itself from the `title` prop, and Inertia's
 * head manager can only ADD elements, never remove markup Blade already
 * wrote — a screen rendering a `<Head title>` of its own would leave two
 * `<title>` tags in the document. A guest screen that changes the tab (a
 * `<Link>` from `/login` to `/register`, the two-factor challenge naming
 * itself) calls this instead. See plan §3.4.
 *
 * ⚠️ TIER B — it writes `document.title`, which Tier A may not touch.
 */

import { useEffect } from 'react';

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
