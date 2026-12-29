<?php

namespace App\Http\Controllers;

use App\Services\Ai\AiConsent;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;

/**
 * "Allow" on the sheet that names Anthropic — App Store guideline 5.1.2(i).
 *
 * One door for every client: the web and the desktop's session-or-bearer call,
 * the phone's bearer call. The refusal it answers is `Ai::metered()`'s
 * `ai_consent_required`; this stores the person's yes and nothing else. "Not
 * now" has no endpoint — it sends nothing and stores nothing.
 */
final class AiConsentController extends Controller
{
    public function store(): JsonResponse
    {
        $saved = AiConsent::give((int) Auth::id());

        return response()->json(['success' => $saved], $saved ? 200 : 500);
    }

    /** "Withdraw" — GDPR Art. 7(3): as easy to take back as to give. */
    public function destroy(): JsonResponse
    {
        $gone = AiConsent::withdraw((int) Auth::id());

        return response()->json(['success' => $gone], $gone ? 200 : 500);
    }
}
