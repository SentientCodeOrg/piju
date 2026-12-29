<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Support\Demo;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

class PaneHandoffController extends Controller
{
    /**
     * Mint a one-time handoff code for the desktop embedded administration pane.
     */
    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        $token = $user->currentAccessToken();

        if (!$token || !$token->can(DeviceTokens::WRITE)) {
            return response()->json([
                'success' => false,
                'error' => 'A write-capable device token is required to open the administration pane.',
            ], 403);
        }

        $destination = (string) $request->input('destination', '/');
        if (!str_starts_with($destination, '/') || str_starts_with($destination, '//')) {
            $destination = '/';
        }

        $code = bin2hex(random_bytes(32));

        DB::table('pane_handoffs')->insert([
            'code' => $code,
            'user_id' => $user->id,
            'device_token_id' => $token->id,
            'destination' => $destination,
            'expires_at' => now()->addMinute(),
            'created_at' => now(),
        ]);

        $url = route('pane.redeem', ['code' => $code]);

        return response()->json([
            'success' => true,
            'code' => $code,
            'url' => $url,
        ]);
    }

    /**
     * Redeem a one-time handoff code into an isolated web session.
     */
    public function redeem(Request $request): RedirectResponse
    {
        $code = (string) $request->query('code', '');
        if ($code === '') {
            abort(403, 'Missing handoff code.');
        }

        $handoff = DB::transaction(function () use ($code) {
            $row = DB::table('pane_handoffs')
                ->where('code', $code)
                ->where('expires_at', '>', now())
                ->lockForUpdate()
                ->first();

            if ($row) {
                DB::table('pane_handoffs')->where('code', $code)->delete();
            }

            return $row;
        });

        if (!$handoff) {
            abort(403, 'Invalid or expired handoff code.');
        }

        $tokenExists = DB::table('personal_access_tokens')
            ->where('id', $handoff->device_token_id)
            ->exists();

        if (!$tokenExists) {
            abort(403, 'Device token no longer exists.');
        }

        $user = User::find($handoff->user_id);
        if (!$user) {
            abort(403, 'User no longer exists.');
        }

        if (Demo::is($user)) {
            abort(403, Demo::refusal());
        }

        Auth::guard('web')->login($user);
        $request->session()->regenerate();
        $request->session()->put('pane_session', true);
        $request->session()->put('pane_device_token_id', (int) $handoff->device_token_id);

        $destination = $handoff->destination;
        if (!str_starts_with($destination, '/') || str_starts_with($destination, '//')) {
            $destination = '/';
        }

        return redirect()->to($destination);
    }
}
