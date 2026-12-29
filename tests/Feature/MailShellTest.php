<?php

namespace Tests\Feature;

use App\Notifications\ResetPassword;
use App\Notifications\TwoFactorCode;
use App\Support\MailPalette;
use App\Support\Theme;
use Illuminate\Notifications\Messages\MailMessage;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\UnitTestCase;

/**
 * The envelope all five of this product's emails are written on.
 *
 * ⚠️ THE FAILURES THIS GUARDS AGAINST ARE INVISIBLE AT THE SENDER. A mail is
 * rendered here and read somewhere nobody in this repository can see, weeks
 * later, in a client that rewrote the body first — so the two ways it breaks
 * are silent ones: a colour a mail client drops (leaving ink and ground the
 * same), and a template that renders somewhere other than where it was meant
 * to. Both are asserted below.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Feature/MailShellTest.php
 */
final class MailShellTest extends UnitTestCase
{
    public function test_mail_document_direction_uses_the_rendering_locale(): void
    {
        foreach (['ar' => 'rtl', 'he' => 'rtl', 'fa' => 'rtl', 'en' => 'ltr'] as $locale => $direction) {
            app()->setLocale($locale);
            $html = view('app.emails.notification', self::everyMail()['notification'][1])->render();
            $this->assertMatchesRegularExpression('/<html\s+lang="'.$locale.'"\s+dir="'.$direction.'"/', $html);
            $this->assertStringContainsString('<table dir="ltr" role="presentation"', $html, 'The product mark must never mirror.');
        }
    }

    /**
     * @return array<string, array{0: string, 1: array<string, mixed>}>
     */
    public static function everyMail(): array
    {
        return [
            'notification' => ['app.emails.notification', [
                'name' => 'Ada', 'headline' => 'A task is assigned to you',
                'title' => 'Ship the invoice importer', 'actorName' => 'Grace',
                'url' => 'https://web.piju.app/items/42/open',
                'settingsUrl' => 'https://web.piju.app/account/notifications',
            ]],
            'batch' => ['app.emails.notification-batch', [
                'name' => 'Ada',
                'rows' => [[
                    'headline' => 'Someone mentions you in a comment',
                    'title' => 'Rewrite the onboarding copy',
                    'actorName' => 'Grace',
                    'url' => 'https://web.piju.app/items/12/open',
                ]],
                'alsoWaiting' => 2,
                'settingsUrl' => 'https://web.piju.app/account/notifications',
            ]],
            'digest' => ['app.emails.digest', [
                'name' => 'Ada',
                'deadlines' => [[
                    'name' => 'Ship the invoice importer', 'context' => 'Billing',
                    'date_formatted' => '2 Sep', 'days_remaining' => -3,
                ]],
                'settingsUrl' => 'https://web.piju.app/account/notifications',
            ]],
            // The invitation wears the same envelope as the two auth mails —
            // same view, a different payload — so the shell's rules are held to
            // its longest lines and its own action button too.
            'invitation' => ['app.emails.auth-notice', [
                'greeting' => 'Join Marketing',
                'introLines' => [
                    'Ada has invited you to join Marketing on PijuApp, where their team keeps its work.',
                    'The invitation is for new@example.test.',
                ],
                'outroLines' => ['The link works once, and for 14 days.'],
                'actionText' => 'Accept the invitation',
                'actionUrl' => 'https://web.piju.app/join/a-token',
            ]],
            'auth' => ['app.emails.auth-notice', [
                'greeting' => 'Hello', 'introLines' => ['Somebody asked to reset the password.'],
                'outroLines' => ['The link stops working in 60 minutes.'],
                'actionText' => 'Choose a new password',
                'actionUrl' => 'https://piju.app/reset-password/a-token',
            ]],
        ];
    }

    /**
     * @param string $view
     * @param array<string, mixed> $data
     * @return void
     */
    #[DataProvider('everyMail')]
    public function test_every_mail_is_a_whole_document_wearing_the_mark(string $view, array $data): void
    {
        $html = view($view, $data)->render();

        $this->assertStringContainsString('<!DOCTYPE html>', $html, $view . ' is a fragment, not a document.');
        $this->assertStringContainsString('name="color-scheme" content="light dark"', $html);
        $this->assertStringContainsString('>PiJu</td>', $html, $view . ' does not carry the wordmark.');

        // ⚠️ THE MARK IS THE FILE `App\Support\Mark` WRITES, NOT ONE DRAWN BESIDE
        // IT. This file's tile was an indigo square with a tick in it for a month
        // after the tick stopped being the mark: nothing generated it and nothing
        // read it.
        $this->assertStringContainsString(rtrim(config('app.url'), '/') . '/icon-192.png?v=', $html, $view . ' does not carry the mark from the application host.');
        $this->assertStringNotContainsString('✓', $html, $view . ' still carries the tick the mark stopped being.');
        $this->assertStringContainsString('prefers-color-scheme: dark', $html, $view . ' has no dark palette.');
    }

    /**
     * ⚠️ THE ONE THAT CANNOT BE SEEN FROM HERE. Webmail resolves no custom
     * property and no `color-mix()`; it DROPS the declaration instead, with no
     * error anywhere, which paints the card's ink in whatever the client's own
     * default is — black on black in a dark inbox. Every colour in a mail has
     * to be a literal, which is what {@see MailPalette} exists to guarantee and
     * what this asserts of the rendered output.
     *
     * @param string $view
     * @param array<string, mixed> $data
     * @return void
     */
    #[DataProvider('everyMail')]
    public function test_no_mail_ships_a_colour_a_client_cannot_resolve(string $view, array $data): void
    {
        $html = view($view, $data)->render();

        $this->assertStringNotContainsString('var(--', $html, $view . ' carries a custom property.');
        $this->assertStringNotContainsString('color-mix(', $html, $view . ' carries a color-mix().');
    }

    /**
     * ⚠️ THE INBOX LINE IS WRITTEN BY SOMEBODY. Absent, the client fills it
     * with whatever text comes first — which in four of these five is the
     * greeting, so a list of them would read "Hello Ada," five times over.
     *
     * @param string $view
     * @param array<string, mixed> $data
     * @return void
     */
    #[DataProvider('everyMail')]
    public function test_every_mail_writes_its_own_preheader(string $view, array $data): void
    {
        $html = view($view, $data)->render();

        $preheader = trim(strip_tags((string) preg_replace(
            '/^.*?mso-hide:all;">(.*?)<\/div>.*$/s',
            '$1',
            $html
        )));

        $this->assertNotSame('', trim(str_replace(["\u{200C}", "\u{00A0}"], '', $preheader)), $view . ' has an empty preheader.');
    }

    /**
     * ⚠️ EVERY MAIL, NOT EVERY MAIL WITH A NOTICE. The sign-in code has no
     * unsubscribe line — there is nothing to unsubscribe from — so it is the
     * one that would have ended on a six-digit number and nothing else.
     *
     * @param string $view
     * @param array<string, mixed> $data
     * @return void
     */
    #[DataProvider('everyMail')]
    public function test_every_mail_is_signed_off(string $view, array $data): void
    {
        $html = view($view, $data)->render();

        $this->assertStringContainsString('&copy; ' . date('Y'), $html, $view . ' carries no copyright line.');
        $this->assertStringContainsString((string) config('app.copyright_holder'), $html);
        $this->assertStringContainsString((string) config('app.website'), $html);
    }

    public function test_the_footer_names_the_product_rather_than_the_module(): void
    {
        [$view, $data] = self::everyMail()['notification'];

        $html = view($view, $data)->render();

        // ⚠️ `config('app.name')`, NOT A LITERAL. The three notice strings said
        // "Tasks", "PiJu" and "PijuApp" — three names for one product, in one
        // footer, none of them coming from anywhere the product could change.
        $this->assertStringContainsString((string) config('app.name'), $html);
        $this->assertStringNotContainsString(':app', $html, 'The placeholder reached the reader.');
    }

    /**
     * ⚠️ THE BUILDER IS STILL THE BUILDER. `->view()` changes who renders a
     * MailMessage, not how it is written — and `PasswordResetTest` reads
     * `actionUrl` off this very object to pin the reset link to the sign-in
     * host. A template that took the URL as a parameter of its own would leave
     * that assertion reading a property nothing sets.
     */
    public function test_the_reset_mail_renders_on_the_shell_and_keeps_its_action(): void
    {
        $person = new class {
            public string $email = 'ada@piju.test';

            public function getEmailForPasswordReset(): string
            {
                return $this->email;
            }
        };

        $mail = (new ResetPassword('a-token'))->toMail($person);

        $this->assertInstanceOf(MailMessage::class, $mail);
        $this->assertSame('app.emails.auth-notice', $mail->view);
        $this->assertStringContainsString('/reset-password/a-token', (string) $mail->actionUrl);

        $html = view($mail->view, $mail->data())->render();

        $this->assertStringContainsString($mail->actionText, $html);
        // The address in full, under the card: a button is a link whose
        // destination is invisible, and this is a mail about a password.
        $this->assertStringContainsString((string) $mail->actionUrl, $html);
    }

    /**
     * ⚠️ THE CODE WAS `'**' . $code . '**'`, which only ever rendered because
     * Laravel's markdown theme was rendering it. On the product's own envelope
     * that arrives as asterisks around the one thing the reader has to retype.
     */
    public function test_the_sign_in_code_is_shown_as_a_code_and_not_as_markdown(): void
    {
        $mail = (new TwoFactorCode('418902', 10))->toMail(new \stdClass());

        $this->assertSame('app.emails.auth-notice', $mail->view);

        $html = view($mail->view, $mail->data())->render();

        $this->assertStringContainsString('418902', $html);
        $this->assertStringNotContainsString('**418902**', $html);
        $this->assertStringNotContainsString('**', $html);
    }

    public function test_the_palette_refuses_a_token_no_mail_client_could_read(): void
    {
        // `--hover` is a color-mix(), which is exactly the shape that must not
        // reach a mail body.
        $this->assertArrayHasKey('hover', Theme::tokens(Theme::LIGHT));
        $this->assertArrayNotHasKey('hover', MailPalette::literals(Theme::LIGHT));

        $this->expectException(RuntimeException::class);

        MailPalette::swatch('hover');
    }

    /**
     * ⚠️ A DARK MAP THAT IS MISSING A TOKEN IS NOT A MISSING DECLARATION.
     * `Theme::tokens(DARK)` answers `[]` for a product shipping light only, and
     * a dark block built from that would emit `background: !important`.
     */
    public function test_the_dark_half_falls_back_to_the_light_one(): void
    {
        $pair = MailPalette::pair(['accent', 'ink']);

        foreach (['accent', 'ink'] as $token) {
            $this->assertMatchesRegularExpression('/^#[0-9A-Fa-f]{3,8}$/', $pair['light'][$token]);
            $this->assertMatchesRegularExpression('/^#[0-9A-Fa-f]{3,8}$/', $pair['dark'][$token]);
        }
    }
}
