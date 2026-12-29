<?php

namespace App\Support;

use BaconQrCode\Renderer\Image\SvgImageBackEnd;
use BaconQrCode\Renderer\ImageRenderer;
use BaconQrCode\Renderer\RendererStyle\RendererStyle;
use BaconQrCode\Writer;

/**
 * A string, as an inline SVG QR code.
 *
 * ⚠️ ONE CONSTRUCTION, BECAUSE BOTH SQUARES IN THIS PRODUCT ENCODE A BEARER
 * CREDENTIAL. {@see \App\Services\Auth\TwoFactorService::qrCodeSvg()} draws a
 * TOTP secret and {@see \App\Services\Api\DevicePairing::qrSvg()} draws a
 * pairing link carrying a Sanctum token; both are echoed into a page with
 * `{!! !!}`, and they were two hand-built copies of the same five-line
 * `Writer(ImageRenderer(RendererStyle, SvgImageBackEnd))`. A change made for
 * one — an error-correction level, a quiet-zone margin, an escaping guard, or
 * an eventual move off this library — would have left the other on the old
 * construction, and nothing in the suite compares them.
 *
 * ⚠️ THE SIZE STAYS THE CALLER'S. It is a layout decision and the two differ;
 * what is shared is how a QR is made, not how big it is drawn.
 *
 * @package App\Support
 */
final class QrSvg
{
    /**
     * @param string $text What the square encodes.
     * @param int $size Pixels, square.
     * @return string An `<svg>` document.
     */
    public static function of(string $text, int $size): string
    {
        $writer = new Writer(
            new ImageRenderer(
                new RendererStyle($size, 1),
                new SvgImageBackEnd()
            )
        );

        return $writer->writeString($text);
    }
}
