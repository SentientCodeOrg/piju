interface BackFreshOptions {
  host?: Window;
  document?: Document;
  reload?: () => void;
}

export function isSnapshot(event: PageTransitionEvent | undefined): boolean {
  return event?.persisted === true;
}

export function unlockScroll(root: HTMLElement | null | undefined): void {
  if (root === null || root === undefined) return;
  root.classList.remove('uk-offcanvas-page');
  root.style.removeProperty('overflow-y');
  root.style.removeProperty('touch-action');
}

/** Refresh a page restored from bfcache after clearing the old drawer lock. */
export function installBackFresh(options: BackFreshOptions = {}): () => void {
  const host = options.host ?? window;
  const page = options.document ?? document;
  const reload = options.reload ?? (() => host.location.reload());
  const onPageShow = (event: Event): void => {
    if (!isSnapshot(event as PageTransitionEvent)) return;

    try {
      const panel = page.getElementById('tasks-drawer');
      const uikit = (host as Window & { UIkit?: { offcanvas?(node: Element): { hide(): void } } }).UIkit;
      if (panel !== null && uikit?.offcanvas !== undefined) uikit.offcanvas(panel).hide();
    } catch {
      // Manual unlock below is the fallback for a restored, incomplete UIkit state.
    }

    unlockScroll(page.documentElement);
    reload();
  };

  host.addEventListener('pageshow', onPageShow);
  return () => host.removeEventListener('pageshow', onPageShow);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') installBackFresh();
