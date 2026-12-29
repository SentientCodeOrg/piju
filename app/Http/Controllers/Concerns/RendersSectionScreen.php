<?php

namespace App\Http\Controllers\Concerns;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

/**
 * What every full-screen SECTION's `Inertia::render()` call needs, said once
 * — `/system` and `/workspace` both, which is why this lives one level up
 * from either name.
 *
 * ⚠️ EXTRACTED FROM `RendersSystemScreen`, WHICH IS NOW A TWO-LINE DELEGATE.
 * That trait's whole body — these four props — never mentioned `/system`
 * except in its own name and docblock; `/workspace`'s seven screens need the
 * identical four and are not `RendersAppScreen`'s `appScreen()`, which sends
 * `appShell => true` and silently drops the footer these seven pages style
 * through `app-section.css:53`. One trait, two thin names pointing at it,
 * rather than a copy that could drift or a parameter bent to cover both.
 *
 * ⚠️ FOUR PROPS EVERY SECTION SCREEN WOULD OTHERWISE RETYPE.
 * `TrashController::screen()` was the worked example this originally copied:
 * `title` and `bodyClass` are what a Blade page's own `@extends`/`@section`
 * used to say, `url` is read by `resources/js/web/chrome/useChrome.ts` so the
 * rail (and, on `/system`, the tab strip beside it) can be corrected after an
 * Inertia visit that never re-renders either — and `flash` is the fourth.
 *
 * ⚠️ `flash` IS A PROP HERE PRECISELY BECAUSE IT IS NOT A SHARED ONE.
 * `App\Http\Middleware\HandleInertiaRequests::share()` carries its own
 * docblock explaining why it dropped a `flash` key it used to share on every
 * visit: that prop read `flashMessage`/`flashType`, which nothing in this
 * product has ever written, so it was `null` on every request regardless of
 * what a controller had actually flashed. Sharing is also the wrong shape
 * for it even fixed — a value added there reaches every screen for ever,
 * including ones with no redirect to read a flash after. A section screen
 * that redirects back to itself (suspend an account, grant a plan, empty an
 * account's trash, schedule a workspace's deletion) asks THIS trait for it
 * instead, in the shape `Controller::getFlashMessage()` already builds and
 * already forgets from the session once read.
 *
 * ⚠️ `error` READS AS `danger`, NOT AS ITSELF. The session's own flash types
 * are `success` / `error` / `warning` / `info` — see `Controller::
 * setFlashMessage()` — but the product's flash paints by a `danger` status,
 * not `error`; `resources/js/web/system/useFlash.ts` is the other half of
 * this translation and would otherwise have to carry it a second time.
 *
 * ⚠️ `$props + [...]`, NOT `array_merge($props, [...])` — PHP's `+` keeps the
 * LEFT array's value on a key both sides name, so a caller's own `$props`
 * wins over the four defaults below rather than being silently clobbered by
 * them. That is a deliberate escape hatch, not an invitation: no section
 * screen should actually be passing `title`, `url`, `bodyClass` or `flash` in
 * its own props, because computing any of those four is this trait's entire
 * job. `array_merge` would make the mistake invisible — the caller's stray
 * key would vanish into whatever this trait decided instead, and nobody would
 * know why their custom title never rendered; `+` at least means the mistake
 * WINS, visibly, on the screen the mistake was made on.
 */
trait RendersSectionScreen
{
    /**
     * @param Request $request
     * @param string $component The Inertia component under `resources/js/web/screens/`.
     * @param string $title
     * @param array<string, mixed> $props The screen's own data.
     * @return InertiaResponse|JsonResponse
     */
    protected function sectionScreen(Request $request, string $component, string $title, array $props): InertiaResponse|JsonResponse
    {
        // ⚠️ `api.*` (the `/api/v1/workspace/{tenant}/*` mirrors, A4) answers
        // the screen's own props as JSON, and reads no flash: the session is
        // never touched on a bearer request.
        if ($request->routeIs('api.*')) {
            return new JsonResponse($props);
        }

        $flash = $this->getFlashMessage();

        return Inertia::render($component, $props + [
            'title' => $title,
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],
        ]);
    }
}
