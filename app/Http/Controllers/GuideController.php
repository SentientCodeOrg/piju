<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Services\TaskMarkdown;
use App\Support\Guide;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

/**
 * GET /guide and /guide/{page}: the in-app guide, rendered on the server by
 * the same TaskMarkdown call the WordPress exporter uses.
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D8
 */
class GuideController extends Controller
{
    use RendersAppScreen;

    public function show(Request $request, string $page = 'index'): InertiaResponse
    {
        $locale = Guide::locale(app()->getLocale());
        $entry = Guide::page($page, $locale);

        abort_if($entry === null, 404);

        [$html, $headings] = TaskMarkdown::renderWithHeadings($entry['markdown'], null, 'guide-'); // a prefix is what turns heading ids on

        $pages = Guide::pages($locale);
        $at = array_search($page, array_column($pages, 'key'), true);
        $neighbour = fn (int $i): ?array => isset($pages[$i]) ? ['title' => $pages[$i]['title'], 'href' => $pages[$i]['href']] : null;

        return $this->appScreen($request, 'App/Guide', $entry['title'], [
            'pages' => $pages,
            'page' => ['key' => $page, 'title' => $entry['title'], 'html' => $html, 'headings' => $headings],
            'prev' => $neighbour($at - 1),
            'next' => $neighbour($at + 1),
            'websiteUrl' => Guide::publicUrl($page, $locale),
            'labels' => [
                'title' => __('guide.title'),
                'contents' => __('guide.contents'),
                'onThisPage' => __('guide.on_this_page'),
                'previous' => __('guide.previous'),
                'next' => __('guide.next'),
                'readOnWeb' => __('guide.read_on_web'),
            ],
        ]);
    }
}
