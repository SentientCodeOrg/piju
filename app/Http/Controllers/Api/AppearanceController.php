<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\AppearanceUpdateRequest;
use App\Services\AppearancePreference;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * How this account likes to look — `GET|PATCH /api/v1/appearance`.
 *
 * ⚠️ THE SAME ROW THE WEB WRITES, WHICH IS THE WHOLE POINT. Appearance lives in
 * `task_preferences` under one key ({@see AppearancePreference::SETTING_KEY}),
 * so a reader who turns the phone dark finds the laptop dark, and an accent
 * chosen at a desk is the accent on the handset in their pocket. A second store
 * for the same three answers would have been a settings screen that lies about
 * the product it belongs to.
 *
 * ⚠️ ALL SIX ANSWERS ARE NOW EXPOSED. `density`, `mute_colours` and
 * `reduce_motion` were once held rather than sent, on the theory that they
 * describe a page laid out with a mouse in mind — but the phone offers its
 * own controls for them too, so {@see AppearancePreference::remember()} takes
 * all six together, because the row is the whole set, and this reads them and
 * writes them straight back rather than inventing defaults over the top of
 * what somebody chose on the web.
 *
 * ⚠️ MOTION IS STILL ALSO THE PLATFORM'S QUESTION ON A PHONE, not only ours —
 * iOS and Android both answer "reduce motion" system-wide, and React Native
 * reports it, so a build that disagreed with the operating system would be
 * the wrong one to obey outright. `reduce_motion` rides along anyway, exactly
 * as `theme` and `accent` already do, because a reader who turned it on at a
 * desk expects the same screens everywhere; the phone's own build is free to
 * treat its OS signal as an OR with what it reads here, never a replacement.
 *
 * ⚠️ THE CHOICES ARE SENT WITH THE CHOICE. A client that hard-coded the accent
 * list would drift the day a colour is added, and the phone's own palette file
 * is generated from `config/theme.php` precisely so the two cannot — this is
 * the same fact, delivered at runtime, so a build in the wild can at least draw
 * what it does not know about as a name.
 *
 * @package App\Http\Controllers\Api
 */
class AppearanceController extends Controller
{
    /**
     * GET /api/v1/appearance
     *
     * @param Request $request
     * @param AppearancePreference $appearance
     * @return JsonResponse
     */
    public function show(Request $request, AppearancePreference $appearance): JsonResponse
    {
        return response()->json([
            'success' => true,
            'appearance' => $this->drawn((int) $request->user()->getAuthIdentifier(), $appearance),
        ]);
    }

    /**
     * PATCH /api/v1/appearance
     *
     * ⚠️ EITHER FIELD ALONE, AND THE OTHER SEVEN SURVIVE. A phone that sends
     * only a theme must not put the accent back to indigo, and the web's own
     * form has exactly this shape for exactly this reason — see
     * `AppearanceSettingsController`, whose note says the accent survives a
     * theme flip as it was.
     *
     * @param AppearanceUpdateRequest $request
     * @param AppearancePreference $appearance
     * @return JsonResponse
     */
    public function update(AppearanceUpdateRequest $request, AppearancePreference $appearance): JsonResponse
    {
        $id = (int) $request->user()->getAuthIdentifier();
        $held = $appearance->forAdmin($id);

        $appearance->remember(
            $id,
            $request->has('density') ? (string) $request->validated('density') : (string) $held['density'],
            $request->has('mute_colours') ? (bool) $request->validated('mute_colours') : (bool) $held['mute_colours'],
            $request->has('reduce_motion') ? (bool) $request->validated('reduce_motion') : (bool) $held['reduce_motion'],
            $request->has('theme') ? (string) $request->validated('theme') : (string) $held['theme'],
            $request->has('accent') ? (string) $request->validated('accent') : (string) $held['accent'],
            $request->has('high_contrast') ? (bool) $request->validated('high_contrast') : (bool) $held['high_contrast'],
            $request->has('postit_colour') ? (string) $request->validated('postit_colour') : (string) $held['postit_colour'],
            $request->has('text_size') ? (string) $request->validated('text_size') : (string) $held['text_size'],
            $request->has('pure_black') ? (bool) $request->validated('pure_black') : (bool) $held['pure_black'],
        );

        return response()->json([
            'success' => true,
            'appearance' => $this->drawn($id, $appearance),
        ]);
    }

    /**
     * @param int $id
     * @param AppearancePreference $appearance
     * @return array<string, mixed>
     */
    private function drawn(int $id, AppearancePreference $appearance): array
    {
        $held = $appearance->forAdmin($id);

        return [
            'theme' => (string) $held['theme'],
            'accent' => (string) $held['accent'],
            'high_contrast' => (bool) $held['high_contrast'],
            'postit_colour' => (string) $held['postit_colour'],
            'text_size' => (string) $held['text_size'],
            'pure_black' => (bool) $held['pure_black'],
            'density' => (string) $held['density'],
            'mute_colours' => (bool) $held['mute_colours'],
            'reduce_motion' => (bool) $held['reduce_motion'],
            // ⚠️ `chosen` IS NOT SENT. It says whether this reader ever visited
            // the web's appearance tab, which the phone would have no honest
            // use for: the answers are the same either way, and a client that
            // drew "not chosen" differently would be drawing the absence of a
            // preference as a state somebody is in.
            'themes' => AppearancePreference::THEMES,
            'accents' => AppearancePreference::accents(),
            'postits' => AppearancePreference::postitColours(),
            'text_sizes' => AppearancePreference::TEXT_SIZES,
            'densities' => AppearancePreference::DENSITIES,
        ];
    }
}
