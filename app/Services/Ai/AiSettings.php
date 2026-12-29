<?php

namespace App\Services\Ai;

use App\Support\Settings;

/**
 * AI-assist settings. Global keys shared by every module (`ai_model`,
 * `ai_monthly_cap_usd`) and per-module keys (`ai_{module}_enabled`,
 * `ai_{module}_instructions`) live in `settings`.
 *
 * ⚠️ THE API KEY IS THE ENVIRONMENT'S, NOT A SETTING. `ANTHROPIC_API_KEY`,
 * read through `config('services.anthropic.key')`. It used to be a `settings`
 * row, encrypted with Laravel Crypt — which was one key per Sentient OS
 * instance, and there one database WAS one workspace. Here `settings` is
 * tenant-scoped under row-level security, so the same row would have been one
 * key per workspace, set by whichever admin found the page, and the tab
 * still told them to look for a "Settings → AI" screen this product does not
 * have. One product, one bill, one key, set where the other credentials are;
 * it is never in the database and never returned to the browser (see
 * hasApiKey()).
 */
final class AiSettings
{
    public const DEFAULT_MODEL = 'claude-sonnet-5';

    /** Modules with an AI-assist surface. Guards config-key construction. */
    public const MODULES = ['newsletter', 'ticketing', 'donorcare', 'accounting', 'advance_expenses', 'forms', 'petitions', 'donation_forms', 'fundraising', 'tasks'];

    /**
     * Resolves the AI configuration for one module: global key/model/cap +
     * the module's enable flag and instructions.
     *
     * @param string $module One of self::MODULES.
     * @return AiConfig
     */
    public static function forModule(string $module): AiConfig
    {
        self::assertModule($module);

        return new AiConfig(
            enabled: Settings::get("ai_{$module}_enabled", '0') === '1',
            apiKey: self::apiKey(),
            model: self::model(),
            monthlyCapUsd: self::monthlyCapUsd(),
            instructions: (string) Settings::get("ai_{$module}_instructions", ''),
        );
    }

    /**
     * How one module slug is written in the interface.
     *
     * A plain ucfirst() renders the underscored slugs as "Donation_forms" and
     * "Advance_expenses". The map holds only the ones that need it; everything
     * else is title-cased from the slug, so a module added to MODULES appears
     * correctly without being listed here.
     *
     * Deliberately not translated: these are the product's own module names,
     * they are the same in every locale, and a missing translation key would
     * render as the key itself.
     *
     * @param string $module Module slug; need not be one of MODULES.
     * @return string
     */
    public static function moduleLabel(string $module): string
    {
        return match ($module) {
            'donorcare' => 'DonorCare',
            'meetpoll' => 'MeetPoll',
            default => ucwords(str_replace('_', ' ', $module)),
        };
    }

    /**
     * Month-to-date spend for every module that has one, including the quiet ones.
     *
     * The raw query only returns modules that have actually spent something
     * this month, so a newly wired module was invisible on the settings page
     * until its first call — indistinguishable from one that does not exist.
     * Every known module is listed at zero instead.
     *
     * Rows for a module NOT in MODULES are kept rather than dropped: a slug
     * that was renamed still spent real money, and hiding it would make the
     * per-module figures fail to add up to the total beside them.
     *
     * @param array<string, float> $spend From AiUsage::monthToDateByModule().
     * @return array<string, float> module => USD, dearest first.
     */
    public static function spendByModule(array $spend): array
    {
        $out = array_fill_keys(self::MODULES, 0.0);

        foreach ($spend as $module => $usd) {
            $out[(string) $module] = (float) $usd;
        }

        // Dearest first: the module worth looking at is the one costing the
        // most, not the one whose slug sorts first.
        uksort($out, fn (string $a, string $b) => [$out[$b], self::moduleLabel($a)]
            <=> [$out[$a], self::moduleLabel($b)]);

        return $out;
    }

    /**
     * Returns the globally configured model id.
     *
     * @return string
     */
    public static function model(): string
    {
        return (string) Settings::get('ai_model', self::DEFAULT_MODEL) ?: self::DEFAULT_MODEL;
    }

    /**
     * Returns the monthly spend cap in USD (0 = no cap).
     *
     * ⚠️ NO ROW IS NOT "NO CAP". Nothing in the product writes
     * `ai_monthly_cap_usd`, and the key is the operator's, so an unset cap
     * falls back to `services.anthropic.monthly_cap_usd` (the environment's
     * `ANTHROPIC_MONTHLY_CAP_USD`). A stored NUMBER still wins — an explicit
     * `0` keeps meaning no cap — but an empty or non-numeric row is treated as
     * unset: `(float) ''` is 0, which would read as "no cap".
     *
     * @return float
     */
    public static function monthlyCapUsd(): float
    {
        $stored = Settings::get('ai_monthly_cap_usd');

        return is_numeric($stored)
            ? (float) $stored
            : (float) config('services.anthropic.monthly_cap_usd', 20);
    }

    /**
     * Checks if an API key is configured without returning it.
     *
     * @return bool
     */
    public static function hasApiKey(): bool
    {
        return self::apiKey() !== '';
    }

    /**
     * The API key from the environment, or empty string if unset.
     *
     * @return string
     */
    public static function apiKey(): string
    {
        return trim((string) config('services.anthropic.key', ''));
    }

    /**
     * Persists the global (app-settings) values: model + monthly cap.
     *
     * @param array{model:string, monthly_cap_usd:float} $input
     * @return void
     */
    public static function saveGlobalSettings(array $input): void
    {
        Settings::set('ai_model', trim($input['model']) ?: self::DEFAULT_MODEL);
        Settings::set('ai_monthly_cap_usd', (string) max(0.0, $input['monthly_cap_usd']));
    }

    /**
     * Persists one module's enable flag + instructions.
     *
     * @param string $module One of self::MODULES.
     * @param array{enabled:bool, instructions:string} $input
     * @return void
     */
    public static function saveModuleSettings(string $module, array $input): void
    {
        self::assertModule($module);
        Settings::set("ai_{$module}_enabled", $input['enabled'] ? '1' : '0');
        Settings::set("ai_{$module}_instructions", $input['instructions']);
    }

    /**
     * Whether notes may be sent to the AI (D6 of the notes bigger-items plan).
     *
     * ⚠️ NOT A `MODULES` ENTRY. Note calls are metered as `tasks` (`Ai::MODULE`),
     * and `MODULES` feeds the spend table, which would show a permanent $0
     * "Notes" row. A note call needs the tasks module usable AND this switch.
     */
    public static function notesEnabled(): bool
    {
        return Settings::get('ai_notes_enabled', '0') === '1';
    }

    /**
     * Which AI actions a note in `$tenantId` may offer: `tasks` (Make tasks
     * also needs `notes`, since it sends the body) and `notes` (Summarise,
     * Rewrite). Read by tenant id, not the acting workspace, because a list of
     * notes can span workspaces. Fails closed.
     *
     * @return array{notes: bool, tasks: bool}
     */
    public static function noteActionsFor(int $tenantId): array
    {
        try {
            $on = \Illuminate\Support\Facades\DB::table('settings')
                ->where('tenant_id', $tenantId)
                ->whereIn('setting_key', ['ai_tasks_enabled', 'ai_notes_enabled'])
                ->pluck('setting_value', 'setting_key');
        } catch (\Throwable) {
            return ['notes' => false, 'tasks' => false];
        }

        $tasks = self::hasApiKey() && ($on['ai_tasks_enabled'] ?? '0') === '1';

        return ['notes' => $tasks && ($on['ai_notes_enabled'] ?? '0') === '1', 'tasks' => $tasks];
    }

    public static function saveNotesEnabled(bool $enabled): void
    {
        Settings::set('ai_notes_enabled', $enabled ? '1' : '0');
    }

    private static function assertModule(string $module): void
    {
        if (!in_array($module, self::MODULES, true)) {
            throw new \InvalidArgumentException("Unknown AI module: {$module}");
        }
    }
}
