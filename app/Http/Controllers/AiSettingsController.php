<?php

/**
 * Tasks AI Settings Controller
 *
 * Whether this instance offers "Break into steps" at all, and what it tells the
 * model about how this workspace works.
 *
 * ⚠️ ORG-WIDE, LIKE TEAMS AND REMINDERS AND UNLIKE THE OTHER FOUR TABS. It
 * decides whether a billed feature exists for everybody, so the POST carries
 * `,edit` where Notifications, New tasks, Goals and Focus deliberately do not.
 * The GET stays open to anybody who can read the module — the Teams tab's
 * posture: a viewer may see how the product is set up and is shown no control
 * that would be refused.
 *
 * ⚠️ IT FOLLOWS THE SECTION'S SWITCH, ON BOTH HALVES. `settings` rows are
 * tenant-scoped and AiSettings answers for whichever workspace the connection
 * is ACTING in — so this page moves to the workspace `?workspace=` names
 * before it reads or writes, the seam every other page in the section uses.
 * The read did this and the write did not: an admin of two companies pointing
 * the switch at the second was shown the second one's answers under the second
 * one's name, and pressing Save wrote them into the FIRST, because the form
 * posted to a bare path and the write asked about the session's workspace. Now
 * the form carries the query and the write reads it back — the shape
 * ReminderSettingsController has.
 *
 * ⚠️ THE API KEY IS NOT HERE, AND MUST NOT BE. It is global, shared with every
 * other AI surface in the application, and lives on Settings › AI where it is
 * encrypted at rest and never returned to a browser. This screen writes exactly
 * two keys — `ai_tasks_enabled` and `ai_tasks_instructions` — which is what
 * {@see AiSettings::saveModuleSettings()} exists to hold to.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use App\Contracts\HostAi;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\RendersSectionScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\Ai\AiSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class AiSettingsController extends Controller
{
    use ResolvesTaskAccess;
    use ManagesWorkspace;
    use AnswersSettingsPanel;
    use RendersSectionScreen;

    /** How long the instructions may run. */
    private const MAX_INSTRUCTIONS = 2000;

    /**
     * GET /workspace/ai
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
        // ⚠️ THE WORKSPACE THE SECTION'S HEADER NAMES, and this page has to
        // move to it before reading anything. `settings` rows are tenant-scoped
        // and `AiSettings` answers for whichever workspace the connection is
        // ACTING in — so without this, pointing the switch at another company
        // would draw the session's own answers under that company's name. Same
        // seam every other write in this section uses.
        $chosen = $this->chosenWorkspace($request);

        // ⚠️ `workspaceQuery()` IS SAFE EITHER SIDE OF `actIn()` NOW — it
        // compares against `TenantContext::applied()`, which no `actIn()`
        // touches — but `canEdit` is asked here anyway, before the move, to
        // keep this method reading in the same order it always has: the
        // workspace on screen, then the move, then what that workspace holds.
        $query = $this->workspaceQuery($chosen);
        // ⚠️ THE SAME QUESTION THE WRITE ASKS. It was `canEditApp()`, which
        // answers true for every member of the workspace, so the screen
        // drew a Save that the endpoint would now refuse.
        // ⚠️ ASKED OF THE WORKSPACE ON SCREEN, not the session's. The
        // switch in the section header can point this page at one the
        // reader is only a member of.
        $canEdit = TenantRole::isAdminOf($chosen, $this->adminId());

        TenantContext::actIn($chosen);

        $config = AiSettings::forModule('tasks');
        $hasApiKey = AiSettings::hasApiKey();

        return $this->sectionScreen($request, 'App/Workspace/Ai', __('app.ai_assist'), [
            'workspaceId' => $chosen,
            // What the form appends to its action, so the save lands in the
            // workspace the page is about rather than the session's.
            'workspaceQuery' => $query,
            'canEdit' => $canEdit,
            'aiEnabled' => $config->enabled,
            'aiInstructions' => $config->instructions,
            // D6: notes reach the AI only with this second switch on too.
            'aiNotesEnabled' => AiSettings::notesEnabled(),
            // ⚠️ WHETHER A KEY EXISTS, never the key. hasApiKey() answers a
            // boolean for exactly this reason, and the screen needs no more:
            // what it has to say is "this will not work until somebody sets
            // one", which a boolean answers.
            'aiHasApiKey' => $hasApiKey,
            // ⚠️ FINISHED, WITH THE NUMBER ALREADY FORMATTED — number_format()
            // exactly as the Blade did, not Formatter::number(), which reads a
            // different setting and would change the string this port is
            // otherwise holding to parity. See §7 R10: left standing for the
            // user, locale-blind on purpose, for now.
            'spendLine' => __('app.ai_spend', ['amount' => number_format(app(HostAi::class)->spendThisMonthUsd(), 2)]),
            'noKeyNotice' => $hasApiKey ? null : __('app.ai_no_key', ['app' => config('app.name')]),
            'instructionsMaxLength' => self::MAX_INSTRUCTIONS,
            'text' => [
                'aiAssist' => __('app.ai_assist'),
                'dateline' => __('app.ai_dateline'),
                'intro' => __('app.ai_intro'),
                'breakHeading' => __('app.ai_break_heading'),
                'enabledLabel' => __('app.ai_enabled_label'),
                'enabledHint' => __('app.ai_enabled_hint'),
                'notesEnabledLabel' => __('app.ai_notes_enabled_label'),
                'notesEnabledHint' => __('app.ai_notes_enabled_hint'),
                'instructionsLabel' => __('app.ai_instructions_label'),
                'instructionsPlaceholder' => __('app.ai_instructions_placeholder'),
                'instructionsHint' => __('app.ai_instructions_hint'),
                'save' => __('app.ai_save'),
                'readOnly' => __('app.ai_read_only'),
            ],
        ]);
    }

    /**
     * POST /workspace/ai
     *
     * ⚠️ AN UNTICKED CHECKBOX SENDS NOTHING, so `boolean()` is what reads it —
     * and that is the direction this switch must always be free to go. Turning
     * a billed feature OFF is the one act here nobody should ever find blocked.
     *
     * ⚠️ ANSWERS THROUGH `settingsSaved()`, LIKE THE REST OF THE SECTION.
     * Nothing changes for the Blade form: it sends neither `X-Tasks-Panel` nor
     * `?panel=1`, so `wantsSettingsPanel()` stays false and this still redirects.
     * A caller that DOES send the header — the React screen this page is
     * becoming — gets `{ok, message, status}` JSON instead of a 302 it cannot
     * read as an answer.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    public function update(Request $request): RedirectResponse|JsonResponse
    {
        $chosen = $this->chosenWorkspace($request);
        $query = $this->workspaceQuery($chosen);

        // ⚠️ THE WORKSPACE'S OWN SETTING, SO THE WORKSPACE'S OWN ROLE — and
        // the workspace the form named, not the session's. The route's
        // `tenant.admin` asks about the ACTIVE workspace; this asks about the
        // one the write is for, and refuses with a 403 rather than a journey,
        // because a POST that may not happen is a refusal. It used to ask
        // `Membership::isAdmin(TenantContext::active(), …)` and then save
        // without moving, so an admin of two saving from the second's page
        // wrote the first's row: the check and the write were both about the
        // wrong workspace, and agreed with each other.
        $this->assertAdminOf($chosen);
        TenantContext::actIn($chosen);

        AiSettings::saveModuleSettings('tasks', [
            'enabled' => $request->boolean('ai_enabled'),
            // ⚠️ CAPPED, because it is prepended to the system prompt of every
            // call this product makes. An instructions box nobody bounded is a
            // way to make each press arbitrarily expensive.
            'instructions' => mb_substr(trim((string) $request->input('ai_instructions', '')), 0, self::MAX_INSTRUCTIONS),
        ]);

        // ⚠️ ONLY WHEN SENT: a client that predates the switch must not turn
        // notes off by leaving it out.
        if ($request->has('ai_notes_enabled')) {
            AiSettings::saveNotesEnabled($request->boolean('ai_notes_enabled'));
        }

        $this->setFlashMessage(__('app.ai_settings_saved'), 'success');

        return $this->settingsSaved($request, '/workspace/ai' . $query);
    }
}
