<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Config;
use Tests\TestCase;

class LandingPageTest extends TestCase
{
    public function test_product_root_requires_login(): void
    {
        Config::set('piju.hosts.app', 'web.piju.test');
        Config::set('piju.hosts.auth', 'piju.test');

        $this->get('http://web.piju.test/')->assertRedirect(route('login'));
    }

    public function test_laravel_has_no_public_landing_view(): void
    {
        $this->assertFileDoesNotExist(resource_path('views/landing.blade.php'));
    }
}
