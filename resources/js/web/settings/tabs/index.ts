/**
 * Every settings tab's Tier B container, by tab key — each one lazy-loaded.
 *
 * ⚠️ THE KEYS ARE `TasksNavigation::groups()['account']`'s OWN, CHARACTER FOR
 * CHARACTER — `App\Services\SettingsDialog::tabs()` serialises that table into
 * the blob both hosts read, so a key spelled differently here is a tab that
 * fetches nothing and draws `Dialog.tsx`'s "not available yet" Notice instead.
 * The nine are `account-profile`, `account-security`, `account-appearance`,
 * `account-notifications`, `account-new-tasks`, `account-goals`,
 * `account-focus`, `account-habits`, `account-calendar-feeds`, `account-email`. There is no
 * `account-devices` — devices are a block of the Security tab, not a tab.
 *
 * ⚠️ LAZY, BECAUSE THIS FILE IS REACHED FROM THE BLADE ISLAND, NOT ONLY FROM
 * INERTIA. `resources/js/pages/settings-dialog.tsx` is the entry every Blade
 * page loads (`dev-docs/2026-09-05-react-settings-dialog.md` §3.1), and a
 * static import here put all nine tabs' code — every form, every leaf, every
 * view — into that one bundle whether or not the reader ever opens the
 * dialog, let alone a given tab. `React.lazy(() => import('./Profile'))`
 * splits each container into its own chunk, fetched only once `Dialog.tsx`
 * actually mounts it (`current !== null && TABS[current]`). The Inertia side
 * pays nothing extra for this: `pages/inertia.tsx`'s screens glob is
 * `eager: true`, and every `resources/js/web/screens/Account/<Tab>.tsx`
 * imports its container statically already, so all nine still land in the
 * one Inertia bundle exactly as before — this file's own `import()` calls are
 * a second, redundant path to the same chunk there, never a second copy of
 * it (Rollup dedupes by module, not by import site). The nine `import()`
 * calls themselves are written once, in `LOAD` below, and read by both
 * `TABS` and `TAB_LOADERS` — that table's own docblock says why.
 *
 * ⚠️ A CONTAINER'S DEFAULT EXPORT IS WHAT GETS LAZY-LOADED, NOTHING ELSE.
 * `React.lazy()`'s factory must resolve to `{ default: ComponentType<P> }`;
 * every one of the nine already `export default function <Name>(...)`
 * (`Profile.tsx`, `Security.tsx`, and so on) for the screens above to import
 * the same way, so nothing about the containers themselves changes here — a
 * tab whose container stopped default-exporting would fail silently at
 * runtime (an empty pane, no thrown error) rather than at compile time,
 * because `import('./X')`'s resolved type is trusted, not checked against the
 * module's real shape.
 *
 * ⚠️ `props: unknown`, NOT THE UNION OF NINE TABS' OWN SHAPES. Each container
 * narrows it for itself, the same way `resources/js/web/screens/Account/
 * <Tab>.tsx` does for the full-page route — a shared `Record` cannot be typed
 * any tighter without this file importing all nine prop types just to name a
 * map that is keyed by string anyway.
 *
 * ⚠️ `highlight` IS A PROP HERE **AND** READABLE FROM `../open` — BOTH ARE
 * LIVE, ON PURPOSE. `Dialog.tsx` passes `highlight` to whichever container it
 * mounts; five of the nine (`Profile`, `Security`, `Appearance`,
 * `Notifications`, `Email`) reach for `useSettingsOpen().anchor` themselves,
 * because they were written before this prop existed and reading the store is
 * not wrong — it is the same value. The other four (`CalendarFeeds`, `Goals`,
 * `Focus`, `NewTasks`) take the prop. An Inertia screen mounts the same
 * container with no `highlight` at all and the store is closed there, so both
 * routes answer `undefined` on a full page. Do not "unify" this by deleting
 * the prop: `CalendarFeeds` is mounted by its screen too, and a screen has no
 * open store to read.
 */

import { lazy, type ComponentType } from 'react';

import type { SettingsAnswer } from '../answers';
import type { SettingsSender } from '../useSettingsForm';

export interface SettingsTabContainerProps {
  props: unknown;
  onAnswer: (answer: SettingsAnswer) => void;
  /** The block inside the tab to tone — `open.ts`'s `anchor`, plan §8. */
  highlight?: string;
  /**
   * Absent: the page's own `fetch` (`useSettingsForm.ts`'s default). The
   * desktop's bearer transport (`apps/desktop/src/screens/Settings.tsx`'s
   * `bearerSender`, A1) passes one so this container's own `useSettingsForm`
   * calls write through `/api/v1` instead — dev-docs/2026-09-24-desktop-
   * settings-and-language.md A2. Only the three containers that thread it
   * through today (`Notifications`, `NewTasks`, `Habits`) read it; the
   * others are unaffected and default to `undefined`.
   */
  send?: SettingsSender;
}

/**
 * `ComponentType<SettingsTabContainerProps>` on purpose, not
 * `LazyExoticComponent<...>` — the registry's own consumers (`Dialog.tsx`)
 * only ever render `TABS[current]` as JSX, and `LazyExoticComponent` is
 * structurally a `ComponentType`, so the wider type is what both a lazy and
 * (hypothetically) an eager entry can satisfy.
 */
export type SettingsTabRegistry = Record<string, ComponentType<SettingsTabContainerProps>>;

/**
 * Each tab's own `import()`, written ONCE and read twice — `lazy()` below
 * takes these very functions, and `TAB_LOADERS` exports them.
 *
 * ⚠️ ONE FUNCTION PER TAB, SO THE CHUNK IS EVER ONLY ASKED FOR ONCE.
 * `Dialog.tsx` starts the matching loader at the moment it starts the tab's
 * JSON fetch, because `SettingsDialog` only renders `children` at all when
 * `state === 'ready'`: before that the lazy container is never asked to
 * render, so its `import()` had not even begun until the fetch came back, and
 * the first open of each tab cost two SERIAL round trips instead of two
 * parallel ones. A module's `import()` resolves to the same promise however
 * many call sites ask for it, so the preload is a head start rather than a
 * second request, and `lazy()` finds the chunk already resolved — or already
 * failing — when it gets there.
 */
const LOAD = {
  'account-profile': () => import('./Profile'),
  'account-security': () => import('./Security'),
  'account-appearance': () => import('./Appearance'),
  'account-notifications': () => import('./Notifications'),
  'account-new-tasks': () => import('./NewTasks'),
  'account-goals': () => import('./Goals'),
  'account-focus': () => import('./Focus'),
  'account-habits': () => import('./Habits'),
  'account-calendar-feeds': () => import('./CalendarFeeds'),
  'account-email': () => import('./Email'),
};

/**
 * The same nine loaders, by tab key, for a caller that wants the chunk
 * started early — `Dialog.tsx`'s `load()` and nothing else today.
 * `Promise<unknown>` because a preloading caller never touches the module it
 * gets back: rendering `TABS[key]` is what reads the default export, and a
 * rejection here is deliberately swallowed at the call site, since `lazy()`
 * re-reports it to `Dialog.tsx`'s error boundary when the container is
 * actually rendered.
 */
export const TAB_LOADERS: Record<string, () => Promise<unknown>> = LOAD;

/** The account tabs of `TasksNavigation::groups()['account']`, in that table's own order. */
export const TABS: SettingsTabRegistry = {
  'account-profile': lazy(LOAD['account-profile']),
  'account-security': lazy(LOAD['account-security']),
  'account-appearance': lazy(LOAD['account-appearance']),
  'account-notifications': lazy(LOAD['account-notifications']),
  'account-new-tasks': lazy(LOAD['account-new-tasks']),
  'account-goals': lazy(LOAD['account-goals']),
  'account-focus': lazy(LOAD['account-focus']),
  'account-habits': lazy(LOAD['account-habits']),
  'account-calendar-feeds': lazy(LOAD['account-calendar-feeds']),
  'account-email': lazy(LOAD['account-email']),
};
