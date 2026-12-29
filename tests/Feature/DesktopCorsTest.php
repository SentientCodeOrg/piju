<?php

namespace Tests\Feature;

use Illuminate\Http\Middleware\HandleCors;
use Illuminate\Http\Request;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\UnitTestCase;

class DesktopCorsTest extends UnitTestCase
{
    public static function desktopOrigins(): array
    {
        return [['tauri://localhost'], ['http://tauri.localhost'], ['https://tauri.localhost']];
    }

    #[DataProvider('desktopOrigins')]
    public function test_desktop_fetch_can_read_workspace_and_replay_response_headers(string $origin): void
    {
        $request = Request::create('/api/v1/tasks/sync', 'GET', server: ['HTTP_ORIGIN' => $origin]);
        $response = app(HandleCors::class)->handle($request, fn () => response()->json([])
            ->header('X-Tenant-Id', '7')->header('X-Idempotent-Replay', '1'));

        $this->assertEqualsCanonicalizing(
            ['X-Tenant-Id', 'X-Idempotent-Replay'],
            explode(', ', (string) $response->headers->get('Access-Control-Expose-Headers')),
        );
        $this->assertSame($origin, $response->headers->get('Access-Control-Allow-Origin'));
        $this->assertFalse($response->headers->has('Access-Control-Allow-Credentials'));
    }

    public function test_desktop_preflight_accepts_only_the_api_request_headers(): void
    {
        $request = Request::create('/api/v1/tasks/commands', 'OPTIONS', server: [
            'HTTP_ORIGIN' => 'tauri://localhost',
            'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
            'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => 'authorization, content-type, x-tenant-id, x-idempotency-key',
        ]);
        $response = app(HandleCors::class)->handle($request, fn () => response('', 500));

        $this->assertSame(204, $response->getStatusCode());
        $this->assertSame('tauri://localhost', $response->headers->get('Access-Control-Allow-Origin'));
        $allowed = strtolower((string) $response->headers->get('Access-Control-Allow-Headers'));
        foreach (['authorization', 'content-type', 'x-tenant-id', 'x-idempotency-key'] as $header) {
            $this->assertStringContainsString($header, $allowed);
        }
        $this->assertStringNotContainsString('*', $allowed);
    }

    public function test_an_unrelated_origin_cannot_read_api_responses(): void
    {
        $request = Request::create('/api/v1/tasks/sync', 'GET', server: ['HTTP_ORIGIN' => 'https://unrelated.example']);
        $response = app(HandleCors::class)->handle($request, fn () => response()->json([]));

        $this->assertFalse($response->headers->has('Access-Control-Allow-Origin'));
    }
}
