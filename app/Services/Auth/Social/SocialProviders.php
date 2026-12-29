<?php

namespace App\Services\Auth\Social;

/**
 * Which consumer identity providers this deployment can actually use.
 *
 * ⚠️ A SLUG NOT IN THIS LIST DOES NOT EXIST, and that is how the routes answer.
 * `/login/{provider}` takes a path segment, so without a lookup that refuses,
 * every unknown word would be a page that starts a flow to nowhere — and every
 * MISCONFIGURED provider would be a button that redirects to a consent screen
 * for an empty client id.
 *
 * ⚠️ `4l1`, `ripa-network` AND `redefine-food` ARE TAKEN. `identities.provider`
 * still holds rows under those slugs from the Sentient OS handoff removed on
 * 2026-11-19, and the pair (provider, subject) is what a person IS here — a
 * provider added under one of them would inherit those rows.
 *
 * @package App\Services\Auth\Social
 */
final class SocialProviders
{
    /**
     * Every provider this application knows how to talk to, configured or not.
     *
     * @return array<string, SocialProvider>
     */
    public static function all(): array
    {
        $out = [];

        foreach ([new GoogleProvider(), new AppleProvider()] as $provider) {
            $out[$provider->slug()] = $provider;
        }

        return $out;
    }

    /**
     * The ones a deployment holds credentials for, in the order they are drawn.
     *
     * @return array<int, SocialProvider>
     */
    public static function configured(): array
    {
        return array_values(array_filter(
            self::all(),
            static fn (SocialProvider $provider): bool => $provider->isConfigured()
        ));
    }

    /**
     * One provider by slug, or null when there is nothing usable behind it.
     *
     * ⚠️ UNKNOWN AND UNCONFIGURED ANSWER THE SAME, on purpose. Telling a
     * stranger apart which of the two they hit says whether this deployment has
     * an Apple key, which is a fact about the deployment and not about them.
     *
     * @param string $slug
     * @return SocialProvider|null
     */
    public static function usable(string $slug): ?SocialProvider
    {
        $provider = self::all()[$slug] ?? null;

        return $provider !== null && $provider->isConfigured() ? $provider : null;
    }

    /**
     * A provider's label, for a row on the profile.
     *
     * @param string $slug
     * @return string The slug itself when nothing is configured under it.
     */
    public static function label(string $slug): string
    {
        return (string) config("social.providers.{$slug}.label", $slug);
    }
}
