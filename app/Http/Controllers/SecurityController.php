<?php

/**
 * Security Controller
 *
 * The account's second factors and its passkeys: turning each on, turning each
 * off, and the recovery codes that stand behind them.
 *
 * ⚠️ THE SUBJECT IS ALWAYS THE SESSION'S USER. No id in a path, none in a
 * payload, none in a query — the same rule the profile tab follows, and it
 * matters more here: every route on this screen changes how somebody signs in.
 *
 * ⚠️ AND IT IS A SETTINGS TAB, so it answers two ways from one payload: the
 * Inertia page at /account/security and the React dialog's JSON. The vanilla
 * settings modal's Blade fragment is gone with the flip that deleted the
 * modal — see {@see AnswersSettingsPanel::settingsTab()} and
 * dev-docs/2026-09-05-react-settings-dialog.md §3.3.
 *
 * ⚠️ BOTH BRANCHES CARRY EXPLICIT ARRAYS, NEVER A MODEL. `$props` in
 * {@see show()} is built field by field — handing `Passkey::…->get()` to
 * `Inertia::render()` would ship the whole `source` jsonb (the COSE public
 * key, the AAGUID, the signature counter) into a `<script data-page>` and
 * into `history.state`. Plan §3.4; `SecuritySettingsTest`'s whole-payload
 * check asserts it.
 *
 * ⚠️ AND A ONE-SHOT SECRET IS A POST ANSWER, NEVER A PAGE PROP — plan §3.6.
 * The pending TOTP secret and its QR, a fresh set of recovery codes and a
 * freshly minted pairing token all ride in the JSON answer to the write that
 * made them; the page and dialog branches of {@see show()} say only that an
 * enrolment is in progress. `Session::get(self::PENDING_SECRET)` is re-read on
 * every render and Inertia keeps each visit's props in `history.state`, so
 * abandoning an enrolment on a shared machine, signing out and pressing Back
 * would otherwise hand the otpauth secret back with no server round trip.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ListsLinkedAccounts;
use App\Models\Passkey;
use App\Services\Api\DeviceTokens;
use App\Services\Auth\KnownDevices;
use App\Services\Auth\PasskeyService;
use App\Services\Auth\TwoFactorService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Session;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Response as InertiaResponse;
use Throwable;

class SecurityController extends Controller
{
    use AnswersSettingsPanel;
    use ListsLinkedAccounts;

    /** Where a secret waits between the QR code being drawn and a code being typed. */
    private const PENDING_SECRET = 'security.pending_totp_secret';

    /** Seen this recently: «Active now». */
    private const ACTIVE_MINUTES = 5;

    /**
     * @param TwoFactorService $twoFactor
     * @param PasskeyService $passkeys
     * @param KnownDevices $devices
     */
    public function __construct(
        private readonly TwoFactorService $twoFactor,
        private readonly PasskeyService $passkeys,
        private readonly KnownDevices $devices,
    ) {
    }

    /**
     * GET /account/security
     *
     * @param Request $request
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request): InertiaResponse|JsonResponse
    {
        $user = Auth::user();
        $settings = $this->twoFactor->settingsFor((int) $user->id);
        $linked = $this->linkedAccounts($user);

        $hasPassword = (string) ($user->password_hash ?? '') !== '';
        $recoveryLeft = $this->twoFactor->recoveryCodesLeft((int) $user->id);

        $pendingSecret = Session::get(self::PENDING_SECRET);

        $passkeys = Passkey::where('user_id', $user->id)->orderByDesc('created_at')->get();
        $devices = $this->devices->forUser((int) $user->id);

        // ⚠️ THE PHONES, WHICH ARE NOT THE BROWSERS ABOVE. `$devices` is the
        // trusted-browser list — a second factor this reader has already
        // satisfied on that machine. These are Sanctum tokens: a credential in
        // its own right, revocable, and each one able to read every task in
        // every workspace this account is in. They live on this tab because it
        // is the tab that lists the ways in, which is what TasksNavigation's
        // own table already said by pointing /account/devices at it.
        $apiDevices = app(DeviceTokens::class)->forUser($user);

        // ⚠️ A HASH, NOT A TOKEN. It is compared against the column so the list
        // can say which row is the browser reading it; the value the browser
        // holds never reaches a view — and under JSON it never reaches the
        // browser at all, because `KnownDevice::$hidden` strips `token_hash`
        // from `toArray()`. That is why every row below carries a
        // server-computed `isThis` instead (plan §3.5).
        $currentDevice = $this->devices->currentHash($request);

        // ⚠️ THE FLASH IS DRAWN HERE, OR IT IS DRAWN NOWHERE. Every write on
        // this screen — a password change, a factor turned on or off, devices
        // forgotten — flashes and redirects back, and `settingsSaved()` leaves
        // that flash in the session for THIS request to read.
        $flash = $this->getFlashMessage();

        $props = [
            'title' => __('security.title'),
            // The chip beside the title, and `TasksNavigation`'s own dateline
            // for this tab — one sentence, drawn by the screen, not the view.
            'dateline' => __('security.lead'),
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],

            'hasPassword' => $hasPassword,
            // ⚠️ A BOOLEAN, NOT THE SECRET. Plan §3.6: an enrolment in progress
            // means the confirm field is shown; the secret and its square are
            // startTotp()'s own answer and live in the container's state.
            'totpPending' => is_string($pendingSecret) && $pendingSecret !== '',
            'totpReady' => $settings->totpReady(),
            'emailEnabled' => (bool) $settings->email_enabled,
            'recoveryLeft' => $recoveryLeft,
            'recoveryLabel' => $this->recoveryLabel($recoveryLeft),

            'sessions' => $this->sessionRows($request, $apiDevices),
            'devices' => $this->deviceRows($devices, $currentDevice),
            'passkeys' => $this->passkeyRows($passkeys),
            'apiDevices' => $this->pairedRows($apiDevices),
            'identities' => $this->identityRows($linked['identities']),
            'socialLinkable' => $this->socialRows($linked['socialLinkable']),

            'canGrantSystem' => (bool) $request->user()?->is_superadmin,
            'connectUrl' => \App\Support\Hosts::application('/api/mcp'),
            'urls' => $this->urls(),
            'labels' => $this->labels(),
        ];

        return $this->settingsTab($request, 'Account/Security', $props);
    }

    // ------------------------------------------------------------------- TOTP

    /**
     * POST /account/security/totp
     *
     * Draw the QR code. Nothing is turned on yet.
     *
     * ⚠️ THE SECRET GOES IN THE SESSION, NOT THE DATABASE, until a code proves
     * the person actually scanned it. A secret written on "show me the QR code"
     * and treated as enabled would lock out anybody who opened this, scanned
     * nothing, and closed it.
     *
     * ⚠️ AND THE SECRET AND ITS SQUARE ARE THIS ANSWER'S, NOT THE NEXT PAGE'S
     * — plan §3.6. `pendingQr` is a `data:` URI rather than the raw `<svg>`
     * `QrSvg::of()` returns, because Tier A may draw neither an `<svg>` nor
     * `dangerouslySetInnerHTML`: `@piju/ui`'s `Image` takes a `{uri}` and this
     * is the encoding both renderers have.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function startTotp(Request $request): RedirectResponse|JsonResponse
    {
        $secret = $this->twoFactor->newSecret();

        Session::put(self::PENDING_SECRET, $secret);

        return $this->settingsSaved($request, '/account/security#totp', $this->state() + [
            'pendingSecret' => $secret,
            'pendingQr' => $this->dataUri($this->twoFactor->qrCodeSvg(Auth::user(), $secret)),
        ]);
    }

    /**
     * POST /account/security/totp/confirm
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function confirmTotp(Request $request): RedirectResponse|JsonResponse
    {
        $secret = Session::get(self::PENDING_SECRET);

        if (!is_string($secret) || $secret === '') {
            return $this->refused(
                $request,
                '/account/security',
                'code',
                __('security.nothing_to_confirm')
            );
        }

        $ok = $this->twoFactor->confirmTotp(
            (int) Auth::id(),
            $secret,
            (string) $request->input('code', '')
        );

        if (!$ok) {
            return $this->refused(
                $request,
                '/account/security#totp',
                'code',
                __('security.totp_bad_code')
            );
        }

        Session::forget(self::PENDING_SECRET);
        $this->devices->untrustAll((int) Auth::id());

        // ⚠️ RECOVERY CODES COME WITH THE FIRST FACTOR, unasked. The moment
        // somebody's phone is the only way in is the moment they need a way
        // back that is not their phone — and nobody goes looking for one
        // before they need it.
        $codes = [];

        if ($this->twoFactor->recoveryCodesLeft((int) Auth::id()) === 0) {
            $codes = $this->twoFactor->regenerateRecoveryCodes((int) Auth::id());
        }

        $this->setFlashMessage(__('security.totp_confirmed'), 'success');

        return $this->settingsSaved(
            $request,
            '/account/security',
            $this->state() + ['recoveryCodes' => $codes]
        );
    }

    /**
     * POST /account/security/totp/disable
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function disableTotp(Request $request): RedirectResponse|JsonResponse
    {
        $this->twoFactor->disableTotp((int) Auth::id());
        Session::forget(self::PENDING_SECRET);
        $this->devices->untrustAll((int) Auth::id());

        $this->setFlashMessage(__('security.totp_disabled'), 'success');

        return $this->settingsSaved($request, '/account/security', $this->state());
    }

    // ------------------------------------------------------------ email codes

    /**
     * POST /account/security/email
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function email(Request $request): RedirectResponse|JsonResponse
    {
        $wanted = $request->boolean('enabled');

        $this->twoFactor->setEmailEnabled((int) Auth::id(), $wanted);
        $this->devices->untrustAll((int) Auth::id());

        $codes = [];

        if ($wanted && $this->twoFactor->recoveryCodesLeft((int) Auth::id()) === 0) {
            $codes = $this->twoFactor->regenerateRecoveryCodes((int) Auth::id());
        }

        $this->setFlashMessage(
            $wanted ? __('security.email_enabled') : __('security.email_disabled'),
            'success'
        );

        return $this->settingsSaved(
            $request,
            '/account/security',
            $this->state() + ['recoveryCodes' => $codes]
        );
    }

    // -------------------------------------------------------- recovery codes

    /**
     * POST /account/security/recovery
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function recovery(Request $request): RedirectResponse|JsonResponse
    {
        // ⚠️ AND EVERY TRUSTED DEVICE STOPS BEING ONE. This is the button
        // somebody presses when they think their codes have leaked, and a
        // device trusted in the last thirty days skips the second factor
        // entirely — so replacing the codes without this is replacing the way
        // in nobody was using and leaving the one they were.
        $this->devices->untrustAll((int) Auth::id());

        $codes = $this->twoFactor->regenerateRecoveryCodes((int) Auth::id());

        $this->setFlashMessage(__('security.recovery_generated'), 'success');

        return $this->settingsSaved(
            $request,
            '/account/security#recovery',
            $this->state() + ['recoveryCodes' => $codes]
        );
    }

    // ---------------------------------------------------------------- devices

    /**
     * POST /account/security/devices/{device}/delete
     *
     * ⚠️ FORGETTING A DEVICE IS HOW TRUST IS REVOKED. There is no separate
     * "untrust" button, because the two acts are one thing to the person
     * pressing it: a browser they do not recognise should stop being on the
     * list AND stop skipping the code, and offering those as two buttons is
     * offering a way to do half of it.
     *
     * ⚠️ SCOPED TO THE SIGNED-IN PERSON IN THE QUERY, so somebody else's id is
     * a miss rather than a refusal — the rule the passkey route follows, and a
     * 403 would confirm the row exists.
     *
     * @param Request $request
     * @param int $device
     * @return RedirectResponse|JsonResponse
     */
    public function forgetDevice(Request $request, int $device): RedirectResponse|JsonResponse
    {
        if (!$this->devices->forget((int) Auth::id(), $device)) {
            return $this->refused(
                $request,
                '/account/security#devices',
                'device',
                __('security.devices_gone')
            );
        }

        $this->setFlashMessage(__('security.devices_forgotten'), 'success');

        return $this->settingsSaved($request, '/account/security#devices');
    }

    /**
     * POST /account/security/devices/forget-others
     *
     * ⚠️ EVERY OTHER ONE, NEVER THIS ONE. Whoever presses this has just seen a
     * device they do not recognise; making the browser they are reading the
     * page in ask for a code on its next visit is not what they meant, and is
     * the kind of surprise that stops people pressing the button at all.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function forgetOtherDevices(Request $request): RedirectResponse|JsonResponse
    {
        $gone = $this->devices->forgetOthers((int) Auth::id(), $request);

        $this->setFlashMessage(
            __('security.devices_forgot_others', ['count' => $gone]),
            'success'
        );

        return $this->settingsSaved($request, '/account/security#devices');
    }

    /**
     * POST /account/security/sessions/logout-others
     *
     * Signs every other browser out: their `sessions` rows go, and a new
     * remember token stops a "keep me signed in" cookie bringing them back.
     * This browser gets a fresh one of those if it had one.
     *
     * ⚠️ THE PASSWORD IS ASKED, when the account has one, because a borrowed
     * session must not be able to lock its owner's other devices out.
     *
     * ⚠️ NOT `Auth::logoutOtherDevices()`: it rehashes into `password`, and
     * this table's column is `password_hash`. The phones and AI apps are
     * tokens and keep their own Revoke under Paired apps.
     */
    public function logoutOtherSessions(Request $request): RedirectResponse|JsonResponse
    {
        $user = $request->user();

        $request->validate([
            'current_password' => [Rule::requiredIf((string) ($user->password_hash ?? '') !== ''), 'nullable', 'current_password'],
        ]);

        $gone = DB::table((string) config('session.table', 'sessions'))
            ->where('user_id', $user->id)
            ->where('id', '!=', $request->session()->getId())
            ->delete();

        $remembered = $request->cookies->has(Auth::guard()->getRecallerName());
        $user->forceFill(['remember_token' => Str::random(60)])->save();

        // ⚠️ `login()` MIGRATES THE SESSION ID, so this browser's new row is
        // only written when the response ends. That is why the answer carries
        // no list: the tab drops the other browsers from the one it holds.
        if ($remembered) {
            Auth::login($user, true);
        }

        $this->setFlashMessage(__('security.sessions_logged_out', ['count' => $gone]), 'success');

        return $this->settingsSaved($request, '/account/security#sessions');
    }

    // --------------------------------------------------------------- passkeys

    /**
     * A refusal, in whichever shape the caller can read.
     *
     * ⚠️ THE FLASH IS SET AS WELL AS THE ERROR BAG, and that is what makes the
     * modal honest. `settingsSaved()` decides `ok` from the flash TYPE — it
     * never sees the error bag, because a `fetch` follows the 302 and gets a
     * whole page it cannot parse, falling back to "the request was fine". So a
     * wrong code answered success in the modal and an error on the page, from
     * the same controller.
     *
     * ⚠️ AND THE BAG IS ECHOED INTO THE JSON ANSWER, WHICH IS NEW. None of
     * these refusals is a validation failure — there is no request class to
     * throw a 422 — so without this the React tab would have a sentence to
     * toast and no field to hang it on, and the Blade page's "errors at the
     * top" alert would have no counterpart at all. `useSettingsForm` reads
     * `errors` from any answer carrying it, so one key here gives the confirm
     * field, the forget button and the passkey list the message beside the
     * control it belongs to.
     *
     * @param Request $request
     * @param string $path
     * @param string $field
     * @param string $message
     * @return RedirectResponse|JsonResponse
     */
    private function refused(
        Request $request,
        string $path,
        string $field,
        string $message
    ): RedirectResponse|JsonResponse {
        $this->setFlashMessage($message, 'error');

        return $this->settingsSaved(
            $request,
            redirect()->to($path)->withErrors([$field => $message]),
            ['errors' => [$field => [$message]]]
        );
    }

    /**
     * POST /account/security/passkeys/options
     *
     * ⚠️ JSON, AND A POST. It writes a challenge into the session, so it
     * cannot be a GET — and a GET would be cacheable, which for a challenge is
     * the same as not having one.
     *
     * @return JsonResponse
     */
    public function passkeyOptions(): JsonResponse
    {
        return response()->json($this->passkeys->registrationOptions(Auth::user()));
    }

    /**
     * POST /account/security/passkeys
     *
     * ⚠️ NOT `settingsSaved()`, AND DELIBERATELY SO. This is the second half of
     * a WebAuthn ceremony, not a settings form: its caller is
     * `resources/js/web/settings/leaves/passkeys.ts`, which posts a nested
     * `credential` object as JSON — a shape `useSettingsForm`'s `FormData` body
     * cannot carry — and the phone client will call it the same way. It keeps
     * the `{ok, id, name}` envelope it has always answered.
     *
     * ⚠️ WHAT IS NEW IS `passkey` AND `message`, AND THEY REPLACE A RELOAD.
     * The vanilla modal's `security-passkeys.js:224` (since replaced by the
     * React settings dialog) finished the ceremony with
     * `window.location.reload()`, which inside that modal destroyed it. The
     * finished row — its name and its two dates, formatted here
     * like every other sentence on this tab — is handed back instead, so the
     * container appends it to the list it is already holding. `source` is not
     * in it: see this class's own docblock.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function storePasskey(Request $request): JsonResponse
    {
        $name = trim((string) $request->input('name', ''));

        try {
            $passkey = $this->passkeys->register(
                Auth::user(),
                (array) $request->input('credential', []),
                $name !== '' ? mb_substr($name, 0, 100) : __('security.passkeys_default_name'),
            );
        } catch (Throwable $e) {
            // ⚠️ THE REASON STAYS IN THE LOG. A ceremony fails for a dozen
            // reasons — a wrong origin, a stale challenge, an algorithm the
            // authenticator chose that we cannot check — and none of them is
            // something the person at the keyboard can act on. Handing the
            // detail back would also describe our own checks to somebody
            // probing them.
            report($e);

            return response()->json(['error' => __('security.passkeys_failed')], 422);
        }

        return response()->json([
            'ok' => true,
            'id' => $passkey->id,
            'name' => $passkey->name,
            'message' => __('security.passkeys_added'),
            'passkey' => $this->passkeyRow($passkey),
        ]);
    }

    /**
     * POST /account/security/passkeys/{passkey}/delete
     *
     * ⚠️ SCOPED TO THE SIGNED-IN PERSON IN THE QUERY, not checked afterwards.
     * `where('user_id', ...)` means somebody else's id is a 404 rather than a
     * 403 — which is right here for the same reason it is right for a space:
     * a 403 confirms the row exists.
     *
     * @param Request $request
     * @param int $passkey
     * @return RedirectResponse|JsonResponse
     */
    public function deletePasskey(Request $request, int $passkey): RedirectResponse|JsonResponse
    {
        $row = Passkey::where('id', $passkey)
            ->where('user_id', Auth::id())
            ->firstOrFail();

        // ⚠️ NOT IF IT IS THE ONLY WAY IN. Somebody who signed up with a
        // passkey and never set a password has exactly one door, and this
        // button is next to it.
        $hasPassword = (string) (Auth::user()->password_hash ?? '') !== '';
        $others = Passkey::where('user_id', Auth::id())->where('id', '!=', $passkey)->count();

        if (!$hasPassword && $others === 0) {
            return $this->refused(
                $request,
                '/account/security#passkeys',
                'passkey',
                __('security.passkeys_last_way_in')
            );
        }

        $row->delete();

        $this->setFlashMessage(__('security.passkeys_removed'), 'success');

        return $this->settingsSaved($request, '/account/security#passkeys');
    }

    // ------------------------------------------------------------ the payload

    /**
     * The scalar state a write may have changed, for the answer that made it.
     *
     * ⚠️ THE REACT TAB DOES NOT RELOAD AFTER A SAVE, so anything a heading or a
     * button reads has to come back with the answer or the screen lies until
     * the next visit — "Turn off" beside a factor that is now off, "None yet"
     * beside twelve fresh recovery codes. Every one of these is a fact, not a
     * secret; the secrets are named one at a time by the writes that mint them.
     *
     * @return array<string, mixed>
     */
    private function state(): array
    {
        $id = (int) Auth::id();
        $settings = $this->twoFactor->settingsFor($id);
        $left = $this->twoFactor->recoveryCodesLeft($id);

        return [
            'totpReady' => $settings->totpReady(),
            'totpPending' => Session::has(self::PENDING_SECRET),
            'emailEnabled' => (bool) $settings->email_enabled,
            'recoveryLeft' => $left,
            'recoveryLabel' => $this->recoveryLabel($left),
        ];
    }

    /**
     * A raw `<svg>` document as something `@piju/ui`'s `Image` can draw.
     *
     * ⚠️ BASE64 RATHER THAN A URL-ENCODED `data:image/svg+xml,…`. The QR
     * writer emits a document with quotes and `#` in it, and `#` inside an
     * unencoded data URI truncates the source at the fragment. Encoding the
     * whole thing once is the version that cannot be got subtly wrong.
     *
     * @param string $svg
     * @return string
     */
    private function dataUri(string $svg): string
    {
        return 'data:image/svg+xml;base64,' . base64_encode($svg);
    }

    /**
     * @param int $left
     * @return string
     */
    private function recoveryLabel(int $left): string
    {
        return $left > 0
            ? __('security.recovery_left', ['count' => $left])
            : __('security.recovery_none');
    }

    /**
     * Where this account is signed in: the browsers holding a live session,
     * then the PiJu apps on phones (device tokens, never an AI agent's).
     *
     * ⚠️ NO SESSION ID AND NO TOKEN LEAVES HERE. A session id is the cookie
     * that signs a browser in; the row key is its position, nothing more.
     *
     * @param array<int, array<string, mixed>> $apiDevices
     * @return array<int, array{key: string, name: string, meta: string, isThis: bool, active: bool, app: bool}>
     */
    private function sessionRows(Request $request, array $apiDevices): array
    {
        $current = $request->hasSession() ? $request->session()->getId() : null;
        $activeSince = now()->subMinutes(self::ACTIVE_MINUTES);
        $rows = [];

        // Past the session's lifetime a row signs nobody in, even before the sweep removes it.
        $sessions = DB::table((string) config('session.table', 'sessions'))
            ->where('user_id', Auth::id())
            ->where('last_activity', '>=', now()->subMinutes((int) config('session.lifetime'))->timestamp)
            ->get(['id', 'user_agent', 'ip_address', 'last_activity']);

        foreach ($sessions as $session) {
            $browser = KnownDevices::browser($session->user_agent);
            $platform = KnownDevices::platform($session->user_agent);
            $at = Carbon::createFromTimestamp((int) $session->last_activity);
            $isThis = $current !== null && hash_equals((string) $session->id, $current);

            $rows[] = [
                'at' => $at,
                'name' => $browser && $platform
                    ? __('security.devices_name', ['browser' => $browser, 'platform' => $platform])
                    : ($browser ?? $platform ?? __('security.devices_unknown')),
                'meta' => implode(' · ', array_filter([
                    (string) $session->ip_address,
                    __('security.sessions_last_active', ['when' => $at->diffForHumans()]),
                ])),
                'isThis' => $isThis,
                'active' => $isThis || $at->greaterThanOrEqualTo($activeSince),
                'app' => false,
            ];
        }

        foreach ($apiDevices as $device) {
            $kind = DeviceTokens::kind((array) $device['abilities']);

            if (str_starts_with($kind, 'agent') || ($device['expires_at'] !== null && $device['expires_at']->isPast())) {
                continue;
            }

            $at = $device['last_used_at'];

            $rows[] = [
                'at' => $at,
                'name' => (string) $device['name'],
                'meta' => implode(' · ', [
                    __('security.sessions_app', ['app' => config('app.name')]),
                    $at ? __('security.sessions_last_active', ['when' => $at->diffForHumans()]) : __('security.paired_never_used'),
                ]),
                'isThis' => false,
                'active' => $at !== null && $at->greaterThanOrEqualTo($activeSince),
                'app' => true,
            ];
        }

        // This device first, then the most recently active.
        usort($rows, static fn (array $a, array $b): int => [$b['isThis'], $b['at']?->timestamp ?? 0] <=> [$a['isThis'], $a['at']?->timestamp ?? 0]);

        return array_map(static function (array $row, int $i): array {
            unset($row['at']);

            return ['key' => (string) $i] + $row;
        }, $rows, array_keys($rows));
    }

    /**
     * The trusted browsers, one explicit row each.
     *
     * ⚠️ `isThis` IS COMPUTED HERE BECAUSE THE COLUMN IT NEEDS IS HIDDEN.
     * The vanilla modal's `security-body.blade.php:198` (deleted with the
     * flip; the React settings dialog replaced it) hashed `$device->token_hash`
     * itself, which Blade could read whatever `$hidden` says;
     * `KnownDevice::$hidden` strips it from `toArray()`, so under JSON every
     * row would arrive indistinguishable and "this is the browser you are on"
     * would vanish in silence. The hash still never ships. Plan §3.5.
     *
     * ⚠️ AND THE NAME IS COMPOSED HERE, NOT STORED. The row holds a browser and
     * a platform in separate columns precisely so the word between them is the
     * reader's, not whichever locale happened to be active at sign-in.
     *
     * @param \Illuminate\Support\Collection<int, \App\Models\KnownDevice> $devices
     * @param string|null $currentDevice
     * @return array<int, array<string, mixed>>
     */
    private function deviceRows($devices, ?string $currentDevice): array
    {
        $out = [];

        foreach ($devices as $device) {
            $name = $device->browser && $device->platform
                ? __('security.devices_name', ['browser' => $device->browser, 'platform' => $device->platform])
                : ($device->browser ?? $device->platform ?? __('security.devices_unknown'));

            $meta = [__('security.devices_last_seen', [
                'date' => (string) ($device->last_seen_at?->isoFormat('LL') ?? ''),
            ])];

            if ($device->ip_address) {
                $meta[] = (string) $device->ip_address;
            }

            $meta[] = $device->isTrusted()
                ? __('security.devices_trusted_until', ['date' => $device->trusted_until->isoFormat('LL')])
                : __('security.devices_asks');

            $out[] = [
                'key' => (string) $device->id,
                'name' => (string) $name,
                'meta' => implode(' · ', $meta),
                'isThis' => $currentDevice !== null
                    && hash_equals((string) $device->token_hash, $currentDevice),
                'forgetUrl' => url('/account/security/devices/' . $device->id . '/delete'),
            ];
        }

        return $out;
    }

    /**
     * @param \Illuminate\Support\Collection<int, Passkey> $passkeys
     * @return array<int, array<string, mixed>>
     */
    private function passkeyRows($passkeys): array
    {
        $out = [];

        foreach ($passkeys as $passkey) {
            $out[] = $this->passkeyRow($passkey);
        }

        return $out;
    }

    /**
     * ⚠️ NAME AND TWO DATES, AND NOTHING ELSE. `Passkey` declares no `$hidden`
     * at all, so a model handed to either React branch would carry the whole
     * `source` jsonb.
     *
     * @param Passkey $passkey
     * @return array<string, mixed>
     */
    private function passkeyRow(Passkey $passkey): array
    {
        return [
            'key' => (string) $passkey->id,
            'name' => (string) $passkey->name,
            'meta' => __('security.passkeys_added_on', [
                'date' => (string) ($passkey->created_at?->isoFormat('LL') ?? ''),
            ]) . ' · ' . ($passkey->last_used_at
                ? __('security.passkeys_last_used', ['date' => $passkey->last_used_at->isoFormat('LL')])
                : __('security.passkeys_never_used')),
            'deleteUrl' => url('/account/security/passkeys/' . $passkey->id . '/delete'),
        ];
    }

    /**
     * The paired phones and watches — Sanctum tokens, never their hashes.
     *
     * ⚠️ THE ABILITIES ARE SHOWN, because "read only" and "can change my tasks"
     * are a difference somebody deciding whether to revoke needs to see.
     *
     * @param array<int, array<string, mixed>> $devices
     * @return array<int, array<string, mixed>>
     */
    private function pairedRows(array $devices): array
    {
        $out = [];

        foreach ($devices as $device) {
            // An OAuth connection that has lapsed can no longer be used; its
            // row stays in the table until pruned but not on screen.
            if ($device['expires_at'] !== null && $device['expires_at']->isPast()) {
                continue;
            }

            $out[] = [
                'key' => (string) $device['id'],
                'name' => (string) $device['name'],
                'abilities' => DeviceTokens::describe((array) $device['abilities']),
                'meta' => $device['last_used_at']
                    ? __('security.paired_last_used', ['when' => $device['last_used_at']->diffForHumans()])
                    : __('security.paired_never_used'),
                'revokeUrl' => url('/account/devices/' . $device['id'] . '/revoke'),
            ];
        }

        return $out;
    }

    /**
     * @param \Illuminate\Support\Collection<int, \App\Models\Identity> $identities
     * @return array<int, array<string, mixed>>
     */
    private function identityRows($identities): array
    {
        $out = [];

        foreach ($identities as $identity) {
            $out[] = [
                'key' => (string) $identity->id,
                'label' => $identity->label(),
                'detail' => (string) ($identity->email ?: $identity->display_name),
                'unlinkUrl' => url('/account/profile/identities/' . $identity->id . '/unlink'),
            ];
        }

        return $out;
    }

    /**
     * The consumer sign-ins still linkable.
     *
     * ⚠️ THE ACTION NAMES THE SIGN-IN HOST, and it has to. This page is served
     * from the application host and `/login/...` belongs to the other one, so
     * `RouteByHost` would answer a relative action with a 302 — which turns the
     * POST into a GET and drops its body, so the flow would never start. The
     * two names share a registrable domain, so the session cookie and the CSRF
     * token both still travel. See App\Support\Hosts.
     *
     * @param array<int, array{slug: string, label: string}> $providers
     * @return array<int, array<string, string>>
     */
    private function socialRows(array $providers): array
    {
        $out = [];

        foreach ($providers as $provider) {
            $out[] = [
                'slug' => $provider['slug'],
                'label' => __('profile.link_account', ['name' => $provider['label']]),
                'action' => \App\Support\Hosts::signIn('/login/' . $provider['slug'] . '/link'),
            ];
        }

        return $out;
    }

    /**
     * Where each of this tab's forms posts.
     *
     * ⚠️ EVERY ONE OF THEM IS A ROUTE THAT ALREADY EXISTED, AND TWO OF THEM ARE
     * NOT THIS CONTROLLER'S. The password form posts to `ProfileController`
     * and the pairing forms to `DeviceTokenController`: paths are promises, so
     * the blocks moved to this tab and the routes did not.
     *
     * @return array<string, string>
     */
    private function urls(): array
    {
        return [
            'password' => url('/account/profile/password'),
            'totpStart' => url('/account/security/totp'),
            'totpConfirm' => url('/account/security/totp/confirm'),
            'totpDisable' => url('/account/security/totp/disable'),
            'emailCodes' => url('/account/security/email'),
            'recovery' => url('/account/security/recovery'),
            'show' => url('/account/security'),
            'forgetOthers' => url('/account/security/devices/forget-others'),
            'logoutOthers' => url('/account/security/sessions/logout-others'),
            'passkeyOptions' => url('/account/security/passkeys/options'),
            'passkeys' => url('/account/security/passkeys'),
            'pair' => url('/account/devices'),
            'revokeAll' => url('/account/devices/revoke-all'),
        ];
    }

    /**
     * Every fixed sentence this tab draws, finished here.
     *
     * ⚠️ THE READ-MOSTLY RULE, `handbook/frontend/react.md`: nothing on this tab
     * changes a sentence before the server has spoken again, so the strings are
     * built with `__()` and arrive as props. No `js`-group key is added, and
     * Tier A refuses `PijuT` anyway.
     *
     * ⚠️ BOTH HALVES OF EVERY EITHER/OR ARE SENT, and the container picks. The
     * password heading, the two state chips and the email button each read one
     * way or the other from a boolean the container is already holding and that
     * a write can change without a reload — choosing between two server-written
     * strings is what plan §3.5 sanctions for exactly this.
     *
     * @return array<string, string>
     */
    private function labels(): array
    {
        return [
            'recoveryFreshTitle' => __('security.recovery_title'),
            'recoveryShownOnce' => __('security.recovery_shown_once'),

            'passwordChange' => __('profile.change_password'),
            'passwordSet' => __('profile.set_password'),
            'passwordIntro' => __('profile.password_intro'),
            'passwordIntroNone' => __('profile.password_intro_none'),
            'passwordCurrent' => __('profile.current_password'),
            'passwordNew' => __('profile.new_password'),
            'passwordConfirm' => __('profile.confirm_password'),

            'totpTitle' => __('security.totp_title'),
            'totpLead' => __('security.totp_lead'),
            'totpOn' => __('security.totp_on'),
            'totpOff' => __('security.totp_off'),
            'totpStart' => __('security.totp_start'),
            'totpScan' => __('security.totp_scan'),
            'totpManual' => __('security.totp_manual'),
            'totpConfirm' => __('security.totp_confirm'),
            'totpDisable' => __('security.totp_disable'),
            'codeLabel' => __('security.code_label'),
            'codePlaceholder' => __('security.code_placeholder'),

            'emailTitle' => __('security.email_title'),
            'emailLead' => __('security.email_lead'),
            'emailEnable' => __('security.email_enable'),
            'emailDisable' => __('security.email_disable'),

            'recoveryTitle' => __('security.recovery_title'),
            'recoveryLead' => __('security.recovery_lead'),
            'recoveryGenerate' => __('security.recovery_generate'),
            'recoveryRegenerate' => __('security.recovery_regenerate'),

            'sessionsTitle' => __('security.sessions_title'),
            'sessionsLead' => __('security.sessions_lead'),
            'sessionsActiveNow' => __('security.sessions_active_now'),
            'sessionsLogoutOthers' => __('security.sessions_logout_others'),
            'sessionsLogoutLead' => __('security.sessions_logout_lead'),

            'devicesTitle' => __('security.devices_title'),
            'devicesLead' => __('security.devices_lead'),
            'devicesNone' => __('security.devices_none'),
            'devicesThisOne' => __('security.devices_this_one'),
            'devicesForget' => __('security.devices_forget'),
            'devicesForgetOthers' => __('security.devices_forget_others'),

            'pairedTitle' => __('security.paired_title'),
            'pairedLead' => __('security.paired_lead'),
            'pairedNone' => __('security.paired_none'),
            'pairedReadyTitle' => __('security.paired_ready_title'),
            'pairedShownOnce' => __('security.paired_shown_once', ['app' => config('app.name')]),
            'pairedCodeLabel' => __('security.paired_code_label'),
            'pairedCodeHint' => __('security.paired_code_hint'),
            'pairedCodeCopy' => __('security.paired_code_copy'),
            'pairedCodeCopied' => __('security.paired_code_copied'),
            'pairedNameLabel' => __('security.paired_name_label'),
            'pairedNamePlaceholder' => __('security.paired_name_placeholder'),
            // The Blade radio group had no heading of its own; Tier A's `Choice`
            // names every group, because a phone draws it as an action sheet.
            'pairedAbilitiesLabel' => __('security.paired_abilities_label'),
            'pairedReadOnly' => __('security.paired_read_only'),
            'pairedCanWrite' => __('security.paired_can_write'),
            'pairedPair' => __('security.paired_pair'),
            'pairedAgentPair' => __('security.paired_agent_pair'),
            'pairedAgentNamePlaceholder' => __('security.paired_agent_name_placeholder'),
            'pairedAgentReadyTitle' => __('security.paired_agent_ready_title'),
            'pairedAgentShownOnce' => __('security.paired_agent_shown_once'),
            'pairedAgentCommandLabel' => __('security.paired_agent_command_label'),
            'pairedAgentCommandHint' => __('security.paired_agent_command_hint'),
            'pairedAgentUrlLabel' => __('security.paired_agent_url_label'),
            'pairedAgentUrlHint' => __('security.paired_agent_url_hint'),
            'pairedAgentAdmin' => __('security.paired_agent_admin'),
            'pairedAgentSystem' => __('security.paired_agent_system'),
            'pairedAgentSystemHint' => __('security.paired_agent_system_hint'),
            'pairedAgentPeople' => __('security.paired_agent_people_option'),
            'pairedAgentPeopleHint' => __('security.paired_agent_people_option_hint'),
            'connectTitle' => __('security.connect_title'),
            'connectLead' => __('security.connect_lead', ['app' => config('app.name')]),
            'connectOther' => __('security.connect_other'),
            'connectAppName' => (string) config('app.name'),
            'connectDialogTitle' => __('security.connect_dialog_title', ['app' => config('app.name')] + ['ai' => ':ai']),
            'connectDialogTitleOther' => __('security.connect_dialog_title_other', ['app' => config('app.name')]),
            'connectDialogLead' => __('security.connect_dialog_lead'),
            'connectName' => __('security.connect_name'),
            'connectUrl' => __('security.connect_url'),
            'connectWaiting' => __('security.connect_waiting'),
            'connectConnected' => __('security.connect_connected'),
            'connectGaveUp' => __('security.connect_gave_up'),
            'connectOpen' => __('security.connect_open', ['ai' => ':ai']),
            'connectDone' => __('security.paired_done'),
            'connectClose' => __('app.close'),
            'connectStepsClaude' => implode("\n", [__('security.connect_claude_1'), __('security.connect_claude_2'), __('security.connect_claude_3'), __('security.connect_signin', ['app' => config('app.name')])]),
            'connectStepsChatgpt' => implode("\n", [__('security.connect_chatgpt_1'), __('security.connect_chatgpt_2'), __('security.connect_signin', ['app' => config('app.name')])]),
            'connectStepsLechat' => implode("\n", [__('security.connect_lechat_1'), __('security.connect_lechat_2'), __('security.connect_signin', ['app' => config('app.name')])]),
            'connectStepsOther' => implode("\n", [__('security.connect_other_1'), __('security.connect_signin', ['app' => config('app.name')]), __('security.connect_other_2')]),
            'connectCopy' => __('security.connect_copy'),
            'pairedCancel' => __('security.paired_cancel'),
            'pairedDone' => __('security.paired_done'),
            'pairedRevoke' => __('security.paired_revoke'),
            'pairedRevokeAll' => __('security.paired_revoke_all'),

            'passkeysTitle' => __('security.passkeys_title'),
            'passkeysLead' => __('security.passkeys_lead'),
            'passkeysNone' => __('security.passkeys_none'),
            'passkeysNoPassword' => __('security.passkeys_no_password'),
            'passkeysName' => __('security.passkeys_name'),
            'passkeysDefaultName' => __('security.passkeys_default_name'),
            'passkeysAdd' => __('security.passkeys_add'),
            'passkeysRemove' => __('security.passkeys_remove'),
            'passkeysFailed' => __('security.passkeys_failed'),
            'passkeysCancelled' => __('security.passkeys_cancelled'),

            'linkedTitle' => __('profile.linked_accounts'),
            'linkedIntro' => __('profile.linked_intro'),
            'linkedNone' => __('profile.no_linked_accounts'),
            'unlink' => __('profile.unlink'),
        ];
    }
}
