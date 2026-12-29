<?php

/**
 * Sign-in strings, Italian.
 *
 * ⚠️ `failed` è volutamente vago: risponde allo stesso modo a "nessun account
 * con questo indirizzo" e a "password sbagliata", perché distinguerli
 * trasformerebbe il modulo in un modo per sapere quali indirizzi hanno un
 * account.
 */

return [
    'failed' => 'Questi dati non corrispondono a nessun account.',
    'password' => 'La password non è corretta.',
    'sign_in' => 'Accedi',
    'sign_in_lead' => 'Accedi alla tua area di lavoro.',
    'email' => 'Email',
    'email_or_username' => 'Email o nome utente',
    'password_label' => 'Password',
    'password_show' => 'Mostra',
    'password_hide' => 'Nascondi',
    'remember' => 'Resta connesso',
    'throttle' => 'Troppi tentativi. Riprova tra :seconds secondi.',
    'identity_linked' => 'Il tuo account è ora collegato.',
    'identity_link_taken' => 'Questa identità appartiene già a un altro account.',

    'social_failed' => 'Non è stato possibile completare l’accesso. Riprova, oppure entra con la tua password.',
    'social_unavailable' => 'Questo modo di accedere non è disponibile qui.',
    'social_linked' => ':name è ora collegato al tuo account. D’ora in poi puoi accedere in entrambi i modi.',
    'social_reclaimed' => ':name è ora collegato al tuo account. Questo indirizzo non era mai stato confermato, quindi abbiamo rimosso password, passkey, secondo fattore e dispositivi collegati: configura i tuoi in Sicurezza.',
    'social_or' => 'oppure',
    'social_continue' => 'Continua con :name',
    'register' => 'Crea un account',
    'register_lead' => 'Un posto dove vive il tuo lavoro.',
    'register_link' => 'Crea un account',
    'your_name' => 'Il tuo nome',
    'already_have_an_account' => 'Hai già un account?',
    'language' => 'Lingua',
    'app_handoff_unreadable' => 'Non è stato possibile accedere da quell\'app. Aprila e riprova.',
    'app_confirm_title' => 'Collega un\'app',
    'app_confirm_lead' => 'Un\'app chiede di collegarsi al tuo account',
    'app_confirm_account' => 'Hai effettuato l\'accesso come :name.',
    'app_confirm_grants' => 'Se acconsenti, l\'app potrà leggere e modificare le tue attività finché non la rimuoverai dalle impostazioni di sicurezza. Continua solo se hai appena avviato questa operazione da un\'app di cui ti fidi.',
    'app_confirm_allow' => 'Collega l\'app',
    'app_confirm_deny' => 'Non ora',
    'app_confirm_foot' => 'Puoi rimuovere un\'app collegata in qualsiasi momento da Impostazioni, Sicurezza.',
    'app_declined_title' => 'Non è stato condiviso nulla',
    'app_declined_lead' => 'Non è stato condiviso nulla',
    'app_declined_body' => 'L\'app non è stata collegata e non ha accesso al tuo account. Puoi chiudere questa finestra.',
    'mcp_confirm_lead' => '«:client» vuole collegarsi al tuo account',
    'mcp_confirm_grants' => 'Si chiama «:name», un nome scelto da lui. Potrà cercare, leggere, creare e modificare le tue attività, i commenti, le note, le etichette, le sezioni, gli spazi e le cartelle di note come te, aprire le tue abitudini e statistiche e vedere chi è in uno spazio, ma non eliminare nulla né rimuovere nessuno, per 90 giorni o finché non lo rimuovi da Impostazioni, Sicurezza. Il testo sostituito di una nota resta nella sua cronologia; la descrizione di un\'attività o un commento riscritti, no. Verrai riportato a :host. Continua solo se hai appena avviato questa operazione da un\'app di cui ti fidi.',
    'mcp_confirm_grants_local' => 'Si chiama «:name», un nome scelto da lui. Potrà cercare, leggere, creare e modificare le tue attività, i commenti, le note, le etichette, le sezioni, gli spazi e le cartelle di note come te, aprire le tue abitudini e statistiche e vedere chi è in uno spazio, ma non eliminare nulla né rimuovere nessuno, per 90 giorni o finché non lo rimuovi da Impostazioni, Sicurezza. Il testo sostituito di una nota resta nella sua cronologia; la descrizione di un\'attività o un commento riscritti, no. Verrai riportato a un programma su questo computer. Continua solo se hai appena avviato questa operazione da un\'app di cui ti fidi.',
    'mcp_confirm_grants_app' => 'Si chiama «:name», un nome scelto da lui. Potrà cercare, leggere, creare e modificare le tue attività, i commenti, le note, le etichette, le sezioni, gli spazi e le cartelle di note come te, aprire le tue abitudini e statistiche e vedere chi è in uno spazio, ma non eliminare nulla né rimuovere nessuno, per 90 giorni o finché non lo rimuovi da Impostazioni, Sicurezza. Il testo sostituito di una nota resta nella sua cronologia; la descrizione di un\'attività o un commento riscritti, no. Verrai riportato all\'app che apre :scheme://. Continua solo se hai appena avviato questa operazione da un\'app di cui ti fidi.',
    'mcp_unreadable_title' => 'Impossibile leggere quella richiesta di collegamento',
    'mcp_unreadable_body' => 'Impossibile leggere quella richiesta di collegamento. Ricomincia dall\'app.',

    /*
    |----------------------------------------------------------------------
    | Provare un indirizzo
    |----------------------------------------------------------------------
    */

    'confirm_mail_subject' => 'Conferma il tuo indirizzo email per :app',
    'confirm_change_mail_subject' => 'Conferma il tuo nuovo indirizzo email per :app',
    'confirm_mail_greeting' => 'Ciao,',
    'confirm_mail_intro' => 'Conferma :email così possiamo scriverti riguardo al tuo account, e così puoi rientrare se un giorno dimentichi la password.',
    'confirm_change_mail_intro' => 'Qualcuno ha chiesto di spostare un account :app su :email. Se lo confermi, diventerà l\'indirizzo con cui accedi; fino ad allora non cambia nulla.',
    'confirm_mail_action' => 'Conferma questo indirizzo',
    'confirm_mail_expires' => 'Il link funziona per :hours ore.',
    'confirm_mail_ignore' => 'Se non hai creato nessun account, ignora questo messaggio: non succederà nulla.',
    'confirm_change_mail_ignore' => 'Se non sei stato tu a chiederlo, ignora questo messaggio: l\'account mantiene il vecchio indirizzo e nessuno può spostarlo qui senza questo link.',

    'verify_title' => 'Conferma il tuo indirizzo',
    'verify_lead' => 'Un link, e hai finito.',
    'verify_sent_to' => 'Abbiamo inviato un link a :email. Aprilo e questo account sarà confermato.',
    'verify_wall_lead' => 'Conferma il tuo indirizzo per continuare',
    'verify_wall_body' => 'Sono passati :days giorni da quando è stato creato questo account. Apri il link che abbiamo inviato a :email, oppure chiedine un altro.',
    'verify_resend' => 'Invia un altro link',
    'verify_resent' => 'Inviato. Dagli un minuto, e controlla anche lo spam.',
    'verify_change' => 'Cambia indirizzo',
    'verify_back' => 'Torna all\'accesso',
    'verify_done' => 'Grazie: il tuo indirizzo è confermato.',
    'verify_link_sign_in' => 'Accedi all\'account per cui è stato inviato questo link, poi riapri il link per confermarlo.',
    'verify_link_press' => 'Premi il pulsante per confermare :email.',
    'verify_link_press_change' => 'Premi il pulsante per spostare il tuo account su :email.',
    'verify_link_confirm' => 'Conferma il mio indirizzo',
    'verify_unknown' => 'Non conosciamo quel link.',
    'verify_used' => 'Quel link è già stato usato.',
    'verify_already' => 'Questo indirizzo è già confermato. Non c\'è altro da fare.',
    'verify_already_resend' => 'Questo indirizzo è già confermato, quindi non c\'era niente da inviare.',
    'verify_expired' => 'Quel link è scaduto. Chiedine un altro.',
    'verify_taken' => 'Quell\'indirizzo ora appartiene a un altro account, quindi non può essere spostato su questo.',

    'confirm_banner_title' => 'Conferma il tuo indirizzo email',
    'confirm_banner_detail' => 'Abbiamo inviato un link a :email. Aprirlo è ciò che ti permette di rientrare se dimentichi la password.',
    'confirm_banner_detail_counting' => 'Abbiamo inviato un link a :email. Mancano :days giorni prima di dover confermare per continuare.',
    'confirm_banner_detail_last_day' => 'Abbiamo inviato un link a :email. Oggi è l\'ultimo giorno prima di dover confermare per continuare.',
    'confirm_banner_link' => 'Conferma adesso',

    // La finestra che apre il pulsante dell'avviso — vedi lang/en/auth.php.
    'confirm_dialog_change_lead' => 'Hai scritto l\'indirizzo sbagliato? Metti quello giusto e il link andrà lì.',
    'confirm_dialog_send' => 'Mandalo lì',
    'confirm_dialog_same' => 'È l\'indirizzo di questo account, quindi abbiamo inviato di nuovo il suo link.',
    'confirm_dialog_failed' => 'Non ci è arrivato. Controlla la connessione e riprova.',

    // ⚠️ Il modale che copre una pagina la cui sessione è scaduta. {@see lang/en/auth.php}
    'interim_modal_title' => 'Accedi di nuovo per continuare',
    'interim_modal_intro' => 'La tua sessione è terminata mentre questa pagina era aperta. Accedendo qui torna esattamente com\'era: non hai perso nulla di quello che stavi facendo.',
    'interim_reload' => 'Ricarica la pagina',
    'interim_go_to_login' => 'Vai alla pagina di accesso',
    'interim_other_admin' => 'Hai effettuato l\'accesso con un altro account, quindi questa pagina sta per ricaricarsi.',
    'mcp_confirm_people' => 'Lascia che gestisca anche le persone',
    'mcp_confirm_people_hint' => 'Potrà aggiungere membri del workspace ai tuoi spazi, fino a editor, e inviare per email inviti a unirsi a un workspace che gestisci, come membro e a tuo nome.',
];
