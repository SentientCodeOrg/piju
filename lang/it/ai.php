<?php

/**
 * The AI assist stack's refusals, one per `AiAssistException` code —
 * `TaskAiController::aiError()` answers `ai.error_<code>` as the sentence the
 * panel prints. A code missing here reaches the reader as its own key.
 */

return [
    'error_disabled' => 'L\'assistente IA non è attivo per questo spazio di lavoro. Un amministratore può attivarlo nelle impostazioni dello spazio di lavoro.',
    'error_cap_reached' => 'Questo spazio di lavoro ha esaurito il budget IA del mese. Riparte il mese prossimo, oppure un amministratore può aumentarlo.',
    'error_auth' => 'Il servizio IA ha rifiutato la chiave di questo spazio di lavoro. Un amministratore deve controllarla nelle impostazioni.',
    'error_rate_limit' => 'Troppe richieste IA in poco tempo. Aspetta un minuto e riprova.',
    'error_overloaded' => 'Il servizio IA è occupato in questo momento. Riprova tra qualche minuto.',
    'error_timeout' => 'L\'IA ci ha messo troppo a rispondere. Riprova, oppure dagli meno da leggere.',
    'error_invalid' => 'L\'IA ha risposto con qualcosa che non si può usare. Riprova.',
    'error_truncated' => 'La risposta dell\'IA è stata interrotta. Riprova con meno materiale.',
    'error_changed_links' => 'La riscrittura avrebbe cambiato o perso un link, un\'immagine o una menzione. Non è cambiato nulla.',
    'error_too_long' => 'Questa nota è troppo lunga per l\'IA (oltre :max caratteri). Non è stato inviato nulla.',
    'error_new_links' => 'La risposta dell\'IA nominava un link, un\'immagine o una persona che la nota non contiene, quindi non è stata usata. Non è cambiato nulla.',
    'error_unknown' => 'Non è stato possibile completare la richiesta IA. Riprova tra poco.',
    'error_ai_consent_required' => 'Consenti prima l\'invio del testo a Claude di Anthropic per usare le funzioni di IA. Non è stato inviato nulla.',
];
