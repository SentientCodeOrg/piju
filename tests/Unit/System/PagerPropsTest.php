<?php

namespace Tests\Unit\System;

use App\Services\System\Pager;
use App\Support\Formatter;
use Tests\TestCase;

/**
 * `Pager::props()`, standing in for the Blade pager include,
 * `app.system.partials.pager` — one call replacing that include and the
 * `$pager`/`$path`/`$query` three-argument contract it needed. That partial
 * was deleted on 2026-09-05 when the AI-spend page crossed to React, the
 * last `/system` screen still rendered as Blade; no live path renders it.
 *
 * ⚠️ EXTENDS `Tests\TestCase`, NOT PHPUnit'S OWN. `showing` goes through
 * `__('app.system_pager_showing', …)` and `Formatter::number()`, both of which
 * need a booted application — the same reason `pager.blade.php` itself only
 * ever renders inside one.
 */
final class PagerPropsTest extends TestCase
{
    public function test_a_single_page_needs_no_control_and_carries_no_urls(): void
    {
        $pager = Pager::from(null, 10, 50);

        $props = $pager->props('/system/users', []);

        $this->assertSame(1, $props['page']);
        $this->assertFalse($props['needed']);
        $this->assertFalse($props['hasPrevious']);
        $this->assertFalse($props['hasNext']);
        $this->assertNull($props['previousUrl']);
        $this->assertNull($props['nextUrl']);
    }

    public function test_page_one_of_three_has_no_previous_url(): void
    {
        $pager = Pager::from('1', 125, 50);

        $props = $pager->props('/system/users', []);

        $this->assertTrue($props['needed']);
        $this->assertFalse($props['hasPrevious']);
        $this->assertNull($props['previousUrl']);
        $this->assertTrue($props['hasNext']);
        $this->assertNotNull($props['nextUrl']);
    }

    public function test_page_two_of_three_carries_the_search_query_and_the_right_page_on_both_urls(): void
    {
        $pager = Pager::from('2', 125, 50);

        $props = $pager->props('/system/users', ['q' => 'marketing']);

        $this->assertTrue($props['hasPrevious']);
        $this->assertTrue($props['hasNext']);

        // Page 1 carries no explicit `page` parameter — Pager::url()'s own
        // rule, which props() must not reimplement differently.
        $this->assertSame('/system/users?q=marketing', $props['previousUrl']);
        $this->assertSame('/system/users?q=marketing&page=3', $props['nextUrl']);
    }

    public function test_showing_matches_the_blade_partials_own_sentence(): void
    {
        $pager = Pager::from('2', 125, 50);

        $props = $pager->props('/system/users', []);

        $this->assertSame(51, $props['first']);
        $this->assertSame(100, $props['last']);
        $this->assertSame(125, $props['matched']);

        $expected = __('app.system_pager_showing', [
            'first' => Formatter::number(51, 0),
            'last' => Formatter::number(100, 0),
            'matched' => Formatter::number(125, 0),
        ]);

        $this->assertSame($expected, $props['showing']);
    }
}
