import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { DesktopTheme } from './DesktopTheme';
import { DesktopRoot } from './DesktopRoot';
import { desktopCredentialVault } from './platform/credentials';
import { desktopDriver } from './platform/sqlite';
import { cachedLocale, cachedRegion, createDesktopRuntime } from './session/runtime';
import { applyLocale } from './locale';
import { publishRegion } from './region';
import { DESKTOP_BASE_URL, desktopSession } from './session/session';
import { follow } from './rich/links';
import { listenForFormatMenu } from './rich/formatMenu';
import { listenForQuit } from './platform/quit';
import { listenForQuickAdd } from './chrome/quickRelay';
import { listenForClose, openPalette } from './chrome/shortcuts';
import { installDesktopContextMenu } from './chrome/contextMenu';
import { installDropGuard } from './chrome/dropGuard';
import { installTooltips } from '../../../resources/js/web/tooltip';
import { setAiConsentAsker } from '@piju/core/wire/aiConsent';
import { askAiConsent } from '../../../resources/js/web/aiConsent';
import { restoreAppIcon } from './platform/appIcon';
import './styles.css';

// The rich editor's "Open link" calls `window.open`; nothing may navigate or
// spawn a window from here, so it goes where a clicked prose link goes.
window.open = (url?: string | URL) => { follow(String(url ?? '')); return null; };
installDesktopContextMenu();
installTooltips();
// The first AI send asks for the reader's yes (App Store 5.1.2(i)) in the dialog the web draws.
setAiConsentAsker(askAiConsent);
// ⌘K is Link in a rich editor and the palette everywhere else — main only.
listenForFormatMenu(openPalette);
// A file dropped anywhere this app draws no drop zone for must not navigate
// the whole window to it — see `dropGuard.ts`'s own docblock.
installDropGuard();
// The Dock icon chosen on this device (Settings › Appearance); macOS forgets it at quit.
restoreAppIcon();
// ⌘Q, the app menu's and the tray's Quit: flush, then exit — `platform/quit.ts`.
// Closing main only hides it (Rust's `on_run_event`, D7).
void listenForQuit();
void listenForQuickAdd();
// ⌘W — the work screen claims it while mounted; otherwise main just closes (hides).
void listenForClose().catch(() => undefined);

const root = document.getElementById('root');

if (root === null) {
  throw new Error('The desktop root is missing.');
}

const runtime = createDesktopRuntime({
  handoff: desktopSession(), vault: desktopCredentialVault,
  // Bound: WebKit refuses `deps.fetch(…)` called as a method ("Can only call Window.fetch on instances of Window").
  baseUrl: DESKTOP_BASE_URL, fetch: fetch.bind(window), driver: desktopDriver,
  removeDatabase: profileId => invoke('sqlite_remove', { profileId }),
  isOnline: () => navigator.onLine,
  onOnline: listener => { window.addEventListener('online', listener); return () => window.removeEventListener('online', listener); },
});
window.addEventListener('beforeunload', () => { void runtime.dispose(); });

// The account's week start and clock, and its strings, before first paint; the defaults offline with nothing cached.
const region = cachedRegion(desktopCredentialVault).catch(() => null).then(held => { if (held) publishRegion(held); });
void Promise.all([region, cachedLocale(desktopCredentialVault).catch(() => null).then(applyLocale).catch(() => undefined)]).then(() => {
  createRoot(root).render(
    <StrictMode>
      <DesktopTheme><DesktopRoot runtime={runtime} /></DesktopTheme>
    </StrictMode>
  );
});
