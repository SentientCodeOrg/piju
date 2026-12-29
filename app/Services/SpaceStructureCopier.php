<?php

namespace App\Services;

use App\Models\FieldDefinition;
use App\Models\Label;
use App\Models\SavedView;
use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Ordering\RankOrder;
use Illuminate\Support\Facades\DB;

/**
 * Capture and apply a board's vocabulary — sections, space-scoped labels,
 * custom fields, saved views and optional tabs — with no tasks.
 *
 * Used by space duplicate and by space templates. Demand-driven seeding during
 * section duplication still lives on {@see SectionDuplicator}; that class
 * calls {@see defineLabel()} / {@see defineField()} so both paths create
 * vocabulary through the same service methods.
 *
 * @see dev-docs/2026-09-21-space-duplicate-and-templates.md
 * @package App\Services
 */
class SpaceStructureCopier
{
    /**
     * The parts a caller may ask for, and the only keys read off a snapshot.
     *
     * @var list<string>
     */
    public const PARTS = [
        'sections',
        'labels',
        'fields',
        'saved_views',
        'tabs',
    ];

    /**
     * @param TaskAccessService $access
     * @param TaskSpaceService $spaces
     * @param TaskFieldService $fields
     * @param TaskSavedViewService $views
     * @param SpaceTabs $tabs
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskSpaceService $spaces,
        private readonly TaskFieldService $fields,
        private readonly TaskSavedViewService $views,
        private readonly SpaceTabs $tabs
    ) {
    }

    /**
     * Snapshot the chosen parts of a live board.
     *
     * @param Space $source
     * @param list<string>|array<int, string> $parts Subset of {@see PARTS}; empty means all.
     * @return array{
     *     parts: list<string>,
     *     sections?: list<array<string, mixed>>,
     *     labels?: list<array<string, mixed>>,
     *     fields?: list<array<string, mixed>>,
     *     saved_views?: list<array<string, mixed>>,
     *     tabs?: array{configured: bool, tabs: list<string>}
     * }
     */
    public function capture(Space $source, array $parts = []): array
    {
        $wanted = $this->normaliseParts($parts);
        $snap = ['parts' => $wanted];

        if (in_array('sections', $wanted, true)) {
            $snap['sections'] = $this->captureSections((int) $source->id);
        }

        if (in_array('labels', $wanted, true)) {
            $snap['labels'] = $this->captureLabels((int) $source->id);
        }

        if (in_array('fields', $wanted, true)) {
            $snap['fields'] = $this->captureFields((int) $source->id);
        }

        if (in_array('saved_views', $wanted, true)) {
            $snap['saved_views'] = $this->captureViews((int) $source->id);
        }

        if (in_array('tabs', $wanted, true)) {
            $snap['tabs'] = $this->captureTabs((int) $source->id);
        }

        return $snap;
    }

    /**
     * Write a snapshot onto an empty board.
     *
     * ⚠️ THE TARGET MUST HAVE NO VOCABULARY YET. This does not merge; a board
     * that already has sections, space labels, fields, saved views or custom
     * tabs is refused rather than half-overwritten.
     *
     * @param Space $target
     * @param array<string, mixed> $snap From {@see capture()}.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function apply(Space $target, array $snap, int $actorId): void
    {
        if (!$this->access->canView((int) $target->id, $actorId)) {
            throw TaskAccessDenied::invisible((int) $target->id, $actorId);
        }

        if (!$this->access->canEdit((int) $target->id, $actorId)) {
            throw TaskAccessDenied::needsRole((int) $target->id, $actorId, SpaceMember::ROLE_EDITOR);
        }

        $this->assertEmpty($target);

        $wanted = $this->normaliseParts(is_array($snap['parts'] ?? null) ? $snap['parts'] : []);
        $sectionMap = [];
        $labelMap = [];
        $fieldMap = [];

        if (in_array('labels', $wanted, true) && is_array($snap['labels'] ?? null)) {
            $labelMap = $this->applyLabels($target, $snap['labels'], $actorId);
        }

        if (in_array('fields', $wanted, true) && is_array($snap['fields'] ?? null)) {
            $fieldMap = $this->applyFields($target, $snap['fields'], $actorId);
        }

        if (in_array('sections', $wanted, true) && is_array($snap['sections'] ?? null)) {
            $sectionMap = $this->applySections($target, $snap['sections'], $actorId);
        }

        if (in_array('tabs', $wanted, true) && is_array($snap['tabs'] ?? null)) {
            $this->applyTabs((int) $target->id, $snap['tabs'], $actorId);
        }

        if (in_array('saved_views', $wanted, true) && is_array($snap['saved_views'] ?? null)) {
            $this->applyViews(
                (int) $target->id,
                $snap['saved_views'],
                $actorId,
                $sectionMap,
                $labelMap,
                $fieldMap
            );
        }
    }

    /**
     * Define one space-scoped label on a board — the shared write path for
     * bulk apply and for {@see SectionDuplicator}'s on-demand seed.
     *
     * @param Space $target
     * @param string $name
     * @param string|null $color
     * @param int $actorId
     * @return Label|null Null when the create is refused (duplicate name, etc.).
     */
    public function defineLabel(Space $target, string $name, ?string $color, int $actorId): ?Label
    {
        try {
            return $this->spaces->createLabel($target, $name, $color, $actorId);
        } catch (TaskRuleViolation) {
            return null;
        }
    }

    /**
     * Define one custom field on a board from an existing definition.
     *
     * @param Space $target
     * @param FieldDefinition $source
     * @param int $actorId
     * @return FieldDefinition|null
     */
    public function defineField(Space $target, FieldDefinition $source, int $actorId): ?FieldDefinition
    {
        try {
            return $this->fields->create($target, [
                'name' => (string) $source->name,
                'type' => (string) $source->type,
                'template_key' => $source->template_key,
                'options' => $source->choicePairs(),
            ], $actorId);
        } catch (TaskRuleViolation) {
            return null;
        }
    }

    /**
     * @param list<string>|array<int, string> $parts
     * @return list<string>
     */
    private function normaliseParts(array $parts): array
    {
        if ($parts === []) {
            return self::PARTS;
        }

        $wanted = [];

        foreach ($parts as $part) {
            if (is_string($part) && in_array($part, self::PARTS, true) && !in_array($part, $wanted, true)) {
                $wanted[] = $part;
            }
        }

        return $wanted === [] ? self::PARTS : $wanted;
    }

    /**
     * @param Space $target
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertEmpty(Space $target): void
    {
        $spaceId = (int) $target->id;

        if (Section::where('space_id', $spaceId)->exists()) {
            throw TaskRuleViolation::spaceAlreadyHasStructure();
        }

        if (Label::where('space_id', $spaceId)->exists()) {
            throw TaskRuleViolation::spaceAlreadyHasStructure();
        }

        if (FieldDefinition::where('space_id', $spaceId)->exists()) {
            throw TaskRuleViolation::spaceAlreadyHasStructure();
        }

        if (SavedView::where('space_id', $spaceId)->exists()) {
            throw TaskRuleViolation::spaceAlreadyHasStructure();
        }

        if (DB::table('space_tabs')->where('space_id', $spaceId)->exists()) {
            throw TaskRuleViolation::spaceAlreadyHasStructure();
        }
    }

    /**
     * @param int $spaceId
     * @return list<array<string, mixed>>
     */
    private function captureSections(int $spaceId): array
    {
        $rows = Section::where('space_id', $spaceId)->get()->all();
        usort(
            $rows,
            static fn (Section $a, Section $b): int => RankOrder::compare(
                $a->rank === null ? null : (string) $a->rank,
                $b->rank === null ? null : (string) $b->rank
            )
        );

        $out = [];

        foreach ($rows as $section) {
            $out[] = [
                'id' => (int) $section->id,
                'name' => (string) $section->name,
                'description' => $section->description,
                'color' => $section->color,
                'rank' => (string) ($section->rank ?? ''),
                'wip_limit' => $section->wip_limit === null ? null : (int) $section->wip_limit,
                'is_done_section' => (bool) $section->is_done_section,
            ];
        }

        return $out;
    }

    /**
     * @param int $spaceId
     * @return list<array<string, mixed>>
     */
    private function captureLabels(int $spaceId): array
    {
        // Space-scoped only — org-wide labels (space_id NULL) stay workspace vocabulary.
        return Label::where('space_id', $spaceId)
            ->orderBy('id')
            ->get()
            ->map(static fn (Label $label): array => [
                'id' => (int) $label->id,
                'name' => (string) $label->name,
                'color' => $label->color === null ? null : (string) $label->color,
            ])
            ->all();
    }

    /**
     * @param int $spaceId
     * @return list<array<string, mixed>>
     */
    private function captureFields(int $spaceId): array
    {
        $rows = FieldDefinition::where('space_id', $spaceId)->get()->all();
        usort(
            $rows,
            static fn (FieldDefinition $a, FieldDefinition $b): int => RankOrder::compare(
                $a->rank === null ? null : (string) $a->rank,
                $b->rank === null ? null : (string) $b->rank
            )
        );

        $out = [];

        foreach ($rows as $field) {
            $out[] = [
                'id' => (int) $field->id,
                'name' => (string) $field->name,
                'type' => (string) $field->type,
                'template_key' => $field->template_key,
                'options' => $field->choicePairs(),
                'rank' => (string) ($field->rank ?? ''),
            ];
        }

        return $out;
    }

    /**
     * @param int $spaceId
     * @return list<array<string, mixed>>
     */
    private function captureViews(int $spaceId): array
    {
        return SavedView::where('space_id', $spaceId)
            ->orderBy('id')
            ->get()
            ->map(static fn (SavedView $view): array => [
                'name' => (string) $view->name,
                'view' => (string) $view->view,
                'scope' => $view->scope,
                'state' => (string) $view->state,
                'is_default' => (bool) $view->is_default,
            ])
            ->all();
    }

    /**
     * @param int $spaceId
     * @return array{configured: bool, tabs: list<string>}
     */
    private function captureTabs(int $spaceId): array
    {
        $configured = DB::table('space_tabs')->where('space_id', $spaceId)->exists();

        return [
            'configured' => $configured,
            // forSpace() answers defaults when unconfigured — stored so a
            // reader of the snapshot sees what the board would offer either way.
            'tabs' => $this->tabs->forSpace($spaceId),
        ];
    }

    /**
     * @param Space $target
     * @param list<array<string, mixed>> $rows
     * @param int $actorId
     * @return array<int, int> old id => new id
     */
    private function applyLabels(Space $target, array $rows, int $actorId): array
    {
        $map = [];

        foreach ($rows as $row) {
            if (!is_array($row)) {
                continue;
            }

            $made = $this->defineLabel(
                $target,
                (string) ($row['name'] ?? ''),
                isset($row['color']) ? (string) $row['color'] : null,
                $actorId
            );

            if ($made === null) {
                continue;
            }

            $old = (int) ($row['id'] ?? 0);

            if ($old > 0) {
                $map[$old] = (int) $made->id;
            }
        }

        return $map;
    }

    /**
     * @param Space $target
     * @param list<array<string, mixed>> $rows
     * @param int $actorId
     * @return array<int, int>
     */
    private function applyFields(Space $target, array $rows, int $actorId): array
    {
        $map = [];
        $seededOrder = [];

        // Snapshot order is source rank order — create in that sequence, then
        // reseat so ranks are a fresh contiguous run (same as SectionDuplicator).
        foreach ($rows as $row) {
            if (!is_array($row)) {
                continue;
            }

            try {
                $made = $this->fields->create($target, [
                    'name' => (string) ($row['name'] ?? ''),
                    'type' => (string) ($row['type'] ?? FieldDefinition::TYPE_TEXT),
                    'template_key' => $row['template_key'] ?? null,
                    'options' => is_array($row['options'] ?? null) ? $row['options'] : [],
                ], $actorId);
            } catch (TaskRuleViolation) {
                continue;
            }

            $old = (int) ($row['id'] ?? 0);

            if ($old > 0) {
                $map[$old] = (int) $made->id;
            }

            $seededOrder[(int) $made->id] = (string) ($row['rank'] ?? '');
        }

        if ($seededOrder !== []) {
            uasort($seededOrder, static fn (string $a, string $b): int => RankOrder::compare($a, $b));
            $this->fields->reorder($target, array_keys($seededOrder), $actorId);
        }

        return $map;
    }

    /**
     * @param Space $target
     * @param list<array<string, mixed>> $rows
     * @param int $actorId
     * @return array<int, int>
     */
    private function applySections(Space $target, array $rows, int $actorId): array
    {
        $map = [];

        foreach ($rows as $row) {
            if (!is_array($row)) {
                continue;
            }

            $section = $this->spaces->createSection(
                $target,
                (string) ($row['name'] ?? ''),
                $actorId,
                (bool) ($row['is_done_section'] ?? false)
            );

            if (($row['description'] ?? null) !== null && (string) $row['description'] !== '') {
                $this->spaces->setSectionDescription($section, (string) $row['description'], $actorId);
            }

            if (($row['color'] ?? null) !== null && (string) $row['color'] !== '') {
                $this->spaces->setSectionColour($section, (string) $row['color'], $actorId);
            }

            if (array_key_exists('wip_limit', $row)) {
                $limit = $row['wip_limit'];
                $this->spaces->setSectionLimit(
                    $section,
                    $limit === null ? null : (int) $limit,
                    $actorId
                );
            }

            $old = (int) ($row['id'] ?? 0);

            if ($old > 0) {
                $map[$old] = (int) $section->id;
            }
        }

        return $map;
    }

    /**
     * @param int $spaceId
     * @param array{configured?: bool, tabs?: list<string>} $tabs
     * @param int $actorId
     * @return void
     */
    private function applyTabs(int $spaceId, array $tabs, int $actorId): void
    {
        // Unconfigured source → leave the target at defaults (no rows).
        if (!($tabs['configured'] ?? false)) {
            return;
        }

        $wanted = is_array($tabs['tabs'] ?? null) ? $tabs['tabs'] : [];
        $this->tabs->set($spaceId, $wanted, $actorId);
    }

    /**
     * @param int $spaceId
     * @param list<array<string, mixed>> $rows
     * @param int $actorId
     * @param array<int, int> $sectionMap
     * @param array<int, int> $labelMap
     * @param array<int, int> $fieldMap
     * @return void
     */
    private function applyViews(
        int $spaceId,
        array $rows,
        int $actorId,
        array $sectionMap,
        array $labelMap,
        array $fieldMap
    ): void {
        foreach ($rows as $row) {
            if (!is_array($row)) {
                continue;
            }

            $state = $this->remapViewState(
                (string) ($row['state'] ?? ''),
                $sectionMap,
                $labelMap,
                $fieldMap
            );

            if ($state === null) {
                continue;
            }

            try {
                $this->views->create(
                    $spaceId,
                    $actorId,
                    (string) ($row['name'] ?? ''),
                    (string) ($row['view'] ?? 'board'),
                    $state,
                    (bool) ($row['is_default'] ?? false),
                    isset($row['scope']) ? (string) $row['scope'] : null
                );
            } catch (TaskRuleViolation) {
                // Name taken / ceiling — drop rather than fail the whole apply.
            }
        }
    }

    /**
     * Remap board-structure ids in a saved-view state string.
     *
     * Returns null when a referenced label or field id cannot be remapped —
     * the view is dropped rather than inventing filters.
     *
     * @param string $state Canonical query string from ViewState.
     * @param array<int, int> $sectionMap Unused today (no section id in ViewState) — kept for the contract.
     * @param array<int, int> $labelMap
     * @param array<int, int> $fieldMap
     * @return array<string, string>|null Params for TaskSavedViewService::create, or null to drop.
     */
    private function remapViewState(
        string $state,
        array $sectionMap,
        array $labelMap,
        array $fieldMap
    ): ?array {
        unset($sectionMap); // no section ids in ViewState::PARAMS yet

        parse_str($state, $parsed);

        if (!is_array($parsed)) {
            return [];
        }

        $out = [];

        foreach ($parsed as $key => $value) {
            if (!is_string($key) || (!is_string($value) && !is_int($value))) {
                continue;
            }

            $value = (string) $value;

            if ($key === 'label' && ctype_digit($value) && (int) $value > 0) {
                $oldId = (int) $value;
                $mapped = $labelMap[$oldId] ?? null;

                if ($mapped !== null) {
                    $out[$key] = (string) $mapped;
                    continue;
                }

                // Org-wide labels travel as themselves — they were never in the
                // snapshot's label map. Only drop a space-scoped id that did not
                // remap (or a label that no longer exists).
                $label = Label::find($oldId);

                if ($label !== null && $label->space_id === null) {
                    $out[$key] = $value;
                    continue;
                }

                return null;
            }

            if ($key === 'field' && ctype_digit($value) && (int) $value > 0) {
                $mapped = $fieldMap[(int) $value] ?? null;

                if ($mapped === null) {
                    return null;
                }

                $out[$key] = (string) $mapped;
                continue;
            }

            if ($key === 'sort' || $key === 'group') {
                $remapped = $this->remapFieldKeyedValue($value, $fieldMap);

                if ($remapped === null) {
                    return null;
                }

                $out[$key] = $remapped;
                continue;
            }

            $out[$key] = $value;
        }

        return $out;
    }

    /**
     * Remap `field.<id>` tokens inside a sort or group value.
     *
     * @param string $value
     * @param array<int, int> $fieldMap
     * @return string|null
     */
    private function remapFieldKeyedValue(string $value, array $fieldMap): ?string
    {
        $tokens = explode(',', $value);
        $out = [];

        foreach ($tokens as $token) {
            $token = trim($token);

            if ($token === '') {
                continue;
            }

            $direction = '';
            $key = $token;

            if (str_contains($token, ':')) {
                [$key, $dir] = explode(':', $token, 2);
                $direction = ':' . $dir;
            }

            $fieldId = TaskSort::fieldIdOf($key);

            if ($fieldId !== null) {
                $mapped = $fieldMap[$fieldId] ?? null;

                if ($mapped === null) {
                    return null;
                }

                $key = TaskSort::fieldKey($mapped);
            }

            $out[] = $key . $direction;
        }

        return implode(',', $out);
    }
}
