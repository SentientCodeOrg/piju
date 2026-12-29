<?php

/**
 * Space Settings Controller
 *
 * Membership, team grants, sections and labels — everything that shapes a space
 * rather than the work inside it.
 *
 * Membership routes need the space's `owner` role; sections and labels need
 * `editor`. Both are per-row, so neither can be a middleware — the service
 * enforces them and this controller only translates the refusal.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Concerns\ReadsScalarRequestInput;
use App\Http\Requests\DuplicateSectionRequest;
use App\Http\Requests\FieldDefinitionRequest;
use App\Http\Requests\FieldTemplateRequest;
use App\Http\Requests\LabelRequest;
use App\Http\Requests\MemberRequest;
use App\Http\Requests\ReorderSectionsRequest;
use App\Http\Requests\SectionColourRequest;
use App\Http\Requests\SectionDescriptionRequest;
use App\Http\Requests\SectionLimitRequest;
use App\Http\Requests\SectionRequest;
use App\Http\Requests\TeamGrantRequest;
use App\Models\FieldDefinition;
use App\Models\Label;
use App\Models\PublishedSpace;
use App\Models\Section;
use App\Models\Space;
use App\Services\Admin\AvatarService;
use App\Services\SectionDuplicator;
use App\Services\SpaceColours;
use App\Services\SpaceMast;
use App\Services\SpaceTabs;
use App\Services\TaskAccessDenied;
use App\Services\TaskFieldService;
use App\Services\TaskFieldTemplates;
use App\Services\TaskRuleViolation;
use App\Services\SpacePublication;
use App\Services\TaskSpaceService;
use App\Services\ViewPreference;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\View\View;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class SpaceSettingsController extends Controller
{
    use ResolvesTaskAccess;
    use RendersAppScreen;
    use ReadsScalarRequestInput;

    /**
     * @param TaskSpaceService $spaces
     * @param TaskFieldService $fields
     * @param SectionDuplicator $duplicator
     */
    public function __construct(
        private readonly TaskSpaceService $spaces,
        private readonly TaskFieldService $fields,
        private readonly SectionDuplicator $duplicator
    ) {
    }

    /**
     * GET /tasks/mine/settings
     *
     * The reader's own board's settings, at a path that says so.
     *
     * @param Request $request
     * @return View|InertiaResponse|RedirectResponse
     */
    public function mine(Request $request): View|InertiaResponse|RedirectResponse
    {
        // ⚠️ RENDERED, NOT REDIRECTED, and that is the whole point of the
        // route. `/tasks/{id}/settings` lights **Spaces** in the rail — the
        // prefix table cannot tell a board id from the reader's own, because
        // which id that is differs per admin — so the gear on My tasks used to
        // take somebody out of "My tasks" and leave them looking at a rail that
        // said they were in Spaces. `/tasks/mine` already carries the personal
        // board for the same reason; this is its settings.
        //
        // ⚠️ personalFor(), WHICH CREATES ONE IF THERE IS NONE. Same bargain
        // /tasks/mine makes and argued there: what a crafted link can make
        // somebody do is own an empty private space of their own, idempotently.
        $adminId = $this->adminId();

        // ⚠️ AND WHICH WORKSPACE'S BOARD, BECAUSE THERE IS ONE PER WORKSPACE.
        // Sections, labels and custom fields are the BOARD's, and a reader in
        // four workspaces has four personal boards — so this screen could only
        // ever shape the active workspace's, and adding a label to another
        // meant changing the default workspace in Settings and coming back.
        // `?workspace=` is the parameter the pill row on My tasks writes and
        // the one the Collaboration section's own picker writes; here it names
        // the board this screen is about.
        //
        // ⚠️ CHECKED AGAINST THE MEMBERSHIP LIST, never believed. A board that
        // is not this reader's personal board in a workspace they are in comes
        // back 0 and the active workspace's answers instead — the same rule
        // every other reader of this parameter follows.
        $asked = $request->query('workspace');
        $asked = is_string($asked) && ctype_digit($asked) ? (int) $asked : 0;
        $member = in_array($asked, TenantContext::current()['ids'], true);
        $named = $member ? $this->spaces->personalSpaceIn($adminId, $asked) : 0;

        // ⚠️ A WORKSPACE WITH NO BOARD YET IS SENT TO THE PAGE THAT MAKES ONE,
        // not answered with somebody else's. A personal board is made on first
        // use and /tasks/mine is one of the two GETs in this product allowed to
        // do it (argued there); a third would be a third exemption, and the
        // rule this file follows is that a route wanting it redirects to one of
        // the two instead. Showing the ACTIVE workspace's board would be worse
        // than either: the rail would name one workspace and the labels under
        // it would belong to another.
        if ($member && $named === 0) {
            return redirect()->to('/mine?workspace=' . $asked);
        }

        return $this->show(
            $request,
            $named > 0 ? $named : (int) $this->spaces->personalFor($adminId)->id
        );
    }

    /**
     * GET /tasks/{space}/settings
     *
     * The React settings screen, rendered through Inertia. The `?panel=`
     * fragments this method used to answer — fetched by the vanilla
     * space-panel.js into panels over the board — are gone: the board's
     * settings and access UI are React now (`SpaceSettingsModal`, the
     * `AccessRoster`), fed by this same read and by `SpaceMast::access()`.
     *
     * @param Request $request
     * @param int $space
     * @return View|InertiaResponse|RedirectResponse A redirect where the
     *         address spells the board's name staler than the board does.
     *         {@see SpacePath}.
     */
    public function show(Request $request, int $space): View|InertiaResponse|RedirectResponse|JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        // ⚠️ `api.*` (A5, `/api/v1/spaces/{space}/settings`): the screen's own
        // props as JSON — no `/mine/settings` or slug redirect, no flash read.
        // The Share pane's `url` is withheld: a published board's address is a
        // standing read key, and a READ token must not hold one (the plan's
        // long-lived-secrets rule). Publish and regenerate answer it instead.
        if ($request->routeIs('api.*')) {
            $props = $this->settingsProps($this->settingsData($found, $this->adminId()));
            unset($props['publication']['url']);

            return new JsonResponse($props);
        }

        if ($found->personal_user_id !== null && ! $request->routeIs('app.mine.settings')) {
            $qs = $request->getQueryString();
            return redirect('/mine/settings' . ($qs ? '?' . $qs : ''), 302);
        }

        $adminId = $this->adminId();

        if ($canonical = $this->canonicalSpaceRedirect($request, $found)) {
            return $canonical;
        }

        $data = $this->settingsData($found, $adminId);

        return $this->appScreen(
            $request,
            'App/SpaceSettings',
            ($data['isPersonal'] ? __('app.my_tasks') : (string) $found->name) . ' — ' . __('app.settings'),
            $this->settingsProps($data)
        );
    }

    /**
     * GET /api/v1/spaces/{space}/mast — the board masthead's identity bundle
     * and the identity editor's catalogue: on the web, the board page's `mast`
     * prop and its lazy `identityCatalogue` (A5, API only).
     *
     * @param int $space
     * @return JsonResponse
     */
    public function mast(int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        return new JsonResponse([
            'mast' => SpaceMast::for($found, $this->adminId()),
            'identityCatalogue' => SpaceMast::identityCatalogue(),
        ]);
    }

    /**
     * GET /api/v1/spaces/{space}/access — the audience roster, the board
     * page's lazy `access` prop (A5, API only).
     *
     * @param int $space
     * @return JsonResponse
     */
    public function roster(int $space): JsonResponse
    {
        return new JsonResponse(SpaceMast::access($this->findSpaceOr404($space), $this->adminId()));
    }

    /**
     * The one read the React settings screen's props are built from.
     *
     * ⚠️ NO `members` / `teamGrants` / `teams` / `assignable` ANY MORE. Those
     * were built for `space-access.blade.php` alone — `settingsProps()` below
     * never read them — and went with it; the roster and the grantable-teams
     * picker are `SpaceMast::access()`'s now, fetched by `AccessRoster.tsx` as
     * a partial visit rather than built into this page's own read.
     *
     * @param Space $found
     * @param int $adminId
     * @return array<string, mixed>
     */
    private function settingsData(Space $found, int $adminId): array
    {
        return [
            'space' => $found,
            'sections' => $this->spaces->sectionsFor((int) $found->id),
            'labels' => Label::where('space_id', $found->id)->orderBy('name')->get(),
            'fields' => $this->fields->definitionsFor((int) $found->id),
            'fieldTypes' => FieldDefinition::TYPES,
            // ⚠️ THE STARTING POINTS, AND WHICH OF THEM THIS BOARD ALREADY
            // HAS. A button that creates a second Status is a button whose only
            // outcome is an error message, so the screen draws it as already
            // added instead — the service still refuses, because a stale page
            // is not a permission.
            'fieldTemplates' => TaskFieldTemplates::keys(),
            // ⚠️ NO `linkableProjects` / `linkedProjectIsVisible`. The panel
            // drew a picker for Sentient OS's Projects link -- the one coupling
            // this application was extracted out of, and zero rows on all three
            // instances when it was measured. Both resolvers returned a
            // constant here, so the picker never drew; they are gone with it.
            'canManage' => $this->access()->canManageSpace((int) $found->id, $adminId),
            'canEdit' => $this->access()->canEdit((int) $found->id, $adminId),
            // ⚠️ THE OPTIONAL TABS THIS BOARD OFFERS — the floor three are not
            // in it, because they are not in the table and cannot be turned
            // off. The Views pane draws them from SpaceTabs::CATALOGUE and asks
            // FLOOR which of them carry a control. {@see SpaceTabs}.
            //
            // ⚠️ READ ON A PERSONAL BOARD TOO, though no Views tab is drawn
            // there: this method also serves /tasks/mine, and a partial that
            // reads an undefined variable is a 500 rather than a missing pane.
            'spaceTabs' => app(SpaceTabs::class)->forSpace((int) $found->id),
            // ⚠️ On a personal space this screen is what shapes the WORK —
            // sections, labels and fields — and none of what shapes the space.
            // It cannot be renamed, recoloured, archived, deleted or shared,
            // and every one of those is refused by
            // TaskSpaceService, so the screen must not offer them.
            // Presentation only; the refusals are the service's.
            'isPersonal' => $found->isPersonal(),
            // ⚠️ NULL MEANS "NOT PUBLISHED", AND ALSO "NOT YOURS TO PUBLISH".
            // The address is a credential, so who may read it back off this
            // screen is the same question as who may mint it — the board's
            // owner. An editor gets the pane's absence rather than a pane that
            // 403s on Save. {@see \App\Services\SpacePublication::forSpace()}.
            'publication' => $this->publication($found, $adminId),
        ];
    }

    /**
     * The React screen's props, from that read.
     *
     * ⚠️ FINISHED SENTENCES, NOT KEYS. Every string this screen draws is built
     * here with __() — including the ones space-settings.js reads from the
     * `js` group, which are read here as `app.js.<key>` rather than
     * duplicated.
     *
     * @param array<string, mixed> $d {@see self::settingsData()}
     * @return array<string, mixed>
     */
    private function settingsProps(array $d): array
    {
        /** @var Space $space */
        $space = $d['space'];
        $isPersonal = (bool) $d['isPersonal'];
        $canManage = (bool) $d['canManage'];
        $canEdit = (bool) $d['canEdit'];
        /** @var \Illuminate\Support\Collection<int, Section> $sections */
        $sections = $d['sections'];
        /** @var \Illuminate\Support\Collection<int, Label> $labels */
        $labels = $d['labels'];
        /** @var \Illuminate\Support\Collection<int, FieldDefinition> $fields */
        $fields = $d['fields'];
        /** @var array<int, string> $spaceTabs */
        $spaceTabs = $d['spaceTabs'];

        $tabs = [
            ['key' => 'sections', 'label' => __('app.sections'), 'icon' => 'fa-table-columns'],
            ['key' => 'labels', 'label' => __('app.labels'), 'icon' => 'fa-tag'],
            ['key' => 'fields', 'label' => __('app.custom_fields'), 'icon' => 'fa-list-check'],
        ];

        if ($canManage && !$isPersonal) {
            $tabs[] = ['key' => 'tabs', 'label' => __('app.tabs'), 'icon' => 'fa-table-cells-large'];
            $tabs[] = ['key' => 'share', 'label' => __('app.publish_tab'), 'icon' => 'fa-globe'];
            $tabs[] = ['key' => 'space', 'label' => __('app.space'), 'icon' => 'fa-sliders'];
        }

        $showTabsPane = $canManage && !$isPersonal;

        return [
            'space' => [
                'id' => (int) $space->id,
                'name' => (string) $space->name,
                'isPersonal' => $isPersonal,
                'isDemo' => $space->isDemo(),
                'archived' => $space->archived_at !== null,
            ],
            'backHref' => $isPersonal ? route('app.mine') : space_path($space),
            'crumb' => $isPersonal ? __('app.my_tasks') : (string) $space->name,
            'visibilityLabel' => $space->visibilityLabel(),
            'canEdit' => $canEdit,
            'canManage' => $canManage,
            'tabs' => $tabs,
            'sections' => $sections->values()->map(static fn (Section $section): array => [
                'id' => (int) $section->id,
                'name' => (string) $section->name,
                'colour' => self::colourValue($section->color, true),
                'isDone' => (bool) $section->is_done_section,
                'description' => trim((string) $section->description),
            ])->all(),
            'labels' => $labels->values()->map(static fn (Label $label): array => [
                'id' => (int) $label->id,
                'name' => (string) $label->name,
                'colour' => self::colourValue($label->color, false),
                'orgWide' => $label->space_id === null,
            ])->all(),
            'fields' => $fields->values()->map(static function (FieldDefinition $field): array {
                $isSelect = $field->type === FieldDefinition::TYPE_SELECT;

                return [
                    'id' => (int) $field->id,
                    'name' => (string) $field->name,
                    'type' => (string) $field->type,
                    'typeLabel' => __('app.field_type_' . $field->type),
                    'isSelect' => $isSelect,
                    'choices' => $isSelect
                        ? array_map(static fn (array $pair): array => [
                            'label' => $pair['label'],
                            'colour' => self::colourValue($pair['color'], true),
                        ], $field->choicePairs())
                        : [],
                ];
            })->all(),
            'fieldTypes' => array_map(static fn (string $type): array => [
                'value' => $type,
                'label' => __('app.field_type_' . $type),
            ], $d['fieldTypes']),
            'fieldTemplates' => array_map(function (string $key) use ($fields): array {
                $already = $fields->firstWhere('template_key', $key);

                return [
                    'key' => $key,
                    'label' => __('app.template_' . $key),
                    'addedAs' => $already?->name,
                    'addedTitle' => $already === null
                        ? null
                        : __('app.field_template_already', ['name' => $already->name]),
                ];
            }, $d['fieldTemplates']),
            'viewTabs' => $showTabsPane ? array_map(static function (string $key) use ($spaceTabs): array {
                $entry = SpaceTabs::CATALOGUE[$key];
                $fixed = in_array($key, SpaceTabs::FLOOR, true);

                return [
                    'key' => $key,
                    'label' => __($entry[1]),
                    'icon' => $entry[0],
                    'fixed' => $fixed,
                    'on' => $fixed || in_array($key, $spaceTabs, true),
                ];
            }, array_keys(SpaceTabs::CATALOGUE)) : [],
            'publication' => self::publicationProp($d['publication']),
            'publishViews' => $showTabsPane ? array_values(array_filter(
                array_map(static fn (string $view): ?array => SpaceTabs::allows($spaceTabs, $view) ? [
                    'value' => $view,
                    'label' => __(SpaceTabs::CATALOGUE[$view][1]),
                ] : null, ViewPreference::VIEWS)
            )) : [],
            'palette' => array_map(static fn (string $key, string $hex): array => [
                'hex' => $hex,
                'label' => __('app.colour_' . $key),
            ], array_keys(SpaceColours::CHOICES), array_values(SpaceColours::CHOICES)),
            'defaultColour' => SpaceColours::FALLBACK,
            'caps' => [
                'sectionName' => 120,
                'labelName' => 60,
                'fieldName' => 60,
                'choiceLabel' => 60,
                'publishTitle' => PublishedSpace::TITLE_MAX,
                'description' => TaskSpaceService::MAX_SECTION_DESCRIPTION,
            ],
            'text' => $this->settingsText($space),
        ];
    }

    /**
     * A colour column, re-validated the same way every surviving Blade
     * partial does before it lands in a `style` attribute — the props JSON is
     * no safer a place for an un-checked value than the HTML was.
     *
     * ⚠️ THREE STATES, NOT TWO — see `ColourValue` in the props contract.
     * `$hasNone` says whether THIS CONTROL offers a "none" state at all:
     * `true` for a section (a section can be left uncoloured), `false` for a
     * label (a label is never blank, so `colored` is always reported `null`).
     *
     * @param string|null $stored
     * @param bool $hasNone
     * @return array{hex: string, colored: bool|null}
     */
    private static function colourValue(?string $stored, bool $hasNone): array
    {
        $hex = $stored !== null && preg_match('/^#[0-9a-fA-F]{6}$/', $stored) === 1 ? $stored : null;

        return [
            'hex' => $hex ?? SpaceColours::FALLBACK,
            'colored' => $hasNone ? $hex !== null : null,
        ];
    }

    /**
     * The Share pane's own shape, from {@see SpacePublishController::payload()}.
     *
     * ⚠️ `seen` IS BUILT HERE, ONCE, AND `lastViewedAt` NEVER LEAVES THE
     * SERVER. {@see SpacePublishController::payload()} is the only builder of
     * the raw shape; this is the only place that turns it into the sentence
     * body `:560-566` prints.
     *
     * @param array<string, mixed>|null $publication
     * @return array<string, mixed>|null
     */
    private static function publicationProp(?array $publication): ?array
    {
        if ($publication === null) {
            return null;
        }

        return [
            'url' => $publication['url'],
            'view' => $publication['view'],
            'title' => $publication['title'] ?? '',
            'showAssignees' => $publication['showAssignees'],
            'showCompleted' => $publication['showCompleted'],
            'locked' => $publication['locked'],
            'seen' => $publication['lastViewedAt'] === null
                ? __('app.publish_never_seen')
                : __('app.publish_last_seen', ['when' => inReaderZone($publication['lastViewedAt'])]),
        ];
    }

    /**
     * Every finished sentence this screen draws, grouped by the pane that
     * reads it. {@see dev-docs handbook / the props contract §2.2} for the
     * `file:line` this table was built from.
     *
     * @param Space $space
     * @return array<string, mixed>
     */
    private function settingsText(Space $space): array
    {
        return [
            'page' => [
                'settings' => __('app.settings'),
                'back' => __('app.space'),
            ],
            'sections' => [
                'heading' => __('app.sections'),
                'hint' => __('app.sections_hint'),
                'moveUp' => __('app.move_up'),
                'moveDown' => __('app.move_down'),
                'colour' => __('app.colour'),
                'nameLabel' => __('app.section_name'),
                'doneChip' => __('app.done_section'),
                'toggleDone' => __('app.toggle_done_section'),
                'deleteHint' => __('app.delete_section_hint'),
                'delete' => __('app.delete'),
                'empty' => __('app.no_sections'),
                'newPlaceholder' => __('app.new_section'),
                'add' => __('app.add'),
                'note' => [
                    'open' => __('app.js.section_description'),
                    'add' => __('app.js.section_add_description'),
                    'placeholder' => __('app.js.section_description_placeholder'),
                ],
            ],
            'labels' => [
                'heading' => __('app.labels'),
                'hint' => __('app.labels_hint'),
                'colour' => __('app.colour'),
                'nameLabel' => __('app.labels'),
                'orgWide' => __('app.label_org_wide'),
                'empty' => __('app.no_labels'),
                'newPlaceholder' => __('app.new_label'),
                // ⚠️ EVERY PANE KEEPS ITS OWN COPY of `app.delete` and
                // `app.add`. A pane's Tier A component is handed `text.<pane>`
                // and nothing else, so reaching for `text.sections.delete`
                // from LabelsPane is not something it can do.
                'delete' => __('app.delete'),
                'add' => __('app.add'),
            ],
            'fields' => [
                'heading' => __('app.custom_fields'),
                'hint' => __('app.custom_fields_hint'),
                'templatesHint' => __('app.field_templates_hint'),
                'nameLabel' => __('app.field_name'),
                'namePlaceholder' => __('app.field_name'),
                'typeLabel' => __('app.field_type'),
                'empty' => __('app.no_fields'),
                'choicesLabel' => __('app.field_choices'),
                'colour' => __('app.colour'),
                'addChoice' => __('app.add_choice'),
                'clearColour' => __('app.choice_clear_colour'),
                'delete' => __('app.delete'),
                'add' => __('app.add'),
            ],
            'colour' => [
                'custom' => __('app.colour_custom'),
                'dialog' => __('app.colour'),
            ],
            'viewTabs' => [
                'heading' => __('app.tabs'),
                'hint' => __('app.tabs_hint'),
                'offHint' => __('app.tabs_off_hint'),
                'alwaysShown' => __('app.tab_always_shown'),
                'toggle' => __('app.tab_toggle'),
            ],
            'share' => [
                'heading' => __('app.publish_tab'),
                'hint' => __('app.publish_hint'),
                'securityNote' => __('app.publish_security_note'),
                'addressLabel' => __('app.publish_address'),
                'copy' => __('app.feed_copy'),
                'open' => __('app.publish_open'),
                'viewLabel' => __('app.publish_view_label'),
                'viewHint' => __('app.publish_view_hint'),
                'titleLabel' => __('app.publish_title_label'),
                'titleHint' => __('app.publish_title_hint'),
                'titlePlaceholder' => (string) $space->name,
                'showAssignees' => __('app.publish_show_assignees'),
                'showAssigneesHint' => __('app.publish_show_assignees_hint'),
                'showCompleted' => __('app.publish_show_completed'),
                'passphraseLabel' => __('app.publish_passphrase_label'),
                'passphrasePlaceholder' => __('app.publish_passphrase_placeholder'),
                'lockedOn' => __('app.publish_locked_on'),
                'lockedOff' => __('app.publish_locked_off'),
                'passphraseClear' => __('app.publish_passphrase_clear'),
                'publishDo' => __('app.publish_do'),
                // F2 — the surviving Blade partial calls the untranslated
                // `__('Save')`; this port uses the real key.
                'saveLabel' => __('app.publish_save'),
                'dangerZone' => __('app.publish_danger_zone'),
                'regenerateHint' => __('app.publish_regenerate_hint'),
                'regenerate' => __('app.feed_regenerate'),
                'regenerateConfirm' => __('app.publish_regenerate_confirm'),
                // ⚠️ THE DIALOG'S OWN BUTTON SAYS MORE THAN THE PANE'S DOES.
                // `space-publish.js:248` confirms with `app.js.publish_regenerate`
                // ("Re-issue the address") / `app.js.publish_revoke`, not with the
                // pane's short `feed_regenerate` ("Re-issue") — a confirm button
                // has to name the act on its own, away from the heading.
                'regenerateGo' => __('app.js.publish_regenerate'),
                'revokeGo' => __('app.js.publish_revoke'),
                'revoke' => __('app.publish_revoke'),
                'revokeConfirm' => __('app.publish_revoke_confirm'),
                'saved' => __('app.js.publish_saved'),
                'regenerated' => __('app.js.publish_regenerated'),
                'revoked' => __('app.js.publish_revoked'),
                'copied' => __('app.js.feed_copied'),
                'copyFailed' => __('app.js.feed_copy_failed'),
                'neverSeen' => __('app.publish_never_seen'),
            ],
            'space' => [
                'heading' => __('app.space'),
                'hint' => __('app.space_hint'),
                'dangerZone' => __('app.danger_zone'),
                'archiveHint' => __('app.archive_hint'),
                'restore' => __('app.restore'),
                'archive' => __('app.archive'),
                'delete' => __('app.delete'),
                'duplicate' => __('app.duplicate_space'),
                'saveAsTemplate' => __('app.save_as_template'),
                'copyName' => __('app.copy_of', ['title' => (string) $space->name]),
                'copyAccess' => __('app.copy_space_access'),
                'duplicateGo' => __('app.duplicate_space_go'),
                'saveTemplateGo' => __('app.save_template_go'),
                'templateName' => __('app.template_name'),
                'templateDescription' => __('app.description'),
                'templateSaved' => __('app.js.space_template_saved'),
                'cancel' => __('app.space_create_cancel'),
                'parts' => [
                    'sections' => __('app.sections'),
                    'labels' => __('app.labels'),
                    'fields' => __('app.custom_fields'),
                    'saved_views' => __('app.saved_views'),
                    'tabs' => __('app.tabs'),
                ],
            ],
            'confirm' => [
                'go' => __('app.js.delete_go'),
                'section' => __('app.js.delete_section_confirm'),
                'sectionCost' => __('app.js.delete_section_cost'),
                'label' => __('app.js.delete_label_confirm'),
                'labelCost' => __('app.js.delete_label_cost'),
                'field' => __('app.js.delete_field_confirm'),
                'fieldCost' => __('app.js.delete_field_cost'),
                'space' => __('app.js.delete_space_confirm'),
                'spaceBody' => __('app.js.delete_space_body'),
                'choicesGone' => __('app.js.choices_gone_confirm'),
                'choicesGoneBody' => __('app.js.choices_gone_body'),
                'choicesGoneGo' => __('app.js.choices_gone_go'),
            ],
            'warn' => [
                'needsChoices' => __('app.js.select_needs_choices'),
                'saveFailed' => __('app.js.save_failed'),
            ],
        ];
    }

    /**
     * How this board is published, for the Share pane.
     *
     * ⚠️ ASKED ONLY WHERE THE PANE IS DRAWN. The service refuses an editor and
     * refuses a personal board, and both refusals are exceptions — calling it
     * unconditionally would make this screen 500 for every editor who opened
     * Settings on a board they do not own.
     *
     * @param Space $space
     * @param int $adminId
     * @return array<string, mixed>|null
     */
    private function publication(Space $space, int $adminId): ?array
    {
        if ($space->isPersonal() || !$this->access()->canManageSpace((int) $space->id, $adminId)) {
            return null;
        }

        $published = app(SpacePublication::class)->forSpace((int) $space->id, $adminId);

        return $published === null ? null : SpacePublishController::payload($published);
    }

    // ⚠️ `assignableAdmins()` AND `grantableTeams()` WENT WITH
    // `space-access.blade.php`, THEIR ONLY CALLER. Both built options for that
    // fragment's two pickers; `SpaceMast::access()` (`'assignable'` and
    // `'grantableTeams'`) is where that data comes from now, fetched by
    // `AccessRoster.tsx` as a partial visit rather than built into this page's
    // own read — the same move `SpaceController::grantableTeams()` made when
    // page 5 crossed to React (2026-09-06), argued in that method's own
    // docblock before this one went the same way.

    // ------------------------------------------------------------ membership

    /**
     * POST /tasks/{space}/members
     *
     * @param MemberRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function addMember(MemberRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->addMember(
                $found,
                (int) $request->validated('admin_id'),
                (string) $request->validated('role'),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            // A personal space refuses every member. The screen does not offer
            // the control, so reaching this is a hand-made request — which is
            // exactly why the rule lives in the service and not in the view.
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/{space}/members/remove
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function removeMember(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->removeMember($found, $this->intValue($request->input('admin_id')), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/{space}/teams
     *
     * @param TeamGrantRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function grantTeam(TeamGrantRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->grantTeam(
                $found,
                (int) $request->validated('team_id'),
                (string) $request->validated('role'),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/{space}/teams/remove
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function revokeTeam(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->revokeTeam($found, $this->intValue($request->input('team_id')), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    // -------------------------------------------------------------- sections

    /**
     * POST /tasks/{space}/sections
     *
     * @param SectionRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function createSection(SectionRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $section = $this->spaces->createSection(
                $found,
                (string) $request->validated('name'),
                $this->adminId(),
                (bool) $request->validated('is_done_section'),
                // ⚠️ PASSED THROUGH UNTOUCHED, INCLUDING ITS ABSENCE. The
                // service normalises — a missing key, an empty string and a
                // non-string are all "no token", which is the one thing an
                // empty string must not become a valid one of.
                $request->validated('client_token')
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok(['section_id' => (int) $section->id]);
    }

    /**
     * POST /tasks/sections/{section}/update
     *
     * @param SectionRequest $request
     * @param int $section
     * @return JsonResponse
     */
    public function updateSection(SectionRequest $request, int $section): JsonResponse
    {
        $found = $this->findSectionOr404($section);

        try {
            $this->spaces->updateSection($found, $request->validated(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/sections/{section}/limit
     *
     * ⚠️ ITS OWN ROUTE, not a key on `sections/{section}/update`. Renaming a
     * column and saying how many cards it is meant to hold are different acts,
     * and the shared SectionRequest has `name` required because it also creates
     * — so folding them together would make every limit change post a name it
     * did not mean to change.
     *
     * ⚠️ IT ANSWERS WITH THE STORED LIMIT rather than with `ok()`. The value
     * the service kept may not be the one that was asked for — nought and
     * anything under it become "no limit" — and the column head has to draw
     * what was STORED or it will say something the next reload contradicts.
     *
     * @param SectionLimitRequest $request
     * @param int $section
     * @return JsonResponse
     */
    public function setSectionLimit(SectionLimitRequest $request, int $section): JsonResponse
    {
        $found = $this->findSectionOr404($section);

        try {
            $saved = $this->spaces->setSectionLimit($found, $request->limit(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok(['limit' => $saved->wip_limit === null ? null : (int) $saved->wip_limit]);
    }

    /**
     * POST /tasks/sections/{section}/description
     *
     * ⚠️ ITS OWN ROUTE, for the reason {@see setSectionLimit()} above gives
     * about the limit and this codebase has now made twice: the shared
     * SectionRequest has `name` required because it also creates, so a
     * description saved through `sections/{section}/update` would post a name
     * it did not mean to change — a rename race between two readers, one
     * typing in the heading and one writing underneath it.
     *
     * ⚠️ IT ANSWERS WITH THE STORED DESCRIPTION rather than with `ok()`, the
     * same rule for the same reason: what the service kept is not always what
     * was asked for — it trims, and an emptied box is stored as no description
     * at all — and three views have to draw what was STORED or the next reload
     * contradicts them.
     *
     * @param SectionDescriptionRequest $request
     * @param int $section
     * @return JsonResponse
     */
    public function setSectionDescription(SectionDescriptionRequest $request, int $section): JsonResponse
    {
        $found = $this->findSectionOr404($section);

        try {
            $saved = $this->spaces->setSectionDescription($found, $request->description(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok(['description' => $saved->description === null ? '' : (string) $saved->description]);
    }

    /**
     * POST /tasks/sections/{section}/colour
     *
     * ⚠️ ITS OWN ROUTE, the third time this argument has been made here — see
     * {@see setSectionLimit()}, which made it first about the limit.
     *
     * ⚠️ IT ANSWERS WITH THE STORED COLOUR rather than with `ok()`, for the
     * reason the other two do: what the service kept is not always what was
     * asked for — anything the palette does not offer is stored as no colour at
     * all — and four views have to draw what was STORED or the next reload
     * contradicts them.
     *
     * @param SectionColourRequest $request
     * @param int $section
     * @return JsonResponse
     */
    public function setSectionColour(SectionColourRequest $request, int $section): JsonResponse
    {
        $found = $this->findSectionOr404($section);

        try {
            $saved = $this->spaces->setSectionColour($found, $request->colour(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok(['color' => $saved->color === null ? '' : (string) $saved->color]);
    }

    /**
     * POST /tasks/{space}/sections/reorder
     *
     * @param ReorderSectionsRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function reorderSections(ReorderSectionsRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $this->spaces->reorderSections(
                $found,
                array_map('intval', (array) $request->validated('section_ids')),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/sections/{section}/duplicate
     *
     * ⚠️ TWO BOARDS, TWO 404s. The section is resolved through the scope that
     * makes an invisible board a 404 rather than a 403, and so is the target —
     * `target_space_id` is a number a reader typed into a request, and
     * answering "you may not write there" about a board they cannot see would
     * confirm it exists.
     *
     * ⚠️ A NAMED NEW BOARD BEATS A PICKED ONE. The two answers are the same
     * question — where does this go — and a client that leaves the picker's
     * value in the payload beside a typed name has still said exactly one
     * thing. There is no board to resolve on that path and so no 404: the
     * reader is not asking about a board that might or might not exist.
     *
     * @param DuplicateSectionRequest $request
     * @param int $section
     * @return JsonResponse
     */
    public function duplicateSection(DuplicateSectionRequest $request, int $section): JsonResponse
    {
        $found = $this->findSectionOr404($section);
        $newSpace = trim((string) ($request->validated('new_space_name') ?? ''));

        // ⚠️ READ ONCE, FOR BOTH BRANCHES. The two calls differ only in where
        // the copy goes; spelling the other five answers out twice is how one
        // arm ends up with a default, a cast or a key the other does not have,
        // and a copy that behaves differently depending on whether the reader
        // picked a board or typed a name.
        $answers = [
            (string) $request->validated('name'),
            (bool) ($request->validated('copy_tasks') ?? true),
            (array) ($request->validated('details') ?? []),
            $request->validated('shift_to'),
            $this->adminId(),
        ];

        try {
            $copy = $newSpace !== ''
                ? $this->duplicator->duplicateIntoNewSpace($found, $newSpace, ...$answers)
                : $this->duplicator->duplicate($found, $this->targetSpace($request, $found), ...$answers);
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            // ⚠️ EVERY COPIED ROW GOES THROUGH TaskService::createForSystem(),
            // which is this product's own source of rule violations — so this
            // endpoint can meet one, and without this clause it met it as a
            // bare 500 with nothing in the dialog to say what was refused. The
            // transaction has already rolled back either way; what was missing
            // was the sentence, which every other endpoint that calls into a
            // service hands back the same way.
            return $this->ruleBroken($e);
        }

        return $this->ok([
            'section_id' => (int) $copy->id,
            // ⚠️ READ OFF THE COPY, not off a board this method resolved. On
            // the new-board path there was nothing to resolve — the id the
            // caller needs did not exist when the request arrived. The caller
            // has no other way to learn where the copy went, and the list only
            // reloads itself when it landed on the board being shown.
            'space_id' => (int) $copy->space_id,
        ]);
    }

    /**
     * The existing board a copy was picked for, or the section's own.
     *
     * @param DuplicateSectionRequest $request
     * @param Section $section
     * @return Space
     */
    private function targetSpace(DuplicateSectionRequest $request, Section $section): Space
    {
        $targetId = $request->validated('target_space_id');

        return $this->findSpaceOr404(
            $targetId === null ? (int) $section->space_id : (int) $targetId
        );
    }

    /**
     * POST /tasks/sections/{section}/delete
     *
     * @param int $section
     * @return JsonResponse
     */
    public function deleteSection(int $section): JsonResponse
    {
        $found = $this->findSectionOr404($section);

        try {
            $this->spaces->deleteSection($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    // ---------------------------------------------------------------- labels

    /**
     * POST /tasks/{space}/labels
     *
     * @param LabelRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function createLabel(LabelRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $label = $this->spaces->createLabel(
                $found,
                (string) $request->validated('name'),
                $request->validated('color'),
                $this->adminId(),
                // ⚠️ PASSED THROUGH UNTOUCHED, INCLUDING ITS ABSENCE — see
                // createSection()'s identical line above.
                $request->validated('client_token')
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['label_id' => (int) $label->id]);
    }

    /**
     * POST /tasks/labels/{label}/update
     *
     * Renaming and recolouring, which had no endpoint at all: a label typed
     * wrong could only be deleted — taking it off every task carrying it — and
     * made again.
     *
     * @param LabelRequest $request
     * @param int $label
     * @return JsonResponse
     */
    public function updateLabel(LabelRequest $request, int $label): JsonResponse
    {
        $found = Label::find($label);

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        // An org-wide label has no space to check against, so the service's
        // module-level gate is the whole rule there — the same split delete
        // makes, and the reason this is not one branch fewer. Its write still
        // follows the row: without `actIn()` a bearer write (or a session in
        // another workspace) fails RLS's WITH CHECK.
        if ($found->space_id !== null) {
            $this->findSpaceOr404((int) $found->space_id);
        } else {
            TenantContext::actIn((int) $found->tenant_id);
        }

        try {
            $this->spaces->updateLabel(
                $found,
                (string) $request->validated('name'),
                $request->validated('color'),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/labels/{label}/delete
     *
     * @param int $label
     * @return JsonResponse
     */
    public function deleteLabel(int $label): JsonResponse
    {
        $found = Label::find($label);

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        // An org-wide label has no space to check against, so the service's
        // module-level gate is the whole rule there; the write follows the row.
        if ($found->space_id !== null) {
            $this->findSpaceOr404((int) $found->space_id);
        } else {
            TenantContext::actIn((int) $found->tenant_id);
        }

        try {
            $this->spaces->deleteLabel($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    // ---------------------------------------------------------- custom fields

    /**
     * POST /tasks/{space}/fields
     *
     * @param FieldDefinitionRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function createField(FieldDefinitionRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $field = $this->fields->create($found, $request->validated(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['field_id' => (int) $field->id]);
    }

    /**
     * POST /tasks/{space}/fields/template
     *
     * ⚠️ WHAT IT CREATES IS AN ORDINARY FIELD. There is no template row and
     * nothing downstream branches on one — the reader may rename it and
     * re-list its choices a second later. The button exists because the
     * settings screen never said that the most common thing a board wants is
     * four lines in the choices box.
     *
     * @param FieldTemplateRequest $request
     * @param int $space
     * @return JsonResponse
     */
    public function addTemplateField(FieldTemplateRequest $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);

        try {
            $field = $this->fields->createFromTemplate(
                $found,
                (string) $request->validated()['template'],
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['field_id' => (int) $field->id]);
    }

    /**
     * POST /tasks/fields/{field}/update
     *
     * ⚠️ Renames and re-lists choices. It does NOT change the type: every
     * stored value was validated against the old one, and the service refuses
     * for that reason.
     *
     * @param FieldDefinitionRequest $request
     * @param int $field
     * @return JsonResponse
     */
    public function updateField(FieldDefinitionRequest $request, int $field): JsonResponse
    {
        $found = $this->findFieldOr404($field);

        try {
            $this->fields->update($found, $request->validated(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/fields/{field}/delete
     *
     * @param int $field
     * @return JsonResponse
     */
    public function deleteField(int $field): JsonResponse
    {
        $found = $this->findFieldOr404($field);

        try {
            $this->fields->delete($found, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/{space}/fields/reorder
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function reorderFields(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $ids = array_map('intval', (array) $request->input('field_ids', []));

        try {
            $this->fields->reorder($found, $ids, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * Which screens this board offers.
     *
     * POST /tasks/{space}/tabs
     *
     * ⚠️ THE WHOLE SET, NOT A TOGGLE — {@see SpaceTabs::set()} for why: the
     * order is part of the answer, so a per-tab endpoint would need a reorder
     * endpoint beside it and the two would race.
     *
     * ⚠️ AND THE OWNER'S ROLE, NOT THE EDITOR'S. Sections, labels and fields
     * are editor-level because they are how the work is FILED; this changes
     * which screens every other reader of the board is offered, without
     * touching a single task. It is the same right that renames the board and
     * decides who can see it.
     *
     * @param Request $request
     * @param int $space
     * @return JsonResponse
     */
    public function tabs(Request $request, int $space): JsonResponse
    {
        $found = $this->findSpaceOr404($space);
        $adminId = $this->adminId();

        // ⚠️ REFUSED HERE RATHER THAN IN THE SERVICE, and it is the one write
        // on this controller that is. SpaceTabs has no access dependency at
        // all — it is a resolver, like ViewPreference and ViewState beside it,
        // and giving it one to serve a single caller would make every render
        // path carry the access service to read a list of four strings.
        if (!$this->access()->canManageSpace((int) $found->id, $adminId)) {
            return $this->denied(
                TaskAccessDenied::needsRole((int) $found->id, $adminId, 'owner')
            );
        }

        // ⚠️ AND NOT ON A PERSONAL BOARD. It is reachable at two paths — /mine
        // through MyTasksController, and /{id} through SpaceController — and
        // only the second consults this setting, so a control here would work
        // on one path and silently not on the other. The board's own settings
        // screen draws no Views tab there for the same reason.
        if ($found->isPersonal()) {
            return $this->denied(
                TaskAccessDenied::needsRole((int) $found->id, $adminId, 'owner')
            );
        }

        $written = app(SpaceTabs::class)->set(
            (int) $found->id,
            array_values(array_filter(
                (array) $request->input('tabs', []),
                'is_string'
            )),
            $adminId
        );

        return $this->ok(['tabs' => $written]);
    }

    /**
     * A field in a space the admin may read, or a 404.
     *
     * @param int $fieldId
     * @return FieldDefinition
     * @throws NotFoundHttpException
     */
    private function findFieldOr404(int $fieldId): FieldDefinition
    {
        $field = FieldDefinition::find($fieldId);

        if ($field === null) {
            throw new NotFoundHttpException();
        }

        // Resolving the space through the scope is what makes a field in an
        // invisible space a 404 rather than a 403.
        $this->findSpaceOr404((int) $field->space_id);

        return $field;
    }

    /**
     * A section in a space the admin may read, or a 404.
     *
     * @param int $sectionId
     * @return Section
     * @throws NotFoundHttpException
     */
    private function findSectionOr404(int $sectionId): Section
    {
        $section = Section::find($sectionId);

        if ($section === null) {
            throw new NotFoundHttpException();
        }

        // Resolving the space through the scope is what makes a section in an
        // invisible space a 404 rather than a 403.
        $this->findSpaceOr404((int) $section->space_id);

        return $section;
    }
}
