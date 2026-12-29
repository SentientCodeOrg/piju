<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Models\Note;
use App\Services\SpaceFilters;
use App\Support\LikeSearch;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[IsOpenWorld(false)]
class FindNotes extends PijuTool
{
    private const DEFAULT_LIMIT = 25;

    protected string $name = 'find_notes';


    protected string $title = 'Find notes';

    protected string $description = 'Search notes by title or body, or list the most recent ones.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'q' => $schema->string(),
            'space_id' => $schema->integer(),
            'limit' => $schema->integer()->min(1)->max(self::MAX_ROWS)->default(self::DEFAULT_LIMIT),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate([
            'q' => 'nullable|string|max:' . SpaceFilters::MAX_SEARCH,
            'space_id' => 'nullable|integer|min:1',
            'limit' => 'nullable|integer|min:1|max:' . self::MAX_ROWS,
        ]);

        $limit = (int) ($v['limit'] ?? self::DEFAULT_LIMIT);
        $term = trim((string) ($v['q'] ?? ''));

        $query = Note::visibleTo($actor);

        if ($term !== '') {
            $needle = LikeSearch::contains($term);
            $query->where(fn ($inner) => $inner
                ->whereRaw(LikeSearch::folded('notes.title'), [$needle])
                ->orWhereRaw(LikeSearch::folded('notes.body'), [$needle]));
        }

        if (isset($v['space_id'])) {
            $query->where('notes.space_id', (int) $v['space_id']);
        }

        [$notes, $truncated] = self::capped(
            $query->orderByRaw('CASE WHEN notes.pinned_at IS NULL THEN 1 ELSE 0 END')
                ->orderByDesc('notes.updated_at')
                ->orderByDesc('notes.id')
                ->limit($limit + 1)
                ->get(),
            $limit
        );

        return $this->ok([
            'notes' => array_map(fn (Note $n): array => Wire::note($n, $term === '' ? null : $term), $notes),
            'truncated' => $truncated,
            'limit' => $limit,
        ]);
    }
}
