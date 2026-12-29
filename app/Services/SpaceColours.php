<?php

namespace App\Services;

/**
 * The colours a space may be given, by what they LOOK like rather than what
 * they are called.
 *
 * ⚠️ THIS EXISTS SO NOBODY HAS TO MEET AN OS COLOUR DIALOG. The only way to
 * recolour a board was `<input type="color">`, which opens the operating
 * system's own picker — a wheel, an eyedropper and a hex field — to answer a
 * question whose real answer is one of about ten. It is still there, at the end
 * of the row, for somebody who wants their workspace's exact green.
 *
 * ⚠️ NARROWING WHAT CAN BE CHOSEN IS NOT VALIDATION, the same note
 * {@see SpaceIcons} carries: the value lands in a `style` attribute, so
 * `SpaceRequest` keeps its six-digit-hex check and the views re-check it on the
 * way out. A palette can be bypassed by anything that can post.
 *
 * ⚠️ EVERY ONE OF THESE READS AT 14px ON WHITE, and they are spread around the
 * wheel rather than shaded within it: the point of a board's colour is telling
 * it from the eleven others in the rail, which two neighbouring blues cannot do.
 *
 * @package App\Services
 */
final class SpaceColours
{
    /**
     * Translation key suffix => six-digit hex.
     *
     * The suffix is used as `tasks.colour_<key>`, so adding one here needs a
     * matching line in each lang file.
     *
     * @var array<string, string>
     */
    public const CHOICES = [
        'slate' => '#64748b',
        'indigo' => '#667eea',
        'blue' => '#3b82f6',
        'teal' => '#14b8a6',
        'green' => '#0ea472',
        'lime' => '#84cc16',
        'amber' => '#f59e0b',
        'orange' => '#f97316',
        'red' => '#ef4444',
        'pink' => '#ec4899',
    ];

    /**
     * The one a space gets when nobody has chosen.
     *
     * ⚠️ THE SAME INDIGO the settings screen's colour input has always opened
     * on, and the same one `TaskFieldTemplates` paints a "doing" choice with.
     * A second default would be a second idea of what this product's own colour
     * is.
     */
    public const FALLBACK = '#667eea';

    /**
     * Whether this hex is one the palette offers.
     *
     * @param string|null $colour
     * @return bool
     */
    public static function offers(?string $colour): bool
    {
        return $colour !== null
            && in_array(strtolower($colour), array_values(self::CHOICES), true);
    }
}
