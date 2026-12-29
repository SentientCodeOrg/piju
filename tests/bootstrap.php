<?php

/**
 * What the suite needs before PHPUnit loads a single test.
 *
 * ⚠️ ONE DATABASE PER WORKER, AND IT IS COPIED RATHER THAN MIGRATED. Two
 * sessions sharing `piju_test` do not contend, they DEADLOCK: Tests\TestCase
 * truncates every table it is asked to between tests, so a second run produces
 * `40P01 deadlock detected` on the TRUNCATE and `23505 duplicate key` on
 * fixtures that had just been cleared — a wall of failures in whatever you last
 * touched. That was documented in AGENTS.md as a rule to remember; a rule you
 * have to remember is one that gets forgotten, and it was, by five concurrent
 * runs on one machine. Here it is arithmetic instead.
 *
 * `TEST_TOKEN` is set by paratest (and by `php artisan test --parallel`) to the
 * worker's number. With no token there is one process and one database, exactly
 * as before.

 * ⚠️ AND ONE STORAGE TREE PER WORKER, BECAUSE A DATABASE OF ITS OWN IS ONLY
 * HALF THE SHARED STATE. Two runs against one checkout write their uploads,
 * avatars and logs into ONE `storage/` and delete each other's — see the block
 * that sets `LARAVEL_STORAGE_PATH` below. With no token that tree is the
 * checkout's own `storage/`, exactly as before.
 *
 * ⚠️ AND THE SCHEMA ARRIVES BY `CREATE DATABASE .. TEMPLATE`, WHICH IS THE
 * WHOLE POINT OF THIS FILE NOW. Tests\TestCase used to run `migrate:fresh` on
 * the first test of EVERY process — measured on this schema, **14.7 seconds**,
 * paid once per worker, so a twelve-worker run spent nearly three CPU-minutes
 * replaying twenty-seven migrations twelve times. Postgres can copy a database
 * at the file level instead: measured on the same schema, **350 milliseconds**.
 * Forty times cheaper, and identical by construction — the copy is the
 * template's files.
 *
 * ⚠️ THE TEMPLATE IS REBUILT WHEN THE MIGRATIONS CHANGE, AND NOT OTHERWISE.
 * Its fingerprint is a hash of every file under `database/migrations/`, stored
 * as the database's own COMMENT. A comment rather than a table on purpose: a
 * table would be copied into every worker database, where `SchemaGuardTest`
 * would meet a relation with no `tenant_id` and no recorded reason and be
 * right to complain. `pg_shdescription` is keyed by oid, so a copy inherits
 * nothing.
 *
 * ⚠️ AND IT IS BEST-EFFORT, DELIBERATELY. Every failure here — no root
 * credentials, a template that will not build, a worker database somebody else
 * is connected to — falls back to the old behaviour: the database is left in
 * place and `Tests\TestCase` runs `migrate:fresh` as it always did. The suite
 * gets slower and never wrong. `PIJU_TEST_SCHEMA_READY` is the flag that tells
 * it which happened.
 *
 * ⚠️ THE DATABASE IS CREATED AS `piju_root`, NOT AS THE APPLICATION ROLE.
 * `piju_app` is deliberately NOCREATEDB — it is the role every isolation test
 * asserts the shape of — so the alternative to these lines was granting the
 * application role a privilege in the one environment where its privileges are
 * the subject under test.
 *
 * ⚠️ NOTHING IS DROPPED ON THE WAY OUT, and the leftovers add up: every
 * `PIJU_TEST_SUFFIX` you invent leaves a ~22 MB database behind on a 3.9 GB
 * tmpfs, and when that fills Postgres stops accepting connections at all with
 * `could not write init file: No space left on device` — which reads as a wall
 * of unrelated test failures. `php artisan piju:test-db prune` is the broom.
 */

require __DIR__.'/../vendor/autoload.php';

(static function (): void {
    // ⚠️ TWO WAYS IN, AND THE SECOND IS FOR THE CASE THAT ACTUALLY BIT US.
    // `TEST_TOKEN` isolates the workers of ONE parallel run from each other;
    // `PIJU_TEST_SUFFIX` isolates one whole run from another — a second person,
    // a second agent, a scoped run started while a full one is in flight. That
    // was a hand-written `CREATE DATABASE` in AGENTS.md and it is one variable
    // now, because a rule you have to remember is one that gets forgotten.
    $token = getenv('TEST_TOKEN') ?: ($_SERVER['TEST_TOKEN'] ?? null);

    if ($token === null || $token === false || $token === '') {
        $token = getenv('PIJU_TEST_SUFFIX') ?: ($_SERVER['PIJU_TEST_SUFFIX'] ?? null);
    }

    // A database name, not whatever was in the environment.
    $token = is_string($token) ? preg_replace('/[^A-Za-z0-9_]/', '', $token) : '';

    // ⚠️ READ FROM THE ENVIRONMENT, DEFAULTED TO phpunit.xml's OWN VALUE.
    // PHPUnit applies its `<env>` entries around this file rather than before
    // it, and it does not overwrite a variable that already exists — so the
    // name written below is the one the run uses either way.
    $base = getenv('DB_DATABASE') ?: ($_SERVER['DB_DATABASE'] ?? 'piju_test');
    $database = $token === '' ? $base : $base.'_'.$token;

    // ⚠️ ONE TEMPLATE PER CHECKOUT, NOT ONE PER NAMED RUN. This file runs in
    // paratest's PARENT as well as in each worker: the parent has the suffix
    // and no token, so it rewrites DB_DATABASE to `piju_test_<suffix>`, and the
    // workers then append their token to THAT. Correct for the databases — it
    // is what keeps two concurrent runs off each other — and wrong for the
    // template, which would otherwise be rebuilt from scratch, at 14.7 seconds,
    // for every suffix anybody invents. The root is remembered the first time
    // and inherited by every process below it.
    $rootBase = getenv('PIJU_TEST_BASE') ?: ($_SERVER['PIJU_TEST_BASE'] ?? '');

    if (!is_string($rootBase) || $rootBase === '') {
        $rootBase = $base;
    }

    putenv('PIJU_TEST_BASE='.$rootBase);
    $_ENV['PIJU_TEST_BASE'] = $rootBase;
    $_SERVER['PIJU_TEST_BASE'] = $rootBase;

    $host = getenv('DB_HOST') ?: ($_SERVER['DB_HOST'] ?? '127.0.0.1');
    $port = getenv('DB_PORT') ?: ($_SERVER['DB_PORT'] ?? '5432');
    $owner = getenv('DB_USERNAME') ?: ($_SERVER['DB_USERNAME'] ?? 'piju_app');
    $root = getenv('DB_ROOT_USERNAME') ?: ($_SERVER['DB_ROOT_USERNAME'] ?? 'piju_root');
    $password = getenv('DB_ROOT_PASSWORD') ?: ($_SERVER['DB_ROOT_PASSWORD'] ?? '');

    // Laravel's Env reads $_SERVER first, so all three are written: whichever
    // the framework or a later `<env>` consults, it finds this worker's name.
    putenv('DB_DATABASE='.$database);
    $_ENV['DB_DATABASE'] = $database;
    $_SERVER['DB_DATABASE'] = $database;

    // ── AND A STORAGE TREE OF ITS OWN, FOR THE SAME REASON ──────────────────
    //
    // ⚠️ A DATABASE PER RUN IS ONLY HALF THE SHARED STATE. Two runs against one
    // checkout still share one `storage/`, and this suite writes real files
    // into it: `Storage::fake()` CLEANS its root before handing it over,
    // ProfileAvatarTest and SpaceFaceTest empty their own directory in
    // `setUp()` because the truncation between tests reaches the database and
    // nothing else, and SystemLogTest writes and unlinks
    // `logs/systemlogtest.log` under a fixed name. Whichever run reaches the
    // path second deletes what the first had just written, and the failure
    // surfaces in the OTHER run: `Unable to find a file or directory at path
    // [tasks/1/receipt.pdf]`, a 404 for an avatar stored a line earlier, a log
    // page reading a file somebody else emptied.
    //
    // ⚠️ THE TELL IS THAT THE TWO RUNS FAIL DIFFERENTLY. Measured 2026-09-03,
    // two concurrent `--parallel` runs each carried the non-passing tests a run
    // has on its own and then a handful more, every one of them file-backed,
    // and not the same handful. Reduced to the eight file-backed files and
    // started in pairs three times over: 32 non-passing across the 16 runs,
    // every one of which passes when the file runs alone. A defect is in both
    // lists; a race is in whichever run lost it.
    //
    // ⚠️ THE WHOLE TREE MOVES, AND POINTING THE TWO DISKS SOMEWHERE ELSE WOULD
    // NOT HAVE DONE IT. `Storage::fake()` roots itself at
    // `storage_path('framework/testing/disks/..')` inside the framework, where
    // no `filesystems.disks.*` of ours can reach it, and SystemLogTest builds
    // its path out of `storage_path('logs/..')` directly.
    // `LARAVEL_STORAGE_PATH` is the one lever `Application::storagePath()`
    // reads, so the disks, the logs and the compiled views all move together.
    //
    // ⚠️ NAMED AFTER THE DATABASE, WHICH IS WHAT KEEPS THE TWO IN STEP — and
    // what makes the parent-then-worker composition described above do this job
    // as well: the parent resolves `piju_test_<suffix>`, the worker appends its
    // token, and the tree follows that name. The files are then isolated
    // exactly as well as the schema is and never better, so naming a second run
    // with `PIJU_TEST_SUFFIX` separates both at once.
    if ($token !== '') {
        $storage = dirname(__DIR__).'/storage/test-runs/'.$database;

        // ⚠️ THE SKELETON IS BUILT HERE BECAUSE ONE OF THESE IS READ BEFORE
        // ANYTHING WOULD CREATE IT, AND READS AS NOTHING WHEN IT IS MISSING:
        // the framework's own default for `view.compiled` is
        // `realpath(storage_path('framework/views'))`, and `realpath()` of a
        // directory that is not there is `false`. An incomplete tree therefore
        // does not fail, it hands the Blade compiler no path at all.
        foreach (['app/private', 'app/public', 'framework/cache/data', 'framework/testing/disks', 'framework/views', 'logs'] as $directory) {
            $path = $storage.'/'.$directory;

            // Ten workers create `storage/test-runs` in the same millisecond;
            // the nine that lose that race want the directory, not the warning.
            if (!is_dir($path) && !@mkdir($path, 0777, true) && !is_dir($path)) {
                throw new RuntimeException('The test storage tree could not be created at '.$path);
            }
        }

        // ⚠️ `$_ENV` AND `$_SERVER`, NEVER `putenv()`: those two superglobals
        // are what `Application::storagePath()` reads, and nothing else. They
        // are also deliberately not exported to the workers the way
        // `DB_DATABASE` is — every worker runs this file and resolves its own
        // tree from its own name.
        $_ENV['LARAVEL_STORAGE_PATH'] = $storage;
        $_SERVER['LARAVEL_STORAGE_PATH'] = $storage;

        // ⚠️ AND NOTHING SWEEPS IT HERE. `php artisan piju:test-db prune` is
        // the broom: it removes the tree of every database it drops — they
        // share a name for exactly that reason — and any tree whose database
        // is already gone, once the tree is half an hour old. The age matters
        // because of the order of THIS file: the tree is made above and the
        // database below, with a schema template possibly built in between, so
        // for those seconds a live run has files and no database.
        //
        // What a run leaves behind meanwhile is what one shared `storage/`
        // always left behind, and the tests that keep real files already clear
        // their own directory before using it — they had to, under one tree.
    }

    try {
        $admin = new PDO(
            sprintf('pgsql:host=%s;port=%s;dbname=postgres', $host, $port),
            $root,
            $password,
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
        );
    } catch (Throwable) {
        // No root, no template, no worker database. `migrate:fresh` against
        // whatever is configured is the fallback, and it is what used to happen.
        return;
    }

    $quote = static fn (string $name): string => '"'.str_replace('"', '""', $name).'"';

    $exists = static function (PDO $pdo, string $name): bool {
        $found = $pdo->prepare('SELECT 1 FROM pg_database WHERE datname = ?');
        $found->execute([$name]);

        return $found->fetchColumn() !== false;
    };

    // ⚠️ EVERY MIGRATION FILE, BY CONTENT. An EDITED migration changes no
    // filename and would otherwise be copied out of a stale template into every
    // worker — the suite then asserting against a schema nobody has any more,
    // which is the exact failure `migrate:fresh` was chosen over `migrate` to
    // avoid in the first place.
    $files = glob(__DIR__.'/../database/migrations/*.php') ?: [];
    sort($files);
    $fingerprint = hash('sha256', implode('', array_map(
        static fn (string $path): string => $path.':'.(string) hash_file('sha256', $path),
        $files
    )));

    $template = $rootBase.'_tpl';
    $ready = false;

    // ⚠️ A SUFFIX OF `tpl` WOULD NAME THE TEMPLATE ITSELF, and the run would
    // then drop the thing it was about to copy from. Rare, cheap to rule out,
    // and the fallback is the path that always worked.
    if ($database === $template) {
        fwrite(STDERR, "PIJU_TEST_SUFFIX=tpl names the schema template; using migrate:fresh instead.\n");

        try {
            if (!$exists($admin, $database)) {
                $admin->exec('CREATE DATABASE '.$quote($database).' OWNER '.$quote($owner));
            }
        } catch (Throwable) {
            // Nothing left to try.
        }

        return;
    }

    try {
        // ⚠️ ONE BUILDER AT A TIME, AND ONE COPIER AT A TIME. `CREATE DATABASE
        // .. TEMPLATE` refuses while any session is connected to the source, and
        // building the template connects to it. Two runs starting together would
        // otherwise race: one migrating, one copying, and the copy failing with
        // `source database is being accessed by other users` for a reason that
        // looks like nothing to do with the test being run.
        $admin->exec("SELECT pg_advisory_lock(hashtext('piju_test_template'))");

        $current = null;

        if ($exists($admin, $template)) {
            $comment = $admin->prepare(
                'SELECT shobj_description(oid, \'pg_database\') FROM pg_database WHERE datname = ?'
            );
            $comment->execute([$template]);
            $current = $comment->fetchColumn() ?: null;
        }

        if ($current !== $fingerprint) {
            $admin->exec('DROP DATABASE IF EXISTS '.$quote($template).' WITH (FORCE)');
            $admin->exec('CREATE DATABASE '.$quote($template).' OWNER '.$quote($owner));

            // ⚠️ A SUBPROCESS, BECAUSE THE FRAMEWORK IS NOT BOOTED YET. This
            // file runs before PHPUnit has loaded anything of Laravel's, so
            // there is no container to call `migrate` on. The environment is
            // passed explicitly: `.env` points at the DEVELOPMENT cluster on
            // 5433, and inheriting it would migrate the database you are
            // working against.
            $env = [
                'APP_ENV' => 'testing',
                'DB_CONNECTION' => 'pgsql',
                'DB_HOST' => $host,
                'DB_PORT' => $port,
                'DB_DATABASE' => $template,
            ];

            // ⚠️ `env`, AND ONLY THE VALUES QUOTED. `escapeshellarg('A=b')`
            // yields `'A=b'`, which a shell reads as the NAME OF A COMMAND
            // rather than as an assignment — `sh: APP_ENV=testing: command not
            // found`, printed to a stream nobody was reading, and the template
            // silently never built.
            $assignments = [];

            foreach ($env as $name => $value) {
                $assignments[] = $name.'='.escapeshellarg((string) $value);
            }

            $command = 'cd '.escapeshellarg(dirname(__DIR__)).' && env '
                .implode(' ', $assignments).' '
                .escapeshellarg(PHP_BINARY).' artisan migrate --force --no-interaction 2>&1';

            exec($command, $output, $status);

            if ($status !== 0) {
                // ⚠️ LOUD, AND THEN OUT OF THE WAY. A half-migrated template
                // copied into twelve workers is twelve suites failing on a
                // schema, so it is dropped rather than kept — and the run
                // continues on `migrate:fresh`, slowly and correctly.
                fwrite(STDERR, "Could not build the test schema template:\n".implode("\n", $output)."\n");
                $admin->exec('DROP DATABASE IF EXISTS '.$quote($template).' WITH (FORCE)');
            } else {
                $admin->exec('COMMENT ON DATABASE '.$quote($template).' IS '.$admin->quote($fingerprint));
                $current = $fingerprint;
            }
        }

        if ($current === $fingerprint) {
            // ⚠️ DROPPED AND RE-COPIED EVERY RUN, not reused. A worker database
            // left by an earlier run holds that run's schema and, after a
            // crash, its rows; `migrate:fresh` used to be what made that not
            // matter. FORCE because a previous run's connection can outlive it.
            $admin->exec('DROP DATABASE IF EXISTS '.$quote($database).' WITH (FORCE)');
            $admin->exec(
                'CREATE DATABASE '.$quote($database).' TEMPLATE '.$quote($template).' OWNER '.$quote($owner)
            );
            $ready = true;
        }
    } catch (Throwable $e) {
        fwrite(STDERR, 'Test schema template unavailable, falling back to migrate:fresh: '.$e->getMessage()."\n");
    } finally {
        try {
            $admin->exec("SELECT pg_advisory_unlock(hashtext('piju_test_template'))");
        } catch (Throwable) {
            // The connection is going away with the process either way.
        }
    }

    if ($ready) {
        // Tests\TestCase reads this and skips the first `migrate:fresh`.
        putenv('PIJU_TEST_SCHEMA_READY=1');
        $_ENV['PIJU_TEST_SCHEMA_READY'] = '1';
        $_SERVER['PIJU_TEST_SCHEMA_READY'] = '1';

        return;
    }

    // ⚠️ THE OLD PATH, UNCHANGED. Make sure the database exists and let
    // `migrate:fresh` fill it.
    try {
        if (!$exists($admin, $database)) {
            $admin->exec('CREATE DATABASE '.$quote($database).' OWNER '.$quote($owner));
        }
    } catch (Throwable) {
        // Nothing left to try; the connection error the suite raises next says
        // more than anything this could print.
    }
})();
