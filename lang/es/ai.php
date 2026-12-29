<?php

/**
 * The AI assist stack's refusals, one per `AiAssistException` code —
 * `TaskAiController::aiError()` answers `ai.error_<code>` as the sentence the
 * panel prints. A code missing here reaches the reader as its own key.
 */

return [
    'error_disabled' => 'El asistente de IA no está activado en este espacio de trabajo. Un administrador puede activarlo en los ajustes del espacio de trabajo.',
    'error_cap_reached' => 'Este espacio de trabajo ha agotado su presupuesto de IA del mes. Vuelve a empezar el mes que viene, o un administrador puede ampliarlo.',
    'error_auth' => 'El servicio de IA rechazó la clave de este espacio de trabajo. Un administrador tiene que revisarla en los ajustes.',
    'error_rate_limit' => 'Son muchas peticiones de IA en poco tiempo. Espera un minuto y vuelve a intentarlo.',
    'error_overloaded' => 'El servicio de IA está ocupado ahora mismo. Vuelve a intentarlo en unos minutos.',
    'error_timeout' => 'La IA tardó demasiado en responder. Vuelve a intentarlo, o dale menos que leer.',
    'error_invalid' => 'La IA respondió con algo que no se puede usar. Vuelve a intentarlo.',
    'error_truncated' => 'La respuesta de la IA se cortó. Vuelve a intentarlo con menos material.',
    'error_changed_links' => 'La reescritura habría cambiado o perdido un enlace, una imagen o una mención. No se cambió nada.',
    'error_too_long' => 'Esta nota es demasiado larga para la IA (más de :max caracteres). No se envió nada.',
    'error_new_links' => 'La respuesta de la IA nombraba un enlace, una imagen o una persona que la nota no tiene, así que no se usó. No se cambió nada.',
    'error_unknown' => 'No se pudo completar la petición de IA. Vuelve a intentarlo en un momento.',
    'error_ai_consent_required' => 'Permite primero el envío de tu texto a Claude, de Anthropic, para usar las funciones de IA. No se ha enviado nada.',
];
