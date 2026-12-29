<?php

/**
 * The collaboration server's secrets and limits
 * (dev-docs/2026-10-05-collaborative-editing-build-plan.md §5). Node reads the
 * same `COLLAB_*` variables from its own environment.
 */
return [
    // Node's port. Laravel asks it on LOOPBACK only, `/collab/flush` (CollabDocs::flush()).
    'port' => (int) env('COLLAB_PORT', 13720),

    // HMAC key for room tickets. Laravel mints, Node verifies locally with the same key.
    'ticket_secret' => env('COLLAB_TICKET_SECRET', ''),

    // Sent by Node as X-Collab-Secret on the internal endpoints. A DIFFERENT key from the
    // ticket's: a leaked ticket key must not open the internal surface, and vice versa.
    'internal_secret' => env('COLLAB_INTERNAL_SECRET', ''),

    // Where browsers and the desktop reach Node (a ticket answers it). Empty: APP_URL's host under
    // /collab/ws, which is Traefik's `piju-collab` router in production (plan §5.7). Never end it in a
    // slash: the provider strips it and `/collab` misses the router.
    'url' => env('COLLAB_URL', ''),

    // Seconds a ticket lives. Revocation latency is bounded by this.
    'ticket_ttl' => (int) env('COLLAB_TICKET_TTL', 300),

    // No room for a body over this many CHARACTERS (mb_strlen), measured on the column (§5.3 "Big
    // notes"). It is the classic body cap (NoteRequest / UpdateNote `max:100000`): a room must never
    // grow a note past what every other writer accepts. The name keeps the old word.
    'max_bytes' => (int) env('COLLAB_MAX_BYTES', 100000),

    // The most a room's Y state may weigh, in BYTES: Node refuses the update that would pass it, and a
    // store (or a stored state at load) over it is `too_large`. Node reads the same variable.
    'max_state_bytes' => (int) env('COLLAB_MAX_STATE_BYTES', 4194304),
];
