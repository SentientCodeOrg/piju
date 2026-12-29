<?php

namespace App\Http\Controllers;

use App\Services\Collab\CollabDocs;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * load / store / head for the collaboration server. Behind {@see \App\Http\Middleware\CollabInternal}.
 *
 * ⚠️ NO TENANT COMES FROM THE REQUEST. Node names an actor; {@see CollabDocs} derives the
 * memberships from `tenant_users` and the workspace from the row.
 */
class CollabInternalController extends Controller
{
    public function __construct(private readonly CollabDocs $docs)
    {
    }

    public function load(Request $request): JsonResponse
    {
        $in = $request->validate($this->target() + ['actor' => ['required', 'integer'], 'schema' => ['required', 'integer']]);

        return $this->answer($this->docs->load($in['actor'], $in['doc'], $in['id'], $in['schema']));
    }

    public function head(Request $request): JsonResponse
    {
        $in = $request->validate($this->target() + [
            'actor' => ['required', 'integer'],
            'known_sha' => ['nullable', 'string', 'size:40'],
            'rights' => ['sometimes', 'boolean'],
        ]);

        return $this->answer($this->docs->head($in['actor'], $in['doc'], $in['id'], $in['known_sha'] ?? null, (bool) ($in['rights'] ?? false)));
    }

    public function store(Request $request): JsonResponse
    {
        $in = $request->validate($this->target() + [
            'actors' => ['required', 'array', 'min:1', 'max:8'], 'actors.*' => ['integer'], 'typists' => ['sometimes', 'array', 'max:50'], 'typists.*' => ['integer'],
            'schema' => ['required', 'integer'],
            'state' => ['required', 'string'], 'base_sha' => ['required', 'string', 'size:40'],
            'seed' => ['sometimes', 'boolean'], 'first' => ['sometimes', 'boolean'], 'fork_column' => ['sometimes', 'boolean'],
        ]);

        // ⚠️ THE MARKDOWN IS READ RAW. TrimStrings and ConvertEmptyStringsToNull sit in the global
        // stack and would cut a trailing newline off the text the compare-and-set compares byte
        // for byte (S3 correction 4). A seed carries none.
        $raw = json_decode($request->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $markdown = $raw['markdown'] ?? null;
        $seed = (bool) ($in['seed'] ?? false);
        abort_unless($seed || is_string($markdown), 422);

        return $this->answer($this->docs->store(
            array_map('intval', $in['actors']),
            $in['doc'],
            $in['id'],
            $in['schema'],
            $in['state'],
            is_string($markdown) ? $markdown : null,
            $in['base_sha'],
            $seed,
            (bool) ($in['first'] ?? false),
            (bool) ($in['fork_column'] ?? false),
            array_map('intval', $in['typists'] ?? []),
        ));
    }

    /** @return array<string, array<int, string>> */
    private function target(): array
    {
        return ['doc' => ['required', 'in:note,task'], 'id' => ['required', 'integer']];
    }

    /** @param array{0:int,1:array<string,mixed>} $answer */
    private function answer(array $answer): JsonResponse
    {
        return response()->json($answer[1], $answer[0])->header('Cache-Control', 'no-store');
    }
}
