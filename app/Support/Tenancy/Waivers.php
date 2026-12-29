<?php

namespace App\Support\Tenancy;

/**
 * The not-for-profit waiver: a workspace that pays nothing because of what it
 * is, decided by a person who read the proof.
 *
 * ⚠️ THE POLICY IS HERE AND THE PROSE IS IN lang/{locale}/landing.php. The
 * public page, the plan tab and the System queue all print the same three
 * numbers — how long a waiver lasts, when renewal is asked for, how long the
 * proof document is kept — and a number typed into copy is a number that
 * drifts from the one the command enforces. The copy says `:months`,
 * `:notice`, `:proof`; the views pass these.
 *
 * ⚠️ THE NUMBERS ARE THE OWNER'S DRAFTED DEFAULTS, recorded in
 * dev-docs/2026-09-03-pijuapp-public-product-page.md §6.1 and §10, not yet
 * confirmed. Changing one is one edit here.
 *
 * The columns on `tenants`, the application table, the apply seam and the
 * System queue arrive with the waiver phase; this class carries what the
 * public page already has to say about it.
 */
final class Waivers
{
    /** The one kind there is so far. A slot for others (education, open source) later. */
    public const NONPROFIT = 'nonprofit';

    /** `tenants.waiver_status`: applied for, and nobody has read it yet. */
    public const PENDING = 'pending';

    /** Granted until `waiver_until`; the price is €0 while that is in the future. */
    public const GRANTED = 'granted';

    /** Refused, with a note the applicant reads. May apply again. */
    public const REFUSED = 'refused';

    /** `waiver_until` has passed; the plan stays and the price returns to the catalogue's. */
    public const EXPIRED = 'expired';

    /** What a granted waiver puts the workspace on: no reason to hold a charity to three teams. */
    public const PLAN = Plans::MAX;

    /** How long a grant lasts before renewal is asked for. */
    public const MONTHS = 24;

    /** How many days before expiry the renewal reminder goes out. */
    public const RENEW_NOTICE_DAYS = 60;

    /**
     * How long the proof document is kept after a decision. The registration
     * number is what the waiver rests on; the document was for the reviewer's
     * eyes once — data minimisation, which is a GDPR principle the page claims.
     */
    public const PROOF_RETENTION_DAYS = 90;

    /**
     * How many days' notice every workspace admin gets before the first charge
     * once billing begins. Printed on the pricing section; a promise the
     * billing phase has to keep.
     */
    public const BILLING_NOTICE_DAYS = 60;
}
