<?php

/**
 * Generate Theme Tokens Command
 *
 * Writes `resources/css/tokens.css` AND `resources/js/tokens.ts` from
 * `config/theme.php`, so that the stylesheets, the React tree and the two
 * layouts that inline their CSS all read one palette.
 *
 * ⚠️ TWO OUTPUTS, ONE COMMAND, AND THE SECOND IS NOT OPTIONAL. Tier A
 * components draw with `@piju/ui` primitives, which have no stylesheet and no
 * inheritance, so `var(--accent)` resolves to nothing for them — they read the
 * generated TypeScript instead. A build that wrote one file and not the other
 * would paint half the application. See
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §13.
 *
 * ⚠️ THE CONFIG STAYS THE ONLY SOURCE. Nothing is authored here and nothing is
 * authored in the output; this is a projection, the same arrangement
 * {@see GenerateJsTranslations} has for `lang/{locale}/app.php`. Edit the
 * colour in config, run the build, done.
 *
 * ⚠️ THE OUTPUT IS GENERATED AND GITIGNORED, and the build runs this before
 * Vite (see package.json's `build`, `dev` and `pretest` scripts). Committing it
 * would make a second place the palette lives and a second thing to forget to
 * update — the precise fault this command exists to remove.
 *
 * ⚠️ AND `@vite` THROWS ON A NAME IT CANNOT FIND, which is the loud failure we
 * want. `layouts/admin.blade.php` names `resources/css/tokens.css`, and
 * `vite.config.js` globs `resources/css/*.css` — so a build that skipped this
 * command dies on the manifest rather than serving an unpainted application.
 *
 * Usage:
 *   php artisan theme:css
 *   php artisan theme:css --check    (write nothing; exit 1 if stale)
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Support\Theme;
use Illuminate\Console\Command;
use Throwable;

class GenerateThemeTokens extends Command
{
    /** @var string */
    protected $signature = 'theme:css {--check : Verify the generated stylesheet is current without writing it}';

    /** @var string */
    protected $description = 'Write resources/css/tokens.css and resources/js/tokens.ts from config/theme.php';

    /**
     * @return int
     */
    public function handle(): int
    {
        try {
            $files = [
                'resources/css/tokens.css' => Theme::css(),
                'resources/js/tokens.ts' => Theme::typescript(),
            ];
        } catch (Throwable $e) {
            // ⚠️ LOUD. Theme::tokens() throws on a name or a value the
            // allowlist refuses, and a command that shrugged that off would
            // leave the previous file in place and report success.
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        if ($this->option('check')) {
            // ⚠️ EVERY FILE IS CHECKED, NOT THE FIRST STALE ONE. `--check` is
            // read by whoever is about to be told what to run, and being told
            // about the stylesheet, running the command, and then being told
            // about the module is two round trips for one answer.
            $stale = [];

            foreach ($files as $relative => $body) {
                $path = base_path($relative);

                if (!is_file($path) || file_get_contents($path) !== $body) {
                    $stale[] = $relative;
                }
            }

            if ($stale !== []) {
                $this->error(implode(' and ', $stale) . ' is stale or missing.');
                $this->line('Run: php artisan theme:css');

                return self::FAILURE;
            }

            $this->info('Generated tokens are current.');

            return self::SUCCESS;
        }

        foreach ($files as $relative => $body) {
            if (file_put_contents(base_path($relative), $body) === false) {
                $this->error('Could not write ' . $relative);

                return self::FAILURE;
            }
        }

        $this->info(sprintf(
            'Wrote %d tokens to resources/css/tokens.css and resources/js/tokens.ts.',
            count(Theme::tokens())
        ));

        return self::SUCCESS;
    }
}
