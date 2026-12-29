<?php

namespace Tests\Unit;

use App\Services\Ai\AiSettings;
use App\Support\Settings;
use Tests\UnitTestCase;

/**
 * The AI key comes from the environment, and from nowhere else.
 *
 * It used to be a `settings` row — which, under row-level security, is a row
 * per WORKSPACE, so an account importing three instances could end up with
 * three keys and a tab telling every admin to set one on a screen this product
 * does not have. One product, one key, `ANTHROPIC_API_KEY`.
 */
class AiApiKeyTest extends UnitTestCase
{
    public function test_the_key_is_read_from_the_environment(): void
    {
        config(['services.anthropic.key' => ' sk-from-env ']);

        $this->assertSame('sk-from-env', AiSettings::apiKey());
        $this->assertTrue(AiSettings::hasApiKey());
    }

    public function test_no_key_in_the_environment_is_no_key(): void
    {
        config(['services.anthropic.key' => null]);

        $this->assertSame('', AiSettings::apiKey());
        $this->assertFalse(AiSettings::hasApiKey());
    }

    /** ⚠️ A ROW LEFT BEHIND BY THE OLD SCHEME IS NOT A KEY. */
    public function test_a_stored_setting_is_ignored(): void
    {
        config(['services.anthropic.key' => null]);
        Settings::set('ai_api_key', 'anything');
        Settings::clearCache();

        $this->assertFalse(AiSettings::hasApiKey());
    }
}
