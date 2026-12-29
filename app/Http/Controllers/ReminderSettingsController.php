<?php

/**
 * Reminder Settings Controller
 *
 * The workspace's shared clock: the hour an all-day task's reminder is
 * measured from, how far back the scan still delivers, and how far ahead the
 * daily digest looks.
 *
 * ⚠️ A PAGE OF THE COLLABORATION SECTION, NOT A SETTINGS TAB. Everything here
 * changes what every reader in the workspace gets, so it sits with the rest
 * of what an admin decides for everybody — the name, the plan, the roster, AI
 * assist — and BOTH halves carry `tenant.admin` through the section's route
 * group. It was the last tab on a rail item called Settings, and the item went
 * with it: see dev-docs/2026-09-03-pijuapp-settings-surfaces.md.
 *
 * ⚠️ IT FOLLOWS THE SECTION'S SWITCH. `settings` rows are tenant-scoped and
 * TaskSettings answers for whichever workspace the connection is ACTING in —
 * so this page moves to the workspace `?workspace=` names before it reads or
 * writes, the seam every other page in the section uses. Without that, an
 * admin of two companies pointing the switch at the second would be shown the
 * first one's numbers under the second one's name, and would save them there.
 *
 * ⚠️ IT USED TO SAY THE WRITE CARRIED `module:module_tasks,edit` AND THE READ
 * DID NOT, so a view-only admin could see the settings without controls. No
 * such middleware exists — see the route group in routes/app.php — and no
 * such person exists either, because Directory::editorIds() returns
 * viewerIds(). The posture it described was real; the mechanism was not.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\RendersSectionScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\ReminderSettingsRequest;
use App\Services\TaskReminder;
use App\Services\TaskSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class ReminderSettingsController extends Controller
{
    use ResolvesTaskAccess;
    use ManagesWorkspace;
    use AnswersSettingsPanel;
    use RendersSectionScreen;

    /**
     * GET /workspace/reminders
     *
     * ⚠️ NO LONGER `workspaceSectionHeader()`. It built
     * `sectionWorkspaces`/`sectionWorkspace`/`sectionPlans` for the Blade
     * `app.workspace.nav` partial; `Chrome::section()` resolves that itself
     * now, from {@see \App\Services\WorkspaceSectionContext}, shared on every
     * Inertia visit. This screen's own content needs none of it.
     *
     * @param Request $request
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request): InertiaResponse|JsonResponse
    {
        $chosen = $this->chosenWorkspace($request);

        // ⚠️ `workspaceQuery()` compares against `TenantContext::applied()`
        // now, which no `actIn()` touches — so it is safe on either side of
        // the move below. `canEdit` is asked here anyway, before the move, to
        // keep this method reading in the order it always has: the workspace
        // on screen, then the move, then what that workspace holds.
        $query = $this->workspaceQuery($chosen);
        // ⚠️ THE SAME QUESTION THE WRITE ASKS, OF THE WORKSPACE ON SCREEN.
        // The switch in the section header can point this page at one the
        // reader is only a member of, and a Save the endpoint would refuse
        // must not be drawn.
        $canEdit = TenantRole::isAdminOf($chosen, $this->adminId());

        TenantContext::actIn($chosen);

        $settings = TaskSettings::all();

        $hours = [];
        for ($hour = 0; $hour <= 23; $hour++) {
            // ⚠️ THE SAME STRING THE BLADE BUILT: `sprintf('%02d:00', $hour)`,
            // with `&nbsp;— ' . __('app.reminder_settings_default')` appended
            // on the configured default — finished server-side, 24 labels, not
            // reassembled in TSX.
            $label = sprintf('%02d:00', $hour);

            if ($hour === TaskReminder::DEFAULT_ALL_DAY_HOUR) {
                $label .= "\u{00A0}— " . __('app.reminder_settings_default');
            }

            $hours[] = ['value' => (string) $hour, 'label' => $label];
        }

        return $this->sectionScreen($request, 'App/Workspace/Reminders', __('app.reminders'), [
            'workspaceId' => $chosen,
            // What the form appends to its action, so the save lands in the
            // workspace the page is about rather than the session's.
            'workspaceQuery' => $query,
            'canEdit' => $canEdit,
            'allDayHour' => $settings['all_day_hour'],
            'catchUpMinutes' => $settings['catch_up_minutes'],
            'dueSoonDays' => $settings['due_soon_days'],
            // ⚠️ THE CEILINGS COME FROM THE SERVICE, not from a literal typed
            // into the screen. They are the request's validation bounds too,
            // so a number the screen offers cannot be one the save refuses.
            'maxCatchUpMinutes' => TaskSettings::MAX_CATCH_UP_MINUTES,
            'maxDueSoonDays' => TaskSettings::MAX_DUE_SOON_DAYS,
            'defaultAllDayHour' => TaskReminder::DEFAULT_ALL_DAY_HOUR,
            'hours' => $hours,
            'text' => [
                'reminders' => __('app.reminders'),
                'dateline' => __('app.reminder_settings_dateline'),
                'allDay' => __('app.reminder_settings_all_day'),
                'allDayHint' => __('app.reminder_settings_all_day_hint'),
                'allDayLabel' => __('app.reminder_settings_all_day_label'),
                'allDayNote' => __('app.reminder_settings_all_day_note'),
                'catchUp' => __('app.reminder_settings_catch_up'),
                'catchUpHint' => __('app.reminder_settings_catch_up_hint'),
                'catchUpLabel' => __('app.reminder_settings_catch_up_label'),
                'catchUpNote' => __('app.reminder_settings_catch_up_note'),
                'dueSoon' => __('app.reminder_settings_due_soon'),
                'dueSoonHint' => __('app.reminder_settings_due_soon_hint'),
                'dueSoonLabel' => __('app.reminder_settings_due_soon_label'),
                // ⚠️ `app.save`, NOT THE BARE `__('Save')` THE BLADE HAD AT
                // `reminders-body.blade.php:73`. That was the same bug §1.1
                // flags on the General screen's own Save buttons: a Laravel
                // key with no `app.` namespace renders as English in every
                // locale. `app.save` already exists (lang/en/app.php:254), so
                // no `// TODO(lang)` is needed — fixed on the way, not filed.
                'save' => __('app.save'),
            ],
        ]);
    }

    /**
     * POST /workspace/reminders
     *
     * ⚠️ CHANGING THE HOUR RE-ARMS NOTHING. `task_reminders.remind_at` is
     * materialised on write — see TaskReminders::rearm() — so reminders already set keep
     * the hour they were computed with until their task is next edited. The
     * screen says so; saying it here as well is what stops the next reader of
     * this method from "fixing" it with a bulk recompute, which would re-deliver
     * every reminder whose moment moved.
     *
     * ⚠️ ANSWERS THROUGH `settingsSaved()`, LIKE THE REST OF THE SECTION — and
     * this is also a fix, not only a port. `ReminderSettingsRequest` already
     * answers a VALIDATION failure as JSON under the panel header
     * (`wantsJsonFailure()` trips on `X-Requested-With` regardless of its own
     * `$respondsWithJson = false`), but this method used to redirect
     * unconditionally on success — including a save the SERVICE itself
     * refused, `$saved === false` a line above. A fetch caller under the panel
     * header got a whole HTML page back for what the flash already knew was
     * either a success or a failure, `response.json()` threw on it, and a
     * successful save was reported to the reader as one that failed. Going
     * through `settingsSaved()` answers `{ok: $saved, message, status}`
     * instead; the Blade form still gets its 302, because it sends neither
     * `X-Tasks-Panel` nor `?panel=1`.
     *
     * @param ReminderSettingsRequest $request
     * @return RedirectResponse|JsonResponse
     */
    public function update(ReminderSettingsRequest $request): RedirectResponse|JsonResponse
    {
        $chosen = $this->chosenWorkspace($request);
        $query = $this->workspaceQuery($chosen);

        // ⚠️ THE WORKSPACE'S OWN SETTING, SO THE WORKSPACE'S OWN ROLE — and
        // the workspace the form named, not the session's. The route's
        // `tenant.admin` asks about the ACTIVE workspace; this asks about the
        // one the write is for, and refuses with a 403 rather than a journey,
        // because a POST that may not happen is a refusal.
        $this->assertAdminOf($chosen);
        TenantContext::actIn($chosen);

        // ⚠️ THE RETURN IS READ. Settings::set() catches its own exception and
        // answers false — a settings table missing on a half-migrated
        // instance, a permission problem, a legacy column that refuses the row
        // — and a controller that ignored it flashed "saved" over a write that
        // never happened, then redrew the OLD numbers underneath the notice.
        // Nothing but the container's stderr would have said otherwise.
        $saved = TaskSettings::save(
            $request->allDayHour(),
            $request->catchUpMinutes(),
            $request->dueSoonDays()
        );

        $this->setFlashMessage(
            $saved ? __('app.reminder_settings_saved') : __('app.reminder_settings_save_failed'),
            $saved ? 'success' : 'error'
        );

        return $this->settingsSaved($request, '/workspace/reminders' . $query);
    }
}
