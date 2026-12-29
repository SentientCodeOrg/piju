/**
 * Home-screen quick actions (long-press the app icon): Add task, My tasks,
 * Search, Focus — in that order (product spec). Titles reuse the account's
 * language from the words already generated for the tab bar, quick add and
 * Focus, rather than a fresh, English-only copy.
 *
 * ⚠️ THE ROUTING IS ITS OWN PURE FUNCTION, `runQuickAction`, so a broken
 * id-to-destination mapping fails a test with no native module, no
 * navigator and no store — see `__tests__/quickActions.test.ts`.
 */

import { Platform } from 'react-native';
import * as QuickActions from 'expo-quick-actions';
import { tabBarLabels } from '@piju/ui/tab-bar-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { focusLabels } from '@piju/ui/focus-labels';
import { searchChrome } from '@piju/ui/generated/search';
import { requestSearchFocus } from './searchFocus';
import type { Dest } from './nav';

export const QUICK_ACTION_IDS = ['add', 'mine', 'search', 'focus'] as const;
export type QuickActionId = (typeof QUICK_ACTION_IDS)[number];

function isQuickActionId(id: string): id is QuickActionId {
  return (QUICK_ACTION_IDS as readonly string[]).includes(id);
}

/** SF Symbols (iOS only — Apple's copyright keeps them off Android). */
const IOS_SYMBOL: Record<QuickActionId, string> = {
  add: 'symbol:plus',
  mine: 'symbol:checklist',
  search: 'symbol:magnifyingglass',
  focus: 'symbol:target',
};

/** Drawable names the `expo-quick-actions` config plugin's `androidIcons`
 *  (app.json) generates from the same bitmaps the tab bar already ships, plus
 *  a plus glyph in their style for `add` (with none, Android draws an empty
 *  grey circle). */
const ANDROID_ICON: Record<QuickActionId, string> = {
  add: 'quick_add',
  mine: 'quick_mine',
  search: 'quick_search',
  focus: 'quick_focus',
};

function iconFor(id: QuickActionId): string | undefined {
  return Platform.OS === 'ios' ? IOS_SYMBOL[id] : ANDROID_ICON[id];
}

/** The four items, in order, titled in the account's own language. */
export function quickActionItems(locale: string): QuickActions.Action[] {
  return [
    { id: 'add', title: mineLabels(locale).addTask, icon: iconFor('add') },
    { id: 'mine', title: tabBarLabels(locale).myTasks, icon: iconFor('mine') },
    { id: 'search', title: searchChrome[locale]?.labels.search ?? searchChrome.en.labels.search, icon: iconFor('search') },
    { id: 'focus', title: focusLabels(locale).focus, icon: iconFor('focus') },
  ];
}

export interface QuickActionRoutes {
  openCapture: () => void;
  go: (dest: Dest) => void;
}

/** id → the one call it makes. The whole mapping this feature is for. */
export function runQuickAction(id: string, routes: QuickActionRoutes): void {
  if (!isQuickActionId(id)) return;

  if (id === 'add') routes.openCapture();
  else routes.go(id);

  if (id === 'search') requestSearchFocus();
}

let consumedInitial = false;

/**
 * Sets the items and wires both halves of a tap: a warm one (`addListener`)
 * and the one that launched the app cold (`initial`, read once — like
 * `onNotificationTap`'s cold-start half, the native side keeps answering the
 * same value for the process lifetime).
 *
 * `when` is Shell's own gate (D6): a target that arrives before the
 * navigator is ready is held and run once it is. Called only while paired
 * (Shell's effect skips this otherwise) — a tap while signed out is ignored.
 */
export function setupQuickActions(opts: {
  locale: string;
  when: (go: () => void) => void;
} & QuickActionRoutes): () => void {
  void QuickActions.setItems(quickActionItems(opts.locale));

  if (!consumedInitial && QuickActions.initial) {
    consumedInitial = true;

    const { id } = QuickActions.initial;

    opts.when(() => runQuickAction(id, opts));
  }

  const sub = QuickActions.addListener((action) => opts.when(() => runQuickAction(action.id, opts)));

  return () => sub.remove();
}
