<?php

namespace App\Http\Controllers;

use App\Services\MentionNames;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * GET /mentions/names?ids=1,2 — the names a pasted body's `<@id>` chips need.
 *
 * ⚠️ {@see MentionNames::forIds()} AND NOTHING ELSE: the same filter-before-
 * lookup as every render, so this tells a reader nothing a `<@id>` in a body
 * would not. Reads only.
 */
class MentionNameController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        // `?ids=1,2` is the short spelling the browser sends; `ids[]=` works too.
        if (is_string($request->query('ids'))) {
            $request->merge(['ids' => array_filter(explode(',', $request->query('ids')), 'strlen')]);
        }

        $data = $request->validate([
            'ids' => ['required', 'array', 'max:50'],
            'ids.*' => ['integer', 'min:1'],
        ]);

        return response()->json([
            'success' => true,
            // (object): an empty answer is `{}`, not `[]`.
            'people' => (object) app(MentionNames::class)->forIds($data['ids']),
        ]);
    }
}
