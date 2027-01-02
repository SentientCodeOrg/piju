<?php

/**
 * Tasks module strings.
 *
 * The `js` array is what controllers hand to the view as $translations, which
 * is what window.t() reads. Without it t() silently returns the key.
 */

return [
    'module_name' => 'Task',

    // Spaces
    'spaces' => 'Spazi',
    'space' => 'Spazio',
    'new_space' => 'Nuovo spazio',
    'no_spaces' => 'Nessuno spazio.',
    'no_spaces_hint' => 'Uno spazio contiene il lavoro di un team: la sua board, le sue sezioni e chi può vederlo. Creane uno per iniziare.',
    'spaces_intro' => 'Uno spazio contiene il lavoro di un team: la sua board, le sue sezioni e chi può vederlo. Un\'attività può stare in più di uno.',
    'your_spaces' => 'I tuoi spazi',
    'your_spaces_recent' => 'Recenti',
    'your_spaces_all' => 'Tutti gli spazi',
    // ⚠️ IL VOCABOLARIO DELLA PAGINA INIZIALE — vedi il file inglese.
    'open_count' => '{0} niente da fare|{1} 1 aperto|[2,*] :count aperti',
    'done_this_week' => '{1} 1 completato questa settimana|[2,*] :count completati questa settimana',
    'home_needs_you' => 'Ha bisogno di te ora',
    'home_see_all' => 'Vedi tutti',
    'home_overdue_for_you' => 'in ritardo per te',
    'home_space_late_count' => '{1} :count in ritardo|[2,*] :count in ritardo',
    'home_space_late_title' => 'In ritardo in tutto lo spazio, a chiunque sia assegnato',
    'home_showing_of' => 'Mostrati :shown di :total · Vedi tutti',
    'home_due_today' => 'in scadenza oggi',
    'home_quiet' => 'Tutto tranquillo:',
    'home_quiet_assigned' => 'nessuna nuova assegnazione',
    'home_quiet_mentions' => 'nessuna menzione',

    'done_undo_note' => 'Attività completata.',
    'done_undo' => 'Annulla',
    'home_nothing_due' => 'Niente in ritardo, niente in scadenza oggi.',
    // ⚠️ LA VIA D'USCITA DALLE DUE LISTE — vedi il file inglese.
    'home_link_agenda' => 'Giorno',
    'home_link_week' => 'Questa settimana',
    'home_link_month' => 'Questo mese',
    'home_link_list' => 'Come elenco',
    'home_link_board' => 'Come board',
    'home_link_timeline' => 'Sulla timeline',
    'home_link_notes' => 'Note',
    'home_link_files' => 'File',
    'home_links' => 'Collegamenti rapidi',
    'home_links_lead' => 'Vai a',
    'home_link_hint' => 'Apri in I miei task',
    'home_link_move' => 'Sposta questo collegamento',
    'home_link_remove' => 'Togli questo collegamento dalla barra',
    'home_link_add' => 'Aggiungi un collegamento',
    'home_link_none' => 'Tutti i collegamenti sono già sulla barra.',
    'home_link_empty' => 'Nessun collegamento rapido. Premi Personalizza per rimetterne.',
    'home_approvals' => 'In attesa della tua approvazione',
    'home_blocked' => 'In attesa di qualcun altro',
    'home_mentions' => 'Ti hanno menzionato',
    'home_assigned' => 'Ultimi task',
    'home_assigned_to_you' => 'Assegnati a te',
    'home_added_by_you' => 'Aggiunti da te',
    'home_files' => 'Ultimi file',
    'home_notes' => 'Note',
    'home_notes_latest' => 'Recenti',
    'home_notes_mine' => 'Tutte le note',
    'home_none_notes_pinned' => 'Nessuna nota in evidenza.',
    'home_today_plan' => 'Oggi',
    'home_space' => 'Panoramica spazio',
    'home_space_none' => 'Vedrai i dettagli qui una volta che sarai stato aggiunto a uno spazio, o ne creerai uno.',
    'home_space_add_named' => 'Panoramica spazio: :space',
    'home_space_open' => 'Aperte',
    'home_space_late' => 'In ritardo',
    'home_space_soon' => 'Prossimi 7 giorni',
    'home_space_done' => 'Completate questa settimana',
    'home_space_load' => 'Chi se ne sta occupando',
    'home_space_unassigned' => 'Ancora nessuno',
    'home_space_others' => "{1} e un'altra persona|[2,*] e altre :count persone",
    'home_space_quiet' => 'Niente di aperto su questo spazio.',
    'space_card_refused' => 'Quello spazio non è più disponibile per te.',
    'space_card_no_room' => "Non c'è spazio per un'altra scheda.",
    'home_show_more' => 'Mostra ancora :count|Mostra altri :count',
    'row_menu' => 'Altre azioni',
    'shift_overdue' => 'Riprogramma gli scaduti',
    'when_next_monday' => 'Lunedì prossimo',
    'shift_overdue_n' => 'Riprogramma :count scaduti…',
    'home_close_yesterday' => 'Chiudi ieri →',
    'home_close_last_week' => 'Chiudi la settimana scorsa →',
    'shift_start' => 'Inizia da',
    'shift_explained' => 'L\'attività scaduta da più tempo passa al giorno che scegli. Tutte le altre mantengono le distanze fra loro, così l\'ordine in cui stavi lavorando resta.',
    'shift_do' => 'Riprogramma',
    'shift_count' => ':count attività spostata|:count attività spostate',
    'shift_reaches' => 'fino al :day',
    'home_customise' => 'Personalizza',
    'home_arrange_done' => 'Fatto',
    'home_customise_hint' => 'Alcuni widget sono nascosti. Clicca su Personalizza per aggiungerli.',
    'home_customise_how' => 'Premi ✕ su una sezione per toglierla dalla pagina. Scegli dall\'elenco qui sotto per rimetterla.',
    'home_customise_nothing' => 'Tutti i widget sono già sulla pagina.',
    'home_card_add' => 'Aggiungi un widget',
    'home_reset' => 'Ripristina i widget',
    'home_reset_hint' => 'Rimette ogni widget dove stava, compresi quelli che hai tolto, e punta le schede degli spazi sugli spazi che hai fissato. I collegamenti rapidi restano come sono.',
    'home_reset_links' => 'Ripristina i collegamenti',
    'home_reset_links_hint' => 'Riporta la barra ai collegamenti con cui si parte. I widget restano come sono.',
    'home_hide_card' => 'Togli questa scheda dalla pagina',
    'home_move_card' => 'Sposta questa scheda',
    'home_waiting' => 'Aspetta :count',
    'home_waiting_age' => '{0} oggi|{1} 1 giorno|[2,*] :count giorni',
    'home_clear_today' => 'Giornata libera',
    'home_head_both' => ':late in ritardo e :today in scadenza oggi.|:late in ritardo e :today in scadenza oggi.',
    'home_head_late_only' => ':count in ritardo.|:count in ritardo.',
    'home_head_today_only' => ':count in scadenza oggi.|:count in scadenza oggi.',
    'home_late_title' => ':count attività in ritardo|:count attività in ritardo',
    'home_late_oldest' => 'La più vecchia dal :date',
    'home_late_show' => 'Mostra',
    'home_late_hide' => 'Nascondi',
    'home_coming_up' => 'In arrivo',
    'home_day_none' => 'Niente in scadenza',
    'home_day_more' => ':count in più|:count in più',
    'home_new_for_you' => 'Novità per te',
    'home_for_you' => 'Per te',
    'home_pull_one' => 'Porta una a oggi',
    'home_setup_line' => 'Per iniziare: :done.',
    'home_summary_due' => ':count per oggi|:count per oggi',
    'home_summary_meetings' => ':count riunione, la prima alle :time|:count riunioni, la prima alle :time',
    'home_summary_late' => ':count in ritardo, la più vecchia :age',
    'home_summary_age' => ':count giorno|:count giorni',
    'home_start_title' => 'Per iniziare',
    'home_start_space' => 'Crea uno spazio',
    'home_start_task' => 'Aggiungi la tua prima attività',
    'home_start_due' => 'Dai una scadenza a un\'attività',
    'home_start_plan' => 'Pianifica un blocco di tempo',
    'home_start_invite' => 'Invita qualcuno',
    'home_start_dismiss' => 'Nascondi',
    'home_start_guide' => 'Leggi la guida',
    'home_start_progress' => ':done di :total completati',
    'home_start_optional' => ':step (facoltativo)',
    'home_review_open' => 'Rivedi :count vecchia|Rivedi :count vecchie',
    'home_review_moved' => 'spostata una volta|spostata :count volte',
    'home_review_title' => 'È ancora rilevante?',
    'home_review_progress' => ':n di :total',
    'home_review_reschedule' => 'Riprogramma',
    'home_review_tomorrow' => 'Domani',
    'home_review_next_week' => 'La prossima settimana',
    'home_review_someday' => 'Un giorno',
    'home_review_done' => 'Fatto',
    'home_review_drop' => 'Scarta',
    'home_review_skip' => 'Salta',
    'home_review_close' => 'Chiudi',
    'home_review_empty' => 'Non resta nulla di vecchio',
    'home_swipes_label' => 'Scorri le righe sul telefono',
    'usage_home_heading' => 'Schede di Home: ultimi 30 giorni',
    'usage_home_col_card' => 'Scheda',
    'usage_home_col_hide' => 'Nascoste',
    'usage_home_col_restore' => 'Ripristinate',
    'usage_home_col_fold' => 'Chiuse',
    'usage_home_col_unfold' => 'Aperte',
    'usage_home_col_open' => 'Aperte (link)',
    'usage_home_empty' => 'Ancora nessuna attività sulle schede.',
    // ⚠️ OGNI SCHEDA RESTA AL SUO POSTO, anche vuota — vedi il file inglese.
    'home_none_soon' => 'Niente in scadenza nella prossima settimana.',
    'home_none_blocked' => 'Niente è in attesa di qualcun altro.',
    'home_none_mentions' => 'Nessuno ti ha menzionato di recente.',
    'home_none_assigned' => 'Non ti è stato assegnato niente di nuovo.',
    'home_none_added' => 'Non hai aggiunto niente di recente.',
    'home_none_files' => 'Nessun file aggiunto di recente.',
    'home_none_notes' => 'Nessuna nota scritta di recente.',
    'home_today_plan_empty' => '{0} Ancora nessun piano.|{1} Ancora nessun piano — 1 task in scadenza oggi.|[2,*] Ancora nessun piano — :count task in scadenza oggi.',
    'home_today_plan_more' => '+:count altro|+:count altri',
    'spaces_search_placeholder' => 'Cerca spazi…',
    'spaces_sort_team' => 'Per team',
    'spaces_sort_name' => 'Per nome',
    'spaces_sort_recent' => 'Aggiornati di recente',
    'spaces_none_match' => 'Nessuno spazio corrisponde.',
    'spaces_none_archived' => 'Non c\'è nulla in archivio.',
    'spaces_archived_count' => '{1} :count spazio archiviato|[2,*] :count spazi archiviati',
    'archived' => 'Archiviati',
    'show_archived' => 'Mostra archiviati',
    // The rail item for everything that belongs to the PERSON rather than to
    // a workspace. Settings below it is the workspace's.
    'account' => 'Account',
    'settings' => 'Impostazioni',
    'settings_for' => 'Impostazioni di :name',
    'preferences' => 'Preferenze',
    'connections' => 'Collegamenti',
    'section_back' => 'Torna al tuo lavoro',
    // The rail item for the product's own screens — superadmins only.
    'system' => 'Sistema',
    'system_mailbox' => 'Casella',
    'system_log' => 'Log',
    'system_audit' => 'Verifiche',
    'system_bugs' => 'Bug e idee',
    'system_jobs' => 'Processi',
    'log_dateline' => 'Le ultime voci del log dell’applicazione, dalla più recente — solo superadmin',
    'log_file_label' => 'File',
    'log_level_label' => 'Livello',
    'log_level_any' => 'Qualsiasi livello',
    'log_query_placeholder' => 'Una parola nel messaggio o nella traccia',
    'log_filter' => 'Filtra',
    'log_window_note' => ':file pesa :size; ne sono stati letti gli ultimi :read.',
    'log_capped' => 'Mostrate le :shown voci più recenti su :matched corrispondenti.',
    'log_empty' => 'Niente in questa finestra corrisponde.',
    'mail_system_dateline' => 'Dove arriva la posta inoltrata, per ogni area di lavoro — solo superadmin',
    'usage_workspace_label' => 'Area di lavoro',
    'usage_workspace_go' => 'Mostra',
    'usage_workspace_search' => 'Nome, indirizzo o id',
    'usage_plan_chip' => 'Piano: :plan',
    'usage_tier_label' => 'Piano',
    'usage_tier_all' => 'Tutti i piani',
    'usage_tier_option' => ':name (:count)',
    'usage_tier_personal' => 'Persone singole',
    'usage_tier_workspace' => 'Aree di lavoro',
    'usage_tier_personal_one' => 'Persona singola',
    'usage_tier_workspace_one' => 'Area di lavoro',
    'usage_members_count' => '{0} nessuno all\'interno|{1} 1 persona all\'interno|[2,*] :count persone all\'interno',
    'usage_workspace_capped' => 'Sono mostrate le prime :shown di :matched — cerca per nome, per indirizzo del titolare o per id.',
    'usage_workspace_none' => 'Nessun risultato.',

    // ⚠️ THE SETTINGS SEARCH READS THESE, and it reads them out of THIS file:
    // TasksSettingsIndex entries must start `tasks.`, so a label living in
    // `profile.php` or `security.php` would be indexed as its own key. The
    // hints are deliberately full of the words nobody puts in a heading —
    // "2FA", "Authy", "Face ID", "backup codes" — because the hint is what
    // actually does the finding.
    'settings_profile' => 'Il tuo profilo',
    'settings_profile_hint' => 'Il tuo nome, l\'indirizzo con cui accedi, la lingua e il fuso orario.',
    'settings_photo' => 'La tua foto',
    'settings_photo_hint' => 'L\'immagine che appare accanto al tuo nome in ogni spazio, selettore e pannello.',
    'settings_password' => 'Password',
    'settings_password_hint' => 'Cambia la password. Farlo disconnette tutti gli altri dispositivi.',
    'settings_totp' => 'App di autenticazione',
    'settings_totp_hint' => 'Due fattori, verifica in due passaggi, 2FA, codice monouso, TOTP, Google Authenticator, 1Password, Authy.',
    'settings_email_code' => 'Codice via email',
    'settings_email_code_hint' => 'Due fattori via email: un codice inviato al tuo indirizzo a ogni accesso.',
    'settings_recovery' => 'Codici di recupero',
    'settings_recovery_hint' => 'Codici di riserva per quando hai perso il telefono e non puoi usare l\'app di autenticazione.',
    'settings_paired_apps' => 'App abbinate',
    'settings_paired_apps_hint' => 'I telefoni, gli orologi e i tablet collegati a questo account, e la chiave che ciascuno possiede.',
    'settings_passkeys' => 'Passkey',
    'settings_passkeys_hint' => 'Accedi con Face ID, Touch ID, impronta, Windows Hello o una chiave di sicurezza invece della password.',

    // Il pannello delle impostazioni: le schede aperte sopra la pagina invece
    // che raggiunte navigando.
    'settings_search_placeholder' => 'Cerca nelle impostazioni — ore di silenzio, obiettivi, calendari…',
    'settings_search_short' => 'Cerca nelle impostazioni…',
    'settings_search_none' => 'Nessuna impostazione corrisponde a “:term”.',
    'settings_panel_failed' => 'Non è stato possibile caricare questa scheda.',
    'settings_loading' => 'Caricamento…',
    'settings_retry' => 'Riprova',
    'settings_tab_unavailable' => 'Non è ancora disponibile.',
    'settings_back' => 'Tutte le impostazioni',
    'timezone_narrow' => 'Scrivi ancora per restringere l’elenco',

    'teams_intro' => 'Chi può vedere quali spazi. Uno spazio si condivide con un gruppo e non con un elenco di persone, quindi una modifica qui raggiunge ogni spazio su cui quel gruppo lavora.',
    // trans_choice: la masthead dello spazio conta cosa c'è dentro.
    'task_count_bare' => '{0} attività|{1} attività|[2,*] attività',
    'task_count' => '{0} Nessun task|{1} 1 task|[2,*] :count task',
    'space_count' => '{0} Nessuno spazio|{1} 1 spazio|[2,*] :count spazi',

    // Visibility
    'save' => 'Salva',
    'icon' => 'Icona',
    'space_hint' => 'Dove confluisce questo spazio e cosa ne succede quando il lavoro è finito.',
    'duplicate_space' => 'Duplica',
    'save_as_template' => 'Salva come modello',
    'copy_space_access' => 'Copia anche persone e team',
    'duplicate_space_go' => 'Duplica spazio',
    'save_template_go' => 'Salva modello',
    'start_from_template' => 'Parti da un modello',
    'template_none' => 'Nessuno — spazio vuoto',
    'space_templates' => 'Modelli',
    'template_name' => 'Nome del modello',
    'danger_zone' => 'Archivia o elimina',
    'archive_hint' => 'Archiviare nasconde lo spazio e conserva tutto. Eliminare porta via anche i suoi task.',
    'visibility' => 'Visibilità',
    'visibility_private' => 'Privato — solo le persone scelte',
    'visibility_personal' => 'Personale — solo tu',
    'visibility_team' => 'Team — team e persone scelte',
    'visibility_tenant' => 'Tutti nell\'area di lavoro',
    // Le stesse quattro risposte in una parola, per il pulsante del pubblico
    // nell'intestazione della bacheca — vedi app.partials.space-share.
    'visibility_short_private' => 'Privato',
    'visibility_short_personal' => 'Personale',
    'visibility_short_team' => 'Team',
    'visibility_short_tenant' => 'Tutti',

    // Roles
    'role_owner' => 'Proprietario',
    'role_editor' => 'Editor',
    'role_commenter' => 'Commentatore',
    'role_viewer' => 'Lettore',
    'role_author' => 'Autore',
    // :role è già in minuscolo. Il codice che i client leggono è `forbidden`, non questo testo.
    'needs_role' => 'Serve il ruolo :role.',

    // Spazi su cui vive un task
    // ⚠️ "SPAZIO", NON "BACHECA" NÉ "BOARD": il contenitore è un `task_space`
    // nello schema e uno spazio a schermo; "board" resta il nome della VISTA
    // kanban (`?view=board`) e di nient'altro.
    'on_boards' => '{1} In 1 spazio|[2,*] In :count spazi',
    'boards' => 'Spazi',
    'add_to_board' => 'Aggiungi a uno spazio',
    'board_name' => 'Nome spazio',
    'include_subtasks' => 'Includi i sotto-task',
    'section' => 'Sezione',
    'sections' => 'Sezioni',
    'new_section' => 'Nuova sezione',
    'unsectioned' => 'Senza sezione',
    'section_pick_hint' => ':name — clicca per cambiarla',
    'done_section' => 'Completa i task trascinati qui',

    // Tasks
    'source_remove' => 'Rimuovi il link di origine',
    'source_open' => 'Apri la pagina di origine',
    'tasks' => 'Task',
    'new_task' => 'Nuovo task',
    'no_tasks' => 'Ancora niente. Aggiungi un task qui sotto, o da un giorno del calendario.',

    /* ⚠️ See the English file — `/mine` showing a page rather than the list. */
    'mine_truncated' => 'Sono mostrati i primi :count task. Restringi l\'elenco con un filtro o una ricerca per vedere gli altri.',
    'due' => 'Scadenza',
    'start' => 'Inizio',
    'due_time' => 'Ora',
    // —─ Quale orologio indica un orario di questo selettore ─────────
    'schedule_zone_note' => 'Gli orari sono quelli del tuo orologio, :zone. Un’attività per le nove è per le nove ovunque tu sia.',
    'type_task' => 'Task',
    'type_milestone' => 'Milestone',
    'type_approval' => 'Approvazione',
    'approval_approved' => 'Approvato',
    'approval_changes_requested' => 'Modifiche richieste',
    'approval_rejected' => 'Rifiutato',
    'approve' => 'Approva',
    'request_changes' => 'Chiedi modifiche',
    'reject' => 'Rifiuta',
    'field_yes' => 'Sì',
    'field_no' => 'No',
    'copy_of' => 'Copia di :title',
    'follow_up_title' => 'Seguito: :title',
    'follow_up_body' => 'Deriva da [:title](:url).',
    'custom_fields' => 'Campi',
    'custom_fields_hint' => 'Colonne aggiuntive di questo spazio: un cliente, una voce di budget, uno stato. Appartengono a questo spazio — un task spostato altrove arriva senza.',
    'field_name' => 'Nome del campo',
    'field_type' => 'Tipo',
    'field_choices' => 'Scelte',
    'add_choice' => 'Aggiungi scelta',
    'choice_clear_colour' => 'Togli il colore',
    // ---- punti di partenza in un clic
    'field_templates_hint' => 'Oppure parti da uno di questi: puoi rinominarlo, cambiarne le scelte e ricolorarle in seguito.',
    'field_template_already' => 'Questo spazio ha già quel campo: ":name".',
    'template_status' => 'Stato',
    'template_status_todo' => 'Da fare',
    'template_status_doing' => 'In corso',
    'template_status_blocked' => 'Bloccato',
    'template_status_done' => 'Fatto',
    'template_health' => 'Andamento',
    'template_health_on_track' => 'In linea',
    'template_health_at_risk' => 'A rischio',
    'template_health_off_track' => 'Fuori rotta',
    'template_effort' => 'Impegno',
    'template_effort_small' => 'Piccolo',
    'template_effort_medium' => 'Medio',
    'template_effort_large' => 'Grande',
    'template_effort_xlarge' => 'Molto grande',
    'template_review' => 'Revisione',
    'template_review_draft' => 'Bozza',
    'template_review_in_review' => 'In revisione',
    'template_review_changes' => 'Modifiche richieste',
    'template_review_approved' => 'Approvato',
    'template_waiting_on' => 'In attesa di',
    'template_waiting_on_nobody' => 'Nessuno',
    'template_waiting_on_colleague' => 'Un collega',
    'template_waiting_on_external' => 'Persona esterna',
    'template_waiting_on_decision' => 'Una decisione',
    'field_choices_hint' => 'Una scelta per riga',
    'no_fields' => 'Nessun campo.',
    'field_type_text' => 'Testo',
    'field_type_number' => 'Numero',
    'field_type_date' => 'Data',
    'field_type_select' => 'Elenco',
    'field_type_checkbox' => 'Casella',
    'label_name' => 'Nome etichetta',
    'add_section' => 'Aggiungi sezione',
    'personal_space' => 'Personale',
    // What a card, a chip, a row or the drawer calls the reader's own space.
    // Not its name: "My tasks" under a task title reads as a heading.
    'personal_task' => 'Attività personale',
    // The app bar's heading on a task's own page when its board has gone.
    // `tasks.space_id` is NOT NULL, so this names a deleted board rather
    // than a task that never had one.
    'no_space' => 'Nessuno spazio',
    'preview' => 'Anteprima',
    'personal_space_hint' => 'Questo spazio lo vedi solo tu.',
    'add_to_personal' => 'I miei task (personale)',
    'collapse_section' => 'Comprimi o espandi questa sezione',
    'section_name' => 'Nome sezione',
    'when_today' => 'Oggi',
    'when_tomorrow' => 'Domani',
    'when_yesterday' => 'Ieri',
    'when_monday' => 'Lunedì',
    // ⚠️ THE MAGNITUDE, NOT THE FACT — see the English file for why.
    'days_late' => ':count giorno di ritardo|:count giorni di ritardo',
    'assignee' => 'Assegnatario',
    'collaborators' => 'Collaboratori',
    'add_collaborator' => 'Aggiungi collaboratore',
    'unassigned' => 'Non assegnato',
    'subtasks' => 'Sotto-task',
    'subtask_view' => 'Filtra e ordina i sotto-task',
    'open_task_details' => 'Apri i dettagli',
    'nested_subtasks' => 'Ha sotto-task propri — aprilo per vederli',
    'subtask_of' => 'Sotto-task di :name',
    'priority' => 'Priorità',
    'priority_low' => 'Bassa',
    'priority_medium' => 'Media',
    'priority_high' => 'Alta',
    'priority_urgent' => 'Urgente',
    'completed' => 'Completato',

    // Collaboration
    'comments' => 'Commenti',
    'attachments' => 'Allegati',
    'follow' => 'Segui',
    'following' => 'Lo segui',
    'move_to_space' => 'Sposta in uno spazio…',
    'more_actions' => 'Altre azioni',
    'edit' => 'Modifica',
    'followers' => 'Follower',
    'follower' => 'Follower',
    'event_created' => 'ha creato questo task',
    'event_assigned' => 'lo ha assegnato a :name',
    'event_unassigned' => 'ha tolto l\'assegnatario',
    'event_moved' => 'lo ha spostato da :from a :to',
    'event_moved_space' => 'lo ha spostato in un altro spazio',
    'event_moved_within' => "ha cambiato la sua posizione nell'elenco",
    'event_completed' => 'lo ha completato',
    'event_reopened' => 'lo ha riaperto',
    'event_commented' => 'ha commentato',
    'event_comment_pinned' => 'ha fissato un commento',
    'event_comment_unpinned' => 'ha tolto un commento da in alto',
    'event_attached' => 'ha allegato :file',
    'event_a_file' => 'un file',
    'event_labels_added' => 'ha aggiunto :labels',
    'event_labels_removed' => 'ha tolto :labels',
    'event_labels_changed' => 'ha aggiunto :added e tolto :removed',
    'event_labels_touched' => 'ha cambiato le etichette',
    'event_duplicated' => 'ha creato una copia: :title',
    'event_followed_up' => 'ha avviato un seguito: :title',
    'event_converted_to_space' => 'ha trasformato questo in uno spazio: :name',
    'event_follower_added' => 'ha messo :name su questo task',
    'event_follower_removed' => 'ha tolto :name da questo task',
    'event_somebody' => 'qualcuno',
    'event_a_space' => 'uno spazio',
    'event_merged' => 'ha unito un doppione a questo task: :title',
    'event_converted_to_note' => 'ha trasformato questo task in una nota: :title',
    'event_converted_from_note' => 'ha creato questo task da una nota: :title',
    'event_a_note' => 'una nota',
    'event_type_changed' => 'ha reso questo un :to',
    'event_approval_approved' => 'ha approvato',
    'event_approval_changes_requested' => 'ha chiesto modifiche',
    'event_approval_rejected' => 'ha rifiutato',
    'event_a_task' => 'un task',
    'event_someone' => 'Qualcuno',
    // Email to task — vedi dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md.
    // ⚠️ :from È IL MITTENTE, che serve solo a dire da dove arriva il testo: chi
    // instrada è il token nell'indirizzo, mai il mittente. L'attore accanto a
    // questa frase è la persona a cui l'indirizzo segreto appartiene.
    'event_email_inbound' => 'ha ricevuto questo via email da :from',

    // Gli eventi che lasciano i campi di un task quando cambiano — vedi
    // dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md §4.5.
    'event_due_set' => 'ha impostato la scadenza al :date',
    'event_due_moved' => 'ha spostato la scadenza dal :from al :to',
    'event_due_cleared' => 'ha tolto la scadenza',
    'event_due_touched' => 'ha cambiato la scadenza',
    'event_priority_set' => 'ha impostato la priorità su :priority',
    'event_priority_cleared' => 'ha tolto la priorità',
    'event_priority_touched' => 'ha cambiato la priorità',
    'event_renamed' => 'lo ha rinominato — si chiamava ":from"',
    'event_described' => 'ha modificato la descrizione',
    'event_deleted' => 'lo ha spostato nel cestino',
    'event_deleted_with' => 'lo ha spostato nel cestino, con :count sotto-task',
    'event_field_set' => 'ha impostato :field su :value',
    'event_field_cleared' => 'ha svuotato :field',
    'event_a_field' => 'un campo',
    'event_time_logged' => 'ha registrato :time',

    // ── Le righe che riguardano uno SPAZIO e non un task. Fase 6 di
    // dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
    'event_space_created' => 'ha creato questo spazio',
    'event_space_duplicated' => 'ha duplicato questo spazio da ":from"',
    'event_space_renamed' => 'ha rinominato lo spazio — si chiamava ":from"',
    'event_space_member_added' => 'ha dato accesso a :name come :role',
    'event_space_member_removed' => 'ha tolto :name da questo spazio',
    'event_space_team_added' => 'ha dato accesso al team :name come :role',
    'event_space_team_removed' => 'ha tolto il team :name da questo spazio',
    'event_space_visibility' => 'ha cambiato chi può vedere questo spazio: :to',
    'event_space_archived' => 'ha archiviato questo spazio',
    'event_space_restored' => 'ha ripristinato questo spazio',
    'event_note_created' => 'ha scritto la nota ":title"',
    'event_note_edited' => 'ha riscritto la nota ":title"',
    'event_note_deleted' => 'ha eliminato la nota ":title"',
    'event_note_restored' => 'ha ripristinato la nota ":title"',
    'event_note_restored_version' => 'ha ripristinato una versione precedente della nota ":title"',
    'event_some_role' => 'membro',

    // ── Le righe che riguardano l'AREA DI LAVORO e non uno spazio — vedi
    // Activity::TYPE_MEMBER_JOINED. Le vede solo chi AMMINISTRA l'area di
    // lavoro: sono la storia di chi è entrato, e da quale porta.
    'event_member_joined_invitation' => 'si è unito all\'area di lavoro come :role, con un invito',
    'event_member_joined_link' => 'si è unito all\'area di lavoro come :role, con un link aperto',
    // Le stesse due frasi senza il ruolo, per una riga il cui ruolo questa
    // versione non sa nominare.
    'event_member_joined_invitation_no_role' => 'si è unito all\'area di lavoro con un invito',
    'event_member_joined_link_no_role' => 'si è unito all\'area di lavoro con un link aperto',
    'event_a_workspace' => 'un\'area di lavoro',

    // ── La pagina delle novità: il registro del modulo, non la campanella che
    // smista. Vedi dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
    // ⚠️ NON "Attività": quella parola è dei Progetti in questa applicazione —
    // la stessa collisione per cui qui un task resta un "task".
    'activity' => 'Novità',
    'activity_filter_board' => 'Spazio',
    'activity_filter_kind' => 'Che cosa è successo',
    'activity_filter_window' => 'Fin dove',
    'activity_all_boards' => 'Tutti gli spazi',
    'activity_all_kinds' => 'Tutto',
    'activity_kind_done' => 'Completati e riaperti',
    'activity_kind_said' => 'Scritto',
    'activity_kind_when' => 'Scadenze e tempo',
    'activity_kind_who' => 'Persone',
    'activity_kind_where' => 'Spostati',
    'activity_kind_new' => 'Creati e cestinati',
    'activity_window_days' => "l'ultimo giorno|gli ultimi :count giorni",
    'activity_last_looked' => 'hai guardato il :at',
    'activity_new_above' => "Novità dall'ultima volta",
    'activity_today' => 'Oggi',
    'activity_yesterday' => 'Ieri',
    // ⚠️ IL VOCABOLARIO DEL TEMPO RELATIVO — vedi il file inglese.
    // «fa» SEGUE il valore in italiano, quindi la frase si compone da :value.
    'activity_date_today' => 'Oggi',
    'activity_date_yesterday' => 'Ieri',
    'time_ago_pattern' => ':value fa',
    'time_from_now_pattern' => 'tra :value',
    'time_just_now' => 'proprio ora',
    'time_year' => 'anno',
    'time_years' => 'anni',
    'time_month' => 'mese',
    'time_months' => 'mesi',
    'time_day' => 'giorno',
    'time_days' => 'giorni',
    'time_hour' => 'ora',
    'time_hours' => 'ore',
    'time_minute' => 'minuto',
    'time_minutes' => 'minuti',
    'activity_more_changes' => "1 altra modifica|altre :count modifiche",
    'activity_empty' => "Nell'ultimo giorno non è successo niente che tu possa vedere.|Negli ultimi :count giorni non è successo niente che tu possa vedere.",
    'activity_empty_filtered' => "Nell'ultimo giorno non è successo niente del genere che tu possa vedere.|Negli ultimi :count giorni non è successo niente del genere che tu possa vedere.",
    'activity_more' => 'Mostra altro',
    'activity_show' => 'Mostra',
    'activity_only_person' => 'Stai vedendo una sola persona.',
    'activity_only_named' => 'Stai vedendo solo :name.',
    'activity_show_everyone' => 'Mostra tutti',
    // ⚠️ IL TITOLO PER UN MESSAGGIO SENZA OGGETTO, con parole nostre e non
    // dell'intestazione: diversi client scrivono «(nessun oggetto)» invece di
    // omettere il campo, e fidarsi vorrebbe dire dare a ognuno il titolo scritto
    // dal proprio programma di posta.
    'mail_task_untitled' => 'Email senza oggetto',

    // ---------------------------------------------------------------------
    // Email in task — la scheda delle impostazioni (fase E2).
    // Vedi dev-docs/modules/tasks/email-to-task.md.
    // ---------------------------------------------------------------------
    'mail_to_task' => 'Email in task',
    'mail_dateline' => 'Il tuo indirizzo e cosa ci arriva',
    'mail_intro' => 'Inoltra un messaggio al tuo indirizzo e diventa un task nel tuo spazio personale, di solito nel giro di un minuto.',
    // ⚠️ È LO STATO IN CUI L'APPLICAZIONE ARRIVA, non un errore: chi legge
    // questa frase non ha sbagliato niente.
    'mail_not_configured' => 'Questo prodotto non ha ancora una casella dei task, quindi non c\'è nessun indirizzo da darti. Un superadmin la imposta in Sistema.',
    'mail_address_heading' => 'Il tuo indirizzo',
    'mail_address_label' => 'Inoltra la posta a',
    'mail_address_hint' => 'L\'oggetto diventa il titolo e il messaggio diventa la prima nota. Gli allegati per ora non arrivano.',
    // ⚠️ IL VERSO OPPOSTO A QUELLO DEI FEED: un feed fa uscire il tuo lavoro,
    // questo indirizzo permette a chi lo conosce di mettertene dentro.
    'mail_secret_note' => 'Chi conosce questo indirizzo può mettere un task nella tua lista. Trattalo come una password: non incollarlo in un documento condiviso né in una conversazione pubblica e, se lo fai, rigeneralo.',
    'mail_regenerate' => 'Rigenera',
    'mail_regenerate_hint' => 'Crea un nuovo indirizzo. Da quel momento tutto ciò che arriva al precedente viene ignorato.',
    'mail_regenerate_confirm' => 'Rigenerare il tuo indirizzo? Il precedente smette di funzionare subito, compreso un messaggio già in viaggio, e non si può recuperare.',
    'mail_regenerated' => 'Hai un nuovo indirizzo.',
    'mail_regenerate_failed' => 'Non è stato possibile rigenerare l\'indirizzo. È rimasto quello di prima.',
    'mail_switch_heading' => 'Ricezione della posta',
    'mail_enabled_label' => 'Trasforma in task la posta inviata al mio indirizzo',
    'mail_enabled_hint' => 'Togliendo la spunta metti in pausa l\'indirizzo senza rinunciarci: finché è in pausa non nasce nessun task, e riattivandolo ritrovi lo stesso indirizzo.',
    'mail_paused_hint' => 'Il tuo indirizzo è in pausa. Tutto ciò che arriva viene ignorato e non nasce nessun task. Riattivandolo ritrovi lo stesso indirizzo: non te ne viene dato uno nuovo.',
    'mail_switch_on' => 'Il tuo indirizzo riceve di nuovo.',
    'mail_switch_off' => 'Il tuo indirizzo è in pausa.',
    'mail_switch_failed' => 'Non è stato possibile salvare. Il tuo indirizzo è rimasto com\'era.',

    // La casella dell'istanza — la vede solo un superadmin.
    'mail_instance_heading' => 'La casella dei task',
    'mail_instance_intro' => 'Una sola casella per tutto il prodotto, per ogni area di lavoro. L\'indirizzo di ognuno è questo, con il proprio segreto fra il nome e la @.',
    'mail_instance_state_on' => 'Questa casella viene letta ogni minuto.',
    'mail_instance_state_off' => 'Non viene letto niente: manca ancora l\'indirizzo, il server, l\'account o la password.',
    'mail_source_label' => 'Da dove viene letta la posta',
    'mail_source_imap' => 'Una casella IMAP',
    'mail_source_resend' => 'Resend',
    'mail_source_hint' => 'Resend riceve sul dominio da cui già invia e il poller lo legge via API: nessuna casella, nessuna password. IMAP resta supportato ed è il modo più vecchio; i campi qui sotto sono i suoi e vengono conservati in entrambi i casi.',
    'mail_source_resend_missing' => 'Resend è selezionato ma nell’ambiente non c’è nessuna API key, quindi non viene letto nulla. Imposta RESEND_API_KEY e ricostruisci la cache della configurazione.',
    'mail_instance_address_label' => 'Indirizzo dei task',
    'mail_instance_address_hint' => 'L\'indirizzo a cui si inoltra la posta, prima del segreto. Svuotandolo disattivi email in task per tutti, in ogni area di lavoro.',
    'mail_imap_host_label' => 'Server IMAP',
    'mail_imap_port_label' => 'Porta',
    'mail_imap_encryption_label' => 'Cifratura',
    'mail_imap_username_label' => 'Account',
    'mail_imap_username_hint' => 'Lascialo vuoto per accedere con l\'indirizzo qui sopra: è quello che serve quasi sempre a una casella dedicata.',
    'mail_imap_password_label' => 'Password',
    'mail_password_kept' => 'Una password è in archivio. Lascia vuoto il campo per tenerla.',
    'mail_password_none' => 'Non c\'è ancora nessuna password, quindi non viene letto niente.',
    'mail_imap_folder_label' => 'Cartella',
    'mail_instance_save' => 'Salva la casella',
    'mail_instance_saved' => 'La casella è a posto.',
    // ⚠️ DETTO DOVE SI SCEGLIE LA CASELLA, non scoperto dopo. Questa pipeline
    // non risponde mai a nessuno, e quella è la proprietà da difendere.
    'mail_instance_inbound_note' => 'Usa una casella da cui nessuno risponde. Da qui non parte mai niente — nessun rimbalzo, nessuna ricevuta, nessuna risposta automatica — perché una risposta confermerebbe a uno sconosciuto che un indirizzo segreto esiste davvero.',
    'mail_address_invalid' => 'Non sembra un indirizzo email.',
    'mail_port_invalid' => 'La porta deve essere un numero fra 1 e 65535.',
    'mail_encryption_invalid' => 'Scegli uno dei tipi di cifratura proposti.',
    'mail_field_invalid' => 'Questo non sembra valido per questo campo.',
    'mail_field_too_long' => 'Questo è troppo lungo per questo campo.',
    // ⚠️ RIFIUTATO, NON SALVATO: una casella che ha già un + nel nome non può
    // corrispondere a nessuno, perché il segreto viene letto dal PRIMO + e il
    // nome resterebbe tagliato a metà. Accettarlo darebbe a tutta l'istanza un
    // indirizzo che in silenzio non raccoglie niente.
    'mail_address_no_plus' => 'L\'indirizzo non può contenere un "+". Il segreto di ognuno va dopo il + di questo indirizzo, quindi uno che ne ha già uno non corrisponderebbe mai a nessuno.',

    // Cosa ha fatto finora chi legge la casella — solo per i superadmin: dati
    // di lettura, nessuna credenziale.
    'mail_poll_heading' => 'Cosa ha trovato la lettura',
    'mail_poll_never' => 'Questa casella non è ancora stata letta.',
    'mail_poll_last' => 'Ultima lettura :when.',
    'mail_poll_count' => 'Letture finora: :count. Arrivata fino al messaggio :uid della casella.',
    'mail_poll_ok' => 'L\'ultima lettura non ha segnalato errori.',
    'mail_poll_error' => 'L\'ultima lettura è fallita il :when: :error',
    'mail_poll_quarantined' => 'Messaggi lasciati perdere e superati: :count. Non sono in nessun task e in nessuna riga del registro.',

    'no_timeline' => 'Non è ancora successo niente.',
    'timeline' => 'Attività',
    'activity_all' => 'Tutta l\'attività',
    'archive_files' => '{0} nessun file|{1} 1 file|[2,*] :count file',
    'archive_entries' => '{1} 1 elemento|[2,*] :count elementi',
    'archive_unreadable' => 'Impossibile leggere questo archivio. Scaricalo per aprirlo.',
    'archive_folders' => '{1} 1 cartella|[2,*] :count cartelle',
    'archive_empty' => 'Questo archivio è vuoto.',
    'archive_truncated' => '… e altri :count non elencati.',
    'attachment_drop_lead' => 'Trascina qui i file per allegarli',
    'attachment_drop_sub' => 'oppure fai clic per sceglierli — fino a :mb MB ciascuno',
    'attachment_drop_limit' => 'Fino a :mb MB ciascuno',

    'quick_add_files_hint' => 'Allega file — oppure trascinali in un punto qualsiasi di questo riquadro',
    'attachment_missing' => 'Nessun file ricevuto.',
    'attachment_storage_unwritable' => "L'archivio degli allegati non è scrivibile.",
    'trash' => "Cestino",
    'trash_empty' => "Non è stato eliminato nulla.",
    // La ricerca del cestino, e cosa dice quando non trova nulla.
    'trash_search' => 'Cerca nel cestino',
    'trash_no_results' => 'Nel cestino non c\'è nulla che corrisponda a «:term».',
    // Cosa conta l'intestazione mentre è attiva una ricerca.
    'trash_match_count' => '{0} corrispondenti|{1} corrispondente|[2,*] corrispondenti',
    'trash_intro' => "Le attività e le note eliminate restano qui per :days giorni, poi spariscono definitivamente.",
    'trash_restore' => "Ripristina",
    'trash_deleted_by' => "eliminata da :name",
    'trash_deleted_by_you' => "eliminata da te",
    'trash_days_left' => "ancora :count giorni",
    'trash_days_left_one' => "Ultimo giorno",
    'trash_expired' => "In scadenza",
    'trash_subtasks' => "con :count sotto-attività",
    'trash_no_repeat' => "Un'attività ripristinata non ricomincia a ripetersi: la sua regola di ripetizione è stata rimossa al momento dell'eliminazione.",
    // ---- Eliminazione definitiva. Stringhe distinte da quelle dell'eliminazione
    // normale: altrove nel modulo "Elimina" indica quella reversibile.
    'trash_purge' => "Elimina definitivamente",
    'trash_empty_all' => "Svuota il cestino",
    'trash_selected' => "selezionate",
    'trash_clear_selection' => "Esci dalla selezione",
    'trash_select_row' => "Seleziona :title",
    'event_restored' => "ha ripristinato questa attività",
    'event_restored_with' => "ha ripristinato questa attività e altre :count",
    'attachment_name_unavailable' => 'Impossibile trovare un nome libero per questo file. Prova a rinominarlo.',
    'attachment_unreadable' => 'Impossibile leggere il file caricato.',
    'add_task_on' => 'Aggiungi un task il :date',
    'timeline_view' => 'Cronoprogramma',

    // ---- Il Gantt: lo stesso grafico della timeline, con una domanda più
    // difficile. La timeline risponde "come si dispone tutto questo"; questo
    // risponde "cosa dipende da cosa".
    'gantt_view' => 'Gantt',
    'gantt_summary_of' => 'Copre le sue sotto-attività',
    'gantt_subtasks_deeper' => '{1} 1 altra dentro|[2,*] altre :count dentro',
    'gantt_grid_hint' => 'Le colonne sono quelle del tuo elenco.',
    'gantt_links_undrawn' => '{1} 1 collegamento non disegnato qui|[2,*] :count collegamenti non disegnati qui',
    'gantt_detail' => 'Quanto grafico: un cronoprogramma essenziale o il Gantt completo',
    'gantt_critical' => 'Il percorso critico: il lavoro che non può slittare senza spostare la fine',
    'gantt_critical_short' => 'Percorso critico',
    // The word over the view picker's panel — the dropdown the five tabs
    // become on a phone. See app.partials.view-switch.
    'view' => 'Vista',

    // ---- Quali schermate offre una board: la forma della board stessa,
    // decisa da chi la possiede e vista da chiunque la legga. Non è una
    // preferenza, che è ciò che significa ogni altra parola su "vista" qui.
    // Vedi App\Services\SpaceTabs.
    'tabs' => 'Schede',
    'tabs_hint' => 'Quali schermate offre questo spazio a chiunque lo legga. Board, Elenco e Calendario ci sono sempre.',
    'tab_always_shown' => 'Sempre visibile',
    'tab_toggle' => 'Mostra o nascondi questa scheda',
    'tabs_off_hint' => 'Un link a una scheda disattivata apre la board.',
    'saved_view_unavailable' => 'Questo spazio non offre più la schermata che questa vista apre.',

    // ---- Note: quello che la squadra SA, su ?view=notes, invece di quello che
    // deve fare. Una nota non ha assegnatario né scadenza.
    'notes_view' => 'Note',
    'notes_count' => '{0} Nessuna nota|{1} 1 nota|[2,*] :count note',
    'notes_count_title' => 'Note di questo spazio',
    'notes_empty' => 'Nessuna nota in questo spazio.',
    'notes_empty_hint' => 'Tieni qui quello che la squadra deve ricordare: come si fa una cosa, cosa è stato deciso, a chi chiedere.',
    // ⚠️ Le stesse due, per uno spazio con un solo lettore. Vedi lang/en.
    'notes_personal_empty' => 'Ancora nessuna nota privata.',
    'notes_personal_empty_hint' => 'Tieni qui quello che devi ricordare: come si fa una cosa, cosa hai deciso, a chi chiedere. Nessun altro può vederle.',
    'notes_empty_search' => 'Nessuna nota corrisponde a quello che hai chiesto.',
    'notes_truncated' => 'Vedi le :count note modificate più di recente. Cerca per trovare le altre.',
    'notes_search' => 'Cerca nelle note',
    'notes_search_clear' => 'Cancella la ricerca',
    'notes_clear' => 'Azzera',
    'note_new' => 'Nuova nota',
    'notes_index_title' => 'Note',
    'notes_index_empty' => 'Nessuna nota nei tuoi spazi, per ora.',
    'notes_pick_space' => 'In quale spazio va la nota?',
    'note_untitled' => 'Nota senza titolo',
    'space_untitled' => 'Spazio senza titolo',
    'note_title' => 'Titolo',
    'note_title_placeholder' => 'Di cosa parla?',
    'note_body' => 'Nota',
    'note_body_placeholder' => 'Scrivi quello che la squadra deve sapere. Scrivi @ per nominare qualcuno, / per collegare un task.',
    // ⚠️ E non propone `@`: su uno spazio privato non c'è nessuno da nominare.
    'note_personal_body_placeholder' => 'Scrivi quello che devi ricordare. Scrivi / per collegare un task.',
    'note_cancel' => 'Annulla',
    'note_delete' => 'Elimina la nota',
    'note_saved' => 'Nota salvata.',
    'note_deleted' => 'Nota eliminata.',
    'note_pick' => 'Scegli una nota per leggerla.',
    'note_pick_hint' => 'Oppure scrivine una nuova.',
    'note_by' => 'Di :name',
    'note_edited_by' => 'Ultima modifica di :name',
    'note_conflicted_copy' => ':title (versione di :name)',
    'note_forked_notice' => 'Qualcun altro ha modificato prima questa nota, quindi le tue modifiche sono state salvate in una copia separata, ":title".',
    'note_edited_when' => 'Ultima modifica :when',
    'note_linked_from' => 'Collegata da',
    'note_contents' => 'Contenuti',
    'note_from_task' => 'Prima di essere una nota era un task.',
    'note_read_only' => 'Puoi leggere questo spazio, quindi puoi leggerne le note. Per scriverne una servono i permessi di modifica sullo spazio.',
    'note_gone' => 'Quella nota non c\'è più.',
    // The daily note (D1 of dev-docs/2026-10-29-daily-note.md). ROOT keys, never `js`: the phone's
    // catalogue is built from the root group, and the web receives these as props.
    'journal_folder' => 'Diario',
    'journal_template_name' => 'Giornaliera',
    'journal_today' => 'La nota di oggi',
    'journal_prev_day' => 'Giorno precedente',
    'journal_next_day' => 'Giorno successivo',
    'journal_priority' => 'Priorità del giorno',
    'journal_due' => 'In scadenza',
    'journal_done' => 'Fatte',
    'journal_habits' => 'Abitudini',
    'journal_day_plan' => 'Giornata',
    'journal_empty_past' => 'Niente registrato per questo giorno',
    'journal_empty_future' => 'Niente in programma, per ora',
    'journal_state_kept' => 'Fatta',
    'journal_state_missed' => 'Mancata',
    'journal_state_skipped' => 'Saltata',
    // ---- Il post-it: una nota appoggiata sopra la pagina da cui è stata
    // aperta.
    'note_open' => 'Apri la nota',
    'postit_body_placeholder' => 'Scrivi quello che la squadra deve sapere. Scrivi / per titoli, elenchi e altro.',
    'postit_shade' => 'Riduci alla barra del titolo',
    'postit_unshade' => 'Riapri',
    'postit_close' => 'Chiudi questa nota',
    'postit_rename' => 'Rinomina questa nota',
    'note_postit' => 'Apri come post-it',
    'postit_failed' => 'Non è stato possibile aprire quella nota.',
    'postit_colour' => 'Colore della nota',
    'postit_colour_default' => 'Predefinito (:name)',
    'postit_colour_yellow' => 'Giallo',
    'postit_colour_pink' => 'Rosa',
    'postit_colour_blue' => 'Blu',
    'postit_colour_green' => 'Verde',
    'postit_colour_orange' => 'Arancione',
    'postit_colour_lilac' => 'Lilla',
    'note_link_task' => 'Collega un task',
    'note_link_task_none' => 'Nessun task corrisponde.',
    'note_link_tasks' => 'Task',
    'note_link_notes' => 'Note',
    'notes_pinned' => 'In evidenza',
    'notes_pin_drop' => 'Trascina qui per fissare',
    'notes_unfiled' => 'Senza cartella',
    'note_menu' => 'Cosa puoi fare con questa nota',
    'note_label' => 'Etichetta',
    'note_label_any' => 'Qualsiasi etichetta',
    'note_labels' => 'Etichette',
    'note_move_to' => 'Sposta in',
    'note_move_refused' => 'Scegli un altro spazio di quest’area di lavoro che puoi modificare.',
    'note_move_journal' => 'La nota di un giorno resta nel tuo diario: non può passare a un altro spazio.',
    'note_labels_none' => 'Questo spazio non ha ancora etichette',
    'note_pin' => 'Metti in evidenza',
    'note_unpin' => 'Togli dall\'evidenza',
    'note_pinned' => 'In evidenza in cima all\'elenco',
    'note_folder' => 'Cartella',
    'note_folder_or_new' => 'oppure una nuova cartella',
    'note_workspace_hint' => 'Dove verrà tenuta questa nota. Una nota resta nello spazio di lavoro in cui è stata scritta.',
    'note_folder_new' => 'Nuova cartella',
    'note_folder_add' => 'Aggiungi la cartella',
    'note_folder_name' => 'Nome della cartella',
    'note_folder_rename' => 'Rinomina la cartella',
    'note_folder_rename_save' => 'Rinomina',
    'note_folder_delete' => 'Elimina la cartella',
    'folder_move_into_itself' => 'Una cartella non può stare dentro se stessa.',
    'folder_top_level' => 'Primo livello',
    'share_folder_move_confirm' => 'Quella cartella è condivisa. Spostarci questa cartella rende pubblico tutto ciò che contiene. Continuare?',
    'share_folder_via_parent' => 'Condivisa dalla cartella sopra',
    'note_folder_share' => 'Condividi la cartella',
    'note_folder_empty' => 'Ancora niente qui dentro.',
    'note_sort' => 'Ordine',
    'note_sort_manual' => 'Come le avete messe',
    'note_sort_name' => 'Nome, dalla A alla Z',
    'note_sort_name_desc' => 'Nome, dalla Z alla A',
    'note_sort_added' => 'Prima le più recenti',
    'note_sort_oldest' => 'Prima le più vecchie',
    'note_sort_edited' => 'Modificate di recente',
    'note_sort_author' => 'Chi le ha modificate',
    'note_folder_any' => 'Qualsiasi cartella',
    'note_by' => 'Modificata da',
    'note_by_anyone' => 'Chiunque',
    'note_import' => 'Importa',
    'note_import_hint' => 'Markdown, Word o testo semplice. Una nota per file.',
    'note_import_made' => '{0}Non è stato letto niente|{1}Una nota importata|[2,*]:count note importate',
    'note_import_nothing' => 'Non si è potuto leggere niente come nota.',
    'note_import_into' => 'Inserisci un file',
    'note_shared_only' => 'Condivise pubblicamente',
    'note_is_shared' => 'Condivisa pubblicamente',
    'note_pinned_only' => 'Solo le note in evidenza',
    // Lo specchio delle due righe sotto: la maniglia non c'è più, una nota si
    // trascina tenendola premuta, e questo è l'unico posto che lo dice.
    // L'inverso di `sorted_no_drag`: le maniglie non ci sono più, quindi
    // niente sullo schermo dice che il gesto esiste. La seconda metà conta
    // quanto la prima — chi ha appena scoperto che si trascina smette di
    // cliccare.
    'hint_show' => 'Mostra il suggerimento',
    'hint_hide' => 'Nascondi il suggerimento',
    'board_drag_hint' => 'Trascina una scheda per riordinarla o spostarla in un\'altra colonna. Clicca per aprirla.',
    'calendar_drag_hint' => 'Trascina un task su un altro giorno, o su Senza scadenza per togliergliela. Clicca per aprirlo.',
    'agenda_drag_hint' => 'Trascina un task su un\'altra ora, in alto su Tutto il giorno, o su Senza scadenza per togliergliela. Clicca un task per aprirlo, o un\'ora vuota per aggiungerne uno. Pizzica il trackpad per cambiare l\'altezza di un\'ora.',
    'days_drag_hint' => 'Trascina un task su un altro giorno o su un\'altra ora, in alto su Tutto il giorno per toglierle l\'orario, o su Senza scadenza per togliergliela. Clicca un task per aprirlo, o un\'ora vuota per aggiungerne uno. Pizzica il trackpad per cambiare l\'altezza di un\'ora.',
    // Lo strumento della timeline: quanto è larga una colonna.
    'timeline_zoom' => 'Zoom del grafico',
    'timeline_zoom_in' => 'Giorni più larghi',
    'timeline_zoom_out' => 'Giorni più stretti',
    // Lo strumento dell'agenda: quanto è alta un'ora.
    'agenda_zoom' => 'Altezza delle ore',
    'agenda_zoom_in' => 'Ore più alte',
    'agenda_zoom_out' => 'Ore più basse',
    'notes_drag_hint' => 'Trascina una nota per riordinarla, o su una cartella per archiviarla.',
    'notes_sorted_no_drag' => 'Ordinate per :order, quindi non si possono trascinare. Scegli «Come le avete messe» per spostarle.',
    'notes_filtered_no_drag' => 'La lista è filtrata, quindi non si possono trascinare. Togli i filtri per spostarle.',
    'notes_spanned_no_drag' => 'Questo elenco raccoglie le note di tutti gli spazi che puoi vedere, e ogni nota dice in quale spazio si trova. Per riordinarle a mano, apri la vista Note di quello spazio.',
    'notes_show_more' => '{1} Mostra un\'altra nota|[2,*] Mostra altre :count note',
    'notes_show_rest' => 'Cerca o filtra per vedere il resto',
    'result_count_notes' => '{0} nessuna nota|{1} 1 nota|[2,*] :count note',
    'result_count_files' => '{0} nessun file|{1} 1 file|[2,*] :count file',
    'result_kind_note' => 'Nota',
    'result_kind_file' => 'File',

    // ---- File: l'archivio di uno spazio, su ?view=files.
    'files_view' => 'File',
    'files_count' => '{0} Nessun file|{1} 1 file|[2,*] :count file',
    'files_empty' => 'Ancora nessun file in questo spazio.',
    // ⚠️ E lo stesso su uno spazio con un solo lettore. Vedi notes_personal_empty.
    'files_personal_empty' => 'Ancora nessun file sui tuoi task.',
    'files_empty_hint' => 'Tutto ciò che alleghi a un task qui finisce in questo elenco.',
    'files_truncated' => 'Sono mostrati i :count file più recenti di questo spazio. Restringi l\'elenco per trovare i più vecchi.',
    'files_empty_filtered' => 'Nessun file corrisponde a quello che hai chiesto.',
    'files_search_placeholder' => 'Cerca per nome file o task',
    'files_type_all' => 'Qualsiasi tipo',
    'files_type_image' => 'Immagini',
    'files_type_pdf' => 'PDF',
    'files_type_doc' => 'Documenti',
    'files_type_sheet' => 'Fogli di calcolo',
    'files_type_text' => 'Testo',
    'files_type_audio' => 'Audio',
    'files_type_video' => 'Video',
    'files_type_archive' => 'Archivi',
    'files_type_other' => 'Tutto il resto',
    'files_by_all' => 'Chiunque',
    'files_by' => 'Caricato da',
    'files_sort_recent' => 'Prima i più recenti',
    'files_sort_oldest' => 'Prima i meno recenti',
    'files_sort_name' => 'Per nome',
    'files_sort_largest' => 'Prima i più grandi',
    'files_uploader_unknown' => 'Non più qui',
    'files_layout_grid' => 'Griglia',
    'files_layout_list' => 'Elenco',
    'files_clear' => 'Azzera',
    'files_open_task' => 'Apri :task',
    'files_open_note' => 'Apri la nota :note',
    'files_download' => 'Scarica',
    'files_preview' => 'Anteprima',
    'files_total_size' => ':size in tutto',
    'drag_hint' => 'Trascina per spostare',
    'label_org_wide' => 'Tutti gli spazi',
    'linked_project' => 'Progetto collegato',
    'no_linked_project' => 'Nessun progetto',
    'linked_project_hint' => 'Collega questo spazio a un progetto, così il lavoro qui confluisce nel suo budget e nelle sue scadenze.',
    'linked_project_hidden' => 'Questo spazio è collegato a un progetto che non puoi aprire. Il collegamento resta invariato.',
    'part_of_activity' => 'Parte di',
    'no_activity' => 'Non collegata a un\'attività',
    'filter_by_project' => 'Progetto',
    'all_projects' => 'Tutti i progetti',
    'apply' => 'Applica',
    'time_logged' => 'Tempo registrato',
    'log_time' => 'Registra',
    'time_placeholder' => '90, 1h30, 1.5h',
    'time_amount' => 'Quanto tempo',
    'time_date' => 'Giorno in cui è stato svolto',
    'time_note' => 'Cosa hai fatto (facoltativo)',
    'time_must_be_positive' => 'Registra almeno un minuto.',
    'time_too_long' => 'È più del lavoro di una giornata su una sola attività: registralo sui giorni in cui è stato svolto.',
    'time_needs_a_date' => 'Serve il giorno in cui il lavoro è stato svolto.',
    'time_not_understood' => 'Inserisci i minuti, oppure qualcosa come 1h30.',
    'no_time_logged' => 'Nessun tempo registrato.',

    // ── L'orologio in funzione. Propone; non afferma mai.
    'timer_start' => 'Avvia il cronometro',
    'timer_stop' => 'Ferma',
    'timer_discard' => 'Scarta',
    'space_name' => 'Nome',
    'name_this_space' => 'Dai un nome a questo spazio',
    'face_search_none' => 'Nessun risultato.',
    'space_picture_postponed' => 'Lo spazio è stato creato, ma non è stato possibile salvarne l’immagine.',
    'space_name_needed' => 'Uno spazio deve avere un nome.',
    'space_share_off' => 'Togli dall’elenco',
    'space_description' => 'Descrizione',
    'space_description_placeholder' => 'A cosa serve questo spazio.',
    'who_can_see' => 'Chi può vedere questo spazio',
    // Il controllo dell'intestazione della bacheca per le tre domande qui
    // sopra: chi la vede, chi vi è nominato, quali team vi hanno accesso.
    'access' => 'Accesso',
    'copy_space_link' => 'Copia il link dello spazio',
    'access_count' => ':count persona può vedere questo spazio|:count persone possono vedere questo spazio',
    'icon_and_colour' => 'Icona e colore',
    // ── La faccia di una bacheca: icona, emoji o immagine ──
    'face_icon' => 'Icona',
    'face_emoji' => 'Emoji',
    'face_picture' => 'Immagine',
    'emoji_own' => 'Oppure qualsiasi emoji che la tua tastiera sa scrivere',
    'emoji_none' => 'Nessun emoji',
    'emoji_not_one' => 'Non è un singolo emoji.',
    'space_picture_choose' => 'Scegli un’immagine',
    'space_picture_remove' => 'Rimuovi l’immagine',
    'space_picture_hint' => 'Quadrata si vede meglio. Fino a :size MB; viene salvata di nuovo come JPEG da :px px.',
    'space_image_not_an_image' => 'Quel file non è un’immagine che l’applicazione riesca a leggere.',
    'space_image_too_large' => 'Quell’immagine è troppo grande.',
    'space_image_failed' => 'Non è stato possibile salvare l’immagine.',
    'colour_custom' => 'Un altro colore…',
    // The palette a board is recoloured from — see SpaceColours. Named,
    // because "the green one" is how people refer to a board in the rail.
    'colour_slate' => 'Ardesia',
    'colour_indigo' => 'Indaco',
    'colour_blue' => 'Blu',
    'colour_teal' => 'Foglia di tè',
    'colour_green' => 'Verde',
    'colour_lime' => 'Verde lime',
    'colour_amber' => 'Ambra',
    'colour_orange' => 'Arancione',
    'colour_red' => 'Rosso',
    'colour_pink' => 'Rosa',
    'edit_space' => 'Modifica questo spazio',
    'create_space' => 'Crea lo spazio',
    'space_create_cancel' => 'Annulla',
    'no_one_to_add' => 'In quest’area di lavoro non c’è ancora nessun altro.',
    'invite_people' => 'Invita qualcuno',
    'add_description' => 'Aggiungi una descrizione…',
    'icon_inbox' => 'Posta',
    'icon_board' => 'Board',
    'icon_list' => 'Checklist',
    'icon_calendar' => 'Calendario',
    'icon_people' => 'Persone',
    'icon_heart' => 'Cuore',
    'icon_money' => 'Raccolta fondi',
    'icon_megaphone' => 'Campagna',
    'icon_envelope' => 'Posta',
    'icon_document' => 'Documento',
    'icon_chart' => 'Grafico',
    'icon_building' => 'Ufficio',
    'icon_globe' => 'Mondo',
    'icon_leaf' => 'Ambiente',
    'icon_star' => 'Stella',
    'icon_flag' => 'Bandiera',
    // ── Le intestazioni del selettore, e le icone aggiunte con esse ──
    'icon_group_work' => 'Lavoro',
    'icon_group_planning' => 'Pianificazione',
    'icon_group_people' => 'Persone',
    'icon_group_money' => 'Soldi',
    'icon_group_making' => 'Creazione',
    'icon_group_places' => 'Luoghi',
    'icon_group_symbols' => 'Simboli',
    'icon_folder' => 'Cartella',
    'icon_notes' => 'Note',
    'icon_briefcase' => 'Lavoro',
    'icon_archive' => 'Archivio',
    'icon_clipboard' => 'Approvazioni',
    'icon_clock' => 'Tempo',
    'icon_hourglass' => 'Scadenza',
    'icon_target' => 'Obiettivo',
    'icon_route' => 'Percorso',
    'icon_repeat' => 'Routine',
    'icon_project' => 'Progetto',
    'icon_handshake' => 'Partner',
    'icon_comments' => 'Discussione',
    'icon_client' => 'Clienti',
    'icon_learning' => 'Formazione',
    'icon_coins' => 'Budget',
    'icon_receipt' => 'Fatture',
    'icon_card' => 'Pagamenti',
    'icon_cart' => 'Vendite',
    'icon_pie' => 'Rendiconto',
    'icon_code' => 'Codice',
    'icon_bug' => 'Bug',
    'icon_rocket' => 'Lancio',
    'icon_laptop' => 'Portatile',
    'icon_server' => 'Server',
    'icon_database' => 'Dati',
    'icon_palette' => 'Grafica',
    'icon_tools' => 'Strumenti',
    'icon_camera' => 'Foto',
    'icon_music' => 'Musica',
    'icon_house' => 'Casa',
    'icon_store' => 'Negozio',
    'icon_plane' => 'Viaggi',
    'icon_truck' => 'Consegne',
    'icon_book' => 'Biblioteca',
    'icon_food' => 'Cibo',
    'icon_coffee' => 'Caffè',
    'icon_seedling' => 'Crescita',
    'icon_sun' => 'Sole',
    'icon_paw' => 'Animali',
    'icon_fitness' => 'Allenamento',
    'icon_bookmark' => 'Segnalibro',
    'icon_idea' => 'Idee',
    'icon_shield' => 'Sicurezza',
    'icon_trophy' => 'Successi',
    'icon_pin' => 'In evidenza',
    'icon_tag' => 'Etichette',
    'icon_bell' => 'Avvisi',
    'icon_key' => 'Chiavi',
    'icon_puzzle' => 'Pezzi',
    'icon_done' => 'Fatto',
    'icon_risk' => 'Rischi',
    'icon_fire' => 'Urgente',
    'icon_gear' => 'Impostazioni',
    'no_subtasks' => 'Nessun sotto-task. Aggiungine uno qui sotto per dividerlo in passaggi.',
    'no_subtasks_match' => 'Nessun sotto-task corrisponde a questi filtri.',
    'no_attachments' => 'Nessun file.',
    'repeat' => 'Ripeti',
    'repeat_never' => 'Non si ripete',
    'repeat_daily' => 'Ogni giorno',
    'repeat_weekly' => 'Ogni settimana',
    'repeat_monthly' => 'Ogni mese',
    'repeat_yearly' => 'Ogni anno',
    'repeat_every' => 'Ogni',
    'repeat_ends_on' => 'Fino al',
    'repeat_mode' => 'Quando compare il prossimo',
    'repeat_after_completion' => 'Quando completo questo',
    'repeat_on_schedule' => 'Alla sua data, completato o no',
    'repeat_custom' => 'Personalizzato',
    'repeat_weekdays' => 'Ogni giorno feriale',
    'repeat_on_days' => 'In questi giorni',
    'repeat_ends_never' => 'Mai',
    'repeat_max_occurrences' => 'Numero di volte',

    // Teams
    'teams' => 'Team',
    'tenant_write_refused' => 'Si trova in un\'altra area di lavoro. Passa a quella dal tuo profilo per modificarla.',
    'link_other_workspace' => 'Quello spazio è in un’altra area di lavoro. Un task resta nell’area di lavoro in cui è stato creato.',
    'assignee_would_lose_access' => ':names non potrà più vedere questo task quando uscirà da quello spazio.',
    'transfer_blocked_by_dependency' => 'Impossibile trasferire il task: ha una dipendenza con ":title" che non viene spostato.',
    'transfer_only_from_personal' => 'Un task può essere trasferito solo dal tuo spazio di lavoro personale.',
    'transfer_target_not_personal' => 'Lo spazio di destinazione non può essere nel tuo spazio di lavoro personale.',
    'reminder_too_many' => 'Al massimo :max promemoria per persona per task.',
    'reminder_duplicate' => 'Esiste già un promemoria per quell\'orario.',
    'reminder_bad_instant' => 'L\'orario del promemoria non è valido.',
    'reminder_offset_retired' => 'reminder_offset_minutes non è più accettato: i promemoria si impostano con task.reminders (PUT /items/{task}/reminders sul web). Aggiorna l\'app.',
    'join_workspace' => 'Unisci allo spazio di lavoro',
    'transfer_to_workspace' => 'Sposta nello spazio di lavoro',
    'transfer_disclaimer' => 'Un task entra in uno spazio di lavoro una sola volta. Non può essere riportato indietro.',
    'no_teams' => 'Nessun team.',
    'new_team' => 'Nuovo team',
    'members' => 'Membri',
    'no_members' => 'Nessuno in questo team.',
    'add_member' => 'Aggiungi qualcuno…',
    'team_member_search' => 'Cerca membri…',
    'team_member_no_matches' => 'Nessun risultato.',
    'remove_member' => 'Rimuovi dal team',
    'team_name' => 'Nome del team',
    'rename' => 'Rinomina',
    'archive' => 'Archivia',
    'restore' => 'Ripristina',
    'delete' => 'Elimina',
    'delete_team_hint' => 'Elimina — con lui spariscono i suoi accessi agli spazi',
    'member_count' => '{0} Nessun membro|{1} 1 membro|[2,*] :count membri',
    'team_count' => '{0} Nessun team|{1} 1 team|[2,*] :count team',

    'no_team' => 'Non legati a un team',
    // ── Assegnare una bacheca a un team, dall’elenco degli spazi ────────
    'add_to_team' => 'Aggiungi a un team',
    'manage_teams' => 'Gestisci i team',
    'no_teams_here' => 'Quest’area di lavoro non ha ancora nessun team.',
    'every_team_already' => 'Ogni team di quest’area di lavoro ha già questo spazio.',
    'workspace' => 'Area di lavoro',
    'home_all_workspaces' => 'Tutte le aree di lavoro',
    'rail_workspace_label' => 'Stai vedendo',
    'rail_workspace_showing' => 'Stai vedendo: :name',
    'workspace_lens_narrowed' => 'Stai vedendo solo :name.',
    'workspace_lens_clear' => 'Mostra tutte le aree di lavoro',
    'board' => 'Board',
    'list' => 'Elenco',
    'add_task' => 'Aggiungi task',
    'add_tasks' => 'Aggiungi :count task',
    'add_to_space' => 'Aggiungi allo spazio',
    'description' => 'Descrizione',
    'markdown_hint' => 'Markdown: **grassetto**, _corsivo_, - elenco, [testo](url)',
    'md_bold' => 'Grassetto',
    'md_italic' => 'Corsivo',
    'md_list' => 'Elenco puntato',
    'md_link' => 'Link',
    'clear_date' => 'Cancella la data',
    // ⚠️ Compare solo nel pannello priorità dell'aggiunta rapida: toglie il
    // `!1` dalla FRASE, non scrive un null su un task.
    'clear_priority' => 'Nessuna priorità',
    // ⚠️ L'altra faccia del pulsante del pannello data: lo dice quando la
    // DATA lì non si può cancellare — quella dedotta dalla regola non ha
    // parole proprie da togliere — e resta solo l'ora.
    'clear_time' => 'Cancella l\'ora',
    'place_where' => 'Dove mostrarlo',
    'place_split' => 'Vista affiancata',
    'place_side' => 'Pannello laterale',
    'place_centre' => 'Al centro',
    'place_page' => 'Apri come pagina',
    'drawer_resize' => 'Trascina per ridimensionare il pannello',
    'assignee_short' => 'Responsabile',
    'md_strike' => 'Barrato',
    'md_code' => 'Codice',
    'md_heading' => 'Titolo',
    'md_quote' => 'Citazione',
    'md_numbered_list' => 'Elenco numerato',
    'md_checklist' => 'Elenco di controllo',
    'md_underline' => 'Sottolineato',
    'md_highlight' => 'Evidenziato',
    'md_code_block' => 'Blocco di codice',
    'md_table' => 'Tabella',
    'md_table_row_menu' => 'Opzioni riga',
    'md_table_col_menu' => 'Opzioni colonna',
    'md_table_row_above' => 'Inserisci riga sopra',
    'md_table_row_below' => 'Inserisci riga sotto',
    'md_table_col_left' => 'Inserisci colonna a sinistra',
    'md_table_col_right' => 'Inserisci colonna a destra',
    'md_table_row_up' => 'Sposta riga su',
    'md_table_row_down' => 'Sposta riga giù',
    'md_table_col_move_left' => 'Sposta colonna a sinistra',
    'md_table_col_move_right' => 'Sposta colonna a destra',
    'md_table_row_delete' => 'Elimina riga',
    'md_table_col_delete' => 'Elimina colonna',
    'md_table_delete' => 'Elimina tabella',
    'md_divider' => 'Separatore',
    'md_paragraph' => 'Paragrafo',
    'md_heading_1' => 'Titolo 1',
    'md_heading_2' => 'Titolo 2',
    'md_heading_3' => 'Titolo 3',
    'md_undo' => 'Annulla',
    'md_redo' => 'Ripristina',
    'md_insert' => 'Inserisci',
    'md_move_block' => 'Sposta questa riga',
    'md_format' => 'Formattazione',
    'md_emoji' => 'Emoji',
    'md_mention' => 'Menziona',
    'mention_unknown' => 'qualcuno',
    'md_image' => 'Immagine',
    'md_embed_link' => 'Inserisci link',
    'md_attach' => 'Allega un file',
    'md_live_offline' => 'Offline. Le tue modifiche verranno unite quando ti riconnetti.',
    'md_live_too_large' => 'Troppo grande per modificarlo insieme.',
    'md_live_reload' => 'L\'editor è stato aggiornato. Ricarica per modificare insieme.',
    'md_live_update' => 'L\'editor è stato aggiornato. Aggiorna l\'app per modificare insieme.',
    'md_live_off' => 'La modifica in tempo reale è disattivata. Il tuo testo è salvato.',
    'md_link_a_task' => 'Collega un\'attività',
    'md_no_matches' => 'Nessun risultato',
    'md_link_task' => 'Attività',
    'md_link_note' => 'Nota',
    'md_wiki_write' => 'Scrivi',
    'md_link_text' => 'Testo',
    'md_link_url' => 'Aggiungi URL',
    'md_link_apply' => 'Applica',
    'md_link_edit' => 'Modifica il link',
    'md_link_open' => 'Apri in una nuova scheda',
    'md_unlink' => 'Rimuovi il link',
    'md_subtask' => 'Sotto-attività',
    'description_placeholder' => 'Aggiungi una descrizione…',
    'close' => 'Chiudi',
    'open_in_page' => 'Apri come pagina',
    'drawer_pick_a_task' => 'Seleziona un task per vederne l\'anteprima',
    'no_comments' => 'Nessun commento.',
    'write_comment' => 'Scrivi un commento…',
    'comment_placeholder' => 'Commento',
    'edit_comment' => 'Modifica il commento',
    'reaction_not_an_emoji' => 'Una reazione deve essere una sola emoji.',
    'link_title_scheme_invalid' => 'L\'url deve essere un indirizzo http o https.',
    'post' => 'Invia',
    'add_subtask' => 'Aggiungi un sotto-task…',
    'move_to' => 'Sposta in…',
    'add_when' => 'Quando',
    'created' => 'Creato',
    'drop_here' => 'Trascina qui',

    'home' => 'Home',
    'pinned' => 'In evidenza',
    'pin_space' => 'Tieni questo spazio nella barra laterale',
    'unpin_space' => 'Togli questo spazio dalla barra laterale',
    'pinned_none' => 'Fissa uno spazio dalla sua intestazione e comparirà qui.',
    'pinned_reorder_hint' => 'Trascina, o Alt + ↑ ↓, per riordinare',
    'personal_pop_body' => 'Nessun altro può vedere questo spazio e non può essere condiviso.',
    'personal_pop_task' => 'Un singolo task sì. Aprilo e usa Aggiungi a uno spazio: resta qui e compare anche lì.',
    'personal_pop_person' => 'Per raggiungere una persona, metti il task in uno spazio in cui è già. Le persone si aggiungono agli spazi, non ai task.',
    'my_tasks' => 'I miei task',
    // ⚠️ L'UNICA PAGINA DEL MODULO CHE MOSTRA UN SOLO TASK. Tutte le altre
    // rispondono a «cosa ho da fare» mostrando tutto, che è la risposta giusta
    // per chi può scegliere senza fatica fra undici cose e quella sbagliata per
    // chi non può.
    'focus' => 'Focus',
    'focus_lead' => 'Una cosa alla volta.',
    // ⚠️ LO STATO VUOTO BUONO: qui non avere niente è il risultato migliore
    // possibile, e deve leggersi come una risposta e non come un vicolo cieco.
    'focus_none' => 'Non hai niente da fare.',
    'focus_none_hint' => 'Quando ti viene assegnato qualcosa, o lo aggiungi al tuo spazio, compare qui.',
    // ⚠️ DETTO AD ALTA VOCE invece di ricominciare in silenzio: chi è passato
    // per tutti i suoi task ha imparato qualcosa di vero sulla sua giornata.
    'focus_wrapped' => 'Questo è tutto. Si ricomincia.',
    'focus_done' => 'Fatto',
    // ⚠️ NON È «rimanda»: sposta una scadenza vera, e le parole devono dirlo o
    // il pulsante diventa un modo per schivare la stessa cosa tutto il giorno.
    'focus_not_now' => 'Ripianifica',
    'focus_not_now_hint' => 'Scegli una nuova scadenza per questa attività.',
    'focus_another' => 'Mostrami un altro',
    'focus_defer_today' => 'Oggi',
    'focus_defer_tomorrow' => 'Domani',
    'focus_defer_next_week' => 'La settimana prossima',
    'focus_steps' => 'Passi',
    'focus_description_more' => 'Leggi il resto',
    'focus_description_less' => 'Mostra meno',
    'description_box_stale' => 'Quella lista è cambiata da quando la pagina è stata disegnata. Non è stato spuntato nulla.',
    'stale_page' => 'Questa pagina non è aggiornata. Ricaricala e riprova.',
    'edit_conflict' => 'Qualcosa era già cambiato qui, quindi non è stato salvato. Tutto il resto sì.',
    'focus_on_space' => 'su :space',
    'focus_no_date' => 'Nessuna scadenza',
    'focus_asked_done' => 'Quello è finito. Ecco la prossima cosa.',
    // ── Dividi in passi ───────────────────────────────────────────────
    // ⚠️ «Dividi in passi», non «suggerimenti IA»: quello che serve a chi legge
    // è la prima azione; che venga da un modello è il come, non il cosa.
    'break_into_steps' => 'Dividi in passi',
    // ── Impostazioni › Assistenza IA (di tutta l'area di lavoro) ──────
    'ai_assist' => 'Assistenza IA',
    'ai_dateline' => 'Se quest\'area di lavoro offre di dividere un task in passi.',
    'ai_intro' => 'Queste impostazioni sono dell\'area di lavoro, non tue. Valgono per tutti quelli che ne fanno parte.',
    // ⚠️ DICE DOV'È LA CHIAVE: chi spunta la casella senza chiave salva
    // contento e non vede nessun pulsante, senza niente che spieghi perché.
    'ai_no_key' => ':app non ha una chiave API, quindi qui non funzionerà ancora niente. Imposta ANTHROPIC_API_KEY nell’ambiente e torna qui.',
    'ai_break_heading' => 'Dividi in passi',
    'ai_enabled_label' => 'Offri gli assistenti AI: dividere un task in passi, pianificare la giornata e pianificare dai documenti',
    'ai_enabled_hint' => 'Un solo interruttore, tre superfici: un pulsante sui sotto-task di ogni task che suggerisce i primi passi, "Pianifica la mia giornata" sul planner che propone fasce per le ore libere, e "Pianifica con l\'IA" accanto ad Aggiungi attività, che legge appunti e documenti e propone le attività che chiedono. Tutte e tre si limitano a suggerire: non viene creato nulla finché qualcuno non accetta.',
    'ai_notes_enabled_label' => 'Lascia che l\'IA legga le note: riassumere, riscrivere e ricavare task da una nota',
    'ai_notes_enabled_hint' => 'Spento di default, perché le note sono testi lunghi e spesso personali. Da acceso, le azioni Riassumi, Riscrivi e Crea task nel menu della nota inviano il testo di quella sola nota al fornitore di IA, solo quando qualcuno ne sceglie una. Richiede che anche gli assistenti IA qui sopra siano attivi. Nulla cambia finché qualcuno non accetta, e una riscrittura si annulla dalla cronologia della nota.',
    'ai_instructions_label' => 'Cosa deve sapere il modello sulla tua area di lavoro',
    'ai_instructions_placeholder' => 'es. Tutto quello che tocca i soldi passa prima dal tesoriere.',
    // ⚠️ DICE COSA NON METTERE QUI: il prompt spiega già a lungo cos'è un
    // passo, e ripeterlo costa soldi a ogni chiamata.
    'ai_instructions_hint' => 'Fatti locali che non può indovinare: chi approva cosa, come chiamate le cose. Sa già com\'è fatto un buon passo, quindi non serve spiegarglielo.',
    'ai_spend' => 'Quest\'area di lavoro ha speso :amount $ questo mese.',
    'ai_save' => 'Salva',
    'ai_settings_saved' => 'Salvato.',
    'ai_read_only' => 'Le imposta un amministratore.',
    'ai_plan_no_tasks' => 'Non c\'è nulla in ritardo o in scadenza questa settimana da pianificare in questa giornata.',
    'ai_plan_no_gaps' => 'Non è rimasto tempo libero in questa giornata da pianificare.',
    'ai_plan_nothing_fit' => 'L\'AI ha guardato il tempo libero e non ha trovato nulla da collocare in modo sensato. Libera uno spazio più lungo, o accorcia una stima, e riprova.',
    // ── «Pianifica tu la mia giornata»: il pulsante e la sua finestra (B2).
    // ⚠️ IL PULSANTE DICE TUTTA LA FRASE: «pianificazione automatica» nomina il
    // meccanismo, non l'offerta, e questo è un comando che si preme quando la
    // mattina è un muro.
    // ⚠️ LA GIORNATA VUOTA DEL PIANIFICATORE, e non `nothing_due`: quello
    // parla di SCADENZE, e una giornata senza scadenze può benissimo essere
    // il giorno in cui hai deciso di fare tre cose.
    'plan_day_empty' => 'In questa giornata non c\'è ancora niente. Usa il ⋯ di una riga per metterci da parte del tempo, oppure trascina la riga su un\'ora.',
    'plan_day_empty_ai' => 'Oppure lascia che "Pianifica tu la mia giornata" la riempia.',
    'ai_plan_button' => 'Pianifica tu la mia giornata',
    'ai_plan_title' => 'Un piano per questa giornata',
    'ai_plan_note' => 'Non è ancora stato messo da parte niente. Cambia un orario o una durata, togli la spunta a quello che non vuoi, poi pianificale.',
    'ai_plan_accept' => 'Pianifica queste',
    'ai_plan_keep' => 'Tieni questa fascia',
    'ai_plan_start' => 'Inizio',
    'ai_plan_length' => 'Durata',
    // ── "Pianifica con l'IA": il pulsante, la finestra e i suoi sei rifiuti ──
    'ai_extract_button' => 'Pianifica con l\'IA',
    'ai_extract_title' => 'Pianifica con l\'IA',
    'ai_extract_intro' => 'Incolla quello che hai — appunti, un brief, uno scambio di email — e trascina i documenti che lo accompagnano. Non viene creato nulla finché non lo approvi.',
    'ai_extract_material_label' => 'Appunti e istruzioni',
    'ai_extract_material_placeholder' => 'es. Verbale della riunione di martedì. Marta si occupa della lettera agli sponsor, entro il 30. Qualcuno deve prenotare la sala.',
    'ai_extract_files_label' => 'Documenti',
    'ai_extract_files_hint' => 'PDF, immagini, Word, testo o CSV — fino a :max file, :size MB ciascuno.',
    'ai_extract_files_drop' => 'Trascina qui i documenti',
    'ai_extract_files_add' => 'oppure scegli dal computer',
    'ai_extract_board_label' => 'Dove finiscono queste attività',
    'ai_extract_go' => 'Trova le attività',
    'ai_extract_note' => 'Non è stato creato ancora nulla. Modifica quello che vuoi, togli la spunta a ciò che non ti serve, poi aggiungile.',
    'ai_extract_accept' => 'Aggiungi queste attività',
    'ai_extract_back' => 'Cambia il materiale',
    'ai_extract_no_material' => 'Non c\'è ancora nulla da leggere. Incolla degli appunti, o trascina un documento.',
    'ai_extract_nothing_found' => 'L\'IA ha letto quello che le hai dato e non ha trovato lavoro da fare. Aggiungi la parte che dice cosa serve, e riprova.',
    'ai_extract_too_many_files' => 'Sono più di :max file in una volta. Tieni quelli che contano di più.',
    'ai_extract_file_too_big' => ':name supera :size MB. Mandane uno più piccolo, o incolla la parte che conta.',
    'ai_extract_files_too_big' => 'Quei documenti sono troppi da leggere in una volta. Provane pochi per volta.',
    'ai_extract_file_empty' => 'In :name non c\'è nulla da leggere. Riempilo, oppure lascialo fuori.',
    'ai_extract_file_unreadable' => ':name non si può leggere qui. Vanno bene PDF, immagini, Word, testo e CSV; il resto va incollato.',
    'steps_review' => 'Passi suggeriti',
    // ⚠️ DICE CHE NON È ANCORA STATO SALVATO NIENTE: il pannello sembra una
    // lista di sotto-task, e chi se ne andasse dandolo per scontato li
    // perderebbe senza vedere nessun errore.
    'steps_note' => 'Non è ancora stato salvato niente. Modifica quelli che vuoi, togli la spunta a quelli che non vuoi, poi aggiungili.',
    'steps_add' => 'Aggiungi questi passi',
    'steps_discard' => 'Scarta',
    'steps_more' => 'Suggerisci altri',
    // ── Il timer sulla scheda del focus ───────────────────────────────
    // ⚠️ LA DURATA STA NEL PULSANTE, non «avvia timer»: chi ha impostato dieci
    // minuti deve vedere che sta accettando dieci prima di premere.
    'focus_timer_start' => 'Inizia :minutes min',
    'focus_timer_stop' => 'Ferma',
    // ── Impostazioni › Focus ──────────────────────────────────────────
    'focus_settings_dateline' => 'Come funziona il tuo timer, e se conta.',
    'focus_settings_open' => 'Apri Focus',
    'focus_settings_intro' => 'Sono soltanto tue. Nessun altro le vede e nessun altro ne è toccato.',
    'focus_settings_run_heading' => 'Una sessione',
    'focus_minutes_label' => 'Quanto dura una sessione',
    // ⚠️ IL TESTO SPIEGA PERCHÉ IL MINIMO È BASSO: chi crede che la risposta
    // «giusta» siano 25 metterà 25 e non premerà mai avvia.
    'focus_minutes_hint' => 'Minuti, da :min a :max. Venticinque è il classico, ma una sessione breve che inizi davvero vale più di una lunga che non inizi.',
    'focus_break_label' => 'La pausa dopo',
    'focus_break_hint' => 'Minuti, fino a :max. Zero vuol dire che non viene proposta nessuna pausa.',
    'focus_log_heading' => 'Tempo lavorato',
    'focus_log_label' => 'Registra una sessione conclusa come tempo lavorato sul task',
    'focus_log_hint' => 'Quando una sessione finisce, i suoi minuti vengono registrati sul task su cui eri.',
    // ⚠️ COS'È QUELLA TABELLA, non cosa fa l'interruttore: nessuno può
    // accettare questo senza sapere che le ore finiscono dove
    // l'organizzazione prende i suoi rendiconti.
    'focus_log_warning' => 'Quel tempo è lo stesso da cui la tua area di lavoro ricava i rendiconti delle ore. Lascialo spento se vuoi il timer senza il foglio ore.',
    'focus_chosen_note' => 'Le hai scelte tu. Di default sono :minutes minuti.',
    'focus_default_note' => 'Non hai ancora scelto, quindi una sessione dura i :minutes minuti di default.',
    'focus_settings_save' => 'Salva',
    'focus_settings_reset_button' => 'Torna ai valori di default',
    'focus_settings_saved' => 'Salvato.',
    'focus_settings_reset' => 'Tornato ai valori di default.',
    'focus_settings_failed' => 'Non è stato salvato. Non è cambiato niente.',
    'focus_minutes_invalid' => 'Una sessione dura fra :min e :max minuti.',
    'focus_break_invalid' => 'Una pausa dura fra 0 e :max minuti.',
    'calendar' => 'Calendario',
    'previous_month' => 'Mese precedente',
    'next_month' => 'Mese successivo',
    'this_month' => 'Questo mese',
    'previous_year' => 'Anno precedente',
    'next_year' => 'Anno successivo',
    'this_year' => 'Quest\'anno',
    'previous_week' => 'Settimana precedente',
    'next_week' => 'Settimana successiva',
    'this_week' => 'Questa settimana',
    'calendar_year' => 'Anno',
    'calendar_month' => 'Mese',
    'calendar_week' => 'Settimana',
    'calendar_day' => 'Giorno',
    // The Agenda list (`cal=schedule`); "Day" above is the hour grid.
    'calendar_schedule' => 'Agenda',
    'calendar_schedule_empty' => 'Niente in programma questo mese.',
    'calendar_schedule_end' => 'Nient’altro',
    'calendar_schedule_quiet' => 'Niente per tre mesi',
    // The phone's continuous month: a tapped day's menu row.
    'open_in_agenda' => 'Apri il giorno',
    'calendar_days' => 'Giorni',
    'calendar_days_of' => ':count giorni',
    'calendar_days_more' => 'Un giorno in più',
    'calendar_days_fewer' => 'Un giorno in meno',
    'year_scale' => 'Quanto è in scadenza',
    'year_scale_none' => 'Niente',
    'year_scale_light' => '1–2',
    'year_scale_some' => '3–5',
    'year_scale_heavy' => '6 o più',
    'year_keys' => 'Le frecce spostano di un giorno, Pag su e Pag giù di un mese, Home e Fine al primo e all\'ultimo giorno del mese.',
    'year_nothing' => 'Non scade nulla nel :year.',
    'calendar_window' => 'Vista',
    'all_day' => 'Tutto il giorno',
    'show_earlier_hours' => 'Ore precedenti',
    'hide_earlier_hours' => 'Nascondi le ore precedenti',
    'show_later_hours' => 'Ore successive',
    'hide_later_hours' => 'Nascondi le ore successive',
    'duration' => 'Durata',
    'duration_none' => 'Non indicata',
    // ⚠️ ABBREVIAZIONI, e non sono la stessa parola in ogni lingua —
    // l'inglese abbrevia il minuto in "m", l'italiano in "min". Lette da
    // App\Services\Tasks\DurationLabel, e ripetute sotto `js` perche' una
    // fascia viene rietichettata mentre la si ridimensiona — compito di
    // agenda.js finché non è stato cancellato (round 3, `697834c1`), ora di
    // `ClockHost.tsx`.
    'duration_unit_hour' => 'h',
    'duration_unit_minute' => 'min',
    'agenda_from' => 'dal :date',
    // Mirrors of the js block below: TaskReminder::describe() is pure and hands
    // back a KEY, so the PHP side needs these at the top level too.
    'reminder_none' => 'Nessun promemoria',
    'reminder_on_time' => 'In orario',
    'reminder_5_min' => '5 minuti prima',
    'reminder_30_min' => '30 minuti prima',
    'reminder_1_hour' => '1 ora prima',
    'reminder_1_day' => '1 giorno prima',
    'reminder_2_days' => '2 giorni prima',
    'reminder_1_week' => '1 settimana prima',
    'reminder_minutes_before' => ':count minuti prima',
    'schedule_tab_date' => 'Data',
    'schedule_tab_duration' => 'Durata',
    'quick_today' => 'Oggi',
    'quick_tomorrow' => 'Domani',
    'quick_next_week' => 'Prossima settimana',
    // ⚠️ THE SAME DAY `quick_next_week` NAMES, said the way the right-click
    // deadline menu says it (js.due_in_a_week). Both are seven days on; the
    // drawer's panel calls it "next week" and quick add calls it what it is,
    // because a composer's reader has no month grid open beside the words to
    // check against.
    'quick_in_a_week' => 'Fra 7 giorni',
    'quick_tonight' => 'Stasera',
    'schedule_reminder' => 'Promemoria',
    'schedule_end' => 'Fine',
    'schedule_ok' => 'Conferma',
    'schedule_clear' => 'Cancella',
    'previous_day' => 'Giorno precedente',
    'previous_days' => 'Giorni precedenti',
    'next_days' => 'Giorni successivi',
    'these_days' => 'Questi giorni',
    'next_day' => 'Giorno successivo',
    'today' => 'Oggi',
    'open_day' => 'Apri :date',
    'nothing_due' => 'Niente in scadenza in questo giorno.',
    'calendar_details' => 'Dettagli',
    'board_details' => 'Dettagli',
    'card_details' => 'Dettagli scheda',
    'detail_due' => 'Scadenza',
    'detail_assignee' => 'Assegnatario',
    'detail_labels' => 'Etichette',
    'detail_priority' => 'Priorità',
    'detail_fields' => 'Campi',
    'detail_none' => 'solo il titolo',
    'save_for_everyone' => 'Rendi questa la scelta predefinita dell\'area di lavoro',
    'everyone_gets' => 'Chi in quest\'area di lavoro non ha scelto vede :what.',
    'no_due_date' => 'Senza scadenza',
    // Cosa serve l'elenco sotto il calendario: si legge solo quando è vuoto
    // e un trascinamento è in corso, l'unico momento in cui è a schermo.
    'undated_drop_hint' => 'Trascina qui un task per togliere la scadenza',
    'due_overdue' => 'In ritardo',
    'due_today' => 'Oggi',
    'due_soon' => 'Prossimi 7 giorni',
    'due_later' => 'Più avanti',
    'due_undated' => 'Senza data',

    'digest_subject' => 'Hai :count task in scadenza',
    'digest_greeting' => 'Ciao :name,',
    'digest_intro' => 'Questi :count task assegnati a te sono in scadenza o già scaduti.',
    'digest_overdue' => 'scaduto',
    'digest_footer' => 'Ricevi questa email perché usi :app.',

    // Impostazioni delle notifiche — personali, una schermata sotto Impostazioni.
    // Reminder settings — instance-wide, one screen under Settings.
    'reminders' => 'Promemoria',
    'reminder_settings_dateline' => 'Valgono per tutta l\'area di lavoro, non solo per te',
    'reminder_settings_all_day' => 'Task senza orario',
    'reminder_settings_all_day_hint' => 'Un task con una data ma senza orario non ha un momento a cui arrivare in anticipo: il promemoria si calcola da quest\'ora. Non da mezzanotte, altrimenti "un\'ora prima" sarebbe le undici della sera precedente.',
    'reminder_settings_all_day_label' => 'Calcola da',
    'reminder_settings_all_day_note' => 'Cambiarla non ricarica nulla. I promemoria già impostati mantengono l\'ora con cui sono stati calcolati finché il task non viene modificato; quelli nuovi o riprogrammati usano subito questa.',
    'reminder_settings_default' => 'predefinita',
    'reminder_settings_catch_up' => 'Finestra di recupero',
    'reminder_settings_catch_up_hint' => 'Quanto indietro può andare una scansione rimasta ferma — un riavvio, uno scheduler in pausa, un deploy — continuando a consegnare. Tutto ciò che è più vecchio viene scartato invece di essere inviato, così nessuno si ritrova venti promemoria di ieri in una volta.',
    'reminder_settings_catch_up_label' => 'Minuti',
    'reminder_settings_catch_up_note' => '0 significa non consegnare nulla che sia già in ritardo: ogni promemoria mancato viene scartato in silenzio. Lascia 120 se non intendi proprio questo.',
    'reminder_settings_due_soon' => 'Riepilogo giornaliero',
    'reminder_settings_due_soon_hint' => 'Quanto avanti guarda il riepilogo giornaliero quando elenca le scadenze. Non incide sui promemoria dei singoli task.',
    'reminder_settings_due_soon_label' => 'Giorni in avanti',
    'reminder_settings_saved' => 'Impostazioni promemoria salvate',
    'reminder_settings_save_failed' => 'Non è stato possibile scrivere queste impostazioni. Non è cambiato nulla: i numeri qui sotto sono ancora quelli in vigore.',
    'reminder_settings_hour_invalid' => 'L\'ora deve essere compresa fra 00:00 e 23:00.',
    'reminder_settings_catch_up_invalid' => 'La finestra di recupero deve essere fra 0 e :max minuti.',
    'reminder_settings_due_soon_invalid' => 'L\'orizzonte del riepilogo deve essere fra 1 e :max giorni.',

    // Rifiuti del merge — del server, e il lettore li vede testualmente:
    // ResolvesTaskAccess::ruleBroken() mette il messaggio dell'eccezione
    // direttamente nel 422 che il drawer mostra.
    'merge_error_itself' => 'Un task non può essere unito a se stesso.',
    'personal_note_no_files' => 'Una nota personale non può avere file: i file di un commento sono quelli del task e li vedrebbero tutti.',
    'personal_note_no_pin' => 'Una nota personale non può essere fissata.',
    'personal_note_token_kind' => 'Questo invio è già stato fatto come un altro tipo di commento. Invialo di nuovo come nuovo.',
    'merge_error_binned' => 'Un task nel cestino non può essere unito. Ripristinalo prima.',
    'merge_error_related' => 'Un task non può essere unito al proprio task padre o a un suo sotto-task.',
    'merge_error_subtasks_across_spaces' => 'Questo task ha dei sotto-task e i due sono in spazi diversi. Sposta prima uno dei due nell\'altro spazio.',
    'merge_error_hidden_space' => 'Questo task è archiviato anche in uno spazio che non puoi modificare, quindi non può essere unito. Chiedi a qualcuno che raggiunge entrambi.',
    // Rifiuti tra aree di lavoro.
    'member_other_workspace' => 'Quella persona non fa parte dell’area di lavoro di questo spazio.',
    'team_other_workspace' => 'Quel team appartiene a un’altra area di lavoro.',
    'roster_other_workspace' => 'Quella persona non fa parte dell’area di lavoro di questo team.',
    // ── L’area di lavoro in sé: la pagina Area di lavoro ────────────────────
    'workspace' => 'Area di lavoro',
    'plan_individual' => 'Individuale',
    'plan_plus' => 'Plus',
    'plan_max' => 'Max',
    'plan_individual_desc' => 'Il tuo spazio, per il tuo lavoro. Niente team: non c’è nessun altro e non si condivide nulla.',
    'plan_plus_desc' => 'Per un piccolo gruppo. Fino a tre team, e quante persone vuoi dentro.',
    'plan_max_desc' => 'Per un’azienda. Team senza limiti, e quante persone vuoi.',
    'plan_price_free' => 'Gratis',
    'plan_price' => '€:euros a persona al mese — gratis fino a :month',
    'plan_unlimited' => 'senza limite',
    'plan_teams_unlimited' => 'Team senza limite',
    'plan_seats_unlimited' => 'Persone senza limite',
    'plan_teams_none' => 'Il piano Individuale non prevede team. Passa a Plus o Max dalla pagina Area di lavoro per crearne uno.',
    'workspace_rename' => 'Rinomina',
    'teams_tier_none' => 'Sei sul piano :plan, che non prevede team.',
    'teams_tier_counted' => '{0} Sei sul piano :plan: nessun team ancora, su :max consentiti.|{1} Sei sul piano :plan: hai creato 1 team su :max.|[2,*] Sei sul piano :plan: hai creato :used team su :max.',
    'teams_tier_unlimited' => '{0} Sei sul piano :plan: nessun team ancora, e nessun limite.|{1} Sei sul piano :plan: hai creato 1 team, senza limite.|[2,*] Sei sul piano :plan: hai creato :used team, senza limite.',
    'teams_tier_change' => 'Cambia il piano',
    'teams_locked' => 'I team arrivano con Plus',
    'teams_locked_hint' => 'Un team è il modo in cui più persone raggiungono gli stessi spazi. Il piano Individuale è il tuo spazio e di nessun altro, quindi non ne ha. Plus consente tre team e Max quanti ne vuoi: sono entrambi gratis fino a :month.',
    'teams_locked_go' => 'Guarda i piani',

    'workspace_which' => 'Quale area di lavoro',
    'workspace_which_label' => 'Area di lavoro',
    'workspace_which_show' => 'Mostra',
    'workspace_you_are_a_member' => 'sei membro, non amministratore',

    'workspace_name' => 'Nome',
    'workspace_name_hint' => 'Come si chiama quest’area di lavoro ovunque venga nominata: negli spazi, nei selettori e in ogni schermata che indica a quale area di lavoro appartiene una riga.',
    'workspace_name_label' => 'Nome dell’area di lavoro',
    'workspace_default_elsewhere' => 'Non è la tua area di lavoro predefinita — scegli qual è',
    'workspace_is_personal' => 'Questa è la tua area di lavoro personale. È stata creata con il tuo account e contiene il tuo spazio.',

    // ── L'immagine dello spazio di lavoro ─────────────────────────────
    'workspace_image' => 'Immagine',
    'workspace_image_hint' => 'Il segno che questo spazio di lavoro porta nella barra laterale, dove scegli quale stai guardando. Senza, porta un edificio.',
    'workspace_image_choose' => 'Scegli un’immagine',
    'workspace_image_upload' => 'Carica un’immagine',
    'workspace_image_remove' => 'Rimuovi l’immagine',
    'workspace_image_formats' => 'Quadrata, :formats, fino a :mb MB. Viene ricodificata all’ingresso, quindi si conservano solo i pixel.',
    'workspace_image_formats_or' => 'o',
    'workspace_image_saved' => 'Immagine salvata.',
    'workspace_image_removed' => 'Immagine rimossa.',
    'workspace_image_not_an_image' => 'Quel file non è un’immagine che l’applicazione riesca a leggere.',
    'workspace_image_too_large' => 'Quell’immagine è troppo grande.',
    'workspace_image_failed' => 'Non è stato possibile salvare l’immagine.',

    'workspace_language' => 'Lingua predefinita',
    'workspace_language_hint' => 'La lingua in cui quest’area di lavoro parla a chi non ne ha scelta una propria. Chi ha impostato una lingua nel proprio profilo la conserva.',

    'workspace_plan' => 'Piano',
    'workspace_plan_hint' => 'Quanti team può avere quest’area di lavoro e quante persone possono farne parte. Un posto è una persona in almeno un team; un amministratore che non è in nessuno è gratis.',
    'workspace_plan_label' => 'Piano',
    'plan_teams_count' => '{0} nessun team|{1} 1 team|[2,*] :count team',
    'plan_seats_count' => '{0} nessun posto|{1} 1 posto|[2,*] :count posti',
    'workspace_plan_change' => 'Cambia piano',
    'workspace_personal_plan' => 'Un\'area di lavoro personale resta sul piano gratuito — crea un\'area di lavoro per passare a un piano superiore.',
    'personal_workspace_no_teams' => 'La tua area di lavoro personale è solo per te — crea un\'area di lavoro per lavorare in team.',
    'personal_invite_heading' => 'Lavori con altri?',
    'personal_invite_body' => 'Un\'area di lavoro ti dà persone, team e spazi condivisi. La tua area di lavoro personale resta tua.',
    'personal_workspace' => 'Area di lavoro personale',
    'workspace_plan_change_for' => 'Cambia il piano di :name',
    'workspace_payments_plan_row' => 'Quest’area di lavoro è su',
    'workspace_payments_price_row' => 'Prezzo',
    'workspace_payments_price' => '€:euros a persona al mese',
    'workspace_payments_seats_row' => 'Posti occupati',
    'workspace_payments_total_row' => 'Al mese',
    'workspace_payments_total' => '€:euros',
    'workspace_payments_total_free' => '€0 — €:euros al mese da :month',
    'workspace_payments_change_plan' => 'Cambia il piano',
    'workspace_plan_downgrade_note' => 'Un piano più piccolo viene rifiutato finché quest’area di lavoro supera i suoi limiti. Non viene mai eliminato nulla per farcelo stare.',
    'workspace_admin_only' => 'Solo un amministratore di quest’area di lavoro può modificare queste impostazioni.',
    'workspace_teams_used' => 'Team: :used di :max',
    'workspace_seats_used' => 'Posti: :used di :max',
    'workspace_seat_meaning' => 'Un posto è una persona in almeno un team. Chi è in quattro team resta comunque un posto solo.',
    'workspace_payments' => 'Pagamenti',
    'workspace_payments_billing_from' => 'La fatturazione parte a :month. Ogni amministratore di quest’area di lavoro sarà avvisato almeno :notice giorni prima del primo addebito.',
    'workspace_payments_none' => 'Quest’area di lavoro non ha nessun metodo di pagamento e non le viene addebitato nulla. La fatturazione non è ancora collegata, quindi cambiare piano qui è gratis e ha effetto immediato.',
    'invite_seat_note' => 'Entrare non occupa alcun posto. Un posto viene occupato quando qualcuno viene aggiunto a un team.',
    'invite_copy' => 'Copia link',
    'workspace_saved' => 'Area di lavoro salvata.',
    'workspace_plan_saved' => 'Piano cambiato.',
    'workspace_language_saved' => 'Lingua predefinita cambiata.',
    'workspace_plan_too_small' => 'Quel piano è troppo piccolo per quest’area di lavoro così com’è: :teams team contro i :max_teams consentiti, e :seats posti contro :max_seats. Archivia prima quello che non ti serve più.',

    // ── Creare un’area di lavoro, e chi ne fa parte ──────────────────────
    'workspace_unnamed' => 'Area di lavoro senza nome',
    'workspace_settings' => 'Impostazioni area di lavoro',
    'workspace_new' => 'Crea un’altra area di lavoro',
    'workspace_new_hint' => 'Un’azienda separata, con i propri spazi, i propri team e il proprio piano. Ne diventi l’amministratore. Non diventa la tua predefinita — è nell’elenco qui sopra che lo scegli — e niente di ciò che hai ora vi si sposta.',
    'workspace_new_name_label' => 'Come si chiama',
    'workspace_new_plan_label' => 'Piano',
    'workspace_new_make' => 'Crea area di lavoro',
    'workspace_created' => 'Area di lavoro creata. Ne sei l’amministratore: invita chi vuoi da Collaborazione › Persone.',

    'workspace_people' => 'Persone',
    'workspace_people_hint' => 'Tutti quelli che sono in quest’area di lavoro. Farne parte dà a un amministratore le impostazioni e la fatturazione, e niente su nessuno spazio: quello che qualcuno può fare sul lavoro si decide spazio per spazio, sul team che vi accede.',
    'workspace_people_none' => 'Non c’è nessuno in quest’area di lavoro.',
    'workspace_member_you' => 'tu',
    'workspace_member_seat' => 'Occupa un posto',
    'workspace_member_no_seat' => 'In nessun team — gratis',
    'workspace_member_role_save' => 'Cambia ruolo',
    'workspace_member_role_saved' => 'Ruolo cambiato.',
    'workspace_member_remove' => 'Rimuovi',
    'workspace_member_leave' => 'Esci',
    'workspace_member_remove_confirm' => 'Vuoi togliere :name da quest’area di lavoro? Perde tutti i team e tutti gli spazi di qui, e il posto si libera. Niente di ciò che ha scritto viene eliminato.',
    'workspace_member_removed' => 'Rimosso dall’area di lavoro, insieme ai suoi team e al suo accesso agli spazi.',
    'workspace_member_left' => 'Hai lasciato quell’area di lavoro.',
    'workspace_member_unknown' => 'Quella persona non è in quest’area di lavoro.',
    'workspace_member_last_admin' => 'È l’unico amministratore. Rendi prima qualcun altro amministratore, oppure quest’area di lavoro rimarrebbe senza nessuno che possa cambiare qualcosa.',
    'workspace_member_only_admin' => 'L’unico amministratore — rendi prima qualcun altro amministratore',
    'workspace_member_personal' => 'È la sua area di lavoro personale. È stata creata con il suo account e nessuno può esserne rimosso.',
    'workspace_personal_no_members' => 'La tua area di lavoro personale è solo per te — crea un\'area di lavoro per invitare persone.',

    'workspace_invites_pending' => 'Link che nessuno ha ancora usato',
    'workspace_invites_pending_none' => 'Non c’è nessun invito in sospeso.',
    'workspace_invite_pending_anyone' => 'Chiunque abbia il link',
    'workspace_invite_pending_until' => 'Valido fino al :date',
    'workspace_invite_revoke' => 'Revocalo',

    // ── Le tre pagine della sezione Area di lavoro ────────────────────────
    'collaboration' => 'Collaborazione',
    'workspace_general' => 'Generale',
    'workspace_danger' => 'Zona pericolosa',

    'workspace_add' => 'Invita qualcuno',
    'workspace_add_hint' => 'Scrivi il suo indirizzo email. Riceve un invito e entra quando lo accetta: nessuno viene aggiunto senza dire di sì. Lascia il campo vuoto per creare un link che può usare chiunque lo abbia.',
    'workspace_add_placeholder' => 'Indirizzo email',
    'workspace_add_link_note' => 'Lascia il campo vuoto per un link che può usare chiunque lo abbia. Ogni link vale una volta sola e per :days giorni.',
    'workspace_add_link_confirm' => 'Il campo è vuoto, quindi verrà creato un link che può usare chiunque lo abbia — per quattordici giorni, finché qualcuno non lo usa. Crearlo?',
    'workspace_add_do' => 'Invita',
    // ── L'invito, nella casella di chi lo riceve ──────────────────
    'invite_mail_subject' => ':person ti ha invitato in :workspace',
    'invite_mail_greeting' => 'Entra in :workspace',
    'invite_mail_line_invited' => ':person ti ha invitato a entrare in :workspace su :app, dove il suo team tiene il proprio lavoro.',
    'invite_mail_line_address' => 'L’invito è per :email. Accedi con quell’indirizzo, oppure creaci un account: un invito vale per un solo indirizzo e rifiuta tutti gli altri.',
    'invite_mail_action' => 'Accetta l’invito',
    'invite_mail_line_life' => 'Il link vale una volta sola e per :days giorni.',
    'invite_mail_line_ignore' => 'Se non te lo aspettavi, non succede nulla finché qualcuno non lo apre. Ignoralo e smette di funzionare da solo.',

    // ── L'indirizzo dell'account, cambiato ────────────────────────────────
    'security_mail_address_subject' => 'Qualcuno ha chiesto di spostare il tuo account :app su un altro indirizzo',
    'security_mail_address_greeting' => 'È stato chiesto di cambiare il tuo indirizzo',
    'security_mail_address_line_changed' => 'Il :when qualcuno ha chiesto di spostare il tuo account :app da :old a :new. Non è ancora cambiato nulla: lo spostamento avviene solo se viene aperto il link che abbiamo inviato a :new.',
    'security_mail_address_line_why' => 'Stai leggendo questo messaggio su :old perché è l’indirizzo che verrebbe lasciato. Finché il nuovo non è confermato, :old resta l’indirizzo con cui accedi e quello a cui arriva il recupero della password.',
    'security_mail_address_action' => 'Apri le impostazioni del tuo account',
    'security_mail_address_line_expected' => 'Se lo hai chiesto tu, qui non devi fare nulla: conferma dal messaggio inviato a :new.',
    'security_mail_address_line_unexpected' => 'Se non sei stato tu, qualcun altro conosce la tua password. Cambiala subito: lo spostamento non può completarsi finché il link resta chiuso, e cambiare la password è ciò che impedisce di richiederlo.',
    'security_mail_address_line_contact' => 'Scrivi a :contact da questo indirizzo appena puoi.',
    'security_mail_datetime_format' => 'j M Y \a\l\l\e H:i',

    // ── La password dell’account, cambiata o aggiunta ──────────────────────
    'security_mail_password_subject' => 'La password del tuo account :app è stata cambiata',
    'security_mail_password_subject_set' => 'È stata aggiunta una password al tuo account :app',
    'security_mail_password_greeting' => 'La tua password è stata cambiata',
    'security_mail_password_greeting_set' => 'È stata aggiunta una password',
    'security_mail_password_line_changed' => 'La password del tuo account :app è stata cambiata il :when.',
    'security_mail_password_line_set' => 'Il :when è stata aggiunta una password al tuo account :app. Finora accedevi solo con Google o Apple; da ora funziona anche la password.',
    'security_mail_password_line_devices' => 'Tutti gli altri telefoni, tablet e browser collegati a questo account sono stati disconnessi, e ogni browser fidato chiederà di nuovo il secondo fattore. Il dispositivo da cui è stato fatto resta collegato.',
    'security_mail_password_action' => 'Controlla la sicurezza dell’account',
    'security_mail_password_line_expected' => 'Se il cambio l’hai fatto tu, non devi fare nulla.',
    'security_mail_password_line_unexpected' => 'Se non sei stato tu, qualcun altro conosceva la tua password e ne ha scelta una nuova. Chiedi il recupero della password dalla pagina di accesso — arriverà qui — e poi controlla le app associate e i dispositivi fidati in Sicurezza.',
    'security_mail_password_line_contact' => 'Scrivi a :contact da questo indirizzo se qualcosa non torna.',

    'workspace_person_invited' => 'L’invito per :person è pronto. Copia il link ora — viene mostrato una sola volta.',
    'workspace_person_invited_sent' => 'A :person è stato inviato un invito. Il link è anche qui sotto: copialo se preferisci mandarlo tu, perché viene mostrato una sola volta.',
    'workspace_person_unknown' => 'Scrivi un indirizzo email per invitare qualcuno, oppure lascia il campo vuoto per creare un link.',

    // Entrare in un’area di lavoro non dà accesso a nessuno spazio: queste
    // caselle mettono la persona nei team e negli spazi nello stesso momento.
    'workspace_preassign_hint' => 'Facoltativo: mettilo negli stessi team e spazi. Di solito è il team a portare l’accesso agli spazi; gli spazi elencati sono quelli di cui sei proprietario. Un team occupa un posto — entrare nell’area di lavoro no.',
    'workspace_preassign_teams' => 'Team',
    'workspace_preassign_spaces' => 'Spazi di cui sei proprietario',
    'workspace_preassign_role_label' => 'Su :space potrà',
    'workspace_invite_pending_grants' => 'Entra in :what',

    'workspace_member_suspend' => 'Sospendi',
    'workspace_member_unsuspend' => 'Riammetti',
    'workspace_member_suspended_chip' => 'Sospeso',
    'workspace_member_suspended' => 'Sospeso. Non vede nulla di quest’area di lavoro finché non lo riammetti; i suoi team e i suoi accessi restano esattamente come sono.',
    'workspace_member_unsuspended' => 'È di nuovo dentro, esattamente dove era.',
    'workspace_member_suspend_self' => 'Non puoi sospendere te stesso — non potresti raggiungere la pagina che annulla la sospensione.',

    'workspace_delete' => 'Elimina quest’area di lavoro',
    'workspace_delete_for' => 'Elimina :name',
    'workspace_delete_hint' => 'Se ne va tutto: ogni spazio, ogni task, ogni commento e ogni file. Qui non c’è nulla che possa restituirtelo. Hai :days giorni per cambiare idea — fino ad allora funziona normalmente, e qualsiasi amministratore può fermarla.',
    'workspace_delete_takes_teams' => 'Team che se ne vanno: :count',
    'workspace_delete_takes_people' => 'Persone che la perdono: :count',
    'workspace_delete_takes_work' => 'Ogni spazio, task, commento, nota e file dell’area di lavoro.',
    'workspace_delete_confirm_label' => 'Scrivi il nome dell’area di lavoro per confermare',
    'workspace_delete_do' => 'Elimina quest’area di lavoro',
    'workspace_delete_name_mismatch' => 'Non è il nome di quest’area di lavoro, quindi non è stato fatto nulla.',
    'workspace_delete_personal' => 'Questa è un’area di lavoro personale e non può essere eliminata. È nata con l’account e contiene il suo spazio; non se ne può creare un altro.',
    'workspace_delete_scheduled' => 'Quest’area di lavoro sarà eliminata il :date. Fino ad allora funziona normalmente, e qualsiasi amministratore può fermarla.',
    'workspace_delete_pending' => 'Quest’area di lavoro sarà eliminata il :date, con tutto quello che contiene.',
    'workspace_delete_pending_hint' => 'Non è stato eliminato ancora nulla e non c’è niente di nascosto: l’area di lavoro funziona esattamente come prima. Fermarla rimette tutto com’era, senza lasciare traccia.',
    'workspace_delete_cancel' => 'Non eliminarla',
    'workspace_delete_cancelled' => 'Annullato. Non è stato eliminato nulla.',
    'workspace_delete_banner' => 'Quest’area di lavoro sarà eliminata il :date, con ogni spazio e task che contiene.',
    'workspace_delete_banner_link' => 'Fermala',

    'plan_teams_exhausted' => 'Il piano di questa area di lavoro consente :max team e sono tutti in uso. Cambia piano nella pagina Area di lavoro, oppure archivia un team.',
    'plan_seats_exhausted' => 'Il piano di questa area di lavoro consente :max posti e sono tutti occupati. Cambia piano nella pagina Area di lavoro, oppure togli qualcuno da tutti i team in cui si trova.',
    'space_needs_a_name' => 'Uno spazio deve avere un nome.',

    // Viste salvate — disposizioni con un nome di una bacheca. Vedi TaskSavedViewService.
    'saved_view_needs_a_name' => 'Una vista salvata deve avere un nome.',
    'saved_view_needs_a_screen' => 'Non è una schermata su cui si possa salvare una vista.',
    'saved_view_too_many' => 'Puoi tenere :count viste salvate su uno spazio. Eliminane una per aggiungerne un\'altra.',
    'saved_view_missing' => 'Quella vista salvata non c\'è più.',
    'saved_views' => 'Viste',
    'saved_view_save_this' => 'Salva questa vista',
    'saved_view_name_hint' => 'Dalle un nome',
    'saved_view_how' => 'Prima filtra, ordina o raggruppa i task — poi conserva qui la disposizione con un nome.',
    'saved_view_stock_how' => 'Questa è una vista predefinita. Cambia un filtro o l\'ordine per farla tua, poi salvala con un nome.',
    'saved_view_update' => 'Aggiornala a quello che vedi',
    'saved_view_delete' => 'Elimina questa vista',
    'saved_view_set_default' => 'Apri qui questo spazio',
    'saved_view_unset_default' => 'Non aprire più qui questo spazio',
    'saved_view_name_taken' => 'Hai già una vista chiamata ":name" qui. Scegli un altro nome, oppure aggiorna quella.',
    'saved_view_needs_a_scope' => 'Una vista salvata su \'I miei task\' deve dire quali task riguarda.',
    'drop_neighbour_not_here' => 'Quella scheda non è più in questo elenco. Ricarica la pagina e riprova a trascinarla.',
    'home_error_hidden_subtask' => 'Una delle sottoattività di questa attività è in uno spazio che non puoi modificare, quindi la sua sede non può spostarsi lì. Chiedi a qualcuno che può accedere a entrambi.',
    'drop_neighbours_out_of_order' => 'Quelle due schede non sono più in quest\'ordine. Ricarica la pagina e riprova a trascinarla.',
    'drop_says_two_things' => 'Quel trascinamento ha indicato la posizione due volte. Ricarica la pagina e riprova.',
    'drop_names_no_place' => 'Quel trascinamento non ha indicato la posizione. Ricarica la pagina e riprova.',
    'saved_view_rename' => 'Rinomina questa vista',
    'saved_view_open_mine_here' => 'Apri I miei task su questa vista',
    'saved_view_stop_mine_here' => 'Non aprire più I miei task su questa vista',
    'views_menu' => 'Viste',
    'saved_view_overwrite_title' => 'Sovrascrivere ":name"?',
    'saved_view_overwrite_body' => 'Aprirà quello che è ora sullo schermo invece della disposizione con cui era stata salvata.',
    'saved_view_overwrite_confirm' => 'Sovrascrivi',
    'saved_view_delete_title' => 'Eliminare ":name"?',
    'saved_view_delete_body' => 'Il nome e la sua disposizione vengono dimenticati. Nessun task viene toccato.',
    'merge_error_dependency_gone' => 'Un task da cui questo dipende non esiste più.',

    // Statistiche — cosa ha completato chi legge, e cosa gli è valso.
    // ⚠️ PERSONALI, E OGNI STRINGA QUI DICE "TU". Questa pagina conta i
    // completamenti FATTI da chi legge, che non è ciò che conta il contatore
    // "completati questa settimana" della home (quello è assigned_to = io), e
    // quindi il testo deve dire senza ambiguità di chi è il lavoro.
    'stats' => 'Statistiche',
    'get_apps' => 'Scarica le app',
    'stats_dateline' => 'Cosa hai completato, e con quanta costanza',
    'stats_counts_note' => 'Ogni numero qui conta un task che hai chiuso tu, in qualsiasi spazio a cui puoi accedere. Chiudere due volte lo stesso task — riaperto e poi completato di nuovo — conta due volte, perché entrambe le volte era lavoro.',

    // Abitudini — serie personali e un eventuale gruzzolo di gioco.
    'habits' => 'Abitudini',
    'habits_dateline' => 'Cosa continui a fare, giorno dopo giorno',
    'habits_empty' => 'Nessuna abitudine ancora',
    'habits_empty_hint' => 'Aggiungine una che vuoi tenere — uno stretching, una passeggiata, una pagina di lettura. Segna i giorni in cui la fai.',
    'habits_new' => 'Nuova abitudine',
    'habits_edit' => 'Modifica abitudine',
    'habits_archive' => 'Archivia',
    'habits_title' => 'Nome',
    'habits_schedule' => 'Giorni',
    'habits_reward' => 'Gruzzolo premio',
    'habits_reward_hint' => 'Guadagni soldi di gioco quando tieni l\'abitudine; un giorno saltato costa il doppio.',
    'habits_reward_unit' => 'Per giorno tenuto',
    'habits_reward_aim' => 'Per cosa stai risparmiando',
    'habits_reward_target' => 'Obiettivo',
    'habits_streak' => 'Serie',
    'habits_check_in' => 'Segna',
    'habits_uncheck' => 'Annulla segnatura',
    'habits_amount_save' => 'Salva quantità',
    'habits_save' => 'Salva',
    'habits_cancel' => 'Annulla',
    'habits_save_failed' => 'Non è stato possibile salvare quell\'abitudine.',
    'habits_reminder_headline' => 'È il momento di un\'abitudine',
    'habits_weekday_1' => 'Lun',
    'habits_weekday_2' => 'Mar',
    'habits_weekday_3' => 'Mer',
    'habits_weekday_4' => 'Gio',
    'habits_weekday_5' => 'Ven',
    'habits_weekday_6' => 'Sab',
    'habits_weekday_7' => 'Dom',
    'habits_frequency' => 'Quanto spesso',
    'habits_frequency_daily' => 'Ogni giorno',
    'habits_frequency_weekly' => 'Settimanale',
    'habits_frequency_interval' => 'Ogni N giorni',
    'habits_times_per_week' => 'Volte a settimana',
    'habits_every_days' => 'Ogni quanti giorni',
    'habits_goal' => 'Obiettivo',
    'habits_goal_binary' => 'Fatto o no',
    'habits_goal_count' => 'Conteggio',
    'habits_goal_target' => 'Meta',
    'habits_goal_unit' => 'Unità',
    'habits_check_mode' => 'Come segnare',
    'habits_check_auto' => '+1 automatico',
    'habits_check_manual' => 'Inserisci quantità',
    'habits_check_complete_all' => 'Riempi la meta',
    'habits_duration' => 'Per quanto',
    'habits_duration_forever' => 'Per sempre',
    'habits_duration_custom' => 'Fino a…',
    'habits_ends_on' => 'Finisce il',
    'habits_reminders' => 'Promemoria',
    'habits_reminders_add' => 'Aggiungi',
    'habits_reminders_hint' => 'Ora (HH:MM)',
    'habits_note' => 'Nota di oggi',
    'habits_note_save' => 'Salva nota',
    'habits_amount_prompt' => 'Quanto oggi?',
    'habits_settings_dateline' => 'Se Abitudini compare nella barra, e la valuta del gruzzolo.',
    'habits_settings_open' => 'Apri Abitudini',
    'habits_settings_tracker_heading' => 'Monitoraggio',
    'habits_enabled' => 'Mostra Abitudini',
    'habits_enabled_hint' => 'Se è spento, la voce Abitudini sparisce dalla barra e /habits ti manda a I miei task. Le abitudini e il gruzzolo restano.',
    'habits_settings_currency_heading' => 'Valuta del premio',
    'habits_currency' => 'Valuta di gioco',
    'habits_currency_hint' => 'Solo per le etichette del gruzzolo — non è un portafoglio vero.',
    'habits_settings_currency_invalid' => 'Scegli una delle valute elencate.',
    'habits_settings_save' => 'Salva',
    'habits_settings_saved' => 'Salvato.',
    'habits_settings_failed' => 'Non è stato salvato. Non è cambiato nulla.',
    'habits_settings_quiet_hours_heading' => 'Ore di silenzio',
    'habits_settings_quiet_hours_label' => 'Trattieni i promemoria abitudini nelle ore di silenzio',
    'habits_settings_quiet_hours_hint' => 'Usa la stessa finestra di silenzio delle notifiche attività. Se disattivato, i promemoria arrivano all\'ora scelta.',
    'habits_skip' => 'Salta oggi',
    'habits_skip_already_kept' => 'Hai già segnato oggi.',
    'habits_pause' => 'Metti in pausa',
    'habits_pause_until' => 'In pausa fino al',
    'habits_resume' => 'Riprendi',
    'habits_paused_until' => 'In pausa fino al :date',
    'habits_restore' => 'Ripristina',
    'habits_archived' => 'Abitudini archiviate',
    'habits_reorder_up' => 'Sposta su',
    'habits_reorder_down' => 'Sposta giù',
    'habits_colour' => 'Colore',
    'habits_ledger' => 'Registro ricompense',
    'habits_ledger_empty' => 'Nessuna voce di ricompensa.',
    'habits_ledger_reason_kept' => 'Mantenuta',
    'habits_ledger_reason_miss' => 'Mancata',
    'habits_ledger_reason_streak_7' => 'Serie di 7 giorni',
    'habits_ledger_reason_streak_30' => 'Serie di 30 giorni',
    'habits_ledger_reason_streak_100' => 'Serie di 100 giorni',
    'habits_ledger_reason_perfect_week' => 'Settimana perfetta',
    'habits_ledger_reason_comeback' => 'Recupero',
    'habits_ledger_reason_note' => 'Bonus nota',
    'habits_quote_persist' => 'Continua — la costanza conta.',
    'habits_quote_small_steps' => 'Anche i passi piccoli contano.',
    'habits_quote_show_up' => 'Presentarsi è il lavoro.',
    'habits_quote_one_day' => 'Un giorno alla volta.',
    'habits_quote_quiet_progress' => 'I progressi possono essere silenziosi.',
    'habits_quote_keep_going' => 'Continua.',
    'habits_quote_start_small' => 'Inizia in piccolo.',
    'habits_quote_done_is_better' => 'Fatto batte perfetto.',
    'habits_quote_habit_compound' => 'Le abitudini si sommano.',
    'habits_quote_be_kind' => 'Sii gentile con te stesso.',
    'habits_quote_consistency' => 'Costanza, non intensità.',
    'habits_quote_momentum' => 'Lo slancio parte da uno.',
    'habits_quote_present' => 'Resta nel presente.',
    'habits_quote_finish_line' => 'Il traguardo si sposta con te.',
    'habits_quote_drip' => 'Gocce costanti riempiono il secchio.',
    'habits_quote_practice' => 'Pratica, non prestazione.',
    'habits_quote_return_tomorrow' => 'Puoi tornare domani.',
    'habits_quote_soft_win' => 'Una vittoria piccola conta lo stesso.',
    'habits_quote_no_zero' => 'Non lasciare oggi a zero.',
    'habits_quote_breathe' => 'Fermati e respira.',
    'habits_quotes' => 'Citazioni',
    'habits_quotes_hint' => 'Frasi pronte e tue. Ogni giorno ne compare una sull\'abitudine.',
    'habits_quotes_add_stock' => 'Aggiungi una frase pronta',
    'habits_quotes_add_custom' => 'Aggiungi la tua',
    'habits_quotes_custom_placeholder' => 'La tua frase',
    'habits_quotes_another' => 'Un\'altra',
    'habits_diary' => 'Diario',
    'habits_diary_empty' => 'Nessuna nota ancora. Dopo il check-in puoi scriverne una.',
    'habits_diary_open' => 'Diario',
    'habits_diary_back' => 'Indietro',
    'habits_month' => 'Giorni recenti',
    'habits_today_summary' => ':done su :total fatte oggi',
    'habits_diary_kept' => 'Mantenuta',
    'habits_diary_skipped' => 'Saltata',
    'habits_quote_on' => 'Attiva',
    'habits_quote_off' => 'Disattivata',
    'habits_note_modal_title' => 'Com\'è andata?',
    'habits_note_modal_save' => 'Salva nota',
    'habits_note_modal_later' => 'Più tardi',
    'habits_note_add' => 'Aggiungi una nota…',
    'habits_note_edit' => 'Modifica la nota di oggi',
    'habits_note_needs_checkin' => 'Prima registra o salta oggi: la nota appartiene alla voce del giorno.',
    'habits_diary_edit' => 'Modifica questa nota',
    'habits_note_day_heading' => 'Nota per :day',
    'habits_note_day_refused' => 'Quel giorno non ha una registrazione, quindi la nota non è stata salvata.',
    'habits_note_delete' => 'Elimina nota',
    'habits_note_deleted' => 'Nota eliminata',
    'habits_note_undo' => 'Annulla',
    'habits_row_menu' => 'Azioni abitudine',
    'habits_pause_until_action' => 'Metti in pausa fino a…',

    'stats_today' => 'Oggi',
    'stats_week' => 'Questa settimana',
    'stats_month' => 'Questo mese',
    'stats_total' => 'Da sempre',
    'stats_of_goal' => 'su :goal',
    'stats_goal_met' => 'Obiettivo raggiunto',
    'stats_goal_to_go' => 'ne mancano :count',

    'stats_streaks' => 'Serie',
    'stats_streak_days' => 'Serie di giorni',
    'stats_streak_weeks' => 'Serie di settimane',
    // La serie del rito serale - fase S3. ⚠️ "CHIUSE", non "pianificate":
    // conta le sere concluse di proposito, che è un'altra cosa dai giorni per
    // cui c'era un piano.
    'stats_streak_closes' => 'Giornate chiuse di fila',
    // La serie del bilancio settimanale - fase W3. ⚠️ LA STESSA FRASE CON UNA
    // PAROLA CAMBIATA: i due riquadri stanno uno accanto all'altro e sono lo
    // stesso gesto a due scale, quindi il sostantivo da solo deve bastare a
    // distinguerli.
    'stats_streak_week_closes' => 'Settimane chiuse di fila',
    'stats_streak_best' => 'Record :count',
    'stats_streak_note' => 'Oggi non interrompe una serie finché non è finito: un giorno ancora in corso viene saltato, non contato come mancato.',
    'stats_streak_none' => 'Nessuna serie. Raggiungi l\'obiettivo giornaliero per iniziarne una.',

    'stats_rhythm' => 'Ritmo',
    'stats_last_days' => 'Ultimi :count giorni',
    'stats_last_weeks' => 'Ultime :count settimane',
    'stats_active_days' => 'Giorni in cui hai completato qualcosa',
    'stats_best_day' => 'Giorno più intenso',
    'stats_since' => 'Dal :date',

    'stats_where' => 'Dove hai lavorato',
    'stats_where_elsewhere' => 'Spazi che non puoi più aprire',
    'stats_where_note' => 'Vengono nominati solo gli spazi che puoi ancora aprire. Il lavoro fatto su uno spazio da cui sei stato tolto viene contato, non nominato.',
    'stats_where_none' => 'Ancora niente di completato.',

    'stats_punctuality' => 'Puntualità',
    'stats_on_time' => 'Entro la scadenza',
    'stats_late' => 'Dopo la scadenza',
    'stats_undated' => 'Senza scadenza',
    'stats_punctuality_note' => 'Un task senza scadenza non è né l\'uno né l\'altro, e viene contato a parte. Questo riquadro legge i task come sono adesso, quindi un task chiuso due volte conta una volta sola.',

    // Il piano confrontato con se stesso: ore, non task. La parola è "fascia"
    // (mai "blocco", vedi la regola nel proposal); le chiavi restano
    // `stats_plan_*` in tutte le lingue.
    'stats_plan' => 'Ore che ti sei riservato',
    'stats_plan_planned' => 'Pianificate',
    'stats_plan_done' => 'Segnate come fatte',
    'stats_plan_logged' => 'Registrate da una fascia',
    'stats_plan_none' => 'Nessuna fascia nelle ultime due settimane.',
    'stats_plan_none_hint' => 'Una fascia è un\'ora che ti riservi per qualcosa, separata da quando quel qualcosa scade. Pianificane una e comparirà qui.',
    'stats_plan_unavailable' => 'Non ancora disponibile qui.',
    'stats_plan_note' => 'Minuti, non task. "Pianificate" sono tutte le fasce del giorno; "Segnate come fatte" quelle che hai spuntato. "Registrate da una fascia" conta solo le registrazioni di tempo partite da una fascia, quindi non è tutto il tempo che hai registrato.',

    // ── Calibrazione: le tue stime rispetto alle tue ore. Mai un verdetto:
    //    niente "in ritardo", niente conteggio degli sforamenti, nessun
    //    ordinamento per quanto male è andata una riga. Una costante per cui
    //    moltiplicare.
    'stats_calibration' => 'Come vanno le tue stime',
    'stats_calibration_waiting' => 'Ancora niente da mostrare. Un rapporto ricavato da una manciata di task è rumore, non consapevolezza, quindi si aspetta di arrivare a :floor: sei a :have.',
    'stats_calibration_what_counts' => 'Cosa conta: un task concluso a cui avevi dato una durata e su cui hai registrato ore solo tu.',
    'stats_calibration_headline' => 'Stimi :estimate e in realtà ci vogliono circa :actual.',
    'stats_calibration_ratio' => 'Circa :ratio× la tua stima. Moltiplica per quello e ci vai vicino.',
    'stats_calibration_about_right' => 'Le tue stime sono abbastanza giuste.',
    'stats_calibration_sample' => '{1} Su 1 task concluso.|[2,*] Su :count task conclusi.',
    'stats_calibration_timed' => '{0} Nessuno è stato cronometrato: le ore sono state scritte a memoria.|{1} 1 di questi è stato cronometrato.|[2,*] :count di questi sono stati cronometrati.',
    'stats_calibration_by_space' => 'Per spazio',
    'stats_calibration_by_label' => 'Per etichetta',
    'stats_calibration_label_note' => 'Un task conta per ogni etichetta che porta, quindi questi numeri non sommano al totale qui sopra.',
    'stats_calibration_from' => '{1} da 1 task|[2,*] da :count task',
    'stats_punctuality_none' => 'Ancora nessun task con scadenza completato.',

    'stats_badges' => 'Distintivi',
    'stats_badges_tally' => ':earned su :total',
    'stats_badges_next' => 'Prossimo',
    'stats_badges_none' => 'Ancora nessuno — il primo è :first.',
    'stats_badges_all' => 'Tutti i distintivi ottenuti. Non è rimasto niente da raggiungere.',
    'stats_edit_goals' => 'Cambia i tuoi obiettivi',

    'stats_empty' => 'Ancora niente da contare',
    'stats_empty_hint' => 'Completa un task e questa pagina inizia a tenere il conto. I tuoi obiettivi sono in Impostazioni: sono il metro con cui si misura una serie.',

    // Le sei famiglie di distintivi. `:count` è la soglia, mai il numero di
    // chi legge — "100 task" è il nome del distintivo e non cambia.
    'badge_total' => ':count task completati',
    'badge_streak' => 'Serie di :count giorni',
    'badge_weeks' => 'Serie di :count settimane',
    'badge_goal_days' => ':count giorni a obiettivo',
    // La famiglia del rito serale - fase S3. Prende il nome dall'ATTO, non
    // dalla serie: ":count giornate chiuse" è una cosa fatta :count volte.
    'badge_closes' => ':count giornate chiuse',
    // La famiglia del bilancio settimanale - fase W3, stessa regola di nome:
    // ":count settimane chiuse" sono :count venerdì passati a guardare indietro.
    'badge_week_closes' => ':count settimane chiuse',
    'badge_locked' => 'ne mancano :count',

    // ────────────────────────── com'è fatto un task appena creato
    //
    // ⚠️ IL VALORE PREDEFINITO SI SCRIVE NELLA FRASE, non viene applicato di
    // nascosto: la casella si apre con "oggi !2" già dentro, visibile e
    // cancellabile con un tasto.
    'new_tasks' => 'Nuovi task',
    'new_tasks_dateline' => 'Come si apre la tua aggiunta rapida — solo tua',
    'new_task_due_heading' => 'Scadenza',
    'new_task_due_none' => 'Nessuna data',
    'new_task_due_hint' => 'La parola finisce nella casella, quindi un task che scade un altro giorno è una parola da cambiare.',
    'new_task_priority_hint' => 'Si scrive !1 – !4, che puoi digitare anche a mano; p1 – p4 vogliono dire la stessa cosa.',
    'new_task_due_invalid' => 'Scegli oggi, domani o nessuna data.',
    'new_task_priority_invalid' => 'Scegli una delle quattro priorità, oppure nessuna.',
    'new_task_duration_heading' => 'Durata',
    'new_task_duration_none' => 'Nessuna durata',
    'new_task_duration_minutes' => ':count minuti',
    'new_task_duration_hint' => 'Vale solo quando un nuovo task riceve un orario: la frase diventa 10:30-11:00 invece di 10:30. Da sola non mette mai un orario a un task.',

    // La fascia lavorativa: non è un valore predefinito di composizione, ma sta
    // qui lo stesso — vedi la nota nel partial. Una preferenza, due schermate.
    'new_task_hours_heading' => 'Orario di lavoro',
    'new_task_hours_start' => 'La mia giornata inizia alle',
    'new_task_hours_end' => 'La mia giornata finisce alle',
    'new_task_hours_none' => 'Usa il valore predefinito',
    'new_task_hours_midnight' => 'Mezzanotte',
    'new_task_hours_hint' => 'Dove la vista giornaliera ripiega le ore, e l\'intervallo su cui il pianificatore misura il tempo libero. Lasciato com\'è, va dalle :start alle :end. Imposta entrambi, o nessuno dei due: il lavoro fuori dal tuo orario non viene mai nascosto, la piega si apre da sola.',
    'new_task_hours_invalid' => 'Scegli un\'ora intera della giornata.',
    'new_task_hours_pair' => 'Imposta entrambi gli estremi della giornata, o nessuno dei due.',
    'new_task_hours_order' => 'La giornata deve finire dopo che è iniziata.',
    'new_task_duration_invalid' => 'Scegli 15, 30, 45 o 60 minuti, oppure nessuna durata.',
    'new_tasks_saved' => 'Salvato. D\'ora in poi l\'aggiunta rapida si aprirà così.',
    'new_tasks_save_failed' => 'Non è stato possibile salvare. Non è stato cambiato niente.',
    'new_tasks_reset' => 'L\'aggiunta rapida torna ad aprirsi vuota.',
    'new_tasks_reset_button' => 'Dimentica queste',

    // Obiettivi — i due numeri con cui si misurano serie e distintivi.
    'goals' => 'Obiettivi',
    'goal_dateline' => 'Cosa punti a completare — solo tuo',
    'goal_intro' => 'Questi due numeri sono il metro delle tue serie e dei tuoi distintivi. Nessun altro li vede, e cambiarli non cambia niente per nessun altro.',
    'goal_daily_label' => 'Task al giorno',
    'goal_weekly_label' => 'Task a settimana',
    'goal_daily_hint' => 'Raggiungilo e il giorno entra nella tua serie. Tra 1 e :max.',
    'goal_weekly_hint' => 'Un obiettivo solo giornaliero penalizza una settimana lavorata in due giorni lunghi. Tra 1 e :max.',
    'goal_default_note' => 'Non li hai mai impostati, quindi valgono i valori predefiniti: :daily al giorno, :weekly a settimana.',
    'goal_chosen_note' => 'Questi sono i tuoi. Il valore predefinito è :daily al giorno, :weekly a settimana.',
    'goal_today_so_far' => 'Completati oggi',
    'goal_week_so_far' => 'Completati questa settimana',
    'goal_save' => 'Salva obiettivi',
    'goal_reset_button' => 'Usa il valore predefinito',
    'goal_saved' => 'Obiettivi salvati',
    'goal_reset' => 'Di nuovo sul valore predefinito',
    'goal_save_failed' => 'Non è stato possibile salvare i tuoi obiettivi',
    'goal_daily_invalid' => 'L\'obiettivo giornaliero deve essere un numero intero tra 1 e :max.',
    'goal_weekly_invalid' => 'L\'obiettivo settimanale deve essere un numero intero tra 1 e :max.',
    'goal_see_stats' => 'Vedi le tue statistiche',

    // ── Come questa persona vuole essere misurata, non rispetto a cosa.
    'goal_measure_heading' => 'Come vieni misurato',
    'goal_off_label' => 'Non misurarmi rispetto a un obiettivo',
    'goal_off_hint' => 'Toglie obiettivo, serie e distintivi da ogni schermata in cui compaiono. Quello che hai finito resta: i conteggi, entrambi i grafici e la ripartizione per spazio sono ancora lì.',
    'goal_off_note' => 'I tuoi numeri restano salvati mentre questa opzione è attiva, quindi disattivandola torna il tuo obiettivo e non quello predefinito.',
    'goal_off_invalid' => 'Gli obiettivi sono attivi oppure no.',
    'goal_grace_label' => 'Giorni a settimana che possono restare vuoti',
    'goal_grace_hint' => 'Una serie giornaliera sopravvive a questo numero di giorni non raggiunti in sette. Un giorno vuoto tiene viva la serie e non conta mai come giorno in cui hai raggiunto l\'obiettivo.',
    'goal_grace_none' => 'Nessuno: ogni giorno deve contare',
    'goal_grace_choice' => '{1} 1 giorno a settimana|[2,*] :count giorni a settimana',
    'goal_grace_invalid' => 'I giorni vuoti devono essere un numero intero fra 0 e :max.',
    'stats_goals_off' => 'Hai disattivato gli obiettivi, quindi in questa pagina non ci sono obiettivo, serie o distintivi. Tutto quello che segue è il resoconto di ciò che hai finito.',
    'stats_goals_off_link' => 'Riattiva gli obiettivi',
    'home_badges_off' => 'Obiettivi disattivati. Questo è quello che hai finito.',

    // La card dei distintivi sulla home del modulo.
    // ⚠️ `home_badges` È PORTANTE. La barra in fondo alla home disegna un chip
    // di ripristino per ogni card messa via come `__('app.home_' . $card)`,
    // quindi una card senza chiave `home_<nome>` qui si ripristina con la
    // stringa letterale "app.home_badges".
    'home_badges' => 'La tua serie',
    'home_badges_none' => 'Completa un task e la tua serie inizia da qui.',
    'home_badges_today' => ':done su :goal attività completate oggi',
    'home_badges_week' => ':done su :goal attività completate questa settimana',
    'home_streak_days' => '{0} Ancora nessuna serie|{1} Serie di 1 giorno|[2,*] Serie di :count giorni',
    'home_badges_more' => 'Tutte le statistiche',

    // Utilizzo — l'uso del modulo su questa istanza, una scheda in Impostazioni.
    // ⚠️ SOLO SUPERADMIN, ed è l'unica schermata qui che conta anche gli spazi
    // che chi la legge non può aprire. Ogni stringa qui sotto nomina un numero
    // o una persona: nessuna può contenere il nome di uno spazio o il titolo di
    // un task, e nessuna deve iniziare a farlo.
    'usage' => 'Utilizzo',
    'usage_dateline' => 'Tutti gli spazi di un\'area di lavoro, contati — solo superadmin',

    'ai_usage' => 'Spesa IA',
    'ai_usage_dateline' => 'Quanto costa l’assistente IA, area di lavoro per area di lavoro — solo superadmin',
    'ai_usage_note' => 'I numeri qui sopra sono quelli dell’intero prodotto; la tabella sotto è il risultato del filtro, con o senza spesa. Gli importi sono quelli che Anthropic fattura per le chiamate fatte; non viene registrato nessun prompt, task o persona.',
    'ai_usage_product_heading' => 'Tutto il prodotto',
    'ai_usage_heading' => 'Per area di lavoro',
    'ai_usage_month' => 'Questo mese',
    'ai_usage_all_time' => 'Da sempre',
    'ai_usage_calls' => 'Chiamate questo mese',
    'ai_usage_workspaces_active' => 'Aree di lavoro che lo usano questo mese',
    'ai_usage_col_workspace' => 'Area di lavoro',
    'ai_usage_col_plan' => 'Piano',
    'ai_usage_col_calls' => 'Chiamate',
    'ai_usage_col_tokens_in' => 'Token in ingresso',
    'ai_usage_col_tokens_out' => 'Token in uscita',
    'ai_usage_col_month' => 'Questo mese',
    'ai_usage_col_all_time' => 'Da sempre',
    'ai_usage_col_last_used' => 'Ultimo uso',
    'ai_usage_never' => 'Mai',
    'ai_usage_empty' => 'Ancora nessun\'area di lavoro.',
    'usage_privacy_note' => 'Numeri, più i nomi dei dieci file più pesanti. Tutto il resto degli spazi privati che non puoi aprire resta chiuso: nessun nome di spazio, nessun titolo di task, nessun modo per entrarci.',
    'usage_spaces_heading' => 'Spazi',
    'usage_work_heading' => 'Lavoro',
    'usage_files_heading' => 'File',
    'usage_people_heading' => 'Persone',
    'system_log_purge' => 'Svuota questo log',
    'system_log_purge_body' => 'Sparisce ogni riga di :file. Le righe nuove continuano ad arrivarci come sempre.',
    'system_log_purge_note' => 'Non si può annullare. Di solito lo si fa perché qui è finito qualcosa che non doveva, e tenerne una copia per annullare è tenere quella cosa.',
    'system_log_emptied' => ':file è vuoto.',
    'system_log_unknown_file' => 'Nessun file di log con quel nome. Non è stato svuotato niente.',
    'system_log_empty_failed' => 'Quel log non si è potuto aprire in scrittura. Non è stato svuotato niente.',
    'system_log_show_detail' => 'Mostra il dettaglio',
    'system_log_hide_detail' => 'Nascondi il dettaglio',
    'system_audit_count' => '{0} ancora niente|{1} una voce|[2,*] :count voci',
    'system_audit_intro' => 'Tutto quello che un superamministratore ha fatto in questa sezione, dal più recente. Niente qui si può modificare o cancellare, ed è esattamente il punto.',
    'system_audit_filter' => 'Azione',
    'system_audit_filter_all' => 'Tutto',
    'system_audit_newest' => 'Torna alle più recenti',
    'system_audit_older' => 'Mostra le voci precedenti',
    'system_audit_none' => 'Non c\'è niente di registrato.',
    'system_audit_console' => 'Da console',
    'system_audit_col_when' => 'Quando',
    'system_audit_col_who' => 'Chi',
    'system_audit_col_act' => 'Azione',
    'system_audit_col_subject' => 'Su cosa',
    'system_audit_col_details' => 'Dettagli',
    'system_audit_subject_user' => 'Account',
    'system_audit_subject_space' => 'Spazio',
    'system_audit_subject_workspace' => 'Spazio di lavoro',
    'system_audit_subject_product' => 'Prodotto',
    'system_audit_action_user_suspend' => 'Ha sospeso un account',
    'system_audit_action_user_restore' => 'Ha riammesso un account',
    'system_audit_action_user_erase' => 'Ha cancellato un account',
    'system_audit_action_superadmin_grant' => 'Ha reso qualcuno superamministratore',
    'system_audit_action_superadmin_revoke' => 'Ha tolto il ruolo di superamministratore',
    'system_audit_action_space_trash' => 'Ha cestinato uno spazio orfano',
    'system_audit_action_workspace_schedule' => 'Ha programmato la chiusura di uno spazio di lavoro',
    'system_audit_action_workspace_cancel' => 'Ha annullato una chiusura programmata',
    'system_audit_action_waiver_grant' => 'Ha concesso un\'esenzione per enti non profit',
    'system_audit_action_waiver_refuse' => 'Ha rifiutato un\'esenzione per enti non profit',
    'system_audit_action_waiver_proof' => 'Ha aperto la prova di un richiedente',
    'system_audit_action_log_purge' => 'Ha svuotato un file di log',
    'system_audit_action_mailbox_save' => 'Ha modificato le impostazioni della casella',

    'system_bugs_intro' => 'Ogni segnalazione di bug e suggerimento inviati da una persona autenticata, dalla più recente. Quelle aperte aspettano di essere lette e chiuse; quelle archiviate restano nascoste finché non le chiedi.',
    'system_bugs_filter' => 'Stato',
    'system_bugs_filter_all' => 'Tutto tranne l’archivio',
    'system_bugs_status_open' => 'Aperta',
    'system_bugs_status_resolved' => 'Risolta',
    'system_bugs_open_count' => '{0} nessuna aperta|{1} una aperta|[2,*] :count aperte',
    'system_bugs_none' => 'Nessuna segnalazione corrisponde.',
    'system_bugs_col_title' => 'Titolo',
    'system_bugs_col_severity' => 'Gravità',
    'system_bugs_col_status' => 'Stato',
    'system_bugs_col_reporter' => 'Segnalata da',
    'system_bugs_col_workspace' => 'Spazio di lavoro',
    'system_bugs_col_when' => 'Quando',
    'system_bugs_back' => 'Torna all’elenco',
    'system_bugs_resolve' => 'Segna come risolta',
    'system_bugs_resolved' => 'Risolta',
    'system_bugs_resolved_flash' => 'Segnalazione segnata come risolta.',
    'system_bugs_field_description' => 'Descrizione',
    'system_bugs_field_context' => 'Contesto',
    'system_bugs_field_attachments' => 'Allegati',
    'system_bugs_attachments_none' => 'Nessun allegato.',
    'system_bugs_field_page_url' => 'Pagina',
    'system_bugs_field_page_title' => 'Titolo della pagina',
    'system_bugs_field_route' => 'Percorso',
    'system_bugs_field_viewport' => 'Finestra',
    'system_bugs_field_user_agent' => 'Browser',
    'system_bugs_field_locale' => 'Lingua',
    'system_bugs_field_ip' => 'Indirizzo IP',
    'system_bugs_download' => 'Scarica',
    'system_bugs_field_email' => 'Email',
    'system_bugs_status_archived' => 'Archiviata',
    'system_bugs_kind_filter' => 'Tipo',
    'system_bugs_kind_all' => 'Bug e idee',
    'system_bugs_kind_bug' => 'Bug',
    'system_bugs_kind_feature' => 'Idea',
    'system_bugs_col_kind' => 'Tipo',
    'system_bugs_archive' => 'Archivia',
    'system_bugs_archived_flash' => 'Archiviata.',
    'system_bugs_delete' => 'Elimina',
    'system_bugs_delete_body' => 'La segnalazione e i suoi allegati vengono eliminati per sempre. Non si può annullare.',
    'system_bugs_deleted_flash' => 'Eliminata.',
    'system_bugs_cancel' => 'Annulla',
    'system_audit_action_bug_archive' => 'Ha archiviato una segnalazione o un’idea',
    'system_audit_action_bug_delete' => 'Ha eliminato una segnalazione o un’idea',

    'system_overview' => 'Panoramica',
    'system_overview_hint' => 'Cosa gira, cosa è bloccato e cosa aspetta te.',
    'system_overview_health' => 'In funzione',
    'system_overview_attention' => 'Serve te',
    'system_overview_all_clear' => 'Al momento non serve nulla da te.',
    'system_overview_scheduler' => 'Pianificatore',
    'system_overview_queue' => 'Coda',
    'system_overview_push' => 'Notifiche push',
    'system_overview_ssr' => 'Rendering sul server',
    'system_overview_waiting' => 'In attesa di una decisione',
    'system_overview_ok' => 'In funzione',
    'system_overview_late' => '{1} una esecuzione in ritardo|[2,*] :count esecuzioni in ritardo',
    'system_overview_quiet' => 'Ferma',
    'system_overview_stale' => 'Nessun worker',
    'system_overview_failed' => '{0} nessuno fallito|{1} uno fallito|[2,*] :count falliti',
    'system_overview_off' => 'Non configurato',
    'system_overview_ssr_off' => 'Spento',
    'system_overview_ssr_unasked' => 'Non interrogato',
    'system_overview_ssr_up' => 'Risponde',
    'system_overview_ssr_down' => 'Non risponde',
    'system_overview_none' => 'Nessuno',
    'system_overview_alert_late' => '{1} Un comando pianificato non è partito quando avrebbe dovuto.|[2,*] :count comandi pianificati non sono partiti quando avrebbero dovuto.',
    'system_overview_alert_stale' => 'Dalla coda non esce nulla da :minutes minuti. Il worker potrebbe non essere in esecuzione.',
    'system_overview_alert_failed' => '{1} Un job è fallito e aspetta di essere ripetuto o dimenticato.|[2,*] :count job sono falliti e aspettano di essere ripetuti o dimenticati.',
    'system_overview_alert_push' => 'Non è configurata nessuna credenziale push: ogni notifica risulta inviata e non arriva a nessuno.',
    'system_overview_alert_ssr' => 'Il rendering sul server è acceso e non risponde.',
    'system_overview_alert_waivers' => '{1} Una richiesta di esenzione per non profit aspetta una decisione.|[2,*] :count richieste di esenzione per non profit aspettano una decisione.',
    'system_overview_alert_bugs' => '{1} Una segnalazione di bug aperta aspetta di essere letta.|[2,*] :count segnalazioni di bug aperte aspettano di essere lette.',
    'system_overview_alert_spaces' => '{1} Uno spazio è rimasto orfano dopo una cancellazione.|[2,*] :count spazi sono rimasti orfani dopo una cancellazione.',
    'system_overview_alert_workspaces' => '{1} Uno spazio di lavoro non ha più nessuno che possa amministrarlo.|[2,*] :count spazi di lavoro non hanno più nessuno che possa amministrarli.',
    'system_audit_action_user_2fa_reset' => 'Ha azzerato il secondo fattore di un account',
    'system_audit_action_user_passkeys_clear' => 'Ha rimosso le passkey di un account',
    'system_audit_action_user_sessions_revoke' => 'Ha chiuso le sessioni di un account',
    'system_audit_action_user_password_reset' => 'Ha inviato a un account un link di reimpostazione della password',
    'system_detail_capped' => 'Sono mostrati solo i primi :count.',
    'system_pager_showing' => 'Mostrati :first–:last di :matched',
    'system_pager_previous' => 'Precedenti',
    'system_pager_next' => 'Successivi',
    'system_user_back' => 'Tutti gli account',
    'system_user_identity' => 'Chi è',
    'system_user_verified' => 'Indirizzo verificato',
    'system_user_username' => 'Nome utente',
    'system_user_timezone' => 'Il suo fuso orario',
    'system_user_locale' => 'La sua lingua',
    'system_user_default' => 'Non impostato',
    'system_user_workspaces' => 'Spazi di lavoro',
    'system_user_no_workspaces' => 'Non è in nessuno spazio di lavoro. Può comunque accedere e il prodotto gli appare vuoto: è così che si presenta un account il cui unico spazio di lavoro è stato eliminato.',
    'system_user_role' => 'Ruolo',
    'system_user_joined' => 'Iscritto il',
    'system_user_suspended_here' => 'Sospeso qui',
    'system_user_workspace_closing' => 'In chiusura',
    'system_user_teams' => 'Team',
    'system_user_no_teams' => 'In nessun team. Far parte di uno spazio di lavoro dà impostazioni e fatturazione; quello che si può aprire su uno spazio arriva da un team o dallo spazio stesso.',
    'system_user_team_archived' => 'archiviato',
    'system_user_signin' => 'Come entra',
    'system_user_signin_note' => 'Con che cosa può accedere, mai la credenziale in sé.',
    'system_user_password' => 'Password impostata',
    'system_user_totp' => 'App di autenticazione',
    'system_user_email_codes' => 'Codici via email',
    'system_user_recovery_codes' => 'Codici di recupero rimasti',
    'system_user_passkeys' => 'Passkey',
    'system_user_sessions' => 'Sessioni aperte',
    'system_user_sessions_not_tracked' => 'Non tracciata con questo driver di sessione',
    'system_user_identities' => 'Account collegati',
    'system_user_devices' => 'Browser da cui ha effettuato l\'accesso',
    'system_user_device' => 'Browser',
    'system_user_device_unknown' => 'Non riconosciuto',
    'system_user_trusted' => 'Salta il secondo fattore fino al',
    'system_user_apps' => 'App su cui ha effettuato l\'accesso',
    'system_user_no_apps' => 'Nessun accesso all\'app desktop o mobile.',
    'system_apps_desktop' => 'App desktop',
    'system_apps_mobile' => 'App mobile',
    'system_apps_intro' => 'Ogni dispositivo con accesso all\'app e la versione che ha comunicato per ultima. Uscire rimuove il dispositivo; un\'app installata senza accesso non viene contata.',
    'system_apps_installs' => 'Installazioni',
    'system_apps_count' => ':count installazione|:count installazioni',
    'system_apps_active_week' => 'Attive in 7 giorni',
    'system_apps_active_month' => 'Attive in 30 giorni',
    'system_apps_versions' => 'Versioni',
    'system_apps_col_app' => 'App',
    'system_apps_col_version' => 'Versione',
    'system_apps_col_device' => 'Dispositivo',
    'system_apps_col_person' => 'Persona',
    'system_apps_col_signed_in' => 'Accesso effettuato',
    'system_apps_col_last_seen' => 'Ultimo accesso',
    'system_apps_none' => 'Ancora nessun dispositivo.',
    'system_apps_update' => 'aggiornamento del :date',
    'system_apps_app_desktop' => 'Desktop',
    'system_apps_app_ios' => 'iOS',
    'system_apps_app_android' => 'Android',
    'system_user_invitations' => 'Inviti che ha creato',
    'system_user_invitations_minted' => 'Creati',
    'system_user_invitations_accepted' => 'Accettati',
    'system_user_invitations_unspent' => 'Ancora utilizzabili',
    'system_user_footprint' => 'Che cosa comporta eliminarlo',
    'system_user_footprint_none' => 'Non è rimasto niente di suo da nessuna parte. Eliminare l\'account elimina l\'account.',
    'system_user_footprint_goes' => 'Queste righe spariscono, in ogni spazio di lavoro in cui si trova:',
    'system_user_footprint_stays' => 'E queste restano, di proposito:',

    // ⚠️ Una frase per ogni `table.column` su cui l'eliminazione si dimostra.
    // Il motivo è in lang/en/app.php; PurgeMapGuardTest pretende che ci siano
    // tutte, in tutte e tre le lingue.
    'system_user_footprint_col_activity_user_id' => 'Attività che hanno generato',
    'system_user_footprint_col_activity_reads_user_id' => 'Fin dove avevano letto',
    'system_user_footprint_col_alert_batches_user_id' => 'Notifiche in coda per loro',
    'system_user_footprint_col_alerts_user_id' => 'Notifiche inviate a loro',
    'system_user_footprint_col_attachments_uploaded_by' => 'File che hanno caricato',
    'system_user_footprint_col_board_preferences_user_id' => 'Le loro preferenze di board',
    'system_user_footprint_col_calendar_feeds_user_id' => 'Feed di calendario che hanno creato',
    'system_user_footprint_col_calendar_preferences_user_id' => 'Le loro preferenze di calendario',
    'system_user_footprint_col_calendar_subscriptions_user_id' => 'Calendari a cui si sono iscritti',
    'system_user_footprint_col_column_preferences_user_id' => 'Colonne di board che hanno impostato',
    'system_user_footprint_col_comment_reactions_user_id' => 'Reazioni che hanno lasciato',
    'system_user_footprint_col_comments_user_id' => 'Commenti che hanno scritto',
    'system_user_footprint_col_comments_pinned_by' => 'Commenti che hanno fissato',
    'system_user_footprint_col_compose_preferences_user_id' => 'Le loro preferenze per i nuovi task',
    'system_user_footprint_col_day_closes_user_id' => 'Giornate che hanno chiuso',
    'system_user_footprint_col_day_priorities_user_id' => 'La loro priorità per un giorno',
    'system_user_footprint_col_dependencies_created_by' => 'Dipendenze che hanno creato',
    'system_user_footprint_col_digest_log_user_id' => 'Riepiloghi giornalieri inviati a loro',
    'system_user_footprint_col_field_definitions_created_by' => 'Campi che hanno creato',
    'system_user_footprint_col_field_values_updated_by' => 'Valori di campo che hanno impostato',
    'system_user_footprint_col_focus_preferences_user_id' => 'Le loro preferenze di focus',
    'system_user_footprint_col_followers_user_id' => 'Task che seguono',
    'system_user_footprint_col_goal_preferences_user_id' => 'Le loro preferenze di obiettivi',
    'system_user_footprint_col_habit_checkins_user_id' => 'I giorni di abitudine che hanno tenuto',
    'system_user_footprint_col_habit_preferences_user_id' => 'Le loro impostazioni del tracker abitudini',
    'system_user_footprint_col_habit_quotes_user_id' => 'Le citazioni sulle loro abitudini',
    'system_user_footprint_col_habit_reminder_sends_user_id' => 'I reminder di abitudini inviati a loro',
    'system_user_footprint_col_habit_reward_entries_user_id' => 'Il loro registro ricompense abitudini',
    'system_user_footprint_col_habits_user_id' => 'Le abitudini che tracciano',
    'system_user_footprint_col_google_accounts_user_id' => 'Account Google che hanno collegato',
    'system_user_footprint_col_apple_grants_user_id' => 'Token di Accedi con Apple',
    'system_user_footprint_col_home_preferences_user_id' => 'Le loro preferenze della home',
    'system_user_footprint_col_home_space_cards_user_id' => 'Spazi sulla loro home',
    'system_user_footprint_col_labels_created_by' => 'Etichette che hanno creato',
    'system_user_footprint_col_mail_messages_user_id' => 'Email che hanno inviato alla casella',
    'system_user_footprint_col_mail_tokens_user_id' => 'Il loro indirizzo per creare task via email',
    'system_user_footprint_col_mine_label_task_user_id' => 'Le loro etichette in I miei task',
    'system_user_footprint_col_mine_links_user_id' => 'La loro disposizione in I miei task',
    'system_user_footprint_col_mine_flags_user_id' => 'I loro task fissati e posticipati',
    'system_user_footprint_col_note_folders_created_by' => 'Cartelle di note che hanno creato',
    'system_user_footprint_col_notes_created_by' => 'Note che hanno scritto',
    'system_user_footprint_col_notes_updated_by' => 'Note che hanno modificato per ultime',
    'system_user_footprint_col_preferences_user_id' => 'Le loro preferenze',
    'system_user_footprint_col_published_notes_user_id' => 'Note che hanno pubblicato',
    'system_user_footprint_col_published_spaces_user_id' => 'Spazi che hanno pubblicato',
    'system_user_footprint_col_push_devices_user_id' => 'Dispositivi su cui ricevono le notifiche',
    'system_user_footprint_col_recurrences_created_by' => 'Ricorrenze che hanno impostato',
    'system_user_footprint_col_saved_views_user_id' => 'Le loro viste salvate',
    'system_user_footprint_col_saved_views_created_by' => 'Viste che hanno creato',
    'system_user_footprint_col_sections_created_by' => 'Sezioni che hanno creato',
    'system_user_footprint_col_sections_updated_by' => 'Sezioni che hanno modificato per ultime',
    'system_user_footprint_col_sessions_user_id' => 'Le loro sessioni aperte',
    'system_user_footprint_col_space_links_linked_by' => 'Task che hanno messo su uno spazio',
    'system_user_footprint_col_space_members_user_id' => 'Spazi di cui fanno parte',
    'system_user_footprint_col_space_members_created_by' => 'Persone che hanno aggiunto a uno spazio',
    'system_user_footprint_col_space_pins_user_id' => 'Spazi che hanno fissato',
    'system_user_footprint_col_space_tabs_updated_by' => 'Schede di spazio che hanno sistemato',
    'system_user_footprint_col_space_teams_created_by' => 'Team che hanno messo su uno spazio',
    'system_user_footprint_col_space_templates_created_by' => 'Modelli di spazio che hanno salvato',
    'system_user_footprint_col_space_templates_updated_by' => 'Modelli di spazio che hanno modificato per ultimi',
    'system_user_footprint_col_spaces_created_by' => 'Spazi che hanno creato',
    'system_user_footprint_col_spaces_deleted_by' => 'Spazi che hanno cestinato',
    'system_user_footprint_col_spaces_demo_user_id' => 'Il loro spazio di prova',
    'system_user_footprint_col_spaces_owner_user_id' => 'Spazi di cui sono titolari',
    'system_user_footprint_col_spaces_personal_user_id' => 'Il loro spazio personale',
    'system_user_footprint_col_spaces_updated_by' => 'Spazi che hanno modificato per ultimi',
    'system_user_footprint_col_subscription_events_user_id' => 'Eventi dai calendari a cui si sono iscritti',
    'system_user_footprint_col_tasks_assigned_to' => 'Task assegnati a loro',
    'system_user_footprint_col_tasks_completed_by' => 'Task che hanno completato',
    'system_user_footprint_col_tasks_created_by' => 'Task che hanno creato',
    'system_user_footprint_col_tasks_deleted_by' => 'Task che hanno cestinato',
    'system_user_footprint_col_notes_deleted_by' => 'Note che hanno cestinato',
    'system_user_footprint_col_note_versions_written_by' => 'Versioni di note che hanno scritto',
    'system_user_footprint_col_note_templates_created_by' => 'Modelli di nota che hanno salvato',
    'system_user_footprint_col_note_templates_updated_by' => 'Modelli di nota che hanno modificato per ultimi',
    'template_cannot_manage' => 'Solo chi ha creato il modello o un amministratore dello spazio di lavoro può modificarlo.',
    'note_templates_too_many' => 'Uno spazio di lavoro può conservare :count modelli di nota.',
    'system_user_footprint_col_tasks_updated_by' => 'Task che hanno modificato per ultimi',
    'system_user_footprint_col_teams_created_by' => 'Team che hanno creato',
    'system_user_footprint_col_tenants_personal_for_user_id' => 'Il loro spazio di lavoro personale',
    'system_user_footprint_col_time_block_recurrences_user_id' => 'Le loro fasce ricorrenti',
    'system_user_footprint_col_time_blocks_user_id' => 'Le loro fasce',
    'system_user_footprint_col_time_entries_created_by' => 'Voci di tempo che hanno registrato',
    'system_user_footprint_col_time_entries_deleted_by' => 'Voci di tempo che hanno cestinato',
    'system_user_footprint_col_time_entries_updated_by' => 'Voci di tempo che hanno modificato per ultime',
    'system_user_footprint_col_time_runs_user_id' => 'Le loro sessioni di focus',
    'system_user_footprint_col_view_preferences_user_id' => 'Le loro preferenze di vista',
    'system_user_footprint_col_view_states_user_id' => 'Come avevano impostato una vista',
    'system_user_footprint_col_week_closes_user_id' => 'Settimane che hanno chiuso',
    'system_user_footprint_col_week_intentions_user_id' => 'I loro propositi della settimana',
    'system_user_footprint_col_tenant_users_user_id' => 'Gli spazi di lavoro di cui fanno parte',
    'system_user_footprint_col_invitations_created_by' => 'Inviti che hanno mandato',
    'system_user_footprint_col_invitations_accepted_by' => 'Inviti che hanno accettato',
    'system_user_footprint_col_users_id' => 'L\'account stesso',
    'system_user_footprint_col_ai_usage_user_id' => 'Spesa di IA che hanno generato',
    'system_user_footprint_col_time_entries_user_id' => 'Ore che hanno registrato',
    'system_user_footprint_col_system_audit_actor_user_id' => 'Voci di audit su ciò che hanno fatto',
    'system_user_footprint_col_system_audit_subject_user_id' => 'Voci di audit che li riguardano',
    'system_user_footprint_col_bug_reports_reporter_user_id' => 'Segnalazioni di bug che hanno inviato',
    'system_user_footprint_col_bug_reports_resolved_by_user_id' => 'Segnalazioni di bug che hanno risolto',
    'system_user_footprint_col_tenant_users_suspended_by' => 'Persone che hanno sospeso',
    'system_user_verbs' => 'Che cosa si può fare qui',
    'system_workspace_back' => 'Tutti gli spazi di lavoro',
    'system_workspace_see_usage' => 'Vedi che cosa contiene',
    'system_workspace_facts' => 'Lo spazio di lavoro',
    'system_workspace_owner' => 'Spazio personale di',
    'system_workspace_max_teams' => 'Team consentiti',
    'system_workspace_max_admins' => 'Amministratori consentiti',
    'system_workspace_due' => 'Chiusura prevista il',
    'system_workspace_due_chip' => 'In chiusura',
    'system_workspace_people' => 'Chi ne fa parte',
    'system_workspace_nobody' => 'Non c\'è nessuno. E nessuno può chiuderlo: ogni percorso che lo farebbe chiede di esserne amministratore.',
    'system_workspace_teams' => 'Team',
    'system_workspace_no_teams' => 'Nessun team. Nessuno di loro può arrivare a uno spazio per quella via.',
    'system_workspace_work' => 'Che cosa contiene',
    'system_workspace_ai_month' => 'IA questo mese',
    'system_workspace_ai_all_time' => 'IA da sempre',
    'system_workspace_ai_calls' => 'Chiamate IA questo mese',
    'system_workspace_count_spaces' => 'Spazi',
    'system_workspace_count_spaces_binned' => 'Spazi nel cestino',
    'system_workspace_count_tasks' => 'Attività',
    'system_workspace_count_tasks_binned' => 'Attività nel cestino',
    'system_workspace_count_tasks_open' => 'Attività ancora aperte',
    'system_workspace_count_notes' => 'Note',
    'system_workspace_count_notes_binned' => 'Note nel cestino',
    'system_workspace_count_attachments' => 'File',
    'system_workspace_count_files_bytes' => 'Quanto pesano i file',
    'system_workspace_count_time_entries' => 'Ore registrate',
    'system_workspace_count_time_entries_binned' => 'Ore nel cestino',
    'system_workspace_count_labels' => 'Etichette',
    'system_jobs_late_count' => '{0} niente in ritardo|{1} un\'attività in ritardo|[2,*] :count attività in ritardo',
    'system_jobs_failed_count' => '{0} nessun processo fallito|{1} un processo fallito|[2,*] :count processi falliti',
    'system_jobs_queue' => 'La coda',
    'system_jobs_pending' => 'In attesa',
    'system_jobs_reserved' => 'In lavorazione',
    'system_jobs_delayed' => 'Non ancora dovuti',
    'system_jobs_oldest' => 'Processo in attesa da più tempo',
    'system_jobs_queue_empty' => 'Niente in attesa',
    'system_jobs_queue_quiet' => 'La coda è vuota, il che non dice niente sul fatto che ci sia un worker attivo.',
    'system_jobs_stale' => 'C\'è lavoro in attesa da più di :minutes minuti. Di solito vuol dire che non c\'è nessun worker attivo.',
    'system_jobs_age_not_tracked' => 'Non tracciata su questo driver',
    'system_jobs_age_not_tracked_hint' => 'Questo driver della coda non registra quando arriva un processo in attesa, quindi un accumulo qui non metterebbe in rosso questa pagina finché qualcosa non risulta scaduto.',
    'system_jobs_batches' => 'Lotti: :running ancora in corso, :failed con errori dentro.',
    'system_jobs_push' => 'Trasporto delle notifiche',
    'system_jobs_push_apns' => 'Apple (APNs)',
    'system_jobs_push_fcm' => 'Android (FCM)',
    'system_jobs_push_sending' => 'Invio attivo',
    'system_jobs_push_logging' => 'Solo registro',
    'system_jobs_push_devices' => '{0} nessun dispositivo|{1} :count dispositivo|[2,*] :count dispositivi',
    'system_jobs_push_unreachable' => '{1} :count dispositivo registrato non è raggiungibile: la sua piattaforma non ha credenziali configurate, quindi le notifiche vengono scritte nel registro e riportate come inviate.|[2,*] :count dispositivi registrati non sono raggiungibili: la loro piattaforma non ha credenziali configurate, quindi le notifiche vengono scritte nel registro e riportate come inviate.',
    'system_jobs_push_none' => 'Non è configurata nessuna credenziale per le notifiche, quindi ogni notifica viene scritta nel registro e riportata come inviata. Non è ancora stato collegato nessun dispositivo, quindi nessuno ne sta perdendo una.',
    'system_jobs_ssr' => 'Rendering nel server',
    'system_jobs_ssr_renderer' => 'Processo di rendering',
    'system_jobs_ssr_bundle' => 'Pacchetto del server',
    'system_jobs_ssr_answering' => 'Rispondente',
    'system_jobs_ssr_silent' => 'Non rispondente',
    'system_jobs_ssr_off' => 'Spento',
    'system_jobs_ssr_unasked' => 'Non interrogato',
    'system_jobs_ssr_bundle_built' => 'Costruito',
    'system_jobs_ssr_bundle_missing' => 'Mancante',
    'system_jobs_ssr_disabled' => 'Il rendering nel server è spento qui. Dove il programma inertia-ssr esiste e non è un\'impostazione: il programma non può avviarsi, il supervisor lo contrassegna come FATAL e le pagine di accesso vengono disegnate solo dal browser.',
    'system_jobs_ssr_no_bundle' => 'Non c\'è un pacchetto del server su disco, quindi nulla viene nemmeno chiesto di renderizzare e nessun errore viene registrato. L\'hook di deploy ne costruisce uno; fino a quando non lo farà, le pagine di accesso disegnano una cornice vuota prima che il browser la riempia.',
    'system_jobs_ssr_down' => 'Nulla risponde sulla porta di rendering. L\'accesso continua a funzionare — il browser disegna le pagine — ma ognuna è vuota fino a quando non lo fa, e nient\'altro su questo box segnala che il processo sia sparito.',
    'system_jobs_ssr_unasked_hint' => 'Il gateway configurato non può essere interrogato sulla sua integrità, quindi questa scheda riporta cosa c\'è su disco e nulla più.',
    'system_jobs_schedule' => 'Comandi pianificati',
    'system_jobs_schedule_note' => 'Che cosa lo scheduler è registrato per eseguire e quando ciascuno ha finito l\'ultima volta. Un\'attività risulta in ritardo :minutes minuti dopo il momento previsto.',
    'system_jobs_col_task' => 'Attività',
    'system_jobs_col_when' => 'Quando',
    'system_jobs_col_last' => 'Ultima conclusione',
    'system_jobs_col_outcome' => 'Com\'è andata',
    'system_jobs_col_took' => 'Durata',
    'system_jobs_col_runs' => 'Esecuzioni',
    'system_jobs_never' => 'Mai eseguita',
    'system_jobs_late' => 'In ritardo',
    'system_jobs_outcome_ok' => 'Bene',
    'system_jobs_outcome_failed' => 'Ha lanciato un errore',
    'system_jobs_outcome_skipped' => 'Saltata: la precedente era ancora in corso',
    'system_jobs_failing_since' => '{1} fallita una volta|[2,*] fallita :count volte di fila',
    'system_jobs_no_tasks' => 'Non c\'è niente di pianificato.',
    'system_jobs_failed' => 'Processi che la coda ha abbandonato',
    'system_jobs_col_job' => 'Processo',
    'system_jobs_col_queue' => 'Coda',
    'system_jobs_col_failed_at' => 'Fallito',
    'system_jobs_col_why' => 'Perché',
    'system_jobs_retry' => 'Rimettilo in coda',
    'system_jobs_forget' => 'Dimenticalo',
    'system_jobs_forget_body' => ':job sparisce, e con lui l\'unica traccia che quel lavoro sia mai stato tentato.',
    'system_jobs_forget_note' => 'Non si torna indietro. Se c\'è qualche possibilità che debba ancora essere eseguito, rimettilo in coda.',
    'system_jobs_no_failures' => 'Non è fallito niente.',
    'system_jobs_gone' => 'Quel processo non c\'è più. Forse qualcuno se ne è già occupato.',
    'system_jobs_retried' => ':job è di nuovo in coda.',
    'system_jobs_forgotten' => ':job non c\'è più.',
    'system_audit_action_job_retry' => 'Ha rimesso in coda un processo fallito',
    'system_audit_action_job_forget' => 'Ha dimenticato un processo fallito',
    'system_users' => 'Utenti',
    'system_users_search' => 'Nome, indirizzo, username o id',
    'system_users_count' => '{0} ancora nessuno|{1} un account|[2,*] :count account',
    'system_users_none' => 'Nessun account corrisponde.',
    'system_users_col_email' => 'Indirizzo',
    'system_users_col_created' => 'Creato',
    'system_users_col_last_login' => 'Ultimo accesso',
    'system_users_col_tier' => 'Piano',
    'system_users_col_state' => 'Accesso',
    'system_user_last_login_never' => 'Mai',
    'system_user_tier_none' => 'Nessuno',
    'system_user_state_active' => 'Consentito',
    'system_user_state_suspended' => 'Sospeso',
    'system_user_suspend' => 'Sospendi',
    'system_user_restore' => 'Riammetti',
    'system_user_suspended' => 'Non può più accedere, da nessuna parte nel prodotto.',
    'system_user_restored' => 'Può accedere di nuovo.',

    'system_user_recovery' => 'Farli rientrare',
    'system_user_recovery_note' => 'Per chi è rimasto fuori dal proprio account. Ognuna di queste azioni rende più facile accedere, quindi ognuna finisce nel registro e il titolare viene avvisato per email.',
    'system_user_recovery_none' => 'Non sul tuo account. Usa le impostazioni del tuo profilo, che ti chiedono prima di dimostrare chi sei.',
    'system_user_password_reset' => 'Invia un link di reimpostazione',
    'system_user_password_reset_body' => 'Invia a :email un link per impostare una nuova password. Finché non lo aprono non cambia nulla, e aprendolo cambia solo la password.',
    'system_user_password_reset_note' => 'Il link dura :minutes minuti e vale una volta sola. Non chiude nessuna sessione: se qualcun altro potrebbe essere dentro questo account, chiudi anche tutte le sessioni. Invialo solo a chi sei sicuro sia il titolare dell\'account.',
    'system_user_password_reset_too_many' => 'Sono tanti link di reimpostazione in un\'ora. Aspetta :minutes minuti, oppure chiedi a un altro superadmin di mandare il prossimo.',
    'system_user_password_reset_sent' => 'Il link di reimpostazione è in viaggio verso :email.',
    'system_user_password_reset_inactive' => 'Questo account è sospeso, quindi una nuova password non aprirebbe nulla. Riammettili prima.',
    'system_user_password_reset_throttled' => 'Per questo account è appena partito un link. Aspetta un minuto e inviane un altro.',
    'system_user_password_reset_failed' => 'Non è stato possibile inviare il link, quindi non è partito nulla. Controlla le impostazioni della casella di posta e riprova.',
    'system_user_2fa_clear' => 'Azzera il secondo fattore',
    'system_user_2fa_clear_body' => 'Rimuove l\'app di autenticazione di :name, i codici di recupero rimasti e i browser che aveva segnato come fidati. Al prossimo accesso gli verrà chiesto di configurarne uno nuovo.',
    'system_user_2fa_clear_note' => 'Solo dopo esserti accertato che siano davvero chi dicono di essere. Finché non ne configurano un altro, per entrare basta la password.',
    'system_user_2fa_cleared' => 'Il secondo fattore non c\'è più. Accedono con la sola password finché non ne configurano un altro.',
    'system_user_2fa_nothing' => 'Non hanno un secondo fattore da azzerare.',
    'system_user_passkeys_clear' => 'Rimuovi tutte le passkey',
    'system_user_passkeys_clear_body' => 'Rimuove tutte le passkey registrate da :name. I dispositivi con cui accedeva con impronta o volto smettono di funzionare e si torna alla password.',
    'system_user_passkeys_cleared' => 'Le loro passkey non ci sono più.',
    'system_user_passkeys_nothing' => 'Non hanno passkey da rimuovere.',
    'system_user_sessions_revoke' => 'Chiudi tutte le sessioni',
    'system_user_sessions_revoke_body' => 'Disconnette :name da ogni browser, ovunque. Rientrano con quello che hanno già; dell\'account non cambia nulla.',
    'system_user_sessions_revoked' => 'Tutte le sessioni sono state chiuse.',
    'system_user_sessions_nothing' => 'Non hanno sessioni da chiudere.',
    'system_user_superadmin_grant' => 'Rendi superadmin',
    'system_user_superadmin_grant_body' => ':name potrà vedere ogni spazio di lavoro del prodotto, sospendere chiunque ed eliminare qualsiasi account. Non esiste una versione ridotta di questo permesso.',
    'system_user_superadmin_grant_confirm' => 'Scrivi :email per confermare',
    'system_user_superadmin_revoke' => 'Togli il superadmin',
    'system_user_superadmin_revoke_body' => ':name perde del tutto questa sezione. Tutto il resto dell\'account resta com\'è.',
    'system_user_superadmin_granted' => 'Ora è un superadmin.',
    'system_user_superadmin_revoked' => 'Non è più un superadmin.',
    'system_user_superadmin_last' => 'L\'ultimo superadmin non può essere rimosso: il prodotto non avrebbe più nessuno per nominarne un altro.',
    'system_user_recovery_unknown' => 'Questa pagina non può fare questo.',
    'system_recovery_mail_subject' => 'L\'accesso al tuo account :app è stato modificato',
    'system_recovery_mail_greeting' => 'Ciao,',
    'system_recovery_mail_2fa' => 'Qualcuno di :app ha azzerato il secondo fattore del tuo account, su tua richiesta o in risposta a una richiesta di assistenza. L\'app di autenticazione, i codici di recupero e i browser fidati non funzionano più.',
    'system_recovery_mail_passkeys' => 'Qualcuno di :app ha rimosso le passkey dal tuo account, su tua richiesta o in risposta a una richiesta di assistenza. I dispositivi con cui accedevi con impronta o volto non funzionano più.',
    'system_recovery_mail_sessions' => 'Qualcuno di :app ha disconnesso il tuo account ovunque, su tua richiesta o in risposta a una richiesta di assistenza. Per tornare dentro basta accedere di nuovo.',
    'system_recovery_mail_warn' => 'Se non hai chiesto tu questa modifica, rispondi subito a questo messaggio e cambia la password.',
    'system_user_delete' => 'Elimina account',
    'system_user_delete_body' => 'Tutto quello che :name ha fatto sparisce, in ogni area di lavoro in cui si trova. Non si può annullare e non c’è periodo di ripensamento.',
    'system_user_delete_note' => 'Il lavoro che ha soltanto firmato — un task che ha completato, un commento che ha scritto — resta, senza più il suo nome.',
    'system_user_delete_confirm' => 'Scrivi :email per confermare',
    'system_user_delete_mismatch' => 'Non è il suo indirizzo. Non è stato eliminato niente.',
    'system_user_deleted' => 'Quell’account è sparito, in ogni area di lavoro in cui era.',
    'system_user_not_yourself' => 'Non il tuo account. Chiedi a un altro superadmin.',
    'system_user_unknown' => 'Nessun account ha quell’id.',
    'system_user_deleted_with_workspaces' => "{1} L'account non c'è più, e con lui se n'è andata un'area di lavoro di cui era l'unico membro.|[2,*] L'account non c'è più, e con lui se ne sono andate :count aree di lavoro di cui era l'unico membro.",
    'system_user_last_admin' => 'È l’unico amministratore di :names. Prima rendi amministratore qualcun altro lì.',
    'usage_product_heading' => 'Tutto il prodotto',
    'usage_product_workspaces' => 'Aree di lavoro',
    'usage_product_people' => 'Persone',
    'usage_product_spaces' => 'Spazi',
    'usage_product_tasks' => 'Task',
    'usage_product_tasks_open' => 'Task aperti',
    'usage_product_files' => 'File',
    'usage_product_disk' => 'Su disco',
    'usage_product_biggest' => 'Le :count aree di lavoro più cariche',
    'usage_total_spaces' => 'Spazi',
    'usage_total_spaces_private' => 'Privati',
    'usage_total_spaces_team' => 'Team',
    'usage_total_spaces_module' => 'Aperti a tutti',
    'usage_total_spaces_personal' => 'Personali',
    'usage_total_spaces_archived' => 'Archiviati',
    'usage_total_teams' => 'Team',
    'usage_total_teams_archived' => 'Team archiviati',
    'usage_total_tasks' => 'Task',
    'usage_total_tasks_open' => 'Aperti',
    'usage_total_tasks_completed' => 'Completati',
    'usage_total_tasks_overdue' => 'In ritardo',
    'usage_total_tasks_unassigned' => 'Aperti, senza assegnatario',
    'usage_total_comments' => 'Commenti',
    'usage_total_notes' => 'Note',
    'usage_total_files' => 'File',
    'usage_total_files_size' => 'Spazio su disco',
    'usage_total_files_unattributed' => 'File senza più un autore',
    'usage_total_files_unattributed_size' => 'Peso di cui non risponde più nessuno',
    'usage_total_people_module' => 'Hanno accesso',
    'usage_total_people_active' => 'Lo hanno usato',
    'usage_members_note' => 'Le colonne sugli spazi contano gli spazi privati e di team in cui la persona è nominata, direttamente o tramite un team. Uno spazio aperto a tutti nell\'area di lavoro non è di nessuno in particolare e viene contato solo qui sopra.',
    'usage_col_person' => 'Persona',
    'usage_col_spaces_created' => 'Creati',
    'usage_col_spaces_member' => 'Nominata in',
    'usage_col_spaces_via_teams' => 'Tramite team',
    'usage_col_spaces_reachable' => 'Membro di',
    'usage_col_tasks_created' => 'Task creati',
    'usage_col_tasks_assigned_open' => 'Assegnati, aperti',
    'usage_col_tasks_assigned_overdue' => 'In ritardo',
    'usage_col_tasks_completed' => 'Completati',
    'usage_col_comments' => 'Commenti',
    'usage_col_notes' => 'Note',
    'usage_col_files' => 'File',
    'usage_col_files_bytes' => 'Peso dei file',
    'usage_heaviest_heading' => 'I dieci più pesanti',
    'usage_heaviest_note' => 'Il nome serve solo per ritrovarli, ed è tutto quello che c\'è. Non viene detto su quale spazio o task si trovino, e da qui non si apre nulla.',
    'usage_heaviest_col_file' => 'File',
    'usage_heaviest_col_size' => 'Dimensione',
    'usage_heaviest_col_uploader' => 'Caricato da',
    'usage_heaviest_col_when' => 'Caricato il',
    'usage_heaviest_empty' => 'Non è ancora stato allegato niente da nessuna parte.',
    'usage_heaviest_no_date' => 'Non registrata',
    'usage_col_last_active' => 'Ultima attività',
    'usage_owns' => ':count di proprietà',
    'usage_never' => 'Mai',
    'usage_no_grant' => 'non ha più accesso',
    'usage_deactivated' => 'disattivato',
    'usage_superadmin' => 'superadmin',
    'usage_empty' => 'Nessuno ha ancora accesso e non è stato creato nulla.',
    'usage_sort_by' => 'Ordina per :column',

    'notifications' => 'Notifiche',
    'notify_yours_alone' => 'Solo tue — nessun altro le vede o le cambia',
    'notify_events' => 'Cosa ti arriva',
    'notify_events_hint' => 'Ti viene detto solo di ciò che accade negli spazi che puoi già leggere. Questi interruttori decidono come lo vieni a sapere, non se ne hai diritto. L\'email è attiva all\'inizio per ogni evento: disattiva ciò che non vuoi.',
    'notify_event' => 'Evento',
    'notify_channel_internal' => 'Nell\'applicazione',
    'notify_channel_email' => 'Email',
    'notify_channel_push' => 'Sul telefono',
    'notify_event_assigned' => 'Un task viene assegnato a te',
    'notify_event_mentioned' => 'Qualcuno ti menziona in un commento',
    'notify_event_note_mentioned' => 'Qualcuno ti menziona in una nota',
    'notify_event_commented' => 'Qualcuno commenta un task che segui',
    'notify_event_completed' => 'Un task che segui viene completato',
    'notify_event_unblocked' => 'Un tuo task non aspetta più nulla',
    'notify_event_added_to_task' => 'Qualcuno ti aggiunge a un\'attività',
    'notify_event_added_to_space' => 'Vieni aggiunto a uno spazio',
    'notify_event_reminder' => 'Scatta un promemoria su un tuo task',
    // ── Raggruppamento: neanche SE, ma INSIEME.
    'notify_batched' => 'Insieme',
    'notify_batched_hint' => 'Spuntato, quell\'evento aspetta e arriva con gli altri in una sola email, allo scoccare dell\'ora. Riguarda solo il ritmo della posta: la campanella viene scritta subito comunque.',
    'notify_batched_never' => 'I promemoria arrivano sempre da soli, all\'ora che hai impostato.',
    'notify_batch_subject' => ':count aggiornamenti sui task',
    'notify_batch_intro' => '{1} È successa una cosa mentre non c\'eri.|[2,*] Sono successe :count cose mentre non c\'eri.',
    'notify_batch_more' => 'E ne restano :count in attesa. Arrivano entro la prossima ora.',

    // ── Ore di silenzio: non SE ti si avvisa, solo QUANDO.
    'notify_quiet' => 'Ore di silenzio',
    'notify_quiet_hint' => 'La tabella qui sopra dice se ti si avvisa. Questo dice quando: una fascia al giorno in cui non esce nulla verso la tua posta.',
    'notify_quiet_label' => 'Trattieni le email in queste ore',
    'notify_quiet_from' => 'Dalle',
    'notify_quiet_to' => 'Alle',
    'notify_quiet_held' => 'Non si perde nulla. Tutto quello che sarebbe arrivato nella fascia parte appena finisce, quindi una serata libera non ti costa nessuna notizia.',
    'notify_quiet_reminder' => 'I promemoria sono l\'eccezione e arrivano sempre in orario. Un promemoria l\'hai messo tu, per un\'ora che hai scelto.',
    'notify_quiet_refused' => 'Tutto il resto è stato salvato. Le ore di silenzio no: le due ore devono essere diverse.',

    // ── Aggiornamenti dal vivo trattenuti: il lavoro degli altri, in attesa.
    'notify_live' => 'Aggiornamenti sullo schermo',
    'notify_live_hint' => 'Quando qualcuno cambia qualcosa in uno spazio che stai guardando, la pagina si ridisegna da sola sul momento.',
    'notify_live_label' => 'Decido io quando la pagina si ridisegna',
    'notify_live_held' => 'Non si perde nulla. Le modifiche vengono raccolte e in fondo alla pagina compare un segnale discreto; lo spazio si ridisegna quando lo premi.',
    'notify_live_drawer' => 'Un task che hai aperto continua ad aggiornarsi da solo: quello l\'hai scelto tu.',

    // ── Aspetto: tre lamentele separabili — troppo stretto, troppo acceso,
    //    troppo movimento.
    'appearance' => 'Aspetto',
    'appearance_dateline' => 'Come si vedono le tue schermate: solo tuo',
    'appearance_accent' => 'Colore principale',
    'appearance_accent_hint' => 'Il colore di pulsanti, collegamenti e dell\'elemento su cui ti trovi. Nient\'altro cambia colore. Scegliere quello predefinito lo ripristina.',
    'appearance_accent_default' => 'Predefinito',
    'appearance_accent_indigo' => 'Indaco',
    'appearance_accent_blue' => 'Blu',
    'appearance_accent_teal' => 'Verde acqua',
    'appearance_accent_green' => 'Verde',
    'appearance_accent_amber' => 'Ambra',
    'appearance_accent_red' => 'Rosso',
    'appearance_accent_pink' => 'Rosa',
    'appearance_accent_slate' => 'Ardesia',
    'appearance_accent_invalid' => 'Scegli uno dei colori proposti.',
    'appearance_theme' => 'Tema',
    'appearance_theme_hint' => 'La tavolozza con cui :app viene disegnata. "Sistema" segue il dispositivo, quindi passa allo scuro quando lo fa il dispositivo.',
    'appearance_theme_system' => 'Sistema',
    'appearance_theme_light' => 'Chiaro',
    'appearance_theme_dark' => 'Scuro',
    'appearance_theme_invalid' => 'Scegli il tema di sistema, quello chiaro o quello scuro.',
    'appearance_black_label' => 'Nero puro nel tema scuro',
    'appearance_black_hint' => 'Per gli schermi OLED: gli sfondi diventano completamente neri quando è attivo il tema scuro. Non ha effetto con il tema chiaro.',
    'appearance_density' => 'Densità',
    'appearance_density_hint' => 'Quanto spazio occupa una riga. Il testo resta della stessa dimensione in entrambi i casi.',
    'appearance_density_comfortable' => 'Comoda',
    'appearance_density_compact' => 'Compatta',
    'appearance_colour' => 'Colore',
    'appearance_mute_label' => 'Disegna in grigio i colori di spazi ed etichette',
    'appearance_mute_hint' => 'Un muro di targhette colorate è una schermata accesa per definizione. Questo ne toglie la saturazione.',
    'appearance_mute_kept' => 'Le icone restano, quindi distingui ancora uno spazio dall\'altro. Restano anche i selettori di colore: una fila di cerchi grigi non servirebbe a nulla.',
    'appearance_contrast_label' => 'Aumenta il contrasto',
    'appearance_contrast_hint' => 'Il testo secondario e i bordi vengono disegnati più marcati, così si leggono più facilmente a colpo d\'occhio. Se il computer è già impostato per aumentare il contrasto, continua a funzionare comunque.',
    'appearance_contrast_hint_device' => 'Il testo secondario e i bordi vengono disegnati più marcati, così si leggono più facilmente a colpo d\'occhio. Se il telefono è già impostato per aumentare il contrasto, continua a funzionare comunque.',
    'appearance_text_size' => 'Dimensione del testo',
    'appearance_text_size_hint' => 'Quanto sono grandi le parole. La densità (sopra) cambia lo spazio tra le righe; questa cambia le lettere stesse.',
    'appearance_text_size_small' => 'Piccolo',
    'appearance_text_size_default' => 'Predefinito',
    'appearance_text_size_large' => 'Grande',
    'appearance_text_size_larger' => 'Più grande',
    'appearance_text_size_invalid' => 'Scegli una delle dimensioni del testo disponibili.',
    'appearance_postit' => 'Post-it',
    'appearance_postit_hint' => 'Si applica a ogni nota priva di un colore proprio, incluse quelle già esistenti. Vale solo per te: chiunque altro legga la stessa nota non la vede in questo colore.',
    'appearance_postit_invalid' => 'Scegli uno dei colori dei post-it disponibili.',
    'appearance_motion' => 'Movimento',
    'appearance_motion_label' => 'Niente scorrimenti né dissolvenze',
    'appearance_motion_hint' => 'Succede tutto lo stesso, solo di colpo invece che nell\'arco di un istante. Gli indicatori di caricamento continuano a girare, perché uno fermo sembra una pagina bloccata.',
    'appearance_motion_os' => 'Se il tuo computer è già impostato per ridurre il movimento, quello continua a valere che questa opzione sia attiva o no.',
    'appearance_motion_os_device' => 'Se il telefono è già impostato per ridurre il movimento, continua a funzionare comunque.',
    'appearance_app_icon' => 'Icona dell\'app',
    'appearance_app_icon_hint' => 'Quale icona compare nella schermata Home. L\'iPhone conferma da solo il cambio; su Android, la nuova icona compare non appena esci dall\'app.',
    'appearance_app_icon_default' => 'Predefinita',
    'appearance_app_icon_mono' => 'Mono',
    'appearance_chosen_note' => 'Queste impostazioni sono tue. Qui non c\'è niente di predefinito da altri.',
    'appearance_default_note' => 'Non hai mai cambiato nulla qui, quindi :app viene disegnato come sempre.',
    'appearance_save' => 'Salva aspetto',
    'appearance_reset_button' => 'Rimetti com\'era',
    'appearance_saved' => 'Aspetto salvato',
    'appearance_reset' => 'Torna all\'aspetto solito',
    'appearance_failed' => 'Non è stato possibile salvare le impostazioni di aspetto',
    'appearance_density_invalid' => 'Scegli la disposizione comoda o quella compatta.',
    'appearance_switch_invalid' => 'Quell\'interruttore è attivo oppure no.',

    // ── Limiti di lavoro in corso: una nota che la colonna tiene su di sé.
    'wip_within' => ':count su :limit che questa colonna vuole tenere insieme.',
    'wip_over' => 'Qui ce ne sono :count, contro i :limit che questa colonna vuole tenere insieme. Non viene bloccato nulla; finirne uno di solito costa meno che iniziarne un altro.',
    'wip_invalid' => 'Un limite deve essere un numero intero fra 1 e :max, oppure nessuno.',
    'notify_digest' => 'Riepilogo giornaliero',
    'notify_digest_hint' => 'Una email ogni mattina con i task assegnati a te scaduti o in scadenza.',
    'notify_digest_label' => 'Inviami il riepilogo giornaliero',
    'notify_saved' => 'Le tue impostazioni di notifica sono state salvate.',
    'notify_subject' => ':event: :title',
    'notify_email_by' => 'Da :name',
    'notify_email_open' => 'Apri il task',
    'notify_email_footer' => 'Ricevi questa email perché :app ti avvisa del tuo lavoro in modo predefinito.',
    'notify_email_manage' => 'Scegli quali notifiche ricevere da :app in Impostazioni › Notifiche.',
    'email_link_fallback' => 'Se il pulsante non funziona, copia questo indirizzo nel browser:',

    'mark_complete' => 'Segna completato',
    'mark_incomplete' => 'Segna da fare',

    // Azioni multiple: un'azione, molti task.
    'bulk_actions' => 'Azioni sui task selezionati',
    'bulk_selected' => 'selezionati',
    'bulk_clear' => 'Annulla la selezione',
    'select_task' => 'Seleziona questo task',
    'bulk_select' => 'Selezione multipla',
    'bulk_select_all' => 'Seleziona tutti',
    'reopen' => 'Riapri',

    'filter' => 'Filtro',
    'any_assignee' => 'Chiunque',
    'assigned_to_me' => 'Assegnate a me',
    'any_priority' => 'Qualsiasi priorità',
    'any_label' => 'Qualsiasi etichetta',
    'unlabelled' => 'Senza etichetta',
    'add_label' => 'Aggiungi un\'etichetta…',
    'add_label_short' => 'Aggiungi etichetta',
    'search' => 'Cerca',
    'search_placeholder' => 'Cerca spazi, attività, note e file…',
    'search_prompt' => 'Cerca spazi, attività, note e file…',
    'search_advanced' => 'Ricerca avanzata',
    'search_advanced_hint' => 'Filtra per spazio, assegnatario, priorità, date e altro',
    'search_clear' => 'Svuota la ricerca',
    // ── I filtri a pillola della ricerca rapida.
    'search_filters' => 'Restringi la ricerca',
    'search_kind_tasks' => 'Task',
    'search_kind_notes' => 'Note',
    'search_kind_files' => 'File',
    'search_kind_off_person' => 'Note e file non hanno un assegnatario: togli la persona per cercarli',
    'search_pick_me' => 'Io',
    'search_pick_unassigned' => 'Nessuno',
    'search_pick_filter' => 'Scrivi per restringere l\'elenco…',
    'search_pick_no_people' => 'Nessun collega fra cui scegliere: gli spazi che vedi non hanno altri membri.',
    'no_colleagues_in_space' => 'Nessun collega disponibile in questo spazio',
    'collaborators_need_space' => 'Aggiungi prima a uno spazio per consentire di aggiungere collaboratori',
    'search_pick_no_spaces' => 'Nessuno spazio fra cui scegliere.',
    'no_results' => 'Nessun risultato per «:term».',
    'no_results_narrowed' => 'Nessun risultato per «:term» con questi filtri.',
    // L'ultimo posto dove guardare, quando una ricerca non trova nulla.
    'no_results_trash' => 'Potrebbe essere stato eliminato: cerca nel cestino',
    'results_capped' => 'mostrati i primi :limit',
    'result_count' => '{0} Nessun task|{1} 1 task|[2,*] :count task',
    // Ordinamento. ⚠️ 'sort_manual' non è un ordinamento: è la disposizione che
    // la squadra ha trascinato al suo posto, ed è per questo che apre l'elenco
    // e che ogni altra scelta disattiva il trascinamento.
    'sort' => 'Ordina',
    'sort_manual' => 'Ordine manuale',
    'sort_due' => 'Scadenza',
    'sort_priority' => 'Priorità',
    'sort_assignee' => 'Assegnatario',
    // ⚠️ La direzione ha un nome PER ORDINAMENTO invece di «crescente» e
    // «decrescente»: priorità crescente vuol dire prima le urgenti, perché è a
    // quello che serve, mentre scadenza crescente vuol dire prima le vicine —
    // la stessa parola con due aritmetiche opposte. Nell'URL resta asc/desc.
    'sort_dir_due_asc' => 'Prima le più vicine',
    'sort_dir_due_desc' => 'Prima le più lontane',
    'sort_dir_priority_asc' => 'Prima le urgenti',
    'sort_dir_priority_desc' => 'Prima le basse',
    'sort_dir_assignee_asc' => 'Dalla A alla Z',
    'sort_dir_assignee_desc' => 'Dalla Z alla A',
    // ── I nove filtri arrivati con la casella di ricerca promossa, e i sei
    // ordinamenti accanto. Il pannello raggruppa i controlli in quattro
    // domande invece di elencarne undici: chi, cosa, quando, dove.
    'created_by' => 'Creato da',
    'any_creator' => 'Chiunque',
    'created_by_me' => 'Creato da me',
    'creator_unknown' => 'Nessuno',
    'created_on' => 'Creato il',
    'modified_on' => 'Ultima modifica',
    'completed_on' => 'Completato il',
    'filter_due' => 'Scadenza',
    'any_due' => 'Qualsiasi scadenza',
    'any_time' => 'Sempre',
    'any_workspace' => 'Qualsiasi area di lavoro',
    'any_space' => 'Qualsiasi spazio',
    'custom_field' => 'Campo',
    'any_field' => 'Qualsiasi campo',
    'field_value' => 'Valore',
    'field_value_placeholder' => 'La sua risposta…',
    // ⚠️ LA CONDIZIONE È UN CONTROLLO A SÉ perché due delle sue tre risposte non
    // sono valori che un campo può contenere — chiedono se ne contiene uno.
    // Stavano nella casella del valore come le parole riservate "set" e "none":
    // una risposta che nessuno poteva trovare, e un campo di testo in cui non si
    // sarebbe mai potuta cercare nessuna delle due parole.
    'field_condition' => 'Condizione',
    'field_matches' => 'Corrisponde a',
    'field_any_answer' => 'Ha una risposta',
    'field_no_answer' => 'Nessuna risposta',
    'clear_search' => 'Cancella la ricerca',
    // ⚠️ GIORNI MOBILI, DETTI A CHIARE LETTERE. "Questa settimana" dovrebbe
    // decidere in che giorno comincia una settimana — un'impostazione che
    // questo modulo non legge, e che farebbe significare allo stesso link due
    // schermate diverse per due lettori. "Prossimi 7 giorni" non decide nulla.
    'window_overdue' => 'In ritardo',
    'window_today' => 'Oggi',
    'window_next_week' => 'Prossimi 7 giorni',
    'window_next_month' => 'Prossimi 30 giorni',
    'window_last_week' => 'Ultimi 7 giorni',
    'window_last_month' => 'Ultimi 30 giorni',
    'window_dated' => 'Con scadenza',
    'window_undated' => 'Senza scadenza',
    'window_finished' => 'Completati',
    'window_unfinished' => 'Non completati',
    'sort_creator' => 'Creato da',
    'sort_label' => 'Etichetta',
    'sort_created' => 'Creazione',
    'sort_modified' => 'Ultima modifica',
    'sort_completed' => 'Completamento',
    'sort_space' => 'Spazio',
    'sort_workspace' => 'Area di lavoro',
    'sort_dir_creator_asc' => 'Dalla A alla Z',
    'sort_dir_creator_desc' => 'Dalla Z alla A',
    'sort_dir_label_asc' => 'Dalla A alla Z',
    'sort_dir_label_desc' => 'Dalla Z alla A',
    // ⚠️ PRIMA I PIÙ RECENTI è la direzione naturale di tutti e tre i
    // timestamp, la stessa inversione che porta la priorità: "modificato di
    // recente" è il motivo per cui si ordina così, e un ordinamento il cui
    // valore predefinito è il verso inutile è un ordinamento che tutti
    // invertono prima di leggerlo.
    'sort_dir_created_asc' => 'Prima i più recenti',
    'sort_dir_created_desc' => 'Prima i più vecchi',
    'sort_dir_modified_asc' => 'Prima i più recenti',
    'sort_dir_modified_desc' => 'Prima i più vecchi',
    'sort_dir_completed_asc' => 'Prima i più recenti',
    'sort_dir_completed_desc' => 'Prima i più vecchi',
    'sort_dir_space_asc' => 'Dalla A alla Z',
    'sort_dir_space_desc' => 'Dalla Z alla A',
    'sort_dir_workspace_asc' => 'Dalla A alla Z',
    'sort_dir_workspace_desc' => 'Dalla Z alla A',
    // ⚠️ UN CAMPO PERSONALIZZATO DICE LA DIREZIONE IN BASE AL TIPO, perché non
    // esiste una sola frase vera per un numero, una data e una casella da
    // spuntare. Il selettore legge il tipo dalla definizione — vedi
    // app.partials.sort-menu.
    'sort_dir_field_text_asc' => 'Dalla A alla Z',
    'sort_dir_field_text_desc' => 'Dalla Z alla A',
    'sort_dir_field_select_asc' => 'Dalla A alla Z',
    'sort_dir_field_select_desc' => 'Dalla Z alla A',
    'sort_dir_field_number_asc' => 'Dal più basso',
    'sort_dir_field_number_desc' => 'Dal più alto',
    'sort_dir_field_date_asc' => 'Prima le più vicine',
    'sort_dir_field_date_desc' => 'Prima le più lontane',
    'sort_dir_field_checkbox_asc' => 'Prima i selezionati',
    'sort_dir_field_checkbox_desc' => 'Prima i non selezionati',
    // Che cosa dice il pulsante chiuso: un controllo che non dichiara che cosa
    // sta tenendo è un controllo che mente.
    'sorts_count' => '{1} 1 ordinamento|[2,*] :count ordinamenti',
    'filters_count' => '{1} 1 filtro|[2,*] :count filtri',
    'add_sort' => 'Aggiungi ordinamento',
    'clear_sorts' => 'Togli ordinamento',
    'remove_sort' => 'Togli questo ordinamento',
    'move_sort_up' => 'Sposta su',
    'move_sort_down' => 'Sposta giù',
    // ⚠️ La maniglia dichiara ENTRAMBI i modi, perché li fa entrambi: il
    // puntatore la trascina e le frecce la spostano di un posto.
    'reorder_sort' => 'Trascina per riordinare, oppure usa le frecce',
    'sorted_no_drag' => 'Ordinato per :order: niente si può trascinare. Togli ogni ordinamento per riorganizzare.',

    // Raggruppamento: sotto quale INTESTAZIONE sta ogni riga, che è una
    // domanda diversa dall'ordine in cui le righe stanno sotto di essa.
    //
    // ⚠️ 'group_section' NON È UN RAGGRUPPAMENTO. È l'organizzazione della
    // spazio stesso — righe di `task_sections`, che si rinominano, si
    // riordinano e accolgono le attività trascinate — mentre ogni altra chiave
    // qui è un gruppo ricavato dalle righe a schermo. Per questo apre l'elenco,
    // e per questo scegliere qualsiasi altra spegne il trascinamento;
    // 'grouped_no_drag' è ciò che lo dice.
    'group' => 'Raggruppa',
    'group_section' => 'Sezione',
    'group_due' => 'Scadenza',
    'group_assignee' => 'Assegnatario',
    'group_priority' => 'Priorità',
    'group_creator' => 'Creata da',
    'group_created' => 'Data di creazione',
    'group_modified' => 'Ultima modifica',
    'group_completed' => 'Data di completamento',
    'group_label' => 'Etichetta',
    'group_space' => 'Spazio',
    'grouped_by' => 'Raggruppato per :name',
    'clear_grouping' => 'Torna alle sezioni',
    'grouped_no_drag' => 'Raggruppato per :name: niente si può trascinare. Raggruppa per sezione per riorganizzare.',
    'group_yesterday' => 'Ieri',
    'group_older' => 'Prima',
    'group_later' => 'Più avanti',
    'group_no_space' => 'Nessuno spazio',
    'priority_none' => 'Senza priorità',

    'hide_completed' => 'Nascondi completate',
    'completed_last' => 'Completate in fondo',

    // ---- I chip rapidi del pannello filtri: le cinque domande con cui si
    // arriva, una pressione ciascuna invece di un select e Applica.
    'completion_status' => 'Stato di completamento',
    'quick_filters' => 'Filtri rapidi',
    'quick_incomplete' => 'Attività da fare',
    'quick_completed' => 'Attività completate',
    'quick_mine' => 'Solo le mie',
    'quick_on' => 'attivo',
    'add_filter' => 'Aggiungi filtro',
    'remove_filter' => 'Rimuovi questo filtro',
    'no_more_filters' => 'Tutti i filtri sono già nel pannello.',

    'sort_a_z' => 'Dalla A alla Z',

    'sort_z_a' => 'Dalla Z alla A',

    'sort_oldest' => 'Dal più vecchio al più recente',

    'sort_newest' => 'Dal più recente al più vecchio',
    'clear_filters' => 'Azzera',
    'apply' => 'Applica',

    // Impostazioni dello spazio
    'add' => 'Aggiungi',
    'role' => 'Ruolo',
    'colour' => 'Colore',
    'move_up' => 'Sposta su',
    'move_down' => 'Sposta giù',
    'sections_hint' => 'Le sezioni sono le colonne della board e i titoli dell\'elenco: le stesse righe, due viste.',
    'no_sections' => 'Ancora nessuna sezione. Tutto resta in Nessuna sezione finché non ne aggiungi una.',
    'toggle_done_section' => 'Completa le attività trascinate qui',
    'delete_section_hint' => 'Elimina — le sue attività passano a Nessuna sezione',
    'dependencies' => 'Dipendenze',
    'blocked_by' => 'Bloccato da',
    'blocked_by_hint' => 'Questo task aspetta questi: completali prima.',
    'blocked_by_none' => 'Non lo sta bloccando nulla.',
    'blocked_by_add' => 'Aggiungi qualcosa che deve aspettare…',
    'blocked_by_capped' => 'Sono elencati solo i primi 200 task di questo spazio. Scrivi per cercare tra questi.',
    'blocking' => 'Blocca',
    'blocking_hint' => 'Questi task aspettano questo: completalo e possono partire.',
    'blocked_flag' => 'Bloccato da :count task non completato|Bloccato da :count task non completati',
    'labels' => 'Etichette',
    'label' => 'Etichetta',
    'labels_hint' => 'Le etichette appartengono a questo spazio. Scegli un nome o un colore per cambiarlo: si aggiorna su ogni task che la porta.',
    'no_labels' => 'Ancora nessuna etichetta.',
    'new_label' => 'Nuova etichetta',
    'no_space_members' => 'Nessuno ha un ruolo diretto qui.',
    'no_team_grants' => 'Nessun team ha accesso qui.',
    'add_team' => 'Aggiungi un team…',
    'revoke_team' => 'Revoca l\'accesso di questo team',
    'last_owner_locked' => 'Uno spazio mantiene il suo proprietario. Nomina prima un altro proprietario.',

    'personal_space_already_in_rail' => 'Il tuo spazio è già nella barra laterale, sopra quelli fissati.',

    'scope_all' => 'Tutte le attività',
    'scope_assigned' => 'Assegnate a me',
    'scope_personal' => 'Attività personali',

    // Calendar feeds — gli indirizzi a cui un calendario esterno si abbona.
    'calendar_feeds' => 'Feed calendario',
    // ⚠️ La scheda si chiama "Calendari" e il percorso resta
    // /account/calendar-feeds: la pagina era una cosa e ora ne contiene
    // tre, ma il percorso e nei segnalibri e in tre nomi di rotta.
    'calendars' => 'Calendari',
    'calendars_dateline' => 'Il tuo lavoro e la tua settimana, in entrambe le direzioni',
    'feed_dateline' => 'Il tuo lavoro, nel calendario che usi già',
    'feed_intro' => 'Abbonati ai tuoi task in Google Calendar, Apple Calendar, Outlook o in qualsiasi altra applicazione che legga iCalendar. Compaiono solo i task con una data: un calendario non ha dove disegnare gli altri.',
    'feed_security_note' => 'Chiunque abbia uno di questi indirizzi può leggere i task che contiene senza accedere. Trattalo come una password: non incollarlo in un documento condiviso e, se lo fai, rigeneralo.',
    'feed_new' => 'Nuovo feed',
    'feed_create' => 'Crea feed',
    'feed_name_label' => 'Nome',
    'feed_name_hint' => 'Come lo chiamerà la tua applicazione calendario.',
    'feed_kind_label' => 'Cosa contiene',
    'feed_kind_mine' => 'I miei task',
    'feed_kind_space' => 'Uno spazio',
    'feed_scope_label' => 'Quali dei tuoi task',
    'feed_scope_all' => 'Tutto quello che hai in carico',
    'feed_scope_assigned' => 'Assegnati a te',
    'feed_scope_personal' => 'Sul tuo spazio',
    'feed_space_label' => 'Spazio',
    'feed_include_completed' => 'Includi i task completati',
    'feed_include_completed_hint' => 'Disattivo per impostazione predefinita: un calendario è quello che hai davanti. Attivo, arriva fino a :days giorni indietro.',
    'feed_include_time_blocks' => 'Includi le mie fasce',
    'feed_include_time_blocks_hint' => 'Le ore che ti sei riservato, solo le tue, disegnate all\'orario e alla durata reali. A differenza dei task escono come tempo occupato, quindi chi controlla la tua disponibilità vede che quelle ore sono prese.',
    'feed_address' => 'Indirizzo',
    'feed_copy' => 'Copia indirizzo',
    'feed_copied' => 'Indirizzo copiato',
    'feed_subscribe' => 'Abbonati',
    'feed_subscribe_hint' => 'Apre la tua applicazione calendario con questo indirizzo.',
    'feed_google' => 'Aggiungi a Google Calendar',
    'feed_regenerate' => 'Rigenera',
    'feed_regenerate_hint' => 'Crea un nuovo indirizzo. Ogni calendario abbonato al precedente smette di aggiornarsi.',
    'feed_revoke' => 'Revoca',
    'feed_revoke_confirm' => 'Revocare questo feed? Ogni calendario abbonato smette di aggiornarsi e l\'indirizzo non si può recuperare.',
    'feed_last_used' => 'Ultimo scaricamento :when',
    'feed_never_used' => 'Mai scaricato',
    'feed_of_space' => 'Spazio: :name',
    'feed_completed_on' => 'task completati inclusi',
    'feed_blocks_on' => 'fasce incluse',
    'feed_empty' => 'Nessun feed. Creane uno e i tuoi task compaiono nel calendario che tieni già aperto.',
    'feed_limit_reached' => 'Hai il numero massimo di feed per account (:max). Revocane uno per crearne un altro.',
    'feed_created' => 'Feed creato. Copia l\'indirizzo nella tua applicazione calendario.',
    'feed_create_failed' => 'Non è stato possibile creare il feed.',
    'feed_saved' => 'Feed salvato',
    'feed_regenerated' => 'Nuovo indirizzo generato. Il precedente non funziona più.',
    'feed_revoked' => 'Feed revocato',
    'feed_not_found' => 'Questo feed non esiste più.',
    'feed_invalid' => 'Alcuni dati non sono leggibili. Non è stato creato nulla.',
    'feed_name_invalid' => 'Il nome di un feed può avere al massimo :max caratteri.',
    'feed_default_mine_name' => 'I miei task',
    'feed_default_space_name' => 'Task',
    'ics_due_at' => 'Scadenza alle :time',
    'ics_space' => 'Spazio: :name',

    // Google Calendar - gli eventi che questo modulo LEGGE, al contrario dei
    // feed qui sopra, che sono cio che scrive. Le due direzioni stanno su una
    // sola scheda, perche chi cerca "calendario" le vuole entrambe.
    // ⚠️ OGNI STRINGA QUI DEVE LASCIAR CHIARO CHE NULLA VIENE RISCRITTO. Il
    // permesso concesso e di sola lettura, e chi credesse il contrario
    // modificherebbe una riunione qui aspettandosi che Google se ne accorga.
    'google_calendar' => 'Google Calendar',
    'google_dateline' => 'I tuoi impegni, accanto alle tue scadenze',
    'google_intro' => 'Collega un account Google e i suoi eventi vengono disegnati su I miei task, accanto al lavoro in scadenza quel giorno. Puoi collegarne fino a :count — quello di lavoro, quello personale, quello di un cliente — e viene disegnato ogni calendario che spunti. Sola lettura: nulla di quello che fai qui cambia qualcosa su Google.',
    'google_not_configured' => ':app non ha ancora un client Google configurato, quindi nessun account può essere collegato. Imposta GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET nell’ambiente.',
    'google_connect' => 'Collega Google Calendar',
    'google_add_account' => 'Collega un altro account Google',
    'google_accounts_full' => 'Sono collegati tutti e :count gli account Google. Scollegane uno prima di aggiungerne un altro.',
    'google_reconnect' => 'Ricollega',
    'google_disconnect' => 'Scollega',
    'google_disconnect_confirm' => 'Scollegare questo account Google? I suoi eventi spariscono dal calendario qui; gli altri account restano esattamente come sono. Su Google non viene toccato nulla.',
    'google_connected_as' => 'Collegato come :email',
    'google_connected' => 'Google Calendar collegato.',
    'google_connected_named' => ':email è collegata.',
    'google_disconnected' => 'Google Calendar scollegato.',
    'google_disconnected_named' => ':email è scollegata. I suoi eventi non sono più nel calendario qui.',
    'google_connect_failed' => 'Non è stato possibile collegare quell\'account Google.',
    'google_state_mismatch' => 'Non è stato possibile verificare quell\'accesso, quindi non è stato collegato nulla. Ricomincia da questa pagina.',
    // The phone's own calendars, read on the device (dev-docs/2026-09-25-phone-device-calendars.md).
    'phone_calendars_title' => 'Calendari del telefono',
    'phone_calendars_dateline' => 'Gli eventi di questo telefono, accanto ai tuoi task',
    'phone_calendars_offer' => 'Mostra qui i calendari del telefono',
    'phone_calendars_show' => 'Mostra',
    'phone_calendars_dismiss' => 'Non mostrare',
    'phone_calendars_error' => 'Impossibile leggere i calendari',
    'phone_calendars_off' => 'L\'accesso al calendario è disattivato',
    'phone_calendars_allow' => 'Consenti',
    'phone_calendars_open_settings' => 'Apri Impostazioni',
    'phone_calendars_switch' => 'Mostra i calendari del telefono',
    'phone_calendars_home' => 'Mostra nella Home',
    'phone_calendars_privacy' => 'Gli eventi restano su questo telefono. :app non li invia né li modifica mai.',
    'phone_calendars_all_hidden' => 'Tutti i calendari sono nascosti, quindi non viene mostrato nessun evento.',
    'calendar_day_items' => '{0} Nessun elemento|{1} 1 elemento|[2,*] :count elementi',
    'google_refresh' => 'Aggiorna ora',
    'google_refreshed' => 'Aggiornato. :count eventi in cache.',
    'google_refreshed_named' => ':email aggiornata. :count eventi in cache.',
    'google_refresh_failed' => 'Non è stato possibile aggiornare quegli eventi.',
    'google_refresh_throttled' => 'Appena aggiornato. Riprova tra un minuto.',
    'google_last_synced' => 'Ultimo aggiornamento :when',
    'google_never_synced' => 'Non ancora aggiornato',
    'google_auto_note' => 'Gli eventi si aggiornano da soli ogni quindici minuti.',
    'google_reconnect_needed' => 'Questo account va ricollegato prima di poter aggiornare i suoi eventi.',
    'google_calendars_label' => 'Calendari da disegnare',
    'google_calendars_hint' => 'Compaiono su I miei task solo quelli spuntati, di tutti gli account che hai collegato. Togliendo la spunta i suoi eventi spariscono subito.',
    'google_calendars_save' => 'Salva calendari',
    'google_calendars_saved' => 'Calendari salvati.',
    'google_calendar_primary' => 'calendario principale',
    'google_revoke_note' => 'Lo scollegamento cancella la copia dell\'accesso conservata da questa applicazione. Per revocare il permesso stesso, rimuovi :app dalle impostazioni del tuo account Google.',
    'google_event' => 'Evento di Google Calendar',
    'google_event_untitled' => '(Occupato)',
    'google_event_gone' => 'Questa riunione non è sul tuo calendario.',

    // Fasce orarie - il piano personale sull'orologio, disegnato sull'agenda
    // del giorno accanto a scadenze e riunioni. Vedi
    // dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md, "The word
    // (decided)": la collisione ha deciso la parola per ogni lingua, e la
    // chiave interna resta time_block_* ovunque.
    'time_block' => 'Fascia',
    // Un task collegato a una fascia che il proprietario non può più vedere.
    // Non c'è nulla da cancellare - il titolo non è mai stato salvato sulla
    // fascia - quindi questa riga viene disegnata al suo posto, senza link.
    'time_block_task_unavailable' => 'Un task che non puoi più aprire',
    // L'aria-label sul segno di spunta di una fascia completata - lo stato
    // completato di una fascia non ha altro nel markup che uno screen reader
    // legga come "completata".
    'time_block_done' => 'Completata',
    // ---- cosa rifiuta TaskTimeBlockService, a parole.
    //
    // ⚠️ LE FRASI DEL SERVIZIO, e arrivano al lettore TALI E QUALI: il
    // controller mette `$e->getMessage()` nel campo `error` del 422 e un
    // avviso disegna quella stringa — compito di agenda.js finché non è stato
    // cancellato (round 3, `697834c1`), ora di `ClockHost.tsx`
    // (`flash(result.error ?? …)`). Erano in inglese finche
    // la fase 4 non ha dato loro un'interfaccia; il modulo gira in italiano su
    // due istanze su tre, e un rifiuto che nessuno legge e un rifiuto su cui
    // nessuno puo agire.
    //
    // ⚠️ I NOMI DEI CAMPI RESTANO IN INGLESE. `"block_date"` e la chiave che
    // il chiamante ha inviato, non una parola scelta dal modulo: tradurla
    // nominerebbe un campo che nessun payload ha.
    'time_block_err_required' => '":field" è obbligatorio.',
    'time_block_err_whole' => '":field" deve essere un numero intero.',
    'time_block_err_title' => '"title" deve essere testo.',
    'time_block_err_one_of' => 'Una fascia richiede o un task o un titolo, non entrambi e non nessuno dei due.',
    'time_block_err_date' => '"block_date" deve essere una data reale, in forma Y-m-d.',
    'time_block_err_start' => '"start_time" deve essere H:i, a passi di :step minuti.',
    'time_block_err_duration' => '"duration_minutes" deve essere da :min a :max, a passi di :step minuti.',
    'time_block_err_midnight' => 'Una fascia non può attraversare la mezzanotte. Accorciala, o falla iniziare più tardi.',

    // Ripetere una fascia - "Lavoro profondo, dal lunedì al venerdì 9-11".
    // Fase A1 di
    // dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md.
    //
    // ⚠️ LO STESSO PATTO DEI RIFIUTI QUI SOPRA. Il controller mette
    // getMessage() direttamente nel campo `error` di un 422 e il browser lo
    // disegna in un toast: sono frasi che un lettore vede, non righe di log - e
    // i nomi dei campi restano in inglese per la ragione della fascia stessa.
    //
    // ⚠️ "FASCIA", MAI "BLOCCO". L'italiano spende gia' *blocco* tre volte
    // (Bloccato, la copia delle dipendenze, il "Blocco di codice"
    // dell'editor).
    'time_block_recur_err_frequency' => 'Una ripetizione richiede una frequenza: :list.',
    'time_block_recur_err_interval' => '"interval" deve essere un numero intero.',
    'time_block_recur_err_weekdays' => '"weekdays" deve essere numeri di giorno ISO separati da virgole, come "1,4".',
    'time_block_recur_err_weekdays_weekly' => 'I giorni della settimana si possono scegliere solo per una ripetizione settimanale.',
    'time_block_recur_err_ends_on' => '"ends_on" deve essere una data reale, in forma Y-m-d.',
    'time_block_recur_err_ends_past' => 'Una data di fine deve essere successiva a oggi, altrimenti non resta nulla da ripetere.',
    'time_block_recur_err_already' => 'Questa fascia si ripete già. Modifica la sua ripetizione invece di aggiungerne una seconda.',
    'time_block_recur_err_detached_live' => 'Hai spostato o ridimensionato questa fascia togliendola da una ripetizione ancora attiva. Interrompi prima quella ripetizione, oppure crea una nuova fascia da ripetere.',

    // I due estremi della settimana - fase W1 di
    // dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md. La PRIMA
    // delle due cose che TaskWeekCloseService rifiuta, e copre entrambi i modi
    // di sbagliare la chiave perché sono lo stesso errore: una settimana si
    // chiama con il lunedì da cui parte, altrimenti non è una chiave. Quasi
    // tutto il resto il servizio se lo sistema da solo - una nota o un proposito
    // troppo lunghi vengono tagliati, una riga vuota viene ignorata, un sesto
    // proposito resta fuori - perché perdere il lunedì che qualcuno ha passato a
    // scrivere tre frasi sarebbe lo scambio peggiore di tutta la funzione.
    'week_close_err_monday' => 'Una settimana si chiama con il lunedì da cui parte: una data reale, in forma Y-m-d, e di lunedì.',
    // E la seconda: un lunedì che lunedì lo è davvero, ma di una settimana di
    // cui questo pianificatore non parla. Una frase sola per entrambe le
    // direzioni, con il patto della chiave qui sopra - troppo indietro e troppo
    // avanti sono lo stesso errore. Vedi TaskWeekCloseService::assertWeekInReach():
    // è una questione di costo prima ancora che di regola, perché una chiusura
    // scritta molto nel passato costa a ogni lettura successiva della serie uno
    // spostamento di data per ogni settimana da lì a oggi.
    'week_close_err_window' => 'Quella settimana è troppo lontana da questa per pianificarla o chiuderla.',
    // ⚠️ L'UNICO CONTROLLO DI FORMA CHE FA IL CONTROLLER, fase W2, e serve
    // perché una lista VUOTA vuole dire qualcosa: è così che si tolgono i
    // propositi. Leggere un `titles` malformato come "nessuna riga"
    // cancellerebbe la settimana di qualcuno su una richiesta che il pannello
    // non sa nemmeno produrre.
    'week_open_err_titles' => 'I propositi della settimana arrivano come elenco di righe.',
    // ⚠️ PARLA DELL'ISTANZA, NON DI QUELLO CHE HA SCRITTO CHI LEGGE, ed è questo
    // a renderla diversa da tutti gli altri rifiuti. Un deploy mette il codice
    // prima delle migrazioni, quindi per la durata di uno c'è un pianificatore
    // disegnato su tabelle che ancora non esistono; le letture non disegnano
    // niente, e una SCRITTURA deve dirlo invece di arrivare come un 500 del
    // framework senza nessuna frase dentro. Tutte e tre le scritture rispondono
    // così.
    'week_close_err_ledger' => 'Il registro della settimana non è ancora pronto: non è stato salvato niente. Di solito si risolve in un minuto o due.',

    // I due pannelli - fase W2. Il lunedì scrivi a cosa serve la settimana; il
    // venerdì la guardi con quelle righe davanti e la chiudi come si chiude una
    // giornata.
    //
    // ⚠️ LA PAROLA "PROPOSITO" NON COMPARE MAI A SCHERMO. Le tabelle e il
    // codice li chiamano propositi; a chi legge si chiede a cosa SERVE la
    // settimana, che è la domanda a cui una persona risponde davvero il lunedì
    // mattina.
    'week_open_button' => 'A cosa serve questa settimana',
    'week_open_title' => 'A cosa serve questa settimana',
    'week_open_lead' => 'Fino a cinque righe, con parole tue. Si possono cambiare per tutta la settimana: è un segnalibro, non un lucchetto.',
    // ⚠️ OGNI CASELLA HA IL SUO NUMERO PER CHI LEGGE CON UNO SCREEN READER E
    // PER NESSUN ALTRO. Cinque caselle identiche sotto una sola etichetta sono
    // cinque campi senza nome per chi ascolta la pagina; il numero è l'unico
    // modo onesto di distinguerle, e sta in `uk-hidden-visually`.
    'week_open_label' => 'Riga :n',
    'week_open_move_up' => 'Sposta la riga :n in su',
    'week_open_move_down' => 'Sposta la riga :n in giù',
    'week_open_placeholder' => 'A cosa serve questa settimana?',
    // ⚠️ LE PAROLE DEL PALLINO, CHE NESSUNO VEDE MAI - la regola di
    // `day_close_nudge`: un pallino disegnato da uno pseudo-elemento CSS non
    // dice niente a uno screen reader, quindi il motivo per cui c'è viaggia
    // dentro il pulsante.
    'week_open_nudge' => 'Per questa settimana non c\'è ancora niente scritto.',
    // La riga silenziosa sopra il piatto. ⚠️ UNA CHIAVE E UN CONTEGGIO, non un
    // elenco: la riga è la PRIMA frase e quante altre ce ne sono, perché il
    // piatto resta il protagonista e il pannello è la vista completa.
    //
    // ⚠️ ":count in più" E NON "altre :count": "in più" è invariabile, quindi la
    // frase regge sia che si parli di righe sia che si parli di propositi.
    'week_line_more' => ':title · e :count in più',
    'week_line_label' => 'A cosa serve questa settimana',
    'home_priority_label' => 'Priorità di oggi',
    'home_priority_empty' => 'Imposta la priorità di oggi',
    'home_priority_placeholder' => 'Una frase: ciò che fa contare la giornata',
    'home_priority_unlink' => 'Scollega l\'attività',
    'home_priority_err_title' => 'Scrivi la priorità come testo.',

    'week_close_button' => 'Chiudi la settimana',
    'week_close_title' => 'Chiudi la settimana',
    'week_close_lead' => 'A cosa serviva la settimana, e cosa ne è stato. Qui non succede niente da solo.',
    'week_close_intentions_title' => 'A cosa serviva la settimana',
    'week_close_days_title' => 'I giorni',
    // L'obiettivo numerico, per chi si fa misurare. ⚠️ LO STATO DI TaskGoals,
    // mai un secondo conteggio: la frase è costruita sul numero che la card dei
    // riconoscimenti in home già disegna. Per chi ha spento gli obiettivi non
    // compare affatto - ha chiesto di non essere misurato, e il bilancio della
    // settimana è l'ultimo posto dove fare un'eccezione.
    //
    // ⚠️ SENZA PARTICIPI, di proposito: "finite" o "finiti" dipenderebbe da come
    // si chiamano le cose contate, e qui non si nominano affatto.
    'week_close_goal' => ':done su :goal, il tuo obiettivo settimanale',
    'week_close_note_label' => 'Una riga sulla settimana',
    'week_close_note_placeholder' => 'Qualcosa che vale la pena ricordare.',
    'week_close_confirm' => 'Chiudi la settimana',
    'week_close_empty' => 'Per questa settimana non c\'è niente scritto. Puoi comunque chiuderla.',
    // ⚠️ SCRITTA DAL SERVER, dove la gemella della giornata è del browser.
    // `day_close_closed_at` riceve un orario, e `HH:MM` si ritaglia da un
    // timestamp con una regex in qualsiasi lingua; una SETTIMANA si chiude in un
    // GIORNO, e una data scritta nel browser è una data scritta nella lingua che
    // il browser ha deciso. Quindi la data arriva già composta, con
    // `translatedFormat()`, e questa chiave sta al primo livello e non nel
    // blocco `js`.
    //
    // ⚠️ SENZA ARTICOLO: `:when` arriva già come "ven 4 set", e "Chiusa il ven 4
    // set" è un articolo di troppo davanti a un giorno della settimana.
    'week_close_closed_at' => 'Chiusa :when.',
    // ⚠️ CONSTATA, NON ACCUSA. "non l'hai ancora chiusa" mette il dito addosso a
    // chi legge per una cosa che il modulo ha deciso di non rinfacciare; il
    // fatto basta, ed è la regola che tutte le righe silenziose di questa
    // funzione seguono.
    'week_close_nudge' => 'La settimana di lavoro è finita e non è ancora chiusa.',
    // Il secondo modo di aprire il pannello di chiusura - quello puntato sulla
    // settimana SCORSA, offerto per tutta questa settimana finché quella resta
    // aperta.
    //
    // ⚠️ DICE QUALE SETTIMANA CHIUDEREBBE, ed è tutto il motivo per cui è una
    // chiave a sé e non `week_close_button` disegnato due volte: due pulsanti
    // con scritto "Chiudi la settimana" uno accanto all'altro sarebbero una
    // scelta impossibile da fare.
    'week_close_last_button' => 'Chiudi la settimana scorsa',
    // ⚠️ LE PAROLE DEL PALLINO, che nessuno vede mai - la regola di
    // `week_close_nudge`.
    'week_close_last_nudge' => 'La settimana scorsa non è stata chiusa.',
    // ⚠️ CONSTATA, NON ORDINA - la regola di `home_today_unclosed`, e una
    // settimana di memoria. Non "chiudi la settimana scorsa": quello è il
    // pulsante del pianificatore a cui questa riga manda, e una card non è un
    // comando.
    'home_week_unclosed' => 'La settimana scorsa non è stata chiusa',

    // Chiudere la giornata - il rituale di fine giornata, fase S1 di
    // dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md. Per ora un
    // solo rifiuto, con lo stesso patto dei rifiuti delle fasce qui sopra: il
    // controller mette getMessage() direttamente nel campo `error` di un 422 e
    // il browser lo disegna in un avviso.
    'day_close_err_day' => 'La giornata da chiudere deve essere una data reale, in forma Y-m-d.',
    // ⚠️ NON È UN ERRORE, E LE PAROLE LO DICONO. Che domani sia pieno è un
    // fatto sulla settimana di chi legge; il pannello lo scrive sulla riga e
    // non in un avviso rosso, e il task resta esattamente dov'era.
    'day_close_err_no_gap' => 'Domani non ha più tempo libero per questo. Non è stato cambiato nulla.',
    'day_close_err_planned_already' => 'Questa ha già tutto il suo tempo riservato. Le risposte oneste ora sono Fatto o Lascia andare.',

    // Il pannello di fine giornata - fase S2. Un gesto solo alla fine della
    // giornata: guardare cosa era in programma, decidere cosa ne è stato di
    // ogni pezzo, chiudere.
    //
    // ⚠️ "CHIUDERE" E NON "FINIRE". Chiudere una giornata è qualcosa che una
    // persona fa; finire è quello che fa l'orologio, che ci sia o no. Tutta la
    // funzione sta in questa differenza.
    'day_close_button' => 'Chiudi la giornata',
    'day_close_title' => 'Chiudi la giornata',
    'day_close_lead' => 'A cosa serviva oggi, e cosa ne è stato. Qui non succede niente da solo.',
    'day_close_done_title' => 'Finito oggi',
    'day_close_unfinished_title' => 'In programma, ancora aperto',
    // ⚠️ QUELLO CHE LA QUERY MISURA DAVVERO, e fino a T3 diceva altro. Questa
    // lista è "in scadenza oggi, senza blocco, non finito" — non ha mai chiesto
    // se il lavoro fosse stato TOCCATO — quindi "mai toccato" era un'afferma-
    // zione che i fatti potevano smentire, e la smentivano appena una riga qui
    // sotto diceva "40min di lavoro registrato".
    'day_close_unreached_title' => 'In scadenza oggi, senza tempo riservato',
    'day_close_note_label' => 'Una riga su oggi',
    'day_close_note_placeholder' => 'Qualcosa che vale la pena ricordare.',
    'day_close_confirm' => 'Chiudi la giornata',
    // I due sottotitoli sotto "Finito oggi" e la frase per una giornata senza
    // niente da decidere. ⚠️ DI BLADE, NON DEL BROWSER, come ogni altro pezzo
    // di struttura fissa del pannello: esistono prima che arrivino i fatti e
    // dopo vengono solo mostrati o nascosti.
    'day_close_group_planned' => 'Con del tempo riservato',
    'day_close_group_offplan' => 'Fuori programma',
    'day_close_empty' => 'Niente da decidere. La giornata è tua da chiudere.',
    // La frase che ogni tipo di riga dice di sé, composta sul server perché il
    // browser disegni parole invece di comporle.
    // ⚠️ NESSUN ACCORDO DA SBAGLIARE: ":planned" può essere "30m" come
    // "1h30", e un participio accordato ("riservate") suona corretto con le
    // ore e sbagliato con i minuti. "in agenda" non si accorda con niente.
    'day_close_row_today' => ':planned in programma oggi',
    'day_close_row_left' => ':planned riservate oggi · ne mancano :left',
    'day_close_row_estimate' => 'Stimato :estimate',
    // Quanto è costata davvero la giornata - fase T1 del progetto sul
    // cronometro. Una SECONDA frase accanto a quella del piano, non al posto
    // suo: le ore riservate sono una decisione, quelle registrate un
    // consuntivo, e unirle vorrebbe dire dichiarare un terzo numero che nessuno
    // ha misurato.
    //
    // ⚠️ ANCHE QUI NIENTE ACCORDO DA SBAGLIARE: il participio si accorda con
    // "lavoro", non con ":logged", che può essere "30m" come "1h30".
    //
    // ⚠️ E SI DISEGNA SOLO SE C'È QUALCOSA DA DIRE: una riga senza tempo
    // registrato riceve una stringa vuota, mai "0m".
    'day_close_row_logged' => ':logged di lavoro registrato',
    // Il totale della giornata. ⚠️ NON UNA TERZA CHIAVE `plan_capacity_*`:
    // quelle due stanno nella fascia sopra l'orologio e dicono a cosa serve una
    // giornata mentre la si pianifica. Questo è l'unico posto in cui il modulo
    // dice quanto è costata un'ora.
    'day_close_total_logged' => 'Registrato :amount',
    // ⚠️ CONSTATA, NON ORDINA - la regola di `home_today_unclosed`. Chiudere la
    // giornata NON ferma il cronometro (scrivere minuti che nessuno ha
    // confermato è l'unica cosa che un registro non deve mai fare), quindi la
    // riga dice come stanno le cose e i comandi per fermare o scartare stanno
    // lì accanto.
    'day_close_run_open' => 'Un cronometro è ancora in funzione su :title',

    // ── Il cronometro dove sta la giornata - fase T2 del progetto ─────────
    //
    // ⚠️ QUESTE QUATTRO SONO DI BLADE, e le quattro nel blocco `js` sono del
    // browser. Non è ordine: ogni comando qui lo disegna il server (nascosto, e
    // poi mostrato), così esiste anche su una pagina il cui JavaScript non è
    // mai partito, e le uniche frasi che il browser compone sono le due dello
    // scambio - che il server non può scrivere perché, quando disegna un
    // riquadro, non sa su quale ALTRA attività il cronometro sarà ancora in
    // funzione al momento della pressione.
    //
    // ⚠️ SONO TUTTE ETICHETTE DI UN SIMBOLO. ▶, ■ e ✕ non dicono nulla a uno
    // screen reader, quindi ogni pulsante porta le sue parole in `aria-label` E
    // in `title` - la coppia che il modulo usa già per `row_menu`.
    'run_start' => 'Avvia il cronometro qui',
    'run_stop' => 'Ferma il cronometro',
    'run_discard' => 'Scarta il cronometro',
    // ⚠️ IL NOME DELLA ZONA in cui è disegnato il cronometro in funzione. Non è
    // un titolo che si vede: la riga è un nome, un quadrante e due pulsanti, e
    // senza questa uno screen reader incontra tre frammenti scollegati.
    'run_presence_label' => 'Il cronometro che hai in funzione',

    // ── I tre rifiuti che uno stop può incontrare, a parole ───────────────
    //
    // ⚠️ TUTTI E TRE SONO DEL SERVER, non del browser: sono risposte a una
    // richiesta, non frasi composte da uno script. Nel blocco `js` più sotto
    // resta solo ciò che serve alla domanda dello scambio, che il server
    // davvero non può scrivere.
    //
    // ⚠️ LA SCHEDA VECCHIA. Non viene scritto niente e il cronometro resta in
    // funzione, quindi la frase dice entrambe le cose - un rifiuto che dicesse
    // solo "no" si leggerebbe come un pomeriggio perso.
    'run_stop_moved' => 'Non è questo il cronometro in funzione adesso. Non è stato scritto niente e il cronometro va ancora: ricarica la pagina e riprova.',
    // ⚠️ E QUESTA INDICA LA VIA D'USCITA, che è il motivo per cui esiste. Un
    // cronometro su un task cestinato non ha dove atterrare, quindi fermarlo non
    // potrà mai riuscire; senza la seconda frase chi legge continua a premere un
    // pulsante che non funzionerà mai, senza sapere che può scartarlo.
    'run_stop_task_gone' => 'Questo task è stato eliminato, quindi questi minuti non hanno dove atterrare. Scarta il cronometro.',
    // ⚠️ UNA SOLA FRASE PER TRE CASI - il blocco di qualcun altro, un blocco che
    // non c'è mai stato e un blocco su un altro lavoro. Distinguerli direbbe a
    // chi chiama quali id esistono, che è la regola del 404 stesso.
    'run_stop_block_unknown' => 'Quell\'ora pianificata non è tua, oppure non è il lavoro su cui andava questo cronometro. Non è stato scritto niente e il cronometro va ancora.',

    // ── I due rifiuti che una pausa o una ripresa possono incontrare ───────
    'run_pause_already_paused' => 'Questo cronometro è già in pausa.',
    'run_resume_not_paused' => 'Questo cronometro non è in pausa.',

    // I due richiami - fase S3.
    //
    // ⚠️ IL PRIMO È IL TESTO DEL PUNTINO, in `uk-hidden-visually` dentro il
    // pulsante: un puntino disegnato da uno pseudo-elemento CSS non dice niente
    // a uno screen reader, quindi il motivo per cui c'è viene scritto e letto
    // insieme al nome del pulsante.
    'day_close_nudge' => 'La giornata di lavoro è finita e questa non è ancora chiusa.',
    // ⚠️ E IL SECONDO CONSTATA, non ordina. Non "chiudi ieri" (niente può
    // farlo: il pannello è quello di oggi) e non "te ne sei dimenticato": un
    // solo giorno di memoria, detto una volta sola.
    'home_today_unclosed' => 'Ieri non è stata chiusa',

    // Il pianificatore - /tasks/plan, fase 5 del progetto delle fasce. Cosa
    // aspetta a sinistra, l'orologio di un giorno a destra, e trascinare
    // dall'uno all'altro RISERVA DEL TEMPO invece di spostare una scadenza.
    //
    // ⚠️ QUI NON SI USA MAI "BLOCCO" DA SOLO - la regola della parola decisa:
    // "bloccato/bloccante" appartiene già alle dipendenze e agli stati. La
    // pagina parla di ore, non dell'oggetto: "riservare del tempo" è quello
    // che direbbe chi sta pianificando una mattinata.
    'plan_title' => 'Pianifica la giornata',
    'plan_lead' => 'Riserva del tempo per ciò che ti aspetta. Le scadenze restano dove sono.',
    'plan_backlog' => 'In attesa',
    'plan_jump' => 'Vai a un giorno',
    'plan_jump_go' => 'Vai',
    'plan_group_all' => 'Tutte le attività',
    'plan_group_overdue' => 'In ritardo',
    'plan_group_today' => 'In scadenza oggi',
    'plan_group_week' => 'Prossimi 7 giorni',
    'plan_group_undated' => 'Senza data',
    'plan_group_empty' => 'Qui non c\'è nulla.',
    'plan_filter_label' => 'Restringi quello che aspetta',
    'plan_filter_placeholder' => 'Attività o spazio…',
    'plan_filter_clear' => 'Mostra di nuovo tutto',
    'plan_filter_none' => 'Qui non corrisponde niente.',
    'plan_week_nav' => 'I giorni di questa settimana',
    // La striscia parte da oggi: i giorni già passati restano ripiegati, e
    // questo è il modo di riaprirli. ⚠️ UNA SOLA ETICHETTA PER I DUE STATI -
    // nomina una MODALITÀ, e a dire se è attiva ci pensano `aria-pressed` e il
    // bordo acceso. Il tetto della fascia "tutto il giorno" è un altro caso:
    // "+2 altri" e "Mostra meno" sono due frasi su due stati diversi.
    'plan_week_full' => 'Tutta la settimana',
    'plan_more' => 'Altro',
    'plan_more_nudge' => 'Qualcosa in questo menu ti aspetta.',
    'plan_more_week' => 'Settimana',
    'plan_more_view' => 'Vista',
    // ⚠️ DICE CHE LA SCADENZA NON SI SPOSTA, perché è l'unica cosa che chi
    // conosce il calendario di questo modulo darebbe per scontata.
    'plan_drag_hint' => 'Trascina una riga sull\'orologio per riservarle del tempo. La scadenza non si sposta.',
    // ⚠️ `plan_grip` STAVA QUI ED È SPARITA CON LA MANIGLIA CHE NOMINAVA.
    // Adesso si trascina l'intera riga e la tastiera passa dai ⋯, quindi la
    // frase che doveva spiegare che Invio faceva qualcosa e il clic no non ha
    // più niente da spiegare. I ⋯ dicono `row_menu`, come ovunque nel modulo,
    // e la voce del loro menu è `plan_menu_next_slot`, nel blocco `js`.
    // Il tetto della fascia "Tutto il giorno", solo sul planner - fase P. Si
    // disegnano due impegni di giornata e il resto sta dietro a questo.
    // ⚠️ CHIAVE PROPRIA, non `home_today_plan_more` riusata: quella è il link
    // con cui la scheda "Oggi" porta A questa pagina, e una parola condivisa
    // fra un link che porta via e un interruttore che apre sul posto sarebbe
    // un solo nome per due comportamenti.
    'plan_allday_more' => '+:count altro|+:count altri',
    'plan_allday_less' => 'Mostra meno',
    'plan_planned_of' => ':planned di :estimate pianificati',
    'plan_planned_only' => ':planned pianificati',
    'plan_planned_elsewhere' => 'Tempo riservato il :day',
    'plan_slot_none' => 'Non resta nessuno spazio libero in questa giornata. Trascina la riga sulla griglia oraria per pianificare sopra qualcosa.',
    'plan_at_go' => 'Metti da parte questo tempo',
    // I tre numeri dell'intestazione. ⚠️ QUELLO LIBERO È RIFERITO ALLA FINE
    // DELLA FASCIA DISEGNATA ed è mostrato solo su oggi - vedi
    // App\Services\Tasks\PlannerWeek: "libero oggi" su una cornice 08-20
    // sovrastima la giornata di chi lavora part-time, e un numero gonfiato
    // toglie credibilità agli altri due.
    'plan_capacity_planned' => 'Pianificato :amount',
    'plan_capacity_meetings' => 'Riunioni :amount',
    'plan_capacity_free' => 'Libero prima delle :until ~:amount',
    'plan_capacity_free_window' => 'Libero ~:amount su :from–:until',
    'plan_capacity_over' => 'Hai riservato più tempo di quello che questa giornata contiene.',

    // Calendari sottoscritti - gli indirizzi .ics che lo staff incolla, al
    // contrario degli account Google che collega. Terza direzione sulla stessa
    // scheda.
    // ⚠️ L'INDIRIZZO E UNA CREDENZIALE. Niente qui puo ristamparlo, e i
    // messaggi di rifiuto nominano la REGOLA violata invece di citare cio che
    // e stato incollato.
    'calendar_subscriptions' => 'Calendari sottoscritti',
    'sub_intro' => 'Incolla l indirizzo pubblicato di un calendario e i suoi eventi vengono disegnati su I miei task. Funziona con iCloud, Outlook, Fastmail, Google e qualunque cosa pubblichi un indirizzo iCalendar. Sola lettura: non viene rimandato indietro nulla.',
    'sub_security_note' => 'Tratta questi indirizzi come una password: chi lo possiede legge quel calendario senza accedere. Viene conservato cifrato e non viene mai piu mostrato per intero.',
    'sub_where_to_find' => 'Su iCloud: condividi il calendario pubblicamente e copia il link. Su Google: Impostazioni dei miei calendari, Integra calendario, Indirizzo segreto in formato iCal. Su Outlook: Impostazioni, Calendari condivisi, Pubblica un calendario, ICS.',
    'sub_url_label' => 'Indirizzo del calendario',
    'sub_url_hint' => 'Inizia con https:// o webcal:// e di solito finisce in .ics',
    'sub_name_label' => 'Nome',
    'sub_name_hint' => 'Come si chiama sul tuo calendario. Lasciato vuoto, glielo da l indirizzo.',
    'sub_colour_label' => 'Colore',
    'sub_add' => 'Sottoscrivi',
    'sub_new' => 'Sottoscrivi un calendario',
    'sub_none' => 'Ancora nessun calendario sottoscritto. Incolla un indirizzo e comparira accanto alle tue scadenze.',
    'sub_shown' => 'Disegnalo su I miei task',
    'sub_shown_hint' => 'Disattivato, i suoi eventi spariscono subito e smette di essere scaricato.',
    'sub_refresh' => 'Aggiorna ora',
    'sub_delete' => 'Rimuovi',
    'sub_delete_confirm' => 'Rimuovere questo calendario? I suoi eventi spariscono dal calendario qui. Dall altra parte non viene toccato nulla.',
    'sub_last_synced' => 'Ultimo scaricamento :when',
    'sub_never_synced' => 'Non ancora scaricato',
    'sub_auto_note' => 'I calendari sottoscritti si aggiornano da soli ogni quindici minuti.',
    'sub_added' => 'Sottoscritto. :count eventi in cache.',
    'sub_saved' => 'Calendario salvato',
    'sub_deleted' => 'Calendario rimosso',
    'sub_refreshed' => 'Aggiornato. :count eventi in cache.',
    'sub_unchanged' => 'Quel calendario non e cambiato dall ultimo scaricamento.',
    'sub_refresh_throttled' => 'Appena scaricato. Riprova tra un minuto.',
    'sub_duplicate' => 'Sei gia iscritto a quell indirizzo.',
    'sub_limit_reached' => 'Hai il massimo di calendari che un account puo tenere (:max). Rimuovine uno per aggiungerne un altro.',
    'sub_unreadable' => 'Questo indirizzo non e piu leggibile qui. Incollalo di nuovo per ripristinare il calendario.',
    'sub_add_failed' => 'Non e stato possibile aggiungere quel calendario.',
    'sub_fetch_failed' => 'Non e stato possibile scaricare quel calendario. Potrebbe essere un problema passeggero dall altra parte.',
    'sub_refused_scheme' => 'Quell indirizzo deve iniziare con https:// o webcal://.',
    'sub_refused_credentials' => 'Quell indirizzo contiene un nome utente o una password, che qui non si possono usare.',
    'sub_refused_port' => 'Quell indirizzo indica una porta insolita, che non e possibile scaricare.',
    'sub_refused_private' => 'Quell indirizzo punta dentro una rete privata, quindi questo server non lo raggiunge. Un calendario sul tuo computer o sul NAS va prima pubblicato su internet.',
    'sub_refused_unresolved' => 'Quell indirizzo non risolve a nulla.',
    'sub_refused_generic' => 'Quell indirizzo non si puo usare qui.',
    'sub_event' => 'Evento da calendario sottoscritto',
    'sub_event_untitled' => '(Occupato)',


    // ── Una bacheca pubblicata sul web ─────────────────────────────
    'publish_tab' => 'Condividi',
    'publish_hint' => 'Pubblica questo spazio sul web, in sola lettura, a un indirizzo che puoi inviare a chiunque. Non serve un account e non si può modificare nulla.',
    'publish_security_note' => 'Chiunque abbia l\'indirizzo può leggere questo spazio senza accedere. Trattalo come una password: non incollarlo in luoghi pubblici e, se lo fai, rigeneralo.',
    'publish_address' => 'Indirizzo pubblico',
    'publish_open' => 'Apri',
    'publish_do' => 'Pubblica',
    'publish_save' => 'Salva',
    'publish_last_seen' => 'Aperta l\'ultima volta :when.',
    'publish_never_seen' => 'Nessuno l\'ha ancora aperta.',
    'publish_view_label' => 'Cosa vedono i visitatori',
    'publish_view_hint' => 'Una sola schermata, fissa. I visitatori non hanno il selettore: vedono la bacheca come l\'hai pubblicata.',
    'publish_title_label' => 'Titolo della pagina',
    'publish_title_hint' => 'Lascia vuoto per usare il nome dello spazio. Impostane uno se il nome interno dice qualcosa che un visitatore non dovrebbe leggere.',
    'publish_show_assignees' => 'Mostra a chi è assegnata ogni attività',
    'publish_show_assignees_hint' => 'Disattivato per impostazione predefinita: il nome di un collega sul web riguarda una persona a cui non è stato chiesto.',
    'publish_show_completed' => 'Mostra le attività concluse',
    'publish_passphrase_label' => 'Frase di accesso',
    'publish_passphrase' => 'Frase di accesso',
    'publish_passphrase_placeholder' => 'Lascia vuoto per non cambiarla',
    'publish_passphrase_clear' => 'Rimuovi la frase di accesso',
    'publish_passphrase_short' => 'La frase di accesso deve avere almeno :min caratteri.',
    'publish_locked_on' => 'Prima di mostrare lo spazio viene chiesta una frase di accesso.',
    'publish_locked_off' => 'Nessuna frase di accesso: basta l\'indirizzo.',
    'publish_locked_hint' => 'Questo spazio chiede una frase di accesso.',
    'publish_locked_wrong' => 'Non è quella.',
    'publish_locked_open' => 'Apri lo spazio',
    'publish_regenerate_hint' => 'Rigenerare assegna allo spazio un nuovo indirizzo e disattiva subito il precedente — la risposta a "l\'ho incollato nel canale sbagliato". Ritirarlo rimuove del tutto la pagina.',
    'publish_regenerate_confirm' => 'Generare un nuovo indirizzo? Chi ha il vecchio perde subito l\'accesso.',
    'publish_revoke' => 'Ritira dal web',
    'publish_revoke_confirm' => 'Ritirare questo spazio dal web? L\'indirizzo smette di funzionare subito e ripubblicando ne otterrai uno nuovo.',
    'share_not_published' => 'Non è condivisa.',
    'share_note_count' => '{0}Nessuna nota|{1}Una nota|[2,*]:count note',
    'share_truncated' => 'Sono mostrate le prime :max.',
    'share_nothing_here' => 'Qui non c\'è ancora niente.',
    'share_footer' => 'Una pagina in sola lettura pubblicata con :app.',
    'share_folder_is_shared' => 'Condivisa',
    'share_tab' => 'Condividi',
    'share_hint' => 'Pubblica questa pagina sul web, in sola lettura, a un indirizzo che puoi mandare a chiunque. Non serve un account e non si può modificare niente.',
    'share_hint_folder' => 'Tutto ciò che è nella cartella viene pubblicato insieme, e ciò che ci sposti dopo si aggiunge.',
    'share_security_note' => 'Chiunque abbia l\'indirizzo può leggere senza accedere. Trattalo come una password: non incollarlo in luoghi pubblici e rigeneralo se succede.',
    'share_do' => 'Condividi',
    'share_regenerate' => 'Nuovo indirizzo',
    'share_show_authors' => 'Mostra chi ha scritto e quando',
    'share_show_authors_hint' => 'Disattivo di default. Il testo è ciò che hai scelto di pubblicare; il nome di un collega sul web aperto riguarda qualcuno a cui non è stato chiesto.',
    'share_follow_links' => 'Fai funzionare i collegamenti tra pagine condivise',
    'share_follow_links_hint' => 'Solo dentro ciò che hai condiviso. Un collegamento ad altro viene mostrato come testo, perché chi legge non ha un account per aprirlo.',
    'share_regenerate_confirm' => 'Vuoi un nuovo indirizzo? Chi ha quello vecchio perde subito l\'accesso.',
    'share_revoke' => 'Interrompi la condivisione',
    'share_revoke_confirm' => 'Vuoi interrompere la condivisione? L\'indirizzo smette subito di funzionare e condividendo di nuovo ne otterrai uno nuovo.',
    'share_folder_revoke_confirm' => 'Vuoi interrompere la condivisione della cartella? Tutte le note che contiene escono subito dal web e condividendola di nuovo otterrai un nuovo indirizzo.',
    'share_folder_confirm' => 'Questa cartella è condivisa. Spostando qui la nota diventa pubblica. Vuoi continuare?',
    'publish_not_published' => 'Questo spazio non è pubblicato.',
    'publish_not_personal' => 'Uno spazio personale non può essere pubblicato.',
    'publish_unknown_view' => 'Non è una delle schermate di questo spazio.',
    'publish_read_only' => 'Sola lettura',
    'publish_login_to_edit' => 'Accedi per modificare',
    'publish_open_board' => 'Apri lo spazio',
    'publish_open_note' => 'Apri la nota',
    'publish_open_notes' => 'Apri le note',
    'publish_card_count' => ':count attività|:count attività',
    'publish_truncated' => 'sono mostrate le prime :max',
    'publish_nothing' => 'Non c\'è ancora nulla da mostrare.',
    'publish_undated' => 'Senza data',
    'publish_no_dates' => 'Nulla su questo spazio ha una data, quindi non c\'è una cronologia da disegnare.',
    'publish_manage' => 'Pubblica sul web',
    'publish_danger_zone' => 'Rigenera o ritira',
    'publish_write_failed' => 'Non è stato possibile salvare. Se il sito è appena stato aggiornato, riprova tra un momento.',
    'publish_footer' => 'Uno spazio in sola lettura pubblicato con :app.',

    'mobile_sync_syncing' => 'Sincronizzazione…',
    'mobile_sync_all_synced' => 'Tutto sincronizzato · Ultima sincronizzazione :when',
    'mobile_sync_not_yet' => 'Non ancora sincronizzato',
    'mobile_sync_waiting_one' => '1 modifica in attesa di essere inviata',
    'mobile_sync_waiting' => ':count modifiche in attesa di essere inviate',
    'mobile_sync_offline' => 'Nessuna connessione — le modifiche restano su questo telefono e partiranno quando tornerai online.',
    'mobile_sync_lost' => 'Alcune modifiche non sono state inviate',
    // The phone's My tasks ⋯ menu.
    'mobile_show_completed' => 'Mostra completate',
    'mobile_show_subtasks' => 'Mostra i sotto-task',
    'mobile_group_by' => 'Raggruppa per',
    'mobile_show_on_rows' => 'Mostra sulle righe',
    'mobile_columns_save_failed' => 'Impossibile salvare. Nessuna modifica applicata.',
    'mobile_needs_you' => 'C\'è qualcosa che richiede la tua attenzione',

    'spaces_recently_opened' => 'Aperti di recente',
    'js' => [
        'pin_task' => 'Metti in evidenza',
        'home_priority_make' => 'Rendi questa la priorità di oggi',
        'unpin_task' => 'Togli dall\'evidenza',
        'pinned_heading' => 'In evidenza',
        'days_left' => '{1} 1 giorno rimasto|[2,*] :count giorni rimasti',
        'due_today_left' => 'Scade oggi',
        'days_late_left' => '{1} 1 giorno di ritardo|[2,*] :count giorni di ritardo',
        'snooze' => 'Rimanda',
        'snooze_tomorrow' => 'Domani',
        'snooze_weekend' => 'Questo weekend',
        'snooze_next_week' => 'La prossima settimana',
        'snooze_pick' => 'Scegli una data…',
        'snoozed_until' => 'Fino a :date',
        'unsnooze' => 'Annulla il rinvio',
        'someday_move' => 'Sposta in Un giorno',
        'someday_chip' => 'Un giorno',
        'held_back' => 'Torna alle mie liste',
        'view_matrix' => 'Matrice',
        'matrix_do' => 'Fai ora',
        'matrix_plan' => 'Pianifica',
        'matrix_delegate' => 'Delega',
        'matrix_drop' => 'Lascia perdere',
        'matrix_move_to' => 'Sposta in…',
        'matrix_showing' => 'Mostrati :shown di :total',
        'empty_mine' => 'Ancora niente qui',
        'empty_filtered' => 'Niente corrisponde a questi filtri',
        'empty_all_done' => 'Qui è tutto fatto',
        'empty_show_completed' => 'Mostra completate',
        'empty_add_task' => 'Aggiungi un task',
        'empty_clear_filters' => 'Azzera i filtri',
        'week_review_overdue' => 'In ritardo',
        'week_review_returning' => 'In arrivo',
        'week_review_stale' => 'Tutto tace',
        'week_review_snooze_week' => 'Rimanda di una settimana',
        'week_review_someday_count' => '{0} Nessun task messo da parte per un giorno|{1} 1 task messo da parte per un giorno|[2,*] :count task messi da parte per un giorno',
        'quick_add_suggestions_heading' => 'Dai tuoi task completati',
        'quick_add_keep_text' => 'Lascia come testo',
        'quick_add_reminder_chip' => 'Ricorda :when',
        'palette_go_to' => 'Vai a',
        'palette_do' => 'Fai',
        'palette_new_task' => 'Nuovo task',
        'palette_new_note' => 'Nuova nota',
        'palette_home' => 'Pagina iniziale',
        'palette_mine' => 'I miei task',
        'palette_plan' => 'Piano',
        'palette_held' => 'Rimandati e un giorno',
        'palette_settings' => 'Impostazioni',
        'palette_theme' => 'Cambia tema',
        'quick_no_date' => 'Senza data',
        'quick_pinned' => 'In evidenza',
        'quick_held' => 'Rimandati e un giorno',
        'quick_waiting' => 'In attesa di altri',
        'assigned_to_others' => 'Qualcun altro',
        'snooze_not_ahead' => 'Scegli un giorno dopo oggi.',
        'pin_limit_reached' => 'Puoi fissare al massimo :count task. Togline uno per fare spazio.',
        'quick_done_week' => 'Completati negli ultimi 7 giorni',
        'pinned' => 'In evidenza',
        'pin_space' => 'Tieni questo spazio nella barra laterale',
        'unpin_space' => 'Togli questo spazio dalla barra laterale',
        'your_spaces_all' => 'Tutti gli spazi',
        'spaces_none_match' => 'Nessuno spazio corrisponde.',
        'open_count' => '{0} niente da fare|{1} 1 aperto|[2,*] :count aperti',
        'space_switcher' => 'Cambia spazio',
        'spaces_search_all' => 'Cerca in tutti gli spazi…',
        'spaces_hide_recent' => 'Nascondi dai recenti',
        'spaces_clear_recent' => 'Cancella tutto',
        'spaces_recent_empty' => 'Gli spazi che apri appariranno qui.',
        'spaces_recently_visited' => 'Visitati di recente',
        'spaces_recently_opened' => 'Aperti di recente',

        'mention_unknown' => 'qualcuno',
        'book_time' => 'Prenota un orario…',
        'due_changed_note' => 'Data cambiata.',
        'book_booked' => 'Prenotato :from–:to.',
        'home_today_next' => 'Prossimo: :title tra :time',
        'home_today_next_now' => 'Ora: :title',
        'home_today_free' => ':free liberi dopo le :from',
        'home_today_planned' => ':planned pianificate',
        'invitation_banner_line' => ':workspace ti ha invitato a unirti come :role.',
        'invitation_banner_join' => 'Unisciti',
        'invitation_banner_decline' => 'Rifiuta',
        'invitation_banner_dismiss' => 'Nascondi',
        'invitation_role_admin' => 'amministratore',
        'invitation_role_member' => 'membro',
        'focus_next' => 'Attività successiva',
        'focus_run_duration' => 'Durata (min)',
        'focus_run_duration_hint' => 'Modifica la durata predefinita nelle impostazioni',
        'desktop_sign_in_existing_session' => 'Hai già effettuato l’accesso nel browser? Tutte le opzioni ti chiederanno di confermare quell’account.',
        'desktop_sign_in_welcome' => 'Benvenuto nel tuo spazio di lavoro',
        'desktop_sign_in_intro' => 'Le tue attività, sempre qui. Accedi in sicurezza nel browser per iniziare.',
        'desktop_sign_in_browser' => 'Accedi nel browser',
        'desktop_sign_in_google' => 'Continua con Google',
        'desktop_sign_in_apple' => 'Continua con Apple',
        'desktop_sign_in_waiting' => 'In attesa del browser',
        'desktop_sign_in_instructions' => 'Completa l’accesso, poi scegli di tornare a :app. Lascia aperta questa finestra.',
        'desktop_sign_in_cancel' => 'Annulla',
        'desktop_sign_in_error' => 'Non è stato possibile completare l’accesso. Riprova.',
        'desktop_sign_in_pairing' => 'Apri un link di abbinamento dall’app web per collegare un account esistente.',

        // —─ Il chip di sincronizzazione della barra app (`apps/desktop/src/chrome/SyncStatus.tsx`) ───
        'desktop_sync_offline' => 'Offline — le modifiche si sincronizzeranno quando tornerai online',
        'desktop_sync_offline_short' => 'Offline',
        'desktop_sync_syncing' => 'Sincronizzazione…',
        'rail_workspace_fixed' => 'Stai vedendo: :name. Su questa pagina l’area di lavoro non si può cambiare.',
        'rail_more' => 'Altro',
        'rail_customise' => 'Personalizza la barra laterale…',
        'rail_customise_title' => 'Personalizza la barra laterale',
        'rail_customise_fixed' => 'Cerca, Home e I miei task restano in alto.',
        'rail_customise_in_more' => 'In Altro',
        'rail_customise_up' => 'Sposta :name su',
        'rail_customise_down' => 'Sposta :name giù',
        'rail_customise_reset' => 'Ripristina predefinito',
        'rail_customise_save' => 'Salva',
        'rail_customise_cancel' => 'Annulla',
        'desktop_sync_review_one' => '1 modifica da controllare',
        'desktop_sync_review' => ':count modifiche da controllare',
        'desktop_sync_review_generic' => 'Sincronizzazione da controllare',
        'desktop_sync_signin_needed' => 'Accesso necessario',

        // —─ La barra del fuso, quando il dispositivo si è spostato ─────
        'timezone_moved' => 'Il tuo dispositivo dice che ora sei in :zone.',
        'timezone_moved_update' => 'Aggiorna il mio fuso orario',
        'timezone_moved_dismiss' => 'Non ora',
        'link_other_workspace' => 'Quello spazio è in un’altra area di lavoro. Un task resta nell’area di lavoro in cui è stato creato.',
        'join_workspace' => 'Unisci allo spazio di lavoro',
        'transfer_to_workspace' => 'Sposta nello spazio di lavoro',
        'transfer_disclaimer' => 'Un task entra in uno spazio di lavoro una sola volta. Non può essere riportato indietro.',
        'agenda_span_drag_unavailable' => 'Le attività che durano più giorni non possono essere trascinate da Tutto il giorno. Apri l’attività per modificarne le date.',
        // ── Il pannello Condividi, dopo un salvataggio ────────────
        'publish_saved' => 'Pubblicata.',
        'publish_regenerated' => 'Nuovo indirizzo generato. Il precedente non funziona più.',
        'publish_revoked' => 'Ritirata dal web.',
        'publish_do' => 'Pubblica',
        'publish_save' => 'Salva',
        'publish_locked_on' => 'Prima di mostrare lo spazio viene chiesta una frase di accesso.',
        'publish_revoke' => 'Ritira dal web',
        'publish_regenerate' => 'Rigenera l\'indirizzo',
        'publish_locked_off' => 'Nessuna frase di accesso: basta l\'indirizzo.',
        'workspace_rename_confirm' => 'Rinominare :was in :now? Cambia ovunque venga nominata — negli spazi, nei selettori e in ogni schermata che dice a quale area di lavoro appartiene una riga.',
        'workspace_rename_confirm_ok' => 'Rinominala',
        'activity_load_failed' => 'Non è stato possibile caricare altro.',
        'habits' => 'Abitudini',
        'habits_dateline' => 'Cosa continui a fare, giorno dopo giorno',
        'habits_empty' => 'Nessuna abitudine ancora',
        'habits_empty_hint' => 'Aggiungine una che vuoi tenere — uno stretching, una passeggiata, una pagina di lettura. Segna i giorni in cui la fai.',
        'habits_new' => 'Nuova abitudine',
        'habits_edit' => 'Modifica abitudine',
        'habits_archive' => 'Archivia',
        'habits_title' => 'Nome',
        'habits_schedule' => 'Giorni',
        'habits_reward' => 'Gruzzolo premio',
        'habits_reward_hint' => 'Guadagni soldi di gioco quando tieni l\'abitudine; un giorno saltato costa il doppio.',
        'habits_reward_unit' => 'Per giorno tenuto',
        'habits_reward_aim' => 'Per cosa stai risparmiando',
        'habits_reward_target' => 'Obiettivo',
        'habits_streak' => 'Serie',
        'habits_check_in' => 'Segna',
        'habits_uncheck' => 'Annulla segnatura',
        'habits_amount_save' => 'Salva quantità',
        'habits_save' => 'Salva',
        'habits_cancel' => 'Annulla',
        'habits_save_failed' => 'Non è stato possibile salvare quell\'abitudine.',
        'habits_weekday_1' => 'Lun',
        'habits_weekday_2' => 'Mar',
        'habits_weekday_3' => 'Mer',
        'habits_weekday_4' => 'Gio',
        'habits_weekday_5' => 'Ven',
        'habits_weekday_6' => 'Sab',
        'habits_weekday_7' => 'Dom',
        'habits_frequency' => 'Quanto spesso',
        'habits_frequency_daily' => 'Ogni giorno',
        'habits_frequency_weekly' => 'Settimanale',
        'habits_frequency_interval' => 'Ogni N giorni',
        'habits_times_per_week' => 'Volte a settimana',
        'habits_every_days' => 'Ogni quanti giorni',
        'habits_goal' => 'Obiettivo',
        'habits_goal_binary' => 'Fatto o no',
        'habits_goal_count' => 'Conteggio',
        'habits_goal_target' => 'Meta',
        'habits_goal_unit' => 'Unità',
        'habits_check_mode' => 'Come segnare',
        'habits_check_auto' => '+1 automatico',
        'habits_check_manual' => 'Inserisci quantità',
        'habits_check_complete_all' => 'Riempi la meta',
        'habits_duration' => 'Per quanto',
        'habits_duration_forever' => 'Per sempre',
        'habits_duration_custom' => 'Fino a…',
        'habits_ends_on' => 'Finisce il',
        'habits_reminders' => 'Promemoria',
        'habits_reminders_add' => 'Aggiungi',
        'habits_reminders_hint' => 'Ora (HH:MM)',
        'habits_note' => 'Nota di oggi',
        'habits_note_save' => 'Salva nota',
        'habits_amount_prompt' => 'Quanto oggi?',
        'habits_quotes' => 'Citazioni',
        'habits_quotes_hint' => 'Frasi pronte e tue. Ogni giorno ne compare una sull\'abitudine.',
        'habits_quotes_add_stock' => 'Aggiungi una frase pronta',
        'habits_quotes_add_custom' => 'Aggiungi la tua',
        'habits_quotes_custom_placeholder' => 'La tua frase',
        'habits_quotes_another' => 'Un\'altra',
        'habits_diary' => 'Diario',
        'habits_diary_empty' => 'Nessuna nota ancora. Dopo il check-in puoi scriverne una.',
        'habits_diary_open' => 'Diario',
        'habits_diary_back' => 'Indietro',
        'habits_month' => 'Giorni recenti',
        'habits_diary_kept' => 'Mantenuta',
        'habits_diary_skipped' => 'Saltata',
        'habits_quote_on' => 'Attiva',
        'habits_quote_off' => 'Disattivata',
        'habits_note_modal_title' => 'Com\'è andata?',
        'habits_note_modal_save' => 'Salva nota',
        'habits_note_modal_later' => 'Più tardi',
        'habits_row_menu' => 'Azioni abitudine',
        'habits_pause_until_action' => 'Metti in pausa fino a…',
        'habits_skip_already_kept' => 'Hai già segnato oggi.',
        'habits_settings_dateline' => 'Se Abitudini compare nella barra, e la valuta del gruzzolo.',
        'habits_settings_open' => 'Apri Abitudini',
        'habits_settings_tracker_heading' => 'Monitoraggio',
        'habits_enabled' => 'Mostra Abitudini',
        'habits_enabled_hint' => 'Se è spento, la voce Abitudini sparisce dalla barra e /habits ti manda a I miei task. Le abitudini e il gruzzolo restano.',
        'habits_settings_currency_heading' => 'Valuta del premio',
        'habits_currency' => 'Valuta di gioco',
        'habits_currency_hint' => 'Solo per le etichette del gruzzolo — non è un portafoglio vero.',
        'habits_settings_save' => 'Salva',
        'habits_settings_saved' => 'Salvato.',
        'habits_settings_failed' => 'Non è stato salvato. Non è cambiato nulla.',
        // ── The first-run walkthrough (web/tour/TourHost) ────────────
        'tour_start' => 'Fai il tour',
        'tour_progress' => ':step di :total',
        'tour_next' => 'Avanti',
        'tour_back' => 'Indietro',
        'tour_skip' => 'Salta il tour',
        'tour_finish' => 'Fine',
        'tour_add_first' => 'Aggiungi il tuo primo task',
        'tour_welcome_title' => 'Benvenuto in :app',
        'tour_welcome_body' => 'In circa un minuto vedi dove si trova ogni cosa. Puoi rifare il tour dal menu del tuo account.',
        'tour_home_title' => 'Home: cosa richiede la tua attenzione',
        'tour_home_body' => 'Cosa è in ritardo, cosa scade oggi e cosa portano i prossimi sette giorni, da tutti gli spazi in cui sei.',
        'tour_mine_title' => 'I miei task: tutto ciò che è assegnato a te',
        'tour_mine_body' => 'Vedili come board, elenco, calendario, cronoprogramma o matrice.',
        'tour_spaces_title' => 'Spazi: dove vive il lavoro',
        'tour_spaces_body' => 'Crea uno spazio per ogni progetto o team e invita chi ci lavora. Se vedi uno Spazio di prova, i suoi task sono esempi su cui fare pratica.',
        'tour_plan_title' => 'Pianifica la giornata: ritagliati il tempo',
        'tour_plan_body' => 'Trascina un task sull’orologio per dargli un’ora, accanto alle tue riunioni.',
        'tour_search_title' => 'Cerca: trova qualsiasi cosa',
        'tour_search_body' => 'Premi S in qualunque pagina per cercare tra task, note e spazi.',
        'tour_add_title' => 'Aggiungi un task da qualsiasi pagina',
        'tour_add_body' => 'Premi Q, oppure usa Aggiungi task, e scrivilo in una riga: "Chiama Anna domani 10:30". :app compila data e ora.',
        'tour_desktop_title' => 'Aggiungi task senza aprire :app',
        'tour_desktop_body' => ':app tiene un’icona nella barra dei menu, o nell’area di notifica di Windows. Aggiungi un task da lì mentre lavori in un’altra app. :app funziona anche offline e si sincronizza quando torni online.',
        'tour_end_title' => 'Sei pronto',
        'tour_end_body' => 'Le impostazioni e questo tour sono nel menu del tuo account. Ora aggiungi il tuo primo task.',
        // ── Segnalazione bug (BugReportHost) ─────────────────────────
        'bugreport_button' => 'Segnala un problema o suggerisci un’idea',
        'bugreport_modal_title' => 'Segnala un problema',
        'bugreport_modal_intro' => 'Raccontaci cosa non ha funzionato. La pagina su cui ti trovavi viene allegata automaticamente.',
        'bugreport_field_title' => 'Cosa è successo?',
        'bugreport_field_title_placeholder' => 'Una riga, ad esempio "Spostare un task in Completati mostra un errore"',
        'bugreport_field_description' => 'Dettagli',
        'bugreport_field_description_placeholder' => 'Cosa stavi facendo, cosa ti aspettavi e cosa è successo invece.',
        'bugreport_field_severity' => 'Quanto ti blocca?',
        'bugreport_field_attachments' => 'Schermate (facoltativo)',
        'bugreport_attachments_drop' => 'Trascina qui le schermate',
        'bugreport_attachments_choose' => 'oppure scegli i file',
        'bugreport_attachments_hint' => 'Fino a :count file, :size MB ciascuno. PNG, JPG, GIF, WebP, PDF o testo.',
        'bugreport_attachments_none' => 'Nessun file selezionato',
        'bugreport_context_notice' => 'Registriamo anche l\'indirizzo della pagina, il browser e la dimensione della finestra.',
        'bugreport_submit' => 'Invia segnalazione',
        'bugreport_submitting' => 'Invio in corso…',
        'bugreport_cancel' => 'Annulla',
        'bugreport_close' => 'Chiudi',
        'bugreport_submitted_title' => 'Grazie',
        'bugreport_submitted_message' => 'La tua segnalazione è stata inviata. Grazie per il tempo dedicato.',
        'bugreport_severity_low' => 'Lieve',
        'bugreport_severity_normal' => 'Normale',
        'bugreport_severity_high' => 'Grave',
        'bugreport_severity_critical' => 'Bloccante',
        'bugreport_error_generic' => 'Non è stato possibile inviare la segnalazione. Riprova.',
        'bugreport_error_title_required' => 'Descrivi in una riga cosa è successo.',
        'bugreport_error_description_required' => 'Aggiungi qualche dettaglio.',
        'bugreport_kind_label' => 'Di cosa si tratta?',
        'bugreport_kind_bug' => 'Un problema',
        'bugreport_kind_feature' => 'Un’idea',
        'bugreport_feature_modal_title' => 'Suggerisci una funzione',
        'bugreport_feature_modal_intro' => 'Raccontaci cosa lo renderebbe migliore per te.',
        'bugreport_feature_field_title' => 'Cosa ti piacerebbe?',
        'bugreport_feature_field_title_placeholder' => 'Una riga, es. «Ripetere un’attività ogni due settimane»',
        'bugreport_feature_field_description_placeholder' => 'Cosa stai cercando di fare e in che modo ti aiuterebbe.',
        'bugreport_feature_error_description_required' => 'Descrivi l’idea.',
        'bugreport_feature_submitted_message' => 'Grazie. Leggiamo ogni suggerimento.',
        'bugreport_error_too_many_files' => 'Allega al massimo :count file.',
        'bugreport_error_file_too_large' => 'Ogni file deve essere inferiore a :size MB.',
        'activity_unseen' => 'Novità da quando hai guardato: :count',
        // ── Chiesto una volta, quando una regola arriva su un task con passi ──
        // ⚠️ È UNA COMODITÀ sugli interruttori dei singoli passi, mai la
        // verità: scrive le stesse marcature che si possono mettere a mano, e
        // il testo dice dov'è il controllo, così lo insegna invece di
        // sostituirlo.
        'steps_repeat_title' => 'Far tornare questi passi ogni volta?',
        'steps_repeat_body' => 'Tornano senza spunta a ogni ripetizione. Puoi cambiarne uno qualsiasi dopo, con il ↻ sulla sua riga.',
        'steps_repeat_count' => ':count passi',
        'steps_repeat_yes' => 'Ogni volta',
        'steps_repeat_no' => 'Solo questa volta',
        // ── Se un passo torna con il task che si ripete ───────────────
        // ⚠️ DUE STATI, DUE FRASI: l'icona è la stessa ↻ in entrambi i casi e
        // cambia solo il colore, quindi il titolo è dove sta davvero il dato
        // per chi non distingue i due colori.
        'subtask_repeats_on' => 'Torna ogni volta. Premi per smettere.',
        'subtask_repeats_off' => 'Solo questa volta. Premi per farlo tornare ogni volta.',
        'subtask_repeats_failed' => 'Non è stato salvato.',
        // ── Il menu filtro/ordina dei sotto-task, nel browser ──────────
        'subtask_view' => 'Filtra e ordina i sotto-task',
        'filter' => 'Filtro',
        'hide_completed' => 'Nascondi completate',
        'completed_last' => 'Completate in fondo',
        'assigned_to_me' => 'Assegnate a me',
        'sort' => 'Ordina',
        'sort_manual' => 'Ordine manuale',
        'sort_assignee' => 'Assegnatario',
        'sort_a_z' => 'Dalla A alla Z',
        'sort_z_a' => 'Dalla Z alla A',
        'sort_due' => 'Scadenza',
        'sort_oldest' => 'Dal più vecchio al più recente',
        'sort_newest' => 'Dal più recente al più vecchio',
        'no_subtasks_match' => 'Nessun sotto-task corrisponde a questi filtri.',
        // ── Dividi in passi, disegnato nel browser ────────────────────
        'break_into_steps' => 'Dividi in passi',
        'personal_space' => 'Personale',
        'space' => 'Spazio',
        'quick_mine' => 'Solo le mie',
        'saved_view_unavailable' => 'Questo spazio non offre più la schermata che questa vista apre.',
        'saved_view_overwrite_title' => 'Sovrascrivere ":name"?',
        'saved_view_overwrite_body' => 'Aprirà quello che è ora sullo schermo invece della disposizione con cui era stata salvata.',
        'saved_view_delete_title' => 'Eliminare ":name"?',
        'saved_view_delete_body' => 'Il nome e la sua disposizione vengono dimenticati. Nessun task viene toccato.',
        'steps_review' => 'Passi suggeriti',
        'steps_note' => 'Non è ancora stato salvato niente. Modifica quelli che vuoi, togli la spunta a quelli che non vuoi, poi aggiungili.',
        'steps_add' => 'Aggiungi questi passi',
        'steps_discard' => 'Scarta',
        'steps_more' => 'Suggerisci altri',
        'steps_keep' => 'Tieni questo passo',
        'steps_edit' => 'Modifica questo passo',
        'steps_failed' => 'Non è stato possibile suggerire dei passi.',
        // ⚠️ DICE CHE LA LISTA È ANCORA LÌ: alcuni passi potrebbero essere già
        // stati creati, e un pannello che si chiudesse sull'errore lascerebbe
        // chi legge senza sapere quali e senza niente da ripremere.
        'steps_add_failed' => 'Alcuni passi non sono stati aggiunti. La lista è ancora qui.',
        // ⚠️ LA RIGA DEL MENU CONTESTUALE: nomina la SCHERMATA, non l'atto —
        // «metti a fuoco» si leggerebbe come una priorità.
        'open_in_focus' => 'Apri in Focus',
        // ── Il timer del focus, disegnato nel browser ─────────────────
        'focus_timer_focus_phase' => 'Focus',
        'focus_timer_break_phase' => 'Pausa',
        'focus_timer_done' => 'Sessione finita.',
        'focus_timer_break_over' => 'Pausa finita.',
        'focus_timer_note' => 'Timer del focus',
        // ⚠️ DETTO AD ALTA VOCE: chi ha acceso la casella crede che il suo
        // tempo venga registrato, e un errore silenzioso è un foglio ore a cui
        // manca un pomeriggio.
        'focus_timer_log_failed' => 'Quella sessione non è stata registrata.',
        // ⚠️ L'UNICO MESSAGGIO DI ERRORE DELLA PAGINA FOCUS, e dice cosa NON è
        // successo: qui c'è un task solo, e chi preme Fatto e se lo ritrova
        // davanti senza spiegazioni non sa se il lavoro è stato registrato.
        'focus_failed' => 'Non è stato salvato. Non è cambiato niente.',
        // I label del Focus del telefono, con un countdown
        'mobile_focus_until' => 'Focus fino a :time',
        'mobile_break_until' => 'Pausa fino a :time',
        'mobile_reminder_channel' => 'Promemoria delle attività',
        'mobile_reminder_notifications_off' => 'Le notifiche di :app sono disattivate: questo promemoria non può suonare su questo telefono.',
        'mobile_reminder_open_settings' => 'Apri Impostazioni',
        'mobile_reminder_push_off' => 'Le notifiche dei promemoria sono disattivate nelle impostazioni delle notifiche: questo non suonerà.',
        'mobile_reminder_exact_off' => 'Su questo telefono i promemoria possono arrivare con qualche minuto di ritardo.',
        'mobile_reminder_exact_allow' => 'Consenti l\'orario esatto',
        'focus_open_task' => "Apri l'attività",
        // ── La barra delle schede e la navigazione inferiore del telefono ──
        'mobile_tab_bar' => 'Barra delle schede',
        'mobile_tab_bar_edit' => 'Modifica',
        'mobile_tab_bar_max' => 'Numero massimo di schede',
        'mobile_tab_bar_hidden' => 'Fuori dalla barra',
        'mobile_tab_bar_full' => 'La barra è piena. Togline una per aggiungerne un\'altra.',
        'mobile_tab_bar_pinned' => 'Sempre per prima',
        'mobile_more' => 'Altro',
        'mobile_settings' => 'Impostazioni',
        'mobile_my_tasks' => 'I miei task',
        'mobile_tab_desc_home' => 'La tua giornata a colpo d\'occhio.',
        'mobile_tab_desc_mine' => 'Tutto quello che hai da fare, ordinato e raggruppato.',
        'mobile_tab_desc_inbox' => 'Cosa ti aspetta, e cosa non è stato salvato.',
        'mobile_tab_desc_search' => 'Trova qualsiasi attività.',
        'mobile_tab_desc_boards' => 'Tutte le bacheche che puoi aprire.',
        'mobile_tab_desc_focus' => 'Una cosa alla volta, con un timer.',
        'mobile_tab_desc_settings' => 'Profilo, aspetto e dispositivi.',
        'mobile_tab_desc_notes' => 'Tutte le note, da ogni spazio.',
        'mobile_tab_desc_habits' => 'Le tue abitudini, una spunta al giorno.',
        'mobile_tab_desc_stats' => 'Cosa hai completato, e i tuoi obiettivi.',
        'mobile_tab_calendar' => 'Calendario',
        'mobile_tab_plan' => 'Pianifica',
        'mobile_tab_desc_calendar' => 'Il tuo lavoro con data, per mese',
        'mobile_tab_desc_plan' => 'Riserva del tempo per le tue attività',
        'mobile_plan_day' => 'Giorno',
        'mobile_plan_day_empty' => 'Ancora niente in programma per questo giorno. Tocca un\'attività sotto In attesa per riservarle del tempo.',
        'mobile_plan_change_time' => 'Cambia orario…',
        'mobile_plan_past_day' => 'Quel giorno è passato. Scegli oggi o un giorno successivo.',
        'stats' => 'Statistiche',
        // La pagina Sincronizza e l'avviso a una riga della Posta in arrivo (telefono).
        'mobile_sync_lost_notice' => '{1} 1 modifica non è stata salvata — Vedi|[2,*] :count modifiche non sono state salvate — Vedi',
        'mobile_sync_lost_generic' => 'Una modifica non è stata salvata',
        'desktop_sync_lost_preferences' => 'Le tue impostazioni di lingua e regione non sono state salvate',
        'mobile_sync_lost_named' => '“:title” non è stata salvata',
        'mobile_sync_lost_unreachable' => 'Non fai più parte di quello spazio di lavoro.',
        'mobile_sync_lost_exhausted' => 'Il tentativo è stato ripetuto finché non si è arreso.',
        'mobile_sync_lost_orphaned' => 'Faceva riferimento a qualcosa che non esiste più.',
        'mobile_sync_lost_refused' => 'Il server l\'ha rifiutata.',
        'mobile_sync_nothing_waiting' => 'Tutto è salvato.',
        // The mobile UX pass (`packages/ui/mobile-labels.ts`).
        'mobile_remind_me' => 'Ricordamelo',
        'mobile_search_suggested' => 'Suggerimenti',
        'mobile_move_left' => 'Sposta a sinistra',
        'mobile_move_up' => 'Sposta su',
        'mobile_move_down' => 'Sposta giù',
        'mobile_swipe_move' => 'Sposta',
        'mobile_swipe_pin' => 'Fissa',
        'mobile_swipe_unpin' => 'Stacca',
        'mobile_display_on' => 'Visualizza, :count attivi',
        'mobile_manage_view' => 'Gestisci “:name”',
        'mobile_reset_view' => 'Ripristina la vista',
        'mobile_layout' => 'Layout',
        'mobile_display' => 'Visualizza',
        'mobile_no_tasks_match' => 'Nessuna attività corrisponde a questi filtri.',
        'mobile_move_right' => 'Sposta a destra',
        'mobile_publish_confirm' => 'Chiunque abbia il link potrà vedere questo spazio.',
        'mobile_share_public_link' => 'Condividi il link pubblico',
        'mobile_archive_space_confirm' => 'Archiviare questo spazio? Viene nascosto e tutto il contenuto resta.',
        'mobile_inbox_new' => 'Posta, :n nuovi',
        'mobile_workspace' => 'Area di lavoro',
        'mobile_workspaces' => 'Aree di lavoro',
        'mobile_all_workspaces' => 'Tutte le aree di lavoro',
        'mobile_workspace_lens' => 'Area di lavoro: :name',
        // Una parola per ogni passo chiuso, a rotazione.
        'focus_cheer_nice' => 'Bene.',
        'focus_cheer_one_down' => 'Uno fatto.',
        'focus_cheer_good' => 'Ottimo.',
        'focus_cheer_onwards' => 'Avanti.',
        'focus_previous' => 'Attività precedente',
        'feed_copied' => 'Indirizzo copiato',
        'feed_copy_failed' => 'Copia non riuscita. Seleziona l\'indirizzo e copialo a mano.',
        'settings_save_failed' => 'Impossibile salvare. Controlla la connessione e riprova.',
        'invite_copied' => 'Link di invito copiato',
        'invite_copy_failed' => 'Copia non riuscita. Seleziona il link e copialo a mano.',
        // ⚠️ ALSO AT THE TOP LEVEL, where Blade draws the same glyph. The
        // browser is only given this block: `task-create.js`, `list-inline.js`
        // and `task-drawer.js` (all three deleted 2026-09-18, round 5) used
        // to each paint a row's source link after a write the server did not
        // re-render; `ListHost.tsx` and `BoardHost.tsx` read this key as the
        // link's `aria-label` now, on an ordinary React re-render.
        'source_open' => 'Apri la pagina di origine',
        // ⚠️ THE TASK DETAIL PANEL'S OWN SOURCE ROW (work surfaces page 10),
        // drawn in the browser and needing its own three: the empty box's
        // placeholder, the attach button beside it, and the remove control —
        // `source_remove` matches the top-level key of the same name
        // verbatim, the `search`/`trash_*` precedent for a sentence with two
        // readers.
        'source_placeholder' => 'Incolla un link',
        'source_attach' => 'Allega',
        'source_remove' => 'Rimuovi il link di origine',
        // Il ✕ che toolbar-picker.js mette nella testata di ogni pannello.
        'close_panel' => 'Chiudi',
        'md_subtask_made' => "Sotto-attività creata: :title",
        'md_subtask_undo' => 'Annulla',
        'md_files_still_uploading' => "Attendi che il caricamento dei file sia completato.",
        'comment_empty' => 'Un commento non può essere vuoto.',
        'md_subtask_needs_selection' => "Evidenzia le parole che daranno il nome alla sotto-attività.",
        'md_page_cancel' => "Annulla",
        'md_page_save' => "Salva",
        'md_page_discard_title' => "Scartare le modifiche?",
        'md_page_discard' => "Scarta",
        'md_page_keep' => "Continua a modificare",
        'md_page_hide_keyboard' => "Nascondi la tastiera",
        'md_page_shared' => "Anche altre persone possono modificare questa attività. Se qualcuno cambia la descrizione mentre scrivi, il tuo salvataggio verrà fermato, così nessuna delle due versioni va persa.",
        'md_comment_placeholder' => "Fai una domanda o pubblica un aggiornamento…",
        'md_notified_one' => ":a riceverà una notifica",
        'md_notified_two' => ":a e :b riceveranno una notifica",
        'md_notified_three' => ":a, :b e :c riceveranno una notifica",
        'md_notified_many' => ":a, :b e altre :count persone riceveranno una notifica",
        'md_comment_photo' => "Foto o video",
        'md_comment_file' => "File",
        'md_comment_files_max' => "Un commento può portare al massimo :count file.",
        // ---- the trash screen. HERE AND NOT AT THE TOP LEVEL: window.t()
        // resolves against this group alone, so a key outside it renders as
        // its own name. Blade reads the two it also draws through dot
        // notation — __('app.js.trash_select_all') — rather than a second
        // copy, and TaskRuleViolation::taskNotPurgeable() reads
        // trash_cannot_purge the same way, so one sentence serves the
        // refusal and the screen that shows it.
        'trash_restored' => "Attività ripristinata.",
        'trash_kind_note' => 'Nota',
        'trash_deleted_notes' => 'Note eliminate',
        'trash_filter_all' => 'Tutti',
        'trash_filter_tasks' => 'Task',
        'trash_filter_notes' => 'Note',
        'trash_note_count' => '{0} note|{1} nota|[2,*] note',
        'trash_cannot_restore' => "Questa attività non può essere ripristinata.",
        'trash_purged' => "Eliminata definitivamente.",
        'saved_view_failed' => 'Impossibile salvare la vista.',
        'trash_cannot_purge' => "Impossibile eliminare definitivamente questa attività.",
        'trash_select_all' => "Seleziona tutto",
        'trash_select_none' => "Deseleziona tutto",
        'trash_bulk_restored' => ":count ripristinate.",
        'trash_bulk_purged' => ":count eliminate definitivamente.",
        'trash_bulk_partial' => ":done completate, :missed lasciate invariate.",
        'trash_empty_all' => 'Svuota il cestino',

        /*
         * ⚠️ TWO CHOICE STRINGS, PROJECTED WHOLE. The bin's count changes in
         * the browser after every act, so the sentence beside it has to be
         * chosen there — and `trans_choice` is a server function. What crosses
         * is Laravel's own `{0}|{1}|[2,*]` source, picked apart by `tChoice()`
         * in resources/js/web/t.ts. That covers the explicit-count and range
         * forms these three locales use and nothing else; a plural rule needing
         * more than that has to be chosen on the server and passed as a string.
         */
        'task_count_bare' => '{0} attività|{1} attività|[2,*] attività',
        'trash_item_count' => '{0} elementi|{1} elemento|[2,*] elementi',

        /*
         * ⚠️ THE MASTHEAD'S OWN COUNT — see the English file for the whole
         * decision. `task_count` where the whole set was in hand,
         * `task_count_more` where `/mine` has paged and the true total is a
         * COUNT nobody ran.
         */
        'task_count' => '{0} Nessun task|{1} 1 task|[2,*] :count task',
        'task_count_more' => '{0} Nessun task|{1} :count+ task|[2,*] :count+ task',
        'notes_count' => '{0} Nessuna nota|{1} 1 nota|[2,*] :count note',

        /*
         * Il verbo del pager — vedi la nota in `lang/en/app.php`: sostituisce
         * la frase `mine_truncated` presa in prestito, che restava ferma al
         * conteggio della prima pagina anche dopo un append.
         */
        'fetch_more' => 'Carica altri task',

        /*
         * La frase del limite di visualizzazione, composta dal client — vedi
         * la nota in `lang/en/app.php`. Stessa formulazione di
         * `mine_truncated`: cambia solo chi la compone, perché dopo un append
         * solo il client conosce il numero di righe a schermo.
         */
        'tasks_truncated' => 'Sono mostrati i primi :count task. Restringi l\'elenco con un filtro o una ricerca per vedere gli altri.',
        'trash_match_count' => '{0} corrispondenti|{1} corrispondente|[2,*] corrispondenti',

        /*
         * ⚠️ THESE EIGHTEEN ARE ALSO TOP-LEVEL KEYS IN THIS FILE, and the
         * duplication is deliberate rather than an oversight. The bin's
         * page was Blade and rendered them with `__()`; it is React now
         * and reads them through `PijuT`, which is fed by the `js` group
         * alone — while its masthead is STILL Blade until Phase 3 and
         * still reads `app.trash` and `app.trash_intro` server-side. One
         * sentence, two readers, and neither can see the other's group.
         *
         * `TranslationsAgreeTest` fails the build if a key in both groups
         * ever says two different things, which is the only real risk in
         * copying a string: `search` has been in both for far longer than
         * this and nothing was watching it.
         */
        'trash' => 'Cestino',
        'trash_search' => 'Cerca nel cestino',
        'search_clear' => 'Svuota la ricerca',
        'trash_empty' => 'Non è stato eliminato nulla.',
        'trash_no_results' => 'Nel cestino non c\'è nulla che corrisponda a «:term».',
        'trash_intro' => 'Le attività e le note eliminate restano qui per :days giorni, poi spariscono definitivamente.',
        'trash_no_repeat' => 'Un\'attività ripristinata non ricomincia a ripetersi: la sua regola di ripetizione è stata rimossa al momento dell\'eliminazione.',
        'trash_subtasks' => 'con :count sotto-attività',
        'trash_deleted_by_you' => 'eliminata da te',
        'trash_deleted_by' => 'eliminata da :name',
        'trash_expired' => 'In scadenza',
        'trash_days_left_one' => 'Ultimo giorno',
        'trash_days_left' => 'ancora :count giorni',
        'trash_restore' => 'Ripristina',
        'trash_purge' => 'Elimina definitivamente',
        'trash_select_row' => 'Seleziona :title',
        'trash_selected' => 'selezionate',
        'trash_clear_selection' => 'Esci dalla selezione',

        'trash_bulk_none' => "Non è stato possibile fare nulla.",
        'trash_still_there' => "Ancora :count nel cestino.",
        'trash_confirm_purge' => 'Eliminare definitivamente questa attività?',
        'trash_purge_cost' => 'Spariscono anche le sue sotto-attività e i suoi allegati, e non sarà possibile recuperarli.',
        'trash_purge_go' => 'Elimina definitivamente',
        'trash_confirm_purge_many' => 'Eliminare definitivamente gli elementi selezionati?',
        'trash_purge_many_cost' => 'Spariscono anche le loro sotto-attività e i loro allegati, e non sarà possibile recuperarli.',
        'trash_confirm_empty' => 'Svuotare il cestino?',
        'trash_empty_cost' => 'Tutto ciò che contiene viene eliminato definitivamente, allegati compresi, senza possibilità di recupero.',
        'trash_empty_go' => 'Svuota il cestino',
        'saved_for_everyone' => 'Salvato. Ora è così per chi in quest\'area di lavoro non ha scelto.',
        'confirm_for_everyone' => 'Rendere questa la scelta predefinita per chi in quest\'area di lavoro non ne ha una?',
        'confirm_for_everyone_go' => 'Rendila predefinita',
        // ---- time logging
        'no_time_logged' => 'Nessun tempo registrato.',
        // ⚠️ THE TASK DETAIL PANEL'S OWN HEADING AND FORM (page 10). Two of
        // these — `time_logged`, `log_time` — also name top-level keys, and
        // say the same thing verbatim; the rest are the manual entry's own
        // placeholders and prompt, which only ever draw in the browser.
        'time_logged' => 'Tempo registrato',
        'log_time' => 'Registra',
        'time_note_placeholder' => 'Nota (facoltativo)',
        'time_minutes_placeholder' => 'Minuti',
        'time_date_placeholder' => 'Data',
        'time_placeholder' => '90, 1h30, 1.5h',
        'time_amount' => 'Quanto tempo',
        'time_date' => 'Giorno in cui è stato svolto',
        'time_note' => 'Cosa hai fatto (facoltativo)',
        'time_entry_delete' => 'Elimina questa voce di tempo',
        'time_former_member' => 'Ex membro',
        // A note sheet's own expand button (phone).
        'note_full_screen' => 'Apri a schermo intero',
        'note_exit_full_screen' => 'Esci dallo schermo intero',
        'blocked_by_hint' => 'Questo task aspetta questi: completali prima.',
        'blocking_hint' => 'Questi task aspettano questo: completalo e possono partire.',
        'blocked_by_none' => 'Non lo sta bloccando nulla.',
        'time_amount_prompt' => 'Quanti minuti ci sono voluti?',
        'section_wip' => 'Schede insieme',
        'wip_none' => 'Nessun limite',
        'wip_within' => ':count su :limit che questa colonna vuole tenere insieme.',
        'wip_over' => 'Qui ce ne sono :count, contro i :limit che questa colonna vuole tenere insieme. Non viene bloccato nulla; finirne uno di solito costa meno che iniziarne un altro.',
        'wip_n' => ':count insieme',
        'live_one_waiting' => '1 aggiornamento in attesa',
        'live_many_waiting' => ':count aggiornamenti in attesa',
        'live_apply' => 'Mostrali',
        'task_is_gone' => 'Quel task non c\'è più: qualcuno l\'ha eliminato.',
        'timer_discard' => 'Scarta',
        'timer_discard_sure' => 'Vuoi scartarlo?',
        'timer_elsewhere' => 'in funzione su un altro task',
        // The task detail panel's own clock state (page 10) — the same fact
        // `timer_elsewhere` states about a DIFFERENT task, said here about
        // this one's.
        'timer_running' => 'In funzione…',
        'timer_unattended' => 'È in funzione da parecchio, quindi non viene compilato nulla al posto tuo. Di\' quanto è valso davvero il lavoro.',
        'time_not_understood' => 'Inserisci i minuti, oppure qualcosa come 1h30.',
        // ---- il cronometro dove sta la giornata, fase T2
        //
        // ⚠️ L'UNICO PUNTO DI QUESTA FUNZIONE IN CUI IL BROWSER COMPONE UNA
        // FRASE, e la compone con i parametri di `window.t()`, non incollando
        // frammenti. Il server questa frase non può scriverla: quando disegna un
        // riquadro non sa su quale ALTRA attività il cronometro sarà ancora in
        // funzione al momento della pressione, e nemmeno il riquadro lo sa.
        //
        // ⚠️ IL COSTO SI DICE PRIMA DELL'ATTO. "Ferma X e parti da qui" senza i
        // minuti è la stessa pressione con la conseguenza taciuta: il cronometro
        // che si sta fermando sta per diventare una riga nella tabella che legge
        // un finanziatore, e questo è l'unico momento in cui si mostra al lettore
        // cosa dirà quella riga.
        'run_swap_title' => 'Fermo l\'altro cronometro?',
        // ⚠️ IL SOGGETTO È IL CRONOMETRO, NON IL TASK. ":title è in funzione" fa
        // dire alla frase che è l'ATTIVITÀ a essere in funzione, che in italiano
        // non si dice di un task; il cronometro va nominato e il titolo diventa
        // il suo complemento. I due segnaposto restano quelli.
        'run_swap_body' => 'Il cronometro su :title è in funzione da :amount, ed è quanto viene registrato fermandolo.',
        'run_swap_confirm' => 'Fermalo e parti da qui',
        // ⚠️ RIFIUTA INVECE DI INDOVINARE, la regola di `proposedMinutes()`
        // detta al lettore. Oltre la soglia il server non propone alcuna cifra,
        // quindi non c'è niente di onesto che una pressione sola possa
        // registrare - e un numero plausibile è proprio ciò che la stessa
        // distrazione che ha lasciato andare il cronometro accetterebbe. Il
        // cronometro resta aperto e si sistema dove c'è una casella in cui
        // scrivere.
        //
        // ⚠️ NON NOMINA NESSUN NUMERO DI ORE: la soglia è
        // `TaskTimeService::RUNAWAY_HOURS` e una frase che la ripete sarebbe una
        // seconda copia da tenere allineata.
        'run_stop_unattended' => 'Quel cronometro è in funzione da troppo tempo per essere sistemato con una pressione sola. Apri il task e di\' quanto è valso il lavoro.',
        // ⚠️ IL PAVIMENTO SOTTO OGNI CHIAMANTE, e c'è perché il silenzio che
        // sostituisce nascondeva un controllo rotto per intero: il pulsante
        // Ferma del riepilogo serale passava la pressione a chi non aveva alcun
        // cronometro, riceveva un "no" silenzioso e non inviava niente, mentre
        // lo Scarta accanto funzionava. Ora dovrebbe essere irraggiungibile da
        // ogni schermata - ognuna passa prima il proprio cronometro - e se mai
        // ci si arriva di nuovo lo dirà.
        'run_stop_gone' => 'Qui non c\'è più nessun cronometro in funzione: forse è stato fermato in un\'altra scheda.',
        // ⚠️ ALTRE TRE CHE ESISTONO ANCHE AL PRIMO LIVELLO, per il motivo esatto
        // di `row_menu`: il gruppo di controlli disegnato in Blade legge
        // `app.run_start` e le due vicine, e lo stesso gruppo si costruisce
        // per un blocco appena rilasciato sul calendario di oggi — compito di
        // agenda.js finché non è stato cancellato (round 3, `697834c1`), ora
        // di `RunChip.tsx` — dove altrimenti solo un ricaricamento darebbe il
        // ▶. window.t() risolve solo dentro questo blocco, quindi senza le
        // copie quel blocco appena
        // rilasciato porterebbe etichette inglesi in ogni lingua.
        'run_start' => 'Avvia il cronometro qui',
        'run_stop' => 'Ferma il cronometro',
        'run_discard' => 'Scarta il cronometro',
        // Pausa/ripresa — vedi la nota sullo stesso cambio in `lang/en/app.php`.
        'run_pause' => 'Metti in pausa il cronometro',
        'run_resume' => 'Riprendi il cronometro',
        'due_today' => 'Oggi',
        'due_tomorrow' => 'Domani',
        'due_this_weekend' => 'Questo fine settimana',
        'due_next_monday' => 'Lunedì prossimo',
        'due_in_a_week' => 'Fra 7 giorni',
        'due_remove' => 'Togli la data',
        'due_date' => 'Scadenza',
        'duplicate_task' => 'Duplica task',
        'create_follow_up' => 'Crea task di seguito',
        'add_task_above' => 'Aggiungi task sopra',
        'add_task_below' => 'Aggiungi task sotto',
        'add_task_here' => 'Aggiungi task qui',
        'follow_up_created' => 'Task di seguito creato.',
        'duplicate_created' => 'Task duplicato.',
        'made_open' => 'Aprilo',
        'mark_complete' => 'Segna come completato',
        'mark_incomplete' => 'Segna come da fare',
        'convert_to' => 'Converti in',
        'convert_subtask' => 'Sotto-task',
        'convert_subtask_title' => 'Rendilo un sotto-task di…',
        'convert_note' => 'Nota',
        'convert_space' => 'Spazio',
        'open_task_details' => 'Apri i dettagli',
        'open_in_new_tab' => 'Apri in una nuova scheda',
        'open_in_new_window' => 'Apri in una nuova finestra',
        'open_in_web_app' => "Apri nell'app web",
        'link_menu' => 'Cosa puoi fare con questo collegamento',
        'copy_task_link' => 'Copia il link',
        'copy_note_link' => 'Copia il link della nota',
        'link_copied' => 'Link copiato',
        'delete_task' => 'Elimina task',
        'key_space' => 'Spazio',
        'confirm_milestone' => 'Trasformarlo in una milestone?',
        'confirm_milestone_cost' => 'Una milestone è una data sola, quindi la data di inizio verrà cancellata.',
        'confirm_milestone_go' => 'Trasforma in milestone',
        'confirm_note' => 'Trasformarlo in una nota?',
        'confirm_note_body' => 'Diventa una nota di questo spazio, e il task finisce nel cestino.',
        'confirm_note_keeps' => 'Restano solo il titolo e la descrizione.',
        'confirm_note_loses' => 'Assegnatario, date, etichette e commenti finiscono nel cestino insieme al task. I file vanno con la nota.',
        'confirm_note_go' => 'Trasforma in nota',
        // ⚠️ NOMINA UNA CONCESSIONE DI ACCESSO, cosa che quasi nient'altro
        // in questo modulo fa: uno spazio nuovo è privato di chi lo crea, e
        // chi ha sotto-task qui va fatto entrare, altrimenti il suo lavoro
        // finisce dove non può aprirlo. Detto prima, non scoperto dopo.
        'confirm_space' => 'Trasformarlo in uno spazio?',
        'confirm_space_body' => 'Al posto di questo task nasce un nuovo spazio, e il task finisce nel cestino.',
        'confirm_space_subtasks' => 'I sotto-task diventano i task dello spazio e si portano dietro tutto.',
        'confirm_space_grants' => 'Chi li ha in carico viene aggiunto al nuovo spazio.',
        'confirm_space_loses' => 'Commenti, file ed etichette di QUESTO task finiscono nel cestino insieme a lui.',
        'confirm_space_go' => 'Trasforma in spazio',
        'note_menu' => 'Cosa puoi fare con questa nota',
        'note_labels' => 'Etichette',
        'note_move_to' => 'Sposta in',
        'note_duplicate' => 'Duplica nota',
        'note_move_to_space' => 'Sposta in uno spazio…',
        'note_move_to_space_title' => 'Sposta la nota in',
        'note_to_task' => 'Trasforma in task',
        'note_duplicated' => 'Nota duplicata',
        'note_moved' => 'Nota spostata',
        'note_converted_to_task' => 'Trasformata in task',
        'note_no_other_spaces' => 'Nessun altro spazio che puoi modificare in quest’area di lavoro',
        'notes_unfiled' => 'Non archiviate',
        'notes_index_title' => 'Note',
        'notes_index_empty' => 'Nessuna nota nei tuoi spazi, per ora.',
        'notes_pick_space' => 'In quale spazio va la nota?',
        'note_labels_none' => 'Questo spazio non ha ancora etichette',
        'note_edited_by' => 'Ultima modifica di :name',
        'note_gone_kept' => 'Questa nota è stata eliminata. Il tuo testo è ancora qui.',
        'desktop_note_forked' => 'Qualcun altro ha modificato questa nota. La tua versione è stata salvata come copia.',
        'description_kept_as_comment' => 'Qualcun altro ha modificato questa descrizione. La tua versione è stata salvata come commento.',
        'note_restored' => 'Nota ripristinata.',
        'note_download_rtf' => 'Scarica in formato RTF',
        'note_download_pending' => 'La nota è ancora in sincronizzazione. Riprova a scaricarla tra poco.',
        'note_download_docx' => 'Scarica come Word (.docx)',
        'note_download_odt' => 'Scarica come OpenDocument (.odt)',
        'note_download_md' => 'Scarica in Markdown',
        'note_share' => 'Condividi',
        'note_share_publicly' => 'Condividi pubblicamente…',
        'note_print' => 'Stampa la nota',
        'folder_download' => 'Scarica la cartella',
        'note_folder_actions' => 'Azioni della cartella',
        'note_linked_from' => 'Collegata da',
        'note_label' => 'Etichetta',
        'note_label_any' => 'Qualsiasi etichetta',
        'note_by' => 'Modificata da',
        'note_by_anyone' => 'Chiunque',
        'note_pin' => 'Fissa in alto',
        'note_unpin' => 'Togli da in alto',
        'note_open' => 'Apri la nota',
        'note_postit' => 'Apri come post-it',
        'postit_shade' => 'Riduci alla barra del titolo',
        'postit_unshade' => 'Riapri',
        'postit_close' => 'Chiudi questa nota',
        'postit_failed' => 'Non è stato possibile aprire quella nota.',
        'postit_float' => 'Sempre in primo piano',
        'postit_float_hint' => 'Tieni questa nota sopra le finestre delle altre app',
        'postit_colour_default' => 'Predefinito (:name)',
        // ⌃⌥N's new note (a post-it): the root key's js copy, the name it starts with.
        'note_untitled' => 'Nota senza titolo',
        'quick_note_nowhere' => 'Non c\'è ancora una bacheca in cui salvare una nota.',
        'shortcut_quick_task' => 'Aggiunta rapida di un\'attività',
        'shortcut_quick_note' => 'Aggiunta rapida di una nota',
        'shortcut_quick_clipboard' => 'Aggiunta rapida dagli appunti',
        'shortcuts_hint' => 'Scorciatoie da tastiera, da qualsiasi app.',
        'shortcut_none' => 'Disattivata',
        'shortcut_recording' => 'Premi i nuovi tasti… (Esc per annullare)',
        'shortcut_change' => 'Cambia',
        'shortcut_turn_off' => 'Disattiva',
        'shortcut_taken' => ':keys è già usato da un\'altra app.',
        'shortcut_same' => ':keys è già usata da un\'altra di queste scorciatoie.',
        'shortcut_modifier' => 'Usa due tra ⌃ ⌥ ⌘ (Ctrl, Alt, Win), oppure uno di questi con ⇧ Maiusc.',
        'shortcut_invalid' => ':keys non può essere usato come scorciatoia.',
        'shortcut_reserved' => ':keys appartiene al menu di :app.',
        'shortcut_unavailable' => 'Le scorciatoie da qualsiasi app non sono disponibili su questo computer.',
        'shortcut_unsaved' => 'Non è stato possibile salvare la scorciatoia. Riprova.',
        'focus_alerts' => 'Avvisami quando finisce una sessione o una pausa',
        'focus_alerts_on' => 'Attivo',
        'focus_alerts_turn_on' => 'Attiva',
        'focus_alerts_off' => 'Disattivo',
        'focus_alerts_hint' => 'Le impostazioni di sistema possono comunque bloccare le notifiche di :app.',
        'focus_alerts_failed' => 'Non è stato possibile cambiarlo. Riprova.',
        'note_delete' => 'Elimina la nota',
        'note_confirm_delete' => 'Eliminare questa nota?',
        // ---- lo schermo /notes esteso del desktop — copie js delle chiavi
        // radice sopra.
        'note_title' => 'Titolo',
        'note_title_placeholder' => 'Di cosa parla?',
        'note_body' => 'Nota',
        'note_read_only' => 'Puoi leggere questo spazio, quindi puoi leggerne le note. Per scriverne una servono i permessi di modifica sullo spazio.',
        'note_workspace' => 'Area di lavoro',
        'note_workspace_hint' => 'Dove verrà tenuta questa nota. Una nota resta nello spazio di lavoro in cui è stata scritta.',
        'note_board_pick_filter' => 'Scrivi per restringere l\'elenco…',
        'note_sort' => 'Ordine',
        'note_sort_manual' => 'Come le avete messe',
        'note_sort_name' => 'Nome, dalla A alla Z',
        'note_sort_edited' => 'Modificate di recente',
        'note_pinned_only' => 'Solo le note in evidenza',
        'note_shared_only' => 'Condivise pubblicamente',
        'notes_search' => 'Cerca nelle note',
        'notes_clear' => 'Azzera',
        'notes_empty_search' => 'Nessuna nota corrisponde a quello che hai chiesto.',
        'note_folder' => 'Cartella',
        'note_folder_or_new' => 'oppure una nuova cartella',
        'note_contents' => 'Contenuti',
        'note_pick' => 'Scegli una nota per leggerla.',
        'note_pick_hint' => 'Oppure scrivine una nuova.',
        'confirm_title' => 'Confermi?',
        'confirm_go' => 'Conferma',
        'confirm_cancel' => 'Annulla',

        // ---- la finestra che chiede di scrivere una riga (prompt-dialog.js).
        'prompt_go' => 'Salva',
        'prompt_create' => 'Crea',
        'prompt_copy' => 'Copia',
        'prompt_add' => 'Aggiungi',
        'prompt_name' => 'Nome',
        'prompt_link' => 'Link',
        'new_space_body' => 'Nasce privato. Puoi far entrare gli altri dalle sue impostazioni.',
        'new_team_body' => 'Un team è un gruppo a cui puoi dare in blocco l’accesso a uno spazio.',
        'prompt_workspace' => 'Area di lavoro',
        'section_name_label' => 'Nome della sezione',
        'copy_task_link_body' => 'Il browser non l’ha accettato. È selezionato — copialo da qui.',
        'result_kind_note' => 'Nota',
        'result_kind_file' => 'File',
        'folder_confirm_delete' => 'Eliminare questa cartella?',
        'folder_confirm_delete_cost' => 'Le note e le sottocartelle salgono di un livello.',
        'note_attach_file' => 'Allega un file',
        'note_history' => 'Cronologia',
        'note_history_empty' => 'Ancora nessuna versione precedente.',
        'note_version_restore' => 'Ripristina questa versione',
        'note_version_restored' => 'Versione ripristinata.',
        'note_save_as_template' => 'Salva come modello…',
        'note_template_name' => 'Nome del modello',
        'note_from_template' => 'Da modello',
        'note_from_template_menu' => 'Da modello…',
        'notes_new_note' => 'Nuova nota',
        'notes_blank_note' => 'Nota vuota',
        'notes_import_file' => 'Importa un file…',
        'notes_more' => 'Altro',
        'notes_move_to_folder' => 'Sposta nella cartella…',
        'notes_clear_all' => 'Cancella tutto',
        'notes_hide_list' => 'Nascondi l\'elenco',
        'notes_show_list' => 'Mostra l\'elenco',
        'notes_remove_filter' => 'Rimuovi filtro',
        'note_template_rename' => 'Rinomina il modello',
        'note_template_delete' => 'Elimina il modello',
        'note_template_saved' => 'Salvata come modello.',
        'note_templates_empty' => 'Ancora nessun modello. Salva una nota come modello dal suo menu.',
        'note_template_confirm_delete' => 'Eliminare questo modello? Le note create da esso restano.',
        'note_template_visible_hint' => 'Tutti in questo spazio di lavoro potranno usarlo.',
        'note_templates_manage' => 'Gestisci i modelli…',
        'note_templates_title' => 'Modelli di nota',
        'note_template_edit' => 'Modifica il modello',
        'note_template_title_label' => 'Titolo della nota',
        'note_template_body_label' => 'Contenuto',
        'note_template_updated' => 'Modello salvato.',
        'folder_new_sub' => 'Nuova sottocartella',
        'folder_move_to' => 'Sposta in…',
        'folder_depth_limit' => 'Le cartelle possono annidarsi al massimo su tre livelli.',
        'note_editing_now' => ':name sta modificando',
        'note_changed_elsewhere' => ':name ha salvato delle modifiche — le tue verranno conservate come copia.',
        'note_changed_elsewhere_anon' => 'Qualcuno ha salvato delle modifiche — le tue verranno conservate come copia.',
        'note_changed_idle' => 'Questa nota è stata modificata altrove — si aggiorna quando la lasci.',
        'note_ai_summarise' => 'Riassumi',
        'note_ai_rewrite' => 'Riscrivi',
        'note_ai_make_tasks' => 'Crea task da questa nota',
        'note_ai_insert_top' => 'Inserisci in cima',
        'note_ai_replace' => 'Sostituisci',
        'note_ai_menu' => 'IA',
        'note_ai_copy' => 'Copia',
        'note_ai_copied' => 'Copiato',
        'note_ai_working' => 'Sto leggendo la nota…',
        'rephrase_improve' => 'Migliora',
        'rephrase_shorten' => 'Accorcia',
        'rephrase_grammar' => 'Correggi la grammatica',
        'rephrase_warmer' => 'Più cordiale',
        'rephrase_urgent' => 'Più urgente',
        'rephrase_formal' => 'Più formale',
        'rephrase_simpler' => 'Più semplice',
        'note_backlinks' => 'Citata da',
        'desktop_folder_name' => 'Nome della cartella',
        'desktop_folder_new' => 'Nuova cartella',
        'desktop_folder_add' => 'Aggiungi cartella',
        'desktop_note_import' => 'Importa',
        'desktop_note_import_hint' => 'Markdown, Word o testo semplice. Una nota per file.',
        'desktop_note_drop_hint' => 'Rilascia per importare: Markdown, Word o testo semplice, una nota per file.',
        'desktop_note_import_nothing' => 'Non si è potuto leggere niente come nota.',
        'desktop_folder_rename' => 'Rinomina la cartella',
        'desktop_folder_rename_save' => 'Rinomina',
        'desktop_folder_delete' => 'Elimina la cartella',
        'desktop_folder_cancel' => 'Annulla',
        'desktop_sort_ascending' => 'Crescente',
        'desktop_sort_descending' => 'Decrescente',
        'desktop_sort_clear' => 'Rimuovi ordinamento',
        'desktop_timer_recent' => 'Timer recenti',
        'desktop_timer_search' => 'Cerca nei timer recenti',
        'desktop_timer_clear' => 'Svuota elenco',
        'desktop_timer_recent_empty' => 'Nessun timer recente. Avvia il cronometro di un’attività per aggiungerla qui.',
        'desktop_timer_restart' => 'Avvia timer: :title',
        'desktop_timer_remove' => 'Rimuovi dai recenti: :title',
        'desktop_timer_idle' => 'Nessun cronometro in corso.',
        'desktop_timer' => 'Cronometro',
        'desktop_run_presence' => 'Il timer in esecuzione',
        'converted_to_note' => 'Adesso è una nota.',
        'converted_to_space' => 'Adesso è uno spazio.',
        'no_parent_options' => 'Qui non c\'è nulla che possa contenere un sotto-task.',
        'settings_for' => 'Impostazioni di :name',
        'open_in_page' => 'Apri come pagina',
        'loading' => 'Caricamento…',
        'search' => 'Cerca',
        'search_placeholder' => 'Cerca spazi, attività, note e file…',
        'type_task' => 'Task',
        // ⚠️ THE HEADING OF THE MENU'S PRIORITY FLYOUT, and its aria-label.
        // The four ranks below are the rows in it — the same four the
        // drawer's picker and the list's cell offer, read here as
        // `priority_` + the column value.
        'priority' => 'Priorità',
        'priority_urgent' => 'Urgente',
        // ⚠️ LE ALTRE TRE, aggiunte per le targhette dell'aggiunta rapida.
        // La scheda ripiega solo su "Urgente"; una targhetta dice quella che è
        // stata scritta, e una lingua a cui ne mancassero tre mostrerebbe il
        // valore grezzo della colonna — una parola inglese, ovunque.
        'priority_low' => 'Bassa',
        'priority_medium' => 'Media',
        'priority_high' => 'Alta',
        'schedule_invalid_time' => 'Inserisci un orario tra 00:00 e 23:59.',
        'schedule_invalid_duration' => 'Inserisci una durata da 5 a 1440 minuti.',
        'schedule_save_failed' => 'Salvataggio non riuscito. Le modifiche sono ancora qui: riprova.',
        'schedule_use_value' => 'Usa questo valore',
        'schedule_month_year' => ':month :year',
        'schedule_month_1' => 'gennaio',
        'schedule_month_2' => 'febbraio',
        'schedule_month_3' => 'marzo',
        'schedule_month_4' => 'aprile',
        'schedule_month_5' => 'maggio',
        'schedule_month_6' => 'giugno',
        'schedule_month_7' => 'luglio',
        'schedule_month_8' => 'agosto',
        'schedule_month_9' => 'settembre',
        'schedule_month_10' => 'ottobre',
        'schedule_month_11' => 'novembre',
        'schedule_month_12' => 'dicembre',
        'schedule_weekday_1' => 'lun',
        'schedule_weekday_2' => 'mar',
        'schedule_weekday_3' => 'mer',
        'schedule_weekday_4' => 'gio',
        'schedule_weekday_5' => 'ven',
        'schedule_weekday_6' => 'sab',
        'schedule_weekday_7' => 'dom',
        'shared_task_unavailable' => 'Questa attività non è più disponibile.',
        'shared_no_subtasks' => 'Nessuna sotto-attività.',
        'shared_no_attachments' => 'Nessun allegato.',
        'shared_attachments_read_only' => 'I dettagli dei file sono disponibili. Questa app non supporta ancora l’apertura dei file.',
        'shared_edited' => 'Modificato',
        'shared_open_file' => 'Apri file',
        'shared_file_opening' => 'Apertura…',
        'shared_file_open_failed' => 'Non è stato possibile aprire il file.',
        'shared_file_gone' => 'Quel file non c’è più.',
        'shared_file_refused' => 'Questo telefono non ha il permesso di aprire quel file.',
        'shared_file_unpaired' => 'Questo telefono non è più abbinato.',
        'shared_file_share' => 'Condividi',
        'shared_file_no_preview' => 'Questo tipo di file non si può mostrare qui. Condividilo per aprirlo in un\'altra app.',
        'shared_file_remove' => 'Rimuovi questo file',
        'shared_file_remove_confirm' => 'Rimuovilo — non si può annullare',
        'shared_file_remove_failed' => 'Non è stato possibile rimuovere il file.',
        'shared_subtasks_count' => ':done su :total completate',
        'shared_profile_language_hint' => 'La lingua delle schermate supportate, delle pagine web e delle email.',
        'shared_profile_use_phone' => 'Usa quello del telefono',
        'shared_notes_empty' => 'Nessuna nota.',
        'shared_today_heading' => 'Oggi',
        'shared_today_empty' => 'Nessuna scadenza oggi.',
        'shared_waiting_heading' => 'In attesa di te',
        'shared_group_overdue' => 'In ritardo',
        'shared_group_week' => 'Questa settimana',
        'shared_group_later' => 'Più avanti',
        'shared_open_one' => ':count aperta',
        'shared_open_count' => ':count aperte',
        'scope_all' => 'Tutte le attività',
        'scope_assigned' => 'Assegnate a me',
        'scope_personal' => 'Attività personali',
        'shared_mine_personal_unknown' => 'Il tuo spazio personale non è ancora in questo elenco: questo dispositivo non sa ancora quale sia.',
        'shared_mine_assigned_unknown' => 'Le attività assegnate a te non sono ancora in questo elenco: questo dispositivo non sa ancora chi sei.',
        'shared_home_files_heading' => 'Ultimi file',
        'shared_home_files_empty' => 'Nessun file aggiunto di recente.',
        'shared_home_mentions_heading' => 'Ti hanno menzionato',
        'shared_home_mentions_empty' => 'Nessun commento su questo dispositivo ti menziona. Le menzioni nelle note non vengono cercate qui.',
        'shared_home_approvals_heading' => 'In attesa della tua approvazione',
        'shared_home_approvals_empty' => 'Non c’è nulla in attesa della tua approvazione.',
        'shared_home_approvals_heading_any' => 'In attesa di approvazione',
        'shared_home_approvals_empty_any' => 'Non c’è nulla in attesa di approvazione.',
        'shared_home_show_more_one' => 'Mostra ancora :count',
        'shared_home_show_more_count' => 'Mostra altri :count',
        'task_row_pending' => 'In attesa di sincronizzazione',
        'task_row_read_only' => 'Sola lettura',
        'type_milestone' => 'Milestone',
        'type_approval' => 'Approvazione',
        'approve' => 'Approva',
        'approval_approved' => 'Approvato',
        'approval_changes_requested' => 'Modifiche richieste',
        'approval_rejected' => 'Rifiutato',
        'new_label' => 'Nuova etichetta…',
        'unassigned' => 'Non assegnato',
        // ⚠️ THE PICKER SEARCHES ONLY WHERE THERE IS SOMETHING TO SEARCH —
        // the rule the user set on 2026-09-10: a board with more than ten
        // members gets a search box over the faces, a smaller one just shows
        // them. Blade's own assignee menu has no box at all, so these two are
        // new wording rather than a port. Kept apart from `people_search` /
        // `people_no_match`, which are the drawer's WATCHER picker and say a
        // different thing ("who can see this task").
        'assignee_search' => 'Cerca qualcuno…',
        'assignee_no_match' => 'Nessuno con questo nome.',
        'board_home' => 'Spazio principale',
        'board_make_home' => 'Rendilo lo spazio principale',
        'board_remove' => 'Togli da questo spazio',
        'board_added' => 'Aggiunto a :name',
        'board_removed' => 'Tolto da :name',
        'board_home_set' => ':name è ora lo spazio principale',
        'board_none_left' => 'Nessun altro spazio a cui aggiungerlo.',
        'board_no_match' => 'Nessuno spazio con questo nome.',
        'label_no_match' => 'Nessuna etichetta con questo nome.',
        'no_labels_add_below' => 'Nessuna etichetta. Aggiungine una sotto',
        'no_labels_in_space' => 'Nessuna etichetta disponibile in questo spazio',
        'labels_board' => 'Etichette dello spazio',
        'labels_mine' => 'Le mie etichette',
        'no_colleagues_in_space' => 'Nessun collega disponibile in questo spazio',
        'collaborators_need_space' => 'Aggiungi prima a uno spazio per consentire di aggiungere collaboratori',
        'board_confirm_assignee' => ':names non potrà più vedere questo task.',
        'board_remove_title' => 'Toglierlo lo stesso da questo spazio?',
        'board_remove_go' => 'Toglilo',
        'board_confirm_yes' => 'Togli lo stesso',
        'board_confirm_no' => 'Lascialo',
        'board_others' => '+:count altre',
        // Le strisce ripiegabili dell'agenda del giorno e l'etichetta per
        // saltare al giorno — prima solo a livello radice (`:1268-1271`,
        // `:1316`), non raggiungibile dal telefono. Stesse parole, copiate.
        'show_earlier_hours' => 'Ore precedenti',
        'hide_earlier_hours' => 'Nascondi le ore precedenti',
        'show_later_hours' => 'Ore successive',
        'hide_later_hours' => 'Nascondi le ore successive',
        'open_day' => 'Apri :date',
        'place_where' => 'Dove mostrarlo',
        'place_split' => 'Vista affiancata',
        'place_side' => 'Pannello laterale',
        'place_centre' => 'Al centro',
        'place_window' => 'Finestra',
        'place_page' => 'Apri come pagina',
        'drawer_resize' => 'Trascina per ridimensionare il pannello',
        // La frase che il pannello mostra mentre è PRONTO — aperto, agganciato
        // e vuoto. Stesse parole della chiave di primo livello.
        'drawer_pick_a_task' => 'Seleziona un task per vederne l\'anteprima',
        'add_to_board' => 'Aggiungi a uno spazio',
        'section' => 'Sezione',
        'section_unknown' => 'Sezione non presente in questo spazio',
        'board_name' => 'Nome spazio',
        'include_subtasks' => 'Includi i sotto-task',
        'personal_task' => 'Attività personale',
        'due' => 'Scadenza',
        'completed' => 'Completato',
        // Il pulsante di ordinamento di commenti e attività. La parola
        // è lo STATO — quale estremo della cronologia sta in cima.
        'oldest_first' => 'Meno recenti',
        'search_fields' => 'Cerca campi…',
        'add_people' => 'Persone su questa attività',
        'people_search' => 'Aggiungi qualcuno…',
        'people_no_match' => 'Nessuno con questo nome può vedere questa attività.',
        // La parola sopra la scorciatoia che il popover apre: chi chi legge
        // ha messo per ultimo su un'attività, ovunque. Dice COSA sono le
        // righe sotto: senza, un pugno di facce si legge come «le persone
        // che possono vedere questa attività», che è il risultato della
        // ricerca qui sotto e un'affermazione del tutto diversa.
        'people_recent' => 'Aggiunti di recente',
        // Il popover Accesso: chi può leggere questa attività, e tramite
        // quali spazi. Ora `TaskDetailView.tsx` disegna tutto — titolo,
        // avvertenza, i due pulsanti in fondo e le righe — sempre leggendo
        // `tasks.js.*`. Prima, Blade disegnava titolo/avvertenza/pulsanti e
        // task-drawer.js le righe, finché il round 5 (18-09-2026) non lo ha
        // cancellato.
        //
        // ⚠️ `access_partial` SI VEDE SEMPRE, anche quando non c'è nulla di
        // nascosto. L'elenco contiene solo gli spazi visibili a chi legge, e
        // un'avvertenza che comparisse solo quando c'è qualcosa da nascondere
        // sarebbe proprio la rivelazione che vuole evitare.
        // Il dialogo di unione — ora `MergeDialog` di `TaskDialogs.tsx`,
        // sempre leggendo `tasks.js.*`. Prima Blade disegnava la cornice e
        // task-drawer.js i numeri, finché entrambi non sono spariti col
        // round 5 (18-09-2026).
        //
        // ⚠️ `merge_bin_note` SI VEDE SEMPRE, non solo quando c'è una
        // conversazione da perdere: ripristinare il task assorbito restituisce
        // il titolo e la cronologia ma non i commenti, ed è l'unica cosa
        // dell'unione che non si deduce dai numeri sopra.
        'merge_duplicate' => 'Unisci un doppione…',
        'merge_search' => 'Trova il doppione…',
        'merge_no_match' => 'Nessun task con questo nome può essere unito a questo.',
        'merge_sentence' => '«:absorbed» sarà svuotato in «:survivor» e spostato nel cestino.',
        'merge_bin_note' => 'Ripristinarlo poi restituisce il task, non la conversazione.',
        'merge_swap' => 'Tieni «:title» invece',
        'merge_back' => 'Scegline un altro',
        'merge_confirm' => 'Unisci',
        'merge_nothing_moves' => 'Niente da spostare: è vuoto.',
        'merge_done' => 'Uniti. Spostati: :count.',
        'merge_failed' => 'Impossibile unire questi due.',
        'merge_comments' => ':count commento|:count commenti',
        'merge_attachments' => ':count file|:count file',
        'merge_subtasks' => ':count sotto-task|:count sotto-task',
        'merge_minutes' => ':count registrate',
        'merge_labels' => ':count etichetta|:count etichette',
        'merge_fields' => ':count risposta a un campo|:count risposte ai campi',
        'merge_followers' => ':count persona che segue|:count persone che seguono',
        'merge_spaces' => ':count spazio|:count spazi',
        'merge_dependencies' => ':count dipendenza|:count dipendenze',
        'merge_recurrence_stops' => 'La sua ripetizione si fermerà.',
        'access' => 'Chi può vederla',
        'access_title' => 'Chi può vedere questa attività',
        'access_partial' => 'Gli spazi che non puoi vedere non sono elencati.',
        'access_readers' => ':count in lettura',
        'access_none' => 'Questa attività non è in nessuno spazio che puoi vedere.',
        'access_failed' => 'Impossibile leggere chi può vederla.',
        'space_access_failed' => 'Impossibile leggere chi può vedere questo spazio.',
        'space_settings_failed' => 'Impossibile aprire le impostazioni.',
        'space_saved' => 'Salvato',
        'space_name_needed' => 'Uno spazio deve avere un nome.',
        'space_role_owner' => 'Proprietario',
        'space_role_editor' => 'Editor',
        'space_role_commenter' => 'Commentatore',
        'space_role_viewer' => 'Lettore',
        'space_share_off' => 'Togli dall’elenco',
        'space_shared_partly' => 'Lo spazio è stato creato, ma :count fra team e persone indicate non sono stati aggiunti.',
        'people_leave' => 'Lascia questa attività',
        'people_remove' => 'Togli :name',
        'no_field_matches' => 'Nessun campo con questo nome.',
        'no_team' => 'Non legati a un team',
        'newest_first' => 'Più recenti',
        'sort_order' => 'Ordine: :order prima',
        'reopen' => 'Riapri',
        'no_comments' => 'Nessun commento.',
        'comment_pin' => 'Fissa in alto',
        'comment_unpin' => 'Non fissare più',
        'comment_pinned' => 'Fissato',
        'comment_pinned_by' => 'Fissato da :name',
        'personal_note' => 'Nota personale',
        'personal_note_hint' => 'Solo tu puoi vederla',
        'comment_copy_link' => 'Copia il link al commento',
        'comment_link_copied' => 'Link copiato',
        'comment_link_copy_failed' => 'Non è stato possibile copiare il link. Apri il commento come pagina e copia l\'indirizzo dalla barra.',
        'comment_more' => 'Altro',
        'comment_add_reaction' => 'Aggiungi una reazione',
        // The task detail panel's own two (page 10): the caption over a
        // comment's mention list, and the name drawn in place of one whose
        // author account no longer resolves.
        'comment_mentioned' => 'Menzionati',
        'comment_unknown_author' => 'Utente eliminato',
        'comment_edit_save' => 'Salva',
        'comment_edit_cancel' => 'Annulla',
        'comment_reacted_by' => ':names ha reagito con :emoji',
        'comment_reacted_and_more' => ':names e altri :count',
        'timeline_capped' => 'Sono mostrate solo le ultime :count voci.',
        'someone_typing' => ':names sta scrivendo…|:names stanno scrivendo…',
        'someone_editing_description' => ':names sta modificando la descrizione…|:names stanno modificando la descrizione…',
        'delete_field_confirm' => 'Eliminare questo campo?',
        'delete_field_cost' => 'Con lui spariscono le risposte, su ogni task.',
        'choices_gone_confirm' => 'Salvare questa modifica alle scelte?',
        'choices_gone_body' => 'Togliere o rinominare una scelta la cancella da ogni task che l’aveva scelta.',
        'choices_gone_go' => 'Salva',
        'select_needs_choices' => 'Un elenco ha bisogno di almeno una scelta.',
        'when_today' => 'Oggi',
        'when_tomorrow' => 'Domani',
        'when_yesterday' => 'Ieri',
        // ⚠️ La metà lato browser di tasks.days_late — vedi il file inglese.
        'days_late' => ':count giorno di ritardo|:count giorni di ritardo',
        // The foot of the front page, whose label swaps as the mode does.
        'home_customise' => 'Personalizza',
        'space_card_refused' => 'Quello spazio non è più disponibile per te.',
        'home_arrange_done' => 'Fatto',
        'home_reset_confirm' => 'Ripristinare i widget?',
        'home_reset_body' => 'Ogni widget torna dove stava, comprese quelle che hai tolto, e le schede degli spazi puntano sugli spazi che hai fissato. I collegamenti rapidi restano come sono.',
        'home_reset_go' => 'Ripristina',
        'home_reset_links_confirm' => 'Ripristinare i collegamenti rapidi?',
        'home_reset_links_body' => 'La barra torna ai collegamenti con cui si parte, compresi quelli che hai tolto. I widget restano come sono.',
        // ⚠️ RIDISEGNATA DAL BROWSER — vedi il file inglese.
        'home_link_empty' => 'Nessun collegamento rapido. Premi Personalizza per rimetterne.',
        // ⚠️ NO PIPE HERE. window.t() substitutes `:params` and does NOT
        // select a plural form — a `one|many` string would reach the toast
        // with the pipe in it. The colon form needs no agreement.
        'shift_done' => 'Riprogrammate: :count',
        'delete_space_confirm' => 'Eliminare questo spazio e tutto ciò che contiene?',
        'space_template_saved' => 'Modello salvato.',
        'space_template_deleted' => 'Modello eliminato.',
        'delete_template_confirm' => 'Eliminare questo modello?',
        'use_space_template' => 'Usa modello',
        'delete_space_body' => 'Archiviarlo lo conserva e lo nasconde.',
        'follow' => 'Segui',
        'following' => 'Lo segui',
        'edit' => 'Modifica',
        'confirm_move_space' => 'Spostare questo task in un altro spazio?',
        'confirm_move_space_cost' => 'Perde la sezione e la sua posizione, e i sotto-task vanno con lui.',
        'confirm_move_space_go' => 'Sposta',
        'add_description' => 'Aggiungi una descrizione…',
        'add_label' => 'Aggiungi un\'etichetta…',
        'label_name' => 'Nome etichetta',
        'colour' => 'Colore',
        'create_label_named' => 'Crea “:name”',
        'label_already_here' => 'Già su questa attività',
        'assignee_short' => 'Responsabile',
        'assignee' => 'Assegnatario',
        'assigned_to' => 'Assegnata a',
        'collaborators' => 'Collaboratori',
        'add_collaborator' => 'Aggiungi collaboratore',
        'link_address' => 'Indirizzo',
        'no_description' => 'Nessuna descrizione.',
        'remove_label' => 'Togli l\'etichetta',
        'delete' => 'Elimina',
        'uploading' => 'Caricamento…',
        'delete_section_confirm' => 'Eliminare questa sezione?',
        'delete_section_cost' => 'Le sue attività passano a Nessuna sezione.',
        'delete_label_confirm' => 'Eliminare questa etichetta?',
        'delete_label_cost' => 'Viene tolta da ogni attività che la porta.',
        // ⚠️ LE STESSE DUE PAROLE DELLA PAGINA, ripetute in questo gruppo
        // perché window.t() risolve solo qui — le intestazioni <optgroup> del
        // selettore delle dipendenze sono disegnate nel browser.
        'unsectioned' => 'Nessuna sezione',
        'section_pick_hint' => ':name — clicca per cambiarla',
        'subtasks' => 'Sotto-task',
        'blocked_by_add' => 'Aggiungi qualcosa che deve aspettare…',
        'depends_removed' => 'Non è più bloccato da quello',
        'depends_remove' => 'Rimuovi questo blocco',
        'depends_cycle' => 'Si creerebbe un giro chiuso',
        // ⚠️ THE TASK DETAIL PANEL'S OWN TWO HEADINGS (page 10), matching
        // `blocked_by`/`blocking` at the top level verbatim — the same
        // sub-labels the old drawer already draws over these two lists,
        // never "Blocked by"/"Blocking". `dependency_add`/`dependency_remove`
        // are new: a generic ⊕/✕ pair shared by both sections, where the old
        // drawer's own add is one direction only and its other has none.
        'dependency_blocked_by' => 'Bloccato da',
        'dependency_blocking' => 'Blocca',
        'dependency_add' => 'Aggiungi',
        'dependency_remove' => 'Rimuovi',
        'depends_blocked_confirm' => 'È ancora bloccato da :count task non completato.|È ancora bloccato da :count task non completati.',
        'confirm_complete_title' => 'Completarlo lo stesso?',
        'confirm_complete_go' => 'Completa',
        'depends_blocked_row' => 'Bloccato da qualcosa di non completato',
        // La stessa frase di `blocked_flag` sopra — vedi lang/en/app.php.
        'blocked_flag' => 'Bloccato da :count task non completato|Bloccato da :count task non completati',
        'gantt_subtasks_deeper' => '{1} 1 altra dentro|[2,*] altre :count dentro',
        'gantt_summary_of' => 'Copre le sue sotto-attività',
        'gantt_links_undrawn' => '{1} 1 collegamento non disegnato qui|[2,*] :count collegamenti non disegnati qui',

        /*
         * ⚠️ TWO MORE ROW/HEADING WORDS THE `js` GROUP WANTED. Work surfaces
         * page 11 draws both in the browser: `done_section` is the tooltip on a
         * section heading's done flag (`list.blade.php:909`), and `sections`
         * names the static section chip a `/mine` row wears for a board the
         * reader does not arrange (`list-row.blade.php:426`'s
         * `aria-label="{{ __('app.sections') }}: {name}"`) — which that
         * partial's own comment calls "the only place the section is written
         * at all" on this page. Both were top-level keys only, and a `js` key
         * missing from all three locales renders as its own name with every
         * test still green.
         */
        'done_section' => 'Completa i task trascinati qui',
        'sections' => 'Sezioni',

        /*
         * ⚠️ THE WORKSPACE LENS'S TWO SENTENCES, so a React toolbar can say
         * them. `app.partials.workspace-lens` composes both server-side from
         * `request()->query()`; work surfaces page 11 rebuilds that strip in
         * the browser (the wire ships `workspaceLens`/`workspaces`, not a
         * finished note), so the words have to be reachable from there. Both
         * were top-level keys only, and `t()` renders a missing one as its own
         * name with every suite still green — which is what "Showing :name
         * only." was about to become on screen.
         */
        'workspace_lens_narrowed' => 'Stai vedendo solo :name.',
        'workspace_lens_clear' => 'Mostra tutte le aree di lavoro',

        /*
         * ⚠️ A CHECKBOX FIELD'S TWO WORDS, so a custom column can say "Yes"
         * rather than "1". Work surfaces page 11: `field-cell.blade.php` draws
         * a templated field through `TaskFieldService::display()`, which
         * returns the raw value for text/number/select — correct, those ARE
         * their own display value — and swaps a checkbox's `'0'`/`'1'` for
         * these two. The wire ships `fieldValues` raw (one string per answer,
         * not one rendered sentence per cell), so the swap happens in the
         * browser and the words have to be reachable from there. Both were
         * top-level keys only, and a `js` key missing from all three locales
         * renders as its own name with every test still green.
         */
        'field_yes' => 'Sì',
        'field_no' => 'No',

        /*
         * ⚠️ FOUR ROW WORDS THE `js` GROUP WAS MISSING, and `on_boards` is the
         * one that shows it was an oversight rather than a decision: its exact
         * sibling `blocked_flag` — the other count-bearing chip on the same
         * list row — has been here all along. Work surfaces page 11 needs all
         * four in the browser because `/mine`'s React list draws the shared-board
         * badge, the repeat chip, the promoted-parent chip and the "only me"
         * visibility cell itself, and a `js` key missing from all three locales
         * renders as its own name with every test still green.
         *
         * The COLUMN HEADINGS this row also needs (`tasks`, `task_visibility`,
         * `workspace`) are deliberately NOT here: they arrive already translated
         * on `columns[].label` from App\Services\Mine\MineScreen, which is
         * where a sentence that cannot change before the server speaks again
         * belongs.
         */
        'repeat' => 'Ripeti',
        'on_boards' => '{1} In 1 spazio|[2,*] In :count spazi',
        'subtask_of' => 'Sotto-task di :name',
        'visibility_only_me' => 'Solo io',
        'saving' => 'Salvataggio…',
        'saved' => 'Salvato',
        'save_failed' => 'Salvataggio non riuscito',
        'timeline_view' => 'Cronoprogramma',
        'gantt_view' => 'Gantt',

        // Una modifica che non ha lasciato il dispositivo. Vedi
        // web/offline/offline.ts: PijuT sostituisce :count ma non conosce la
        // forma `|` di Laravel, quindi lo script divide le due metà.
        'outbox_pending' => ':count modifica salvata su questo dispositivo, in attesa della rete.|:count modifiche salvate su questo dispositivo, in attesa della rete.',
        'outbox_parked' => ':count modifica è in attesa che tu acceda di nuovo.|:count modifiche sono in attesa che tu acceda di nuovo.',
        'outbox_refused' => ':count modifica non è stata salvata ed è stata scartata.|:count modifiche non sono state salvate e sono state scartate.',
        // ⚠️ QUELLO CHE IL PANNELLO DICE AL POSTO DI "Salvato" quando la
        // modifica è solo in coda. Le tre righe sopra sono la pillola, che
        // parla per tutta la coda; questa è la riga di stato sotto il pannello
        // che si sta guardando, e "Salvato" su una modifica che non ha lasciato
        // il dispositivo è la frase su cui si chiude il portatile.
        'outbox_saved_here' => 'Salvato su questo dispositivo, in attesa della rete.',
        // ⚠️ LA PAROLA HA SEGUITO IL COMPORTAMENTO. Prima era `outbox_dismiss`
        // — "Chiudi" — su un tocco che buttava via il lavoro di chi legge. Ora
        // apre il pannello: un comando che dice "Chiudi" non può essere quello
        // che scarta qualcosa che nessuno ha ancora visto.
        'outbox_review' => 'Guarda cosa non è stato salvato',

        // Il pannello che quel tocco apre: cosa è stato rifiutato, cosa c'è
        // ora sul server e le due risposte possibili. Vedi web/offline/offline.ts.
        'conflict_tray_title' => 'Modifiche non salvate',
        'conflict_tray_close' => 'Chiudi',
        // Di quale scrittura si tratta: l'azione e poi il task — oppure, per un
        // task mai creato, il titolo scritto nel compositore.
        'conflict_task' => 'Task n. :id',
        'conflict_act_complete' => 'Completamento',
        'conflict_act_reopen' => 'Riapertura',
        'conflict_act_create' => 'Creazione',
        'conflict_act_move' => 'Spostamento',
        'conflict_act_delete' => 'Eliminazione',
        'conflict_act_edit' => 'Una modifica',
        'conflict_yours' => 'Hai scritto',
        'conflict_theirs' => 'Ora sul server',
        // Un campo vuoto si dice a parole: reso come stringa vuota sembrerebbe
        // un errore di visualizzazione, non una risposta.
        'conflict_empty' => '(vuoto)',
        'conflict_keep_mine' => 'Tieni il mio',
        'conflict_keep_theirs' => 'Tieni il loro',
        'conflict_kept_mine' => 'Il tuo valore è stato salvato.',
        'conflict_kept_theirs' => 'Hai tenuto il valore che è sul server.',
        'conflict_sending' => 'Invio…',
        'conflict_send_failed' => 'Non è stato possibile inviarlo. È ancora qui.',
        'conflict_moved_again' => 'È cambiato di nuovo mentre stavi decidendo.',
        // Entrambe le metà, come per le tre della pillola: le divide lo script.
        'conflict_applied' => ':count altro campo di questa modifica è stato salvato.|:count altri campi di questa modifica sono stati salvati.',
        // I due rifiuti senza verdetto per campo: uno che il server ha respinto
        // e uno a cui non ha mai risposto.
        'conflict_exhausted' => 'Non è mai arrivata al server e la coda ha smesso di provarci.',
        'conflict_refused' => 'Il server non ha accettato questa modifica.',
        'conflict_forget' => 'Lascia perdere',
        'conflict_discard_hint' => 'Niente di ciò che resta in questo elenco è stato salvato. Scartandolo lo perdi per sempre.',
        'conflict_discard_all' => 'Scarta :count modifica|Scarta :count modifiche',

        // Le colonne a cui il pannello sa dare un nome. Tutte le altre sono
        // mostrate con il nome della colonna: una mappa che dovesse essere
        // completa sarebbe sbagliata, in silenzio, la settimana in cui viene
        // aggiunta una colonna. Le colonne che contengono id sono escluse di
        // proposito: `assigned_to` va in conflitto come due numeri, e chiamarlo
        // "Assegnatario" porrebbe una domanda a cui la risposta non risponde.
        'conflict_field_title' => 'Titolo',
        'conflict_field_description' => 'Descrizione',
        'conflict_field_priority' => 'Priorità',
        'conflict_field_due_date' => 'Scadenza',
        'conflict_field_due_time' => 'Ora',
        'conflict_field_start_date' => 'Data di inizio',
        'conflict_field_duration_minutes' => 'Durata',
        'conflict_field_source_url' => 'Link di origine',

        // Il banner su una pagina servita dalla cache del service worker.
        // Vedi tasks/offline-view.js.
        'offline_banner' => 'Sei offline. Quello che modifichi qui viene salvato su questo dispositivo e inviato al ritorno della rete.',
        'offline_limit' => 'Le pagine che non hai aperto non sono qui: aprile prima di perdere il segnale.',
        'offline_age_now' => 'Questa pagina è come il server l\'ha inviata l\'ultima volta.',
        'offline_age_minutes' => 'Questa pagina è di qualche minuto fa.',
        'offline_age_hours' => 'Questa pagina è di qualche ora fa.',
        'offline_age_days' => 'Questa pagina è di più di un giorno fa.',
        // ⚠️ SOMEBODY ELSE'S EDIT, ARRIVING WHILE THE PANEL IS OPEN. The
        // panel (`TaskSurface.tsx`, the drawer's successor since round 5,
        // 2026-09-18) re-fetches the task when live.js hears that a space it
        // is on moved, so prose can change under a reader who did nothing —
        // this is the line that tells them why, and it must not read as
        // their own save.
        'live_updated' => 'Aggiornata da un collega',
        // And the same pull refused. Deliberately not save_failed: the reader
        // saved nothing, and being told a save failed sends them looking for
        // work of their own to redo.
        'live_refresh_failed' => 'Impossibile aggiornare questa attività',
        // ⚠️ THE OTHER HALF OF A ROW'S DEADLINE. schedule-cell.js FETCHES the
        // task before it opens the "when" panel over a list row — a cell knows
        // a day and the panel commits five fields — so the press has a failure
        // of its own, before anything has been asked to save.
        'load_failed' => 'Caricamento non riuscito',
        'duration_unit_hour' => 'h',
        'duration_unit_minute' => 'min',
        // Trascinare una barra — un'attività che dura più giorni — o una delle
        // sue estremità. Lo faceva calendar-span.js, finché non è stato
        // cancellato (`b2aced05`); vedi `web/app/mine/spanDrag.ts`
        // ora, che lo porta riga per riga (lo dice il suo stesso docblock in
        // cima al file).
        'span_move_failed' => 'Spostamento non riuscito',
        // Trascinare una barra su un'ora di un giorno che essa attraversa —
        // condizione propria di agenda.js finché non è stato cancellato
        // (round 3, `697834c1`); vedi `agendaDrag.ts` ora.
        'span_not_on_a_clock' => "Il lavoro che dura più giorni si pianifica dall'attività stessa.",

        // ---- fasce orarie, da quando l'agenda le disegna vive (fase 4).
        //
        // ⚠️ `time_block` STA QUI OLTRE CHE AL LIVELLO SUPERIORE, come gia
        // fanno `row_menu` e `new_task`: l'interruttore del compositore e
        // costruito in JavaScript, e window.t() legge solo questo blocco.
        'time_block' => 'Fascia',
        'time_block_new' => 'Nuova fascia',
        // Il gruppo dei due pulsanti sopra il campo del compositore, per chi
        // non puo vedere quale dei due e acceso.
        'compose_mode' => 'Cosa crea',
        // ---- il menu contestuale su una fascia. Ha righe sue, perche una
        // fascia non e un task: niente priorita, niente assegnatario, niente
        // pannello. Segnarla come fatta non dice nulla del task che pianifica
        // — l'unica eccezione e la riga qui sotto, che lo dice apposta.
        'time_block_done' => 'Completata',
        'time_block_mark_done' => 'Segna come fatta',
        'time_block_mark_undone' => 'Segna come non fatta',
        // L'unica riga di questo pannello che tocca il task. Disegnata solo
        // dove la fascia porta `data-block-task-do`: il task esiste ancora,
        // non e gia completato, e chi legge puo modificarlo.
        'time_block_mark_done_complete' => 'Segna come fatta e completa il task',
        'time_block_task_complete_failed' => 'Fascia segnata come fatta, ma il task non e stato completato.',
        // Disegnata solo dove la fascia porta `data-block-open` - una fascia
        // libera non ha task, e un task che il lettore non vede piu non ha
        // link.
        'time_block_open_task' => 'Apri il task',

        // ---- Un evento di Google Calendar, che ha smesso di essere un link.
        'event_open_details' => 'Apri la riunione',
        'event_open_google' => 'Apri in Google Calendar',
        'event_hide' => 'Nascondi dal calendario',
        'event_show' => 'Mostra nel calendario',
        'event_hidden_note' => 'Nascosto: resta disegnato, in trasparenza, perché quell\'ora è comunque occupata.',
        'event_all_day' => 'Tutto il giorno',
        'event_calendar' => 'Calendario',
        // ── Il pannello Organizza (piano scroll calendario, decisione E) ──
        'arrange_tasks' => 'Organizza attività',
        'arrange' => 'Organizza',
        'arrange_list' => 'Elenco',
        'arrange_priority' => 'Priorità',
        'arrange_all_lists' => 'Tutti gli elenchi',
        'arrange_no_date' => 'Senza data',
        'arrange_filter' => 'Filtra',
        'arrange_overdue' => 'In ritardo',
        'arrange_hide_hierarchy' => 'Nascondi gerarchia attività',
        'arrange_hide_completed' => 'Nascondi attività completate',
        'event_organiser' => 'Organizzata da',
        'event_where' => 'Dove',
        'event_call' => 'Entra nella chiamata',
        'event_notes' => 'Note',
        'event_guests' => 'Invitati',
        'event_guests_some' => ':shown di :count mostrati',
        'event_you' => 'tu',
        'event_optional' => 'facoltativo',
        'event_reply_accepted' => 'Partecipa',
        'event_reply_declined' => 'Non partecipa',
        'event_reply_tentative' => 'Forse',
        'event_reply_needsaction' => 'Nessuna risposta',
        'event_attachments' => 'Allegati',
        'event_load_failed' => 'Non è stato possibile aprire la riunione. Potrebbe essere uscita dai sei mesi che questo calendario conserva.',
        'preview_file' => 'Anteprima del file',
        'download_file' => 'Scarica il file',
        'time_block_remove' => 'Rimuovi',
        'time_block_remove_confirm' => 'Rimuovere questa fascia?',
        'time_block_remove_body' => 'Il task resta intatto: se ne va solo il tempo che gli avevi riservato.',
        // ---- le righe della serie e l'editor della ripetizione, fase A2.
        // Disegnate solo dove il server ha messo `data-block-recurrence`, cosa
        // che fa solo dove la REGOLA stessa è leggibile e l'occorrenza è
        // ancora agganciata.
        'time_block_recur_repeat' => 'Ripeti…',
        'time_block_recur_edit' => 'Si ripete — modifica…',
        // ⚠ "Smetti di ripetere" È "rimuovi la serie", detto come lo vuole
        // chi legge invece che come lo fa l'endpoint.
        'time_block_recur_stop' => 'Smetti di ripetere',
        // ⚠ "Rimuovi" DIVENTA QUESTO ACCANTO A "Smetti di ripetere", e solo
        // lì. La parola nuda si legge come se potesse prenderle entrambe.
        'time_block_recur_remove_one' => 'Rimuovi questa fascia',
        'time_block_recur_remove_one_body' => 'La ripetizione continua: se ne va solo questa fascia.',
        'time_block_recur_stop_confirm' => 'Interrompere questa ripetizione?',
        // ⚠ QUELLO CHE PORTA VIA NON È SULLO SCHERMO: fasce in giorni che
        // questa pagina non mostra.
        'time_block_recur_stop_body' => 'Le fasce che ha già previsto per i giorni successivi vengono rimosse.',
        'time_block_recur_stop_kept' => 'Quelle già passate restano, e resta anche ogni fascia che hai spostato o ridimensionato.',
        'time_block_recur_new_title' => 'Ripeti questa fascia',
        'time_block_recur_new_body' => 'Questa fascia è la prima della serie. Le prossime due settimane compaiono appena salvi.',
        'time_block_recur_edit_title' => 'Cambia come si ripete',
        'time_block_recur_edit_body' => 'Le fasce ancora da venire vengono ridisegnate dalla nuova ripetizione. Quelle già passate mantengono la forma che avevano.',
        // ⚠ LA STESSA FRASE DELLA CHIAVE DI PRIMO LIVELLO, detta due volte di
        // proposito: window.t() legge solo questo blocco, e l'editor intercetta
        // da sé questo rifiuto per rimettere il cursore nel campo che lo ha
        // causato. `time_block_err_midnight` sta qui per lo stesso motivo.
        'time_block_recur_err_ends_past' => 'Una data di fine deve essere successiva a oggi, altrimenti non resta nulla da ripetere.',
        // ---- i ponti verso il focus e verso il tempo registrato (fase 7).
        //
        // ⚠️ LA RIGA "Apri nel focus" RIUSA `open_in_focus` PIÙ SOPRA e non ha
        // una chiave sua: è lo stesso gesto detto su un altro pannello, e una
        // seconda stringa è il modo in cui una parola finisce tradotta in due
        // modi.
        //
        // ⚠️ L'OFFERTA DOPO LO STOP NOMINA LA FASCIA CON LA SUA FINESTRA, non
        // col task: `:label` è "09:00 · 1h", costruito da
        // TaskTimeBlockService::windowLabel(). Il lettore ha appena fermato un
        // cronometro SUL task, quindi ripeterne il titolo direbbe due volte la
        // stessa cosa; quel che deve riconoscere è QUALE fascia si sta
        // segnando.
        'time_block_stop_confirm' => 'Segnare come fatta la fascia :label?',
        'time_block_stop_body' => 'Hai appena fermato un cronometro dentro il tempo che avevi riservato a questo task. Il task resta intatto in ogni caso.',
        // ---- e l'altra direzione: una fascia segnata dal suo menu, che offre
        // i minuti pianificati alla tabella che registra le ore. Chiesto solo
        // a chi ha acceso la casella in Impostazioni › Focus - vedi
        // `data-menu-log-time`.
        'time_block_log_confirm' => 'Registrare questo tempo?',
        // ⚠️ L'ULTIMA FRASE È QUELLA CHE SERVE DAVVERO. Questo AGGIUNGE una
        // registrazione: non sostituisce, non concilia e non limita nulla di
        // già registrato - quindi chi ha cronometrato il lavoro col
        // cronometro del pannello e poi segna la fascia sta per averle
        // entrambe, il che è giusto (sono due dichiarazioni sue) e non è
        // quello che le prime due frasi lasciano intendere da sole.
        'time_block_log_body' => 'La fascia è finita. Registra sul task i minuti che aveva pianificato: cambia la cifra se il lavoro è durato di più o di meno. I minuti che hai già registrato su questo task restano come sono.',
        'time_block_log_label' => 'Minuti',
        'time_block_log_go' => 'Registra il tempo',
        // Cosa dice la registrazione di essere, come `focus_timer_note` nomina
        // il conto alla rovescia che l'ha scritta.
        'time_block_log_note' => 'Fascia oraria',
        // ---- le righe in attesa del pianificatore (fase 5). ⚠️ QUI OLTRE CHE
        // AL LIVELLO SUPERIORE, come `time_block`: il server disegna la
        // barretta una volta e la si ridice dopo ogni rilascio — compito di
        // planner.js finché non è stato cancellato (`1bffc8a2`), di
        // `planRow.ts` (`fillTemplate()`) ora, letto da `PlanBacklog.tsx` — e
        // window.t() risolve solo su questo blocco. `:planned` e `:estimate`
        // arrivano già formattati da TasksAgenda.durationLabel(), il gemello
        // nel browser di DurationLabel::short() - così le due metà di una
        // stessa schermata non possono chiamare 90 minuti in due modi diversi.
        'plan_planned_of' => ':planned di :estimate pianificati',
        'plan_planned_only' => ':planned pianificati',
        // Le tre cifre dell'intestazione, ridette dopo un rilascio. ⚠️ E DALLA
        // FASE 10 CI SONO TUTTE E TRE, dove due mancavano con la motivazione
        // che la cifra del tempo libero è aritmetica di PlannerWeek e non ha
        // motivo di stare nel browser. Quella motivazione resta intatta ed è
        // il motivo per cui i NUMERI arrivano ancora dal server:
        // `GET /tasks/plan/head` li ricalcola con lo stesso metodo con cui la
        // pagina viene disegnata. Qui ci sono soltanto le loro PAROLE, che il
        // browser deve avere nella lingua di chi legge per scrivere una cifra
        // che gli è appena stata consegnata.
        'plan_capacity_planned' => 'Pianificato :amount',
        'plan_capacity_meetings' => 'Riunioni :amount',
        'plan_capacity_free' => 'Libero prima delle :until ~:amount',
        'plan_capacity_free_window' => 'Libero ~:amount su :from–:until',
        'plan_capacity_over' => 'Hai riservato più tempo di quello che questa giornata contiene.',
        // La nuova riga sul chip di un task, solo sull'agenda del giorno.
        'plan_time' => 'Pianifica il tempo…',
        // La voce di menu della riga in attesa nel pianificatore (fase 9): i ⋯
        // che hanno sostituito la maniglia, e la via della tastiera in questa
        // pagina.
        //
        // ⚠️ CHIAVE PROPRIA, benché chiami lo stesso planFor() di `plan_time`:
        // è il contrario della regola di `open_in_focus` poco sopra, e di
        // proposito. Lì due pannelli dicono la stessa parola perché l'atto è lo
        // stesso; qui la differenza sono i puntini. "Pianifica il tempo…"
        // promette una domanda, e su una fascia l'ora l'ha già scelta chi
        // punta; su una riga in attesa non c'è niente di scelto, l'orologio è
        // lì accanto e la riga prenota subito.
        //
        // ⚠️ E NON DICE "LIBERO". planFor() prende il prossimo intervallo di
        // cinque minuti da adesso — l'inizio della finestra disegnata in
        // qualsiasi giorno che non sia oggi — e non guarda nient'altro
        // sull'orologio: qui le fasce sovrapposte sono lecite.
        'plan_menu_next_slot' => 'Riserva la prossima fascia libera',
        'plan_menu_at' => 'Pianifica a un orario…',
        'plan_drop_ghost_block' => 'Blocco · :range',
        'plan_drop_ghost_move' => 'Sposta la scadenza alle :time',
        'plan_drop_booked' => 'Blocco aggiunto.',
        'plan_drop_moved' => 'Scadenza spostata.',
        // Plan §11: a free stretch on the clock, drawn quiet in the gap.
        'plan_free_time' => ':time liberi',
        'plan_at_lead' => 'Scegli un orario e per quanto tempo.',
        'plan_at_looking' => 'Cerco uno spazio libero…',
        'plan_at_found' => 'Il primo spazio libero è già compilato. Cambialo se ne volevi un altro.',
        'plan_at_no_gap' => 'Non c\'è niente di libero in questa giornata: quello che scegli si sovrapporrà a qualcos\'altro.',
        'plan_at_err_fields' => 'Indica un orario e una durata.',
        'plan_at_day' => 'Il :day',
        // ---- «Pianifica tu la mia giornata» (fase B2). ⚠️ QUI OLTRE CHE AL
        // LIVELLO SUPERIORE: window.t() risolve solo dentro questo blocco.
        'ai_plan_accept' => 'Pianifica queste',
        'ai_plan_waiting' => 'Sto leggendo la tua giornata…',
        'ai_plan_keep' => 'Tieni questa fascia',
        'ai_plan_start' => 'Inizio',
        'ai_plan_length' => 'Durata',
        'ai_plan_failed' => 'Non è stato possibile pianificare questa giornata.',

        // ---- "Pianifica con l'IA": tutto ciò che disegna web/planWithAi.ts.
        'ai_extract_title' => 'Pianifica con l\'IA',
        'ai_consent_title' => 'Inviare il tuo testo a Claude di Anthropic?',
        'ai_consent_body' => 'Le funzioni di IA inviano il testo che scegli ad Anthropic, che gestisce il modello di IA Claude: l\'attività o la nota su cui usi l\'IA (con i titoli delle sottoattività), oppure le note e i file che le chiedi di trasformare in attività, insieme al nome dello spazio e ai nomi delle sue sezioni ed etichette, per archiviare i risultati. Non viene inviato nulla se non lo consenti.',
        'ai_consent_allow' => 'Consenti',
        'ai_consent_decline' => 'Non ora',
        'ai_extract_intro' => 'Incolla quello che hai — appunti, un brief, uno scambio di email — e trascina i documenti che lo accompagnano. Non viene creato nulla finché non lo approvi.',
        'ai_extract_material_label' => 'Appunti e istruzioni',
        'ai_extract_material_placeholder' => 'es. Verbale della riunione di martedì. Marta si occupa della lettera agli sponsor, entro il 30. Qualcuno deve prenotare la sala.',
        'ai_extract_files_label' => 'Documenti',
        'ai_extract_files_hint' => 'PDF, immagini, Word, testo o CSV — fino a :max file, :size MB ciascuno.',
        'ai_extract_files_drop' => 'Trascina qui i documenti',
        'ai_extract_files_add' => 'oppure scegli dal computer',
        // The phone's attach control, in place of the drop zone (`PlanWithAiScreen`).
        'ai_extract_attach' => 'Allega un documento',
        // …and its camera, to photograph a page (`PlanWithAiScreen`).
        'ai_extract_scan' => 'Scansiona',
        // Scan refused the camera: the sentence and the way to Settings (`PlanWithAiScreen`).
        'ai_extract_camera_denied' => 'L’accesso alla fotocamera è disattivato. Puoi consentirlo nelle Impostazioni.',
        'ai_extract_open_settings' => 'Apri Impostazioni',
        'ai_extract_board_label' => 'Dove finiscono queste attività',
        'ai_extract_note' => 'Non è stato creato ancora nulla. Modifica quello che vuoi, togli la spunta a ciò che non ti serve, poi aggiungile.',
        'ai_extract_back' => 'Cambia il materiale',
        'spaces_search_placeholder' => 'Cerca spazi…',
        'show_archived' => 'Mostra archiviati',
        'ai_extract_go' => 'Trova le attività',
        'ai_extract_accept' => 'Aggiungi queste attività',
        'ai_extract_accept_count' => 'Aggiungi :count attività',
        'ai_extract_accept_one' => 'Aggiungi 1 attività',
        'ai_extract_waiting' => 'Sto leggendo quello che hai dato…',
        'ai_extract_keep' => 'Tieni questa attività',
        'ai_extract_field_title' => 'Titolo',
        'ai_extract_field_description' => 'Descrizione',
        'ai_extract_field_due' => 'Scadenza',
        'ai_extract_field_priority' => 'Priorità',
        'ai_extract_field_section' => 'Sezione',
        'ai_extract_field_labels' => 'Etichette',
        'ai_extract_none' => 'Nessuna',
        'ai_extract_failed' => 'Non sono riuscito a leggerlo.',
        'ai_extract_none_kept' => 'Spunta almeno un\'attività.',
        'ai_extract_added' => ':count attività aggiunte.',
        'ai_extract_added_one' => '1 attività aggiunta.',
        'ai_extract_partly' => 'Aggiunte :added attività su :count. Le altre sono ancora qui.',
        'ai_extract_remove_file' => 'Togli :name',
        'ai_extract_no_boards' => 'Non puoi ancora aggiungere attività a nessuno spazio.',
        'ai_extract_board_change_title' => 'Ricominciare su un altro spazio?',
        'ai_extract_board_change_body' => 'Queste attività sono state proposte per lo spazio che stai lasciando, e le loro sezioni ed etichette appartengono a quello. Le tue modifiche se ne vanno con loro, e ritrovare le attività è un\'altra richiesta all\'IA.',
        'ai_extract_board_change_go' => 'Cambia spazio',
        'ai_plan_err_step' => 'Inizio e durata cadono entrambi su un multiplo di cinque minuti.',
        'ai_plan_err_short' => 'Una fascia dura almeno :min minuti.',
        'ai_plan_err_frame' => 'È fuori dalle ore che questa giornata disegna.',
        // ⚠️ LA FRASE DEL SERVIZIO, detta senza il giro sul server che la
        // meriterebbe. "Pianifica il tempo…" alle 23:58 non ha spazio nemmeno
        // per la fascia piu corta, e il lettore deve sentire qui lo stesso
        // rifiuto che gli darebbe l'endpoint.
        'time_block_err_midnight' => 'Una fascia non può attraversare la mezzanotte. Accorciala, o falla iniziare più tardi.',

        // ---- Chiudere la giornata (fase S2). La struttura fissa del pannello
        // è di Blade e sta in cima al file; tutto quello che c'è qui lo disegna
        // plan-close.js dalla risposta dell'endpoint, e window.t() risolve solo
        // dentro questo blocco.
        //
        // ⚠️ TRE FRASI PER LA SERIE, NON UNA CON IL PLURALE: window.t() non
        // gestisce i plurali - il dialogo di eliminazione qui sotto separa a
        // mano le forme con la pipe proprio per questo.
        //
        // ⚠️ E ZERO NON È "0 giorni di fila". A chi sta per chiudere la sua
        // prima giornata si dice cosa ha davanti, non gli si mostra un
        // contatore a zero.
        'day_close_streak_none' => 'Nessuna serie ancora. Chiudere oggi la comincia.',
        'day_close_streak_one' => 'Una giornata chiusa di fila.',
        'day_close_streak_many' => ':count giornate chiuse di fila.',
        'day_close_closed_at' => 'Chiusa alle :time.',
        // I tre verbi. ⚠️ SONO SOLO TRE, e niente parte da solo: "Lascia
        // andare" esiste perché non dire niente sia una scelta e non una riga
        // scorsa via.
        'day_close_verb_done' => 'Fatto',
        'day_close_verb_tomorrow' => 'Domani',
        'day_close_verb_letgo' => 'Lascia andare',
        // Cosa dice una riga dopo che è stata decisa. ⚠️ LA RIGA RESTA, sempre:
        // si sta leggendo un resoconto, e una riga che sparisse appena risposta
        // toglierebbe la possibilità di rivedere cosa si è deciso.
        'day_close_said_done' => 'Fatto.',
        'day_close_said_tomorrow' => 'Domani, :when.',
        // "a un", non "ad un" — la d eufonica vuole la vocale uguale.
        'day_close_said_letgo' => 'Rimandato a un altro giorno.',
        // ⚠️ L'UNICO AVVISO DI QUESTO PANNELLO. Ogni rifiuto che riguarda la
        // giornata di chi legge è scritto sulla riga; questo è per quando il
        // server non risponde affatto, l'unica cosa su cui una notifica
        // nell'angolo è onesta.
        'day_close_failed' => 'Non è stato possibile leggere questa giornata.',
        // Il piede, quando la giornata è già chiusa: il tasto salva solo la
        // riga di testo, quindi l'etichetta smette di promettere un gesto già
        // fatto.
        'day_close_save' => 'Salva questa riga',

        // ---- I due estremi della settimana (fase W2). Le parti fisse dei due
        // pannelli sono di Blade e stanno al primo livello; qui c'è solo quello
        // che plan-week.js disegna dalla risposta dell'endpoint, e window.t()
        // risolve su questo blocco e basta.
        //
        // ⚠️ TRE FRASI PER LA SERIE E NON UNA CON IL PLURALE, e lo zero non è
        // "0 settimane di fila" - il ragionamento di `day_close_streak_*`,
        // parola per parola. window.t() non fa plurali.
        'week_close_streak_none' => 'Nessuna serie ancora. Chiudere questa settimana la comincia.',
        'week_close_streak_one' => 'Una settimana chiusa di fila.',
        'week_close_streak_many' => ':count settimane chiuse di fila.',
        // Il piede, quando la settimana è già chiusa: la pressione lascia solo
        // la nota, quindi l'etichetta smette di promettere un atto già avvenuto.
        'week_close_save' => 'Salva questa riga',
        // ⚠️ GLI UNICI DUE AVVISI D'ANGOLO DI QUESTI PANNELLI - lo stack che non
        // risponde affatto. Tutto il resto o va a buon fine, o lo dice dove è
        // successo.
        'week_close_failed' => 'Non è stato possibile leggere questa settimana.',
        'week_open_saved' => 'Salvato.',
        'week_open_moved' => 'Riga :n',
        // ⚠️ LE DUE ETICHETTE DELLE RIGHE, e stanno qui e non al primo livello
        // perché è plan-week.js a COSTRUIRE quelle righe dalla risposta
        // dell'endpoint: Blade non scrive nessuna delle due parole. La spunta
        // dice "mantenuto" e non "fatto": spuntarla non completa nessuna
        // attività, perché un proposito non è mai stato un'attività.
        // Invariabile come `day_close_verb_done` ("Fatto"), che è l'idioma del
        // modulo per un'etichetta di stato. La spunta su un giorno si limita a
        // RACCONTARE quello che ha deciso il rituale quotidiano: chiudere la
        // settimana non chiude nessuno dei suoi giorni.
        'week_close_held' => 'Mantenuto',
        // ⚠️ "GIORNATA" E NON "GIORNO": quello che il rituale quotidiano chiude
        // è la giornata di lavoro, non la casella del calendario, ed è la parola
        // che il resto del modulo usa per la stessa cosa.
        'week_close_day_closed' => 'Questa giornata è chiusa',
        'week_close_last_button' => 'Chiudi la settimana scorsa',

        // Il testo fisso dei pannelli di chiusura giorno/settimana (mobile
        // web-parity F) — vedi la stessa nota in lang/en/app.php.
        'day_close_words_title' => 'Chiudi la giornata',
        'day_close_words_lead' => 'A cosa serviva oggi, e cosa ne è stato. Qui non succede niente da solo.',
        'day_close_words_done_title' => 'Finito oggi',
        'day_close_words_group_planned' => 'Con del tempo riservato',
        'day_close_words_group_offplan' => 'Fuori programma',
        'day_close_words_unfinished_title' => 'In programma, ancora aperto',
        'day_close_words_unreached_title' => 'In scadenza oggi, senza tempo riservato',
        'day_close_words_note_label' => 'Una riga su oggi',
        'day_close_words_note_placeholder' => 'Qualcosa che vale la pena ricordare.',
        'day_close_words_confirm' => 'Chiudi la giornata',
        'day_close_words_empty' => 'Niente da decidere. La giornata è tua da chiudere.',
        'week_open_words_title' => 'A cosa serve questa settimana',
        'week_open_words_lead' => 'Fino a cinque righe, con parole tue. Si possono cambiare per tutta la settimana: è un segnalibro, non un lucchetto.',
        'week_open_words_label' => 'Riga :n',
        'week_open_words_move_up' => 'Sposta la riga :n in su',
        'week_open_words_move_down' => 'Sposta la riga :n in giù',
        'week_open_words_placeholder' => 'A cosa serve questa settimana?',
        'week_open_words_save' => 'Salva',
        'week_close_words_title' => 'Chiudi la settimana',
        'week_close_words_lead' => 'A cosa serviva la settimana, e cosa ne è stato. Qui non succede niente da solo.',
        'week_close_words_intentions_title' => 'A cosa serviva la settimana',
        'week_close_words_days_title' => 'I giorni',
        'week_close_words_note_label' => 'Una riga sulla settimana',
        'week_close_words_note_placeholder' => 'Qualcosa che vale la pena ricordare.',
        'week_close_words_confirm' => 'Chiudi la settimana',
        'week_close_words_empty' => 'Per questa settimana non c\'è niente scritto. Puoi comunque chiuderla.',

        'confirm_delete' => 'Eliminare? Non si può annullare.',
        'confirm_delete_comment' => 'Eliminare questo commento?',
        'report' => 'Segnala',
        'report_title' => 'Segnalare questo contenuto?',
        'report_body' => 'Gli amministratori dell’area di lavoro ricevono il testo, il nome dell’autore, il tuo nome e il tuo indirizzo email. Se l’ha scritto un amministratore, o non ce ne sono altri, la segnalazione va al team di :app.',
        'report_to_admins' => 'Agli amministratori',
        'report_to_team' => 'Al team di :app',
        'report_sent_admins' => 'Segnalazione inviata agli amministratori dell’area di lavoro.',
        'report_sent_team' => 'Segnalazione inviata al team di :app.',
        'report_failed' => 'Non è stato possibile inviare la segnalazione. Controlla la connessione e riprova.',
        'confirm_delete_attachment' => 'Eliminare questo file?',
        'confirm_delete_forever' => 'Non si può annullare.',

        // Il dialogo di eliminazione. Vedi il file inglese per il perché delle
        // due forme separate da pipe e per cosa distingue queste chiavi da
        // `confirm_delete` qui sopra.
        'delete_title' => 'Eliminare questo task?',
        'delete_bin_note' => 'Finisce nel cestino, e da lì puoi recuperarlo.',
        'delete_kept_note' => ':count sotto-task sta su uno spazio suo, quindi resta lì qualunque cosa scegli.|:count sotto-task stanno su spazi loro, quindi restano lì qualunque cosa scegli.',
        'delete_question' => 'E il sotto-task che ha sotto?|E i :count sotto-task che ha sotto?',
        'delete_take' => 'Elimina anche quello|Elimina anche quelli',
        'delete_take_note' => ':count sotto-task va nel cestino con lui.|:count sotto-task vanno nel cestino con lui.',
        'delete_keep' => 'Tienilo|Tienili',
        'delete_keep_note' => 'Diventa un task a sé, dove stava questo.|Diventano task a sé, dove stava questo.',
        'delete_go' => 'Elimina',
        'delete_failed' => 'Non è stato possibile calcolare cosa comporta questa eliminazione.',
        'delete_unavailable' => 'La finestra di eliminazione non si è caricata. Ricarica la pagina e riprova.',
        'delete_undo_note' => 'Spostato nel cestino.',
        'delete_undo' => 'Annulla',
        'delete_undo_failed' => 'Non è stato possibile rimetterlo a posto. Apri il cestino e ripristinalo da lì.',
        'assignee_no_access' => 'Non vede questo spazio. Aggiungerlo prima?',
        'add_to_space' => 'Aggiungi allo spazio',
        'move_failed' => 'Spostamento non riuscito',
        'move_done' => 'Spostato.',
        'move_undo' => 'Annulla',
        'moved_up' => 'Spostato in su.',
        'moved_down' => 'Spostato in giù.',
        'moved_to_section' => 'Spostato in :name.',
        // La maniglia delle attività secondarie nel pannello. Le righe della
        // lista leggono `app.drag_hint` da Blade; questa lista è costruita
        // in JavaScript e window.t() risolve solo dentro questo gruppo.
        'drag_hint' => 'Trascina per riordinare',
        // ⚠️ THE SECTION HEADING'S GRIP SAYS SOMETHING ELSE, and the two are
        // NOT interchangeable. `list.blade.php:848-851` gives that grip
        // `title="{{ __('app.drag_hint') }}"` — the ROOT key, "Drag to move" —
        // while the `js` group's own `drag_hint` above reads "Drag to reorder"
        // and is what the browser modules already say elsewhere. A React
        // heading reaching for the `js` one would quietly reword a control
        // that has said the same thing since it shipped, so the root wording
        // arrives here under its own name.
        'section_drag_hint' => 'Trascina per spostare',
        // ---- le righe dei sotto-task nel pannello, costruite in JavaScript e
        // quindi lette da window.t(). ⚠️ Chiavi che esistono anche al livello
        // principale: window.t() risolve solo dentro questo gruppo.
        'nested_subtasks' => 'Ha sotto-task propri — aprilo per vederli',
        // The completion tick's list glyph and the toast after completing a parent
        // that still has open sub-tasks (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md).
        'open_subtasks_tick' => ':count sotto-task aperto|:count sotto-task aperti',
        'open_subtasks_note' => ':count sotto-task ancora aperto|:count sotto-task ancora aperti',
        'complete_open_subtasks' => 'Completali',
        'clear_date' => 'Cancella la data',
        'previous_month' => 'Mese precedente',
        'this_month' => 'Questo mese',
        'next_month' => 'Mese successivo',
        'subtask_set_due' => 'Imposta una scadenza',
        'subtask_assign' => 'Assegna questo sotto-task',
        'subtask_open' => 'Apri questo sotto-task',
        'row_menu' => 'Altre azioni',
        'subtask_rename' => 'Rinomina questo sotto-task',
        'subtask_confirm_delete' => 'Eliminare questo sotto-task?',
        'subtask_sorted_no_drag' => 'Con un filtro o un ordinamento attivo i sotto-task non si trascinano. Scegli “Ordine manuale” e togli i filtri per riordinarli.',
        // ---- i pulsanti dell'outliner, e perché uno è spento
        'indent' => 'Rientra',
        'outdent' => 'Sporgi',
        'indent_no_sibling' => 'Non c\'è nulla sopra sotto cui annidarlo.',
        'indent_too_deep' => 'I sotto-task arrivano a cinque livelli, e questo è il quinto.',
        // ---- azioni multiple
        'bulk_actions' => 'Azioni sui task selezionati',
        'bulk_selected' => 'selezionati',
        'bulk_clear' => 'Annulla la selezione',
        'bulk_done' => ':count aggiornati.',
        'bulk_partial' => ':done aggiornati, :missed lasciati come erano.',
        'bulk_none' => 'Non è stato possibile cambiare nulla.',
        'bulk_deleted' => ':count eliminati.',
        'bulk_deleted_partial' => ':done eliminati, :missed lasciati come erano.',
        'bulk_select' => 'Selezione multipla',
        // La versione del telefono per la stessa voce (menu ⋯ e riga da
        // pressione prolungata) — il proprietario ha chiesto "Seleziona" solo
        // lì; `bulk_select` sopra resta "Selezione multipla" per il web.
        'bulk_select_short' => 'Seleziona',
        'bulk_cancel' => 'Annulla',
        'bulk_select_all' => 'Seleziona tutti',
        'bulk_select_none' => 'Deseleziona tutti',
        'bulk_deadline' => 'Scadenza',
        'bulk_no_deadline' => 'Nessuna scadenza',
        // The row's own picking box — `list-row.blade.php:199-200`. Root scope
        //    only until 2026-09-10, so React drew the bare key.
        'select_task' => 'Seleziona questo task',
        // ⚠️ DUPLICATED FROM THE ROOT SCOPE, the same way `field_yes`/`field_no`
        //    and `add_due_date` are. The column heading menu and the `+` panel
        //    are drawn by React and read these through `PijuT`, which is handed
        //    only the `js` array — the root-scope copies below it never reach a
        //    browser. A key missing from here renders AS ITS OWN NAME and
        //    passes every test in the suite, so these are checked by line
        //    number rather than assumed.
        'column_options' => 'Opzioni per :name',
        'group' => 'Raggruppa',
        'move_column' => 'Sposta colonna',
        'move_column_left' => 'Sposta a sinistra',
        'move_column_right' => 'Sposta a destra',
        'hide_column' => 'Nascondi colonna',
        'add_column' => 'Aggiungi colonna',
        'no_hidden_columns' => 'Tutte le colonne sono visibili.',
        'bulk_at_most' => 'Si possono modificare fino a :max attività alla volta.',
        'add_subtask' => 'Aggiungi un sotto-task…',
        'subtask_add' => 'Aggiungi',
        'bulk_delete_confirm' => 'Eliminare i task selezionati?',
        'notes_bulk_delete_confirm' => 'Eliminare le note selezionate?',
        'bulk_delete_body' => 'Finiscono nel cestino, e da lì puoi recuperarli.',
        'bulk_delete_cost' => 'I loro sotto-task vanno con loro — tranne quelli che stanno su uno spazio loro.',
        'new_space' => 'Nuovo spazio',
        'new_task' => 'Nuovo task',
        'new_team' => 'Nuovo team',
        'rename' => 'Rinomina',
        'delete_team_confirm' => 'Eliminare questo team?',
        'delete_team_cost' => 'Chi raggiunge uno spazio solo tramite lui perde l’accesso.',
        'open_in_tab' => 'Apri in una nuova scheda',
        'download' => 'Scarica',
        'preview' => 'Anteprima',
        'close' => 'Chiudi',
        'flash_dismiss' => 'Chiudi notifica',
        'previous' => 'Precedente',
        'next' => 'Successivo',
        'pdf_fallback' => 'Non si vede? Aprilo in una nuova scheda.',
        'media_fallback' => 'Non parte? Aprilo in una nuova scheda.',
        'text_too_large' => 'Troppo grande per mostrarlo qui. Aprilo in una nuova scheda.',
        'text_failed' => 'Impossibile mostrare questo file. Scaricalo invece.',
        'uploading_count' => 'Caricamento :done di :total…',
        'upload_partial' => ':failed di :total non sono stati aggiunti.',
        // ⚠️ MIRRORED FROM THE TOP LEVEL, VERBATIM — `AttachmentUploader.tsx`'s
        // own drop zone (page 10), read here because window.t() only sees
        // this block. `app.attachment_drop_lead`/`app.attachment_drop_sub`
        // say the same thing for the Blade drawer's identical control.
        'attachment_drop_lead' => 'Trascina qui i file per allegarli',
        'attachment_drop_sub' => 'oppure fai clic per sceglierli — fino a :mb MB ciascuno',
        // ⚠️ THE PANEL'S OWN THREE, WHERE THE WHOLE SHEET TAKES A DROP —
        // `AttachmentUploader.tsx`. The two above still say the drawer-less
        // page's version, where the zone is the only drop target there is.
        'attachment_add' => 'Aggiungi file',
        'attachment_drop_anywhere' => 'oppure trascinali in un punto qualsiasi di questo pannello — fino a :mb MB ciascuno',
        'attachment_added' => 'File allegato|:count file allegati',
        'no_writable_space' => 'Non puoi ancora aggiungere task a nessuno spazio.',
        'schedule_none' => 'Nessuna data',
        'repeat_daily' => 'Ogni giorno',
        'repeat_weekly' => 'Ogni settimana',
        'repeat_monthly' => 'Ogni mese',
        'repeat_yearly' => 'Ogni anno',
        'repeat_weekly_on' => 'Ogni settimana (:day)',
        'repeat_monthly_on' => 'Ogni mese (:day)',
        'repeat_yearly_on' => 'Ogni anno (:day)',
        'repeat_weekdays' => 'Ogni giorno feriale (lun – ven)',
        'repeat_custom' => 'Personalizzato',
        'repeat_none' => 'Non si ripete',
        'reminder_none' => 'Nessun promemoria',
        'reminder_on_time' => 'In orario',
        'reminder_5_min' => '5 minuti prima',
        'reminder_30_min' => '30 minuti prima',
        'reminder_1_hour' => '1 ora prima',
        'reminder_1_day' => '1 giorno prima',
        'reminder_2_days' => '2 giorni prima',
        'reminder_1_week' => '1 settimana prima',
        'reminder_past' => 'Quel promemoria è già passato',
        'schedule_end_before_start' => "La fine deve essere dopo l'inizio",
        'schedule_end_too_soon' => 'Il blocco più breve è di :minutes minuti',
        'schedule_time_not_understood' => 'Non è un orario. Prova 9:30, 930 oppure 9pm',
        'schedule_no_time' => 'Nessun orario',
        // ⚠️ La cornice del pannello di pianificazione, copiata dal gruppo
        // principale — vedi lang/en/app.php.
        'start' => 'Inizio',
        'schedule_end' => 'Fine',
        'due_time' => 'Ora',
        'all_day' => 'Tutto il giorno',
        'schedule_tab_date' => 'Data',
        'schedule_tab_duration' => 'Durata',
        'quick_today' => 'Oggi',
        'quick_tomorrow' => 'Domani',
        'quick_next_week' => 'Prossima settimana',
        'quick_tonight' => 'Stasera',
        'schedule_reminder' => 'Promemoria',
        'reminders' => 'Promemoria',
        'reminders_notify_me' => 'Avvisami',
        'reminder_add' => 'Aggiungi un promemoria',
        'reminder_remove' => 'Rimuovi promemoria',
        'reminder_at_time' => 'A un orario…',
        'reminder_needs_due' => 'Dai una scadenza all\'attività per ricevere un promemoria prima.',
        'schedule_clear' => 'Cancella',
        'schedule_ok' => 'Conferma',
        'repeat_every' => 'Ogni',
        'repeat_on_days' => 'In questi giorni',
        'repeat_mode' => 'Quando compare il prossimo',
        'repeat_on_schedule' => 'Alla sua data, completato o no',
        'repeat_after_completion' => 'Quando completo questo',
        'repeat_ends_never' => 'Mai',
        'repeat_ends_on' => 'Fino al',
        'repeat_max_occurrences' => 'Numero di volte',
        'schedule_zone_note' => 'Gli orari sono quelli del tuo orologio, :zone. Un’attività per le nove è per le nove ovunque tu sia.',
        'schedule_times_on_due_day' => 'Gli orari si riferiscono al giorno di scadenza',
        'schedule_duration_capped' => 'Accorciata per rientrare nella giornata',
        'schedule_repeat_failed' => 'Le date sono state salvate. La ripetizione no.',

        // ---- l'intestazione di sezione nella lista: il "+" e i "…" che vi
        // compaiono. QUI e non al livello superiore: window.t() risolve solo
        // dentro questo gruppo, e il menu è costruito in JavaScript. I due
        // PULSANTI sono di Blade e leggono le stesse chiavi con la notazione
        // puntata — __('app.js.section_actions') — invece di una seconda
        // copia che si scosta.
        'section_add_task' => 'Aggiungi un compito a questa sezione',
        // ⚠️ THE ROW UNDER A SECTION, where the heading's `+` above is the
        // same door from the strip. `list.blade.php:1072-1079` draws this one
        // server-side from the ROOT `app.add_task`, so it never needed a `js`
        // twin until the React list drew it too — same three words, checked
        // against the root entry rather than translated afresh.
        'add_task' => 'Aggiungi task',
        'section_actions' => 'Azioni della sezione',
        'column_actions' => 'Azioni della colonna',
        'hide_lane_last' => 'Non puoi nascondere l\'ultima colonna',
        'hide_lane' => 'Nascondi questa colonna',
        'hidden_lanes' => 'Colonne nascoste',
        'rename_section' => 'Rinomina sezione',
        'collapse_section' => 'Comprimi o espandi questa sezione',
        'section_description' => 'Descrizione della sezione',
        'section_add_description' => 'Aggiungi descrizione',
        'section_description_placeholder' => 'A cosa serve questa sezione?',
        'add_section' => 'Aggiungi sezione',
        'add_section_before' => 'Prima di questa',
        'add_section_after' => 'Dopo questa',
        'duplicate_section' => 'Duplica sezione',
        'duplicate_here' => 'In questo spazio',
        'duplicate_to_space' => 'In un altro spazio…',
        'duplicate_to_new' => 'In un nuovo spazio…',
        'section_subtasks' => 'Espandi o riduci i sotto-compiti',
        'section_sections' => 'Espandi o riduci le sezioni',
        'expand_all' => 'Espandi tutto',
        'collapse_all' => 'Riduci tutto',
        'hide_empty_sections' => 'Nascondi le sezioni vuote',
        'show_empty_sections' => 'Mostra le sezioni vuote',
        'delete_section' => 'Elimina sezione',
        'new_section' => 'Nuova sezione',
        'section_name_ask' => 'Nome della nuova sezione',
        'menu_back' => 'Indietro',
        // ---- la finestra "Duplica sezione". I suoi due PULSANTI e le sue
        // etichette sono di Blade e leggono queste chiavi con la notazione
        // puntata; la voce di menu che la apre è di JavaScript. Un solo
        // insieme di parole in entrambi i casi.
        'duplicate_to' => 'Duplica in',
        'duplicate_new_space' => '➕ Nuovo spazio…',
        'duplicate_new_space_name' => 'Nome del nuovo spazio',
        'duplicate_new_space_hint' => 'Lo spazio viene creato privato, con te come proprietario. Colore, icona e pubblico si impostano poi dalla sua intestazione.',
        'duplicate_name' => 'Nome della sezione',
        'duplicate_of' => 'Copia di :name',
        'duplicate_details' => 'Dettagli dei compiti',
        'duplicate_tasks' => 'Copia i compiti che contiene',
        'duplicate_description' => 'Descrizione',
        'duplicate_subtasks' => 'Sotto-compiti',
        'duplicate_labels' => 'Etichette',
        'duplicate_fields' => 'Campi personalizzati',
        'duplicate_assignee' => 'Assegnatario',
        'duplicate_followers' => 'Osservatori',
        'duplicate_activity' => 'Attività collegata',
        'duplicate_attachments' => 'Allegati',
        'duplicate_dependencies' => 'Dipendenze tra di loro',
        'duplicate_across_boards' => 'Le etichette e i campi che l\'altro spazio non ha vengono esclusi, e con loro chi non può aprirlo.',
        'duplicate_into_new_space' => 'Al nuovo spazio vengono aggiunte le etichette e i campi personalizzati usati da questo lavoro. Assegnatari e follower restano comunque esclusi: una copia non dà accesso a nessuno.',
        'duplicate_never' => 'Commenti, cronologia, tempo registrato e ricorrenze non vengono mai copiati, e le copie partono da fare.',
        'duplicate_dates' => 'Date',
        'duplicate_shift_to' => 'Fai partire le copie il',
        'duplicate_shift_hint' => 'Lascia vuoto per tenere le date che hanno. Indica un giorno e tutta la sezione si sposta: la data più vicina finisce qui e le altre mantengono la distanza da quella. Orari e durate non cambiano.',
        'duplicate_go' => 'Crea la nuova sezione',
        'duplicate_failed' => 'La sezione non è stata copiata.',
        // ---- aggiunta rapida: una casella che legge un task intero da una riga.
        //
        // ⚠️ LE PAROLE CON CUI SI SCRIVE UNA DATA NON SONO QUI. Stanno nel
        // blocco `quick_add_words` di primo livello, perché al browser viene
        // passato solo questo — il perché è spiegato in quel blocco.
        'quick_add_open' => 'Aggiunta rapida',
        'quick_add_title' => 'Aggiungi un task',
        'quick_add_title_many' => 'Aggiungi più task',
        'quick_add_remove_line' => 'Rimuovi questo task',
        'quick_add_placeholder' => 'domani 10:30-11:00 @chi /spazio #etichetta >Sezione',
        'quick_add_placeholder_tasks' => 'Chiama il dentista|Fissa una riunione|Ripara la macchina|Fai la spesa|Innaffia le piante',
        'quick_add_more_options' => 'Altre opzioni del task',
        'quick_add_attachment' => 'Allegato',
        'quick_add_note_placeholder' => 'Aggiungi una descrizione…',
        'quick_add_note_keys' => 'Aggiungi il task — ⌘/Ctrl + Invio, da entrambi i campi',
        'quick_add_paste_split' => 'La prima riga resta il nome; il resto diventa la descrizione.',
        'quick_add_split' => 'Aggiungi come descrizione',
        'quick_add_split_done' => 'Creati :count task in :board.',
        'quick_add_split_stopped' => 'Creati :count di :total. :error',
        'quick_add_undo' => 'Annulla',
        'quick_add_undone' => 'Rimesso nel campo. Non è stato creato nulla.',
        'quick_add_undo_failed' => 'Non è stato possibile annullare — aprilo ed eliminalo da lì.',
        'quick_add_clear' => 'Svuota il campo',
        'quick_add_duration_tip' => 'Aggiungi l\'ora di fine e prende anche la durata — :example',
        'quick_add_no_name' => 'Dai un nome al task — finora hai scritto solo una data, una persona o un\'etichetta.',
        'quick_add_name_in_note' => 'Quella è la descrizione — al task manca ancora un nome.',
        'quick_add_use_note_line' => 'Usa la prima riga come nome',
        'quick_add_create_label' => 'Crea l\'etichetta ":name"',
        // ⚠️ Detto accanto a ogni sezione conclusiva: archiviare lì COMPLETA
        // il task appena arriva.
        'quick_add_section_done' => 'completa il task',
        'quick_add_no_match' => 'In :board non c\'è niente che corrisponda.',
        'quick_add_saved' => 'Aggiunto a :board.',
        // La strada verso il task appena aggiunto: lo spazio dietro non viene
        // ridisegnata, quindi questo link è l'unico posto dove esiste a schermo.
        'quick_add_open_task' => 'Aprilo',
        // Il testo della targhetta riempie :name — "Domani", il nome di
        // qualcuno, un\'etichetta — quindi non serve altro vocabolario.
        'quick_add_remove' => 'Togli :name',
        // ⚠️ Lo dice quando si SCEGLIE uno spazio, non quando si salva:
        // assegnatario, etichette e colonna si risolvono su uno spazio solo, e
        // cambiarla è ciò che li invalida.
        'quick_add_assignee_dropped' => ':name non può vedere :board, quindi il task resta non assegnato.',
        'quick_add_label_dropped' => 'In :board non esiste l\'etichetta :name.',
        'quick_add_section_dropped' => 'In :board non esiste la colonna :name.',
        // ⚠️ NON save_failed. Quando può comparire non è stato ancora scritto
        // niente, figurarsi inviato: "Salvataggio non riuscito" su una casella
        // vuota parla di una scrittura che non è mai avvenuta.
        'quick_add_boards_failed' => 'Non è stato possibile caricare gli spazi in cui puoi scrivere.',
        // Una lettura fallita che verrà ritentata al tasto successivo: dice
        // quello che funziona ancora, non quello che non funziona.
        'quick_add_vocabulary_failed' => 'Non è stato possibile caricare quello che offre quello spazio. Continua a scrivere: il nome e la data funzionano lo stesso.',
        // Quello che dice una targhetta di un'etichetta che la casella sta per
        // inventare.
        'quick_add_new_label_badge' => 'nuova',
        'quick_add_labels' => ':count etichette',
        'quick_add_files_none' => 'Attività aggiunta, ma nessun file è stato allegato.',
        // ⚠️ Quando il menu delle ripetizioni non riesce a comporre le
        // parole: la tabella non è arrivata insieme al pannello.
        'quick_add_repeat_unavailable' => 'Non è stato possibile scrivere la regola.',

        // ── The task detail panel, now React (work surfaces page 10) ──
        //
        // ⚠️ `TaskDetailView.tsx` DRAWS THE WHOLE PANEL, interactively —
        // popovers open without a round trip and tabs switch client-side —
        // so its section headings and its own actions have to come from
        // window.t() rather than the top level's `__()`, the same reason
        // the trash's page and the quick-add box are in this group.
        //
        // ⚠️ TEN OF THESE ALSO NAME A TOP-LEVEL KEY, AND SAY THE SAME
        // THING VERBATIM — `search`/`trash_*`'s own precedent for a
        // sentence with two readers: `description`, `boards` (this
        // product's "SPACE", NOT "BOARD" rule, above), `custom_fields`,
        // `attachments`, `labels`, `dependencies`, `move_to_space`,
        // `request_changes`, `reject`, `no_subtasks` and `no_space`. The
        // rest are new: this panel's own headings, its sub-tasks' add and
        // remove, and its two empty states.
        //
        // ⚠️ `task_title` IS THE TITLE FIELD'S ACCESSIBLE NAME, NOT THE
        // NOUN — `titleLabel` in `TaskDetailView.tsx`'s own `labels` prop,
        // read by the text input's `accessibilityLabel`. It was drawn as
        // the bare key `task` until this pass renamed it; a locale missing
        // it read literally as the English word by coincidence, which is
        // what made the miss invisible.
        'task_title' => 'Titolo',
        'description' => 'Descrizione',
        'people' => 'Persone',
        'schedule' => 'Pianificazione',
        'boards' => 'Spazi',
        'task_kind' => 'Tipo',
        'source' => 'Origine',
        'approval_decision' => 'Decisione',
        'actions' => 'Azioni',
        'custom_fields' => 'Campi',
        'attachments' => 'Allegati',
        'labels' => 'Etichette',
        'dependencies' => 'Dipendenze',
        'history' => 'Attività',
        'comments_tab' => 'Commenti',
        'activity_tab' => 'Attività',
        'task_history_all' => 'Tutte le attività',
        'task_history_load_older' => 'Carica precedenti',
        'move_to_space' => 'Sposta in uno spazio…',
        'request_changes' => 'Chiedi modifiche',
        'reject' => 'Rifiuta',
        'add_person' => 'Aggiungi persona',
        // ⚠️ A PLAIN WORD, NOT A SENTENCE — the assignee pencil's tooltip
        // AND the picker dialog's own heading when it opens on the
        // assignee rather than a follower (`reassignLabel` in
        // `TaskDetailPeopleProps`, concatenated with the assignee's own
        // name the way `BoardsRow`/`DependencyList` already build theirs).
        'assignee_change' => 'Cambia',
        // ⚠️ GENERIC, AND SUB-TASKS ONLY — every other remove on this panel
        // reuses an existing key (`source_remove`, `remove_label`,
        // `dependency_remove` above).
        'remove' => 'Rimuovi',
        'no_subtasks' => 'Nessun sotto-task. Aggiungine uno qui sotto per dividerlo in passaggi.',
        'description_more' => 'Altro',
        'description_less' => 'Meno',
        'no_activity' => 'Ancora niente.',
        'no_space' => 'Nessuno spazio',
        'post_comment' => 'Pubblica',
        // ⚠️ DUPLICATED FROM THE ROOT SCOPE, the same way `field_yes`/`field_no`
        // are — the list row's own inline date/label editors read the `js`
        // copy through `PijuT`, which the root-scope entry above is never
        // handed to a browser.
        'add_due_date' => 'Aggiungi una scadenza',
        'add_label_short' => 'Aggiungi etichetta',
        // ⚠️ THE TITLE INPUT'S OWN `aria-label`, EXACTLY AS ODD AS
        // `list-row.blade.php:297` DRAWS IT: not the task's own name, the
        // column's — `js.tasks`, duplicated from the root-scope `tasks`
        // entry the same way the two keys above are.
        'tasks' => 'Task',
        'mobile_needs_connection' => 'Serve una connessione',
        'share_task_link' => 'Condividi il link del task',
        'mobile_wait_for_sync' => 'Le modifiche di questo task sono ancora in uscita. Riprova tra un momento.',
        // ── Rifiuti dei campi personalizzati — una frase per web, API e desktop ──
        'field_takes_type' => '":name" richiede un valore di tipo :type.',
        'field_choice_not_offered' => 'Non è una delle opzioni che ":name" offre.',
        'field_type_number' => 'numero',
        'field_type_date' => 'data',
        'field_type_text' => 'testo',
        'field_type_select' => 'scelta',
        'field_type_checkbox' => 'casella di controllo',
        // ── B1 desktop strings: root sentences copied verbatim (see TranslationsAgreeTest::COPIED) ──
        'desktop_home' => 'Home',
        'desktop_appearance' => 'Aspetto',
        'desktop_activity_filter_kind' => 'Che cosa è successo',
        'desktop_activity_filter_window' => 'Fin dove',
        'desktop_activity_all_boards' => 'Tutti gli spazi',
        'desktop_activity_all_kinds' => 'Tutto',
        'desktop_activity_kind_done' => 'Completati e riaperti',
        'desktop_activity_kind_said' => 'Scritto',
        'desktop_activity_kind_when' => 'Scadenze e tempo',
        'desktop_activity_kind_where' => 'Spostati',
        'desktop_activity_kind_new' => 'Creati e cestinati',
        'desktop_activity_only_person' => 'Stai vedendo una sola persona.',
        'desktop_activity_show_everyone' => 'Mostra tutti',
        'desktop_event_someone' => 'Qualcuno',
        'desktop_activity_last_looked' => 'hai guardato il :at',
        'desktop_activity_only_named' => 'Stai vedendo solo :name.',
        'desktop_home_space_open' => 'Aperte',
        'desktop_write_comment' => 'Scrivi un commento…',
        'desktop_edit_comment' => 'Modifica il commento',
        'desktop_md_attach' => 'Allega un file',
        'desktop_your_spaces_recent' => 'Recenti',
        'desktop_your_spaces' => 'I tuoi spazi',
        'desktop_home_customise_hint' => 'Alcuni widget sono nascosti. Clicca su Personalizza per aggiungerli.',
        'desktop_home_card_add' => 'Aggiungi un widget',
        'desktop_home_customise_nothing' => 'Tutti i widget sono già sulla pagina.',
        'desktop_home_hide_card' => 'Togli questa scheda dalla pagina',
        'desktop_home_reset' => 'Ripristina i widget',
        'desktop_any_priority' => 'Qualsiasi priorità',
        'any_kind' => 'Qualsiasi tipo',
        'desktop_any_label' => 'Qualsiasi etichetta',
        'desktop_unlabelled' => 'Senza etichetta',
        'desktop_window_next_week' => 'Prossimi 7 giorni',
        'desktop_files_type_all' => 'Qualsiasi tipo',
        'desktop_completion_status' => 'Stato di completamento',
        'desktop_any_due' => 'Qualsiasi scadenza',
        'desktop_account' => 'Account',
        'desktop_appearance_theme' => 'Tema',
        'desktop_appearance_theme_system' => 'Sistema',
        'desktop_appearance_theme_light' => 'Chiaro',
        'desktop_appearance_theme_dark' => 'Scuro',
        'desktop_search_kind_files' => 'File',
        // ── B1 desktop strings: new keys (workLabels()/buildChrome) ──
        'desktop_nav_activity' => 'Novità',
        'today' => 'Oggi',
        'plan_jump' => 'Vai a un giorno',
        'plan_jump_go' => 'Vai',
        'plan_more' => 'Altro',
        'plan_more_week' => 'Settimana',
        'plan_more_view' => 'Vista',
        'plan_week_full' => 'Tutta la settimana',
        'ai_plan_button' => 'Pianifica tu la mia giornata',
        'day_close_button' => 'Chiudi la giornata',
        'week_open_button' => 'A cosa serve questa settimana',
        'week_close_button' => 'Chiudi la settimana',
        'day_close_nudge' => 'La giornata di lavoro è finita e questa non è ancora chiusa.',
        'plan_more_nudge' => 'Qualcosa in questo menu ti aspetta.',
        'week_open_nudge' => 'Per questa settimana non c\'è ancora niente scritto.',
        'week_close_nudge' => 'La settimana di lavoro è finita e non è ancora chiusa.',
        'week_close_last_nudge' => 'La settimana scorsa non è stata chiusa.',
        'agenda_zoom' => 'Altezza delle ore',
        'agenda_zoom_in' => 'Ore più alte',
        'agenda_zoom_out' => 'Ore più basse',
        'home_today_plan_empty' => '{0} Ancora nessun piano.|{1} Ancora nessun piano — 1 task in scadenza oggi.|[2,*] Ancora nessun piano — :count task in scadenza oggi.',
        'home_today_plan_more' => '+:count altro|+:count altri',
        'home_today_plan' => 'Oggi',
        'focus' => 'Concentrazione',
        'desktop_plan_title' => 'Pianifica la giornata',
        'desktop_plan_previous' => 'Giorno precedente',
        'desktop_plan_next' => 'Giorno successivo',
        'desktop_plan_waiting' => 'In attesa',
        'desktop_plan_empty' => 'Nessuna attività in questo gruppo.',
        'desktop_plan_all' => 'Tutte le attività',
        'desktop_plan_overdue' => 'In ritardo',
        'desktop_plan_today' => 'Scadenza oggi',
        'desktop_plan_week' => 'Prossimi 7 giorni',
        'desktop_plan_undated' => 'Senza data',
        'desktop_plan_clock' => 'Orario della giornata',
        'desktop_plan_length' => 'Minuti',
        'desktop_plan_book' => 'Riserva questo tempo',
        'desktop_plan_loading' => 'Caricamento del piano…',
        'desktop_plan_read_failed' => 'Impossibile leggere il piano salvato.',
        'desktop_plan_no_slot' => 'Non ci sono intervalli liberi in questa giornata lavorativa.',
        'desktop_plan_drag_hint' => 'Trascina un’attività sull’orario per riservarle del tempo. La scadenza resta invariata.',
        'desktop_plan_hint_show' => 'Mostra il suggerimento',
        'desktop_plan_hint_hide' => 'Nascondi il suggerimento',
        'desktop_plan_filter_label' => 'Filtra le attività in attesa',
        'desktop_plan_filter_placeholder' => 'Attività o spazio…',
        'desktop_plan_filter_clear' => 'Mostra di nuovo tutto',
        'desktop_plan_filter_none' => 'Nessuna corrispondenza.',
        'desktop_plan_open_task' => 'Apri attività',
        'desktop_plan_week_nav' => 'Giorni di questa settimana',
        'desktop_pinned' => 'In evidenza',
        'desktop_empty_tasks' => 'Ancora nessun task salvato in quest\'area di lavoro.',
        'desktop_empty_boards' => 'Ancora nessuno spazio salvato su questo dispositivo.',
        'desktop_empty_section' => 'Questa sezione non ha task salvati.',
        'desktop_empty_notes' => 'Ancora nessuna nota in questo spazio.',
        'desktop_search_tasks_label' => 'Cerca nei task locali',
        'desktop_search_notes_label' => 'Cerca note',
        'desktop_search_files_label' => 'Cerca file locali',
        'desktop_search_tasks_waiting' => 'Digita almeno due caratteri per cercare i task salvati su questo dispositivo.',
        'desktop_search_notes_waiting' => 'Digita almeno due caratteri per cercare le note.',
        'desktop_search_files_waiting' => 'Digita almeno due caratteri per cercare i file salvati su questo dispositivo.',
        'desktop_search_tasks_empty' => 'Nessun task locale corrisponde alla ricerca.',
        'desktop_search_notes_empty' => 'Nessuna nota corrisponde alla ricerca.',
        'desktop_search_files_empty' => 'Nessun file locale corrisponde alla ricerca.',
        'desktop_search_capped' => 'Sono mostrati i primi 40 risultati. Affina la ricerca per vederne altri.',
        'desktop_search_files_hint' => 'Apri un file per vedere il suo task. Il contenuto del file si apre nel browser.',
        'desktop_back_to_tasks' => 'Torna ai task',
        'desktop_missing_task' => 'Questo task non è più salvato su questo dispositivo.',
        'desktop_missing_note' => 'Questa nota non è più salvata su questo dispositivo.',
        'desktop_subtasks' => 'Sotto-task',
        'desktop_no_comments' => 'Nessun commento salvato per questo task.',
        'desktop_somebody' => 'Qualcuno',
        'desktop_load_history' => 'Carica la cronologia per queste date',
        'desktop_loading_history' => 'Caricamento della cronologia…',
        'desktop_history_offline' => 'Parte della cronologia per queste date non è salvata su questo dispositivo. Torna online per caricarla.',
        'desktop_history_missing' => 'Parte della cronologia per queste date non è salvata su questo dispositivo.',
        'desktop_new_task_title' => 'Titolo del nuovo task',
        'desktop_pin_space' => 'Fissa lo spazio',
        'desktop_unpin_space' => 'Togli lo spazio dai fissati',
        'desktop_task_title' => 'Titolo del task',
        'desktop_save_details' => 'Salva i dettagli',
        'desktop_assign' => 'Assegna',
        'desktop_confirm_delete' => 'Conferma l\'eliminazione',
        'desktop_send_comment' => 'Invia',
        'desktop_comment_failed' => 'Il tuo commento non è stato salvato su questo dispositivo. Riprova.',
        'desktop_save_comment' => 'Salva commento',
        'desktop_delete_comment' => 'Elimina commento',
        'desktop_note_empty' => 'Questa nota non ha testo.',
        'desktop_new_note_title' => 'Titolo della nuova nota',
        'desktop_add_note' => 'Aggiungi nota',
        'desktop_note_title' => 'Titolo della nota',
        'desktop_note_failed' => 'La tua nota non è stata salvata su questo dispositivo. Riprova.',
        'desktop_reschedule_blurb' => 'Sposta avanti l\'intera serie mantenendo gli intervalli: il più vecchio cade nel giorno che scegli, e quello che era tre giorni dopo lo è ancora.',
        'desktop_reschedule_action' => 'Riprogramma tutto ciò che è in ritardo',
        'desktop_oldest' => 'il più vecchio',
        'desktop_last_lands' => 'l\'ultimo arriva',
        'desktop_todays_plan' => 'Il piano di oggi',
        'desktop_no_pins' => 'Nessuno spazio fissato ancora. Fissane uno da uno spazio.',
        'desktop_cards_how' => 'Premi ✕ su una sezione per toglierla dalla pagina. Scegli dall\'elenco qui sotto per rimetterla.',
        'desktop_reset_cards_hint' => 'Rimette ogni widget dove stava all\'inizio, compresi quelli che hai tolto.',
        'desktop_reset_confirm_body' => 'Ogni widget torna dove stava all\'inizio, compresi quelli che hai tolto.',
        'desktop_late_one' => '1 task è in ritardo',
        'desktop_late' => ':count task sono in ritardo',
        'desktop_moves_one' => '1 spostamento',
        'desktop_moves' => ':count spostamenti',
        'desktop_open_task' => 'Apri il task: :title',
        'desktop_open_board' => 'Apri spazio: :name — :workspace',
        'desktop_section_named' => 'Sezione: :name',
        'desktop_activity_window_one' => 'l\'ultimo giorno',
        'desktop_activity_window' => 'gli ultimi :count giorni',
        'desktop_activity_more_changes_one' => '1 altra modifica',
        'desktop_activity_more_changes' => 'altre :count modifiche',
        'desktop_activity_empty_one' => 'Nell\'ultimo giorno non è successo niente che tu possa vedere.',
        'desktop_activity_empty' => 'Negli ultimi :count giorni non è successo niente che tu possa vedere.',
        'desktop_activity_empty_filtered_one' => 'Nell\'ultimo giorno non è successo niente del genere che tu possa vedere.',
        'desktop_activity_empty_filtered' => 'Negli ultimi :count giorni non è successo niente del genere che tu possa vedere.',
        'desktop_account_profile' => 'Profilo',
        'desktop_account_security' => 'Sicurezza',
        'desktop_sign_out' => 'Esci',
        'desktop_sign_out_unsent_title' => 'Uscire senza inviare le modifiche?',
        'desktop_sign_out_unsent_body' => 'Alcune modifiche su questo computer non sono ancora state inviate. Uscendo verranno cancellate.',
        'desktop_sign_out_unsent_go' => 'Esci e cancella',
        'desktop_retry' => 'Riprova',
        'desktop_signed_in_label' => 'Accesso eseguito',
        'desktop_file_too_large' => 'Il file supera i 25 MB.',
        'desktop_not_yet_synced' => 'Non ancora sincronizzato',
        'desktop_about_title' => 'Informazioni su :app',
        'desktop_unavailable_label' => 'Non disponibile',
        'desktop_version_label' => 'Versione',
        'desktop_device_label' => 'Dispositivo',
        'desktop_local_data_label' => 'Dati locali',
        'desktop_files_title' => 'File',
        'desktop_files_empty' => 'Nessun file salvato in questo spazio.',
        'desktop_file_uncached' => 'Questo file non è nella cache del dispositivo. Collegati a Internet per scaricarlo.',
        'desktop_file_cache_title' => 'File offline',
        'desktop_file_cache_hint' => 'I file aperti di recente restano disponibili senza connessione. I file meno recenti vengono rimossi quando la cache raggiunge il limite.',
        'desktop_file_cache_used' => 'Spazio utilizzato: :size',
        'desktop_file_cache_limit' => 'Dimensione massima della cache',
        'desktop_file_cache_clear' => 'Svuota la cache dei file',
        'desktop_file_cache_cleared' => 'Cache dei file svuotata.',
        'desktop_last_sync_label' => 'Ultima sincronizzazione riuscita',
        'desktop_updates_signed_builds' => 'Gli aggiornamenti sono disponibili nelle build di rilascio firmate.',
        'desktop_check_for_updates' => 'Controlla aggiornamenti',
        'desktop_update_and_restart' => 'Aggiorna e riavvia',
        'desktop_update_version_available' => 'La versione :version è disponibile.',
        'desktop_update_notice' => ':app :version è disponibile.',
        'desktop_update_notice_view' => 'Vedi aggiornamento',
        'desktop_update_urgent' => ':app :version corregge un problema di sicurezza o un bug grave. Aggiorna ora.',
        'desktop_update_confirm' => ':app :version è pronto. :app lo scaricherà, lo installerà e si riavvierà.',
        'desktop_update_not_now' => 'Non ora',
        'desktop_release_notes' => 'Note di rilascio',
        'desktop_update_deferred' => 'Termina la migrazione o la sincronizzazione, poi riprova a installare.',
        'desktop_up_to_date' => ':app è aggiornato.',
        'desktop_update_failed' => 'Non è stato possibile completare l\'aggiornamento. Riprova.',
        'desktop_checking_for_updates' => 'Controllo aggiornamenti…',
        'desktop_downloading_update' => 'Download dell\'aggiornamento…',
        'desktop_installing_update' => 'Installazione dell\'aggiornamento…',
        'desktop_restart_failed' => 'Non è stato possibile riavviare. Riprova, oppure esci e riapri :app.',
        'desktop_restart_app' => 'Riavvia :app',
        'mobile_update_ready' => 'È pronto un aggiornamento.',
        'desktop_windows_install_note' => 'Su Windows, l\'installazione chiude :app e avvia il programma di installazione.',
        'desktop_task_read_failed' => 'Non è stato possibile leggere il task salvato. Riprova.',
        'desktop_tasks_read_failed' => 'Non è stato possibile leggere i task salvati. Riprova.',
        'desktop_change_save_failed' => 'Non è stato possibile salvare la modifica su questo dispositivo. Riprova.',
        'desktop_attachment_failed' => 'Non è stato possibile allegare il file.',
        'quick_service_files' => 'File da allegare',
        'quick_service_file_remove' => 'Rimuovi :name',
        'quick_service_files_remove_all' => 'Rimuovi tutti',
        'quick_service_files_capped' => 'Sono stati aggiunti solo i primi 10 file.',
        'quick_service_files_over_total' => 'Oltre i 50 MB che un\'attività può ricevere in una volta.',
        'desktop_history_load_failed' => 'Non è stato possibile caricare la cronologia. I task salvati restano disponibili. Riprova quando sei online.',
        'desktop_saved_task_work_label' => 'Task salvati',
        'desktop_changes_waiting_one' => '1 modifica in attesa di sincronizzazione.',
        'desktop_changes_waiting' => ':count modifiche in attesa di sincronizzazione.',
        'desktop_reading_tasks' => 'Lettura dei task salvati…',
        'desktop_expand_sidebar' => 'Espandi la barra laterale',
        'desktop_collapse_sidebar' => 'Comprimi la barra laterale',
        'desktop_task_views_label' => 'Viste dei task',
        'desktop_sign_in_again' => 'Accedi di nuovo prima di modificare i task.',
        'desktop_workspace_unavailable' => 'L\'area di lavoro non è disponibile.',
        'desktop_time_block_unavailable' => 'Questo blocco orario non è più disponibile.',
        'desktop_note_unavailable' => 'Questa nota non è più disponibile.',
        'desktop_comment_unavailable' => 'Questo commento non è più disponibile.',
        'desktop_attachment_unavailable' => 'Questo file non è più disponibile.',
        'desktop_section_unavailable' => 'Questa sezione non è più disponibile.',
        'desktop_space_unavailable' => 'Questo spazio non è disponibile.',
        'desktop_enter_task_title' => 'Inserisci un titolo per il task.',
        'desktop_title_too_long' => 'Il titolo è troppo lungo.',
        'desktop_task_self_depend' => 'Un task non può dipendere da se stesso.',
        'desktop_task_depend_cross_space' => 'I task possono dipendere solo da task dello stesso spazio.',
        'desktop_task_depend_loop' => 'Si creerebbe un giro chiuso: ciascuno dei due task aspetterebbe l\'altro.',
        'desktop_enter_comment' => 'Inserisci un commento.',
        'desktop_enter_note_title' => 'Inserisci un titolo per la nota.',
        'desktop_enter_section_name' => 'Inserisci un nome per la sezione.',
        'desktop_section_name_too_long' => 'Il nome è troppo lungo.',
        'desktop_no_transport' => 'Nessun trasporto.',
        'desktop_history_online_only' => 'La cronologia meno recente può essere recuperata solo quando questo desktop è online.',
        'desktop_sync_already_active' => 'La sincronizzazione è già attiva per questo profilo desktop. Riprova tra un momento.',
        'desktop_invalid_saved_account' => 'Account salvato non valido.',
        'desktop_profile_closed' => 'Questo profilo è chiuso.',
        'desktop_account_mismatch' => 'L\'account salvato non corrisponde a questo profilo.',
        'desktop_opening_workspace' => 'Apertura dell\'area di lavoro salvata…',
        'desktop_workspace_open_failed' => 'Non è stato possibile aprire l\'area di lavoro salvata. Riprova.',
        'desktop_sync_dismiss' => 'Ignora',
        'desktop_sync_needs_sign_in' => 'La sincronizzazione richiede l\'accesso',
        'desktop_sync_locked_body' => 'I task locali restano disponibili, ma le modifiche sono bloccate finché questo desktop non accede di nuovo.',
        'desktop_sync_review_heading' => 'Revisione della sincronizzazione',
        'desktop_sync_needs_attention' => 'La sincronizzazione richiede attenzione. I task locali sono ancora disponibili.',
        'desktop_sync_changes_need_review' => 'Alcune modifiche salvate richiedono una revisione. Non sono state eliminate.',
        'desktop_sync_now' => 'Sincronizza ora',
        'desktop_sync_leave_it' => 'Lascia stare',
        'desktop_sync_change_back' => 'Ripristina la mia modifica',
        'mobile_sync_leave_all' => 'Lasciale tutte',
        'desktop_rail_full' => 'La barra laterale contiene al massimo :count spazi. Togline uno per aggiungerne un altro.',
        'mobile_sync_pin_lost' => '“:title” non è stato fissato',
        'desktop_sync_working_offline' => 'Stai lavorando offline',
        'desktop_sync_offline_body' => 'I task locali restano disponibili. La sincronizzazione riprenderà quando questo desktop potrà raggiungere :app.',
        'desktop_sync_try_sync' => 'Prova a sincronizzare',
        'desktop_sync_heading' => 'Sincronizzazione',
        'desktop_sync_updating_body' => 'Aggiornamento dei task locali in corso.',
        'desktop_lost_files_notice' => 'Questi file non sono stati allegati perché :app si è chiuso prima che il task finisse di salvarsi: :files. I task sono stati salvati; allega di nuovo i file.',
        'desktop_language_busy' => 'Prima completa o chiudi l’aggiunta rapida: gli allegati potrebbero essere ancora in caricamento.',
        'desktop_menu_file' => 'File',
        'desktop_menu_edit' => 'Modifica',
        'desktop_menu_format' => 'Formato',
        'md_bold' => 'Grassetto',
        'md_italic' => 'Corsivo',
        'md_underline' => 'Sottolineato',
        'md_highlight' => 'Evidenziato',
        'md_strike' => 'Barrato',
        'md_paragraph' => 'Paragrafo',
        'md_heading_1' => 'Titolo 1',
        'md_heading_2' => 'Titolo 2',
        'md_heading_3' => 'Titolo 3',
        'md_numbered_list' => 'Elenco numerato',
        'md_list' => 'Elenco puntato',
        'md_checklist' => 'Elenco di controllo',
        'md_quote' => 'Citazione',
        'md_code' => 'Codice',
        'md_code_block' => 'Blocco di codice',
        'md_link' => 'Collegamento',
        'desktop_menu_shortcuts' => 'Scorciatoie da tastiera',
        'desktop_menu_go' => 'Vai',
        'desktop_menu_window' => 'Finestra',
        'desktop_menu_help' => 'Aiuto',
        'desktop_menu_guide' => 'Guida',
        'desktop_menu_about' => 'Informazioni su :app…',
        'desktop_menu_check_updates' => 'Controlla aggiornamenti…',
        'desktop_menu_update_to' => 'Aggiorna a :app :version…',
        'desktop_menu_export_diagnostics' => 'Esporta diagnostica…',
        'desktop_menu_new_task' => 'Nuovo task',
        'desktop_menu_new_task_ellipsis' => 'Nuovo task…',
        'desktop_menu_new_note' => 'Nuova nota…',
        'desktop_menu_new_focus' => 'Nuova sessione di focus',
        'desktop_menu_open_app' => 'Apri :app',
        'desktop_menu_find' => 'Trova',
        'desktop_menu_settings' => 'Impostazioni…',
        'desktop_menu_forward' => 'Avanti',
        'desktop_menu_close_window' => 'Chiudi finestra',
        'desktop_menu_open_at_login' => 'Apri al login',
        'desktop_menu_quit' => 'Esci da :app',
        'desktop_menu_undo' => 'Annulla',
        'desktop_menu_redo' => 'Ripeti',
        'desktop_menu_cut' => 'Taglia',
        'desktop_menu_copy' => 'Copia',
        'desktop_menu_paste' => 'Incolla',
        'desktop_menu_select_all' => 'Seleziona tutto',
        'desktop_menu_minimize' => 'Riduci a icona',
        'desktop_menu_hide' => 'Nascondi :app',
        'desktop_menu_hide_others' => 'Nascondi altre',
        'desktop_menu_show_all' => 'Mostra tutte',
        // ── A1 desktop Settings: the rail and the Desktop tab — the copies are in TranslationsAgreeTest::COPIED ──
        'desktop_settings_section_account' => 'Account',
        'desktop_settings_section_preferences' => 'Preferenze',
        'desktop_settings_section_connections' => 'Collegamenti',
        'desktop_settings_notifications' => 'Notifiche',
        'desktop_settings_new_tasks' => 'Nuovi task',
        'desktop_settings_goals' => 'Obiettivi',
        'desktop_settings_focus' => 'Focus',
        'desktop_settings_calendars' => 'Calendari',
        'desktop_settings_mail_to_task' => 'Email in task',
        'desktop_settings_search_label' => 'Cerca tra le schede delle impostazioni…',
        'desktop_settings_search_placeholder' => 'Cerca nelle impostazioni…',
        'desktop_settings_search_none' => 'Nessuna impostazione corrisponde a “:term”.',
        'desktop_settings_timezone_narrow' => 'Scrivi ancora per restringere l’elenco',
        'desktop_settings_save' => 'Salva',
        'desktop_settings_desktop' => 'App desktop',
        // Le sotto-schede della scheda App desktop (troppo per una sola pagina).
        'desktop_settings_desktop_shortcuts' => 'Scorciatoie',
        'desktop_settings_desktop_calendars' => 'Calendari e promemoria',
        'desktop_settings_read_only' => 'Questo dispositivo è collegato in sola lettura, quindi non può cambiare le impostazioni.',
        'desktop_settings_open_at_login_hint' => 'Apre :app quando accedi a questo computer.',
        'desktop_setting_notes_in_window' => 'Apri le note in una nuova finestra',
        'desktop_setting_notes_in_window_hint' => 'La nota che scegli si apre in una finestra tutta sua invece che accanto all\'elenco.',
        'desktop_setting_spotlight' => 'Mostra note e attività in Spotlight',
        'desktop_setting_spotlight_hint' => 'Cerca una nota o un\'attività aperta per titolo da Spotlight. Se lo disattivi, vengono tolte da Spotlight.',
        'desktop_link_missing' => 'Questo elemento non è su questo dispositivo: forse non è ancora sincronizzato, o appartiene a un altro account.',
        // S2a: this computer's own task reminders (Settings › Desktop, and a notification's buttons).
        'desktop_reminders_on' => 'Ricordamelo su questo Mac',
        'desktop_reminders_on_windows' => 'Ricordamelo su questo computer',
        'desktop_reminders_on_hint' => 'Questo Mac suona da sé i promemoria delle tue attività, anche offline. È un canale a sé: non silenzia mai i promemoria via email o sul telefono. Le impostazioni di sistema possono comunque bloccare le notifiche di :app.',
        'desktop_reminders_on_hint_windows' => 'Questo computer suona da sé i promemoria delle tue attività, anche offline. È un canale a sé: non silenzia mai i promemoria via email o sul telefono. Le impostazioni di sistema possono comunque bloccare le notifiche di :app.',
        'desktop_reminders_on_zone' => 'Suona secondo l\'orologio di questo computer (:zone).',
        'desktop_reminder_done' => 'Fatto',
        'desktop_reminder_snooze' => 'Posticipa di 10 min',
        // S2b: the reminders row's link to the system settings; the Dock badge and the tray's Today rows (Settings › Desktop).
        'desktop_reminders_settings' => 'Impostazioni notifiche',
        'desktop_reminders_blocked' => 'Le notifiche sono bloccate in Impostazioni di Sistema.',
        // The reminders row's notification status: the Allow button, and why nothing rings.
        'desktop_reminders_not_asked' => 'Notifiche: non ancora richieste.',
        'desktop_reminders_allowed' => 'Notifiche: consentite.',
        'desktop_reminders_allow' => 'Consenti notifiche',
        'desktop_reminders_unbundled' => 'Non avviato da :app.app: questa build non può suonare i promemoria.',
        'desktop_reminders_diagnostic' => 'In attesa in macOS: :pending · Ultimo errore: :error',
        'desktop_reminders_no_error' => 'nessuno',
        'desktop_badge_on' => 'Mostra il numero di attività in ritardo sul Dock',
        'desktop_tray_today_on' => 'Icona e pannello nella barra dei menu',
        'desktop_tray_today_empty' => 'Nessuna attività da mostrare',
        'desktop_tray_needs_you' => 'Ha bisogno di te ora',
        'desktop_tray_next_seven' => 'Prossimi 7 giorni',
        'desktop_tray_open_main' => 'Apri finestra principale',
        'desktop_tray_search_waiting' => 'Digita almeno due caratteri per cercare attività e note.',
        'desktop_tray_search_empty' => 'Nessuna attività o nota corrisponde alla ricerca.',
        'desktop_tray_open_note_in_app' => "Apri nell'app",
        'desktop_tray_new' => 'Nuovo',
        'desktop_tray_view_options' => 'Opzioni di visualizzazione',
        'desktop_tray_group_by' => 'Raggruppa per',
        'desktop_tray_sort_by' => 'Ordina per',
        'desktop_tray_order' => 'Ordine',
        'desktop_tray_date' => 'Data',
        'desktop_tray_title' => 'Titolo',
        'desktop_tray_none' => 'Nessuno',
        'desktop_tray_ascending' => 'Crescente',
        'desktop_tray_descending' => 'Decrescente',
        'desktop_tray_more_actions' => 'Altre azioni',
        'desktop_tray_notes' => 'Note',
        'desktop_tray_latest' => 'Recenti',
        'desktop_tray_no_recent_notes' => 'Nessuna nota recente.',
        'desktop_tray_no_pinned_notes' => 'Nessuna nota fissata.',
        'desktop_tray_today_on_windows' => 'Icona e pannello nell\'area di notifica',
        // S1a: Settings › Desktop › Mac calendars, and an event with no title.
        'desktop_mac_calendars' => 'Calendari del Mac',
        'desktop_mac_calendars_hint' => 'Mostra accanto alle tue attività gli eventi dei calendari che scegli, in sola lettura. Restano su questo Mac: :app non li salva né li carica mai.',
        'desktop_mac_calendars_denied' => 'L’accesso ai calendari è disattivato per :app in Impostazioni di Sistema › Privacy e sicurezza › Calendari.',
        'desktop_mac_calendars_restricted' => 'L’accesso ai calendari è limitato su questo Mac, da un profilo del dispositivo o da Tempo di utilizzo.',
        'desktop_mac_calendars_unavailable' => 'Questa copia di :app non può leggere i calendari.',
        'desktop_mac_calendars_settings' => 'Impostazioni privacy dei calendari',
        'desktop_mac_calendars_none' => 'Su questo Mac non ci sono calendari.',
        'desktop_mac_event_untitled' => '(Occupato)',
        // S1b: Impostazioni › Desktop › "Importa da Promemoria…".
        'desktop_reminders_import' => 'Importa da Promemoria…',
        'desktop_reminders_import_hint' => 'Legge una volta la lista che scegli. Niente torna indietro, la lista resta intatta e :app non scrive mai in Promemoria.',
        'desktop_reminders_import_denied' => 'L’accesso a Promemoria è disattivato per :app in Impostazioni di Sistema › Privacy e sicurezza › Promemoria.',
        'desktop_reminders_import_restricted' => 'L’accesso a Promemoria è limitato su questo Mac, da un profilo del dispositivo o da Tempo di utilizzo.',
        'desktop_reminders_import_unavailable' => 'Questa copia di :app non può leggere i tuoi promemoria.',
        'desktop_reminders_import_settings' => 'Impostazioni privacy di Promemoria',
        'desktop_reminders_import_grant' => 'Consenti accesso',
        'desktop_reminders_import_choose_list' => 'Scegli una lista',
        'desktop_reminders_import_none' => 'Su questo Mac non ci sono liste di promemoria.',
        'desktop_reminders_import_choose_board' => 'Scegli uno spazio',
        'desktop_reminders_import_button' => 'Importa',
        'desktop_reminders_import_summary' => 'Importati :imported · già presenti :already · :repeats ricorrenze non riportate',
        'desktop_reminders_import_failed' => 'Non è stato possibile completare l\'importazione. Riprova.',
        'desktop_reminders_import_untitled' => 'Promemoria senza titolo',
        'desktop_settings_email_browser' => 'Cambia nel browser',
        'desktop_settings_email_show_address' => 'Mostra indirizzo',
        'desktop_settings_email_show_address_hint' => 'Si apre nel browser, con l’accesso già eseguito con questo account.',
        'desktop_app_icon_hint' => 'Quale icona compare nel Dock su questo Mac. L’icona nella barra dei menu resta com’è.',
        // ── A3 desktop Settings: Calendari — indirizzi dei feed, connessione Google e creazione/rigenerazione feed restano nel browser ──
        'desktop_settings_calendars_show_in_browser' => 'Mostra nel tuo browser',
        'desktop_settings_calendars_google_connect_warning' => 'Si apre nel browser e collega qualunque account :app vi sia connesso — accedi prima con questo account, se non lo hai già fatto.',
        'desktop_settings_workspace' => 'Impostazioni area di lavoro',
        'desktop_settings_workspace_general' => 'Generale',
        'desktop_settings_workspace_people' => 'Persone',
        'desktop_settings_workspace_teams' => 'Team',
        'desktop_settings_workspace_reminders' => 'Promemoria',
        'desktop_settings_workspace_ai' => 'Assistenza IA',
        'desktop_settings_workspace_templates' => 'Modelli',
        'desktop_settings_workspace_payments' => 'Pagamenti',
        'desktop_settings_workspace_new' => 'Crea un’altra area di lavoro',
        'desktop_settings_workspace_invite_for' => 'Per :name. Mandalo alla persona; non verrà mostrato di nuovo.',
        'desktop_settings_workspace_teams_browser' => 'Crea e modifica i team nel browser',
        'desktop_settings_space' => 'Impostazioni dello spazio',
        'desktop_settings_space_share_browser' => 'Mostra l’indirizzo nel browser',
        'desktop_settings_workspace_templates_empty' => 'Quest’area di lavoro non ha ancora modelli.',
        'desktop_settings_workspace_template_name' => 'Nome del modello',
        'desktop_settings_workspace_member_note' => 'Le altre impostazioni di quest’area di lavoro sono per i suoi amministratori.',
        'desktop_settings_workspace_plan_browser' => 'Cambia il piano nel browser',
        'desktop_settings_workspace_waiver_browser' => 'Fai richiesta nel browser',
        'desktop_settings_dateline_profile' => 'Il tuo account',
        'desktop_settings_dateline_appearance' => 'Come si vedono le tue schermate: solo tuo',
        'desktop_settings_dateline_notifications' => 'Solo tue — nessun altro le vede o le cambia',
        'desktop_settings_dateline_new_tasks' => 'Come si apre la tua aggiunta rapida — solo tua',
        'desktop_settings_dateline_focus' => 'Come funziona il tuo timer, e se conta.',
        'desktop_settings_dateline_habits' => 'Se Abitudini compare nella barra, e la valuta del gruzzolo.',
        'desktop_settings_dateline_calendars' => 'Il tuo lavoro e la tua settimana, in entrambe le direzioni',
        'desktop_settings_dateline_email' => 'Il tuo indirizzo e cosa ci arriva',
        'desktop_section_back' => 'Torna al tuo lavoro',
        'desktop_collaboration' => 'Collaborazione',
        'desktop_personal_workspace' => 'Area di lavoro personale',
        'desktop_workspace_which_show' => 'Mostra',
        'desktop_quit_sync_waiting' => 'Invio delle modifiche… (:count rimaste)',
        'desktop_quit_sync_stuck' => 'Alcune modifiche non sono state inviate. Verranno inviate la prossima volta.',
        'desktop_quit_now' => 'Esci ora',
        'quick_duration' => 'Durata',
        'quick_duration_custom' => 'es. 45, 1h30',
        'quick_description_placeholder' => 'Aggiungi una descrizione…',
        'add_block' => 'Aggiungi blocco',
        'quick_cancel' => 'Annulla',
        'quick_hint' => ':keys aggiungi · esc chiudi',
        'quick_add_no_labels' => 'Ancora nessuna etichetta.',
        'quick_add_no_sections' => 'Ancora nessuna sezione. Tutto resta in Nessuna sezione finché non ne aggiungi una.',
        'quick_priority_none' => 'Nessuna priorità',
        'quick_task_added' => 'Aggiunta «:title»',
        'quick_block_added' => 'Blocco aggiunto',
        'quick_added_count' => ':count aggiunte',
        'quick_block_ignores' => 'Non usato per un blocco di tempo; resta per un\'attività.',
    ],

    // ──────────────────── le parole con cui l'aggiunta rapida legge una data
    //
    // ⚠️ NON NEL BLOCCO `js`, e non può starci: i controller passano al browser
    // `(array) __('app.js')` e `window.t()` restituisce UNA stringa per
    // chiave. Un parser ha bisogno dell'elenco intero, quindi è
    // quick-add.blade.php a spedire questo blocco come proprio blob
    // json_encode()ato.
    //
    // ⚠️ SEPARATE DA UNA PIPE, NON UN ARRAY: è una regola, non uno stile.
    // TasksTranslationsTest appiattisce UN livello e confronta le chiavi dei
    // tre file: con degli array ogni sinonimo diventerebbe una chiave a sé
    // (`quick_add_words.tomorrow.1`), e una lingua che ne conosce uno in più
    // dell'inglese fallirebbe il confronto per il solo fatto di conoscere
    // meglio sé stessa. Come stringa unica per concetto, ogni file elenca
    // quante grafie vuole.
    //
    // ⚠️ I NOMI DEI GIORNI E DEI MESI NON CI SONO, di proposito: li dà Intl nel
    // browser, sulla lingua della pagina — la stessa regola che web/dueLabel.ts
    // dichiara in cima al file, per lo stesso motivo. `am`/`pm` mancano per la
    // ragione opposta: sono abbreviazioni latine, uguali in tutte e tre le
    // lingue.
    //
    // ⚠️ UNA VOCE PUÒ ESSERE DI PIÙ PAROLE, E SI SOVRAPPONGONO DI PROPOSITO —
    // "fine settimana" finisce con "settimana", lo spagnolo "esta noche"
    // comincia con "esta". Il parser deve quindi provare prima la
    // corrispondenza PIÙ LUNGA: nell'ordine della tabella leggerebbe "fine
    // settimana" come *settimana* con una parola di troppo davanti.
    //
    // Tutto viene confrontato in minuscolo e con gli accenti.
    'quick_add_words' => [
        'today' => 'oggi',
        'tomorrow' => 'domani',
        'yesterday' => 'ieri',
        'tonight' => 'stasera|stanotte',
        'weekend' => 'fine settimana|weekend',
        // "lunedì prossimo" — quello dopo il lunedì di questa settimana.
        'next' => 'prossimo|prossima',
        // "questo venerdì" — quello della settimana in cui siamo.
        'this' => 'questo|questa',
        // "tra 2 giorni". La parola è obbligatoria: un numero da solo non è
        // mai una data.
        'in' => 'tra|fra',
        // "tra una settimana", dove il conto è una parola invece di una cifra.
        'article' => 'un|una',
        'day' => 'giorno|giorni',
        'week' => 'settimana|settimane',
        'month' => 'mese|mesi',
        'year' => 'anno|anni',
        // Mangiata davanti a un orario, così "alle 10:30" non lascia un "alle"
        // nel nome del task.
        'at' => 'alle|ore',
        // ─────────────────────────────────── e ogni quanto il task ritorna
        //
        // ⚠️ LETTO PRIMA DELLA DATA: "ogni lunedì" contiene un giorno della
        // settimana, e altrimenti le regole della data se lo prenderebbero
        // come scadenza lasciando "ogni" nel nome del task.
        'every' => 'ogni',
        // "ogni giorno feriale" è una regola SETTIMANALE con da lunedì a
        // venerdì: non esiste una frequenza feriale, né qui né nello schema.
        // Provato prima di `day`, perché "giorni feriali" inizia con una sua
        // grafia.
        // ⚠️ IL SINGOLARE PER PRIMO: il selettore scrive la prima grafia
        // dell'elenco — "ogni giorno feriale" — mentre per il riconoscimento
        // l'ordine non conta, perché il parser le ordina dalla più lunga.
        'weekday' => 'giorno feriale|giorni feriali|feriali',
        // "ogni lunedì e giovedì" — una regola sola, due giorni a settimana.
        'and' => 'e|ed',
        // ⚠️ NON C'È UN "settimanalmente" DA SOLO, e non è una dimenticanza:
        // una parola del genere si prendeva la prima parola di titoli
        // comunissimi, e quello che corrisponde viene tolto dal titolo. La
        // parola chiave è ciò che distingue un'istruzione da una frase.
        // the newer sentence words: "day after tomorrow", clock-less times of day, durations, reminders
        'after_tomorrow' => 'dopodomani',
        'hour' => 'ora|ore',
        'minute' => 'minuto|minuti|min',
        'for' => 'per',
        'morning' => 'mattina|mattino|stamattina',
        'noon' => 'mezzogiorno',
        'afternoon' => 'pomeriggio',
        'evening' => 'sera',
        'end_of_month' => 'fine mese|fine del mese',
        'remind' => 'ricordami|ricorda',
        'before' => 'prima',
    ],
    'pin_limit_reached' => 'Puoi fissare al massimo :count task. Togline uno per fare spazio.',
    'quick_no_date' => 'Senza data',
    'quick_pinned' => 'In evidenza',
    'quick_held' => 'Rimandati e un giorno',
    'quick_waiting' => 'In attesa di altri',
    'quick_done_week' => 'Completati negli ultimi 7 giorni',
    'home_pinned_heading' => 'In evidenza',
    'home_pinned_all' => 'Vedi tutti',

    // ──────────────────────────────────────────────── le colonne della lista
    //
    // ⚠️ QUALI COLONNE MOSTRA UNA LISTA È SCELTA DI CHI LEGGE, salvata per
    // amministratore e per spazio — vedi App\Services\Tasks\ColumnPreference.
    'column_options' => 'Opzioni per :name',
    'move_column' => 'Sposta colonna',
    'move_column_left' => 'Sposta a sinistra',
    'move_column_right' => 'Sposta a destra',
    'hide_column' => 'Nascondi colonna',
    'add_column' => 'Aggiungi colonna',
    'no_hidden_columns' => 'Tutte le colonne sono visibili.',
    'manage_fields' => 'Gestisci i campi personalizzati',
    'group_by_this' => 'Raggruppa per questa colonna',
    'task_done' => 'Fatto',
    'task_visibility' => 'Visibilità',
    'visibility_only_me' => 'Solo io',
    'add_due_date' => 'Aggiungi una scadenza',

    // ─────────────────────────────────────────────────── lo spazio di prova
    //
    // ⚠️ SCRITTA NEL DATABASE UNA VOLTA SOLA, nella lingua in cui l'admin stava
    // leggendo la prima volta che ha aperto il modulo — vedi
    // App\Services\Tasks\TaskDemoSpaceService. Modificare una riga qui cambia le
    // spazi creati da adesso in poi e nessuno di quelli già creati.
    'demo' => [
        'space_name' => 'Spazio di prova',
        'space_description' => 'Uno spazio tutto tuo per fare pratica. Qui non c\'è lavoro vero: rinominalo, svuotalo o eliminalo quando vuoi.',

        'section_todo' => 'Da fare',
        'section_doing' => 'In corso',
        'section_done' => 'Fatto',

        'label_start' => 'Comincia da qui',
        'label_try' => 'Provalo',
        'label_later' => 'Più avanti',

        'field_effort' => 'Impegno',
        'effort_small' => 'Poco',
        'effort_medium' => 'Medio',
        'effort_large' => 'Molto',

        'task_welcome' => 'Comincia da qui: questo spazio puoi romperlo',
        'task_welcome_body' => "Tutto quello che vedi serve solo per fare pratica, quindi non importa cosa ci fai.\n\n- **Apri una scheda** per vedere descrizione, sotto-task, etichette e date.\n- **Trascina una scheda** da una colonna all'altra. Lasciala in **Fatto** e il task si completa da solo.\n- **Cambia vista** con Board / Elenco / Calendario in cima alla pagina.\n- **Filtra e ordina** dalla barra degli strumenti: per assegnatario, priorità, etichetta o data.\n- **Premi Q** per scrivere un task intero in una riga, e **S** per cercare.\n- Quando hai finito, elimina questo spazio dalle sue impostazioni.",

        'task_drag' => 'Trascina questa scheda in In corso',
        'task_drag_body' => 'Prendila da un punto qualsiasi e lasciala nella colonna accanto. Da telefono, aprila e cambia la sezione da dentro.',

        'task_subtasks' => 'Apri questo: ha dei sotto-task',
        'task_subtasks_body' => 'I sotto-task stanno nel pannello che si apre. Spuntane uno, aggiungine uno tuo, oppure aprine uno per dargli a sua volta dei sotto-task.',
        'subtask_done' => 'Un sotto-task già completato',
        'subtask_open' => 'Un sotto-task che ne ha uno suo',
        'subtask_nested' => 'Ed eccolo qui',

        'task_filters' => 'Prova i filtri e il menu di ordinamento',
        'task_filters_body' => 'Questo non ha assegnatario, ha priorità bassa e una data fra dieci giorni: filtra per uno qualsiasi dei tre e guardalo comparire e sparire. I filtri stanno nella barra degli indirizzi, quindi una vista filtrata puoi mandarla a qualcuno.',

        'task_quick_add' => 'Scrivi un task intero in una riga',
        'task_quick_add_body' => "Premi **Q** in qualsiasi punto di :app e scrivi il task come lo diresti a voce.\n\n- `domani 10:30` imposta giorno e ora. Funzionano anche `lunedì prossimo`, `tra 3 giorni` e `2 set`. Scrivi `10:30-11:00` e prende anche la durata.\n- `@nome` lo assegna a qualcuno, `#etichetta` lo etichetta, `>colonna` lo archivia.\n- `/spazio` lo manda altrove: un altro spazio, o la tua lista.\n- Da `!1` a `!4` scelgono la priorità, dalla più urgente.\n\nQuello che ha capito viene evidenziato mentre scrivi e ripetuto qui sotto, così non decide niente di nascosto. Quello che non intendevi, toglilo con un clic.\n\n**S** cerca: in uno spazio apre la casella di quello spazio, altrove cerca in tutti quelli che puoi vedere.",

        'task_repeats' => 'Questo si ripete, e tutto il suo calendario sta in un pulsante',
        'task_repeats_body' => "Aprilo e clicca sul pulsante della data. Inizio, giorno, ora, promemoria, ripetizione e durata stanno tutti lì dietro, su due schede.\n\n- **Data** — le scelte rapide (Oggi, Domani, Prossima settimana, Stasera), un mese da sfogliare e gli orari di mezz'ora in mezz'ora. Se preferisci scrivilo: vanno bene sia `9:30` sia `930`.\n- **Promemoria** — con quanto anticipo vuoi essere avvisato: in orario, 5 o 30 minuti, un'ora, un giorno, due giorni o una settimana. Questo è mezz'ora prima.\n- **Ripeti** — questo torna ogni settimana. Completalo e il successivo compare sette giorni dopo: la regola parte dal completamento, non dal calendario, così non si accumula niente mentre lo spazio resta chiuso.\n- **Durata**, nella seconda scheda — quanto dura il lavoro. È quello che lo disegna come blocco nella vista Giorno, con la lunghezza scritta accanto al nome. Questo dura un'ora e mezza.\n\nNiente viene scritto finché non premi **OK**, svuotare compreso: **Cancella** azzera tutto il pannello, e poi è OK a renderlo vero.",

        'task_overdue' => 'Questo è in ritardo, e si vede',
        'task_overdue_body' => 'Una data passata viene scritta in rosso ovunque compaia. Sposta la data o completa il task per farla sparire.',

        'task_views' => 'Guarda questo spazio come elenco, poi come calendario',
        'task_views_body' => "Le tre viste mostrano gli stessi task con gli stessi filtri. L'elenco aggiunge colonne che puoi nascondere, riordinare e ordinare dalle loro intestazioni.\n\nQuesto dura tre giorni, quindi il calendario lo disegna come una barra invece che come un punto. Clicca sulla barra: **Maiusc + ←** o **→** la sposta tutta di un giorno, **Alt + ←** o **→** muove solo l'estremità finale, cioè quanto dura il lavoro. Nella vista Giorno sta nella fascia sopra le ore e dice da che giorno è cominciato.",

        'task_blocked' => 'Questo aspetta due cose',
        'task_blocked_body' => "Non può ancora partire, e la riga lo dice — ma la clessidra ne conta **una**, non due.\n\nAprilo e leggi **Dipendenze**. Aspetta una scheda ancora In corso e una già in Fatto, e un blocco già completato non è più di intralcio: viene disegnato con la spunta e barrato, e smette di contare. La regola è tutta qui — il numero è quello che sta ancora bloccando, non quanti collegamenti ci sono.\n\nAggiungine uno tu con **Aggiungi qualcosa che deve aspettare…**. Il selettore propone i task di questo spazio raggruppati per colonna, e rifiuta un collegamento che chiuderebbe un anello, perché un lavoro in anello non potrebbe mai cominciare.\n\nNiente è chiuso a chiave, però. Un task che aspetta si può completare lo stesso: ti viene chiesto prima, e poi si fa.",

        'task_blocker' => "Completa questo e qualcos'altro si libera",
        'task_blocker_body' => "Aprilo: sotto **Dipendenze**, **Blocca** nomina la scheda che sta ferma per colpa sua. È lo stesso collegamento letto dall'altro capo, quindi non viene mai scritto due volte e i due non possono contraddirsi.\n\nQuell'elenco è di sola lettura di proposito. Una dipendenza si taglia dal lato che aspetta, dove si vede cosa cambia tagliarla.",

        'task_files' => 'Trascina un file su questa scheda',
        'task_files_body' => "Aprila e lascia il file sul riquadro tratteggiato — o più file insieme, che salgono uno dopo l'altro. Un file lasciato in un altro punto del pannello viene assorbito senza danni, invece di portarsi via la pagina.\n\nQuasi tutto quello che alleghi si può guardare senza salvarlo prima. Immagini, PDF e testo di qualsiasi tipo si aprono lì, audio e video si ascoltano e si vedono lì, un **.docx** o un **.xlsx** viene mostrato come un PDF ricavato da lui, e uno **.zip** elenca cosa contiene senza essere scompattato.",

        'task_duplicate' => 'Copia una colonna intera, non una scheda',
        'task_duplicate_body' => "Passa a **Elenco** e usa i **⋯** accanto al nome di una colonna: **Duplica sezione**, poi dove va — **In questo spazio**, **In un altro spazio…** o **In un nuovo spazio…**. Un piano che hai già fatto una volta diventa un piano che puoi rifare.\n\nScegli tu dove finisce — questo spazio, un altro, oppure **un nuovo spazio creato dalla copia stessa** — come si chiama la copia, e cosa esattamente viene con lei: descrizioni, sotto-task, etichette, campi personalizzati, assegnatario, follower, allegati e le dipendenze fra i task copiati. Commenti, cronologia, tempo registrato e regole di ripetizione non vengono mai copiati, e le copie partono da fare. Se la mandi in un altro spazio, etichette e campi che quello non ha restano indietro, e così chi non può aprirla. Se la mandi in uno nuovo, le etichette e i campi personalizzati usati da questo lavoro vengono creati lì — non c'è il vocabolario di nessun altro da disturbare — ma le persone restano comunque escluse, perché una copia non dà accesso a nessuno. Il nuovo spazio è privato e tuo; colore, icona e chi altro può vederlo si impostano poi nelle sue impostazioni.\n\n**Fai partire le copie il** è la parte che vale la pena sapere. Dagli un giorno e tutto il piano si sposta lì: la data più vicina della sezione atterra su quel giorno e ogni altra data mantiene la distanza da quella, così un piano di tre settimane resta lungo tre settimane. Lascialo vuoto e le date vengono copiate così come sono.",

        'task_finished' => 'Qualcosa di già finito',
        'task_finished_body' => 'I task completati restano nello spazio finché non li nascondi: nella barra degli strumenti c\'è l\'interruttore.',
        'task_finished_blocking' => 'È anche la metà finita della lezione di due schede più su: qualcosa in **Da fare** stava aspettando questo, e completarlo è ciò che di là l\'ha fatto disegnare con la spunta e barrato.',
    ],
    'sort_title' => 'Nome',
    'sort_dir_title_asc' => 'Dalla A alla Z',
    'sort_dir_title_desc' => 'Dalla Z alla A',

    // ── L'esenzione non profit ───────────────────────────────────────────
    'system_nonprofits' => 'Non profit',

    // ── Sistema › Spazi orfani ───────────────────────────────────────────
    'system_spaces' => 'Spazi orfani',

    // ── Sistema › Aree di lavoro orfane ──────────────────────────────────
    'system_workspaces' => 'Aree di lavoro orfane',
    'system_workspaces_count' => '{0} nessuna area orfana|{1} una area di lavoro|[2,*] :count aree di lavoro',
    'system_workspaces_search' => 'Nome dell\'area di lavoro',
    'system_workspaces_none' => 'In ogni area di lavoro c\'è qualcuno.',
    'system_workspaces_lead' => 'Aree di lavoro in cui non c\'è nessuno — e che nessuno può nemmeno chiudere, perché ogni percorso che lo farebbe chiede di esserne amministratore e di amministratori non ne restano. Tengono i loro spazi, le loro attività e il loro piano finché qualcuno da qui non avvia il conto alla rovescia.',
    'system_workspaces_col_workspace' => 'Area di lavoro',
    'system_workspaces_col_plan' => 'Piano',
    'system_workspaces_col_members' => 'Persone',
    'system_workspaces_col_spaces' => 'Spazi',
    'system_workspaces_col_tasks' => 'Attività',
    'system_workspaces_col_reason' => 'Perché',
    'system_workspaces_col_created' => 'Creata',
    'system_workspace_reason_nobody' => 'Chi c\'era è stato eliminato o rimosso',
    'system_workspace_reason_suspended' => 'Chi c\'è è sospeso',
    'system_workspace_reason_dangling' => 'La sua persona non c\'è più',
    'system_workspace_reason_suspended_hint' => 'Recuperabile. Togliere la sospensione la restituisce — perciò da qui non si può avviare il conto alla rovescia.',
    'system_workspace_reason_dangling_hint' => 'Un\'area personale il cui account (:id) non è stato cancellato fino in fondo. Completa prima quella dalla console.',
    'system_workspace_schedule' => 'Avvia il conto alla rovescia',
    'system_workspace_schedule_body' => 'Fra :days giorni :name viene eliminata del tutto, con :spaces e :tasks. Ogni tabella dipende da quella sola riga e non c\'è modo di annullare, da nessuna parte in questo prodotto.',
    'system_workspace_schedule_note' => 'Fino ad allora resta intatta, e il conto alla rovescia si può fermare da questa pagina.',
    'system_workspace_schedule_confirm' => 'Scrivi :name per confermare',
    'system_workspace_scheduled' => ':name verrà eliminata il :date.',
    'system_workspace_cancel' => 'Ferma il conto alla rovescia',
    'system_workspace_cancelled' => ':name non è più in eliminazione.',
    // ⚠️ NOT `system_workspace_due` — that key already exists above this file's `js`
    // group ("Winding up on", the card label on a workspace's page) and a second
    // definition here silently won, printing a literal `:date` on that card.
    'system_workspace_deleting' => 'Eliminazione il :date',
    'system_workspace_spaces_count' => '{0} nessuno spazio|{1} uno spazio|[2,*] :count spazi',
    'system_workspace_tasks_count' => '{0} nessuna attività|{1} una attività|[2,*] :count attività',
    'system_workspace_occupied' => 'Adesso in quell\'area di lavoro c\'è qualcuno. Non è stato programmato niente.',
    'system_workspace_suspended_refused' => 'Chi c\'è in quell\'area di lavoro è sospeso, non eliminato. Togli piuttosto la sospensione.',
    'system_workspace_unknown' => 'Nessuna area di lavoro ha quell\'id.',
    'system_workspace_name_mismatch' => 'Non è il suo nome. Non è stato programmato niente.',
    'system_workspace_already_due' => 'Quell\'area di lavoro è già in eliminazione.',
    'system_workspace_not_due' => 'Quell\'area di lavoro non è in eliminazione.',
    'system_workspace_not_ours' => 'In quell\'area di lavoro c\'è qualcuno, quindi sono i suoi amministratori a poter fermare il conto alla rovescia. Non è stato cambiato niente.',
    'system_workspace_not_written' => 'Non si è potuto scrivere. Non è stato cambiato niente — riprova, e guarda il log se succede di nuovo.',
    'system_spaces_count' => '{0} nessuno spazio orfano|{1} uno spazio|[2,*] :count spazi',
    'system_spaces_search' => 'Nome dello spazio o dell\'area di lavoro',
    'system_spaces_none' => 'Ogni spazio ha qualcuno che può aprirlo.',
    'system_spaces_lead' => 'Spazi che nessuno può aprire. Eliminare un account porta via anche i suoi accessi, così uno spazio privato il cui unico membro era quella persona resta qui con le sue attività — invisibile a ogni altra schermata, perché il cestino si disegna dagli spazi che chi legge può raggiungere.',
    'system_spaces_col_space' => 'Spazio',
    'system_spaces_col_workspace' => 'Area di lavoro',
    'system_spaces_col_tasks' => 'Attività',
    'system_spaces_tasks_count' => '{0} nessuna attività|{1} una attività|[2,*] :count attività',
    'system_spaces_col_reason' => 'Perché',
    'system_spaces_col_created' => 'Creato',
    'system_space_archived' => 'Archiviato',
    'system_space_reason_nobody' => 'Chi poteva aprirlo è stato eliminato',
    'system_space_reason_suspended' => 'Chi può aprirlo è sospeso',
    'system_space_reason_dangling' => 'Un permesso nomina un account che non c\'è',
    'system_space_reason_suspended_hint' => 'Recuperabile. Togliere la sospensione lo restituisce — perciò da qui non si può eliminare.',
    'system_space_reason_dangling_hint' => 'Una cancellazione non è arrivata in fondo. Completala dalla console per quell\'account prima di eliminare questo.',
    'system_space_trash' => 'Sposta nel cestino',
    'system_space_trash_body' => 'Tutto quello che c\'è su :name va nel cestino — :tasks in :workspace. Nessuno nel prodotto può tirarlo fuori, perché il cestino si disegna dagli spazi che chi legge può raggiungere e questo non lo raggiunge nessuno.',
    'system_space_trash_note' => 'Viene eliminato definitivamente :days giorni dopo, dalla pulizia che svuota ogni cestino.',
    'system_space_trash_confirm' => 'Scrivi :name per confermare',
    'system_space_trashed' => ':name è nel cestino.',
    'system_space_reachable' => 'Adesso qualcuno può aprire quello spazio. Non è stato eliminato niente.',
    'system_space_suspended_refused' => 'Chi può aprire quello spazio è sospeso, non eliminato. Togli piuttosto la sospensione.',
    'system_space_unknown' => 'Nessuno spazio ha quell\'id.',
    'system_space_already_binned' => 'Quello spazio è già nel cestino.',
    'system_space_workspace_closing' => 'Quell\'area di lavoro sta chiudendo e i suoi spazi vanno con lei. Non è stato eliminato niente.',
    'system_space_personal_refused' => 'Quello spazio è ancora lo spazio personale di qualcuno. Completa prima la cancellazione dell\'account a cui appartiene.',
    'system_space_name_mismatch' => 'Non è il suo nome. Non è stato eliminato niente.',
    'system_nonprofits_pending_count' => '{0} niente in attesa|{1} una in attesa|[2,*] :count in attesa',
    'system_nonprofits_hint' => 'Ogni area di lavoro che ha chiesto di non pagare nulla perché è un ente non profit. Leggi la prova, poi concedi — il piano :plan a €0 per :months mesi — o rifiuta con una nota che il richiedente leggerà.',
    'system_nonprofits_none' => 'Nessuno ha ancora fatto domanda.',
    'system_nonprofits_col_workspace' => 'Area di lavoro',
    'system_nonprofits_col_organisation' => 'Organizzazione',
    'system_nonprofits_col_registry' => 'Registro e numero',
    'system_nonprofits_col_applicant' => 'Richiesta da',
    'system_nonprofits_col_state' => 'Stato',
    'system_nonprofits_proof' => 'Prova',
    'system_nonprofits_proof_gone' => 'Prova cancellata dopo la decisione',
    'system_nonprofits_until' => 'fino al :date',
    'system_nonprofits_grant' => 'Concedi',
    'system_nonprofits_refuse' => 'Rifiuta',
    'system_nonprofits_refuse_note' => 'Perché — il richiedente leggerà questo',
    'system_nonprofits_granted' => 'Esenzione concessa. L\'area di lavoro è sul piano Max a €0 e i suoi amministratori sono stati avvisati.',
    'system_nonprofits_refused' => 'Esenzione rifiutata. Gli amministratori sono stati avvisati, con la tua nota.',
    'system_nonprofits_note_required' => 'Un rifiuto ha bisogno di una nota: è l\'unica frase che il richiedente leggerà.',

    'waiver_heading' => 'Esenzione non profit',
    'waiver_hint' => 'Un ente non profit registrato non paga nulla: né ora, né dopo l\'inizio della fatturazione. Fai domanda con il numero di iscrizione e un estratto del registro; una persona lo legge, e un\'esenzione concessa mette quest\'area di lavoro sul piano :plan a €0 per :months mesi.',
    'waiver_state_pending' => 'Domanda per :organisation ricevuta il :date. Una persona la leggerà e riceverai un\'email in ogni caso.',
    'waiver_state_granted' => 'Esenzione concessa a :organisation fino al :until. Quest\'area di lavoro non paga nulla.',
    'waiver_state_renew' => 'Scade il :until. Rinnova qui sotto con lo stesso modulo.',
    'waiver_state_refused' => 'La domanda è stata rifiutata il :date. Puoi fare domanda di nuovo.',
    'waiver_state_expired' => 'L\'esenzione è scaduta il :date. Il piano non cambia; fai domanda di nuovo per rinnovarla.',
    'waiver_organisation' => 'Organizzazione',
    'waiver_country' => 'Paese (due lettere)',
    'waiver_registry' => 'Registro',
    'waiver_registry_placeholder' => 'RUNTS, Charity Commission, 501(c)(3)…',
    'waiver_number' => 'Numero di iscrizione',
    'waiver_proof' => 'Prova — estratto del registro o lettera di riconoscimento (PDF o immagine, sotto i 10 MB)',
    'waiver_proof_hint' => 'Letta una volta da una persona e cancellata :days giorni dopo la decisione. Il numero è ciò su cui si regge l\'esenzione.',
    'waiver_note' => 'Qualcosa che dovremmo sapere',
    'waiver_apply' => 'Chiedi l\'esenzione',
    'waiver_renew' => 'Rinnova l\'esenzione',
    'waiver_personal' => 'Un\'area di lavoro personale è già gratuita. L\'esenzione è per l\'area di lavoro di un\'organizzazione.',
    'waiver_go' => 'Chiedi un\'esenzione non profit',
    'waiver_applied' => 'Domanda ricevuta. Una persona la leggerà e riceverai un\'email in ogni caso.',
    'waiver_already' => 'Una domanda è già in attesa, oppure l\'esenzione non è ancora da rinnovare.',
    'waiver_status_pending' => 'In attesa',
    'waiver_status_granted' => 'Concessa',
    'waiver_status_refused' => 'Rifiutata',
    'waiver_status_expired' => 'Scaduta',

    'waiver_mail_greeting' => 'Ciao,',
    'waiver_mail_subject_received' => 'La tua domanda non profit per :workspace',
    'waiver_mail_subject_granted' => ':workspace non paga nulla — esenzione concessa',
    'waiver_mail_subject_refused' => 'La tua domanda non profit per :workspace',
    'waiver_mail_subject_expiring' => 'L\'esenzione per :workspace scade presto',
    'waiver_mail_subject_expired' => 'L\'esenzione per :workspace è scaduta',
    'waiver_mail_received' => 'Abbiamo ricevuto la domanda non profit per :workspace. Una persona leggerà la prova e ti scriveremo in ogni caso.',
    'waiver_mail_granted' => 'L\'esenzione per :workspace è concessa fino al :until. L\'area di lavoro è sul piano :plan e non paga nulla.',
    'waiver_mail_refused' => 'La domanda non profit per :workspace è stata rifiutata.',
    'waiver_mail_expiring' => 'L\'esenzione non profit per :workspace scade il :until.',
    'waiver_mail_expired' => 'L\'esenzione non profit per :workspace è scaduta. Il piano non cambia.',
    'waiver_mail_note' => 'Nota: :note',
    'waiver_mail_renew' => 'Puoi fare domanda di nuovo dalla scheda Piano dell\'area di lavoro, con lo stesso modulo.',
    'waiver_mail_action' => 'Apri la scheda Piano',
    'report_mail_subject' => 'Contenuto segnalato in :workspace',
    'report_mail_comment' => ':reporter ha segnalato un commento di :author in :workspace.',
    'report_mail_note' => ':reporter ha segnalato una nota di :author in :workspace.',
    'report_mail_next' => 'Come amministratore decidi tu cosa fare: parlarne con l’autore, far eliminare il contenuto o rimuovere la persona dall’area di lavoro. L’autore non è stato avvisato.',
    'report_mail_says' => 'Ecco il testo segnalato:',
    'report_mail_action' => 'Apri :app',

    // ── Esportare un'area di lavoro ─────────────────────────────────────
    'workspace_export_heading' => 'Esporta quest\'area di lavoro',
    'workspace_export_hint' => 'Tutto ciò che contiene — spazi, sezioni, task, commenti, etichette, campi, note, tempi, team e membri — in un unico file JSON, oppure come zip con un CSV per spazio che un foglio di calcolo può aprire. Nessun segreto in nessuno dei due.',
    'workspace_export_json' => 'Scarica come JSON',
    'workspace_export_csv' => 'Scarica gli spazi come CSV',
    'system_audit_action_mcp_read' => 'Ha letto informazioni di sistema tramite un agente IA',
    'system_audit_action_token_admin_minted' => 'Ha creato un token agente IA con accesso al sistema',
    'system_audit_action_editor_switch' => 'Ha cambiato l\'editor o la modifica in tempo reale',
    'collab_description_kept' => 'Questa versione della descrizione è stata modificata altrove mentre veniva modificata in tempo reale e non è stato possibile unirla:',
    'subtask_too_deep' => 'I sotto-task possono essere annidati fino a :count livelli.',
    'parent_would_cycle' => 'Un task non può essere spostato dentro uno dei suoi sotto-task.',
    'assignee_stays_on_task' => 'L\'assegnatario è su questo task perché è suo. Cambia l\'assegnatario per toglierlo.',
    'subtask_cannot_repeat' => 'Un sotto-task non può essere impostato per ripetersi.',
    'task_not_recoverable' => 'Questo task non può essere ripristinato.',
    'repeat_unknown_frequency' => 'Non è una frequenza di ripetizione.',
    'section_other_space' => 'Quella sezione appartiene a un altro spazio.',
    'activity_other_project' => 'Quell\'attività non fa parte del progetto di questo spazio.',
    'time_entry_impossible' => 'Il tempo si registra in minuti, da 1 a :max, su una data reale.',
    'timer_already_running' => 'C\'è già un timer in corso. Fermalo o scartalo prima di avviarne un altro.',
    'timer_none_running' => 'Nessun timer in corso.',
    'parent_other_space' => 'Il task padre è in un altro spazio.',
    'label_name_taken' => 'Esiste già un\'etichetta chiamata ":name".',
    'space_would_have_no_owner' => 'Lo spazio rimarrebbe senza titolare.',
    'personal_space_not_shared' => 'Uno spazio personale è solo tuo: non può essere condiviso con nessuno.',
    'personal_space_cannot_delete' => 'Uno spazio personale non può essere eliminato.',
    'rail_full' => 'La barra laterale contiene :count spazi. Togline uno per aggiungerne un altro.',
    'field_other_space' => 'Quel campo appartiene a un altro spazio.',
    'folder_other_space' => 'Quella cartella appartiene a un altro spazio.',
    'folder_needs_a_name' => 'Una cartella deve avere un nome.',
    'folder_name_taken' => 'Questo spazio ha già una cartella chiamata ":name".',
    'field_name_taken' => 'Questo spazio ha già un campo chiamato ":name".',
    'field_needs_a_name' => 'Un campo deve avere un nome.',
    'field_unknown_type' => 'Non è un tipo di campo.',
    'field_template_gone' => 'Quel modello di campo non esiste più. Ricarica la pagina.',
    'space_already_structured' => 'Questo spazio ha già delle sezioni.',
    'personal_space_cannot_seed' => 'Uno spazio personale non può essere duplicato né salvato come modello.',
    'demo_space_cannot_seed' => 'Uno spazio demo non può essere duplicato né salvato come modello.',
    'template_other_workspace' => 'Quel modello appartiene a un\'altra area di lavoro.',
    'select_needs_choices' => 'Un elenco ha bisogno di almeno una scelta.',
    'select_too_many_choices' => 'Un elenco può offrire :count scelte.',
    'space_too_many_fields' => 'Uno spazio può avere :count campi.',
    'task_unknown_type' => 'Non è un tipo di task.',
    'approval_not_an_approval' => 'Solo un task di approvazione può essere approvato o rifiutato.',
    'approval_unknown_outcome' => 'Non è un esito di approvazione.',
    'bulk_unknown_action' => 'Non si può fare a più task insieme.',
    'bulk_too_many' => 'Si possono modificare fino a :max task alla volta.',
    'depend_on_itself' => 'Un task non può dipendere da se stesso.',
    'depend_would_cycle' => 'Si creerebbe un giro chiuso: ciascuno dei due task aspetterebbe l\'altro.',
    'depend_cross_space' => 'I task possono dipendere solo da task dello stesso spazio.',
    'depend_too_many' => 'Un task può avere fino a :max dipendenze per ciascun tipo.',
    'task_needs_a_space' => 'Un task deve stare in almeno uno spazio. Eliminalo invece.',
    'home_needs_successor' => 'Prima rendi principale un altro spazio, poi rimuovi questo.',
    'home_must_be_linked' => 'Questo task non è in quello spazio.',
    'dependencies_unavailable' => 'Le dipendenze tra task non sono ancora disponibili su questa istanza.',
];
