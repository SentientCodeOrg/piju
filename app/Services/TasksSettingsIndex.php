<?php

namespace App\Services;

/**
 * What is settable in this product, and where it lives.
 *
 * The settings modal's search box reads this. Nine tabs is more than anybody
 * holds in their head, and the tab a setting sits on is an editorial decision
 * rather than an obvious one — "how loud is this thing" is under Notifications,
 * "when does it nag me" is under Reminders, and knowing which is which is
 * exactly the knowledge somebody looking for a switch does not have.
 *
 * ⚠️ PURE PHP AND KEYS, NOT WORDS — the rule {@see TasksNavigation} states.
 * There is no container here and no `__()`; `label` and `hint` are translation
 * KEYS, resolved by whoever draws them. That is also what makes the table
 * testable by `require`-ing the lang array, which is the only way to catch a
 * key that has been renamed out from under it: a missing key returns itself,
 * which is truthy, so a search hit reading "app.notify_quiet" is what a
 * silent break looks like.
 *
 * ⚠️ THE HINT IS INDEXED, NOT SHOWN. Every entry's hint is the sentence
 * already written under that setting, and searching it is most of the value
 * here — nobody types "grace", they type "days off", which is in the hint and
 * in no heading. The hit still shows the label.
 *
 * ⚠️ AN ANCHOR IS A PROMISE ABOUT THE MARKUP. Each `anchor` is an `id` in that
 * tab's body partial, and the modal scrolls to it after loading the tab; an
 * entry whose anchor does not exist still opens the right tab, at the top.
 * TasksSettingsIndexTest holds both halves to it.
 *
 * ⚠️ AN ENTRY NAMES A TAB OR A PAGE. A `tab` is one of the dialog's own, the
 * person's; a `page` is a URL of the Collaboration section, the workspace's,
 * which the dialog cannot show and so navigates to. The search box is the one
 * place somebody who does not know where a setting lives can ask, and "seats",
 * "plan" and "reminders" all live on pages — a box that could only answer with
 * tabs told them there was no such setting. A page entry carries a `gate`, the
 * modal's word for who may be offered it; `admin` means whoever runs the
 * active workspace, the question `tenant.admin` asks of the route.
 */
class TasksSettingsIndex
{
    /**
     * Every indexed setting this product ships, in tab order.
     *
     * ⚠️ `protected`, AND READ THROUGH {@see entries()} EVERYWHERE. A host that
     * adds settings of its own — a standalone product with a Billing tab, say —
     * subclasses and merges there; nothing may reach the constant directly or
     * the host's rows are invisible to the search box that is the whole point
     * of this table.
     *
     * @var array<int, array{tab?: string, page?: string, gate?: string, anchor: string, label: string, hint: string|null, query?: string}>
     */
    protected const ENTRIES = [
        // ⚠️ THE ACCOUNT COMES FIRST, in the order the bar reads: who you are,
        // then how you prove it. Both tabs were added without being indexed,
        // which is the likelier mistake of the two this file's tests catch —
        // the tab works perfectly and only the search is poorer for it.
        ['tab' => 'account-profile', 'anchor' => 'profile-you', 'label' => 'app.settings_profile', 'hint' => 'app.settings_profile_hint'],
        ['tab' => 'account-profile', 'anchor' => 'profile-photo', 'label' => 'app.settings_photo', 'hint' => 'app.settings_photo_hint'],
        // ⚠️ SEARCHABLE, BECAUSE THE ROW BEHIND THE AVATAR IS NOT. Somebody
        // who types "language" is not looking at the account menu — the whole
        // point of this index is that they do not know where a setting lives —
        // and this is the entrance that has a page to scroll to.
        //
        // ⚠️ IT USED TO POINT AT THE APPEARANCE TAB, which carried a second
        // language control until that duplication was undone. The anchor is the
        // field's own id on the profile tab now; the workspace's default is not
        // indexed here at all, because Collaboration is a section rather than a
        // settings tab and this index only addresses tabs.
        ['tab' => 'account-profile', 'anchor' => 'profile-language', 'label' => 'profile.language', 'hint' => 'profile.language_hint'],

        // ⚠️ THE PASSWORD AND THE LINKED ACCOUNTS ARE SECURITY'S NOW — that tab
        // is "how you prove it", and it did not hold the two commonest ways of
        // proving it until the settings-surfaces plan moved them (§6g). The
        // anchors kept their `profile-` names, because an id is a promise about
        // markup and the markup moved with it.
        ['tab' => 'account-security', 'anchor' => 'profile-password', 'label' => 'app.settings_password', 'hint' => 'app.settings_password_hint'],
        ['tab' => 'account-security', 'anchor' => 'profile-identities', 'label' => 'profile.linked_accounts', 'hint' => 'profile.linked_intro'],
        // ⚠️ `recovery`, NOT `recovery-codes`. The second is the block that
        // shows a freshly generated set and is drawn only in the request that
        // generated it — an anchor pointing at it would scroll to nothing on
        // every other visit, which this file's anchor test cannot see because
        // it greps the Blade rather than the rendered page.
        ['tab' => 'account-security', 'anchor' => 'totp', 'label' => 'app.settings_totp', 'hint' => 'app.settings_totp_hint'],
        ['tab' => 'account-security', 'anchor' => 'email-code', 'label' => 'app.settings_email_code', 'hint' => 'app.settings_email_code_hint'],
        ['tab' => 'account-security', 'anchor' => 'recovery', 'label' => 'app.settings_recovery', 'hint' => 'app.settings_recovery_hint'],
        ['tab' => 'account-security', 'anchor' => 'paired-apps', 'label' => 'app.settings_paired_apps', 'hint' => 'app.settings_paired_apps_hint'],
        ['tab' => 'account-security', 'anchor' => 'passkeys', 'label' => 'app.settings_passkeys', 'hint' => 'app.settings_passkeys_hint'],

        // ⚠️ THE WORKSPACE'S PAGES, AS PAGE ENTRIES (see the class note). They
        // left this index with their tabs when all it could name was a tab,
        // and that was a real loss: somebody out of teams typed "seats" and
        // the plan hint was what used to find them. Each row is a heading on
        // one of the Collaboration section's pages, held to the Blade by
        // TasksSettingsIndexTest like every tab's anchor, and offered to the
        // admins of the active workspace, as the routes are.
        ['page' => '/workspace', 'gate' => 'admin', 'anchor' => 'workspace-name', 'label' => 'app.workspace_name', 'hint' => 'app.workspace_name_hint'],
        ['page' => '/workspace', 'gate' => 'admin', 'anchor' => 'workspace-language', 'label' => 'app.workspace_language', 'hint' => 'app.workspace_language_hint'],
        // ⚠️ THE PLAN HINT IS THE ONE THAT FINDS "seats", "limit", "teams" —
        // the words somebody types when the product has just refused them a
        // fourth team, and none of them is in a heading.
        ['page' => '/workspace', 'gate' => 'admin', 'anchor' => 'workspace-plan', 'label' => 'app.workspace_plan', 'hint' => 'app.workspace_plan_hint'],
        ['page' => '/workspace', 'gate' => 'admin', 'anchor' => 'workspace-delete', 'label' => 'app.workspace_danger', 'hint' => 'app.workspace_delete_hint'],
        ['page' => '/workspace/people', 'gate' => 'admin', 'anchor' => 'workspace-people', 'label' => 'app.workspace_people', 'hint' => 'app.workspace_people_hint'],
        // ⚠️ ONE ENTRY, AND THERE WERE TWO. Adding and inviting were two
        // sections of the People page and are one control now, so a second hit
        // would send two names to the same anchor — and the words somebody
        // types are in the hint either way: it says "invitation link" out loud.
        ['page' => '/workspace/people', 'gate' => 'admin', 'anchor' => 'workspace-add', 'label' => 'app.workspace_add', 'hint' => 'app.workspace_add_hint'],
        ['page' => '/workspace/teams', 'gate' => 'admin', 'anchor' => 'teams', 'label' => 'app.teams', 'hint' => 'app.teams_intro'],
        ['page' => '/workspace/ai', 'gate' => 'admin', 'anchor' => 'ai-break', 'label' => 'app.ai_break_heading', 'hint' => 'app.ai_dateline'],
        ['page' => '/workspace/payments', 'gate' => 'admin', 'anchor' => 'workspace-payments-plan', 'label' => 'app.workspace_payments', 'hint' => 'app.workspace_payments_none'],

        ['tab' => 'account-notifications', 'anchor' => 'notify-events', 'label' => 'app.notify_events', 'hint' => 'app.notify_events_hint'],
        ['tab' => 'account-notifications', 'anchor' => 'notify-quiet', 'label' => 'app.notify_quiet', 'hint' => 'app.notify_quiet_hint'],
        ['tab' => 'account-notifications', 'anchor' => 'notify-digest', 'label' => 'app.notify_digest', 'hint' => 'app.notify_digest_hint'],

        ['tab' => 'account-new-tasks', 'anchor' => 'new-task-due', 'label' => 'app.new_task_due_heading', 'hint' => 'app.new_task_due_hint'],
        ['tab' => 'account-new-tasks', 'anchor' => 'new-task-priority', 'label' => 'app.priority', 'hint' => 'app.new_task_priority_hint'],
        ['tab' => 'account-new-tasks', 'anchor' => 'new-task-duration', 'label' => 'app.new_task_duration_heading', 'hint' => 'app.new_task_duration_hint'],
        // ⚠️ THE HINT IS DOING THE FINDING HERE. Nobody types "working hours"
        // when what they want is the agenda to stop folding their morning away
        // — they type "day starts", "fold", "free time", "planner" — and every
        // one of those is in `new_task_hours_hint` and in no heading. It is
        // also the one entry on this tab that is not about composing, which
        // makes searching for it the likeliest way anybody finds it at all.
        ['tab' => 'account-new-tasks', 'anchor' => 'new-task-hours', 'label' => 'app.new_task_hours_heading', 'hint' => 'app.new_task_hours_hint'],

        // ⚠️ PAGES, NOT TABS. Reminders left the dialog for the Collaboration
        // section with the rest of what an admin decides for everybody, and
        // these three rows follow it: a hit on one closes the dialog and
        // navigates. `gate` is the modal's filter — admins of the active
        // workspace, as the route itself asks — and the anchor is an id the
        // page renders, held to the Blade by TasksSettingsIndexTest like
        // every tab's.
        ['page' => '/workspace/reminders', 'gate' => 'admin', 'anchor' => 'reminders-all-day', 'label' => 'app.reminder_settings_all_day', 'hint' => 'app.reminder_settings_all_day_hint'],
        ['page' => '/workspace/reminders', 'gate' => 'admin', 'anchor' => 'reminders-catch-up', 'label' => 'app.reminder_settings_catch_up', 'hint' => 'app.reminder_settings_catch_up_hint'],
        ['page' => '/workspace/reminders', 'gate' => 'admin', 'anchor' => 'reminders-due-soon', 'label' => 'app.reminder_settings_due_soon', 'hint' => 'app.reminder_settings_due_soon_hint'],

        ['tab' => 'account-goals', 'anchor' => 'goals-numbers', 'label' => 'app.goals', 'hint' => 'app.goal_intro'],
        ['tab' => 'account-goals', 'anchor' => 'goals-measure', 'label' => 'app.goal_measure_heading', 'hint' => null],
        ['tab' => 'account-goals', 'anchor' => 'tasks-goal-grace', 'label' => 'app.goal_grace_label', 'hint' => 'app.goal_grace_hint'],
        ['tab' => 'account-goals', 'anchor' => 'tasks-goal-off', 'label' => 'app.goal_off_label', 'hint' => 'app.goal_off_hint'],

        ['tab' => 'account-focus', 'anchor' => 'focus-run', 'label' => 'app.focus_settings_run_heading', 'hint' => 'app.focus_settings_intro'],
        ['tab' => 'account-focus', 'anchor' => 'focus-log', 'label' => 'app.focus_log_heading', 'hint' => 'app.focus_log_hint'],

        ['tab' => 'account-habits', 'anchor' => 'habits-tracker', 'label' => 'app.habits_enabled', 'hint' => 'app.habits_enabled_hint'],
        ['tab' => 'account-habits', 'anchor' => 'habits-currency', 'label' => 'app.habits_currency', 'hint' => 'app.habits_currency_hint'],

        // ⚠️ THE HINTS ARE THE SWITCH'S OWN, NOT THE HEADING'S. Two of these
        // three sections are one control under a heading, so the sentence a
        // reader searches for — "grey", "sliding" — is on the switch and the
        // heading is a single word. `appearance_density` is the exception and
        // keeps its own hint, because that section is a pair of radios.
        ['tab' => 'account-appearance', 'anchor' => 'appearance-density', 'label' => 'app.appearance_density', 'hint' => 'app.appearance_density_hint'],
        ['tab' => 'account-appearance', 'anchor' => 'appearance-colour', 'label' => 'app.appearance_colour', 'hint' => 'app.appearance_mute_hint'],
        ['tab' => 'account-appearance', 'anchor' => 'appearance-motion', 'label' => 'app.appearance_motion', 'hint' => 'app.appearance_motion_hint'],

        // ⚠️ THE CALENDAR TAB IS THREE TABS. Its sections are chosen by the
        // server from `?section=`, not scrolled to — the other two are not in
        // the document at all — so these three carry a query instead of leaning
        // on an anchor. `calendar-google` is a real id as well, which is why it
        // keeps one: the section has a heading, and the other two do not.
        ['tab' => 'account-calendar-feeds', 'query' => 'section=subscribe', 'anchor' => '', 'label' => 'app.calendar_subscriptions', 'hint' => 'app.sub_intro'],
        ['tab' => 'account-calendar-feeds', 'query' => 'section=google', 'anchor' => 'calendar-google', 'label' => 'app.google_calendar', 'hint' => 'app.google_intro'],
        ['tab' => 'account-calendar-feeds', 'query' => 'section=feeds', 'anchor' => '', 'label' => 'app.calendar_feeds', 'hint' => 'app.feed_intro'],

        // ⚠️ THE HINT IS DOING THE FINDING ON THE FIRST TWO. Nobody types "email
        // to task" when what they want is the thing they half-remember —
        // "forward", "inbox", "address", "secret" — and every one of those is in
        // `mail_address_hint` or `mail_secret_note` and in no heading.
        //
        // ⚠️ AND THE THIRD IS INDEXED THOUGH ONLY A SUPERADMIN CAN OPEN IT. That
        // is not a leak: the modal filters every hit against the tabs the reader
        // may open, and this tab is one of them for everybody — what a
        // non-superadmin gets by following it is the tab without the mailbox
        // section, which is the same page they would have reached from the rail.
        ['tab' => 'account-email', 'anchor' => 'mail-address', 'label' => 'app.mail_address_heading', 'hint' => 'app.mail_address_hint'],
        ['tab' => 'account-email', 'anchor' => 'mail-switch', 'label' => 'app.mail_switch_heading', 'hint' => 'app.mail_secret_note'],

        // ⚠️ NO ENTRY FOR THE SYSTEM SECTION, DELIBERATELY. Usage and AI spend
        // are the product's screens, superadmin-only as a group, and a search
        // that could find them would be a search that names them to everybody
        // — the modal filters hits by the tabs the reader may open, but a
        // system page is not a settings tab at all, so it is simply not here.
    ];

    /**
     * Every indexed setting, this product's and the host's.
     *
     * ⚠️ THE EXTENSION POINT. Override it in a subclass and merge; everything
     * else here reads through it with `static::`, so a host's tabs appear in
     * the search box, on their tab, without touching this file.
     *
     * ⚠️ STILL PURE PHP AND KEYS, NOT WORDS. A subclass that returns translated
     * strings in `label` passes every test and silently breaks the search box —
     * a missing key returns itself, which is truthy.
     *
     * @return array<int, array{tab?: string, page?: string, gate?: string, anchor: string, label: string, hint: string|null, query?: string}>
     */
    public static function entries(): array
    {
        return static::ENTRIES;
    }

    /**
     * The entries on one tab.
     *
     * @param string $tab Tab key, as in TasksNavigation::groups()['account'].
     * @return array<int, array{tab?: string, anchor: string, label: string, hint: string|null, query?: string}>
     */
    public static function forTab(string $tab): array
    {
        return array_values(array_filter(
            static::entries(),
            static fn (array $entry): bool => ($entry['tab'] ?? null) === $tab
        ));
    }

    /**
     * The entries that name a page rather than a tab.
     *
     * @return array<int, array{page: string, gate?: string, anchor: string, label: string, hint: string|null}>
     */
    public static function pages(): array
    {
        return array_values(array_filter(
            static::entries(),
            static fn (array $entry): bool => isset($entry['page'])
        ));
    }

    /**
     * Every distinct tab key the table mentions. Page entries have none and
     * are not in it — array_column skips a row without the column.
     *
     * @return array<int, string>
     */
    public static function tabs(): array
    {
        return array_values(array_unique(array_column(static::entries(), 'tab')));
    }
}
