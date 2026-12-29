<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Api\CommandFailed;
use App\Services\Api\DeviceTokens;
use App\Services\Mcp\McpOAuth;
use App\Support\Hosts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The two discovery documents, registration and the token endpoint of the MCP
 * server's OAuth. The browser half is `Auth\McpAuthorizeController`'s.
 *
 * ⚠️ EVERY ANSWER IS JSON WITH A BODY AND NONE IS CACHED: the proxy turns a
 * bodiless response into a plain 500, and an edge rule that caches a stale
 * issuer breaks every client at once.
 *
 * ⚠️ NO `Log::` OF REQUEST INPUT ON THESE ROUTES. The token's plaintext is in
 * the 200 body and nowhere else.
 *
 * @package App\Http\Controllers\Api
 */
final class McpOAuthController extends Controller
{
    /** `scopes_supported` in both documents, and the one scope a token holds. */
    private const SCOPE = 'mcp';

    public function __construct(private readonly McpOAuth $oauth)
    {
    }

    /**
     * RFC 9728. The nested route carries the resource's own path; any path but
     * the MCP endpoint's is a 404.
     */
    public function resourceMetadata(?string $path = null): JsonResponse
    {
        if ($path !== null && trim($path, '/') !== 'api/mcp') {
            return $this->json(['error' => 'not_found'], 404);
        }

        return $this->json([
            'resource' => $this->oauth->resource(),
            'authorization_servers' => [$this->oauth->issuer()],
            'scopes_supported' => [self::SCOPE],
            'bearer_methods_supported' => ['header'],
            'resource_name' => 'PiJu',
        ]);
    }

    /**
     * RFC 8414.
     */
    public function serverMetadata(): JsonResponse
    {
        return $this->json([
            'issuer' => $this->oauth->issuer(),
            'authorization_endpoint' => Hosts::signIn('/login/oauth/authorize'),
            'token_endpoint' => Hosts::application('/api/oauth/token'),
            'registration_endpoint' => Hosts::application('/api/oauth/register'),
            'response_types_supported' => ['code'],
            'grant_types_supported' => ['authorization_code'],
            'code_challenge_methods_supported' => ['S256'],
            'token_endpoint_auth_methods_supported' => ['none'],
            'scopes_supported' => [self::SCOPE],
            'client_id_metadata_document_supported' => true,
            // RFC 9207: ChatGPT then requires `iss` on every authorization response.
            'authorization_response_iss_parameter_supported' => true,
        ]);
    }

    /**
     * RFC 7591.
     */
    public function register(Request $request): JsonResponse
    {
        try {
            return $this->json($this->oauth->register($request->all()), 201);
        } catch (CommandFailed $e) {
            return $this->json(['error' => $e->code, 'error_description' => $e->getMessage()], 400);
        }
    }

    /**
     * The authorization-code grant for a public client.
     *
     * ⚠️ ONE `invalid_grant`, NO DESCRIPTION, FOR EVERY WAY A CODE, VERIFIER,
     * CLIENT, REDIRECT, RESOURCE OR PERSON FAILS: telling them apart says
     * whether a code was ever real to whoever intercepted it.
     */
    public function token(Request $request, DeviceTokens $tokens): JsonResponse
    {
        $in = [];

        foreach (['grant_type', 'code', 'code_verifier', 'client_id', 'redirect_uri'] as $field) {
            $value = $request->input($field);

            if (!is_string($value) || $value === '') {
                return $this->json(['error' => 'invalid_request', 'error_description' => "$field is required."], 400);
            }

            $in[$field] = $value;
        }

        $resource = $request->input('resource');

        if ($resource !== null && !is_string($resource)) {
            return $this->json(['error' => 'invalid_request', 'error_description' => 'resource must be a string.'], 400);
        }

        if ($in['grant_type'] !== 'authorization_code') {
            return $this->json(['error' => 'unsupported_grant_type'], 400);
        }

        $redeemed = $this->oauth->redeem($in['code'], $in['code_verifier'], $in['client_id'], $in['redirect_uri'], $resource);
        $user = $redeemed === null ? null : User::find($redeemed['user_id']);

        if ($redeemed === null || !$user instanceof User || !$user->is_active) {
            return $this->json(['error' => 'invalid_grant'], 400);
        }

        try {
            $new = $tokens->mint($user, $redeemed['name'], $redeemed['people'] ? [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE] : [DeviceTokens::MCP], now()->addDays(McpOAuth::TOKEN_DAYS));
        } catch (CommandFailed) {
            // The 20-token limit: the consent page already said so, and a
            // code that outlived it is just as unusable.
            return $this->json(['error' => 'invalid_grant'], 400);
        }

        return $this->json([
            'access_token' => $new->plainTextToken,
            'token_type' => 'Bearer',
            'expires_in' => McpOAuth::TOKEN_DAYS * 86400,
            'scope' => self::SCOPE,
        ]);
    }

    /**
     * @param array<string, mixed> $body
     */
    private function json(array $body, int $status = 200): JsonResponse
    {
        return response()->json($body, $status, [
            'Cache-Control' => 'no-store',
            'Pragma' => 'no-cache',
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
}
