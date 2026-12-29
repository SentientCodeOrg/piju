<?php

namespace Tests\Unit\Tasks;

use PHPUnit\Framework\TestCase;

/**
 * Every word the email-to-task surface asks for, in all three languages.
 *
 * ⚠️ THE LANG ARRAYS ARE `require`d, NOT `trans()`ed — the rule AGENTS.md states
 * and the only rule that works. A missing key returns the KEY, which is a truthy
 * string, so `assertStringContainsString(__('app.mail_secret_note'), $html)`
 * passes on a screen that is printing `app.mail_secret_note` to the reader.
 * Every rendered assertion in {@see \SentientOS\Tests\Tasks\MailSettingsScreenTest}
 * is vacuous without this file. It boots no container, so `__()` is not even
 * available: the test can only be written the correct way.
 *
 * ⚠️ AND THE LIST IS SCANNED, NOT TYPED. A hand-kept list of forty keys drifts
 * the first time a sentence is renamed — and drifts SILENTLY, because a stale
 * entry fails loudly while a new key nobody added to it is simply not checked.
 * The four files below are the whole surface; anything `tasks.…` they mention is
 * checked.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/MailSettingsStringsTest.php
 */
final class MailSettingsStringsTest extends TestCase
{
    /** Every file that names a string on this surface. */
    private const SOURCES = [
        'app/Http/Controllers/MailSettingsController.php',
        'app/Http/Controllers/SystemMailboxController.php',
        'app/Http/Requests/MailboxSettingsRequest.php',
        // ⚠️ NOT THE BLADE FILES ANY MORE. `/account/email` is a React screen
        // on Inertia since dev-docs/2026-09-05-react-settings-dialog.md batch
        // 6 (the system mailbox went the same way on 2026-09-02, above) and
        // every sentence it draws is built in `MailSettingsController::
        // show()`, already listed — the Tier A view
        // (`packages/ui/components/settings/EmailView.tsx`) and its container
        // translate nothing. `email.blade.php` and
        // `partials/email-body.blade.php` are gone with the flip that
        // deleted the vanilla modal's `?panel=1` fragment; every key they
        // once named was already a key the controller named too, so their
        // removal cost no coverage.
        // The system mailbox is a React screen since 2026-09-05 and its every sentence is built in the controller.
        // The pipeline's own two, so the sentence a reader meets in the drawer
        // and the title a subjectless mail gets are covered by the same sweep.
        'app/Services/Mail/TasksInboundMailService.php',
        'app/Services/TaskTimeline.php',
    ];

    /**
     * @param string $locale
     * @return array<string, mixed>
     */
    private function lang(string $locale): array
    {
        return require dirname(__DIR__, 3) . '/lang/' . $locale . '/app.php';
    }

    /**
     * Every `tasks.…` key the four files name, without duplicates.
     *
     * @return array<int, string>
     */
    private function keysUsed(): array
    {
        $keys = [];

        foreach (self::SOURCES as $path) {
            $file = dirname(__DIR__, 3) . '/' . $path;

            $this->assertFileExists($file);

            // `__('app.something')` in PHP and in Blade alike.
            //
            // ⚠️ THE TRAILING `[,)]` IS WHAT EXCLUDES A CONCATENATED KEY, and it
            // is needed: TaskTimeline builds `__('app.type_' . $kind)` and
            // `__('app.event_approval_' . $outcome)`, whose literal halves are
            // not keys and never will be. Both are guarded by their own
            // known-value helpers, which is where that risk actually lives.
            preg_match_all(
                "/__\(\s*'(app\.[a-z0-9_]+)'\s*[,)]/",
                (string) file_get_contents($file),
                $found
            );

            foreach ($found[1] as $key) {
                $keys[$key] = true;
            }
        }

        return array_keys($keys);
    }

    public function testEveryStringOnTheSurfaceExistsInEveryLanguage(): void
    {
        $keys = $this->keysUsed();

        // Guards the whole file from passing vacuously on a regex that has
        // stopped matching anything.
        $this->assertGreaterThan(30, count($keys));

        foreach (['en', 'it', 'es'] as $locale) {
            $lang = $this->lang($locale);

            foreach ($keys as $key) {
                $this->assertArrayHasKey(
                    substr($key, strlen('app.')),
                    $lang,
                    "lang/{$locale}/app.php is missing {$key}, which the screen would print to the reader as its own key"
                );
            }
        }
    }

    // ⚠️ AND THERE IS DELIBERATELY NO "are they actually translated" TEST HERE.
    // {@see \SentientOS\Tests\Tasks\TasksTranslationsTest} already sweeps every
    // key in the file for a value byte-identical to English, and it carries the
    // allowlist that makes such a sweep honest — the entries that are the same
    // word on purpose, each with its reason. A second sweep here would need a
    // second allowlist, which is a second thing to keep in step and the first
    // place a waiver would be granted without an argument. That file is where
    // `mail_imap_username_label` and `mail_imap_password_label` are waived for
    // Italian, and only for Italian.
}
