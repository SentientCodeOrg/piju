<?php

namespace SentientOS\Tests\Tasks;

use Tests\TestCase;

/**
 * What a task email says about itself — the per-event notification and the
 * daily digest alike.
 *
 * ⚠️ THIS IS A CONSENT TEST, NOT A COPY TEST. Task email is on by default
 * (TaskNotificationPreferences::defaults()), so the recipient never asked for
 * it; the only thing that makes that acceptable is the line telling them where
 * to switch it off. If this file goes red, the product is sending unsolicited
 * mail with no visible way out — fix the template, do not relax the assertion.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskNotificationEmailBodyTest.php
 */
final class TaskNotificationEmailBodyTest extends TestCase
{
    /**
     * @param array<string, mixed> $overrides
     * @return string
     */
    private function render(array $overrides = []): string
    {
        return view('app.emails.notification', $overrides + [
            'name' => 'Rita',
            'headline' => 'Assigned to you',
            'title' => 'Ship it',
            'actorName' => 'Bo',
            'url' => 'https://example.test/items/1/open',
            'settingsUrl' => 'https://example.test/account/notifications',
        ])->render();
    }

    public function test_the_body_says_why_it_arrived_and_where_to_stop_it(): void
    {
        $html = $this->render();

        $this->assertStringContainsString(__('app.notify_email_footer', ['app' => config('app.name')]), $html);
        $this->assertStringContainsString(__('app.notify_email_manage', ['app' => config('app.name')]), $html);
        $this->assertStringContainsString('/account/notifications', $html);
    }

    /**
     * ⚠️ The link is optional — `getFullUrl()` is missing from some console
     * bootstraps — so the sentence has to stand on its own. Losing the URL may
     * cost the reader a click; it may never cost them the notice.
     */
    public function test_the_notice_survives_a_missing_settings_url(): void
    {
        $html = $this->render(['settingsUrl' => null]);

        $this->assertStringContainsString(__('app.notify_email_manage', ['app' => config('app.name')]), $html);
        $this->assertStringNotContainsString('href="/settings', $html);
    }

    /**
     * The whole file is staff-written free text reaching an HTML body, so the
     * template escapes everything. A title that is a script tag must arrive as
     * text.
     */
    public function test_the_title_is_escaped(): void
    {
        $html = $this->render(['title' => '<script>alert(1)</script>']);

        $this->assertStringNotContainsString('<script>alert(1)</script>', $html);
        $this->assertStringContainsString('&lt;script&gt;', $html);
    }

    /**
     * @param array<string, mixed> $overrides
     * @return string
     */
    private function renderDigest(array $overrides = []): string
    {
        return view('app.emails.digest', $overrides + [
            'name' => 'Rita',
            'deadlines' => [
                ['name' => 'Ship it', 'context' => 'Ops', 'date_formatted' => '20/08/2026', 'days_remaining' => 1],
            ],
            'settingsUrl' => 'https://example.test/account/notifications',
        ])->render();
    }

    /**
     * ⚠️ The digest needs the notice as much as the notification does: absent
     * means ON for `tasks_deadline_digest`, so its readers never asked for it
     * either — and until now the mail told them why it arrived without telling
     * them where to stop it.
     */
    public function test_the_digest_says_where_to_stop_it_too(): void
    {
        $html = $this->renderDigest();

        $this->assertStringContainsString(__('app.digest_footer', ['app' => config('app.name')]), $html);
        $this->assertStringContainsString(__('app.notify_email_manage', ['app' => config('app.name')]), $html);
        $this->assertStringContainsString('/account/notifications', $html);
    }

    public function test_the_digest_notice_survives_a_missing_settings_url(): void
    {
        $html = $this->renderDigest(['settingsUrl' => null]);

        $this->assertStringContainsString(__('app.notify_email_manage', ['app' => config('app.name')]), $html);
        $this->assertStringNotContainsString('href="/settings', $html);
    }

    /**
     * Every locale the product ships has to carry the notice — a missing key
     * returns the key itself, which would put `app.notify_email_manage` in
     * front of a reader instead of a sentence.
     */
    public function test_every_locale_has_the_notice_strings(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            $strings = require base_path('lang/' . $locale . '/app.php');

            $this->assertArrayHasKey('notify_email_footer', $strings, $locale);
            $this->assertArrayHasKey('notify_email_manage', $strings, $locale);
            $this->assertArrayHasKey('digest_footer', $strings, $locale);
        }
    }
}
