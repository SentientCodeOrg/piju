<?php

namespace App\Services;

use App\Models\BugReport;
use App\Models\Comment;
use App\Models\Note;
use App\Models\User;
use App\Notifications\ContentReported;
use App\Services\BugReports\BugReportService;
use App\Support\Hosts;
use App\Support\Tenancy\WorkspaceAdmins;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Where a report about somebody's comment or note goes.
 *
 * The workspace's admins by default: they know the people and can remove one.
 * The product's team instead when the reader asked for it, when an admin wrote
 * the thing, or when there is no other admin to ask — a report must never land
 * only with the person it is about. The author is not told.
 *
 * ⚠️ THE LETTER CARRIES THE TEXT, AND THAT IS THE ONE DISCLOSURE HERE. An admin
 * cannot read a private space they are not in; the reader, who can, is choosing
 * to show them this one comment or note, and the dialog says so first.
 */
final class ContentReports
{
    public const ADMINS = 'admins';
    public const TEAM = 'team';

    /** `bug_reports.description`'s own limit; the letter uses the same. */
    private const LONGEST = 5000;

    public function __construct(private readonly BugReportService $bugs)
    {
    }

    /**
     * @param User $reporter
     * @param Comment|Note $what Already resolved through `visibleTo()`, with its workspace active.
     * @param string $to {@see ADMINS} or {@see TEAM}: what the reader asked for.
     * @param Request $request
     * @return string Who it went to.
     */
    public function send(User $reporter, Comment|Note $what, string $to, Request $request): string
    {
        $tenantId = (int) $what->tenant_id;
        $reporterId = (int) $reporter->getKey();
        $authorId = (int) ($what instanceof Comment ? $what->user_id : $what->created_by);
        $author = $authorId === 0 ? null : User::query()->find($authorId);
        $authorName = $author === null ? null : PersonName::of($author);

        $text = trim(TaskMentions::plain($what instanceof Comment
            ? (string) $what->body
            : $what->title . "\n\n" . (string) $what->body));

        $admins = WorkspaceAdmins::reachable($tenantId);
        $others = $admins->reject(static fn (User $one): bool => (int) $one->getKey() === $reporterId);
        $aboutAnAdmin = $authorId !== $reporterId
            && $admins->contains(static fn (User $one): bool => (int) $one->getKey() === $authorId);

        if ($to === self::TEAM || $aboutAnAdmin || $others->isEmpty()) {
            $this->tellTheTeam($reporter, $what, $authorName, $text, $request);

            return self::TEAM;
        }

        $workspace = (string) DB::table('tenants')->where('id', $tenantId)->value('name');

        WorkspaceAdmins::write($tenantId, $others, fn (User $admin): ContentReported => new ContentReported(
            $what instanceof Comment ? 'comment' : 'note',
            $workspace,
            PersonName::of($reporter) . ' (' . $reporter->email . ')',
            $authorName,
            mb_strimwidth($text, 0, self::LONGEST, '…'),
            // The thing itself where they may open it, else the people they run.
            $what->newQuery()->visibleTo((int) $admin->getKey())->whereKey($what->getKey())->exists()
                ? $this->address($what)
                : Hosts::application('/workspace/people'),
        ));

        return self::ADMINS;
    }

    /** The bug-report queue: a letter to every superadmin, and a row on `/system/bugs`. */
    private function tellTheTeam(User $reporter, Comment|Note $what, ?string $author, string $text, Request $request): void
    {
        $kind = $what instanceof Comment ? 'comment' : 'note';

        $this->bugs->submit($reporter, [
            'title' => "Reported content: {$kind} {$what->getKey()}",
            'description' => mb_strimwidth('Author: ' . ($author ?? 'unknown') . "\n\n" . $text, 0, self::LONGEST, '…'),
            'severity' => BugReport::SEVERITY_HIGH,
            'page_url' => $this->address($what),
        ], [], $request);
    }

    private function address(Comment|Note $what): string
    {
        return Hosts::application($what instanceof Comment ? "/items/{$what->task_id}/open" : "/notes/{$what->getKey()}/open");
    }
}
