<?php

namespace App\Mcp\Tools;

use App\Services\TaskAttachmentService;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * One attachment's bytes, through {@see TaskAttachmentService::readableBy()} —
 * the rule both download routes share, so a file the person cannot see and a
 * file gone from the disk are the same "not found".
 *
 * An image comes back as image content the model can look at, UTF-8 text as
 * `text`, anything else as `content_base64`.
 *
 * ⚠️ CAPPED, AND NEVER `structured()`. The whole file lands in the model's
 * context window, as base64 a third larger again; `Response::structured()`
 * would send it twice (text AND structuredContent). Past {@see MAX_BYTES} the
 * answer is a refusal.
 *
 * @package App\Mcp\Tools
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
class GetAttachment extends PijuTool
{
    // ponytail: inline bytes only; a signed download URL when bigger files matter.
    private const MAX_BYTES = 1024 * 1024;

    /** The image types MCP clients render. */
    private const IMAGES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

    protected string $name = 'get_attachment';


    protected string $title = 'Get attachment';

    protected string $description = 'One file attached to a task or note: an attachment id from get_task or get_note. '
        . 'An image comes back as an image, a text file as text, anything else as content_base64. Files over 1 MB are refused.';

    public function schema(JsonSchema $schema): array
    {
        return ['attachment_id' => $schema->integer()->required()];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $id = (int) $request->validate(['attachment_id' => 'required|integer|min:1'])['attachment_id'];
        $service = app(TaskAttachmentService::class);
        $found = $service->readableBy($id, $actor);

        if ($found === null) {
            return Response::error(__('api.command_target_missing'));
        }

        $path = $service->absolutePath($found);
        $size = (int) filesize($path);

        if ($size > self::MAX_BYTES) {
            return Response::error(__('api.mcp_attachment_too_big', ['max' => self::MAX_BYTES / 1024 / 1024, 'app' => config('app.name')]));
        }

        $bytes = (string) file_get_contents($path);
        $mime = (string) (mime_content_type($path) ?: $found->mime_type ?: 'application/octet-stream');
        $about = ['attachment_id' => (int) $found->id, 'filename' => (string) $found->original_name, 'mime_type' => $mime, 'size_bytes' => $size];

        if (in_array($mime, self::IMAGES, true)) {
            return Response::make([Response::json($about), Response::image($bytes, $mime)]);
        }

        if ((str_starts_with($mime, 'text/') || in_array($mime, ['application/json', 'image/svg+xml'], true)) && mb_check_encoding($bytes, 'UTF-8')) {
            return Response::make([Response::json($about), Response::text($bytes)]);
        }

        return Response::json($about + ['content_base64' => base64_encode($bytes)]);
    }
}
