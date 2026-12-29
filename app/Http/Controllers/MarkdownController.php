<?php

/**
 * Markdown Controller
 *
 * Showing staff their own text as it will look, while they are still typing it.
 *
 * ⚠️ RENDERED BY THE SERVER, and that is the entire point. The obvious way to
 * make a live preview is a Markdown parser in the browser — and that would be a
 * SECOND renderer: a second thing to keep in step with `html_input: strip` and
 * `allow_unsafe_links: false`, and a second opinion about what a piece of
 * Markdown means. A preview that disagrees with what gets saved is worse than
 * no preview, because it is believed.
 *
 * {@see \App\Services\TaskMarkdown} is the one renderer in this product.
 * This route is that renderer, reachable a few hundred milliseconds early.
 *
 * ⚠️ IT READS NOTHING. No task, no space, no id — it renders the text in the
 * request and hands it straight back. There is no data here to scope, which is
 * why it takes no space and needs no more than module view access.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Requests\MarkdownPreviewRequest;
use App\Services\TaskMarkdown;
use Illuminate\Http\JsonResponse;

class MarkdownController extends Controller
{
    /**
     * Render Markdown the way the drawer will render it.
     *
     * POST /tasks/markdown/preview
     *
     * ⚠️ A POST rather than a GET even though it changes nothing: the body is
     * prose that can run to twenty thousand characters, and prose in a query
     * string ends up in the access log of every proxy between here and the
     * browser.
     *
     * @param MarkdownPreviewRequest $request
     * @return JsonResponse
     */
    public function preview(MarkdownPreviewRequest $request): JsonResponse
    {
        // ⚠️ The shape by hand rather than through ResolvesTaskAccess::ok().
        // That trait is about resolving tasks and spaces against a reader, and
        // this route resolves nothing — pulling it in to borrow one line would
        // give a controller that reads no data the whole access surface of one
        // that does.
        return response()->json([
            'success' => true,
            // The same call the drawer's saved description goes through, so the
            // preview cannot say something the save will not.
            'html' => TaskMarkdown::render((string) $request->validated('body')),
        ]);
    }
}
