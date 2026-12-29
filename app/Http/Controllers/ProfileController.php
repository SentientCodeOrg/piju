<?php

/**
 * Profile Controller
 *
 * Who this person is, how they sign in, and which workspaces' identities are
 * attached to the account.
 *
 * ⚠️ THE SUBJECT IS ALWAYS THE SESSION'S USER. No id in a path, none in a
 * payload, none in a query — see ProfileRequest for why.
 *
 * ⚠️ IT IS A SETTINGS TAB, so it answers twice from one payload: the page at
 * /account/profile and the JSON the React settings dialog fetches. The rule
 * every sibling states — a tab cannot show one thing in the dialog and
 * another on the page, because they share one `$props` array.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Support\BrowserTimezone;
use App\Support\Formatter;
use App\Http\Requests\PasswordRequest;
use App\Http\Requests\ProfileRequest;
use App\Models\AppleGrant;
use App\Models\Identity;
use App\Services\Admin\AvatarService;
use App\Services\SecurityMail;
use App\Services\RegionPreference;
use App\Services\TaskService;
use App\Services\Ai\AiConsent;
use App\Services\SuggestionsPreference;
use App\Services\TimezonePreference;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use App\Support\Demo;
use App\Support\Locales;
use App\Support\ZoneLabel;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\Workspaces;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use App\Services\Auth\EmailConfirmations;
use App\Services\Auth\Social\AppleProvider;
use App\Services\Auth\Social\SocialProviders;
use App\Services\Auth\KnownDevices;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use DateTimeZone;
use Inertia\Response as InertiaResponse;
use Throwable;

class ProfileController extends Controller
{
    use AnswersSettingsPanel;

    /**
     * The one budget shared by every door that can mint an email-change mail
     * — see {@see throttleEmailChange()}'s own docblock for why it is ONE
     * key rather than one per caller.
     *
     * ⚠️ PUBLIC, AND READ BY `App\Http\Controllers\Api\ProfileController`.
     * The API's own `POST /api/v1/profile/confirmation/resend` mints exactly
     * the same mail through the same {@see \App\Services\Auth\EmailConfirmations}
     * call, so it shares this key rather than opening a second budget a
     * phone and a browser could spend independently — a person switching
     * between the two would otherwise get twice the resends this constant's
     * own reasoning says a single person should have.
     */
    public const EMAIL_CHANGE_THROTTLE_KEY = 'account-email-change|';

    /**
     * GET /account/profile
     *
     * ⚠️ TWO ANSWERS FROM ONE PAYLOAD — the Inertia page and the React
     * settings dialog's JSON share `$props`
     * ({@see AnswersSettingsPanel::settingsTab()}). The vanilla modal's
     * `?panel=1` fragment and its own `$data` array are gone with the flip
     * that deleted the modal — dev-docs/2026-09-05-react-settings-dialog.md
     * §3.3.
     *
     * ⚠️ AND `$props` NAMES EVERY FIELD, BECAUSE A MODEL SERIALISES WHOLE.
     * Blade read `$person->email` and printed nothing else; both branches
     * would hand the row's every non-hidden column to `<script data-page>`
     * and to `history.state` — `password` and `remember_token` among them
     * (plan §3.4). `person` below is five strings and a boolean, chosen one
     * at a time.
     *
     * ⚠️ NEITHER THE WORKSPACES NOR THE PLANS ARE PASSED. The list of them,
     * the paragraph about what a default is and the button that sets one
     * were all a second copy of Collaboration's header, and the form that
     * starts one is a page of that section now — `/workspace/new`, still
     * gated on `auth` alone, still reachable by somebody whose active
     * workspace is one they do not run. `chooseWorkspace()` below still
     * answers; what moved is where the button that calls it is drawn.
     *
     * ⚠️ `pendingEmail` IS THE ONE FACT `EmailConfirmations` ADDS TO THIS
     * PAYLOAD — dev-docs/2026-09-06-pijuapp-email-confirmation.md §3.5. A
     * change in flight is a row this person cannot see anywhere else: the
     * account still signs in with the OLD address, so nothing about `$user`
     * itself says a change was ever asked for. `pending()` reads it fresh on
     * every draw, which is what lets `update()`, `resendEmailChange()` and
     * `cancelEmailChange()` all leave the tab showing the truth without any of
     * them having to compute the same shape twice.
     *
     * @param Request $request
     * @param EmailConfirmations $confirmations
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request, EmailConfirmations $confirmations): InertiaResponse|JsonResponse
    {
        $user = Auth::user();
        $pending = $confirmations->pending($user, EmailConfirmations::CHANGE);

        // ⚠️ NO IDENTITIES HERE ANY MORE, AND NO `hasPassword`. The linked-
        // accounts block and the password form moved to the Security tab,
        // which is "how you get in"; this tab is who you are, and
        // SecurityController reads both through ListsLinkedAccounts. The
        // unlink route stays below because its path names the profile, and
        // paths are promises.
        $avatarUrl = AvatarService::urlFor($user->id, $user->avatar_path ?? null);
        // ⚠️ THE FALLBACK IS LETTERS, NOT AN EMPTY <img>. A broken-file icon
        // reads as "your photo failed to load" rather than "you have not set
        // one", and they are different things to somebody looking at it.
        $initials = \App\Services\PersonInitials::of(
            (string) ($user->full_name ?: $user->username ?: $user->email)
        ) ?: '?';
        $avatarAccept = AvatarService::acceptAttribute();
        $avatarNames = AvatarService::acceptedNames();
        $maxMb = (int) round(AvatarService::MAX_BYTES / 1048576);

        $flash = $this->getFlashMessage();

        // ⚠️ THE READER'S OWN MOMENT, NOT THE PROCESS'S, AND IT IS THE ONLY
        // THING ON THIS TAB THAT COULD TELL THEM WHICH ZONE IS ANSWERING FOR
        // THEM. {@see \App\Contracts\HostClock} falls back exactly the way
        // every date they are shown falls back — `users.timezone`, then
        // `piju.timezone` — so the sentence below and the hours on their
        // boards cannot disagree. AGENTS.md: *"anything needing a person's day
        // asks `App\Contracts\HostClock`"*; `config('app.timezone')` is the
        // STORAGE zone and would name UTC to everybody.
        $readerNow = app(HostClock::class)->nowFor((int) $user->getAuthIdentifier());

        $props = [
            // The four `RendersSystemScreen::systemScreen()` supplies, mirrored
            // rather than inherited — the account tabs are not `/system`, and
            // that trait's own docblock is about a section this is not in.
            'title' => __('profile.title'),
            // ⚠️ THE MASTHEAD'S OWN CHIP, WHICH THE VIEW NEVER DRAWS. The Blade
            // page carried it in `@section('page-header')`
            // (`profile.blade.php:17-23`); the React screen portals it into the
            // bar through `AppBarPage`, so it is the screen's prop rather than
            // one of the view's labels — the same split `Mailbox.tsx` makes.
            'dateline' => __('profile.dateline'),
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],

            'person' => [
                'fullName' => (string) ($user->full_name ?? ''),
                'email' => (string) ($user->email ?? ''),
                'username' => (string) ($user->username ?? ''),
                'language' => (string) ($user->language_preference ?? ''),
                'timezone' => (string) ($user->timezone ?? ''),
                // ⚠️ THE STANDING PREFERENCE, NOT THE COLUMN. `timezone` above
                // is what is stored; this is whether the device may overwrite
                // it from here on — {@see \App\Services\TimezonePreference},
                // default false, per-person, in `preferences`.
                'timezoneAuto' => app(TimezonePreference::class)->isAuto((int) $user->getAuthIdentifier()),
                'quickAddSuggestions' => app(SuggestionsPreference::class)->isOn((int) $user->getAuthIdentifier()),
                'aiConsent' => AiConsent::given((int) $user->getAuthIdentifier()),
                // ⚠️ THE STORED CHOICES, NOT THE RESOLVED CLOCK — plan
                // dev-docs/2026-09-25-week-start-and-time-format.md §7 P1.
                // `weekStart` is `monday|sunday|saturday`; `timeFormat` is
                // `auto|24h|12h`, and `auto` is a real answer this form must
                // round-trip, not the clock it resolves to.
                'weekStart' => app(RegionPreference::class)->forUser((int) $user->getAuthIdentifier())['week_start'],
                'timeFormat' => app(RegionPreference::class)->forUser((int) $user->getAuthIdentifier())['time_format'],
                // Not drawn by any control on this tab — the Blade never said
                // it either — but it is the one fact about the address that a
                // reader changing it is about to lose, and the shape the phone
                // will want. See update()'s own ⚠️ on `email_verified_at`.
                'emailVerified' => $user->email_verified_at !== null,
                // ⚠️ THE LINE BESIDE THE PICTURE, FINISHED HERE. Blade wrote
                // `$person->full_name ?: $person->email`; a view that chooses
                // between two columns is a view that knows what a column is.
                'displayName' => (string) ($user->full_name ?: $user->email),
            ],

            // ⚠️ THE SENTENCE IS FINISHED HERE, WITH THE ADDRESS ALREADY IN
            // IT — the read-mostly rule again: nothing on this tab may build
            // its own copy of `profile.email_pending` out of a bare address,
            // because that would be a translator living in the view. `null`
            // is "no change in flight", which the view reads to decide
            // whether to draw the block at all.
            'pendingEmail' => $pending === null ? null : [
                'email' => $pending->email,
                'notice' => __('profile.email_pending', ['email' => $pending->email]),
            ],

            'avatar' => [
                'url' => $avatarUrl,
                'initials' => $initials,
                'accept' => $avatarAccept,
            ],

            // ⚠️ THE NAMED EMPTY CHOICE IS THE FIRST OPTION, NOT A FLAG. Blade
            // drew `<option value="">` above the loop for both of these and
            // said why (an unlabelled blank reads as a missing value); a list
            // that already carries it is one branch the view cannot drop.
            'locales' => array_merge(
                [['value' => '', 'label' => __('profile.language_default')]],
                array_map(
                    static fn (string $l): array => ['value' => $l, 'label' => Locales::name($l)],
                    Locales::shipped()
                )
            ),
            'zones' => self::zoneOptions(),

            // ⚠️ THE VALUE SET AND THE VALIDATOR'S SET, ONE PLACE — the same
            // rule `locales` above follows: a choice this screen offers cannot
            // be one `ProfileRequest` then refuses.
            'weekStarts' => [
                ['value' => RegionPreference::WEEK_MONDAY, 'label' => __('profile.week_start_monday')],
                ['value' => RegionPreference::WEEK_SUNDAY, 'label' => __('profile.week_start_sunday')],
                ['value' => RegionPreference::WEEK_SATURDAY, 'label' => __('profile.week_start_saturday')],
            ],
            'timeFormats' => [
                ['value' => RegionPreference::FORMAT_AUTO, 'label' => __('profile.time_format_auto')],
                ['value' => RegionPreference::FORMAT_24H, 'label' => __('profile.time_format_24h')],
                ['value' => RegionPreference::FORMAT_12H, 'label' => __('profile.time_format_12h')],
            ],

            // ⚠️ NOT UNDER `/account`, AND THAT IS THE POINT — routes/app.php
            // :627-634 and the Blade's own ⚠️: a link the capture listener
            // would otherwise claim as a dialog tab. It is a Tier B `<a
            // download>` node in the container, never a Tier A `onPress`.
            'exportUrl' => url('/export/personal'),

            'urls' => [
                'save' => url('/account/profile'),
                'avatar' => url('/account/profile/avatar'),
                'avatarRemove' => url('/account/profile/avatar/remove'),
                'delete' => url('/account/delete'),
                'emailResend' => url('/account/profile/email/resend'),
                'emailCancel' => url('/account/profile/email/cancel'),
            ],

            // ⚠️ EVERY SENTENCE FINISHED IN PHP. Nothing on this tab can change
            // before the server speaks again, so the read-mostly rule applies
            // and no `js`-group key is added — handbook/frontend/react.md.
            'labels' => [
                'photo' => __('profile.photo'),
                'photoUpload' => __('profile.photo_upload'),
                'photoRemove' => __('profile.photo_remove'),
                'photoHint' => __('profile.photo_hint', [
                    'formats' => $avatarNames,
                    'mb' => $maxMb,
                ]),
                'you' => __('profile.you'),
                'fullName' => __('profile.full_name'),
                'email' => __('profile.email'),
                'emailHint' => __('profile.email_hint'),
                'username' => __('profile.username'),
                'usernameHint' => __('profile.username_hint'),
                // ⚠️ THE GATE'S OWN TWO WORDS. `ProfileIdentityFields` keeps
                // the handle behind a press on both clients; these were added
                // for the phone and not sent from here, which drew a button
                // with no name on the web.
                'usernameChange' => __('profile.username_change'),
                'usernameNone' => __('profile.username_none'),
                'language' => __('profile.language'),
                'languageHint' => __('profile.language_hint'),
                'timezone' => __('profile.timezone'),
                'timezoneHint' => __('profile.timezone_hint'),
                'timezoneSearch' => __('profile.timezone_search'),
                // ⚠️ THE ONE LABEL IN THIS ARRAY FROM `app`, NOT `profile` —
                // it names `ZonePicker`'s own truncation row, and the key was
                // filed under `lang/*/app.php` (a flat key, not the `js`
                // group) before this leaf had anywhere to put it. Finished
                // here with `__()`, the same as every other label in this
                // array — the read-mostly rule (`handbook/frontend/react.md`)
                // is what a sentence is built with, not which lang file holds
                // its key.
                'timezoneNarrow' => __('app.timezone_narrow'),
                'timezoneDefault' => __('profile.timezone_default'),
                // ⚠️ WHICH ZONE IS ACTUALLY ANSWERING, WHICH THE CONTROLS
                // ABOVE CANNOT SAY. `timezoneDefault` names the empty choice
                // "use the workspace's own" and stops there — so a reader on
                // it, which is very nearly everybody, is told the product is
                // deciding for them and never told WHAT it decided. This is
                // that answer, and it is drawn for a reader who HAS chosen one
                // too: the current time beside the name is how somebody
                // catches having picked the wrong Portland.
                'timezoneInEffect' => __('profile.timezone_in_effect', [
                    'zone' => ZoneLabel::of($readerNow),
                    // ⚠️ THIS READER'S OWN CLOCK, NOW THAT THERE IS ONE TO
                    // ASK (week-start-and-time-format plan, P3) — no longer a
                    // fixed 24h regardless of what `RegionPreference` says.
                    'time' => Formatter::clock($readerNow->format('H:i'), (int) $user->getAuthIdentifier()),
                ]),
                'timezoneAuto' => __('profile.timezone_auto'),
                'timezoneAutoHint' => __('profile.timezone_auto_hint'),
                'weekStart' => __('profile.week_start'),
                // ⚠️ D13's HINT, SAID ONCE. Calendars and pickers follow this
                // choice; Plan, the week close, habits and the weekly goal do
                // not — dev-docs/2026-09-25-week-start-and-time-format.md D13.
                'weekStartHint' => __('profile.week_start_hint'),
                'timeFormat' => __('profile.time_format'),
                'timeFormatHint' => __('profile.time_format_hint'),
                'quickAddSuggestions' => __('profile.quick_add_suggestions'),
                'quickAddSuggestionsHint' => __('profile.quick_add_suggestions_hint'),
                'aiConsent' => __('profile.ai_consent'),
                'aiConsentOn' => __('profile.ai_consent_on'),
                'aiConsentOff' => __('profile.ai_consent_off'),
                'aiConsentWithdraw' => __('profile.ai_consent_withdraw'),
                'save' => __('Save'),
                'emailPendingResend' => __('profile.email_pending_resend'),
                'emailPendingCancel' => __('profile.email_pending_cancel'),
                'exportTitle' => __('profile.export_title'),
                'exportBody' => __('profile.export_body'),
                'exportButton' => __('profile.export_button'),
                'deleteTitle' => __('profile.delete_account'),
                'deleteBody' => __('profile.delete_account_body'),
                'deleteWarning' => __('profile.delete_account_warning'),
                'deleteConfirm' => __('profile.delete_account_confirm', ['email' => (string) $user->email]),
                'deleteGo' => __('profile.delete_account'),
                'cancel' => __('app.js.confirm_cancel'),
            ],
        ];

        return $this->settingsTab($request, 'Account/Profile', $props);
    }

    /**
     * The same four hundred zones, flat, as the React picker takes them.
     *
     * ⚠️ BUILT HERE RATHER THAN IN A VIEW, which is where it used to be —
     * `DateTimeZone::listIdentifiers()` called from Blade. The list is
     * 400-odd entries and the picker groups them, so the shaping is work.
     *
     * ⚠️ THE OFFSET IS TODAY'S, and that is a deliberate simplification: it
     * moves twice a year for half these zones. It is drawn to help somebody
     * recognise their own city in a list of four hundred, not as a fact about
     * any particular date.
     *
     * ⚠️ GROUPED BY REGION, THEN FLATTENED. The grouping used to feed a
     * Blade `<optgroup>` and there is no such consumer left, but the order
     * still matters: it is what makes "Europe" sort together — `ksort()`
     * before the flatten — in the list a typeahead filters. `region` is
     * carried per row rather than nested so the container never has to
     * flatten it back on every keystroke; `ZonePicker` groups its hits by it.
     *
     * ⚠️ AND THE NAMED EMPTY CHOICE LEADS, exactly as it did in the Blade:
     * "the workspace's own" is a real answer and the one most people want, and
     * an unlabelled blank reads as a missing value. Its `region` is empty, so
     * a grouped renderer draws it above every heading rather than inside one.
     *
     * @return array<int, array{value: string, label: string, region: string}>
     */
    private static function zoneOptions(): array
    {
        $flat = [[
            'value' => '',
            'label' => (string) __('profile.timezone_default'),
            'region' => '',
        ]];

        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $grouped = [];

        foreach (\DateTimeZone::listIdentifiers() as $id) {
            // 'Europe/Rome' is a region and a place; 'UTC' is neither, and a
            // group of one called "UTC" reads better than an "Other" holding it.
            $parts = explode('/', $id, 2);
            $region = count($parts) === 2 ? $parts[0] : $id;

            $offset = (new \DateTimeZone($id))->getOffset($now);
            $sign = $offset < 0 ? '-' : '+';
            $offset = abs($offset);

            $grouped[$region][] = [
                'id' => $id,
                // The identifier itself, underscores opened out: it is what is
                // stored, what a person pastes, and what they searched for.
                'label' => str_replace('_', ' ', $id)
                    . sprintf(' (UTC%s%02d:%02d)', $sign, intdiv($offset, 3600), intdiv($offset % 3600, 60)),
            ];
        }

        ksort($grouped);

        foreach ($grouped as $region => $list) {
            foreach ($list as $zone) {
                $flat[] = [
                    'value' => $zone['id'],
                    'label' => $zone['label'],
                    'region' => (string) $region,
                ];
            }
        }

        return $flat;
    }

    /**
     * POST /account/profile
     *
     * ⚠️ THE ADDRESS NO LONGER MOVES ON THIS SAVE — plan §3.5. It used to
     * write straight onto `users.email` in the same `forceFill` as the name
     * and the time zone; now a changed address writes nothing to that column
     * at all. Instead {@see EmailConfirmations::send()} mints a `change` row
     * and mails the NEW address, and `users.email` only moves when that link
     * is opened — {@see EmailConfirmations::consume()}. Every OTHER field on
     * this form still saves in the same request; only the address is deferred.
     *
     * ⚠️ AND `email_verified_at` IS NOT TOUCHED HERE EITHER, WHICH IT USED TO
     * BE. The old code nulled it the moment a move was requested, on the
     * theory that the address was already gone; now the address has not gone
     * anywhere, so the account's existing proof — of the address it still
     * has — must survive a request that has not yet changed it.
     * `EmailConfirmations::consume()` is the only place that column moves now.
     *
     * ⚠️ THE OLD ADDRESS IS STILL TOLD, on purpose, though nothing has
     * actually moved yet. `SecurityMail::addressChanged()`'s own wording
     * assumes the move already happened — "was changed", "can no longer sign
     * in" — which is no longer quite true while the new address is still
     * unconfirmed; that sentence belongs to whoever owns `lang/`, not to this
     * controller. What must not change is WHO gets told: an attacker sitting
     * on a stolen session is exactly the person who would want this mail
     * suppressed until the address had well and truly moved, so it goes out
     * the moment the change is asked for, same as before.
     *
     * @param ProfileRequest $request
     * @param SecurityMail $notices
     * @param HostDirectory $directory
     * @param EmailConfirmations $confirmations
     * @return RedirectResponse|JsonResponse
     * @throws ValidationException
     */
    public function update(
        ProfileRequest $request,
        SecurityMail $notices,
        HostDirectory $directory,
        EmailConfirmations $confirmations
    ): RedirectResponse|JsonResponse {
        $user = Auth::user();

        // ⚠️ THE ROW AS IT WAS, TAKEN BEFORE THE WRITE. A model's attributes
        // are a plain array, so `clone` copies them by value and the forceFill
        // below cannot reach this one. Everything the notice says about the
        // reader — their name, their language, their clock — is a column on
        // THIS form, so reading any of it afterwards would let one POST move
        // the address and decide what the warning about it looks like.
        $before = clone $user;

        $wantedEmail = (string) $request->validated('email');

        // One rule for "did the address move", shared with the notice and
        // with the API's own copy of this save — see SecurityMail::isMove().
        $moving = SecurityMail::isMove($before->email, $wantedEmail);

        // ⚠️ THROTTLED, BEFORE ANY WRITE — and only when the address is
        // actually the field moving. A name, a language or a time zone change
        // on this same form costs nothing; asking to move the address is the
        // one half of this save that mints a mail, and unthrottled it is a
        // way to loop a signed-in session into mailing an unbounded number of
        // messages to any address it names. See {@see throttleEmailChange()}.
        if ($moving) {
            $this->throttleEmailChange((int) $user->getAuthIdentifier());
        }

        // ⚠️ `email` IS DELIBERATELY ABSENT FROM THIS MAP NOW. Every other
        // field a person can change on this form saves unconditionally, in
        // the same request, whether or not the address moved too.
        //
        // ⚠️ `timezone` IS WRITTEN UNCONDITIONALLY, AND AN ABSENT FIELD CLEARS
        // IT — `ProfileRequest` says `nullable`, so a body with no `timezone`
        // in it means "the default", not "leave it alone". That is this
        // form's rule and NOT the API's: `Api\ProfileController::update()` is
        // a PATCH, where an absent field means an unsaid one, and it guards
        // every field with `has()` for that reason. It is also not the place
        // to fix the collision with `POST /account/timezone`: a consent given on the
        // chrome's bar, followed by a Profile save carrying the zone the page
        // was rendered with, would post the old value straight back over it.
        // The client is what reconciles that — `TimezoneBanner.tsx` tells the
        // mounted form and its stored draft the new value the moment the row
        // moves (`settings/drafts.ts`'s `patchDraft()`), so by the time this
        // handler sees `timezone` it is already the consented one.
        $wanted = [
            'full_name' => $request->validated('full_name'),
            'username' => $request->validated('username') ?: null,
            'language_preference' => $request->validated('language_preference') ?: null,
            'timezone' => $request->validated('timezone') ?: null,
        ];

        $user->forceFill($wanted)->save();

        // ⚠️ A ZONE IS NOT ONLY A DISPLAY PREFERENCE, and this form is one of
        // the two doors that can move one. `tasks.remind_at` is an INSTANT
        // computed in the recipient's zone, so every armed reminder this person
        // is on the hook for was worked out in the zone they have just left —
        // an hour or two out, silently, for ever. See
        // {@see \App\Services\TaskReminders::recomputeRemindersForReader()}.
        //
        // ⚠️ THE EFFECTIVE ZONE, NOT THE COLUMN. Clearing the field is a real
        // answer here — this form's `nullable` means "the default" — and the
        // default is `piju.timezone`, which is the zone their reminders must
        // then be computed in.
        if ((string) ($before->timezone ?? '') !== (string) ($wanted['timezone'] ?? '')) {
            $this->rearmReminders(
                (int) $user->getAuthIdentifier(),
                (string) ($wanted['timezone'] ?? '') ?: (string) config('piju.timezone', 'UTC')
            );
        }

        // ⚠️ NOT A COLUMN ON `users`, SO NOT IN `$wanted` ABOVE — see
        // {@see TimezonePreference}'s own docblock for why this is a
        // per-person row in `preferences` instead.
        //
        // ⚠️ AN ABSENT FIELD LEAVES IT ALONE, AND WRITING IT UNCONDITIONALLY
        // WAS A DEFECT WITH NO SYMPTOM ON THIS SCREEN. `ProfileRequest` does
        // declare a rule for this — `['nullable', 'boolean']` — and an earlier
        // copy of this comment said it declared none, which is how the shape
        // of the read came to be argued from a rule that was not there. What
        // the unconditional write actually did: any POST to `/account/profile`
        // that omitted `timezone_auto` turned the standing preference OFF,
        // silently, for somebody who had never touched it. Nothing on the
        // React form does that — `Profile.tsx` always posts the switch, `0` or
        // `1` — so the one screen that can reach this never showed it, and the
        // API's copy of this save did not write the preference at all.
        // `has()` is the rule both paths now follow, which is the same rule
        // the API has always used for `timezone` beside it: absent is not an
        // answer, and a save that says nothing about a preference must not
        // decide it.
        //
        // ⚠️ AND IT IS STILL `boolean()` RATHER THAN `validated()`, because a
        // checkbox does not post a bool. `validated('timezone_auto')` answers
        // the string `'0'`, `'1'` or `'on'` the browser actually sent — `'0'`
        // being true to PHP — and null for a body that named it and left it
        // empty. `boolean()` is the cast that reads all of those the way the
        // form means them, and the `nullable|boolean` rule is what refuses the
        // ones that are neither.
        if ($request->has('timezone_auto')) {
            app(TimezonePreference::class)->remember(
                (int) $user->getAuthIdentifier(),
                $request->boolean('timezone_auto')
            );
        }

        if ($request->has('quick_add_suggestions')) {
            app(SuggestionsPreference::class)->remember(
                (int) $user->getAuthIdentifier(),
                $request->boolean('quick_add_suggestions')
            );
        }

        // ⚠️ THE SAME `has()` RULE, FOR THE SAME REASON: an absent field
        // leaves the pair alone rather than deciding it. {@see RegionPreference::remember()}
        // takes both together, so a save naming only one reads the other off
        // what is already stored first.
        $regionChanged = false;

        if ($request->has('week_start') || $request->has('time_format')) {
            $region = app(RegionPreference::class);
            $current = $region->forUser((int) $user->getAuthIdentifier());

            $wantedWeekStart = $request->has('week_start')
                ? ((string) $request->validated('week_start') ?: RegionPreference::WEEK_MONDAY)
                : $current['week_start'];
            $wantedTimeFormat = $request->has('time_format')
                ? ((string) $request->validated('time_format') ?: RegionPreference::FORMAT_AUTO)
                : $current['time_format'];

            $regionChanged = $wantedWeekStart !== $current['week_start']
                || $wantedTimeFormat !== $current['time_format'];

            $region->remember(
                (int) $user->getAuthIdentifier(),
                $wantedWeekStart,
                $wantedTimeFormat
            );
        }

        // ⚠️ THE DIRECTORY MEMOISES AND MUST BE TOLD, which the API's profile
        // write has always done and this one never did. A settings-panel save
        // re-renders the tab inside this same request, and everything reading a
        // colleague's name through the directory — the assignee cell, the
        // picker, `TaskAccessService`'s joined lookup — would answer with the
        // values read before the write.
        $directory->flush();

        if ($moving) {
            // Mails the NEW address a link; `issue()` retires any earlier
            // `change` row first, so a second request replaces the first
            // rather than piling links up.
            $confirmations->send($user, EmailConfirmations::CHANGE, $wantedEmail);

            // The docblock's own ⚠️: kept unconditional and addressed to the
            // OLD mailbox, whatever its wording assumes today.
            $notices->addressChanged($before, $wantedEmail);

            $this->setFlashMessage(__('profile.email_change_started', ['email' => $wantedEmail]), 'success');
        } else {
            $this->setFlashMessage(__('profile.saved'), 'success');
        }

        // ⚠️ READ FRESH, AFTER THE SEND ABOVE, RATHER THAN COMPUTED FROM
        // `$moving`. A save that left the address alone must still report
        // whatever change is ALREADY in flight from an earlier request — the
        // tab does not refetch itself after one of these writes, so this is
        // the only place that truth reaches it.
        $pending = $confirmations->pending($user, EmailConfirmations::CHANGE);

        $extra = [
            'pendingEmail' => $pending === null ? null : [
                'email' => $pending->email,
                'notice' => __('profile.email_pending', ['email' => $pending->email]),
            ],
        ];

        // ⚠️ A LANGUAGE CHANGE IS A WHOLE-PAGE CONSEQUENCE, NOT A FIELD —
        // dev-docs/2026-09-05-react-settings-dialog.md §3.3's table. Every
        // sentence already on screen was chosen by the locale this request
        // came in under, including the ones in the document UNDER the dialog,
        // so the only honest answer is to send the browser round again.
        //
        // ⚠️ AND THE URL THIS NAMES IS THE TAB'S OWN PAGE, WHICH IS NOT
        // ALWAYS WHERE THE READER IS. The server cannot know: the dialog opens
        // over any page in the product and `Referer` is not a target this
        // codebase reads (see language() below for the same rule). So this is
        // the safe, server-known destination — right for the full page, where
        // the reader IS on `/account/profile` — and the container overwrites
        // it with the document's own URL before the host acts on it, which is
        // the one place that knows. See `resources/js/web/settings/tabs/
        // Profile.tsx`'s own ⚠️ on `reload`.
        // ⚠️ AND A WEEK-START OR TIME-FORMAT CHANGE IS THE SAME WHOLE-PAGE
        // CONSEQUENCE, for the same reason: grids, keys, chips and the
        // vanilla picker's `data-*` attributes on `<html>` are all drawn from
        // this reader's region preference at render time, on this same
        // request's locale — dev-docs/2026-09-25-week-start-and-time-format.md
        // §5.
        if ($before->language_preference !== $wanted['language_preference'] || $regionChanged) {
            $extra['reload'] = '/account/profile';
        }

        return $this->settingsSaved($request, '/account/profile', $extra);
    }

    /**
     * POST /account/profile/email/resend
     *
     * ⚠️ THE SAME `send()`, CALLED AGAIN. Resending is not a distinct act in
     * `EmailConfirmations` — a fresh link for the same pending address is
     * exactly what asking for the SAME change a second time would produce,
     * `issue()`'s own retire-then-insert included. This action exists only so
     * the tab can offer it without a person re-typing every other field on
     * the form to get there.
     *
     * ⚠️ NOTHING TO RESEND IS NOT A REFUSAL. A stale tab, a double click, or a
     * link already opened in another one of this person's own sessions can
     * all land here with no live row; the honest answer is silence, not an
     * error, so the button never has anything false to say.
     *
     * ⚠️ THROTTLED, HIT BEFORE ANYTHING ELSE RUNS — even the "nothing
     * pending" check above. Unthrottled, a signed-in session could loop this
     * route and mail an unbounded number of messages to whatever address a
     * change is pending for; {@see throttleEmailChange()}'s own docblock is
     * the shared budget this shares with {@see update()}'s address half.
     *
     * @param Request $request
     * @param EmailConfirmations $confirmations
     * @return RedirectResponse|JsonResponse
     * @throws ValidationException
     */
    public function resendEmailChange(Request $request, EmailConfirmations $confirmations): RedirectResponse|JsonResponse
    {
        $this->throttleEmailChange((int) Auth::id());

        $user = Auth::user();
        $pending = $confirmations->pending($user, EmailConfirmations::CHANGE);

        if ($pending === null) {
            return $this->settingsSaved($request, '/account/profile', ['pendingEmail' => null]);
        }

        $confirmations->send($user, EmailConfirmations::CHANGE, $pending->email);

        $this->setFlashMessage(__('profile.email_change_started', ['email' => $pending->email]), 'success');

        return $this->settingsSaved($request, '/account/profile', [
            'pendingEmail' => [
                'email' => $pending->email,
                'notice' => __('profile.email_pending', ['email' => $pending->email]),
            ],
        ]);
    }

    /**
     * POST /account/profile/email/cancel
     *
     * ⚠️ `EmailConfirmations` OWNS THE TABLE AND EXPOSES NO CANCEL OF ITS OWN
     * — its private `retire()` is the same operation, and it is deliberately
     * not made public here: that class is step 0 of this plan and is shared,
     * untouched, across every batch that builds on it. Retiring by hand,
     * scoped to this person and this purpose, is the same write
     * `EmailConfirmations::issue()` already does before minting a new row —
     * `consumed_at` marks a row spent rather than deleting it, which is what
     * keeps a since-cancelled link answering "used" instead of "unknown" if
     * anybody still has it open.
     *
     * ⚠️ NOTHING TO CANCEL IS SILENT, THE SAME ANSWER {@see resendEmailChange()}
     * GIVES A STALE TAB. `update()`'s row count is what tells the two cases
     * apart: flashing "the change was cancelled" for a click that found
     * nothing pending would be a sentence about something that never happened.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function cancelEmailChange(Request $request): RedirectResponse|JsonResponse
    {
        $user = Auth::user();

        // ⚠️ THROUGH THE SERVICE, NOT INTO THE TABLE. `EmailConfirmations` is
        // the one place a confirmation is minted, spent or dropped; a
        // controller writing `consumed_at` by hand is how that stops being
        // true, and how the next rule about pending rows gets written twice.
        $retired = app(EmailConfirmations::class)->cancel($user, EmailConfirmations::CHANGE);

        if ($retired) {
            $this->setFlashMessage(__('profile.email_change_cancelled'), 'success');
        }

        return $this->settingsSaved($request, '/account/profile', ['pendingEmail' => null]);
    }

    /**
     * POST /account/timezone
     *
     * The browser saying where it is — once, for a reader who has never
     * said; again, with consent, for one who has moved.
     *
     * ⚠️ THIS EXISTS FOR THE DOORS THAT POST NO FORM. Registration, sign-in,
     * the second factor and the passkey ceremony all carry the zone themselves;
     * SSO cannot — the identity provider redirects the browser to a GET on a
     * callback, and there is nowhere in that to put a field. So the application
     * asks on the first page it draws for somebody whose column is empty, which
     * also picks up everybody who signed in before any of this existed.
     *
     * ⚠️ IT NO LONGER *ONLY* FILLS A NULL. The standing invariant — a laptop
     * carried to a conference must not silently rewrite a zone somebody chose
     * — is still the default, {@see BrowserTimezone::remember()} still enforces
     * it exactly as before, and a bare `{timezone}` body still cannot undo a
     * choice. What changed is that a reader can now say so: `consent: true` on
     * this same body, pressed once on the bar the client draws when the
     * device's zone disagrees with what is stored, routes to
     * {@see BrowserTimezone::rememberConsented()} instead — which overwrites.
     * So does the standing `timezone_auto` preference
     * ({@see \App\Services\TimezonePreference}), whether or not `consent` is
     * sent, because a reader who ticked "update my time zone automatically" in
     * settings has already given the consent this request would otherwise ask
     * for one more time.
     *
     * ⚠️ `consent` IS ASSERTED BY THE CLIENT, AND THAT IS ACCEPTABLE HERE, NOT
     * IN GENERAL. There is no signed token behind it — the client cannot prove
     * it actually drew a bar and a press actually happened. What makes that
     * fine: the route is authenticated (`Auth::id()` names the subject, not
     * the payload) and CSRF-protected (an off-site page cannot forge the
     * POST), and the entire blast radius of a false `consent` is this one
     * reader's own display zone — a cosmetic preference on their own account,
     * never reachable for anybody else's. There is nothing here worth a
     * cryptographic proof of intent.
     *
     * ⚠️ AND IT SAYS WHAT IT DID, WHICH IT DID NOT USED TO. The old answer was
     * a bare `{"ok": true}`, argued for at the time on the grounds that
     * echoing the stored value "would invite a caller to trust the round
     * trip". That reasoning held only while this endpoint could do exactly one
     * thing — fill a null — because then a caller had nothing to decide: the
     * flag that made the browser post at all was set by the server, from the
     * column, and went false on the next render. It does not hold now.
     * {@see BrowserTimezone::clean()} discards a zone it will not store and
     * both writers swallow a failed UPDATE, so `ok: true` was also the answer
     * to a write that never happened — and the client's only stopping
     * condition is `chrome.timezone.stored` coming back equal to the device's
     * zone, which for a refused value never happens. A device reporting
     * `Etc/Unknown` (an ICU that cannot resolve the host zone) or `GMT` (an old
     * engine), with `timezone_auto` on, POSTed once per full document load, was
     * told `ok`, wrote nothing, and did it again — for the life of the account,
     * with nothing in any log.
     *
     * So the answer is now the row, read back after the write:
     *
     * - `success` — the envelope every other React write in this application
     *   speaks. `write.ts`'s `post()` reads exactly this key to decide its
     *   `kind`, and a body without it was read as a REFUSAL however well the
     *   write went; see the comment at the `json()` below for what that was
     *   one `result.kind === 'refused'` branch away from doing.
     * - `ok` — the same boolean under the name this route answered with
     *   before `success` existed, kept so that a caller from before that
     *   change reads the same field it always did. True for a handled
     *   request, and false only when the row could not be read back at all.
     * - `stored` — `users.timezone` as it stands after the write, `""` when
     *   the column is still null. Trusting this round trip is correct: it is a
     *   read of the column rather than an echo of the body.
     * - `accepted` — whether the posted value is what the row now holds. False
     *   covers every refusal at once: a zone `clean()` dropped, a write the
     *   standing rule declined (a filled column, no consent), a fixed offset
     *   consent degraded to a fill-a-null it could not perform
     *   ({@see BrowserTimezone::rememberConsented()}), and an UPDATE that
     *   threw. Asking again would be answered identically in every one of
     *   them, which is what makes the flag worth reading.
     *
     * ⚠️ AND THE CLIENT DOES STOP, WHICH FOR ONE ROUND IT ONLY CLAIMED TO.
     * `accepted: false` was read by `TimezoneBanner.tsx` and then dropped on
     * the floor — nothing recorded the refusal, so the standing preference
     * POSTed the same refused zone again on the very next full document load,
     * which is the loop this field was added to close. It now writes the
     * refused `<stored>→<device>` pair to `localStorage` and asks neither the
     * server nor the reader about that pair again until it ages out. Keep
     * that in mind before widening what `false` means here: the client treats
     * it as "this exact question has been answered", not as "try later".
     *
     * ⚠️ AND "I COULD NOT READ THE ROW" IS ITS OWN ANSWER, not a refusal.
     * Both writers swallow a failed UPDATE, so the read back is the only
     * evidence there is — and a read that ITSELF fails proves nothing in
     * either direction. It used to be flattened into `null`, reported as
     * `stored: ""` and `accepted: false`, which told the client a write that
     * may well have landed had been refused, and had it record a day-long
     * suppression for a zone that is in fact stored. That case now answers
     * `ok: false` (and `success: false`) with `stored` and `accepted` saying
     * nothing, which is the shape the client already treats as "the server
     * never spoke" — it asks again next time rather than remembering a
     * refusal that never happened.
     *
     * ⚠️ STILL A 200 AND STILL NO EXCEPTION. The whole point of this door is
     * that a browser quirk costs a display preference and never a page — see
     * {@see BrowserTimezone}'s own docblock — so a refusal is reported in the
     * body rather than thrown. `accepted: false` is information, not an error.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function timezone(Request $request): JsonResponse
    {
        $userId = (int) Auth::id();
        $auto = app(TimezonePreference::class)->isAuto($userId);

        // ⚠️ CLEANED ONCE, HERE, AND THE ANSWER IS WHAT TRAVELS. It used to be
        // cleaned up to three times in this one request — inside the writer,
        // inside the fill-a-null the consenting writer degrades a fixed offset
        // to, and a third time below to work out `accepted` — each run a
        // regex, a length check and a `new DateTimeZone`. The `*Cleaned()`
        // doors take the normalised value; `remember()` and
        // `rememberConsented()` still take a raw browser string, which is what
        // the four sign-in doors and `learn-timezone.js` hand them.
        //
        // It is also what names the asked-for zone in the same form the column
        // holds: a body of `"  Europe/Rome  "` that landed must read as
        // accepted, and one this class refuses cleans to null, which no stored
        // string can equal.
        $wanted = BrowserTimezone::clean($request->input('timezone'));

        $moved = ($auto || $request->boolean('consent'))
            ? BrowserTimezone::overwriteCleaned($userId, $wanted)
            : BrowserTimezone::fillCleaned($userId, $wanted);

        // ⚠️ ONLY WHEN THE COLUMN ACTUALLY MOVED, and the writers answer that
        // from their own UPDATE's row count rather than from a read beside it.
        // This endpoint is posted once per full document load while
        // `timezone_auto` is on, so the ordinary case has to cost nothing — and
        // it does: a row already holding this zone matches no condition, no
        // reminder is read, and the request is what it was before.
        //
        // ⚠️ AND THE ZONE IS STATED RATHER THAN RE-READ. `$wanted` is what both
        // writers write, so a row that moved now holds it; asking
        // {@see \App\Support\Clock} instead would answer with whatever the
        // chrome memoised at the top of this request, which is the zone being
        // left. See {@see \App\Services\TaskReminders::recomputeRemindersForReader()}.
        if ($moved && $wanted !== null) {
            $this->rearmReminders($userId, $wanted);
        }

        // ⚠️ READ AFTER THE WRITE, NOT INSTEAD OF IT — and asked in the form
        // that keeps a failed read apart from an empty column, because the two
        // are opposite things to say to a caller that has just written.
        $stored = BrowserTimezone::storedOrUnreadable($userId);

        if ($stored === false) {
            // ⚠️ `ok: false` IS "I CANNOT SAY", AND IT IS THE ONE ANSWER THAT
            // IS NOT A LIE HERE. The UPDATE may well have landed; the read
            // back did not, so nothing about the row is known. Reporting that
            // as `accepted: false` — which is what a null-flattening read gave
            // before — tells the client a stored zone was REFUSED, and
            // `TimezoneBanner.tsx` writes that pair to `localStorage` and
            // stops asking about it for twenty-four hours. Its own
            // `refusedOutright()` is `ok === true && accepted === false`
            // precisely so that this case can exist: with `ok` false it
            // records nothing, asks again on the next load, and by then the
            // read either works or the whole page is failing anyway.
            //
            // `stored` and `accepted` are still sent, and still typed as they
            // always were, so no caller reading them blindly gets `undefined`
            // — but with `ok` false they state nothing and must not be read.
            return response()->json([
                'success' => false,
                'ok' => false,
                'stored' => '',
                'accepted' => false,
            ]);
        }

        return response()->json([
            // ⚠️ `success` IS THE SHARED CLIENT ENVELOPE, AND ITS ABSENCE WAS
            // A TRAP WITH A FUSE IN IT. `resources/js/web/write.ts`'s `post()`
            // answers `kind: 'ok'` only for `payload.success === true`; a body
            // without the key took the other branch, so EVERY successful
            // consent came back as `kind: 'refused'` with an `error` computed
            // by `refusalMessage()` from a perfectly successful payload. It
            // was inert only because `TimezoneBanner.tsx` deliberately ignores
            // `kind` and reads `body.accepted` — the first toast, log line or
            // retry hung on `result.kind === 'refused'` would have fired on
            // every success. `ok` stays beside it for the callers that read
            // that instead.
            'success' => true,
            'ok' => true,
            'stored' => $stored ?? '',
            'accepted' => $wanted !== null && $wanted === $stored,
        ]);
    }

    /**
     * POST /account/language
     *
     * The account menu's language list, which is the same column the profile
     * form writes and deliberately not a second one.
     *
     * ⚠️ IT GOES BACK WHERE IT CAME FROM, not to the profile page. This is
     * reachable from the app bar on every screen in the application, and a
     * language change that also moved you to Settings would be a navigation
     * nobody asked for.
     *
     * ⚠️ AND `back()` HERE IS SAFE, unlike the two redirects in
     * `bootstrap/app.php` that had to spell out a fallback: Referer is not read
     * for a target, `redirect()->back()` falls through to `/`, and `/` is this
     * application's Home rather than an error page with nothing on it. The
     * open-redirect rule the sign-in host lives under does not apply — this
     * route is not on that host and takes no destination from the request.
     *
     * @param Request $request
     * @return RedirectResponse
     */
    public function language(Request $request): RedirectResponse
    {
        // ⚠️ THE PICKER'S SET IS THE VALIDATOR'S SET, the rule every language
        // control in this application follows. `Locales` answers both, so a
        // language offered in the menu and a language this accepts cannot
        // drift — and a POST naming one that is not shipped is refused rather
        // than stored, because the value is concatenated onto `lang/` by
        // SetUserLocale and onto a Vite entry name by the layout.
        $wanted = (string) $request->input('locale', '');

        if (!Locales::isShipped($wanted)) {
            return redirect()->back();
        }

        // ⚠️ THE SHARED DEMO WRITES THE VISITOR'S SESSION, NEVER THE ROW: one
        // account serves everyone, so a stored preference would switch the
        // language under every other visitor (plan §D6).
        if (Demo::is(Auth::user())) {
            session([Locales::SESSION => $wanted]);

            return redirect()->back();
        }

        Auth::user()->forceFill(['language_preference' => $wanted])->save();

        return redirect()->back();
    }

    /**
     * POST /account/profile/password
     *
     * @param PasswordRequest $request
     * @return RedirectResponse|JsonResponse
     */
    public function password(PasswordRequest $request, SecurityMail $notices): RedirectResponse|JsonResponse
    {
        $user = Auth::user();

        // ⚠️ THE ROW AS IT WAS, TAKEN BEFORE THE WRITE — the rule update()
        // states. Nothing on THIS form moves the name, the language or the
        // clock, but the notice reads them off the snapshot regardless, so the
        // two notices cannot drift apart in what they trust.
        $before = clone $user;
        // An account that arrived over Google has no password until this
        // write, and the notice says "added" rather than "changed" for it.
        $set = (string) ($user->password_hash ?? '') === '';

        // ⚠️ `password_hash`, NOT `password`. Both columns exist — the second is
        // the framework's, left nullable because somebody arriving over SSO has
        // no password — and writing the wrong one produces an account that
        // reports a changed password and can still only be signed into with the
        // old one.
        $user->forceFill(['password_hash' => Hash::make($request->validated('password'))])->save();

        // ⚠️ EVERY OTHER SESSION GOES. Changing a password is what somebody does
        // when they think another person has one, and a change that left those
        // sessions signed in would be the one thing they were trying to undo.
        // Their own session is re-issued so they are not signed out by it.
        $this->forgetOtherSessions($user->id, $request->session()->getId());
        $request->session()->regenerate();

        // ⚠️ AND EVERY TRUSTED DEVICE STOPS BEING ONE, for the same reason and
        // it is the stronger half. A signed-in session is undone by the line
        // above; a trusted device outlives it, and what it grants is a SKIP of
        // the second factor — so somebody who had the old password and a
        // trusted browser would answer the new password and no challenge at
        // all. The devices stay on the list; only the permission goes.
        app(KnownDevices::class)->untrustAll((int) $user->id);

        // ⚠️ AND EVERY PAIRED PHONE, DESKTOP AND AGENT TOKEN GOES — the API
        // sibling's `revokeOthers()`, with nothing to keep: a browser session
        // holds no token, so `revokeAll()` (which also drops the push rows).
        // ⚠️ ON A CHANGE ONLY. A FIRST password (a Google-only account) undoes
        // no credential anybody could have stolen; signing out the phone and
        // the agents the person paired with that account would be the price
        // of adding a way in.
        if (!$set) {
            app(\App\Services\Api\DeviceTokens::class)->revokeAll($user);
        }

        // ⚠️ AND EVERY LIVE ADDRESS CHANGE GOES WITH IT — the account-takeover
        // this closes. An attacker on a stolen session who asks to move the
        // address gets a 48-hour link mailed to their own mailbox;
        // `SecurityMail::addressChanged()`'s English now reads "changing the
        // password is what stops them asking again" — that sentence is a lie
        // until this call exists, because a password change used to leave
        // that pending `change` row alive and the attacker's link kept
        // working right through it. `cancel()` is a no-op, and costs nothing,
        // for the ordinary case where nothing is pending.
        app(EmailConfirmations::class)->cancel($user, EmailConfirmations::CHANGE);

        // ⚠️ AFTER EVERYTHING ELSE, AND ITS ANSWER IS NOT READ. Queueing never
        // throws ({@see SecurityMail}), and the hash is already written by the
        // time this runs — a save that answered 500 over a queue would send
        // somebody back to type a current password that is no longer current.
        $notices->passwordChanged($before, $set);

        $this->setFlashMessage(__('profile.password_changed'), 'success');

        // ⚠️ BACK TO SECURITY, where the form is now — see the trait's note.
        //
        // ⚠️ AND THE SECURITY TAB IS TOLD THERE IS A PASSWORD NOW, because
        // three things on that screen read that one boolean and none of them
        // reloads after a save: the heading says "Set a password" or "Change
        // password", the current-password field appears, and the "your
        // passkeys are the only way in" note goes away. `settingsSaved()`
        // serialises this on the `fetch` branch alone; the page branch is a
        // redirect that ignores it. dev-docs/2026-09-05-react-settings-
        // dialog.md §3.3.
        return $this->settingsSaved(
            $request,
            '/account/security#profile-password',
            ['hasPassword' => true]
        );
    }

    /**
     * POST /account/profile/identities/{identity}/unlink
     *
     * ⚠️ THE FORM IS ON THE SECURITY TAB, AND THIS ANSWERS IT IN THE SECURITY
     * TAB'S SHAPE. The block moved with "how you get in" and the route did not
     * — paths are promises — but until this crossing every exit here was a
     * plain `redirect()`, which a `fetch` follows silently and then tries to
     * read as JSON: a save that had landed came back as "the request was
     * fine" with no message, and a refusal came back the same way.
     * {@see AnswersSettingsPanel::settingsSaved()} answers the page with the
     * redirect it always sent and a `fetch` with `{ok, message, status}`.
     *
     * ⚠️ AND BOTH REFUSALS SET THE FLASH AS WELL AS THE ERROR BAG.
     * `settingsSaved()` reads its verdict off the flash TYPE and never sees the
     * bag, so an error bag alone would answer `ok: true` to the one caller that
     * cannot see the page the bag was drawn on — the same trap
     * `SecurityController::refused()` documents at length. The bag is echoed
     * into the answer as `errors` so the field shows the sentence too.
     *
     * @param Request $request
     * @param int $identity
     * @return RedirectResponse|JsonResponse
     */
    public function unlink(Request $request, int $identity): RedirectResponse|JsonResponse
    {
        $user = Auth::user();

        $row = Identity::where('id', $identity)->where('user_id', $user->id)->first();

        // ⚠️ SCOPED TO THIS PERSON, so an id belonging to somebody else is a
        // "not found" rather than a refusal that confirms it exists.
        if (!$row) {
            $this->setFlashMessage(__('profile.identity_unknown'), 'error');

            return $this->settingsSaved(
                $request,
                redirect('/account/security#profile-identities')
                    ->withErrors(['identity' => __('profile.identity_unknown')]),
                ['errors' => ['identity' => [__('profile.identity_unknown')]]]
            );
        }

        // ⚠️ NEVER THE LAST WAY IN. Somebody who arrived with Google or Apple
        // has no password; unlinking their only identity would lock them out of
        // an account they can still see on the screen in front of them.
        //
        // ⚠️ AND ONLY A PROVIDER THAT STILL SIGNS PEOPLE IN COUNTS AS ANOTHER
        // ONE. Rows left by the removed Sentient OS handoff open nothing.
        $others = Identity::where('user_id', $user->id)->where('id', '!=', $row->id)
            ->whereIn('provider', array_keys(SocialProviders::all()))->count();
        if ($others === 0 && (string) ($user->password_hash ?? '') === '') {
            $this->setFlashMessage(__('profile.identity_last_way_in'), 'error');

            return $this->settingsSaved(
                $request,
                redirect('/account/security#profile-identities')
                    ->withErrors(['identity' => __('profile.identity_last_way_in')]),
                ['errors' => ['identity' => [__('profile.identity_last_way_in')]]]
            );
        }

        $row->delete();

        // ⚠️ UNLINKING APPLE ENDS THE GRANT TOO. The refresh token was kept only
        // so a deletion could revoke it; with the identity gone it would sit
        // here, live at Apple, until then. Best effort — `revoke()` never throws.
        if ($row->provider === 'apple') {
            $grants = AppleGrant::where('user_id', $user->id)->get();
            app(AppleProvider::class)->revoke($grants);
            AppleGrant::where('user_id', $user->id)->delete();
        }

        $this->setFlashMessage(__('profile.identity_unlinked'), 'success');

        return $this->settingsSaved($request, '/account/security#profile-identities');
    }


    /**
     * ⚠️ THREE METHODS LEFT THIS FILE ON 2026-09-02, and one of them is worth
     * naming here because its history is a warning. `workspace()` — choosing
     * the default workspace — was the first thing anywhere to write
     * `active_tenant_id`: before it, `SetTenantContext` read it, found nothing,
     * and fell back to `$memberships[0]`, the lowest tenant id, so somebody
     * imported from three Sentient OS instances had two workspaces that were
     * permanently READ-ONLY. It is `WorkspaceController::switchTo()` now,
     * with the table that draws it and the same check against `tenant_users`.
     * `workspaces()` and `workspaceName()` went with it.
     */

    /**
     * GET /account/profile/avatar/{user}
     *
     * ⚠️ SIGNED IN, AND THAT IS THE WHOLE GATE. A face appears beside every
     * task an assignee holds and in every picker that offers them, so scoping
     * this to a shared workspace would mean the same photograph loading on
     * one screen and 404ing on the next. What decides who somebody can LOOK UP
     * is the directory; this only serves what that has already offered.
     *
     * ⚠️ AND IT IS SERVED FROM OUTSIDE THE DOCUMENT ROOT. A directory under
     * `public/` is one the web server executes the rules of, and a staff
     * photograph is not something to publish to the open internet because it
     * was convenient.
     *
     * @param AvatarService $avatars
     * @param int $user
     * @return BinaryFileResponse
     */
    public function avatar(AvatarService $avatars, int $user): BinaryFileResponse
    {
        $file = $avatars->fileFor($user);

        if ($file === null || !is_file($file)) {
            abort(404);
        }

        // ⚠️ `setPrivate()`, AND THE HEADER ARRAY DID NOT DO IT. This read
        // `response()->file($file, ['Cache-Control' => 'private, max-age=604800'])`
        // and went out `max-age=604800, public` for the whole life of the
        // route: `response()->file()` builds a BinaryFileResponse with
        // `$public = true`, and that constructor calls `setPublic()` AFTER the
        // headers you passed it. So the comment said private, the wire said
        // public, and every shared proxy between here and a reader was invited
        // to keep a colleague's face and hand it to the next person through it.
        // Measured on the same route, not reasoned about — see
        // ProfileAvatarTest and the identical note on SpaceController::showIcon().
        //
        // The `v=` in the URL moves when the photo does, which is what makes
        // the week-long browser cache safe.
        return response()->file($file)
            ->setPrivate()
            ->setMaxAge(604800);
    }

    /**
     * POST /account/profile/avatar
     *
     * ⚠️ IT SPEAKS THE PANEL'S JSON NOW, WHICH IT NEVER DID. This and
     * {@see removeAvatar()} were plain `redirect()`s, so a save made from
     * inside the settings dialog handed `fetch` a whole HTML page as the
     * result of an upload — the hazard {@see AnswersSettingsPanel} states in
     * its own docblock and the reason every other write on this bar goes
     * through `settingsSaved()`. Nothing noticed because the vanilla modal's
     * `profile-avatar.js` (since replaced by the React settings dialog)
     * submitted a real form rather than fetching; the React picker does not.
     *
     * ⚠️ AND THE ANSWER CARRIES `shell.avatar`, BECAUSE THE FACE IS DRAWN
     * OUTSIDE THIS TAB. The account menu wears it on every page of the
     * product, so a tab that redrew only itself would leave the old picture
     * over the reader's head until the next full load — plan §3.3's table.
     * `null` means "back to the letters"; the host is what knows how to say
     * that in its own chrome.
     *
     * ⚠️ THE REFUSAL IS 422 WITH `errors.avatar`, NOT A REDIRECT CARRYING AN
     * ERROR BAG, for the panel. The bag is what the full page reads and it is
     * kept for exactly that; `useSettingsForm` reads `errors`, and the only
     * thing that can say WHY a picture was refused is the service's own
     * translated message.
     *
     * @param Request $request
     * @param AvatarService $avatars
     * @return RedirectResponse|JsonResponse
     */
    public function storeAvatar(Request $request, AvatarService $avatars): RedirectResponse|JsonResponse
    {
        $request->validate([
            // ⚠️ THE SIZE IS CHECKED HERE AND AGAIN IN THE SERVICE, and the
            // duplication is deliberate: this one produces a message on the
            // form, and that one is the rule — it re-encodes the file and will
            // refuse anything GD cannot decode, whatever the extension says.
            'avatar' => ['required', 'file', 'max:' . (int) (AvatarService::MAX_BYTES / 1024)],
        ]);

        try {
            $path = $avatars->store($request->file('avatar'), (int) Auth::id());
            $this->setFlashMessage(__('profile.avatar_saved'), 'success');
        } catch (\RuntimeException $e) {
            // The service throws with a translated message, which is the only
            // thing that can say WHY a picture was refused.
            if ($this->wantsSettingsPanel($request)) {
                return response()->json([
                    'success' => false,
                    'error' => $e->getMessage(),
                    'message' => $e->getMessage(),
                    'errors' => ['avatar' => [$e->getMessage()]],
                ], 422);
            }

            return redirect('/account/profile')->withErrors(['avatar' => $e->getMessage()]);
        }

        return $this->settingsSaved($request, '/account/profile', [
            'shell' => ['avatar' => AvatarService::urlFor((int) Auth::id(), $path)],
        ]);
    }

    /**
     * POST /account/profile/avatar/remove
     *
     * ⚠️ THE SAME TWO CHANGES {@see storeAvatar()} STATES: it answers the
     * panel in JSON rather than redirecting into it, and the answer says the
     * face is gone so the chrome can go back to the letters.
     *
     * @param Request $request
     * @param AvatarService $avatars
     * @return RedirectResponse|JsonResponse
     */
    public function removeAvatar(Request $request, AvatarService $avatars): RedirectResponse|JsonResponse
    {
        $avatars->remove((int) Auth::id());
        $this->setFlashMessage(__('profile.avatar_removed'), 'success');

        return $this->settingsSaved($request, '/account/profile', [
            'shell' => ['avatar' => null],
        ]);
    }

    /**
     * POST /account/workspaces/default
     *
     * ⚠️ THIS IS THE DEFAULT WORKSPACE, NOT A MODE. AGENTS.md is explicit:
     * a person has ONE list of tasks across every workspace and narrows it
     * with filters. What this sets is where a create with no board lands and
     * which workspace the workspace-wide settings tabs answer for —
     * nothing narrows, and nothing becomes unreadable.
     *
     * ⚠️ IT CAME BACK FROM `WorkspaceController::switchTo()`, AND THE GATE
     * IS WHY. That tab carries `tenant.admin`, which answers about the ACTIVE
     * workspace; accepting a `member` invitation makes the invited
     * workspace active ({@see InvitationController::accept()}), so from that
     * moment the person was a member of their active workspace — refused by
     * the tab, and refused by the one control on it that would have moved them
     * out. Everybody has at least their own personal workspace to move back
     * to, and no screen but this one writes the choice.
     *
     * ⚠️ THE GATE HERE IS `auth`, AND THE CHECK IS THE MEMBERSHIP. There is no
     * workspace to be an admin OF: the subject is which of this person's own
     * memberships to prefer. What must not be trusted is the body, and it is
     * not — `membershipsFor()` reads `tenant_users`.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function chooseWorkspace(Request $request): RedirectResponse|JsonResponse
    {
        $userId = (int) Auth::id();
        $wanted = (int) $request->input('tenant_id');

        // ⚠️ A TOKEN, NEVER A URL FROM THE BODY. The only control that calls
        // this is in Collaboration's header bar now, and answering to the
        // Account tab drops the reader on a page they were not on — so the form
        // says WHERE it was pressed and this maps that to a fixed path. Taking
        // a path out of the request instead is an open redirect, and the rule
        // `RouteByHost` states for the sign-in host holds anywhere a redirect
        // is built: from config and the application's own routes, not from what
        // was asked for.
        $back = $request->input('from') === 'workspace'
            ? '/workspace?workspace=' . $wanted
            : '/account/profile';

        // ⚠️ CHECKED AGAINST `tenant_users`, NEVER AGAINST THE BODY. The rule
        // AGENTS.md states for `app.tenant_ids` and the reason
        // `membershipsFor()` exists: the active workspace may come from the
        // request, the membership list may not.
        if (!in_array($wanted, TenantContext::membershipsFor($userId), true)) {
            $this->setFlashMessage(__('profile.workspace_unknown'), 'error');

            return $this->settingsSaved($request, '/account/profile');
        }

        // Kept, not only for this session: it is the default chosen in
        // Settings, and it has to be the same one after the next sign-in.
        DefaultWorkspace::set($userId, $wanted);
        $request->session()->put('active_tenant_id', $wanted);

        $this->setFlashMessage(
            __('profile.workspace_switched', ['name' => Workspaces::names()[$wanted] ?? $wanted]),
            'success'
        );

        if (!$this->wantsSettingsPanel($request)) {
            return $this->settingsSaved($request, $back);
        }

        // ⚠️ THE DIALOG NAVIGATES RATHER THAN REDRAWING ONE TAB, and this is the
        // one write on this bar that needs to. The default workspace is not a
        // fact about this tab: Teams, Reminders and AI all answer for it, the
        // dialog keeps each tab's markup once it has fetched it, and the page
        // underneath is drawn for it too — so redrawing this tab alone leaves
        // every one of those showing the workspace that is no longer the
        // default, with nothing to say so.
        //
        // ⚠️ AND THE FLASH IS LEFT WHERE IT IS. `settingsSaved()` would READ it,
        // which clears it — right for a tab that redraws in place and wrong
        // here, because the page this sends the browser to is what draws it.
        return response()->json(['ok' => true, 'reload' => $back]);
    }

    // ⚠️ `plans()` AND `workspaces()` WENT WITH THE SECTION THEY FED.
    // The plan catalogue is `ManagesWorkspace::planCatalogue()`, read by the
    // page that starts a workspace; the membership list is the picker in
    // Collaboration's header. Both were second copies here, and a second copy
    // of a catalogue is a workspace created on a plan no branch matches.



    /**
     * Drop every session belonging to this person except the one asking.
     *
     * ⚠️ ONLY WHEN SESSIONS ARE IN THE DATABASE. On the file or cookie driver
     * there is nothing here to delete, and pretending otherwise would report a
     * guarantee this cannot make.
     *
     * @param int $userId
     * @param string $keep
     * @return void
     */
    private function forgetOtherSessions(int $userId, string $keep): void
    {
        if (config('session.driver') !== 'database') {
            return;
        }

        DB::table(config('session.table', 'sessions'))
            ->where('user_id', $userId)
            ->where('id', '!=', $keep)
            ->delete();
    }

    /**
     * The one budget shared by every door that can mint an email-change mail:
     * this save's own address field ({@see update()}), {@see resendEmailChange()},
     * and — since the API's own wall closed the same gap on that side —
     * `App\Http\Controllers\Api\ProfileController::resendEmailChange()`.
     *
     * ⚠️ ON THE USER ID, HIT BEFORE ANYTHING ELSE RUNS — the identical shape
     * `EmailConfirmationController::throttle()` already gives the signup
     * resend, for the identical reason its own docblock states: hit the
     * limiter first, or the budget is only ever spent by requests that were
     * going to succeed anyway. Without this, a signed-in session could loop
     * either endpoint and mail an unbounded number of messages to any address
     * it names — the account does not even have to be the caller's own
     * mailbox, only a session somebody is sitting on.
     *
     * ⚠️ ONE KEY FOR EVERY CALLER, DELIBERATELY, WHICH IS WHY IT IS
     * {@see self::EMAIL_CHANGE_THROTTLE_KEY} RATHER THAN A LOCAL LITERAL.
     * They are three doors onto the same mail, and a budget that could be
     * multiplied by switching doors — web save, web resend, phone resend —
     * would not be a budget.
     *
     * @param int $userId
     * @return void
     * @throws ValidationException
     */
    private function throttleEmailChange(int $userId): void
    {
        $key = self::EMAIL_CHANGE_THROTTLE_KEY . $userId;

        if (RateLimiter::tooManyAttempts($key, 3)) {
            throw ValidationException::withMessages([
                'email' => __('auth.throttle', ['seconds' => RateLimiter::availableIn($key)]),
            ]);
        }

        RateLimiter::hit($key, 3600);
    }

    /**
     * Recompute this reader's armed reminders in the zone they have just moved
     * to.
     *
     * ⚠️ A DISPLAY PREFERENCE MUST NEVER TURN A SAVE INTO AN ERROR PAGE, which
     * is {@see \App\Support\BrowserTimezone}'s rule for the write and is this
     * method's rule for what follows it. The sweep is a correction, not the
     * thing the reader asked for; a failure in it is logged by whatever threw
     * and swallowed here rather than shown to somebody who pressed "save" on
     * their name.
     *
     * ⚠️ ON THE REQUEST, DELIBERATELY, AND THE ALTERNATIVE WAS WORSE. `tasks`
     * is behind row-level security, so the rows are visible only where
     * `app.tenant_ids` has been applied — which a queue worker has not, and
     * cannot be given without inventing a second answer to who this job is
     * running as. A queued sweep would run clean and change nothing, which is
     * the failure this product's own rules warn about. The work is bounded
     * instead: armed, undelivered reminders only, which is a handful for a
     * reader and a few hundred at the very worst, on an action a person takes
     * once.
     *
     * @param int $userId
     * @param string $zone The identifier the row now answers with.
     * @return void
     */
    private function rearmReminders(int $userId, string $zone): void
    {
        try {
            app(\App\Services\TaskReminders::class)->recomputeRemindersForReader($userId, new DateTimeZone($zone));
        } catch (Throwable) {
            // See the docblock: never at the reader's expense.
        }
    }
}
