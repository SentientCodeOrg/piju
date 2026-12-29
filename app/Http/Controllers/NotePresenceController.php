<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Note;
use App\Services\Markdown\ProseContext;
use App\Services\NoteWikiLinks;
use App\Services\TaskMarkdown;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Who else is writing this note, and whether its text moved (D5 of
 * dev-docs/2026-10-02-notes-bigger-items.md). Web and `/v1` alike, view rights.
 *
 * The cache (Redis in production) holds `note-editors:{id}` →
 * `{userId: {name, client, until}}` for 30 s; nothing touches Postgres but one
 * indexed `notes` read. Clients ping every 10 s while the note is open and the
 * window visible: 50 open panes ≈ 5 req/s.
 *
 * ⚠️ "OTHERS" ARE OTHER USERS: one person on two devices is one key, never
 * shown to themself. The text comes back whenever `since` is given and the
 * note is newer — the caller's own save on ANOTHER device included; a client
 * that already holds that text adopts `updated_at` and reloads nothing.
 */
class NotePresenceController extends Controller
{
    use ResolvesTaskAccess;

    public const TTL = 30;

    /** POST /notes/{note}/presence {editing, since} */
    public function ping(Request $request, int $note): JsonResponse
    {
        $found = Note::visibleTo($this->adminId())->find($note) ?? throw new NotFoundHttpException();
        TenantContext::actIn((int) $found->tenant_id);
        $request->validate(['since' => ['nullable', 'date'], 'editing' => ['nullable', 'boolean']]);

        $me = $this->adminId();
        $key = 'note-editors:' . $found->id;
        $now = now()->getTimestamp();
        $map = (array) Cache::get($key, []);

        // ponytail: one key per note, read-modify-write under a lock; a sorted set if notes ever have dozens of editors.
        // Editing writes the caller in; leaving the box takes them out at once (the chip goes with it).
        $editing = $request->boolean('editing');
        if ($editing || isset($map[$me])) {
            $map = Cache::lock($key . ':lock', 5)->block(3, function () use ($key, $me, $now, $request, $editing): array {
                $map = array_filter((array) Cache::get($key, []), fn (array $one): bool => $one['until'] > $now);
                if ($editing) {
                    $map[$me] = [
                        'name' => (string) (Auth::user()?->full_name ?: Auth::user()?->username),
                        'client' => $request->is('api/*') ? 'device' : 'web',
                        'until' => $now + self::TTL,
                    ];
                } else {
                    unset($map[$me]);
                }
                Cache::put($key, $map, self::TTL);

                return $map;
            });
        }

        $editors = [];
        foreach ($map as $id => $one) {
            if ((int) $id !== $me && $one['until'] > $now) {
                $editors[] = ['id' => (int) $id, 'name' => $one['name'], 'client' => $one['client']];
            }
        }

        $since = $request->input('since');
        $by = $found->updated_by !== null ? (int) $found->updated_by : null;
        $answer = [
            'success' => true,
            'editors' => $editors,
            'updated_at' => $found->updated_at?->toIso8601String(),
            'updated_by' => $by,
            'updated_by_name' => $by === null || $found->editor === null ? null : ($found->editor->full_name ?: $found->editor->username),
        ];

        // Whole seconds: the feed's own `toIso8601String()` is what devices hold.
        if (is_string($since) && $since !== '' && $found->updated_at !== null
            && $found->updated_at->getTimestamp() > Carbon::parse($since)->getTimestamp()) {
            $answer['title'] = (string) $found->title;
            $answer['body'] = (string) $found->body;
            // The web draws it itself from `body` + `prose`; devices render their own.
            if (!$request->is('api/*')) {
                $wiki = new NoteWikiLinks((int) $found->space_id, $me, (int) $found->id);
                $answer['prose'] = ProseContext::for([(string) $found->body], $wiki);

                // ⚠️ `html` ONLY FOR A TAB THAT PREDATES `?prose=1` (an open note would
                // empty on a reply without it). Dropped in step 9.
                if (!$request->query->has('prose')) {
                    $answer['html'] = TaskMarkdown::render((string) $found->body, $wiki);
                }
            }
        }

        return response()->json($answer);
    }
}
