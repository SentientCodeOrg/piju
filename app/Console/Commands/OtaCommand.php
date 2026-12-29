<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Publish a signed OTA update, or list recent ones.
 *
 * dev-docs/2026-09-25-phone-ota-updates.md, decision 13 and Phase 2. Run over
 * Tailscale SSH from the signing Mac:
 *
 *   tar … | ssh piju-server docker exec -i -u www-data piju-app php artisan piju:ota publish
 *
 * `publish` reads a tar stream on STDIN holding `manifest.json` (the exact
 * signed bytes), `signature` (the sig value, as `openssl dgst` /
 * `crypto.sign()` produced it — base64, not base64url), `meta.json`
 * (`{update_id, kind, platform, runtime_version, commit_time, git_sha}`) and,
 * for `kind: update`, `assets/<hash>.<ext>` for every asset the manifest
 * names.
 *
 * ⚠️ FOUR THINGS, IN THIS ORDER, AND EACH ONE IS WHAT KEEPS A BAD PUBLISH FROM
 * LEAVING A TRACE (decision 13):
 *  1. The signature is verified against the committed certificate BEFORE
 *     anything is parsed for meaning — a tampered manifest is refused
 *     whether or not it would have parsed.
 *  2. Every asset the manifest lists is written to a TEMPORARY file, re-hashed
 *     from what actually landed on disk, and only then renamed into place —
 *     never trusted off the tar entry's own name.
 *  3. An asset already present at its content-addressed path is RE-HASHED,
 *     never assumed correct because the name matches (M10) — a hash
 *     collision at that path would mean two different phones are one keypair
 *     away from disagreeing about what their own bytes are.
 *  4. The row is inserted LAST, inside a transaction with every asset already
 *     on disk — so a row can never point at a file that is not there, and a
 *     crash partway through leaves no row at all rather than a broken one.
 *
 * ⚠️ NO Rls context, NO TenantAwareCommand. `ota_updates` is unprotected
 * (Rls::UNPROTECTED) — see that entry's own reasoning.
 */
class OtaCommand extends Command
{
    protected $signature = 'piju:ota
                            {action : publish or list}
                            {--limit=20 : list — how many rows to print}
                            {--file= : publish — read the tarball from this path instead of STDIN (testing)}';

    protected $description = 'Publish a signed OTA update/rollback from a tarball on STDIN, or list recent ones';

    public function handle(): int
    {
        return match ($this->argument('action')) {
            'publish' => $this->publish(),
            'list' => $this->listRecent(),
            default => $this->invalidAction(),
        };
    }

    private function invalidAction(): int
    {
        $this->error('Unknown action. Use "publish" or "list".');

        return self::FAILURE;
    }

    private function listRecent(): int
    {
        $rows = DB::table('ota_updates')
            ->orderByDesc('published_at')
            ->limit((int) $this->option('limit'))
            ->get(['update_id', 'kind', 'platform', 'runtime_version', 'commit_time', 'git_sha', 'published_at']);

        if ($rows->isEmpty()) {
            $this->info('No OTA updates published yet.');

            return self::SUCCESS;
        }

        $this->table(
            ['update_id', 'kind', 'platform', 'runtime_version', 'commit_time', 'git_sha', 'published_at'],
            $rows->map(fn ($row) => (array) $row)->all()
        );

        return self::SUCCESS;
    }

    private function publish(): int
    {
        $root = null;
        $newAssetPaths = [];

        try {
            $root = $this->makeTempRoot();
            $tempDir = $this->extractTarball($this->readInput(), $root);

            $manifestBody = $this->readFile($tempDir, 'manifest.json');
            $signature = trim($this->readFile($tempDir, 'signature'));
            $meta = json_decode($this->readFile($tempDir, 'meta.json'), true, flags: JSON_THROW_ON_ERROR);

            if (!is_array($meta)) {
                throw new RuntimeException('meta.json is not a JSON object.');
            }

            foreach (['update_id', 'kind', 'platform', 'runtime_version', 'commit_time', 'keyid'] as $field) {
                if (!isset($meta[$field]) || $meta[$field] === '') {
                    throw new RuntimeException("meta.json is missing \"{$field}\".");
                }
            }

            if (!in_array($meta['kind'], ['update', 'rollback_embedded'], true)) {
                throw new RuntimeException("meta.json names an unknown kind: {$meta['kind']}.");
            }

            if (!in_array($meta['platform'], ['ios', 'android'], true)) {
                throw new RuntimeException("meta.json names an unknown platform: {$meta['platform']}.");
            }

            $certificatePath = $this->certificatePathFor((string) $meta['keyid']);
            $this->verifySignature($manifestBody, $signature, $certificatePath);

            $manifest = json_decode($manifestBody, true, flags: JSON_THROW_ON_ERROR);

            if (!is_array($manifest)) {
                throw new RuntimeException('manifest.json is not a JSON object.');
            }

            // ⚠️ REFUSED BEFORE A SINGLE ASSET IS TOUCHED. A meta.json that
            // disagrees with the bytes it is describing is not a publish for
            // the runtime it claims to be — see the Phase 2 test list.
            //
            // ⚠️ update_id AND commit_time COME FROM THE SIGNED BODY, NEVER
            // FROM meta.json ALONE (M4) — meta.json is a claim ABOUT the
            // signature, checked against what the signature actually covers,
            // so a publish cannot back-date or re-id a row the signature
            // never made either of.
            if ($meta['kind'] === 'update') {
                if (!isset($manifest['runtimeVersion']) || $manifest['runtimeVersion'] !== $meta['runtime_version']) {
                    throw new RuntimeException(
                        'meta.json runtime_version does not match manifest.json runtimeVersion.'
                    );
                }

                if (!isset($manifest['id']) || !Str::isUuid((string) $manifest['id'])) {
                    throw new RuntimeException('manifest.json has no valid "id".');
                }

                if ((string) $manifest['id'] !== (string) $meta['update_id']) {
                    throw new RuntimeException('meta.json update_id does not match manifest.json id.');
                }

                if (!isset($manifest['createdAt']) || (string) $manifest['createdAt'] !== (string) $meta['commit_time']) {
                    throw new RuntimeException('meta.json commit_time does not match manifest.json createdAt.');
                }

                $updateId = (string) $manifest['id'];
                $commitTime = (string) $manifest['createdAt'];

                $newAssetPaths = $this->installAssets($tempDir, $manifest);
            } else {
                // rollback_embedded: the directive carries no id of its own,
                // so meta's update_id is what the row gets — still checked
                // for shape, since nothing else does.
                if (!Str::isUuid((string) $meta['update_id'])) {
                    throw new RuntimeException('meta.json update_id is not a valid uuid.');
                }

                if (($manifest['type'] ?? null) !== 'rollBackToEmbedded') {
                    throw new RuntimeException(
                        'meta.json kind is rollback_embedded but manifest.json type is not "rollBackToEmbedded".'
                    );
                }

                $commitTimeFromBody = $manifest['parameters']['commitTime'] ?? null;

                if (!is_string($commitTimeFromBody) || $commitTimeFromBody !== (string) $meta['commit_time']) {
                    throw new RuntimeException(
                        'meta.json commit_time does not match manifest.json parameters.commitTime.'
                    );
                }

                $updateId = (string) $meta['update_id'];
                $commitTime = $commitTimeFromBody;
            }

            DB::transaction(function () use ($meta, $updateId, $commitTime, $manifestBody, $signature): void {
                DB::table('ota_updates')->insert([
                    'update_id' => $updateId,
                    'kind' => $meta['kind'],
                    'platform' => $meta['platform'],
                    'runtime_version' => $meta['runtime_version'],
                    'commit_time' => $commitTime,
                    'body' => $manifestBody,
                    'signature' => $signature,
                    'keyid' => $meta['keyid'],
                    'git_sha' => $meta['git_sha'] ?? null,
                    'published_at' => now(),
                ]);
            });

            $this->info("Published {$meta['kind']} {$updateId} for {$meta['platform']}/{$meta['runtime_version']}.");

            return self::SUCCESS;
        } catch (\Throwable $e) {
            // ⚠️ ONLY WHAT THIS PUBLISH WROTE. installAssets() never reports
            // an asset it merely re-verified as already present, so a later
            // failure (the insert, say) never deletes a file another update
            // still points at.
            foreach ($newAssetPaths as $path) {
                @unlink($path);
            }

            $this->error('Publish refused: ' . $e->getMessage());

            return self::FAILURE;
        } finally {
            if ($root !== null) {
                $this->recursiveDelete($root);
            }
        }
    }

    /**
     * The tarball's bytes — piped in on STDIN, or read from `--file` when a
     * test (or a person debugging) supplies one instead. Production publishing
     * never passes `--file`; it exists because STDIN cannot be fed a fixture
     * from inside a phpunit process.
     *
     * @return string
     */
    private function readInput(): string
    {
        if (($file = $this->option('file')) !== null) {
            $data = @file_get_contents($file);

            if ($data === false) {
                throw new RuntimeException("Could not read --file={$file}.");
            }

            return $data;
        }

        $data = stream_get_contents(STDIN);

        if ($data === false || $data === '') {
            throw new RuntimeException('No tarball on STDIN.');
        }

        return $data;
    }

    /**
     * A fresh scratch directory under storage/ (never public/ota — assets
     * are only ever renamed INTO that tree, never assembled inside it),
     * created before anything else in {@see publish()} can throw, so its
     * caller can always find it to delete in a `finally`, extraction
     * failure included.
     */
    private function makeTempRoot(): string
    {
        $root = storage_path('app/ota-publish-' . Str::random(20));
        mkdir($root, 0700, true);

        return $root;
    }

    /**
     * Writes the tarball to a scratch file under $root and extracts it to a
     * fresh directory beside it — both removed by {@see publish()}'s
     * `finally` deleting the whole of $root, however this call ends.
     *
     * @param string $tarball
     * @param string $root from {@see makeTempRoot()}
     * @return string the extracted directory
     */
    private function extractTarball(string $tarball, string $root): string
    {
        $tarPath = $root . '/upload.tar';
        file_put_contents($tarPath, $tarball);

        $extractTo = $root . '/tree';
        mkdir($extractTo, 0700, true);

        try {
            $archive = new \PharData($tarPath);
            $archive->extractTo($extractTo, overwrite: true);
        } catch (\Throwable $e) {
            throw new RuntimeException('Could not extract the tarball: ' . $e->getMessage());
        } finally {
            @unlink($tarPath);
        }

        return $extractTo;
    }

    private function readFile(string $dir, string $name): string
    {
        $path = $dir . '/' . $name;

        if (!is_file($path)) {
            throw new RuntimeException("Tarball is missing \"{$name}\".");
        }

        $contents = file_get_contents($path);

        if ($contents === false) {
            throw new RuntimeException("Could not read \"{$name}\" from the tarball.");
        }

        return $contents;
    }

    /**
     * RSA-SHA256 PKCS1v15 over the exact manifest bytes, against the
     * committed public certificate — decision 8. The private key never
     * reaches this machine.
     *
     * @param string $body
     * @param string $signatureBase64
     * @return void
     */
    /**
     * M2: which certificate a signature is checked against, chosen by the
     * keyid meta.json names — `ota-certificate.pem` for the original `main`
     * key, `ota-certificate-<keyid>.pem` for one rotated in after it. Refuses
     * a malformed keyid or one with no certificate on disk, rather than
     * falling back to any default — an unknown keyid is exactly the case a
     * rotation exists to make unpublishable.
     */
    private function certificatePathFor(string $keyid): string
    {
        if (!preg_match('/^[a-z0-9-]{1,32}$/', $keyid)) {
            throw new RuntimeException("meta.json names an invalid keyid: {$keyid}.");
        }

        $dir = rtrim((string) config('piju.ota.certificates_dir'), '/');
        $filename = $keyid === 'main' ? 'ota-certificate.pem' : "ota-certificate-{$keyid}.pem";
        $path = $dir . '/' . $filename;

        if (!is_file($path)) {
            throw new RuntimeException("No OTA certificate for keyid \"{$keyid}\" at {$path}.");
        }

        return $path;
    }

    private function verifySignature(string $body, string $signatureBase64, string $certificatePath): void
    {
        $certificate = file_get_contents($certificatePath);
        $publicKey = openssl_pkey_get_public($certificate);

        if ($publicKey === false) {
            throw new RuntimeException('Could not read the OTA certificate.');
        }

        $signature = base64_decode($signatureBase64, strict: true);

        if ($signature === false) {
            throw new RuntimeException('The signature is not valid base64.');
        }

        $result = openssl_verify($body, $signature, $publicKey, OPENSSL_ALGO_SHA256);

        if ($result !== 1) {
            throw new RuntimeException('Signature does not match the manifest against the committed certificate.');
        }
    }

    /**
     * Verifies and installs every asset a manifest names, into
     * `public/ota/<hash>.<ext>` — decision 11. Nothing here trusts the tar
     * entry's own filename: each asset is re-hashed from the bytes that
     * actually landed under a temp name, and only a matching hash is renamed
     * into its content-addressed place.
     *
     * @param string $tempDir the extracted tarball
     * @param array<string, mixed> $manifest
     * @return list<string> the destination paths this call newly wrote —
     *     never one it merely re-verified as already present, so a caller
     *     can undo exactly its own publish on a later failure
     */
    private function installAssets(string $tempDir, array $manifest): array
    {
        $written = [];
        $assets = $manifest['assets'] ?? [];

        if (isset($manifest['launchAsset'])) {
            $assets[] = $manifest['launchAsset'];
        }

        if ($assets === []) {
            throw new RuntimeException('manifest.json names no launchAsset and no assets.');
        }

        $publicOta = public_path('ota');

        if (!is_dir($publicOta)) {
            mkdir($publicOta, 0755, true);
        }

        foreach ($assets as $asset) {
            $hash = $asset['hash'] ?? null;
            $extension = $asset['fileExtension'] ?? null;

            if (!is_string($hash) || $hash === '' || !is_string($extension) || $extension === '') {
                throw new RuntimeException('An asset entry is missing hash or fileExtension.');
            }

            // ⚠️ VALIDATED BEFORE IT EVER BECOMES PART OF A PATH. This
            // string comes from the manifest, not from this Mac — a `..` or
            // a `/` in it would otherwise let a signed manifest name a
            // destination outside public/ota.
            if (!preg_match('/^\.[A-Za-z0-9]{1,10}$/', $extension)) {
                throw new RuntimeException("Asset \"{$hash}\" names an invalid fileExtension: {$extension}.");
            }

            $filename = $hash . $extension;
            $source = $tempDir . '/assets/' . $filename;

            if (!is_file($source)) {
                throw new RuntimeException("manifest.json names asset \"{$filename}\", not present in the tarball.");
            }

            $bytes = file_get_contents($source);

            if ($bytes === false) {
                throw new RuntimeException("Could not read asset \"{$filename}\" from the tarball.");
            }

            if ($this->base64Url(hash('sha256', $bytes, true)) !== $hash) {
                throw new RuntimeException("Asset \"{$filename}\" does not match the sha256 the manifest names.");
            }

            $destination = $publicOta . '/' . $filename;

            // ⚠️ M10: A FILE ALREADY THERE IS RE-HASHED, NEVER ASSUMED
            // CORRECT BECAUSE THE NAME MATCHES. The name IS the claimed hash,
            // so trusting it on a name match would verify nothing at all.
            if (is_file($destination)) {
                $existing = file_get_contents($destination);

                if ($existing === false || $this->base64Url(hash('sha256', $existing, true)) !== $hash) {
                    throw new RuntimeException(
                        "\"{$filename}\" already exists at public/ota and does not match its own name."
                    );
                }

                continue;
            }

            // ⚠️ TEMP FILE, THEN RENAME, BOTH INSIDE public/ota. `rename()`
            // is atomic only on the SAME filesystem, so the dot-temp is
            // written right beside its destination rather than under
            // storage/ — a reader hitting the URL mid-publish either sees
            // nothing yet or sees the whole file, never a partial write, and
            // the rename never has to cross a filesystem boundary.
            $tempAsset = $publicOta . '/.' . Str::random(20) . '.tmp';
            file_put_contents($tempAsset, $bytes);

            try {
                rename($tempAsset, $destination);
            } finally {
                // A dot-temp still here means the rename itself failed — it
                // never lingers in public/ota for a later publish to trip
                // over.
                if (is_file($tempAsset)) {
                    @unlink($tempAsset);
                }
            }

            $written[] = $destination;
        }

        return $written;
    }

    private function base64Url(string $binary): string
    {
        return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
    }

    private function recursiveDelete(string $dir): void
    {
        if (!is_dir($dir)) {
            return;
        }

        $items = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );

        foreach ($items as $item) {
            $item->isDir() ? rmdir($item->getPathname()) : unlink($item->getPathname());
        }

        rmdir($dir);
    }
}
