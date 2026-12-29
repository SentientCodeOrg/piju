<?php

/**
 * A forgotten password.
 *
 * ⚠️ `sent` IS RETURNED WHETHER OR NOT THE ADDRESS EXISTS, and the wording has
 * to survive that. "We have sent you a link" would be a lie half the time; "if
 * there is an account, a link is on its way" is true either way and says so
 * without confirming anything. The sign-in form next door is deliberately vague
 * for the same reason, and these two have to match or the pair of them answers
 * the question together.
 */

return [
    'forgot_title' => 'Password dimenticata',
    'forgot_lead' => 'Dacci l’indirizzo con cui accedi e ti mandiamo un link.',
    'forgot_action' => 'Manda il link',
    'forgot_link' => 'Hai dimenticato la password?',
    'back_to_sign_in' => 'Torna all’accesso',
    'sent' => 'Se questo indirizzo ha un account qui, il link è in arrivo. Vale un’ora.',
    'reset_title' => 'Una nuova password',
    'reset_lead' => 'Scegli una nuova password per questo account.',
    'reset_action' => 'Imposta la password',
    'new_password' => 'Nuova password',
    'confirm_password' => 'Conferma la password',
    'reset_failed' => 'Questo link non è più valido. Chiedine uno nuovo.',
    'reset_done' => 'Password impostata. Accedi con questa.',
    'mail_subject' => 'Reimposta la tua password di :app',
    'mail_greeting' => 'Ciao',
    'mail_intro' => 'Qualcuno ha chiesto di reimpostare la password di questo account.',
    'mail_intro_support' => 'Qualcuno che gestisce :app ha chiesto questo link per tuo conto, con ogni probabilità perché gli hai chiesto aiuto per rientrare nel tuo account.',
    'mail_action' => 'Scegli una nuova password',
    'mail_expires' => 'Il link smette di funzionare tra :minutes minuti.',
    'mail_ignore' => 'Se non sei stato tu, non è successo niente e non succederà. Puoi ignorare questo messaggio.',
    'mail_ignore_support' => 'Se non c\'è nessuna tua richiesta di assistenza che lo spieghi, non aprire il link: scrivici, perché nessuno dovrebbe mandartene uno.',
];
