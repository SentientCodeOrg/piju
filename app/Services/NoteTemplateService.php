<?php

namespace App\Services;

use App\Models\Note;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Facades\DB;

/**
 * A workspace's note templates (D3 of dev-docs/2026-10-02-notes-bigger-items.md):
 * save a note's title and body under a name, list, edit, delete. Using one is
 * the ordinary note create with the template's title and body — nothing here.
 *
 * Manage (edit, delete) is the creator or a workspace admin —
 * {@see SpaceTemplateService::assertMayManage()}'s rule.
 */
class NoteTemplateService
{
    /** At most this many per workspace. */
    public const LIMIT = 100;

    /** `pg_advisory_xact_lock` namespace for the cap; unique in this product (see GoogleCalendarConnection). */
    private const SAVE_LOCK = 0x6E746D70;

    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * The note's title and body as they are, under `$name`, in the note's workspace.
     * Anyone who may edit the note. Run inside a transaction (the cap's lock).
     *
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function save(Note $note, string $name, int $actorId): object
    {
        $spaceId = (int) $note->space_id;

        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, \App\Models\SpaceMember::ROLE_EDITOR);
        }

        $tenantId = (int) $note->tenant_id;
        TenantContext::actIn($tenantId);
        DB::statement('SELECT pg_advisory_xact_lock(?, ?)', [self::SAVE_LOCK, $tenantId]);

        if (DB::table('note_templates')->where('tenant_id', $tenantId)->count() >= self::LIMIT) {
            throw TaskRuleViolation::tooManyNoteTemplates(self::LIMIT);
        }

        $now = now();
        $id = (int) DB::table('note_templates')->insertGetId([
            'tenant_id' => $tenantId,
            'name' => $this->cleanName($name, (string) $note->title),
            'title' => mb_substr((string) $note->title, 0, 200),
            'body' => (string) $note->body,
            'created_by' => $actorId,
            'updated_by' => $actorId,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        return DB::table('note_templates')->where('id', $id)->first();
    }

    /**
     * One workspace's templates, by name, each saying whether this reader may manage it.
     *
     * @return list<array{id: int, name: string, title: string, body: string, viewer_can_manage: bool}>
     */
    public function listFor(int $tenantId, int $actorId): array
    {
        $admin = TenantRole::isAdminOf($tenantId, $actorId);

        return DB::table('note_templates')
            ->where('tenant_id', $tenantId)
            ->orderBy('name')->orderBy('id')
            ->get(['id', 'name', 'title', 'body', 'created_by'])
            ->map(static fn (object $row): array => [
                'id' => (int) $row->id,
                'name' => (string) $row->name,
                'title' => (string) $row->title,
                'body' => (string) $row->body,
                'viewer_can_manage' => $admin || (int) $row->created_by === $actorId,
            ])
            ->values()
            ->all();
    }

    /**
     * What the feed compares with the client's echo: the count and a digest of
     * every id, name, title and body (the manage modal edits all four), plus the
     * reader's admin bit, so a promotion re-sends `viewer_can_manage`.
     *
     * ⚠️ NOT `max(updated_at)`: the column holds whole seconds, so a rename in
     * the second of the save would leave the sig — and the device — unchanged.
     */
    public function signature(int $tenantId, int $actorId): string
    {
        $row = DB::table('note_templates')->where('tenant_id', $tenantId)
            ->selectRaw("count(*) as n, md5(coalesce(string_agg(id::text || ':' || name || ':' || md5(title || chr(1) || body), chr(10) order by id), '')) as digest")
            ->first();

        return sprintf('%d:%s:%d', (int) $row->n, (string) $row->digest, TenantRole::isAdminOf($tenantId, $actorId) ? 1 : 0);
    }

    /**
     * Whichever of name, title and body are given; an empty trimmed name keeps the old one.
     *
     * @param array{name?: ?string, title?: ?string, body?: ?string} $fields
     * @throws TaskRuleViolation
     */
    public function update(object $template, array $fields, int $actorId): void
    {
        $this->assertMayManage($template, $actorId);

        $set = [];

        if (array_key_exists('name', $fields) && trim((string) $fields['name']) !== '') {
            $set['name'] = mb_substr(trim((string) $fields['name']), 0, 120);
        }

        if (array_key_exists('title', $fields)) {
            $set['title'] = mb_substr((string) $fields['title'], 0, 200);
        }

        if (array_key_exists('body', $fields)) {
            $set['body'] = (string) $fields['body'];
        }

        if ($set === []) {
            return;
        }

        DB::table('note_templates')->where('id', (int) $template->id)->update($set + ['updated_by' => $actorId, 'updated_at' => now()]);
    }

    /** @throws TaskRuleViolation */
    public function destroy(object $template, int $actorId): void
    {
        $this->assertMayManage($template, $actorId);
        DB::table('note_templates')->where('id', (int) $template->id)->delete();
    }

    /** @throws TaskRuleViolation */
    private function assertMayManage(object $template, int $actorId): void
    {
        if ((int) $template->created_by === $actorId) {
            return;
        }

        if (TenantRole::isAdminOf((int) $template->tenant_id, $actorId)) {
            return;
        }

        throw TaskRuleViolation::cannotManageTemplate();
    }

    private function cleanName(string $name, string $fallback): string
    {
        $trimmed = trim($name) !== '' ? trim($name) : trim($fallback);

        return mb_substr($trimmed !== '' ? $trimmed : (string) __('app.note_untitled'), 0, 120);
    }
}
