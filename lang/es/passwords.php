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
    'forgot_title' => 'Contraseña olvidada',
    'forgot_lead' => 'Danos la dirección con la que inicias sesión y te enviaremos un enlace.',
    'forgot_action' => 'Enviar el enlace',
    'forgot_link' => '¿Has olvidado la contraseña?',
    'back_to_sign_in' => 'Volver al inicio de sesión',
    'sent' => 'Si esa dirección tiene una cuenta aquí, el enlace va de camino. Vale una hora.',
    'reset_title' => 'Una contraseña nueva',
    'reset_lead' => 'Elige una contraseña nueva para esta cuenta.',
    'reset_action' => 'Establecer la contraseña',
    'new_password' => 'Contraseña nueva',
    'confirm_password' => 'Confirma la contraseña',
    'reset_failed' => 'Ese enlace ya no es válido. Pide uno nuevo.',
    'reset_done' => 'Contraseña establecida. Inicia sesión con ella.',
    'mail_subject' => 'Restablece tu contraseña de :app',
    'mail_greeting' => 'Hola',
    'mail_intro' => 'Alguien ha pedido restablecer la contraseña de esta cuenta.',
    'mail_intro_support' => 'Alguien del equipo de :app ha pedido este enlace en tu nombre, probablemente porque le pediste ayuda para volver a entrar en tu cuenta.',
    'mail_action' => 'Elegir una contraseña nueva',
    'mail_expires' => 'El enlace deja de funcionar en :minutes minutos.',
    'mail_ignore' => 'Si no has sido tú, no ha pasado nada y no pasará. Puedes ignorar esto.',
    'mail_ignore_support' => 'Si no hay ninguna solicitud tuya que explique esto, no abras el enlace: dínoslo, porque nadie debería estar enviándote uno.',
];
