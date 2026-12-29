<?php

namespace App\Http\Controllers\Concerns;

use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

/**
 * The `/system` name for {@see RendersSectionScreen::sectionScreen()}.
 *
 * ⚠️ EVERYTHING THIS USED TO SAY IS NOW ON THE TRAIT IT DELEGATES TO. The four
 * props (`title`, `url`, `bodyClass`, `flash`), why `flash` travels as a prop
 * rather than a shared one, why `error` reads as `danger`, and why the merge
 * is `+` rather than `array_merge` — all of it applies unchanged to
 * `/workspace`'s seven screens, which is what made this a shared trait one
 * level up rather than a copy. Read {@see RendersSectionScreen} for the
 * reasoning; this file keeps only the name the ten `/system` controllers
 * already call.
 */
trait RendersSystemScreen
{
    use RendersSectionScreen;

    /**
     * @param Request $request
     * @param string $component The Inertia component under `resources/js/web/screens/`.
     * @param string $title
     * @param array<string, mixed> $props The screen's own data.
     * @return InertiaResponse
     */
    protected function systemScreen(Request $request, string $component, string $title, array $props): InertiaResponse
    {
        return $this->sectionScreen($request, $component, $title, $props);
    }
}
