<?php

namespace App\Mcp\Tools;

use App\Models\Note;
use App\Services\NotePublication;
use App\Support\Hosts;
use App\Support\Tenancy\TenantContext;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * The web's note Share panel (`NoteShareController`) for an agent: publish one note at its
 * `/n/{token}` address, optionally behind a passphrase, or take it off the web.
 *
 * ⚠️ THE SAME SERVICE AS THE PANEL, SO THE SAME RULE: only an owner of the note's space may
 * publish ({@see NotePublication::assertMayPublish()}). Publishing again keeps the address;
 * a passphrase is set when sent and left alone when absent, as the panel does.
 */
#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class PublishNote extends PijuTool
{
    protected string $name = 'publish_note';

    protected string $title = 'Publish note';

    protected string $description = 'Publish a note to the web and return its address: anyone with the link can read it (with passphrase, only who knows it). Publishing again keeps the same address. unpublish: true takes it off the web. Needs the owner role on the note\'s space.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'note_id' => $schema->integer()->required(),
            'passphrase' => $schema->string()->description('At least 6 characters; readers type it to open the page.'),
            'unpublish' => $schema->boolean()->description('true takes the note off the web; the address stops working.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate([
            'note_id' => 'required|integer|min:1',
            'passphrase' => 'nullable|string|max:200',
            'unpublish' => 'nullable|boolean',
        ]);

        $note = Note::visibleTo($actor)->find((int) $v['note_id']);

        if ($note === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $note->tenant_id);
        $publications = app(NotePublication::class);
        $id = (int) $note->id;

        if (($v['unpublish'] ?? false) === true) {
            $done = $this->serviceCall(fn () => $publications->revoke('note', $id, $actor) ?? true);

            return $done instanceof Response ? $done : $this->ok(['note_id' => $id, 'url' => null]);
        }

        // Republishing keeps what the Share panel set (title, authors, links): publish() rewrites them all.
        $published = $this->serviceCall(fn () => $publications->publish('note', $id, $actor, [
            'title' => ($was = $publications->forNote($id, $actor))?->title ?? $note->title,
            'show_authors' => (bool) $was?->show_authors,
            'follow_links' => (bool) $was?->follow_links,
            'passphrase' => ($v['passphrase'] ?? '') !== '' ? $v['passphrase'] : null,
        ]));

        if ($published instanceof Response) {
            return $published;
        }

        return $this->ok(['note_id' => $id, 'url' => Hosts::application($published->publicPath()), 'locked' => $published->isLocked()]);
    }
}
