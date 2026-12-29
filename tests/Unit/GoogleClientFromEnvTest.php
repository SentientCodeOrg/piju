<?php

namespace Tests\Unit;

use App\Services\Google\GoogleCalendarSettings;
use App\Support\Settings;
use Tests\UnitTestCase;

/**
 * The Google client comes from the environment, and from nowhere else.
 *
 * It used to be a `settings` pair, which under row-level security is a pair
 * per WORKSPACE — and nothing in this product ever wrote it, so every
 * calendar tab said "not configured" and named a screen that is not here.
 */
class GoogleClientFromEnvTest extends UnitTestCase
{
    public function test_the_pair_is_read_from_the_environment(): void
    {
        config([
            'services.google.client_id' => ' id.apps.googleusercontent.com ',
            'services.google.client_secret' => 'secret',
        ]);

        $this->assertSame('id.apps.googleusercontent.com', GoogleCalendarSettings::clientId());
        $this->assertSame('secret', GoogleCalendarSettings::clientSecret());
        $this->assertTrue(GoogleCalendarSettings::isConfigured());
    }

    /** Half a pair is no client: an id with no secret cannot finish the flow. */
    public function test_half_a_pair_is_not_configured(): void
    {
        config(['services.google.client_id' => 'id', 'services.google.client_secret' => null]);

        $this->assertFalse(GoogleCalendarSettings::isConfigured());
    }

    /** ⚠️ A ROW LEFT BEHIND BY THE OLD SCHEME IS NOT A CLIENT. */
    public function test_a_stored_setting_is_ignored(): void
    {
        config(['services.google.client_id' => null, 'services.google.client_secret' => null]);
        Settings::set('google_calendar_client_id', 'id');
        Settings::set('google_calendar_client_secret', 'secret');
        Settings::clearCache();

        $this->assertFalse(GoogleCalendarSettings::isConfigured());
    }
}
