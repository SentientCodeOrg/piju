/**
 * What the server tells the React shell about the chrome, once per visit.
 *
 * ⚠️ THIS IS A CONTRACT WITH `App\Services\Chrome`, AND THE PHP SIDE IS THE
 * AUTHORITY. Every field here is produced by `Chrome::props()` and shared with
 * every Inertia page as the `chrome` prop; `tests/Feature/ChromePropsTest.php`
 * pins the shape from the PHP side. Change both or neither.
 *
 * ⚠️ EVERY SENTENCE ARRIVES TRANSLATED, EVERY URL ARRIVES BUILT. The chrome
 * is a read-mostly screen in the sense AGENTS.md gives the phrase: nothing in
 * it can change its wording before the server speaks again, so the controller
 * side builds every label with `__()` and every href with `buildLocalUrl()`
 * and `space_path()`, and the components draw strings. The one template is
 * the activity badge's tooltip, whose count is fetched after the page loads —
 * it carries a literal `:count` for the browser to fill.
 *
 * ⚠️ `inertia: true` MEANS "A `<Link>`", `false` MEANS "AN `<a href>`". A
 * destination that is still Blade must be a full page load — Inertia keeps its
 * tree alive only across visits it answers itself — and a destination that is
 * React must NOT be, or the shell is torn down and redrawn for nothing. The PHP
 * side knows which is which (`Chrome::REACT`); the components never guess.
 *
 * ⚠️ THE TWO IMPORTS BELOW ARE DELIBERATE, AND BOTH POINT AT TIER A. A
 * dialog's label bundle is the DIALOG's vocabulary, not the chrome's:
 * `BlockRepeatLabels` is declared beside the component that reads it
 * (`resources/js/ui/app/blockRepeatSpec.ts`), and `BlockRepeatChrome.php` and
 * `BlockRepeatLabelsAgreeTest` already hold that one interface to the PHP that
 * fills it. Restating its nine fields here would be a second mirror of the
 * same vocabulary, kept in step by nothing — so this file names the shape and
 * says who ships it, which is all the chrome contract is about.
 * `SearchChromeBundle` (`resources/js/ui/app/search/searchSpec.ts`) joined it
 * in round 4b-i on exactly the same terms.
 */

import type { RailLayout } from '@piju/core/view/railLayout';
import type { BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';
import type { QuickAddLabels, QuickWords } from '@piju/ui/components/app/quickAdd/quickAddView';
import type { SearchChromeBundle } from '@piju/ui/components/app/search/searchSpec';

/**
 * `App\Services\QuickAddChrome`'s whole bundle — the seventy-three words the
 * quick-add box is drawn with, and the seventeen sigil spellings its parser
 * matches against.
 *
 * ⚠️ SEVENTY-THREE, COUNTED BY LISTING `QuickAddLabels`'s OWN MEMBERS. This
 * said fifty-five, and so did `quickAddStore.ts`; `QuickAddChrome`'s docblock
 * has said 46 + 26 + 1 = 73 since it was written, and
 * `QuickAddLabelsAgreeTest` holds the interface against the PHP, so the
 * guard was right while two comments were wrong. Re-derive rather than adjust.
 *
 * ⚠️ DECLARED HERE RATHER THAN BESIDE THE VIEW, WHICH IS WHERE
 * `SearchChromeBundle` LIVES. `resources/js/ui/app/quickAdd/quickAddView.ts`
 * declares `QuickAddLabels` and `QuickWords` and is Tier A; the batch that
 * wrote it owns it, and round 4b-ii's split put this file — the chrome
 * contract — in a different pair of hands. Naming the two halves here costs
 * nothing: it is a composition of two types that already exist, not a second
 * mirror of either, so `QuickAddLabelsAgreeTest` still holds ONE interface
 * (`QuickAddLabels`) against the PHP that fills it.
 *
 * ⚠️ `quickWords` IS NOT A LABEL AND IS DELIBERATELY NOT IN `labels`. It is the
 * `app.quick_add_words` ARRAY — `tomorrow: "tomorrow|tmrw"` and sixteen more —
 * which reached the browser as `window.TASKS_QUICK_WORDS`, stamped by a
 * `<script>` at the foot of `resources/views/app/partials/quick-add.blade.php`.
 * **That writer died with the partial in round 4b-ii**, and nothing in this
 * repository would have reported it: every sigil spelling would simply have
 * stopped matching, with no error anywhere. This key is what replaced it.
 */
export interface QuickAddChromeBundle {
  labels: QuickAddLabels;
  quickWords: QuickWords;
  /** The reader's suggestions switch; absent (an older page) is on. */
  suggestions?: boolean;
}

/** One destination in the rail, the bottom bar, the More flyout or the sheet. */
export interface ChromeLink {
  /** The nav key `TasksNavigation` names it by — what `useChrome()` lights. */
  key: string;
  label: string;
  /** A Font Awesome class list, e.g. `fas fa-house`. */
  icon: string;
  href: string;
  inertia: boolean;
  external: boolean;
  /** The keys that reach it, `mod` for ⌘/Ctrl — `TasksNavigation`'s own `shortcut`. */
  shortcut?: string | null;
  /** Only the Activity item has one: where to ask for a count, and what to say. */
  badge: ChromeBadge | null;
  /** A group, not a link ("More" over the rows the reader put there): the rail folds these under it. */
  children?: ChromeLink[];
}

export interface ChromeBadge {
  /** GET here, `Accept: application/json`, answers `{ count, cap }`. */
  url: string;
  /** The tooltip, with a literal `:count` to replace. */
  title: string;
}

/** A board the reader keeps in the rail. */
export interface ChromePin {
  id: number;
  name: string;
  /** The workspace's name, or '' for a reader in only one. */
  workspace: string;
  /** The canonical `space_path()`; a pin is lit when the page is under it. */
  url: string;
  /** A Font Awesome class list, or '' to draw the default glyph. */
  icon: string;
  /** An emoji face, or ''. */
  emoji: string;
  /** A picture's URL, or ''. */
  image: string;
  /** `#rrggbb`, already validated, or null. */
  color: string | null;
  inertia: boolean;
  /** POST `{ pinned: false }` here to take it out. */
  unpinUrl: string;
}

export interface ChromeLensOption {
  /** null is "all workspaces". */
  id: number | null;
  name: string;
  href: string;
  /** The workspace's mark, or null for the glyph. */
  image: string | null;
  current: boolean;
}

/** The workspace switcher: drawn only on a page that narrows, for a reader in several. */
export interface ChromeLens {
  /** "Showing" */
  label: string;
  /** The current choice's name, or the "all workspaces" sentence. */
  said: string;
  /** "Showing: Alpha Org" — the collapsed rail's tooltip. */
  tooltip: string;
  /** The current choice's mark, or null for the glyph. */
  image: string | null;
  /** Whether the current choice is a workspace (building) or all of them (city). */
  narrowed: boolean;
  /** The chosen workspace's id; the rail's pins are narrowed to it. */
  workspace: number | null;
  options: ChromeLensOption[];
  /** The page cannot narrow: drawn in place, fixed, `options` empty — `RailLens.disabled`. */
  disabled?: boolean;
}

export interface ChromeRail {
  primary: ChromeLink[];
  /** Behind the "More" flyout. Empty means no More item. */
  more: ChromeLink[];
  /** Held against the foot of the rail. */
  bottom: ChromeLink[];
  pins: ChromePin[];
  lens: ChromeLens | null;
  /** POST `{ space_ids: number[] }` here after a drag. */
  reorderUrl: string;
  /**
   * What the "Customise sidebar" dialog starts from: the layout drawn now, the
   * default it resets to, and where to POST `{ rail_layout: RailLayout | null }`.
   * Optional because a page object restored from `history.state` after a deploy
   * predates it.
   */
  customise?: { layout: RailLayout; defaults: RailLayout; url: string };
  labels: {
    collapse: string;
    expand: string;
    more: string;
    pinned: string;
    pinnedEmpty: string;
    unpin: string;
    reorderHint: string;
    /** What to say when an unpin or a reorder is refused without a reason of its own. */
    saveFailed: string;
  };
}

/** A row of the phone's More sheet. A link is lit by `Lit.keys`, like every other link. */
export type ChromeSheetEntry =
  | { type: 'header'; label: string }
  | { type: 'link'; link: ChromeLink }
  | { type: 'divider' };

/** The phone's bottom bar and the sheet behind its More item. */
export interface ChromeBottomBar {
  primary: ChromeLink[];
  /** Everything not primary, groups expanded inline, in rail order. */
  sheet: ChromeSheetEntry[];
  /** The raised quick-add "+"; null when the reader cannot add. Drawn only where a quick-add dialog is. */
  add: { label: string } | null;
  labels: {
    more: string;
    close: string;
  };
}

export interface ChromeSectionItem {
  /** The nav key — a group tab's key, which `useChrome()` lights. */
  key: string;
  /** The DOM id the section's tests know the row by: `system-page-system-users`. */
  id: string;
  href: string;
  label: string;
  icon: string;
  inertia: boolean;
}

export interface ChromeSectionRow {
  /** A group heading, or null for an unlabelled list. */
  label: string | null;
  items: ChromeSectionItem[];
}

/** One row of the workspace picker: a workspace the reader belongs to. */
export interface ChromeSectionPickerOption {
  /** 0 is the workspace being made, on `/workspace/new`. */
  id: number;
  /** Already carries ' — you are a member' when the reader is not an admin. */
  name: string;
  /**
   * True only for id 0 — and it is load-bearing, not decoration. A disabled
   * option is shown, is never navigable, and submits no value at all, which is
   * how pressing Show on `/workspace/new` without choosing lands on `/workspace`
   * with no `?workspace=` — the reader's own.
   */
  disabled: boolean;
  selected: boolean;
}

/**
 * The one control that says which workspace the Collaboration section is
 * about. `null` for the account and the system sections, which have one answer
 * each, and `null` for a reader with a single workspace.
 */
export interface ChromeSectionPicker {
  label: string;
  showLabel: string;
  /**
   * Where a choice goes. The CURRENT path — so switching from the People page
   * answers with the other company's people — except on `/workspace/new`, where
   * there is no per-workspace version of "start one" and it is `/workspace`.
   */
  action: string;
  options: ChromeSectionPickerOption[];
}

/** A full-screen section — the account, the workspace, the product — drawn in the rail's place. */
export interface ChromeSection {
  key: 'account' | 'workspace' | 'system';
  title: string;
  icon: string;
  backLabel: string;
  backHref: string;
  rows: ChromeSectionRow[];
  foot: ChromeSectionItem | null;
  /** The workspace picker, above the rows. Null outside the workspace section. */
  picker: ChromeSectionPicker | null;
}

export interface ChromeSubnavTab {
  key: string;
  label: string;
  icon: string;
  href: string;
  inertia: boolean;
}

export interface ChromeBar {
  /** The tab strip under the bar. Empty outside a nav group. */
  subnav: ChromeSubnavTab[];
  /** Icons at the right of the bar (Activity). May be `undefined` on a chrome restored from `history.state`. */
  actions?: ChromeLink[];
}

export interface ChromeLocale {
  code: string;
  name: string;
  current: boolean;
  /** Why it cannot be chosen now (the desktop offline); present draws it disabled with this tooltip. The web never sets it. */
  disabledTitle?: string;
}

export interface ChromeTheme {
  value: string;
  label: string;
  current: boolean;
}

export interface ChromeUserTeam {
  href: string;
  inertia: boolean;
  label: string;
  /** The row's glyph, chosen by `Chrome::workspace()` alongside the label —
      the roster, the invite offer and the workspace's own settings are three
      destinations, and a boolean could only ever have named two of them. */
  icon: string;
}

export interface ChromeUserWorkspace {
  planLabel: string;
  /** null when there's nothing to say or offer about a team right now. */
  team: ChromeUserTeam | null;
}

export interface ChromeUser {
  name: string;
  initials: string;
  photo: string | null;
  locales: ChromeLocale[];
  themes: ChromeTheme[];
  labels: {
    account: string;
    profile: string;
    security: string;
    appearance: string;
    language: string;
    theme: string;
    signOut: string;
  };
  urls: {
    /**
     * `inertia` is `Chrome::isReact($href)` — plan §3.4: once the nine
     * account tab paths join `Chrome::REACT`, a bare `<a>` here would tear
     * down the shell on a visit that should have stayed inside it.
     * `RailLink` (`Rail.tsx:279`) makes the same choice on the same flag.
     */
    profile: { href: string; inertia: boolean };
    /** null when the security screen has no route. */
    security: { href: string; inertia: boolean } | null;
    appearance: { href: string; inertia: boolean };
    language: string;
    theme: string;
    logout: string;
  };
  /** For the three native forms — language, theme, sign out. */
  csrf: string;
  /** Pages drawn under Appearance (Stats). May be `undefined` on a restored chrome. */
  links?: ChromeLink[];
  /**
   * null when the reader is acting in no workspace. May be `undefined` on a
   * chrome restored from `history.state` after a deploy predating this field
   * — read it `?? null`, the same rule `Shell.tsx` already applies to
   * `chrome.timezone` for the identical reason.
   */
  workspace: ChromeUserWorkspace | null;
}

export interface ChromeBrand {
  /** The wide mark. */
  wide: string;
  /** The square mark, or '' for none configured. */
  square: string;
  href: string;
  label: string;
}

export interface ChromeFooter {
  name: string;
  year: string;
  holder: string;
  website: string;
}

/** "This workspace is due to be deleted on …" — null on the common path. */
export interface ChromeBanner {
  text: string;
  linkLabel: string;
  linkHref: string;
}

/**
 * "Confirm your email address" — a SEPARATE banner from {@link ChromeBanner}
 * above: that one is about the active workspace, this one is about the
 * account, and both can be shown on the same page at once. `null` once the
 * address is proven. See `App\Services\Chrome::confirmEmailBanner()`.
 */
export interface ChromeConfirmEmailBanner {
  /** How close the deadline is: a note, a deadline, or today. Drawn as colour. */
  tone: 'asking' | 'counting' | 'last';
  title: string;
  detail: string;
  linkLabel: string;
  /**
   * The `/verify-email` screen on the SIGN-IN host — the fallback, not the
   * behaviour. A plain left click opens `ConfirmEmailDialogHost` over the
   * page instead; this is what a middle click, "open in a new tab" and a
   * reader with no JavaScript still reach. See
   * `App\Services\Chrome::confirmEmailBanner()`'s own ⚠️.
   */
  linkHref: string;
  /**
   * What that dialog draws. Built by `App\Services\Auth\ConfirmEmailDialog`
   * — the same builder the Blade island reads from its own JSON blob, because
   * neither host is allowed a second copy of it.
   */
  dialog: ChromeConfirmEmailDialog | null;
}

/**
 * The dialog behind the banner: every label finished, both actions named as
 * bare URLs. Nothing here is composed in the browser — see
 * `App\Services\Auth\ConfirmEmailDialog`'s own docblock on why, including
 * why `failed` (the one sentence said when the server never spoke at all) is
 * a prop rather than a `js` group key.
 */
export interface ChromeConfirmEmailDialog {
  title: string;
  /** Where the link went, and what opening it does. Names the PENDING address when there is one. */
  body: string;
  /** The address that sentence names — the field's own starting value. */
  email: string;

  resendLabel: string;
  resendAction: string;

  changeLead: string;
  emailLabel: string;
  sendLabel: string;
  sendAction: string;

  closeLabel: string;
  failed: string;
}

/**
 * What `App\Services\Chrome::props()` knows about the reader's zone —
 * `TimezoneBanner.tsx`'s whole contract with the server.
 *
 * ⚠️ THE SERVER STOPS HERE ON PURPOSE. It cannot know the device's zone —
 * only the browser does — so unlike {@link ChromeConfirmEmailBanner} there is
 * no `tone`/`title`/`detail` already finished: `TimezoneBanner` reads
 * `Intl.DateTimeFormat().resolvedOptions().timeZone` itself, compares it
 * against `stored`, and builds its own sentence through `t()`.
 */
export interface ChromeTimezone {
  /** `users.timezone`, or `''` for a reader `learn-timezone.js` has not filled yet. */
  stored: string;
  /** The standing "follow the device without asking" preference — Profile's own toggle. */
  auto: boolean;
}

/**
 * The invitations waiting for this reader — `InvitationBanner.tsx`'s whole
 * contract with the server, every sentence already finished
 * (`App\Services\Chrome::invitations()`).
 */
export interface ChromeInvitations {
  items: { id: number; line: string; acceptUrl: string; declineUrl: string }[];
  labels: { join: string; decline: string; dismiss: string };
}

/**
 * The words `Shell.tsx`'s own dialog hosts are drawn with —
 * `App\Services\Chrome::dialogs()`, whose docblock is the authority for why
 * they ride on the shared chrome prop rather than on the screens that open
 * them.
 *
 * ⚠️ ONLY THE SENTENCES THAT CANNOT CHANGE BEFORE THE SERVER SPEAKS AGAIN ARE
 * HERE. A dialog's field names are fixed the moment the page renders; what it
 * says AFTER a press — which act opened the window, whether a save was
 * refused — is composed in the browser through `t()` and never appears in
 * this shape. `App\Services\BlockRepeatChrome`'s own docblock draws that line
 * for the one bundle below, key by key.
 *
 * ⚠️ IT GROWS SIDEWAYS, NOT UPWARDS. The search overlay and quick add have
 * crossed out of Blade (rounds 4b-i and 4b-ii) and the task drawer's own
 * windows follow in round 5; each becomes a sibling of `blockRepeat` here
 * rather than another top-level `ChromeProps` field.
 */
export interface ChromeDialogs {
  /**
   * `App\Services\BlockRepeatChrome::labels()`'s nine words, handed to
   * `BlockRepeatDialogHost`. Never null while `chrome` itself is an object —
   * the server always sends it — but see `ChromeProps.dialogs` below on the
   * page object that predates this bundle.
   */
  blockRepeat: BlockRepeatLabels;
  /**
   * `App\Services\SearchChrome`'s whole bundle — twenty-four words, the
   * field's own `maxlength` and the two paths the box links out to — handed
   * to `SearchOverlayHost`. Round 4b-i's own sibling of `blockRepeat` above,
   * added in the change that deleted `app.partials.search-modal`.
   *
   * ⚠️ IT IS THREE KEYS AND NOT A FLAT LABEL MAP, UNLIKE `blockRepeat`. The
   * cap is an integer and the two routes are paths; a `labels()` returning an
   * integer among twenty-four strings would be the one entry a reader has to
   * stop and ask about, which is why `SearchChrome` ships them from
   * `maxSearchLength()` and `urls()` beside the words rather than among them.
   *
   * ⚠️ DECLARED NON-NULL AND STILL READ THROUGH `?? null` BY `Shell.tsx`, for
   * `blockRepeat`'s own reason one paragraph up: `dialogs` itself is what can
   * be missing on a restored page object — and so, for the one deploy between
   * round 4a and this one, can this key inside it.
   */
  search: SearchChromeBundle;
  /**
   * `App\Services\QuickAddChrome`'s bundle — see {@link QuickAddChromeBundle}
   * — handed to `QuickAddHost`. Round 4b-ii's sibling of the two above, added
   * in the change that deleted `app.partials.quick-add{,-pick}` and
   * `web/quickAdd/box.ts`.
   *
   * ⚠️ IT WAS `quickAdd?:` FOR EXACTLY ONE COMMIT, AND THAT WAS NEVER DEPLOY
   * SKEW. Round 4b-ii commit A built the React box and mounted it nowhere, so
   * the server did not send this key at all and declaring it required would
   * have been this file claiming a prop that did not exist. The flip sends it
   * from `Chrome::dialogs()` on every page with a chrome, so it is declared the
   * way `blockRepeat` and `search` are.
   *
   * ⚠️ DECLARED NON-NULL AND STILL READ THROUGH `?? null` BY `Shell.tsx`, for
   * the reason stated on both siblings above: `dialogs` itself is what can be
   * missing on a page object restored from `history.state` after a deploy — and
   * so, for any page object saved before this commit, can this key inside a
   * `dialogs` that IS there. `QuickAddHost` is handed null, draws nothing and
   * `window.TasksQuickAdd.open()` answers `false`, which is exactly what a
   * Blade document with no `#tasks-quick-add` in it used to do.
   */
  quickAdd: QuickAddChromeBundle;
}

/**
 * ⚠️ NOTHING HERE SAYS WHAT IS ACTIVE. Which row, tab or item is lit is the
 * screen's answer (`useChrome()` → `here.ts` → `lights.ts`), never the
 * server's: the server knows the request that drew the document, and the
 * next Inertia visit makes that answer stale. `active` carries only the
 * fallback for the moment before any screen has spoken; a page is a section
 * page when `section` is not null.
 */
export interface ChromeProps {
  spaceNavigation?: { accountId: number; spaces: import('@piju/core/view/spaceNavigation').NavigationSpace[] } | null;
  /**
   * The server's own resolution of where this request is, for the first paint
   * before any screen has called `useChrome()`. `sidebar` is a rail key,
   * `page` a group tab's key; either may be null.
   */
  active: { sidebar: string | null; page: string | null };
  brand: ChromeBrand;
  rail: ChromeRail | null;
  bottom: ChromeBottomBar | null;
  section: ChromeSection | null;
  bar: ChromeBar;
  user: ChromeUser;
  footer: ChromeFooter;
  banner: ChromeBanner | null;
  confirmEmail: ChromeConfirmEmailBanner | null;
  /**
   * ⚠️ NULLABLE BECAUSE A PAGE OBJECT CAN BE OLDER THAN THE BUNDLE READING IT.
   * `Chrome::props()` always sends this, so on a fresh document it is never
   * absent — but Inertia keeps the whole page object in `history.state`, and a
   * reader who presses Back after a deploy hands the NEW bundle a `chrome`
   * shaped the way the old server shaped it, with no `timezone` key at all.
   * Declared non-null, `Shell` dereferenced it straight into
   * `TimezoneBanner`'s effect and the entire chrome went down — rail, bar,
   * page — on a press of the Back button. Guarded like `confirmEmail` beside
   * it, the strip is simply not drawn until the next real visit.
   */
  timezone: ChromeTimezone | null;
  /**
   * `null` when nothing is waiting — and `undefined` on a page object older
   * than this bundle, for the reason `timezone` above is nullable. `Shell`
   * reads it through `?? null`.
   */
  invitations?: ChromeInvitations | null;
  /** The first-run walkthrough is still owed (`App\Support\Tour`). Absent on a page object older than this bundle. */
  tour?: boolean;
  /**
   * The words `Shell.tsx`'s own dialog hosts are drawn with — see
   * {@link ChromeDialogs}, and `App\Services\Chrome::dialogs()` for why they
   * ride here rather than on the screens that open them.
   *
   * ⚠️ NULLABLE FOR THE REASON `timezone` ABOVE IS, AND THE CONSEQUENCE IS
   * DIFFERENT IN KIND. `Chrome::props()` always sends this, so a fresh
   * document never lacks it — but a page object restored from `history.state`
   * after a deploy carries the PRE-deploy `chrome` against this bundle, with
   * no `dialogs` key at all. Declared non-null, `Shell` would read
   * `chrome.dialogs.blockRepeat` off `undefined` and take the entire chrome
   * down — rail, bar, page — on a press of the Back button, which is exactly
   * the defect the note above records being shipped once already. Coalesced
   * to null, `BlockRepeatDialogHost` is handed `labels={null}`,
   * `window.TasksBlockRepeat.ask` is withdrawn, and `web/menu/row.ts`'s own
   * feature detect draws no repeat row on that one restored page — the same
   * answer a Blade page with no `#tasks-block-repeat-modal` on it used to
   * give. One menu row missing until the next real visit; not a blank screen.
   *
   * ⚠️ THE RESTORED PAGE OBJECT IS THE ONLY WAY THIS IS NULL, NOT A GUEST
   * SCREEN — which is easy to assume and wrong. A guest screen is drawn by
   * `resources/js/pages/inertia-auth.tsx`, which sets no layout at all, so
   * `Shell` is never mounted there and neither is any dialog host; the server
   * sends `chrome: null` for it, but nothing on that document ever reads this
   * field.
   */
  dialogs: ChromeDialogs | null;
}

/**
 * Which things are lit, computed once per render by the shell from `chrome`
 * and from where the screen says it is (`useChrome()`).
 */
export interface Lit {
  /** Nav keys — rail items, bottom bar items, subnav tabs, section rows. */
  keys: ReadonlySet<string>;
  /** Pin ids whose board the page is on. */
  pins: ReadonlySet<number>;
  /** The rail's More item: the active item is inside its flyout. */
  railMore: boolean;
  /** The bottom bar's More item: no primary item is lit. */
  bottomMore: boolean;
}
