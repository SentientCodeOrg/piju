<?php

/**
 * Calendar Feed Settings Controller
 *
 * Where a reader mints, renames, re-issues and revokes the addresses their
 * calendar subscribes to. The addresses themselves are served, without a
 * session, by {@see PublicCalendarFeedController}.
 *
 * ⚠️ PERSONAL, LIKE THE NOTIFICATIONS AND GOALS TABS. Every row here belongs to
 * the signed-in admin and answers with that admin's own access, so nothing here
 * is gated beyond `auth`: a reader's own week is their own business. There is
 * deliberately no admin id in any path or payload.
 *
 * ⚠️ THE UNGATING IS NOT A DECISION MADE HERE. This used to argue that neither
 * half carried `module:module_tasks,edit` so that a view-only admin could still
 * subscribe. That middleware does not exist and neither does that person; the
 * conclusion stands on the first paragraph alone.
 *
 * ⚠️ EVERY WRITE IS A POST. The CSRF check refuses a cross-site POST and exempts
 * a GET outright, so a GET that revoked a feed would be a one-click GET-CSRF
 * nothing stands in the way of — and revocation is the one act here nobody can
 * undo.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ReadsCalendarFeeds;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\CalendarFeedRequest;
use App\Http\Requests\CalendarFeedUpdateRequest;
use App\Models\CalendarFeed;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\Space;
use App\Services\Google\GoogleCalendarConnection;
use App\Services\Google\GoogleCalendarSettings;
use App\Models\CalendarSubscription;
use App\Services\Subscriptions\SubscriptionService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use App\Services\MyTaskQuery;
use App\Services\TaskCalendarFeedService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Inertia\Response as InertiaResponse;
use RuntimeException;

class CalendarFeedController extends Controller
{
    use AnswersSettingsPanel;
    use ReadsCalendarFeeds;
    use ResolvesTaskAccess;

    /** Return the signed-in reader's Google and subscribed calendar chips. */
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        $from = Carbon::parse($validated['from']);
        $to = Carbon::parse($validated['to']);
        abort_if($from->diffInDays($to) > 62, 422);

        $userId = (int) $request->user()->getAuthIdentifier();
        $dayKeys = [$validated['from'], $validated['to']];

        return response()->json([
            'google' => $this->googleChips($userId, $dayKeys),
            'subscribed' => $this->subscribedChips($userId, $dayKeys),
            'blocks' => app(\App\Services\TimeBlockReader::class)->chipsForRange($userId, $validated['from'], $validated['to']),
            'block_repeat_labels' => \App\Services\BlockRepeatChrome::labels(),
        ]);
    }

    /**
     * The three sections of this tab, in the order the switcher draws them.
     *
     * ⚠️ CHEAPEST FIRST, and the first is the default. `subscribe` and `feeds`
     * need nothing set up; `google` needs an OAuth client somebody has to
     * create in a Google Cloud console, which is why it is last despite being
     * the one with a brand name on it.
     *
     * @var array<int, string>
     */
    private const SECTIONS = ['feeds', 'subscribe', 'google'];

    /**
     * @param TaskCalendarFeedService $feeds
     */
    public function __construct(private readonly TaskCalendarFeedService $feeds)
    {
    }

    /**
     * GET /tasks/account/calendar-feeds
     *
     * ⚠️ TWO ANSWERS FROM ONE ACTION — {@see AnswersSettingsPanel::settingsTab()}
     * and dev-docs/2026-09-05-react-settings-dialog.md §3.3. The React dialog
     * sends `X-Tasks-Panel` and gets $props as JSON; anything else is the full
     * page, an Inertia screen drawing the same $props. The vanilla modal's
     * `?panel=1` Blade fragment is gone with the flip that deleted it. The two
     * answers are the SAME array by construction, which is what makes "a tab
     * cannot show one thing in the dialog and another on the page" true rather
     * than merely intended.
     *
     * ⚠️ NO MODEL REACHES $props, WHOLE OR OTHERWISE. `feeds` was already
     * shaped by present() and `subscriptions` by the map below — both for the
     * same reason, that a template must never be one `{{ $row->token }}` away
     * from a credential — and the Inertia branch makes that rule structural: a
     * model handed to Inertia::render() serialises every column $hidden does
     * not name into `<script data-page>` AND into history.state.
     *
     * ⚠️ EVERY SENTENCE IS FINISHED HERE. The Tier A view formats nothing and
     * translates nothing (the read-mostly rule in
     * docs/handbook/frontend/react.md): a date is already in the reader's
     * zone, a count is already interpolated, and the three sections' words are
     * already chosen.
     *
     * @param Request $request
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request): InertiaResponse|JsonResponse
    {
        $adminId = $this->adminId();
        $section = self::section($request->query('section'));

        // ⚠️ ONLY THE SECTION ON SCREEN IS BUILT. All three used to be assembled
        // on every request — the feed list with its per-row token and
        // getFullUrl() work, the Google account lookup AND its calendars query,
        // and the subscriptions — while the view rendered exactly one of them.
        // The modal makes that worse rather than better: it fetches this
        // endpoint every time a tab is opened.
        $rows = $section === 'feeds'
            ? $this->feeds->forAdmin($adminId)
            : new Collection();

        // ⚠️ NO ADDRESS ON `api.*` — A3 of
        // dev-docs/2026-09-24-desktop-settings-and-language.md. A feed address
        // is a standing key; a READ bearer token must not come to hold one, so
        // the mirror answers which feeds exist and their switches, and "Show
        // URL" stays in the browser.
        $api = $request->routeIs('api.*');

        $presented = $rows->map(fn (CalendarFeed $feed): array => $this->present($feed, !$api))->all();

        // ⚠️ SHAPED HERE SO THE VIEW NEVER TOUCHES A MODEL. The address is a
        // credential; only its host may be drawn, and doing that conversion in
        // the template is one `{{ $sub->url }}` away from putting a live key on
        // screen. {@see CalendarSubscription::maskedUrl()}.
        $subscriptions = $section === 'subscribe'
            ? app(SubscriptionService::class)
                ->forAdmin($adminId)
                ->map(static fn (CalendarSubscription $sub): array => [
                    'id' => (int) $sub->id,
                    'name' => (string) $sub->name,
                    'host' => $sub->maskedUrl(),
                    'colour' => $sub->chipColour(),
                    'isShown' => (bool) $sub->is_shown,
                    'lastSyncedAt' => $sub->last_synced_at,
                    'error' => $sub->last_error,
                ])->all()
            : [];

        // ⚠️ ACTIVE SPACES ONLY. An archived board is not somewhere new work
        // lands, and offering one would mint an address that answers with a
        // calendar nobody will ever add to.
        //
        // ⚠️ AND IT IS THE ONE TENANT READ ON THIS WHOLE SURFACE. RLS decides
        // what `visibleTo()` can see; nothing here takes a tenant id from the
        // client. See docs/handbook/tenancy/rls.md.
        $spaces = $section === 'feeds'
            ? Space::visibleTo($adminId)
                ->active()
                ->orderBy('name')
                ->get(['id', 'name'])
                ->map(static fn (Space $space): array => [
                    'id' => (int) $space->id,
                    'name' => (string) $space->name,
                ])->all()
            : [];

        // ⚠️ WHETHER THE TIME-BLOCK BOX MAY BE DRAWN AT ALL. On an instance
        // whose deploy ran the code and not the migration the column is not
        // there, and a control the save cannot honour is the product lying
        // about itself — see supportsTimeBlocks(), which is also what the
        // update endpoint reads before it writes. Asked once per render, and
        // only where the feeds section is actually on screen.
        $timeBlocksAvailable = $section === 'feeds' && $this->feeds->supportsTimeBlocks();

        // ⚠️ THE OTHER DIRECTION, ON THIS SAME TAB. The feeds above are what
        // this product WRITES into a calendar client; this is what it READS
        // from one. {@see GoogleCalendarController} owns every act; this only
        // draws the state.
        $google = $section === 'google' ? $this->googleState($adminId) : self::noGoogleState();

        $atLimit = $rows->count() >= CalendarFeed::MAX_PER_ADMIN;
        $subsAtLimit = count($subscriptions) >= CalendarSubscription::MAX_PER_ADMIN;

        // ⚠️ READ ONCE, FOR ALL THREE BRANCHES. getFlashMessage() CLEARS the
        // session key, so a second call anywhere below would answer null and
        // whichever branch asked second would draw nothing.
        // A bearer request has no session to read a flash from (A3).
        $flash = $api ? null : $this->getFlashMessage();

        $props = [
            // The four RendersSystemScreen::systemScreen() supplies to a
            // /system screen, mirrored rather than inherited: the account tabs
            // are not /system and must not start reading its trait.
            'title' => __('app.calendars'),
            'dateline' => __('app.calendars_dateline'),
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],
            'section' => $section,
            'sections' => self::sectionLinks(),
            'labels' => [
                'sections' => __('app.calendars'),
                'save' => __('app.save'),
                'copy' => __('app.feed_copy'),
                'copied' => __('app.feed_copied'),
                'confirmTitle' => __('app.js.confirm_title'),
                'confirmCancel' => __('app.js.confirm_cancel'),
            ],
            'feeds' => $section === 'feeds'
                ? self::feedsProps($presented, $spaces, $timeBlocksAvailable, $atLimit)
                : null,
            'subscribe' => $section === 'subscribe'
                ? self::subscribeProps($subscriptions, $subsAtLimit)
                : null,
            'google' => $section === 'google' ? self::googleProps($google) : null,
        ];

        return $this->settingsTab($request, 'Account/CalendarFeeds', $props);
    }

    /**
     * POST /tasks/account/calendar-feeds
     *
     * @param CalendarFeedRequest $request
     * @return RedirectResponse|JsonResponse
     */
    public function store(CalendarFeedRequest $request): RedirectResponse|JsonResponse
    {
        try {
            // ⚠️ THE BLOCK SWITCH RIDES ALONG UNGATED HERE, unlike update()'s
            // third call. That one is skipped on an unmigrated instance because
            // a throw would land after two writes had committed; this is one
            // INSERT, and the service drops the column itself when there is
            // none — so there is nothing here to guard and nothing that can
            // half-land. {@see TaskCalendarFeedService::create()}.
            $this->feeds->create(
                $this->adminId(),
                $request->kind(),
                $request->feedName(),
                $request->scope(),
                $request->spaceId(),
                $request->includeCompleted(),
                $request->includeTimeBlocks()
            );

            $this->setFlashMessage(__('app.feed_created'), 'success');
        } catch (RuntimeException $e) {
            // ⚠️ THE SERVICE'S REASON IS NOT SHOWN. Its three refusals include
            // "space not available", which for a private board would confirm
            // the board exists to somebody who guessed an id.
            $this->setFlashMessage(__('app.feed_create_failed'), 'error');
        }

        return $this->back($request);
    }

    /**
     * POST /tasks/account/calendar-feeds/{feed}
     *
     * Renames, and turns finished work on or off, in one act — they are the two
     * halves of one row on screen.
     *
     * @param CalendarFeedUpdateRequest $request
     * @param int $feed
     * @return RedirectResponse|JsonResponse
     */
    public function update(CalendarFeedUpdateRequest $request, int $feed): RedirectResponse|JsonResponse
    {
        $adminId = $this->adminId();

        try {
            // ⚠️ AN EMPTY NAME MEANS "LEAVE IT", not "clear it". A feed with no
            // name is a row nobody can tell from the one below it, and the
            // service would name it for them — silently renaming a feed
            // somebody deliberately called something.
            $name = $request->feedName();
            if ($name !== '') {
                $this->feeds->rename($feed, $adminId, $name);
            }

            $this->feeds->setIncludeCompleted($feed, $adminId, $request->includeCompleted());

            // ⚠️ A THIRD CALL RATHER THAN A WIDER SETTER — see
            // TaskCalendarFeedService::setIncludeTimeBlocks() for why the two
            // switches stay two questions. Both run on every save because both
            // are checkboxes on the one form, and a checkbox that posts nothing
            // means "off".
            //
            // ⚠️ AND IT IS SKIPPED WHOLE ON AN INSTANCE THAT HAS NOT MIGRATED
            // YET, which is the only shape that keeps two invariants at once.
            // This save writes three things in a row; a throw HERE would land
            // after the rename and the finished-work switch had already
            // committed, and the catch below would tell the reader the whole
            // save failed — a lie about two writes that happened. Skipping it
            // silently would be the other failure (a change asked for and
            // dropped) — except that in that same window the tab draws no box
            // to ask with, so there is nothing to drop. The two halves are one
            // decision: {@see TaskCalendarFeedService::supportsTimeBlocks()}.
            if ($this->feeds->supportsTimeBlocks()) {
                $this->feeds->setIncludeTimeBlocks($feed, $adminId, $request->includeTimeBlocks());
            }

            $this->setFlashMessage(__('app.feed_saved'), 'success');
        } catch (RuntimeException $e) {
            $this->setFlashMessage(__('app.feed_not_found'), 'error');
        }

        return $this->back($request);
    }

    /**
     * POST /tasks/account/calendar-feeds/{feed}/regenerate
     *
     * @param Request $request
     * @param int $feed
     * @return RedirectResponse|JsonResponse
     */
    public function regenerate(Request $request, int $feed): RedirectResponse|JsonResponse
    {
        try {
            $this->feeds->regenerate($feed, $this->adminId());
            $this->setFlashMessage(__('app.feed_regenerated'), 'success');
        } catch (RuntimeException $e) {
            $this->setFlashMessage(__('app.feed_not_found'), 'error');
        }

        return $this->back($request);
    }

    /**
     * POST /tasks/account/calendar-feeds/{feed}/delete
     *
     * @param Request $request
     * @param int $feed
     * @return RedirectResponse|JsonResponse
     */
    public function destroy(Request $request, int $feed): RedirectResponse|JsonResponse
    {
        try {
            $this->feeds->delete($feed, $this->adminId());
            $this->setFlashMessage(__('app.feed_revoked'), 'success');
        } catch (RuntimeException $e) {
            $this->setFlashMessage(__('app.feed_not_found'), 'error');
        }

        return $this->back($request);
    }

    /**
     * Which of the three sections is on screen.
     *
     * ⚠️ NEVER THROWS, AND AN UNKNOWN ONE IS THE FEEDS SECTION. `?section=` is
     * a URL somebody can type and a bookmark that can go stale — the same rule
     * {@see \App\Services\CalendarMonth} follows for `?month=`, and for
     * the same reason: a settings page that 500s on its own query string is
     * worse than one that ignores it.
     *
     * @param mixed $raw
     * @return string
     */
    private static function section($raw): string
    {
        return is_string($raw) && in_array($raw, self::SECTIONS, true) ? $raw : self::SECTIONS[0];
    }

    /**
     * The Google shape for a request that is not drawing the Google section.
     *
     * ⚠️ THE SAME KEYS, ALWAYS. The partial reads `$google['configured']` and
     * `$google['accounts']` whatever section is on screen — a null here would
     * be an undefined-index the moment somebody includes it from elsewhere.
     *
     * @return array<string, mixed>
     */
    private static function noGoogleState(): array
    {
        return ['configured' => false, 'accounts' => []];
    }

    /**
     * The Google half of this page.
     *
     * ⚠️ NOTHING SECRET IS IN THE SHAPE. The refresh token is hidden on the
     * model and is not read here at all — what the page shows about an account
     * is which one it is, when it last refreshed, and whether it is broken.
     *
     * ⚠️ NOT CONFIGURED IS A FIRST-CLASS STATE. Two of the three instances may
     * never set up an OAuth client, and the page has to say so rather than
     * offering a button that cannot work.
     *
     * ⚠️ EVERY ACCOUNT THIS READER HOLDS, ORDERED BY ID. A reader may have
     * more than one now — see {@see GoogleCalendarConnection::allForAdmin()} —
     * and the settings screen draws one section per row in this order.
     *
     * @param int $adminId
     * @return array<string, mixed>
     */
    private function googleState(int $adminId): array
    {
        $accounts = app(GoogleCalendarConnection::class)->allForAdmin($adminId);

        return [
            'configured' => GoogleCalendarSettings::isConfigured(),
            'accounts' => $accounts->map(static function (GoogleAccount $account): array {
                return [
                    'id' => (int) $account->id,
                    'email' => (string) $account->account_email,
                    'lastSyncedAt' => $account->last_synced_at,
                    'error' => $account->last_error,
                    // Whether it can still be refreshed at all — a rotated
                    // APP_KEY and a grant the reader revoked both land here.
                    'usable' => $account->isUsable(),
                    'calendars' => $account->calendars()
                        ->orderByDesc('is_primary')
                        ->orderBy('summary')
                        ->get()
                        ->map(static fn (GoogleCalendar $calendar): array => [
                            'id' => (int) $calendar->id,
                            'summary' => (string) $calendar->summary,
                            'colour' => $calendar->chipColour(),
                            'isPrimary' => (bool) $calendar->is_primary,
                            'isShown' => (bool) $calendar->is_shown,
                        ])->all(),
                ];
            })->all(),
        ];
    }

    /**
     * One feed as the page draws it.
     *
     * ⚠️ THE ADDRESSES ARE BUILT HERE AND NOWHERE ELSE. The token is hidden on
     * the model precisely so it cannot leak by accident; this is the single
     * deliberate place it becomes a URL.
     *
     * @param CalendarFeed $feed
     * @param bool $withAddress False on `api.*`: no token is read at all.
     * @return array<string, mixed>
     */
    private function present(CalendarFeed $feed, bool $withAddress = true): array
    {
        $row = [
            'id' => (int) $feed->id,
            'name' => (string) $feed->name,
            'kind' => (string) $feed->kind,
            'scope' => $feed->scope,
            'spaceName' => $feed->space instanceof Space ? (string) $feed->space->name : null,
            'includeCompleted' => (bool) $feed->include_completed,
            // ⚠️ CAST FROM A PROPERTY AN OLD DATABASE MAY NOT CARRY, which is
            // safe by construction: a column the row never loaded reads as
            // null, and `(bool) null` is false — the tab draws an unticked box
            // and the feed answers exactly what it answered yesterday.
            'includeTimeBlocks' => (bool) $feed->include_time_blocks,
            'lastUsedAt' => $feed->last_used_at,
        ];

        if (!$withAddress) {
            return $row;
        }

        $url = getFullUrl($feed->feedPath());

        return $row + [
            'url' => $url,
            // ⚠️ THE SAME ADDRESS UNDER `webcal://`, which is not a protocol any
            // server speaks — it is the scheme that makes a desktop hand the
            // link to the calendar application instead of to a browser tab that
            // downloads a file. One click to subscribe, instead of copy, switch
            // application, find "add by URL", paste.
            'webcal' => preg_replace('#^https?://#', 'webcal://', $url),
        ];
    }

    /**
     * The three section links, in the order the switcher draws them.
     *
     * ⚠️ KEYS AND FINISHED WORDS, NEVER HREFS. Tier A may not render an anchor
     * (`TierAStaysPortableTest`), so the view is handed a key and calls back;
     * the container decides whether that is an Inertia visit or a re-fetch of
     * this same action with `?section=`. The icon travels as the Font Awesome
     * class string the Blade computed, and the CONTAINER turns it into a node
     * — the same mapping `resources/js/web/settings/Dialog.tsx` already makes
     * for the rail.
     *
     * @return array<int, array<string, string>>
     */
    private static function sectionLinks(): array
    {
        return [
            ['key' => 'feeds', 'label' => __('app.calendar_feeds'), 'icon' => 'fas fa-arrow-up-from-bracket'],
            ['key' => 'subscribe', 'label' => __('app.calendar_subscriptions'), 'icon' => 'fas fa-cloud-arrow-down'],
            ['key' => 'google', 'label' => __('app.google_calendar'), 'icon' => 'fa-brands fa-google'],
        ];
    }

    /**
     * The feeds section, finished.
     *
     * ⚠️ THE ADDRESSES ARE THE ONES present() BUILT AND NOTHING ELSE. No token
     * is anywhere in this array, on any branch; `CalendarFeed::$hidden` keeps
     * the column out of a serialised model and this keeps it out of a
     * hand-built one.
     *
     * @param array<int, array<string, mixed>> $feeds
     * @param array<int, array<string, mixed>> $spaces
     * @param bool $timeBlocksAvailable
     * @param bool $atLimit
     * @return array<string, mixed>
     */
    private static function feedsProps(array $feeds, array $spaces, bool $timeBlocksAvailable, bool $atLimit): array
    {
        $scopes = array_map(
            static fn (string $scope): array => ['value' => $scope, 'label' => __('app.feed_scope_' . $scope)],
            MyTaskQuery::SCOPES
        );

        $kinds = [['value' => CalendarFeed::KIND_MINE, 'label' => __('app.feed_kind_mine')]];

        // ⚠️ ONLY OFFERED WHERE THERE IS A BOARD TO OFFER. A reader with no
        // visible space would otherwise pick a kind whose one field is empty
        // and be refused on save, which reads as the page being broken.
        if ($spaces !== []) {
            $kinds[] = ['value' => CalendarFeed::KIND_SPACE, 'label' => __('app.feed_kind_space')];
        }

        return [
            'intro' => __('app.feed_intro'),
            'securityNote' => __('app.feed_security_note'),
            'empty' => __('app.feed_empty'),
            'addressLabel' => __('app.feed_address'),
            'subscribeHint' => __('app.feed_subscribe_hint'),
            'subscribeLabel' => __('app.feed_subscribe'),
            'googleLabel' => __('app.feed_google'),
            'nameLabel' => __('app.feed_name_label'),
            'includeCompletedLabel' => __('app.feed_include_completed'),
            'timeBlocksLabel' => __('app.feed_include_time_blocks'),
            'timeBlocksHint' => __('app.feed_include_time_blocks_hint'),
            'timeBlocksAvailable' => $timeBlocksAvailable,
            'regenerateLabel' => __('app.feed_regenerate'),
            'regenerateHint' => __('app.feed_regenerate_hint'),
            'revokeLabel' => __('app.feed_revoke'),
            'revokeConfirm' => __('app.feed_revoke_confirm'),
            'atLimit' => $atLimit,
            'limitReached' => __('app.feed_limit_reached', ['max' => CalendarFeed::MAX_PER_ADMIN]),
            'rows' => array_map(static function (array $feed): array {
                $said = [];

                $said[] = $feed['kind'] === CalendarFeed::KIND_SPACE
                    ? __('app.feed_of_space', ['name' => $feed['spaceName'] ?? '—'])
                    : __('app.feed_scope_' . ($feed['scope'] ?? 'all'));

                if ($feed['includeCompleted']) {
                    $said[] = __('app.feed_completed_on');
                }

                if ($feed['includeTimeBlocks']) {
                    $said[] = __('app.feed_blocks_on');
                }

                $said[] = $feed['lastUsedAt']
                    ? __('app.feed_last_used', ['when' => inReaderZone($feed['lastUsedAt'])])
                    : __('app.feed_never_used');

                return [
                    'id' => $feed['id'],
                    'name' => $feed['name'],
                    'summary' => implode(' · ', $said),
                    // ⚠️ ABSENT, NOT NULL, WHEN present() BUILT NO ADDRESS
                    // (`api.*`): the three keys that carry the feed's token.
                    ...(isset($feed['url']) ? [
                        'url' => $feed['url'],
                        'webcal' => $feed['webcal'],
                        // ⚠️ BUILT HERE, NOT IN THE BROWSER. `urlencode()` of a
                        // whole address inside a template was one escaping rule
                        // away from a broken link; it is one line of PHP and the
                        // phone will want the same string.
                        'googleUrl' => 'https://calendar.google.com/calendar/r?cid=' . urlencode((string) $feed['webcal']),
                    ] : []),
                    'includeCompleted' => $feed['includeCompleted'],
                    'includeTimeBlocks' => $feed['includeTimeBlocks'],
                    'updateUrl' => route('app.account.calendar-feeds.update', ['feed' => $feed['id']]),
                    'regenerateUrl' => route('app.account.calendar-feeds.regenerate', ['feed' => $feed['id']]),
                    'deleteUrl' => route('app.account.calendar-feeds.delete', ['feed' => $feed['id']]),
                ];
            }, $feeds),
            // ⚠️ NULL AT THE CEILING, not a form the save would refuse. The
            // Blade drew the limit sentence INSTEAD of the card; the view does
            // the same by having nothing to draw.
            'create' => $atLimit ? null : [
                'heading' => __('app.feed_new'),
                'action' => route('app.account.calendar-feeds.store'),
                'kindLabel' => __('app.feed_kind_label'),
                'kinds' => $kinds,
                'scopeLabel' => __('app.feed_scope_label'),
                'scopes' => $scopes,
                'spaceLabel' => __('app.feed_space_label'),
                'spaces' => array_map(
                    static fn (array $space): array => [
                        'value' => (string) $space['id'],
                        'label' => (string) $space['name'],
                    ],
                    $spaces
                ),
                'namePlaceholder' => __('app.feed_default_mine_name'),
                'nameHint' => __('app.feed_name_hint'),
                'includeCompletedHint' => __('app.feed_include_completed_hint', [
                    'days' => config('tasks.feeds.completed_days', 60),
                ]),
                'submitLabel' => __('app.feed_create'),
            ],
        ];
    }

    /**
     * The subscribe section, finished.
     *
     * ⚠️ THE ADDRESS IS NOT HERE IN ANY SHAPE. `maskedUrl()` gives the host and
     * the host alone, and the create form carries no refill — `old('url')` was
     * refused in Blade for exactly the reason a prop would be worse: an Inertia
     * page's props sit in `<script data-page>` and in history.state.
     *
     * @param array<int, array<string, mixed>> $subscriptions
     * @param bool $atLimit
     * @return array<string, mixed>
     */
    private static function subscribeProps(array $subscriptions, bool $atLimit): array
    {
        return [
            'intro' => __('app.sub_intro'),
            'securityNote' => __('app.sub_security_note'),
            'empty' => __('app.sub_none'),
            'autoNote' => __('app.sub_auto_note'),
            'nameLabel' => __('app.sub_name_label'),
            'colourLabel' => __('app.sub_colour_label'),
            'colours' => CalendarSubscription::COLOURS,
            'shownLabel' => __('app.sub_shown'),
            'shownHint' => __('app.sub_shown_hint'),
            'refreshLabel' => __('app.sub_refresh'),
            'deleteLabel' => __('app.sub_delete'),
            'deleteConfirm' => __('app.sub_delete_confirm'),
            'atLimit' => $atLimit,
            'limitReached' => __('app.sub_limit_reached', ['max' => CalendarSubscription::MAX_PER_ADMIN]),
            'rows' => array_map(static function (array $sub): array {
                // ⚠️ THE UNREADABLE CASE SAYS SO. After an APP_KEY rotation the
                // stored address will not decrypt, and a row with an empty host
                // and no explanation is a row nobody can act on.
                $unreadable = $sub['host'] === CalendarSubscription::UNREADABLE;

                return [
                    'id' => $sub['id'],
                    'name' => $sub['name'],
                    'host' => $unreadable ? null : $sub['host'],
                    'hostNote' => $unreadable ? __('app.sub_unreadable') : null,
                    // ⚠️ A HEX OR NOTHING. chipColour()'s fallback is the CSS
                    // `var(--line-strong)`, which a Tier A component cannot
                    // read (it has no cascade); null here means "the view's own
                    // line-strong token", which is the same colour on both
                    // renderers.
                    'colour' => self::hexOrNull((string) $sub['colour']),
                    'isShown' => $sub['isShown'],
                    'error' => $sub['error'],
                    'synced' => $sub['lastSyncedAt']
                        ? __('app.sub_last_synced', ['when' => inReaderZone($sub['lastSyncedAt'])])
                        : __('app.sub_never_synced'),
                    'updateUrl' => route('app.account.calendar-subscriptions.update', ['subscription' => $sub['id']]),
                    'refreshUrl' => route('app.account.calendar-subscriptions.refresh', ['subscription' => $sub['id']]),
                    'deleteUrl' => route('app.account.calendar-subscriptions.delete', ['subscription' => $sub['id']]),
                ];
            }, $subscriptions),
            'create' => $atLimit ? null : [
                'heading' => __('app.sub_new'),
                'action' => route('app.account.calendar-subscriptions.store'),
                'urlLabel' => __('app.sub_url_label'),
                'urlPlaceholder' => 'https://…/calendar.ics',
                'urlHint' => __('app.sub_url_hint'),
                'nameLabel' => __('app.sub_name_label'),
                'nameHint' => __('app.sub_name_hint'),
                'whereToFind' => __('app.sub_where_to_find'),
                'submitLabel' => __('app.sub_add'),
            ],
        ];
    }

    /**
     * The Google section, finished.
     *
     * ⚠️ NOTHING SECRET IS IN THE SHAPE, and the refresh token is not read
     * here at all — see googleState(), which is where that is already true.
     *
     * ⚠️ CONNECT AND RECONNECT ARE ADDRESSES, NOT ACTIONS. Both are a whole-
     * window navigation to a consent screen and can never be a fetch; the
     * container renders them as real links outside the write path, which is
     * why this hands over a URL rather than a callback's name.
     *
     * ⚠️ `accounts` REPLACES THE OLD SINGLE `account` / `calendars` PAIR. Every
     * account this reader holds gets its own entry, in the order
     * {@see GoogleCalendarConnection::allForAdmin()} returned them; `Save
     * calendars` stays ONE action for all of them, because the ids
     * {@see GoogleCalendarConnection::setShown()} accepts are re-scoped across
     * every account already.
     *
     * @param array<string, mixed> $google
     * @return array<string, mixed>
     */
    private static function googleProps(array $google): array
    {
        $accounts = $google['accounts'];
        $atLimit = count($accounts) >= GoogleAccount::MAX_PER_USER;

        return [
            'heading' => __('app.google_calendar'),
            // The one anchor `TasksSettingsIndex` names for this tab, and the
            // one key `CalendarFeedsView`'s HIGHLIGHTS exports.
            'anchor' => 'calendar-google',
            'intro' => __('app.google_intro', ['count' => GoogleAccount::MAX_PER_USER]),
            'configured' => (bool) $google['configured'],
            // ⚠️ A STATE, NOT AN ERROR. An instance whose superadmin never set
            // up an OAuth client is a supported instance; what it must not do
            // is offer a button that cannot work.
            'notConfigured' => !$google['configured'] && $accounts === []
                ? __('app.google_not_configured', ['app' => config('app.name')])
                : null,
            'connectUrl' => route('app.account.google-calendar.connect'),
            'connectLabel' => __('app.google_connect'),
            'addLabel' => __('app.google_add_account'),
            'reconnectLabel' => __('app.google_reconnect'),
            // ⚠️ THE CAP IS DRAWN, NOT JUST ENFORCED. A reader at
            // GoogleAccount::MAX_PER_USER who presses Connect anyway would
            // reach GoogleCalendarController::callback() only to be bounced
            // straight back with a flash — this is what lets the page hide
            // the "link another" affordance before that round trip.
            'atLimit' => $atLimit,
            'atLimitNote' => $atLimit ? __('app.google_accounts_full', ['count' => GoogleAccount::MAX_PER_USER]) : null,
            'accounts' => array_map(static function (array $account): array {
                $said = [];

                if ($account['email'] !== '') {
                    $said[] = __('app.google_connected_as', ['email' => $account['email']]);
                }

                $said[] = $account['lastSyncedAt']
                    ? __('app.google_last_synced', ['when' => inReaderZone($account['lastSyncedAt'])])
                    : __('app.google_never_synced');

                return [
                    'id' => $account['id'],
                    'email' => $account['email'],
                    'summary' => implode(' · ', $said),
                    'usable' => (bool) $account['usable'],
                    // ⚠️ A GRANT THAT IS GONE HAS TO BE LOUD. A calendar that
                    // quietly stops updating looks exactly like a calendar
                    // with nothing on it, and the reader plans a week against
                    // the difference.
                    'reconnectNeeded' => $account['usable'] ? null : __('app.google_reconnect_needed'),
                    // Google's own words, and only when the grant still works
                    // — the sentence above replaces them when it does not.
                    'error' => $account['usable'] ? ($account['error'] ?? null) : null,
                    'calendars' => array_map(static fn (array $calendar): array => [
                        'id' => $calendar['id'],
                        'name' => $calendar['summary'],
                        'colour' => self::hexOrNull((string) $calendar['colour']),
                        'isShown' => $calendar['isShown'],
                        'tag' => $calendar['isPrimary'] ? __('app.google_calendar_primary') : null,
                    ], $account['calendars']),
                ];
            }, $accounts),
            'calendarsLabel' => __('app.google_calendars_label'),
            'calendarsHint' => __('app.google_calendars_hint'),
            'calendarsSave' => __('app.google_calendars_save'),
            'calendarsAction' => route('app.account.google-calendar.calendars'),
            'autoNote' => __('app.google_auto_note'),
            'refreshLabel' => __('app.google_refresh'),
            'refreshAction' => route('app.account.google-calendar.refresh'),
            'disconnectLabel' => __('app.google_disconnect'),
            'disconnectConfirm' => __('app.google_disconnect_confirm'),
            'disconnectAction' => route('app.account.google-calendar.disconnect'),
            // ⚠️ WHAT DISCONNECTING DOES **NOT** DO. Deleting our copy of the
            // token is all this application can do; the grant itself lives in
            // the reader's Google account, and somebody who believed this
            // revoked it would think they had withdrawn access they had not.
            'revokeNote' => __('app.google_revoke_note', ['app' => config('app.name')]),
        ];
    }

    /**
     * A six-digit hex, or null for "the view's own line token".
     *
     * ⚠️ BOTH chipColour()s FALL BACK TO `var(--line-strong)`, WHICH TIER A
     * CANNOT READ. A CSS custom property needs a cascade and a stylesheet; a
     * component drawing through `@piju/ui` has neither, and the string would
     * reach react-native-web as an unparseable colour on the web and as
     * nonsense on a phone. Null is the honest shape for "nobody chose one".
     *
     * @param string $colour
     * @return string|null
     */
    private static function hexOrNull(string $colour): ?string
    {
        return preg_match('/^#[0-9a-fA-F]{6}$/', $colour) === 1 ? $colour : null;
    }

    /**
     * Back to the tab.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    private function back(Request $request): RedirectResponse|JsonResponse
    {
        return $this->settingsSaved($request, '/account/calendar-feeds', ['section' => 'feeds']);
    }
}
