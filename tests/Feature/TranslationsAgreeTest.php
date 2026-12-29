<?php

namespace Tests\Feature;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * A sentence that lives in two groups says the same thing in both.
 *
 * ⚠️ THE `js` GROUP IS A COPY, NOT A VIEW, AND THAT IS THE WHOLE PROBLEM.
 * `lang/{locale}/app.php` holds the product's strings; `php artisan lang:js`
 * projects only its `js` group into the browser. A page that is half Blade and
 * half React therefore needs the same sentence in both places — the bin's
 * masthead is still `<x-app-bar>` and reads `app.trash_intro` on the server,
 * while its empty state is React and reads `js.trash_intro` in the browser.
 *
 * ⚠️ AND THE RISK IS DRIFT, NOT DUPLICATION. Two copies are cheap; two copies
 * that disagree mean one screen says "Deleted tasks stay here for 90 days" and
 * the one beside it says something a translator revised last month. Nothing
 * would fail, nobody would report it, and which of the two a reader believes
 * depends on where they happened to look.
 *
 * `search` had been in both groups since long before this test, unwatched.
 *
 * ⚠️ AND "SAME KEY" IS NOT THE RULE — the first version of this test asserted
 * it and went red on eleven pairs that are correct. The two groups are
 * independent namespaces that reuse short names: `app.access` is the tab
 * called "Access" and `app.js.access` is a dialog headed "Who can see this";
 * `app.drag_hint` says "Drag to move" on a card and `app.js.drag_hint` says
 * "Drag to reorder" in a list. So the list below is explicit, and a key joins
 * it when somebody deliberately copies one sentence into the other group.
 *
 * ⚠️ THIS IS NOT A RULE AGAINST THE COPY. It is what makes the copy safe to
 * make, and it goes when Phase 3 moves the chrome and the Blade half of these
 * pages stops existing. See dev-docs/2026-09-05-pijuapp-react-frontend.md.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files.
 */
class TranslationsAgreeTest extends TestCase
{
    /**
     * The keys deliberately written twice, because one sentence has two readers.
     *
     * Eighteen of them are the bin's, copied when its page became React in
     * Phase 2 while its masthead stayed Blade; three more joined in Phase 3
     * when the masthead itself crossed and its count, its retention line and
     * its "Empty the trash" needed to be chosen in the browser. `search`
     * predates all of it and was the reason this list is checked rather than
     * trusted.
     *
     * @var array<int, string>
     */
    private const ONE_SENTENCE = [
        'search',
        'task_count_bare',
        'trash_empty_all',
        'trash_match_count',
        'search_clear',
        'trash',
        'trash_clear_selection',
        'trash_days_left',
        'trash_days_left_one',
        'trash_deleted_by',
        'trash_deleted_by_you',
        'trash_empty',
        'trash_expired',
        'trash_intro',
        'trash_no_repeat',
        'trash_no_results',
        'trash_purge',
        'trash_restore',
        'trash_search',
        'trash_select_row',
        'trash_selected',
        'trash_subtasks',
        // The three `MyTaskQuery::SCOPES` names. The root copies are the
        // server's — the list view heads its lane with `app.scope_assigned` —
        // and the `js` copies are what `scripts/build-shared-ui.php` projects
        // for the phone's scope chips.
        'scope_all',
        'scope_assigned',
        'scope_personal',
        // The schedule panel's chrome — all 27 of `ScheduleChrome::for()`'s
        // keys, plus `repeat_custom` and the seven reminder names the panel
        // composes. The root copies are the server's, read by `ScheduleChrome`
        // for the web's picker; the `js` copies are what
        // `scripts/build-shared-ui.php` projects for the Tauri desktop, which
        // has no server to ask for a label bundle. The six below the blank line
        // were already in both groups before that projection existed and are
        // watched now because it reads them.
        'due',
        'repeat',
        'repeat_custom',
        'previous_month',
        'this_month',
        'next_month',
        'reminder_none',
        'reminder_on_time',
        'reminder_5_min',
        'reminder_30_min',
        'reminder_1_hour',
        'reminder_1_day',
        'reminder_2_days',
        'reminder_1_week',

        'start',
        'schedule_end',
        'due_time',
        'all_day',
        'schedule_tab_date',
        'schedule_tab_duration',
        'quick_today',
        'quick_tomorrow',
        'quick_next_week',
        'quick_tonight',
        'schedule_reminder',
        'schedule_clear',
        'schedule_ok',
        'repeat_every',
        'repeat_on_days',
        'repeat_mode',
        'repeat_on_schedule',
        'repeat_after_completion',
        'repeat_ends_never',
        'repeat_ends_on',
        'repeat_max_occurrences',
        'schedule_zone_note',
    ];

    /**
     * B1's desktop strings deliberately copied from somewhere else, because
     * `js.desktop_x` and its source use different names — `ONE_SENTENCE`
     * cannot watch these; it asserts the two groups use the SAME key.
     *
     * ⚠️ FOUR SOURCE SHAPES. A bare name (`'home'`) is another key in the
     * same locale's root `app.php` scope. `'profile.title'` /
     * `'security.title'` are `lang/{locale}/profile.php` and
     * `.../security.php`'s own `title`. `'json.X'` is `lang/{locale}.json`'s
     * key `X` — for `en`, which ships no `lang/en.json`, the English text IS
     * the key, so the source value is `X` itself. `'name:0'` / `'name:1'` is
     * one branch of root `app.php`'s `name`, a Laravel `singular|plural`
     * choice string (`activity_empty` and its two siblings, split into
     * `_one` and plain `js` keys the same way `tChoice()` picks a branch in
     * the browser — `resolveCopy()` below does the same split, not
     * `trans_choice`, because this test never boots the framework).
     *
     * @var array<string, string>
     */
    private const COPIED = [
        // ── `workLabels()` — the web's own `home`/`activity`/`appearance` chrome.
        'desktop_home' => 'home',
        'desktop_appearance' => 'appearance',
        'desktop_nav_activity' => 'activity',
        'desktop_pinned' => 'pinned',
        // ── Activity (A) — `activity_*`, read verbatim for parity.
        'desktop_activity_filter_kind' => 'activity_filter_kind',
        'desktop_activity_filter_window' => 'activity_filter_window',
        'desktop_activity_all_boards' => 'activity_all_boards',
        'desktop_activity_all_kinds' => 'activity_all_kinds',
        'desktop_activity_kind_done' => 'activity_kind_done',
        'desktop_activity_kind_said' => 'activity_kind_said',
        'desktop_activity_kind_when' => 'activity_kind_when',
        'desktop_activity_kind_where' => 'activity_kind_where',
        'desktop_activity_kind_new' => 'activity_kind_new',
        'desktop_activity_only_person' => 'activity_only_person',
        'desktop_activity_show_everyone' => 'activity_show_everyone',
        'desktop_event_someone' => 'event_someone',
        'desktop_activity_last_looked' => 'activity_last_looked',
        'desktop_activity_only_named' => 'activity_only_named',
        'desktop_activity_empty_one' => 'activity_empty:0',
        'desktop_activity_empty' => 'activity_empty:1',
        'desktop_activity_empty_filtered_one' => 'activity_empty_filtered:0',
        'desktop_activity_empty_filtered' => 'activity_empty_filtered:1',
        'desktop_activity_more_changes_one' => 'activity_more_changes:0',
        'desktop_activity_more_changes' => 'activity_more_changes:1',
        // ── Home widgets — `home_*`, read verbatim (`DesktopWork.tsx`'s own report).
        'desktop_home_space_open' => 'home_space_open',
        'desktop_write_comment' => 'write_comment',
        'desktop_edit_comment' => 'edit_comment',
        'desktop_md_attach' => 'md_attach',
        'desktop_your_spaces_recent' => 'your_spaces_recent',
        'desktop_your_spaces' => 'your_spaces',
        'desktop_home_customise_hint' => 'home_customise_hint',
        'desktop_home_card_add' => 'home_card_add',
        'desktop_home_customise_nothing' => 'home_customise_nothing',
        'desktop_home_hide_card' => 'home_hide_card',
        'desktop_home_reset' => 'home_reset',
        // ── My tasks' toolbar and search filters — `lang/en/app.php`'s own words.
        'desktop_any_priority' => 'any_priority',
        'desktop_any_label' => 'any_label',
        'desktop_unlabelled' => 'unlabelled',
        'desktop_window_next_week' => 'window_next_week',
        'desktop_files_type_all' => 'files_type_all',
        'desktop_completion_status' => 'completion_status',
        'desktop_any_due' => 'any_due',
        'desktop_search_kind_files' => 'search_kind_files',
        // ── `buildChrome()`'s account menu — `Chrome.php`'s own labels.
        'desktop_account' => 'json.Account',
        'desktop_sign_out' => 'json.Sign out',
        'desktop_expand_sidebar' => 'json.Expand sidebar',
        'desktop_collapse_sidebar' => 'json.Collapse sidebar',
        'desktop_account_profile' => 'profile.title',
        'desktop_account_security' => 'security.title',
        'desktop_appearance_theme' => 'appearance_theme',
        'desktop_appearance_theme_system' => 'appearance_theme_system',
        'desktop_appearance_theme_light' => 'appearance_theme_light',
        'desktop_appearance_theme_dark' => 'appearance_theme_dark',
        // ── A1 Settings: `TasksNavigation`'s sections and tabs, `SettingsDialog::labels()`, `ProfileController::show()`.
        'desktop_settings_section_account' => 'account',
        'desktop_settings_section_preferences' => 'preferences',
        'desktop_settings_section_connections' => 'connections',
        'desktop_settings_notifications' => 'notifications',
        'desktop_settings_new_tasks' => 'new_tasks',
        'desktop_settings_goals' => 'goals',
        'desktop_settings_focus' => 'focus',
        'desktop_settings_calendars' => 'calendars',
        'desktop_settings_mail_to_task' => 'mail_to_task',
        'desktop_settings_search_placeholder' => 'settings_search_short',
        'desktop_settings_search_none' => 'settings_search_none',
        'desktop_settings_timezone_narrow' => 'timezone_narrow',
        'desktop_settings_save' => 'json.Save',
    ];

    /**
     * Resolves one `COPIED` source description against an already-loaded
     * locale's files, mirroring `TranslationsAgreeTest`'s four source shapes.
     *
     * @param array<string, mixed> $root
     * @param array<string, mixed> $json
     */
    private function resolveCopy(string $source, string $locale, array $root, array $json, ?string $profileTitle, ?string $securityTitle): ?string
    {
        if ($source === 'profile.title') {
            return $profileTitle;
        }

        if ($source === 'security.title') {
            return $securityTitle;
        }

        if (str_starts_with($source, 'json.')) {
            $jsonKey = substr($source, strlen('json.'));

            // `en` ships no `lang/en.json`: the English text IS the key.
            return $locale === 'en' ? $jsonKey : ($json[$jsonKey] ?? null);
        }

        if (str_contains($source, ':')) {
            [$rootKey, $branch] = explode(':', $source, 2);
            $value = $root[$rootKey] ?? null;

            if (!is_string($value)) {
                return null;
            }

            $branches = explode('|', $value);

            return $branches[(int) $branch] ?? null;
        }

        return $root[$source] ?? null;
    }

    /**
     * @return array<int, array{0: string}>
     */
    public static function locales(): array
    {
        $found = [];

        foreach (glob(dirname(__DIR__, 2) . '/lang/*', GLOB_ONLYDIR) ?: [] as $dir) {
            $found[] = [basename($dir)];
        }

        sort($found);

        return $found;
    }

    #[DataProvider('locales')]
    public function test_a_key_in_both_groups_says_the_same_thing(string $locale): void
    {
        /** @var array<string, mixed> $strings */
        $strings = require dirname(__DIR__, 2) . '/lang/' . $locale . '/app.php';

        /** @var array<string, mixed> $js */
        $js = is_array($strings['js'] ?? null) ? $strings['js'] : [];

        $this->assertNotSame([], $js, 'the js group is empty; this test would prove nothing');

        $disagree = [];

        foreach (self::ONE_SENTENCE as $key) {
            // ⚠️ ABSENCE IS A FAILURE TOO, and the sharper of the two. A key
            // deleted from one group leaves the other reader with the key
            // printed on screen — which is what a miss is meant to look like,
            // and is therefore easy to walk past in a locale nobody on the team
            // reads.
            if (!array_key_exists($key, $strings)) {
                $disagree[] = sprintf('%s: app.%s is missing', $locale, $key);

                continue;
            }

            if (!array_key_exists($key, $js)) {
                $disagree[] = sprintf('%s: app.js.%s is missing', $locale, $key);

                continue;
            }

            if ($strings[$key] !== $js[$key]) {
                $disagree[] = sprintf(
                    '%s: app.%s is %s but app.js.%s is %s',
                    $locale,
                    $key,
                    var_export($strings[$key], true),
                    $key,
                    var_export($js[$key], true)
                );
            }
        }

        sort($disagree);

        $this->assertSame(
            [],
            $disagree,
            "One sentence, two groups, two answers:\n" . implode("\n", $disagree)
        );
    }

    /**
     * `COPIED`'s pairs, checked the same way `ONE_SENTENCE`'s are — the
     * `js.desktop_x` side just names a source outside `app.php`'s own root
     * scope, so `resolveCopy()` finds it before the comparison.
     */
    #[DataProvider('locales')]
    public function test_a_desktop_copy_says_the_same_thing_as_its_source(string $locale): void
    {
        $base = dirname(__DIR__, 2) . '/lang/' . $locale;

        /** @var array<string, mixed> $strings */
        $strings = require $base . '/app.php';
        /** @var array<string, mixed> $root */
        $root = $strings;
        unset($root['js']);
        /** @var array<string, mixed> $js */
        $js = is_array($strings['js'] ?? null) ? $strings['js'] : [];

        $profileTitle = (require $base . '/profile.php')['title'] ?? null;
        $securityTitle = (require $base . '/security.php')['title'] ?? null;
        $jsonPath = $base . '.json';
        /** @var array<string, mixed> $json */
        $json = is_file($jsonPath) ? (json_decode((string) file_get_contents($jsonPath), true) ?? []) : [];

        $disagree = [];

        foreach (self::COPIED as $key => $source) {
            if (!array_key_exists($key, $js)) {
                $disagree[] = sprintf('%s: app.js.%s is missing', $locale, $key);

                continue;
            }

            $expected = $this->resolveCopy($source, $locale, $root, $json, $profileTitle, $securityTitle);

            if ($expected === null) {
                $disagree[] = sprintf('%s: app.js.%s\'s source (%s) is missing', $locale, $key, $source);

                continue;
            }

            if ($js[$key] !== $expected) {
                $disagree[] = sprintf(
                    '%s: app.js.%s is %s but its source (%s) is %s',
                    $locale,
                    $key,
                    var_export($js[$key], true),
                    $source,
                    var_export($expected, true)
                );
            }
        }

        sort($disagree);

        $this->assertSame(
            [],
            $disagree,
            "A desktop copy drifted from its source:\n" . implode("\n", $disagree)
        );
    }
}
