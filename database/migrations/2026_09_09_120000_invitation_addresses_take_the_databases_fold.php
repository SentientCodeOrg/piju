<?php

/**
 * `invitations.email` is re-folded the way PostgreSQL's `lower()` folds.
 *
 * ⚠️ THE COLUMN IS A FOLDED VALUE, AND THE FOLD CHANGED UNDER IT.
 * {@see \App\Services\Invitations::create()} lowercases the address it binds a
 * link to and stores THAT, and every path that later finds the row —
 * {@see \App\Services\Invitations::awaiting()}, `accept()`,
 * `acceptAddressedTo()`, and `create()`'s own second-live-link guard — matches
 * the column EXACTLY against a freshly folded needle. Those five agreed while
 * the fold was `mb_strtolower()`. The fold is now
 * {@see \App\Services\Ordering\TextFold}, because `mb_strtolower()` and
 * `lower()` are two case tables and every comparison split between them misses
 * rows; so a row written by the old fold is one the new needle can no longer
 * equal.
 *
 * ⚠️ AND SUCH ROWS CAN EXIST, WHICH IS THE WHOLE REASON THIS IS HERE. The
 * argument that they cannot — `create()` has one caller, behind an ASCII-only
 * `filter_var()` gate — is true of today's code and false of the code that
 * wrote the rows. `32ef4280` (2026-09-02 00:06) routed
 * `POST /settings/profile/organisations/{tenant}/invite` through
 * `'email' => ['nullable', 'email', 'max:190']` — Laravel's rule, which accepts
 * a UTF-8 local part — straight into `create()`. The `filter_var()` gate
 * arrived with `604318a9` at 17:26 the same day. `LIFETIME_DAYS` is 14, so a
 * link minted in that seventeen-hour window is still live until 2026-09-16.
 * Left alone it would vanish from `awaiting()` — the only screen that can
 * recover a link whose token was shown once — refuse its own holder with
 * `invitation_other_address`, and stop blocking a second live link for the
 * same address.
 *
 * ⚠️ `email <> lower(email)` FINDS NONE OF THEM, which is the trap worth
 * naming. `mb_strtolower()` already returned something lowercase: it folds
 * U+0130 `İ` to `i` + U+0307, and `lower()` leaves that pair alone. The rows
 * are not un-lowercased, they are lowercased by the OTHER table — so they are
 * found by carrying a non-ASCII byte, and repaired by undoing the two
 * differences mbstring can actually have introduced.
 *
 * ⚠️ AND IT RUNS PER WORKSPACE, because `invitations` is protected. A migration
 * is a console process, it sets no `app.tenant_ids`, and under
 * `FORCE ROW LEVEL SECURITY` every UPDATE here would match zero rows, report
 * success and change nothing — the failure AGENTS.md names first.
 * {@see \App\Support\Tenancy\TenantContext::eachTenant()} is the loop, as in
 * `2026_09_03_120000_the_workspace_filter_key_was_org`.
 *
 * ⚠️ NO `down()` WORTH WRITING. The old value is not recoverable from the new
 * one — `i` has no way of saying whether it was once `İ` — and a rollback that
 * guessed would corrupt an address that was always a plain `i`. Going back
 * means the old code reading rows folded the new way, which for every ASCII
 * address, and so for every row this repository has ever been shown, is the
 * same string.
 */

use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * What `mb_strtolower()` wrote, and what `lower()` would have written.
     *
     * Only the two mbstring can have produced from a plausible address: the
     * SpecialCasing expansion of U+0130, and Unicode's Final_Sigma rule, which
     * `lower()` has no equivalent of. The 29 codepoints where mbstring's tables
     * are merely NEWER than the cluster's are deliberately not here — undoing
     * those means uppercasing a letter, and a letter that was genuinely typed
     * lowercase would be corrupted by the guess.
     */
    private const REPAIRS = [
        "i\u{0307}" => 'i',
        "\u{03C2}" => "\u{03C3}",
    ];

    public function up(): void
    {
        if (!Schema::hasTable('invitations')) {
            return;
        }

        TenantContext::eachTenant(function (): void {
            // ⚠️ NARROWED TO NON-ASCII IN SQL. Every divergence between the two
            // folds involves a byte over 0x7F, and an installation's
            // invitations are otherwise all ASCII — reading them into PHP to
            // discover that would be the whole table for nothing.
            $rows = DB::table('invitations')
                ->whereNotNull('email')
                ->whereRaw("email ~ '[^[:ascii:]]'")
                ->get(['id', 'email']);

            foreach ($rows as $row) {
                $was = (string) $row->email;
                $now = strtr($was, self::REPAIRS);

                if ($now === $was) {
                    continue;
                }

                DB::table('invitations')->where('id', $row->id)->update(['email' => $now]);
            }
        });
    }

    public function down(): void
    {
        // See the note above: not reversible, and a guess would corrupt.
    }
};
