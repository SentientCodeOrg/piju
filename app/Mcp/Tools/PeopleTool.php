<?php

namespace App\Mcp\Tools;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * A tool that changes who is in a space or a workspace — `dev-docs/2026-10-03-mcp-organise-tools.md` O13.
 *
 * ⚠️ THE GATE IS THE TOKEN ROW'S `mcp:people`, asked twice: by `shouldRegister()`
 * (a plain key neither lists nor can call the tool) and again in {@see run()},
 * so a key whose ability was removed mid-session is refused. It reads the row,
 * never `tokenCan()`, which honours `['*']`.
 *
 * @package App\Mcp\Tools
 */
abstract class PeopleTool extends PijuTool
{
    public static function permitted(?User $user): bool
    {
        $token = $user?->currentAccessToken();

        return $token instanceof PersonalAccessToken
            && in_array(DeviceTokens::MCP_PEOPLE, (array) $token->abilities, true);
    }

    public function shouldRegister(): bool
    {
        return parent::shouldRegister() && self::permitted(request()->user());
    }

    final protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        if (!self::permitted(request()->user())) {
            return Response::error(__('api.mcp_needs_people'));
        }

        return $this->act($request, $actor);
    }

    abstract protected function act(Request $request, int $actor): Response|ResponseFactory;
}
