<?php

namespace Tests\Feature;

use Tests\TestCase;

/** The two files that let a task or note link tapped in another app open the phone app. */
class MobileAppLinksTest extends TestCase
{
    public function test_apple_app_site_association_claims_only_the_task_and_note_links(): void
    {
        $this->get('/.well-known/apple-app-site-association')
            ->assertOk()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson(['applinks' => ['details' => [[
                'appIDs' => ['NVV546PCYR.app.piju.mobile', 'NVV546PCYR.app.piju.mobile.dev'],
                'components' => [['/' => '/t/*'], ['/' => '/items/*/open'], ['/' => '/tasks/items/*/open'], ['/' => '/notes/*/open']],
            ]]]]);
    }

    public function test_assetlinks_names_the_configured_fingerprints_and_is_a_404_without_one(): void
    {
        config(['services.android.cert_sha256' => 'AA:BB, CC:DD']);

        $this->get('/.well-known/assetlinks.json')
            ->assertOk()
            ->assertJsonPath('0.target.package_name', 'app.piju.mobile')
            ->assertJsonPath('0.target.sha256_cert_fingerprints', ['AA:BB', 'CC:DD']);

        config(['services.android.cert_sha256' => null]);

        $this->get('/.well-known/assetlinks.json')->assertNotFound();
    }
}
