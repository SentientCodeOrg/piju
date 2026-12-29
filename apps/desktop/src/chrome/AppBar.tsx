import type { ReactNode } from 'react';
import type { DesktopChrome } from './types';

export function AppBar({ chrome, trailing, railToggle = null }: {
  chrome: DesktopChrome; trailing?: ReactNode;
  /** The rail's collapse toggle, first in the lead — the web's `railToggle` (`web/chrome/AppBar.tsx`). Null under a section's own column. */
  railToggle?: { collapsed: boolean; onToggle(): void } | null;
}) {
  return (
    <header className="app-bar">
      {/* The web's two anchors (`resources/js/web/chrome/AppBar.tsx`): a screen
          portals its masthead chips and actions in through the web's own
          `AppBarPage`. The title stays the bar's — a screen passes `heading={null}`. */}
      <div className="app-bar-lead">
        {railToggle !== null && (
          <button
            type="button"
            className="app-bar-icon app-bar-rail-toggle"
            aria-expanded={!railToggle.collapsed}
            aria-label={railToggle.collapsed ? chrome.expandLabel : chrome.collapseLabel}
            data-tip={railToggle.collapsed ? chrome.expandLabel : chrome.collapseLabel}
            data-tip-pos="bottom"
            data-rail-toggle=""
            onClick={railToggle.onToggle}
          >
            <i className="piju-icon-sidebar" aria-hidden="true" />
          </button>
        )}
        <span id="app-bar-page" data-app-bar-page>
          <span className="app-bar-title">{chrome.title}</span>
        </span>
      </div>
      <div className="app-bar-actions" id="app-bar-page-actions" data-app-bar-page-actions />
      <div className="app-bar-global">
        {trailing}
      </div>
    </header>
  );
}
