<?php

namespace App\Mcp\Tools;

use App\Mcp\ReadsFileArgument;
use App\Models\Note;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskAttachmentService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Http\UploadedFile;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

/**
 * A file, on a task or a note: {@see TaskAttachmentService} exactly as
 * `TaskAttachmentController` calls it — `visibleTo()` (a miss is "not found"),
 * `TenantContext::actIn()`, and the service's own role and size/extension rules.
 *
 * ⚠️ OPEN WORLD, because `url` makes the SERVER fetch an address the agent
 * chose — {@see ReadsFileArgument}: guard, pinned IP, https, no redirects, byte
 * cap, per-person budget shared with `import_note`. The fetch timeout is 20 s
 * total, since the cap is the attachment limit (25 MB by default), not 2 MB.
 *
 * ⚠️ NO RAW EXCEPTION TEXT. The service's size and extension messages are
 * English `sprintf()`; a refusal here is always a translated sentence.
 *
 * @package App\Mcp\Tools
 */
#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(true)]
class AttachFile extends PijuTool
{
    use ReadsFileArgument;

    private const FETCH_TIMEOUT = 20;

    protected string $name = 'attach_file';


    protected string $title = 'Attach file';

    protected string $description = 'Attach a file to a task (task_id) or a note (note_id), as the person. Exactly one of the two. '
        . 'Send EITHER content_base64 (the file\'s bytes, base64: use it when you can read the file on the local disk, as Claude Code can) '
        . 'OR url (an https link to a file at a public address). Never both. '
        . 'The size limit is the workspace attachment limit (25 MB unless configured otherwise). '
        . 'Executable and script types (.exe, .bat, .sh, .js, .php and similar) are refused, on any dot-segment of the name.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'task_id' => $schema->integer()->description('The task to attach to. Send this or note_id.'),
            'note_id' => $schema->integer()->description('The note to attach to. Send this or task_id.'),
            'filename' => $schema->string()->description('e.g. "receipt.pdf". Required with content_base64; with url it overrides the name taken from the link.'),
            'content_base64' => $schema->string()->description('The file\'s bytes, base64-encoded.'),
            'url' => $schema->string()->description('An https link to the file, publicly reachable.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $request->validate(['task_id' => 'nullable|integer|min:1', 'note_id' => 'nullable|integer|min:1'] + $this->fileRules());

        $taskId = (int) $request->get('task_id');
        $noteId = (int) $request->get('note_id');

        if (($taskId > 0 ? 1 : 0) + ($noteId > 0 ? 1 : 0) !== 1) {
            return Response::error(__('api.mcp_attach_target'));
        }

        $service = app(TaskAttachmentService::class);
        $max = (int) config('tasks.attachment_max_mb', 25);

        $found = $taskId > 0 ? Task::visibleTo($actor)->find($taskId) : Note::visibleTo($actor)->find($noteId);

        if ($found === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $found->tenant_id);

        // The service's own role rule, asked BEFORE any fetch or decode: a viewer must not make the server pull 25 MB first.
        $access = app(TaskAccessService::class);
        $denied = $taskId > 0
            ? (!$access->canCommentTask($found, $actor) ? TaskAccessDenied::needsRole((int) $found->space_id, $actor, SpaceMember::ROLE_COMMENTER) : null)
            : (!$access->canEdit((int) $found->space_id, $actor) ? TaskAccessDenied::needsRole((int) $found->space_id, $actor, SpaceMember::ROLE_EDITOR) : null);

        if ($denied !== null) {
            return Response::error($denied->hadAnyRole ? $denied->getMessage() : __('api.command_target_missing'));
        }

        $file = $this->fileArgument(
            $request, $actor, $max * 1024 * 1024, self::FETCH_TIMEOUT,
            function (string $name) use ($service): ?string {
                if (self::cleanName($name) === '') {
                    return __('api.mcp_attach_name');
                }

                try {
                    $service->validateBasics(self::cleanName($name), 0);
                } catch (RuntimeException) {
                    return __('api.mcp_attach_blocked');
                }

                return null;
            },
            __('api.mcp_attach_too_big', ['max' => $max]),
            true
        );

        if ($file instanceof Response) {
            return $file;
        }

        // The bytes are already in a temp file; this tool removes it.
        [$name, $path] = $file;
        $name = self::cleanName($name);

        try {
            $upload = new UploadedFile($path, $name, mime_content_type($path) ?: null, null, true);

            $attachment = $taskId > 0 ? $service->store($found, $upload, $actor) : $service->storeOnNote($found, $upload, $actor);
        } catch (TaskAccessDenied $e) {
            // No role at all: say what a miss says, never confirm the space exists.
            return Response::error($e->hadAnyRole ? $e->getMessage() : __('api.command_target_missing'));
        } catch (RuntimeException) {
            return Response::error(__('api.attachment_refused'));
        } finally {
            @unlink($path);
        }

        return $this->ok([
            'attachment_id' => (int) $attachment->id,
            ($taskId > 0 ? 'task_id' : 'note_id') => $taskId > 0 ? $taskId : $noteId,
            'filename' => (string) $attachment->original_name,
            'size_bytes' => (int) $attachment->size_bytes,
        ]);
    }

    /** The last path segment, with control and zero-width characters dropped. */
    private static function cleanName(string $name): string
    {
        return trim((string) preg_replace('/[\p{Cc}\x{200B}-\x{200F}\x{2028}\x{2029}\x{FEFF}]/u', '', basename(str_replace('\\', '/', $name))));
    }
}
