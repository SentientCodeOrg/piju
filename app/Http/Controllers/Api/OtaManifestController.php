<?php

/**
 * OTA Manifest Controller
 *
 * `GET /api/ota/manifest` — the Expo Updates protocol v1 endpoint a phone
 * asks on every cold start (decision 17, `checkAutomatically: ON_LOAD`).
 * dev-docs/2026-09-25-phone-ota-updates.md, decisions 2–3, 10, 12, 16 and the
 * "Protocol surface (server)" section this class implements verbatim.
 *
 * ⚠️ PUBLIC AND UNAUTHENTICATED ON PURPOSE (decision 3, `Security`). It
 * serves JS and assets that are already inside every shipped binary, signed
 * with a certificate that binary already carries — whoever controls the
 * network can withhold or replay, never make the phone run new code.
 *
 * ⚠️ IT SERVES THE STORED BYTES VERBATIM, NEVER RE-SIGNS OR RE-SERIALIZES.
 * `ota_updates.body` and `.signature` are exactly what `piju:ota publish`
 * verified on the way in (decision 7) — re-encoding the JSON here would
 * change its bytes and invalidate a signature made over the original ones.
 *
 * @package App\Http\Controllers\Api
 */

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

class OtaManifestController extends Controller
{
    /**
     * What `@expo/fingerprint` emits for `runtimeVersion: { policy:
     * "fingerprint" }` — a sha1 hex digest (`hashAlgorithm: 'sha1'` in
     * `@expo/fingerprint`'s own `Options.js`), so exactly 40 hex characters.
     */
    private const RUNTIME_VERSION_PATTERN = '/^[0-9a-f]{40}$/i';

    private const BOUNDARY = 'piju-ota-boundary';

    /**
     * GET /api/ota/manifest
     *
     * ⚠️ HEADERS ARE VALIDATED BEFORE ANY QUERY (Security). A caller who gets
     * any of the three wrong is answered 400 with no database round trip and
     * no information about what does or does not exist for another runtime.
     *
     * @param Request $request
     * @return Response
     */
    public function manifest(Request $request): Response
    {
        $platform = $request->header('expo-platform');
        $runtimeVersion = $request->header('expo-runtime-version');

        if ($request->header('expo-protocol-version') !== '1'
            || !in_array($platform, ['ios', 'android'], true)
            || !is_string($runtimeVersion)
            || $runtimeVersion === ''
            || !preg_match(self::RUNTIME_VERSION_PATTERN, $runtimeVersion)
        ) {
            // A body, not an empty 400: Traefik's buffering turns a bodiless
            // 4xx into a plain 500 (the empty-409 trap).
            return $this->baseHeaders(response('Bad expo-* request headers.', 400, ['content-type' => 'text/plain']));
        }

        $row = DB::table('ota_updates')
            ->where('platform', $platform)
            ->where('runtime_version', $runtimeVersion)
            ->orderByDesc('commit_time')
            ->first();

        if ($row === null) {
            // Decision 16: a constant, not a row. Both the iOS and Android
            // `expo-updates` clients treat a 204 with `expo-protocol-version`
            // set as "no update", needing no signature at all — see
            // `FileDownloader.swift` and `FileDownloader.kt`'s own `if
            // (response.code == 204 ...)` branch, which only falls through to
            // an error when the header is ABSENT. No signed constant is
            // committed because none is needed.
            return $this->baseHeaders(response('', 204));
        }

        $partName = $row->kind === 'rollback_embedded' ? 'directive' : 'manifest';

        $body = "--" . self::BOUNDARY . "\r\n"
            . 'content-disposition: form-data; name="' . $partName . "\"\r\n"
            . "content-type: application/json\r\n"
            . 'expo-signature: sig="' . $row->signature . '", keyid="' . $row->keyid . '"' . "\r\n"
            . "\r\n"
            . $row->body . "\r\n"
            . "--" . self::BOUNDARY . "--\r\n";

        $response = $this->baseHeaders(response($body, 200));
        $response->headers->set('content-type', 'multipart/mixed; boundary=' . self::BOUNDARY);

        return $response;
    }

    /**
     * The three headers every answer carries, success or refusal.
     *
     * ⚠️ SET LAST, NOT MERGED INTO THE CONSTRUCTOR. `response()->file()`'s own
     * trap — {@see \App\Http\Controllers\ProfileController::avatar()}'s note
     * — is that a header ARRAY handed to a response can be overwritten by
     * something the framework does after it. Setting these explicitly, after
     * the response exists, is what keeps `no-store` off the wire when
     * something upstream ever adds its own `Cache-Control`.
     *
     * @param Response $response
     * @return Response
     */
    private function baseHeaders(Response $response): Response
    {
        $response->headers->set('expo-protocol-version', '1');
        $response->headers->set('expo-sfv-version', '0');
        $response->headers->set('cache-control', 'private, max-age=0, no-store');

        return $response;
    }
}
