<?php

/**
 * The error pages.
 *
 * ⚠️ `not_found_body` DELIBERATELY ANSWERS TWO QUESTIONS WITH ONE SENTENCE.
 * "There is no such page" and "there is, and it is not yours" are different
 * facts, and telling them apart turns a 404 into a way of asking which spaces,
 * tasks and workspaces exist. Every controller in this application already
 * answers an invisible row with 404 rather than 403 for the same reason; these
 * words have to match that, or the wording undoes the routing.
 */

return [
    'take_me_back' => 'Torna indietro',
    'not_found_heading' => 'Qui non c’è niente',
    'not_found_body' => 'Questa pagina non esiste, oppure non è una che puoi aprire.',
    'forbidden_heading' => 'Non per te',
    'forbidden_body' => 'Hai fatto l’accesso, ma questo non è qualcosa che il tuo account può raggiungere.',
    'expired_heading' => 'Questa pagina ha aspettato troppo',
    'expired_body' => 'Torna indietro, ricarica e riprova. Niente di quello che hai scritto è stato inviato.',
    'too_many_heading' => 'Troppi tentativi',
    'too_many_body' => 'Aspetta un momento e riprova.',
    'server_heading' => 'Qualcosa è andato storto',
    'server_body' => 'È dalla nostra parte, non dalla tua. È stato registrato e qualcuno lo guarderà.',
    'maintenance_heading' => 'Torniamo subito',
    'maintenance_body' => ':app si sta aggiornando. Non si perde niente — riprova tra un minuto.',
];
