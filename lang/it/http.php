<?php

/**
 * Gli stati con cui questa applicazione risponde a un client API, a parole.
 *
 * Li leggono gli script più che le persone — l'unico chiamante che possa
 * provocarli è la coda offline (public/assets/js/offline-outbox.js) — ma
 * viaggiano nel campo JSON `error` e finiscono in un log o in una segnalazione
 * di bug, quindi sono frasi e sono tradotte come tutto il resto.
 */
return [
    'idempotency_key_conflict' => 'Quella chiave di richiesta appartiene a un\'altra sessione.',
    'idempotency_key_reused' => 'Quella chiave di richiesta è già stata usata per un\'altra richiesta.',
    'idempotency_in_flight' => 'Quella richiesta è già in elaborazione. Riprova tra poco.',

    'tenant_not_yours' => 'Quell\'area di lavoro non è tra le tue.',
];
