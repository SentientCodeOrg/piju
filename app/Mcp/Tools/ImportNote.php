<?php

namespace App\Mcp\Tools;

use App\Mcp\ReadsFileArgument;
use App\Services\NoteImport;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * A file, as a note: the web importer's converter, the `create_note` write path.
 *
 * ⚠️ OPEN WORLD, because `url` makes the SERVER fetch an address the agent
 * chose. That fetch goes through {@see \App\Services\Links\OutboundUrlGuard} and the pinned
 * {@see \App\Services\Links\LinkTarget::get()} only — https, public addresses, no redirects, a
 * total timeout and the byte cap — and is rate-limited per person.
 *
 * @package App\Mcp\Tools
 */
#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(true)]
class ImportNote extends PijuTool
{
    use ReadsFileArgument;

    /** The command's `body` ceiling. */
    private const MAX_CHARS = 100000;

    protected string $name = 'import_note';


    protected string $title = 'Import note from file';

    protected string $description = 'Create a note in a space from a file: .md, .markdown, .txt or .docx, up to 2 MB. '
        . 'Send EITHER content_base64 (the file\'s bytes, base64: use it when you can read the file on the local disk, as Claude Code can) '
        . 'OR url (an https link to a file at a public address). Never both. '
        . 'The title comes from a leading "# Heading", else from the file name; title overrides it. '
        . 'Pictures inside a .docx are not imported, only its text, headings, lists, links and tables.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->required()->description('A space id from list_spaces.'),
            'filename' => $schema->string()->description('e.g. "Plan.docx". Required with content_base64; with url it overrides the name taken from the link.'),
            'content_base64' => $schema->string()->description('The file\'s bytes, base64-encoded.'),
            'url' => $schema->string()->description('An https link to the file, publicly reachable.'),
            'folder_id' => $schema->integer()->nullable(),
            'title' => $schema->string()->max(200),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $request->validate(['space_id' => 'required|integer|min:1'] + $this->fileRules());

        $file = $this->fileArgument(
            $request, $actor, NoteImport::MAX_BYTES, 10,
            static fn (string $name): ?string => in_array(strtolower(pathinfo($name, PATHINFO_EXTENSION)), NoteImport::EXTENSIONS, true) ? null : __('api.mcp_import_format'),
            __('api.mcp_import_too_big')
        );

        if ($file instanceof Response) {
            return $file;
        }

        [$filename, $bytes] = $file;

        $read = app(NoteImport::class)->read($filename, $bytes);

        if (trim($read['markdown']) === '') {
            return Response::error(__('api.mcp_import_empty'));
        }

        // The command would refuse with a field-message dump; say it plainly instead.
        if (mb_strlen($read['markdown']) > self::MAX_CHARS) {
            return Response::error(__('api.mcp_import_too_long', ['max' => self::MAX_CHARS]));
        }

        $data = $this->command('note.create', [
            'space_id' => $request->get('space_id'),
            'title' => filled($request->get('title')) ? $request->get('title') : $read['title'],
            'body' => $read['markdown'],
            'folder_id' => $request->get('folder_id'),
            'client_token' => 'mcp-' . Str::uuid(),
        ], $actor);

        return $data instanceof Response ? $data : $this->ok(Arr::only($data, ['note_id', 'space_id', 'title']));
    }
}
