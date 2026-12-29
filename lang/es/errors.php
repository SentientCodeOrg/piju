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
    'take_me_back' => 'Volver',
    'not_found_heading' => 'Aquí no hay nada',
    'not_found_body' => 'Esta página no existe, o no es una que puedas abrir.',
    'forbidden_heading' => 'No es para ti',
    'forbidden_body' => 'Has iniciado sesión, pero esto no es algo a lo que tu cuenta pueda llegar.',
    'expired_heading' => 'Esta página esperó demasiado',
    'expired_body' => 'Vuelve atrás, recarga e inténtalo otra vez. Nada de lo que escribiste se envió.',
    'too_many_heading' => 'Demasiados intentos',
    'too_many_body' => 'Espera un momento e inténtalo de nuevo.',
    'server_heading' => 'Algo ha fallado',
    'server_body' => 'Es cosa nuestra, no tuya. Ha quedado registrado y alguien lo mirará.',
    'maintenance_heading' => 'Volvemos enseguida',
    'maintenance_body' => ':app se está actualizando. No se pierde nada — inténtalo dentro de un minuto.',
];
