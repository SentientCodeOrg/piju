<?php

/**
 * Test Databases Command
 *
 * Lists and drops the per-run databases the suite leaves on the TEST cluster.
 *
 * ⚠️ THIS EXISTS BECAUSE NOTHING EVER CLEANED UP AND THE FAILURE IS UNRELATED
 * TO ITS CAUSE. `tests/bootstrap.php` gives each parallel worker and each named
 * run its own database and drops none of them; each is about 22 MB, and the
 * test cluster's data directory is a 3.9 GB tmpfs. Fill it and Postgres stops
 * accepting connections at all —
 *
 *     FATAL:  could not write init file: No space left on device
 *
 * — which arrives as a wall of failures in whatever you last touched, on a
 * cluster that looks up and healthy. Recovering means restarting the container,
 * which is safe here and safe nowhere else: `docker-compose.yml` says the point
 * of the tmpfs is that nothing survives.
 *
 * ⚠️ IT TALKS TO 5434, NOT TO THE APPLICATION'S OWN CONNECTION. `config/database.php`
 * points at the development cluster on 5433, which is the database you are
 * working against and must never be swept. The defaults here are phpunit.xml's
 * values and the connection is opened by hand, so this command cannot be aimed
 * at the wrong cluster by an environment variable it did not read.
 *
 * ⚠️ AND IT ONLY EVER DROPS A NAME IT RECOGNISES. `piju_test` and
 * `piju_test_<token>` and nothing else — never `piju`, never a template, never
 * anything a pattern happened to match. A database with somebody connected to
 * it is skipped unless you say `--force`, because that somebody is a test run.
 *
 * ⚠️ AND THE STORAGE TREE GOES WITH THE DATABASE, because a run leaves two
 * things behind and one broom that finishes half the job is a broom nobody
 * remembers is only half. `tests/bootstrap.php` gives each run
 * `storage/test-runs/<database>` for its uploads, avatars and logs — named
 * after the database precisely so the two can be swept together — so what is
 * dropped here is dropped there. A database that is SKIPPED keeps its tree:
 * skipped means somebody is running.
 *
 * ⚠️ A TREE WITH NO DATABASE IS SWEPT ONLY ONCE IT IS HALF AN HOUR OLD, and
 * the reason is an ordering nothing else would show you: the bootstrap makes
 * the TREE first and the database afterwards, and in between it may spend
 * 14.7 seconds building the schema template. For those seconds a perfectly
 * live run looks exactly like litter. The age is what tells them apart.
 *
 * Usage:
 *   php artisan piju:test-db                 list what is there
 *   php artisan piju:test-db prune           drop the per-run databases and trees
 *   php artisan piju:test-db prune --all     the schema template too
 *   php artisan piju:test-db prune --force   even ones with live connections
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Support\TestRunStorage;
use Illuminate\Console\Command;
use PDO;
use Throwable;

class TestDatabases extends Command
{
    /** @var string */
    protected $signature = 'piju:test-db
        {action=list : list or prune}
        {--host=127.0.0.1 : The test cluster host}
        {--port=5434 : The test cluster port — NOT 5433, which is development}
        {--user= : A role that may drop databases (default DB_ROOT_USERNAME)}
        {--password= : Its password (default DB_ROOT_PASSWORD)}
        {--base=piju_test : The database name the suite builds its own from}
        {--all : Include the schema template}
        {--force : Drop databases that still have connections}
        {--yes : Do not ask}';

    /** @var string */
    protected $description = 'List or drop the per-run databases and storage trees the test suite leaves behind';

    /**
     * How old a storage tree with no database must be before it is litter.
     *
     * @var int
     */
    private const ORPHAN_AGE = 1800;

    /**
     * @return int
     */
    public function handle(): int
    {
        $action = (string) $this->argument('action');

        if (!in_array($action, ['list', 'prune'], true)) {
            $this->error('Say either "list" or "prune".');

            return self::FAILURE;
        }

        $base = (string) $this->option('base');

        if (preg_match('/^[a-z][a-z0-9_]*$/', $base) !== 1) {
            $this->error('That is not a database name.');

            return self::FAILURE;
        }

        try {
            $pdo = $this->connect();
        } catch (Throwable $e) {
            $this->error('Could not reach the test cluster: '.$e->getMessage());
            $this->line('Is it up? `docker compose up -d db-test` — and see --host, --port and --password.');

            return self::FAILURE;
        }

        $rows = $this->databases($pdo, $base);
        $storage = TestRunStorage::inCheckout();
        $trees = $storage->trees($base);

        // ⚠️ A TREE WITHOUT ITS DATABASE IS STILL THIS COMMAND'S BUSINESS.
        // Every database pruned before the trees existed left one, and so does
        // anybody who drops a database by hand — litter that no other broom
        // sweeps, which is how it accumulates unnoticed.
        $orphans = array_diff_key($trees, array_flip(array_column($rows, 'name')));

        if ($rows === [] && $orphans === []) {
            $this->info('Nothing on the test cluster to clean up.');

            return self::SUCCESS;
        }

        if ($rows !== []) {
            $this->table(
                ['database', 'size', 'connections', 'files', 'what'],
                array_map(function (array $row) use ($base, $trees, $storage): array {
                    return [
                        $row['name'],
                        $row['size'],
                        $row['connections'],
                        isset($trees[$row['name']]) ? $this->human($storage->bytes($row['name'])) : '—',
                        match (true) {
                            str_ends_with($row['name'], '_tpl') => 'schema template',
                            $row['name'] === $base => 'the unsuffixed run',
                            default => 'one run',
                        },
                    ];
                }, $rows)
            );
        }

        if ($orphans !== []) {
            $this->line(sprintf(
                '%d storage tree(s) with no database: %s',
                count($orphans),
                implode(', ', array_keys($orphans))
            ));
        }

        if ($action === 'list') {
            return self::SUCCESS;
        }

        $doomed = array_values(array_filter($rows, function (array $row): bool {
            // ⚠️ THE TEMPLATE IS THE ONE THING WORTH KEEPING. Dropping it costs
            // the next run a full `migrate` — 14.7 seconds, measured — to build
            // it again, which is the whole cost this arrangement removes.
            // ⚠️ ANY `_tpl`, NOT ONLY THIS BASE'S. Another run in the tree can
            // be working under its own DB_DATABASE and have built its own
            // template; dropping that one costs somebody else the 14.7 seconds
            // this whole arrangement exists to save.
            if (str_ends_with($row['name'], '_tpl') && !$this->option('all')) {
                return false;
            }

            // ⚠️ AND A LIVE ONE IS SOMEBODY ELSE'S RUN IN FLIGHT. Dropping it
            // ends their suite with an error that names none of this.
            if ($row['connections'] > 0 && !$this->option('force')) {
                return false;
            }

            return true;
        }));

        // ⚠️ AND THE ORPHANS ARE ONLY SWEPT ONCE THEY ARE OLD. The bootstrap
        // creates the TREE before the database — and may spend 14.7 seconds
        // building the schema template in between — so for those seconds a run
        // that has only just started is indistinguishable from litter. Half an
        // hour is far longer than that window and far longer than a suite,
        // whose own directory is stamped when it is created and not touched
        // again.
        $stale = array_filter(
            $orphans,
            fn (string $path, string $name): bool => $storage->modifiedAt($name) < time() - self::ORPHAN_AGE,
            ARRAY_FILTER_USE_BOTH
        );

        if ($doomed === [] && $stale === []) {
            $this->info('Nothing to drop. Live databases are skipped; --force includes them.');

            // ⚠️ SAYING WHY, BECAUSE THE LINE ABOVE TALKS ABOUT CONNECTIONS AND
            // A TREE HAS NONE. Left unexplained, "nothing to drop" over a
            // listing that just named a tree reads as the command ignoring it.
            if ($orphans !== []) {
                $this->line(sprintf(
                    'The %d tree(s) above are newer than %d minutes, which is what a run that has only just started looks like.',
                    count($orphans),
                    (int) (self::ORPHAN_AGE / 60)
                ));
            }

            return self::SUCCESS;
        }

        $this->newLine();

        if ($doomed !== []) {
            $this->warn(sprintf(
                'About to DROP %d database(s), and the storage tree of each: %s',
                count($doomed),
                implode(', ', array_column($doomed, 'name'))
            ));
        }

        if ($stale !== []) {
            $this->warn(sprintf(
                'And %d storage tree(s) whose database is already gone: %s',
                count($stale),
                implode(', ', array_keys($stale))
            ));
        }

        if (!$this->option('yes') && !$this->confirm('Drop them?', false)) {
            $this->line('Left alone.');

            return self::SUCCESS;
        }

        $dropped = 0;
        $swept = 0;

        foreach ($doomed as $row) {
            try {
                // FORCE, because a crashed run's connection can outlive it —
                // and every one of these is disposable by construction.
                $pdo->exec('DROP DATABASE IF EXISTS "'.str_replace('"', '""', $row['name']).'" WITH (FORCE)');
                $dropped++;
            } catch (Throwable $e) {
                $this->error(sprintf('%s: %s', $row['name'], $e->getMessage()));

                // ⚠️ THE TREE STAYS WHEN THE DATABASE DOES. A database that
                // would not drop is one somebody is using, and taking its files
                // away is the half of the pair that breaks a running suite
                // rather than merely leaving one behind.
                continue;
            }

            if (isset($trees[$row['name']]) && $storage->remove($base, $row['name'])) {
                $swept++;
            }
        }

        foreach (array_keys($stale) as $name) {
            if ($storage->remove($base, $name)) {
                $swept++;
            } else {
                $this->error(sprintf('%s: the storage tree would not go.', $name));
            }
        }

        $this->info(sprintf('Dropped %d of %d, and swept %d storage tree(s).', $dropped, count($doomed), $swept));

        return $dropped === count($doomed) ? self::SUCCESS : self::FAILURE;
    }

    /**
     * A size a person reads, for the column beside `pg_size_pretty`.
     *
     * @param int $bytes
     * @return string
     */
    private function human(int $bytes): string
    {
        if ($bytes < 1024) {
            return $bytes.' bytes';
        }

        $units = ['kB', 'MB', 'GB'];
        $size = $bytes / 1024;
        $unit = 0;

        while ($size >= 1024 && $unit < count($units) - 1) {
            $size /= 1024;
            $unit++;
        }

        return sprintf('%.0f %s', $size, $units[$unit]);
    }

    /**
     * @return PDO
     */
    private function connect(): PDO
    {
        // ⚠️ THE DEFAULTS ARE docker-compose.yml's, NOT `.env`'s. `.env` carries
        // no `DB_ROOT_*` at all — those live in phpunit.xml, which this command
        // is not running under — so falling back to an empty password gave
        // `fe_sendauth: no password supplied` and read as the cluster being
        // down. The test cluster's root credentials are in the compose file and
        // are the same on every checkout, because nothing on it is a secret:
        // its entire contents are rebuilt by the next test run.
        $user = (string) ($this->option('user') ?: env('DB_ROOT_USERNAME', 'piju_root'));
        $password = (string) ($this->option('password') ?? '');

        if ($password === '') {
            $password = (string) env('DB_ROOT_PASSWORD', 'piju_root');
        }

        return new PDO(
            sprintf('pgsql:host=%s;port=%s;dbname=postgres', $this->option('host'), $this->option('port')),
            $user,
            $password,
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
        );
    }

    /**
     * Every database this suite could have made, and nothing else.
     *
     * @param PDO $pdo
     * @param string $base
     * @return array<int, array{name: string, size: string, connections: int}>
     */
    private function databases(PDO $pdo, string $base): array
    {
        // ⚠️ THE PATTERN IS THE SAFETY, so it is matched in PHP as well as in
        // SQL: `LIKE 'piju_test%'` would also take `piju_testing_notes`, and a
        // command that drops databases has to be boring about this.
        $statement = $pdo->prepare(
            'SELECT d.datname AS name,
                    pg_size_pretty(pg_database_size(d.datname)) AS size,
                    (SELECT count(*) FROM pg_stat_activity a WHERE a.datname = d.datname) AS connections
               FROM pg_database d
              WHERE d.datname LIKE ?
                AND NOT d.datistemplate
              ORDER BY d.datname'
        );
        $statement->execute([$base.'%']);

        $rows = [];

        foreach ($statement->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $name = (string) $row['name'];

            if (preg_match('/^'.preg_quote($base, '/').'(_[A-Za-z0-9_]+)?$/', $name) !== 1) {
                continue;
            }

            $rows[] = [
                'name' => $name,
                'size' => (string) $row['size'],
                'connections' => (int) $row['connections'],
            ];
        }

        return $rows;
    }
}
