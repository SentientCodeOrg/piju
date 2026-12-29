<?php

namespace Tests\Tasks;

use App\Services\TaskSort;
use PHPUnit\Framework\TestCase;

/**
 * The column glyphs the browser falls back to, and the ones the server owns.
 *
 * ⚠️ THIS EXISTS BECAUSE A SECOND TABLE OF ICONS WAS WRITTEN IN JAVASCRIPT,
 * which is the thing `list.blade.php:686-696` warns against in its own words:
 * the column's picture is stated on the server "rather than keeping a second
 * table of icons in JavaScript". A React payload had no `data-col-icon` to
 * read, so the batch that drew the column menu mirrored `TaskSort::ICONS`
 * client-side and said so in its report. `MineScreen::columns()` now ships an
 * `icon` on every column and the mirror is a FIXTURE fallback — but a fallback
 * that disagrees with the server is still a wrong glyph waiting for the one
 * caller that reaches it, so the two are compared here.
 */
class MineColumnIconsAgreeTest extends TestCase
{
    /** Where the browser keeps its fallback. */
    private const SOURCE = __DIR__.'/../../packages/ui/components/app/mine/MineColumnHead.tsx';

    /** @return array<string, string> */
    private function browserGlyphs(): array
    {
        $source = file_get_contents(self::SOURCE);

        $this->assertIsString($source, 'MineColumnHead.tsx could not be read.');
        $this->assertSame(
            1,
            preg_match('/const MINE_COLUMN_GLYPHS: Record<string, string> = \{(.*?)\};/s', $source, $block),
            'MineColumnHead.tsx no longer declares MINE_COLUMN_GLYPHS.'
        );

        preg_match_all("/(\w+):\s*'([^']+)'/", $block[1], $found, PREG_SET_ORDER);

        $glyphs = [];

        foreach ($found as $entry) {
            $glyphs[$entry[1]] = $entry[2];
        }

        return $glyphs;
    }

    public function test_every_glyph_the_browser_names_is_the_one_the_server_would_send(): void
    {
        $glyphs = $this->browserGlyphs();

        $this->assertNotEmpty($glyphs, 'The browser fallback table is empty.');

        foreach ($glyphs as $key => $drawn) {
            $this->assertSame(
                'fas '.TaskSort::iconFor($key),
                $drawn,
                sprintf(
                    'Column "%s" is drawn as "%s" in the browser and "fas %s" by TaskSort. '
                    .'The server owns this glyph; the browser copy has to follow it.',
                    $key,
                    $drawn,
                    TaskSort::iconFor($key)
                )
            );
        }
    }

    public function test_an_unnamed_column_falls_back_to_the_field_glyph(): void
    {
        // A board's own custom field is the case `iconFor()` has no entry for,
        // and both sides answer it the same way.
        $this->assertSame(TaskSort::FIELD_ICON, TaskSort::iconFor('field:17'));

        $source = file_get_contents(self::SOURCE);

        $this->assertStringContainsString(
            "'fas ".TaskSort::FIELD_ICON."'",
            (string) $source,
            'The browser fallback no longer answers an unknown column with the field glyph.'
        );
    }
}
