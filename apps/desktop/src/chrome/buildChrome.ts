import type { ReactNode } from 'react';
import type { BoardSummary } from '@piju/core/view/boards';
import { arrangeRail, type RailLayout } from '@piju/core/view/railLayout';
import type { WorkRoute } from '../screens/localProjection';
import type { WorkLabels } from '../views/shared';
import { surfaceLabels } from '@piju/ui/surface-labels';
import type { DesktopAccount, DesktopChrome, DesktopLens, DesktopNavItem, DesktopNavKey, DesktopPin } from './types';
import { desktopLocale } from '../screens/workLabels';
import { loadable } from '../locale';
import { DESKTOP_BASE_URL } from '../session/session';
import type { DesktopLook } from '../look';
import type { HeldLocale } from '../session/runtime';
import { t } from '../../../../resources/js/web/t';

export interface BuildChromeInput {
  labels: WorkLabels;
  brandWide: string;
  accountLabel: string;
  route: WorkRoute;
  /** Usually `titleFor()`'s plain string; the task page's caller hands in its own board-link node instead — see `titleFor`'s 'task' case. */
  title: ReactNode;
  pins: { workspace: string; board: BoardSummary }[];
  /** Every workspace this device holds; `image` is what the rail draws (`useWorkspaceImages`'s `data:` URL). */
  workspaces: { tenantId: number; name: string; image?: string | null }[];
  /** The lens's choice — one workspace, or `null` for every one. */
  lens: number | null;
  onLens(id: number | null): void;
  onNavigate(key: DesktopNavKey): void;
  onOpenBoard(tenantId: number, spaceId: number): void;
  /** Absent while writes are locked: the rail draws no grab and answers no Alt+↑/↓. */
  onReorderPins?(spaceIds: number[]): Promise<boolean>;
  onSignOut(): void;
  onHome(): void;
  onAppearance?(): void;
  onProfile?(): void;
  /** The account menu's inline theme segment — the same write the Appearance screen makes. */
  theme?: DesktopLook['theme'];
  onTheme?(theme: DesktopLook['theme']): void;
  /** The account menu's Stats row (St). Absent: the row opens the web's `/stats`. */
  onOpenStats?(): void;
  /** The account menu's Workspace settings row (A4). Absent: the row opens the web's `/workspace`. */
  onWorkspace?(): void;
  /** The reader's own arrangement of the movable rows (`railLayoutOf`); null is the default. */
  railLayout?: RailLayout | null;
  /** Save an arrangement (null = the default). Absent while writes are locked: no "Customise sidebar" is offered. Rejects when refused. */
  onRailLayout?(layout: RailLayout | null): Promise<void>;
  /** `HabitsWire.enabled` (H) — false hides the rail row, `Chrome.php:373-376`'s own rule. */
  habitsEnabled: boolean;
  /** The reader's own account photo (`chrome/profilePhoto.ts`'s object URL) — null draws the initials disc, same as the web with no photo. */
  photo: string | null;
  /** B3: the cached `locale-{id}` — the language submenu's list and names. Absent lists none. */
  locales?: HeldLocale | null;
  /** Parked (`mutationsLocked`): the submenu's answers are drawn disabled. Offline they are live — the switch is a queued command. */
  mutationsLocked?: boolean;
  /** B3: a language chosen from the submenu. */
  onLanguage?(tag: string): void;
}

/** `App\Services\PersonInitials::of()`: the first word's letter and the last's. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  return words.length === 0 ? '?' : (words[0]![0]! + (words.length > 1 ? words[words.length - 1]![0]! : '')).toUpperCase();
}

/**
 * `Chrome::user()`, for the web's own `UserMenu`. Every URL is the web's —
 * `AccountMenu` opens it in the browser, except what this app answers
 * itself (Appearance, the theme segment, the language submenu, Sign out).
 *
 * ⚠️ `workspace: null`: `/api/v1/workspaces` carries no plan, member count
 * or admin flag — no team row, rather than an invented one. `photo` is
 * `input.photo` (`chrome/profilePhoto.ts`'s object URL) now, not null — the
 * web's own session-bound route could not answer a bearer token, but
 * `/api/v1/profile/photo` (added for the phone) does.
 */
function accountFor(input: BuildChromeInput): DesktopAccount {
  const web = (path: string) => ({ href: `${DESKTOP_BASE_URL}${path}`, inertia: false });
  const theme = input.theme ?? 'system';
  const locale = desktopLocale();
  const held = input.locales ?? null;
  const offline = input.mutationsLocked ? t('mobile_needs_connection') : undefined;
  return {
    user: {
      name: input.accountLabel,
      initials: initialsOf(input.accountLabel),
      photo: input.photo,
      workspace: null,
      // `Chrome::user()`'s `locales`: the server's names, the drawn one marked.
      // Only what this build can draw: a tag the server knows and the desktop does not is not offered.
      locales: (held?.languages ?? []).filter(loadable).map(code => ({ code, name: held?.language_names[code] ?? code, current: code === locale, disabledTitle: offline })),
      themes: (['system', 'light', 'dark'] as const).map(value => ({
        value, label: t({ system: 'desktop_appearance_theme_system', light: 'desktop_appearance_theme_light', dark: 'desktop_appearance_theme_dark' }[value]), current: value === theme,
      })),
      labels: {
        // ⚠️ `language` IS THE ROW'S TEXT, NOT ITS CAPTION — `UserMenu.tsx`
        // draws it as `.language-name`, exactly where the web shows the
        // reader's current language (`Chrome::user()`'s own
        // `Locales::name($locale)`): the server's name, or the runtime's own with nothing cached.
        account: t('desktop_account'), profile: t('desktop_account_profile'), security: t('desktop_account_security'), appearance: input.labels.appearance,
        language: held?.language_names[locale] ?? new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale, theme: t('desktop_appearance_theme'), signOut: t('desktop_sign_out'),
      },
      urls: {
        profile: web('/account/profile'),
        security: web('/account/security'),
        appearance: web('/account/appearance'),
        language: `${DESKTOP_BASE_URL}/account/language`,
        theme: `${DESKTOP_BASE_URL}/account/appearance/theme`,
        logout: `${DESKTOP_BASE_URL}/logout`,
      },
      csrf: '',
      // `TasksNavigation`'s `menu`-placed item — `AccountMenu` re-points it at
      // the desktop's own Stats screen (St), the same way it already does Appearance.
      links: [
        { key: 'stats', label: input.labels.stats, icon: 'fas fa-chart-line', ...web('/stats'), external: false, badge: null },
        // ⚠️ THE WEB'S DOOR INTO `/workspace` IS THE CARD'S TEAM ROW (`Chrome::workspace()`),
        // which needs a plan and a member count `/api/v1/workspaces` does not carry — so
        // the section is a row here instead, re-pointed at the desktop's own frame (A4).
        { key: 'workspace', label: t('desktop_settings_workspace'), icon: 'fas fa-building', ...web('/workspace'), external: false, badge: null },
      ],
    },
    onLanguage: input.onLanguage,
    onSignOut: input.onSignOut,
    onAppearance: input.onAppearance,
    onProfile: input.onProfile,
    onTheme: input.onTheme,
    onOpenStats: input.onOpenStats,
    onWorkspace: input.onWorkspace,
  };
}

function litKey(route: WorkRoute): DesktopNavKey | null {
  switch (route.kind) {
    case 'home': return 'home';
    case 'mine': return 'mine';
    case 'boards':
    case 'board': return 'boards';
    // ⚠️ ITS OWN FIXED ROW, `TasksNavigation::items()`'s own decision
    // (dev-docs/2026-09-23-notes-page.md D6) — not folded into "Spaces",
    // whatever board the open note happens to live on.
    case 'notes': return 'notes';
    case 'plan': return 'plan';
    case 'focus': return 'focus';
    case 'habits': return 'habits';
    case 'search': return 'search';
    // Reached from the account menu, not the rail — no destination lights.
    case 'stats': return null;
    // Reached from the app bar's bell, not the rail — no destination lights (A).
    case 'activity': return null;
    // The rail's own foot row (L2) — `RailRow`'s own `lit.keys.has(link.key)`
    // reads this for a foot link exactly as it does for a `destinations` one.
    case 'trash': return 'trash';
    case 'task': return null;
    // A section of its own: its column stands in the rail's place (S0).
    case 'workspace': return null;
  }
}

function litPin(route: WorkRoute): DesktopChrome['litPin'] {
  if (route.kind === 'board') {
    return { tenantId: route.tenantId, spaceId: route.spaceId };
  }
  return null;
}

/**
 * `Chrome::lens()`, off the store: live only where the web's route wears
 * `workspace.lens` (Home, My tasks, Spaces, and now Notes — like `/spaces`,
 * `dev-docs/2026-09-23-notes-page.md`'s own D2 note that `/notes` picked up
 * the middleware `/mine?view=notes` never carried — the desktop has no Focus
 * screen) and only for a reader in more than one workspace; the list is
 * "All workspaces", then every workspace by name. Each wears its picture, as
 * `Workspaces::images()` dresses the web's — the glyph stands in for one with
 * none, or one this device has not fetched yet.
 *
 * ⚠️ AND NOW FOCUS AND ACTIVITY TOO (F and A of the desktop Focus/Habits/
 * Stats/Activity plan) — Focus narrows the automatic pick alone
 * (`focusScreen()`'s own `lens`, never a named task); Activity narrows the
 * record the same way the web's own `?workspace=` does, off `/activity`
 * only — never on a board's own tab (`route.space` set), which is already
 * narrowed to one board. Plan narrows its backlog by this same lens.
 */
function lensFor(input: BuildChromeInput): DesktopLens | null {
  const kind = input.route.kind;
  const onBoardTab = kind === 'activity' && 'space' in input.route && input.route.space !== undefined;
  // ⚠️ 'trash' IS DELIBERATELY LEFT OUT OF THIS ALLOW-LIST. Every other row
  // here narrows a read the endpoint itself can be ASKED to narrow: a
  // `tenant_id = ?` `activityScreen()`'s SQL adds, or — for Activity's
  // 90/365-day window — a client-side filter over rows the wire still marks
  // with `tenant_id` (this file's own `screenFromRows()`). `GET /api/v1/trash`
  // has no such knob: `TrashController::index()`/`TaskTrashService::
  // deletedFor()` take an optional `space_id` (ONE board) or nothing (every
  // workspace this reader can see) — never a workspace/tenant filter of any
  // kind, so there is no "just this workspace" request this file could even
  // ask for. Drawing the lens control here would be a switch that changes
  // nothing (AGENTS.md's own rule against a control that does nothing).
  if (input.workspaces.length < 2) return null;
  // Every other page draws it FIXED (`Chrome::fixedLens()`): in its place, so
  // the rows under it never move. It names a workspace only when the page
  // belongs to one (a board, its tabs, a task); anywhere else the page spans
  // them all, whatever the lens remembers.
  const fixed = onBoardTab || (kind !== 'home' && kind !== 'mine' && kind !== 'boards' && kind !== 'notes' && kind !== 'plan' && kind !== 'focus' && kind !== 'activity');
  const route = input.route;
  const owner = route.kind === 'board' || route.kind === 'task' ? route.tenantId
    : (route.kind === 'activity' || route.kind === 'trash') && route.space !== undefined ? route.space.tenantId : null;
  const words = surfaceLabels(desktopLocale()).lens;
  const named = [...input.workspaces].sort((a, b) => a.name.localeCompare(b.name) || a.tenantId - b.tenantId);
  const current = named.find(workspace => workspace.tenantId === (fixed ? owner : input.lens)) ?? null;
  const said = current?.name ?? words.all;
  const option = (id: number | null, name: string, image: string | null = null) => ({ id, name, href: '#', image, current: (current?.tenantId ?? null) === id });
  return {
    label: words.label,
    said,
    tooltip: fixed ? t('rail_workspace_fixed', { name: said }) : words.showing(said),
    image: current?.image ?? null,
    narrowed: current !== null,
    // A fixed lens narrows nothing — the pins included.
    workspace: fixed ? null : current?.tenantId ?? null,
    options: fixed ? [] : [option(null, words.all), ...named.map(workspace => option(workspace.tenantId, workspace.name, workspace.image ?? null))],
    onChoose: input.onLens,
    ...(fixed ? { disabled: true } : {}),
  };
}

const MORE_ICON = 'fas fa-ellipsis';

/** Pure builder — no Db, no React. */
export function buildChrome(input: BuildChromeInput): DesktopChrome {
  const destinations: DesktopChrome['destinations'] = [
    // First, as the web rail's (TasksNavigation): Search, then Home.
    // `TasksNavigation`'s own `shortcut`: the native menu's ⌘K (Ctrl+K off a Mac) and the bare `s`.
    { key: 'search', label: input.labels.search, icon: 'fas fa-magnifying-glass', shortcut: `${/mac/i.test(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+'}K / S`, onSelect: () => input.onNavigate('search') },
    { key: 'home', label: input.labels.home, icon: 'fas fa-house', onSelect: () => input.onNavigate('home') },
    { key: 'mine', label: input.labels.mine, icon: 'fas fa-user', onSelect: () => input.onNavigate('mine') },
  ];
  // `Chrome::arrange()`'s own shape: the movable rows in the reader's order, the ones they put in More
  // under one group (empty: no group), after the three fixed rows.
  const movable = movableRows(input);
  const present = Object.keys(movable);
  const { top, more } = arrangeRail(input.railLayout ?? null, present);
  destinations.push(...top.map(key => movable[key]!));
  if (more.length > 0) destinations.push({ key: 'more', label: t('rail_more'), icon: MORE_ICON, children: more.map(key => movable[key]!) });
  const lens = lensFor(input);
  // `Chrome::rail()`'s `customise.defaults`: the same arrangement of no saved layout.
  const byDefault = arrangeRail(null, present);
  // `Chrome::pins()`: a lens narrowed to one workspace shows that workspace's pins only.
  const pins: DesktopPin[] = input.pins.filter(({ board }) => lens?.workspace == null || board.tenantId === lens.workspace).map(({ workspace, board }) => ({
    tenantId: board.tenantId,
    spaceId: board.spaceId,
    name: board.name,
    workspace,
    color: board.color,
    icon: board.icon ?? null,
    emoji: board.emoji,
    image: board.image ?? null,
    onSelect: () => input.onOpenBoard(board.tenantId, board.spaceId),
  }));

  return {
    brandLabel: 'PiJu',
    brandWide: input.brandWide,
    destinations,
    customise: input.onRailLayout === undefined ? undefined : {
      rows: present.map(key => ({ key, label: movable[key]!.label, icon: movable[key]!.icon })),
      layout: { order: [...top, ...more], more },
      defaults: { order: [...byDefault.top, ...byDefault.more], more: byDefault.more },
      onSave: input.onRailLayout,
    },
    pins,
    lens,
    onReorder: input.onReorderPins,
    pinnedLabel: input.labels.pinned,
    pinnedEmpty: input.labels.noPins,
    expandLabel: t('desktop_expand_sidebar'),
    collapseLabel: t('desktop_collapse_sidebar'),
    lit: litKey(input.route),
    litPin: litPin(input.route),
    title: input.title,
    account: accountFor(input),
    onHome: input.onHome,
  };
}

export function titleFor(route: WorkRoute, labels: WorkLabels, boardName?: string): string {
  switch (route.kind) {
    case 'home': return labels.home;
    case 'mine': return labels.mine;
    case 'boards': return labels.boards;
    // A loaded board's masthead (`Mine.tsx`'s `MastHeading`) names it, face and all — the bar repeating it drew the name twice.
    case 'board': return boardName === undefined ? labels.boards : '';
    case 'notes': return labels.notes;
    case 'plan': return labels.plan;
    case 'focus': return labels.focus;
    case 'habits': return labels.habits;
    case 'stats': return labels.stats;
    case 'activity': return labels.activity;
    case 'trash': return labels.trash;
    case 'search': return labels.search;
    case 'task': return labels.taskTitle;
    case 'workspace': return t('desktop_settings_workspace');
  }
}

// Below buildChrome on purpose: lib.rs's `the_go_menu_follows_the_rails_order`
// reads each `key: '…'` in source order — so these literals stay in the DEFAULT rail's order,
// whatever the reader's arrangement.
/**
 * Every movable row this reader has, by the key the layout stores it under (`spaces` is the web's name for
 * `boards`). Habits is dropped entirely when the account's switch is off (H, `Chrome.php`'s own rule).
 */
function movableRows(input: BuildChromeInput): Record<string, DesktopNavItem> {
  const go = (key: DesktopNavKey) => () => input.onNavigate(key);
  return {
    // ⚠️ A FIXED-POSITION ROW BY DEFAULT, straight after My tasks and before Spaces — the web's own order and reasoning,
    // `TasksNavigation::items()`'s own docblock: "everything on my plate" then "everything the team wrote down",
    // before Spaces asks where any of it lives. Not pinnable, and every note across every workspace the lens allows.
    notes: { key: 'notes', label: input.labels.notes, icon: 'fas fa-note-sticky', onSelect: go('notes') },
    spaces: { key: 'boards', label: input.labels.boards, icon: 'fas fa-table-columns', onSelect: go('boards') },
    plan: { key: 'plan', label: input.labels.plan, icon: 'fas fa-hourglass-half', onSelect: go('plan') },
    focus: { key: 'focus', label: input.labels.focus, icon: 'fas fa-circle-dot', onSelect: go('focus') },
    ...(input.habitsEnabled ? { habits: { key: 'habits', label: input.labels.habits, icon: 'fas fa-calendar-check', onSelect: go('habits') } } : {}),
    trash: { key: 'trash', label: t('trash'), icon: 'fas fa-trash-can', onSelect: go('trash') },
  };
}
