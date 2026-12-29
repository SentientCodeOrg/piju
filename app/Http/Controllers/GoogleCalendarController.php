<?php

/**
 * Google Calendar Controller
 *
 * Where a reader attaches their own Google account, chooses which of its
 * calendars this product draws, and detaches it again. The events themselves are
 * fetched by {@see \App\Console\Commands\Tasks\SyncGoogleCalendars} and drawn on
 * My Tasks.
 *
 * ⚠️ PERSONAL, LIKE THE CALENDAR FEEDS BESIDE IT. Every row here belongs to the
 * signed-in admin; a view-only admin has meetings like everybody else. There is
 * deliberately no admin id in any path or payload, and every service call is
 * scoped by {@see ResolvesTaskAccess::adminId()}.
 *
 * ⚠️ THE CALLBACK IS A GET AND IT HAS TO BE — Google decides that. CSRF is
 * globally disabled in this application, so the `state` nonce is the whole
 * defence: without it, a link could attach the SENDER'S Google account to a
 * signed-in admin's calendar, and the victim would plan their week around
 * somebody else's meetings. {@see GoogleCalendarOAuth::consumeState()}.
 *
 * ⚠️ EVERY OTHER ACT HERE IS A POST, for the same reason. `connect` is a GET
 * that only redirects and stores nothing but the nonce.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\GoogleAccount;
use App\Services\Google\GoogleAccountLimitReached;
use App\Services\Google\GoogleCalendarConnection;
use App\Services\Google\GoogleEventDetail;
use App\Services\Google\GoogleEventHides;
use App\Services\Google\GoogleCalendarOAuth;
use App\Services\Google\GoogleCalendarSettings;
use App\Services\Google\GoogleCalendarSync;
use App\Services\Google\GoogleGrantRevoked;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Throwable;

class GoogleCalendarController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * @param GoogleCalendarConnection $connection
     */
    public function __construct(private readonly GoogleCalendarConnection $connection)
    {
    }

    /**
     * GET /account/google-calendar/connect
     *
     * Sends the reader to Google's consent screen.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function connect(Request $request): RedirectResponse|JsonResponse
    {
        if (!GoogleCalendarSettings::isConfigured()) {
            $this->setFlashMessage(__('app.google_not_configured', ['app' => config('app.name')]), 'error');

            return $this->back($request);
        }

        // ⚠️ CHECKED BEFORE THE NONCE IS MINTED, NOT LEFT FOR callback() TO
        // DISCOVER. A reader already at GoogleAccount::MAX_PER_USER who
        // reaches this route from a stale tab would otherwise complete a REAL
        // consent with Google before being refused — Google mints a refresh
        // token this product then throws straight away, and the grant stays
        // live in the reader's own Google account with nothing here able to
        // revoke it, or even show that it exists.
        //
        // ⚠️ AND THE CAP DELIBERATELY DISAGREES WITH attach() HERE. attach()
        // lets a reader at the cap reconnect an account they already hold —
        // see its docblock — because a stale token on one of five accounts
        // must not force them to disconnect a working one, losing its
        // calendar choices, just to make room to repair it. This route
        // cannot yet tell a reconnect from a new connect — Google has not
        // said which email is coming back — so refusing on the count alone
        // would block every repair too. What it CAN tell is whether a repair
        // is even possible: refused only when the reader is at the cap AND
        // every account they already hold still has a live token, which is
        // the one case where nothing behind this button could be a reconnect.
        if ($this->connection->isFull($this->adminId())) {
            $this->setFlashMessage(
                __('app.google_accounts_full', ['count' => GoogleAccount::MAX_PER_USER]),
                'error'
            );

            return $this->back($request);
        }

        try {
            $authUrl = GoogleCalendarOAuth::authUrl($this->redirectUri());

            // ⚠️ A CONSENT SCREEN CANNOT BE FETCHED, WHICH IS WHY THIS ROUTE
            // IS THE ONE CONTROL ON THE TAB THAT IS NOT A PANEL WRITE. Its
            // whole purpose is a CROSS-ORIGIN redirect, and `fetch` follows a
            // 302 silently — the browser would quietly retrieve
            // accounts.google.com (or fail CORS) and the reader, who pressed
            // Connect, would see nothing happen at all. So the React tab draws
            // it as a real link (`resources/js/web/settings/tabs/CalendarFeeds.tsx`),
            // the whole window navigates, and this answer is always a redirect.
            //
            // ⚠️ `callback` HAS THE SAME PROPERTY FROM THE OTHER SIDE — Google
            // redirects the whole browser to it — which is why neither of these
            // two can ever become a panel fetch. See
            // dev-docs/modules/tasks/calendar-subscriptions.md.
            return redirect()->away($authUrl);
        } catch (Throwable $e) {
            error_log('tasks google: auth url failed: ' . $e->getMessage());
            $this->setFlashMessage(__('app.google_connect_failed'), 'error');

            return $this->back($request);
        }
    }

    /**
     * GET /account/google-calendar/callback
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function callback(Request $request): RedirectResponse|JsonResponse
    {
        // ⚠️ THE NONCE IS CHECKED BEFORE THE CODE IS LOOKED AT, and it is burned
        // whatever the answer. A callback whose state does not match this
        // session did not start here, and the only safe thing to do with it is
        // nothing at all — including not telling the sender which part failed.
        if (!GoogleCalendarOAuth::consumeState($request->query('state'))) {
            $this->setFlashMessage(__('app.google_state_mismatch'), 'error');

            return $this->back($request);
        }

        $code = $request->query('code');

        if (!is_string($code) || $code === '') {
            // The reader pressed Cancel on Google's consent screen, or Google
            // refused. Either way there is nothing to attach and nothing to say
            // beyond the fact that it did not happen.
            $this->setFlashMessage(__('app.google_connect_failed'), 'error');

            return $this->back($request);
        }

        try {
            $account = $this->connection->attach($this->adminId(), $code, $this->redirectUri());

            // ⚠️ NAMED WHEN THERE IS A NAME TO GIVE. Five cards on screen and
            // one flash reading "Google Calendar connected." leaves the
            // reader guessing which one just changed; the `_named` variant
            // says so, and the plain one is kept for the `''` accounts these
            // strings still have to cover.
            $this->setFlashMessage(
                $account->account_email !== ''
                    ? __('app.google_connected_named', ['email' => $account->account_email])
                    : __('app.google_connected'),
                'success'
            );
        } catch (GoogleAccountLimitReached $e) {
            // ⚠️ CAUGHT BEFORE Throwable, DELIBERATELY. The generic branch
            // below logs and shows a vague failure; this one is neither vague
            // nor a bug — the reader hit a real ceiling, and the message says
            // exactly that instead of "something went wrong".
            $this->setFlashMessage(
                __('app.google_accounts_full', ['count' => GoogleAccount::MAX_PER_USER]),
                'error'
            );
        } catch (Throwable $e) {
            // ⚠️ THE REASON IS LOGGED, NOT SHOWN. Google's refusals quote the
            // client id and the redirect URI back at you, and this page is
            // reachable by every admin in the instance.
            error_log('tasks google: attach failed: ' . $e->getMessage());
            $this->setFlashMessage(__('app.google_connect_failed'), 'error');
        }

        return $this->back($request);
    }

    /**
     * POST /account/google-calendar/disconnect
     *
     * ⚠️ `account` TRAVELS IN THE POST BODY, NOT THE PATH — routes did not
     * change for this. It is re-scoped to the signed-in admin inside
     * {@see GoogleCalendarConnection::forAdminAccount()}; an id naming
     * somebody else's account, or no account at all, is the same silent
     * no-op as having connected nothing.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function disconnect(Request $request): RedirectResponse|JsonResponse
    {
        $accountId = self::accountId($request);

        // ⚠️ THE EMAIL IS READ BEFORE THE ROW IS DELETED. detach() deletes the
        // account, its calendars and its cached events in one transaction;
        // asking for the email afterwards would be asking a row that is
        // already gone.
        $account = $this->connection->forAdminAccount($this->adminId(), $accountId);
        $email = $account instanceof GoogleAccount ? $account->account_email : '';

        if ($this->connection->detach($this->adminId(), $accountId)) {
            $this->setFlashMessage(
                $email !== ''
                    ? __('app.google_disconnected_named', ['email' => $email])
                    : __('app.google_disconnected'),
                'success'
            );
        }

        return $this->back($request);
    }

    /**
     * POST /account/google-calendar/refresh
     *
     * ⚠️ `account` TRAVELS IN THE POST BODY, NOT THE PATH — see disconnect()
     * above; the same reasoning holds here.
     *
     * @param Request $request
     * @param GoogleCalendarSync $sync
     * @return RedirectResponse|JsonResponse
     */
    public function refresh(Request $request, GoogleCalendarSync $sync): RedirectResponse|JsonResponse
    {
        $account = $this->connection->forAdminAccount($this->adminId(), self::accountId($request));

        if (!$account instanceof GoogleAccount) {
            return $this->back($request);
        }

        // ⚠️ THROTTLED. A Refresh that can be held down is a Refresh that can
        // be made to hammer Google on the reader's behalf, and Google answers
        // that with a quota block for the whole instance.
        if (!$this->connection->mayRefresh($account)) {
            $this->setFlashMessage(__('app.google_refresh_throttled'), 'warning');

            return $this->back($request);
        }

        try {
            $count = $sync->syncAccount($account);
            $this->setFlashMessage(
                $account->account_email !== ''
                    ? __('app.google_refreshed_named', ['email' => $account->account_email, 'count' => $count])
                    : __('app.google_refreshed', ['count' => $count]),
                'success'
            );
        } catch (GoogleGrantRevoked $e) {
            // The sync has already cleared the token and recorded the reason;
            // the page below prints it. Nothing to add here but the ask.
            $this->setFlashMessage(__('app.google_reconnect_needed'), 'error');
        } catch (Throwable $e) {
            error_log('tasks google: refresh failed: ' . $e->getMessage());
            $this->setFlashMessage(__('app.google_refresh_failed'), 'error');
        }

        return $this->back($request);
    }

    /**
     * POST /account/google-calendar/calendars
     *
     * Which of this account's calendars are drawn.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function calendars(Request $request): RedirectResponse|JsonResponse
    {
        $raw = $request->input('calendars', []);

        // ⚠️ THE IDS ARE NOT TRUSTED HERE AND ARE NOT TRUSTED THERE EITHER.
        // This shapes them; {@see GoogleCalendarConnection::setShown()} is what
        // re-scopes them to the reader's own account, which is the check that
        // matters.
        $ids = is_array($raw)
            ? array_values(array_filter(array_map(
                static fn ($id): int => (int) $id,
                $raw
            ), static fn (int $id): bool => $id > 0))
            : [];

        $this->connection->setShown($this->adminId(), $ids);
        $this->setFlashMessage(__('app.google_calendars_saved'), 'success');

        return $this->back($request);
    }

    /**
     * GET /account/google-calendar/event?id=…
     *
     * One meeting in full, for the panel the chip now opens.
     *
     * ⚠️ THIS IS THE ROUTE THE CHIP STOPPED BEING A LINK FOR. An event used to
     * be an `<a>` to calendar.google.com, so "who else is coming to this?" cost
     * the reader the month they were looking at. The way out to Google is still
     * offered — it is a row on the menu and a button on the panel — but it is
     * no longer the only answer this product has.
     *
     * ⚠️ THE ID TRAVELS AS A QUERY PARAMETER AND NOT AS A PATH SEGMENT. Google's
     * ids carry `_` and, for a recurring instance, a whole `_R20260826T090000`
     * tail; a path segment would mean a `where()` pattern that is this
     * product's guess at somebody else's id format, and the day the guess is
     * wrong the panel 404s on exactly one kind of meeting.
     *
     * ⚠️ A GET, BECAUSE IT READS. The scope check is the only thing that keeps
     * it honest and it is inside {@see GoogleEventDetail::for()}: the lookup
     * matches the id AND an account belonging to the session's admin in one
     * query, so somebody else's event and an event that was never cached are
     * the same 404.
     *
     * @param Request $request
     * @param GoogleEventDetail $detail
     * @return JsonResponse
     */
    public function event(Request $request, GoogleEventDetail $detail): JsonResponse
    {
        $found = $detail->for(
            $this->adminId(),
            self::eventId($request),
            // The words for an event with no summary — a calendar shared as
            // free/busy has plenty. Resolved here for the reason
            // ReadsCalendarFeeds resolves it: the service is asked by a
            // request, and the request has a locale.
            __('app.google_event_untitled')
        );

        if ($found === null) {
            return response()->json(['success' => false, 'error' => __('app.google_event_gone')], 404);
        }

        return response()->json(['success' => true, 'event' => $found]);
    }

    /**
     * POST /account/google-calendar/event/hide
     *
     * Draw one meeting faintly, or brightly again.
     *
     * ⚠️ HIDE IS NOT DELETE, AND THE ENDPOINT CANNOT BECOME ONE. Nothing here
     * touches `google_events` — the row goes in a table of the reader's own
     * answers, keyed by Google's id, and the chip stays exactly where it was at
     * a third of its opacity. The hour is still spoken for; a calendar that
     * removed the chip would answer "am I free on Tuesday?" with a lie.
     *
     * ⚠️ AND IT IS NOT CHECKED AGAINST THE EVENT EXISTING, deliberately. See
     * {@see GoogleEventHides} — the id is a string this reader saw only because
     * the event was on their own grid, the row grants nothing, and an id naming
     * no cached event is a meeting that has scrolled out of the window.
     *
     * @param Request $request
     * @param GoogleEventHides $hides
     * @return JsonResponse
     */
    public function hideEvent(Request $request, GoogleEventHides $hides): JsonResponse
    {
        $id = self::eventId($request);

        if ($id === '') {
            return response()->json(['success' => false, 'error' => __('app.google_event_gone')], 422);
        }

        // ⚠️ THE STATE ASKED FOR, NOT A TOGGLE. Two readers of one page, or a
        // double press on a slow connection, both end where the reader last
        // said rather than wherever the parity landed.
        $wanted = $request->boolean('hidden');

        return response()->json([
            'success' => true,
            'hidden' => $wanted
                ? $hides->hide($this->adminId(), $id)
                : $hides->show($this->adminId(), $id),
        ]);
    }

    /**
     * The event id off a request, as a string and nothing more.
     *
     * ⚠️ NOT VALIDATED AGAINST A PATTERN. Google documents its ids as base32hex
     * with a recurring-instance suffix, and events imported from elsewhere have
     * carried other things; a pattern here would be this product guessing at
     * somebody else's format, and every guess is a meeting that cannot be
     * opened. What bounds it is the column — 255 — and the fact that it is only
     * ever compared, never interpolated.
     *
     * @param Request $request
     * @return string
     */
    private static function eventId(Request $request): string
    {
        $raw = $request->input('id');

        return is_string($raw) ? mb_substr(trim($raw), 0, 255) : '';
    }

    /**
     * The `account` id off a request, as an int and nothing more dangerous.
     *
     * ⚠️ `(int)` ON AN ARRAY IS `1`, SILENTLY. `(int) ['x'] === 1` with no
     * notice and no error — so `account[]=anything` in a POST body used to
     * resolve to id 1, whatever that happens to be: a disconnect, or a
     * throttle-checked refresh, aimed at whichever Google account this admin
     * added FIRST rather than at the one they named.
     *
     * ⚠️ IT IS NOT REACHABLE CROSS-SITE, AND THE CAST STAYS ANYWAY. A cross-site
     * POST is refused twice over — `SameSite=Lax` withholds the session cookie,
     * and `PreventRequestForgery` wants `Sec-Fetch-Site: same-origin` or a
     * matching token — so such a body has to come from this origin. That still
     * leaves a caller of our own serialising the field wrong, and it leaves
     * anything an XSS could post; resolving to a real account id by accident is
     * too quiet a failure to leave standing on either. Anything that is not a
     * scalar answers 0 here, which
     * {@see GoogleCalendarConnection::forAdminAccount()} already treats as
     * "no such account" — the same safe no-op as an id naming nobody.
     *
     * @param Request $request
     * @return int
     */
    private static function accountId(Request $request): int
    {
        $raw = $request->input('account');

        return is_scalar($raw) ? (int) $raw : 0;
    }

    /**
     * The one URI Google is allowed to come back to.
     *
     * ⚠️ IT MUST MATCH THE CONSOLE ENTRY EXACTLY — Google compares it as a
     * literal string, scheme and all — and it must be the same on the way out
     * and on the way back, or the code exchange is refused.
     *
     * @return string
     */
    private function redirectUri(): string
    {
        return route('app.account.google-calendar.callback');
    }

    /**
     * Back to the page all of this is done from.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    private function back(Request $request): RedirectResponse|JsonResponse
    {
        // ⚠️ BACK TO THE SECTION THIS CAME FROM. A reader returning from
        // Google's consent screen must land on the Google section, or the
        // account they just connected is on a page they have to go and find.
        return $this->settingsSaved(
            $request,
            redirect()->to(route('app.account.calendar-feeds') . '?section=google'),
            // Which of the tab's three panels this answer belongs to, so the
            // modal redraws the one the reader is looking at rather than the
            // tab's default. The page branch says the same thing in the URL.
            ['section' => 'google']
        );
    }
}
