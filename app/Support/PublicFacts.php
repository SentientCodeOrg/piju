<?php

namespace App\Support;

use App\Services\WorkspaceDeletion;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Waivers;
use Illuminate\Support\Facades\Route;

/**
 * Everything the public pages say that is a FACT rather than prose: prices,
 * limits, the billing month, retention windows, where the product is hosted,
 * who else touches the data, and which features exist yet.
 *
 * ⚠️ ONE ARRAY, HANDED TO THE LANDING PAGE AND TO EVERY PUBLIC PAGE, so the
 * pricing columns cannot disagree with the payments tab and the security page
 * cannot disagree with the privacy policy. Nothing in here is typed into
 * copy: `lang/{locale}/landing.php` says `:month`, `:days`, `:location`, and
 * these are what fill them. The design record is
 * dev-docs/2026-09-03-pijuapp-public-product-page.md §5.
 *
 * ⚠️ TWO OF THESE ARE ROUTE CHECKS, AND THAT IS HOW THE PAGE GROWS WITH THE
 * PRODUCT. The export bullet in "Private by default" and the "apply from
 * Settings" call to action are rendered only when the route that makes them
 * true is registered. Until then the page says nothing about export and tells
 * a not-for-profit to write to us — which is what is true. A sentence about a
 * feature is added by shipping the feature, not by editing the copy.
 *
 * ⚠️ NO DATABASE. Rendered on the sign-in host for a visitor with no account,
 * on the page that must not 500 because something else did. Everything here is
 * config, constants and the route table.
 */
final class PublicFacts
{
    /**
     * @param string $locale The locale the page is rendered in, for the month name.
     * @return array<string, mixed>
     */
    public static function all(string $locale): array
    {
        $trust = (array) config('piju.trust', []);
        $hosting = (array) ($trust['hosting'] ?? []);
        $authHost = (string) config('piju.hosts.auth', '');
        $appHost = (string) config('piju.hosts.app', '');

        $plans = [];
        foreach (Plans::keys() as $key) {
            $plans[] = [
                'key' => $key,
                'label' => Plans::label($key),
                'desc' => Plans::description($key),
                'teams' => Plans::maxTeams($key),
                'seats' => Plans::maxAdmins($key),
                'price' => Plans::price($key),
            ];
        }

        return [
            'locale' => $locale,
            'month' => Plans::billingMonth($locale),
            'billingFrom' => Plans::billingFrom(),
            'charging' => Plans::CHARGING,
            'noticeDays' => Waivers::BILLING_NOTICE_DAYS,
            'plans' => $plans,

            'email' => (string) config('mail.from.address', ''),
            'trust' => $trust,
            'provider' => (string) ($hosting['provider'] ?? ''),
            'location' => (string) ($hosting['location'] ?? ''),
            'subprocessors' => (array) ($trust['subprocessors'] ?? []),

            'authHost' => $authHost,
            'appHost' => $appHost,
            // Where the front door is, as an absolute URL when the split is on
            // — a public page read on the application host still links back to
            // the landing on the other name — and the current origin otherwise.
            'landing' => $authHost !== '' ? 'https://' . $authHost . '/' : url('/'),

            'graceDays' => WorkspaceDeletion::GRACE_DAYS,
            'trashDays' => (int) config('tasks.purge_retention_days'),
            'eventDays' => (int) config('tasks.event_retention_days'),
            'mailDays' => (int) config('tasks.mail_ledger_retention_days'),

            'waiverPlan' => Plans::label(Waivers::PLAN),
            'waiverMonths' => Waivers::MONTHS,
            'waiverNotice' => Waivers::RENEW_NOTICE_DAYS,
            'waiverProof' => Waivers::PROOF_RETENTION_DAYS,

            'exportShipped' => Route::has('app.account.export'),
            'applyShipped' => Route::has('app.workspace.nonprofit.apply'),
        ];
    }
}
