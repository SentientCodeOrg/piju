/** Slim desktop chrome — callbacks, not Inertia hrefs. */

import type { ReactNode } from 'react';
import type { RailLink } from '@piju/ui/components/app/chrome/Rail';
import type { ChromeLens, ChromeUser } from '../../../../resources/js/web/chrome/types';
import type { DesktopLook } from '../look';
import type { RailLayout } from '@piju/core/view/railLayout';
import type { RailLayoutRow } from '../../../../resources/js/web/chrome/RailLayoutDialog';

export type DesktopNavKey = 'home' | 'mine' | 'notes' | 'boards' | 'plan' | 'focus' | 'habits' | 'search' | 'appearance' | 'trash';

/**
 * A destination or foot row, drawn by the shared rail now.
 *
 * ⚠️ `RailLink` ITSELF, NOT A LOOKALIKE INTERFACE. The desktop's own shape was
 * always `RailLink` minus `href` and `badge` — this host has no URLs and no
 * unseen count — and both are optional there, so `buildChrome.ts`'s object
 * literals (`key`, `label`, `icon`, `onSelect`) already satisfy it unchanged.
 */
export type DesktopNavItem = RailLink;

export interface DesktopPin {
  tenantId: number;
  spaceId: number;
  name: string;
  workspace: string;
  color: string | null;
  icon: string | null;
  emoji: string | null;
  image: string | null;
  onSelect(): void;
}

/** The web's own lens (`Chrome::lens()`'s shape), and the press a host with no server answers. */
export type DesktopLens = ChromeLens & { onChoose(id: number | null): void };

/** The web's account menu (`web/chrome/UserMenu.tsx`), and the presses this app answers itself. */
export interface DesktopAccount {
  user: ChromeUser;
  /** B3: a language chosen from the row's submenu (`AccountMenu` claims the web's form submit). Absent: the submenu does nothing. */
  onLanguage?(tag: string): void;
  onSignOut(): void;
  /** The desktop's own Appearance screen. Absent: the row opens the web's. */
  onAppearance?(): void;
  /** Settings › Profile (A1). Absent: the row opens the web's. */
  onProfile?(): void;
  onTheme?(theme: DesktopLook['theme']): void;
  /** The desktop's own Stats screen (St of the desktop Focus/Habits/Stats/
   *  Activity plan). Absent: the row opens the web's, same as every other link. */
  onOpenStats?(): void;
  /** Workspace settings (A4) — the web's identity-card row into `/workspace`. Absent: the row opens the web's. */
  onWorkspace?(): void;
}

export interface DesktopChrome {
  brandLabel: string;
  brandWide: string;
  destinations: DesktopNavItem[];
  /**
   * "Customise sidebar" — the movable rows (by the web's stored keys), the layout drawn now, what Reset returns
   * to, and what a save is (a queued command; it rejects when the write was refused). Absent while writes are
   * locked: the rail draws no entry and the dialog cannot open.
   */
  customise?: { rows: RailLayoutRow[]; layout: RailLayout; defaults: RailLayout; onSave(layout: RailLayout | null): Promise<void> };
  pins: DesktopPin[];
  /** The workspace switcher — drawn on Home, My tasks and Spaces, for a reader in several. */
  lens: DesktopLens | null;
  /** The pins in a new order (the drag, Alt+↑/↓). Absent: they cannot be arranged. */
  onReorder?(spaceIds: number[]): Promise<boolean>;
  pinnedLabel: string;
  pinnedEmpty: string;
  expandLabel: string;
  collapseLabel: string;
  lit: DesktopNavKey | null;
  litPin: { tenantId: number; spaceId: number } | null;
  /** Usually the screen's plain name; the task page's own board link (`titleFor`'s caller) is a `ReactNode` instead. */
  title: ReactNode;
  account: DesktopAccount;
  onHome(): void;
}
