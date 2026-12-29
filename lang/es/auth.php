<?php

/**
 * Sign-in strings, Spanish.
 *
 * ⚠️ `failed` es deliberadamente vago: responde igual a «no hay ninguna cuenta
 * con esa dirección» y a «contraseña incorrecta», porque distinguirlos
 * convertiría el formulario en una forma de averiguar qué direcciones tienen
 * cuenta.
 */

return [
    'failed' => 'Estos datos no corresponden a ninguna cuenta.',
    'password' => 'La contraseña no es correcta.',
    'sign_in' => 'Iniciar sesión',
    'sign_in_lead' => 'Inicia sesión en tu área de trabajo.',
    'email' => 'Correo',
    'email_or_username' => 'Correo o nombre de usuario',
    'password_label' => 'Contraseña',
    'password_show' => 'Mostrar',
    'password_hide' => 'Ocultar',
    'remember' => 'Mantener la sesión iniciada',
    'throttle' => 'Demasiados intentos. Inténtalo de nuevo en :seconds segundos.',
    'identity_linked' => 'Tu cuenta ya está vinculada.',
    'identity_link_taken' => 'Esa identidad ya pertenece a otra cuenta.',

    'social_failed' => 'No se ha podido completar el inicio de sesión. Inténtalo otra vez o entra con tu contraseña.',
    'social_unavailable' => 'Esta forma de iniciar sesión no está disponible aquí.',
    'social_linked' => ':name ya está vinculado a tu cuenta. A partir de ahora puedes entrar de las dos formas.',
    'social_reclaimed' => ':name ya está vinculado a tu cuenta. Esta dirección nunca se había confirmado, así que hemos quitado la contraseña, las llaves de acceso, el segundo factor y los dispositivos conectados: vuelve a configurar los tuyos en Seguridad.',
    'social_or' => 'o',
    'social_continue' => 'Continuar con :name',
    'register' => 'Crear una cuenta',
    'register_lead' => 'Un sitio donde vive tu trabajo.',
    'register_link' => 'Crear una cuenta',
    'your_name' => 'Tu nombre',
    'already_have_an_account' => '¿Ya tienes una cuenta?',
    'language' => 'Idioma',
    'app_handoff_unreadable' => 'No se ha podido iniciar sesión desde esa aplicación. Ábrela y vuelve a intentarlo.',
    'app_confirm_title' => 'Conectar una aplicación',
    'app_confirm_lead' => 'Una aplicación pide conectarse a tu cuenta',
    'app_confirm_account' => 'Has iniciado sesión como :name.',
    'app_confirm_grants' => 'Si lo permites, la aplicación podrá leer y modificar tus tareas hasta que la elimines desde los ajustes de seguridad. Continúa solo si acabas de iniciar esto desde una aplicación en la que confías.',
    'app_confirm_allow' => 'Conectar la aplicación',
    'app_confirm_deny' => 'Ahora no',
    'app_confirm_foot' => 'Puedes eliminar una aplicación conectada en cualquier momento en Ajustes, Seguridad.',
    'app_declined_title' => 'No se ha compartido nada',
    'app_declined_lead' => 'No se ha compartido nada',
    'app_declined_body' => 'La aplicación no se ha conectado y no tiene acceso a tu cuenta. Puedes cerrar esta ventana.',
    'mcp_confirm_lead' => '«:client» quiere conectarse a tu cuenta',
    'mcp_confirm_grants' => 'Se llama a sí misma «:name», un nombre que ella eligió. Podrá buscar, leer, crear y cambiar tus tareas, comentarios, notas, etiquetas, secciones, espacios y carpetas de notas como si fueras tú, abrir tus hábitos y estadísticas y ver quién está en un espacio, pero no borrar nada ni quitar a nadie, durante 90 días o hasta que la elimines en Ajustes, Seguridad. El texto sustituido de una nota queda en su historial; una descripción de tarea o un comentario reescritos, no. Volverás a :host. Continúa solo si acabas de iniciar esto desde una aplicación en la que confías.',
    'mcp_confirm_grants_local' => 'Se llama a sí misma «:name», un nombre que ella eligió. Podrá buscar, leer, crear y cambiar tus tareas, comentarios, notas, etiquetas, secciones, espacios y carpetas de notas como si fueras tú, abrir tus hábitos y estadísticas y ver quién está en un espacio, pero no borrar nada ni quitar a nadie, durante 90 días o hasta que la elimines en Ajustes, Seguridad. El texto sustituido de una nota queda en su historial; una descripción de tarea o un comentario reescritos, no. Volverás a un programa de este ordenador. Continúa solo si acabas de iniciar esto desde una aplicación en la que confías.',
    'mcp_confirm_grants_app' => 'Se llama a sí misma «:name», un nombre que ella eligió. Podrá buscar, leer, crear y cambiar tus tareas, comentarios, notas, etiquetas, secciones, espacios y carpetas de notas como si fueras tú, abrir tus hábitos y estadísticas y ver quién está en un espacio, pero no borrar nada ni quitar a nadie, durante 90 días o hasta que la elimines en Ajustes, Seguridad. El texto sustituido de una nota queda en su historial; una descripción de tarea o un comentario reescritos, no. Volverás a la aplicación que abre :scheme://. Continúa solo si acabas de iniciar esto desde una aplicación en la que confías.',
    'mcp_unreadable_title' => 'No se pudo leer esa solicitud de conexión',
    'mcp_unreadable_body' => 'No se pudo leer esa solicitud de conexión. Empieza de nuevo desde la aplicación.',

    /*
    |----------------------------------------------------------------------
    | Probar una dirección
    |----------------------------------------------------------------------
    */

    'confirm_mail_subject' => 'Confirma tu dirección de correo para :app',
    'confirm_change_mail_subject' => 'Confirma tu nueva dirección de correo para :app',
    'confirm_mail_greeting' => 'Hola:',
    'confirm_mail_intro' => 'Confirma :email para que podamos escribirte sobre tu cuenta, y para que puedas volver a entrar si algún día olvidas la contraseña.',
    'confirm_change_mail_intro' => 'Alguien ha pedido mover una cuenta de :app a :email. Si lo confirmas, esta pasará a ser la dirección con la que inicias sesión; hasta entonces no cambia nada.',
    'confirm_mail_action' => 'Confirmar esta dirección',
    'confirm_mail_expires' => 'El enlace funciona durante :hours horas.',
    'confirm_mail_ignore' => 'Si no has creado ninguna cuenta, ignora este mensaje: no ocurrirá nada.',
    'confirm_change_mail_ignore' => 'Si no lo has pedido tú, ignora este mensaje: la cuenta conserva su dirección anterior y nadie puede moverla aquí sin este enlace.',

    'verify_title' => 'Confirma tu dirección',
    'verify_lead' => 'Un enlace y listo.',
    'verify_sent_to' => 'Hemos enviado un enlace a :email. Ábrelo y esta cuenta quedará confirmada.',
    'verify_wall_lead' => 'Confirma tu dirección para continuar',
    'verify_wall_body' => 'Han pasado :days días desde que se creó esta cuenta. Abre el enlace que enviamos a :email o pide otro.',
    'verify_resend' => 'Enviar otro enlace',
    'verify_resent' => 'Enviado. Dale un minuto y mira también la carpeta de spam.',
    'verify_change' => 'Cambiar la dirección',
    'verify_back' => 'Volver a iniciar sesión',
    'verify_done' => 'Gracias: tu dirección está confirmada.',
    'verify_link_sign_in' => 'Inicia sesión en la cuenta para la que se envió este enlace y vuelve a abrirlo para confirmarlo.',
    'verify_link_press' => 'Pulsa el botón para confirmar :email.',
    'verify_link_press_change' => 'Pulsa el botón para pasar tu cuenta a :email.',
    'verify_link_confirm' => 'Confirmar mi dirección',
    'verify_unknown' => 'No conocemos ese enlace.',
    'verify_used' => 'Ese enlace ya se ha usado.',
    'verify_already' => 'Esa dirección ya está confirmada. No queda nada por hacer.',
    'verify_already_resend' => 'Esa dirección ya está confirmada, así que no había nada que enviar.',
    'verify_expired' => 'Ese enlace ha caducado. Pide otro.',
    'verify_taken' => 'Esa dirección ya pertenece a otra cuenta, así que no puede moverse a esta.',

    'confirm_banner_title' => 'Confirma tu dirección de correo',
    'confirm_banner_detail' => 'Hemos enviado un enlace a :email. Abrirlo es lo que te permite volver a entrar si olvidas la contraseña.',
    'confirm_banner_detail_counting' => 'Hemos enviado un enlace a :email. Quedan :days días antes de tener que confirmar para seguir.',
    'confirm_banner_detail_last_day' => 'Hemos enviado un enlace a :email. Hoy es el último día antes de tener que confirmar para seguir.',
    'confirm_banner_link' => 'Confirmar ahora',

    // El diálogo que abre el botón del aviso — ver lang/en/auth.php.
    'confirm_dialog_change_lead' => '¿Escribiste mal la dirección? Pon la correcta y el enlace irá allí.',
    'confirm_dialog_send' => 'Enviarlo allí',
    'confirm_dialog_same' => 'Esa es la dirección de esta cuenta, así que hemos vuelto a enviar su enlace.',
    'confirm_dialog_failed' => 'Esto no nos ha llegado. Revisa tu conexión e inténtalo otra vez.',

    // ⚠️ El modal que cubre una página cuya sesión ha caducado. {@see lang/en/auth.php}
    'interim_modal_title' => 'Vuelve a iniciar sesión para continuar',
    'interim_modal_intro' => 'Tu sesión terminó mientras esta página estaba abierta. Al iniciar sesión aquí vuelve exactamente como la dejaste: no se ha perdido nada de lo que estabas haciendo.',
    'interim_reload' => 'Recargar la página',
    'interim_go_to_login' => 'Ir a la página de inicio de sesión',
    'interim_other_admin' => 'Has iniciado sesión con otra cuenta, así que esta página va a recargarse.',
    'mcp_confirm_people' => 'Dejarle gestionar también a las personas',
    'mcp_confirm_people_hint' => 'Podrá añadir miembros del espacio de trabajo a tus espacios, hasta editor, y enviar por correo invitaciones para unirse a un espacio de trabajo que administras, como miembro y en tu nombre.',
];
