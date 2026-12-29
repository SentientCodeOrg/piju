<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TasksNavigation;
use App\Services\TenantProvisioner;
use App\Support\Guide;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The in-app guide screen, Guide's file rules and the WordPress export.
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D8
 */
class GuideTest extends TestCase
{
    private int $tenant;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 971, 'name' => 'en', 'email' => 'en@guide.test', 'password' => 'x', 'language_preference' => 'en'],
            ['id' => 972, 'name' => 'it', 'email' => 'it@guide.test', 'password' => 'x', 'language_preference' => 'it'],
            ['id' => 973, 'name' => 'es', 'email' => 'es@guide.test', 'password' => 'x', 'language_preference' => 'es'],
        ]);

        $this->tenant = (new TenantProvisioner())->workspace('Guide Org', ownerId: 971);
    }

    private function as(int $id)
    {
        return $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find($id))
            ->withSession(['active_tenant_id' => $this->tenant]);
    }

    public function test_the_index_and_a_page_render_as_the_guide_screen_in_english(): void
    {
        $this->as(971)->get('/guide')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $page->component('App/Guide')
                ->where('page.key', 'index')
                ->where('page.title', Guide::page('index', 'en')['title'])
                ->where('prev', null)
                ->where('next.href', '/guide/getting-started')
                ->has('pages', count(Guide::keys()))
                ->where('labels.readOnWeb', 'Read on the website')
                ->where('websiteUrl', rtrim(config('app.website'), '/') . '/guide/');
        });
    }

    public function test_italian_reads_italian_and_a_locale_without_files_reads_english(): void
    {
        $this->as(972)->get('/guide')->assertInertia(fn (AssertableInertia $page) => $page
            ->where('page.title', Guide::page('index', 'it')['title'])
            ->where('labels.next', 'Successivo')
            ->where('page.html', fn ($html) => $html !== ''));

        $this->as(973)->get('/guide')->assertInertia(fn (AssertableInertia $page) => $page
            ->where('page.title', 'PiJu Guide')
            ->where('labels.next', 'Siguiente'));
    }

    public function test_headings_come_from_the_same_render_as_the_html(): void
    {
        $page = Guide::page('index', 'en');
        [$html, $headings] = \App\Services\TaskMarkdown::renderWithHeadings("## One\n\ntext\n\n## One\n", null, 'guide-');

        $this->assertSame(['guide-one', 'guide-one-2'], array_column($headings, 'id'));
        $this->assertStringContainsString('id="guide-one-2"', $html);
        $this->assertSame('PiJu Guide', $page['title']);
    }

    public function test_an_unknown_page_is_a_404_and_a_guest_is_sent_away(): void
    {
        $this->as(971)->get('/guide/nope')->assertNotFound();
        auth()->logout();
        $this->get('/guide')->assertRedirect();
    }

    public function test_the_menu_item_is_present_with_a_translated_label(): void
    {
        $item = TasksNavigation::items()['guide'] ?? null;

        $this->assertNotNull($item);
        $this->assertSame('/guide', $item['path']);
        $this->assertSame('Guide', __($item['label']));
        $this->assertSame('Guida', __($item['label'], [], 'it'));
    }

    public function test_the_public_url_is_english_until_the_locale_is_published(): void
    {
        config(['piju.guide_locales' => ['en']]);
        $this->assertStringEndsWith('/guide/tasks/', Guide::publicUrl('tasks', 'it'));
        $this->assertStringNotContainsString('/it/', Guide::publicUrl('tasks', 'it'));

        config(['piju.guide_locales' => ['en', 'it']]);
        $this->assertStringEndsWith('/it/guide/tasks/', Guide::publicUrl('tasks', 'it'));
        $this->assertStringEndsWith('/guide/', Guide::publicUrl('index', 'en'));
    }

    public function test_the_export_has_full_paths_parents_first_rewritten_links_and_no_script(): void
    {
        $file = tempnam(sys_get_temp_dir(), 'guide');
        $this->artisan('piju:guide-export', ['path' => $file, '--app-host' => 'web.piju.app'])->assertExitCode(0);
        $rows = json_decode((string) file_get_contents($file), true);
        unlink($file);

        $paths = array_column($rows, 'path');
        $this->assertSame('guide', $paths[0]);
        $this->assertContains('guide/getting-started', $paths);
        $this->assertSame(['it', 'it/guide'], array_slice($paths, array_search('it', $paths), 2));

        foreach ($rows as $row) {
            $this->assertSame(['path', 'locale', 'title', 'content', 'translation_of'], array_keys($row));
            $this->assertStringNotContainsString('<script', $row['content']);
            // Every parent is earlier in the file.
            if (str_contains($row['path'], '/')) {
                $this->assertContains(dirname($row['path']), array_slice($paths, 0, array_search($row['path'], $paths)));
            }
        }

        $en = $rows[0];
        $it = $rows[array_search('it/guide', $paths)];
        $this->assertSame('en', $en['locale']);
        $this->assertSame('it', $it['locale']);
        $this->assertSame('guide', $it['translation_of']);
        $this->assertStringContainsString('href="/guide/getting-started/"', $en['content']);
        $this->assertStringContainsString('href="/it/guide/getting-started/"', $it['content']);
        $this->assertSame('Italiano', $rows[array_search('it', $paths)]['title']);
    }

    public function test_the_export_names_its_host_and_refuses_to_guess_one(): void
    {
        $file = tempnam(sys_get_temp_dir(), 'guide');
        config(['piju.hosts.app' => '']);
        $this->artisan('piju:guide-export', ['path' => $file])->assertExitCode(1);

        config(['piju.hosts.app' => 'web.example.test']);
        $this->artisan('piju:guide-export', ['path' => $file])->assertExitCode(0);
        $all = (string) file_get_contents($file);
        unlink($file);

        $this->assertStringContainsString('href=\"https://web.example.test/', $all);
        $this->assertStringNotContainsString('localhost', $all);
    }
}
