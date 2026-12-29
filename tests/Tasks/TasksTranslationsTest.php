<?php

namespace SentientOS\Tests\Tasks;

use PHPUnit\Framework\TestCase;

/**
 * The Tasks module's language files, checked as FILES.
 *
 * ⚠️ NOT VIA `trans()` OR `__()`. A missing key returns the key itself, and the
 * fallback locale fills the rest, so `assertNotSame($key, __($key))` passes for
 * a locale that translates nothing at all. The only honest check is to `require`
 * each array and compare what is actually in it.
 *
 * Plain PHPUnit: no container, no database, no locale state.
 */
final class TasksTranslationsTest extends TestCase
{
    private const LOCALES = ['en', 'it', 'es'];

    /**
     * Strings that are deliberately identical to English.
     *
     * Separately from this list, the product keeps "Task" as the Italian noun
     * rather than *Attività*, because Projects already owns that word in the
     * admin UI and the two lists sit side by side in the header bell and in My
     * Tasks. That is a translation ("Tasks" to "Task"), so it does not need an
     * exemption — only strings byte-identical to English do.
     */
        // system_jobs_push_apns and system_jobs_push_fcm are the two platforms'
        // own names — "Apple (APNs)" and "Android (FCM)". The words in them are
        // a company, an operating system and two protocol acronyms, none of
        // which has an Italian or Spanish form; a locale that "translated"
        // either would be inventing a second name for the transport whose
        // credentials the reader has to go and set, which is the one thing this
        // panel exists to send them to.
    private const DELIBERATELY_UNTRANSLATED = [
        // "Board", "Editor", "Link" and "Checklist" are the words
        // Italian-speaking staff actually use for these; translating them
        // would be less clear, not more. js.space_role_editor is the same
        // word for the same role, drawn per board in the Access panel, and
        // Google Drive's Italian and Spanish UIs say "Editor" for it too. ("Collegamento" for a hyperlink reads
        // as a translation exercise.) icon_board and icon_list are the names of
        // pictures in the space icon picker, and land on the same two words.
        // "Task" and "Milestone" are the words Italian staff use for these —
        // *Attività* is Projects' word and the two lists sit side by side, and
        // *pietra miliare* is a translation exercise nobody says out loud.
        // "No" is "No".
        // js.mobile_layout is "Layout" in Italian: the word Italian UIs use for a
        // screen's arrangement (*disposizione* reads as a translation exercise).
        // time_placeholder is not a sentence — it is three examples of what the
        // box accepts, and "90, 1h30, 1.5h" is typed the same way in every
        // locale. The one thing that DOES vary, the decimal comma, is accepted
        // by the parser rather than shown here.
        // calendar_schedule is "Agenda" in all three: it is the word Italian and
        // Spanish staff already use for a chronological list of what is coming,
        // and the hour grid beside it is "Day" / *Giorno* / *Día*.
        // notify_subject is punctuation around two placeholders — there is
        // nothing in ":event: :title" to translate, and a locale that "changed"
        // it would only be changing the colon.
        // files_type_audio and files_type_video are "Audio" and "Video" in
        // Italian and "Audio" in Spanish — the words those staff actually use
        // for the two kinds of file. Italian has no everyday alternative to
        // either, and Spanish writes the second "Vídeo", which is why only the
        // first is waived there.
        // duration_unit_hour is "h" everywhere. It is the SI-adjacent
        // abbreviation for an hour, not a word — Italian and Spanish write it
        // "h" too, and a locale that "translated" it would be inventing a
        // second abbreviation for the same unit. Its sibling
        // duration_unit_minute is NOT here: English shortens a minute to "m"
        // and both the others to "min", which is exactly the divergence this
        // pair exists to carry.
        // md_emoji is "Emoji" in all three: the Japanese loanword every locale
        // borrowed unchanged. Italian has no other word for it, and the RAE's
        // own entry for Spanish is "emoji" — a locale that "translated" it
        // would be inventing a second name for the same thing.
        // usage_superadmin is the role's own name in all three. Italian and
        // Spanish staff say "superadmin" for it, the permission screens in both
        // locales already do, and a page that invented a second word for it
        // would be naming a role nobody could then find.
        // usage_total_spaces_team is "Team" in Italian for the same reason the
        // product's own 'teams' key is: *squadra* is a sports side and *gruppo*
        // is already what a section of a board is called.
        // usage_heaviest_col_file is "File" in Italian, which is the word
        // Italian staff use for one — *archivio* is a filing cabinet or an
        // archive, which is what the Spanish column IS called and exactly the
        // confusion Italian avoids by borrowing the English. The product's own
        // files_* headings already say "File" throughout lang/it.
        // google_calendar is the product's own name, in all three. Google
        // does not translate it, the reader is looking for the words on the
        // button they press in Google itself, and a locale that invented
        // "Calendario Google" would be naming a product nobody could find.
        // focus is "Focus" in Italian: it is the word Italian staff already use
        // for concentrating on one thing, the loanword is in the dictionaries,
        // and the alternatives name something else — *concentrazione* is the
        // mental state rather than the screen, and *messa a fuoco* is what a
        // camera lens does. Spanish is NOT waived: *Enfoque* is the ordinary
        // word there and lang/es says it. js.focus_timer_focus_phase is the
        // same word again, on the timer's own face beside "Pausa" — the two
        // phases have to read as a pair, and the pair in Italian is
        // Focus / Pausa. Its Spanish sibling says Enfoque / Descanso.
        // home is "Home" in Italian: it is the word Italian software uses for
        // the landing screen of an application, it is what the reader is
        // looking for, and the alternatives name a building — *pagina
        // iniziale* is a mouthful nobody says and *Inizio* is the START of
        // something rather than the place you go back to. Spanish is NOT
        // waived: *Inicio* is the ordinary word there and lang/es says it.
        // result_kind_file is "File" in Italian for exactly the reason
        // usage_heaviest_col_file above is: *archivio* is a filing cabinet or
        // an archive, which is what the Spanish word IS, and the product's own
        // files_* headings already say "File" throughout lang/it. The badge
        // names the same thing the Files tab does.
        // mail_imap_username_label and mail_imap_password_label are "Account"
        // and "Password" in Italian: both are the words Italian staff use, both
        // are in the dictionaries, and the alternatives name something else —
        // *utenza* is a utility subscription and *parola d'ordine* is a
        // sentry's challenge. Neither is waived for SPANISH, where *Cuenta* and
        // *Contraseña* are the ordinary words and lang/es says them.
        // workspace_plan, its label, ai_usage_col_plan, usage_plan_chip and
        // system_workspaces_col_plan are "Plan" in Spanish: *plan* is the Spanish word, it is what a
        // subscription is called there, and the alternatives name something
        // else — *plano* is a drawing and *tarifa* is the price rather than
        // what was bought. The chip is that word, a colon and a placeholder,
        // so there is nothing else in it to translate. Italian is NOT waived:
        // *Piano* is the ordinary word and lang/it says it on all four.
        // gantt_view is "Gantt" in all three: it is a man's name — Henry Gantt,
        // whose chart this is — and a locale that "translated" it would be
        // renaming him. Italian and Spanish both call the chart a *diagramma /
        // diagrama di Gantt*, so the one word the tab has room for is the same
        // word everywhere.
        // account is "Account" in Italian: the word Italian interfaces use
        // for one — `mail_imap_username_label` below is already waived for
        // saying it — and the alternatives name something else: *conto* is a
        // bank account and *utenza* is a utility subscription. Spanish is NOT
        // waived: *Cuenta* is the ordinary word and lang/es says it.
        // system_log is "Log" in Italian: the word Italian staff use for one,
        // beside `log_file_label`'s "File" for the same reason
        // usage_heaviest_col_file and result_kind_file already carry —
        // *registro* is the Spanish word and lang/es says it, but in Italian it
        // names a ledger or a school register. Neither is waived for Spanish.
        // year_scale_light and year_scale_some are "1–2" and "3–5" — the
        // floors of the year grid's middle two bands, written as numerals with
        // an en dash. There is no word in either of them, so a locale that
        // "translated" one would only be changing the dash. Their neighbours
        // are NOT here: year_scale_none and year_scale_heavy each carry a word
        // ("Nothing", "6 or more") and both locales say their own.
        // usage_tier_option is ":name (:count)" in all three: it is not a
        // sentence, it is the shape the plan filter's options are drawn in —
        // both halves are placeholders and the only literal is a bracket. A
        // locale that "translated" it would be moving a parenthesis.
        // usage_tier_label is "Plan" in Spanish because that is the Spanish
        // word — the noun is spelled identically in both, as lang/es already
        // says for the plan picker on the workspace page. Italian is NOT
        // waived: it says "Piano".
        // icon_idea is "Ideas" in Spanish because that IS the Spanish word —
        // *idea* is Latin in both languages and the RAE spells it the same. The
        // alternatives name something else: *ocurrencia* is a witticism and
        // *inspiración* is where an idea comes from. Italian is NOT waived: it
        // says "Idee".
        // face_emoji is "Emoji" in all three, for the reason md_emoji below
        // already carries: the Japanese loanword every locale borrowed
        // unchanged, and the RAE's own Spanish entry is "emoji". It is the tab
        // that opens the emoji picker on a board's icon panel, beside tabs
        // saying Icona/Icono and Immagine/Imagen, both of which ARE translated.
        // icon_server is "Server" in Italian: the word Italian staff use for a
        // machine, and *servente* / *servitore* name a person waiting at a
        // table. Spanish is NOT waived — *Servidor* is the ordinary word and
        // lang/es says it.
        // waiver_registry_placeholder names three registries — RUNTS, the
        // Charity Commission, 501(c)(3) — which are proper nouns in every locale.
        // appearance_app_icon_mono: "Mono" is the icon's name in Italian too
        // (monocromatica would be longer and no clearer on a small swatch).
        // `follower` is the loanword Italian staff say for one, and the plural
        // `followers` row is already "Follower" (Italian does not inflect it).
        // system_apps_*: "App", "Desktop", "iOS" and "Android" are the words Italian uses.
        // "Bug" and "Idea" are the Italian words for the two kinds of feedback.
        'it' => ['system_bugs_kind_bug', 'system_bugs_kind_feature', 'js.mobile_layout', 'system_apps_col_app', 'system_apps_app_desktop', 'system_apps_app_ios', 'system_apps_app_android', 'follower', 'appearance_app_icon_mono', 'system_jobs_push_apns', 'system_jobs_push_fcm', 'waiver_registry_placeholder', 'face_emoji', 'icon_server', 'usage_tier_option', 'board', 'role_editor', 'js.space_role_editor', 'md_link', 'icon_board', 'icon_list', 'type_task', 'type_milestone', 'field_no',
                        // ⚠️ THE SAME WORD, IN THE `js` GROUP TOO. Work surfaces
                        // page 11 draws a checkbox custom field's answer in the
                        // BROWSER, so `field_no` needed a `js` copy — and "No"
                        // is the Italian word for no, exactly as the top-level
                        // key beside it already records.
                        'js.field_no',
                        // "Browser" and "Email" are the words Italian readers
                        // use for these, on a bug report's own detail rows.
                        // Italian has no everyday alternative to either:
                        // *navigatore* is a sat-nav or a sailor, and *posta
                        // elettronica* is the phrase a form letter uses, not
                        // the one anybody types. Both are waived for ITALIAN
                        // ONLY — Spanish says *Navegador* and *Correo*, the
                        // ordinary words there, and lang/es already does.
                        'system_bugs_field_user_agent',
                        'system_bugs_field_email',
                        'home',
                        // "Password" is the Italian word for one. Every Italian
                        // interface says it, the field's own label says it, and
                        // *parola d'ordine* is a translation exercise nobody
                        // has typed since the 1990s. It is the settings
                        // search's heading for the password block, so it has to
                        // match what the screen beneath it is called.
                        'settings_password',
                        // "Link" is the Italian word for one too, and it is
                        // what `md_link` already says here.
                        'js.prompt_link',
                        // "Browser" is the Italian word for one — every Italian
                        // interface says it, this file already uses it inside
                        // `email_link_fallback`, and *navigatore* names a
                        // person on a boat. It is a column heading over
                        // "Chrome on macOS".
                        'system_user_device',
                        // "Account" is the Italian word for one, and this file
                        // already says so: `'account' => 'Account'` names the
                        // whole section a person manages themselves in. This
                        // key is the audit log's word for the same thing — the
                        // subject of an act done to somebody's account — so it
                        // has to match what that section is called.
                        'system_audit_subject_user',
                        // ⚠️ `js.time_placeholder` IS THE SAME STRING AS `time_placeholder`
                        // BESIDE IT, copied into the `js` group so the React task panel's
                        // own amount field can draw the examples the vanilla one always
                        // has. It is untranslated for the reason recorded above, and the
                        // copy inherits the reason along with the characters.
                        'js.type_task', 'js.type_milestone', 'time_placeholder', 'js.time_placeholder',
                        // `js.desktop_home` and `js.desktop_account` are the SAME
                        // two words as `home` and `account` above, copied into
                        // the `js` group under the desktop's own `desktop_`
                        // prefix (B1, `dev-docs/2026-09-24-desktop-settings-and-language.md`
                        // — every new `js` key the desktop reads is prefixed so
                        // `Locales::forBrowser()` can drop it from the payload
                        // every OTHER page ships, see `MyTasksScaleTest`) for the
                        // nav rail and account menu. The reason not to translate
                        // is the one already given above, unchanged by which
                        // screen draws it or what its key is called.
                        'js.desktop_home', 'js.desktop_account',
                        // A1's Settings rail: `account` and `focus` again, copied under
                        // `desktop_settings_` for the same reason (TranslationsAgreeTest::COPIED).
                        'js.desktop_settings_section_account', 'js.desktop_settings_focus',
                        'notify_subject',
                        // ⚠️ `js.schedule_month_year` IS THE JOIN, AND ITALIAN
                        // HAS NONE. The shared calendar's heading is built from
                        // a month name and a year, and the key exists because
                        // Spanish puts a word between them ("septiembre de
                        // 2026") where English and Italian do not: ":month
                        // :year" IS the Italian answer, and "translating" it
                        // could only mean inventing a join Italian does not
                        // write. It has been in this state since the month grid
                        // crossed to the phone (`29c0177e`).
                        'js.schedule_month_year',
                        'calendar_schedule',
                        // "Email" is the word Italian staff use; *posta
                        // elettronica* is what a form from 1998 says.
                        'notify_channel_email',
                        'duration_unit_hour', 'js.duration_unit_hour',
                        'files_type_audio', 'files_type_video',
                        'md_emoji',
                        'usage_heaviest_col_file',
                        'usage_superadmin', 'usage_total_spaces_team',
                        // "Routine" and "Budget" are the words Italian staff
                        // use for these, and both are ordinary Italian nouns —
                        // Treccani carries each, borrowed a century apart and
                        // long since naturalised. They are two of the icon
                        // picker's names, beside `icon_server` above, and the
                        // alternatives are worse: *abitudini* is a habit rather
                        // than a repeating piece of work, and *bilancio* is the
                        // year's ACCOUNTS, which is a different document from
                        // the money a board is planning to spend. Spanish
                        // translates both because Spanish naturalised the
                        // spelling (*rutina*, *presupuesto*); Italian did not.
                        // Their four siblings in the same picker are NOT here —
                        // icon_laptop, icon_pie, icon_palette and icon_fitness
                        // all have everyday Italian words (*Portatile*,
                        // *Rendiconto*, *Grafica*, *Allenamento*), and that is
                        // exactly the line this list exists to draw.
                        'icon_repeat', 'icon_coins',
                        // "Team" is the word Italian staff use for a team, and
                        // it is what `teams` and `role_*` already say here.
                        'visibility_short_team',
                        // "Account" is the word Italian staff use for one, and
                        // the section's own tab bar says it. *Conto* is a bank
                        // account and *utenza* is a utility supply; neither
                        // names the thing this section is about.
                        'account',
                        // ⚠️ `plan_plus` AND `plan_max` ARE PRODUCT NAMES, not
                        // words. Individual translates and does; these two are
                        // what the plan is CALLED, the way a product name is —
                        // translating them would mean the same workspace is
                        // on "Plus" in one locale and something else in the
                        // next, over one row in one column. `plan_team` was the
                        // middle plan before the rename and was waived here for
                        // a narrower reason: Italian staff say "team".
                        'plan_plus', 'plan_max',
                        // A bare currency amount. There is nothing in "€12" to
                        // translate, and a locale that "changed" it would only
                        // be changing the number.
                        'workspace_payments_total',
                        'result_kind_file', 'js.result_kind_file', 'js.md_comment_file',
                        'focus', 'js.focus_timer_focus_phase',
                        'year_scale_light', 'year_scale_some',
                        'mail_imap_username_label', 'mail_imap_password_label',
                        'account',
                        'system_log', 'log_file_label',
                        'gantt_view', 'js.gantt_view',
                        // Resend is a company's name, in every locale. A locale
                        // that "translated" it would be naming a product nobody
                        // could find in their own dashboard — the rule
                        // google_calendar already states.
                        'mail_source_resend',
                        'google_calendar',
                        // The desktop's sync chip: Italian says "Offline"; *Non in linea* reads as a translation exercise.
                        'js.desktop_sync_offline_short',
                        // The macOS menu bar's own Italian title for the File menu is "File".
                        'js.desktop_menu_file'],
        // "No" is "No" in Spanish too.
        // system_apps_*: "App", "iOS" and "Android" are the words Spanish uses.
        'es' => ['system_apps_col_app', 'system_apps_app_ios', 'system_apps_app_android', 'system_jobs_push_apns', 'system_jobs_push_fcm', 'face_emoji', 'icon_idea', 'usage_tier_option', 'usage_tier_label', 'role_editor', 'js.space_role_editor', 'field_no',
                        // "Normal" is the Spanish word for normal — same
                        // spelling, same meaning, on a bug report's severity
                        // picker beside *Baja* and *Alta*, which lang/es does
                        // translate. Italian is NOT waived: *Normale* carries
                        // the final vowel and lang/it says it.
                        'js.bugreport_severity_normal',
                        // ⚠️ Same word in the `js` group — see the Italian list.
                        'js.field_no', 'time_placeholder', 'js.time_placeholder', 'calendar_schedule', 'md_emoji',
                        'notify_subject',
                        // ⚠️ "Board" IS THE NAME OF A SCREEN, NOT A WORD FOR THE
                        // THING THAT HOLDS THE WORK. `lang/en/app.php` states
                        // the rule beside `on_boards`: "board" is reserved for
                        // the kanban VIEW of a space and for nothing else.
                        // Spanish said *Tablero*, which read as the container
                        // the product calls an *espacio* everywhere else — so
                        // the one screen keeps one name in every locale, as the
                        // Italian list above already has it. `icon_board` is
                        // that same name again, on the space icon picker's tile.
                        'board', 'icon_board',
                        'duration_unit_hour', 'js.duration_unit_hour',
                        'files_type_audio',
                        'usage_superadmin',
                        // "Personal" is the Spanish word too.
                        'visibility_short_personal',
                        'year_scale_light', 'year_scale_some',
                        'workspace_plan', 'workspace_plan_label', 'workspace_new_plan_label',
                        // "General" is the Spanish word too.
                        'workspace_general', 'js.desktop_settings_workspace_general',
                        'ai_usage_col_plan', 'usage_plan_chip', 'system_workspaces_col_plan',
                        // Product names, not words — see the Italian list.
                        // "Individual" is also the Spanish word.
                        'plan_individual', 'plan_plus', 'plan_max',
                        'workspace_payments_total',
                        'gantt_view', 'js.gantt_view',
                        // A company's name — see the Italian list.
                        'mail_source_resend',
                        'google_calendar',
                        // "Personal" is the Spanish word too — the reader's own board.
                        'personal_space', 'js.personal_space'],
    ];

    public function test_every_locale_has_the_same_keys(): void
    {
        $reference = $this->flatten($this->load('en'));

        foreach (self::LOCALES as $locale) {
            if ($locale === 'en') {
                continue;
            }

            $keys = $this->flatten($this->load($locale));

            $this->assertSame(
                [],
                array_values(array_diff(array_keys($reference), array_keys($keys))),
                "lang/{$locale}/app.php is missing keys that lang/en has."
            );

            $this->assertSame(
                [],
                array_values(array_diff(array_keys($keys), array_keys($reference))),
                "lang/{$locale}/app.php has keys lang/en does not."
            );
        }
    }

    /**
     * Keys the screen BUILDS from a PHP constant, checked against the files.
     *
     * ⚠️ THESE ESCAPE EVERY OTHER GUARD IN THIS FILE. The notifications tab
     * writes `__('app.notify_channel_' . $channel)` and
     * `__('app.notify_event_' . $event)`, so the key never appears whole in
     * any source file — nothing that greps for a literal can see it, and
     * `test_every_locale_has_the_same_keys()` is happy as long as all three
     * locales are missing it equally, which is exactly what happens when a
     * channel is added to the constant and to nothing else. `push` shipped
     * that way: the column header rendered its own key.
     */
    public function test_every_channel_and_event_the_screen_names_has_a_string(): void
    {
        $built = [];

        foreach (\App\Services\TaskNotificationPreferences::CHANNELS as $channel) {
            $built[] = 'notify_channel_' . $channel;
        }

        foreach (\App\Services\TaskNotificationPreferences::EVENTS as $event) {
            $built[] = 'notify_event_' . $event;
        }

        foreach (self::LOCALES as $locale) {
            $strings = $this->flatten($this->load($locale));

            foreach ($built as $key) {
                $this->assertArrayHasKey(
                    $key,
                    $strings,
                    "lang/{$locale}/app.php has no {$key} — the notifications tab builds that key "
                    . 'from TaskNotificationPreferences, so the screen draws the key itself.'
                );
            }
        }
    }

    /**
     * No string names the product. It takes `:app` and is told.
     *
     * ⚠️ THE PRODUCT HAS BEEN CALLED FOUR THINGS IN THESE FILES AT ONCE —
     * "Tasks" (the module it was extracted from), "PiJu", "PiJu.App" and
     * "PiJu" — and one email footer managed three of them in a single
     * paragraph. None came from anywhere the product could change, so renaming
     * it meant finding every sentence by eye, in three languages.
     *
     * `config('app.name')` is the one answer, passed as `:app`. This asserts
     * the VALUES rather than the file text, so a comment may still say the name
     * — prose about the product is not a string sent to a reader.
     */
    public function test_no_string_writes_the_product_name_by_hand(): void
    {
        // ⚠️ EVERY FILE IN THE LOCALE, not just app.php. The maintenance page's
        // sentence lives in errors.php and the reset subject in passwords.php,
        // and both named the product outright.
        foreach (self::LOCALES as $locale) {
            foreach (glob(dirname(__DIR__, 2) . "/lang/{$locale}/*.php") ?: [] as $path) {
                $file = basename($path);

                /** @var array<string, mixed> $strings */
                $strings = require $path;

                array_walk_recursive(
                    $strings,
                    function ($value, $key) use ($locale, $file): void {
                        if (!is_string($value)) {
                            return;
                        }

                        $this->assertDoesNotMatchRegularExpression(
                            '/piju/i',
                            $value,
                            "lang/{$locale}/{$file}: {$key} names the product by hand. "
                            . "Write ':app' and pass ['app' => config('app.name')]."
                        );
                    }
                );
            }
        }
    }

    public function test_no_value_is_empty(): void
    {
        foreach (self::LOCALES as $locale) {
            foreach ($this->flatten($this->load($locale)) as $key => $value) {
                $this->assertNotSame('', trim((string) $value), "lang/{$locale}/app.php: {$key} is empty.");
            }
        }
    }

    public function test_translations_are_actually_translated(): void
    {
        $english = $this->flatten($this->load('en'));

        foreach (['it', 'es'] as $locale) {
            $strings = $this->flatten($this->load($locale));
            $untouched = [];

            foreach ($strings as $key => $value) {
                if (in_array($key, self::DELIBERATELY_UNTRANSLATED[$locale] ?? [], true)) {
                    continue;
                }

                if ((string) $value === (string) ($english[$key] ?? '')) {
                    $untouched[] = $key;
                }
            }

            $this->assertSame(
                [],
                $untouched,
                "lang/{$locale}/app.php still carries the English string for: "
                . implode(', ', $untouched)
                . '. Translate it, or list it in DELIBERATELY_UNTRANSLATED with a reason.'
            );
        }
    }

    public function test_the_untranslated_allowlist_is_not_stale(): void
    {
        // An entry naming a key that no longer exists, or one that has since
        // been translated, would quietly widen the exemption.
        $english = $this->flatten($this->load('en'));

        foreach (self::DELIBERATELY_UNTRANSLATED as $locale => $keys) {
            $strings = $this->flatten($this->load($locale));

            foreach ($keys as $key) {
                $this->assertArrayHasKey($key, $english, "Exempted key {$key} no longer exists.");
                $this->assertSame(
                    (string) $english[$key],
                    (string) $strings[$key],
                    "Exempted key {$key} is now translated in {$locale}; remove the exemption."
                );
            }
        }
    }

    /**
     * Every key the browser asks for is in the `js` block, and not merely
     * somewhere in the file.
     *
     * ⚠️ THE BLOCK IS THE ONLY PART THE BROWSER GETS. The controllers pass
     * `(array) __('app.js')` as `$translations`, so `window.t()` can only see
     * what is nested under `js`. A key that exists at the TOP level and not in
     * there resolves to the English fallback the JavaScript was written with —
     * silently, on every locale, and invisibly to the three tests above, which
     * only ever compare locales against each other.
     *
     * That is not hypothetical: `new_label` sat at the top level for exactly
     * that reason, so the Italian instances drew an English "New label…" in the
     * drawer's label picker.
     */
    public function test_every_key_the_javascript_asks_for_is_in_the_js_block(): void
    {
        $available = $this->load('en')['js'] ?? [];

        $this->assertNotSame([], $available, "lang/en/app.php has no `js` block.");

        foreach ($this->taskScripts() as $path) {
            $source = (string) file_get_contents($path);

            // Both shapes the product uses: the local `t(key, fallback)`
            // wrapper every file defines, and `window.t(...)` where one does
            // not.
            preg_match_all(
                "~(?:\\bwindow\\.t|\\bt)\\(\\s*'([a-z0-9_]+)'\\s*,~i",
                $source,
                $matches
            );

            foreach (array_unique($matches[1]) as $key) {
                $this->assertArrayHasKey(
                    $key,
                    $available,
                    basename($path) . " asks window.t() for '{$key}', which is not in lang/en/app.php's"
                        . " `js` block — so every locale renders the English fallback. A copy at the top"
                        . " level of the file does NOT count: the browser is only given the block."
                );
            }
        }
    }

    /**
     * @return array<int, string>
     */
    private function taskScripts(): array
    {
        $root = dirname(__DIR__, 2) . '/resources/js/web';
        $found = [];

        foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root)) as $file) {
            if ($file->isFile() && in_array(pathinfo($file->getFilename(), PATHINFO_EXTENSION), ['js', 'ts', 'tsx'], true)) {
                $found[] = $file->getPathname();
            }
        }

        sort($found);

        $this->assertNotSame([], $found, 'No web task scripts found to scan.');

        return $found;
    }

    public function test_placeholders_survive_translation(): void
    {
        // `:count` and friends are substituted by name. A translation that drops
        // one renders a sentence with a hole in it, and one that renames it
        // renders the literal `:cuenta`.
        $english = $this->flatten($this->load('en'));

        foreach (['it', 'es'] as $locale) {
            $strings = $this->flatten($this->load($locale));

            foreach ($english as $key => $value) {
                preg_match_all('~:([a-z_]+)~', (string) $value, $expected);
                preg_match_all('~:([a-z_]+)~', (string) ($strings[$key] ?? ''), $actual);

                sort($expected[1]);
                sort($actual[1]);

                $this->assertSame(
                    $expected[1],
                    $actual[1],
                    "lang/{$locale}/app.php: {$key} does not carry the same placeholders as English."
                );
            }
        }
    }

    /**
     * What quick add's repeat picker writes into the sentence, per locale.
     *
     * ⚠️ THE FIRST SPELLING IN AN ENTRY IS THE ONE A PICKER WRITES, and nothing
     * else would catch a table put in the wrong order: the parser sorts the
     * spellings by length before matching, so `giorni feriali|giorno feriale`
     * READS correctly and WRITES "ogni giorni feriali" — a phrase no Italian
     * speaker would type. The entries are listed singular-first for that
     * reason, and these are the phrases the menu composes from them.
     *
     * Read off the files rather than through `__()`, like everything else here.
     *
     * @return void
     */
    public function testTheRepeatPickerComposesAPhraseSomebodyWouldType(): void
    {
        $expected = [
            'en' => ['every day', 'every week', 'every month', 'every year', 'every weekday'],
            'it' => ['ogni giorno', 'ogni settimana', 'ogni mese', 'ogni anno', 'ogni giorno feriale'],
            'es' => ['cada día', 'cada semana', 'cada mes', 'cada año', 'cada día laborable'],
        ];

        foreach (self::LOCALES as $locale) {
            $words = $this->load($locale)['quick_add_words'];
            $every = $this->firstSpelling($words['every']);

            foreach (['day', 'week', 'month', 'year', 'weekday'] as $index => $unit) {
                $this->assertSame(
                    $expected[$locale][$index],
                    $every . ' ' . $this->firstSpelling($words[$unit]),
                    "The {$locale} repeat picker would write something else for '{$unit}'."
                );
            }
        }
    }

    /**
     * The spelling a picker writes, out of the pipe-separated list.
     *
     * The twin of `firstSpelling()` in web/chrome/quickAddStore.ts (`:437`),
     * which is what the repeat picker this test is about actually writes
     * through (`:1783-1784`). It was `web/quickAdd/box.ts:1453` until round
     * 4b-ii deleted that file.
     *
     * ⚠️ AND THERE ARE TWO COPIES IN THE BROWSER NOW, NOT ONE.
     * `ui/app/quickAdd/quickAddCalc.ts:1054` carries the same four lines for
     * the Tier A half, which cannot import from `web/`. Both are this one
     * line of arithmetic — take the text before the first pipe — so either
     * makes the same assertion true; it is recorded so that a reader hunting
     * the writer of a locale's repeat row finds both places it could be.
     *
     * @param string $entry
     * @return string
     */
    private function firstSpelling(string $entry): string
    {
        return trim(explode('|', $entry)[0]);
    }

    /**
     * @param string $locale
     * @return array<string, mixed>
     */
    private function load(string $locale): array
    {
        $path = dirname(__DIR__, 2) . "/lang/{$locale}/app.php";

        $this->assertFileExists($path);

        return require $path;
    }

    /**
     * Flatten one level of nesting, so `js.saved` is a key.
     *
     * @param array<string, mixed> $strings
     * @return array<string, string>
     */
    private function flatten(array $strings): array
    {
        $flat = [];

        foreach ($strings as $key => $value) {
            if (is_array($value)) {
                foreach ($value as $inner => $innerValue) {
                    $flat["{$key}.{$inner}"] = (string) $innerValue;
                }

                continue;
            }

            $flat[$key] = (string) $value;
        }

        return $flat;
    }
}
