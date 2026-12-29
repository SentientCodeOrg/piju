/**
 * A `chrome` prop as App\Services\Chrome builds it for a superadmin in two
 * workspaces, on a page that narrows — every branch of the shape populated,
 * so a component test can pick the part it needs.
 *
 * ⚠️ SHAPED BY `types.ts`, NOT BY WHAT A TEST HAPPENS TO WANT. A field added
 * to the contract is added here; a component that reads a field the fixture
 * lacks fails to type-check, which is the point.
 */

import type { QuickAddLabels, QuickWords } from '@piju/ui/components/app/quickAdd/quickAddView';
import type { SettingsDialogBlob } from '../../settings/Dialog';
import type { ChromeConfirmEmailDialog, ChromeLink, ChromeProps } from '../types';

function link(key: string, label: string, icon: string, href: string, inertia = false): ChromeLink {
  return { key, label, icon, href, inertia, external: false, badge: null };
}

/**
 * The quick-add box's seventy-three words, each spelt as its own member name.
 *
 * ⚠️ NOT THE REAL ENGLISH, DELIBERATELY. What the words SAY is
 * `Tests\Feature\QuickAddLabelsAgreeTest`'s question, asked against
 * `lang/en/app.php` in PHP; asking it again here would be a second English
 * table to keep in step. What a browser test cares about is which member a
 * sentence was composed from — so a case that reads back `pickDate` is reading
 * the member, not a translation.
 *
 * ⚠️ AND IT LIVES HERE RATHER THAN IN ONE SUITE, because two now need it:
 * `quickAddStore.test.ts` drives the store with it, and `chromeFixture()` below
 * has to carry a bundle at all now that `ChromeDialogs.quickAdd` is required —
 * round 4b-ii dropped the `?` when `Chrome::dialogs()` started sending the key.
 * One list, or the day a word is added the two disagree about what a complete
 * vocabulary is and neither says so.
 */
export function quickAddLabelsFixture(): QuickAddLabels {
  const names = [
    'title', 'titleMany', 'removeLine', 'placeholder', 'placeholderTasks', 'filesHint', 'clear', 'close',
    'notePlaceholder', 'note', 'addTask', 'addTasks', 'submitKeys',
    'pickDate', 'pickPriority', 'pickLabel', 'pickSection', 'pickBoard',
    'pickFilter', 'boardNoMatch', 'clearPriority', 'noLabels', 'noSections',
    'quickToday', 'quickTonight', 'quickTomorrow', 'quickInAWeek',
    'previousMonth', 'thisMonth', 'nextMonth',
    'dueTime', 'duration', 'repeat', 'clearDate', 'clearTime',
    'dropLead', 'dropLimit',
    'filesNone', 'saveFailed', 'undo', 'undone', 'undoFailed', 'openTask',
    'vocabularyFailed', 'repeatUnavailable', 'boardsFailed', 'useNoteLine',
    'noName', 'nameInNote', 'noWritableSpace', 'pasteSplit', 'uploading',
    'uploadingCount', 'saved', 'uploadPartial', 'remove', 'createLabel',
    'labels', 'sectionDone', 'split', 'splitStopped', 'splitDone',
    'assigneeDropped', 'sectionDropped', 'labelDropped',
    'repeatDaily', 'repeatWeekly', 'repeatMonthly', 'repeatYearly',
    'repeatWeekdays', 'repeatNone',
    'priorityUrgent', 'priorityHigh', 'priorityMedium', 'priorityLow',
    'durationUnitHour', 'durationUnitMinute',
    'suggestionsHeading', 'keepText', 'reminderChip',
  ];
  const held: Record<string, string> = {};

  names.forEach((name) => {
    held[name] = name;
  });

  // The sentences a suite reads back carry their own placeholders, exactly as
  // `lang/en/app.php` holds them — a member name alone would make a case that
  // checks interpolation pass without interpolating anything.
  held.saved = 'Added to :board.';
  held.splitDone = 'Filed :count tasks in :board.';
  held.splitStopped = 'Filed :count of :total. :error';
  held.split = 'Add as description instead';
  held.addTasks = 'Add :count tasks';
  held.uploadingCount = 'Uploading :done of :total…';
  held.uploadPartial = ':failed of :total could not be added.';
  held.assigneeDropped = ':name is not available on :board.';
  held.reminderChip = 'Remind :when';

  return held as unknown as QuickAddLabels;
}

/**
 * `app.quick_add_words`, cut to the entries a browser case actually matches on.
 *
 * ⚠️ THE SPELLINGS ARE `lang/en/app.php`'s OWN, PIPES AND ALL (`:6129-6149`).
 * An earlier draft carried the singulars alone, and "every 2 weeks" then parsed
 * to no rule at all — the harness, not the store, deciding that the one
 * sentence the repeat readout exists for could not be written.
 */
export function quickAddWordsFixture(): QuickWords {
  return {
    today: 'today',
    tomorrow: 'tomorrow|tmrw',
    every: 'every|each',
    day: 'day|days',
    week: 'week|weeks',
    month: 'month|months',
    year: 'year|years',
    weekday: 'weekday|weekdays',
  };
}

export function chromeFixture(overrides: Partial<ChromeProps> = {}): ChromeProps {
  const rail: ChromeProps['rail'] = {
    primary: [
      link('search', 'Search', 'fas fa-magnifying-glass', '/search'),
      link('home', 'Home', 'fas fa-house', '/'),
      link('mine', 'My tasks', 'fas fa-user', '/mine'),
      link('plan', 'Plan my day', 'fas fa-hourglass-half', '/plan'),
      link('focus', 'Focus', 'fas fa-circle-dot', '/focus'),
      link('spaces', 'Spaces', 'fas fa-table-columns', '/spaces'),
      link('stats', 'Stats', 'fas fa-chart-line', '/stats'),
      link('habits', 'Habits', 'fas fa-fire-flame-curved', '/habits', true),
      {
        ...link('activity', 'Activity', 'fas fa-wave-square', '/activity'),
        badge: { url: '/activity/unseen', title: 'New since you last looked: :count' },
      },
    ],
    more: [],
    bottom: [
      link('trash', 'Trash', 'fas fa-trash-can', '/trash', true),
      link('account', 'Account', 'fas fa-circle-user', '/account/profile'),
      link('workspace', 'Collaboration', 'fas fa-building', '/workspace'),
      link('system', 'System', 'fas fa-shield-halved', '/system/usage'),
    ],
    pins: [
      {
        id: 13,
        name: 'Marketing site',
        workspace: 'Alpha Org',
        url: '/spaces/13-marketing-site',
        icon: 'fas fa-star',
        emoji: '',
        image: '',
        color: '#123456',
        inertia: false,
        unpinUrl: '/spaces/13/pin',
      },
      {
        id: 2,
        name: 'Product',
        workspace: 'Beta Org',
        url: '/spaces/2-product',
        icon: '',
        emoji: '🚀',
        image: '',
        color: null,
        inertia: false,
        unpinUrl: '/spaces/2/pin',
      },
    ],
    lens: {
      label: 'Showing',
      said: 'Alpha Org',
      tooltip: 'Showing: Alpha Org',
      image: null,
      narrowed: true,
      workspace: 1,
      options: [
        { id: null, name: 'All workspaces', href: '/spaces?workspace=all', image: null, current: false },
        { id: 1, name: 'Alpha Org', href: '/spaces?workspace=1', image: null, current: true },
        { id: 2, name: 'Beta Org', href: '/spaces?workspace=2', image: '/marks/beta.png', current: false },
      ],
    },
    reorderUrl: '/spaces/pins/reorder',
    labels: {
      collapse: 'Collapse sidebar',
      expand: 'Expand sidebar',
      more: 'More',
      pinned: 'Pinned',
      pinnedEmpty: 'Pin a space from its header and it will show up here.',
      unpin: 'Take this space out of the sidebar',
      reorderHint: 'Drag, or Alt + ↑ ↓, to reorder',
      saveFailed: 'Could not save',
    },
  };

  return {
    active: { sidebar: 'spaces', page: 'spaces' },
    brand: { wide: '/assets/img/logo.svg', square: '', href: '/', label: 'PiJu' },
    rail,
    bottom: {
      primary: [rail.primary[1]!, rail.primary[2]!, rail.primary[3]!, rail.primary[5]!],
      add: null,
      sheet: [
        { type: 'link', link: rail.primary[0]! },
        { type: 'link', link: rail.primary[4]! },
        { type: 'link', link: rail.primary[6]! },
        { type: 'link', link: rail.primary[7]! },
        { type: 'link', link: rail.bottom[0]! },
        { type: 'header', label: 'Account' },
        { type: 'link', link: link('account-profile', 'Profile', 'fas fa-user', '/account/profile') },
        { type: 'link', link: link('account-security', 'Security', 'fas fa-shield-halved', '/account/security') },
        { type: 'divider' },
        { type: 'link', link: rail.bottom[2]! },
        { type: 'header', label: 'System' },
        { type: 'link', link: link('system-usage', 'Usage', 'fas fa-chart-simple', '/system/usage') },
        { type: 'link', link: link('system-users', 'Users', 'fas fa-users-gear', '/system/users', true) },
        { type: 'divider' },
      ],
      labels: { more: 'More', close: 'Close' },
    },
    section: null,
    bar: { subnav: [] },
    user: {
      name: 'Root Person',
      initials: 'RP',
      photo: null,
      // ⚠️ A LONE PERSONAL ADMIN, THE COMMONEST SHAPE — `Chrome::workspace()`'s
      // own precedence: nobody else in `tenant_users` yet, so `team` is the
      // workspace's own settings rather than a roster link or an invite.
      // A test that wants the multi-member or no-workspace shape overrides
      // this field.
      workspace: {
        planLabel: 'Individual',
        team: { href: 'http://piju.test/workspace', inertia: true, label: 'Workspace settings', icon: 'fas fa-gear' },
      },
      locales: [
        { code: 'en', name: 'English', current: true },
        { code: 'it', name: 'Italiano', current: false },
      ],
      themes: [
        { value: 'system', label: 'System', current: true },
        { value: 'light', label: 'Light', current: false },
        { value: 'dark', label: 'Dark', current: false },
      ],
      labels: {
        account: 'Account',
        profile: 'Profile',
        security: 'Security',
        appearance: 'Appearance',
        language: 'English',
        theme: 'Theme',
        signOut: 'Sign out',
      },
      urls: {
        profile: { href: 'http://piju.test/account/profile', inertia: false },
        security: { href: 'http://piju.test/account/security', inertia: false },
        appearance: { href: 'http://piju.test/account/appearance', inertia: false },
        language: 'http://piju.test/account/language',
        theme: 'http://piju.test/account/appearance/theme',
        logout: 'http://piju.test/logout',
      },
      csrf: 'token-123',
    },
    footer: { name: 'PiJu', year: '2026', holder: 'Sentient Code', website: 'https://sentientcode.org' },
    banner: null,
    confirmEmail: null,
    // Empty and not auto: `TimezoneBanner` draws nothing for this default
    // fixture (`learn-timezone.js`'s own case), so existing chrome tests that
    // never mention time zones see no new behaviour.
    timezone: { stored: '', auto: false },
    // ⚠️ POPULATED, NOT NULL, BECAUSE A SIGNED-IN PAGE ALWAYS CARRIES IT.
    // `Shell.tsx` hands this to `BlockRepeatDialogHost`, which publishes
    // `window.TasksBlockRepeat.ask` only while it is non-null — so a fixture
    // defaulting to null would quietly make every shell test a page where the
    // ⋯ panel offers no repeat editor, which is the GUEST shape rather than
    // the ordinary one. A test that wants the guest shape passes
    // `{ dialogs: null }`. The words are `lang/en/app.php`'s, as
    // `App\Services\BlockRepeatChrome::labels()` resolves them.
    dialogs: {
      blockRepeat: {
        repeat: 'Repeat',
        repeatDaily: 'Every day',
        repeatWeekly: 'Every week',
        repeatMonthly: 'Every month',
        repeatYearly: 'Every year',
        repeatEvery: 'Every',
        repeatOnDays: 'On these days',
        repeatEndsOn: 'Until',
        repeatEndsNever: 'Never',
      },
      // ⚠️ POPULATED FOR THE SAME REASON, AND WITH THE SAME CONSEQUENCE ONE
      // STEP FURTHER ALONG. `Shell.tsx` hands this to `SearchOverlayHost`,
      // which is what makes `window.TasksSearchModal.open()` answer `true` at
      // all — a fixture defaulting to null would make every shell test a page
      // where the rail's Search row navigates instead of opening the box.
      // The words are `lang/en/app.php`'s, as
      // `App\Services\SearchChrome::labels()` resolves them.
      search: {
        labels: {
          search: 'Search',
          searchPlaceholder: 'Search tasks, notes and files…',
          searchFilters: 'Narrow the search',
          searchKindTasks: 'Tasks',
          searchKindNotes: 'Notes',
          searchKindFiles: 'Files',
          searchKindOffPerson: 'A note and a file have no assignee — clear the person to search them',
          assignee: 'Assignee',
          anyAssignee: 'Anyone',
          searchPickMe: 'Me',
          searchPickUnassigned: 'Nobody',
          searchPickNoPeople: 'No colleagues to choose from — the spaces you can see have no other members.',
          space: 'Space',
          anySpace: 'Any space',
          searchPickNoSpaces: 'No spaces to choose from.',
          searchPickFilter: 'Type to narrow this list…',
          searchPrompt: 'Type something to search the tasks, notes and files in every space you can see.',
          noResults: 'Nothing matches “:term”.',
          noResultsNarrowed: 'Nothing matches “:term” with these filters.',
          noResultsTrash: 'It may have been deleted — look in the bin',
          resultsCapped: 'showing the first :limit',
          searchAdvanced: 'Advanced search',
          searchAdvancedHint: 'Filter by space, assignee, priority, dates and more',
          close: 'Close',
          paletteGoTo: 'Go to',
          paletteDo: 'Do',
          paletteNewTask: 'New task',
          paletteNewNote: 'New note',
          paletteHome: 'Home',
          paletteMine: 'My tasks',
          palettePlan: 'Plan',
          paletteHeld: 'Snoozed and someday',
          paletteSettings: 'Settings',
          paletteTheme: 'Switch theme',
        },
        maxLength: 120,
        urls: {
          trash: '/trash',
          search: '/search',
          go: {
            home: { href: '/', inertia: true },
            mine: { href: '/mine', inertia: true },
            plan: { href: '/plan', inertia: true },
            held: { href: '/mine?held=only', inertia: true },
            settings: { href: '/account/profile', inertia: true },
            newNote: { href: '/notes?new=1', inertia: true },
          },
        },
      },
      // ⚠️ POPULATED FOR THE TWO REASONS ABOVE AND A THIRD OF ITS OWN.
      // `Shell.tsx` hands this to `QuickAddHost`, which is what makes
      // `window.TasksQuickAdd.open()` open anything — a fixture defaulting to
      // null would make every shell test a page where the app bar's ✚ and the
      // `q` key do nothing, which is the SECTION-PAGE shape rather than the
      // ordinary one. The third reason is `quickWords`: without it every sigil
      // stops matching and nothing says so, which is the whole argument for it
      // riding on this prop at all. See `App\Services\QuickAddChrome`.
      quickAdd: {
        labels: quickAddLabelsFixture(),
        quickWords: quickAddWordsFixture(),
      },
    },
    ...overrides,
  };
}

/**
 * The dialog behind the "Confirm your email address" strip, as
 * `App\Services\Auth\ConfirmEmailDialog::props()` builds it.
 */
export function confirmEmailDialogFixture(
  over: Partial<ChromeConfirmEmailDialog> = {}
): ChromeConfirmEmailDialog {
  return {
    title: 'Confirm your email address',
    body: 'We sent a link to dev@piju.test.',
    email: 'dev@piju.test',
    resendLabel: 'Send another link',
    resendAction: '/account/confirm-email/resend',
    changeLead: 'Typed the wrong address?',
    emailLabel: 'Email',
    sendLabel: 'Send it there',
    sendAction: '/account/confirm-email/address',
    closeLabel: 'Close',
    failed: 'That did not reach us.',
    ...over,
  };
}

/** The same reader on a system screen: no rail, no bottom bar, the section's sidebar and its tabs. */
export function systemChromeFixture(): ChromeProps {
  const tabs = [
    ['system-usage', 'Usage', 'fas fa-chart-simple', '/system/usage', false],
    ['system-users', 'Users', 'fas fa-users-gear', '/system/users', true],
    ['system-audit', 'Audit', 'fas fa-clipboard-list', '/system/audit', true],
    ['system-log', 'Log', 'fas fa-file-lines', '/system/log', false],
  ] as const;

  return chromeFixture({
    active: { sidebar: 'system', page: 'system-users' },
    rail: null,
    bottom: null,
    section: {
      key: 'system',
      title: 'System',
      icon: 'fas fa-shield-halved',
      backLabel: 'Back to your work',
      backHref: 'http://piju.test/',
      rows: [
        {
          label: null,
          items: tabs.map(([key, label, icon, href, inertia]) => ({
            key,
            id: `system-page-${key}`,
            href: `http://piju.test${href}`,
            label,
            icon,
            inertia,
          })),
        },
      ],
      foot: null,
      // The system section has one answer; only the workspace section picks.
      picker: null,
    },
    bar: {
      subnav: tabs.map(([key, label, icon, href, inertia]) => ({
        key,
        label,
        icon,
        href,
        inertia,
      })),
    },
  });
}

/**
 * The `settings` prop `HandleInertiaRequests::share()` puts on every Inertia
 * visit — `App\Services\SettingsDialog::props()`'s own shape, which
 * `Dialog.tsx` declares and this imports rather than restating.
 *
 * ⚠️ TWO TABS, NOT NINE. The shell's own tests care that a blob reaches the
 * host and the capture listener at all; which nine tabs a particular reader
 * is permitted is `SettingsDialogPropsTest`'s question, on the PHP side where
 * the filtering happens.
 */
export function settingsFixture(overrides: Partial<SettingsDialogBlob> = {}): SettingsDialogBlob {
  return {
    sections: [{ key: 'account', label: 'Account' }],
    tabs: [
      {
        key: 'account-profile',
        section: 'account',
        label: 'Profile',
        icon: 'fas fa-user',
        title: 'Profile',
        dateline: 'Member since 2024',
        path: '/account/profile',
      },
      {
        key: 'account-security',
        section: 'account',
        label: 'Security',
        icon: 'fas fa-shield-halved',
        title: 'Security',
        dateline: '',
        path: '/account/security',
      },
    ],
    index: [],
    labels: {
      searchLabel: 'Search settings',
      searchPlaceholder: 'Search settings',
      noHits: 'Nothing for “:term”.',
      close: 'Close',
      openInPage: 'Open in page',
      loading: 'Loading…',
      failed: 'Could not load this tab.',
      retry: 'Retry',
      back: 'Back',
      unavailable: 'Not available yet.',
    },
    ...overrides,
  };
}
