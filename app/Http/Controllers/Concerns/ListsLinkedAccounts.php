<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Identity;
use App\Models\User;
use App\Services\Auth\Social\SocialProviders;

/**
 * The accounts that sign a person in from elsewhere, and the ones they could
 * still add — what the Security tab's "linked accounts" block draws.
 *
 * ⚠️ MOVED OUT OF ProfileController WITH THE BLOCK. The block lived on the
 * Profile tab and these two helpers were private there; the Security tab is
 * "how you get in" and holds it now (settings-surfaces plan, §6g). The unlink
 * route stays on the profile controller and reads none of this — it takes the
 * identity by id — so SecurityController is the trait's one reader. A trait
 * rather than private methods there so that the next tab to list identities
 * has something to `use` instead of something to copy.
 */
trait ListsLinkedAccounts
{
    /**
     * @return array{identities: \Illuminate\Support\Collection, socialLinkable: array}
     */
    protected function linkedAccounts(User $user): array
    {
        // ⚠️ ONLY THE PROVIDERS THAT STILL SIGN ANYBODY IN. Rows from the
        // Sentient OS handoff (removed 2026-11-19) are still in the table and
        // open nothing; listing one would offer it as a way in.
        $identities = Identity::where('user_id', $user->id)
            ->whereIn('provider', array_keys(SocialProviders::all()))
            ->orderBy('provider')->get();

        return [
            'identities' => $identities,
            'socialLinkable' => $this->socialProviders($identities),
        ];
    }

    /**
     * The consumer sign-ins (config/social.php) this person has not linked.
     */
    private function socialProviders($identities): array
    {
        $held = $identities->pluck('provider')->map('strval')->all();

        $out = [];

        foreach (SocialProviders::configured() as $provider) {
            if (in_array($provider->slug(), $held, true)) {
                continue;
            }

            $out[] = ['slug' => $provider->slug(), 'label' => $provider->label()];
        }

        return $out;
    }
}
