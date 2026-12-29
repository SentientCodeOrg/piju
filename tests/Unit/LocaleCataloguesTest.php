<?php

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

class LocaleCataloguesTest extends TestCase
{
    public function test_new_catalogues_keep_every_key_and_interpolation_token(): void
    {
        $root = dirname(__DIR__, 2).'/lang';
        foreach (['fr', 'de', 'pl', 'ro', 'nl', 'da', 'el', 'bg', 'sv', 'nb', 'fi', 'cs', 'sk', 'hu', 'uk', 'tr', 'id', 'ja', 'ko', 'zh-Hans', 'pt-BR', 'pt-PT'] as $locale) {
            foreach (glob($root.'/en/*.php') as $source) {
                $expected = $this->flatten(require $source);
                $actual = $this->flatten(require $root.'/'.$locale.'/'.basename($source));
                $this->assertSame(array_keys($expected), array_keys($actual), $locale.'/'.basename($source));
                foreach ($expected as $key => $value) {
                    $label = $locale.'/'.basename($source).'.'.$key;
                    // The parser's word lists are alternatives, not choices: their count is the
                    // language's own, and an empty list means the locale parses no words.
                    if (str_starts_with($key, 'quick_add_words.')) {
                        continue;
                    }
                    $this->assertNotSame('', trim($actual[$key]), $label);
                    $this->assertSame($this->tokens($value), $this->tokens($actual[$key]), $label);
                    $choices = explode('|', $value);
                    $translated = explode('|', $actual[$key]);
                    $this->assertCount(count($choices), $translated, $label);
                    foreach ($choices as $i => $choice) {
                        if (preg_match('/^\s*(\{\d+\}|\[\d+,\*\])/', $choice, $match)) {
                            $this->assertStringStartsWith($match[1], ltrim($translated[$i]), $label);
                        }
                    }
                }
            }
        }
    }

    private function flatten(array $strings, string $prefix = ''): array
    {
        $flat = [];
        foreach ($strings as $key => $value) {
            $path = $prefix.$key;
            if (is_array($value)) {
                $flat += $this->flatten($value, $path.'.');
            } else {
                $flat[$path] = $value;
            }
        }
        ksort($flat);
        return $flat;
    }

    private function tokens(string $value): array
    {
        preg_match_all('/(?<!\w):[A-Za-z_][A-Za-z_0-9]*|\{[^{}]*\}|\[[0-9*, ]+\]|<[^>]+>|https?:\/\/[^\s<>]+/', $value, $matches);
        sort($matches[0]);
        return $matches[0];
    }
}
