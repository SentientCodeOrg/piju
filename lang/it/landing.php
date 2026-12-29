<?php

/**
 * La radice dell'host di accesso: la porta d'ingresso, e le quattro pagine
 * pubbliche accanto.
 *
 * ⚠️ NIENTE "attività" QUI. In lang/it/app.php quella parola è riservata al
 * modulo Novità (vedi il commento su 'activity' lì), e questa pagina la
 * evita per lo stesso motivo: parla di "lavoro" e di "task", mai di attività.
 *
 * ⚠️ OGNI AFFERMAZIONE È STATA VERIFICATA SUL CODICE IL 2026-09-03 — vedi
 * dev-docs/2026-09-03-pijuapp-public-product-page.md §2. "Cronoprogramma",
 * mai "Gantt"; "una pagina già aperta continua a funzionare", mai "funziona
 * offline". Prezzi, limiti e mese di fatturazione NON stanno qui: le viste li
 * leggono da App\Support\Tenancy\Plans.
 */

return [

    // ── La struttura ──────────────────────────────────────────────────────
    'tagline' => 'Il tuo lavoro in un posto solo. I tuoi dati in Europa.',
    'description' => ':app è il posto dove vive il tuo lavoro: la tua lista personale, la bacheca del tuo team o quella di un\'intera organizzazione. Ospitato nell\'Unione Europea, privato per impostazione predefinita, gratuito per il non profit.',
    'beta_badge' => 'Beta aperta',
    'skip' => 'Vai al contenuto',

    'nav_product' => 'Prodotto',
    'nav_privacy' => 'Privacy',
    'nav_pricing' => 'Prezzi',
    'nav_nonprofits' => 'Non profit',

    // ── Hero ──────────────────────────────────────────────────────────────
    'hero_lead' => 'Bacheche, liste, calendari e un piano per la giornata: per una persona, un team o un\'intera organizzazione, tutto in una lista sola.',
    'hero_free' => 'Gratis durante la beta pubblica. La fatturazione parte a :month — vedi i prezzi.',

    'trust_eu' => 'Ospitato nell\'UE',
    'trust_trackers' => 'Nessun tracker, nessun banner dei cookie',
    'trust_nonprofits' => 'Gratis per il non profit',
    'trust_beta' => 'Beta pubblica gratuita',

    // ── Vignette: tre viste del prodotto disegnate in HTML ────────────────
    'vig_board_caption' => 'Una bacheca, con un limite a quanto è in corso nello stesso momento',
    'vig_col_todo' => 'Da fare',
    'vig_col_doing' => 'In corso',
    'vig_col_done' => 'Fatto',
    'vig_card_1' => 'Prenotare la sala per la fiera di primavera',
    'vig_card_2' => 'Scrivere il briefing per i volontari',
    'vig_card_3' => 'Ordinare 200 badge con il nome',
    'vig_card_4' => 'Inviare il rendiconto del bando',
    'vig_card_5' => 'Rinnovare l\'assicurazione',
    'vig_label_events' => 'Eventi',
    'vig_label_urgent' => 'Urgente',
    'vig_label_admin' => 'Amministrazione',
    'vig_due_tomorrow' => 'Domani',
    'vig_due_friday' => 'Venerdì',
    'vig_wip' => '2 di 3',

    'vig_day_caption' => 'Una giornata pianificata a fasce, con il timer che gira su una',
    'vig_day_block_1' => 'Rendiconto del bando — ultima lettura',
    'vig_day_block_2' => 'Briefing volontari',
    'vig_day_timer' => 'Focus · 23:41',
    'vig_day_free' => 'libero',

    'vig_quick_caption' => 'Una riga sola, e ogni pezzo finisce dove deve',
    'vig_quick_text' => 'Chiamare la tipografia',
    'vig_quick_when' => 'domani 14:00',
    'vig_quick_who' => '@anna',
    'vig_quick_label' => '#urgente',
    'vig_quick_space' => '/Eventi',
    'vig_quick_column' => '>In corso',
    'vig_quick_priority' => '!alta',
    'vig_quick_repeat' => 'ogni settimana',

    // ── Prodotto: quattro storie ──────────────────────────────────────────
    'product_kicker' => 'Il prodotto',
    'product_title' => 'Una lista, tre misure',
    'product_lead' => 'Una persona, un team e un\'intera organizzazione sono la stessa cosa in tre misure. I tuoi task sono una lista sola attraverso tutte le aree di lavoro di cui fai parte: si restringe con un filtro, non si cambia con un interruttore.',

    'story_board_title' => 'Una bacheca su misura del lavoro',
    'story_board_lead' => 'Ogni spazio mostra i suoi task come bacheca, lista, calendario o cronoprogramma, e la bacheca decide quali di questi offrire.',
    'story_board_1' => 'Un cronoprogramma con dipendenze vere: trascina, ridimensiona, frecce di blocco e percorso critico.',
    'story_board_2' => 'Colonne con un limite al lavoro in corso.',
    'story_board_3' => 'Sotto-task, un task su più bacheche insieme, dipendenze, approvazioni.',
    'story_board_4' => 'Campi personalizzati — testo, numero, data, scelta, casella — etichette e priorità.',
    'story_board_5' => 'Commenti da fissare e a cui reagire; menzioni e follower; allegati.',
    'story_board_6' => 'Task ricorrenti, un cestino con ripristino, azioni in blocco, ricerca con filtri.',
    'story_board_7' => 'Note con cartelle, una vista file per spazio, link incollati che mostrano il loro titolo.',
    'story_board_8' => 'Aggiornamenti in tempo reale mentre gli altri lavorano — con un interruttore per fermarli mentre pensi.',

    'story_plan_title' => 'Pianifica la giornata, non solo la lista',
    'story_plan_lead' => 'L\'arretrato a sinistra, l\'orologio della giornata a destra. Trascina un task dentro e diventa una fascia di tempo, non una scadenza.',
    'story_plan_1' => 'Fasce di tempo, e fasce che si ripetono.',
    'story_plan_2' => 'Focus: un task alla volta, con un timer che vedi.',
    'story_plan_3' => 'Tempo tracciato, con la tua stima accanto a quanto ci è voluto davvero.',
    'story_plan_4' => 'Pianifica la giornata per me: l\'IA riempie i buchi liberi con una proposta che modifichi tu. Non scrive nulla da sola.',
    'story_plan_5' => 'Chiudi la giornata: quel che resta passa nel primo buco libero di domani.',
    'story_plan_6' => 'Intenzioni il lunedì, una chiusura il venerdì.',
    'story_plan_7' => 'Serie e obiettivi — con un interruttore per spegnerli.',

    'story_attention_title' => 'Costruito per come funziona davvero l\'attenzione',
    'story_attention_lead' => 'Progettato con e per persone la cui attenzione non va sui binari. Tutto ciò che c\'è in questa lista si può spegnere.',
    'story_attention_1' => 'Una cosa alla volta, su una superficie che non ha nient\'altro.',
    'story_attention_2' => 'Un timer che gira e che vedi, e stime da confrontare con la realtà.',
    'story_attention_3' => 'Spezza un task in passi, o lascia che l\'assistente li proponga.',
    'story_attention_4' => 'Liste di controllo ricorrenti per le cose che tornano.',
    'story_attention_5' => 'Ferma gli aggiornamenti in tempo reale. Un volume per le notifiche. Ore di silenzio.',
    'story_attention_6' => 'Densità, luminosità e movimento ridotto, in una scheda Aspetto tutta loro.',
    'story_attention_7' => 'La priorità non è mai affidata al solo colore.',

    'story_connect_title' => 'Calendari, email e IA, alle tue condizioni',
    'story_connect_lead' => 'Niente è collegato finché non lo colleghi tu, e ogni collegamento puoi disfarlo.',
    'story_connect_1' => 'Gli eventi di Google Calendar accanto ai tuoi task. Nascondi quelli che vuoi.',
    'story_connect_2' => 'Iscriviti a qualsiasi calendario; pubblica i tuoi task come calendario, da un link che puoi revocare.',
    'story_connect_3' => 'Manda un task a te stesso via email, a un indirizzo privato.',
    'story_connect_4' => 'Scegli quali eventi ti raggiungono e come. Le ore di silenzio trattengono le email fino al mattino, non le buttano.',
    'story_connect_5' => 'L\'assistente IA è spento finché un amministratore non lo accende, ha un tetto mensile e propone soltanto: passi per un task, un piano per la giornata, task da un brief o da una foto.',

    'story_everywhere_title' => 'Ovunque tu sia, nella tua lingua',
    'story_everywhere_lead' => 'Lo stesso prodotto su un portatile e su un telefono, in italiano, inglese e spagnolo, in chiaro o in scuro.',
    'story_everywhere_1' => 'Tre lingue, scelte per persona o per area di lavoro.',
    'story_everywhere_2' => 'Chiaro, scuro o come il sistema, e otto colori d\'accento.',
    'story_everywhere_3' => 'Installalo come app dal browser.',
    'story_everywhere_4' => 'Una pagina che hai già aperta continua a funzionare senza rete, e si sincronizza quando torna.',
    'story_everywhere_5' => 'Il tuo fuso orario sullo schermo, qualunque sia quello del team.',

    // ── Privato per impostazione predefinita ──────────────────────────────
    'privacy_kicker' => 'Privato per impostazione predefinita',
    'privacy_title' => 'Ospitato nell\'UE. Separato nel database stesso.',
    'privacy_lead' => 'L\'applicazione, il database e ogni file che carichi sono ospitati nell\'Unione Europea. Niente esce se non lo colleghi tu.',
    'privacy_1_title' => 'L\'isolamento è compito del database',
    'privacy_1' => 'Ogni area di lavoro è separata dalla row-level security di PostgreSQL: la fa rispettare il database, non un filtro nel codice. La build fallisce se una tabella resta scoperta.',
    'privacy_2_title' => 'Cancella il tuo account e sparisce ovunque, subito',
    'privacy_2' => 'Cancellare l\'account rimuove i tuoi dati da ogni area di lavoro di cui facevi parte e poi verifica che non sia rimasto nulla. Nessun periodo di grazia, di proposito. Cancellare un\'area di lavoro dà ai suoi amministratori :days giorni per cambiare idea.',
    'privacy_3_title' => 'La conservazione è un numero, non una promessa',
    'privacy_3' => 'I task cancellati sono eliminati dopo :trash giorni. Il registro delle novità è conservato per :events giorni.',
    'privacy_4_title' => 'Nessun tracker, nessuna analitica, nessun banner dei cookie',
    'privacy_4' => 'Gli unici cookie sono la sessione e il token della richiesta, entrambi strettamente necessari. Nessuno script di terzi si carica su nessuna pagina, e i font sono serviti da qui.',
    'privacy_5_title' => 'L\'assistente IA è spento finché non lo accendi',
    'privacy_5' => 'Niente è inviato a un fornitore di IA finché un amministratore della tua area di lavoro non lo accende, e un tetto mensile lo ferma quando dici tu.',
    'privacy_6_title' => 'Assegnare un task non dà accesso a nessuno',
    'privacy_6' => 'Assegnare un task a qualcuno che non può vedere la bacheca non lo aggiunge di nascosto.',
    'privacy_7_title' => 'Porta via i tuoi dati',
    'privacy_7' => 'Scarica tutto ciò che è tuo in un file — task, commenti, note e tempi, da ogni area di lavoro — quando vuoi.',
    'privacy_gdpr' => 'Costruito nell\'Unione Europea per il GDPR. Un accordo sul trattamento dei dati è disponibile su richiesta.',
    'privacy_read' => 'Leggi la :privacy, la :security e l\':subprocessors.',
    'privacy_link_policy' => 'privacy policy',
    'privacy_link_security' => 'pagina sulla sicurezza',
    'privacy_link_subprocessors' => 'elenco dei responsabili del trattamento',

    // ── Prezzi ────────────────────────────────────────────────────────────
    'pricing_kicker' => 'Prezzi',
    'pricing_title' => 'Gratis durante la beta pubblica',
    'pricing_lead' => 'Tre piani, una forma: la stessa area di lavoro in tre misure. Passare dall\'uno all\'altro è un\'impostazione, non una migrazione.',
    'pricing_ribbon' => 'Gratis durante la beta pubblica',
    'pricing_free' => 'Gratis',
    'pricing_per_person' => 'a persona, al mese',
    'pricing_from' => 'da :month',
    'pricing_teams_none' => 'Nessun team: la tua bacheca',
    'pricing_teams_count' => '{1} 1 team|[2,*] Fino a :count team',
    'pricing_teams_unlimited' => 'Team senza limite',
    'pricing_seats_one' => 'Solo tu',
    'pricing_seats_unlimited' => 'Quante persone vuoi',
    'pricing_billing_note' => 'La fatturazione parte a :month. Ogni amministratore di area di lavoro sarà avvisato almeno :notice giorni prima del primo addebito.',
    'pricing_seat_note' => 'Un posto è una persona in almeno un team. Un amministratore che non è in nessun team è gratis, e non si paga nulla per un posto che nessuno usa.',
    'pricing_nonprofit_callout' => 'Gratis per il non profit registrato — ora, e dopo l\'inizio della fatturazione.',
    'pricing_nonprofit_link' => 'Come fare domanda',

    // ── Non profit ────────────────────────────────────────────────────────
    'nonprofit_kicker' => 'Non profit',
    'nonprofit_title' => 'Gratis per le organizzazioni che non esistono per fare soldi',
    'nonprofit_lead' => 'Un ente non profit registrato non paga nulla: né ora, né dopo l\'inizio della fatturazione. Serve una prova dello status, e la legge una persona.',
    'nonprofit_who_title' => 'Chi ha diritto',
    'nonprofit_who' => 'Un\'organizzazione registrata come non profit presso l\'autorità nazionale: in Italia il RUNTS (APS, ODV, ETS, fondazioni); in Spagna il Registro Nacional de Asociaciones, le fundaciones e la utilidad pública; altrove nell\'UE il registro nazionale; nel Regno Unito un numero della Charity Commission, dell\'OSCR o della CCNI; negli Stati Uniti una 501(c)(3). Da qualsiasi altro posto, chiedi.',
    'nonprofit_proof_title' => 'Cosa vale come prova',
    'nonprofit_proof' => 'Il numero di iscrizione, e un estratto del registro o la lettera di riconoscimento in PDF o immagine. Il documento è letto una volta da una persona e cancellato :proof giorni dopo la decisione; il numero è ciò su cui si regge l\'esenzione.',
    'nonprofit_grant_title' => 'Cosa ottieni',
    'nonprofit_grant' => 'Il piano :plan — team senza limite, quante persone vuoi — a €0, per :months mesi. Ti chiediamo di rinnovare :notice giorni prima della scadenza, con lo stesso modulo.',
    'nonprofit_not_title' => 'Chi no',
    'nonprofit_not' => 'Partiti politici, associazioni di categoria e professionali. Scuole, comuni e altri enti pubblici possono chiedere, e la risposta è caso per caso.',
    'nonprofit_how_title' => 'Come fare domanda',
    'nonprofit_how' => 'Crea un\'area di lavoro, poi fai domanda da Impostazioni → Piano. Devi essere amministratore dell\'area di lavoro a cui si applica l\'esenzione.',
    'nonprofit_soon' => 'Il modulo di domanda arriva con la prossima versione. Fino ad allora scrivi a :email con il nome e il numero di iscrizione della tua organizzazione e lo sistemiamo a mano.',

    // ── Sicurezza ─────────────────────────────────────────────────────────
    'security_kicker' => 'Sicurezza',
    'security_title' => 'Accedi nel modo sicuro',
    'security_1' => 'La pagina che prende la tua password è servita da un host diverso da quello delle pagine che mostrano i titoli dei task altrui.',
    'security_2' => 'Passkey come accesso completo. Un secondo fattore con app di autenticazione o codice via email, con codici di recupero.',
    'security_3' => 'Un elenco dei dispositivi che ti conoscono, ognuno revocabile.',
    'security_4' => 'Ogni area di lavoro separata dal database stesso; una build che fallisce se una non lo è.',
    'security_5' => 'Cancellare l\'account attraversa ogni area di lavoro e dimostra che non è rimasto nulla.',
    'security_report' => 'Hai trovato una vulnerabilità? Scrivi a :email. Rispondiamo, e non perseguiamo chi segnala in buona fede.',
    'security_more' => 'La versione lunga, con l\'elenco dei responsabili del trattamento',

    // ── Piè di pagina ─────────────────────────────────────────────────────
    'footer_privacy' => 'Privacy',
    'footer_terms' => 'Termini',
    'footer_security' => 'Sicurezza',
    'footer_imprint' => 'Note legali',
    'footer_contact' => 'Contatti',
    'footer_made' => 'Fatto in Italia, ospitato nell\'UE.',

    // ── Le quattro pagine pubbliche ───────────────────────────────────────
    'page_privacy_title' => 'Privacy policy',
    'page_terms_title' => 'Termini di servizio',
    'page_security_title' => 'Sicurezza',
    'page_nonprofits_title' => 'Gratis per il non profit',
    'page_imprint_title' => 'Note legali',
    'page_fallback_notice' => 'Questo documento è disponibile in inglese e in italiano. Il testo inglese è quello vincolante.',
    'page_updated' => 'Ultimo aggiornamento :date',
    'page_back' => 'Torna a :app',

    'security_page_lead' => 'Ciò che è vero su come è gestito :app, in un posto solo: dove è ospitato, chi altro tocca i tuoi dati e quando, per quanto si conservano le cose e come raggiungerci.',
    'security_hosting_title' => 'Dove gira',
    'security_hosting' => 'L\'applicazione, il database PostgreSQL e ogni file caricato girano su un server gestito da :provider nell\'Unione Europea. Davanti a entrambi gli indirizzi c\'è Cloudflare: termina il TLS, quindi ogni richiesta passa da lì, e mette in cache i file pubblici del prodotto. I dati della tua area di lavoro non vengono conservati lì, ma ci transitano. Tutto il resto che raggiunge un\'azienda fuori dall\'UE è indicato nella tabella qui sotto, e solo per quello che dice quella riga.',
    'security_isolation_title' => 'Come le aree di lavoro restano separate',
    'security_isolation' => 'Ogni tabella che contiene i dati di un\'area di lavoro è sotto la row-level security di PostgreSQL, forzata anche per il ruolo del database dell\'applicazione stessa. Una richiesta può leggere solo le aree di lavoro di cui la persona connessa fa parte, e quell\'elenco lo scrive l\'applicazione dai propri registri di appartenenza — mai da qualcosa che manda il browser. La suite di test fallisce se una tabella resta scoperta.',
    'security_signin_title' => 'L\'accesso',
    'security_signin' => 'L\'accesso è servito da :auth_host e l\'applicazione da :app_host, così la pagina che prende una password non condivide mai il nome con le pagine che mostrano i contenuti altrui. Le passkey sono un accesso completo. Si può richiedere un secondo fattore — app di autenticazione o codice via email — con codici di recupero. L\'accesso con Google o Apple si aggancia a un account esistente solo quando il fornitore ha verificato l\'indirizzo.',
    'security_subprocessors_title' => 'Responsabili del trattamento',
    'security_subprocessors_lead' => 'Le aziende che trattano dati per conto nostro, per cosa, dove e quando i dati le raggiungono.',
    'security_col_name' => 'Chi',
    'security_col_purpose' => 'Per cosa',
    'security_col_region' => 'Dove',
    'security_col_when' => 'Quando',
    'security_purpose_cdn' => 'Il livello davanti a entrambi gli indirizzi: TLS e cache dei file pubblici del prodotto',
    'security_purpose_hosting' => 'Hosting: il server, il database e i file caricati',
    'security_purpose_email' => 'L\'invio delle email del prodotto: notifiche, codici, riepiloghi',
    'security_purpose_ai' => 'Assistente IA: il testo del task, del piano, del brief o della nota su cui lo interroghi',
    'security_purpose_google' => 'Gli eventi di Google Calendar che scegli di mostrare, e l\'accesso con Google',
    'security_purpose_apple' => 'L\'accesso con Apple',
    'security_when_always' => 'Sempre',
    'security_when_ai_on' => 'Solo quando un amministratore dell\'area di lavoro ha acceso l\'assistente IA',
    'security_when_connected' => 'Solo quando colleghi il tuo account',
    'security_retention_title' => 'Per quanto si conservano le cose',
    'security_retention_trash' => 'Un task o uno spazio cancellato resta nel cestino, ripristinabile, per :days giorni, poi è eliminato.',
    'security_retention_events' => 'Il registro delle novità è conservato per :days giorni.',
    'security_retention_mail' => 'Il registro delle email ricevute nei task è conservato per :days giorni.',
    'security_retention_account' => 'Cancellare l\'account rimuove i tuoi dati da ogni area di lavoro in una volta e verifica che non sia rimasto nulla. Cancellare un\'area di lavoro ha effetto dopo :days giorni, durante i quali qualsiasi amministratore può annullare.',
    'security_cookies_title' => 'Cookie e tracciamento',
    'security_cookies' => 'Due cookie: la sessione e il token della richiesta, entrambi strettamente necessari, entrambi di prima parte. Nessuna analitica, nessuna pubblicità, nessuno script di terzi su nessuna pagina. I font sono serviti da questo host.',
    'security_report_title' => 'Segnalare una vulnerabilità',
    'security_report_body' => 'Scrivi a :email. Di\' cosa hai trovato e come riprodurlo; confermeremo la ricezione e ti diremo quando è risolto. Non agiamo contro chi segnala in buona fede e ci dà il tempo di sistemare.',

    'imprint_lead' => 'Chi gestisce :app.',
    'imprint_operator' => 'Gestore',
    'imprint_contact' => 'Contatti',
    'imprint_placeholder' => 'Forma giuridica, sede legale, partita IVA e iscrizione al registro seguiranno prima della pubblicazione di questa pagina.',

    'legal_placeholder_title' => 'Bozza',
    'legal_placeholder' => 'Questo documento è una bozza in attesa di revisione legale. I fatti su hosting, isolamento, conservazione e cancellazione nella pagina :security sono aggiornati; la formulazione qui non è ancora quella vincolante.',
];
