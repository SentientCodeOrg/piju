<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Prove that mail leaves this deployment.
 *
 * ⚠️ IT EXISTS BECAUSE THE FAILURE IS SILENT. `MAIL_MAILER=log` is a working
 * configuration in every sense the application can see: the second-factor code
 * is minted, hashed and stored, the notification is dispatched, the request
 * succeeds, and nothing anywhere says the message did not leave the box. The
 * first person to learn is somebody who turned on "code by email" and can no
 * longer sign in — and their way back is a recovery code they may not have
 * kept. So there is a command that answers the question directly.
 *
 * ⚠️ AND IT NAMES THE MAILER BEFORE IT SENDS. "Sent" through the `log` mailer
 * and "sent" through Resend read identically at the call site, so printing
 * which one is in force is most of the value here.
 *
 * @package App\Console\Commands
 */
class MailTest extends Command
{
    protected $signature = 'piju:mail-test
                            {address : Where to send it}';

    protected $description = 'Send one message through the configured mailer, and say which one that was';

    public function handle(): int
    {
        $address = trim((string) $this->argument('address'));

        if (!filter_var($address, FILTER_VALIDATE_EMAIL)) {
            $this->error("'{$address}' is not an email address.");

            return self::FAILURE;
        }

        $mailer = (string) config('mail.default');
        $from = (string) config('mail.from.address');

        $this->line("mailer:  {$mailer}");
        $this->line("from:    {$from}");
        $this->line("to:      {$address}");

        try {
            Mail::raw(
                'This is a test from ' . config('app.name') . '. If it reached you, the mailer works.',
                static fn ($message) => $message->to($address)->subject(config('app.name') . ' mail test')
            );
        } catch (Throwable $e) {
            // ⚠️ THE WHOLE MESSAGE, unlike everywhere else in this product. A
            // refusal from a mail API names the domain that is not verified or
            // the key that is wrong, and whoever is running this command is the
            // person who has to fix exactly that.
            $this->error('Refused: ' . $e->getMessage());

            return self::FAILURE;
        }

        if ($mailer === 'log') {
            // ⚠️ NOT A SUCCESS, THOUGH NOTHING THREW. The `log` mailer writes
            // the message to the logger and stops — and with LOG_LEVEL at
            // `warning` the debug record it writes is dropped as well, so the
            // message is nowhere at all.
            $this->warn('Nothing was delivered: the `log` mailer writes to the logger instead of sending.');
            $this->warn('Set MAIL_MAILER=resend (and RESEND_API_KEY) to send for real, then rebuild the config cache.');

            return self::FAILURE;
        }

        $this->info('Handed to the mailer without complaint. Check the inbox.');

        return self::SUCCESS;
    }
}
