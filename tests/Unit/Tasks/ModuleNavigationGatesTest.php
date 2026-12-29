<?php

namespace Tests\Unit\Tasks;

use App\Services\ModuleNavigation;
use PHPUnit\Framework\TestCase;

/**
 * The three gates `permitted()` runs, and the fact that each fails closed.
 *
 * ⚠️ A FIXTURE NAVIGATION, NOT `TasksNavigation`. What is asserted here is the
 * ALGORITHM — that a key listed in one of the three tables is dropped unless
 * its callable says yes — and pinning that to whichever tabs the product ships
 * today would make every future tab move a red test in a file about filtering.
 * `TasksNavigationTest` is where the real tables are held to their contents.
 *
 * ⚠️ PURE PHP, NO APP. The class is written with no container precisely so
 * these tables can be exercised without booting one; the gates arrive as
 * callables for the same reason.
 */
class ModuleNavigationGatesTest extends TestCase
{
    private const ENTRIES = [
        'open' => [],
        'editable' => [],
        'platform' => [],
        'workspace' => [],
    ];

    private static function yes(): callable
    {
        return static fn (): bool => true;
    }

    private static function no(): callable
    {
        return static fn (): bool => false;
    }

    public function testAnAdminOnlyEntryIsOfferedToWhoeverRunsTheWorkspace(): void
    {
        $permitted = GatesFixtureNavigation::permitted(
            self::ENTRIES,
            static fn (): bool => true,
            self::yes(),
            self::yes()
        );

        $this->assertSame(
            ['open', 'editable', 'platform', 'workspace'],
            array_keys($permitted)
        );
    }

    public function testAnAdminOnlyEntryIsWithheldFromAMember(): void
    {
        $permitted = GatesFixtureNavigation::permitted(
            self::ENTRIES,
            static fn (): bool => true,
            self::yes(),
            self::no()
        );

        $this->assertArrayNotHasKey('workspace', $permitted);
        $this->assertArrayHasKey('platform', $permitted, 'the other gates must be untouched');
        $this->assertArrayHasKey('open', $permitted);
    }

    /**
     * ⚠️ THE DEFAULT IS NO, WHICH IS THE HARMLESS DIRECTION. A caller that
     * forgets the callable hides the entry from everybody: a missing tab is a
     * bug report, an offered one is a screen somebody was not meant to be
     * shown. The superadmin gate already carries this rule; the third one has
     * to carry it too or the two disagree about what forgetting means.
     */
    public function testAnOmittedTenantAdminCallableWithholdsTheEntry(): void
    {
        $permitted = GatesFixtureNavigation::permitted(
            self::ENTRIES,
            static fn (): bool => true,
            self::yes()
        );

        $this->assertArrayNotHasKey('workspace', $permitted);
    }

    /**
     * The three gates are independent: running a workspace is not a module
     * permission and does not stand in for one.
     */
    public function testRunningTheWorkspaceDoesNotGrantAnEditOnlyEntry(): void
    {
        $permitted = GatesFixtureNavigation::permitted(
            self::ENTRIES,
            static fn (): bool => false,
            self::yes(),
            self::yes()
        );

        $this->assertArrayNotHasKey('editable', $permitted);
        $this->assertArrayHasKey('workspace', $permitted);
    }

    /** And the reverse: an editor who does not run the workspace is still a member. */
    public function testEditingDoesNotGrantAnAdminOnlyEntry(): void
    {
        $permitted = GatesFixtureNavigation::permitted(
            self::ENTRIES,
            static fn (): bool => true,
            self::no(),
            self::no()
        );

        $this->assertArrayNotHasKey('workspace', $permitted);
        $this->assertArrayNotHasKey('platform', $permitted);
        $this->assertArrayHasKey('editable', $permitted);
    }

    /** A navigation that lists nothing is gated by nothing — the base default. */
    public function testTheBaseDefaultGatesNothing(): void
    {
        $this->assertSame([], ModuleNavigation::adminOnly());
    }
}

/**
 * One entry behind each gate, and one behind none.
 */
class GatesFixtureNavigation extends ModuleNavigation
{
    public static function prefix(): string
    {
        return '';
    }

    public static function rootPage(): string
    {
        return 'open';
    }

    public static function items(): array
    {
        return [];
    }

    public static function groups(): array
    {
        return [];
    }

    public static function mobilePrimary(): array
    {
        return [];
    }

    public static function editOnly(): array
    {
        return ['editable'];
    }

    public static function superadminOnly(): array
    {
        return ['platform'];
    }

    public static function adminOnly(): array
    {
        return ['workspace'];
    }

    protected static function pagePrefixes(): array
    {
        return [];
    }

    protected static function pageToSidebar(): array
    {
        return [];
    }

    protected static function pageToGroup(): array
    {
        return [];
    }
}
