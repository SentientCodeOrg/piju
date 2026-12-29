<?php

/**
 * Rechazos de la API de comandos para la cola sin conexión
 * (`POST /api/v1/tasks/commands`) y de su endpoint de subida de adjuntos
 * (`POST /api/v1/tasks/{task}/attachments`).
 *
 * Los leen los scripts más que las personas — el único cliente que puede
 * provocar la mayoría es la cola de sincronización
 * (public/assets/js/offline-outbox.js) — pero viajan en un campo JSON
 * `error.message` que puede acabar en un registro, un informe de error o una
 * bandeja de conflictos que alguien realmente lee, así que son frases y se
 * traducen como todo lo demás.
 */
return [
    // El id de tarea o espacio de un comando no pasó por visibleTo(). El
    // mismo mensaje tanto si la fila nunca existió como si el cliente
    // simplemente no puede verla.
    'command_target_missing' => 'No se encontró ese elemento.',

    // El `type` del comando no es uno que TaskCommandRegistry conozca. Casi
    // siempre un cliente más nuevo que este servidor.
    'command_unknown' => 'Tipo de comando desconocido: :type.',

    // Los `args` de un comando no superaron la validación de las rules() de
    // su handler. El detalle por campo viaja aparte, en error.errors.
    'command_invalid_args' => 'Los argumentos de ese comando no son válidos.',

    // Dos comandos del mismo lote usaron el mismo id, así que un resultado
    // no se puede vincular de vuelta con la entrada de la cola que lo pidió.
    'batch_duplicate_id' => 'Dos comandos de este lote usaron el mismo id.',

    // Más comandos que MAX_COMMANDS en una sola POST.
    'batch_too_many' => 'Demasiados comandos en un solo lote.',

    // Dos comandos del mismo lote acuñaron el mismo temp_id: cualquier
    // referencia posterior a ese nombre sería ambigua.
    'batch_duplicate_temp_id' => 'Dos comandos de este lote usan el mismo id temporal.',

    // Un comando lleva un temp_id pero no un client_token: un lote reenviado
    // crearía una segunda tarea y el nombre se vincularía al duplicado.
    'batch_temp_id_needs_token' => 'Un comando que declara :temp_id para usarlo después también debe llevar un client_token.',

    // Un comando hace referencia a un temp_id que el lote sí declara, pero
    // más adelante: una referencia hacia delante. Se corrige el orden.
    'command_unknown_temp_id' => ':field hace referencia a :temp_id, que se crea más adelante en este lote.',

    // Se puso un temp_id en un comando que no puede crear una tarea, así que
    // no habría nada nuevo que nombrar.
    'batch_temp_id_not_minting' => 'Solo puede nombrarse un comando que cree una tarea; :type no lo hace, así que :temp_id no se refiere a nada.',

    'command_conflict' => 'Otra persona lo cambió mientras no estabas.',

    'command_duplicate_token' => 'Ese elemento ya se había creado.',

    'command_not_saved' => 'No se ha guardado. No ha cambiado nada.',

    'habit_future_day' => 'Ese día aún no ha llegado.',

    // App\Services\Api\DeviceTokens::mint() encontró una habilidad fuera de
    // ABILITIES — casi siempre un error tipográfico.
    'device_unknown_ability' => 'Habilidad de dispositivo desconocida: :ability.',

    // mint() se llamó sin ninguna habilidad: un token que no puede hacer
    // nada nunca es lo que se pretendía.
    'device_needs_an_ability' => 'Un dispositivo necesita al menos una habilidad.',

    // Esta persona ya tiene DeviceTokens::LIMIT tokens activos.
    'device_limit_reached' => 'Has alcanzado el límite de dispositivos emparejados. Elimina uno en Ajustes, Seguridad y vuelve a intentarlo.',

    // Mismo mensaje tanto si el token nunca existió como si pertenece a otra
    // persona — ver command_target_missing arriba.
    'device_not_found' => 'No se encontró ese dispositivo.',

    // App\Services\Api\PushDevices::register() encontró una plataforma fuera
    // de PLATFORMS — misma regla que device_unknown_ability, arriba: aceptarla
    // en silencio registraría un dispositivo al que nunca se podría enviar
    // notificaciones push.
    'device_unknown_platform' => 'Plataforma de dispositivo desconocida: :platform.',

    // register() recibió un token de registro vacío: ('apns', '') es una
    // clave única válida, así que cada cliente con el mismo fallo se
    // apropiaría por turnos de una única fila compartida.
    'device_token_required' => 'Un dispositivo necesita un token de registro.',

    // Más largo de lo que push_devices.device_token puede contener.
    'device_token_too_long' => 'Ese token de dispositivo supera los :max caracteres.',

    // register() recibió un token_id que no es un token de acceso activo de
    // quien llama. Se refiere a la CREDENCIAL de Sanctum, no al token de
    // registro APNs/FCM de las dos claves anteriores.
    'device_credential_unknown' => 'No se encontró esa credencial de dispositivo.',

    // Alguien autenticado por cookie pidió registrarse para push: la sesión no
    // tiene un token al que vincular el dispositivo.
    'device_needs_a_token_credential' => 'Registrarse para push requiere un token de dispositivo, no una sesión del navegador.',

    // TaskAttachmentController::store() no encontró ningún archivo, o la
    // subida falló — el mismo mensaje en ambos casos, igual que
    // tasks.attachment_missing del endpoint web.
    'attachment_missing' => 'No se recibió ningún archivo.',

    // TaskAttachmentService::store() rechazó el archivo — demasiado grande,
    // una extensión bloqueada, almacenamiento no escribible, o ningún nombre
    // libre disponible. Una frase genérica en vez del mensaje propio del
    // servicio: dos de esos rechazos son texto en inglés sin pasar por __(),
    // así que repetirlos aquí dejaría un fragmento sin traducir en una
    // respuesta en español.
    'attachment_refused' => 'No se pudo guardar ese adjunto.',
    'photo_refused' => 'No se pudo usar esa imagen.',
    'credential_needs_password' => 'Esta cuenta aún no tiene contraseña. Crea una desde la web y luego vuelve aquí.',

    // ⚠️ LA PUERTA DE ACCESO DE LA API. Cada una de estas frases acaba en la
    // pantalla de un teléfono, así que ninguna nombra un mecanismo que quien
    // lee no haya elegido.
    'two_factor_required' => 'Introduce el código de tu aplicación de autenticación para terminar de entrar.',
    'two_factor_unknown' => 'Ese inicio de sesión ha tardado demasiado. Empieza de nuevo.',
    'two_factor_no_email' => 'Esta cuenta no usa códigos por correo.',
    // ⚠️ UNA SOLA FRASE PARA CADA FORMA EN QUE EL TRASPASO FALLA.
    'handoff_unusable' => 'No se ha podido completar el inicio de sesión. Vuelve a intentarlo desde la aplicación.',
    'email_unconfirmed' => 'Confirma tu dirección de correo para continuar. Hemos enviado un enlace a :email; puedes pedir otro desde los ajustes de tu cuenta.',
    'no_device_token' => 'Esta petición no está autenticada con un token de dispositivo, así que no hay ninguno que cerrar.',

    // `create_task` del endpoint MCP sin tablero, para quien no puede editar su propio My tasks.
    'mcp_needs_space' => 'No puedes añadir tareas a tu propio espacio My tasks. Indica un espacio con space_id, o pídeselo a la persona.',

    // Rechazos propios de las herramientas MCP (P2): el bloqueo de update_note y el reparto de update_task.
    'mcp_base_required' => 'Enviar un cuerpo exige base: llama a get_note y pasa la base que devuelve.',
    'mcp_note_changed' => 'Esta nota cambió desde que la leíste. Llama a get_note de nuevo y reintenta con la nueva base. No se escribió nada.',
    'mcp_nothing_to_change' => 'Nada que cambiar: envía al menos un campo para actualizar.',
    'mcp_applied' => 'Ya aplicado antes del rechazo: :applied.',

    // import_note's refusals.
    'mcp_import_source' => 'El origen del archivo es ambiguo: envía exactamente uno de content_base64 o url.',
    'mcp_import_format' => 'Tipo de archivo no admitido. Envía un archivo cuyo nombre termine en .md, .markdown, .txt o .docx (indica filename).',
    'mcp_import_base64' => 'content_base64 no es base64 válido.',
    'mcp_import_too_big' => 'El archivo pesa más de 2 MB. No se importó nada.',
    'mcp_import_empty' => 'No se encontró nada legible en el archivo. No se importó nada.',
    'mcp_import_too_long' => 'El archivo supera los :max caracteres, el máximo de una nota. Divídelo en archivos más pequeños. No se importó nada.',
    'mcp_import_url_refused' => 'No se puede obtener ese enlace: debe ser una dirección https de internet pública.',
    'mcp_import_fetch_failed' => 'No se pudo obtener el archivo de ese enlace (debe responder 200 directamente, sin redirección).',
    'mcp_import_rate' => 'Demasiadas descargas por enlace en el último minuto. Espera un poco y reintenta.',

    // Rechazos de attach_file (los demás son los de import_note, compartidos).
    'mcp_attach_target' => 'Envía exactamente uno de task_id o note_id.',
    'mcp_attach_name' => 'Indica filename: con content_base64 el nombre de archivo es obligatorio, y un enlace debe terminar en uno.',
    'mcp_attach_blocked' => 'Ese tipo de archivo no se admite como adjunto (se bloquean ejecutables y scripts).',
    'mcp_attach_too_big' => 'El archivo pesa más de :max MB, el límite de adjuntos. No se adjuntó nada.',
    'mcp_attachment_too_big' => 'El archivo pesa más de :max MB, lo máximo que un agente puede leer. Ábrelo en :app.',
    'device_admin_needs_superadmin' => 'Solo un superadministrador puede crear un agente con acceso al sistema.',
    'device_admin_not_in_pane' => 'El acceso al sistema no se puede conceder desde una sesión del panel; inicia sesión en la web.',
    'device_people_not_in_pane' => 'El acceso a las personas no se puede conceder desde una sesión del panel; inicia sesión en la web.',
    'device_admin_needs_password' => "Primero define una contraseña en esta página: el acceso al sistema la pide.",
    'mcp_space_has_picture' => 'Este espacio tiene una imagen; cambia su icono en la app. No se cambió nada.',
    'mcp_sections_whole' => 'Envía todas las secciones del espacio exactamente una vez, sin repetir.',
    'mcp_target_scope' => 'Envía exactamente uno de space_id o workspace_id.',
    'mcp_needs_workspace_admin' => 'Solo un administrador del espacio de trabajo puede hacer esto.',
    'mcp_role_not_raise' => 'Esto puede añadir a alguien a un espacio o subir su rol hasta editor. Bajar un rol o nombrar propietario a alguien se hace en la app.',
    'mcp_needs_people' => 'Esta clave no puede gestionar personas. Crea una con esa opción en la app, en Ajustes, Seguridad.',
    'mcp_habit_amount' => 'Registra 1 o más. Para deshacer o reducir un registro, usa la app.',
    'mcp_habit_skipped' => 'La persona se saltó ese día; para registrarlo, quita primero el salto en la app. No se cambió nada.',
    'mcp_habit_day_not_expected' => 'Este hábito no se espera ese día, así que no se registró nada.',
    'mcp_invite_send' => 'Indica send: true para enviar la invitación por correo. Pregunta antes a la persona.',
    'mcp_invite_rate' => 'Se enviaron demasiadas invitaciones hace poco. Inténtalo más tarde.',
    'mcp_invite_not_sent' => 'La invitación se creó pero el correo no se envió. Está pendiente en Personas, en la app; revócala allí si no la quieres.',
    'journal_not_personal' => 'Una nota del día vive solo en tu espacio personal.',
];
