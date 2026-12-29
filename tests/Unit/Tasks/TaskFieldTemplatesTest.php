<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Models\FieldDefinition;
use App\Services\TaskFieldTemplates;
use PHPUnit\Framework\TestCase;

/**
 * The starting points the settings screen offers.
 *
 * ⚠️ NO CONTAINER. The catalogue is pure PHP carrying translation KEYS, exactly
 * like {@see \App\Services\TasksNavigation} — which is what lets this run
 * under the plain PHPUnit harness, and what stops anybody putting a `__()` call
 * in it.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/TaskFieldTemplatesTest.php
 */
final class TaskFieldTemplatesTest extends TestCase
{
    public function testStatusIsOffered(): void
    {
        $this->assertContains(TaskFieldTemplates::STATUS, TaskFieldTemplates::keys());
        $this->assertNotNull(TaskFieldTemplates::find(TaskFieldTemplates::STATUS));
    }

    public function testHealthAndEffortAreOffered(): void
    {
        foreach ([TaskFieldTemplates::HEALTH, TaskFieldTemplates::EFFORT] as $key) {
            $this->assertContains($key, TaskFieldTemplates::keys());
            $this->assertNotNull(TaskFieldTemplates::find($key));
        }
    }

    public function testReviewAndWaitingOnAreOffered(): void
    {
        foreach ([TaskFieldTemplates::REVIEW, TaskFieldTemplates::WAITING_ON] as $key) {
            $this->assertContains($key, TaskFieldTemplates::keys());
            $this->assertNotNull(TaskFieldTemplates::find($key));
        }
    }

    /**
     * ⚠️ `task_field_definitions.template_key` IS `string(40)`. A longer key
     * would be TRUNCATED by MySQL rather than refused, and a truncated key
     * folds into nothing on My Tasks while "one per board" quietly stops
     * holding — the exact silent failure `createFromTemplate()` throws about.
     */
    public function testEveryKeyFitsTheColumn(): void
    {
        foreach (TaskFieldTemplates::keys() as $key) {
            $this->assertLessThanOrEqual(40, strlen($key), $key);
        }
    }

    /**
     * ⚠️ EVERY TEMPLATE IS A DROPDOWN. What a template saves is the choices
     * box; a text, number or date one would save a name and nothing else,
     * which is not worth a button on the settings screen.
     */
    public function testEveryTemplateIsASelect(): void
    {
        foreach (TaskFieldTemplates::TEMPLATES as $key => $template) {
            $this->assertSame(FieldDefinition::TYPE_SELECT, $template['type'], $key);
        }
    }

    /**
     * ⚠️ An unknown key is a stale page, not an emergency: the endpoint reaches
     * this from a form post, and a 500 on a button somebody pressed twice is
     * worse than a sentence.
     */
    public function testAnUnknownKeyIsNullRatherThanAThrow(): void
    {
        $this->assertNull(TaskFieldTemplates::find('nope'));
        $this->assertFalse(TaskFieldTemplates::knows('nope'));
        $this->assertFalse(TaskFieldTemplates::knows(null));
        $this->assertFalse(TaskFieldTemplates::knows(12));
    }

    /**
     * ⚠️ EVERY TEMPLATE HAS TO BE A TYPE THE PRODUCT CAN STORE, VALIDATE AND
     * DRAW. A template naming a sixth type would create a column of blanks.
     */
    public function testEveryTemplateNamesAKnownType(): void
    {
        foreach (TaskFieldTemplates::TEMPLATES as $key => $template) {
            $this->assertContains(
                $template['type'],
                FieldDefinition::TYPES,
                sprintf('Template "%s" names a type this module cannot draw.', $key)
            );
        }
    }

    /**
     * ⚠️ TRANSLATION KEYS, NOT WORDS. The service resolves them at the moment a
     * field is created, in the reader's language; a template carrying English
     * would hand every instance an English column name.
     *
     * ⚠️ AND EVERY COLOUR IS A SIX-DIGIT HEX, because it ends up in a `style`
     * attribute. The service and the model both re-check it; a template that
     * shipped `red` would simply arrive colourless, which is a bug nothing
     * would report.
     */
    public function testNamesAreKeysAndColoursAreHexes(): void
    {
        foreach (TaskFieldTemplates::TEMPLATES as $key => $template) {
            $this->assertStringStartsWith('app.', $template['name'], $key);

            foreach ($template['choices'] as $choice) {
                $this->assertStringStartsWith('app.', $choice['label'], $key);
                $this->assertMatchesRegularExpression('/^#[0-9a-fA-F]{6}$/', $choice['color'], $key);
            }
        }
    }

    /**
     * A dropdown with no choices is refused by the service, so a template that
     * declared none could never be added at all.
     */
    public function testASelectTemplateOffersChoices(): void
    {
        foreach (TaskFieldTemplates::TEMPLATES as $key => $template) {
            if ($template['type'] === FieldDefinition::TYPE_SELECT) {
                $this->assertNotEmpty($template['choices'], $key);
            }
        }
    }

    /**
     * ⚠️ THE CHIP PUTS THE COLOUR ON `color`, NOT ON THE BACKGROUND.
     * `.tasks-choice-chip` is 0.68rem text tinted with the choice's hex, so a
     * value from the light end of the palette — `--line`, `#d5dce8` — is an
     * answer the reader cannot read, on a board nobody would think to blame
     * the template for.
     *
     * The bound is the palette's own lightest usable value: slate `#94a3b8`,
     * which "To do" has always been drawn in, measures ≈ 0.36 here.
     */
    public function testNoChoiceIsPalerThanTheLightestTheModuleAlreadyUses(): void
    {
        foreach (TaskFieldTemplates::TEMPLATES as $key => $template) {
            foreach ($template['choices'] as $choice) {
                $this->assertLessThanOrEqual(
                    0.45,
                    $this->relativeLuminance($choice['color']),
                    sprintf('Template "%s" offers %s, too pale to read as chip text.', $key, $choice['color'])
                );
            }
        }
    }

    /**
     * ⚠️ TRANSLATED IN EVERY LOCALE THE PRODUCT SHIPS, and asserted by READING
     * THE ARRAYS rather than by calling `trans()`. A missing `__()` key returns
     * the key itself, which is truthy — a `trans()`-based check would pass on
     * the fallback and the settings screen would draw the chip labelled
     * `app.template_health`, because `space-settings-body.blade.php` builds
     * that label as `__('app.template_' . $key)` and never sees a failure.
     */
    public function testEveryTemplateKeyIsTranslatedInEveryLocale(): void
    {
        foreach (['en', 'es', 'it'] as $locale) {
            $strings = require __DIR__ . '/../../../lang/' . $locale . '/app.php';

            foreach (TaskFieldTemplates::TEMPLATES as $key => $template) {
                $wanted = [$template['name']];

                foreach ($template['choices'] as $choice) {
                    $wanted[] = $choice['label'];
                }

                foreach ($wanted as $translationKey) {
                    $short = substr($translationKey, strlen('app.'));

                    // A nested key would need a walk rather than a lookup, and
                    // no template has one: the settings chip reads them off the
                    // top level.
                    $this->assertStringNotContainsString('.', $short, $translationKey);

                    $this->assertArrayHasKey(
                        $short,
                        $strings,
                        sprintf('lang/%s/app.php is missing "%s" for template "%s".', $locale, $short, $key)
                    );
                    $this->assertNotSame('', trim((string) $strings[$short]), $translationKey);
                }
            }
        }
    }

    /**
     * ⚠️ NO TWO CHOICES IN A SET MAY OPEN THE SAME WAY, in any locale.
     * `.tasks-choice-chip` is `overflow: hidden` with `text-overflow: ellipsis`
     * in a column the reader sets the width of, so a long answer is read by its
     * first few characters and nothing else. An Effort set offering both
     * "Extra small" and "Extra large" draws two different answers as the same
     * word, which is worse than either being missing — the reader is not
     * confused, they are confident and wrong.
     *
     * ⚠️ SIX CHARACTERS, and the number is doing real work: the pair above
     * still differs at the seventh, so a more generous bound passes the one
     * case that put this test here. Six is also honest about the chip, which
     * truncates on RENDERED WIDTH rather than on a character count — no
     * character bound is exactly right, and the useful direction to be wrong in
     * is the one that keeps choice labels short and distinct at the front.
     */
    public function testNoTwoChoicesInASetShareAnOpening(): void
    {
        foreach (['en', 'es', 'it'] as $locale) {
            $strings = require __DIR__ . '/../../../lang/' . $locale . '/app.php';

            foreach (TaskFieldTemplates::TEMPLATES as $key => $template) {
                $openings = [];

                foreach ($template['choices'] as $choice) {
                    $word = (string) $strings[substr($choice['label'], strlen('app.'))];
                    $opening = mb_strtolower(mb_substr($word, 0, 6));

                    $this->assertNotContains(
                        $opening,
                        $openings,
                        sprintf(
                            'Template "%s" in %s draws two choices that both begin "%s" — '
                            . 'the chip ellipsis makes them one word.',
                            $key,
                            $locale,
                            $opening
                        )
                    );

                    $openings[] = $opening;
                }
            }
        }
    }

    /**
     * WCAG relative luminance, 0 (black) to 1 (white).
     *
     * @param string $hex Six digits with a leading `#`.
     * @return float
     */
    private function relativeLuminance(string $hex): float
    {
        $channels = array_map(
            static function (int $value): float {
                $c = $value / 255;

                return $c <= 0.03928 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
            },
            [
                (int) hexdec(substr($hex, 1, 2)),
                (int) hexdec(substr($hex, 3, 2)),
                (int) hexdec(substr($hex, 5, 2)),
            ]
        );

        return 0.2126 * $channels[0] + 0.7152 * $channels[1] + 0.0722 * $channels[2];
    }
}
