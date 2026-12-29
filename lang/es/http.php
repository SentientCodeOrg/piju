<?php

/**
 * Los estados con los que esta aplicación responde a un cliente de API,
 * en palabras.
 *
 * Los leen los scripts más que las personas — el único cliente que puede
 * provocarlos es la cola sin conexión (public/assets/js/offline-outbox.js) —
 * pero viajan en el campo JSON `error` y acaban en un registro o en un informe
 * de error, así que son frases y se traducen como todo lo demás.
 */
return [
    'idempotency_key_conflict' => 'Esa clave de solicitud pertenece a otra sesión.',
    'idempotency_key_reused' => 'Esa clave de solicitud ya se usó para otra solicitud.',
    'idempotency_in_flight' => 'Esa solicitud ya se está procesando. Inténtalo de nuevo en breve.',

    'tenant_not_yours' => 'Esa área de trabajo no es una de las tuyas.',
];
