<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Config;
use Tests\TestCase;

class PublicPagesTest extends TestCase
{
    public function test_public_documents_have_no_laravel_routes(): void
    {
        Config::set('piju.hosts.app', 'web.piju.test');
        Config::set('piju.hosts.auth', 'piju.test');

        foreach (['privacy', 'terms', 'security', 'non-profits', 'imprint'] as $slug) {
            $this->get('http://web.piju.test/' . $slug)->assertNotFound();
        }
    }

    public function test_product_host_is_not_indexed(): void
    {
        Config::set('piju.hosts.app', 'web.piju.test');
        Config::set('piju.hosts.auth', 'piju.test');

        $this->get('http://web.piju.test/robots.txt')
            ->assertOk()->assertSee('Disallow: /');
        $this->get('http://web.piju.test/sitemap.xml')->assertNotFound();
    }
}
