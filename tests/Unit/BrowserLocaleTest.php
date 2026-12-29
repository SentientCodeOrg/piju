<?php

namespace Tests\Unit;

use App\Support\BrowserLocale;
use Tests\UnitTestCase;

/**
 * Reading `Accept-Language`.
 *
 * ⚠️ ON `UnitTestCase` RATHER THAN PHPUnit'S OWN, and only just: nothing here
 * touches the database, but {@see \App\Support\Locales::isShipped()} asks
 * `base_path()` which language directories exist, and that needs the container.
 * The schema and the seed are skipped, which is the whole point of that base
 * class.
 *
 * ⚠️ ASSERTED AGAINST THE DIRECTORIES THAT SHIP, NOT AGAINST A LIST IN HERE.
 * The supported locale directories are what `lang/` holds, and `hr` is chosen for the
 * "nothing shipped" cases precisely because it does not — a test that hard-coded
 * its own set would keep passing after a language was added or removed.
 *
 * @package Tests\Unit
 */
class BrowserLocaleTest extends UnitTestCase
{
    public function test_regional_catalog_tags_are_negotiated_only_when_present(): void
    {
        // A private fixture tree exercises discovery without advertising draft
        // catalogs to another session's generator or production language picker.
        $base = $this->app->basePath();
        $fixture = sys_get_temp_dir().'/piju-locale-tags-'.bin2hex(random_bytes(8));
        $tags = ['en', 'lb', 'ca', 'gl', 'oc-provenc', 'nap', 'scn', 'sc'];
        foreach ($tags as $tag) mkdir($fixture.'/lang/'.$tag, 0777, true);

        try {
            $this->app->setBasePath($fixture);
            foreach (['lb-LU' => 'lb', 'ca-ES' => 'ca', 'gl-ES' => 'gl', 'nap-IT' => 'nap', 'scn-IT' => 'scn', 'sc-IT' => 'sc', 'oc-provenc' => 'oc-provenc', 'OC-PROVENC-GRCLASS' => 'oc-provenc'] as $tag => $locale) {
                $this->assertSame($locale, BrowserLocale::negotiate($tag.',en;q=0.8'));
                $this->assertTrue(\App\Support\Locales::isShipped($locale));
            }
            $this->assertSame('en', BrowserLocale::negotiate('oc,en;q=0.8'));
            $this->assertSame('en', BrowserLocale::negotiate('oc-provenc-grmistr,en;q=0.8'));
            $this->assertFalse(\App\Support\Locales::isShipped('nap/../en'));
            $this->assertFalse(\App\Support\Locales::isShipped('oc-provenc/../../en'));
            $this->assertSame(['ca', 'en', 'gl', 'lb', 'nap', 'oc-provenc', 'sc', 'scn'], \App\Support\Locales::shipped());
        } finally {
            $this->app->setBasePath($base);
            foreach ($tags as $tag) rmdir($fixture.'/lang/'.$tag);
            rmdir($fixture.'/lang');
            rmdir($fixture);
        }
    }

    public function test_a_plain_language_is_taken(): void
    {
        $this->assertSame('it', BrowserLocale::negotiate('it'));
    }

    /**
     * ⚠️ THE COMMONEST HEADER THERE IS, and the one every browser sends: the
     * region-tagged form first, the bare language behind it. `it-IT` ships
     * nothing, so answering it means falling back to `it` rather than moving
     * on to the next entry.
     */
    public function test_a_region_falls_back_to_its_language(): void
    {
        $this->assertSame('it', BrowserLocale::negotiate('it-IT,it;q=0.9,en;q=0.8'));
    }

    public function test_french_and_german_regions_use_their_shipped_language(): void
    {
        $this->assertSame('fr', BrowserLocale::negotiate('fr-CA,fr;q=0.9,en;q=0.8'));
        $this->assertSame('de', BrowserLocale::negotiate('de-CH,de;q=0.9,en;q=0.8'));
        $this->assertSame('Français', \App\Support\Locales::name('fr'));
        $this->assertSame('Deutsch', \App\Support\Locales::name('de'));
    }

    public function test_new_locale_regions_use_their_shipped_language(): void
    {
        foreach (['pl-PL', 'ro-RO', 'nl-BE', 'da-DK', 'el-GR', 'bg-BG'] as $tag) {
            $this->assertSame(substr($tag, 0, 2), BrowserLocale::negotiate($tag.',en;q=0.8'));
        }
    }

    public function test_regional_portuguese_and_simplified_chinese_are_distinct(): void
    {
        foreach (['pt-BR' => 'pt-BR', 'pt_BR' => 'pt-BR', 'pt-PT' => 'pt-PT', 'pt' => 'pt-PT', 'pt-AO' => 'pt-PT', 'zh-Hans-CN' => 'zh-Hans', 'zh-CN' => 'zh-Hans', 'zh-SG' => 'zh-Hans', 'zh' => 'zh-Hans', 'no-NO' => 'nb', 'nb-NO' => 'nb'] as $tag => $locale) {
            $this->assertSame($locale, BrowserLocale::negotiate($tag.',en;q=0.8'));
        }
        foreach (['zh-Hant', 'zh-Hant-CN', 'zh-TW', 'zh-HK'] as $tag) {
            $this->assertSame('en', BrowserLocale::negotiate($tag.',en;q=0.8'));
        }
        $this->assertFalse(\App\Support\Locales::isShipped('pt'));
        $this->assertContains('pt-BR', \App\Support\Locales::shipped());
        $this->assertContains('pt-PT', \App\Support\Locales::shipped());
        $this->assertFalse(\App\Support\Locales::isShipped('pt-../../en'));
    }

    public function test_an_underscore_is_read_like_a_hyphen(): void
    {
        $this->assertSame('es', BrowserLocale::negotiate('es_MX'));
    }

    /**
     * ⚠️ THE REASON `q` IS PARSED AT ALL. Entries do not arrive sorted — a
     * proxy that rebuilds the header need not preserve any order — and reading
     * them in transmission order answers English here, which is the exact
     * mistake the parameter exists to prevent.
     */
    public function test_the_weight_decides_and_not_the_order(): void
    {
        $this->assertSame('it', BrowserLocale::negotiate('en;q=0.2,it;q=0.9'));
    }

    /**
     * ⚠️ `usort` IS NOT STABLE, so two entries of equal weight could come back
     * in either order — and with no `q` at all, every entry weighs 1.0. The
     * header's own order is the tie-break and this is what pins it.
     */
    public function test_equal_weights_keep_the_headers_order(): void
    {
        $this->assertSame('es', BrowserLocale::negotiate('es,it'));
        $this->assertSame('it', BrowserLocale::negotiate('it,es'));
    }

    public function test_a_language_this_application_does_not_carry_is_skipped(): void
    {
        $this->assertSame('es', BrowserLocale::negotiate('hr-HR,hr;q=0.9,es;q=0.8'));
    }

    public function test_nothing_shipped_in_the_header_is_no_answer(): void
    {
        $this->assertNull(BrowserLocale::negotiate('hr-HR,hr;q=0.9,et;q=0.8'));
    }

    /**
     * ⚠️ A WILDCARD IS NOT A LANGUAGE. `*` says "anything will do", which is a
     * fact about the reader's tolerance rather than about the reader — and
     * taking it as a tag would put an asterisk in front of `is_dir('lang/*')`.
     */
    public function test_a_wildcard_is_not_a_language(): void
    {
        $this->assertNull(BrowserLocale::negotiate('*'));
        $this->assertSame('it', BrowserLocale::negotiate('*;q=0.1,it;q=0.9'));
    }

    /**
     * ⚠️ THE SECOND SUBTAG IS NOT ALWAYS A REGION. `zh-Hans-CN` and `sr-Latn`
     * are real tags whose middle piece is a script, and pasting one straight in
     * would build `lang/zh_HANS` — a directory that cannot exist. Anything that
     * is not two letters degrades to the bare language.
     */
    public function test_a_script_subtag_degrades_to_the_bare_language(): void
    {
        $this->assertSame('es', BrowserLocale::negotiate('es-Latn-419'));
    }

    public function test_junk_is_no_answer(): void
    {
        $this->assertNull(BrowserLocale::negotiate(null));
        $this->assertNull(BrowserLocale::negotiate(''));
        $this->assertNull(BrowserLocale::negotiate(',,;;,'));
        $this->assertNull(BrowserLocale::negotiate('../../etc/passwd'));
        $this->assertNull(BrowserLocale::negotiate('it/../en'));
    }

    /**
     * ⚠️ THE WORK IS BOUNDED BEFORE THE PARSE, NOT AFTER IT. Anything at all
     * can send this header, so a megabyte of comma-separated junk has to cost a
     * `strlen` and a refusal — and the refusal is safe, because a header that
     * long is not a browser reporting a language.
     */
    public function test_an_absurdly_long_header_is_refused_outright(): void
    {
        $this->assertNull(BrowserLocale::negotiate('it,' . str_repeat('en,', 5000)));
    }

    /**
     * ⚠️ AND A LONG-BUT-PLAUSIBLE HEADER IS STILL READ. The cap is there to
     * stop an attack, not to stop somebody who has eight languages configured,
     * so the two cases are pinned together — one refused, one answered.
     */
    public function test_a_realistic_multi_language_header_is_read(): void
    {
        $this->assertSame(
            'es',
            BrowserLocale::negotiate('hr-HR,hr;q=0.9,et-EE;q=0.8,et;q=0.7,hr;q=0.6,es-ES;q=0.5,es;q=0.4,en;q=0.3')
        );
    }
}
