<?php

/**
 * Calendar Subscription Controller
 *
 * Where a reader subscribes to a calendar by its published address — iCloud,
 * Outlook, Fastmail, a holiday calendar — and its events are drawn on My Tasks.
 * The third calendar direction in the product, and the one that needs nothing
 * configured on the instance at all.
 *
 * ⚠️ PERSONAL, LIKE THE FEEDS AND THE GOOGLE SECTION BESIDE IT. Every row here
 * belongs to the signed-in admin; a view-only admin keeps a calendar like
 * everybody else. No admin id appears in any path or payload, and every lookup
 * matches the id AND the owner in one query.
 *
 * ⚠️ EVERY ACT IS A POST. The CSRF check exempts a GET (`isReading()`) and
 * `SameSite=Lax` hands a top-level navigation the session cookie, so a GET that
 * subscribed, refreshed or deleted would be a one-click CSRF nothing looks at —
 * and subscribing is the one here that makes this instance fetch an address of
 * somebody else's choosing.
 *
 * ⚠️ THE ADDRESS IS NEVER ECHOED BACK. It is a bearer credential; the screen
 * draws {@see \App\Models\CalendarSubscription::maskedUrl()}, and a refusal
 * message never quotes what was pasted.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\CalendarSubscriptionRequest;
use App\Http\Requests\CalendarSubscriptionUpdateRequest;
use App\Models\CalendarSubscription;
use App\Services\Links\LinkRefused;
use App\Services\Subscriptions\IcsUnreadable;
use App\Services\Subscriptions\SubscriptionService;
use App\Services\Subscriptions\SubscriptionSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use RuntimeException;
use Throwable;

class CalendarSubscriptionController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * @param SubscriptionService $subscriptions
     */
    public function __construct(private readonly SubscriptionService $subscriptions)
    {
    }

    /**
     * POST /tasks/account/calendar-subscriptions
     *
     * ⚠️ IT FETCHES ONCE, THERE AND THEN. A subscription that is stored and
     * only tried by the scheduler fifteen minutes later means the reader walks
     * away believing it worked, and learns otherwise from an empty calendar. A
     * failure here is reported against the address they still have in front of
     * them — and the row is kept, with the error on it, because the commonest
     * cause is a provider that is briefly slow rather than a wrong address.
     *
     * @param CalendarSubscriptionRequest $request
     * @param SubscriptionSync $sync
     * @return RedirectResponse|JsonResponse
     */
    public function store(CalendarSubscriptionRequest $request, SubscriptionSync $sync): RedirectResponse|JsonResponse
    {
        try {
            $subscription = $this->subscriptions->create(
                $this->adminId(),
                $request->feedUrl(),
                $request->subscriptionName(),
                $request->colour()
            );
        } catch (LinkRefused $refused) {
            $this->setFlashMessage(self::refusalWords($refused->reason), 'error');

            return $this->back($request);
        } catch (RuntimeException $e) {
            // ⚠️ EACH REFUSAL BY NAME, AND AN HONEST DEFAULT. This used to send
            // everything that was not 'duplicate' to the limit message, so any
            // other RuntimeException told the reader they were at a ceiling
            // they were nowhere near — and the fix they would reach for is
            // deleting a working subscription to make room.
            $this->setFlashMessage(match ($e->getMessage()) {
                'duplicate' => __('app.sub_duplicate'),
                'at_limit' => __('app.sub_limit_reached', [
                    'max' => CalendarSubscription::MAX_PER_ADMIN,
                ]),
                default => __('app.sub_add_failed'),
            }, 'error');

            return $this->back($request);
        }

        try {
            $count = $sync->sync($subscription);
            $this->setFlashMessage(
                __('app.sub_added', ['count' => $count ?? 0]),
                'success'
            );
        } catch (Throwable $e) {
            // The row stays. The reader sees why on it, and Refresh is one
            // click — a provider that timed out once is not a wrong address.
            $this->setFlashMessage(self::failureWords($e), 'warning');
        }

        return $this->back($request);
    }

    /**
     * POST /tasks/account/calendar-subscriptions/{subscription}
     *
     * Renaming, recolouring and showing/hiding, which are one row on screen.
     *
     * ⚠️ ITS OWN REQUEST CLASS, and the pair is not tidiness. Sharing the
     * store request made every rename bounce on a `url` rule for a field this
     * form does not have — and must not have, because re-rendering the address
     * into the page so a validator can see it would put a credential back on
     * screen.
     *
     * @param CalendarSubscriptionUpdateRequest $request
     * @param int $subscription
     * @return RedirectResponse|JsonResponse
     */
    public function update(
        CalendarSubscriptionUpdateRequest $request,
        int $subscription,
        SubscriptionSync $sync
    ): RedirectResponse|JsonResponse {
        $before = $this->subscriptions->find($subscription, $this->adminId());

        $changed = $this->subscriptions->update(
            $subscription,
            $this->adminId(),
            $request->subscriptionName(),
            $request->colour(),
            $request->isShown()
        );

        if (!$changed) {
            return $this->back($request);
        }

        $this->setFlashMessage(__('app.sub_saved'), 'success');

        // ⚠️ COMING BACK INTO VIEW FETCHES NOW, not at the next sweep. Hiding
        // deleted the cached events and the sweep only walks shown rows, so
        // without this the reader ticks a calendar back on and gets an EMPTY
        // one for up to fifteen minutes. There is a person waiting; this is the
        // moment to spend a request.
        //
        // ⚠️ AND IT IS THROTTLED LIKE REFRESH, or a hide/show loop is a Refresh
        // button with no limit. Throttled, the sweep refills it.
        if ($before instanceof CalendarSubscription && !$before->is_shown && $request->isShown()) {
            $row = $this->subscriptions->find($subscription, $this->adminId());

            if (!$this->subscriptions->mayRefresh($before)) {
                $this->setFlashMessage(__('app.sub_refresh_throttled'), 'warning');
            } elseif ($row instanceof CalendarSubscription) {
                try {
                    $sync->sync($row);
                } catch (Throwable $e) {
                    $this->setFlashMessage(self::failureWords($e), 'warning');
                }
            }
        }

        return $this->back($request);
    }

    /**
     * POST /tasks/account/calendar-subscriptions/{subscription}/refresh
     *
     * @param Request $request
     * @param int $subscription
     * @param SubscriptionSync $sync
     * @return RedirectResponse|JsonResponse
     */
    public function refresh(Request $request, int $subscription, SubscriptionSync $sync): RedirectResponse|JsonResponse
    {
        $row = $this->subscriptions->find($subscription, $this->adminId());

        if (!$row instanceof CalendarSubscription) {
            return $this->back($request);
        }

        // ⚠️ THROTTLED. A Refresh that can be held down is a Refresh that can
        // be pointed at somebody else's server as fast as a finger manages, in
        // this instance's name.
        if (!$this->subscriptions->mayRefresh($row)) {
            $this->setFlashMessage(__('app.sub_refresh_throttled'), 'warning');

            return $this->back($request);
        }

        try {
            $count = $sync->sync($row);
            $this->setFlashMessage(
                $count === null
                    ? __('app.sub_unchanged')
                    : __('app.sub_refreshed', ['count' => $count]),
                'success'
            );
        } catch (Throwable $e) {
            $this->setFlashMessage(self::failureWords($e), 'error');
        }

        return $this->back($request);
    }

    /**
     * POST /tasks/account/calendar-subscriptions/{subscription}/delete
     *
     * @param Request $request
     * @param int $subscription
     * @return RedirectResponse|JsonResponse
     */
    public function destroy(Request $request, int $subscription): RedirectResponse|JsonResponse
    {
        if ($this->subscriptions->delete($subscription, $this->adminId())) {
            $this->setFlashMessage(__('app.sub_deleted'), 'success');
        }

        return $this->back($request);
    }

    /**
     * Which rule the guard refused on, in words a reader can act on.
     *
     * ⚠️ IT NAMES THE RULE AND NOT THE ADDRESS. Quoting back what was pasted
     * would put a credential in a flash message, in the session, and in the
     * next page's HTML.
     *
     * ⚠️ AND THE PRIVATE-ADDRESS CASE SAYS SO PLAINLY. A member of staff who
     * pasted their NAS's calendar deserves to know it will never work from
     * here, rather than being told to check their typing for ever.
     *
     * @param string $reason A LinkRefused constant.
     * @return string
     */
    private static function refusalWords(string $reason): string
    {
        return match ($reason) {
            LinkRefused::SCHEME => __('app.sub_refused_scheme'),
            LinkRefused::CREDENTIALS => __('app.sub_refused_credentials'),
            LinkRefused::PORT => __('app.sub_refused_port'),
            LinkRefused::HOST, LinkRefused::PRIVATE_ADDRESS => __('app.sub_refused_private'),
            LinkRefused::UNRESOLVED => __('app.sub_refused_unresolved'),
            default => __('app.sub_refused_generic'),
        };
    }

    /**
     * Why a fetch did not produce a calendar.
     *
     * @param Throwable $e
     * @return string
     */
    private static function failureWords(Throwable $e): string
    {
        if ($e instanceof IcsUnreadable) {
            // Its message is already a sentence for a reader, and the commonest
            // one — "that address did not answer with a calendar" — is exactly
            // the diagnosis for pasting the calendar's web page instead of its
            // published .ics.
            return $e->getMessage();
        }

        if ($e instanceof LinkRefused) {
            return self::refusalWords($e->reason);
        }

        error_log('tasks subscription: sync failed: ' . $e->getMessage());

        return __('app.sub_fetch_failed');
    }

    /**
     * Back to the page all of this is done from.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    private function back(Request $request): RedirectResponse|JsonResponse
    {
        // ⚠️ BACK TO THE SECTION THIS CAME FROM, not to the top of the tab.
        // Every act here redirects, and landing the reader on the feeds section
        // after they subscribed reads as the form having thrown their work away.
        return $this->settingsSaved(
            $request,
            redirect()->to(route('app.account.calendar-feeds') . '?section=subscribe'),
            // Which of the tab's three panels this answer belongs to, so the
            // modal redraws the one the reader is looking at rather than the
            // tab's default. The page branch says the same thing in the URL.
            ['section' => 'subscribe']
        );
    }
}
