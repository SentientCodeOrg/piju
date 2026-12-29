<?php

/**
 * Notification Settings Controller
 *
 * The reader's own notification settings: which task events reach them, on
 * which channel, and the hours nothing may arrive in.
 *
 * ⚠️ NO `,edit` ON EITHER ROUTE, AND NO ADMIN ID ANYWHERE IN THE REQUEST. This
 * screen belongs to whoever is signed in: the id comes from the session, so
 * there is no parameter to tamper with and nothing here can be set for somebody
 * else. A view-only admin is told about the work assigned to them like anybody
 * else, so gating it on the module's edit right would take a personal setting
 * away from the people who most need it.
 *
 * ⚠️ REACT, THROUGH `AnswersSettingsPanel::settingsTab()` —
 * dev-docs/2026-09-05-react-settings-dialog.md §3.3/§3.4/§5 (batch 4). `show()`
 * answers two shapes off one explicit `$props` array; the vanilla modal's old
 * `?panel=1` Blade fragment is gone with the flip. `update()` is untouched:
 * it already reads the whole matrix off the
 * request and answers through `settingsSaved()`, which already gives a plain
 * form POST a redirect and a `fetch` POST (dialog or the React container,
 * both send `X-Tasks-Panel`) JSON.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\LiveUpdatePreference;
use App\Services\TaskNotificationBatch;
use App\Services\TaskNotificationPreferences;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class NotificationSettingsController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /**
     * @param TaskNotificationPreferences $preferences
     */
    public function __construct(
        private readonly TaskNotificationPreferences $preferences
    ) {
    }

    /**
     * GET /tasks/account/notifications
     *
     * ⚠️ `$props` NAMES THE EVENT/CHANNEL CROSS PRODUCT AS DATA, ALREADY
     * TRANSLATED — dev-docs/2026-09-05-react-settings-dialog.md §3.4/§5
     * (batch 4): `events`/`channels` are `{key, label}` lists so the Tier A
     * `Matrix` never concatenates a key (`__('app.notify_event_' . $event)`
     * stays here, not in TypeScript).
     *
     * @param Request $request
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request): InertiaResponse|JsonResponse
    {
        $adminId = $this->adminId();

        $matrix = $this->preferences->for($adminId);
        $batched = $this->preferences->batched($adminId);
        $quietHours = $this->preferences->quietHours($adminId);

        $events = array_map(
            static fn (string $event): array => ['key' => $event, 'label' => __('app.notify_event_' . $event)],
            TaskNotificationPreferences::EVENTS
        );

        $channels = array_map(
            static fn (string $channel): array => ['key' => $channel, 'label' => __('app.notify_channel_' . $channel)],
            TaskNotificationPreferences::CHANNELS
        );

        $props = [
            'events' => $events,
            'channels' => $channels,
            'matrix' => $matrix,
            'batched' => $batched,
            'batchExempt' => TaskNotificationBatch::EXEMPT_EVENTS,
            'digestEnabled' => $this->preferences->digestEnabled($adminId),
            // ⚠️ NULL IS THE COMMON ANSWER and the view branches on it: two
            // empty time boxes and a window somebody has deliberately cleared
            // are the same fields and different facts.
            'quietHours' => $quietHours,
            // ⚠️ ON THIS SCREEN THOUGH IT IS NOT A NOTIFICATION — see the
            // heading's own note. It reaches the live partial through a view
            // composer rather than through the four controllers that draw a
            // board; this is only the settings tab that SETS it.
            'liveHold' => app(LiveUpdatePreference::class)->heldFor($adminId),
            'labels' => [
                'dateline' => __('app.notify_yours_alone'),
                'eventsHeading' => __('app.notify_events'),
                'eventsHint' => __('app.notify_events_hint'),
                'eventColumn' => __('app.notify_event'),
                'batchedColumn' => __('app.notify_batched'),
                'batchedHint' => __('app.notify_batched_hint'),
                'batchedNever' => __('app.notify_batched_never'),
                'quietHeading' => __('app.notify_quiet'),
                'quietHint' => __('app.notify_quiet_hint'),
                'quietLabel' => __('app.notify_quiet_label'),
                'quietFromLabel' => __('app.notify_quiet_from'),
                'quietToLabel' => __('app.notify_quiet_to'),
                'quietHeld' => __('app.notify_quiet_held'),
                'quietReminder' => __('app.notify_quiet_reminder'),
                'liveHeading' => __('app.notify_live'),
                'liveHint' => __('app.notify_live_hint'),
                'liveLabel' => __('app.notify_live_label'),
                'liveHeld' => __('app.notify_live_held'),
                'liveDrawer' => __('app.notify_live_drawer'),
                'digestHeading' => __('app.notify_digest'),
                'digestHint' => __('app.notify_digest_hint'),
                'digestLabel' => __('app.notify_digest_label'),
                'save' => __('app.save'),
            ],
        ];

        $flash = $this->getFlashMessage();

        $props['title'] = __('app.notifications');
        $props['url'] = $request->getPathInfo();
        $props['bodyClass'] = 'tasks-page';
        $props['flash'] = $flash === null ? null : [
            'message' => (string) $flash['message'],
            'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
        ];

        return $this->settingsTab($request, 'Account/Notifications', $props);
    }

    /**
     * POST /tasks/account/notifications
     *
     * ⚠️ EVERY SWITCH IS READ AS ABSENT-MEANS-OFF, which is what an unchecked
     * box posts. So the form must carry the whole matrix on every save — a
     * partial payload is not a partial update here, it is "no to everything you
     * did not mention", and that is the only reading that lets a box be
     * unticked at all.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function update(Request $request): RedirectResponse|JsonResponse
    {
        $adminId = $this->adminId();
        $posted = $request->input('notify');
        $posted = is_array($posted) ? $posted : [];

        $matrix = [];
        foreach (TaskNotificationPreferences::EVENTS as $event) {
            foreach (TaskNotificationPreferences::CHANNELS as $channel) {
                $matrix[$event][$channel] = !empty($posted[$event][$channel]);
            }
        }

        $posted = $request->input('batched');
        $posted = is_array($posted) ? $posted : [];

        $batched = [];
        foreach (TaskNotificationPreferences::EVENTS as $event) {
            $batched[$event] = !empty($posted[$event]);
        }

        $this->preferences->save($adminId, $matrix);
        // ⚠️ THE WHOLE MAP, like the matrix above and for the same reason: an
        // unticked box posts nothing, so absent has to read as off or a box
        // could never be unticked. TaskNotificationBatch::normalize() refuses
        // an exempt event again on the way in.
        $this->preferences->saveBatched($adminId, $batched);
        $this->preferences->saveDigest($adminId, $request->boolean('digest'));
        app(LiveUpdatePreference::class)->remember($adminId, $request->boolean('live_hold'));

        $quietRefused = $this->saveQuietHours($adminId, $request);

        // ⚠️ ONE SAVE, TWO POSSIBLE SENTENCES. The rest of the screen has been
        // stored either way — refusing the whole form because two time boxes
        // disagree would throw away a matrix the reader had just rearranged —
        // so the notice names the one part that did not take.
        $this->setFlashMessage(
            $quietRefused ? __('app.notify_quiet_refused') : __('app.notify_saved'),
            $quietRefused ? 'error' : 'success'
        );

        return $this->settingsSaved($request, '/account/notifications');
    }

    /**
     * Store the hours this admin wants nothing to arrive in.
     *
     * ⚠️ THE SWITCH DECIDES, NOT THE BOXES. Off means no window whatever is
     * still typed in them, so a reader can turn quiet hours off without having
     * to clear two fields first — and the times stay on screen for when they
     * turn it back on.
     *
     * @param int $adminId
     * @param Request $request
     * @return bool Whether the reader asked for a window and did not get one.
     *         The two ends being equal is the case that reaches this: a
     *         wrapping window from a time to itself covers every minute there
     *         is, so {@see \App\Services\QuietHours::parse()} refuses
     *         it and somebody has to be told rather than shown an empty box.
     */
    private function saveQuietHours(int $adminId, Request $request): bool
    {
        $wanted = $request->boolean('quiet_on');
        $from = $wanted ? (string) $request->input('quiet_from', '') : null;
        $to = $wanted ? (string) $request->input('quiet_to', '') : null;

        $this->preferences->saveQuietHours($adminId, $from, $to);

        return $wanted && $this->preferences->quietHours($adminId) === null;
    }
}
