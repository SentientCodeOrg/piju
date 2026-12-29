<?php

namespace App\Services;

use App\Support\Tenancy\Plans;

/**
 * The Collaboration section's own pages, in the order its sub-nav reads.
 *
 * ⚠️ NOT A NAV GROUP, AND THAT IS THE POINT. `TasksNavigation::groups()` draws
 * tab strips from fixed paths, and every page here has to carry `?workspace=`
 * — the section is the one part of the product whose subject is not the
 * session's workspace. So the table lives here, pure PHP and translation KEYS
 * like the rail's own, and app/workspace/nav.blade.php appends the workspace
 * to each path as it draws them. It was inlined in that Blade file until the
 * section grew a sixth page; a table inside a view is a table nothing can test.
 *
 * ⚠️ REMINDERS IS HERE AND NOT ON A SETTINGS BAR. It writes `settings` rows,
 * which are tenant-scoped — one admin's change is everybody's Monday — which
 * is exactly what General, AI assist and Payments are. It was the only tab
 * left on a rail item called Settings, and the item went with it: one owner
 * per surface, see dev-docs/2026-09-03-pijuapp-settings-surfaces.md.
 *
 * ⚠️ NOT `final`, for the reason TasksNavigation is not: a host that adds a
 * page to the section subclasses and merges.
 */
class WorkspaceSection
{
    /**
     * @return array<string, array{path: string, label: string, icon: string}>
     */
    public static function pages(): array
    {
        return [
            'general'   => ['path' => '/workspace',           'label' => 'app.workspace_general',  'icon' => 'fas fa-building'],
            'people'    => ['path' => '/workspace/people',    'label' => 'app.workspace_people',   'icon' => 'fas fa-users'],
            'teams'     => ['path' => '/workspace/teams',     'label' => 'app.teams',              'icon' => 'fas fa-user-group'],
            // ⚠️ AFTER TEAMS AND BEFORE AI ASSIST. The clock everybody shares
            // is a fact about how the workspace works, like its people and its
            // teams; the two after it are about what it spends.
            'reminders' => ['path' => '/workspace/reminders', 'label' => 'app.reminders',          'icon' => 'fas fa-clock'],
            'ai'        => ['path' => '/workspace/ai',        'label' => 'app.ai_assist',          'icon' => 'fas fa-wand-magic-sparkles'],
            'payments'  => ['path' => '/workspace/payments',  'label' => 'app.workspace_payments', 'icon' => 'fas fa-credit-card'],
        ];
    }

    /**
     * The pages one workspace shows. A personal workspace is one person's own
     * space: no People, no Teams (absent, not locked), and no Payments while it
     * is on a free plan.
     *
     * @return array<string, array{path: string, label: string, icon: string}>
     */
    public static function pagesFor(bool $personal, string $plan): array
    {
        $hide = [];

        if ($personal) {
            $hide = ['people', 'teams'];
        }

        if ($personal && Plans::price($plan) === 0) {
            $hide[] = 'payments';
        }

        return array_diff_key(static::pages(), array_flip($hide));
    }

    /**
     * The label KEY of the page at a path, or null for a path that is not one
     * of the section's — what the settings search shows as the "where" of a
     * hit that leaves the dialog for a page.
     */
    public static function labelFor(string $path): ?string
    {
        foreach (static::pages() as $page) {
            if ($page['path'] === $path) {
                return $page['label'];
            }
        }

        return null;
    }
}
