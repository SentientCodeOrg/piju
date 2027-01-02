<?php

namespace App\Services;

use App\Services\ModuleNavigation;

/**
 * Tasks module navigation tables. Algorithm lives in ModuleNavigation.
 *
 * Pure PHP by design — no container, no __(). Labels are translation KEYS.
 *
 * Home leads rather than Spaces, and it OWNS `/tasks`: the daily question
 * is "what is mine", and the board is where you go when the answer needs
 * rearranging — so opening the product on a list of other people's boards
 * answered a question nobody had asked. The reader's own space comes second,
 * because "my own list" is the next question after "everything of mine", and
 * neither of them is a shared board.
 *
 * ⚠️ Spaces lives at `/tasks/spaces` now, and the personal board at
 * `/tasks/mine` — which is where Home used to be. A bookmark to
 * `/tasks/mine` therefore lands somewhere else than it did; both are still
 * "mine", and the product is small enough that this was worth the honest URLs.
 *
 * ⚠️ The personal space is a RAIL ITEM and not a row on the spaces page. It is
 * private by construction and cannot be shared, so listing it among a team's
 * boards made it look like one somebody had forgotten to file — and for the
 * same reason it cannot be pinned: it is already in the rail, above the pins.
 *
 * ⚠️ The account, the workspace and the product sit at the FOOT of
 * the rail, and that is what `placement => 'bottom'` means. None is a place
 * work happens: everything above them is somewhere you go daily, these are
 * somewhere you go when something needs setting up. They are drawn
 * as one group by app-sidebar.blade.php, which loops the placement rather
 * than assuming a single foot item.
 *
 * ⚠️ THERE IS NO "SETTINGS" ITEM ANY MORE. It held one tab, Reminders, which
 * is the workspace's — so Reminders is a page of the Collaboration section
 * beside the rest of what an admin decides for everybody, and the item went
 * with it. One owner per surface: the person's tabs open in the settings
 * dialog, the workspace's and the product's are sections of their own — see
 * dev-docs/2026-09-03-pijuapp-settings-surfaces.md.
 *
 * ⚠️ THE ACCOUNT ITEM POINTS AT A TAB, NOT AT A LANDING PAGE. `/account/profile`
 * is the item's own path — a screen that only lists the tabs below it is a
 * click nobody wanted. `/account` redirects there for anybody who types it.
 *
 * ⚠️ A SPACE'S settings are NOT these. Those belong to the space
 * (`/tasks/{id}/settings`) and light Spaces; these are module-wide — the teams
 * every board draws its grants from, and how this reader hears about work.
 */
class TasksNavigation extends ModuleNavigation
{
    /**
     * Item keys rendered as primary icons in the mobile bottom bar.
     *
     * ⚠️ FOUR SLOTS — home, mine, spaces, plan — matching the rail's reading
     * order. Focus, Habits and Stats stay behind More: a fifth column at
     * 375px is ~75px each and stops being thumb-sized.
     * app-sidebar.css tuned its 0.72rem label size against four columns —
     * "Plan my day" is the longest label in this bar, so any future label
     * change here must be re-checked at that width before it ships.
     */
    public const MOBILE_PRIMARY = ['home', 'mine', 'spaces', 'plan'];

    public static function prefix(): string
    {
        // ⚠️ EMPTY, BECAUSE THE MODULE IS THE APPLICATION. Upstream this was one
        // module of twenty and its pages hung off /tasks; here there is nothing
        // else to be under. Item paths are relative to this (`/mine`, `/focus`),
        // so an empty prefix leaves them as they are -- and home's path is '/'
        // rather than '' for the same reason: concatenating onto nothing has to
        // still produce a URL.
        return '';
    }

    /**
     * No deadlines digest above a task manager.
     *
     * Everywhere else that badge answers "what is coming up" with a 60-day
     * list nothing else on the page carries. Here it is Home restated
     * worse: one press away in the rail, and there the same question comes
     * with folding, filters, sorting and a way to act on a row.
     *
     * ⚠️ THE ACTIVITY BELL BESIDE IT IS GONE ENTIRELY, and the sentence that
     * used to defend it — "what happened elsewhere is still news here" — was
     * true of an installation with twenty modules. There is no elsewhere: the
     * bell reported forms, donations, petitions, meetpolls, donor messages and
     * tickets, and read `admin_notifications_cache`, which this schema does not
     * have. So this method now answers for a badge row that draws nothing at
     * all, and is kept because the app bar still asks.
     */
    public static function showsDeadlines(): bool
    {
        return false;
    }

    public static function rootPage(): string
    {
        return 'home';
    }

    public static function mobilePrimary(): array
    {
        return static::MOBILE_PRIMARY;
    }

    public static function items(): array
    {
        return [
            // ⚠️ SEARCH FIRST, and it opens over the page rather than
            // replacing it — "where is that task" is a question you ask WHILE
            // doing something else, and answering it used to cost the screen
            // you were working on. `web/chrome/searchModal.ts` claims this
            // row's press and opens the React overlay
            // (`web/chrome/SearchOverlayHost.tsx`); with JavaScript off, and
            // on any surface that is not the React chrome, it is still the
            // page it always was.
            // `shortcut`: the keys `web/shortcuts.ts` answers for it, shown in
            // the row's tip at every width — `mod` is ⌘ on a Mac, Ctrl elsewhere.
            'search'   => ['label' => 'app.search',   'icon' => 'fas fa-magnifying-glass', 'path' => '/search', 'placement' => 'primary', 'external' => false, 'url_helper' => null, 'shortcut' => 'mod+K / S'],
            'home'     => ['label' => 'app.home',     'icon' => 'fas fa-house',          'path' => '/',         'placement' => 'primary', 'external' => false, 'url_helper' => null],
            'mine'     => ['label' => 'app.my_tasks', 'icon' => 'fas fa-user',           'path' => '/mine',     'placement' => 'primary', 'external' => false, 'url_helper' => null],
            // ⚠️ A FIXED ROW, NOT A PINNABLE ONE — owner decision,
            // dev-docs/2026-09-23-notes-page.md D6. Every note across every
            // workspace, unlike a pin, which is one board. Straight after My
            // tasks: "everything on my plate" then "everything the team
            // wrote down", before Spaces asks where any of it lives.
            'notes'    => ['label' => 'app.notes_index_title', 'icon' => 'fas fa-note-sticky', 'path' => '/notes', 'placement' => 'primary', 'external' => false, 'url_helper' => null],
            // ⚠️ BEFORE Plan my day — boards are where work lives; planning is
            // when you will do it. The rail reads: Home → My tasks → Notes →
            // Spaces → Plan → Focus → Habits.
            'spaces'   => ['label' => 'app.spaces',   'icon' => 'fas fa-table-columns',  'path' => '/spaces',   'placement' => 'primary', 'external' => false, 'url_helper' => null],
            // ⚠️ AFTER Spaces, BEFORE Focus. Home asks what needs this reader,
            // My tasks what is on their plate, Spaces where the work lives,
            // this one WHEN they will do it, and Focus which one right now.
            //
            // ⚠️ THE HOURGLASS IS THE FEATURE'S OWN GLYPH, the one a time block
            // wears on every chip, row and menu row in the product. Nothing else
            // in this rail uses it.
            //
            // ⚠️ AND IN MOBILE_PRIMARY — see the const's own note. Order matches
            // the rail: spaces then plan as the third and fourth thumb slots.
            'plan'     => ['label' => 'app.plan_title', 'icon' => 'fas fa-hourglass-half', 'path' => '/plan',    'placement' => 'primary', 'external' => false, 'url_helper' => null],
            // ⚠️ AFTER Plan. Of everything above, which one thing do I do now.
            // Not in MOBILE_PRIMARY — the bar's four slots stay with pages that
            // carry and place work; a fifth column at 375px stops being thumb-sized.
            'focus'    => ['label' => 'app.focus',    'icon' => 'fas fa-circle-dot',     'path' => '/focus',    'placement' => 'primary', 'external' => false, 'url_helper' => null],
            // ⚠️ AFTER Focus — personal commitments sit next to the "do this
            // now" page, before the retrospectives (Stats / Activity). Not in
            // MOBILE_PRIMARY for the same reason Focus is not.
            'habits'   => ['label' => 'app.habits',   'icon' => 'fas fa-calendar-check', 'path' => '/habits', 'placement' => 'primary', 'external' => false, 'url_helper' => null],
            // Last of the movable rows and in More by default (RailLayout::DEFAULT_MORE):
            // somewhere you go now and then, to undo. It stood alone at the foot once
            // Account and Collaboration moved into the identity card (owner, 2026-12-22).
            'trash'    => ['label' => 'app.trash',    'icon' => 'fas fa-trash-can',      'path' => '/trash',    'placement' => 'primary', 'external' => false, 'url_helper' => null],
            // ⚠️ 'menu': drawn in the account menu under Appearance, not the
            // rail. The one page nobody opens to DO anything — it says what has
            // already been done, and it is about this reader alone. Still in
            // the phone's More sheet (Chrome::bottom() lists every item).
            'stats'    => ['label' => 'app.stats',    'icon' => 'fas fa-chart-line',     'path' => '/stats',    'placement' => 'menu', 'external' => false, 'url_helper' => null],
            // The guide: read-mostly, so 'menu' like Stats. Its label lives in guide.php.
            'guide'    => ['label' => 'guide.nav',    'icon' => 'fas fa-book-open',      'path' => '/guide',    'placement' => 'menu', 'external' => false, 'url_helper' => null],
            // The store links live on piju.app, so this leaves the app: no path of its own.
            'apps'     => ['label' => 'app.get_apps', 'icon' => 'fas fa-mobile-screen',  'path' => '',          'placement' => 'menu', 'external' => true, 'url_helper' => 'getAppsUrl'],
            // ⚠️ AFTER Stats. Habits and Stats say what THIS reader kept doing;
            // Activity says what everybody did — same tense, wider question.
            //
            // ⚠️ IT IS NOT THE BELL. The bell triages — addressed rows, per
            // recipient, dismissable — and this is the record: the same list
            // for everybody, nothing to dismiss, and readable long after the
            // notification it also produced was cleared. Two surfaces, two
            // questions; see the design doc.
            //
            // ⚠️ AND NOT IN MOBILE_PRIMARY. Those four slots are held by the
            // pages that carry and place work, and a fifth column at 375px is
            // where the bar stops being thumb-sized — the argument the const's
            // own note makes about Focus.
            // ⚠️ AND IT CARRIES A COUNT, WHICH THE DESIGN DOC SAID IT WOULD
            // NOT — §4.3, on the grounds that "the bell is the badge, and two
            // counters for one module is how people learn to ignore both".
            // True where it was written, in an installation of twenty modules
            // with a bell in its header. There is no bell here: showsDeadlines()
            // above returns false and nothing in this product renders
            // #activityMenu, so the sentence guards a second counter that does
            // not exist and the reader has nothing at all telling them the
            // record has moved. The badge is filled by `web/chrome/Rail.tsx`'s
            // `useUnseen` from the `badge.url` Chrome.php builds out of this
            // row's own path — the `RailBadge` component this comment used to
            // name died when the rail became a Tier A component: a portable
            // rail takes a counted `{text, title}`, never a URL to fetch. ⚠️ `badge_id` IS NOT A DOM id ANY MORE — nothing
            // renders `#tasksActivityBadge`, and Rail.tsx withholds it on
            // purpose; `Chrome.php:528` reads this key only as a flag meaning
            // "this item has a count worth asking for". It was the browser
            // contract's half until round 6 deleted `activity-badge.js`.
            // ⚠️ 'bar': an icon at the right of the app bar, beside the account
            // menu, carrying the same unseen count — the bell's slot, since
            // there is no bell. Still in the phone's More sheet.
            'activity' => ['label' => 'app.activity',  'icon' => 'fas fa-wave-square',   'path' => '/activity', 'placement' => 'bar', 'external' => false, 'url_helper' => null, 'badge_id' => 'tasksActivityBadge'],
            // ⚠️ THE PERSON, AND IT IS A RAIL ITEM RATHER THAN ONLY THE AVATAR
            // MENU. Everything under it belongs to the reader and spans every
            // workspace they are in — their name, how they sign in, how the
            // product looks and speaks to them, what a new task starts out as.
            // The menu in the app bar is a shortcut into this; it is not a
            // second copy of it, which is what it was when Profile and Security
            // sat in both places pointing at the same two URLs.
            //
            // ⚠️ ITS PATH IS THE FIRST OF ITS TABS, because the group has no
            // page of its own — and on a work page the settings dialog opens
            // on that tab instead of leaving. The dialog is this item's
            // and nobody else's: every tab in it writes a row the reader owns.
            //
            // ⚠️ ABOVE THE WORKSPACE, BECAUSE THE READER COMES BEFORE IT.
            'account'  => ['label' => 'app.account',  'icon' => 'fas fa-circle-user',    'path' => '/account/profile', 'placement' => 'bottom', 'external' => false, 'url_helper' => null],
            // ⚠️ THE WORKSPACE'S, AND EVERYTHING AN ADMIN DECIDES FOR
            // EVERYBODY IS UNDER IT: the name, the default language, single
            // sign-on, the plan, the roster, the teams, the clock everybody
            // shares, AI assist and payments. It was one settings tab — a
            // single scroll carrying the workspace list, a create form, the
            // name, the plan, the roster and the invitations — and it outgrew
            // it; then it took Reminders, the last tab on the Settings item,
            // and that item went.
            //
            // ⚠️ BELOW Account, which is the sentence the foot of this rail
            // reads as: the person, then the workspace they are in, then the
            // product itself. Offered to everybody — see adminOnly() — because
            // the one page in it that is not about a workspace, starting one,
            // is for a member of somebody else's; every route that acts ON a
            // workspace carries `tenant.admin`.
            //
            // ⚠️ AND IT HAS NO TAB GROUP. Its pages carry `?workspace=`, which
            // a group's fixed paths cannot, so the section draws its own
            // sub-nav from WorkspaceSection::pages() — see
            // app/workspace/nav.blade.php. A group here would be a second
            // tab strip that silently dropped the workspace the reader is
            // managing.
            // ⚠️ LABELLED `collaboration`, NOT `workspace`. That key is the
            // WORD — the column on a card, the chip on a search hit, the picker
            // on the usage page — and this is what the SECTION is called. The
            // two are only the same string by coincidence, and renaming the
            // word to rename the rail item would rename thirty screens that are
            // not this one.
            'workspace' => ['label' => 'app.collaboration', 'icon' => 'fas fa-building', 'path' => '/workspace', 'placement' => 'bottom', 'external' => false, 'url_helper' => null],
            // ⚠️ LAST, AND DRAWN FOR SUPERADMINS ALONE — see superadminOnly().
            // Account and Collaboration are what a person and a workspace set
            // up for themselves; this is the product itself:
            // what it is being used for and what it is costing, across every
            // workspace. Once billing lands these are the screens a customer
            // must never reach, so they are not a tab among their tabs but a
            // section of their own, behind the `superadmin` gate on every route.
            'system'   => ['label' => 'app.system',   'icon' => 'fas fa-shield-halved',  'path' => '/system/usage', 'placement' => 'bottom', 'external' => false, 'url_helper' => null],
        ];
    }

    /**
     * The tab groups: the person's, drawn by the settings dialog and by the
     * pages under /account from this one table, and the product's.
     *
     * ⚠️ THE WORKSPACE HAS NO GROUP HERE. Its pages carry `?workspace=`, which
     * a group's fixed paths cannot express — see {@see WorkspaceSection}, and
     * the note on the rail item in items().
     *
     * ⚠️ THE ACCOUNT'S TABS EACH CARRY A `section`, one of {@see sections()},
     * and a `dateline` — the one-line sentence the page shows as an app-bar
     * chip and the settings dialog shows at the head of the pane, so the tab
     * says once, in one place, what it is and whose it is (the lock-icon
     * paragraph five tabs used to open with said the same thing five times).
     * The tabs are listed section by section. That is how the dialog's rail and the
     * account pages' sidebar draw three labelled groups from one walk of the
     * list, and how the two can never disagree about which tab is where.
     */
    public static function groups(): array
    {
        return [
            // ⚠️ THE READER'S OWN, AND IT SPANS EVERY WORKSPACE THEY ARE IN.
            // Each tab here writes a row that belongs to the person —
            // `preferences`, `users`, their own feeds and their own secret
            // address — so none of it changes for anybody else, and none of it
            // depends on which workspace is active. That is the line this
            // group is drawn on: not "personal" as a feeling, but who owns the
            // row.
            //
            // ⚠️ IT USED TO BE THE FIRST HALF OF Settings. Eleven tabs on one
            // bar mixing three owners, held together by a comment saying the
            // bar "reads as widening scope" — which is a mnemonic for whoever
            // wrote it and not a thing a reader sees. Billing is what made it
            // untenable: it is the workspace's, admin-only, and it would
            // have sat one click from somebody's display name.
            'account' => [
                // ── ACCOUNT: who you are, then how you get in ─────────────
                // ⚠️ FIRST, BECAUSE IT IS THE ACCOUNT ITSELF: the name on their
                // work, the address they sign in with, and which workspaces
                // are attached to them.
                'account-profile'        => ['label' => 'profile.title',       'icon' => 'fas fa-user',     'path' => '/account/profile', 'section' => 'account', 'dateline' => 'profile.dateline'],
                // ⚠️ SECOND, BECAUSE IT IS THE SAME SUBJECT ASKED ONE STEP
                // FURTHER. The tab before it says who you are; this one says
                // how you prove it. Separating the two halves of one question
                // was the old bar's doing, and it is undone here.
                'account-security'       => ['label' => 'security.title',      'icon' => 'fas fa-shield-halved', 'path' => '/account/security', 'section' => 'account', 'dateline' => 'security.lead'],
                // ── PREFERENCES: how the product behaves for this reader ──
                // ⚠️ APPEARANCE LEADS, because it is the one tab whose answer
                // is visible on every other screen the reader opens — and,
                // once the theme and the accent land on it, the one they open
                // most. Sliders rather than an eye, so the row reads as
                // distinct places.
                'account-appearance'     => ['label' => 'app.appearance',    'icon' => 'fas fa-sliders',  'path' => '/account/appearance', 'section' => 'preferences', 'dateline' => 'app.appearance_dateline'],
                'account-notifications'  => ['label' => 'app.notifications', 'icon' => 'fas fa-bell',     'path' => '/account/notifications', 'section' => 'preferences', 'dateline' => 'app.notify_yours_alone'],
                // What a new task starts out as — a day, a priority — is a
                // habit rather than a rule about the product.
                'account-new-tasks'      => ['label' => 'app.new_tasks',     'icon' => 'fas fa-circle-plus', 'path' => '/account/new-tasks', 'section' => 'preferences', 'dateline' => 'app.new_tasks_dateline'],
                'account-goals'          => ['label' => 'app.goals',         'icon' => 'fas fa-bullseye', 'path' => '/account/goals', 'section' => 'preferences', 'dateline' => 'app.goal_dateline'],
                // ⚠️ BESIDE GOALS, because it is the same kind of fact: a goal
                // is what this reader is aiming at and this is how long they
                // sit at it. Its icon is a stopwatch rather than a second
                // bullseye — the tab bar reads as a row of distinct places or
                // it reads as nothing.
                'account-focus'          => ['label' => 'app.focus',         'icon' => 'fas fa-stopwatch', 'path' => '/account/focus', 'section' => 'preferences', 'dateline' => 'app.focus_settings_dateline'],
                'account-habits'         => ['label' => 'app.habits',        'icon' => 'fas fa-calendar-check', 'path' => '/account/habits', 'section' => 'preferences', 'dateline' => 'app.habits_settings_dateline'],
                // ── CONNECTIONS: what this account reaches outside ────────
                // Hands out a credential: the addresses THIS reader's own
                // calendar subscribes to, answering with their own access and
                // visible to nobody else.
                'account-calendar-feeds' => ['label' => 'app.calendars',     'icon' => 'fas fa-calendar-days', 'path' => '/account/calendar-feeds', 'section' => 'connections', 'dateline' => 'app.calendars_dateline'],
                // ⚠️ WHOLLY PERSONAL NOW. It used to be two audiences on one
                // tab — this reader's own secret address, and the instance
                // mailbox it hangs off — and the second half left for
                // /system/mailbox. What is here is one address, minted for one
                // person, shown to nobody else.
                'account-email'          => ['label' => 'app.mail_to_task',  'icon' => 'fas fa-envelope', 'path' => '/account/email', 'section' => 'connections', 'dateline' => 'app.mail_dateline'],
            ],
            // ⚠️ NO `settings` GROUP. It held Reminders and nothing else once
            // Teams, AI assist and the workspace's own tab had left for the
            // Collaboration section; Reminders followed them (a page of
            // WorkspaceSection::pages()) and the group went. A tab that decides
            // something for everybody in a workspace belongs in that section.
            // ⚠️ THE PRODUCT'S OWN SCREENS, SUPERADMIN-ONLY AS A GROUP. Every
            // key here is in superadminOnly(), the rail item that owns them is
            // too, and every route under /system carries the `superadmin`
            // middleware — so a customer sees no item, no tab, no search hit
            // and, if they type the URL, a 403. They used to be the last two
            // tabs of Settings, which put "what the product is costing across
            // every workspace" one click from "my display name".
            'system' => [
                // ⚠️ FIRST OF THE GROUP, AND THE ONLY TAB THAT SAYS ANYTHING
                // ABOUT THE OTHER NINE. Ten pages used to live under this
                // prefix with no index between them — a superadmin arrived by
                // rail or bookmark, never a screen that said whether anything
                // below needed them. Not a usage question ({@see system-usage}
                // already answers "is anybody using this product"): whether
                // anything is broken, and whether anything is waiting for a
                // decision. See App\Http\Controllers\SystemOverviewController.
                'system-overview' => ['label' => 'app.system_overview', 'icon' => 'fas fa-gauge-high', 'path' => '/system'],
                // Is the product being used, and by whom — counts across spaces
                // the reader cannot open.
                'system-usage'    => ['label' => 'app.usage',    'icon' => 'fas fa-chart-simple', 'path' => '/system/usage'],
                // What AI assist is costing, workspace by workspace.
                'system-ai-usage' => ['label' => 'app.ai_usage', 'icon' => 'fas fa-coins',        'path' => '/system/ai-usage'],
                // Every account in the product, and the two things a superadmin
                // may do to one. `users.is_active` was read by four gates and
                // written by no request at all until this page existed.
                'system-users'   => ['label' => 'app.system_users', 'icon' => 'fas fa-users-gear', 'path' => '/system/users'],
                // Who has asked to pay nothing because of what they are, and
                // the proof they sent. See App\Services\NonprofitWaivers.
                'system-non-profits' => ['label' => 'app.system_nonprofits', 'icon' => 'fas fa-hand-holding-heart', 'path' => '/system/non-profits'],
                // Boards an erasure left behind: reachable by nobody, listed
                // nowhere else, and invisible by construction — the bin is
                // drawn from the boards a reader can reach, and nobody can
                // reach these. See App\Services\OrphanedSpaces.
                'system-spaces'   => ['label' => 'app.system_spaces', 'icon' => 'fas fa-ghost', 'path' => '/system/spaces'],
                // The same question one floor up: a workspace nobody is in,
                // which nobody can wind up either — every route that would
                // carries `tenant.admin` and there is no admin left.
                'system-workspaces' => ['label' => 'app.system_workspaces', 'icon' => 'fas fa-building-circle-xmark', 'path' => '/system/workspaces'],
                // The one mailbox forwarded mail arrives in, for everybody.
                'system-mailbox'  => ['label' => 'app.system_mailbox', 'icon' => 'fas fa-inbox',  'path' => '/system/mailbox'],
                // What just went wrong, without a shell.
                'system-log'      => ['label' => 'app.system_log',     'icon' => 'fas fa-file-lines', 'path' => '/system/log'],
                // ⚠️ AND WHAT WE DID, WHICH IS THE OTHER HALF OF THE TAB ABOVE
                // AND NOT THE SAME QUESTION. The log is what the product did to
                // itself; this is what a superadmin did to somebody else's
                // account, board or company — nine verbs across this section
                // that were irreversible and unrecorded, including emptying the
                // log itself. Last, because it is read after the fact.
                'system-audit'    => ['label' => 'app.system_audit',   'icon' => 'fas fa-clipboard-list', 'path' => '/system/audit'],
                // Bug reports from signed-in people — before Jobs, after Audit.
                'system-bugs'     => ['label' => 'app.system_bugs',    'icon' => 'fas fa-bug', 'path' => '/system/bugs'],
                // ⚠️ AND WHETHER THE BACKGROUND HALF IS RUNNING AT ALL, which
                // neither of the two tabs above can answer: a scheduler that
                // stopped writes nothing to the Log and does nothing worth
                // auditing. Twelve commands run nightly.
                'system-jobs'     => ['label' => 'app.system_jobs',    'icon' => 'fas fa-gears', 'path' => '/system/jobs'],
                // Signed-in installs of each app, and which build they run.
                'system-apps-desktop' => ['label' => 'app.system_apps_desktop', 'icon' => 'fas fa-desktop', 'path' => '/system/apps/desktop'],
                'system-apps-mobile'  => ['label' => 'app.system_apps_mobile',  'icon' => 'fas fa-mobile-screen', 'path' => '/system/apps/mobile'],
            ],
        ];
    }

    /**
     * The three groups the account's tabs are drawn under, in order, as
     * translation KEYS — by the settings dialog's rail and by the sidebar of
     * the pages under /account, from the `section` each tab in groups()
     * carries.
     *
     * ⚠️ THE GROUPING IS WHO OWNS THE ANSWER, not a feeling: who you are and
     * how you get in; how the product behaves for you; what it connects to
     * outside. Nine tabs under one word read as a pile.
     *
     * @return array<string, string>
     */
    public static function sections(): array
    {
        return [
            'account'     => 'app.account',
            'preferences' => 'app.preferences',
            'connections' => 'app.connections',
        ];
    }

    /**
     * ⚠️ THE USAGE TAB IS SUPERADMIN-ONLY, and no module permission could say
     * so: superadmins hold every grant without being given one, so keying it to
     * `module_tasks` would offer it to every editor on the instance.
     *
     * It is the one screen here that counts across spaces its reader cannot
     * open — the point being to answer "is the product being used", which an
     * access-scoped answer cannot. Presentation only, as ever: the route
     * carries the `superadmin` middleware.
     *
     * @return string[]
     */
    public static function superadminOnly(): array
    {
        return ['system', 'system-overview', 'system-usage', 'system-ai-usage', 'system-users', 'system-non-profits', 'system-spaces', 'system-workspaces', 'system-mailbox', 'system-log', 'system-audit', 'system-bugs', 'system-jobs', 'system-apps-desktop', 'system-apps-mobile'];
    }

    /**
     * ⚠️ EMPTY, AND DELIBERATELY SO. It held the Settings rail item and its one
     * tab, and gating them as a group was the shape `/system` proves out. Both
     * are gone: Reminders is a page of the Collaboration section now
     * ({@see WorkspaceSection}), whose routes carry `tenant.admin` themselves —
     * and the answer follows the ACTIVE workspace, because `tenant_users.role`
     * does; see App\Support\Tenancy\TenantRole.
     *
     * ⚠️ COLLABORATION IS NOT LISTED, AND THE REASON IS THE ONE PAGE IN IT THAT
     * IS NOT ABOUT A WORKSPACE. Starting one is gated on `auth` alone — a
     * member of somebody else's company wanting a company of their own is
     * precisely who it is for — and it lives under `/workspace`, which is the
     * path the item points at. Hiding the item hid that page from the only
     * person who needed it. `WorkspaceController::show()` hands a member
     * straight to it, the sub-nav draws no tab for them, and every route that
     * acts ON a workspace still refuses: the item is offered, and nothing
     * behind it is.
     *
     * Kept as a method because {@see ModuleNavigation::permitted()} asks, and
     * because a host with an admin-only rail item of its own overrides it.
     *
     * @return string[]
     */
    public static function adminOnly(): array
    {
        return [];
    }

    /**
     * ⚠️ THE PERSONAL SPACE (`mine`) IS EDIT-ONLY, and this is why it is listed
     * here rather than drawn for everybody. It is made on first use, and
     * TaskSpaceService refuses to make one for an admin who cannot write in
     * the module — so for a view-only reader the rail item would be a link
     * that bounces. Home is not edit-only: it only reads.
     *
     * @return array<string, string>
     */
    public static function editOnly(): array
    {
        return ['mine'];
    }

    /**
     * Which full-screen section a request path belongs to, if any.
     *
     * ⚠️ WHAT MAKES THE SECTION SHELL THE DEFAULT RATHER THAN AN OPT-IN.
     * app/layouts/admin.blade.php used to draw the section shell only for a
     * view that passed `['sectionNav' => …]` in its @extends, and 23 views
     * did — so the 24th, added under /workspace or /system without the
     * parameter, came back with the rail, the settings dialog and quick add
     * over an administrative page: the accidental open the whole section
     * layout exists to remove, failing OPEN. The layout now asks this, from
     * the same prefix table that lights the rail, and the parameter is an
     * override rather than a thing to remember.
     *
     * @param string $requestPath Path, with or without a query string.
     * @return string|null 'workspace', 'system' or 'account' — null for the work surface.
     */
    public static function sectionFor(string $requestPath): ?string
    {
        $sidebar = static::resolve($requestPath)['sidebar'];

        return in_array($sidebar, ['workspace', 'system', 'account'], true) ? $sidebar : null;
    }

    /**
     * ⚠️ Order is load-bearing. '/' matches a space id, a space's
     * settings page AND every named page above it, so the named ones must come
     * first or /mine would resolve to a space.
     *
     * ⚠️ '/' itself is NOT in this table: the base class answers the bare
     * prefix with rootPage(), which is Home.
     */
    protected static function pagePrefixes(): array
    {
        return [
            // ⚠️ ONE BOARD, ABOVE THE LIST IT BELONGS TO, AND THE TRAILING
            // SLASH IS THE WHOLE DISTINCTION. A board is `/spaces/13-marketing`
            // since it left the root, and `'/spaces'` is a prefix of that — so
            // without this row every board resolved to the LIST. Both light the
            // same rail item ({@see pageToSidebar()}), which is exactly why the
            // regression would have drawn correctly and been invisible.
            //
            // `resolve()` rtrims the path, so `/spaces/` itself arrives as
            // `/spaces` and never reaches this row.
            '/spaces/'  => 'space',
            '/spaces'   => 'spaces',
            '/mine'     => 'mine',
            // ⚠️ ABOVE '/', a literal — a bare rail item, no children to
            // shadow.
            '/notes'    => 'notes',
            // ⚠️ The longer settings path first: '/settings' is a prefix
            // of it, and first match wins, so the order here is what decides
            // which tab lights up.
            // ⚠️ ABOVE '/settings', like every sibling here: that one is a
            // PREFIX of this and first match wins. Without this line
            // /account/profile resolved to the group's own path and lit the
            // Teams tab — the page rendered perfectly and the bar said you were
            // somewhere else, which no test that renders the page can see.
            // The system section: its own prefix, nothing else's.
            '/system/ai-usage' => 'system-ai-usage',
            '/system/usage' => 'system-usage',
            '/system/users' => 'system-users',
            '/system/non-profits' => 'system-non-profits',
            '/system/spaces' => 'system-spaces',
            // ⚠️ A PREFIX, SO IT COVERS `/system/workspaces/picker` TOO — the
            // Usage page's own JSON endpoint, which draws no navigation at
            // all and so cannot be lit by the wrong item. Said here because
            // the next thing added under this path will be a page, and a
            // page inheriting this row silently is the failure every other
            // comment in this table describes.
            '/system/workspaces' => 'system-workspaces',
            '/system/mailbox' => 'system-mailbox',
            '/system/log' => 'system-log',
            '/system/audit' => 'system-audit',
            '/system/bugs' => 'system-bugs',
            '/system/jobs' => 'system-jobs',
            '/system/apps/desktop' => 'system-apps-desktop',
            '/system/apps/mobile' => 'system-apps-mobile',
            // ⚠️ LAST OF THE SYSTEM BLOCK, AND IT HAS TO BE. `/system` is a
            // prefix of every row above it — `/system/jobs` starts with
            // `/system` too — so first-match-wins means this row would
            // swallow the whole section if it came before them. It is the
            // catch-all for the bare landing page and nothing else, on the
            // same rule '/account' and '/settings' state for their own
            // sections below.
            '/system' => 'system-overview',
            '/account/profile' => 'account-profile',
            // ⚠️ THE DEFAULT-WORKSPACE POST, which is drawn on the Account
            // tab and belongs to it. It is not under `/account/profile` because
            // it is not part of that FORM — the rule `/account/timezone` and
            // `/account/language` already follow — and without a row of its own
            // it falls through to the catch-all and lights whatever that names.
            '/account/workspaces' => 'account-profile',
            '/account/security' => 'account-security',
            '/account/notifications' => 'account-notifications',
            '/account/new-tasks' => 'account-new-tasks',
            // ⚠️ A PREFIX, so `/workspace/people`, `/workspace/danger`
            // and every `/workspace/{tenant}/…` write light the rail item
            // they post from. The section draws its own sub-nav, so there is
            // one key here for all three pages rather than one per page.
            //
            // ⚠️ ABOVE THE CATCH-ALL, like every literal path in this table.
            // Without a row of its own /workspace falls through to '/' and
            // lights SPACES — the page draws itself correctly and the rail says
            // the reader is somewhere else, which is a wiring failure no
            // assertion about the page's own content can see.
            '/workspace' => 'workspace',
            '/account/goals' => 'account-goals',
            // Above '/settings' for the reason every sibling here is:
            // that one is a prefix of this and first match wins.
            '/account/focus' => 'account-focus',
            '/account/habits' => 'account-habits',
            '/account/appearance' => 'account-appearance',
            // Above '/settings' for the reason every literal here is:
            // that one is a prefix of this and first match wins. A prefix, so
            // `/account/email/regenerate` lights the same tab it posts
            // from — nothing else lives under this path.
            '/account/email' => 'account-email',
            '/account/calendar-feeds' => 'account-calendar-feeds',
            // ⚠️ THE CALENDAR TAB'S OTHER TWO PATHS. Both are endpoints rather
            // than pages — Google's consent comes back to one of them — and
            // without a row of their own they fell through to the catch-all and
            // lit whatever that names. They belong to the tab they post from.
            '/account/google-calendar' => 'account-calendar-feeds',
            '/account/calendar-subscriptions' => 'account-calendar-feeds',
            // Device tokens hang off Security: they are another way in, and
            // that is the tab that lists the others.
            '/account/devices' => 'account-security',
            // ⚠️ THE ACCOUNT CATCH-ALL, LAST OF ITS BLOCK, exactly as
            // '/settings' is of the next. Anything added under /account
            // tomorrow lights the section rather than falling through to '/'
            // and lighting SPACES — the wiring failure this table's own
            // comments describe twice, where the page draws correctly and the
            // rail says the reader is somewhere else.
            '/account' => 'account-profile',
            // ⚠️ THE OLD SETTINGS ROOT, which still redirects into the section.
            // There is no settings group to light; the section is where it
            // lands, so that is what lights. A PREFIX, so the old tab paths
            // under it — /settings/teams, /settings/ai, /settings/reminders,
            // all redirects too — answer the same from this one row; the
            // three literal rows they used to have were dead.
            '/settings' => 'workspace',
            // ⚠️ ABOVE THE CATCH-ALL, like every literal path here. Without a
            // row of its own /tasks/focus falls through to '/' and lights
            // SPACES — the page draws itself correctly and the rail says the
            // reader is somewhere else, which is a wiring failure that breaks
            // no assertion about the page's own content.
            '/focus'    => 'focus',
            '/stats'    => 'stats',
            '/guide'    => 'guide',
            '/habits'   => 'habits',
            // ⚠️ ABOVE THE CATCH-ALL, like every literal here, and it is a
            // PREFIX like the rest — `/activity/unseen`, the rail's own badge
            // request, resolves to the same item rather than falling through
            // to '/' and lighting Spaces. The page pages through ITSELF now
            // (`/activity?cursor=`, an Inertia partial reload); the
            // `/activity/rows` endpoint this note used to name is gone.
            '/activity' => 'activity',
            // ⚠️ THE PLANNER LIGHTS ITSELF NOW. It lit `mine` for as long as it
            // had no rail slot — a page with no row here falls through to
            // '/' and lights SPACES, the wiring failure the comment above
            // /tasks/focus describes — and `mine` was the least-wrong of the
            // keys that existed. The slot is promoted (see items()), so the
            // alias of necessity is gone.
            //
            // ⚠️ A PREFIX, WHICH IS WHAT MAKES THE DAY STEPPER LIGHT IT TOO.
            // Every link on that page is `/tasks/plan?day=…`; the match is made
            // against the path, so the query string is not in the question at
            // all — and `/tasks/plan` is not a prefix of any other route here,
            // so nothing else can be caught by it. Above '/' like every
            // literal path in this table.
            '/plan'     => 'plan',
            '/search'   => 'search',
            '/trash'    => 'trash',
            // /items/{id} and anything else inside a board: all of them light
            // Spaces. The board's own paths are matched above now that they are
            // under `/spaces/` rather than at the root.
            '/'         => 'space',
        ];
    }

    protected static function pageToSidebar(): array
    {
        return [
            'home'     => 'home',
            'spaces'   => 'spaces',
            'space'    => 'spaces',
            'mine'     => 'mine',
            'notes'    => 'notes',
            'plan'     => 'plan',
            'stats'    => 'stats',
            'guide'    => 'guide',
            'habits'   => 'habits',
            'activity' => 'activity',
            'focus'    => 'focus',
            'account-profile'       => 'account',
            'account-security'      => 'account',
            'workspace'           => 'workspace',
            'account-notifications' => 'account',
            'account-new-tasks'     => 'account',
            'account-goals'         => 'account',
            'account-focus'         => 'account',
            'account-habits'        => 'account',
            'account-appearance'    => 'account',
            'account-email'         => 'account',
            'account-calendar-feeds' => 'account',
            'system-overview'        => 'system',
            'system-usage'           => 'system',
            'system-ai-usage'        => 'system',
            'system-users'          => 'system',
            'system-non-profits' => 'system',
            'system-spaces' => 'system',
            'system-workspaces' => 'system',
            'system-mailbox'         => 'system',
            'system-log'             => 'system',
            'system-audit'           => 'system',
            'system-bugs'            => 'system',
            'system-jobs'            => 'system',
            'system-apps-desktop'    => 'system',
            'system-apps-mobile'     => 'system',
            'search'   => 'search',
            'trash'    => 'trash',
        ];
    }

    protected static function pageToGroup(): array
    {
        return [
            'account-profile'       => 'account',
            'account-security'      => 'account',
            'account-notifications' => 'account',
            'account-new-tasks'     => 'account',
            'account-goals'         => 'account',
            'account-focus'         => 'account',
            'account-habits'        => 'account',
            'account-appearance'    => 'account',
            'account-email'         => 'account',
            'account-calendar-feeds' => 'account',
            'system-overview'        => 'system',
            'system-usage'           => 'system',
            'system-ai-usage'        => 'system',
            'system-users'          => 'system',
            'system-non-profits' => 'system',
            'system-spaces' => 'system',
            'system-workspaces' => 'system',
            'system-mailbox'         => 'system',
            'system-log'             => 'system',
            'system-audit'           => 'system',
            'system-bugs'            => 'system',
            'system-jobs'            => 'system',
            'system-apps-desktop'    => 'system',
            'system-apps-mobile'     => 'system',
        ];
    }
}
