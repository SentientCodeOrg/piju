<?php

namespace App\Services\Api;

use App\Support\QrSvg;
use Illuminate\Support\Facades\URL;

/**
 * What a freshly minted device token looks like to a phone.
 *
 * ⚠️ ONE FORMAT, READ FROM BOTH ENDS. {@see link()} is what the QR code
 * encodes AND what the "copy the link" control offers, and
 * `piju-mobile:src/session/secure.ts` parses exactly this shape. Two formats —
 * one for the camera and one for the clipboard — is two things to keep in step
 * and one of them would rot, because only the camera path gets used often
 * enough to notice.
 *
 * ⚠️ AND THE LINK IS THE PRIMARY PATH, NOT THE FALLBACK. A QR assumes two
 * devices: a browser on one and a camera on the other. Somebody who signs in on
 * the phone's own browser cannot photograph their own screen, and an iOS
 * Simulator has no camera at all — so the pairing that is hardest to test and
 * impossible for a large class of readers is the one every design reaches for
 * first. The code is drawn because it is genuinely nicer across two devices.
 *
 * @package App\Services\Api
 */
final class DevicePairing
{
    /**
     * The app's URL scheme — `app.json`'s `expo.scheme` in the client repo.
     *
     * ⚠️ CHANGING IT BREAKS EVERY INSTALLED BUILD. A phone registers its
     * scheme with the OS at install time, so an older build keeps answering to
     * the old one and never sees a link carrying the new. If it ever has to
     * change, the server emits both for as long as old builds are in the wild.
     */
    public const SCHEME = 'piju';

    /** Pixels a side. Big enough for a phone to read off a laptop screen at arm's length. */
    private const QR_SIZE = 240;

    /**
     * The link a phone follows, or reads out of the QR code.
     *
     * ⚠️ THE BASE URL COMES FROM THE REQUEST'S OWN ROOT, NOT FROM CONFIG. This
     * page is served by the application host, which is also the host serving
     * `/api/v1` — see AGENTS.md's two hosts — so the address the reader is
     * looking at is by construction the one the phone should call. A configured
     * value would be a second source of truth that is wrong on every preview,
     * every local run and every future host.
     *
     * ⚠️ AND BOTH VALUES ARE ENCODED. The token is `<id>|<40 chars>` and a bare
     * `|` in a URL is not legal in a query string; a base URL carries `://` and
     * possibly a port. Neither can be interpolated raw and be parsed back.
     *
     * @param string $plainTextToken Sanctum's plaintext token — shown once, never stored.
     * @return string
     */
    public function link(string $plainTextToken): string
    {
        return self::SCHEME . '://pair?url=' . rawurlencode($this->baseUrl())
            . '&token=' . rawurlencode($plainTextToken);
    }

    /**
     * The same link, as an inline SVG.
     *
     * ⚠️ DRAWN HERE AND EMBEDDED, NEVER FETCHED — the argument
     * {@see \App\Services\Auth\TwoFactorService::qrCodeSvg()} makes about the
     * TOTP secret, and it is sharper here: this code encodes a bearer token for
     * the whole of this person's tasks. An `<img src="https://…chart…">` would
     * put it in a third party's access log, in the browser's history, and in
     * every proxy in between.
     *
     * ⚠️ AND IT IS NOT SERVED FROM A ROUTE. A route rendering it would be a
     * second place the token has to be authorised, reachable with a GET, and
     * therefore cacheable and linkable. It exists only inside the one response
     * that already carries the token in the clear.
     *
     * @param string $plainTextToken
     * @return string
     */
    public function qrSvg(string $plainTextToken): string
    {
        return QrSvg::of($this->link($plainTextToken), self::QR_SIZE);
    }

    /**
     * The origin this application is being served from, with no trailing slash.
     *
     * @return string
     */
    private function baseUrl(): string
    {
        return rtrim(URL::to('/'), '/');
    }
}
