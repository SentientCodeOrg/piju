<?php

namespace Tests\Unit;

use App\Support\Locales;
use PHPUnit\Framework\TestCase;

class LocaleDirectionTest extends TestCase
{
    public function test_direction_matches_the_shared_client_fixture(): void
    {
        $rows = json_decode(file_get_contents(dirname(__DIR__).'/fixtures/locale-direction.json'), true, flags: JSON_THROW_ON_ERROR);
        foreach ($rows as [$locale, $direction]) {
            $this->assertSame($direction, Locales::direction($locale), $locale ?? 'null');
        }
    }
}
