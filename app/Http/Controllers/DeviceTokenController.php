<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\User;
use App\Services\Api\CommandFailed;
use App\Services\Api\DevicePairing;
use App\Services\Api\DeviceTokens;
use App\Support\Hosts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * Pairs and unpairs a phone with this person's own account.
 *
 * Session-authenticated (`routes/app.php`'s `auth` group). See
 * {@see \App\Services\Api\DeviceTokens} for why this exists at all:
 * `$user->createToken('name')` mints Sanctum's default `['*']` abilities, and
 * this controller is the only place in the application that mints a device's
 * token instead.
 *
 * ⚠️ IT ANSWERS IN TWO SHAPES, AND IT USED TO ANSWER IN ONE. This was JSON only
 * — "there is no view here, only the four acts a 'manage devices' panel needs
 * to call" — and the panel was never built, so for the whole life of the mobile
 * plan there was a mint with nothing able to call it. The screen is the paired
 * apps block on the security tab, and it is plain forms.
 *
 * ⚠️ AND THE FORK IS ON `wantsSettingsPanel()`, NOT ON `expectsJson()` ALONE,
 * WHICH IS THE MISTAKE THIS FILE MADE FIRST. The settings dialog's own
 * transport (`useSettingsForm`, formerly the vanilla modal's
 * `settings-modal.js`) posts every form on that tab with
 * `X-Requested-With: XMLHttpRequest`, so `expectsJson()` is TRUE for it — the
 * dialog therefore took the API branch, which flashes nothing and answers a
 * shape it cannot read. It showed a red toast for a
 * pairing that had succeeded, re-opened the tab with no token to draw, and left
 * a real credential minted, unrecoverable (Sanctum keeps only a hash) and
 * counting against {@see DeviceTokens::LIMIT}. Every other write on that tab
 * goes through {@see AnswersSettingsPanel::settingsSaved()} for exactly this
 * reason, and so does this one now: the API branch is the narrow case and says
 * so, and everything else — dialog and full page alike — takes the ordinary
 * path.
 *
 * ⚠️ DELIBERATELY NOT AN EMAIL/PASSWORD LOGIN ENDPOINT. Every action here
 * assumes the caller already holds a session — `store()` pairs a NEW device
 * on behalf of a person who is already signed in on this one, the same way a
 * desktop app's "sign in with QR code" or "approve this device" flow works.
 * An endpoint that traded credentials for a token directly would be a much
 * larger surface than this file (throttling, lockout, a second factor, and a
 * decision about what happens on an unrecognised device) and belongs, if it
 * is ever built, with the phone client's own login screen — not bolted onto
 * a device-management panel. Left out on purpose, not missed.
 *
 * Every response follows the product's own shape: success is
 * `['success' => true] + $payload` ({@see ResolvesTaskAccess::ok()}),
 * refusal is `['success' => false, 'error' => …]`.
 *
 * @package App\Http\Controllers
 */
class DeviceTokenController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * Where every answer from this controller sends a browser.
     *
     * ⚠️ ONE CONSTANT BECAUSE IT IS A CONTRACT WITH A BLADE `id`, and it was
     * written out at four exits. Rename the anchor and three of them keep
     * working while the fourth drops the reader at the top of a long settings
     * tab with no sign that a credential was just minted or revoked.
     */
    private const PANEL = '/account/security#paired-apps';

    /**
     * @param DeviceTokens  $tokens
     * @param DevicePairing $pairing
     */
    public function __construct(
        private readonly DeviceTokens $tokens,
        private readonly DevicePairing $pairing
    ) {
    }

    /**
     * GET /tasks/account/devices
     *
     * This person's own paired devices.
     *
     * @return JsonResponse
     */
    public function index(): JsonResponse
    {
        return $this->ok(['devices' => $this->tokens->forUser($this->authedUser())]);
    }

    /**
     * POST /tasks/account/devices
     *
     * Pair a new device, narrowed to exactly the abilities it asks for.
     *
     * ⚠️ THE PLAINTEXT TOKEN IS RETURNED HERE AND ONLY HERE. Sanctum stores a
     * hash of it ({@see \Laravel\Sanctum\HasApiTokens::createToken()}); once
     * this response is gone, nothing — not `index()`, not the database, not
     * a superadmin — can show it again. A phone that loses it before saving
     * it has to be re-paired, not recovered.
     *
     * @param Request $request
     * @return JsonResponse|RedirectResponse
     */
    public function store(Request $request): JsonResponse|RedirectResponse
    {
        // ⚠️ TWO SPELLINGS OF THE SAME CHOICE, AND THE SECOND EXISTS BECAUSE A
        // BROWSER CANNOT SEND THE FIRST. `abilities` is a list, which a JSON
        // caller sends naturally and a plain radio button cannot: one control
        // sends one value, and read-write is two. So the form sends `pairing`
        // — `read` or `write` — and this translates it. Everything else about
        // the two paths is identical, and `mint()` still refuses anything
        // outside `DeviceTokens::ABILITIES` whichever way it arrived.
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:60'],
            // ⚠️ NEITHER IS REQUIRED ANY MORE, AND THAT IS THE DEFAULT DOING
            // ITS JOB. They used to be `required_without` each other, so a post
            // carrying only a name was refused and the fallback below could
            // never be reached. The form has no abilities picker now, so "just
            // a name" is the ordinary request — and it must mint a device that
            // can save work.
            // ⚠️ `system` NAMES THE WHOLE SET: beside `abilities` it would be ignored
            // while the answer still said "admin".
            'abilities' => ['nullable', 'array', 'min:1', Rule::prohibitedIf($request->boolean('system') || $request->boolean('people'))],
            'abilities.*' => ['string'],
            'pairing' => ['nullable', 'in:read,write,agent'],
            // ⚠️ THE ONLY DOOR TO `mcp:admin`: the checkbox, beside the agent pairing.
            'system' => ['nullable', 'boolean', 'prohibited_unless:pairing,agent'],
            // ⚠️ THE ONLY DOOR TO `mcp:people`, default OFF, and never beside `system`.
            'people' => ['nullable', 'boolean', 'prohibited_unless:pairing,agent', Rule::prohibitedIf($request->boolean('system'))],
            // ⚠️ THE PASSWORD IS TYPED AGAIN FOR A SYSTEM CREDENTIAL, the same
            // `current_password` rule the password form uses: a hijacked session
            // cannot mint a 30-day cross-tenant key by pressing one button.
            'current_password' => [Rule::requiredIf($request->boolean('system') && (string) ($request->user()?->password_hash ?? '') !== ''), 'nullable', 'current_password'],
            'expires_at' => ['nullable', 'date', 'after:now'],
        ]);

        try {
            // ⚠️ `abilities` NEVER CARRIES `mcp:admin`; a pane session (a phone's
            // handoff) never buys it. See the system-tools plan, S4b.
            foreach ([DeviceTokens::MCP_ADMIN, DeviceTokens::MCP_PEOPLE] as $door) {
                if (in_array($door, $validated['abilities'] ?? [], true)) {
                    throw new CommandFailed(422, 'device_unknown_ability', __('api.device_unknown_ability', [
                        'ability' => $door,
                    ]));
                }
            }

            $system = (bool) ($validated['system'] ?? false);

            if ($system && $this->authedUser()->is_superadmin && (string) ($this->authedUser()->password_hash ?? '') === '') {
                throw new CommandFailed(422, 'device_admin_needs_password', __('api.device_admin_needs_password'));
            }

            // ⚠️ `people` SENDS INVITATIONS IN THE PERSON'S NAME: as high-reach as `system` for this door.
            if (($system || (bool) ($validated['people'] ?? false)) && $request->session()->get('pane_session')) {
                throw new CommandFailed(422, 'device_admin_not_in_pane', __($system ? 'api.device_admin_not_in_pane' : 'api.device_people_not_in_pane'));
            }

            $new = $this->tokens->mint(
                $this->authedUser(),
                $validated['name'],
                // ⚠️ `write` IS THE FALLBACK, AND IT USED TO BE `read`. A device
                // paired read-only answers 403 to every write for ever, and the
                // offline client read that as a lost membership and DESTROYED
                // the queued edit — an Android phone lost two reschedules that
                // way before anybody noticed. The pairing form no longer offers
                // the choice, so nothing sends `pairing` at all; an API caller
                // that wants a reader still asks for it by naming `abilities`.
                $validated['abilities'] ?? $this->abilitiesFor((string) ($validated['pairing'] ?? 'write'), $system, (bool) ($validated['people'] ?? false)),
                isset($validated['expires_at']) ? Carbon::parse($validated['expires_at']) : null
            );
        } catch (CommandFailed $e) {
            // ⚠️ THE SAME FORK THE SUCCESS PATH TAKES, and this arm was left
            // behind when it was added. A reader on /account/security who
            // already holds `DeviceTokens::LIMIT` tokens and presses Pair is
            // the commonest way to reach here: on the full-page path the
            // browser rendered a bare JSON body instead of returning to the
            // tab with the reason flashed, and through the settings dialog
            // (the vanilla modal's `settings-modal.js`, formerly) was handed
            // `{success, error}` where it reads `{ok, message, status}` — the
            // red toast for a shape it cannot read that this class's docblock
            // describes at length.
            if ($this->isApiCaller($request)) {
                return response()->json([
                    'success' => false,
                    'error' => [
                        'code' => (string) $e->code,
                        'message' => $e->getMessage(),
                        'http_status' => $e->status,
                    ],
                ], $e->status);
            }

            $this->setFlashMessage($e->getMessage(), 'error');

            return $this->settingsSaved($request, self::PANEL);
        }

        $isAgent = in_array(DeviceTokens::MCP, (array) $new->accessToken->abilities, true);

        if ($this->isApiCaller($request)) {
            return $this->ok([
                'token' => $new->plainTextToken,
                'device' => $this->present($new->accessToken),
                // ⚠️ THE LINK AND THE CODE RIDE IN THE ONE RESPONSE THAT
                // ALREADY CARRIES THE TOKEN, and nowhere else. A route that
                // rendered either would be a second place the credential has to
                // be authorised — reachable with a GET, and so cacheable and
                // linkable.
                ...($isAgent ? [] : [
                    'pair_url' => $this->pairing->link($new->plainTextToken),
                    'qr_svg' => $this->pairing->qrSvg($new->plainTextToken),
                ]),
            ]);
        }

        // An agent gets a command and a URL instead of a code and a square; the
        // plaintext token is in this answer and nowhere else.
        if ($isAgent) {
            $url = Hosts::application('/api/mcp');

            return $this->settingsSaved($request, self::PANEL, [
                'pairedToken' => $new->plainTextToken,
                'pairedCommand' => 'claude mcp add --transport http piju ' . $url
                    . ' --header "Authorization: Bearer ' . $new->plainTextToken . '"',
                'mcpUrl' => $url,
                'pairedAdmin' => in_array(DeviceTokens::MCP_ADMIN, (array) $new->accessToken->abilities, true),
                'device' => $this->panelRow($new->accessToken),
            ]);
        }

        // ⚠️ AND THE REACT TAB IS HANDED THE TOKEN HERE, IN THIS ANSWER, RATHER
        // THAN ON A LATER GET — dev-docs/2026-09-05-react-settings-dialog.md
        // §3.6. It never re-fetches the tab, and a one-shot credential must not
        // become a page prop: an Inertia visit's props live in a
        // `<script data-page>`, in `usePage()` for the life of the tree and in
        // `history.state`. `settingsSaved()` serialises `$extra` on the panel
        // branch alone, so the plaintext reaches a `fetch` caller and nothing
        // else — the page branch is a redirect that ignores it entirely.
        //
        // ⚠️ THE SQUARE IS A `data:` URI, NOT THE RAW `<svg>` `qrSvg()` RETURNS.
        // Tier A may draw neither an `<svg>` element nor
        // `dangerouslySetInnerHTML`; `@piju/ui`'s `Image` takes a `{uri}`, and
        // base64 rather than a percent-encoded body because a `#` in an
        // unencoded data URI truncates the document at the fragment.
        return $this->settingsSaved($request, self::PANEL, [
            'pairedToken' => $new->plainTextToken,
            'pairedQr' => 'data:image/svg+xml;base64,'
                . base64_encode($this->pairing->qrSvg($new->plainTextToken)),
            'device' => $this->panelRow($new->accessToken),
        ]);
    }

    /**
     * POST /tasks/account/devices/{token}/revoke
     *
     * Revoke one of this person's own devices.
     *
     * ⚠️ 404, NOT 403, WHEN THE TOKEN ISN'T THEIRS. `DeviceTokens::revoke()`
     * scopes the delete to the caller and answers `false` for both "no such
     * token" and "that token belongs to somebody else" — the same row-level
     * rule {@see ResolvesTaskAccess} states for a space nobody can see, so
     * this response can never be used to discover which token ids exist.
     *
     * @param int $token
     * @return JsonResponse
     */
    public function destroy(Request $request, int $token): JsonResponse|RedirectResponse
    {
        if (!$this->tokens->revoke($this->authedUser(), $token)) {
            if ($this->isApiCaller($request)) {
                return response()->json(['success' => false, 'error' => __('api.device_not_found')], 404);
            }

            $this->setFlashMessage(__('api.device_not_found'), 'error');

            return $this->settingsSaved($request, self::PANEL);
        }

        if ($this->isApiCaller($request)) {
            return $this->ok();
        }

        return $this->settingsSaved($request, self::PANEL);
    }

    /**
     * POST /tasks/account/devices/revoke-all
     *
     * Revoke every device this person holds — the "I lost my phone, kill
     * everything" button. See {@see DeviceTokens::revokeAll()} for why this
     * is what makes an expiry-less token an acceptable trade-off at all.
     *
     * @return JsonResponse
     */
    public function destroyAll(Request $request): JsonResponse|RedirectResponse
    {
        $revoked = $this->tokens->revokeAll($this->authedUser());

        if ($this->isApiCaller($request)) {
            return $this->ok(['revoked' => $revoked]);
        }

        return $this->settingsSaved($request, self::PANEL);
    }

    /**
     * A caller that wants this endpoint's own JSON, rather than the screen's.
     *
     * ⚠️ `expectsJson()` IS NOT THE QUESTION, AND ANSWERING IT AS THOUGH IT
     * WERE IS THE BUG THIS METHOD EXISTS TO NAME. The settings dialog posts
     * with `X-Requested-With: XMLHttpRequest`, so `expectsJson()` is true for
     * it — and it wants {@see AnswersSettingsPanel::settingsSaved()}'s
     * `{ok, message, status}`, not a token it has nowhere to put. The API
     * shape is for a caller that asked for JSON and is NOT the dialog: the
     * phone client, and the tests written against it.
     *
     * @param Request $request
     * @return bool
     */
    private function isApiCaller(Request $request): bool
    {
        return $request->expectsJson() && !$this->wantsSettingsPanel($request);
    }

    /**
     * What the screen's two radio buttons mean.
     *
     * ⚠️ WRITE IMPLIES READ, AND IT HAS TO. A token holding `tasks:write`
     * alone could post a command batch and could not sync — it would be unable
     * to see the board it was writing to, which is not a product anybody wants
     * and is not what "can change my tasks" says on the screen. The abilities
     * split so that READ-ONLY is a real pairing (a watch, a widget, a shared
     * tablet in a workshop), not so that write-only is.
     *
     * @param string $pairing `read` or `write`, already validated.
     * @return array<int, string>
     */
    private function abilitiesFor(string $pairing, bool $system = false, bool $people = false): array
    {
        // {@see DeviceTokens::implied()} — the same "write implies read" the
        // API's sign-in applies, asked of the one class that owns the list.
        if ($pairing === 'agent') {
            return match (true) {
                $system => [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN],
                $people => [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE],
                default => [DeviceTokens::MCP],
            };
        }

        return DeviceTokens::implied($pairing === 'write' ? [DeviceTokens::WRITE] : []);
    }

    /**
     * The signed-in admin as the model `DeviceTokens` needs.
     *
     * ⚠️ NEVER NULL HERE. Every action on this controller sits behind the
     * `auth` group in `routes/app.php`, so `Auth::user()` is guaranteed to
     * resolve — this only narrows the type `Auth::user()` declares
     * (`?Authenticatable`) to the concrete model the rest of this class
     * (and `DeviceTokens`) is written against.
     *
     * @return User
     */
    private function authedUser(): User
    {
        /** @var User $user */
        $user = Auth::user();

        return $user;
    }

    /**
     * One token as the settings tab draws it: a name, what it may do, and when
     * it was last used, each sentence finished here.
     *
     * ⚠️ NOT {@see present()}, WHICH IS THE API'S SHAPE. That one hands back
     * raw abilities and raw timestamps for a phone client to render itself;
     * this one is what `SecurityController::pairedRows()` builds for every
     * other row on the list, restated for the single row `mint()` just created
     * so the React tab can append it without re-fetching the tab. The two must
     * agree — `DevicePairingScreenTest` asserts a minted row reads the same as
     * a listed one.
     *
     * @param PersonalAccessToken $token
     * @return array<string, mixed>
     */
    private function panelRow(PersonalAccessToken $token): array
    {
        return [
            'key' => (string) $token->id,
            'name' => (string) $token->name,
            'abilities' => DeviceTokens::describe((array) $token->abilities),
            'meta' => $token->last_used_at
                ? __('security.paired_last_used', ['when' => $token->last_used_at->diffForHumans()])
                : __('security.paired_never_used'),
            'revokeUrl' => url('/account/devices/' . $token->id . '/revoke'),
        ];
    }

    /**
     * One token as this endpoint shows it — the same shape
     * {@see DeviceTokens::forUser()} returns, built here instead of through
     * that method because `store()` has only the single row `mint()` just
     * created, not a list to map over.
     *
     * @param PersonalAccessToken $token
     * @return array<string, mixed>
     */
    private function present(PersonalAccessToken $token): array
    {
        return [
            'id' => (int) $token->id,
            'name' => (string) $token->name,
            'abilities' => $token->abilities,
            'last_used_at' => $token->last_used_at,
            'expires_at' => $token->expires_at,
            'created_at' => $token->created_at,
        ];
    }
}
