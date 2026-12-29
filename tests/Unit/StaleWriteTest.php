<?php

/**
 * ⚠️ THE POINT OF THESE IS THAT THE GUARD FIRES, NOT THAT IT EXISTS. A detector
 * for a silent failure is itself silent when it is broken: it finds nothing,
 * every commit goes through, and the screen is identical to a clean tree. So
 * each case here builds a real repository, stages a real revert, and asserts
 * the finding — and every negative case is a shape that MUST still commit.
 */

namespace Tests\Unit;

use App\Support\Git\StaleWrite;
use PHPUnit\Framework\TestCase;

class StaleWriteTest extends TestCase
{
    private string $root;

    protected function setUp(): void
    {
        parent::setUp();

        $this->root = sys_get_temp_dir() . '/stale-write-' . bin2hex(random_bytes(6));
        mkdir($this->root);

        $this->git('init --initial-branch=main');
        $this->git('config user.email guard@piju.test');
        $this->git('config user.name Guard');
    }

    protected function tearDown(): void
    {
        exec('rm -rf ' . escapeshellarg($this->root));

        parent::tearDown();
    }

    public function test_it_names_the_commit_an_exact_old_copy_would_put_back(): void
    {
        $this->commit('a.php', "<?php\nfunction one() { return 1; }\n", 'the first version');
        $original = file_get_contents($this->root . '/a.php');

        $this->commit(
            'a.php',
            "<?php\nfunction one() { return 1; }\nfunction two() { return 2; }\n",
            'a second function nobody may lose'
        );

        $findings = $this->stage('a.php', $original);

        $this->assertCount(1, $findings, 'an exact old copy should be refused');
        $this->assertSame('stale copy', $findings[0]['kind']);
        $this->assertSame('a second function nobody may lose', $findings[0]['subject']);
    }

    public function test_it_names_a_commit_an_edited_stale_copy_would_put_back(): void
    {
        // The sweep case: the file was read from an old checkout, transformed,
        // and written back — so it matches no blob in history and check A is blind.
        $this->commit('b.php', "<?php\nconst NAME = 'PijuApp';\n", 'the first version');

        $this->commit(
            'b.php',
            "<?php\nconst NAME = 'PijuApp';\nconst PALETTE = ['ink', 'paper', 'accent'];\n"
                . "const ON_COLOUR = '#ffffff';\nconst GROUND = '#101014';\n",
            'the whole dark-mode layer'
        );

        $swept = "<?php\nconst NAME = 'PiJu';\n";

        $findings = $this->stage('b.php', $swept);

        $this->assertCount(1, $findings, 'a transformed stale copy should be refused too');
        $this->assertSame('reverts a commit', $findings[0]['kind']);
        $this->assertSame('the whole dark-mode layer', $findings[0]['subject']);
    }

    public function test_an_ordinary_edit_on_top_of_the_current_version_commits(): void
    {
        $this->commit('c.php', "<?php\nconst NAME = 'PijuApp';\n", 'the first version');
        $this->commit(
            'c.php',
            "<?php\nconst NAME = 'PijuApp';\nconst PALETTE = ['ink', 'paper', 'accent'];\n"
                . "const ON_COLOUR = '#ffffff';\nconst GROUND = '#101014';\n",
            'the whole dark-mode layer'
        );

        $onTop = "<?php\nconst NAME = 'PiJu';\nconst PALETTE = ['ink', 'paper', 'accent'];\n"
            . "const ON_COLOUR = '#ffffff';\nconst GROUND = '#101014';\n";

        $this->assertSame([], $this->stage('c.php', $onTop), 'the rename kept the layer, so it must commit');
    }

    public function test_a_new_file_has_nothing_to_put_back(): void
    {
        $this->commit('d.php', "<?php\nconst NAME = 'PijuApp';\n", 'the first version');

        $this->assertSame([], $this->stage('e.php', "<?php\nconst OTHER = 1;\n"));
    }

    public function test_a_change_that_only_adds_is_never_a_revert(): void
    {
        $this->commit('f.php', "<?php\nconst NAME = 'PijuApp';\n", 'the first version');
        $this->commit(
            'f.php',
            "<?php\nconst NAME = 'PijuApp';\nconst PALETTE = ['ink', 'paper', 'accent'];\n"
                . "const ON_COLOUR = '#ffffff';\nconst GROUND = '#101014';\n",
            'the whole dark-mode layer'
        );

        $added = file_get_contents($this->root . '/f.php') . "const EXTRA = 'something new entirely';\n";

        $this->assertSame([], $this->stage('f.php', $added));
    }

    /** @return list<array{path:string,kind:string,commit:string,subject:string,detail:string}> */
    private function stage(string $path, string $contents): array
    {
        file_put_contents($this->root . '/' . $path, $contents);
        $this->git('add ' . escapeshellarg($path));

        $entry = $this->git('ls-files -s -- ' . escapeshellarg($path));
        preg_match('/^\d+ ([0-9a-f]{40})/', $entry, $m);

        return (new StaleWrite($this->root))->findings([$path => $m[1]]);
    }

    private function commit(string $path, string $contents, string $message): void
    {
        file_put_contents($this->root . '/' . $path, $contents);
        $this->git('add ' . escapeshellarg($path));
        $this->git('commit -m ' . escapeshellarg($message));
    }

    private function git(string $args): string
    {
        return trim((string) shell_exec('git -C ' . escapeshellarg($this->root) . ' ' . $args . ' 2>/dev/null'));
    }
}
