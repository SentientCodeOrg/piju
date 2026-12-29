/**
 * The React-facing half of the task-panel store: `useTaskPanel`, plus every
 * other export handed through from `./taskPanelStore` so `TaskPanelHost.tsx`
 * and the rest of the React tree keep importing from here unchanged.
 *
 * ⚠️ THE STORE ITSELF LIVES IN `./taskPanelStore`, WITH NO REACT IMPORT, SO
 * `seams.ts` CAN READ AND WRITE IT WITHOUT PULLING REACT IN — see that file's
 * docblock. This file's own top-level `import … from 'react'` runs the
 * moment anything imports it, whether or not `useTaskPanel` is the export
 * reached for, so nothing that must stay React-free may import `panel.ts` —
 * only `taskPanelStore.ts`.
 *
 * ⚠️ RE-EXPORTED WITH `import` + `export {}`, NEVER `export … from` —
 * `EveryViteEntryExistsTest`'s module-graph walker's edge regex is anchored
 * on `^import`, so `export … from` would leave `taskPanelStore.ts` orphaned.
 */

import { useSyncExternalStore } from 'react';

import {
  closeTaskPanel,
  forgetTaskPanel,
  openTaskPanel,
  readTaskPanel,
  subscribeTaskPanel,
  type TaskPanelOpen,
} from './taskPanelStore';

export { closeTaskPanel, forgetTaskPanel, openTaskPanel, readTaskPanel, subscribeTaskPanel };
export type { TaskPanelOpen };

/** The host's own subscription. */
export function useTaskPanel(): TaskPanelOpen {
  return useSyncExternalStore(subscribeTaskPanel, readTaskPanel, readTaskPanel);
}
