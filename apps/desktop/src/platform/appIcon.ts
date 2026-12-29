/**
 * The Dock icon's variant (A1b, item 6): per device, local, no API field — the
 * phone's own rule (`apps/mobile/src/ui/appIcons.ts`). macOS forgets a runtime
 * icon at quit, so main puts the stored one back at every launch. The tray
 * stays the template glyph whichever is chosen.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';

export const APP_ICONS = ['default', 'mono'] as const;
export type AppIconVariant = (typeof APP_ICONS)[number];

const KEY = 'desktop.appIcon';

/** Only a Mac has a Dock icon to swap (`app_icon_set` answers `unsupported` elsewhere). */
export function appIconSupported(): boolean {
  return isTauri() && /mac/i.test(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent);
}

export function storedAppIcon(): AppIconVariant {
  try { return localStorage.getItem(KEY) === 'mono' ? 'mono' : 'default'; } catch { return 'default'; }
}

export async function setAppIcon(variant: AppIconVariant): Promise<void> {
  try { localStorage.setItem(KEY, variant); } catch { /* this launch only */ }
  await invoke('app_icon_set', { variant });
}

/** At launch: the bundle's own icon is already the default, so only another variant is sent. */
export function restoreAppIcon(): void {
  if (appIconSupported() && storedAppIcon() !== 'default') void invoke('app_icon_set', { variant: storedAppIcon() }).catch(() => undefined);
}
