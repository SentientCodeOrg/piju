<?php

namespace App\Services\Google;

/**
 * The product's Google OAuth client, and whether there is one at all.
 *
 * ⚠️ PRODUCT-WIDE, WHILE THE TOKENS IT MINTS ARE PER-PERSON. These two values
 * identify the *application* to Google; the grant they produce identifies a
 * person. One client for the whole product, `GOOGLE_CLIENT_ID` and
 * `GOOGLE_CLIENT_SECRET` in the environment, read through
 * `config('services.google')` — so connecting a calendar is one press and a
 * Google consent screen, the way Todoist does it, and nobody has to be handed
 * a client pair first.
 *
 * ⚠️ IT WAS A `settings` PAIR, and here that was a pair PER WORKSPACE:
 * `settings` is tenant-scoped under row-level security. Nothing in this
 * product wrote it — the "Settings, Integrations" screen the message named is
 * Sentient OS's — so every calendar tab said "not configured" for ever. And a
 * console sync reading `settings` with no tenant context would have read
 * nothing, quietly; the environment is the same from a request and from cron.
 *
 * ⚠️ NOT CONFIGURED IS A FIRST-CLASS STATE, not a misconfiguration. A
 * deployment may never turn this on, and every screen that offers the feature
 * asks {@see isConfigured()} first — without a client it shows the reader
 * what would be needed rather than a button that cannot work.
 *
 * @package App\Services\Google
 */
final class GoogleCalendarSettings
{
    /**
     * Whether this deployment can start an OAuth flow at all.
     *
     * @return bool
     */
    public static function isConfigured(): bool
    {
        return self::clientId() !== '' && self::clientSecret() !== '';
    }

    /**
     * @return string Empty when unset.
     */
    public static function clientId(): string
    {
        return trim((string) config('services.google.client_id', ''));
    }

    /**
     * @return string Empty when unset.
     */
    public static function clientSecret(): string
    {
        return trim((string) config('services.google.client_secret', ''));
    }
}
