/**
 * The React-facing half of the settings-open store: `useSettingsOpen`, plus
 * every other export handed through from `./openStore` so `Dialog.tsx`,
 * `Host.tsx`, the tab views and `chrome/` keep importing from here unchanged.
 *
 * ⚠️ THE STORE ITSELF LIVES IN `./openStore`, WITH NO REACT IMPORT, SO THE
 * ISLAND ENTRY (`resources/js/pages/settings-dialog.tsx`) AND `capture.ts`
 * CAN READ AND WRITE IT WITHOUT PULLING REACT IN BEFORE THE READER HAS
 * CLICKED ANYTHING — dev-docs/2026-09-05-react-settings-dialog.md §7. This
 * file's own top-level `import … from 'react'` runs the moment anything
 * imports it, whether or not `useSettingsOpen` is the export reached for, so
 * nothing that must stay React-free may import `open.ts` — only `openStore.ts`.
 *
 * ⚠️ RE-EXPORTED WITH `import` + `export {}`, NEVER `export … from` —
 * `EveryViteEntryExistsTest`'s module-graph walker's edge regex is anchored
 * on `^import`, so `export … from` would leave `openStore.ts` orphaned.
 */

import { useSyncExternalStore } from 'react';

import {
  closeSettings,
  forgetSettingsOpen,
  openSettings,
  readSettingsOpen,
  subscribeSettingsOpen,
  type SettingsOpen,
} from './openStore';

export { closeSettings, forgetSettingsOpen, openSettings, readSettingsOpen, subscribeSettingsOpen };
export type { SettingsOpen };

/** The host's own subscription. */
export function useSettingsOpen(): SettingsOpen {
  return useSyncExternalStore(subscribeSettingsOpen, readSettingsOpen, readSettingsOpen);
}
