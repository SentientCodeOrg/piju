<?php

namespace Tests\Feature\Ota;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 2 of dev-docs/2026-09-25-phone-ota-updates.md: the manifest endpoint
 * and the `piju:ota` publish command.
 *
 * ⚠️ A THROWAWAY KEYPAIR, NEVER THE COMMITTED CERTIFICATE. `openssl_pkey_new`
 * generates one per test class and `config('piju.ota.certificates_dir')` is
 * pointed at a throwaway directory holding its self-signed cert as
 * `ota-certificate.pem` (keyid `main`) for the duration — the real private
 * key lives only on the signing Mac and must never be reachable from a test
 * run.
 */
class OtaTest extends TestCase
{
    private string $certDir;
    private $privateKey;

    /** Files this test wrote under public/ota, cleaned up in tearDown(). */
    private array $writtenAssetPaths = [];

    protected function setUp(): void
    {
        parent::setUp();

        [$this->privateKey, $certPem] = $this->generateKeypairAndCertificate();

        $this->certDir = tempnam(sys_get_temp_dir(), 'ota-cert-dir-');
        unlink($this->certDir);
        mkdir($this->certDir, 0700, true);
        file_put_contents($this->certDir . '/ota-certificate.pem', $certPem);

        config(['piju.ota.certificates_dir' => $this->certDir]);
    }

    protected function tearDown(): void
    {
        @unlink($this->certDir . '/ota-certificate.pem');
        @rmdir($this->certDir);

        foreach ($this->writtenAssetPaths as $path) {
            @unlink($path);
        }

        parent::tearDown();
    }

    // ----------------------------------------------------------------
    // GET /api/ota/manifest
    // ----------------------------------------------------------------

    public function test_the_route_is_throttled_at_120_per_minute(): void
    {
        $route = Route::getRoutes()->getByName('api.ota.manifest');

        $this->assertNotNull($route, 'GET /api/ota/manifest is not registered');
        $this->assertContains('throttle:120,1,ota', $route->middleware());
    }

    public function test_a_bad_protocol_version_gets_400(): void
    {
        $response = $this->withHeaders([
            'expo-protocol-version' => '2',
            'expo-platform' => 'ios',
            'expo-runtime-version' => str_repeat('a', 40),
        ])->get('/api/ota/manifest');

        $response->assertStatus(400);
        // Never bodiless: Traefik turns an empty 4xx into a 500 in production.
        $this->assertNotSame('', $response->getContent());
        $this->assertNoStore($response);
    }

    public function test_a_bad_platform_gets_400(): void
    {
        $response = $this->withHeaders([
            'expo-protocol-version' => '1',
            'expo-platform' => 'windows',
            'expo-runtime-version' => str_repeat('a', 40),
        ])->get('/api/ota/manifest');

        $response->assertStatus(400);
    }

    public function test_a_malformed_runtime_version_gets_400(): void
    {
        $response = $this->withHeaders([
            'expo-protocol-version' => '1',
            'expo-platform' => 'ios',
            'expo-runtime-version' => 'not-a-fingerprint',
        ])->get('/api/ota/manifest');

        $response->assertStatus(400);
    }

    public function test_no_row_answers_204_with_the_protocol_header(): void
    {
        $response = $this->withHeaders($this->validHeaders())->get('/api/ota/manifest');

        $response->assertStatus(204);
        $response->assertHeader('expo-protocol-version', '1');
        $this->assertNoStore($response);
    }

    public function test_the_newest_commit_time_wins_and_carries_the_manifest_shape(): void
    {
        $this->insertRow(kind: 'update', body: '{"id":"older"}', signature: 'sig-older', commitTime: now()->subMinute());
        $this->insertRow(kind: 'update', body: '{"id":"newer"}', signature: 'sig-newer', commitTime: now());

        $response = $this->withHeaders($this->validHeaders())->get('/api/ota/manifest');

        $response->assertStatus(200);
        $response->assertHeader('expo-protocol-version', '1');
        $response->assertHeader('expo-sfv-version', '0');
        $this->assertNoStore($response);

        $contentType = $response->headers->get('content-type');
        $this->assertStringStartsWith('multipart/mixed; boundary=', $contentType);

        $body = $response->getContent();
        $this->assertStringContainsString('content-disposition: form-data; name="manifest"', $body);
        $this->assertStringContainsString('content-type: application/json', $body);
        $this->assertStringContainsString('expo-signature: sig="sig-newer", keyid="main"', $body);
        $this->assertStringContainsString('{"id":"newer"}', $body);
        $this->assertStringNotContainsString('older', $body);
    }

    public function test_a_rollback_row_is_served_as_a_directive_part(): void
    {
        $this->insertRow(kind: 'rollback_embedded', body: '{"id":"rollback"}', signature: 'sig-rb', commitTime: now());

        $response = $this->withHeaders($this->validHeaders())->get('/api/ota/manifest');

        $response->assertStatus(200);
        $this->assertStringContainsString(
            'content-disposition: form-data; name="directive"',
            $response->getContent()
        );
    }

    public function test_platform_and_runtime_must_both_match(): void
    {
        $runtimeVersion = str_repeat('7', 40);
        $this->insertRow(
            kind: 'update',
            body: '{"id":"android-row"}',
            signature: 'sig-a',
            commitTime: now(),
            platform: 'android',
            runtimeVersion: $runtimeVersion
        );

        // Right runtime, wrong platform: no match.
        $response = $this->withHeaders(array_merge(
            $this->validHeaders(),
            ['expo-runtime-version' => $runtimeVersion]
        ))->get('/api/ota/manifest');
        $response->assertStatus(204);

        // Right platform, wrong runtime: still no match.
        $response = $this->withHeaders(array_merge(
            $this->validHeaders(),
            ['expo-platform' => 'android']
        ))->get('/api/ota/manifest');
        $response->assertStatus(204);

        // Both right: matches.
        $response = $this->withHeaders([
            'expo-protocol-version' => '1',
            'expo-platform' => 'android',
            'expo-runtime-version' => $runtimeVersion,
        ])->get('/api/ota/manifest');
        $response->assertStatus(200);
    }

    private function assertNoStore($response): void
    {
        // ⚠️ NOT AN EXACT STRING MATCH. Symfony's Response recomputes
        // Cache-Control from its own internal directive set rather than
        // preserving the literal string handed to `header()->set()`, so the
        // three directives can come back in any order — only their presence
        // is the contract.
        $cacheControl = (string) $response->headers->get('cache-control');

        foreach (['private', 'max-age=0', 'no-store'] as $directive) {
            $this->assertStringContainsString($directive, $cacheControl);
        }
    }

    private function validHeaders(): array
    {
        return [
            'expo-protocol-version' => '1',
            'expo-platform' => 'ios',
            'expo-runtime-version' => str_repeat('a', 40),
        ];
    }

    private function insertRow(
        string $kind,
        string $body,
        string $signature,
        $commitTime,
        string $platform = 'ios',
        ?string $runtimeVersion = null
    ): void {
        DB::table('ota_updates')->insert([
            'update_id' => Str::uuid()->toString(),
            'kind' => $kind,
            'platform' => $platform,
            'runtime_version' => $runtimeVersion ?? str_repeat('a', 40),
            'commit_time' => $commitTime,
            'body' => $body,
            'signature' => $signature,
            'keyid' => 'main',
            'git_sha' => 'abc1234',
            'published_at' => now(),
        ]);
    }

    // ----------------------------------------------------------------
    // php artisan piju:ota publish
    // ----------------------------------------------------------------

    public function test_publish_installs_assets_and_inserts_the_row(): void
    {
        $runtimeVersion = str_repeat('b', 40);
        $assetBytes = 'console.log("hello from the bundle");';
        $assetHash = $this->base64Url(hash('sha256', $assetBytes, true));
        $assetExt = '.hbc';
        $id = Str::uuid()->toString();
        $createdAt = now()->toIso8601String();

        $manifest = $this->buildManifest($runtimeVersion, $assetHash, $assetExt, $id, $createdAt);
        $tarPath = $this->buildTarball(
            manifestBody: $manifest,
            signature: $this->sign($manifest),
            meta: [
                'update_id' => $id,
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $createdAt,
                'keyid' => 'main',
                'git_sha' => 'deadbee',
            ],
            assets: [$assetHash . $assetExt => $assetBytes]
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertSame(0, $exitCode);

        $row = DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first();
        $this->assertNotNull($row);
        $this->assertSame('update', $row->kind);
        $this->assertSame('ios', $row->platform);
        $this->assertSame($manifest, $row->body);

        $installedPath = public_path('ota/' . $assetHash . $assetExt);
        $this->writtenAssetPaths[] = $installedPath;
        $this->assertFileExists($installedPath);
        $this->assertSame($assetBytes, file_get_contents($installedPath));

        @unlink($tarPath);
    }

    public function test_publish_refuses_a_tampered_manifest_and_leaves_no_row(): void
    {
        $runtimeVersion = str_repeat('c', 40);
        $assetBytes = 'console.log("v1");';
        $assetHash = $this->base64Url(hash('sha256', $assetBytes, true));

        $id = Str::uuid()->toString();
        $createdAt = now()->toIso8601String();
        $manifest = $this->buildManifest($runtimeVersion, $assetHash, '.hbc', $id, $createdAt);
        $signature = $this->sign($manifest);

        // Tamper with the manifest AFTER signing — the signature no longer
        // matches the bytes it is attached to.
        $tamperedManifest = $manifest . ' ';

        $tarPath = $this->buildTarball(
            manifestBody: $tamperedManifest,
            signature: $signature,
            meta: [
                'update_id' => $id,
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $createdAt,
                'keyid' => 'main',
            ],
            assets: [$assetHash . '.hbc' => $assetBytes]
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertNotSame(0, $exitCode);
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first());
        $this->assertFileDoesNotExist(public_path('ota/' . $assetHash . '.hbc'));

        @unlink($tarPath);
    }

    public function test_publish_refuses_a_hash_mismatch_and_leaves_no_row_or_stray_file(): void
    {
        $runtimeVersion = str_repeat('d', 40);
        $claimedBytes = 'console.log("claimed");';
        $actualBytes = 'console.log("actually shipped");';
        $claimedHash = $this->base64Url(hash('sha256', $claimedBytes, true));

        $id = Str::uuid()->toString();
        $createdAt = now()->toIso8601String();
        $manifest = $this->buildManifest($runtimeVersion, $claimedHash, '.hbc', $id, $createdAt);

        $tarPath = $this->buildTarball(
            manifestBody: $manifest,
            signature: $this->sign($manifest),
            meta: [
                'update_id' => $id,
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $createdAt,
                'keyid' => 'main',
            ],
            // The asset on disk does not match the hash the manifest claims.
            assets: [$claimedHash . '.hbc' => $actualBytes]
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertNotSame(0, $exitCode);
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first());
        $this->assertFileDoesNotExist(public_path('ota/' . $claimedHash . '.hbc'));

        @unlink($tarPath);
    }

    public function test_publish_refuses_a_missing_asset(): void
    {
        $runtimeVersion = str_repeat('e', 40);
        $assetHash = $this->base64Url(hash('sha256', 'not-included', true));

        $id = Str::uuid()->toString();
        $createdAt = now()->toIso8601String();
        $manifest = $this->buildManifest($runtimeVersion, $assetHash, '.hbc', $id, $createdAt);

        $tarPath = $this->buildTarball(
            manifestBody: $manifest,
            signature: $this->sign($manifest),
            meta: [
                'update_id' => $id,
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $createdAt,
                'keyid' => 'main',
            ],
            assets: [] // the manifest's asset is never included in the tarball
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertNotSame(0, $exitCode);
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first());

        @unlink($tarPath);
    }

    public function test_publish_re_hashes_an_already_present_asset_and_refuses_a_corrupt_one(): void
    {
        $assetBytes = 'console.log("shared bundle");';
        $assetHash = $this->base64Url(hash('sha256', $assetBytes, true));

        if (!is_dir(public_path('ota'))) {
            mkdir(public_path('ota'), 0755, true);
        }

        $existingPath = public_path('ota/' . $assetHash . '.hbc');
        file_put_contents($existingPath, 'this is not what the hash says it is');
        $this->writtenAssetPaths[] = $existingPath;

        $runtimeVersion = str_repeat('f', 40);
        $id = Str::uuid()->toString();
        $createdAt = now()->toIso8601String();
        $manifest = $this->buildManifest($runtimeVersion, $assetHash, '.hbc', $id, $createdAt);

        $tarPath = $this->buildTarball(
            manifestBody: $manifest,
            signature: $this->sign($manifest),
            meta: [
                'update_id' => $id,
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $createdAt,
                'keyid' => 'main',
            ],
            assets: [$assetHash . '.hbc' => $assetBytes]
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertNotSame(0, $exitCode, 'a corrupt file already at the content-addressed path must refuse the publish');
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first());

        @unlink($tarPath);
    }

    public function test_publish_refuses_when_meta_disagrees_with_the_manifests_runtime_version(): void
    {
        $manifestRuntime = str_repeat('1', 40);
        $metaRuntime = str_repeat('2', 40);
        $assetBytes = 'console.log("x");';
        $assetHash = $this->base64Url(hash('sha256', $assetBytes, true));

        $id = Str::uuid()->toString();
        $createdAt = now()->toIso8601String();
        $manifest = $this->buildManifest($manifestRuntime, $assetHash, '.hbc', $id, $createdAt);

        $tarPath = $this->buildTarball(
            manifestBody: $manifest,
            signature: $this->sign($manifest),
            meta: [
                'update_id' => $id,
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $metaRuntime,
                'commit_time' => $createdAt,
                'keyid' => 'main',
            ],
            assets: [$assetHash . '.hbc' => $assetBytes]
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertNotSame(0, $exitCode);
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $metaRuntime)->first());
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $manifestRuntime)->first());

        @unlink($tarPath);
    }

    public function test_publish_refuses_when_meta_update_id_disagrees_with_the_manifests_id(): void
    {
        $runtimeVersion = str_repeat('3', 40);
        $assetBytes = 'console.log("y");';
        $assetHash = $this->base64Url(hash('sha256', $assetBytes, true));
        $createdAt = now()->toIso8601String();

        $manifest = $this->buildManifest($runtimeVersion, $assetHash, '.hbc', Str::uuid()->toString(), $createdAt);

        $tarPath = $this->buildTarball(
            manifestBody: $manifest,
            signature: $this->sign($manifest),
            meta: [
                'update_id' => Str::uuid()->toString(), // a different uuid than manifest.json's own "id"
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $createdAt,
                'keyid' => 'main',
            ],
            assets: [$assetHash . '.hbc' => $assetBytes]
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertNotSame(0, $exitCode);
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first());

        @unlink($tarPath);
    }

    public function test_publish_refuses_an_unknown_keyid(): void
    {
        $runtimeVersion = str_repeat('4', 40);
        $assetBytes = 'console.log("z");';
        $assetHash = $this->base64Url(hash('sha256', $assetBytes, true));
        $id = Str::uuid()->toString();
        $createdAt = now()->toIso8601String();

        $manifest = $this->buildManifest($runtimeVersion, $assetHash, '.hbc', $id, $createdAt);

        $tarPath = $this->buildTarball(
            manifestBody: $manifest,
            signature: $this->sign($manifest),
            meta: [
                'update_id' => $id,
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $createdAt,
                'keyid' => 'rotated-2027',
            ],
            assets: [$assetHash . '.hbc' => $assetBytes]
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertNotSame(0, $exitCode);
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first());

        @unlink($tarPath);
    }

    public function test_publish_refuses_an_invalid_asset_file_extension(): void
    {
        $runtimeVersion = str_repeat('5', 40);
        $assetBytes = 'console.log("w");';
        $assetHash = $this->base64Url(hash('sha256', $assetBytes, true));
        $id = Str::uuid()->toString();
        $createdAt = now()->toIso8601String();

        $manifest = json_encode([
            'id' => $id,
            'createdAt' => $createdAt,
            'runtimeVersion' => $runtimeVersion,
            'launchAsset' => [
                'hash' => $assetHash,
                'key' => md5($assetHash),
                'contentType' => 'application/javascript',
                // Two dots, not one — a shape `preg_match('/^\.[A-Za-z0-9]{1,10}$/')`
                // refuses, but still a perfectly ordinary tar entry name, so
                // this exercises the validation itself rather than PharData's
                // own (separate) refusal to write a path with `..` in it.
                'fileExtension' => '.tar.gz',
                'url' => 'https://web.piju.app/ota/' . $assetHash . '.hbc',
            ],
            'assets' => [],
            'metadata' => (object) [],
            'extra' => (object) [],
        ]);

        $tarPath = $this->buildTarball(
            manifestBody: $manifest,
            signature: $this->sign($manifest),
            meta: [
                'update_id' => $id,
                'kind' => 'update',
                'platform' => 'ios',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $createdAt,
                'keyid' => 'main',
            ],
            assets: [$assetHash . '.tar.gz' => $assetBytes]
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertNotSame(0, $exitCode);
        $this->assertNull(DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first());

        @unlink($tarPath);
    }

    public function test_publish_a_rollback_directive_needs_no_assets(): void
    {
        $runtimeVersion = str_repeat('9', 40);
        $commitTime = now()->toIso8601String();
        $directive = json_encode(['type' => 'rollBackToEmbedded', 'parameters' => ['commitTime' => $commitTime]]);

        $tarPath = $this->buildTarball(
            manifestBody: $directive,
            signature: $this->sign($directive),
            meta: [
                'update_id' => Str::uuid()->toString(),
                'kind' => 'rollback_embedded',
                'platform' => 'android',
                'runtime_version' => $runtimeVersion,
                'commit_time' => $commitTime,
                'keyid' => 'main',
            ],
            assets: []
        );

        $exitCode = $this->artisan('piju:ota', ['action' => 'publish', '--file' => $tarPath])->run();

        $this->assertSame(0, $exitCode);

        $row = DB::table('ota_updates')->where('runtime_version', $runtimeVersion)->first();
        $this->assertNotNull($row);
        $this->assertSame('rollback_embedded', $row->kind);

        @unlink($tarPath);
    }

    // ----------------------------------------------------------------
    // Fixtures
    // ----------------------------------------------------------------

    private function buildManifest(string $runtimeVersion, string $assetHash, string $extension, ?string $id = null, ?string $createdAt = null): string
    {
        return json_encode([
            'id' => $id ?? Str::uuid()->toString(),
            'createdAt' => $createdAt ?? now()->toIso8601String(),
            'runtimeVersion' => $runtimeVersion,
            'launchAsset' => [
                'hash' => $assetHash,
                'key' => md5($assetHash),
                'contentType' => 'application/javascript',
                'fileExtension' => $extension,
                'url' => 'https://web.piju.app/ota/' . $assetHash . $extension,
            ],
            'assets' => [],
            'metadata' => (object) [],
            'extra' => (object) [],
        ]);
    }

    private function sign(string $body): string
    {
        openssl_sign($body, $signature, $this->privateKey, OPENSSL_ALGO_SHA256);

        return base64_encode($signature);
    }

    /**
     * @param string $manifestBody
     * @param string $signature
     * @param array<string, mixed> $meta
     * @param array<string, string> $assets filename => bytes
     * @return string the tarball's path
     */
    private function buildTarball(string $manifestBody, string $signature, array $meta, array $assets): string
    {
        $tarPath = tempnam(sys_get_temp_dir(), 'ota-test-') . '.tar';

        $archive = new \PharData($tarPath);
        $archive->addFromString('manifest.json', $manifestBody);
        $archive->addFromString('signature', $signature);
        $archive->addFromString('meta.json', json_encode($meta));

        foreach ($assets as $filename => $bytes) {
            $archive->addFromString('assets/' . $filename, $bytes);
        }

        unset($archive);

        return $tarPath;
    }

    private function base64Url(string $binary): string
    {
        return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
    }

    /**
     * @return array{0: \OpenSSLAsymmetricKey, 1: string} the private key and the self-signed certificate PEM
     */
    private function generateKeypairAndCertificate(): array
    {
        $privateKey = openssl_pkey_new([
            'private_key_bits' => 2048,
            'private_key_type' => OPENSSL_KEYTYPE_RSA,
        ]);

        $csr = openssl_csr_new(['commonName' => 'piju-ota-test'], $privateKey);
        $cert = openssl_csr_sign($csr, null, $privateKey, 3650, ['digest_alg' => 'sha256']);

        openssl_x509_export($cert, $certPem);

        return [$privateKey, $certPem];
    }
}
