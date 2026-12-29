<?php

/**
 * Rifiuti dell'API di comando per la coda offline (`POST /api/v1/tasks/commands`)
 * e del suo endpoint di caricamento allegati (`POST /api/v1/tasks/{task}/attachments`).
 *
 * Li leggono gli script più che le persone — l'unico chiamante che può
 * provocarne la maggior parte è la coda di sincronizzazione
 * (public/assets/js/offline-outbox.js) — ma viaggiano in un campo JSON
 * `error.message` che può finire in un log, in una segnalazione di bug o in
 * una schermata di conflitto che qualcuno legge davvero, quindi sono frasi e
 * sono tradotte come tutto il resto.
 */
return [
    // L'id di un'attività o di uno spazio del comando non è passato per
    // visibleTo(). Stesso messaggio sia che la riga non sia mai esistita sia
    // che il chiamante semplicemente non possa vederla.
    'command_target_missing' => 'Elemento non trovato.',

    // Il `type` del comando non è tra quelli che TaskCommandRegistry conosce.
    // Quasi sempre un client più recente di questo server.
    'command_unknown' => 'Tipo di comando sconosciuto: :type.',

    // Gli `args` di un comando non hanno superato la validazione delle
    // rules() del suo handler. Il dettaglio per campo viaggia a parte, in
    // error.errors.
    'command_invalid_args' => 'Gli argomenti di quel comando non sono validi.',

    // Due comandi dello stesso lotto usano lo stesso id, quindi un risultato
    // non può essere ricollegato alla voce della coda che lo ha richiesto.
    'batch_duplicate_id' => 'Due comandi in questo lotto usano lo stesso id.',

    // Più comandi di MAX_COMMANDS in un'unica POST.
    'batch_too_many' => 'Troppi comandi in un unico lotto.',

    // Due comandi dello stesso lotto hanno coniato lo stesso temp_id: ogni
    // riferimento successivo a quel nome sarebbe ambiguo.
    'batch_duplicate_temp_id' => 'Due comandi in questo lotto usano lo stesso id temporaneo.',

    // Un comando porta un temp_id ma non un client_token: un lotto rigiocato
    // creerebbe una seconda attività e il nome si legherebbe al duplicato.
    'batch_temp_id_needs_token' => 'Un comando che dichiara :temp_id per usi successivi deve portare anche un client_token.',

    // Un comando fa riferimento a un temp_id che il lotto dichiara, ma più
    // avanti: un riferimento in avanti. Si corregge l'ordine della coda.
    'command_unknown_temp_id' => ':field fa riferimento a :temp_id, che viene creato più avanti in questo lotto.',

    // Un temp_id è stato messo su un comando che non può creare un'attività,
    // quindi non ci sarebbe nulla di nuovo da nominare.
    'batch_temp_id_not_minting' => 'Solo un comando che crea un\'attività può essere nominato; :type non lo fa, quindi :temp_id non si riferisce a nulla.',

    'command_conflict' => 'Qualcun altro l\'ha modificato mentre eri via.',

    'command_duplicate_token' => 'Quell\'elemento è già stato creato.',

    'command_not_saved' => 'Non è stato salvato. Non è cambiato niente.',

    'habit_future_day' => 'Quel giorno non è ancora arrivato.',

    // App\Services\Api\DeviceTokens::mint() ha trovato un'abilità fuori da
    // ABILITIES — quasi sempre un errore di battitura.
    'device_unknown_ability' => 'Abilità del dispositivo sconosciuta: :ability.',

    // mint() è stato chiamato senza alcuna abilità: un token che non può
    // fare nulla non è mai ciò che si intendeva.
    'device_needs_an_ability' => 'Un dispositivo richiede almeno un\'abilità.',

    // Questa persona ha già DeviceTokens::LIMIT token attivi.
    'device_limit_reached' => 'Hai raggiunto il limite di dispositivi abbinati. Rimuovine uno da Impostazioni, Sicurezza, poi riprova.',

    // Stesso messaggio sia che il token non sia mai esistito sia che
    // appartenga a qualcun altro — vedi command_target_missing sopra.
    'device_not_found' => 'Dispositivo non trovato.',

    // App\Services\Api\PushDevices::register() ha trovato una piattaforma
    // fuori da PLATFORMS — stessa regola di device_unknown_ability sopra:
    // accettarla in silenzio registrerebbe un dispositivo a cui non si
    // potrebbe mai inviare notifiche push.
    'device_unknown_platform' => 'Piattaforma del dispositivo sconosciuta: :platform.',

    // register() ha ricevuto un token di registrazione vuoto: ('apns', '') è
    // una chiave unica valida, quindi ogni client con lo stesso errore si
    // approprierebbe a turno di un'unica riga condivisa.
    'device_token_required' => 'Un dispositivo richiede un token di registrazione.',

    // Più lungo di quanto push_devices.device_token possa contenere.
    'device_token_too_long' => 'Quel token del dispositivo supera i :max caratteri.',

    // register() ha ricevuto un token_id che non è un token di accesso attivo
    // del chiamante. Riguarda la CREDENZIALE Sanctum, non il token di
    // registrazione APNs/FCM delle due chiavi qui sopra.
    'device_credential_unknown' => 'Credenziale del dispositivo non trovata.',

    // Un chiamante autenticato via cookie ha chiesto di registrarsi per le
    // notifiche push: la sessione non ha un token a cui legare il dispositivo.
    'device_needs_a_token_credential' => 'La registrazione push richiede un token del dispositivo, non una sessione del browser.',

    // TaskAttachmentController::store() non ha trovato alcun file, oppure il
    // caricamento è fallito — stesso messaggio in entrambi i casi, come
    // tasks.attachment_missing dell'endpoint web.
    'attachment_missing' => 'Nessun file ricevuto.',

    // TaskAttachmentService::store() ha rifiutato il file — troppo grande, un
    // tipo bloccato, l'archivio non scrivibile o nessun nome libero rimasto.
    // Una frase generica invece del messaggio del servizio: due di questi
    // rifiuti sono testo inglese semplice, non passato per __(), quindi
    // riproporli qui lascerebbe un frammento non tradotto in una risposta in
    // italiano.
    'attachment_refused' => 'Non è stato possibile salvare quell\'allegato.',
    'photo_refused' => 'Non è stato possibile usare quell\'immagine.',
    'credential_needs_password' => 'Questo account non ha ancora una password. Impostane una dal web, poi torna qui.',

    // ⚠️ LA PORTA DI ACCESSO DELLE API. Ognuna di queste frasi finisce sullo
    // schermo di un telefono, quindi nessuna nomina un meccanismo che chi legge
    // non ha scelto.
    'two_factor_required' => 'Inserisci il codice dell\'app di autenticazione per completare l\'accesso.',
    'two_factor_unknown' => 'L\'accesso ha impiegato troppo tempo. Ricomincia.',
    'two_factor_no_email' => 'Questo account non usa i codici via email.',
    // ⚠️ UNA SOLA FRASE PER OGNI MODO IN CUI IL PASSAGGIO FALLISCE.
    'handoff_unusable' => 'Non è stato possibile completare l\'accesso. Riprova dall\'app.',
    'email_unconfirmed' => 'Conferma il tuo indirizzo email per continuare. Abbiamo inviato un link a :email; puoi chiederne un altro dalle impostazioni del tuo account.',
    'no_device_token' => 'Questa richiesta non è autenticata con un token di dispositivo, quindi non ce n\'è nessuno da disconnettere.',

    // `create_task` dell'endpoint MCP senza bacheca, per chi non può modificare il proprio My tasks.
    'mcp_needs_space' => 'Non puoi aggiungere task al tuo spazio My tasks. Indica uno spazio con space_id, oppure chiedilo alla persona.',

    // Rifiuti propri degli strumenti MCP (P2): il blocco di update_note e la distribuzione di update_task.
    'mcp_base_required' => 'Inviare un corpo richiede base: chiama get_note e passa la base che restituisce.',
    'mcp_note_changed' => 'Questa nota è cambiata da quando l\'hai letta. Chiama di nuovo get_note e riprova con la nuova base. Non è stato scritto nulla.',
    'mcp_nothing_to_change' => 'Niente da cambiare: invia almeno un campo da aggiornare.',
    'mcp_applied' => 'Già applicato prima del rifiuto: :applied.',

    // import_note's refusals.
    'mcp_import_source' => 'L\'origine del file è ambigua: invia esattamente uno tra content_base64 e url.',
    'mcp_import_format' => 'Tipo di file non supportato. Invia un file il cui nome termina in .md, .markdown, .txt o .docx (indica filename).',
    'mcp_import_base64' => 'content_base64 non è base64 valido.',
    'mcp_import_too_big' => 'Il file supera 2 MB. Non è stato importato nulla.',
    'mcp_import_empty' => 'Nel file non è stato trovato nulla di leggibile. Non è stato importato nulla.',
    'mcp_import_too_long' => 'Il file supera i :max caratteri, il massimo di una nota. Dividilo in file più piccoli. Non è stato importato nulla.',
    'mcp_import_url_refused' => 'Questo link non può essere scaricato: deve essere un indirizzo https su internet pubblico.',
    'mcp_import_fetch_failed' => 'Non è stato possibile scaricare il file da quel link (deve rispondere 200 direttamente, senza reindirizzamento).',
    'mcp_import_rate' => 'Troppi download da link nell\'ultimo minuto. Aspetta un poco e riprova.',

    // Rifiuti di attach_file (gli altri sono quelli di import_note, condivisi).
    'mcp_attach_target' => 'Invia esattamente uno tra task_id e note_id.',
    'mcp_attach_name' => 'Indica filename: con content_base64 il nome del file è obbligatorio, e un link deve terminare con uno.',
    'mcp_attach_blocked' => 'Questo tipo di file non è ammesso come allegato (eseguibili e script sono bloccati).',
    'mcp_attach_too_big' => 'Il file supera :max MB, il limite degli allegati. Non è stato allegato nulla.',
    'mcp_attachment_too_big' => 'Il file supera :max MB, il massimo che un agente può leggere. Aprilo in :app.',
    'device_admin_needs_superadmin' => 'Solo un superadmin può creare un agente con accesso al sistema.',
    'device_admin_not_in_pane' => 'L\'accesso al sistema non si può concedere da una sessione del pannello; accedi dal web.',
    'device_people_not_in_pane' => 'L\'accesso alle persone non si può concedere da una sessione del pannello; accedi dal web.',
    'device_admin_needs_password' => "Imposta prima una password in questa pagina: l'accesso al sistema la richiede.",
    'mcp_space_has_picture' => 'Questo spazio ha un\'immagine; cambia la sua icona nell\'app. Non è stato cambiato nulla.',
    'mcp_sections_whole' => 'Invia tutte le sezioni dello spazio esattamente una volta, senza ripetizioni.',
    'mcp_target_scope' => 'Invia esattamente uno tra space_id e workspace_id.',
    'mcp_needs_workspace_admin' => 'Solo un amministratore dello spazio di lavoro può farlo.',
    'mcp_role_not_raise' => 'Si può aggiungere qualcuno a uno spazio o alzarne il ruolo fino a editor. Abbassare un ruolo o nominare proprietario qualcuno si fa nell\'app.',
    'mcp_needs_people' => 'Questa chiave non può gestire le persone. Creane una con quell\'opzione nell\'app, in Impostazioni, Sicurezza.',
    'mcp_habit_amount' => 'Registra 1 o più. Per annullare o ridurre una registrazione, usa l\'app.',
    'mcp_habit_skipped' => 'La persona ha saltato quel giorno; per registrarlo, annulla prima il salto nell\'app. Non è cambiato nulla.',
    'mcp_habit_day_not_expected' => 'Questa abitudine non è prevista in quel giorno, quindi non è stato registrato nulla.',
    'mcp_invite_send' => 'Imposta send: true per inviare l\'invito via email. Chiedi prima alla persona.',
    'mcp_invite_rate' => 'Sono stati inviati troppi inviti di recente. Riprova più tardi.',
    'mcp_invite_not_sent' => 'L\'invito è stato creato ma l\'email non è stata inviata. È in sospeso in Persone, nell\'app; revocalo lì se non lo vuoi.',
    'journal_not_personal' => 'Una nota del giorno vive solo nel tuo spazio personale.',
];
