<?php

namespace App\Services;

use App\Models\Space;
use App\Models\SpaceTemplate;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Workspace-scoped board vocabulary snapshots — save, list, rename, delete,
 * and apply onto a brand-new empty board.
 *
 * @see \App\Services\SpaceStructureCopier
 * @see dev-docs/2026-09-21-space-duplicate-and-templates.md
 * @package App\Services
 */
class SpaceTemplateService
{
    /**
     * @param TaskAccessService $access
     * @param SpaceStructureCopier $copier
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly SpaceStructureCopier $copier
    ) {
    }

    /**
     * Snapshot a live board into a workspace template.
     *
     * @param Space $source
     * @param string $name
     * @param string|null $description
     * @param list<string>|array<int, string> $parts
     * @param int $actorId
     * @return SpaceTemplate
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function save(
        Space $source,
        string $name,
        ?string $description,
        array $parts,
        int $actorId
    ): SpaceTemplate {
        if (!$this->access->canView((int) $source->id, $actorId)) {
            throw TaskAccessDenied::invisible((int) $source->id, $actorId);
        }

        if (!$this->access->canManageSpace((int) $source->id, $actorId)) {
            throw TaskAccessDenied::needsRole(
                (int) $source->id,
                $actorId,
                \App\Models\SpaceMember::ROLE_OWNER
            );
        }

        if ($source->isPersonal()) {
            throw TaskRuleViolation::personalSpaceCannotSeedStructure();
        }

        if ($source->isDemo()) {
            throw TaskRuleViolation::demoSpaceCannotSeedStructure();
        }

        $snap = $this->copier->capture($source, $parts);
        $now = now();

        TenantContext::actIn((int) $source->tenant_id);

        $id = (int) DB::table('space_templates')->insertGetId([
            'name' => mb_substr(trim($name), 0, 160),
            'description' => $description === null || trim($description) === ''
                ? null
                : trim($description),
            'payload' => json_encode($snap, JSON_THROW_ON_ERROR),
            'parts' => json_encode($snap['parts'], JSON_THROW_ON_ERROR),
            'source_space_id' => (int) $source->id,
            'created_by' => $actorId,
            'updated_by' => $actorId,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        return SpaceTemplate::findOrFail($id);
    }

    /**
     * Templates for one workspace, or every workspace the reader can see.
     *
     * @param int|null $tenantId Null = all tenants under the current RLS set (Spaces "All workspaces").
     * @param int $actorId Reader — drives per-row `can_manage` (creator or workspace admin).
     * @param array<int, string> $workspaceNames id => name; when non-empty, each row carries `workspace_id`/`workspace` and the list is ordered by those names.
     * @return Collection<int, array{id: int, name: string, description: ?string, parts: list<string>, can_manage: bool, workspace_id?: int, workspace?: string}>
     */
    public function listForWorkspace(?int $tenantId, int $actorId, array $workspaceNames = []): Collection
    {
        $rows = SpaceTemplate::query()
            ->when($tenantId !== null, static fn ($q) => $q->where('tenant_id', $tenantId))
            ->orderBy('name')
            ->get(['id', 'tenant_id', 'name', 'description', 'parts', 'created_by']);

        if ($workspaceNames !== []) {
            $rows = $rows
                ->sortBy([
                    static fn (SpaceTemplate $row): string => mb_strtolower($workspaceNames[(int) $row->tenant_id] ?? ''),
                    static fn (SpaceTemplate $row): string => mb_strtolower((string) $row->name),
                ])
                ->values();
        }

        $adminOf = [];

        return $rows->map(function (SpaceTemplate $row) use ($actorId, $workspaceNames, &$adminOf): array {
            $tid = (int) $row->tenant_id;

            if (!array_key_exists($tid, $adminOf)) {
                $adminOf[$tid] = TenantRole::isAdminOf($tid, $actorId);
            }

            $out = [
                'id' => (int) $row->id,
                'name' => (string) $row->name,
                'description' => $row->description,
                'parts' => is_array($row->parts) ? array_values($row->parts) : [],
                'can_manage' => $adminOf[$tid] || (int) $row->created_by === $actorId,
            ];

            if ($workspaceNames !== []) {
                $out['workspace_id'] = $tid;
                $out['workspace'] = $workspaceNames[$tid] ?? __('app.workspace');
            }

            return $out;
        });
    }

    /**
     * Rename / update description. Creator or workspace admin.
     *
     * @param SpaceTemplate $template
     * @param string|null $name
     * @param string|null $description
     * @param int $actorId
     * @return SpaceTemplate
     * @throws TaskRuleViolation
     */
    public function update(
        SpaceTemplate $template,
        ?string $name,
        ?string $description,
        int $actorId
    ): SpaceTemplate {
        $this->assertMayManage($template, $actorId);

        if ($name !== null) {
            $trimmed = trim($name);

            if ($trimmed !== '') {
                $template->name = mb_substr($trimmed, 0, 160);
            }
        }

        if ($description !== null) {
            $template->description = trim($description) === '' ? null : trim($description);
        }

        $template->updated_by = $actorId;
        $template->updated_at = now();
        $template->save();

        return $template;
    }

    /**
     * @param SpaceTemplate $template
     * @param int $actorId
     * @return void
     * @throws TaskRuleViolation
     */
    public function destroy(SpaceTemplate $template, int $actorId): void
    {
        $this->assertMayManage($template, $actorId);
        $template->delete();
    }

    /**
     * Seed an empty new board from a template in the same workspace.
     *
     * @param Space $newSpace
     * @param int $templateId
     * @param int $actorId
     * @return void
     * @throws TaskRuleViolation
     * @throws TaskAccessDenied
     */
    public function applyOnCreate(Space $newSpace, int $templateId, int $actorId): void
    {
        $template = SpaceTemplate::find($templateId);

        if ($template === null) {
            throw TaskRuleViolation::templateFromAnotherWorkspace();
        }

        $spaceTenant = (int) ($newSpace->tenant_id
            ?? DB::table('spaces')->where('id', (int) $newSpace->id)->value('tenant_id'));

        if ((int) $template->tenant_id !== $spaceTenant) {
            throw TaskRuleViolation::templateFromAnotherWorkspace();
        }

        $this->copier->apply($newSpace, is_array($template->payload) ? $template->payload : [], $actorId);
    }

    /**
     * @param SpaceTemplate $template
     * @param int $actorId
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertMayManage(SpaceTemplate $template, int $actorId): void
    {
        if ((int) $template->created_by === $actorId) {
            return;
        }

        if (TenantRole::isAdminOf((int) $template->tenant_id, $actorId)) {
            return;
        }

        throw TaskRuleViolation::cannotManageTemplate();
    }
}
